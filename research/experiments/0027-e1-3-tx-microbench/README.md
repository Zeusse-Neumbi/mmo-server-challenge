# 0027 — E1.3 TX/send microbenchmark (`bench_tx`, production Packer + sendmmsg/GSO)

**Status:** kept (shipped name **`bench_tx`** for all later E2 gates)
**Source:** own, leaf issue #31 (Epic 1, `research/plans/06-v4-scale/01-benchmark-fidelity.md` E1.3)
**Bottleneck:** bench fidelity — `bench_fanout --mode pack` excludes kernel send cost, and its
`--mode send-null` sends per-chunk `send_to`, so neither measures production `sendmmsg`/GSO.

## Hypothesis (pre-registered from issue #31 before running)

A microbenchmark that packs with the production `Packer` and sends through the production
`sendmmsg` + UDP_SEGMENT GSO staging to a local loopback discard sink will (a) reproduce
byte-identical buffers/segments/messages vs the production Packer, (b) run 20k in <30 s with
CV <5% on `tick_ms_p50` across ≥3 reps on this powersave host, and (c) give a stable baseline
split of pack vs kernel-send cost at 19k/20k/22k that E2 can gate against.

## Independent variable

New example `crates/server/examples/bench_tx/main.rs` (314 lines). The only production change
is a behavior-neutral exposure of the existing send path so the bench reuses it instead of
copying it: `udp::send_packed_batch` wraps the shared `send_batch` (same staging `flush_one`
uses; `send_batch` now also returns its `sendmmsg` call count, ignored by `flush_one`).
No packer or send logic is duplicated in the bench.

## Held constant

Seed 42 (hotspot/bot convention), `--batch 32` (production `flush_batch` default) unless
sweeping, 100 measured ticks + 10 warmup, native release build
(`RUSTFLAGS="-C target-cpu=native"`), single sender thread pinned to core 0
(`taskset -c 0`), governor `powersave`, host 11th-gen i7-1165G7 (4 vCPU laptop).
Runs were guarded against host contention (see Caveats): a rep was discarded and retried
if another agent's `bench_fanout` started during it.

## Traffic distribution (deterministic, converge-anchored)

Per `(seed, viewer, tick)` hash: STATE record count from a fixed mixture —
10% sparse 20–140, 65% typical 140–360, 20% dense 360–600, 5% hotspot 600–1100 —
scaled by `--profile` (steady ×0.85, mix ×1.0, peak ×1.2), plus one reliable
frame for ~1/8 of viewer-ticks. Mean ≈271 records/viewer-tick (steady),
≈3.08 GSO segments/message. Steady profile measures 86,280 B/player/s
(simulated 20 Hz), between the official v3 steady (~72k hold-step /
~58k settled-window) and converge peak (~106k) anchors; `peak` measures
116,478 B/player/s. Sink: one bound loopback UDP socket with minimal
receive buffer, never read (discard sink; no root/raw sockets).

## Commands

```bash
RUSTFLAGS="-C target-cpu=native" cargo build --release -p tide-server --example bench_tx
taskset -c 0 ./target/release/examples/bench_tx --players 20000 --ticks 100 --warmup 10 \
  --batch 32 --seed 42 --profile steady --json   # reps x3 at 19000/20000/22000; peak x3 at 20000
# batch sweep at 20000 steady: --batch 1|8|128 (32 = matrix reps)
cargo test --release   # incl. udp::tx::tests::send_packed_batch_delivers_packer_buffer_byte_identical
```

## Acceptance criteria (from issue #31, written before the runs)

1. CV <5% (powersave) on tick p50 across ≥3 reps; 20k run <30 s.
2. Buffers/segments/messages equal production Packer behavior (tests + self-check).
3. `cargo test --release`, clippy on touched code, `scripts/check_file_limits.sh` green.
4. Baseline rows in `research/cpu_results.csv` + this README; raw JSON in
   `research/runs/0027-e1-3-tx/` (gitignored).

## Results (medians of 3 reps; all reps 0 dropped segments, identical bytes/segments per cell)

| Cell | tick p50/p95 ms | pack p50 ms | send/tick p50 ms | send/batch p50/p95 ms | syscalls/tick | wall (100t+10w) | RSS MiB | CV tick p50 |
|---|---|---|---|---|---|---|---|---|
| steady 19k | 74.0 / 79.7 | 11.7 | 62.1 | 0.105 / 0.116 | 594 | 8.4 s | 509 | 0.94% |
| steady 20k | 71.4 / 72.7 | 12.2 | 59.0 | 0.093 / 0.108 | 625 | 7.9 s | 536 | 1.15% |
| steady 22k | 85.2 / 90.4 | 13.5 | 71.6 | 0.104 / 0.115 | 688 | 9.6 s | 589 | 0.76% |
| peak 20k | 89.0 / 93.1 | 16.1 | 72.8 | 0.116 / 0.127 | 625 | 10.0 s | 766 | 0.43% |

Batch sweep, 20k steady, single reps (indicative): batchSize 1 → send/tick p50 71.7 ms
(2,000,000 syscalls); 8 → 65.5 ms (250,000); **32 → 58.1 ms (62,500)**; 128 → 65.2 ms
(15,700). Per-datagram kernel work dominates over syscall count on loopback; batching
past 8 buys little locally, consistent with exp 0009's local batch-8 optimum. Production
default 32 is near the local floor.

Correctness: `send_packed_batch_delivers_packer_buffer_byte_identical` packs with the
production Packer, sends over real loopback via the production wrapper, and asserts the
received GSO segments are byte-identical (and buffers restored in place). The bench also
self-checks deterministic packing (same viewer/tick packed twice) before warmup.
`tide-bot --mode check` CONFORMANT 25/25 on both tidepool and archipelago terrains
(local, 200 bots). `cargo test --release` all suites pass; clippy clean on touched files
(pre-existing warnings elsewhere untouched); file-limits OK.

## Caveats

- **Single-threaded sender.** Production fans out across 4 workers × 16 sockets inline;
  use per-batch/per-message costs (above) for E2 modeling, not this tick total as a
  production tick forecast.
- **Loopback bound sink** includes a local RX enqueue/drop check that NIC TX does not pay;
  treat absolute send ms as a local A/B upper bound, deltas as the signal.
- **Host contention:** concurrent agents ran `bench_fanout` converge reps on this 4-core
  host during the session. Unguarded attempts showed CV up to ~33% and were discarded;
  recorded reps are guarded (no `bench_fanout` active at start or end of the rep).

## Verdict

**kept** — all four acceptance criteria met (CV ≤1.15%, 20k wall 7.9 s <30 s, byte-identical
Packer delivery, tests/conformance green). Kernel send is ~83% of single-thread pack+send
at 20k steady (59.0 of 71.4 ms), the cost `bench_fanout --mode pack` excludes; E2 gates
should use `bench_tx` (per-batch p50/p95 at batch 32, steady+peak profiles) alongside
`bench_fanout`.
**Rollback:** revert this PR — removes `bench_tx` and the unused-by-production
`send_packed_batch` wrapper/call-count; no behavior change to revert behind a flag.
Next: E1.5 golden M0 records this baseline; E1.1 `converge` can later replace the
profile-scaled record counts with true converge packet distributions.
