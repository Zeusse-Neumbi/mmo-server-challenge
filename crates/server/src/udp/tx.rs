//! Inline UDP transmit (Phase 2.1): fan-out workers pack and send
//! directly — no async sender-thread pool, no global `RETURNED` mutex.
//! `send_batch` reuses a thread-local `SendScratch` (zero heap
//! allocations per call in steady state), and `send_tick` releases the
//! per-session `s.st` lock before packing unreliable frames / sending.
use super::pack::{Packer, StateOut};
use super::session::{Body, RelOut, Session, SessState, NEVER, RESEND_TICKS};
use crate::net::{NetStats, MAX_BACKLOG};
use std::cell::RefCell;
#[cfg(target_os = "linux")]
use std::io::ErrorKind;
use std::net::{SocketAddr, UdpSocket};
use std::sync::atomic::Ordering;
#[cfg(feature = "bench")]
use std::sync::atomic::AtomicU64;
use std::sync::OnceLock;
use tide::udp::{split_frames, DGRAM_MAX};
pub(super) mod sender;
pub(crate) use sender::notify_work_available;
/// Bench-only staging counters (Bench v2 B4/#83). Production runs the exact
/// same code; the benchmark reads deltas at tick boundaries (after the
/// `flush_workers` barrier, so no worker is still updating them).
#[cfg(feature = "bench")]
#[derive(Clone, Copy, Default)]
pub struct BenchSend {
    pub calls: u64, pub messages: u64, pub segments: u64, pub attempted: u64, pub sent: u64, pub dropped: u64, pub errors: u64, pub send_ns: u64,
    pub session_ns: u64, pub pack_ns: u64, pub queue_ns: u64,
    /// Max send time on one worker during the last `flush_workers`.
    pub flush_send_max_ns: u64,
}

#[cfg(feature = "bench")]
struct Counters {
    calls: AtomicU64, messages: AtomicU64, segments: AtomicU64, attempted: AtomicU64, sent: AtomicU64, dropped: AtomicU64, errors: AtomicU64, send_ns: AtomicU64,
    session_ns: AtomicU64, pack_ns: AtomicU64, queue_ns: AtomicU64,
}
#[cfg(feature = "bench")]
static COUNTERS: Counters = Counters {
    calls: AtomicU64::new(0), messages: AtomicU64::new(0), segments: AtomicU64::new(0), attempted: AtomicU64::new(0),
    sent: AtomicU64::new(0), dropped: AtomicU64::new(0), errors: AtomicU64::new(0), send_ns: AtomicU64::new(0),
    session_ns: AtomicU64::new(0), pack_ns: AtomicU64::new(0), queue_ns: AtomicU64::new(0),
};
#[cfg(feature = "bench")]
static FLUSH_SEND_MAX_NS: AtomicU64 = AtomicU64::new(0);
/// Snapshot the bench staging counters (see [`BenchSend`]).
#[cfg(feature = "bench")]
pub fn bench_send() -> BenchSend {
    let c = &COUNTERS;
    BenchSend {
        calls: c.calls.load(Ordering::Relaxed), messages: c.messages.load(Ordering::Relaxed),
        segments: c.segments.load(Ordering::Relaxed), attempted: c.attempted.load(Ordering::Relaxed),
        sent: c.sent.load(Ordering::Relaxed), dropped: c.dropped.load(Ordering::Relaxed),
        errors: c.errors.load(Ordering::Relaxed), send_ns: c.send_ns.load(Ordering::Relaxed),
        session_ns: c.session_ns.load(Ordering::Relaxed),
        pack_ns: c.pack_ns.load(Ordering::Relaxed), queue_ns: c.queue_ns.load(Ordering::Relaxed),
        flush_send_max_ns: FLUSH_SEND_MAX_NS.load(Ordering::Relaxed),
    }
}
thread_local! {
    pub(super) static TX: RefCell<Tx> = RefCell::new(Tx::default());
}
/// One client's tick: `segs` datagrams of DGRAM_MAX bytes (the last may be shorter).
struct Out {
    addr: SocketAddr,
    buf: Vec<u8>,
    #[cfg_attr(not(target_os = "linux"), allow(dead_code))]
    segs: usize,
}
#[derive(Default)]
pub(super) struct Tx {
    queues: Vec<Vec<Out>>,
    pool: Vec<Vec<u8>>,
    #[cfg(feature = "bench")] send_ns: u64,
    #[cfg(target_os = "linux")]
    pub(super) scratch: SendScratch,
}
/// Reusable `sendmmsg` staging buffers, preallocated to batch capacity
/// and cleared per call: `send_batch` performs zero heap allocations.
#[cfg(target_os = "linux")]
#[derive(Default)]
pub(super) struct SendScratch {
    /// `sockaddr_storage` holds either `sockaddr_in` or `sockaddr_in6`;
    /// `namelens[i]` is the matching `msg_namelen` for `addrs[i]`.
    addrs: Vec<libc::sockaddr_storage>,
    namelens: Vec<libc::socklen_t>,
    iovs: Vec<libc::iovec>,
    cmsgs: Vec<[u64; 4]>,
    msgs: Vec<libc::mmsghdr>,
    segs: Vec<usize>,
}

#[cfg(target_os = "linux")]
impl SendScratch {
    #[inline]
    fn clear(&mut self) {
        self.addrs.clear();
        self.namelens.clear();
        self.iovs.clear();
        self.cmsgs.clear();
        self.msgs.clear();
        self.segs.clear();
    }
    #[inline]
    fn reserve(&mut self, n: usize) {
        if self.addrs.capacity() < n {
            self.addrs.reserve(n - self.addrs.len());
            self.namelens.reserve(n - self.namelens.len());
            self.iovs.reserve(n - self.iovs.len());
            self.cmsgs.reserve(n - self.cmsgs.len());
            self.msgs.reserve(n - self.msgs.len());
            self.segs.reserve(n - self.segs.len());
        }
    }
}
/// Stage a v4/v6 destination into `sockaddr_storage`; returns the
/// `msg_namelen` for it. Zeroes the storage first so no stale bytes leak.
#[cfg(target_os = "linux")]
fn stage_addr(addr: &SocketAddr, ss: &mut libc::sockaddr_storage) -> libc::socklen_t {
    *ss = unsafe { std::mem::zeroed() };
    match addr {
        SocketAddr::V4(v4) => {
            let s = unsafe { &mut *(ss as *mut _ as *mut libc::sockaddr_in) };
            *s = libc::sockaddr_in {
                sin_family: libc::AF_INET as libc::sa_family_t,
                sin_port: v4.port().to_be(),
                sin_addr: libc::in_addr { s_addr: u32::from_ne_bytes(v4.ip().octets()) },
                sin_zero: [0; 8],
            };
            std::mem::size_of::<libc::sockaddr_in>() as libc::socklen_t
        }
        SocketAddr::V6(v6) => {
            let s = unsafe { &mut *(ss as *mut _ as *mut libc::sockaddr_in6) };
            *s = libc::sockaddr_in6 {
                sin6_family: libc::AF_INET6 as libc::sa_family_t,
                sin6_port: v6.port().to_be(),
                sin6_flowinfo: v6.flowinfo(),
                sin6_addr: libc::in6_addr { s6_addr: v6.ip().octets() },
                sin6_scope_id: v6.scope_id(),
            };
            std::mem::size_of::<libc::sockaddr_in6>() as libc::socklen_t
        }
    }
}

/// Clients per sendmmsg. Default 32 (Phase 2.1: raised from the exp-0009
/// local optimum of 8 now that staging is allocation-free; sweep via
/// env on the loopback bench). `TIDE_FLUSH_BATCH` overrides.
fn flush_batch() -> usize {
    static V: OnceLock<usize> = OnceLock::new();
    *V.get_or_init(|| std::env::var("TIDE_FLUSH_BATCH").ok().and_then(|s| s.parse().ok()).unwrap_or(32).clamp(1, 256))
}
/// UDP GSO allows at most 64 segments (and 64 KB) per message.
pub(super) const MAX_SEGS: usize = 40;
impl Tx {
    fn buf(&mut self) -> Vec<u8> {
        let mut b = self.pool.pop().unwrap_or_else(|| Vec::with_capacity(4 * DGRAM_MAX));
        b.clear();
        b
    }
    fn push(&mut self, sock: usize, out: Out, stats: &NetStats) {
        if self.queues.len() <= sock { self.queues.resize_with(sock + 1, Vec::new); }
        if let Some((addr, buf, segs)) = super::txmode::handoff(sock, out.addr, out.buf, out.segs, &mut self.pool, stats) {
            self.queues[sock].push(Out { addr, buf, segs });
        }
    }
    fn flush_if_full(&mut self, sock: usize, stats: &NetStats) {
        if self.queues.get(sock).is_some_and(|q| q.len() >= flush_batch()) {
            self.flush_one(sock, stats);
        }
    }
    pub(super) fn flush_one(&mut self, sock: usize, stats: &NetStats) {
        if self.queues.get(sock).is_none_or(|q| q.is_empty()) {
            return;
        }
        let mut q = std::mem::take(&mut self.queues[sock]);
        #[cfg(test)]
        if super::session::sockets().is_empty() {
            // Unit tests bind no UDP socket: account the batch instead of sending.
            stats.bytes_out.fetch_add(q.iter().map(|o| o.buf.len() as u64).sum(), Ordering::Relaxed);
            for o in q.drain(..) { if self.pool.len() < 256 { self.pool.push(o.buf); } }
            self.queues[sock] = q;
            return;
        }
        #[cfg(feature = "bench")]
        let (att, segs) = q.iter().fold((0u64, 0u64), |(a, s), o| (a + o.buf.len() as u64, s + o.segs as u64));
        #[cfg(feature = "bench")]
        let t0 = std::time::Instant::now();
        #[cfg(target_os = "linux")]
        let (dropped, bytes, _calls) =
            send_batch(&super::session::sockets()[sock], q.iter().map(|o| (o.addr, &o.buf[..], o.segs)), &mut self.scratch);
        #[cfg(not(target_os = "linux"))]
        let (dropped, bytes, _calls) =
            send_batch(&super::session::sockets()[sock], q.iter().map(|o| (o.addr, &o.buf[..], o.segs)));
        #[cfg(feature = "bench")]
        {
            let (ns, c) = (t0.elapsed().as_nanos() as u64, &COUNTERS);
            c.calls.fetch_add(_calls as u64, Ordering::Relaxed);
            c.messages.fetch_add(q.len() as u64, Ordering::Relaxed);
            c.segments.fetch_add(segs, Ordering::Relaxed);
            c.attempted.fetch_add(att, Ordering::Relaxed);
            c.sent.fetch_add(bytes as u64, Ordering::Relaxed);
            c.dropped.fetch_add(dropped as u64, Ordering::Relaxed);
            c.send_ns.fetch_add(ns, Ordering::Relaxed);
            self.send_ns += ns;
        }
        stats.bytes_out.fetch_add(bytes as u64, Ordering::Relaxed);
        if dropped > 0 {
            stats.tx_drops.fetch_add(dropped as u64, Ordering::Relaxed);
        }
        for o in q.drain(..) {
            if self.pool.len() < 256 {
                self.pool.push(o.buf);
            }
        }
        self.queues[sock] = q;
    }
    fn flush_all(&mut self, stats: &NetStats) {
        #[cfg(feature = "bench")]
        { self.send_ns = 0; }
        for s in 0..self.queues.len() {
            self.flush_one(s, stats);
        }
        #[cfg(feature = "bench")]
        FLUSH_SEND_MAX_NS.fetch_max(self.send_ns, Ordering::Relaxed);
    }
}

/// Send what's batched on every fan-out worker (call after the fan-out).
/// The calling thread too: a small fan-out (a few players) runs on it, not on
/// the pool, and its batch would otherwise wait until BATCH clients piled up.
pub fn flush_workers(stats: &NetStats) {
    #[cfg(feature = "bench")]
    FLUSH_SEND_MAX_NS.store(0, Ordering::Relaxed);
    TX.with(|tx| tx.borrow_mut().flush_all(stats));
    rayon::broadcast(|_| TX.with(|tx| tx.borrow_mut().flush_all(stats)));
}
/// The one production send-staging implementation: also used by `bench_tx`
/// via the bench-only `send_packed_batch` wrapper. Returns (datagrams dropped, bytes sent,
/// `sendmmsg` calls). Datagrams the kernel won't take right now are dropped:
/// they're this tick's data, and the reliable ones will be resent. All
/// staging vectors live in the caller's thread-local `SendScratch` — zero
/// allocations per call after warmup.
#[cfg(target_os = "linux")]
pub(super) fn send_batch<'a, I>(sock: &UdpSocket, batch: I, sc: &mut SendScratch) -> (usize, usize, usize)
where
    I: IntoIterator<Item = (SocketAddr, &'a [u8], usize)>,
{
    use std::os::fd::AsRawFd;
    const SOL_UDP: libc::c_int = 17;
    const UDP_SEGMENT: libc::c_int = 103;
    let mut batch = batch.into_iter();
    sc.clear();
    sc.reserve(batch.size_hint().0);
    for (addr, buf, segs) in &mut batch {
        // Both families are staged (IPv6 was previously silently dropped).
        let mut ss: libc::sockaddr_storage = unsafe { std::mem::zeroed() };
        let namelen = stage_addr(&addr, &mut ss);
        sc.addrs.push(ss);
        sc.namelens.push(namelen);
        sc.iovs.push(libc::iovec { iov_base: buf.as_ptr() as *mut _, iov_len: buf.len() });
        sc.segs.push(segs);
        sc.cmsgs.push([0u64; 4]);
    }
    let n = sc.iovs.len();
    sc.msgs.reserve(n - sc.msgs.len());
    for i in 0..n {
        let mut h: libc::msghdr = unsafe { std::mem::zeroed() };
        h.msg_name = &mut sc.addrs[i] as *mut _ as *mut _;
        h.msg_namelen = sc.namelens[i];
        h.msg_iov = &mut sc.iovs[i];
        h.msg_iovlen = 1;
        if sc.segs[i] > 1 {
            unsafe {
                h.msg_control = sc.cmsgs[i].as_mut_ptr() as *mut _;
                h.msg_controllen = libc::CMSG_SPACE(2) as _;
                let c = libc::CMSG_FIRSTHDR(&h);
                (*c).cmsg_level = SOL_UDP;
                (*c).cmsg_type = UDP_SEGMENT;
                (*c).cmsg_len = libc::CMSG_LEN(2) as _;
                std::ptr::write_unaligned(libc::CMSG_DATA(c) as *mut u16, DGRAM_MAX as u16);
            }
        }
        sc.msgs.push(libc::mmsghdr { msg_hdr: h, msg_len: 0 });
    }
    let (mut done, mut bytes, mut skipped, mut calls) = (0usize, 0usize, 0usize, 0usize);
    while done < sc.msgs.len() {
        calls += 1;
        let r = unsafe { libc::sendmmsg(sock.as_raw_fd(), sc.msgs[done..].as_mut_ptr(), (sc.msgs.len() - done) as u32, 0) };
        if r <= 0 {
            match std::io::Error::last_os_error().kind() {
                ErrorKind::Interrupted => continue,
                // Socket-wide backpressure: the rest of the batch waits
                // for the next flush (reliable frames are resent).
                ErrorKind::WouldBlock => break,
                // Destination-specific failure (e.g. EMSGSIZE on a
                // low-MTU path): drop only this entry and try the next
                // client instead of discarding the rest of the batch.
                _ => {
                    #[cfg(feature = "bench")]
                    COUNTERS.errors.fetch_add(1, Ordering::Relaxed);
                    skipped += sc.segs[done];
                    done += 1;
                }
            }
            continue;
        }
        for m in &sc.msgs[done..done + r as usize] {
            bytes += m.msg_len as usize;
        }
        done += r as usize;
    }
    (skipped + sc.segs[done..].iter().sum::<usize>(), bytes, calls)
}

#[cfg(not(target_os = "linux"))]
pub(super) fn send_batch<'a, I>(sock: &UdpSocket, batch: I) -> (usize, usize, usize)
where
    I: IntoIterator<Item = (SocketAddr, &'a [u8], usize)>,
{
    let (mut dropped, mut bytes, mut calls) = (0, 0, 0);
    for (addr, buf, _segs) in batch {
        for d in buf.chunks(DGRAM_MAX) {
            calls += 1;
            match sock.send_to(d, addr) {
                Ok(n) => bytes += n,
                Err(_) => dropped += 1,
            }
        }
    }
    (dropped, bytes, calls)
}
/// Benchmark-only entry point (`bench_tx`, behind the `bench` feature): send
/// already-packed buffers through the production staging, returning (dropped
/// segments, bytes, `sendmmsg` calls). Production `flush_one` discards the
/// call count.
#[cfg(all(feature = "bench", target_os = "linux"))]
pub fn send_packed_batch(sock: &UdpSocket, batch: &[(SocketAddr, Vec<u8>, usize)]) -> (usize, usize, usize) {
    TX.with(|tx| send_batch(sock, batch.iter().map(|(a, b, s)| (*a, &b[..], *s)), &mut tx.borrow_mut().scratch))
}

#[cfg(all(feature = "bench", not(target_os = "linux")))]
pub fn send_packed_batch(sock: &UdpSocket, batch: &[(SocketAddr, Vec<u8>, usize)]) -> (usize, usize, usize) {
    send_batch(sock, batch.iter().map(|(a, b, s)| (*a, &b[..], *s)))
}
/// Take a recycled staging buffer from the session pool (Phase 2.4):
/// acked reliable chunks return their allocations here, so steady
/// state copies frame bytes into pooled buffers with zero heap allocs.
fn pooled(st: &mut SessState, chunk: &[u8]) -> Vec<u8> {
    let mut v = st.spare_rel.pop().unwrap_or_default();
    v.clear();
    v.extend_from_slice(chunk);
    v
}
/// Queue one tick's output for a client and send it: reliable messages
/// (`events`, the shared broadcast chunks, `rel`) are added to the client's
/// resend queue, then everything due goes out with the unreliable snapshot.
/// Returns the bytes queued.
///
/// Phase 2.1: `s.st` is held only to enqueue, snapshot the header, pack
/// due reliable messages and stamp `sent_tick`; it is dropped before
/// STATE streaming, `finish` and the `tx.push`/`sendmmsg` send, so no
/// fan-out worker ever blocks on a session lock across kernel TX work.
/// Phase 2.4: reliable frame copies reuse pooled buffers and STATE
/// records stream single-copy from grid-order spans into the Packer.
pub fn send_tick(s: &Session, events: &[u8], bcast: &[std::sync::Arc<Vec<u8>>], rel: &[u8], tick: u32, stats: &NetStats, out: &StateOut) -> u64 {
    #[cfg(feature = "bench")]
    let bt = std::time::Instant::now();
    #[cfg(feature = "bench")]
    let t_enqueue;
    let mut pk;
    {
        let mut guard = s.st.lock().unwrap();
        let st: &mut SessState = &mut guard;
        let add = |st: &mut SessState, body: Body| {
            st.out_bytes += body.bytes().len();
            let seq = st.next_seq;
            st.next_seq += 1;
            st.out.push_back(RelOut { seq, body, sent_tick: NEVER });
        };
        split_frames(events, |c| { let b = pooled(st, c); add(st, Body::Own(b)); });
        for b in bcast {
            add(st, Body::Shared(b.clone()));
        }
        split_frames(rel, |c| { let b = pooled(st, c); add(st, Body::Own(b)); });
        if st.out_bytes > MAX_BACKLOG {
            // the client stopped acking: drop it
            stats.slow_kicks.fetch_add(1, Ordering::Relaxed);
            s.kill.store(true, Ordering::Relaxed);
            return 0;
        }
        #[cfg(feature = "bench")]
        { t_enqueue = bt.elapsed().as_nanos() as u64; }
        let hdr = (s.id, st.recv_next, tick, st.next_seq);
        pk = TX.with(|tx| {
            let tx = &mut *tx.borrow_mut();
            let mut pk = Packer::new(tx.buf(), hdr);
            for m in st.out.iter_mut() {
                if m.sent_tick != NEVER && tick.wrapping_sub(m.sent_tick) < RESEND_TICKS {
                    continue;
                }
                // Past the 255-segment cap the packer refuses the message:
                // leave sent_tick untouched so it is retried next tick.
                if pk.rel(m.seq, m.body.bytes()) {
                    m.sent_tick = tick;
                }
            }
            pk
        });
        drop(guard);
    }
    // Lock-free from here: direct STATE streaming, finish, inline send.
    // Wire order inside the datagrams: reliable (packed above), then
    // STATE spans, bobber frames, TICK_END.
    pk.push_state_spans(out.tick, out.spans, out.rec);
    pk.unrel(out.bob_frames);
    pk.push_tick_end(out.tick, out.move_seq, out.x, out.y, out.state, out.layer);
    let truncated = pk.truncated() + pk.truncated_rel();
    if truncated > 0 {
        stats.pack_truncated.fetch_add(truncated as u64, Ordering::Relaxed);
    }
    let (buf, segs) = pk.finish();
    #[cfg(feature = "bench")]
    let t_pack = bt.elapsed().as_nanos() as u64;
    let total = buf.len() as u64;
    TX.with(|tx| {
        let tx = &mut *tx.borrow_mut();
        if segs <= MAX_SEGS {
            tx.push(s.sock, Out { addr: s.addr, buf, segs }, stats);
        } else {
            // too many segments for one message: send in slices
            for chunk in buf.chunks(MAX_SEGS * DGRAM_MAX) {
                let segs = chunk.len().div_ceil(DGRAM_MAX);
                let mut b = tx.buf();
                b.extend_from_slice(chunk);
                tx.push(s.sock, Out { addr: s.addr, buf: b, segs }, stats);
            }
            tx.pool.push(buf);
        }
    });
    #[cfg(feature = "bench")]
    let t_queue = bt.elapsed().as_nanos() as u64;
    TX.with(|tx| tx.borrow_mut().flush_if_full(s.sock, stats));
    #[cfg(feature = "bench")]
    {
        let c = &COUNTERS;
        c.session_ns.fetch_add(t_enqueue, Ordering::Relaxed);
        c.pack_ns.fetch_add(t_pack - t_enqueue, Ordering::Relaxed);
        c.queue_ns.fetch_add(t_queue - t_pack, Ordering::Relaxed);
    }
    total
}
/// Test-only `Session` accessors for fan-out parity tests (no socket behind
/// the session): queued reliable output as (seq, body bytes, sent tick) + bytes.
#[cfg(test)]
impl Session {
    pub(crate) fn for_test(id: u32, sock: usize) -> Self {
        Session { id, addr: SocketAddr::from(([127, 0, 0, 1], 7000)), sock, kill: Default::default(), st: Default::default() }
    }
    pub(crate) fn test_state(&self) -> (Vec<(u32, Vec<u8>, u32)>, usize) {
        let st = self.st.lock().unwrap();
        (st.out.iter().map(|m| (m.seq, m.body.bytes().to_vec(), m.sent_tick)).collect(), st.out_bytes)
    }
    pub(crate) fn test_set_out_bytes(&self, n: usize) { self.st.lock().unwrap().out_bytes = n; }
}

/// Test-only: drain every fan-out thread's queued datagrams as
/// (socket index, destination, packed buffer, segment count).
#[cfg(test)]
pub(crate) fn take_queued() -> Vec<(usize, SocketAddr, Vec<u8>, usize)> {
    fn drain(tx: &mut Tx, out: &mut Vec<(usize, SocketAddr, Vec<u8>, usize)>) {
        for (sock, q) in tx.queues.iter_mut().enumerate() { out.extend(q.drain(..).map(|o| (sock, o.addr, o.buf, o.segs))); }
    }
    let mut out = Vec::new();
    TX.with(|tx| drain(&mut tx.borrow_mut(), &mut out));
    let all = std::sync::Mutex::new(out);
    rayon::broadcast(|_| TX.with(|tx| drain(&mut tx.borrow_mut(), &mut all.lock().unwrap())));
    all.into_inner().unwrap()
}
#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    use std::net::{Ipv4Addr, Ipv6Addr};

    #[test]
    fn stage_addr_handles_ipv4_and_ipv6() {
        let mut ss: libc::sockaddr_storage = unsafe { std::mem::zeroed() };
        let n4 = stage_addr(&SocketAddr::from((Ipv4Addr::new(127, 0, 0, 1), 7100)), &mut ss);
        assert_eq!(n4 as usize, std::mem::size_of::<libc::sockaddr_in>());
        assert_eq!(ss.ss_family, libc::AF_INET as u16);
        let s4 = unsafe { &*(&ss as *const libc::sockaddr_storage as *const libc::sockaddr_in) };
        assert_eq!(u16::from_be(s4.sin_port), 7100);
        assert_eq!(Ipv4Addr::from(u32::from_be(s4.sin_addr.s_addr)), Ipv4Addr::new(127, 0, 0, 1));
        let n6 = stage_addr(&SocketAddr::from((Ipv6Addr::LOCALHOST, 7101)), &mut ss);
        assert_eq!(n6 as usize, std::mem::size_of::<libc::sockaddr_in6>());
        assert_eq!(ss.ss_family, libc::AF_INET6 as u16);
        let s6 = unsafe { &*(&ss as *const libc::sockaddr_storage as *const libc::sockaddr_in6) };
        assert_eq!(u16::from_be(s6.sin6_port), 7101);
        assert_eq!(s6.sin6_addr.s6_addr, Ipv6Addr::LOCALHOST.octets());
    }
}
