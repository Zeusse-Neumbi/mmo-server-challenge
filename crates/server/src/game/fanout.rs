//! Spatial-order parallel fan-out (Phase 2.4): viewers are scheduled
//! in grid-cell order (densest cells first, LPT), so adjacent viewers
//! share the same hot cells in L1/L2 and hotspot stragglers start at
//! t=0 instead of stalling the tail. Work units are pulled through a
//! lock-free `AtomicUsize` cursor by Rayon workers.

use super::aoi::build_view;
use super::types::*;
use crate::net::{NetStats, Peer};
use rayon::prelude::*;
use std::cmp::Reverse;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;

/// Work-unit viewer bound for ordinary cells. A dense hotspot cell can
/// hold hundreds of viewers; whole-cell units would let one worker
/// straggle while others idle.
const UNIT_VIEWERS: u32 = 64;
/// Dense cells get finer units: more, smaller claims let the cursor
/// balance the hotspot tail across workers instead of one worker
/// finishing a long unit last.
const DENSE_UNIT_VIEWERS: u32 = 32;
/// Cell occupancy at which the finer dense-cell unit applies.
const DENSE_CELL_MIN: u32 = 128;

#[inline]
fn unit_viewers(cell_len: u32) -> u32 {
    if cell_len >= DENSE_CELL_MIN { DENSE_UNIT_VIEWERS } else { UNIT_VIEWERS }
}

/// Push the bounded viewer ranges of one cell, in ascending slot order.
/// A cell of `len` viewers becomes `ceil(len / unit_viewers(len))`
/// contiguous, gap-free units covering exactly `off..off + len`.
#[inline]
fn push_units(off: u32, len: u32, out: &mut Vec<(u32, u32)>) {
    let unit = unit_viewers(len);
    let (mut s0, b0) = (off, off + len);
    while s0 < b0 {
        let e0 = (s0 + unit).min(b0);
        out.push((s0, e0));
        s0 = e0;
    }
}

/// Raw pointer to the views array (disjoint-slot access, below).
struct ViewSlice(*mut View);
// SAFETY (established at both use sites): `grid.items` is a
// permutation of exactly the alive slots, cell ranges partition it,
// and each work unit is claimed exactly once via the atomic cursor.
unsafe impl Send for ViewSlice {}
unsafe impl Sync for ViewSlice {}

impl super::World {
    pub(crate) fn fanout(&mut self, stats: &NetStats) -> u64 {
        // the tick's broadcast bytes, shared by every connection without copying
        let bcast = Arc::new(std::mem::take(&mut self.bcast));
        let bchunks = if self.udp { crate::udp::chunk_broadcast(&bcast) } else { Vec::new() };

        // LPT work units: occupied cells sorted by occupancy, densest
        // first. The scratch vec lives in the grid (no per-tick alloc).
        {
            let cells = &self.grid.cells;
            let work = &mut self.grid.work_cells;
            work.clear();
            work.extend_from_slice(&self.grid.dirty);
            work.par_sort_unstable_by_key(|&c| Reverse(cells[c as usize].len));
        }

        // Bounded work units, finer inside dense hotspot cells.
        {
            let ncells = self.grid.work_cells.len();
            self.grid.work_units.clear();
            for ci in 0..ncells {
                let cell = self.grid.work_cells[ci] as usize;
                let meta = &self.grid.cells[cell];
                push_units(meta.off, meta.len, &mut self.grid.work_units);
            }
        }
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
        (0..nworkers * 2).into_par_iter().for_each(|_| {
            let mut local = 0u64;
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
                        build_view(v, view, &ctx, tl);
                        match &p.shared {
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
                                let n = crate::udp::send_tick(s, &view.events, &bchunks, &tl.rel_buf, ctx.tick, stats, &out);
                                view.events.clear();
                                n
                            }
                            Peer::Tcp(sh) => {
                                // hand the bytes to the IO thread, in
                                // order: own events, shared broadcast,
                                // then this client's view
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
                    });
                }
            }
            total.fetch_add(local, Ordering::Relaxed);
        });
        if self.udp {
            if crate::udp::tx_mode() == crate::udp::TxMode::Sender {
                // E2.3: no broadcast flush barrier; local drain is the stub until E2.4.
                crate::udp::drain_local(stats);
            } else {
                crate::udp::flush_workers(stats);
            }
        }
        total.into_inner()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn units(off: u32, len: u32) -> Vec<(u32, u32)> {
        let mut out = Vec::new();
        push_units(off, len, &mut out);
        out
    }

    #[test]
    fn unit_boundary_sparse_and_dense() {
        assert_eq!(unit_viewers(0), UNIT_VIEWERS);
        assert_eq!(unit_viewers(DENSE_CELL_MIN - 1), UNIT_VIEWERS);
        assert_eq!(unit_viewers(DENSE_CELL_MIN), DENSE_UNIT_VIEWERS);
        assert_eq!(unit_viewers(DENSE_CELL_MIN + 1000), DENSE_UNIT_VIEWERS);
    }

    #[test]
    fn push_units_covers_cell_exactly() {
        for &(off, len) in &[(0u32, 0u32), (0, 1), (0, 64), (0, 65), (0, 127), (0, 128), (0, 129), (100, 130), (7, 5000)] {
            let u = units(off, len);
            if len == 0 {
                assert!(u.is_empty());
                continue;
            }
            assert_eq!(u.first().unwrap().0, off);
            assert_eq!(u.last().unwrap().1, off + len);
            let mut prev = off;
            for &(a, b) in &u {
                assert_eq!(a, prev, "gap or overlap at off={off} len={len}");
                assert!(b > a);
                let expected = unit_viewers(len).min(off + len - a);
                assert_eq!(b - a, expected, "unit not bounded at off={off} len={len}");
                prev = b;
            }
        }
    }
}
