# Bench v2 architecture — one production hot path, honest modes

## 1. Design principle

**The benchmark must execute the server's hot path, not a copy of it.**

Today `crates/server/src/game/fanout.rs` is the real server fanout (work-unit
scheduling, `build_view`, `send_tick`, `flush_workers`) while
`crates/server/examples/bench_fanout/main.rs` has its own loop over whole cells.
That drift already invalidated scheduler A/B evidence. Bench v2 removes the
copy by factoring shared core(s) and exposing only small bench hooks behind the
existing Cargo `bench` feature (or an equivalent cfg-gated module) so the
normal server build has zero extra work and no behavior change.

## 2. Shared production fanout core (B1)

### 2.1 Shape

Refactor `crates/server/src/game/fanout.rs` toward a generic core, for example:

- `pub(crate) struct FanWorkUnit { pub start: usize, pub end: usize }`
  (or keep existing `(usize, usize)` tuple).
- `pub(crate) fn build_work_units(grid: &Grid) -> ...` implementing the exact
  current production rules:
  - sort `dirty` occupied cells by `Reverse(cell.len)`;
  - split every cell range into consecutive chunks of **at most 64 viewers**;
  - preserve current ascending slot order inside each chunk.
- `pub(crate) fn fanout_with_sink<S: FanSink>(&mut self, sink: &S ...) -> u64`
  containing the exact Rayon pattern (`0..workers*2`, atomic cursor, disjoint
  view slot SAFETY invariants, `TL.with`, `build_view`, view clearing) and
  calling `sink.deliver(...)` per alive viewer.
- `trait FanSink` (or an equivalent small dispatch enum honest to the hot path)
  receives the per-viewer context needed by production:
  - production `ProdSink` reproduces today's behavior exactly:
    - `Peer::Udp(s)`: call production `udp::send_tick` with `events`,
      `bchunks`, `rel_buf`, `tick`, `stats`, `StateOut`; clear `view.events`;
    - `Peer::Tcp(sh)`: same backlog check and outbox hand-off as today.
  - benchmark `PackSink` (behind cfg/feature) calls the **same packing
    function** used by `send_tick` (extract pure pack-state piece if needed)
    and counts bytes/segments/datagrams/record spans without sockets.
  - benchmark `FullSendSink` calls production `send_tick` against bench loopback
    sessions/sockets with real production `Tx` and `flush_workers` semantics.
- `World::fanout` becomes a thin production call to this core with `ProdSink`,
  including `flush_workers(stats)` when `self.udp` as today.
- Export read-only bench hooks under `#[cfg(feature = "bench")]` (or a
  dedicated module gated by that existing feature) for:
  - calling `fanout_with_sink` on a benchmark `World`;
  - constructing loopback `Session` peers / socket tables with exact production
    `Session`/`Tx` fields where needed (B4).

### 2.2 Invariants and tests

- `work_units` test: dense cells (e.g., 1 viewer, 63, 64, 65, 500 viewers)
  produce exact gap-free coverage, sorted by descending occupancy, each unit
  ≤64 viewers, and deterministic order.
- Byte/neighbor/record outputs of production `World::fanout` (UDP path with
  loopback sessions and TCP dummy path) unchanged before/after refactor on
  deterministic fixture worlds.
- `cargo test --release`, oracle 0 violations, `tide-bot --mode check` 25/25
  both terrains (tidepool/openwater), fair-play audit, file limits.
- No new allocations/synchronization in the production hot path beyond
  monomorphized sink dispatch; if dynamic dispatch would cost measurable time,
  use an inline generic closure/enum and document it (B1 gate includes a
  before/after local microtest or `run.sh` check; target overhead ≤2% and no
  systematic regression).
- No submission mirror changes inside B1; sync remains E5 later.

### 2.3 Why B1 is independently gated

B1 is a semantic-preserving refactor; it is accepted only if:
- production path behavior is bit-identical for deterministic fixtures, and
- tests/conformance/oracle/check remain green, with no hot-path regression.
No performance “win” is claimed by B1; it unlocks B2-B4 truthfulness.

## 3. Production TX send-staging sharing (B3)

### 3.1 Problem

At E1.5 the root engine was restored byte-identical to `37d1723` for the M0
freeze, and the send staging wrapper moved into
`crates/server/examples/bench_tx/send.rs`. Since then production `udp/tx.rs`
and bench `send.rs` are two copies; full-send benchmarks must exercise the
production copy, and `bench_tx` could drift if production staging changes.

### 3.2 Shape

- Extract one reusable production send-staging implementation in
  `crates/server/src/udp/` (e.g., module `tx_staging.rs` or public submodule of
  `tx`): `SendScratch`/staging + `send_batch` over a `UdpSocket`, including
  nonblocking `sendmmsg`, `UDP_SEGMENT` cmsg behavior, segment slicing, IPv4/
  IPv6 address staging, WouldBlock/drop accounting, and call/syscall counts.
- Production `Tx::flush_one` and `flush_workers` use this module.
- Bench `bench_tx` calls the production helper directly; delete the duplicate
  `examples/bench_tx/send.rs`. Preserve its CLI/outputs and loopback
  byte-identical segment tests (now testing the actual shared implementation).
- Optional bench hook under `feature = "bench"` to bind loopback port sockets and
  expose counters/staging for `bench_v2` full-send mode.

### 3.3 Gate

- `bench_tx` byte/segment/count dumps identical before/after on fixed inputs;
  loopback delivered bytes match production Packer output segment-for-segment.
- TCP/UDP production behavior unchanged; oracle/conformance/tests green.
- Non-Linux compile path still builds (`send_to` fallback); IPv4/IPv6 tests green.
- No measurable regression on `bench_tx` (relative p50 within CV/noise; pre/post
  compare on same host) and no engine file >500 lines.
- Note in evidence that loopback is not ENA; `bench_tx` remains a microbenchmark
  of syscall/staging cost, not an ENA bandwidth model.

## 4. `bench_v2` binary and modes (B2/B4/B5/B6)

### 4.1 Layout (split if a file would exceed 500 lines / PR 500 code LOC)

`crates/server/examples/bench_v2/` suggested modules:

- `main.rs` — CLI dispatch, worker pool, run loop, timestamp collection.
- `cli.rs` — flags, profile/workload/mode selection, validation, help.
- `workload.rs` — deterministic population/role scenarios, movement/jump logic,
  action/input scheduling (shared helpers may live under `examples/bench_common/`
  or another documented example-local module; no copy of production scheduler).
- `sink.rs` — pack-only/full-send sink adapters calling production hooks; bit
  counters, send/drop stats.
- `sender_bench.rs` — loopback socket/discard sink setup and optional sender
  backend adapter (B4/B6).
- `metrics.rs` — schema v3 report, percentiles, 5 s windows, late/rebase model,
  host/workload metadata, JSON + human output.
- `tests/` or `#[cfg(test)]` tests — deterministic parity, window vectors,
  profile/CLI validation, byte/sink equivalence.

Existing `bench_fanout` should be marked historical in docs (kept for old M0
reproduction/CSV context); new PR templates/gates use `bench_v2`. No new code
should fork production scheduler/packing into `bench_v2`.

### 4.2 Modes

- `--mode pack` (default in quick CPU profile):
  - calls B1 `fanout_with_sink` with `PackSink` on a real `World` with
    production work units and view building;
  - uses shared production packing logic for exact wire bytes/segments and
    state spans; no kernel send, no `flush_workers` barrier (documented);
  - best for shared CPU/AOI/packing/alloc changes.
- `--mode inline-send` (full-send):
  - creates synthetic production-style UDP sessions per viewer (loopback
    addresses/ports via `bench` feature hooks) and binds 16 loopback UDP port
    sockets (or configured `--ports`), plus unread discard sink(s) with large
    receive buffers; no raw sockets/root;
  - calls same B1 `fanout_with_sink` with `FullSendSink`, production
    `send_tick`, production Tx queue/push, and `flush_workers(stats)` at tick
    end exactly as server;
  - measures full fanout wall (`fanout_full_ms`), phase attribution (scan, pack,
    queue/session lock, flush/sendmmsg), attempted/sent/dropped bytes/segments/
    syscalls; validates loopback payload/wire counts against pack mode;
  - no ENA hardware model claim; sink buffer/RX settings recorded and reported.
- `--mode sender-send` (conditional B6, when sender pipeline exists):
  - same sessions/sockets/workload through production sender backend (queue +
    sender threads + batching/recycling) instead of inline worker flush;
  - supports explicit `--workers/--senders/--tx-batch/--queue-depth` and
    matched core budget policy (B5);
  - local 4-core results carry `gate_scope = topology_limited` unless a
    target-like run/official evidence is attached.
- Optional future modes: `cpu` (wire estimate) only if legacy comparison needs
  it; avoid carrying unnecessary modes into schema v3.

### 4.3 Full-send sink details

- Use real production `Session`/Tx/socket code, not a fake "sender" loop.
- Bind loopback per-port sockets on ephemeral ports; loadgen side is one or
  more unread local UDP sockets receiving datagrams, with large RCVBUF where
  allowed and drops counted. Set nonblocking send buffers consistent with
  production; record actual `SO_SNDBUF`/`SO_RCVBUF` via `getsockopt` (kernel may
  clamp if local sysctl is lower — record clamp, do not silently assume 32 MiB).
- Include production `flush_workers` behavior at tick end (barrier). Tick
  timing includes the barrier and send syscalls; phase fields separate pack vs
  flush/send vs barrier so regressions are explainable.
- Session reliable state: B8 supplies realistic events/acks/resends; B4 must at
  minimum initialize valid sessions with deterministic no-deadlock state and
  test a small reliable/ack path so `send_tick`'s lock/resend branch is
  exercised.
- Wrong/failed sends are counted and cause the run to be marked invalid/flagged
  (not silently discarded); by default loopback should have 0 drops at quick
  workloads; report queue/backpressure stats for sender mode.

### 4.4 Determinism and schema

- Run/seed deterministic: same seed + scenario + mode produces identical packed
  payload bytes/datagrams/neighbors/segments independent of thread scheduling
  (wall timing differs, content does not).
- `schema: 3` JSON starts from the existing 41-key concepts where meaningful and
  adds/renames clearly:
  - identity: `schema`, `bench`, `mode`, `profile`, `host`, `workers`, `cores`,
    `senders`, `active_threads`, `core_budget`, `topology_limited`;
  - workload: `scenario`, `players`, `ticks`, `warmup`, `seeds`, `seed`,
    `periods`, `workload_version`;
  - timings/windows: existing phase/window arrays plus `fanout_full_ms_*`,
    `flush_worker_ms_*`, `send_call_*`, and mode-appropriate fields;
  - bytes: payload bytes/player/s (comparable to server log `out MB/s`), wire
    bytes/player/s (including IP/UDP header) separately; `avg_*`/`peak_*`,
    windows, ratios;
  - control: `drops`, `send_errors`, `queue_high_water`, `backpressure`,
    `rss_mib`, `allocs_per_tick`, `valid`, `invalid_reason`, `gate_scope`,
    `calibration`;
  - legacy 41-key compatibility: legacy `bench_fanout` keeps its old schema;
    `bench_v2` schema v3 documented in README/METHOD; parser/`cpu_ab` updated.
- Human output is concise: one header, phase/window table, bytes, drops,
  host/gate scope, raw JSON path, next command hint (e.g. AB recommendation).

## 5. Sender backend integration (B6, conditional)

- Define a small internal backend interface in `bench_v2`:
  - `InlineBackend`: production `send_tick` pushes to thread-local inline Tx;
    `flush_workers` sends at tick end.
  - `SenderBackend`: production sender pipeline (E2.4a/current accepted code)
    initialized with the same 16 loopback sockets/sink destinations; sessions
    enqueue packed blocks to bounded per-port queues; sender threads drain with
    production batching/recycling.
- Do not bespoke-reimplement sender logic in the example: only construct
  sockets/sessions, configure worker/sender budgets and collect production
  counters. If the production sender pipeline has not merged, keep B6 as an
  interface stub with an explicit issue dependency and use B4 inline mode for
  baseline; do not merge fake sender copies.
- Matched-budget comparison:
  - `--core-budget matched`: for inline mode `workers = cores`; for sender mode
    `workers = cores - senders` so `workers + senders = cores` (reject
    `senders >= cores` rather than clamp; record exact mapping). Also allow
    explicit `--workers`/`--senders` for sweeps and label
    oversubscribed configs (`active_threads > cores`).
  - Report `wall_ms`, per-worker total time, normalized `wall_ms * active_threads`
    / parallel efficiency, plus host topology; classification:
    - 4-core local: `topology_limited` for sender-vs-inline promotion.
    - 8-vCPU target-like or official evidence: eligible hard gate.
- Accepted sender pipeline must preserve inline fallback/rollback flag; B6
  never flips production default itself, only provides evidence; default
  promotion remains a separate optimization decision PR.

## 6. Paced real-wall mode (B10)

- Extract/mirror production tick pacing into a reusable `TickPacer` (absolute
  `next += 50 ms`, `sleep_until_abs`, late count, `rebase_ticks` behavior). Keep
  production behavior exact; tests cover `[55,46]`, `[40,20,15,60]`, `[10,60]`,
  `[99×40,60]`, `[100×40,99×40,60,40]` vectors already used by E1.2/#55.
- `bench_v2 --pace` (and profile `paced`): run full-send workload under real
  wall-clock pacing for a short bounded number of ticks (e.g., 100–200 default,
  multi-period opt-in), measuring:
  - real wall tick duration and real late/rebase counters;
  - measured deadline-window fanout/wire peaks over real 5 s elapsed windows;
  - modeled late/window from recorded work durations side by side, plus
    difference metrics.
- Use real RX epoll threads when feasible or document if inactive; add optional
  lightweight background load/RX smoke toggle in profile if it fits budget and
  tests (not required to fake official loadgen).
- Gate: real vs modeled late/window unit tests with synthetic schedules;
  production pacing behavior unchanged; paced quick profile ≤60–120 s; no
  default command silently sleeps for minutes.

## 7. File-size and PR-size discipline

- Every touched `.rs`/`.py`/`.sh`/`.toml` file ≤500 lines
  (`scripts/check_file_limits.sh`).
- Every leaf PR ≤500 changed code LOC (`scripts/check_pr_size.sh`); split
  files/issues if exceeded. Suggested modular split is intentional (main,
  cli, workload, sink, sender_bench, metrics, tests).
- Docs/lockfiles/byte-identical mirrors excluded as defined in v4 plan §2.5.
- Engine changes (B1/B3/B4 hooks) stay minimal and feature-gated; benchmark
  behavior without `--features bench` and without example use is unchanged.

## 8. Rollback

Each leaf is an independent docs or code PR with its own rollback note. B1/B3
refactors revert cleanly; B2/B4/B5/etc. are example/tooling-only and can be
reverted or skipped without affecting production server behavior. Historical
`bench_fanout`/`bench_tx` files and M0 evidence are never deleted by this plan.
