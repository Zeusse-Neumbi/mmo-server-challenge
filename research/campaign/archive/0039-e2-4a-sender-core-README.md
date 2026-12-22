# 0039 — Production sender threads, batching and TxBlock recycling (E2.4a, #74)

**Status:** decided — **kept** (technical correctness/neutrality; no CPU win
claimed, no default change).
**Source:** leaf issue #74 (E2.4a), epic #23; plan
`research/plans/06-v4-scale/02-tx-pipeline.md` §E2.4; split from #37.
**Bottleneck:** B3 kernel-send CPU on the fan-out critical path (plan §E2).

## Hypothesis (pre-registered before running)

> Dedicated sender threads that own disjoint port sockets, drain bounded
> per-port `TxBlock` queues with `sendmmsg` batches and recycle every block can
> run sender mode functionally with per-port FIFO order, per-client order,
> unchanged reliable `sent_tick`/resend/ack and `MAX_BACKLOG` slow-kick
> behaviour, bounded backpressure, and a coalesced wake that is lost-wake-safe
> and idle-cheap. Because `inline` remains the default and no mode flip is made,
> this leaf is **correctness/neutrality**: no `total_tick_ms` improvement is
> claimed (E2.4b owns the primary CPU gate and default promotion).

## Independent variable

One variable: sender-mode execution, inline default vs `--tx-mode sender` with
real sender threads. Same binary, scenario, terrain and seeds; only the mode
differs. The production inline path is unchanged.

## Architecture

- New `crates/server/src/udp/tx/sender.rs` (a child of `tx`, so it reuses
  `Out`/`SendScratch`/`send_batch`; no duplicated packer or staging).
- `TIDE_SENDERS` / `--senders` (CLI wins when > 0) select 2–8 sender threads
  (`min(ports)`; default `cores/2` = 2 on this 4-core host). `TIDE_TX_BATCH`
  clamps the batch to 64–128 (default 64). `TIDE_TXQ_DEPTH` clamps queued blocks
  per port to 4–64 (default 32, pool = depth + 8).
- Port ownership is `port % senders`; each sender holds its own
  `UdpSocket::try_clone`. Originals in `session::SOCKETS` and RX `mio` clones are
  never moved or closed. A port without a socket (bench/tests) recycles.
- Round-robin over owned ports, at most one batch per port per pass, so a busy
  port cannot starve the others. Per-port FIFO is the queue's FIFO.
- Wake: generation counter under a mutex + condvar broadcast, called once per
  tick at fan-out end. The sender re-checks the generation after draining and
  only then waits; the predicate is evaluated under the same mutex, so a notify
  between drain and wait is not lost. Shutdown wakes, drains every owned port,
  then joins. No per-block wake and no busy spin.
- Every popped block is recycled on every path (sent, dropped, no socket).
- `WouldBlock`: the unsent tail of that batch is dropped and counted (blocks
  recycled, never requeued) so a blocked socket cannot pin the pool or reorder
  later blocks; reliable frames stay in the session resend queue and retry
  after `RESEND_TICKS`, exactly like an inline kernel drop. `MAX_BACKLOG`
  slow-kick is unchanged in `tx::send_tick`.

## Bounds (default, never alloc-grow)

| Bound | Value |
|---|---|
| Queued blocks/port | 32 (`TIDE_TXQ_DEPTH`, 4–64) |
| Total blocks/port | 40 (queued + 8 in flight) |
| Block bytes | 56,000 B (40 × 1400, one GSO slice) |
| Queued bytes/port cap | 1,792,000 B at default |
| 16 ports | <= 28.7 MiB queued, <= 35.8 MiB pool |

## Held constant

`cargo test --release` on the full workspace; conformance on port 7100,
`HOTSPOT_SEED=42`, bot seed 42, UDP, 200 bots, 120 s, 4 bot threads, terrain
`data/tidepool_terrain.txt` or `submissions/openwater-zeusse-neumbi/terrain.txt`.
No CPU benchmark was run (see neutrality waiver below).

## Commands (pre-registered)

```bash
cargo test --release
bash scripts/check_file_limits.sh
bash scripts/check_pr_size.sh origin/feat/e2-3-enqueue HEAD
# Conformance, sender mode:
HOTSPOT_SEED=42 ./target/release/tide-server --port 7100 --terrain <map> --tx-mode sender &
./target/release/tide-bot --port 7100 --seed 42 --transport udp --terrain <map> \
  --mode check --count 200 --secs 120
# Conformance, inline default (neutrality):
HOTSPOT_SEED=42 ./target/release/tide-server --port 7100 --terrain data/tidepool_terrain.txt &
./target/release/tide-bot --port 7100 --seed 42 --transport udp \
  --terrain data/tidepool_terrain.txt --mode check --count 200 --secs 120
```

## Acceptance criteria (pre-registered)

1. Ordering/resend/bounds tests green: per-port FIFO across ticks, per-client
   order, byte-identical loopback delivery, `sent_tick` stamp/defer/re-stamp/ack,
   `MAX_BACKLOG` kick precheck, backpressure-full recovers, recycling no-leak
   (`checked_out 0`, `recycled == dequeued`), source port per port, wake
   liveness/idle/final drain.
2. `cargo test --release` green, oracle 0 violations, no new clippy warnings in
   touched files, every file <= 500 lines, PR <= 500 changed code LOC.
3. `tide-bot --mode check`: 25/25 tidepool and all applicable checks on
   openwater, in sender mode; inline default still CONFORMANT.
4. Fair play: ordinary UDP sockets (`try_clone`, no kernel bypass), no bot
   special-casing.
5. Default stays inline; any failure -> revert and keep inline.

## Results

- `cargo test --release`: **86 tests pass, 0 failed** (common 28, bot 2,
  bridge 2, server lib 41 incl. `game::oracle_tests::zero_set_visibility_oracle`
  => oracle 0 violations, bench_fanout 10, bench_tx 3). New sender tests:
  config clamps; per-port FIFO + byte identity + no-leak accounting;
  backpressure-full recovery; coalesced wake/idle/no-lost-wake/final drain;
  source port per owned socket. Existing `tx` tests keep IPv4/IPv6 staging,
  resend/ack and backlog-kick coverage.
- Clippy: no new warnings in touched files (repo-wide pre-existing warnings in
  `tide`/`tide-server` are unchanged and were not introduced here).
- `check_file_limits.sh`: **OK** (largest touched: `session.rs` 498,
  `tx/sender.rs` 446, `tx.rs` 497, `txmode.rs` 276).
- `check_pr_size.sh origin/feat/e2-3-enqueue HEAD`: **500 code LOC (limit 500),
  PASS**.
- Conformance (sender mode, final tree):
  - tidepool: **25/25 PASS**, CONFORMANT; server log `slow-kicks 0
    udp-tx-drops 0`.
  - openwater/archipelago: **24/24 applicable PASS** (no locked layers on this
    map), CONFORMANT; `slow-kicks 0 udp-tx-drops 0`.
- Conformance (inline default, final tree): tidepool **25/25 PASS**,
  CONFORMANT; `slow-kicks 0 udp-tx-drops 0`.
- Raw logs are outside the repo at `/tmp/opencode/e24a/` (ephemeral).

## CPU bench / CSV: N/A with waiver

No `bench_fanout`/`bench_tx` A/B was run and `research/cpu_results.csv` gets no
row. There is no default-path change to measure: `inline` is still the default
and its send path is untouched; sender mode in the bench still uses the E2.3
local-drain stub until E2.4b. A performance claim here would be a sender-mode
stub artifact, which the plan explicitly forbids. The declared neutrality
evidence is: unchanged inline path, identical default, full test suite, and
CONFORMANT checks in both modes. E2.4b pre-registers the ABBA CPU gate.

## Verdict

**kept** as the E2.4a core, with `inline` still the default. No GitHub PR is
opened from this branch yet: it is based on the unmerged #71 (`feat/e2-3-enqueue`)
branch and will be rebased/opened once #71 merges (E2.4b is then gated on this
leaf).

## Rollback

Inline is the default and sender mode is opt-in (`--tx-mode sender`); revert the
commit/branch to restore the previous tree. `TIDE_SENDERS=0`-style disabling is
not needed because sender threads start only in sender mode. No data migration.
