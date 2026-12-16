# 0033 — Bounded per-port TxBlock ring/pool module (E2.2, #35)

**Status:** decided — **kept** (module only, default unused/unwired; no
performance win claimed — gain is E2.4's to prove).
**Source:** leaf issue #35 (E2.2), epic #23; plan
`research/plans/06-v4-scale/02-tx-pipeline.md` §E2.2 + master §4.2
neutrality exception for preparatory leaves.
**Numbering note:** 0032 is expected to be used by the concurrent E2.1
leaf (#34, TX microbenchmarks on its own branch, not yet on
`origin/main`); this experiment is therefore **0033** everywhere (CSV
`exp`, raw dirs, this README). If #34 also lands on 0032 there is no
collision.

**Bottleneck:** kernel `sendmmsg`/GSO inline in fanout (plan §E2) needs a
decoupled TX pipeline, but v2 died near 12k from an *unbounded* `mpsc` +
global `RETURNED` pool. E2.2 provides the bounded, per-port,
cache-local queue/pool those later leaves will build on — without
changing any production behaviour yet.

## Hypothesis (pre-registered in issue #35 / plan §E2.2 before runs)

> A new std-only `udp::txqueue` module — fixed-capacity per-port pool of
> TxBlocks with explicit `try_push` backpressure, `try_pop`, `recycle`,
> and depth/high-water/backpressure stats — keeps total queued bytes and
> pool blocks bounded at every instant (no alloc-grow, no races under
> concurrent producers → single consumer), preserves FIFO/per-producer
> order, and is **CPU-neutral (≤2% overhead) when unwired**, because the
> inline TX path is untouched. No performance win is claimed.

## Independent variable

Candidate commit `a7a0fd2` adds exactly: `crates/server/src/udp/txqueue.rs`
(new, 492 lines incl. tests) + 3 lines in `udp/mod.rs`
(`#[allow(dead_code)] mod txqueue;` — the module is declared but never
called from production code). Baseline is `origin/main` `2363ca6`
(E1.5/M0 merged). No other code, flag, or default changes; zero new
dependencies (std only).

## Exact bounds (defaults; enforced in code, asserted in tests)

| Bound | Value | Derivation |
|---|---|---|
| `block_bytes` | 56,000 B | 40 segments × `DGRAM_MAX` 1400 — one `tx::MAX_SEGS` GSO slice |
| `max_queued_blocks`/port | 8 | plan window |
| **Queued bytes/port cap** | **448,000 B (437.5 KiB)** | 8 × 56,000; inside plan's 256–512 KiB/port |
| `max_blocks`/port (free+queued+checked-out) | 12 | plan window 8–12/port |
| Pool capacity/port | 672,000 B | 12 × 56,000 |
| All 16 default ports | ≤7,168,000 B queued (6.84 MiB); ≤10,752,000 B pool cap (10.25 MiB) | ×16 |
| Per-block segment cap | 40 | `segs = ceil(len/1400)`, must be ≥1 |

Ownership: a block is exclusively held by its acquiring producer, then
the queue, then the single popping consumer; it carries exactly one
client's datagrams and is never shared. Lifecycle
`acquire → fill/set_addr → try_push → try_pop → send → recycle`;
`recycle` clears payload/address/segments and restores buffer capacity
to ≤ `block_bytes`. Dropping a checked-out block permanently loses that
pool slot (bounded, documented in the module) — production callers must
recycle on every path. Concurrency: short per-port `Mutex` (no global
mutex, no lock across kernel TX work), MPMC `try_push` → single
consumer `try_pop`; FIFO = successful-push lock order, so a single
producer's blocks keep call order. `try_push` never blocks and never
grows: depth/byte-capacity rejection returns `PushError::Full(block)`
(payload intact for retry/recycle/drop-counting); oversized/empty/
address-less payloads return `TooLarge`/`Invalid` similarly.

## Held constant

Master plan §4: sequential reps, `taskset -c 0-3`, native release
(`RUSTFLAGS="-C target-cpu=native"`), seed 42, archipelago terrain
(`submissions/openwater-zeusse-neumbi/terrain.txt`), 4 workers,
`--mode pack`, warmup 40. Governor **`powersave`** on every invocation
(per CSV row). Baseline binary built from `2363ca6` before any code
change and saved; candidate binary built from `a7a0fd2`.
**Both binaries are byte-identical: SHA-256
`80d612b2…cb0` (`cmp` clean)** — the unwired module is dead-code
eliminated from `bench_fanout`, so at runtime the candidate executes
exactly the baseline instructions. This is the primary neutrality
proof; the A/B runs below corroborate it under host noise.

## Acceptance criteria (pre-registered, neutrality exception §4.2)

1. Unit tests green: FIFO order, bounds/overflow/backpressure,
   recycling/reuse (no stale data, capacity restored), memory cap never
   exceeded, stats accuracy, concurrent producers → single consumer
   smoke test, empty/edge cases.
2. Unwired overhead ≤2% on `total_tick_ms_p50`/p99 (tied to the
   byte-identical binary above; A/B medians recorded with CVs).
3. Reject if unbounded, racy, or if any production path changes.
4. `cargo test --release`, clippy on the new module,
   `check_file_limits.sh`, `check_pr_size.sh` ≤500 code LOC.
5. Oracle / `tide-bot --mode check`: **N/A, justified** — no production
   wiring and the shipped bench binary is byte-identical to baseline,
   so there is no behavioural surface to re-check (same waiver shape as
   exp 0028 tooling; fair-play audit: no code path, protocol, or bot
   special-casing touched).

## Commands

```bash
# Baseline binary (at 2363ca6, before code changes), then candidate (a7a0fd2):
RUSTFLAGS="-C target-cpu=native" cargo build --release -p tide-server --example bench_fanout
cp target/release/examples/bench_fanout /tmp/opencode/e22/base/bench_fanout   # then, post-change:
cp target/release/examples/bench_fanout /tmp/opencode/e22/cand/bench_fanout
cmp /tmp/opencode/e22/base/bench_fanout /tmp/opencode/e22/cand/bench_fanout   # identical
sha256sum /tmp/opencode/e22/base/bench_fanout /tmp/opencode/e22/cand/bench_fanout

cargo test --release
cargo clippy --release -p tide-server --all-targets   # no txqueue warnings
bash scripts/check_file_limits.sh; bash scripts/check_pr_size.sh

# A/B (interleaved A B B A A B per set; taskset -c 0-3; powersave):
taskset -c 0-3 <base|cand>/bench_fanout --players 20000 --workers 4 \
  --terrain submissions/openwater-zeusse-neumbi/terrain.txt --seed 42 \
  --ticks 200 --warmup 40 --scenario converge --mode pack --json
```

Raw runs (gitignored): `research/runs-cpu/0033/` (18 JSON+log pairs).
Durable rows: `research/cpu_results.csv` exp `0033` — 18 rows (3 sets ×
base/cand × 3 reps), header unchanged, `git_sha` per side
(`2363ca6`/`a7a0fd2`), labels `e22-*` / `e22w-*` / `e22q-*`
(-20000-converge). All sets retained; none discarded.

## Results

### Unit tests (`cargo test --release`: 74 pass = 68 baseline + 6 new)

New `udp::txqueue::tests` (all pass, no new clippy warnings):

- `fifo_order_and_stats` — FIFO pop order, addr/segs, depth/bytes/
  high-water/enqueued/dequeued accuracy, empty-pop `None`.
- `full_is_backpressure_and_recovers_block` — queue-full `try_push`
  returns `Full` with payload intact and queued bytes unchanged at the
  cap; after one pop the same block pushes successfully.
- `oversized_and_invalid_are_rejected` — >block_bytes → `TooLarge`;
  empty payload and missing addr → `Invalid`; counters exact.
- `pool_never_exceeds_total_blocks_and_recycle_resets` — 5th `acquire`
  on a 4-block pool returns `None` (`pool_exhausted=1`); a buffer grown
  past the cap is cleared and its capacity restored to ≤ cap on recycle.
- `default_bounds_match_plan_window` — 56,000 B/block, 448,000 B/port
  queued (256–512 KiB window), 12 blocks/port, 16-port totals above.
- `concurrent_producers_single_consumer_preserve_per_producer_order` —
  4 producer threads × 25 blocks through one `Arc<TxQueue>` (8-block
  pool, 4-deep queue) to a single consumer: per-producer sequences
  strictly increasing, enqueued/dequeued/recycled = 100 each, queued
  bytes ≤ cap asserted on every pop, high-water ≤ cap.

### CPU neutrality — binary identity (primary proof)

`bench_fanout` built from baseline `2363ca6` and from candidate
`a7a0fd2` are **byte-identical** (SHA-256
`80d612b2f0e43b173758ec47de18350ce6861130547ec0a9f3a3fcfdc9022cb0`,
`cmp` clean): the dead module contributes zero instructions, so runtime
overhead when unwired is 0% by construction — inside the ≤2% gate with
no reliance on noisy timings.

### CPU A/B runs (corroboration; host-shared, disclosed)

20k converge ×200 ticks, warmup 40, powersave, three interleaved
A/B/B/A/A/B sets (3 reps/side/set, 18 CSV rows). Deterministic fields
identical in every rep (`avg_bytes_per_player_s` 74,281.49, RSS ≈466 MiB
both sides). `total_tick_ms_p50` medians (candidate vs base):

| Set | Base median (CV) | Cand median (CV) | Median Δ | Pair Δs by rep order |
|---|---|---|---|---|
| `e22` (no pilot) | 25.089 ms (18.28% ✗) | 26.624 ms (2.54%) | +6.12% | +47.3 / +3.3 / +6.7% |
| `e22w` (warmup pilot) | 34.487 ms (11.44% ✗) | 34.579 ms (16.30% ✗) | +0.27% | −0.6 / −8.8 / +0.7% |
| `e22q` (waited for quiet) | 34.702 ms (2.47% ✓) | 34.628 ms (15.85% ✗) | **−0.21%** | −1.8 / −0.2 / −23.4% |

**CV/governor note (why the sets are not CV-clean):** all runs are
`powersave` (gate <5% would apply on a quiet host), but the concurrent
E2.1 sub-agent (#34) was running `bench_tx` at 100% CPU on this host
during sets 1–2 (observed PID 672832; `pgrep` before set 3 found it
again mid-set, PID 674113 `--profile peak`, ending during candidate
rep3 — hence that rep's 26.14 ms drop). The protocol's wait-and-recheck
was followed (70 s quiet wait before set 3; pre-run `pgrep` checks),
but #34's bench/build cycle recurred. Set 1 rep1 base (18.08 ms) is the
known first-run boost (cf. exp 0031, hence pilots in sets 2–3). Because
the two binaries are byte-identical, the observed spread is necessarily
host noise, not a code effect; sets 2–3 medians agree within ±0.3% and
no pair sign is consistent across sets. These rows are retained as
sensitivity evidence, exactly as exp 0031 retained its invalid
attempts; the ≤2% neutrality verdict rests on the identical-binary
proof, not on cherry-picking any single set.

### Memory bound

Enforced by construction + asserted in tests: queued bytes ≤
`max_queued_blocks × block_bytes` at every lock release (debug_assert +
test assertions on every pop under concurrency), total live blocks ≤
`max_blocks` in all states (free/queued/checked-out), recycled capacity
≤ `block_bytes`. Defaults: ≤448,000 B queued and ≤672,000 B pool
capacity per port; ≤7.17 MB / ≤10.75 MB across 16 ports. No operation
allocates beyond one block buffer on first `acquire` within the pool.

## Bottleneck addressed / mechanism

None at runtime (module unwired, binary identical). E2.2 removes the
*design* blocker for E2.3/E2.4: fanout will pack into pooled per-port
blocks and hand them to sender threads through this bounded queue
instead of inline `sendmmsg` — with v2's failure mode (unbounded queue,
global pool) excluded by the caps above. Any speed-up claim belongs to
E2.4's gate (peak fanout/late ≤0.85×M0), not here.

## Verdict

**kept** — bounds/order/recycling/concurrency tests green (6 new, 74
total release tests pass); no new clippy warnings; PR size 495 ≤500
code LOC; file ≤500 lines; unwired overhead 0% by byte-identical binary
(≤2% gate), with 18 retained A/B CSV rows showing no consistent
regression direction under documented cross-agent host contention
(CVs disclosed, not hidden). Production behaviour, wire format, and
defaults unchanged; module is declared but never called.

**Rollback:** revert this PR (deletes `txqueue.rs` and its `mod`
declaration; inline TX is untouched either way, so rollback is
behaviour-neutral). If a future wiring leaf (E2.3/E2.4) fails its gate,
the module is removed the same way.
