# 06 — Follow-up experiments (2026-12-22)

**Branch:** `research/followup-20261222`
**Base:** `origin/main` at `39fafd3` (E4.1 merged, #131)
**Verdict evidence:** `research/campaign/archive/verdicts/` (copied from
`/tmp/opencode/rebench/` on 2026-12-22)
**Related reports:** [00 synthesis](00_CAMPAIGN_SYNTHESIS.md),
[03 benchmark audit](03_BENCHMARK_AND_METHOD_AUDIT.md),
[04 implementation ideas](04_IMPLEMENTATION_IDEAS.md)

This report records four follow-up A/B experiments and the archive/merge state at
the end of the campaign. It is written after the runs and states the results
honestly: **none of the four candidates was kept.** Two had invalid measurement,
two were valid `NO-WIN` results, and none showed the pre-registered ≥5% win on
its primary metric.

## 1. Decision summary

| # | Candidate | Base | Verdict | Primary metric Δ | Guard | CV | Decision |
|---|---|---|---:|---:|---|---|---|
| A1 | `420c544` single-range chat scan | L3 | `INCONCLUSIVE` | `total_tick_ms_p50` **+3.08%** (worse) | FAIL (+3.08% > 2%) | candidate 12.98% FAIL | rejected / not kept |
| A3 | `ad9b70c` per-socket survey phase, attempt 1 | L3 | `INCONCLUSIVE` | `window5s_mean_fanout_ms_median` **−4.60%** | pass (+0.16%) | baseline 5.74% FAIL | rerun |
| A3 | `ad9b70c`, attempt 2 (2 full warmups/side) | L3 | `NO-WIN` | `window5s_mean_fanout_ms_median` **−0.58%** | pass (+1.32%) | 0.83 / 0.77% valid | rejected / not kept |
| A4 | `88f9c30` cell occupancy bitset | main | `NO-WIN` | `total_tick_ms_p50` **+1.83%** (worse) | pass (scan −1.60%) | 0.81 / 0.97% valid | rejected |
| A5 | `ee1fc03` timer slack = 1 ns | main `1be532b` | `INCONCLUSIVE` | `total_tick_ms_p99` **+0.68%** (worse) | pass (p50 −3.18%) | candidate 5.13% FAIL | not kept |

Positive Δ = candidate larger. For every metric here lower is better, so a
positive Δ is a regression and a negative Δ is an improvement.

## 2. Method, pre-registration and assumptions

**Harness.** `research/bench/cpu_ab.sh` (ABBA executor) +
`research/bench/cpu_verdict.py` (verdict logic), on the local 4-core host. Each
block runs `A B B A`, so 3 blocks give **6 matched pairs** paired by index. The
gate logs confirm this order (`a1-chat-range-gate.log`, `cell-bitset-gate.log`,
`timer-slack` run dirs). No test or build was rerun for this report; it is docs
only.

**Pre-registered gates.** The gates are recorded in each verdict's `config`
block, written before the run and not changed afterwards:

- `min_improvement_pct = 5.0` on the primary metric, with ≥4 of 6 pairs in the
  improving direction (`sign_required = 4`).
- CV gate ≤5% on `total_tick_ms_p50` (`--governor powersave`; performance would be
  3%). A CV failure makes the verdict `INCONCLUSIVE`, not a win or loss.
- Guard: ≤2% regression on the guard metric.
- Drift: `avg_payload_bytes_per_player_s` and `avg_neighbors` within 3% (all four
  runs were exact, 0.00%).

**Assumed command shape.** The gate logs record run directories, not the full
CLI, so the exact per-run flags are reconstructed from the verdict `config` and
`cpu_ab.sh`'s documented semantics (this is an assumption, not a quoted command):

```sh
CPU_AB_GOVERNOR=powersave research/bench/cpu_ab.sh --pairs 3 \
  --baseline-cmd 'taskset -c 0-3 <bench_v2 … baseline binary> "$CPU_AB_OUT"' \
  --candidate-cmd 'taskset -c 0-3 <bench_v2 … candidate binary> "$CPU_AB_OUT"' \
  --primary <K> --direction lower --min-improvement-pct 5 --min-pairs 3 \
  --guard-metric <K> --guard-max-regression-pct 2 \
  --drift-metrics avg_payload_bytes_per_player_s,avg_neighbors --drift-pct 3 \
  --cv-metric total_tick_ms_p50 --out <verdict>.json
```

**Workloads recorded by the verdicts.**

- A1, A3, A4: `bench_v2` pack mode, 20,000 players, 4 workers, 700 ticks,
  40-tick warmup, 7 five-second windows (`paced = 0`).
- A5: `bench_v2` paced profile, 1,000 players, 16 ports, 120 ticks, 10-tick
  warmup, 2 five-second windows. `paced = 1`, `pace_valid = 1`,
  `topology_limited = 1`.

**Baselines.** A1 and A3 ran against an L3 build (`feat/e3-5-chat-window-v2`
at `7700e2b`; the chat-window change is `a32ea49`, later merged as `258d280`,
#128). A4 and A5 ran against `main` at `1be532b` (contains L3 and E2.4c, before
E4.1). Warmups were run per side before each ABBA set
(`*-warmA.json` / `*-warmB.json` in `/tmp/opencode/rebench/`).

## 3. A1 — single-range chat-speaker scan (`420c544`, on L3)

**Hypothesis.** A chat message's speaker is found by one range scan instead of
the general viewer path, so the survey/scan work for chat-heavy ticks drops.

**Protocol.** 3 blocks / 6 pairs, pack mode, 20,000 players. Primary
`total_tick_ms_p50`, guard `total_tick_ms_p50`, CV metric
`total_tick_ms_p50`.

**Verdict `INCONCLUSIVE`** (`verdicts/a1-chat-range-verdict.json`):

- Primary `total_tick_ms_p50`: 24.975136 → 25.744001 ms, **+3.078524%**
  (worse, `improvement_pct = −3.078524`).
- `scan_worker_ms_p50`: 71.790823 → 69.977879 ms, **−2.525314%** (better, but not
  the primary and not the guard).
- CV: baseline 5.194860%, **candidate 12.983467% > 5%** → gate FAIL.
- Guard: `total_tick_ms_p50` regressed 3.078524% > 2% → FAIL.
- Signs: 3/6 improved (need 4).
- Warnings: CV gate FAIL; guard regressed 3.0785%.

**Decision: rejected, not kept.** The scan-side improvement (−2.53%) is smaller
than the total-tick regression (+3.08%) and the candidate is too noisy (CV 13%)
to trust either way. No code from this experiment is carried forward.

## 4. A3 — per-socket survey phase balance (`ad9b70c`, on L3)

**Hypothesis.** Survey phases are balanced per UDP port/socket, so one busy socket
cannot dominate a survey window; primary is the 5 s mean fan-out median.

**Attempt 1** (`verdicts/survey-balance-r1-verdict.json`) — `INCONCLUSIVE`:

- Primary `window5s_mean_fanout_ms_median`: 25.700535 → 24.517187 ms,
  **−4.604371%** (nominally better, below the 5% bar).
- `total_tick_ms_p50`: 25.341782 → 25.381346 ms, +0.156122% (guard pass).
- `scan_worker_ms_p50`: 72.867314 → 70.859376 ms, −2.755609%.
- CV: **baseline 5.744725% > 5%** (candidate 1.654264%) → FAIL.
- Signs: 3/6.

Because the baseline, not the candidate, was noisy, the set was rerun.

**Attempt 2** (`verdicts/survey-balance-r2-verdict.json`, 2 full warmups per side)
— `NO-WIN`:

- Primary `window5s_mean_fanout_ms_median`: 21.688001 → 21.563040 ms,
  **−0.576171%** (0.58% better, far below 5%; 3/6 signs).
- `total_tick_ms_p50`: 22.331459 → 22.627285 ms, **+1.324707%** (worse; guard
  passes because the limit is 2%).
- `scan_worker_ms_p50`: 64.078813 → 63.813626 ms, −0.413845%.
- CV: 0.825624% / 0.768154% → valid.
- Warning: primary improvement 0.576% (need ≥5%), signs 3/6 (need ≥4).

**Decision: rejected, not kept.** With a valid CV the effect collapses from
−4.6% to −0.58% while total tick gets 1.32% worse. The earlier −4.6% is best
explained as host drift, not a real win. No code carried forward.

## 5. A4 — cell occupancy bitset (`88f9c30`, on main)

**Hypothesis.** A bitset of occupied cells lets the grid scan skip empty cells,
cutting `scan_worker` time; guard is therefore `scan_worker_ms_p50`, primary is
`total_tick_ms_p50`.

**Protocol.** 3 blocks / 6 pairs, pack mode, 20,000 players.

**Verdict `NO-WIN`** (`verdicts/cell-bitset-verdict.json`):

- Primary `total_tick_ms_p50`: 22.057124 → 22.460572 ms, **+1.829105%** (worse;
  `improvement_pct = −1.829105`).
- Guard `scan_worker_ms_p50`: 63.350697 → 62.340034 ms, **−1.595346%** → guard
  passes, and this is the only positive signal.
- `window5s_mean_fanout_ms_median`: 21.107409 → 21.429741 ms, +1.527106% (no
  clear change; within run noise).
- CV: 0.809131% / 0.965199% → valid.
- Signs: 1/6 improved.
- Warning: primary improvement −1.829% (need ≥5%), signs 1/6.

**Decision: rejected.** The scan saving exists but is too small to move total
tick; total tick is 1.83% worse and only 1 of 6 pairs improved. No code carried
forward.

## 6. A5 — timer slack `prctl(PR_SET_TIMERSLACK, 1)` (`ee1fc03`)

**Hypothesis.** Pinning latency-critical threads to 1 ns timer slack reduces
wake-up latency and tail tick jitter (`total_tick_ms_p99`).

**Protocol.** Paced profile at 1,000 players, 3 blocks / 6 pairs, 120 ticks,
`topology_limited = 1`. Primary `total_tick_ms_p99`, guard `total_tick_ms_p50`.
The paced runs were locally valid (`paced = 1`, `pace_valid = 1`), but the
topology is limited by the 4-core host.

**Verdict `INCONCLUSIVE`** (`verdicts/timer-slack-verdict.json`, raw numbers):

- Primary `total_tick_ms_p99`: baseline median **7.809058 ms** → candidate
  **7.861956 ms**, Δ **+0.677393%** (worse, not the ≥5% win).
- Guard `total_tick_ms_p50`: **4.734426 → 4.583882 ms, −3.179762%** → guard
  passes.
- CV: baseline **3.404935%**, candidate **5.126669% > 5%** → FAIL.
- Pairs: 6; signs 4/6 improved (the sign gate is met at 4, but the primary
  median is worse and the CV gate fails).
- Other medians: `fanout_full_ms_p50` −4.19%, `scan_worker_ms_p50` −4.59%,
  `send_worker_ms_p50` −7.52%, `sim_ms_p50` +64.28%.

**Decision: not kept; effect not proven.** The p99 result is worse (+0.68%) and
the candidate CV is 5.13%, above the 5% limit. There is **no claim of production
jitter improvement** from this experiment. The p50/worker medians move in a
favorable direction but are not the primary and are not enough to promote.

## 7. Archive of reopened/rejected candidates

The following candidate documents (and the E3.3 patch) were moved under
`research/campaign/archive/` so the rejected evidence stays in the repo:

| Archive file | Experiment | Outcome |
|---|---|---|
| `0035-e3-1-cells32-README.md` | E3.1 32 u cells | rejected, CPU gate not met |
| `0036-e3-5-grid-history-share-README.md` | E3.5 grid/history share | rejected at prerequisite gate |
| `0037-e3-3-simd-near-inside-README.md` + `.patch` | E3.3 SIMD NEAR/INSIDE | rejected, 0/6 pairs, local regression |
| `0038-e4-2-map-candidates-README.md` | E4.2 map generator/validator | kept as offline tool; no CPU claim |
| `0039-e2-4a-sender-core-README.md` | E2.4a sender threads | kept for correctness; no CPU win claimed |
| `0040-e3-2-scheduler-README.md` | E3.2 dense-cell scheduling | rejected, no CV-valid ≥5% set |
| `0042-e2-4b-sender-bench-README.md` | E2.4b sender bench integration | not promoted |
| `0044-e4-3-map-pilot-README.md` | E4.3 map pilot | no candidate carried forward |
| `0045-e4-4-map-variants-README.md` | E4.4 map variants | no candidate carried forward |
| `0049-benchv2-b4-fullsend-README.md` | Bench v2 B4 full-send | held, 797 LOC > 500, split into B4a/B4b |

The rebench verdicts are archived alongside in
`research/campaign/archive/verdicts/`: `a1-chat-range-verdict.json`,
`cell-bitset-verdict.json`, `survey-balance-r1-verdict.json`,
`survey-balance-r2-verdict.json`, `timer-slack-verdict.json`. Older rebench
verdicts for E3.1/E3.2/E3.3/E3.5-prev-AABB remain under
`research/campaign/evidence/`.

## 8. Landed work and submission state

- **E4.1 terrain-aware converge flow steering** merged: #131, `39fafd3`.
- **L3 exact per-viewer chat window** merged: #128, `258d280` (the local `PASS`
  result; see 03 §6.5).
- **E2.4c concurrent sender wake / bounded backpressure** merged: #127,
  `081423c`.
- **Submission branch** `submission/openwater-zeusse-neumbi` synced to
  `5fa7a37`; an official benchmark was requested upstream. No official result is
  claimed here.

## 9. Limitations

- **Host:** 4-core Intel i7-1165G7 laptop on the `powersave` governor, shared with
  the agent and builds; local absolute numbers are not official forecasts.
- **Modes:** the AOI results are pack-mode (20k players, in-process synthetic
  load); the timer-slack result is paced but `topology_limited` at 1,000 players.
  Neither reproduces the official 8-vCPU AWS topology, ENA, external `tide-bot`
  load generator, or ramp/hold score.
- **Statistics:** 3 blocks / 6 pairs is the documented minimum; between-run CV
  and a single host mean small effects (<2%) cannot be separated from drift.
  Two of these four sets failed CV, and the one that looked best at −4.6%
  collapsed to −0.58% when rerun with a valid baseline.
- **Provenance:** `bench_v2` records the runtime checkout SHA, not necessarily
  the candidate binary's SHA (03 §Executive summary); the verdicts here are
  identified by the candidate commits named above and the archived files.

## 10. Evidence index

- `research/campaign/archive/verdicts/a1-chat-range-verdict.json`
- `research/campaign/archive/verdicts/survey-balance-r1-verdict.json`
- `research/campaign/archive/verdicts/survey-balance-r2-verdict.json`
- `research/campaign/archive/verdicts/cell-bitset-verdict.json`
- `research/campaign/archive/verdicts/timer-slack-verdict.json`
- Raw run JSONs, warmups and gate logs: `/tmp/opencode/rebench/` (ephemeral;
  the verdicts above are the durable copy).
