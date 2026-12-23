//! Pack-only sink over the production fanout seam: the B1 core schedules the
//! work units and builds each view; this adapter feeds the exact `Packer` API
//! used by `udp::send_tick` (reliable frames, grid-order STATE spans, bobbers,
//! TICK_END) into a buffer instead of a socket. No packing rules are copied.

use std::cell::{Cell, RefCell};
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::time::Instant;
use tide::udp::{split_frames, DGRAM_MAX};
use tide_server::game::{FanCtx, FanSink, Tl, View};
use tide_server::net::{NetStats, Peer};
use tide_server::udp::{Packer, Session, StateOut};

/// Phase timers sample every Nth viewer (same stride as legacy bench_fanout).
pub const SAMPLE_EVERY: u64 = 16;

thread_local! {
    static BUF: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static SEEN: Cell<u64> = const { Cell::new(0) };
}

/// Per-tick counters (one sink per tick, so `neigh_max` is per tick).
#[derive(Default)]
pub struct PackStats {
    pub payload: AtomicU64, pub wire: AtomicU64, pub segs: AtomicU64, pub neigh: AtomicU64,
    pub neigh_max: AtomicU32, pub viewers: AtomicU64, pub enters: AtomicU64, pub leaves: AtomicU64,
    pub scan_ns: AtomicU64, pub scan_n: AtomicU64, pub pack_ns: AtomicU64, pub pack_n: AtomicU64,
    pub truncated: AtomicU64, pub truncated_rel: AtomicU64,
}

pub struct PackSink<'a> { seqs: &'a [AtomicU32], pub st: PackStats }

impl<'a> PackSink<'a> {
    pub fn new(seqs: &'a [AtomicU32]) -> Self { Self { seqs, st: PackStats::default() } }
}

impl FanSink for PackSink<'_> {
    fn deliver(&self, v: usize, view: &mut View, _peer: &Peer, ctx: &FanCtx<'_>, tl: &mut Tl, bchunks: &[std::sync::Arc<Vec<u8>>]) -> u64 {
        let sampled = SEEN.with(|s| { let n = s.get(); s.set(n + 1); n.is_multiple_of(SAMPLE_EVERY) });
        let mut seq = self.seqs[v].load(Ordering::Relaxed);
        let mut buf = BUF.with(|b| b.take());
        buf.clear();
        // send_tick stamps the header with next_seq AFTER queuing; count first.
        let mut next = seq + bchunks.len() as u32;
        split_frames(&view.events, |_| next += 1);
        split_frames(&tl.rel_buf, |_| next += 1);
        let t = sampled.then(Instant::now); // pack timer excludes the pre-scan above
        let mut pk = Packer::new(buf, (ctx.ids[v], 1, ctx.tick, next));
        let mut put = |c: &[u8]| { if pk.rel(seq, c) { seq += 1; } };
        split_frames(&view.events, &mut put);
        for chunk in bchunks { put(chunk); }
        split_frames(&tl.rel_buf, &mut put);
        self.seqs[v].store(seq, Ordering::Relaxed);
        let out = StateOut {
            spans: &tl.state_spans, rec: &ctx.grid.rec, bob_frames: &tl.bob_buf, tick: ctx.tick,
            move_seq: ctx.move_seq[v], x: ctx.xs[v], y: ctx.ys[v], state: ctx.states[v], layer: ctx.layers[v],
        };
        pk.push_state_spans(out.tick, out.spans, out.rec);
        pk.unrel(out.bob_frames);
        pk.push_tick_end(out.tick, out.move_seq, out.x, out.y, out.state, out.layer);
        let (trunc, trunc_rel) = (pk.truncated() as u64, pk.truncated_rel() as u64);
        let (buf, segs) = pk.finish();
        let payload = buf.len() as u64;
        let wire = payload + segs as u64 * 28; // +28 IPv4/UDP header per datagram
        self.st.payload.fetch_add(payload, Ordering::Relaxed);
        self.st.wire.fetch_add(wire, Ordering::Relaxed);
        self.st.segs.fetch_add(segs as u64, Ordering::Relaxed);
        self.st.truncated.fetch_add(trunc, Ordering::Relaxed); self.st.truncated_rel.fetch_add(trunc_rel, Ordering::Relaxed);
        let nsent: u32 = tl.state_spans.iter().map(|&(a, b)| b - a).sum();
        self.st.neigh.fetch_add(nsent as u64, Ordering::Relaxed);
        self.st.neigh_max.fetch_max(nsent, Ordering::Relaxed);
        self.st.viewers.fetch_add(1, Ordering::Relaxed);
        self.st.enters.fetch_add(tl.enters.len() as u64, Ordering::Relaxed);
        self.st.leaves.fetch_add(tl.leaves.len() as u64, Ordering::Relaxed);
        if let Some(t) = t {
            self.st.pack_ns.fetch_add(t.elapsed().as_nanos() as u64, Ordering::Relaxed);
            self.st.pack_n.fetch_add(1, Ordering::Relaxed);
        }
        BUF.with(|b| *b.borrow_mut() = buf);
        view.events.clear();
        view.out.clear();
        wire
    }

    fn scan_sample_every(&self) -> u64 { SAMPLE_EVERY }

    fn on_scan(&self, ns: u64) {
        self.st.scan_ns.fetch_add(ns, Ordering::Relaxed);
        self.st.scan_n.fetch_add(1, Ordering::Relaxed);
    }
}

/// Per-tick counters for the full-send sink. Content counters mirror
/// `PackStats` so a pack run and an inline-send run on the same seed can be
/// compared field by field; `deliver_*` is the sampled per-viewer wall.
#[derive(Default)]
pub struct FullStats {
    pub queued: AtomicU64, pub segments: AtomicU64, pub neigh: AtomicU64, pub neigh_max: AtomicU32,
    pub viewers: AtomicU64, pub enters: AtomicU64, pub leaves: AtomicU64,
    pub deliver_ns: AtomicU64, pub deliver_n: AtomicU64,
    pub scan_ns: AtomicU64, pub scan_n: AtomicU64,
}

/// Full-send sink: the same B1 schedule and per-viewer context as `PackSink`,
/// but each viewer goes through the real production `udp::send_tick` (session
/// reliable lock, Tx inline queue, `sendmmsg`/GSO staging) against a synthetic
/// production `Session`. The tick-end `flush_workers` barrier is the driver's
/// job (see `main.rs`) so it can be measured separately.
pub struct FullSendSink<'a> {
    pub sessions: &'a [Session],
    pub net: &'a NetStats,
    pub st: FullStats,
}

impl FanSink for FullSendSink<'_> {
    fn deliver(&self, v: usize, view: &mut View, _peer: &Peer, ctx: &FanCtx<'_>, tl: &mut Tl, bchunks: &[std::sync::Arc<Vec<u8>>]) -> u64 {
        let sampled = SEEN.with(|s| { let n = s.get(); s.set(n + 1); n.is_multiple_of(SAMPLE_EVERY) });
        let t = sampled.then(Instant::now);
        let out = StateOut {
            spans: &tl.state_spans, rec: &ctx.grid.rec, bob_frames: &tl.bob_buf, tick: ctx.tick,
            move_seq: ctx.move_seq[v], x: ctx.xs[v], y: ctx.ys[v], state: ctx.states[v], layer: ctx.layers[v],
        };
        let n = tide_server::udp::send_tick(&self.sessions[v], &view.events, bchunks, &tl.rel_buf, ctx.tick, self.net, &out);
        view.events.clear();
        self.st.queued.fetch_add(n, Ordering::Relaxed);
        // One GSO message carries `ceil(buf.len()/DGRAM_MAX)` datagrams, so the
        // content segment count is exact without kernel counters and is the
        // same in inline and sender mode.
        self.st.segments.fetch_add(n.div_ceil(DGRAM_MAX as u64), Ordering::Relaxed);
        let nsent: u32 = tl.state_spans.iter().map(|&(a, b)| b - a).sum();
        self.st.neigh.fetch_add(nsent as u64, Ordering::Relaxed);
        self.st.neigh_max.fetch_max(nsent, Ordering::Relaxed);
        self.st.viewers.fetch_add(1, Ordering::Relaxed);
        self.st.enters.fetch_add(tl.enters.len() as u64, Ordering::Relaxed);
        self.st.leaves.fetch_add(tl.leaves.len() as u64, Ordering::Relaxed);
        if let Some(t) = t {
            self.st.deliver_ns.fetch_add(t.elapsed().as_nanos() as u64, Ordering::Relaxed);
            self.st.deliver_n.fetch_add(1, Ordering::Relaxed);
        }
        n
    }

    fn scan_sample_every(&self) -> u64 { SAMPLE_EVERY }

    fn on_scan(&self, ns: u64) {
        self.st.scan_ns.fetch_add(ns, Ordering::Relaxed);
        self.st.scan_n.fetch_add(1, Ordering::Relaxed);
    }
}
