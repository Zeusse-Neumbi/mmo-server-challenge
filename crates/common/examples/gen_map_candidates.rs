//! Generates deterministic map candidates for the peak-flattening experiment
//! (E4.2, issue #47) and validates every legal/map rule offline.
//!
//!   cargo run -p tide --release --example gen_map_candidates
//!   cargo run -p tide --release --example gen_map_candidates -- --out /tmp/opencode/e42
//!
//! Writes `<out>/candidates/<name>.txt` (3-5 maps), `<out>/summary.md` and
//! `<out>/summary.json`. Default out is the experiment directory
//! `research/experiments/0038-e4-2-map-candidates`.
//!
//! Every candidate starts from the shipped 9-atoll map
//! (`archipelago::map_with(7)`: 9 Reef Atolls, `free 3`, `hotspot 2`) and one
//! deterministic, bounded SplitMix64 transform adds coral wall cells ('0'):
//!
//! | candidate | seed | single variable |
//! |---|---|---|
//! | `walled-2gates` | 4701 | ring wall around every atoll, gates N+S |
//! | `walled-4gates` | 4702 | same ring, gates N+E+S+W (gate count) |
//! | `channels` | 4703 | two world-wide channel walls, 3 staggered gaps each |
//! | `asym-gates` | 4704 | ring wall, 2 gates per atoll drawn per atoll |
//!
//! Atoll cells are never touched. Each map must pass
//! `TerrainMap::validate()` (blocked <= 20%, connected, no dead 10x10 window,
//! free 3 / hotspot 2, layer 0 free, hotspot cells exist, free-layer
//! connectivity) and a 1,000-seed `HotspotPath` scan (period-0 snap fallback,
//! later fallbacks, jump min/mean/max), mirroring `gen_archipelago`.
//!
//! Note: a map with blocked cells does not satisfy `is_archipelago_map`
//! (that detector requires zero blocked cells). E4.3 must force the ruleset
//! with `TIDE_RULES=archipelago` when benchmarking a candidate.

use std::fmt::Write as _;
use std::path::PathBuf;
use tide::archipelago::{self, FREE_MASK, HOTSPOT_MASK, ORIGINS, SQUARE_CELLS};
use tide::core::HotspotPath;
use tide::map::{MapStats, TerrainMap};
use tide::rng::SplitMix64;

/// Width of a carved gate, in cells.
const GATE_W: usize = 3;
/// Ring wall distance outside an atoll square, in cells (250 u).
const RING_OFF: usize = 10;
/// Seeds and periods per seed for the HotspotPath scan (mirrors gen_archipelago).
const SEEDS: u64 = 1000;
const PERIODS: usize = 15;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Side {
    N,
    E,
    S,
    W,
}

#[derive(Clone, Copy, Debug)]
enum Kind {
    Ring2,
    Ring4,
    Channels,
    AsymRing,
}

#[derive(Clone, Copy, Debug)]
struct Spec {
    name: &'static str,
    seed: u64,
    kind: Kind,
    params: &'static str,
}

fn specs() -> [Spec; 4] {
    [
        Spec { name: "walled-2gates", seed: 4701, kind: Kind::Ring2, params: "ring d=10, 2 gates (N,S), gate w=3" },
        Spec { name: "walled-4gates", seed: 4702, kind: Kind::Ring4, params: "ring d=10, 4 gates (N,E,S,W), gate w=3" },
        Spec { name: "channels", seed: 4703, kind: Kind::Channels, params: "2 full-width walls at rows 128/248, 3 gaps w=3 each" },
        Spec { name: "asym-gates", seed: 4704, kind: Kind::AsymRing, params: "ring d=10, 2 gates/atoll drawn (side,pos), gate w=3" },
    ]
}

/// The shipped 9-atoll map this experiment starts from.
fn base_map() -> TerrainMap {
    archipelago::map_with(SQUARE_CELLS)
}

/// Recompute the derived fields (layers/open) after mutating `cells` directly.
fn finalize(mut m: TerrainMap) -> TerrainMap {
    let (free, hot) = (m.free, m.hot);
    let cells = std::mem::take(&mut m.cells);
    TerrainMap::from_cells(cells).with_layers(free, hot)
}

#[inline]
fn wall(m: &mut TerrainMap, c: usize, r: usize) {
    m.cells[r * m.grid + c] = 0;
}

#[inline]
fn open(m: &mut TerrainMap, c: usize, r: usize) {
    if m.cells[r * m.grid + c] == 0 {
        m.cells[r * m.grid + c] = 1;
    }
}

/// Carve a `GATE_W`-wide opening centred on `pos` along `side` of the
/// rectangle (c0, r0)..=(c1, r1). `pos` is reduced modulo the side length.
fn carve_gate(m: &mut TerrainMap, c0: usize, r0: usize, c1: usize, r1: usize, side: Side, pos: usize) {
    let len = c1 - c0 + 1; // square ring: same length on every side
    let p = pos % len;
    let lo = p.saturating_sub(GATE_W / 2);
    let hi = (p + GATE_W / 2).min(len - 1);
    for i in lo..=hi {
        match side {
            Side::N => open(m, c0 + i, r0),
            Side::S => open(m, c0 + i, r1),
            Side::W => open(m, c0, r0 + i),
            Side::E => open(m, c1, r0 + i),
        }
    }
}

/// One-cell-thick square wall `RING_OFF` cells outside the atoll at
/// (ox, oy), with the given gates carved back open.
fn ring_wall(m: &mut TerrainMap, ox: usize, oy: usize, gates: &[(Side, usize)]) {
    let (c0, r0) = (ox - RING_OFF, oy - RING_OFF);
    let (c1, r1) = (ox + SQUARE_CELLS - 1 + RING_OFF, oy + SQUARE_CELLS - 1 + RING_OFF);
    for c in c0..=c1 {
        wall(m, c, r0);
        wall(m, c, r1);
    }
    for r in r0..=r1 {
        wall(m, c0, r);
        wall(m, c1, r);
    }
    for &(side, pos) in gates {
        carve_gate(m, c0, r0, c1, r1, side, pos);
    }
}

/// Two full-width horizontal walls between the atoll rows, each with three
/// staggered gaps. A gap keeps the world connected on both sides.
fn channel_walls(m: &mut TerrainMap, seed: u64) {
    let mut rng = SplitMix64(seed);
    let g = m.grid;
    for &origin in ORIGINS.iter().skip(1) {
        // midway between the previous atoll row and this one
        let row = origin - 60;
        let mut gaps = [0usize; 3];
        for gap in &mut gaps {
            *gap = 40 + rng.below(320) as usize;
        }
        gaps.sort_unstable();
        for c in 0..g {
            let in_gap = gaps.iter().any(|&p| c.abs_diff(p) <= GATE_W / 2);
            if !in_gap && m.cells[row * g + c] != 0 {
                wall(m, c, row);
            }
        }
    }
}

fn build(spec: &Spec) -> TerrainMap {
    let mut m = base_map();
    let mut rng = SplitMix64(spec.seed);
    match spec.kind {
        Kind::Ring2 | Kind::Ring4 | Kind::AsymRing => {
            for &oy in &ORIGINS {
                for &ox in &ORIGINS {
                    let len = (SQUARE_CELLS - 1 + 2 * RING_OFF) as u32 + 1;
                    let gates: Vec<(Side, usize)> = match spec.kind {
                        Kind::Ring2 => vec![(Side::N, len as usize / 2), (Side::S, len as usize / 2)],
                        Kind::Ring4 => vec![
                            (Side::N, len as usize / 2),
                            (Side::E, len as usize / 2),
                            (Side::S, len as usize / 2),
                            (Side::W, len as usize / 2),
                        ],
                        Kind::AsymRing => {
                            let mut sides = [Side::N, Side::E, Side::S, Side::W];
                            for j in (1..4).rev() {
                                let k = rng.below(j as u32 + 1) as usize;
                                sides.swap(j, k);
                            }
                            let p0 = rng.below(len) as usize;
                            let p1 = rng.below(len) as usize;
                            vec![(sides[0], p0), (sides[1], p1)]
                        }
                        Kind::Channels => unreachable!(),
                    };
                    ring_wall(&mut m, ox, oy, &gates);
                }
            }
        }
        Kind::Channels => channel_walls(&mut m, spec.seed),
    }
    finalize(m)
}

fn is_cell_centre(x: f64, y: f64) -> bool {
    let cell_centre = |v: f64| (v / 25.0 - 0.5).fract().abs() < 1e-9;
    cell_centre(x) && cell_centre(y)
}

/// Aggregate HotspotPath scan over `SEEDS` seeds x `PERIODS` periods.
#[derive(Clone, Copy, Debug)]
struct HotStats {
    p0_fallback: u32,
    rest_fallback: u32,
    rest_n: u64,
    jump_min: f64,
    jump_sum: f64,
    jump_max: f64,
    jumps: u64,
}

impl HotStats {
    fn scan(map: &TerrainMap) -> Self {
        let mut h = HotStats { p0_fallback: 0, rest_fallback: 0, rest_n: 0, jump_min: f64::INFINITY, jump_sum: 0.0, jump_max: 0.0, jumps: 0 };
        for seed in 0..SEEDS {
            let mut p = HotspotPath::new(seed, map);
            if is_cell_centre(p.x, p.y) {
                h.p0_fallback += 1;
            }
            for _ in 1..PERIODS {
                let (x0, y0) = (p.x, p.y);
                p.advance(map);
                let d = ((p.x - x0).powi(2) + (p.y - y0).powi(2)).sqrt();
                h.jump_min = h.jump_min.min(d);
                h.jump_max = h.jump_max.max(d);
                h.jump_sum += d;
                h.jumps += 1;
                h.rest_n += 1;
                if is_cell_centre(p.x, p.y) {
                    h.rest_fallback += 1;
                }
            }
        }
        h
    }
    fn mean(&self) -> f64 {
        self.jump_sum / self.jumps.max(1) as f64
    }
    fn p0_pct(&self) -> f64 {
        100.0 * self.p0_fallback as f64 / SEEDS as f64
    }
    fn rest_pct(&self) -> f64 {
        100.0 * self.rest_fallback as f64 / self.rest_n.max(1) as f64
    }
}

/// FNV-1a over the map text: a cheap identity for the determinism check.
fn fnv1a(bytes: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in bytes {
        h ^= b as u64;
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
    h
}

struct Row {
    name: String,
    seed: Option<u64>,
    params: String,
    stats: MapStats,
    blocked_pct: f64,
    atoll_cells: usize,
    hot_cells: usize,
    hot: HotStats,
    hash: String,
    deterministic: bool,
}

impl Row {
    fn measure(name: &str, seed: Option<u64>, params: &str, m: &TerrainMap) -> Result<Self, Vec<String>> {
        let stats = m.validate()?;
        let text = m.to_text();
        let parsed = TerrainMap::parse(&text).expect("generated map must parse");
        assert_eq!(parsed, *m, "{name}: text round-trip must be exact");
        let again = TerrainMap::parse(&m.to_text()).unwrap();
        let deterministic = again == *m && m.to_text() == text;
        Ok(Row {
            name: name.to_string(),
            seed,
            params: params.to_string(),
            blocked_pct: 100.0 * stats.blocked_share(),
            atoll_cells: m.cells.iter().filter(|&&c| c == 3).count(),
            hot_cells: (0..m.cells.len()).filter(|&i| m.is_hot(i)).count(),
            hot: HotStats::scan(m),
            hash: format!("{:016x}", fnv1a(text.as_bytes())),
            deterministic,
            stats,
        })
    }

    fn json(&self) -> serde_json::Value {
        serde_json::json!({
            "name": self.name,
            "seed": self.seed,
            "params": self.params,
            "validate": {
                "ok": true,
                "layers": self.stats.layers,
                "blocked": self.stats.blocked,
                "cells": self.stats.cells,
                "states": self.stats.states,
                "blocked_pct": self.blocked_pct,
            },
            "counts": {
                "atoll_cells": self.atoll_cells,
                "hotspot_cells": self.hot_cells,
            },
            "hotspot": {
                "seeds": SEEDS,
                "periods_per_seed": PERIODS,
                "p0_fallback": self.hot.p0_fallback,
                "p0_fallback_pct": self.hot.p0_pct(),
                "rest_fallback": self.hot.rest_fallback,
                "rest_pct": self.hot.rest_pct(),
                "jumps": self.hot.jumps,
                "jump_min": self.hot.jump_min,
                "jump_mean": self.hot.mean(),
                "jump_max": self.hot.jump_max,
            },
            "map_fnv1a": self.hash,
            "deterministic": self.deterministic,
        })
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut out: Option<PathBuf> = None;
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--out" => {
                i += 1;
                out = args.get(i).map(PathBuf::from);
            }
            other => {
                eprintln!("gen_map_candidates: unknown arg {other:?} (usage: [--out DIR])");
                std::process::exit(64);
            }
        }
        i += 1;
    }
    let out = out.unwrap_or_else(|| PathBuf::from("research/experiments/0038-e4-2-map-candidates"));
    let cand_dir = out.join("candidates");
    std::fs::create_dir_all(&cand_dir).unwrap_or_else(|e| panic!("{}: {e}", cand_dir.display()));

    // current shipped map as the baseline row
    let baseline = base_map();
    let base_row = Row::measure("current-archipelago", None, "shipped archipelago::map_with(7)", &baseline)
        .unwrap_or_else(|e| panic!("baseline invalid: {e:?}"));
    let mut rows = Vec::new();
    for spec in &specs() {
        let m = build(spec);
        let mut row = Row::measure(spec.name, Some(spec.seed), spec.params, &m).unwrap_or_else(|e| panic!("{}: invalid candidate: {e:?}", spec.name));
        row.deterministic &= m.to_text() == build(spec).to_text();
        // Hard invariants: 9 intact atolls, free 3 / hotspot 2, bounded blocked.
        assert_eq!((m.free, m.hot), (FREE_MASK, HOTSPOT_MASK), "{}: free/hot changed", spec.name);
        assert_eq!(row.atoll_cells, 9 * SQUARE_CELLS * SQUARE_CELLS, "{}: atoll cells changed", spec.name);
        assert_eq!(row.hot_cells, 9 * SQUARE_CELLS * SQUARE_CELLS, "{}: hotspot cells changed", spec.name);
        assert!(row.blocked_pct <= 20.0, "{}: blocked {:.2}% > 20%", spec.name, row.blocked_pct);
        assert!(row.deterministic, "{}: not deterministic", spec.name);
        for &(_, cx, cy) in archipelago::ATOLLS.iter() {
            let cell = TerrainMap::cell_of(cx as f32, cy as f32);
            assert_eq!(m.cells[cell], 3, "{}: atoll centre {cx},{cy} not '3'", spec.name);
        }
        std::fs::write(cand_dir.join(format!("{}.txt", spec.name)), m.to_text())
            .unwrap_or_else(|e| panic!("write {}: {e}", spec.name));
        eprintln!(
            "{}: valid, {:.2}% blocked, p0 snap {:.2}%, rest fallback {:.3}%, jump {:.1}/{:.1}/{:.1}u",
            spec.name, row.blocked_pct, row.hot.p0_pct(), row.hot.rest_pct(),
            row.hot.jump_min, row.hot.mean(), row.hot.jump_max
        );
        rows.push(row);
    }

    let mut md = String::new();
    writeln!(md, "# Map candidate validation summary (E4.2, issue #47)").unwrap();
    writeln!(md).unwrap();
    writeln!(md, "Base map: `archipelago::map_with(7)` (9 atolls, `free 3`, `hotspot 2`). 400x400 cells, 25 u/cell.").unwrap();
    writeln!(md, "Hotspot scan: {SEEDS} seeds x {PERIODS} periods (mirrors `gen_archipelago`). Generated by `crates/common/examples/gen_map_candidates.rs`.").unwrap();
    writeln!(md).unwrap();
    writeln!(md, "| map | seed | params | validate | blocked | atoll '3' | hot cells | p0 snap | rest fallback | jump min/mean/max (u) | FNV-1a | deterministic |").unwrap();
    writeln!(md, "|---|---:|---|---|---:|---:|---:|---:|---:|---|---|---|").unwrap();
    for row in std::iter::once(&base_row).chain(rows.iter()) {
        writeln!(
            md,
            "| `{}` | {} | {} | valid ({} layers, {} states) | {:.2}% | {} | {} | {:.2}% | {:.3}% | {:.1} / {:.1} / {:.1} | `{}` | {} |",
            row.name,
            row.seed.map(|s| s.to_string()).unwrap_or_else(|| "—".into()),
            row.params,
            row.stats.layers,
            row.stats.states,
            row.blocked_pct,
            row.atoll_cells,
            row.hot_cells,
            row.hot.p0_pct(),
            row.hot.rest_pct(),
            row.hot.jump_min,
            row.hot.mean(),
            row.hot.jump_max,
            row.hash,
            row.deterministic,
        )
        .unwrap();
    }
    writeln!(md).unwrap();
    writeln!(md, "All candidates pass `TerrainMap::validate()`: blocked <= 20%, every (cell, layer) state connected,").unwrap();
    writeln!(md, "no fully blocked aligned 10x10 window, layer 0 free, hotspot layers free and present, free layers connected.").unwrap();
    writeln!(md, "Jumps stay exactly 3,000 u (a redraw keeps the 3,000 u circle; only the period-0 / fallback snap lands on a cell centre).").unwrap();
    writeln!(md).unwrap();
    writeln!(md, "Regenerate: `cargo run -p tide --release --example gen_map_candidates -- --out {}`", out.display()).unwrap();
    writeln!(md, "Ruleset note for E4.3: blocked cells make `is_archipelago_map()` false; force `TIDE_RULES=archipelago` when benchmarking.").unwrap();

    let summary = serde_json::json!({
        "experiment": "0038-e4-2-map-candidates",
        "issue": 47,
        "generator": "crates/common/examples/gen_map_candidates.rs",
        "base_map": "archipelago::map_with(7)",
        "grid": baseline.grid,
        "free_mask": format!("{:X}", FREE_MASK),
        "hotspot_mask": format!("{:X}", HOTSPOT_MASK),
        "seeds": SEEDS,
        "periods_per_seed": PERIODS,
        "baseline": base_row.json(),
        "candidates": rows.iter().map(Row::json).collect::<Vec<_>>(),
    });
    std::fs::write(out.join("summary.md"), md).unwrap();
    std::fs::write(out.join("summary.json"), serde_json::to_string_pretty(&summary).unwrap() + "\n").unwrap();
    eprintln!("wrote {} candidates + summary.md/summary.json to {}", rows.len(), out.display());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn candidates_are_valid_deterministic_and_well_formed() {
        for spec in &specs() {
            let m = build(spec);
            assert_eq!(m.to_text(), build(spec).to_text(), "{} must be deterministic", spec.name);
            assert_eq!(TerrainMap::parse(&m.to_text()).unwrap(), m, "{} must round-trip", spec.name);
            let stats = m.validate().unwrap_or_else(|e| panic!("{}: {e:?}", spec.name));
            assert_eq!(stats.layers, 2);
            assert!(stats.blocked_share() <= 0.20, "{}: blocked", spec.name);
            assert_eq!((m.free, m.hot), (FREE_MASK, HOTSPOT_MASK));
            assert_eq!(m.cells.iter().filter(|&&c| c == 3).count(), 9 * SQUARE_CELLS * SQUARE_CELLS);
            assert!((0..m.cells.len()).any(|i| m.is_hot(i)));
        }
    }

    #[test]
    fn hotspot_scan_is_deterministic_and_lands_on_hot_cells() {
        let m = build(&specs()[0]);
        let a = HotStats::scan(&m);
        let b = HotStats::scan(&m);
        assert_eq!(
            (a.p0_fallback, a.rest_fallback, a.jumps, a.jump_min.to_bits(), a.jump_max.to_bits()),
            (b.p0_fallback, b.rest_fallback, b.jumps, b.jump_min.to_bits(), b.jump_max.to_bits())
        );
        assert!(a.p0_pct() <= 5.0, "period-0 snap rate must stay <= 5%: {:.2}%", a.p0_pct());
        assert!((a.jump_min - 3000.0).abs() < 1e-9 && (a.jump_max - 3000.0).abs() < 1e-9);
        let mut p = HotspotPath::new(42, &m);
        for _ in 0..20 {
            assert!(m.hot_at(p.x, p.y));
            p.advance(&m);
        }
    }

    #[test]
    fn baseline_matches_the_shipped_map_scan() {
        let m = base_map();
        let h = HotStats::scan(&m);
        assert_eq!(h.p0_fallback, 28, "exp 0022 recorded 28/1000 period-0 snaps for S=7");
        assert!((h.jump_min - 3000.0).abs() < 1e-9 && (h.jump_max - 3000.0).abs() < 1e-9);
        assert_eq!(h.rest_fallback, 0);
    }
}
