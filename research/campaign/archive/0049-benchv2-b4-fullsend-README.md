# 0049 — Bench v2 B4: full-send inline loopback mode

**Status:** decided — mode implemented and gated green, but the leaf is **797 changed code LOC > 500**, so the PR is held and the work must be split (B4a/B4b) before opening it.
**Source:** own idea — issue #83, `research/plans/07-bench-v2/` (`01-architecture.md` §3–§4, `02-workload-and-calibration.md`, `03-cli-ux-and-profiles.md`, `04-execution-gates.md` B4)
**Bottleneck:** B4/bench fidelity (full-send local path) + B1 fan-out; measures the real production TX path instead of a pack-only proxy.

## Hypothesis

Adding `--mode inline-send` to `bench_v2` over the B1 production fanout core, the
production `send_tick`/session reliable handling, the production Tx inline queue
and `flush_workers` barrier, sending over 16 real loopback UDP/GSO port sockets
to discard sinks, produces **exactly the same packed content** as pack mode on
the same seed/scenario (payload bytes, datagrams/segments, neighbors,
enters/leaves), reports non-zero kernel sends, and keeps `smoke` ≤5 s and the
short `quick` screening profile ≤60 s with zero sender-side drops/errors.

## Pre-registered gate (issue #83 / B4 contract, before runs)

1. **Content parity** (same seed 42, players, ticks, warmup, workers, terrain,
   scenario): `payload_bytes`, `segments` (datagrams), `max_neighbors`,
   `avg_neighbors`, `enters_per_tick`, `leaves_per_tick`,
   `avg/peak_dgrams_per_player_s` exactly equal between `--mode pack` and
   `--mode inline-send`.
2. **Real send path:** `send_calls > 0`, `messages > 0`, `segments > 0`,
   `bytes_sent > 0`, and `bytes_attempted == bytes_sent` (UDP payload; wire adds
   28 B IPv4+UDP header per datagram).
3. **Zero unintended drops/errors:** `drops == 0`, `send_errors == 0`,
   `slow_kicks == 0`, `pack_truncated == 0` for smoke/quick.
4. **Barrier:** `flush_workers` is inside `fanout_full_ms`; `flush_worker_ms`
   and the `barrier_ms = flush − sendmmsg` split are reported (test: full ≥
   flush > 0, phase vectors present in schema v3).
5. **Session fixture:** a deterministic reliable frame is packed, suppressed
   inside `RESEND_TICKS`, resent at 5 ticks, acked, and not packed afterwards;
   no slow-kick/deadlock; real loopback datagrams received.
6. **Runtime caps:** smoke full-send (2k×30) ≤5 s; quick full-send (20k×60)
   ≤60 s; standard full-send (20k×700) measured once and reported (hard cap
   10 min).
7. **Host lock:** every benchmark run under
   `flock /tmp/opencode/mmo-cpu-bench.lock`; no other bench/tx process.
8. **Tests/limits:** `cargo test --release --features bench` and
   `cargo test --release`; oracle 0; clippy no new warnings;
   `tide-bot --mode check` CONFORMANT both terrains; every file ≤500 lines;
   PR ≤500 changed code LOC.

## Implementation

- `crates/server/src/udp/bench_support.rs` (new, `--features bench` only):
  installs loopback port sockets into the production `SOCKETS` table **without**
  RX threads, records actual `SO_SNDBUF`/`SO_RCVBUF` via `getsockopt`, builds
  synthetic production `Session`s and exposes ack/queue helpers.
- `crates/server/src/udp/tx.rs`: bench-only staging counters (calls, messages,
  segments, attempted/sent bytes, drops, hard errors, send ns) and phase timers
  (session lock/enqueue, pack, queue+inline send). Production code paths are
  unchanged; the counters compile out without `bench`.
- `crates/server/src/udp/session.rs`: `SOCKETS` visibility `pub(super)` only.
- `crates/server/examples/bench_v2/sender_bench.rs` (new): 16 loopback port
  sockets, one drained discard sink (recvmmsg), session/drain helpers.
- `bench_v2/{sink,main,metrics,cli}.rs`: `FullSendSink` over production
  `send_tick`, inline-send tick loop with separate fanout/flush timing,
  schema-v3 full fields, `inline-send` validation + mode-aware smoke/quick
  defaults and caps. Pack mode is unchanged.

## Commands (host lock held for every benchmark run)

```bash
LOCK='flock /tmp/opencode/mmo-cpu-bench.lock'
cargo build --release --features bench --example bench_v2
$LOCK -c './target/release/examples/bench_v2 --profile smoke --mode inline-send --json'
$LOCK -c './target/release/examples/bench_v2 --profile smoke --ticks 30 --mode pack --json'
$LOCK -c 'for r in 1 2 3; do ./target/release/examples/bench_v2 --profile quick --mode inline-send --json; done'
$LOCK -c './target/release/examples/bench_v2 --profile quick --ticks 60 --mode pack --json'
$LOCK -c './target/release/examples/bench_v2 --profile standard --mode inline-send --json'
$LOCK -c './research/bench/run.sh --preset check --terrain data/tidepool_terrain.txt'
$LOCK -c './research/bench/run.sh --preset check --terrain submissions/openwater-zeusse-neumbi/terrain.txt'
cargo test --release --features bench && cargo test --release
cargo clippy --release --features bench --all-targets
bash scripts/check_file_limits.sh && bash scripts/check_pr_size.sh
```

Raw JSON/logs (gitignored):
`research/runs-cpu/bench-v2/0049-fullsend/` (`smoke-full.json`,
`smoke-pack.json`, `quick-full-r{1,2,3}.json`, `quick-pack.json`,
`standard-full.json`) and `research/runs/0049/2026*` for the conformance runs.

## Results

Host: 11th Gen Intel i7-1165G7, 4 cores / 4 logical, **powersave** governor,
kernel 6.14.0-37-generic. Local 4-core results are `full-send-local`,
`topology_limited=true`; absolute timings are screening, not official.

| Run | Wall / cap | Result |
|---|---:|---|
| smoke pack 2k×30 | 0.2 s | parity reference |
| smoke full 2k×30 | 0.26 s / 5 s | fanout_full p50 3.50 ms, flush 1.25 ms, 2,745 send calls |
| quick full 20k×60 ×3 | 7.3 s / 60 s | fanout_full p50 77.8/87.8/85.7 ms → **CV 5.12%**; total CV 4.58% |
| quick pack 20k×60 | 2.34 s | parity reference |
| standard full 20k×700 | **74 s** / 10 min | fanout_full p50 92.0 ms, p95 135.3 ms; 460,369 send calls |

**Pack vs inline-send parity (exact equality):**

| Field | smoke 2k×30 | quick 20k×60 |
|---|---|---|
| `payload_bytes` | 41,815,739 | 5,981,119,200 |
| `segments` | 75,328 | 5,038,809 |
| `max_neighbors` | 399 | 4,270 |
| `avg_neighbors` | 42.387783 | 363.638898 |
| `enters_per_tick` | 927.8 | 79,164.25 |
| `leaves_per_tick` | 841.133333 | 37,636.233333 |
| `avg_dgrams_per_player_s` | 25.109333 | 83.980150 |
| `avg_wire_bytes_per_player_s` | 14,641.641 | 102,036.7642 |

**Real send path (quick rep 1):** 39,315 sendmmsg calls, 1,200,252 messages,
5,038,809 segments, 5,981,119,200 B attempted == 5,981,119,200 B sent,
`drops=0`, `send_errors=0`, `slow_kicks=0`, `pack_truncated=0`.
**Standard:** 460,369 calls, 14,053,590 messages, 66,065,786 segments,
79,708,902,942 B attempted == sent, 0 drops/errors/slow-kicks/truncation.

**Socket buffers (clamped, recorded):** requested 32 MiB; actual
`SO_SNDBUF=SO_RCVBUF=425,984 B` for both port sockets and the sink
(`getsockopt`). The local sysctl clamps far below 32 MiB, so the discard sink
overflows: `sink_missing_est` 45,829 (smoke) / 4,056,718 (quick rep 1) /
43,499,020 (standard) datagrams of the staged segments. These are receiver-side
discards on an intentionally non-root discard sink, **not** send-path drops:
the kernel reports every message sent (`bytes_attempted == bytes_sent`).
Sender-side accounting is therefore the gate; sink receive counts are reported
as a diagnostic.

**Barrier:** `fanout_full_ms` includes the tick-end `flush_workers` barrier
(measured as `flush_worker_ms`). `barrier_ms = flush − sendmmsg` has p50 0
(send syscalls dominate the flush) and p99 5.64 ms (quick); a unit fixture plus
the non-zero flush vector assert the barrier is not omitted.

**Session/reliable/ack fixture:** passes (`send_tick_lock_resend_ack_branch`):
lock/enqueue, suppression within `RESEND_TICKS`, resend at 5 ticks, ack drain,
no re-pack after ack, no slow-kick, real loopback datagrams > 0.

## Tests / conformance / limits

- `cargo test --release --features bench`: all green (tide 28, bot 2, bridge 2,
  tide-server lib 32 incl. oracle 0 violations, bench_fanout 10, bench_tx 3,
  bench_v2 15 incl. schema fixtures, CLI caps and the session fixture).
- `cargo test --release` (default build, no bench): all green; the bench-only
  hooks compile out.
- Clippy `--features bench --all-targets`: no warning in any touched file
  (pre-existing warnings elsewhere unchanged).
- `tide-bot --mode check`: **CONFORMANT both terrains** (Tidepool 25/25;
  Openwater 24/24 applicable, 0 violations) in
  `research/runs/0049/20261217-135903-conform-tidepool` and
  `...-140139-conform-openwater`.
- Fair-play audit: N/A beyond the check above — no rule/gameplay/submission
  change; server edits are bench-gated counters plus one visibility change.
- `check_file_limits.sh`: OK. Largest touched file `udp/session.rs` 499 lines.

## PR size (blocker)

`bash scripts/check_pr_size.sh --base 5c303aa --head HEAD` → **797 changed code
LOC** (limit 500): cli 55, main 195, metrics 135, sender_bench 167, sink 58,
bench_support 107, udp/mod 4, session 3, tx 73. Per the leaf contract this is
over the cap: do **not** open a PR for #83 as-is. Proposed split:
**B4a** = production loopback/session hooks + `bench_support` + Tx counters +
session fixture (~250 LOC); **B4b** = `bench_v2 --mode inline-send` driver,
full-send sink/metrics/CLI and parity evidence (~400 LOC).

## `research/cpu_results.csv`

No rows: the legacy CSV header has no `bench_v2`/full-send columns and B11 owns
the schema-v3 CSV mapping. Raw JSON is retained under
`research/runs-cpu/bench-v2/0049-fullsend/` instead.

## Verdict

**Mode implemented and all functional gates pass** (exact pack/full parity,
real non-zero kernel send path, zero sender drops/errors, barrier measured,
session fixture, runtime caps, both-terrain conformance, tests/clippy/limits).
**PR held** because the leaf exceeds the 500-code-LOC budget (797); split into
B4a/B4b before opening. Rollback: drop this branch; `inline-send` is opt-in and
the production server path is unchanged without `--features bench`.
