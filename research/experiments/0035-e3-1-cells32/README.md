# 0035 — E3.1: 32 u cells vs 25 u (CPU-bench gated)

**Status:** decided — **rejected** (CPU gate not met on converge; evidence-only PR,
0 code LOC; the 32 u prototype was built, tested and benchmarked, then reverted)
**Source:** own, leaf issue #40 (Epic 3, `research/plans/06-v4-scale/03-hotpath-cpu.md` E3.1)
**Bottleneck:** B1 fan-out scan CPU (cell metadata / grid scan work per viewer per tick)
**Numbering note:** 0034 is claimed concurrently by another worktree (tx-mode A/B in
`/tmp/opencode/0034-*`); this experiment takes **0035** at creation time. If a concurrent
branch also claims 0035, the later merge renumbers its rows/README (coordinate, never edit
old artifacts).

## Hypothesis (pre-registered before running)

> Growing the spatial cell from 25 u to 32 u (400×400 = 160,000 cells → 313×313 =
> 97,969 cells) reduces the fan-out scan phase (`scan_worker_ms_p50`) by ≥5% on the
> official converge 20k workload **and** on transit 22k, with no `total_tick_ms_p50`
> regression >2%, unchanged visibility (oracle 0 violations) and unchanged traffic
> (bytes/neighbors ±3%).

Mechanism: per viewer, the disc-hugging row scan visits ~`(2r/CELL)²·π/4` cells, so
cell-classification work scales ~1/CELL² (−39% cells at 32 u), while each cell's
per-entity exact tests grow with CELL (partial perimeter cells hold ~CELL² entities).
The scan-phase total decides which effect dominates; Hell Casino #3 ships 32 u cells.

## Independent variable

One variable: the spatial cell size.

- Baseline (A): `origin/main` `8a22f3c` export of `/tmp/opencode/e31-baseline`
  (`CELL = 25.0`, `GRID = 400`).
- Candidate (B): this branch (`CELL = 32.0`, `GRID = ceil(WORLD/CELL) = 313`;
  `crates/server/src/game/types.rs`). `GRID` is derived from `CELL` so the world
  `[0,10000]` is fully covered (`GRID*CELL >= WORLD`; a floor would leave the last
  cell wider than `CELL` and break the AOI box bounds).
- **Spawn-grid safety (required by #40):** `spawn_cells` indexes the *terrain map*,
  which stays 25 u / 400 wide. `game/mod.rs` (uniform spawn) and
  `game/casts.rs` (`archipelago_spawn`) decode it with `TERRAIN_CELL`/`TERRAIN_GRID`,
  never with `GRID`/`CELL`. New test
  `game::tests::spawns_stay_in_world_and_legal_for_layer0` asserts bounds
  `[0, WORLD]` + `allowed_at(.., LAYER_FOOT)` on open and archipelago maps
  (verified to fail if the decode uses `GRID`).

Toggle: compile-time constant (`CELL`); A/B compares two binaries, no env knob
(the plan's rollback is "restore constants via branch discard").

## Held constant

Master plan §4: same scenario/players/ticks/warmup, seed 42, same terrain
(`submissions/openwater-zeusse-neumbi/terrain.txt`), 4 workers, native release
(`RUSTFLAGS="-C target-cpu=native"`), `taskset -c 0-3`, sequential ABBA runs on
one host, governor `powersave` (recorded; CV limit <5%). Back-to-back runs are
preceded by one warmup pilot per side (not a rep) to absorb the known first-run
boost (exp 0031). No other `bench_fanout`/`bench_tx` runs (`pgrep` checked);
every bench invocation holds the host-wide lock
`flock /tmp/opencode/mmo-cpu-bench.lock` (shared 4-core host).

## Commands (pre-registered)

```bash
# Baseline tree = origin/main export (read-only copy; never edits the worktree):
rm -rf /tmp/opencode/e31-baseline && mkdir -p /tmp/opencode/e31-baseline
git archive origin/main | tar -x -C /tmp/opencode/e31-baseline

# Builds (under the host bench lock so no benchmark runs concurrently):
flock /tmp/opencode/mmo-cpu-bench.lock -c \
  'cd /tmp/opencode/e31-baseline && RUSTFLAGS="-C target-cpu=native" cargo build --release -p tide-server --example bench_fanout'
flock /tmp/opencode/mmo-cpu-bench.lock -c \
  'cd <this worktree> && RUSTFLAGS="-C target-cpu=native" cargo build --release -p tide-server --example bench_fanout'

# Warmup pilots (one per side, not reps), then ABBA x3 blocks = 6 pairs.
# converge 20k (700 ticks, warmup 40, per M0):
flock /tmp/opencode/mmo-cpu-bench.lock bash research/bench/cpu_ab.sh --pairs 3 \
  --out-dir research/runs-cpu/0035-cells32-ab-converge \
  --baseline-cmd 'taskset -c 0-3 /tmp/opencode/e31-baseline/target/release/examples/bench_fanout --players 20000 --workers 4 --terrain submissions/openwater-zeusse-neumbi/terrain.txt --seed 42 --ticks 700 --warmup 40 --scenario converge --mode pack --json > "$CPU_AB_OUT"' \
  --candidate-cmd 'taskset -c 0-3 ./target/release/examples/bench_fanout --players 20000 --workers 4 --terrain submissions/openwater-zeusse-neumbi/terrain.txt --seed 42 --ticks 700 --warmup 40 --scenario converge --mode pack --json > "$CPU_AB_OUT"' \
  --primary scan_worker_ms_p50 --direction lower --min-improvement-pct 5 \
  --guard-metric total_tick_ms_p50 --guard-max-regression-pct 2 \
  --cv-metric total_tick_ms_p50 \
  --drift-metrics avg_bytes_per_player_s,avg_neighbors \
  --out research/runs-cpu/0035-verdict-converge.json
# transit 22k (200 ticks, warmup 40, per the exp-0031 reference cell): same flags
# with --players 22000 --scenario transit --ticks 200, out-dir ...-transit.

# Conformance / correctness on the candidate tree:
cargo test --release
bash scripts/check_file_limits.sh
bash scripts/check_pr_size.sh origin/main HEAD   # <= 500 changed code LOC
```

## Acceptance criteria (from issue #40, written before the runs)

1. **CPU gate:** on CV-passing ABBA runs (≥3 blocks = 6 pairs), primary
   `scan_worker_ms_p50` (declared phase reduction, lower-better) improves
   **≥5%** median with sign consistent in ≥⌈2n/3⌉ pairs, **and**
   `total_tick_ms_p50` guard regresses ≤2%, **and** bytes/neighbors drift ≤±3%.
   Secondary diagnostics (not gating): `fanout_pack_ms_p99`, `total_tick_ms_p99`,
   `grid_ms_p50`, `late_ticks_total`, 5 s-window means.
2. **CV gate:** per-side CV <5% (powersave) on `total_tick_ms_p50`.
3. **Correctness:** `cargo test --release` green including the O(N²) zero-set
   oracle (0 violations), spawn tests on open + archipelago maps; visibility
   rules unchanged.
4. **Server-affecting checks:** `tide-bot --mode check` 25/25 CONFORMANT on both
   terrains (tidepool + archipelago/openwater); fair-play audit (no bot
   special-casing, no kernel bypass).
5. **Verdict drives action:** PASS → keep implementation (code PR, evidence
   linked). FAIL → no behavior merge: restore `CELL = 25`, evidence-only PR
   (0 code LOC) with README/CSV/INDEX/SESSION, close #40 `rejected`.

## Results

Candidate tree: commit `8acacbf` on `feat/e3-1-cells32` (CELL 32 u / GRID 313, spawn
decode on TERRAIN_*). Baseline: `origin/main` `8a22f3c` export. Native release,
cores 0–3, seed 42, submission terrain, powersave, 4 workers; every invocation
under the host bench lock (concurrent #36 benches serialized by it; shared-host
loadavg 3.7–5.4 during the session). One warmup pilot per side preceded each
ABBA set. All four ABBA attempts are retained; **attempt 1s are CV-invalid**
(host first-run boost / frequency ramp) and are not primary. Verdict JSONs in
this directory, raw runs in `research/runs-cpu/0035-*` (gitignored), meta in
`meta.txt`, 48 CSV rows in `research/cpu_results.csv`.

| Scenario | Attempt | Runner verdict | CV A/B (tot50, <5%) | Primary `scan_worker_ms_p50` A→B | Δ | signs | Guard `total_tick_ms_p50` Δ | `fanout_pack_ms_p99` Δ |
|---|---|---|---|---:|---:|---:|---:|---:|---:|
| converge 20k ×700 | 1 | INCONCLUSIVE (CV) | 9.30% / 1.19% ✗ | 87.84 → 84.38 ms | **−3.93%** | 5/6 | −2.87% | −2.65% |
| converge 20k ×700 | 2 | **NO-WIN** | 3.21% / 3.52% ✓ | 89.91 → 86.46 ms | **−3.84%** | 6/6 | −3.38% | **+2.09%** |
| transit 22k ×200 | 1 | INCONCLUSIVE (CV) | 28.39% / 16.37% ✗ | 121.20 → 103.13 ms | −14.91% | 5/6 | −15.22% | −25.72% |
| transit 22k ×200 | 2 | **PASS** | 0.24% / 0.31% ✓ | 100.84 → 92.93 ms | **−7.85%** | 6/6 | −5.40% | −12.37% |

**Converge (official-like M0 workload):** both attempts agree at ~−4% scan, below
the 5% bar. Attempt 2 (CV-valid): −3.84% median, all 6 pairs improved
(−0.69, −5.72, −5.19, −3.89, −3.13, −2.80%), `fanout_pack_ms_p50` −3.23%,
`total_tick_ms_p50` −3.38% (no regression), `fanout_pack_ms_p99` **+2.09%**,
`total_tick_ms_p99` +4.33%, `grid_ms_p50` −0.73%, `pack_worker_ms_p50` +3.01%,
late ticks 38.5 → 42.0, RSS −0.27%. Attempt 1 (CV-invalid, first baseline rep a
boost outlier 25.4 ms vs ~32 ms): −3.93%, 5/6.

**Transit (crowd convergence at 22k):** attempt 2 (CV-valid) passes: −7.85% scan
(6/6 pairs −7.19…−9.96%), fanout p50 −5.53%, p99 −12.37%, total p50 −5.40%,
total p99 −9.93%, grid p50 −1.48%, pack p50 +2.27%, late ticks 5.0 → 1.5.
Attempt 1 is invalid (CV 28%/16%, monotonic host warm-up ramp, one pair +12.5%).

**Traffic invariants:** `avg_bytes_per_player_s` and `avg_neighbors` medians are
identical (0.0% drift) in all four attempts; the bot simulation and terrain are
unchanged, as expected.

**Mechanism reading:** fewer, larger cells cut the number of cell classifications
(the scan win) but each partial perimeter cell holds ~(32/25)² more entities, so
exact per-entity tests and pack work grow slightly (`pack_worker_ms_p50` +2–3% on
converge). `grid_ms_p50` barely moves (−0.7…−1.5%): cell-metadata cost is a small
share of the tick, so the "grid metadata" half of the hypothesis is not
supported as a ≥5% lever. Transit (dense crowd moving through) benefits more
than the converge peak.

## Tests / checks (candidate tree, before reverting)

- `cargo test --release`: **75 pass** (28 tide + 2 tide-bot + 2 tide-bridge +
  30 tide-server lib incl. the O(N²) zero-set oracle at 32 u cells → 0
  violations and the new spawn tests + 10 bench_fanout + 3 bench_tx).
- Spawn tests: `spawns_stay_in_world_and_legal_for_layer0` (open + archipelago,
  bounds + layer-0 legality; verified to **fail** when the spawn decode uses
  `GRID` instead of `TERRAIN_GRID`), existing archipelago atoll-clearance test
  green. All terrain-map tests (400×400 maps) unchanged.
- Clippy: one new style warning on the candidate constant line
  (`manual_div_ceil` for the GRID expression; pre-existing warnings elsewhere
  untouched) — not fixed because the benchmarked binary `adeca065…` must match
  the committed candidate tree; moot for the final evidence-only PR.
- `bash scripts/check_file_limits.sh`: OK. `bash scripts/check_pr_size.sh
  origin/main HEAD` on the candidate: 64 code LOC ≤500.
- Server-affecting checks on the final PR: **N/A** (0 code LOC after revert;
  exp-0031/0032 precedent). Fair-play audit of the candidate: only spatial
  indexing constants + terrain-grid spawn decode changed; no bot
  special-casing, protocol, or networking change.

## Verdict

**rejected** — the pre-registered gate requires ≥5% on the declared phase
reduction for converge 20k **and** transit 22k. Transit 22k passes in the
CV-valid attempt (−7.85% scan, 6/6 pairs, p99 −12.4%), but converge 20k does
not: −3.84% (6/6) with CV valid, and −3.93% in the retained CV-invalid attempt,
plus a +2.09% fanout-p99 regression in the CV-valid set. The official-like
convergence peak is the workload that matters (M0), so per #40/plan E3.1 no
behavior is merged: `CELL` stays 25 u. The spawn-grid safety work is part of
the same prototype and is reverted with it; the new spawn test is preserved in
this record as the regression it guards.

**Rollback:** applied on this branch — the 32 u prototype commits are reverted
before the PR; `origin/main` keeps `CELL = 25`, `GRID = 400`. Revive only by
re-gating the described change (branch history) with a converge-passing run.
