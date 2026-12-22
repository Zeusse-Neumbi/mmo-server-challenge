# 0055 — Bench v2 B8: realistic timed actions, input/session, reliable/ack workload

**Status:** decided (kept; rebased on main 45fab63 after B7 #110 merged; replacement PR for closed #111, base main)
**Source:** own idea — issue #87 (Bench v2 B8), `research/plans/07-bench-v2/`
**Bottleneck:** synthetic workload fidelity (untimed role mutation, no production
input/drain work, no reliable/ack/resend behaviour)

## Hypothesis

`bench_v2` can close the largest workload gaps without real bot processes:
User clients drive movement/USE/CAST/HOOK/FIGHT_END/CHAT/town messages through
the **real production command handler** inside the timed tick, full-send viewers
run a deterministic reliable/ack policy that exercises `send_tick` prune and
RESEND bookkeeping without a false slow-kick, and the pre-B8 workload stays
runnable for byte/event-rate comparison. All of it must remain deterministic,
versioned (`workload_version`) and inside the smoke/quick caps.

## Pre-registered gate (issue #87)

1. Deterministic, documented role/action rates; production command handler (or
   a production-equivalent hook calling real handlers) runs inside the timed
   section, not only untimed `think_step` mutation.
2. Reliable/ack/resend ordering tests: suppress inside the window, resend at 5,
   ack pruning, no false slow-kick at default rates.
3. Events/bytes/neighbours are deterministic and reported in schema v3;
   B5/B7 fields stay intact; legacy workload selectable.
4. Fair play / no bot special-casing; oracle 0 and conformance 25/25 both
   terrains where engine hooks touch production.
5. `cargo test --release` and `--features bench`, clippy no new warnings, file
   limits, changed code LOC ≤500, smoke ≤5 s / quick caps hold.
6. Evidence compares pre/post bytes and event rates and records rollback.

## Implementation

- `bench_v2/workload.rs` (new, 300 lines): versioned workload (`b2-legacy-workload-v1`
  vs `b8-realistic-v1`), one documented `Rates` table, per-slot deterministic
  plans, User action schedule, Swarmer BFS `Field` gradient for the converge
  approach, and the session ack/depth/bytes/resend bookkeeping. `Stats` carries
  counts (including accepted/rejected actions) plus an FNV-1a fingerprint of the
  emitted message stream (order-sensitive). Fishing phases are driven by the
  server's own `F_CAST_OK`/`F_BITE`/`F_FIGHT`/outcome events; the hotspot field is
  built in `prepare` before the timed tick. Tester probes (USE + LAYER toggles)
  are routed through the same production handler as User actions.
- `bench_v2/cli.rs`: `--workload realistic|legacy` (default realistic),
  `workload_version`/`workload_preset` in the config, help and validation.
- `bench_v2/main.rs`: builds the workload after population, prebuilds the hotspot
  field before `t0`, runs flow steering + User ingress, times only the production
  handler drain as `ingress_input_ms_p50` (generation is loadgen), then
  `simulate`/`sim_ms` from a fresh `Instant`; the drain is folded once into
  `total_tick_ms`, folds server events back into the plans after `t2` (untimed
  bookkeeping), runs the ack policy before fanout in inline-send mode, and
  reports stats.
- `server/src/game/sim.rs`: two bench-gated hooks only (`bench_drain_msgs`
  dispatches through the exact `handle` arm `drain` uses then runs
  `sweep_pending`; `bench_conn` maps a slot to its live connection id).
- `server/src/udp/bench_support.rs`: `ack_upto` (cumulative `seq < ack` pruning
  through the production `prune_acked`, so spare-buffer recycling cannot drift),
  `next_seq` and `due_resends`; depth/queued bytes are sampled before the ack
  (the post-send peak is not hidden), due resends after it but before fanout's
  pack-cap/slow-kick filtering (so it is not only chunks fanout will resend).
- `bench_fanout/scenario.rs`: `think_step` gains an `actions` flag so realistic
  runs drive actions through the timed handler instead of the untimed mutation
  (bench_fanout passes `true`, preserving its behaviour).
- No production gameplay rule changes; the hook is `#[cfg(feature = "bench")]`.
- Swarmer flow steering applies to the converge approach (`converge_phase == 0`);
  in steady/transit/mixed the shared personal-target kinematics drive Swarmers,
  because each Swarmer already has a personal spot inside 1.5 hotspot radii.
  Wanderers follow 32 shared BFS waypoint fields (built in `prepare`, outside the
  timed tick) like production `Nav`, repicking a waypoint on arrival instead of
  walking straight vectors.

## Rates (all in `Rates`, tick = 50 ms)

| Knob | Value | Source |
|---|---|---|
| User move chance / tick | 0.005 | bot `step.rs`: 0.002 per 20 ms think |
| Move target distance | 30..150 u | bot `step.rs` |
| Pause after arrival | 0..5 s | bot `step.rs` |
| USE interval | 40..80 ticks | bot `handle.rs`: 1.5..3 s after RESULT; ≥ production cooldown |
| CAST interval | 100..300 ticks | documented approximation; cast only while idle |
| HOOK | on server `F_BITE` | event-driven, next tick after the bite |
| FIGHT_END | 20..60 ticks after `F_FIGHT` | documented approximation, two reel toggles |
| CHAT interval | 200..800 ticks | documented approximation |
| Town interaction | 400..1600 ticks | documented approximation |
| Tester USE interval | 80..159 ticks | Tester probe schedule |
| Tester LAYER interval | 120..359 ticks | Tester probe schedule |
| Ack lag per viewer | 1..5 ticks | ≤ RESEND_TICKS = 5 by default; the workload ack test models a delayed ack after a resend |

Swarmer targets stay 1.5 hotspot radii with a 6 u settle; Wanderers roam over
the shared waypoint flow fields (layer transitions keep the scenario's existing
simplification). The
`official-like` preset name is reserved for the B9 calibration procedure: only
`synthetic-v2-default` and `legacy` are implemented, and no uncalibrated rate is
presented as official.

Casting targets the nearest open shore water within `cast_range - 1` (`cast_point`,
zone 0 is castable by every level); when no such water is in range no cast is
emitted and the plan retries in 40 ticks. On shore water the event-driven
bite/fight path runs, as the `realistic_ingress_is_deterministic` test asserts
(its fixture places users at coast + 40 u). Town interactions, not casts, are
the remaining `ingress_rejected` source.

## Commands (host lock held)

```bash
flock /tmp/opencode/mmo-cpu-bench.lock -c 'cd <worktree> && ./target/release/examples/bench_v2 --profile smoke --workload realistic --json'
flock /tmp/opencode/mmo-cpu-bench.lock -c 'cd <worktree> && ./target/release/examples/bench_v2 --profile quick --workload realistic --json'
flock /tmp/opencode/mmo-cpu-bench.lock -c 'cd <worktree> && ./target/release/examples/bench_v2 --profile quick --workload legacy --json'
flock /tmp/opencode/mmo-cpu-bench.lock -c 'cd <worktree> && ./target/release/examples/bench_v2 --profile smoke --mode inline-send --workload realistic --json'
flock /tmp/opencode/mmo-cpu-bench.lock -c 'cd <worktree> && ./target/release/examples/bench_v2 --profile quick --mode inline-send --workload realistic --json'
cargo test --release && cargo test --release --features bench
HOTSPOT_SEED=42 PORT=7000 bash entry/run.sh &  # + tide-bot --mode check, both terrains
cargo clippy --release --features bench --example bench_v2
bash scripts/check_file_limits.sh
bash scripts/check_pr_size.sh --base origin/main
```

Host: 11th Gen Intel i7-1165G7, 4 cores/4 logical, **powersave**, kernel
6.14.0-37-generic, load1 ≈ 5, 72–75 °C. Raw JSON is under `/tmp/opencode/b8/`
(not committed). Local numbers are screening, never official. Shared-host load
moves wall times (legacy quick ranged 3.21–7.18 s across reruns), so compare
numbers within one run, not to earlier evidence.

## Results

Runtime (host locked):

| Run | Wall | Cap | Notes |
|---|---:|---:|---|
| smoke pack 2k×100 realistic | **0.2 s** | 5 s | 5,754 ingress actions (5,700 accepted, 54 rejected) |
| quick pack 20k×120 realistic | **9.3 s** | 45–60 s | 47,100 actions (46,679 accepted, 421 rejected); host load ~5, timing CV 26% |
| quick pack 20k×120 legacy | **4.0 s** | 45–60 s | pre-B8 workload; content identical to prior evidence |
| smoke inline 2k×30 realistic | **0.3 s** | 5 s | depth 5, queued 2,567 B, resends 3,050, slow-kicks 0 |
| quick inline 20k×60 realistic | **12.2 s** | 60 s | depth 18, queued 21,162 B, resends 83,563, acked 418,876, slow-kicks 0; **screening-only**, timing CV ≈13–17% > 5% powersave bar |

Pre/post content on `quick` (20k×120 converge, seed 42, pack):

| Field | Legacy | Realistic | Delta |
|---|---:|---:|---:|
| payload bytes | 13,784,483,813 | 19,213,835,248 | +39.4% |
| wire bytes | 14,103,874,689 | 19,640,606,096 | +39.3% |
| segments | 11,406,817 | 15,241,816 | +33.6% |
| avg / max neighbours | 415.33 / 5,481 | 579.23 / 5,935 | +39.5% / +8.3% |
| enters / leaves per tick | 149,667.8 / 76,845.5 | 232,695.6 / 81,237.8 | +55.5% / +5.7% |
| avg payload B/player/s | 114,870.7 | 160,115.3 | +39.4% |

Realistic ingress per measured tick: 392.5 actions = 303.2 moves, 65.8 uses,
2.8 casts, 0.35 fishing events, 16.8 chats, 3.5 town interactions; 3.5 rejected
per tick (town actions, not casts). Moves dominate because each
walking User sends one MOVE per tick, like a real client; actions are the
documented schedules above.

## Determinism

- Two realistic smoke pack runs: `payload_bytes`, `segments`, `avg_neighbors`,
  `enters_per_tick`, `ingress_actions` and `workload_fingerprint`
  (`f42f171c80e5596e`) **identical**.
- Realistic quick inline: `reliable_depth_max` 18, `reliable_resends` 83,563,
  `reliable_queued_bytes_max` 21,162, `reliable_acked` 418,876, `workload_fingerprint`
  (`8565947f545a4824`). Resends are counted after the ack but before fanout's
  pack-cap/slow-kick filtering (the pre-fix count was roughly double).
- Unit test `workload::realistic_ingress_is_deterministic`: two fresh worlds,
  same seed → identical `Stats` (counts + fingerprint), with casts on shore water
  so the event-driven bite/fight path actually runs.

## Reliable/ack bookkeeping

`ack_upto` pops only `seq < ack` (the cumulative-ack contract of the RX
`data.ack` path) and recycles buffers. Each viewer's ack threshold is
`next_seq` as sampled `age` ticks earlier (default ages 1..5 ≤ RESEND_TICKS), so
an ack delayed past the 5-tick resend window still prunes: resends refresh
`sent_tick`, but the sequence threshold does not move backwards. The workload
ack test models a delayed ack: the chunk is resent at tick 15, then the
cumulative ack drains the queue at tick 16 with no false kick. Peak queued
reliable bytes are recorded (`reliable_queued_bytes_max`) and sampled **before** the
ack, so the backlog fanout just queued is not hidden: smoke 2,567 B and quick
21,162 B, far below MAX_BACKLOG (512 KiB ≈ 524,288 B), so `slow_kicks` and
`tx_drops` stayed 0. Frame depth alone is not compared to the byte cap.

## Tests / gates

- `cargo test --release`: all green (tide 28, tide-bot 2, tide-server lib 33
  including oracle 0 violations, bench_fanout 10, bench_tx 3).
- `cargo test --release --features bench`: all green (server lib 34, bench_v2 45
  including workload determinism, fishing-phase progression, ack lag/peak/resend
  drain, seed-aggregate metadata, and reliable/ack fixtures, others unchanged).
- `cargo clippy --release --features bench --example bench_v2`: no bench_v2
  warning; the server lib keeps its 24 pre-existing warnings.
- `scripts/check_file_limits.sh`: OK (workload.rs 300 lines, all ≤500).
- `scripts/check_pr_size.sh --base origin/main`:
  **484 changed code LOC** vs main (≤500); B5/B7 schema fields preserved.
- Multi-seed wrapper (smoke, seeds 42+1337): the aggregate envelope now carries
  `workload_version`/`workload_preset` and `workload_fingerprint` (the common
  child fingerprint, or `null` when seeds differ).
- Oracle: `game::oracle_tests::zero_set_visibility_oracle` passes (0
  violations) under `--features bench`.
- Conformance (`tide-bot --mode check --count 200 --secs 120`, HOTSPOT_SEED=42):
  **CONFORMANT** on Tidepool and on Openwater terrain (0 violations, all
  listed checks PASS). Fair play: no rule or visibility change and no bot
  special-casing; the only production edit is a bench-gated hook.
- `research/cpu_results.csv`: **N/A** — bench_v2 emits schema-v3 JSON, not the
  legacy CSV schema; no row is written.

## Verdict

Kept. Realistic actions now flow through the production handler inside the
timed tick, `sim_ms` measures only the simulation phase (ingress is reported
separately), fishing phases follow server events, and reliable acks are
cumulative-sequence acks with queued-byte tracking, exercised deterministically
with no false slow-kick. Legacy stays selectable and content is reproducible.
The cost is a documented +39% byte/neighbour load. Inline quick is
**screening-only**: its fanout p50 CV (~13–17%) is above the 5% powersave bar, so it
is not kept as a performance measurement. Rollback: revert this leaf;
`--workload legacy` and the prior `synthetic-v2-default` evidence remain
readable. Rebased on main 45fab63 (B7 merged as #110); this replacement PR for
closed #111 is opened against main with `Closes #87`.
