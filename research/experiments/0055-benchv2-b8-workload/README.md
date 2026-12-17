# 0055 — Bench v2 B8: realistic timed actions, input/session, reliable/ack workload

**Status:** decided (kept; PR held until stacked predecessors merge)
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

- `bench_v2/workload.rs` (new, 347 lines): versioned workload (`b2-legacy-workload-v1`
  vs `b8-realistic-v1`), one documented `Rates` table, per-slot deterministic
  plans, User action schedule, Swarmer BFS `Field` gradient toward the hotspot,
  and the session ack/depth/resend bookkeeping. `Stats` carries counts plus an
  FNV-1a fingerprint of the emitted message stream (order-sensitive).
- `bench_v2/cli.rs`: `--workload realistic|legacy` (default realistic),
  `workload_version`/`workload_preset` in the config, help and validation.
- `bench_v2/main.rs`: builds the workload after population, runs flow steering +
  User ingress inside the timed tick before `simulate`, runs the ack policy
  before fanout in inline-send mode, and reports stats.
- `server/src/game/sim.rs`: two bench-gated hooks only (`bench_drain_msgs`
  dispatches through the exact `handle` arm `drain` uses then runs
  `sweep_pending`; `bench_conn` maps a slot to its live connection id).
- `server/src/udp/bench_support.rs`: `ack_older` (production ack bookkeeping +
  spare-buffer recycling) and `reliable_stats` (depth/bytes/due-resends).
- `bench_fanout/scenario.rs`: `think_step` gains an `actions` flag so realistic
  runs drive actions through the timed handler instead of the untimed mutation
  (bench_fanout passes `true`, preserving its behaviour).
- No production gameplay rule changes; the hook is `#[cfg(feature = "bench")]`.

## Rates (all in `Rates`, tick = 50 ms)

| Knob | Value | Source |
|---|---|---|
| User move chance / tick | 0.005 | bot `step.rs`: 0.002 per 20 ms think |
| Move target distance | 30..150 u | bot `step.rs` |
| Pause after arrival | 0..5 s | bot `step.rs` |
| USE interval | 40..80 ticks | bot `handle.rs`: 1.5..3 s after RESULT; ≥ production cooldown |
| CAST interval | 100..300 ticks | documented approximation |
| bite → HOOK | 30..100 ticks | documented approximation |
| HOOK → FIGHT_END | 20..60 ticks | documented approximation |
| CHAT interval | 200..800 ticks | documented approximation |
| Town interaction | 400..1600 ticks | documented approximation |
| Ack age per viewer | 1..8 ticks | >5 deliberately crosses RESEND_TICKS = 5 |

Swarmer targets stay 1.5 hotspot radii with a 6 u settle; Wanderer waypoint
roaming/pauses are unchanged from the shared `scenario` kinematics. The
`official-like` preset name is reserved for the B9 calibration procedure: only
`synthetic-v2-default` and `legacy` are implemented, and no uncalibrated rate is
presented as official.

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
bash scripts/check_pr_size.sh --base origin/feat/benchv2-b7-seeds
```

Host: 11th Gen Intel i7-1165G7, 4 cores/4 logical, **powersave**, kernel
6.14.0-37-generic, load1 ≈ 5, 72–75 °C. Raw JSON is gitignored under
`/tmp/opencode/b8/` (not committed). Local numbers are screening, never official.

## Results

Runtime (host locked):

| Run | Wall | Cap | Notes |
|---|---:|---:|---|
| smoke pack 2k×100 realistic | **0.18 s** | 5 s | ingress 6,866 msgs |
| quick pack 20k×120 realistic | **6.74 s** | 45–60 s | ingress 59,691 msgs; fanout p50 CV 3.75% (2 reps) |
| quick pack 20k×120 legacy | **3.60 s** | 45–60 s | pre-B8 workload |
| smoke inline 2k×30 realistic | **1.10 s** | 5 s | depth 19, resends 40,152, slow-kicks 0 |
| quick inline 20k×60 realistic | **9.85 s** | 60 s | depth 75, resends 2,628,112, slow-kicks 0; fanout p50 CV 11.1% (loopback/shared host) |

Pre/post content on `quick` (20k×120 converge, seed 42, pack):

| Field | Legacy | Realistic | Delta |
|---|---:|---:|---:|
| payload bytes | 13,784,483,813 | 19,021,907,893 | +38.0% |
| wire bytes | 14,103,874,689 | 19,447,263,145 | +37.9% |
| segments | 11,406,817 | 15,191,259 | +33.2% |
| avg / max neighbours | 415.33 / 5,481 | 573.44 / 5,935 | +38.1% / +8.3% |
| enters / leaves per tick | 149,667.8 / 76,845.5 | 230,275.3 / 83,375.8 | +53.8% / +8.5% |
| avg payload B/player/s | 114,870.7 | 158,515.9 | +38.0% |

Realistic ingress per measured tick: 497.4 average = 314.7 moves, 65.8 uses,
33.3 casts, 63.2 fishing (hook/fight-end), 16.8 chats, 3.5 town interactions.
Moves dominate because each walking User sends one MOVE per tick, like a real
client; actions are the documented schedules above.

## Determinism

- Two realistic quick runs: `payload_bytes`, `wire_bytes`, `segments`,
  `avg_neighbors`, `max_neighbors`, enters/leaves, `ingress_actions` and
  `workload_fingerprint` **identical** (`6b298316c25395d9`).
- Two realistic quick inline runs: `reliable_depth` 75, `reliable_resends`
  2,628,112, `reliable_acked` 268,189 and avg payload B/player/s identical; only
  wall timings differ.
- Unit test `workload::realistic_ingress_is_deterministic`: two fresh worlds,
  same seed → identical `Stats` (counts + fingerprint).

## Reliable/ack bookkeeping

`ack_older` pops only frames at least `age` ticks old (cumulative-ack
equivalent) and recycles their buffers, exactly like the RX `data.ack` path.
Ages 1..8 per viewer mean ages >5 let a frame reach the 5-tick RESEND window
while ages ≤5 prune before it; queue depth stayed ≤75 frames (≪ MAX_BACKLOG
512 KiB), so `slow_kicks` and `tx_drops` stayed 0. The server-lib fixture also
asserts: no repack inside the window, due at exactly 5, ack below the window
pops nothing, ack at the window prunes, no false kill.

## Tests / gates

- `cargo test --release`: all green (tide 28, tide-bot 2, tide-server lib 32
  including oracle 0 violations, bench_fanout 10, bench_tx 3).
- `cargo test --release --features bench`: all green (server lib 33, bench_v2 27
  including workload determinism and reliable/ack fixtures, others unchanged).
- `cargo clippy --release --features bench --example bench_v2`: no bench_v2
  warning; the server lib keeps its 24 pre-existing warnings.
- `scripts/check_file_limits.sh`: OK (workload.rs 347 lines, all ≤500).
- `scripts/check_pr_size.sh --base origin/feat/benchv2-b7-seeds`:
  **500 changed code LOC** exactly (≤500); B5/B7 schema fields preserved.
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
timed tick, reliable/ack/resend behaviour is exercised deterministically with
no false slow-kick, legacy stays selectable, and content is reproducible. The
cost is a documented +38% byte/neighbour load and ~+3 s on quick pack, well
inside the caps. Rollback: revert this leaf; `--workload legacy` and the prior
`synthetic-v2-default` evidence remain readable. PR is held until B1/B3/B2/
B4a/b/c/B5/B7 predecessors merge; then rebase and open with `Closes #87`.
