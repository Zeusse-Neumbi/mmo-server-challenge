# 0018 — Harness baseline (Step 01 Task D)

Date: 2026-12-14. Code: main worktree, HEAD `39fd6b0` + uncommitted v2/Harness-A
changes at measurement time. That exact patch is preserved as the Step 01 PR
baseline commit (`feat(bench): Step 01 deterministic 20k benchmark harness…`,
PR #9 on `feat/step-01-benchmark-harness`), plus a CodeRabbit-fix commit on
top (deterministic seeding, chat/bobber fixes, parallel packing, script
hardening — see the PR). The CSV `git_sha` column records `39fd6b0` (the base
the patch was measured against), not the preserved patch itself; rerunning
from the PR branch reproduces the workload modulo those documented fixes.
All benchmarks run **strictly sequentially** (single 4-core laptop, Intel
i7-1165G7). Durable data: `research/cpu_results.csv` (10 rows),
`research/results_v2.csv` (6 loopback rows). Per-run directories
`research/runs/0018/` (gitignored) and `research/runs-cpu/0018/` were kept
only on the measurement host and are **not** in this repo; the CSVs above are
the durable record (per-run JSON/log artifacts available from the author).

## Host pre-flight

`bash research/bench/host_prep.sh --check --soft` → exit 0, 7 WARNs:
governor `powersave` on all 4 cores, `perf_event_paranoid=4` (no HW counters —
`perf_ipc`/`perf_llc_miss_rate` are therefore empty: wall-clock + rusage only.
Hardware `perf stat` counters remain an open gap to capture on a
perf-capable host; they are not claimed here), `kptr_restrict=1`,
`rmem_max/wmem_max=212992`, `netdev_max_backlog=1000`, loadavg 0.66–2.81 during
runs. Turbo on, max zone 57 °C, `ulimit -n=1048576`. Because governor is
`powersave`, the CV gate is <5% (not <3%).

## CPU baseline (`cpu_bench.sh`, `--workers 4`, `taskset -c 0-3`, seed 42, mode pack)

Medians shown where reps=3; `TIDE_ZEROSET` defaults to **1** in
`crates/server/src/game.rs` (`zeroset_on()`, `unwrap_or(true)`).

| label | players | scen | reps | sim p50 | grid p50 | fanout_pack p50 | total p50 | total p95 | total p99 | total max | avg Gbps | peak Gbps | RSS MiB |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| v2-openwest-13k-mixed | 13000 | mixed | 3 | 0.17 | 1.02 | 34.32 | 35.55 | 42.59 | 50.49 | 81.8–90.8 | 5.95 | 8.45 | ~970 |
| v2-venue-20k-mixed | 20000 | mixed | 3 | 0.26 | 1.21 | 68.00 | 69.48 | 75.63 | 83.91 | 114–142 | 12.67 | 16.47 | ~1943 |
| v2-venue-20k-steady | 20000 | steady | 1 | 0.20 | 1.23 | 69.85 | 71.36 | 77.17 | 80.53 | 132.6 | 12.89 | 16.43 | 1984 |
| v2-venue-20k-transit | 20000 | transit | 1 | 0.29 | 1.23 | 66.82 | 68.41 | 73.67 | 78.24 | 125.2 | 12.52 | 16.43 | 1914 |
| v2-venue-20k-mixed-zeroset0 | 20000 | mixed | 1 | 0.27 | 1.27 | 70.27 | 71.74 | 81.21 | 102.26 | 170.5 | 12.67 | 16.47 | 1507 |

Wire (venue 20k mixed): avg 79,203 B/player/s, peak 102,938 B/player/s;
avg 70.1 dgrams/player/s, peak 79.1; avg_neighbors 809.7, max 2,377;
enters/leaves ≈ 49,949 / 49,151 per tick. Openwest 13k: avg 57,228 B/p/s,
avg_neighbors 576.8.

**CV% (total_tick_ms_p50):** venue-20k-mixed **0.59%** (pass, <5% powersave);
openwest-13k-mixed 3.33% (also <5%, >3% performance target). Single direct
20k mixed run (count-allocs binary, not in CSV): **16.97 s** real (<30 s gate),
total p50 68.65 ms, p99 90.2 ms.

**`TIDE_ZEROSET` delta (venue 20k mixed):** zeroset=1 median p50 69.48 ms vs
zeroset=0 71.74 ms → **zeroset=0 is +3.25% slower at p50**, +21.9% at p99
(83.91 → 102.26 ms), max 170.5 vs 114–142 ms. Cost of zeroset=1: RSS
1943 vs 1507 MiB (+29%). Grid p50 essentially unchanged (1.21 vs 1.27 ms) —
the win is in fanout/pack tail, not grid.

**Alloc baseline (`--count-allocs`, venue 20k mixed, 100 ticks):**
**147 allocs/tick, 627,448 alloc-bytes/tick**, total p50 69.85 ms (allocator
overhead negligible vs timer noise). Non-alloc runs report empty alloc fields.

> ⚠️ Anomaly: venue @20k projects **12.67 Gbps avg / 16.47 Gbps single-tick
> peak > 12.5 Gbps** `c6in.2xlarge` sustained cap — at synthetic geometry this
> player count is NIC-impossible regardless of CPU. Note the 16.47 figure is
> a **single-tick peak projection** (max 1 tick over 200 measured ticks =
> 10 simulated seconds), not a peak-minute average. CPU p50 (69 ms) also
> exceeds the 50 ms tick at 4 workers on this laptop.

## Loopback gates (`run.sh` → `results_v2.csv`)

### Gate 5 — `--preset check` (openwest terrain): PASS
`v2-check`: **25/25 PASS, CONFORMANT** (bot.log count verified). Tick jitter
p95/p99 3/3 ms, input p95/p99 45/47 ms, vis 100% (486,718 checks), 0 missed/
dropped, server fanout median 1.38 ms @200 players. (summary tick fields are
null in check mode; values above are from bot.log.)

### Gate 6 — `--preset chase-hold` (venue terrain, 3000×180s): PASS
`v2-chase`: verdict pass, chasers-near per period **[92, 99, 100]%**,
min **92.0% ≥ 50%**, agg 96.9%. Tick p95/p99 14/17 ms, input 56/63 ms,
bytes 8,651 B/p/s (bot) / 11,340 (server), slow-loop 0.0004%, fanout peak 15.7 ms.

### `--senders 0` vs `--senders 2` ABBA (openwest, ab-hold 6000×75s, `--workers 2`)

Order run: s0-r1, s2-r1, s2-r2, s0-r2. All valid (slow-loop ≤0.03%),
bytes/p/s drift −1.83% (within ±3%). `ab_compare.py` on the 4 run dirs:

| metric (median [range], n=2) | senders 0 | senders 2 | delta |
|---|---|---|---|
| tick_p95 | 27 [25..29] | 82.5 [32..133] | **+205.6%** |
| tick_p99 | 73 [72..74] | 101.5 [59..144] | +39.0% |
| input_p95 | 72 [70..74] | 75 [75..75] | +4.2% |
| input_p99 | 87 [85..89] | 91 [91..91] | +4.6% |
| bytes_per_player_s | 18,655 | 18,313 | −1.8% |
| server_fanout_ms | 34.36 | 31.80 | −7.5% |
| server_peak_fanout_ms | 45.32 | 40.64 | −10.3% |

**VERDICT: NO WIN** (hardened rule: bot tick/input must improve — they worsened;
server fanout alone never counts). Baseline anchored: `--senders 0` is the safe
local default; `--senders 2` fanout gain does **not** reach the bot here.
⚠️ Anomaly: s2-r1 tick_p95/p99 = 133/144 ms (verdict fail) vs s2-r2 32/59 ms —
n=2 median is outlier-dominated; treat s2 effect as *unproven*, retest at
n≥3 reps in Step 02 if revisited.

## Regression check

`cargo test --release`: **PASS** — 18 passed, 0 failed (16 tide-server lib/main
unit + 2 tide-bot nav; all other suites 0 tests).

## Acceptance gates (Step 01)

| # | Gate | Verdict |
|---|---|---|
| 1 | host_prep --check reports governor/temp/perf/limits | PASS (soft, 7 WARNs documented) |
| 2 | bench_fanout 20k mixed <30 s + valid JSON | PASS (16.97 s direct timed) |
| 3 | 3-run CV <3% perf / <5% powersave | PASS (venue 0.59%; openwest 3.33%, both on powersave) |
| 4 | --count-allocs reports allocs/tick | PASS (147/tick, 627 KB/tick) |
| 5 | run.sh --preset check 25/25 CONFORMANT | PASS |
| 6 | chase-hold per-period ≥50% | PASS (min 92%) |
| 7 | Baselines recorded (this README + CSVs) | PASS |
| 8 | cargo test --release zero regressions | PASS (18/18) |
