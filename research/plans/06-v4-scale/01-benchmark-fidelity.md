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
split + late-window metrics emitted; TX microbench reproducible; A/B verdict
runner emits machine-readable PASS/NO-WIN/ROLLBACK; golden M0 recorded with CV
<5% (powersave) at 20k converge (3 reps), 22k transit/steady (3 reps), allocs,
RSS, phases.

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
- **CPU gate:** 20k×700 ticks completes <45 s on local 4 cores; baseline run
  shows peak 5 s bytes/steady ≥1.6× and peak fanout/steady ≥1.25× (if not, fix
  kinematics before proceeding); deterministic seed; existing scenarios
  unchanged (± no code path change). Evidence in experiment README + CSV.
- **Rollback:** branch only until gate; revert if ratios/regression fail.

### E1.2 — Phase, late-tick & peak-window instrumentation
- **Files:** `bench_fanout/{metrics.rs,main.rs,cli.rs}` + `research/bench/parse.py`
  / `cpu_bench.sh` consumers within ≤500 LOC; versioned JSON extension.
- **Change:** per-tick timers for `scan` (build_view), `pack` (Packer/stream),
  and queue/send placeholder; report p50/p95/p99/max for each; count ticks whose
  total >50 ms per 5 s window and `late_ticks_total`; add per-5 s peak fanout
  and peak wire bytes; keep existing 41 keys backward-compatible (add keys and
  schema note; update parser).
- **CPU gate:** unit tests for percentile/window aggregation; baseline 20k
  converge run prints phases; measured overhead of timers on golden bench ≤1%
  (take timestamps per tick outside hot loops / coarse buckets as needed); CV
  gate passes.
- **Rollback:** branch only until gate.

### E1.3 — TX/send microbenchmark (`bench_tx` or `--mode send-null` real path)
- **Files:** new `crates/server/examples/bench_tx/{main.rs,...}` or
  `bench_fanout` mode (≤500 LOC total new; reuse `tide::udp`/`Packer`).
- **Change:** drive the real Packer + `sendmmsg` + UDP GSO path at synthetic
  19k/20k/22k packet distributions derived from converge output, sending to a
  local discard/loopback address; measure syscalls, messages, segments, bytes,
  wall/user/sys time, p50/p95 per tick, RSS; flags for batch sizes and later
  GSO mode. Must use production packing code (no duplicate copy).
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
- **Run:** on v3 engine code (`origin/main` == submission `37d1723`) with E1
  harness: 20k converge ×3 (plus 1 extra rep if CV marginal), 22k transit ×3,
  22k steady ×3, 20k/19k reference closure; phases, late windows, TX baseline.
- **CPU gate/completeness:** all runs valid, CV <5% (powersave) on p50 and peak
  anchors; official-like peak/steady ratios documented; define M0 numbers and
  freeze them in experiment README; no code changes; docs PR CodeRabbit green.
- **Rollback:** if CV/ratios fail, fix harness leaf and rerun before E2 starts.
