# 07 — Official `5fa7a37` autopsy and final local probes

**Date:** 2026-12-23
**Branch:** `research/final-campaign-20261223` (based on `origin/main` `d6cf453`)
**Official run:** GitHub Actions run `51194736325`, upstream PR #13, commit
`5fa7a37` (submission branch `submission/openwater-zeusse-neumbi`).
**Official artifact copy:** `research/campaign/archive/official-51194736325/`
(`ramp.json`, `hold19000.json`, `ramp.log`, `hold19000.log`, `server-ramp.log`,
`server-hold19000.log`, `ena_after.txt`, `check.log`; copied from
`/tmp/opencode/official-51194736325` on 2026-12-23).
**Local verdicts:** `research/campaign/archive/verdicts/microbundle-verdict.json`,
`research/campaign/archive/verdicts/morton-cells-verdict.json`.
**Related reports:** [00 synthesis](00_CAMPAIGN_SYNTHESIS.md),
[03 benchmark audit](03_BENCHMARK_AND_METHOD_AUDIT.md),
[06 follow-up experiments](06_FOLLOWUP_EXPERIMENTS_2026-12-22.md),
[`0025` v3 official 19k autopsy](../experiments/0025-v3-official-19k/README.md).

This report records the official result of the current submission, the server-log
autopsy of that run, and two local probes run after it. It is docs/evidence only.
The headline is deliberately unexciting: **the official score stayed at 19,000
with L3 included.** The local L3 pack win did not translate into a higher
official score, and the hold p99 is slightly worse than v3. I attribute the
difference to run-to-run noise / host and seed variation, not to a proven L3
regression, and I do not overclaim either way.

## 1. Official result (run `51194736325`)

Seed `562176535`, 32 tide-bot shards, 2-layer terrain (0.0% blocked, connected).
Conformance (`check.log`): 200 players × 120 s, **CONFORMANT** (every core check
passed; tick jitter p95/p99 1/1 ms; visibility near 0/9928 and far 0/44215
missed; 0 wrong positions/moves/acks; 0 protocol violations; USE odds within
5 sigma).

| Stage | Result | Tick p50 / p95 / p99 | Input p95 | Visibility | Notes |
|---|---|---|---|---|---|
| Ramp 1,000–19,000 | **PASS** each step | 19k: 12 / 25 / 31 ms | 84 ms | 100.000% | 19k step 68,633 B/p/s; 0 missed, 0 drops |
| Ramp 20,000 | **FAIL** | **106 / 122 / 134 ms** | 87 ms | 100.000% | missed 0.17%, drops 0; failures `tick p95 122ms`, `tick p99 134ms` |
| Ramp 19,500 | **FAIL** | **105 / 158 / 215 ms** | 88 ms | 100.000% | missed 0.18%, drops 0; failures `tick p95 158ms`, `tick p99 215ms` |
| **Hold 19,000 × 300 s** | **PASS** | **12 / 26 / 54 ms** | 84 ms | **100.000%** | **hold-step 72,268 B/p/s**; whole-run 52,155 B/p/s; input p99 90 ms |
| **Score** | **19,000** | | | | ramp tie-break 48,974 B/p/s; odds PASS; 0 drops, 0 missed |

Hold counters (`hold19000.json`): 114,026,080 ticks, 411,853,023,040 bytes in,
379,620,477 datagrams, 931 logins, 0 login timeouts, 0 missed ticks, 0 drops, 0
stalls, `loop_slow` 3. `ena_after.txt`: all ENA allowance counters 0 (no
bandwidth/PPS/conntrack/link-local exceeded). The server logs show
`slow-kicks 0` and `udp-tx-drops 0` in every window. The ramp log order is 20k
first, then 19.5k (the ramp descends after the first failure).

Server topology in the log header: `io threads 16 | fan-out threads 8 | tx mode
inline | frenzy seed 562176535`.

## 2. Compared with the v3 19,000 baseline

v3 is `37d1723`, run `49636474991`, seed `684978865`
([`0025` README](../experiments/0025-v3-official-19k/README.md)). Both runs score
19,000; the passing/failing steps are the same.

| Metric | v3 `37d1723` | `5fa7a37` (this run) | Δ |
|---|---:|---:|---:|
| Score | 19,000 | 19,000 | 0 |
| Ramp 19k p50/p95/p99 | 12 / 25 / 30 | 12 / 25 / 31 | p99 +1 ms |
| Ramp 19.5k p95/p99 | 63 / 100 | 158 / 215 | worse, both FAIL |
| Ramp 20k p50/p95/p99 | 106 / 122 / 130 | 106 / 122 / 134 | p99 +4 ms, both FAIL |
| Hold 19k p50/p95/p99 | 12 / 25 / 47 | 12 / 26 / 54 | p95 +1, p99 +7 ms |
| Hold-step B/p/s | 72,056 | 72,268 | +0.29% |
| Whole-run B/p/s (comment) | 52,671 | 52,155 | −0.98% |

Interpretation, kept conservative:

- **No official score increase from L3.** L3 (exact per-viewer chat window,
  merged #128 `258d280`) was a large local pack-mode win (total −44.69%, scan
  guard −52.57%, 5 s mean fanout −45.30%; `00_CAMPAIGN_SYNTHESIS.md` §idea
  ledger and `06` §8). The official score is still capped by the 19.5k/20k ramp
  failures, exactly as for v3.
- **Hold p99 is 54 vs 47 ms (+7 ms).** With one run per seed, a different bot
  seed (`562176535` vs `684978865`), a different host instance and a 100 ms pass
  limit, this is within plausible run noise. I do **not** claim L3 caused it, and
  I do **not** claim L3 reduced it. It is a reason to keep the official p99 as a
  tracked guard, not a reason to revert L3.
- The 19.5k step is much worse here (158/215 vs 63/100), while 20k p50/p95 is
  identical (106/122). That non-monotonicity is itself evidence that the failure
  is dominated by where the convergence window lands relative to the step, not
  by a clean per-player cost curve.

## 3. Server-log autopsy

Computed from the archived `server-ramp.log` and `server-hold19000.log`
(5 s report windows). "Full" windows are those at ≥18,900 online; "steady" is
fanout < 40 ms; "spike" is fanout ≥ 40 ms. The `fanout` field is the server's
own timer, not the benchmark's tick-jitter percentile.

### 3.1 Steady state vs convergence peaks

| Log | Full windows | Steady fanout min/median/max | Spike windows | Spike fanout (avg) | Spike worst |
|---|---:|---|---:|---|---|
| `server-ramp.log` | 36 | 34.0 / 37.1 / 39.9 ms | 12 | 40.5–49.6 ms | 43.4–56.9 ms |
| `server-hold19000.log` | 62 | 33.1 / 35.4 / 40.0 ms | 11 | 40.5–47.9 ms | 43.4–54.7 ms |

So steady state is roughly **33–40 ms** (median ≈35 ms hold, ≈37 ms ramp), and
every hotspot period produces a **convergence peak of ≈45–50 ms average with
≈53–57 ms worst** in the ramp (hold peaks ≈45–48 / ≈52–55). Late ticks occur
only in those spike windows: ramp 176 late ticks, all in the 12 spikes; hold 187
late ticks at full population, 171 of them in the 11 spikes. `sim` stays
0.3–0.4 ms and `grid` ≈1 ms at 19k, so the budget is entirely in the fanout
scope.

Each spike follows a hotspot jump and decays as chasers spread to their
personal targets: e.g. ramp 19k→20k windows go fanout 44.67 → 37.84 → 34.02,
and hold spikes fall back to ~35 ms within a few windows. This matches the v3
autopsy's phase-500–650 convergence shape.

### 3.2 Ramp failure mechanism

The mechanism documented for v3 in `0025` §Mechanism is reproduced by this run:

1. Steady fanout (~35 ms) is inside the 50 ms budget; the convergence window
   pushes average fanout to ~48–50 ms plus sim/grid overhead, crossing 50 ms on
   many ticks.
2. The tick loop's rebase policy (`crates/server/src/game/pacing.rs`; rebase once
   more than `rebase_ticks` behind, default `TIDE_REBASE_TICKS = 2`) resets the
   schedule, shifting it by ~a tick or more.
3. The bot's jitter is relative to the best schedule seen in a rolling window,
   so the shift shows up as ~100 ms median jitter for the rest of the step.

The signature is the p50: 20k is **106 ms** here and **106 ms** for v3, and
19.5k is **105 ms** here. The server side shows the same peak: spike windows at
20k reach 47.97 ms avg / 56.75 ms worst, at 19.5k 49.61 / 56.91 ms. The root
cause is CPU/tick headroom during the convergence peak, not steady state and not
the NIC (ENA counters 0).

### 3.3 What the official `fanout` timer includes

The official log's `fanout` is computed in `crates/server/src/game/mod.rs`
lines 399–422 as `prof.fan += t3 - t2`, where `t2` is after `encode_and_grid()`
and `t3` is after `w.fanout(&stats)` **and** `w.end_tick()` / UDP flush. In
`crates/server/src/game/fanout.rs` lines 120–132, `World::fanout` runs the shared
pack schedule and then, for UDP with `tx mode inline`, `flush_workers(stats)`
(the sender path is `send_tick` inside the schedule, line 88). So the official
"fanout" number is the **full production send path** (pack + `send_tick`/Tx +
`flush_workers` barrier), not the pack-only scope.

The local `bench_v2` pack mode measures the pack-local scope
(`fanout_pack_ms`, no sockets), while `--mode inline-send` adds the production
`send_tick`/Tx, the `flush_workers` barrier and loopback UDP/GSO
(`crates/server/examples/bench_v2/cli.rs` help text). This is the key
measurement caveat: a pack-mode win does not directly move the official
`fanout` number.

### 3.4 Why the L3 pack win did not raise the official score

L3 removed a large survey/scan penalty, and the official logs show `grid` ≈1 ms
and `sim` ≈0.35 ms at 19k, so AOI/scan work is no longer the visible cost. The
remaining ~35 ms steady and ~48–57 ms peak is in the fanout scope, which on the
official binary includes the kernel TX/sender path. The logs cannot split pack
from TX further, but the evidence points to the TX/full-fanout workload as the
bottleneck: ENA is not exceeded (so it is CPU/send-path, not link capacity), and
the failures happen when the send volume spikes (~2 GB/s, ~100k B/p/s in the
worst windows) during convergence.

Local full-send and paced runs on the 4-core host cannot certify this: the
full-send gate was receiver-limited with invalid quick runs (`0052` README), and
the paced A5 run was `topology_limited = 1` (`06` §6). They are useful for
ranking, not for an official claim.

## 4. Local post-official probes

Both probes ran on the local 4-core Intel i7-1165G7 host (powersave governor),
`bench_v2` pack mode, 20,000 players, 4 workers, 700 ticks, 40-tick warmup, 7
five-second windows, 3 blocks / 6 ABBA pairs. Pre-registered gate: ≥5%
improvement on `total_tick_ms_p50`, ≥4/6 improving pairs, CV ≤5%, guard ≤2%
regression. Positive Δ = candidate larger = worse. **Neither was kept.**

### 4.1 Microbundle

Evidence: `archive/verdicts/microbundle-verdict.json` (verdict **NO-WIN**).

| Metric | Baseline | Candidate | Δ |
|---|---:|---:|---:|
| `total_tick_ms_p50` (primary) | 22.337 ms | 22.770 ms | **+1.94% (worse)** |
| `pack_worker_ms_p50` | 17.380 ms | 17.155 ms | −1.30% |
| `scan_worker_ms_p50` (guard) | 63.819 ms | 63.617 ms | −0.32% |
| `window5s_mean_fanout_ms_median` | 21.413 ms | 21.473 ms | +0.28% |

CV 0.708% / 0.952% (valid); signs **0/6**; guard passes. The small pack/scan gains
are real but far too small, and total tick got worse. Not kept.

### 4.2 Morton Z-order cell ordering

Evidence: `archive/verdicts/morton-cells-verdict.json` (verdict **NO-WIN**).

| Metric | Baseline | Candidate | Δ |
|---|---:|---:|---:|
| `total_tick_ms_p50` (primary) | 22.190 ms | 22.053 ms | **−0.62%** |
| `fanout_pack_ms_p50` | 20.689 ms | 19.819 ms | −4.20% |
| `pack_worker_ms_p50` | 16.806 ms | 15.845 ms | −5.72% |
| `window5s_peak_fanout_ms_max` | 39.378 ms | 36.498 ms | −7.31% |
| `scan_worker_ms_p50` (guard) | 63.758 ms | 61.601 ms | −3.38% |
| `grid_ms_p50` | 1.097 ms | 1.521 ms | **+38.59% (+0.42 ms)** |
| `sim_ms_p50` | 0.316 ms | 0.642 ms | **+103.10% (+0.33 ms)** |

CV 0.775% / 0.810% (valid); signs **6/6**; guard passes. This is the most
promising local signal of the two: pack and fanout improve consistently.
But the primary total-tick improvement is only 0.62% (need 5%), and the grid
(+0.42 ms) and sim (+0.33 ms) regressions offset most of the pack gain. Not kept.

The two probes disagree on the primary sign, which is a reminder that sub-2%
local effects are at the noise floor of this host (see `03`).

## 5. Earlier probes

The A1 single-range chat scan, A3 survey balance, A4 cell bitset and A5 timer
slack results are in
[`06_FOLLOWUP_EXPERIMENTS_2026-12-22.md`](06_FOLLOWUP_EXPERIMENTS_2026-12-22.md):
none was kept (two invalid CV, two valid NO-WIN). They are not repeated here.

## 6. Next direction (evidence-driven)

Ranked by what the official logs actually show:

1. **Full-send TX / threading / sender pipeline.** The official budget is in the
   fanout scope including the send path. Bench v2 B6 sender-send work is in
   progress (`feat/benchv2-b6-sender`, no result claimed here). The goal is a
   local full-path harness that can rank sender changes without being
   receiver-limited.
2. **Peak flattening / map and convergence control.** The failures are
   convergence peaks, not steady state. Flattening the peak (target spreading,
   per-viewer budget, map shape) attacks the p50 shift directly.
3. **Cross-worker work-stealing.** The LPT schedule is bounded per worker; a
   straggler worker during a peak extends the barrier. This is a fanout-core
   change to test with the pack harness first.
4. **Official full-path validation.** Any of the above still needs an official
   run: local 4-core pack/full-send numbers cannot certify an 8-vCPU ENA
   topology.

No improvement is claimed for L3 beyond the local pack evidence. The official
rollback anchors remain v3 19k `37d1723` and the current submission branch
`5fa7a37`, both proven at 19,000.

## 7. Limitations

- **One official run per SHA/seed.** p95/p99 differences of a few ms between
  v3 and this run are not separable from host/seed noise.
- **Different seeds and hosts.** v3 used seed `684978865`; this run used
  `562176535`. The score is the same, but per-step tails are not directly
  comparable.
- **Log granularity.** Server numbers are 5 s averages; the benchmark p95/p99
  come from per-tick jitter. They are related but not the same statistic.
- **Local probes.** 4-core laptop, powersave governor, pack mode, 6 pairs; small
  effects (<2%) are at the noise floor. The full-send and paced gates are
  topology/receiver limited and are not official forecasts.

## 8. Evidence index

- `research/campaign/archive/official-51194736325/ramp.json`
- `research/campaign/archive/official-51194736325/hold19000.json`
- `research/campaign/archive/official-51194736325/ramp.log`
- `research/campaign/archive/official-51194736325/hold19000.log`
- `research/campaign/archive/official-51194736325/server-ramp.log`
- `research/campaign/archive/official-51194736325/server-hold19000.log`
- `research/campaign/archive/official-51194736325/ena_after.txt`
- `research/campaign/archive/official-51194736325/check.log`
- `research/campaign/archive/verdicts/microbundle-verdict.json`
- `research/campaign/archive/verdicts/morton-cells-verdict.json`
- `research/experiments/0025-v3-official-19k/README.md` (v3 baseline and mechanism)
