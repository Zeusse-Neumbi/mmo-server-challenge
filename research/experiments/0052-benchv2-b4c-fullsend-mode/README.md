# 0052 — Bench v2 B4c: bench_v2 inline-send loopback mode and parity/runtime gate

**Status:** decided (mode kept; all functional gates pass; PR held until stacked predecessors merge)
**Source:** own idea — issue #96 (split from #83), `research/plans/07-bench-v2/`
**Bottleneck:** B4/bench fidelity (full-send local path) + B1 fan-out

## Hypothesis

On top of the B4a server hooks and B4b schema fields, `bench_v2 --mode
inline-send` can drive the B1 production fanout through the production
`send_tick`/session reliable handling, the Tx inline queue and the
`flush_workers` barrier over 16 real loopback UDP/GSO sockets, and produce
exactly the same packed content as pack mode on the same seed/scenario while
reporting non-zero kernel sends, 0 sender-side drops/errors, and staying inside
the smoke/quick runtime caps.

## Pre-registered gate (issue #96)

1. Exact pack-vs-full parity on smoke and quick seed 42 for `payload_bytes`,
   `segments`, `max_neighbors`, `avg_neighbors`, `enters_per_tick`,
   `leaves_per_tick`.
2. Real path: `send_calls`, `messages`, `segments`, `bytes_sent` > 0 and
   `bytes_attempted == bytes_sent`.
3. `drops == 0`, `send_errors == 0`, `slow_kicks == 0`, `pack_truncated == 0`.
4. `flush_workers` barrier inside `fanout_full_ms`; `flush_worker_ms` and
   `barrier_ms = flush − sendmmsg` reported.
5. Smoke full-send (2k×30) ≤5 s; quick full-send (20k×60) ≤60 s.
6. Host lock around every benchmark run; governor/host/CV/raw paths recorded.
7. Tests/clippy/file limits; conformance from B4a (production code identical);
   ≤500 changed code LOC for this leaf.

## Commands (host lock held)

```bash
flock /tmp/opencode/mmo-cpu-bench.lock -c \
  './target/release/examples/bench_v2 --profile smoke --mode inline-send --json'
flock /tmp/opencode/mmo-cpu-bench.lock -c \
  './target/release/examples/bench_v2 --profile quick --mode inline-send --json'   # ×3
flock /tmp/opencode/mmo-cpu-bench.lock -c \
  './target/release/examples/bench_v2 --profile quick --ticks 60 --mode pack --json'
cargo test --release --features bench && cargo test --release
```

Raw (gitignored): `research/runs-cpu/bench-v2/0052-b4c/`
(`smoke-full.json`, `smoke-pack.json`, `quick-full-r{1,2,3}.json`,
`quick-pack.json`, wall times in `smoke-full.err`).

## Implementation

`bench_v2/{cli,main,sink,sender_bench}.rs` (B4a/B4b code consumed, not copied):

- `cli.rs`: `--mode pack|inline-send` (no silent fallback), `--ports`,
  `--allow-long`, mode-aware smoke (30 ticks) / quick (60) full-send defaults,
  quick ≤120 / smoke ≤100 tick caps, `standard` 700-tick profile, help.
- `main.rs`: unchanged deterministic workload loop; full branch installs
  loopback ports + drained discard sink + per-slot production `Session`s, times
  fanout, flush and full wall separately, snapshots B4a counters, acks each
  tick, and reuses the shared content series for parity.
- `sink.rs`: `FullSendSink` calls production `send_tick` with the same
  `StateOut`/view context as `PackSink`; content counters mirror `PackStats`.
- `sender_bench.rs`: `Ports` (16 sockets, recorded buffers), `DiscardSink`
  (poll + `recvmmsg` drain thread).

## Results

Host: 11th Gen Intel i7-1165G7, 4 cores/4 logical, **powersave**, kernel
6.14.0-37-generic. Local runs are `full-send-local`, `topology_limited=true`;
timings are screening, not official. CV below is across 3 fresh quick reps.

| Run | Wall / cap | fanout_full p50 |
|---|---:|---:|
| smoke full 2k×30 | **0.19 s** / 5 s | 3.40 ms (flush 1.09 ms) |
| quick full 20k×60 ×3 | **8.21 s** / 60 s | 90.04 / 87.04 / 94.50 ms → **CV 3.38%** (total CV 3.42%) |
| quick pack 20k×60 | 3.48 s | reference |

**Parity (exact equality pack vs full):**

| Field | smoke 2k×30 | quick 20k×60 |
|---|---|---|
| `payload_bytes` | 41,815,739 | 5,981,119,200 |
| `segments` | 75,328 | 5,038,809 |
| `max_neighbors` | 399 | 4,270 |
| `avg_neighbors` | 42.387783 | 363.638898 |
| `enters_per_tick` | 927.8 | 79,164.25 |
| `leaves_per_tick` | 841.133333 | 37,636.233333 |

**Real send path (quick rep 1):** 39,335 `sendmmsg` calls, 5,038,809
segments, 5,981,119,200 B attempted == sent, 0 drops/errors/slow-kicks/
truncation, `reliable_acked` 344,364. Wire = payload + 28 B IPv4+UDP header per
datagram (documented; `bytes_sent` is UDP payload).

**Barrier:** `fanout_full_ms` is timed from before fanout to after
`flush_workers` (`t2 − t0`), so the barrier is inside it; `flush_worker_ms`
p50 2.31 / p99 4.45 ms. `barrier_ms = flush − sendmmsg` is 0 at p50/p99 in this
send-bound run (the residual is small relative to the send syscalls); a barrier
is still executed and measured, not omitted.

**Socket buffers:** requested 32 MiB, actual `(SO_SNDBUF, SO_RCVBUF) =
(425,984, 425,984)` B (sysctl clamp, recorded via `getsockopt`). The discard
sink therefore overflows (`sink_missing_est` 4,005,898 datagrams in quick rep 1);
this is receiver-side discard, not a send-path drop (`bytes_attempted ==
bytes_sent`, sender drops 0), and is reported as a diagnostic.

**Standard 700-tick rep:** reused from the combined 0049 run (main loop code
identical; 74 s wall, 460,369 calls, 66,065,786 segments, 79,708,902,942 B
sent, 0 drops/errors). Raw: `research/runs-cpu/bench-v2/0049-fullsend/
standard-full.json`. Not rerun on 0052 to avoid duplicating the same code path;
disclosed as reused.

## Tests / limits

- `cargo test --release --features bench`: all green (lib 33 incl. B4a fixture
  and oracle 0; bench_v2 14 incl. B4b schema fixtures and B4c CLI cap tests).
- `cargo test --release`: all green (default build; hooks compile out).
- Clippy `--features bench --all-targets`: no warning in touched files; file
  limits OK.
- Conformance/fair-play: production code is identical to B4a, which is
  CONFORMANT both terrains (exp 0050); no game/rule/submission change here.
  B4c additions are benchmark-example only.

## Verdict

**Kept.** Exact content parity, real non-zero kernel send path, zero
sender-side drops/errors, measured barrier, runtime caps met. Stacked on B4a
and B4b; PR held until #92/#93 and B4a/B4b merge, then rebase and open with
`Closes #96`. Rollback: revert this leaf PR; `inline-send` is opt-in and the
production server path is unchanged.
