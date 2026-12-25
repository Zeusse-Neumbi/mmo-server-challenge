//! V5-1.7 adaptive row buckets: crowded rows (`>= 200`) are
//! sub-sorted into `3.125 u` fine buckets; sparse rows walk
//! occupied `100 u` coarse buckets only. Population: `grid.rs`
//! Steps 3b/5b. Bucket classification: shared helpers in `cells.rs`.

use super::aoi::{Mode, Viewer};
use super::history::*;
use super::types::*;
use std::sync::OnceLock;

/// Per-row entity count at/above which a row gets the fine sub-sort.
pub const ROW_CROWD: u32 = 200;
const FINE_LEN: usize = 3201; // 400 * 8 + 1

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AoiMode {
    RowBuckets,
    Cells,
}

/// Pure parser: `"row_buckets"` (trimmed, case-insensitive) -> `RowBuckets`;
/// anything else / unset -> `Cells` (default; `row_buckets` is opt-in).
pub fn parse_aoi_mode(raw: Option<&str>) -> AoiMode {
    match raw.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
        Some("row_buckets") => AoiMode::RowBuckets,
        _ => AoiMode::Cells,
    }
}

/// Process-wide toggle, resolved once from `TIDE_AOI`.
pub fn aoi_mode() -> AoiMode {
    static M: OnceLock<AoiMode> = OnceLock::new();
    *M.get_or_init(|| parse_aoi_mode(std::env::var("TIDE_AOI").ok().as_deref()))
}

/// Row-bucket index on `Grid`, rewritten in place every tick by
/// Steps 3b/5b (buffers grow once at warmup, never per tick).
pub struct RowBuckets {
    pub(super) row_off: Vec<u32>, // [gy]..[gy+1] = row gy grid range
    pub(super) row_fine_idx: Vec<u16>, // MAX = sparse/empty, else fine slot
    pub(super) fine_slots: Vec<Vec<u32>>, // one 3201-entry array per slot
    pub(super) coarse_mask: Vec<[u64; 2]>, // sparse occupied 100u buckets
    pub(super) coarse_off: Vec<u32>, // gy*101+cb .. gy*101+cb+1
    pub(super) coarse_max_join: Vec<u32>, // gy*100+cb, occupied only
    pub(super) coarse_fl: Vec<u8>,
    pub(super) coarse_prev4_aabb: Vec<[f32; 4]>,
    pub(super) sort_tmp: Vec<u32>, pub(super) sort_out: Vec<u32>, // Step 3b scratch
}

impl RowBuckets {
    pub fn new() -> Self {
        RowBuckets {
            row_off: vec![0; GRID + 1], row_fine_idx: vec![u16::MAX; GRID], fine_slots: Vec::new(), coarse_mask: vec![[0; 2]; GRID],
            coarse_off: vec![0; GRID * 101], coarse_max_join: vec![0; GRID * 100], coarse_fl: vec![0; GRID * 100],
            coarse_prev4_aabb: vec![[0.0; 4]; GRID * 100], sort_tmp: Vec::new(), sort_out: Vec::new(),
        }
    }
}

impl<'a> Viewer<'a> {
    /// One fine/coarse bucket `[a, b)` with box `[bx0,bx1]x[ry0,ry1]`
    /// and its summary (`mj`/`fl`/`ab` of the enclosing 25u cell
    /// when crowded, of the 100u bucket itself when sparse).
    fn bucket(&mut self, a: u32, b: u32, bx0: f32, bx1: f32, ry0: f32, ry1: f32, mj: u32, fl: u8, ab: [f32; 4]) {
        match self.mode {
            Mode::First => self.bucket_first(a, b, bx0, bx1, ry0, ry1, fl),
            Mode::Near => self.bucket_near(a, b, bx0, bx1, ry0, ry1, mj, fl),
            Mode::Survey => self.bucket_survey(a, b, bx0, bx1, ry0, ry1, mj, fl, ab),
        }
    }
    /// One `3.125u` fine bucket of a crowded row (sliver scans).
    fn fine_bucket(&mut self, fine: &[u32], b: usize, gy: usize, ry0: f32) {
        let (a, b2) = (fine[b], fine[b + 1]);
        if a >= b2 { return; }
        let g = self.c.grid;
        let (cell, bx0) = (gy * GRID + (b >> 3), b as f32 * (CELL / 8.0));
        self.bucket(a, b2, bx0, bx0 + CELL / 8.0, ry0, ry0 + CELL, g.cell_max_join[cell], g.cell_fl[cell], g.cell_prev4_aabb[cell]);
    }
    /// Single-pass chord walk: same Y rows / outer bounds as
    /// the `cells` loop, over fine buckets (crowded) / coarse (sparse).
    pub(super) fn scan_rows(&mut self) {
        let g = self.c.grid;
        let rb = &g.row_buckets;
        let leave_r = AOI + 5.0 * self.delta as f32;
        let (ylo, yhi) = match self.mode {
            Mode::First => (self.vy - AOI, self.vy + AOI),
            Mode::Near => (self.vy - NEAR, self.vy + NEAR),
            Mode::Survey => ((self.vy - AOI).min(self.pvy - leave_r), (self.vy + AOI).max(self.pvy + leave_r)),
        };
        let (_, cy0) = cell_xy(0.0, ylo.max(0.0));
        let (_, cy1) = cell_xy(0.0, yhi.max(0.0));
        let row_range = |ccx: f32, ccy: f32, r: f32, gy: usize| -> (usize, usize) {
            let (ry0, ry1) = (gy as f32 * CELL, (gy + 1) as f32 * CELL);
            let dy = if ccy < ry0 { ry0 - ccy } else if ccy > ry1 { ccy - ry1 } else { 0.0 };
            if dy > r { return (1, 0); }
            let hw = (r * r - dy * dy).sqrt();
            (cell_xy((ccx - hw).max(0.0), 0.0).0.saturating_sub(1), (cell_xy((ccx + hw).max(0.0), 0.0).0 + 1).min(GRID - 1))
        };
        for gy in cy0..=cy1 {
            if rb.row_off[gy] >= rb.row_off[gy + 1] { continue; }
            let (mut lo, mut hi, mut any) = (GRID, 0usize, false);
            let discs: [(f32, f32, f32); 2] = match self.mode {
                Mode::First => [(self.vx, self.vy, AOI), (0.0, 0.0, -1.0)],
                Mode::Near => [(self.vx, self.vy, NEAR), (0.0, 0.0, -1.0)],
                Mode::Survey => [(self.vx, self.vy, AOI), (self.pvx, self.pvy, leave_r)],
            };
            for &(ccx, ccy, r) in &discs {
                if r < 0.0 { continue; }
                let (l, h) = row_range(ccx, ccy, r, gy);
                if l <= h { lo = lo.min(l); hi = hi.max(h); any = true; }
            }
            if !any { continue; }
            let ry0 = gy as f32 * CELL;
            let fine_idx = rb.row_fine_idx[gy];
            if fine_idx != u16::MAX {
                let fine = &rb.fine_slots[fine_idx as usize];
                let (b_lo, b_hi) = ((lo * 8).saturating_sub(1), ((hi + 1) * 8 + 1).min(FINE_LEN - 1));
                // Exact wholly-interior 25u range for NOW disc (box_far2-shrunk).
                let (r_now, r2_now) = match self.mode { Mode::Near => (NEAR, NEAR2), _ => (AOI, AOI2) };
                let dy = (ry0 - self.vy).max(self.vy - (ry0 + CELL)).max(0.0);
                let (mut cx_lo, mut cx_hi) = (lo, lo);
                if dy <= r_now {
                    let hw = (r_now * r_now - dy * dy).sqrt();
                    cx_lo = cell_xy((self.vx - hw).max(0.0), 0.0).0;
                    cx_hi = (cell_xy((self.vx + hw).max(0.0), 0.0).0 + 1).min(GRID);
                    while cx_lo < cx_hi && box_far2(cx_lo as f32 * CELL, (cx_lo + 1) as f32 * CELL, ry0, ry0 + CELL, self.vx, self.vy) > r2_now { cx_lo += 1; }
                    while cx_hi > cx_lo && box_far2((cx_hi - 1) as f32 * CELL, cx_hi as f32 * CELL, ry0, ry0 + CELL, self.vx, self.vy) > r2_now { cx_hi -= 1; }
                    cx_lo = cx_lo.max(lo).max(b_lo.div_ceil(8));
                    cx_hi = cx_hi.min(hi + 1).min(b_hi / 8);
                }
                // Three disjoint ranges: left sliver / interior
                // 25u cells / right sliver (empty interior = full fine scan).
                let (in_lo, in_hi) = if cx_lo < cx_hi { (cx_lo * 8, cx_hi * 8) } else { (b_hi, b_hi) };
                for b in b_lo..in_lo.min(b_hi) { self.fine_bucket(fine, b, gy, ry0); }
                if cx_lo < cx_hi {
                    let (mut run_a, mut run_b, mut run_on) = (0u32, 0u32, false);
                    for cx in cx_lo..cx_hi {
                        let cell = gy * GRID + cx;
                        let meta = &g.cells[cell];
                        if meta.count(g.gen) == 0 { continue; }
                        let (a, b) = (meta.off, meta.off + meta.len);
                        let clean = match self.mode {
                            Mode::First => g.cell_fl[cell] & FL_BOB == 0,
                            Mode::Near => !spawned_after(g.cell_max_join[cell], self.prev_t, self.delta) && g.cell_fl[cell] & FL_BOBCHANGED == 0 && (!self.bob_always || g.cell_fl[cell] & FL_BOB == 0),
                            Mode::Survey => self.delta == 4 && self.tick >= 4 && !spawned_after(g.cell_max_join[cell], self.prev_t, self.delta) && g.cell_fl[cell] & FL_BOB == 0 && box_far2(g.cell_prev4_aabb[cell][0], g.cell_prev4_aabb[cell][1], g.cell_prev4_aabb[cell][2], g.cell_prev4_aabb[cell][3], self.pvx, self.pvy) <= AOI2,
                        };
                        if clean {
                            if self.mode == Mode::First { for &q in &g.items[a as usize..b as usize] { if q as usize != self.v { self.tl.enters.push(q); } } }
                            if run_on && a == run_b { run_b = b; } else { if run_on { self.push_span_cell(run_a, run_b); } run_a = a; run_b = b; run_on = true; }
                        } else {
                            if run_on { self.push_span_cell(run_a, run_b); run_on = false; }
                            self.bucket(a, b, cx as f32 * CELL, (cx + 1) as f32 * CELL, ry0, ry0 + CELL, g.cell_max_join[cell], g.cell_fl[cell], g.cell_prev4_aabb[cell]);
                        }
                    }
                    if run_on { self.push_span_cell(run_a, run_b); }
                }
                for b in in_hi..b_hi { self.fine_bucket(fine, b, gy, ry0); }
            } else {
                let (cb_lo, cb_hi) = ((lo >> 2).saturating_sub(1), ((hi >> 2) + 1).min(99));
                for cb in cb_lo..=cb_hi {
                    if (rb.coarse_mask[gy][cb >> 6] >> (cb & 63)) & 1 == 0 { continue; }
                    let base = gy * 101 + cb;
                    let (a, b2) = (rb.coarse_off[base], rb.coarse_off[base + 1]);
                    if a >= b2 { continue; }
                    let idx = gy * 100 + cb;
                    let bx0 = cb as f32 * (CELL * 4.0);
                    self.bucket(a, b2, bx0, bx0 + CELL * 4.0, ry0, ry0 + CELL, rb.coarse_max_join[idx], rb.coarse_fl[idx], rb.coarse_prev4_aabb[idx]);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::game::tests::{ctx_of, peer};
    use std::sync::Arc;
    use tide::map::TerrainMap;

    #[test]
    fn parse_aoi_mode_table() {
        assert_eq!(parse_aoi_mode(None), AoiMode::Cells);
        assert_eq!(parse_aoi_mode(Some("cells")), AoiMode::Cells);
        assert_eq!(parse_aoi_mode(Some("CELLS")), AoiMode::Cells);
        assert_eq!(parse_aoi_mode(Some("bad")), AoiMode::Cells);
        assert_eq!(parse_aoi_mode(Some("  Cells\t")), AoiMode::Cells);
        assert_eq!(parse_aoi_mode(Some("row_buckets")), AoiMode::RowBuckets);
        assert_eq!(parse_aoi_mode(Some("ROW_BUCKETS")), AoiMode::RowBuckets);
        assert_eq!(parse_aoi_mode(Some("  Row_Buckets\t")), AoiMode::RowBuckets);
    }

    /// Differential proof vs `cells`: 2,000 uniform + 400-player
    /// hotspot row, boundaries, joins/chats/bobbers/teleports, 8 ticks.
    #[test]
    fn matches_reference_aoi_exact() {
        let mut w = World::new_seeded(7, TerrainMap::open());
        let mut all: Vec<usize> = Vec::new();
        let mut seed = 0x1234_5678_9abc_def0u64;
        let mut rnd = move || { seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (seed >> 33) as u32 };
        fn spawn(w: &mut World, all: &mut Vec<usize>, conn: u32, x: f32, y: f32) { let s = w.alive.len(); w.add_player(conn, peer(), "p"); w.xs[s] = x; w.ys[s] = y; all.push(s); }
        for i in 0..2000 { spawn(&mut w, &mut all, 10000 + i, (rnd() % 10000) as f32, (rnd() % 10000) as f32); }
        for i in 0..400u32 { spawn(&mut w, &mut all, 20000 + i, 4500.0 + (i % 250) as f32 * 4.0, 5000.0 + (i % 10) as f32); } // hotspot row gy=200
        w.xs[all[0]] = 5000.0; w.ys[all[0]] = 5000.0;
        for (s, dx, dy) in [(all[1], 150.0, 0.0), (all[2], 90.0, 120.0), (all[3], 50.0, 0.0), (all[4], 30.0, 40.0), (all[5], 151.0, 0.0)] { w.xs[s] = 5000.0 + dx; w.ys[s] = 5000.0 + dy; }
        let bcast = Arc::new(Vec::new());
        for t in 0..8u32 {
            assert_eq!(w.tick, t);
            if t > 0 {
                for &s in all.iter().take(60) { if w.alive[s] { w.xs[s] = (w.xs[s] + 217.0) % 10000.0; w.ys[s] = (w.ys[s] + 389.0) % 10000.0; } }
                for &s in all.iter().step_by(97) { if w.alive[s] { w.bob[s] = if t % 2 == 0 { (2, 1) } else { (0, 0) }; w.states[s] ^= 1; } }
                w.chats.push("hi".into());
                for &s in all.iter().step_by(211) { if w.alive[s] { w.chat_idx[s] = 0; } }
                for k in 0..5 { let s = all[100 + (t as usize) * 10 + k]; if w.alive[s] { w.remove_player(s); } }
                for k in 0..3u32 {
                    let conn = 90000 + t * 10 + k;
                    w.add_player(conn, peer(), "j");
                    let s = *w.conn_slot.get(&conn).unwrap();
                    w.xs[s] = 4900.0 + (k as f32) * 60.0; w.ys[s] = 5010.0;
                    all.push(s);
                }
            }
            w.encode_and_grid();
            if t == 0 {
                assert!(w.grid.dirty.windows(2).all(|p| p[0] < p[1]), "dirty ascending (gy, cx)");
                assert!(w.grid.row_buckets.row_fine_idx.iter().any(|&x| x != u16::MAX), "hotspot row crowded");
                assert!(w.grid.row_buckets.row_fine_idx.iter().any(|&x| x == u16::MAX), "sparse rows present");
            }
            for &v in &all {
                if !w.alive[v] { continue; }
                let saved = (w.views[v].phase, w.views[v].last_survey_tick, w.views[v].last_survey_x, w.views[v].last_survey_y);
                let (mut keep, mut results) = (None, Vec::new());
                for mode in [AoiMode::Cells, AoiMode::RowBuckets] {
                    let mut view = View { phase: saved.0, last_survey_tick: saved.1, last_survey_x: saved.2, last_survey_y: saved.3, out: Vec::new(), events: Vec::new(), rel: Default::default(), urgent_use: false };
                    let mut tl = Tl::default();
                    let n = super::super::aoi::build_view_with_mode(v, &mut view, &ctx_of(&w, &bcast), &mut tl, mode);
                    let mut enters: Vec<u32> = tl.enters.iter().map(|&q| w.ids[q as usize]).collect(); enters.sort_unstable();
                    let mut leaves = tl.leaves.clone(); leaves.sort_unstable();
                    let mut states: Vec<u32> = tl.state_spans.iter().flat_map(|&(a, b)| (a..b).map(|k| w.grid.gid[k as usize])).collect(); states.sort_unstable();
                    let mut bobs = tl.bobs.clone(); bobs.sort_by_key(|&(id, bb)| (id, bb.0, bb.1));
                    results.push((n, enters, leaves, states, bobs));
                    if mode == AoiMode::Cells { keep = Some(view); }
                }
                w.views[v] = keep.unwrap();
                assert_eq!(results[0], results[1], "tick {t} viewer {v} row-buckets diverge from cells");
            }
            w.end_tick();
        }
    }
}
