# 0035 — E3.1: 32 u cells vs 25 u (CPU-bench gated)

**Status:** pre-registered (fill Results/Verdict after the runs)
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

_TBD after runs._

## Bottleneck addressed / mechanism

_TBD after runs._

## Verdict

_TBD after runs._

**Rollback:** reject branch/discard; `CELL` stays 25 u in `origin/main`.
