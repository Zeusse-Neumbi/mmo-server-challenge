# Epic 1 — Benchmark fidelity: convergence CPU bench, phases, TX microbench & golden M0

**Goal:** make local CPU measurements reproduce the official v3 failure mode
before any optimization is attempted. **No E2/E3/E4 code starts before E1.5
golden M0 is merged.**

**Why:** official v3 hold 19k is healthy steady (35–37 ms fanout) but spikes to
47.3 ms avg / 53.8 ms worst / 63 late ticks per 5 s at phase ~620 after each
hotspot jump (out 1.1→2.01 GB/s). The current bench translates Swarmers in
parallel (`target = new_spot + home_offset`), uses a 45/25/20/5/5 mix instead of
40/40/20, lacks scan/pack/send phases, late-tick windows and per-5 s peaks.
Local flat ~31 ms misses the bottleneck.

**Exit gate (all leaves accepted):** `converge` scenario reproduces peak/steady
ratios (bytes ≈1.6–2.0×, fanout ≈1.25–1.35× at 20k, phase ~500–650); phase
split + deadline/rebase-aware late-window metrics emitted; TX microbench
(`bench_tx` or `bench_fanout --mode send-null`, whichever E1.3 shipped)
reproducible; A/B verdict runner emits machine-readable `PASS` / `NO-WIN` /
`INCONCLUSIVE` (mapped: `PASS`=kept; `NO-WIN`/`INCONCLUSIVE`=rejected/rollback
with evidence); golden M0 recorded with CV <5% (powersave) at 20k converge
(3 reps), 22k transit/steady (3 reps), allocs, RSS, phases.

## Leaves (each one PR ≤500 code LOC; split if larger)

### E1.1 — `bench_fanout` official-mix `converge` scenario
- **Files:** `crates/server/examples/bench_fanout/{scenario.rs,cli.rs,main.rs}`
  (keep every file ≤500 lines).
- **Change:** add `--scenario converge`: 40% Swarmers / 40% Wanderers / 20%
  Users (plus existing churn/tester mix if needed, documented); warmup around
  period-0 hotspot; at m_idx=0 advance hotspot 3,000 u and make Swarmers move at
  5 u/tick toward the new hotspot until within hotspot radius (200 u), then pick
  a uniform target within 1.5r (300 u) and move there, settling; run 700
  measured ticks so the arrival/convergence peak is covered. Preserve existing
  `steady`/`transit`/`mixed` outputs/regressions.
- **CPU gate:** 20k×700 ticks completes <45 s on local 4 cores; using metrics
  already emitted by the current bench — `peak_bytes_per_player_s` and
  `fanout_pack_ms` p99/max for the converge peak, compared against a **separate
  steady-state sample** taken after Swarmers settle and before the next jump.
  Normalize BOTH numerator and denominator identically: steady bytes =
  mean per-tick total bytes / players × `tick_hz` (**bytes per player per
  second**, same units as `peak_bytes_per_player_s`; NOT raw total bytes and
  NOT `avg_bytes_per_player_s`, which averages the whole run including the
  spike), and steady fanout = mean `fanout_pack_ms` over the settled ticks
  (ms). Baseline shows peak/steady bytes ratio ≥1.6× and peak fanout/steady ≥1.25×
  (if not, fix kinematics before proceeding). No dependency on E1.2's new 5 s
  window fields. Deterministic seed; existing scenarios unchanged (± no code
  path change). This is a **preliminary single-tick gate only**: the full M0
  freeze acceptance in E1.5 requires the **5 s-window** peak/steady ratios to
  meet the same thresholds (≥1.6× bytes, ≥1.25× fanout) so a single spike
  tick cannot pass while the 5 s average is flat. E1.2 then adds 5 s-window
  aggregation on top of this scenario. Evidence in experiment README + CSV.
- **Rollback:** branch only until gate; revert if ratios/regression fail.

### E1.2 — Phase, late-tick & peak-window instrumentation
- **Files:** `bench_fanout/{metrics.rs,main.rs,cli.rs}` + `research/bench/parse.py`
  / `cpu_bench.sh` consumers within ≤500 LOC; versioned JSON extension.
- **Precondition:** E1.1 `converge` scenario merged (so E1.2's 20k converge
  baseline exists); E1.1 gate does not depend on E1.2 outputs.
- **Change:** per-tick timers for `scan` (build_view), `pack` (Packer/stream),
  and queue/send placeholder; report p50/p95/p99/max for each; model late ticks
  with production's **absolute deadline + sleep-to-deadline + carryover +
  rebase**, in this exact per-tick order: start `now=0, next=0,
  window_start=0`; for each measured tick duration `d`:
  `now += d; t_end = now; next += 50 ms`; **then** the report/window check —
  production reports (`last_report.elapsed() >= 5s`) at the end of tick work,
  **after `now += d` and before sleep-to-deadline** — using the **pre-sleep**
  tick-end time `t_end` (never post-sleep `now`):
  `if t_end - window_start >= 5 s { report window; late = 0; window_start = t_end }`;
  **only after that** classify the current tick:
  `if now < next { now = next } else { late++;
  if now - next > 2 × 50 ms { next = now } }` (matches `rebase_ticks=2` and
  production sleep in `crates/server/src/game/mod.rs`). Because the window
  closes **before** the current tick is classified, the reset profiler then
  receives that tick's late increment, so it belongs to the **next** window;
  the advanced post-sleep clock is used only for deadline arithmetic. Model
  this order exactly: close an elapsed-time window
  (`t_end - window_start >= 5 s`, pre-sleep `t_end`) before counting the
  current tick's late status; that late status increments the next window.
  At the end of the measured run, flush/report the final partial window if
  any ticks were recorded **or any late event was counted** since the last
  close (trailing flush), rather than dropping it — a late event from the
  closing tick belongs to the next window, so a late-event-only final window
  must still flush. The flushed partial window is reported **separately** and
  excluded from per-5 s peak fanout, peak wire bytes, and M0/gate anchors
  (peaks/anchors use closed full 5 s windows only). Test vectors:
  `[99 × 40 ms, 60 ms]` → first 5 s window reports
  **0** late ticks and the 60 ms tick's late event appears in the following
  window; `[100 × 40 ms, 99 × 40 ms, 60 ms, 40 ms]` → window late counts
  **`[0, 1, 1]`** (final `1` via the trailing flush). Keep fixed
  100-tick buckets only as separate diagnostics, never as M0/gate anchors. Add
  per-5 s peak fanout and peak wire bytes from measured per-tick totals using
  the same elapsed-time windows; keep existing 41 keys backward-compatible (add
  keys + schema note; update parser).
- **CPU gate:** unit tests for percentile/window aggregation **and the
  deadline/rebase/window-order simulation** covering `[55,46]` → two late
  ticks, `[40,20,15,60]` → one late tick (early-tick sleep advances clock),
  `[10,60]` → one late tick, `[99×40,60]` → first window 0 late / next
  window 1 late, and `[100×40, 99×40, 60, 40]` → window late counts
  `[0, 1, 1]` (including the trailing flush of the final partial window;
  the flushed partial window is used only for these late-count vectors and
  never as a peak/M0/gate anchor);
  tests for elapsed-time window closure on pre-sleep `t_end`;
  baseline 20k converge run prints phases/windows; measured overhead of timers
  on golden bench ≤1% (take timestamps outside hot loops / coarse buckets as
  needed); CV gate passes.
- **Rollback:** branch only until gate.

### E1.3 — TX/send microbenchmark (`bench_tx` or `--mode send-null` real path)
- **Files:** new `crates/server/examples/bench_tx/{main.rs,...}` or
  `bench_fanout` mode (≤500 LOC total new; reuse `tide::udp`/`Packer`).
- **Change:** drive the real Packer + `sendmmsg` + UDP GSO path at synthetic
  19k/20k/22k packet distributions derived from converge output, sending to a
  local discard/loopback address; measure syscalls, messages, segments, bytes,
  wall/user/sys time, p50/p95 per tick, RSS; flags for batch sizes and later
  GSO mode. Must use production packing code (no duplicate copy). Choose and
  document **one** shipped name (`bench_tx` or `bench_fanout --mode send-null`)
  and use it consistently in E2 gates.
- **CPU gate:** reproducible CV <5% on powersave; 20k run <30 s; baseline
  numbers recorded in `cpu_results`/experiment README.
- **Rollback:** branch only until gate.

### E1.4 — CPU A/B verdict runner (`cpu_ab.sh` / `ab_compare` extension)
- **Files:** `research/bench/cpu_ab.sh` (+ Python verdict helper if needed;
  files ≤500 lines), `research/METHOD.md` update ≤500 total.
- **Change:** runs/reads baseline vs candidate CPU runs, interleaves ABBA,
  computes medians/ranges/per-pair signs, CV gate, byte/neighbor ±3% drift WARN,
  checks pre-registered primary metric/threshold, prints/writes machine-readable
  `PASS` / `NO-WIN` / `INCONCLUSIVE` + exit code; golden fixture tests for
  pass/fail/CV-warn.
- **CPU gate:** self-test fixtures pass; script shellcheck/bash -n; dry-run on
  existing JSON fixtures succeeds; docs list exact planned commands.
- **Rollback:** revert PR.

### E1.5 — Golden M0 baseline & calibration evidence
- **Files:** evidence only (`research/experiments/0026-v4-bench-baseline/README.md`,
  `research/cpu_results.csv` rows, `research/INDEX.md`, `SESSION.md`,
  `plans/06-v4-scale/README.md` M0 link).
- **Run:** after E1 harness PRs are merged, run the E1 harness against **root
  engine files verified byte-identical to the v3 submission engine baseline**
  (`crates/common/src/**`, `crates/server/src/**`, relevant `Cargo.toml` vs
  commit `37d1723`'s submission copies; record a SHA-256 manifest and assert
  equality before benchmarking; do **not** treat `origin/main` or harness
  commit as the engine revision). Record engine manifest hash and harness
  revision/diff hash separately in `meta.txt`/README. Runs: 20k converge ×3
  (plus extra rep if CV marginal), 22k transit ×3, 22k steady ×3, 20k/19k
  reference closure; phases, late windows, TX baseline.
- **CPU gate/completeness:** engine manifest equality verified and recorded;
  all runs valid, CV <5% (powersave) on p50 and peak anchors; **5 s-window
  peak/steady ratios must meet ≥1.6× bytes and ≥1.25× fanout before M0
  freezes** (E1.1 single-tick check is only a preliminary gate); define M0
  numbers and freeze them in experiment README; no engine code changes; docs
  PR CodeRabbit major findings resolved (minors per policy §2.6).
- **Rollback:** if CV/ratios fail, fix harness leaf and rerun before E2 starts.
