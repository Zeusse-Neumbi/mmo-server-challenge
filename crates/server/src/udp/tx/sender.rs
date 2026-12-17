//! Dedicated sender threads (E2.4a, #74): own disjoint port subsets, drain
//! each port's bounded `TxBlock` queue FIFO with `sendmmsg` batches, recycle
//! every block, and sleep on a coalesced per-tick wake.
//!
//! Each port has exactly one owner (`port % senders`) using its own
//! `try_clone` of the socket; originals/RX clones are untouched (test/bench
//! socket-less ports recycle; production startup reports clone failure and
//! falls back to local drain). The wake bumps a generation under a mutex and
//! broadcasts a condvar, and the predicate is re-checked under the same lock so
//! notifies are never lost; one batch per port per round-robin pass keeps it
//! fair. Shutdown drains every owned port, then joins. `WouldBlock` drops this
//! batch's unsent tail (reliable frames retry after `RESEND_TICKS`); blocks are always recycled, never requeued.

use super::super::txmode;
use super::super::txqueue::{TxBlock, TxQueue};
use super::{send_batch, Out};
use crate::net::NetStats;
use std::net::UdpSocket;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use std::thread::JoinHandle;
use std::time::Instant;

/// Sender thread bounds (plan E2.4: 2-8 threads, batch 64-128).
pub(crate) const MIN_SENDERS: usize = 2;
pub(crate) const MAX_SENDERS: usize = 8;
pub(crate) const MIN_BATCH: usize = 64;
pub(crate) const MAX_BATCH: usize = 128;
pub(crate) const DEFAULT_BATCH: usize = 64;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct SenderConfig {
    senders: usize,
    batch: usize,
}

fn env_usize(name: &str) -> Option<usize> { std::env::var(name).ok().and_then(|s| s.parse().ok()) }

/// Default sender count: half the cores (2 on a 4-core host), clamped 2-8.
fn default_senders() -> usize { (std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4) / 2).clamp(MIN_SENDERS, MAX_SENDERS) }

fn resolve_for(nports: usize, cli: Option<usize>, env_senders: Option<usize>, env_batch: Option<usize>, default: usize) -> SenderConfig {
    let want = cli.filter(|n| *n > 0).or(env_senders).unwrap_or(default);
    SenderConfig { senders: want.clamp(MIN_SENDERS, MAX_SENDERS).min(nports), batch: env_batch.unwrap_or(DEFAULT_BATCH).clamp(MIN_BATCH, MAX_BATCH) }
}

impl SenderConfig {
    fn resolve(nports: usize, cli_senders: usize) -> Self {
        resolve_for(nports, Some(cli_senders), env_usize("TIDE_SENDERS"), env_usize("TIDE_TX_BATCH"), default_senders())
    }
}

/// Per-sender counters. `recycled == blocks` by construction (every dequeued
/// block is recycled on every path, including dropped/backpressured ones).
#[derive(Default)]
struct SenderCounters {
    passes: AtomicU64,
    batches: AtomicU64,
    blocks: AtomicU64,
    bytes: AtomicU64,
    recycled: AtomicU64,
    dropped: AtomicU64,
    /// Wall time spent inside successful `drain_once` calls, across all sender
    /// threads. Reported by the bench as the documented sender-busy metric.
    busy_ns: AtomicU64,
}

impl SenderCounters {
    fn record(&self, blocks: usize, bytes: usize, dropped: usize) {
        self.batches.fetch_add(1, Ordering::Relaxed);
        self.blocks.fetch_add(blocks as u64, Ordering::Relaxed);
        self.bytes.fetch_add(bytes as u64, Ordering::Relaxed);
        self.recycled.fetch_add(blocks as u64, Ordering::Relaxed);
        self.dropped.fetch_add(dropped as u64, Ordering::Relaxed);
    }
}

#[derive(Default)]
struct WakeState {
    generation: u64,
    shutdown: bool,
}

/// Coalesced wake: `notify_work` bumps the generation at most once while
/// work is outstanding (`pending`), so a 20k-block fan-out burst produces one
/// wakeup instead of a per-block futex storm; tick end/shutdown use `notify`.
#[derive(Default)]
struct Wake {
    state: Mutex<WakeState>,
    cv: Condvar,
    /// Work may be queued. Producers only notify on the false->true edge;
    /// a sender clears it after a full drain and re-checks before sleeping.
    pending: AtomicBool,
    /// Coalesced wakeups actually signalled (test/bench evidence; not a spin:
    /// an idle sender never increments this).
    notifies: AtomicU64,
}

impl Wake {
    fn notify(&self) {
        let mut s = self.state.lock().unwrap();
        s.generation = s.generation.wrapping_add(1);
        self.cv.notify_all();
    }

    /// Producer-side wake: cheap shared read on the hot path, one generation
    /// bump per outstanding-work burst. Lost-wake safe together with `wait`.
    fn notify_work(&self) {
        if self.pending.load(Ordering::Relaxed) || self.pending.swap(true, Ordering::AcqRel) {
            return;
        }
        self.notifies.fetch_add(1, Ordering::Relaxed);
        self.notify();
    }

    fn generation(&self) -> u64 {
        self.state.lock().unwrap().generation
    }

    /// Block until the generation moves past `seen`, work is pending, or
    /// shutdown. Lost-wake safe: the predicate is evaluated under the same
    /// mutex `notify` bumps, and `pending` closes the clear-then-push race.
    fn wait(&self, seen: u64) -> Option<u64> {
        let mut s = self.state.lock().unwrap();
        loop {
            if s.shutdown { return None; }
            if s.generation != seen { return Some(s.generation); }
            if self.pending.load(Ordering::Acquire) { return Some(seen); }
            s = self.cv.wait(s).unwrap();
        }
    }

    fn shutdown(&self) {
        let mut s = self.state.lock().unwrap();
        s.shutdown = true;
        self.cv.notify_all();
    }
}

struct SenderPort { q: &'static TxQueue, sock: Option<UdpSocket> }

struct SenderPool {
    wake: Arc<Wake>,
    handles: Mutex<Vec<JoinHandle<()>>>,
    #[allow(dead_code)] // counters are asserted by tests; NetStats is the runtime log
    counters: Arc<SenderCounters>,
}

impl SenderPool {
    fn spawn(ports: Vec<SenderPort>, cfg: SenderConfig, stats: Arc<NetStats>) -> Self {
        let wake = Arc::new(Wake::default());
        let counters = Arc::new(SenderCounters::default());
        let mut groups: Vec<Vec<SenderPort>> = (0..cfg.senders).map(|_| Vec::new()).collect();
        for (i, p) in ports.into_iter().enumerate() {
            groups[i % cfg.senders].push(p);
        }
        let mut handles = Vec::with_capacity(groups.len());
        for (id, group) in groups.into_iter().enumerate() {
            let wake = Arc::clone(&wake);
            let counters = Arc::clone(&counters);
            let stats = Arc::clone(&stats);
            let batch = cfg.batch;
            handles.push(
                std::thread::Builder::new()
                    .name(format!("tx-sender-{id}"))
                    .spawn(move || run(group, wake, counters, stats, batch))
                    .expect("spawn tx sender"),
            );
        }
        SenderPool { wake, handles: Mutex::new(handles), counters }
    }

    fn wake(&self) {
        self.wake.notify();
    }

    /// Producer-side coalesced wake (enqueue hot path).
    fn notify_work(&self) {
        self.wake.notify_work();
    }


    /// Stop: wake, drain every owned port to empty, join.
    fn shutdown(&self) {
        self.wake.shutdown();
        let handles = std::mem::take(&mut *self.handles.lock().unwrap());
        for h in handles {
            h.join().expect("tx sender panicked");
        }
    }
}

impl Drop for SenderPool {
    fn drop(&mut self) {
        self.shutdown();
    }
}

/// Per-thread batch staging, reusing `tx`'s `Out`/`SendScratch`/`send_batch`
/// (no duplicated packer or kernel staging). Allocated once per sender thread.
#[derive(Default)]
struct Drain {
    blocks: Vec<TxBlock>,
    outs: Vec<Out>,
    #[cfg(target_os = "linux")]
    scratch: super::SendScratch,
}

impl Drain {
    /// Pop at most one batch from one port (FIFO), send it from `sock` (or just
    /// recycle without a socket), and recycle every block. `None` = empty.
    /// On `WouldBlock` the unsent tail is dropped (reliable frames retry from
    /// the session queue after `RESEND_TICKS`); blocks are never requeued.
    fn drain_once(&mut self, q: &TxQueue, sock: Option<&UdpSocket>, stats: &NetStats, batch: usize) -> Option<(usize, usize, usize)> {
        let Some(sock) = sock else {
            let n = q.discard_batch(batch);
            return (n > 0).then_some((n, 0, 0));
        };
        self.blocks.clear();
        q.try_pop_batch(&mut self.blocks, batch);
        if self.blocks.is_empty() {
            return None;
        }
        let blocks = self.blocks.len();
        self.outs.clear();
        self.outs.extend(self.blocks.iter_mut().map(|b| Out {
            addr: b.addr().expect("queued block has an address"),
            buf: std::mem::take(b.buf_mut()),
            segs: b.segs(),
        }));
        #[cfg(target_os = "linux")]
        let (dropped, bytes, _calls) = send_batch(sock, self.outs.iter().map(|o| (o.addr, &o.buf[..], o.segs)), &mut self.scratch);
        #[cfg(not(target_os = "linux"))]
        let (dropped, bytes, _calls) = send_batch(sock, self.outs.iter().map(|o| (o.addr, &o.buf[..], o.segs)));
        stats.bytes_out.fetch_add(bytes as u64, Ordering::Relaxed);
        if dropped > 0 {
            stats.tx_drops.fetch_add(dropped as u64, Ordering::Relaxed);
        }
        q.recycle_batch(self.blocks.drain(..).zip(self.outs.drain(..)).map(|(mut b, o)| {
            *b.buf_mut() = o.buf;
            b
        }));
        Some((blocks, bytes, dropped))
    }
}

fn run(ports: Vec<SenderPort>, wake: Arc<Wake>, counters: Arc<SenderCounters>, stats: Arc<NetStats>, batch: usize) {
    let mut drain = Drain::default();
    let mut next = 0usize;
    loop {
        let mut did_work = false;
        let seen;
        loop {
            let before = wake.generation();
            let mut worked = false;
            if !ports.is_empty() {
                for k in 0..ports.len() {
                    let p = &ports[(next + k) % ports.len()];
                    let t = Instant::now();
                    if let Some((blocks, bytes, dropped)) = drain.drain_once(p.q, p.sock.as_ref(), &stats, batch) {
                        counters.record(blocks, bytes, dropped);
                        counters.busy_ns.fetch_add(t.elapsed().as_nanos() as u64, Ordering::Relaxed);
                        worked = true;
                    }
                }
                next = (next + 1) % ports.len();
            }
            did_work |= worked;
            let after = wake.generation();
            // Keep draining while a port still has backlog, or new work arrived.
            if !worked && after == before {
                seen = after;
                break;
            }
        }
        if did_work {
            counters.passes.fetch_add(1, Ordering::Relaxed);
        }
        // Idle transition: let producers notify again, then re-check every
        // queue before sleeping. A push that raced with the clear is either
        // seen here or sets `pending` (wait returns immediately).
        wake.pending.store(false, Ordering::Release);
        if ports.iter().any(|p| !p.q.is_empty()) {
            continue;
        }
        match wake.wait(seen) {
            Some(_) => {}
            None => {
                for p in &ports {
                    loop {
                        let t = Instant::now();
                        match drain.drain_once(p.q, p.sock.as_ref(), &stats, batch) {
                            Some((blocks, bytes, dropped)) => {
                                counters.record(blocks, bytes, dropped);
                                counters.busy_ns.fetch_add(t.elapsed().as_nanos() as u64, Ordering::Relaxed);
                            }
                            None => break,
                        }
                    }
                }
                return;
            }
        }
    }
}

static POOL: OnceLock<SenderPool> = OnceLock::new();

/// Spawn the production sender threads once (sender TX mode only): `--senders`
/// when > 0, then `TIDE_SENDERS`; `TIDE_TX_BATCH` sets the batch.
pub fn start_senders(nports: usize, cli_senders: usize, stats: Arc<NetStats>) -> bool {
    spawn_pool(nports, super::super::session::sockets(), cli_senders, stats, true)
}

/// Same as [`start_senders`] but with caller-provided port sockets (bench and
/// tests). `sockets[i]` is `try_clone`d for port i; a missing entry means that
/// port drains and recycles without a kernel send.
pub fn start_senders_on(nports: usize, sockets: &[UdpSocket], cli_senders: usize, stats: Arc<NetStats>) -> bool {
    spawn_pool(nports, sockets, cli_senders, stats, false)
}

fn spawn_pool(nports: usize, sockets: &[UdpSocket], cli_senders: usize, stats: Arc<NetStats>, strict: bool) -> bool {
    if nports == 0 || POOL.get().is_some() {
        return false;
    }
    let cfg = SenderConfig::resolve(nports, cli_senders);
    let queues: &'static [TxQueue] = txmode::queues();
    let ports: Vec<SenderPort> = queues
        .iter()
        .enumerate()
        .map(|(i, q)| SenderPort { q, sock: sockets.get(i).and_then(|s| s.try_clone().ok()) })
        .collect();
    if strict && ports.iter().any(|p| p.sock.is_none()) {
        eprintln!("udp: sender socket clone failed; using local drain");
        return false;
    }
    POOL.set(SenderPool::spawn(ports, cfg, stats)).is_ok()
}

/// Accumulated sender-thread busy wall time in nanoseconds (0 before start).
pub fn sender_busy_ns() -> u64 {
    POOL.get().map(|p| p.counters.busy_ns.load(Ordering::Relaxed)).unwrap_or(0)
}

/// Coalesced wakeups actually signalled (0 before start / while idle).
pub fn sender_wakeups() -> u64 {
    POOL.get().map(|p| p.wake.notifies.load(Ordering::Relaxed)).unwrap_or(0)
}

/// Wake, drain every port to empty and join the sender threads. Idempotent;
/// used by the bench before reading final queue/busy counters.
pub fn stop_senders() {
    if let Some(p) = POOL.get() {
        p.shutdown();
    }
}

/// Producer-side coalesced wake (sender TX mode): called after a successful
/// enqueue so senders drain concurrently with fan-out instead of only at tick
/// end. One wake per outstanding-work burst; no-op when no pool exists.
pub(crate) fn notify_work_available() {
    if let Some(p) = POOL.get() {
        p.notify_work();
    }
}

/// Tick-end handoff: wake sender threads when they exist, otherwise keep the
/// E2.3 local-drain stub (bench/tests and inline-less setups).
pub fn drain_or_wake(stats: &NetStats) {
    match POOL.get() {
        Some(p) => p.wake(),
        None => txmode::drain_local(stats),
    }
}


#[cfg(test)]
#[path = "sender_tests.rs"]
mod tests;
