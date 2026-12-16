# 0030 — e1-2-window-metrics (bench_fanout phase breakdown, modeled late-tick windows & 5 s peaks)

**Status:** decided — **kept** (timer-overhead gate ≤1% met on the primary
metric, see Results)
**Source:** leaf issue #30 (E1.2), epic #22; plan
`research/plans/06-v4-scale/01-benchmark-fidelity.md` §E1.2 + master §4.
Numbering: 0030 was the next unused experiment number at branch time
(0028 was absent — concurrent #32/E1.4 work may claim it; no collision
with 0030 observed when this PR was opened).
**Bottleneck:** measurement fidelity — after E1.1 the bench reproduced the
convergence spike but could not say *where* tick time goes (scan vs pack
vs send), nor report the official failure signal (late ticks per 5 s,
per-5 s peak fanout/wire bytes) that E1.5's golden M0 must freeze.

## Hypothesis (pre-registered in issue #30 / plan E1.2)
> Adding sampled per-viewer phase timers (scan=`build_view`, pack=Packer
> stream / cpu-mode wire estimate, send=send-null loop or 0 placeholder)
> and a production-faithful modeled late-tick/5 s-window aggregation to
> `bench_fanout` exposes the convergence phase split and late windows
> locally, with timer overhead ≤1% on the golden 20k converge run and
> all pre-existing JSON keys unchanged/backward-compatible.

## Independent variable
Candidate code commit `3faef48` on `5f63708` (#61, includes E1.1 #29):
`crates/server/examples/bench_fanout/{metrics,main,cli}.rs` +
`research/bench/cpu_bench.sh` (+ `research/cpu_results.csv` rows, below).
No engine (`crates/server/src`, `crates/common`), submission, or plan-doc
files touched. The deferred #55 window-ordering refinement (issue #55 /
plan-doc wording) is *implemented correctly in code* here (pre-sleep
`t_end` closure, vector-tested); plan docs were not edited.

### Schema v2 (appended keys — existing order preserved)
All runs keep the 41-key base byte-for-byte in order; `converge` keeps
its three `converge_tail_*` keys next; then every run appends:

- `schema: 2`
- `scan_worker_ms_{p50,p95,p99,max}`, `pack_worker_ms_*`, `send_worker_ms_*`
  — per-tick phase durations **summed over workers/viewers** (sampled
  every 16th viewer per worker task, scaled by viewers/sampled), i.e.
  *worker-ms, not wall time*: production and this bench interleave
  scan+pack+send per viewer in parallel, so the split is a CPU-cost
  attribution, not a timeline. `send_*` is a documented 0 placeholder in
  `pack`/`cpu` modes (nothing is sent); only `send-null` times real
  `send_to` calls. Cross-check on the golden run: scan p50 ≈86 ms +
  pack p50 ≈29 ms worker-ms ÷ 4 workers ≈ 28.8 ms ≈ measured fanout
  wall p50 ≈29 ms — the split accounts for the wall fanout time.
- `phase_sample_every: 16`, `late_ticks_total`
- `window5s_count`, `window5s_late_ticks_max`,
  `window5s_peak_fanout_ms_{max,median}`, `window5s_mean_fanout_ms_median`,
  `window5s_peak_bytes_per_player_s_max`,
  `window5s_mean_bytes_per_player_s_median` (the CSV-carried scalars;
  medians over windows that held work ticks)
- JSON-only arrays aligned by window index: `window5s_late_ticks`,
  `window5s_peak_fanout_ms`, `window5s_mean_fanout_ms`,
  `window5s_peak_bytes_per_player_s`, `window5s_mean_bytes_per_player_s`.

`cpu_bench.sh` carries the 22 new *scalars* into `cpu_results.csv`
(arrays stay in raw JSON). Existing-header CSVs are migrated in place:
new columns are inserted at their schema-v2 positions and old rows are
backfilled with empty fields (verified: pre-E1.2 rows keep every old
value, new columns read `""`). `research/bench/parse.py` parses bot-run
dirs (`results.csv` schemas), not bench_fanout JSON, so it needs no
change; `ab_compare.py` reads `cpu_results.csv` by column name and
ignores the new columns.

### Modeled late ticks / 5 s windows (`model_late_windows`, metrics.rs)
Production pacing (`game/mod.rs` run loop): `now=0, next=0`; per measured
tick duration `d`: `now += d`; `t_end = now` (pre-sleep); `next += tick`;
aggregate this tick's work; **close the window if
`t_end - window_start >= 5s`** (`window_start = t_end`) *before* the late
step; then `now < next ? now = next (sleep) : late++ (+ rebase
next = now if now-next > 2*tick)`. So the closing tick's fanout/wire
peak stays in the closing window while its late increment lands in the
next window — production reports/resets before classifying. Closure on
pre-sleep `t_end` (not post-sleep `now`) is the #55 refinement.
**Trailing flush:** the open window is emitted after the last tick iff
it holds work ticks *or* late increments (empty input → no windows); a
window created only by a closing tick's late increment has `ticks=0`
and zero peak/mean (documented in code; scalar medians skip such
windows). Fixed 100-tick buckets are not emitted at all.

Unit vectors (all asserted): `[55,46]`→2 late; `[40,20,15,60]`→1;
`[10,60]`→1; `[99×40,60]`→windows `[0,1]`, total 1; #55 vector
`[100×40,99×40,60,40]`→`[0,1,1]`; `[200,10]`→1 late then sleep
(`final_now=final_next=250`); peak-attribution (closing tick fan=77/
bps=9999 stays in window 1, its late in window 2); empty input; and
percentile sanity (`stats_ms`).

## Held constant
Master plan §4: pinned `taskset -c 0-3`, native release, seed 42,
terrain `submissions/openwater-zeusse-neumbi/terrain.txt`, 20,000
players, 700 ticks, warmup 40, `--scenario converge --mode pack`,
4 workers. Governor: `powersave` (all rows). Baseline binary = clean
`origin/main` (`5f63708`) build, sha256 `1465a635…`; candidate binary
sha256 `8fe0ccb6…` (built from the `3faef48` tree; the CSV `git_sha`
column reads `5f63708…` because `cpu_bench.sh` ran on the still-dirty
tree before the code commit — binary sha is the measured identity).

## Acceptance criteria (pre-registered)
1. Timer overhead ≤1% on golden 20k converge (≥3 ABBA pairs, primary
   metric `total_tick_ms_p50` pair-median overhead).
2. Unit tests pass incl. the vectors above; bench example tests run
   under plain `cargo test` (`test = true`, from #29).
3. Existing 41 keys (+ converge tail) unchanged in name/order/meaning;
   deterministic fields identical vs baseline.
4. Golden-run JSON contains phase percentiles, `late_ticks_total`,
   per-5 s windows with peak/mean fanout+bytes sufficient for E1.5's
   ≥1.6× bytes / ≥1.25× fanout 5 s-window ratios.
5. `cargo test --release`, file limits, PR-size ≤500, script syntax.

## Commands
```bash
# A/B overhead (direct binaries, ABBA x3 = 12 runs, taskset -c 0-3):
#   seq A B B A A B B A A B B A, A=bench_baseline(5f63708) B=bench_candidate(3faef48)
#   each: --players 20000 --workers 4 --terrain submissions/openwater-zeusse-neumbi/terrain.txt
#         --seed 42 --ticks 700 --warmup 40 --scenario converge --mode pack --json
bash research/bench/cpu_bench.sh --exp 0030 --label cand-e1-2 \
  --scenario converge --players 20000 --workers 4 --ticks 700 --warmup 40 \
  --reps 3 --terrain submissions/openwater-zeusse-neumbi/terrain.txt --seed 42
```
Raw runs (gitignored): `research/runs-cpu/0030-ab/` (12 JSONs +
`ab-summary.json`, `binary-sha256.txt`, `governor.txt`) and
`research/runs-cpu/0030/` (cpu_bench reps). Durable rows:
`research/cpu_results.csv`, exp `0030`, label `cand-e1-2`, 3 reps.

## Results

### Timer overhead — ABBA ×3 pairs (primary: `total_tick_ms_p50`)
| pair | A median (ms) | B median (ms) | overhead | wall pair overhead |
|---|---:|---:|---:|---:|
| 1 (runs 1–4) | 30.763 | 30.905 | **+0.46%** | +8.04% (run-1 anomaly, below) |
| 2 (runs 5–8) | 30.589 | 30.776 | **+0.61%** | +0.30% |
| 3 (runs 9–12) | 30.882 | 30.990 | **+0.35%** | +0.95% |

Overall medians: A 30.748 ms (CV 0.54%), B 30.905 ms (CV 1.02%) →
**+0.51% ≤ 1% ✓**; every pair ≤0.61% ✓. CV gate <3% (and <5%
powersave) ✓ on both binaries. Full 12-run table in
`research/runs-cpu/0030-ab/ab-summary.json`. Honest caveat: process
*wall* median overhead is +2.09%, entirely from pair 1 — run 1 (first
A) shows the known first-run boost pattern (wall 21.90 s vs ~24 s for
every later run, while its measured `total_tick_ms_p50` is in family),
the same cold/boost artifact documented in exp 0029. Pairs 2–3 wall
overheads are +0.30%/+0.95%. The pre-registered primary metric is the
bench's own tick timer (what the phase timers could inflate; also the
repo's CV/anchor metric), so the gate verdict rests on it; wall is
reported here rather than hidden.

Sampling is what keeps this ≤1%: only every 16th viewer per worker
task pays two extra `Instant::now()` calls; per-tick phase sums are
scaled by viewers/sampled. Scaling/noise note: p99/max phase values are
estimates from ~1/16 of viewers (~1,250/tick at 20k) — median-of-ticks
percentiles are stable (reps agree within ~2%), single-tick maxes are
noisier and should be read as approximate.

### Golden 20k converge sample (cpu_bench rep 1 of 3)
`total_tick_ms_p50` 31.497 ms (3-rep CV 1.52%), fanout p99 46.656 ms,
peak 207,620 B/p/s (deterministic, matches exp 0029).
Phases (worker-ms): scan p50/p95/p99/max = 87.8/121.7/164.2/260.9;
pack = 28.9/52.9/83.0/209.4; send = 0 (pack-mode placeholder).
`late_ticks_total` = 7 (reps: 7/28/10 — late counts are threshold-
sensitive near 50 ms during the spike; totals are modeled, not exact
production counts). `window5s_count` = 7, `window5s_late_ticks` =
`[2,0,0,0,5,0,0]`; per-window peak fanout (ms) =
`[54.3,26.2,36.0,39.9,75.6,47.9,43.5]`, mean fanout =
`[22.6,19.0,28.8,31.8,36.4,39.9,27.2]`; peak B/p/s =
`[73703,88604,110472,143328,188620,207620,128156]`, mean B/p/s =
`[68141,80623,98707,125972,164879,186037,80155]` — the convergence
peak lands in windows 5–6 as expected.
E1.5 sufficiency (illustrative definitions, E1.5 freezes its own):
max window-peak ÷ median window-mean = **2.10× bytes** (≥1.6 ✓) and
**2.33–3.24× fanout** across reps (≥1.25 ✓); also max ÷ median
window-peak fanout = 1.66–2.25×. The arrays support any steady-window
definition; the single-tick E1.1 gate (3.23×/2.74×) is unchanged.

### Preservation
At 2,000 players × 20 ticks, all scenarios (`steady`/`converge`) ×
modes (`pack`/`cpu`/`send-null`): candidate JSON key order has the
baseline (41 keys, 44 on converge) as an exact prefix (41 base [+3
tail] unchanged, 27 schema-v2 keys appended → 68/71 total), and
deterministic fields (avg/peak bytes,
neighbors, enters/leaves) are identical to the baseline binary.
`send-null` sanity: send worker-ms p50 ≈8.3–8.7 at 2k (real sends
timed), pack/cpu modes send = 0 as documented.

### Tests / checks
- `cargo test --release` (workspace, native): **66 pass** (28+2+2+24
  +10 bench_fanout incl. 8 new metrics tests + 2 scenario tests from
  #29). Bench tests verified running via `--example bench_fanout`.
- `bash scripts/check_file_limits.sh`: OK (metrics.rs 490 lines is the
  largest touched file). `bash -n cpu_bench.sh`, `py_compile parse.py`:
  OK. `check_pr_size.sh origin/main HEAD`: **360 ≤ 500** code LOC.
- Clippy (scoped, no `-D`): no new warning *class* in touched lines;
  `build_report` too-many-arguments (pre-existing class, now 17/7)
  and pre-existing lib/example lints remain, as in exp 0029. CI
  `-D warnings` clippy fails on untouched `origin/main` code too.
- Server-affecting? No (bench example + harness script only): oracle /
  `tide-bot check` N/A; no engine/protocol/submission change.

## Bottleneck addressed / mechanism
The bench now attributes tick cost (scan `build_view` dominates pack
~3:1 in worker-ms at 20k converge) and reproduces the official
late-per-5 s signal with production's exact window ordering, so E1.5
can freeze 5 s-window peak/steady anchors and E2+ leaves can target
the scan side with a phase-level gate. Timer cost is bounded by
1/16 viewer sampling (scaled), measured +0.5%.

## Verdict
**kept** — all pre-registered criteria pass: overhead +0.35…+0.61% per
ABBA pair on the primary metric (≤1%), CV 1.52% on the golden reps,
keys preserved, window data sufficient for E1.5 ratios.
**Rollback:** revert this PR (harness/script only; default scenario
still `mixed`, seed-42 determinism untouched, no engine code).
Deferred #55 is resolved *in this implementation* (pre-sleep `t_end`
closure + `[100×40,99×40,60,40]→[0,1,1]` test); its plan-doc wording
follow-up remains with the maintainers/docs owners, not this PR.
