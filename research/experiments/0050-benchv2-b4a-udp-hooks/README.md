# 0050 — Bench v2 B4a: production bench-feature loopback/session/TX hooks

**Status:** decided (kept; exact support code, no production behavior change)
**Source:** own idea — issue #94 (split from #83), `research/plans/07-bench-v2/`
**Bottleneck:** B4/bench fidelity support (real loopback/session/TX instrumentation)

## Hypothesis

The full-send benchmark's production-side support can live in one bench-only
leaf: install loopback port sockets into the production `SOCKETS` table without
RX threads, record the actual `SO_SNDBUF`/`SO_RCVBUF`, construct production
`Session`s, and expose bench-gated TX staging/phase counters. The default build
is unchanged (all hooks compile out without `--features bench`) and the
deterministic session/reliable/ack fixture exercises the real lock, RESEND
window, ack and loopback send path with no false slow-kick.

## Pre-registered gate (issue #94, before runs)

1. `cargo test --release` and `cargo test --release --features bench` green;
   oracle 0 violations.
2. Fixture: reliable frame queued under the lock, suppressed within
   `RESEND_TICKS`, resent at exactly 5 ticks, acked, not repacked afterwards,
   no slow-kick/deadlock, `flush_workers` delivers real loopback datagrams,
   `tx_drops == 0`.
3. Actual `(SO_SNDBUF, SO_RCVBUF)` recorded by `getsockopt`; any kernel/sysctl
   clamp disclosed.
4. `tide-bot --mode check` CONFORMANT both terrains; fair-play audit N/A (no
   rule/gameplay/submission change; hooks are bench-gated).
5. Clippy no new warning in touched files; every file ≤500 lines;
   ≤500 changed code LOC for this leaf.

## Commands

```bash
cargo test --release --features bench -p tide-server --lib bench_support -- --nocapture
cargo test --release --features bench
cargo test --release
cargo clippy --release --features bench --all-targets
flock /tmp/opencode/mmo-cpu-bench.lock -c \
  './research/bench/run.sh --preset check --terrain data/tidepool_terrain.txt'
flock /tmp/opencode/mmo-cpu-bench.lock -c \
  './research/bench/run.sh --preset check --terrain submissions/openwater-zeusse-neumbi/terrain.txt'
```

## Implementation

- `crates/server/src/udp/bench_support.rs` (new, `--features bench`): loopback
  socket installation without RX threads, `getsockopt` buffer introspection,
  `new_session`/`ack_all`/`out_len`, and the reliable/ack fixture.
- `crates/server/src/udp/tx.rs`: bench-only counters (calls, messages,
  segments, attempted/sent bytes, dropped, hard errors, send ns) and
  session/pack/queue phase timers.
- `crates/server/src/udp/session.rs`: `SOCKETS` visibility `pub(super)` only.
- `crates/server/src/udp/mod.rs`: bench module + counter re-exports.

No default-build behavior change: `udp::start` keeps the original best-effort
`setsockopt` (errors ignored), while bench-only helpers return `io::Result`.
No bench_v2 mode files in this leaf.

## Results

- Fixture green: `send_tick_lock_resend_ack_branch` (35 lib tests with
  `--features bench`, 33 without; oracle test included and 0 violations).
- Socket buffers: requested 32 MiB, actual `(SO_SNDBUF, SO_RCVBUF) =
  (425,984, 425,984)` B for the port socket and the sink. The local sysctl
  clamps far below 32 MiB; recorded, not assumed.
- Conformance, Tidepool: CONFORMANT (`research/runs/0050/20261217-141124-conform-tidepool`).
- Conformance, Openwater: CONFORMANT, 0 violations
  (`research/runs/0050/20261217-141400-conform-openwater`).
- Clippy: no new warning in touched files (pre-existing `session.rs` hints
  unchanged).
- `check_file_limits.sh`: OK.

## Verdict

**Kept.** Bench-only support code extracted cleanly; default build and
production behavior unchanged. Rollback: revert the leaf PR (hooks are
feature-gated). No `research/cpu_results.csv` row (tooling/support leaf, no
CPU bench cells).

## Review corrections (round 1)

The original fixture popped the reliable queue directly. The ack pruning and
buffer recycling now live in `SessState::prune_acked`, shared by
`IoThread::on_datagram` and the synthetic `ack_all` (ideal client ACK: no wire
ACK is parsed). A second test drives the real `on_datagram` path: `seq < ack`
is pruned, a `Body::Own` buffer is recycled into `spare_rel` (cap 8), and an
in-order reliable frame advances `recv_next`. The loopback fixture additionally
asserts pooled-buffer reuse (`spare_rel` 1 then 0), the exact loopback datagram
count against staged segments (not just `got > 0`), and the `RESEND_TICKS`
boundary via the constant (`RESEND_TICKS - 1` suppressed, `RESEND_TICKS` resent)
instead of a hardcoded 5.

The bench socket helpers now reuse the production
`session::set_buffers`/`SOCK_BUF` instead of duplicating them, so the Linux
`IP_MTU_DISCOVER` don't-fragment option is applied identically and the two
paths cannot drift. Bench `getsockopt`/`setsockopt` failures are returned as
`std::io::Result`; `udp::start` keeps its original best-effort behavior
(errors ignored) so startup is unchanged. The dead non-unix `set_opt` shim is
gone. Recorded buffers are unchanged by the local sysctl clamp:
`(SO_SNDBUF, SO_RCVBUF) = (425,984, 425,984)` B for the port socket and the
sink.

Re-verified locally (host CPU-bench lock held): `cargo test --release` (33
server lib tests), `cargo test --release --features bench` (35 server lib
tests), `cargo clippy --release --features bench --all-targets` (no new warning
in touched files), `check_file_limits.sh` OK, `check_pr_size.sh` within budget.
Note: `--features bench` tests are local-only unless CI adds a feature step;
`fork-ci.yml` runs `cargo test --release` only.
