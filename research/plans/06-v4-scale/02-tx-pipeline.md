# Epic 2 — Bounded TX pipeline: offload kernel send from fanout (target 20,000)

**Goal:** remove inline `sendmmsg`/GSO kernel work and the per-tick
`rayon::broadcast(flush_workers)` barrier from the fanout critical path using a
bounded, per-port, cache-local TX pipeline — inspired by DOORBUSTER v7.3
(TxBlocks, socket-level GSO, 8 sender threads, `sendmmsg(128)`) and Hell
(bounded worker→sender queue). **Do not repeat v2's unbounded `mpsc` + global
`RETURNED` pool** (server died near 12k).

**Why:** v3 hold 19k fanout 35–37 ms steady / 47.3 ms peak includes kernel send
inline; local synthetic app-only fanout was ~30 ms at 20k on a slower laptop.
Leaders pass 20–22k with decoupled send pipelines and far fewer late ticks
(DOORBUSTER 20k: 26 vs our 213). Target removes ~5–12 ms from peak tick.

**Precondition:** E1.5 golden M0 merged. **Each leaf:** CPU bench first, using
the TX microbenchmark **whichever E1.3 shipped** (`bench_tx` or
`bench_fanout --mode send-null`) and/or `bench_fanout --scenario converge` A/B;
PR ≤500 code LOC, CodeRabbit reviewed/resolved, evidence recorded;
reject/rollback if gate fails. Preparatory leaves (E2.2, E2.3) use the
neutrality exception in master §4.2; all primary/tuning leaves require ≥5%.

**Epic exit gate:** on converge 20k A/B (median ≥3 pairs):
peak fanout and modeled late ticks **≤0.85 × M0**; `total_tick_ms_p50` not
regressed >2%; bytes/neighbors ±3%; queue memory bounded/tested; RSS/alloc
bounds pass; real send-path target-load test (shipped E1.3 microbench at 20k
mix + valid loopback ab-hold) shows delivered/dropped work and backpressure
safe; `tide-bot --mode check` 25/25 on tidepool + openwater/archipelago
terrain; oracle 0 violations; loopback ab-hold valid (no void wins); evidence
merged; default chosen only from benchmarked winner (inline remains fallback).

## Leaves (≤500 code LOC each; split if diff would exceed 500)

### E2.1 — Socket-level UDP_SEGMENT GSO option helper
- **Files:** `crates/server/src/udp/tx.rs`, tests/helper module; microbench toggle.
- **Change:** set `UDP_SEGMENT` default segment size (1400) once per socket via
  `setsockopt` where supported; sender path uses one `iovec` per client message
  in `sendmmsg` without per-message cmsg construction; keep cmsg fallback when
  socket-level option fails; IPv4/IPv6 correct.
- **CPU bench gate:** shipped TX microbench (E1.3 `bench_tx` **or**
  `bench_fanout --mode send-null`) A/B (cmsg vs socket-level) on the same
  message mix: syscall CPU/wall or syscalls reduced ≥5%, bytes/segment
  correctness identical, CV gate; if no measurable gain → record rejected
  evidence PR and stop.
- **Rollback:** branch only until gate; feature fallback behind env if kept.

### E2.2 — Bounded per-port TxBlock ring/pool module (new, not yet wired)
- **Files:** new `crates/server/src/udp/txqueue.rs` (or split `txqueue/*.rs`) +
  unit tests; keep files ≤500 lines.
- **Change:** fixed-capacity per-port pool of TxBlocks/buffers
  (e.g. 256–512 KiB × 8–12 per port, documented bound), push/pop/recycle API,
  backpressure/full behavior explicit (no unbounded growth), per-client
  buffer ownership semantics, stats counters (queued depth, high-water,
  drops/backpressure); pure module default unused/inline.
- **CPU gate (preparatory leaf — neutrality exception per master §4.2; cannot
  claim a performance win):** unit tests (order, bounds, recycling, concurrent
  single-producer safety); microbench/inline neutrality ≤2% overhead when not
  enabled; memory bound test asserts total queued bytes cap. Reject branch if
  unbounded/races. Gain is claimed only in E2.4.
- **Rollback:** branch only until gate.

### E2.3 — Fanout enqueue integration (sender mode, default off)
- **Files:** `crates/server/src/game/fanout.rs`, `udp/{tx.rs,session.rs}`, `main.rs`
  flag plumbing (`--tx-mode inline|sender`), tests; if >500 LOC split into
  (a) flag/plumbing + (b) fanout pack-to-block/enqueue.
- **Change:** in sender mode, fanout workers pack client data into pooled
  port-buffer blocks and enqueue to port queue; no kernel `send_tick`/sendmmsg on
  fanout workers; remove `rayon::broadcast(flush_workers)` barrier in sender
  mode; preserve wire order, reliable resend bookkeeping, per-client order,
  MAX_BACKLOG/slow-kick behavior; inline mode unchanged default.
- **CPU bench gate (preparatory leaf — neutrality exception per master §4.2;
  primary win is claimed in E2.4):** with a stub/queue drain or paired E2.4,
  include local inline-drain of queue if no sender threads yet, proving queue
  handoff overhead/neutral; CPU bench converge A/B overhead ≤2% vs inline at
  20k; wire bytes exact; if >2% improve/split.
- **Rollback:** default off; revert branch if gate fails.

### E2.4 — Dedicated sender threads + sendmmsg batching (default switch after win)
- **Files:** `udp/tx.rs` worker/sender loops, `session.rs`, `main.rs`, `txqueue`
  integration, tests.
- **Change:** 2–8 sender threads own port sockets and drain TxBlocks with
  `sendmmsg` batches (64–128 messages), per-port ordering, buffer recycling to
  pool without global mutex, bounded queues; env flags for sender count/batch/
  queue depth; enable `--tx-mode sender` default only if benchmark wins.
- **CPU bench gate (primary):** `bench_fanout --tx-mode sender` (with real
  sender threads emitting to null/bench sink) + integrate timing: converge 20k
  A/B peak fanout/late **≤0.85×M0** (or ≥10% peak improvement over inline if
  M0 still pending split), p50 ≤1.02× baseline, RSS/queue depth bounded.
  **Before changing the default**, also run a target-load test through the
  **real kernel send path** (shipped E1.3 TX microbench at the 20k converge
  packet mix + a valid loopback `ab-hold` at the highest locally sustainable
  count) and verify delivered vs dropped work, backpressure, queue high-water
  and no overflow/slow-kick/RSS blowup — a 200-bot `--mode check` alone is
  insufficient. `tide-bot --mode check` 25/25 + oracle + tests green; evidence
  recorded. Fail → reject/revert and keep inline default.
- **Rollback:** set sender mode default off / revert PR; inline fallback always.

### E2.5 — Sender count / batch / queue-depth tuning sweep (one-variable sweep)
- **Files:** env/CLI defaults + evidence docs (no structural change; ≤500 LOC).
- **Change:** sweep `senders ∈ {2,4,8}`, `batch ∈ {64,128}`, queue depth on
  converge 20k + shipped TX microbench (E1.3); pre-register chosen best.
- **CPU gate:** best config beats current default in peak metric ≥5% with p50
  no regression >2% and bounded memory; if no config beats default, keep
  default and close with evidence. PR updates defaults/docs only.
- **Rollback:** revert default changes if regression.

### E2.6 — Worker count / affinity sweep (CPU-bench gated)
- **Files:** `main.rs` flags/env if pinning added, docs; ≤500 LOC if code.
- **Change:** CPU-bench sweep workers {4,6,7,8} / optional affinity pinning for
  RX/fanout/senders on the same 4-core host (relative per-core efficiency) +
  record; only keep a default/config change if bench wins.
- **CPU gate:** default 5% bar (master §4.2): improves peak p99/fanout **≥5%**
  with p50 no regression >2% and CV gate; loopback check 25/25; if no
  reproducible CPU-bench win ≥5%, reject with evidence (no speculative
  pinning/default change).
- **Rollback:** revert/default unchanged.
