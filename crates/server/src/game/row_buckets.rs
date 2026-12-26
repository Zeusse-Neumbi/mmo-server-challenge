//! V5-2.2c Row-Chord contiguous slice AOI (`TIDE_AOI=chord`): L2-resident
//! `cell_start` prefix sum (400x400+1 u32 = 640 KB) built in `O(dirty)`,
//! plus tiny `fresh_k` and `row_has_bob`; each row walks one contiguous
//! `push_span_cell(b, c)` with loop-hoisted AVX2 on the slivers.

use super::aoi::{Mode, Viewer};
use super::history::*;
use super::simd::{for_each_both_mask, for_each_disc_mask};
use super::types::*;
use std::sync::OnceLock;
use tide::terrain::WORLD;

const EPS: f32 = 0.05;
const MOVED: f32 = 20.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AoiMode { Cells, Chord }

/// `"cells"` -> `Cells`; `"chord"`/legacy `"row_buckets"`/unset -> `Chord`.
pub fn parse_aoi_mode(raw: Option<&str>) -> AoiMode {
    match raw.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
        Some("cells") => AoiMode::Cells,
        _ => AoiMode::Chord,
    }
}

/// Process-wide toggle, resolved once from `TIDE_AOI`.
pub fn aoi_mode() -> AoiMode {
    static M: OnceLock<AoiMode> = OnceLock::new();
    *M.get_or_init(|| parse_aoi_mode(std::env::var("TIDE_AOI").ok().as_deref()))
}

/// Row-chord index on `Grid`, rewritten in place every tick.
pub struct RowBuckets {
    pub(super) cell_start: Vec<u32>, // GRID*GRID+1 prefix offsets
    pub(super) row_off: Vec<u32>,    // [gy]..[gy+1] = row gy grid range
    pub(super) fresh_k: Vec<u32>,    // grid indices of spawns in last 4 ticks
    pub(super) fresh_x: Vec<f32>, pub(super) fresh_y: Vec<f32>,
    pub(super) row_has_bob: Vec<bool>, // len GRID
    pub(super) row_has_jump: Vec<bool>, // moved >20u in 4 ticks (tests)
}

impl RowBuckets {
    pub fn new() -> Self { RowBuckets {
        cell_start: vec![0; GRID * GRID + 1], row_off: vec![0; GRID + 1],
        fresh_k: Vec::new(), fresh_x: Vec::new(), fresh_y: Vec::new(),
        row_has_bob: vec![false; GRID], row_has_jump: vec![false; GRID],
    } }

    /// Prefix offsets from row-major `dirty` in `O(dirty)`, plus fresh/bob lists.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn rebuild(&mut self, dirty: &[u32], cells: &[CellMeta], cell_fl: &[u8], items_len: usize,
        join_tick: &[u32], px: &[f32], py: &[f32], prev4_x: &[f32], prev4_y: &[f32], tick: u32) {
        self.row_has_bob.fill(false); self.row_has_jump.fill(false);
        self.row_off[0] = 0;
        let (mut gy, mut di) = (0usize, 0usize);
        while di < dirty.len() {
            let (row, row_start) = (dirty[di] as usize / GRID, cells[dirty[di] as usize].off);
            while gy < row { self.row_off[gy + 1] = row_start; gy += 1; }
            let mut dj = di;
            while dj < dirty.len() && dirty[dj] as usize / GRID == row { dj += 1; }
            let (base, mut cur_col, mut cur_off) = (row * GRID, 0usize, row_start);
            for &cell in &dirty[di..dj] {
                let (c, cx) = (cell as usize, cell as usize % GRID);
                let meta = &cells[c];
                self.cell_start[base + cur_col..base + cx].fill(cur_off);
                cur_off = meta.off + meta.len;
                self.cell_start[base + cx] = meta.off; self.cell_start[base + cx + 1] = cur_off;
                cur_col = cx + 1;
                if cell_fl[c] & FL_BOB != 0 { self.row_has_bob[row] = true; }
            }
            self.cell_start[base + cur_col..base + GRID + 1].fill(cur_off);
            self.row_off[row + 1] = cur_off;
            (gy, di) = (row + 1, dj);
        }
        while gy < GRID { self.row_off[gy + 1] = items_len as u32; gy += 1; }
        self.fresh_k.clear(); self.fresh_x.clear(); self.fresh_y.clear();
        let (cutoff, moved2) = (tick.wrapping_sub(4), (MOVED + EPS) * (MOVED + EPS));
        for k in 0..items_len {
            if spawned_after(join_tick[k], cutoff, 4) {
                self.fresh_k.push(k as u32); self.fresh_x.push(px[k]); self.fresh_y.push(py[k]);
            } else if tick >= 4 {
                let (dx, dy) = (px[k] - prev4_x[k], py[k] - prev4_y[k]);
                if dx * dx + dy * dy > moved2 { self.row_has_jump[cell_xy(px[k], py[k]).1] = true; }
            }
        }
    }
}

/// Exact `(a, b, c, d)` slices for circle `(cx, cy, r)` row `gy`:
/// `[a,d)` outer disc cells, `[b,c)` cells wholly inside `inner`.
fn spans(rb: &RowBuckets, gy: usize, cx: f32, cy: f32, r: f32, inner: f32) -> (u32, u32, u32, u32) {
    let (ry0, ry1) = (gy as f32 * CELL, (gy + 1) as f32 * CELL);
    let (base, cs, empty) = (gy * GRID, &rb.cell_start, rb.cell_start[gy * GRID]);
    let dy_n = if cy < ry0 { ry0 - cy } else if cy > ry1 { cy - ry1 } else { 0.0 };
    if dy_n > r + EPS { return (empty, empty, empty, empty); }
    let w = (r * r - dy_n * dy_n).max(0.0).sqrt();
    let (xl, xr) = (cx - w - EPS, cx + w + EPS);
    if xl > WORLD || xr < 0.0 { return (empty, empty, empty, empty); }
    let olo = if xl <= 0.0 { 0 } else { ((xl / CELL) as usize).min(GRID - 1) };
    let ohi = if xr >= WORLD { GRID - 1 } else { ((xr / CELL) as usize).min(GRID - 1) };
    if olo > ohi { return (empty, empty, empty, empty); }
    let (a, d) = (cs[base + olo], cs[base + ohi + 1]);
    let (ri, dy_f) = (inner - EPS, (cy - ry0).abs().max((cy - ry1).abs()));
    let inner_cols = if ri <= 0.0 || dy_f > ri { None } else {
        let w = (ri * ri - dy_f * dy_f).max(0.0).sqrt();
        let (l, rr) = (cx - w + EPS, cx + w - EPS);
        if l > WORLD || rr < 0.0 || l > rr { None } else {
            let lo = if l <= 0.0 { 0 } else { (l / CELL).ceil() as usize };
            let hf = (rr / CELL).floor() - 1.0;
            if hf < 0.0 || lo >= GRID { None } else {
                let hi = (hf as usize).min(GRID - 1);
                let (lo, hi) = (lo.max(olo), hi.min(ohi));
                if lo <= hi { Some((lo, hi)) } else { None }
            }
        }
    };
    match inner_cols {
        Some((ilo, ihi)) => (a, cs[base + ilo], cs[base + ihi + 1], d),
        None => (a, a, a, d),
    }
}

impl<'a> Viewer<'a> {
    /// Exact `cells` row fallback for rare survey/chat/delta, bobber, or jump rows.
    fn scan_cell_row(&mut self, gy: usize) {
        let (g, leave_r) = (self.c.grid, AOI + 5.0 * self.delta as f32);
        let row_range = |ccx: f32, ccy: f32, r: f32| -> (usize, usize) {
            let (ry0, ry1) = (gy as f32 * CELL, (gy + 1) as f32 * CELL);
            let dy = if ccy < ry0 { ry0 - ccy } else if ccy > ry1 { ccy - ry1 } else { 0.0 };
            if dy > r { return (1, 0); }
            let hw = (r * r - dy * dy).max(0.0).sqrt();
            (cell_xy((ccx - hw).max(0.0), 0.0).0.saturating_sub(1), (cell_xy((ccx + hw).max(0.0), 0.0).0 + 1).min(GRID - 1))
        };
        let (r1, r2) = match self.mode {
            Mode::First => (row_range(self.vx, self.vy, AOI), (1, 0)),
            Mode::Near => (row_range(self.vx, self.vy, NEAR), (1, 0)),
            Mode::Survey => (row_range(self.vx, self.vy, AOI), row_range(self.pvx, self.pvy, leave_r)),
        };
        let (lo, hi) = (r1.0.min(r2.0), r1.1.max(r2.1));
        for cx in lo..=hi {
            let cell = gy * GRID + cx;
            if !((cx >= r1.0 && cx <= r1.1) || (cx >= r2.0 && cx <= r2.1)) || g.cells[cell].count(g.gen) == 0 { continue; }
            match self.mode { Mode::First => self.cell_first(cx, gy), Mode::Near => self.cell_near(cx, gy), Mode::Survey => self.cell_survey(cx, gy) }
        }
    }

    /// Single-pass Row-Chord scan: same Y rows/fallbacks as `cells`.
    pub(super) fn scan_rows(&mut self) {
        let leave_r = AOI + 5.0 * self.delta as f32;
        let (ylo, yhi) = match self.mode {
            Mode::First => (self.vy - AOI, self.vy + AOI),
            Mode::Near => (self.vy - NEAR, self.vy + NEAR),
            Mode::Survey => ((self.vy - AOI).min(self.pvy - leave_r), (self.vy + AOI).max(self.pvy + leave_r)),
        };
        let (cy0, cy1) = (cell_xy(0.0, ylo.max(0.0)).1, cell_xy(0.0, yhi.max(0.0)).1);
        if self.mode == Mode::Survey && (self.delta != 4 || self.tick < 4 || self.window_chat) {
            for gy in cy0..=cy1 { self.scan_cell_row(gy); } return;
        }
        for gy in cy0..=cy1 {
            let rb = &self.c.grid.row_buckets;
            if rb.row_off[gy] >= rb.row_off[gy + 1] { continue; }
            if rb.row_has_bob[gy] || rb.row_has_jump[gy] { self.scan_cell_row(gy); continue; }
            match self.mode { Mode::First => self.chord_first(gy), Mode::Near => self.chord_near(gy), Mode::Survey => self.chord_survey(gy) }
        }
    }

    fn first_sliver(&mut self, a: u32, b: u32) {
        if a >= b { return; }
        let (g, v, a8) = (self.c.grid, self.v, a as usize);
        for_each_disc_mask(&g.px[a8..b as usize], &g.py[a8..b as usize], self.vx, self.vy, AOI2, |off, _len, mask| {
            let mut m = mask; while m != 0 {
                let kk = a8 + off + m.trailing_zeros() as usize; m &= m - 1;
                let q = g.items[kk];
                if q as usize != v { self.tl.enters.push(q); self.push_span(kk as u32, kk as u32 + 1); }
            }
        });
    }

    fn chord_first(&mut self, gy: usize) {
        let (g, (a, b, c, d)) = (self.c.grid, spans(&self.c.grid.row_buckets, gy, self.vx, self.vy, AOI, AOI));
        if a >= d { return; }
        self.first_sliver(a, b);
        if b < c {
            for &q in &g.items[b as usize..c as usize] { if q as usize != self.v { self.tl.enters.push(q); } }
            self.push_span_cell(b, c);
        }
        self.first_sliver(c, d);
    }

    fn near_sliver(&mut self, a: u32, b: u32) {
        if a >= b { return; } let (g, a8) = (self.c.grid, a as usize);
        for_each_disc_mask(&g.px[a8..b as usize], &g.py[a8..b as usize], self.vx, self.vy, NEAR2, |off, _len, mask| {
            let mut m = mask; while m != 0 {
                let kk = a8 + off + m.trailing_zeros() as usize; m &= m - 1;
                let q = g.items[kk];
                if q as usize != self.v { self.near_ent(kk as u32, q, g.gid[kk], g.fl[kk], g.join_tick[kk]); }
            }
        });
    }

    fn fresh_enters(&mut self, lo: u32, hi: u32, r2: f32) {
        if lo >= hi || self.c.grid.row_buckets.fresh_k.is_empty() { return; }
        let (g, rb) = (self.c.grid, &self.c.grid.row_buckets);
        let (i0, i1) = (rb.fresh_k.partition_point(|&k| k < lo), rb.fresh_k.partition_point(|&k| k < hi));
        for i in i0..i1 {
            if !in_disc(rb.fresh_x[i], rb.fresh_y[i], self.vx, self.vy, r2) { continue; }
            let kk = rb.fresh_k[i] as usize;
            let (q, id, join) = (g.items[kk], g.gid[kk], g.join_tick[kk]);
            if q as usize != self.v && spawned_after(join, self.prev_t, self.delta) && !self.known(q as usize, id, join, false) {
                self.tl.enters.push(q);
            }
        }
    }

    fn chord_near(&mut self, gy: usize) {
        let (a, b, c, d) = spans(&self.c.grid.row_buckets, gy, self.vx, self.vy, NEAR, NEAR);
        if a >= d { return; }
        self.near_sliver(a, b);
        if b < c { self.push_span_cell(b, c); self.fresh_enters(b, c, NEAR2); }
        self.near_sliver(c, d);
    }

    fn survey_only_prev(&mut self, a: u32, b: u32) {
        if a >= b { return; }
        let (g, v, a8) = (self.c.grid, self.v, a as usize);
        for_each_disc_mask(&g.prev4_x[a8..b as usize], &g.prev4_y[a8..b as usize], self.pvx, self.pvy, AOI2, |off, _len, mask| {
            let mut m = mask; while m != 0 {
                let kk = a8 + off + m.trailing_zeros() as usize; m &= m - 1;
                if g.items[kk] as usize != v { self.tl.leaves.push(g.gid[kk]); }
            }
        });
    }

    fn survey_only_not_prev(&mut self, a: u32, b: u32) {
        if a >= b { return; } let (g, a8) = (self.c.grid, a as usize);
        for_each_disc_mask(&g.prev4_x[a8..b as usize], &g.prev4_y[a8..b as usize], self.pvx, self.pvy, AOI2, |off, len, mask| {
            let mut m = (!mask) & ((1u32 << len) - 1); while m != 0 {
                let kk = a8 + off + m.trailing_zeros() as usize; m &= m - 1;
                let (q, id, join) = (g.items[kk], g.gid[kk], g.join_tick[kk]);
                if q as usize != self.v && (!spawned_after(join, self.prev_t, self.delta)
                    || !entered_near(self.c, self.v, q as usize, id, join, self.tick))
                { self.tl.enters.push(q); }
            }
        });
    }

    fn survey_both(&mut self, a: u32, b: u32) {
        if a >= b { return; } let (g, a8) = (self.c.grid, a as usize);
        for_each_both_mask(&g.px[a8..b as usize], &g.py[a8..b as usize], &g.prev4_x[a8..b as usize], &g.prev4_y[a8..b as usize],
            self.vx, self.vy, self.pvx, self.pvy, AOI2, |off, _len, mn, mp| {
                let mut todo = mn | mp; while todo != 0 {
                    let (bit, kk) = (todo.trailing_zeros() as usize, a8 + off + todo.trailing_zeros() as usize);
                    todo &= todo - 1; let (q, id) = (g.items[kk], g.gid[kk]);
                    if (mn >> bit) & 1 == 1 {
                        self.survey_in_ent(kk as u32, q, id, g.fl[kk], g.join_tick[kk], (mp >> bit) & 1 == 1);
                    } else {
                        self.survey_leave_ent(q, id, g.join_tick[kk], true);
                    }
                }
            });
    }

    fn chord_survey(&mut self, gy: usize) {
        let rb = &self.c.grid.row_buckets;
        let ((a, b, c, d), (fa, sa, sb, fb)) = (spans(rb, gy, self.vx, self.vy, AOI, AOI), spans(rb, gy, self.pvx, self.pvy, AOI + MOVED, AOI - MOVED));
        if a == d { self.survey_only_prev(fa, fb); return; }
        self.survey_only_prev(fa, a);
        self.survey_both(a, b);
        self.survey_only_not_prev(b, c.min(sa));
        if b < c { self.push_span_cell(b, c); }
        self.survey_only_not_prev(b.max(sb), c);
        self.fresh_enters(b.max(sa), c.min(sb), AOI2);
        self.survey_both(c, d);
        self.survey_only_prev(d, fb);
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
        assert_eq!(parse_aoi_mode(None), AoiMode::Chord);
        assert_eq!(parse_aoi_mode(Some("cells")), AoiMode::Cells);
        assert_eq!(parse_aoi_mode(Some("CELLS")), AoiMode::Cells);
        assert_eq!(parse_aoi_mode(Some("bad")), AoiMode::Chord);
        assert_eq!(parse_aoi_mode(Some("  Cells\t")), AoiMode::Cells);
        assert_eq!(parse_aoi_mode(Some("chord")), AoiMode::Chord);
        assert_eq!(parse_aoi_mode(Some("  CHORD\t")), AoiMode::Chord);
        assert_eq!(parse_aoi_mode(Some("row_buckets")), AoiMode::Chord);
        assert_eq!(parse_aoi_mode(Some("  Row_Buckets\t")), AoiMode::Chord);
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
                assert_eq!(w.grid.row_buckets.row_off[GRID], w.grid.items.len() as u32);
                assert_eq!(*w.grid.row_buckets.cell_start.last().unwrap(), w.grid.items.len() as u32);
                assert!(w.grid.row_buckets.row_off.windows(2).all(|p| p[0] <= p[1]), "row offsets monotonic");
            }
            for &v in &all {
                if !w.alive[v] { continue; }
                let saved = (w.views[v].phase, w.views[v].last_survey_tick, w.views[v].last_survey_x, w.views[v].last_survey_y);
                let (mut keep, mut results) = (None, Vec::new());
                for mode in [AoiMode::Cells, AoiMode::Chord] {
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
                assert_eq!(results[0], results[1], "tick {t} viewer {v} row-chord diverge from cells");
            }
            w.end_tick();
        }
    }
}
