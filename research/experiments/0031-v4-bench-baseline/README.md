# 0031 — v4 golden M0 baseline & calibration evidence (E1.5)

**Status:** decided — **kept**: M0 frozen below (evidence-only PR, 0 code LOC).
**Source:** leaf issue #33 (E1.5, blocks E2+), epic #22; plan
`research/plans/06-v4-scale/01-benchmark-fidelity.md` §E1.5 + master §4.
Numbering note: the plan/issue expected `0026-v4-bench-baseline`, but 0026 is
taken by E0.1 (`0026-e0-1-pr-size-gate`, PR #56); the next free number at
branch-off `4a36c69` was **0031** (0027–0030 are E1.3/E1.4/E1.1/E1.2). This
experiment is therefore **0031** everywhere (CSV `exp`, raw dirs, this README).

**Bottleneck:** measurement governance — E1.1–E1.4 rebuilt the harness
(converge scenario, phase/late-window schema v2, `bench_tx`, ABBA verdict
runner), but no frozen reference existed. Every E2+ CPU gate (M1 ≤0.85×M0,
M2 ≤0.70×M0) needs M0 measured once, on the verified v3 engine, with the
final harness.

## Hypothesis (pre-registered in issue #33 / plan §E1.5 before runs)

> Running the merged E1 harness (native release, cores 0–3, seed 42,
> archipelago terrain) against root engine files verified byte-identical to
> the v3 submission engine (`37d1723`) reproduces the official convergence
> spike on the local bench: 20k `converge` 5 s-window peak/steady ratios
> ≥1.6× bytes and ≥1.25× fanout, with CV <5% on `total_tick_ms_p50`
> (powersave), so those values can be frozen as M0. No engine code changes.

## Independent variable

None — this is an evidence-only leaf (0 code LOC). The only "treatment" is
the measurement protocol itself. Engine vs harness identity is recorded
separately (see `meta.txt`; machine-readable detail in `meta.json`):

- **Engine revision `37d1723`** (v3 submission mirror), *not* `origin/main`
  and not the harness commit. `crates/common/src/**` +
  `crates/server/src/**`: **43/43 files byte-identical**, no extra/missing
  root files; `crates/common/Cargo.toml` byte-identical. Combined SHA-256
  (per file `path‖0x00‖bytes‖0x00`, then `crates/common/Cargo.toml` framed
  identically):
  `03e3a9238393bd1b68d64f6bd5834e3929be5c5f45b746d7609ef2a9e0246b7d`
  (per-file hashes in `meta.json`; matches the #65 manifest in exp 0027).
- **Harness revision `4a36c69`** (`origin/main` at branch-off: #29/#30/#31/
  #32/#65 merged). Two pre-existing harness-only diffs vs the `37d1723`
  mirror, recorded separately with hashes + diff text in `meta.json` and
  **not** engine divergence: (1) `crates/server/Cargo.toml` differs only by
  `[[example]] bench_fanout/bench_tx test = true` registrations (root
  `78500221…`, v3 `c47c9658…`, diff `1a3b9702…`); (2) root `Cargo.toml`
  differs only by the `crates/bot` workspace member (root `f35ef56d…`, v3
  `9a5dabd7…`, diff `38e34da0…`). Combined harness-diff SHA-256
  `75327a94807d032f36e9cc05ba08eb342cd655be08c6e20096f17db7a7ae1d11`.
  `bench_tx` sources are byte-identical between #65 (`a9ea020`) and
  `4a36c69`, so the #65 TX baseline (below) is measured on this code.
- Measured binaries (native build, this worktree):
  `bench_fanout` SHA-256 `bec16e74…b62dca56`,
  `bench_tx` SHA-256 `e26ae1d1…2c51b`. Terrain
  `submissions/openwater-zeusse-neumbi/terrain.txt` SHA-256
  `18c4a044…e79d1ac`.

## Held constant

Master plan §4: sequential reps, `taskset -c 0-3` (`bench_tx`: core 0),
native release (`RUSTFLAGS="-C target-cpu=native"`), seed 42, same terrain,
4 workers, `--mode pack`, warmup 40 (`bench_tx`: warmup 10, batch 32).
Governor **`powersave`** on every invocation (recorded per CSV row).
Host: i7-1165G7, 4 vCPU laptop; `ps` showed no other cargo/bench process
before each invocation. Before each back-to-back invocation a single
sacrificial warmup pilot (direct binary, same config, output to
`/tmp/opencode/e15/`) absorbed the known first-run boost (see CV note);
pilots are **not** reps and have no CSV rows. Primary sets are the
back-to-back `cpu_bench.sh` sets immediately following a pilot; where a set
was CV-invalid or marginal (`total_tick_ms_p50` CV ≥5% powersave, the
`cpu_bench.sh`/master-§4.1 gate metric), extra reps were run and **all
attempts are retained** in the CSV/raw dirs (selection rule below).

## Acceptance criteria (pre-registered)

1. Engine manifest equality verified *before* benchmarking and recorded
   (above). Any unexpected engine diff stops the leaf.
2. Primary 20k converge set: CV on `total_tick_ms_p50` <5% (powersave).
3. **5 s-window peak/steady ratios ≥1.6× bytes and ≥1.25× fanout** before
   M0 freezes (E1.1's single-tick check is only preliminary). Exact
   definition (this experiment, from the JSON window arrays):
   - Windows are the schema-v2 modeled 5 s windows (pre-sleep `t_end`
     closure before late classification, exp 0030). The **last array
     element is the trailing-flush partial window**: reported separately
     below and **excluded from all M0 peak/gate anchors** (closed windows
     = array elements 1..n−1; for 700-tick converge that is 6 of 7).
   - Per rep: bytes ratio = `max(window5s_peak_bytes_per_player_s[closed])`
     ÷ `median(window5s_mean_bytes_per_player_s[closed])` (Python
     `statistics.median`); fanout ratio identically with
     `window5s_peak_fanout_ms` / `window5s_mean_fanout_ms`. Both numerator
     and denominator are per-5 s-window aggregates in identical units —
     never raw totals, never whole-run `avg_bytes_per_player_s`.
   - Gate values are the **medians of the per-rep ratios** over the
     primary set. Sensitivity (reported, not the gate): the scalar
     definition using all windows incl. trailing —
     `window5s_peak_*_max ÷ window5s_*_median` scalars as emitted.
4. Closure/reference cells (22k transit/steady; 19k/20k converge/steady/
   transit) recorded with the same conventions; 200-tick cells have only
   1 closed window + trailing flush, so their window ratios are
   diagnostics only, never gates.
5. TX baseline recorded (`bench_tx` 20k steady/peak; see TX section).
6. 0 code LOC; `check_pr_size.sh`, `check_file_limits.sh`,
   `cargo test --release` green (or N/A explained).

Selection rule for "primary set" per cell (fixed by the CV outcomes, all
attempts retained): the first back-to-back set with CV <5% is primary,
except `ref-steady-22k`, whose first valid set was marginal (CV 4.44%) —
the extra-rep set run because of that marginality (attempt 3, CV 0.79%)
is primary, attempt 2 retained as sensitivity. `m0-converge` attempt 1
(first-run boost, CV 11.82%) and attempt 3 (later thermal-drift set,
CV 4.93%) are retained sensitivities; attempt 2 (CV 1.07%) is primary.

## Commands

```bash
# Engine manifest (before benchmarking; full script form in exp 0027 #65):
#   43 files crates/{common,server}/src/** vs git show 37d1723:submissions/...
#   -> 03e3a923…b7d, 0 mismatches (see meta.txt/meta.json)

RUSTFLAGS="-C target-cpu=native" cargo build --release -p tide-server \
  --example bench_fanout --example bench_tx
# Warmup pilot (not a rep), then back-to-back sets, SKIP_BUILD=1 reuses binary:
SKIP_BUILD=1 bash research/bench/cpu_bench.sh --exp 0031 --label m0-converge \
  --scenario converge --players 20000 --workers 4 --ticks 700 --warmup 40 \
  --reps 3 --terrain submissions/openwater-zeusse-neumbi/terrain.txt --seed 42
SKIP_BUILD=1 bash research/bench/cpu_bench.sh --exp 0031 --label closure-converge-19k \
  --scenario converge --players 19000 --workers 4 --ticks 700 --warmup 40 \
  --reps 3 --terrain submissions/openwater-zeusse-neumbi/terrain.txt --seed 42
SKIP_BUILD=1 bash research/bench/cpu_bench.sh --exp 0031 --label ref-transit-22k \
  --scenario transit --players 22000 --workers 4 --ticks 200 --warmup 40 \
  --reps 3 --terrain submissions/openwater-zeusse-neumbi/terrain.txt --seed 42
SKIP_BUILD=1 bash research/bench/cpu_bench.sh --exp 0031 --label ref-steady-22k \
  --scenario steady --players 22000 --workers 4 --ticks 200 --warmup 40 \
  --reps 3 --terrain submissions/openwater-zeusse-neumbi/terrain.txt --seed 42
# Closure cells (200 ticks, warmup 40, x3 each):
#   closure-steady-20k, closure-transit-20k,
#   closure-steady-19k, closure-transit-19k   (same flags, players/scenario varied)
# TX rerun (x3, sequential, after warmup pilot):
taskset -c 0 ./target/release/examples/bench_tx --players 20000 --ticks 100 \
  --warmup 10 --batch 32 --seed 42 --profile {steady,peak} --json
# Allocs sample (separate CARGO_TARGET_DIR, --features count-allocs; timing not an anchor):
taskset -c 0-3 <allocs bench_fanout> --players 20000 --workers 4 --ticks 700 \
  --warmup 40 --scenario converge --mode pack --terrain …/terrain.txt --seed 42 --json
```

Raw runs (gitignored): `research/runs-cpu/0031/` (39 `bench_fanout` JSONs =
8 cells, all attempts, + `allocs-sample-converge20k.json`),
`research/runs/0031-tx/` (9 `bench_tx` JSONs). Durable rows:
`research/cpu_results.csv` exp `0031` — 39 `bench_fanout` rows (labels
above) + 9 `bench_tx` rerun rows (mapping mirrors exp 0027: tick→
`total_tick_ms_*`, pack→`fanout_pack_ms_*`, `mode=tx`, workers=1).
Compact machine-readable summary: `meta.json` (+ `meta.txt`) in this dir.

## Results

### Frozen M0 — 20k converge (primary set: attempt 2, 20261216-070919/-070943/-071007, warmup-pilot-led back-to-back)

| Metric | Median (per-rep values) | CV / note |
|---|---|---|
| `total_tick_ms_p50` | **29.970 ms** (29.970 / 30.337 / 29.700) | **CV 1.07% ✓** (<5% powersave, <3% perf) |
| `fanout_pack_ms_p50` / `_p99` | 28.583 / 45.776 ms | medians of reps |
| **`window5s_peak_fanout_ms_max` (M0 peak anchor)** | **82.78 ms** (67.52 / 88.33 / 82.78) | per-rep CV 13.55% — single-tick-max statistic, see CV note; closed-window max is identical per rep (trailing peaks 50.2/36.3/44.6 never win) |
| Peak-window *mean* fanout (stable supplement) | 39.02 ms (39.02 / 38.63 / 39.78 = max closed window-mean per rep) | CV 1.6% |
| `window5s_peak_bytes_per_player_s_max` | **207,620 B/p/s** | deterministic, CV 0% (every rep, every attempt) |
| `late_ticks_total` | median 7 (7 / 4 / 11) | modeled; per-window late max median 4 |
| Phases (worker-ms p50 medians) | scan **83.37**, pack **28.36**, send 0 (pack-mode placeholder) | (83.37+28.36)/4 = 27.93 ≈ fanout wall p50 28.58 ✓ split accounts for wall |
| `rss_mib` | 630.2 MiB median | |
| Whole-run (context, *not* denominators) | avg 115,065 B/p/s, avg neighbors 413.4 (max 5,414), enters 58,208.9/tick, wire 18.41 Gbps | deterministic fields identical across reps |

**5 s-window ratios (gate definition above; closed windows 1–6, trailing
window 7 excluded):**

| Pair | bytes ratio | fanout ratio |
|---|---:|---:|
| rep 1 | 1.8445 | 2.2813 |
| rep 2 | 1.8482 | 2.9216 |
| rep 3 | 1.8482 | 2.8403 |
| **median (gate)** | **1.8482 (≥1.6 ✓)** | **2.8403 (≥1.25 ✓)** |

Sensitivity (scalar definition incl. trailing window): bytes **2.1034×**,
fanout **3.0003×** — also passes. Trailing-flush window 7 (separate,
excluded): peak fanout 50.18/36.30/44.58 ms, mean fanout 26.98/26.33/26.61,
peak 128,156 B/p/s, mean 80,155 B/p/s, late 2/0/0 per rep. Per-rep window
arrays (primary set) are in the raw JSONs and in `meta.json`
(`m0_primary_attempt2.per_rep_windows`).

**M0, frozen:** peak 5 s-window fanout anchor **82.78 ms** (median of reps;
closed-window max), peak-window mean fanout **39.02 ms**, late-tick anchor
**7 total / 4 max-per-window (medians)**, peak bytes **207,620 B/p/s**,
ratios **1.85× bytes / 2.84× fanout** (closed definition), phase split
scan:pack ≈ 83:28 worker-ms p50, `total_tick_ms_p50` **29.97 ms**.
E2/E3 gates compare against these via paired ABBA medians (master §4.2),
not against a single rep's single-tick max.

Allocs sample (count-allocs build, separate target dir, one 20k converge
700-tick run, `research/runs-cpu/0031/allocs-sample-converge20k.json`):
**9 allocs/tick, 362,552 B/tick** (its timing, 34.5 ms p50, is inflated by
the counting feature and is not an anchor). Primary-matrix rows carry
`allocs_per_tick=null` (built without the feature, as in exp 0029/0030).

Rep walls (attempt-2 stamp intervals): ~24 s/rep incl. the harness 1 s
inter-rep sleep (700 ticks). Attempt 1 (first run of the session, after a
>1 min idle gap) shows the known first-run boost: rep 1 `total p50`
24.24 ms vs ~30.0/30.0, CV 11.82% ✗ — retained, not primary. Attempt 3
(run ~50 min later, after many back-to-back sets on this laptop) shows
thermal drift upward (tot50 median 33.56 ms, CV 4.93%, late totals
94/59/42) — retained as sensitivity; its ratios still pass (bytes 1.8482,
fanout 3.026 closed) because window *shares* are host-independent while
absolute ms drift with sustained power/thermal state. The bytes arrays are
bit-identical across all 9 M0 reps (deterministic traffic).

### All attempts (every CSV row is retained; CV on `total_tick_ms_p50`)

| Cell | Attempt | tot50 median (ms) | CV | Primary? |
|---|---|---:|---:|---|
| m0-converge-20k (700t) | 1 | 29.966 | 11.82% ✗ boost | no |
| m0-converge-20k (700t) | 2 | 29.970 | **1.07% ✓** | **yes** |
| m0-converge-20k (700t) | 3 | 33.561 | 4.93% (drift) | sensitivity |
| closure-converge-19k (700t) | 1 | 28.999 | 10.74% ✗ (rep3 33.70) | no |
| closure-converge-19k (700t) | 2 | 33.655 | **2.11% ✓** | **yes** |
| ref-transit-22k (200t) | 1 | 39.807 | **2.88% ✓** | **yes** |
| ref-steady-22k (200t) | 1 | 45.621 | 8.24% ✗ (rep2 51.91) | no |
| ref-steady-22k (200t) | 2 | 44.666 | 4.44% marginal (<5 ✓, >3) | sensitivity |
| ref-steady-22k (200t) | 3 | 41.677 | **0.79% ✓** | **yes** (extra reps for marginality) |
| closure-steady-20k (200t) | 1 | 38.196 | 2.14% ✓ | yes |
| closure-transit-20k (200t) | 1 | 34.579 | 1.25% ✓ | yes |
| closure-steady-19k (200t) | 1 | 35.579 | 2.05% ✓ | yes |
| closure-transit-19k (200t) | 1 | 31.770 | 0.03% ✓ | yes |

Warmup pilots (one per invocation, not reps): first-run after idle is
~24 ms p50 (boost), sustained back-to-back sets settle ~30 ms (20k
converge) — the same pattern as exp 0029 attempts 1–3 / exp 0030 run 1.
No other CPU-heavy process was present (checked per invocation); residual
variance is host governor/thermal behaviour on this powersave laptop.

### Closure / reference cells (primary sets; medians of 3 reps)

| Cell | tot50 (CV) | fan50 | scan/pack worker-ms p50 | RSS MiB | late total (reps) | window5s_peak_fanout_ms_max median |
|---|---|---|---|---|---|---:|
| converge 19k ×700 | 33.655 ms (2.11%) | 32.021 | 87.28 / 30.74 | 579.3 | 28 (28/23/60) | 81.56 |
| transit 22k ×200 | 39.807 ms (2.88%) | 37.922 | 109.34 / 29.93 | 677.6 | 14 (50/14/13) | 80.02 |
| steady 22k ×200 | 41.677 ms (0.79%) | 40.076 | 124.03 / 29.20 | 675.6 | 15 (15/18/10) | 101.95 (in trailing window — excluded from closed anchors; closed max median 49.57) |
| steady 20k ×200 | 38.196 ms (2.14%) | 36.625 | 110.47 / 25.76 | 570.0 | 15 (20/15/0) | 54.66 |
| transit 20k ×200 | 34.579 ms (1.25%) | 32.924 | 96.69 / 25.70 | 571.6 | 8 (26/8/8) | 87.46 |
| steady 19k ×200 | 35.579 ms (2.05%) | 34.229 | 101.92 / 23.70 | 518.2 | 7 (21/1/7) | 78.25 |
| transit 19k ×200 | 31.770 ms (0.03%) | 30.137 | 86.68 / 22.98 | 519.1 | 0 (7/0/0) | 46.62 |

19k converge closure ratios (same closed definition): bytes **1.833×**,
fanout **2.497×** — the proven-official-size point reproduces the same
spike shape. 200-tick cells: 2 windows (1 closed + trailing flush), so
only totals/phases above are anchors. Scaling 19k→20k→22k is monotonic in
tot50/fan50 within each scenario family across primary sets.

### TX baseline (`bench_tx`, 20k, batch 32, seed 42, 100+10 ticks, core 0)

**Frozen TX baseline (cited, CV-valid): exp 0027 Correction (#65) rows**
`bench_tx-fix65-{steady,peak}-20000` — measured after the engine-manifest
restore on code byte-identical to this HEAD (verified above):

| Cell (#65, frozen) | tick p50/p95 ms | pack p50 | send/tick p50 | send/batch p50/p95 | syscalls/tick | CV tick p50 |
|---|---|---|---|---|---|---:|
| steady 20k | 67.6 / 69.6 | 11.2 | 56.3 | 0.089 / 0.104 | 625 | 0.16% |
| peak 20k | 84.9 / 86.4 | 14.6 | 70.5 | 0.111 / 0.123 | 625 | 4.71% |

Counts (identical every rep, #65 and fresh): steady 6,162,891 segments /
7,307,954,308 B / 62,500 syscalls / 0 dropped; peak 8,319,851 /
10,293,443,799 / 62,500 / 0.

**Fresh 0031 reruns** (attempted extra reps, `research/runs/0031-tx/`,
CSV labels `bench_tx-e15-*`): steady attempt 1 tick median 70.738 ms
**CV 6.62% ✗** (send bimodality 58.1/58.6/67.5 ms, pack stable 12.1 ms);
steady attempt 2 median 79.921 ms CV 6.61% ✗ (59.1/67.3/67.2 send modes —
the same loopback bimodality #65's exploratory peak reps showed);
peak attempt 1 median 90.987 ms CV 0.68% ✓. Counts identical to #65 in
every fresh rep. Because the steady fresh sets are CV-invalid while the
#65 sets are CV-valid on identical code+engine, the frozen TX baseline
above is the #65 one; fresh rows are retained as sensitivity evidence
(host drift upward later in a long session shifts absolute send ms by
~5–18%, counts do not move). E2 gates use per-batch/per-tick medians from
paired runs, per exp 0027 caveats (single sender thread ≠ production tick).

### CV note (peak anchors, disclosed — not silently lowered)

The master-plan CV gate metric is `total_tick_ms_p50` (cpu_bench.sh CV,
§4.1): every primary set passes <5% powersave (table above). The
per-rep `window5s_peak_fanout_ms_max` is a *maximum-tick* statistic: its
across-rep CV on the M0 primary set is 13.55% (67.5/88.3/82.8 ms), the
same phenomenon as exp 0030's golden reps (65.9–91.2 ms). M0 therefore
freezes that anchor as the **median across reps** (82.78 ms) *and* the
stable peak-window-mean anchor (39.02 ms, CV 1.6%); later leaves must
gate on paired ABBA medians (§4.2), where this noise averages out, rather
than on any single rep's max tick. Peak *bytes* CV is 0% (deterministic).
This caveat is recorded here rather than claiming a <5% peak-max CV the
data do not support.

## Tests / checks

- `bash scripts/check_pr_size.sh origin/main HEAD`: **0 changed code LOC**
  (docs/data only: `.md`/`.txt`/`.json`/`.csv`).
- `bash scripts/check_file_limits.sh`: **OK** (run on final HEAD).
- `cargo test --release` (native, on `4a36c69` tree): **68 pass**
  (28+2+2+23 + 10 bench_fanout + 3 bench_tx incl. the #65 loopback
  byte-identical test) — required by the checklist even though docs-only.
- Clippy: N/A (no code changed; pre-existing scoped notes in exp
  0029/0030 stand). Shell/python untouched, so syntax checks N/A.
- Server-affecting? **No** (zero code change): oracle /
  `tide-bot --mode check` N/A — and engine byte-identity to `37d1723` is
  manifest-verified above, so no behavioural surface exists to re-check.
  Fair-play: no production code, protocol, or submission file touched.

## Bottleneck addressed / mechanism

None (measurement leaf). M0 confirms the official failure shape locally:
steady windows 1–2 (mean fanout ~24–26 ms, mean 68–81k B/p/s) rise through
convergence to window 6 (mean 39 ms, mean 186k B/p/s, peak tick 207,620
B/p/s), 6 closed 5 s windows with the peak in windows 4–6, modeled late
ticks concentrated there. Scan (`build_view`, ~83 worker-ms p50) remains
~3× pack (~28) — the phase split E2+ leaves inherit at M0.

## Verdict

**kept** — engine manifest 43/43 byte-identical (combined
`03e3a923…b7d`); primary sets CV-valid on `total_tick_ms_p50` (M0 set
1.07%, powersave); closed-window ratios **1.848× bytes ≥1.6** and
**2.840× fanout ≥1.25**; TX baseline frozen from the CV-valid #65 rows
with fresh reruns recorded. **M0 is frozen as in the box above.**
E2+ must not start from any other baseline; if a later leaf believes M0
is wrong, it must re-measure with this protocol (manifest first, warm
back-to-back sets, all attempts retained) rather than edit these numbers.

**Rollback:** revert this PR (docs/data only; M0 then unfrozen and E2+
remains blocked). Evidence corrections, if any, are appended as new
experiments/rows — old raw artifacts are never edited.
