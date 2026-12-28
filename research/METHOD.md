# Method

Adapted from Popper/benchkit-style experiment practice: self-contained experiments,
pre-registered hypotheses, raw artifacts persisted per run, one variable at a time.

## Experiment lifecycle

| Stage | Artifact | Gate |
|---|---|---|
| Hypothesis | `experiments/NNNN/README.md` (Hypothesis, Independent variable, Held constant, Acceptance criteria) | One falsifiable claim, one variable |
| Pilot | 1 A/B pair via `bench/run.sh` (baseline label vs treatment label) | Delta direction matches prediction; bot run valid (`valid=true`) |
| Full | Repeat pilot ×2 more (3 pairs) if pilot is marginal | Median delta keeps sign |
| Verdict | INDEX.md row + experiment README (Results, Bottleneck, Next) | kept / rejected / inconclusive, with mechanism |
| Promote | Change lands in candidate server; `patch.diff` saved | `cargo test --release` + `tide-bot --mode check` green |

## Controls (held constant unless the variable is one of them)

- Seeds: hotspot `--seed 42`, bot `--bot-seed 12345`.
- Load: count, secs, warmup (plain holds default to `ramp` warmup in
  `run.sh`; select `instant` with the env var, e.g.
  `WARMUP=instant bash research/bench/run.sh ...` — there is no
  `--warmup` flag), threads=2, churn default 0.01.
- Binary: same build flags (`cargo build --release`); rebuild only between experiments.
- CPU split: server on first half of cores, bot on second half (`taskset -c`).
- Terrain file passed identically to server and bot.
- One change per experiment. Parameter sweeps vary exactly one axis.

## Metrics (per run, from `bench/parse.py`)

Primary: bot verdict, tick p95/p99, input p95/p99, visibility %, bytes/player/s, score.
Server-internal: avg sim/grid/fan-out ms, worst tick, late ticks, MB/s out, slow-kicks,
tx-drops (parsed from the server's 5 s stats lines). Validity: bot `valid`, void flags.
Hardened v2 fields (`summary.json` always; `results_v2.csv` — historical
`results.csv` v1 rows are never rewritten): `input_p99`, `missed_pct`,
`dropped_pct`, `chase_near_pct` (minimum across sampled hotspot periods, plus
per-period list and aggregate), `bot_slow_loop_pct`, `server_late_ticks`,
`server_peak_fanout_ms` / `server_peak_out_mbs` (max over the whole run, not
just the last-5 median), `governor`, `preset`.

## Hardened win rule & invalid-run policy (Step 01, §1.3)

- A loopback change counts as a **win only** if, on **valid** runs, the
  candidate improves **bot-observed `tick_p95`, `tick_p99`, `input_p95` and
  `input_p99`** (medians across reps, every rep carrying finite values for
  all four), with a usable `bytes_per_player_s` on both sides matching
  within ±3% (missing/zero traffic data cannot be a win). **`server_fanout_ms` alone is NOT a win** — async/session
  offload can lower server-internal fan-out while hiding latency from bots;
  such changes are `inconclusive` at best until bot metrics move.
- `ab_compare.py` enforces this mechanically: it prints median & range per
  metric, emits loud `WARN` on >3% `bytes_per_player_s` drift (likely
  terrain/seed/traffic change), on differing CPU `governor`, or on any
  `valid=false` run, and returns NO WIN in all of those cases.
- **Invalid runs:** `bot_slow_loop_pct >= 0.5%` (half the bot's own 1.0% void
  threshold) marks the run `valid=false` / `VOID (bot-saturated)` in
  `summary.json`, `results_v2.csv` and `meta.txt`. Saturated runs say
  nothing about the server and must **never** be cited as server wins.
  Report them as void, exactly like bot-reported `void` runs.
- **Hosts:** record governor per run (`meta.txt`); `powersave` runs carry a
  clock-drift caveat, and `HOST_PREP_SOFT=1` runs `host_prep.sh --check
  --soft` as a non-fatal pre-flight when present.

## Presets & ABBA workflow

`run.sh --preset` (explicit flags still win when given after the preset):

| Preset | Meaning |
|---|---|
| `check` | CI conformance: `--mode check --count 200 --secs 120`; exits non-zero unless `CONFORMANT` |
| `ab-hold` | `--mode hold --count 6000 --secs 75`, seed 42, server pinned cores 0-1 with `--workers 2`, bot cores 2-3; 75 s covers a full 60 s hotspot period + jump |
| `chase-hold` | `--mode hold --count 3000 --secs 180` (3 hotspot periods); gate fails if any period's chasers-near < 50% |
| `ramp` | start 1000, step 1000, step-secs 30, window 20, half 500, max 10000 |

For A/B verdicts run **ABBA×3**: alternate baseline/candidate (`A B B A`,
×3 pairs). Note `--preset ab-hold --reps 3` runs all reps of one side in
sequence (`AAA`), *not* an interleaved ABBA order, so host drift can be
confused with a treatment effect. Interleave individual runs in time;
pass the candidate flag via `--server-args` **before** `--preset` on the
B runs (so the preset still appends `--workers 2`), and use one shared
label per side (`a-0019`/`b-0019`, unique to this experiment so the CSV
comparator cannot pick up rows from other experiments reusing `a`/`b`)
so the CSV comparator selects every rep:

```bash
bash research/bench/run.sh --exp 0019 --preset ab-hold --label a-0019
bash research/bench/run.sh --exp 0019 --server-args "--candidate-flag" --preset ab-hold --label b-0019
bash research/bench/run.sh --exp 0019 --server-args "--candidate-flag" --preset ab-hold --label b-0019
bash research/bench/run.sh --exp 0019 --preset ab-hold --label a-0019
# third pair (the block above is 2 pairs; continuing the alternation):
bash research/bench/run.sh --exp 0019 --server-args "--candidate-flag" --preset ab-hold --label b-0019
bash research/bench/run.sh --exp 0019 --preset ab-hold --label a-0019
python3 research/bench/ab_compare.py --a <a-dirs...> --b <b-dirs...>
# (or --csv research/results_v2.csv --a-label a-0019 --b-label b-0019)
```

The win rule above applies to the medians. For sign consistency, record
the **paired** values explicitly (pair *i* = the *i*-th A run matched with
the *i*-th B run in run order, e.g. a small table of
`(metric_Ai, metric_Bi, sign)` per primary metric) and require the sign to
agree across pairs. Do not infer per-pair signs from the median/range
summaries `ab_compare.py` prints: identical ranges can hide opposite
pairings.

For CPU-only work use `bench/cpu_bench.sh` (Harness A): `bench_fanout`
pinned to cores 0-3, `RUSTFLAGS="-C target-cpu=native"` unless `NATIVE=0`,
`--reps 3` by default with **CV% printed** (`total_tick_ms_p50`, target
<3%), `--count-allocs` for allocator counts, `--perf` for `perf stat`
(auto-skipped with a note when `perf_event_paranoid > 1`), and `--matrix`
for the standard `openwest@13k` / `venue@20k` / `venue@22k` cells. Rows
(one per rep) land in `research/cpu_results.csv`.

### CPU A/B verdict runner (`bench/cpu_ab.sh`, E1.4)

`cpu_ab.sh` + `cpu_verdict.py` make the §4.2 CPU gate mechanical. They are
metric-agnostic (any numeric JSON key from `bench_fanout`, `bench_tx`, or
future E1.2 keys works; whole-file JSON or the last JSON line of a bench log
are both accepted). Pre-register the primary metric/direction/threshold in
the experiment README, then either score saved runs or execute fresh ones
interleaved **`A B B A` per block** (each block = 2 matched pairs; default
`--pairs 3` blocks = 6 pairs; pair *i* = *i*-th A vs *i*-th B in run order):

```bash
# File mode / dry-run against saved JSONs (runs nothing):
bash research/bench/cpu_ab.sh --dry-run \
  --baseline 'research/runs-cpu/<exp>-a/*.json' \
  --candidate 'research/runs-cpu/<exp>-b/*.json' \
  --primary total_tick_ms_p50 --direction lower --min-improvement-pct 5 \
  --out research/runs-cpu/<exp>-verdict.json
# Exec mode (CMD gets $CPU_AB_SIDE/A|B, $CPU_AB_INDEX, $CPU_AB_BLOCK, $CPU_AB_OUT;
# it may write $CPU_AB_OUT or print the bench JSON line to stdout):
bash research/bench/cpu_ab.sh --pairs 3 --out-dir research/runs-cpu/<exp>-ab \
  --baseline-cmd '<baseline bench command>' --candidate-cmd '<candidate bench command>' \
  --primary total_tick_ms_p50 --direction lower --min-improvement-pct 5
bash research/bench/cpu_ab.sh --pairs 3 --dry-run-order   # print the ABBA plan only
bash research/bench/cpu_ab.sh --self-test                # golden fixtures (temp dir)
```

Defaults implement master plan §4.2 (`research/plans/06-v4-scale/README.md`):
primary `total_tick_ms_p50`, lower-better, ≥5% median improvement, signs
improved in ≥⌈2n/3⌉ of *n* pairs (≥3 pairs unless `--min-pairs` is lowered
for a pilot), guard `total_tick_ms_p50` regression ≤2% (`--guard-metric`,
`none` disables; auto-skipped if absent), drift WARN on
`avg_bytes_per_player_s,avg_neighbors` beyond ±3% (`--drift-metrics`;
exempt with `--allow-drift-metrics` when the leaf explicitly targets a
metric), and CV (sample stdev/mean, per side) on `total_tick_ms_p50`
(or `--cv-metric`) <3% on `performance` / <5% on `powersave`
(`--governor`, `$CPU_AB_GOVERNOR`, sysfs, else documented powersave
default; `--cv-max-pct` overrides). Partial evidence is **not** skipped:
a CV/guard/drift metric present on some runs but missing on others is
`INCONCLUSIVE` (a metric absent from every run is skipped, so other
schemas such as `bench_tx` still work — absent-everywhere drift metrics
raise a warning so a required-but-missing check is visible in the verdict,
not silent), and a drift metric moving off a zero baseline median counts
as drift. In exec mode each invocation gets an isolated
`<out-dir>/<timestamp>-<pid>` run dir (and each run's output path is
removed first), so retries or concurrent invocations reusing one
`--out-dir` cannot resurrect or clobber another attempt's evidence. Verdict JSON (deterministic,
`sort_keys`, rounded) carries medians/ranges for every complete numeric
metric, per-pair deltas/signs, CV/guard/drift results, warnings/errors,
sources and config. Exit codes: **`PASS` 0 → kept; `NO-WIN` 1** (primary,
guard, or drift gate failed on valid runs) **→ not kept; `INCONCLUSIVE` 2**
(measurement invalid: malformed/missing/non-numeric data, unequal counts,
too few pairs, or CV gate failed) **→ not kept, rerun**; usage errors 64.
`ab_compare.py` remains the loopback/bot-latency comparator; `cpu_ab.sh`
is the CPU-bench comparator and does not replace it.

### Bench v2 fast benchmark (`bench_v2.sh`, B11)

Bench v2 (`crates/server/examples/bench_v2`, wrapper
`research/bench/bench_v2.sh`) is the production-faithful replacement for the
legacy `bench_fanout`/`bench_tx` gates. Plan and gate tiers:
`research/plans/07-bench-v2/` (CLI/UX details:
`03-cli-ux-and-profiles.md`).

| Command | Default work | Hard cap |
|---|---|---:|
| `bench_v2.sh smoke` | 2k players, 100 pack ticks (30 inline-send) | 5 s |
| `bench_v2.sh quick` | 20k, 120 converge ticks (60 inline-send), screening seed 42 | 60 s |
| `bench_v2.sh ab` | 3 ABBA blocks over the quick workload | 300 s (360 inline) |
| `bench_v2.sh standard` | 20k x 700 converge, official-v3 seed | 600 s |
| `bench_v2.sh full` | 2 seeds x 2 periods (requires `--allow-long`) | 3600 s |
| `bench_v2.sh paced` | 20k x 120 paced full-send ticks | 90 s |

All run profiles (and `ab` exec mode) accept `--json`, `--brief`, `--explain`,
`--dry-run-order`, `--mode pack|inline-send`, `--terrain`, `--seed`, `--players`,
`--ticks` and `-- <bench_v2 args>`; `ab` file mode (saved JSON sets) rejects the
run-only flags with exit 64 because it runs no benchmark. Run profiles build once
(`cargo build --release -p tide-server --example bench_v2 --features bench`),
reuses a fresh binary (`SKIP_BUILD=1`; stale sources refuse unless
`--allow-stale`, which never permits a missing binary), hold the host-wide `flock` (`BENCH_LOCK`, default
`/tmp/opencode/mmo-cpu-bench.lock`) and refuse a concurrent benchmark, print
preflight and progress/ETA on stderr (TTY, or `--progress`), and write gitignored
raw artifacts under `research/runs-cpu/bench-v2/<exp>/...`. `ab` exec mode holds
the same lock and runs the build/staleness check only when a side uses this
worktree's binary, but has no preflight/ETA loop; `ab` file mode takes no lock.
Exit codes: 0 ok/PASS, 1 NO-WIN/gate or bench error, 2 INCONCLUSIVE/cap/noisy
host, 64 usage, 130 interrupted.

Gate tiers (`07-bench-v2/README.md` §6, `04-execution-gates.md`):

- **Hard local gate** — pack mode over the production fanout core and Packer
  for shared hot-path CPU (AOI/scan, cells/grid, Packer/serialization,
  `simulate`) and deterministic invariants. Requires paired runs
  (`cpu_verdict.py` enforces >=3 pairs; the `ab` exec default is 3 ABBA
  blocks = 6 pairs), a pre-registered primary metric/threshold, CV gate,
  consistent pair signs, and unchanged bytes/neighbors/records. `ab` maps
  schema-v3 JSON through `cpu_ab.sh`/`cpu_verdict.py` (primary
  `total_tick_ms_p50`; drift `avg_payload_bytes_per_player_s,avg_neighbors`).
- **Full-send local gate** — inline-send mode for TX/session/queue/flush/barrier
  changes. On a 4-core host it is `topology_limited=true` and cannot
  hard-promote sender/threading/topology decisions.
- **Official/target confirmation** — ENA/NIC behavior, 8-vCPU topology and any
  absolute-score claim need a target-like 8-vCPU run or the official benchmark.
  Local absolutes are never official forecasts.

Legacy status: `bench_fanout` and `bench_tx` remain readable historical
harness/M0 evidence (the `37d1723` baseline stays reproducible) but are **not
new gates**. `bench_fanout` pack mode omits production work-units, session/TX,
kernel send and `flush_workers`; `bench_tx` is a TX-only microbench, not the
full server path. Old pack-mode E2/E3.2 conclusions are
**provisional** and must be re-gated with Bench v2 full-send + matched budget
(note: on a 4-core host full-send stays `topology_limited`, so it cannot
hard-promote sender/threading/topology claims) or official evidence. Never mix
legacy pack numbers with Bench v2 schema-v3 rows.

## v4 workflow: leaf / CPU-bench-first / CodeRabbit / rollback

Authoritative text: `research/plans/06-v4-scale/README.md` (§2 rules, §4
protocol, §6 ladder) and `research/plans/06-v4-scale/00-governance.md`;
short checklist in `CONTRIBUTING.md`. Summary:

- **Leaf split rule.** One issue = one leaf = one small PR, ≤500 changed code
  LOC (add+del over `.rs`/`.js`/`.mjs`/`.html`/`.sh`/`.py`/`.css`/`.toml`/
  `.yml`/`.yaml`; excl. `Cargo.lock`, `*.md` docs, byte-identical mirror
  copies — divergent mirrors count). If a change would exceed 500, STOP and
  split it into smaller leaf issues before implementation/opening the PR.
  Check with `bash scripts/check_pr_size.sh` (E0.1; CI runs that same gate)
  or manually via `git diff --numstat origin/main...HEAD`.
- **CPU-bench-first pre-registration & acceptance (plan §4).** Every
  engine/gameplay leaf pre-registers one falsifiable hypothesis, one variable,
  baseline/candidate commands and exact thresholds in
  `experiments/NNNN-<slug>/README.md` **before** running, with controls fixed
  (pinned cores 0-3, native release build, hotspot seed 42 / bot seed 12345,
  same terrain/scenario/build, sequential ABBA pairs, CV <3% performance /
  <5% powersave documented). Default gate on valid CV-passing runs: primary
  metric ≥5% in the predicted direction (≥3 pairs), `total_tick_ms_p50`
  regression ≤2%, traffic/correctness invariants within ±3%. Explicitly-marked
  preparatory leaves use the neutrality gate instead (≤2% p50/p99 regression,
  tests green, bounded memory) and cannot be claimed as wins. **Verdict drives
  action:** PASS → ≤500-LOC PR with evidence; FAIL → no behavior merge,
  evidence-only PR (0 code LOC), close as `rejected` (or split).
- **Evidence/verdict tracking.** Raw run dirs (git-ignored `research/runs*/`)
  path-recorded; durable rows in `research/cpu_results.csv` /
  `research/results_v2.csv`; experiment README (Results/Bottleneck/Next) and
  `research/INDEX.md` + `research/SESSION.md` updated with an explicit verdict
  (`kept`/`rejected`/`inconclusive`; runner `PASS`/`NO-WIN`/`INCONCLUSIVE`).
  Corrections are new runs/rows, never edits to old artifacts.
- **CodeRabbit policy (plan §2 rule 6).** Max **3 review rounds per PR**.
  Major/critical/blocking findings are merge stoppers at any round: fix (or
  explicitly justify/waive) to **zero unresolved major threads** before merge.
  Minor/nitpick findings remaining after the round limit are non-blocking:
  file a follow-up issue labelled `coderabbit-minor`, add a row to
  `research/CODE_REVIEW_FOLLOWUPS.md`, ack the thread with that link, and move
  forward. Fix quick minors earlier when possible.
- **Rollback ladder (plan §6).** Every leaf states its rollback (reject
  branch/no merge, revert PR, flag default-off, restore previous map).
  Milestone official runs always keep the **current highest-scoring proven
  green SHA at rollback time** (initially `37d1723` = 19,000, superseded when
  an official milestone improves and passes CI) — never a hard-coded older
  SHA. Local numbers are A/B deltas only; they never override an official
  score or a failed gate.

## Bottleneck taxonomy (see findings/BOTTLENECKS.md)

- **B1 fan-out scan CPU** — candidate checks per viewer per tick.
- **B2 fan-out copy/pack CPU** — per-viewer serialization + memcpy.
- **B3 kernel send CPU** — `sendmmsg`/GSO per-datagram cost, syscall count.
- **B4 NIC egress/allowance** — sustained Gbps + microburst shaping (not locally measurable).
- **B5 crowd density** — bytes/player growth with N (spawn/terrain/venue design).
- **B6 tick scheduling** — catch-up spirals, sleep granularity, overload behavior.
- **B7 RX path** — per-datagram syscall + session-map cost.
- **B8 extensions/global traffic** — feed/minimap/wallet bytes to every player.

## Honesty rules

- Report invalid/void runs as such; never cherry-pick the best repetition silently
  (all runs land in `results.csv`).
- A delta without a mechanism is `inconclusive`, however large.
- Local effect ≠ official effect. Mark every claim: **locally measured** /
  **officially measured** / **hypothesis**.
- Corrections are new experiments/rows, never edits to old raw artifacts.
