# 0038 — E4.2 Map candidate generator & validator

**Status:** decided — **kept** (offline tool + 4 valid candidates; ready for E4.3).
**Source:** leaf issue #47 (E4.2), epic #25; plan
`research/plans/06-v4-scale/04-peak-flattening-map.md` §E4.2 / §E4.3 and master
`research/plans/06-v4-scale/README.md` §2/§4.
**Bottleneck:** the hotspot-convergence fan-out/bytes peak (terrain lever). This
leaf is the offline map tool only: it makes **no CPU claim**; the CPU gate is E4.3.

**Precondition note:** E4.1 (#46, terrain-aware converge bench) was not merged at
branch-off (`origin/main` `8a22f3c`). This leaf is offline and does not depend on
the converge model, so the branch was prepared on its own; the GitHub PR is held
until E4.1 lands (per the issue instruction), then rebased and opened.

## Hypothesis (pre-registered before generation)

> Starting from the shipped 9-atoll map (`archipelago::map_with(7)`: 9 Reef
> Atolls, `free 3`, `hotspot 2`), deterministic bounded SplitMix64 wall
> transforms (ring walls with 2 or 4 gates, world-wide channel walls with
> staggered gaps, per-atoll asymmetric gates) can add coral-wall cells while
> keeping blocked ≤20%, all 9 atolls and hotspot cells intact, full
> connectivity, no dead 10×10 window, period-0 snap fallback ≤5% and jumps
> exactly 3,000 u — so at least 3 candidates are valid inputs for the E4.3
> converge-map CPU bench.

## Independent variable

Coral-wall layout only, one transform per candidate, on the same base map. All
wall cells are `'0'`; atoll cells (`'3'`) are never written.

| candidate | seed | single variable |
|---|---:|---|
| `walled-2gates` | 4701 | ring wall `d=10` cells around every atoll, gates N+S, gate width 3 |
| `walled-4gates` | 4702 | same ring, gates N+E+S+W (gate count) |
| `channels` | 4703 | two full-width horizontal walls (rows 128/248), 3 staggered gaps each, width 3 |
| `asym-gates` | 4704 | ring wall, 2 gates per atoll drawn per atoll (side + position from SplitMix64) |

Transforms are bounded: gate positions are `SplitMix64::below(len)` (ring) or
`40 + below(320)` (channel gaps); the channel rows are fixed at the midpoint
between atoll rows. Ring offset 10 cells = 250 u.

## Held constant

Base map and its atoll origins/size (`[68,188,308]`, S=7), `free 3` / `hotspot 2`,
400×400 grid at 25 u/cell, `HotspotPath` scan (1,000 seeds × 15 periods) and the
`TerrainMap::validate()` rules.

## Acceptance criteria (pre-registered)

1. Tool emits 3–5 candidate maps + `summary.md`/`summary.json`.
2. Every candidate passes `TerrainMap::validate()`: blocked ≤20%, every
   (cell, layer) state connected, no fully blocked aligned 10×10 window, layer 0
   free, hotspot layers free and present, free layers connected.
3. Every candidate keeps the 9 atolls (441 `'3'` cells), `free 3`, `hotspot 2`
   and 441 hotspot cells.
4. 1,000-seed scan: period-0 snap fallback ≤5% (baseline is 2.8%), later
   fallbacks 0%, jump distance exactly 3,000 u (min = mean = max).
5. Deterministic: two independent builds are byte-identical; map text parses
   back to an exactly equal `TerrainMap`.
6. No server runtime change and no change to shipped terrain.

## Commands

```bash
cargo run -p tide --release --example gen_map_candidates \
  -- --out research/experiments/0038-e4-2-map-candidates
cargo test --release            # runs the 3 example tests (test = true)
bash scripts/check_file_limits.sh
bash scripts/check_pr_size.sh
```

## Results

1,000 seeds × 15 periods, same scan as `gen_archipelago`:

| map | seed | validate | blocked | atoll '3' | hot cells | p0 snap | p1..14 fallback | jump min/mean/max |
|---|---:|---|---:|---:|---:|---:|---:|---|
| `current-archipelago` (baseline) | — | valid, 2 layers, 160,441 states | 0.00% | 441 | 441 | 2.80% | 0.000% | 3000.0 / 3000.0 / 3000.0 |
| `walled-2gates` | 4701 | valid, 2 layers, 159,559 states | 0.55% | 441 | 441 | 2.80% | 0.000% | 3000.0 / 3000.0 / 3000.0 |
| `walled-4gates` | 4702 | valid, 2 layers, 159,613 states | 0.52% | 441 | 441 | 2.80% | 0.000% | 3000.0 / 3000.0 / 3000.0 |
| `channels` | 4703 | valid, 2 layers, 159,659 states | 0.49% | 441 | 441 | 2.80% | 0.000% | 3000.0 / 3000.0 / 3000.0 |
| `asym-gates` | 4704 | valid, 2 layers, 159,559 states | 0.55% | 441 | 441 | 2.80% | 0.000% | 3000.0 / 3000.0 / 3000.0 |

Full machine-readable data: `summary.json`; candidate maps:
`candidates/{walled-2gates,walled-4gates,channels,asym-gates}.txt`.

Notes:
- Blocked share is 0.49–0.55%, far under the 20% cap; the state count drops
  exactly by the number of blocked layer-0 cells (atoll layer-1 states are
  untouched).
- Period-0 snap fallback is identical to the baseline 2.8% (the wall cells add
  only a negligible redraw chance; a failed draw still snaps to the nearest
  atoll cell). Later fallbacks stay 0% and jumps stay on the exact 3,000 u
  circle.
- Determinism: each candidate is built twice in the run and in the tests; map
  texts are byte-identical (FNV-1a in `summary.json`) and parse back exactly.
- **Ruleset note for E4.3:** a map with blocked cells fails
  `is_archipelago_map()` (that detector requires zero blocked cells), so the
  E4.3 bench must force `TIDE_RULES=archipelago` when using a candidate.

## Verdict

**kept** — the tool is reproducible, all four candidates pass every map rule
and the fallback/jump targets, and no runtime or shipped map changed. This
unblocks E4.3 (converge-map 20k A/B current map vs a candidate, then real-bot
`chase-hold` on seeds 42 / 567781045 / 1337 with per-period ≥65%). Suggested
candidate A is `walled-2gates` (tightest gating, strongest route desync); B/C
stay for E4.4.

## CPU bench / CSV: N/A (explained)

This leaf adds no runtime code and changes no server behaviour, so there is no
`bench_fanout`/`bench_tx` A/B and no `research/cpu_results.csv` row. The CPU
bench gate belongs to E4.3. Server-affecting checks (oracle, `tide-bot --mode
check`, fair-play audit) are likewise N/A: `crates/server` is untouched and the
new example only runs offline. `cargo clippy` reports 5 pre-existing warnings in
the library on `origin/main`; the new example is clippy-clean.

## Files / size

- `crates/common/examples/gen_map_candidates.rs` (481 lines, 3 tests)
- `crates/common/Cargo.toml` (`[[example]] test = true`, 4 lines)
- `research/experiments/0038-e4-2-map-candidates/{README.md,summary.md,summary.json,candidates/*.txt}`
- `research/INDEX.md`, `research/SESSION.md`

Changed code LOC ≈485 (≤500; map data is a data artifact).

## Rollback

Delete the example/tests and the experiment artifacts (or revert the PR); no
runtime, default or shipped-terrain change to restore
(`data/archipelago_terrain.txt` untouched).
