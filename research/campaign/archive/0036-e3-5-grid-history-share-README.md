# 0036 — e3-5-grid-history-share (E3.5 gate: is the grid/history metadata pass ≥10% of a tick?)

**Status:** decided — **rejected / not worth it** at the prerequisite gate
(evidence-only, 0 code LOC; no engine change).
**Source:** leaf issue #44 (E3.5), epic #24; plan
`research/plans/06-v4-scale/03-hotpath-cpu.md` §E3.5 + master
`research/plans/06-v4-scale/README.md` §2/§4.
**Numbering:** the last merged experiment is 0033; concurrent leaves in
sibling worktrees (E2.3 enqueue, E3.1 cells32) may claim 0034/0035, so this
one takes **0036** to avoid a collision. If either number stays free, this
note is the only consequence (no artifact is renumbered).
**Bottleneck:** E3 hot-path CPU — but the measurement says this pass is not
a material part of the tick, so there is nothing to compress here.

## Hypothesis / decision question (pre-registered by issue #44)

> Optimize the grid metadata / history pass **only if** the E1 phase profile
> shows it is **≥10% of the tick**; otherwise close as not-worth-it with a
> recorded decision and no code.

The issue's own gate (`03-hotpath-cpu.md` §E3.5) is the same prerequisite
plus, if it passed, "declared grid phase ≥5% improvement and total p50/p99
no regression". This experiment evaluates **only the prerequisite share**.

## Independent variable

None. This is an evidence-only leaf (0 code LOC): no engine, bench, config
or submission file changes. The decision is read from already-frozen M0
evidence (exp 0031) and the durable `research/cpu_results.csv`.

## Definitions (exact, so the share is reproducible)

- `grid_ms` = wall time of `World::encode_and_grid()` in `bench_fanout`
  (`crates/server/examples/bench_fanout/main.rs`, `t1`→`t2`). That function
  (`crates/server/src/game/grid.rs`) is exactly the "grid metadata /
  history pass": the per-slot history row write (`hist_x/y/id`,
  `chat_ring`), dirty-cell generation-tagged counting sort, the fused
  grid-order payload pass (`px/py/gid/fl/rec`, `prev4_*`, `join_tick`) and
  the scatter pass maintaining per-cell `max_join`/`cell_fl`/prev4 AABB used
  by `aoi.rs`/`history.rs`.
- `sim_ms` = the movement/simulation step before it; `fanout_pack_ms` =
  parallel `build_view` + pack; `total_tick_ms` = sim + grid + fanout per
  measured tick (`t0`→`t3`).
- **Phase share** = `grid_ms_p50 / total_tick_ms_p50` (same tick population,
  same run). `scan_worker_ms` / `pack_worker_ms` are **not** grid/history
  time: they are sampled per-viewer worker-ms for AOI `build_view` and the
  Packer (exp 0030). `history.rs` helpers (`entered_near`,
  `chat_introduced`, `dead_was_known`) are called from that scan only on
  rare event paths (new joiner, chat introduction, disconnect), so the scan
  cannot be attributed to the grid/history pass.

## Evidence used (no new runs)

Frozen M0 primary: exp 0031 corrected primary (fresh confirmation set,
attempt 4; CSV rows `exp=0031 label=m0-converge`, timestamps
`2026-12-16T06:56:05Z`, reps 1–3, engine verified byte-identical to the v3
submission at `37d1723`; powersave, native release, cores 0–3, seed 42,
20,000 players, 700 ticks, warmup 40, converge). This is the same primary
set that frozen `total_tick_ms_p50 = 30.046 ms` (CV 0.59%) in exp 0031.

| rep | `grid_ms_p50` | `total_tick_ms_p50` | share | `sim_ms_p50` | `(grid+sim)/total` |
|---:|---:|---:|---:|---:|---:|
| 1 | 1.066246 | 30.046141 | 3.5487% | 0.323282 | 4.6246% |
| 2 | 1.059568 | 29.749563 | 3.5616% | 0.319837 | 4.6367% |
| 3 | 1.059762 | 30.065696 | 3.5248% | 0.320958 | 4.5923% |
| **median** | **1.059762** | **30.046141** | **3.5487%** | 0.320958 | **4.6246%** |

Ratio of medians = 1.059762 / 30.046141 = **3.527%**. The 10% threshold would
require `grid_ms_p50 ≥ 3.005 ms` at M0, i.e. **2.83×** the measured value.

Robustness across the durable CSV (all rows with both fields, every exp
0018–0033, all scenarios/players/builds):

- exp 0031 cells: closure-converge-19k 3.64%, closure-steady/transit 19k/20k
  3.41–3.84%, ref-steady-22k 3.25%, ref-transit-22k 3.71% (means).
- latest converge rows (exp 0033, base/candidate pairs): 3.80–4.18%.
- **maximum of every recorded row: 5.72%** (exp 0020 `p24-venue-20k-mixed`
  rep 1, grid 1.194 ms / total 20.875 ms — the pre-optimization grid).
- No row anywhere reaches 10%; the pass would have to grow ~1.8× beyond its
  historical worst just to touch the gate.

No new CPU benchmark was run: the gate is a *share* decision, and the frozen
M0 set already contains the exact `grid_ms_p50` and `total_tick_ms_p50` on
the official-faithful converge scenario. A new run could only re-measure the
same ~3.5% and would contend with a concurrent benchmark on this host.

## Acceptance criteria (pre-registered)

1. Share computed from frozen M0 primary rows with the definitions above:
   **≥10% → proceed to a candidate PR** (and stop for scope review);
   **<10% → close #44 as not-worth-it, evidence-only, no engine code.**
2. No engine/bench/config code change (0 code LOC).
3. `bash scripts/check_pr_size.sh` and `bash scripts/check_file_limits.sh`
   green; other checklist items N/A as explained below.
4. Experiment README + `research/INDEX.md` + `research/SESSION.md` record the
   decision and numbers; rollback stated.

## Results

**Measured share: 3.55% (median of per-rep ratios), 3.53% ratio-of-medians;
4.62% even if the whole simulation step is added.** Clearly below the 10%
prerequisite (by ~2.8×). The grid/history metadata pass is not a material
tick cost, so a ≥5% grid-phase improvement would move the total by ≤0.18%
at best and could not clear the E3.5 A/B gate's total-tick intent; the
optimization branch is not worth the oracle-exactness risk.

## Completeness checklist mapping

- Pre-registered hypothesis/threshold: above (from issue/plan; no new runs).
- CPU bench A/B runs: **N/A** — no candidate treatment exists because the
  prerequisite share gate failed; existing frozen M0 evidence decides it.
  No raw dirs, no `cpu_results.csv` rows (nothing new was run; old artifacts
  are never edited).
- Acceptance gate: **explicitly rejected** with the numbers above; verdict
  recorded here, in INDEX/SESSION and on #44.
- `cargo test --release` / clippy / oracle / tide-bot: **N/A** — docs-only
  PR, zero code files changed; the code tree is identical to `origin/main`
  (green). Running release tests here would also contend with the concurrent
  benchmark on this host.
- Shell/Python/JS syntax checks: N/A (no such files touched).
- PR size: 0 code LOC (`scripts/check_pr_size.sh` OK); file limits OK.
- CodeRabbit + fork CI: on the PR (kept enabled).
- Rollback: **N/A** (no code merged); the docs PR can simply be reverted.

## Verdict

**rejected / not worth it** (prerequisite gate failed). Issue #44 closes with
this recorded decision; no behavior change, no branch to keep. Next: E3
continues with the other hot-path leaves whose measured shares do clear their
gates.
