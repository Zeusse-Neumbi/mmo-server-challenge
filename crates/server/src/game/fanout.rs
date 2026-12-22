//! Spatial-order parallel fan-out (Phase 2.4): viewers are scheduled
//! in grid-cell order (densest cells first, LPT), so adjacent viewers
//! share the same hot cells in L1/L2 and hotspot stragglers start at
//! t=0 instead of stalling the tail. Work units are pulled through a
//! lock-free `AtomicUsize` cursor by Rayon workers.
//!
//! Bench v2 B1 (#80): the schedule is generic over a per-viewer [`FanSink`]
//! so benchmark modes can reuse it instead of copying it. Production
//! [`World::fanout`] is a thin call with [`ProdSink`], which reproduces the
//! previous inline UDP/TCP delivery exactly.

use super::aoi::build_view;
use super::types::*;
use crate::net::{NetStats, Peer};
use rayon::prelude::*;
use std::cmp::Reverse;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;

/// Viewers per work unit: a dense hotspot cell can hold hundreds of
/// viewers; whole-cell units would let one worker straggle while others idle.
pub const UNIT_MAX: usize = 64;
/// Rayon tasks per worker (the atomic cursor keeps them fed).
const TASKS_PER_WORKER: usize = 2;

/// Raw pointer to the views array (disjoint-slot access, below).
struct ViewSlice(*mut View);
// SAFETY (established at both use sites): `grid.items` is a
// permutation of exactly the alive slots, cell ranges partition it,
// and each work unit is claimed exactly once via the atomic cursor.
unsafe impl Send for ViewSlice {}
unsafe impl Sync for ViewSlice {}

/// Build LPT work units: occupied cells sorted by occupancy (densest first),
/// every cell split into consecutive chunks of at most [`UNIT_MAX`] viewers,
/// preserving ascending slot order inside each chunk. Scratch vectors live in
/// the grid (no per-tick allocation); `units` covers `dirty` gap-free.
pub(crate) fn build_work_units(cells: &[CellMeta], dirty: &[u32], work_cells: &mut Vec<u32>, units: &mut Vec<(u32, u32)>) {
    work_cells.clear();
    work_cells.extend_from_slice(dirty);
    work_cells.par_sort_unstable_by_key(|&c| Reverse(cells[c as usize].len));
    units.clear();
    for &cell in work_cells.iter() {
        let meta = &cells[cell as usize];
        let (mut s0, b0) = (meta.off, meta.off + meta.len);
        while s0 < b0 {
            let e0 = (s0 + UNIT_MAX as u32).min(b0);
            units.push((s0, e0));
            s0 = e0;
        }
    }
}

/// Per-viewer emit seam: called after `build_view` filled the view and the
/// thread-local `Tl` scratch. `bchunks` is this tick's shared broadcast
/// (already chunked). Returns the bytes attributed to the viewer.
pub trait FanSink: Sync {
    fn deliver(&self, v: usize, view: &mut View, peer: &Peer, ctx: &FanCtx<'_>, tl: &mut Tl, bchunks: &[Arc<Vec<u8>>]) -> u64;
    /// Bench v2: sample stride for `build_view` (scan) timing; 0 = untimed.
    #[cfg(feature = "bench")]
    fn scan_sample_every(&self) -> u64 { 0 }
    /// Bench v2: sampled `build_view` duration in nanoseconds.
    #[cfg(feature = "bench")]
    fn on_scan(&self, _ns: u64) {}
}

/// Production sink: exactly the previous inline UDP/TCP delivery.
pub struct ProdSink<'a> {
    pub stats: &'a NetStats,
}

impl FanSink for ProdSink<'_> {
    #[inline]
    fn deliver(&self, v: usize, view: &mut View, peer: &Peer, ctx: &FanCtx<'_>, tl: &mut Tl, bchunks: &[Arc<Vec<u8>>]) -> u64 {
        match peer {
            Peer::Udp(s) => {
                let out = crate::udp::StateOut {
                    spans: &tl.state_spans,
                    rec: &ctx.grid.rec,
                    bob_frames: &tl.bob_buf,
                    tick: ctx.tick,
                    move_seq: ctx.move_seq[v],
                    x: ctx.xs[v],
                    y: ctx.ys[v],
                    state: ctx.states[v],
                    layer: ctx.layers[v],
                };
                let n = crate::udp::send_tick(s, &view.events, bchunks, &tl.rel_buf, ctx.tick, self.stats, &out);
                view.events.clear();
                n
            }
            Peer::Tcp(sh) => {
                // hand the bytes to the IO thread, in order: own events,
                // shared broadcast, then this client's view
                let mut o = sh.out.lock().unwrap();
                if o.bytes > crate::net::MAX_BACKLOG {
                    sh.kill.store(true, Ordering::Relaxed);
                }
                let mut n = view.out.len() as u64;
                if !view.events.is_empty() {
                    n += view.events.len() as u64;
                    let fresh = o.take_spare();
                    o.push_own(std::mem::replace(&mut view.events, fresh));
                }
                if !ctx.bcast.is_empty() {
                    n += ctx.bcast.len() as u64;
                    o.push_shared(ctx.bcast);
                }
                let fresh = o.take_spare();
                o.push_own(std::mem::replace(&mut view.out, fresh));
                n
            }
        }
    }
}

impl super::World {
    /// Production entry point: the shared schedule with [`ProdSink`], then the
    /// UDP worker flush exactly as before.
    pub(crate) fn fanout(&mut self, stats: &NetStats) -> u64 {
        let n = self.fanout_with_sink(&ProdSink { stats });
        if self.udp {
            if crate::udp::tx_mode() == crate::udp::TxMode::Sender {
                // E2.3/E2.4a: no broadcast flush barrier; coalesced sender wake
                // when sender threads run, else the local-drain stub (bench).
                crate::udp::drain_or_wake(stats);
            } else {
                crate::udp::flush_workers(stats);
            }
        }
        n
    }

    /// Shared schedule: LPT bounded work units over the atomic cursor, with
    /// per-viewer delivery through `sink`. Does not flush UDP workers.
    pub(crate) fn fanout_with_sink<S: FanSink>(&mut self, sink: &S) -> u64 {
        // the tick's broadcast bytes, shared by every connection without copying
        let bcast = Arc::new(std::mem::take(&mut self.bcast));
        let bchunks = if self.udp { crate::udp::chunk_broadcast(&bcast) } else { Vec::new() };

        // LPT work units: occupied cells sorted by occupancy, densest
        // first, split to bounded (≤UNIT_MAX) viewer ranges.
        build_work_units(&self.grid.cells, &self.grid.dirty, &mut self.grid.work_cells, &mut self.grid.work_units);

        let ctx = FanCtx {
            tick: self.tick,
            alive: &self.alive,
            ids: &self.ids,
            xs: &self.xs,
            ys: &self.ys,
            states: &self.states,
            layers: &self.layers,
            move_seq: &self.move_seq,
            names: &self.names,
            chat_idx: &self.chat_idx,
            chats: &self.chats,
            bob: &self.bob,
            grid: &self.grid,
            bcast: &bcast,
            udp: self.udp,
            hist_x: &self.hist_x,
            hist_y: &self.hist_y,
            hist_id: &self.hist_id,
            join_tick: &self.join_tick,
            dead_ring: &self.dead_ring,
            chat_ring: &self.chat_ring,
        };
        let players = &self.players;
        let items = &self.grid.items;
        let units = &self.grid.work_units[..];
        let views = ViewSlice(self.views.as_mut_ptr());
        let views_ptr = views.0 as usize;
        let cursor = AtomicUsize::new(0);
        let total = AtomicU64::new(0);
        let nworkers = rayon::current_num_threads().max(1);
        #[cfg(feature = "bench")]
        let scan_every = sink.scan_sample_every();
        (0..nworkers * TASKS_PER_WORKER).into_par_iter().for_each(|_| {
            let mut local = 0u64;
            #[cfg(feature = "bench")]
            let mut seen = 0u64;
            loop {
                let i = cursor.fetch_add(1, Ordering::Relaxed);
                if i >= units.len() {
                    break;
                }
                let (a, b) = units[i];
                for k in a..b {
                    let v = items[k as usize] as usize;
                    // SAFETY: each alive slot appears exactly once in
                    // `items` (scatter invariant) and each cell unit
                    // runs once, so every `view` is visited by exactly
                    // one worker iteration at a time and never aliased.
                    let view = unsafe { &mut *(views_ptr as *mut View).add(v) };
                    if !ctx.alive[v] {
                        continue;
                    }
                    let p = players[v].as_ref().unwrap();
                    local += TL.with(|tl| {
                        let tl = &mut *tl.borrow_mut();
                        #[cfg(feature = "bench")]
                        let t_scan = (scan_every != 0 && seen.is_multiple_of(scan_every)).then(std::time::Instant::now);
                        build_view(v, view, &ctx, tl);
                        #[cfg(feature = "bench")]
                        {
                            if let Some(t) = t_scan {
                                sink.on_scan(t.elapsed().as_nanos() as u64);
                            }
                            seen += 1;
                        }
                        sink.deliver(v, view, &p.shared, &ctx, tl, &bchunks)
                    });
                }
            }
            total.fetch_add(local, Ordering::Relaxed);
        });
        total.into_inner()
    }

    /// Bench hook (B1): run the shared schedule with a caller-provided sink on
    /// a benchmark world. `B2`/`B4` build pack/full-send sinks on it.
    #[cfg(feature = "bench")]
    pub fn bench_fanout_with_sink<S: FanSink>(&mut self, sink: &S) -> u64 {
        self.fanout_with_sink(sink)
    }
}
