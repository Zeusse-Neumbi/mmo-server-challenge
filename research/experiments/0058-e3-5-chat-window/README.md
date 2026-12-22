# 0058 — E3.5: exact per-viewer chat window for survey fast paths

**Status:** decided locally (PASS on the local pack gate; **not merged**)
**Source:** own idea — v4 E3 hot-path CPU (epic #24), branch
`feat/e3-5-chat-window-v2` at `3b058bd`
**Bottleneck:** hot-path CPU in the AOI survey scan (fanout scan time), not TX

## Hypothesis

The survey fast paths (`LEAVE_ONLY`/`PARTIAL_PERIMETER` SIMD, the prev4-AABB skip
widening, and the `known == in_prev` shortcuts) are disabled for a viewer
whenever `window_chat` is true, and `window_chat` was global: "did anyone chat
anywhere in `(prev_t, tick)`". Realistic workloads chat on most ticks, so almost
every viewer lost the fast paths. If `window_chat` instead means "did a chat
speaker stand inside *this* viewer's AOI in that window", then it is a superset of
"some speaker id could be `chat_introduced`": a false value proves
`chat_introduced` is false for every candidate, so the existing fast paths stay
exact while re-enabling for viewers unaffected by localized chat.

## Prior attempt (honest context)

The earlier E3.5 try was about sharing grid metadata between the survey and the
chat path. It produced no code and no verdict. Exact per-viewer chat gating was a
**new hypothesis** after that, not a continuation of a measured result.

## Independent variable

`crates/server/src/game/aoi.rs`: in survey mode,
`window_chat: chat_in_view_window(c, v, prev_t, tick)` replaces the global
`(1..delta).any(|off| !c.chat_ring[...].is_empty())`.
`crates/server/src/game/history.rs` adds `chat_in_view_window`, which walks the
same ring rows and window as `chat_introduced` and uses the same `in_disc(..,
AOI2)` test. When it is true the conservative path is kept unchanged. Tests in
`crates/server/src/game/tests.rs`: `chat_window_is_exact_per_viewer` (unit) and
`exact_chat_window_matches_conservative_scan` (differential scan, narrowed vs
conservative output byte-identical). Toggle: the change is the branch itself; no
runtime flag.

## Held constant

Pack mode, converge scenario, realistic workload, seed 42, Archipelago terrain,
`taskset -c 0-3`, `powersave`, 4 workers, 20,000 players. Baseline is the
`d226914` binary (current main at the time of the runs); the candidate is the
same tree plus this branch. Byte/neighbour drift metrics
(`avg_payload_bytes_per_player_s`, `avg_neighbors`) must stay within ±3%; the
guard metric is `scan_worker_ms_p50` (≤ +2% regression).

## Acceptance criteria (pre-registered by the standard ABBA gate)

Primary `total_tick_ms_p50`, lower is better, ≥ 5% median improvement, CV < 5%
on a powersave host, guard and drift pass, at least 4 of 6 pair signs improving.
This is a local pack-mode gate only; it is not the official benchmark.

## Screening (not a gate)

Quick pack profile, 20k × 120, seed 42, 3 alternating baseline/candidate reps
on the same 4 cores, powersave (`/tmp/opencode/rebench/chatwin/`):

| Metric | Baseline (median) | Candidate (median) |
|---|---|---|
| `total_tick_ms_p50` | 41.51 ms | 22.49 ms |
| `scan_worker_ms_p50` | 135.53 ms | 61.46 ms |

Deterministic fields (players, ticks, seed, payload/wire bytes, segments,
neighbours, enters/leaves, peak/avg bytes) were **identical** across all six runs.
Timing CV was ~28% (`timing_valid=false`), so this is screening evidence only.

## Standard ABBA gate

Exactly the command below was used (direct binaries through
`research/bench/cpu_ab.sh`; the `bench_v2` wrapper was **not** used for ABBA):

```bash
cd /tmp/opencode/rebench/baseline
BASE=/tmp/opencode/rebench/bins/baseline-d226914-bench_v2
CAND=/tmp/opencode/rebench/bins/e3-5-chat-window-bench_v2
TERRAIN=/tmp/opencode/rebench/baseline/data/archipelago_terrain.txt
COMMON="--profile standard --mode pack --terrain $TERRAIN --seed 42 --warmup 40 --ticks 700 --scenario converge --workload realistic --json"
flock /tmp/opencode/mmo-cpu-bench.lock taskset -c 0-3 "$BASE" $COMMON > /tmp/opencode/rebench/l3r-warmA.json
flock /tmp/opencode/mmo-cpu-bench.lock taskset -c 0-3 "$CAND" $COMMON > /tmp/opencode/rebench/l3r-warmB.json
flock /tmp/opencode/mmo-cpu-bench.lock bash research/bench/cpu_ab.sh --pairs 3 \
  --out-dir /tmp/opencode/rebench/runs-cpu/e3-5-chat-window-r2 \
  --baseline-cmd "taskset -c 0-3 $BASE $COMMON > \"\$CPU_AB_OUT\"" \
  --candidate-cmd "taskset -c 0-3 $CAND $COMMON > \"\$CPU_AB_OUT\"" \
  --primary total_tick_ms_p50 --direction lower --min-improvement-pct 5 \
  --guard-metric scan_worker_ms_p50 --guard-max-regression-pct 2 \
  --cv-metric total_tick_ms_p50 --governor powersave \
  --drift-metrics avg_payload_bytes_per_player_s,avg_neighbors \
  --out /tmp/opencode/rebench/e3-5-chat-window-verdict-r2.json
```

3 blocks = 6 pairs per side (ABBA order). The first attempt used short
120-tick warmups instead of this full standard warmup; the second attempt used
the warmups above.

### Attempt 1 — INCONCLUSIVE (CV), kept for honesty

`verdict-r1-cv-fail.json`, raw
`/tmp/opencode/rebench/runs-cpu/e3-5-chat-window/20261222-221728-1766246/`:

- `total_tick_ms_p50` 45.513 → 25.996 ms (**−42.88%**)
- `scan_worker_ms_p50` 147.913 → 72.005 ms (−51.32%)
- `fanout_pack_ms_p50` 43.765 → 24.198 ms (−44.71%)
- `window5s_mean_fanout_ms_median` 45.758 → 25.149 ms (−45.04%)
- bytes/neighbours exact (drift 0.0%), 6/6 pair signs improving
- Verdict **INCONCLUSIVE**: CV gate failed, candidate CV 11.48% (baseline
  4.80%) > 5%, driven by the slower first two candidate runs. No promotion.

### Attempt 2 — PASS

`verdict-r2-pass.json`, raw
`/tmp/opencode/rebench/runs-cpu/e3-5-chat-window-r2/20261222-222902-1774557/`:

- `total_tick_ms_p50` 47.090 → 26.046 ms (**−44.69%**), improvement 44.69%
- `scan_worker_ms_p50` 153.664 → 72.882 ms (−52.57%, guard passes; it improves)
- `fanout_pack_ms_p50` 45.297 → 24.268 ms (−46.42%)
- `window5s_mean_fanout_ms_median` 46.931 → 25.670 ms (−45.30%)
- `window5s_peak_fanout_ms_max` 144.975 → 79.696 ms (−45.03%)
- `late_ticks_total` 367.5 → 38.5 (−89.52%)
- `pack_worker_ms_p50` 18.251 → 18.191 ms (−0.33%, ~flat: the win is the scan)
- `avg_payload_bytes_per_player_s` and `avg_neighbors` exactly equal (0.0%)
- RSS 57.6 MiB flat (57.615 → 57.592 MiB)
- CV baseline 1.76% / candidate 3.95% → PASS; 6/6 pair signs improving
- Verdict **PASS** (exit 0).

## Mechanism

`window_chat` only gates optimisation choices in the survey scan; correctness
relies on the invariant "`window_chat == false` ⇒ `chat_introduced == false` for
every candidate id". `chat_in_view_window` uses the same ring rows, window and
AOI distance test as `chat_introduced`, so the invariant holds by construction;
when it is true the code keeps the conservative path. The differential scan test
pins the invariant, and the oracle reported 0 violations.

## Caveats

- Local 4-core host under `powersave`, pack mode only, synthetic 20k players.
  **Not proven on the official 8-vCPU AWS benchmark**; pack mode also omits TX.
- Conformance CI is required before merge. Tests are green locally, and the
  oracle found 0 violations.
- This README records local evidence; it does not promote the change to main.

## Raw artifacts

Verdict JSONs are committed here (`verdict-r1-cv-fail.json`,
`verdict-r2-pass.json`). Per-rep raw JSONs and logs stay outside the repo:

- `/tmp/opencode/rebench/runs-cpu/e3-5-chat-window/20261222-221728-1766246/`
- `/tmp/opencode/rebench/runs-cpu/e3-5-chat-window-r2/20261222-222902-1774557/`
- gate logs `/tmp/opencode/rebench/e3-5-chat-window-gate.log` and
  `e3-5-chat-window-gate-r2.log`; screening `/tmp/opencode/rebench/chatwin/`

## Verdict

**PASS locally on the pack gate** (attempt 2): total tick −44.69%, scan
−52.57%, fanout −46.42%, peak-window mean fanout −45.30%, late ticks −89.52%,
with bytes, neighbours and RSS unchanged. Attempt 1 was INCONCLUSIVE on
candidate CV and is retained. This is a strong local signal, not an official
result; the change still needs conformance CI and official 8-vCPU evidence
before merge.

## Rollback

Restore the global `window_chat` expression in `aoi.rs` (and drop
`chat_in_view_window` plus the two tests), or revert the branch/PR. No data
migration or runtime flag is involved.
