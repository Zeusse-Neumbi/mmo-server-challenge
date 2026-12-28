# 0052 — Bench v2 B4c: bench_v2 inline-send loopback mode and parity/runtime gate

**Status:** decided (mode kept; sender path clean, local full-path gate receiver-limited with quick runs invalid; PR held until stacked predecessors merge)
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
flock /tmp/opencode/mmo-cpu-bench.lock -c \
  'taskset -c 0-3 ./target/release/examples/bench_v2 --profile smoke --ticks 30 --mode pack --json'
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
  loopback ports + one drained discard sink per port + per-slot production
  `Session`s, times fanout, flush and full wall separately, snapshots B4a
  counters, acks each tick, reuses the shared content series for parity, and
  derives validity from sender counters plus receiver discard (measured-tick
  scope) above a disclosed 0.1% threshold.
- `sink.rs`: `FullSendSink` calls production `send_tick` with the same
  `StateOut`/view context as `PackSink`; content counters mirror `PackStats`.
- `sender_bench.rs`: `Ports` (16 sockets, recorded buffers), `DiscardSink`
  (poll + `recvmmsg` drain thread, one per port; stop-aware final drain).

## Results

Host: 11th Gen Intel i7-1165G7, 4 cores/4 logical, **powersave**, kernel
6.14.0-37-generic, load varies (shared laptop). Runs are `full-send-local`,
`topology_limited=true`, screening only. Every run below was host-locked
(`flock /tmp/opencode/mmo-cpu-bench.lock`) and pinned (`taskset -c 0-3`).

| Run | Wall / cap | fanout_full p50 |
|---|---:|---:|
| smoke full 2k×30 | **0.85 s** / 5 s | 3.41 ms (flush 1.48 ms) |
| smoke pack 2k×30 | 0.09 s (prior set) | reference (fanout 0.96 ms) |
| quick full 20k×60 ×3 | **6.15 / 6.52 / 8.03 s** / 60 s | 61.97 / 63.73 / 97.76 ms → **CV 27.1%** |
| quick pack 20k×60 | 2.57 s (prior set) | reference (fanout 28.52 ms) |

Runtime caps pass with margin. The 3% target applies to a
performance-governor run; the plan (03-cli-ux-and-profiles) accepts
`powersave` only with a disclosed caveat, and exp 0047 uses a 5% screening
tolerance on this laptop. Host-locked sets on this branch have ranged from
**CV 1.76%** to **27.1%** (this set, 6.15/6.52/8.03 s) and **36.5%**
(14.21/19.12/9.70 s), so the power-state variance dominates and timings are
screening only, not a performance verdict. Receiver drain threads compete with the
fan-out workers on 4 cores and raise the p50 versus the original one-sink run.

**Parity (exact equality pack vs full, same seed/scenario/ticks):**

| Field | smoke pack | smoke full | quick pack | quick full r1 |
|---|---:|---:|---:|---:|
| `payload_bytes` | 41,815,739 | 41,815,739 | 5,981,119,200 | 5,981,119,200 |
| `segments` | 75,328 | 75,328 | 5,038,809 | 5,038,809 |
| `max_neighbors` | 399 | 399 | 4,270 | 4,270 |
| `avg_neighbors` | 42.387783 | 42.387783 | 363.638898 | 363.638898 |
| `enters_per_tick` | 927.8 | 927.8 | 79,164.25 | 79,164.25 |
| `leaves_per_tick` | 841.133333 | 841.133333 | 37,636.233333 | 37,636.233333 |

Content parity is exact in both profiles and is covered by the automated
parity/determinism/phase-identity test on this stacked branch (#115/PR116).

**Real send path (quick rep 1):** 39,294 `sendmmsg` calls, 1,200,252 messages,
5,038,809 segments, 5,981,119,200 B attempted == sent, 0 sender drops/errors/
slow-kicks/truncation, `reliable_acked` 344,364. Wire = payload + 28 B IPv4+UDP
header per datagram (documented; `bytes_sent` is UDP payload).

**Barrier:** `fanout_full_ms` is `t2 - t0` (fanout then `flush_workers`), so
`fanout_full == fanout + flush` by construction; the automated identity
assertion is in follow-up **#115 (PR #116)**.
`flush_worker_ms` is the flush wall; `send_max_worker_ms` is the max
`sendmmsg` time on any one worker in that flush; `barrier_ms =
max(0, flush_wall - max_worker_send)` is the join/wake wait. Quick rep 1:
flush 2.566 ms, max worker send 2.464 ms, join wait 0.066 ms. `send_worker_ms`
(213.76 ms) is **summed send CPU across all workers and includes auto-flush
sends that happen inside the fanout phase**; it is a CPU total, not a wall,
and must not be compared directly with `flush_worker_ms`.

**Socket buffers and receiver loss:** requested 32 MiB, actual
`(SO_SNDBUF, SO_RCVBUF) = (425,984, 425,984)` B (sysctl clamp, recorded via
`getsockopt`). One drained discard sink is bound per sender port (16), as the
issue requires. Even so, at quick scale the sinks discard
991,643 / 983,485 / 1,072,535 datagrams (19.7 / 19.5 / 21.3%, delivered
ratio 0.803 / 0.805 / 0.787): a 425 KiB receive buffer cannot absorb a tick's
~6 MiB per port while four fan-out workers saturate four cores. The sender
path itself is clean (`bytes_attempted == bytes_sent`, 0 drops/errors).
`receiver_discard` is part of the run validity above a disclosed 0.1%
threshold, so the quick full-send runs report `status=invalid`,
`valid=false`; smoke is valid (0 missing in this set). This
is a real local-capacity limitation, not hidden: the gate must not claim 0
unintended drops. Raising sink count reduces but does not eliminate loss (4
sinks/port ≈3%, 8 ≈1.1% at large RSS cost), so the honest local verdict is
receiver-limited. Sink counters are quiesced at the warmup boundary (30 ms
after the last warmup send) and the delivered ratio is **not clamped**: any
surplus is reported as `sink_surplus_est` (0 in this set; smoke received
all 75,328 datagrams).

**Standard 700-tick rep:** not rerun. The earlier claim reused an artifact from
the unmerged 0049 branch (`research/runs-cpu/bench-v2/0049-fullsend/`) that is
not in this repo; it is withdrawn rather than cited.

## Tests / limits

- `cargo test --release --features bench`: all green (lib 33 incl. B4a fixture
  and oracle 0; bench_v2 20 incl. B4b schema fixtures, B4c CLI cap tests and the receiver-surplus unit test).
  The pack-vs-full parity/determinism/phase-identity test is added on the
  stacked follow-up branch `feat/benchv2-b4c-parity-tests` (split to keep this
  leaf under the 500 changed-code-LOC cap).
- `feat/benchv2-b4c-parity-tests` (stacked, #115/PR116): adds the pack-vs-full
  parity/determinism/phase-identity test (bench_v2 21 when stacked). It advances
  8 ticks (survey every 4), removes one player at tick 1 so LEAVE is covered,
  asserts non-vacuous enters/leaves/neighbors/segments, and passes in debug and
  release. It compares content counters only, not packed headers; the
  `PackSink` `rel_next` header divergence is fixed on core main.
- `cargo test --release`: all green (default build; hooks compile out).
- Clippy `--features bench --all-targets`: no warning in touched files; file
  limits OK.
- Conformance/fair-play: default-build behavior is identical to B4a, which is
  CONFORMANT both terrains (exp 0050); no game/rule/submission change here.
  B4c adds benchmark-example code plus bench-gated instrumentation in
  `udp/tx.rs` (compiled out of the default build).

## Correction notes (appended; raw artifacts unchanged)

- Receiver-side discard was previously computed but not part of validity:
  quick now correctly reports invalid (20–23% discarded) instead of
  `full_valid=true`. `sink_missing_est` and `sink_delivered_ratio` are
  measured-tick scope, comparable with `segments_sent`.
- `barrier_ms` was `flush_wall - Σ send_ns`, which grows with worker count.
  It is now `max(0, flush_wall - max worker send)`; the summed CPU stays in
  `send_worker_ms` and the per-worker max in `send_max_worker_ms`.
- The parity table now shows both modes instead of one value per field; timing
  is screening-only (CV has ranged 1.76-36.5% across host-locked sets), not a
  performance verdict; the reused 0049 standard rep
  is withdrawn. The automated parity/phase-identity test is in #115 (PR #116).
- `fanout_pack_ms` is the fanout wall in both modes and `pack_worker_ms` the
  pack phase; `send_worker_ms` includes fanout-phase auto-flush sends. The
  shared `fan` series (window5s fanout) now uses full mode's fanout wall, not
  fanout+flush.
- `sink_delivered_ratio` is no longer clamped; sink counters are quiesced at
  the warmup boundary and surplus is reported separately.
- `PackSink` DATA header now carries the post-queue `rel_next`, matching
  production `send_tick`; a byte-level header test remains follow-up budget.

## Verdict

**Conditionally kept.** Exact content parity, a real non-zero kernel send
path, and zero sender-side drops/errors are demonstrated. The local full-path
gate is **not** clean at quick scale: receiver discard (20–21%) invalidates the
run; timing is screening-only (CV 1.76-36.5% across sets) on this 4-core
powersave host. A
target-like 8-vCPU host (or a send-only gate, explicitly labelled) is needed
before claiming the full-path gate. Stacked on B4a/B4b; rollback: revert this
leaf PR; `inline-send` is opt-in and the production server path is unchanged.
