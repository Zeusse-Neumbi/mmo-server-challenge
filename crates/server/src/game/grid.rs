//! Spatial grid rebuild (Phase 2.2): dirty-cell counting sort plus one
//! fused pass that fills every grid-order payload array (`px`, `py`,
//! `gid`, `fl`, `rec`) indexed directly by grid order `k`, so
//! `build_view` reads `&g.rec[k]` sequentially instead of gathering
//! `world.recs[slot]` randomly; `slot_to_grid` is filled during scatter.
//!
//! Only occupied cells are touched (`O(occupied)`, not 160,000):
//! per-cell metadata (`len`/`off`/`cursor`/`gen`, packed in `CellMeta`
//! so one cache line serves count+prefix+scatter for a cell) uses a
//! generation tag instead of a clear pass — a cell counts as empty
//! when `gen != grid.gen`. Counting is parallelised by cell range
//! (each worker owns disjoint cells, so no merge and no contention;
//! its dirty list is in ascending cell order), the prefix sum runs
//! over `dirty` only, and `build_view` scans per cell via `off`/`len`,
//! so offsets need not be monotonic across the whole 400x400 grid.

use super::types::*;
use rayon::prelude::*;
use tide::proto::STATE_RECORD;

impl super::World {
    pub fn encode_and_grid(&mut self) {
        let n = self.alive.len();
        // The unchecked/prefetch accesses below (and the raw-pointer
        // fused pass) require every slot array to cover all n slots,
        // as the lockstep pushes in add_player maintain. Assert it so
        // a caller that shrinks a public Vec panics (as the checked
        // indexing did) instead of reading out of bounds.
        assert!(
            self.ids.len() >= n
                && self.xs.len() >= n
                && self.ys.len() >= n
                && self.states.len() >= n
                && self.prev_states.len() >= n
                && self.bob.len() >= n
                && self.changed.len() >= n
                && self.chat_idx.len() >= n
                && self.grid.cells.len() >= GRID * GRID,
            "encode_and_grid: slot arrays shorter than alive (n={n})"
        );
        let gr = &mut self.grid;
        if gr.slot_cell.len() < n {
            gr.slot_cell.resize(n, 0);
        }
        gr.gen = gr.gen.wrapping_add(1);
        if gr.gen == 0 {
            // Generation wrapped (once per 4B ticks): reset stale tags,
            // then restart at 1 — gen 0 stays reserved for empty cells,
            // so first-touch detection (meta.gen != gen) still fires.
            gr.cells.fill(CellMeta::default());
            gr.gen = 1;
        }
        let gen = gr.gen;
        gr.dirty.clear();
        gr.chat_speakers.clear();
        gr.active_bobbers = 0;

        // Step 1: serial slot pass — changed flags, slot_cell, chat
        // speakers, active bobbers. All slot arrays have length n
        // (pushed in lockstep by add_player); cell < GRID*GRID by
        // cell_xy clamping, and cell < cells.len() by construction.
        let has_chats = !self.chats.is_empty();
        let mut nalive = 0usize;
        for i in 0..n {
            #[cfg(target_arch = "x86_64")]
            if i + 32 < n {
                // SAFETY: j < n, every slot array has length n.
                unsafe {
                    use std::arch::x86_64::_mm_prefetch;
                    let j = i + 32;
                    _mm_prefetch(self.alive.as_ptr().add(j) as *const i8, 0);
                    _mm_prefetch(self.xs.as_ptr().add(j) as *const i8, 0);
                    _mm_prefetch(self.ys.as_ptr().add(j) as *const i8, 0);
                    _mm_prefetch(self.states.as_ptr().add(j) as *const i8, 0);
                    _mm_prefetch(self.prev_states.as_ptr().add(j) as *const i8, 0);
                    _mm_prefetch(self.bob.as_ptr().add(j) as *const i8, 0);
                    _mm_prefetch(self.changed.as_ptr().add(j) as *const i8, 0);
                }
            }
            if !self.alive[i] {
                continue;
            }
            let ch = self.states[i] != self.prev_states[i];
            self.changed[i] = ch;
            self.prev_states[i] = self.states[i];
            let (x, y) = (self.xs[i], self.ys[i]);
            if self.bob[i] != (0, 0) {
                gr.active_bobbers += 1;
            }
            let (cx, cy) = cell_xy(x, y);
            let cell = (cy * GRID + cx) as u32;
            if has_chats && self.chat_idx[i] != NONE {
                gr.chat_speakers.push((i, x, y, cell));
            }
            gr.slot_cell[i] = cell;
            nalive += 1;
        }

        if gr.chat_speakers.len() > 1 {
            // Ascending cell order lets build_view binary-search the
            // speakers whose cells intersect its AOI disc instead of
            // scanning every speaker per viewer.
            gr.chat_speakers.sort_unstable_by_key(|s| s.3);
        }

        // Step 2: parallel counting by cell range. Worker t owns cells
        // [t*range, (t+1)*range) of the 160k grid, scans the slot_cell
        // stream (cache-resident from step 1) and counts only its own
        // cells — no locks, no merge; per-worker dirty lists ascend by
        // cell and concatenate into one ascending `dirty`.
        let nth = rayon::current_num_threads().max(1);
        let total_cells = (GRID * GRID) as u32;
        let range = total_cells.div_ceil(nth as u32).max(1);
        let slot_cell: &[u32] = &gr.slot_cell[..n];
        let alive: &[bool] = &self.alive[..n];
        // SAFETY: disjoint cell ranges per worker; each worker writes
        // only metas in its range, reads slot_cell/alive immutably.
        // Address passed as usize so the closure is Send.
        let cells_ptr = gr.cells.as_mut_ptr() as usize;
        let dirty_parts: Vec<Vec<u32>> = (0..nth)
            .into_par_iter()
            .map(|t| {
                let lo = (t as u32) * range;
                let hi = ((t + 1) as u32 * range).min(total_cells);
                let mut mine: Vec<u32> = Vec::new();
                if lo < hi {
                    let cells = cells_ptr as *mut CellMeta;
                    for i in 0..slot_cell.len() {
                        if !alive[i] {
                            continue;
                        }
                        let cell = slot_cell[i];
                        if cell >= lo && cell < hi {
                            // SAFETY: cell in [lo,hi) ⊆ [0,cells.len()).
                            unsafe {
                                let meta = &mut *cells.add(cell as usize);
                                if meta.gen != gen {
                                    meta.gen = gen;
                                    meta.len = 0;
                                    mine.push(cell);
                                }
                                meta.len += 1;
                            }
                        }
                    }
                }
                mine
            })
            .collect();
        for part in dirty_parts {
            gr.dirty.extend_from_slice(&part);
        }

        // Step 3: prefix-sum over dirty cells only, then scatter slots
        // (filling slot_to_grid, indexed by slot so sized to n).
        let mut off = 0u32;
        for &c in &gr.dirty {
            let meta = &mut gr.cells[c as usize];
            meta.off = off;
            meta.cursor = off;
            off += meta.len;
        }
        debug_assert_eq!(off as usize, nalive);
        gr.items.resize(nalive, 0);
        gr.slot_to_grid.resize(n, 0);
        for i in 0..n {
            if self.alive[i] {
                let meta = &mut gr.cells[gr.slot_cell[i] as usize];
                let at = meta.cursor;
                meta.cursor += 1;
                gr.items[at as usize] = i as u32;
                gr.slot_to_grid[i] = at;
            }
        }

        // Step 4: fused pass over grid order k (parallel), reading slot
        // q = items[k] once and writing every payload array.
        gr.px.resize(nalive, 0.0);
        gr.py.resize(nalive, 0.0);
        gr.gid.resize(nalive, 0);
        gr.fl.resize(nalive, 0);
        gr.rec.resize(nalive, [0; STATE_RECORD]);
        let tick = self.tick;
        let (ids, xs, ys, states, changed, bob) =
            (&self.ids, &self.xs, &self.ys, &self.states, &self.changed, &self.bob);
        // SAFETY: par_iter().enumerate() invokes the closure exactly once
        // per k, so raw writes to distinct k are disjoint; q = items[k]
        // is a live slot (< n, the length of every slot array read).
        let px_ptr = gr.px.as_mut_ptr() as usize;
        let py_ptr = gr.py.as_mut_ptr() as usize;
        let gid_ptr = gr.gid.as_mut_ptr() as usize;
        let fl_ptr = gr.fl.as_mut_ptr() as usize;
        let rec_ptr = gr.rec.as_mut_ptr() as usize;
        gr.items
            .par_iter()
            .enumerate()
            .for_each(|(k, &q)| {
                let q = q as usize;
                unsafe {
                    let id = *ids.get_unchecked(q);
                    *px_ptr_as(px_ptr, k) = *xs.get_unchecked(q);
                    *px_ptr_as(py_ptr, k) = *ys.get_unchecked(q);
                    *px_ptr_as(gid_ptr, k) = id;
                    let r = rec_ptr_as(rec_ptr, k);
                    std::ptr::copy_nonoverlapping(id.to_le_bytes().as_ptr(), r, 4);
                    std::ptr::copy_nonoverlapping(xs.get_unchecked(q).to_le_bytes().as_ptr(), r.add(4), 4);
                    std::ptr::copy_nonoverlapping(ys.get_unchecked(q).to_le_bytes().as_ptr(), r.add(8), 4);
                    *r.add(12) = *states.get_unchecked(q);
                    let mut f = 0u8;
                    if *changed.get_unchecked(q) {
                        f |= FL_CHANGED;
                    }
                    if *bob.get_unchecked(q) != (0, 0) {
                        f |= FL_BOB;
                    }
                    if tick.wrapping_add(id) % FAR_EVERY == 0 {
                        f |= FL_DUE;
                    }
                    *px_ptr_as(fl_ptr, k) = f;
                }
            });
    }
}

#[inline(always)]
unsafe fn px_ptr_as<T>(ptr: usize, k: usize) -> *mut T {
    (ptr as *mut T).add(k)
}

#[inline(always)]
unsafe fn rec_ptr_as(ptr: usize, k: usize) -> *mut u8 {
    (ptr as *mut [u8; STATE_RECORD]).add(k) as *mut u8
}
