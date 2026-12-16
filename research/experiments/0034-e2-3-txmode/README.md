# 0034 — Sender-mode fanout enqueue with local drain (E2.3, #36)

**Status:** decided — **kept** (neutrality exception; no win claimed, E2.4
claims the send-path gain).
**Source:** leaf issue #36 (E2.3), epic #23; plan
`research/plans/06-v4-scale/02-tx-pipeline.md` §E2.3 + master §4.2
neutrality exception for preparatory leaves.
**Bottleneck:** B3 kernel-send CPU and the per-tick `rayon::broadcast(flush_workers)`
barrier on the fan-out critical path (plan §E2).

## Hypothesis (pre-registered before running)

> In sender mode, fan-out workers pack each client tick into a pooled
> per-port `TxBlock` and enqueue it on the E2.2 bounded queue instead of
> doing `sendmmsg`/GSO inline; the game thread drains the queues locally
> (stub until E2.4 sender threads) and no `rayon::broadcast(flush_workers)`
> barrier runs. At 20,000 players on the converge scenario this handoff
> adds **<= 2%** to `total_tick_ms_p50` and `total_tick_ms_p99` versus
> inline on the same binary, with **exactly identical wire bytes /
> datagrams / neighbours**, zero unbounded growth, and unchanged
> per-client ordering plus reliable resend bookkeeping. No performance win
> is claimed in this leaf (primary win belongs to E2.4).

## Independent variable

One variable: TX handoff mode, `bench_fanout --tx-mode inline` (A, default
and unchanged) vs `--tx-mode sender` (B). Same binary, same flags, same
terrain/seed/scenario; only the flag differs. Production plumbing:
`--tx-mode inline|sender` in `main.rs` (default inline); sender mode packs
into `udp::txqueue` blocks and enqueues, the game thread drains locally,
and `game/fanout.rs` skips the `flush_workers` broadcast barrier. Inline
never touches the queues.

## Bounds (sender queues; explicit, never alloc-grow)

| Bound | Value |
|---|---|
| Queued blocks/port | 32 |
| Total blocks/port (free + queued + checked out) | 40 |
| Block bytes | 56,000 B (40 x 1400, one GSO slice) |
| Queued bytes/port cap | 1,792,000 B (32 x 56,000) |
| 16 ports | <= 28.7 MiB queued, <= 35.8 MiB pool cap |

A full queue rejects with an explicit counter (`backpressure_blocks`) and
the block is recycled; the integration counts dropped blocks/bytes
(`dropped_blocks`, `dropped_bytes`) and never blocks or grows. Reliable
frames stay in the session resend queue until acked, so a dropped block is
retried after `RESEND_TICKS` exactly like a kernel send drop inline.

## Held constant

Master plan §4: sequential runs, `taskset -c 0-3`, native release
(`RUSTFLAGS="-C target-cpu=native"`), seed 42, 4 workers,
`--scenario converge --mode pack --players 20000 --ticks 700 --warmup 40`,
terrain `submissions/openwater-zeusse-neumbi/terrain.txt`, governor
recorded per run (`powersave` on this host), no other CPU bench running
(checked with `pgrep` before the sets).

## Commands (pre-registered)

```bash
RUSTFLAGS="-C target-cpu=native" cargo build --release -p tide-server --example bench_fanout
# A/B: 3 ABBA blocks = 6 matched pairs, same binary, only --tx-mode differs
bash research/bench/cpu_ab.sh --pairs 3 --out-dir research/runs-cpu/0034-txmode-ab \
  --baseline-cmd 'taskset -c 0-3 ./target/release/examples/bench_fanout --players 20000 --workers 4 --terrain submissions/openwater-zeusse-neumbi/terrain.txt --seed 42 --ticks 700 --warmup 40 --scenario converge --mode pack --tx-mode inline --json > "$CPU_AB_OUT"' \
  --candidate-cmd 'taskset -c 0-3 ./target/release/examples/bench_fanout --players 20000 --workers 4 --terrain submissions/openwater-zeusse-neumbi/terrain.txt --seed 42 --ticks 700 --warmup 40 --scenario converge --mode pack --tx-mode sender --json > "$CPU_AB_OUT"' \
  --primary total_tick_ms_p50 --direction lower --min-improvement-pct -2 \
  --guard-metric total_tick_ms_p99 --guard-max-regression-pct 2 \
  --cv-metric total_tick_ms_p50 --governor powersave \
  --drift-metrics avg_bytes_per_player_s,peak_bytes_per_player_s,avg_dgrams_per_player_s,peak_dgrams_per_player_s,avg_neighbors --drift-pct 0
# p99 primary over the same saved JSONs (file mode):
bash research/bench/cpu_ab.sh --baseline <A JSONs> --candidate <B JSONs> \
  --primary total_tick_ms_p99 --direction lower --min-improvement-pct -2 \
  --guard-metric total_tick_ms_p50 --guard-max-regression-pct 2 --governor powersave
# CSV rows: 3 reps per side through cpu_bench.sh (labels e2-3-inline / e2-3-sender)
bash research/bench/cpu_bench.sh --exp 0034 --label e2-3-inline --tx-mode inline \
  --players 20000 --workers 4 --scenario converge --ticks 700 --warmup 40 --reps 3 \
  --terrain submissions/openwater-zeusse-neumbi/terrain.txt --seed 42
bash research/bench/cpu_bench.sh --exp 0034 --label e2-3-sender --tx-mode sender \
  --players 20000 --workers 4 --scenario converge --ticks 700 --warmup 40 --reps 3 \
  --terrain submissions/openwater-zeusse-neumbi/terrain.txt --seed 42
# Correctness:
RUSTFLAGS="-C target-cpu=native" cargo test --release
bash scripts/check_file_limits.sh
bash scripts/check_pr_size.sh origin/main HEAD
# Conformance (inline default, both terrains): tide-server + tide-bot --mode check
```

## Acceptance criteria (pre-registered, neutrality exception §4.2)

1. Sender-mode handoff overhead vs inline on `total_tick_ms_p50` **and**
   `total_tick_ms_p99` medians **<= 2%** (no improvement required), CV on
   `total_tick_ms_p50` < 5% per side (powersave) or the set is re-run and
   every attempt disclosed. The `cpu_verdict` runner's sign requirement is
   a win-hunting gate; for this neutrality leaf the declared gate is the
   median non-regression, with the runner verdict reported as-is.
2. Wire invariants exact: `avg/peak_bytes_per_player_s`,
   `avg/peak_dgrams_per_player_s`, `avg_neighbors` identical (drift-pct 0).
3. Ordering/resend/bounds tests green: FIFO per client/port across ticks,
   reliable `sent_tick` stamp/defer/resend and ack removal,
   `MAX_BACKLOG` slow-kick precheck, queue-full explicit backpressure
   with block recycling, packed-bytes identity sender vs inline via local
   drain, default inline unchanged.
4. `cargo test --release`, clippy on touched code, file limits (<= 500
   lines/file) and PR size (<= 500 changed code LOC) green.
5. Server-affecting: oracle 0 violations (in `cargo test --release`) +
   `tide-bot --mode check` all applicable checks PASS on both terrains +
   fair-play audit (ordinary UDP sockets only; no bot special-casing).
6. PASS -> keep the implementation with inline default; FAIL -> record an
   evidence-only rejection, keep inline, close #36 as rejected.

## Results

### Pilot (disclosed; pre-fix binary, invalid for the gate)

A first 3-block ABBA set was run before the buffer-ownership fix below, on
the pre-fix binary (`research/runs-cpu/0034-txmode-ab/20261216-112821-864515`):
`total_tick_ms_p50` 37.350 -> 41.667 ms (**+11.56%**), `total_tick_ms_p99`
77.347 -> 90.440 ms (+16.93%), CV 4.18% / 9.68% (CV gate FAIL, so the
runner verdict was INCONCLUSIVE), wire/datagram/neighbor metrics exactly
equal (drift 0). It was not a host-noise artifact: RSS 639 -> 1628 MiB,
minor faults x2.7 and sys CPU x2.3 exposed a real bug -- the block/packer
buffer swap handed a 56 KB pooled block buffer back to every one of the
20,000 per-viewer pack buffers, pinning ~1.1 GB. Fixed by keeping one
reusable pack spare per worker (bench) and capping the production spare
pool at 32; the fixed binary's single runs show RSS 59 MiB sender vs
640 MiB inline and 0 drops. The official set below is the gate evidence.

### Official set (gate evidence, run under the host-wide bench flock)

Run dir `research/runs-cpu/0034-txmode-ab/20261216-114316-882326`
(12 runs, ABBA x3 blocks = 6 matched pairs; same binary, only
`--tx-mode` differs; governor `powersave` recorded per row; no other
`bench_fanout`/`bench_tx` process before the set; `flock
/tmp/opencode/mmo-cpu-bench.lock` held for the whole set).
Verdict JSONs: `research/runs/0034-e2-3-txmode/verdict-p50.json` (exec
mode, printed above) and `verdict-p99.json` (file mode over the same 12
JSONs).

| metric | inline (A) median | sender (B) median | Delta |
|---|---|---|---|
| `total_tick_ms_p50` (primary) | 39.383 ms | 36.551 ms | **-7.19%** (5/6 pairs improved) |
| `total_tick_ms_p99` (guard / 2nd primary) | 78.808 ms | 77.428 ms | **-1.75%** (3/6 pairs improved) |
| `fanout_pack_ms_p50` | 37.339 ms | 34.693 ms | -7.09% |
| `pack_worker_ms_p50` | 37.570 ms | 25.624 ms | -31.79% |
| `rss_mib` | 639.71 | 59.14 | -90.8% (stub keeps one spare/worker, not one per slot) |
| `avg/peak_bytes_per_player_s` | 115,064.6 / 207,620.5 | identical | **0.0%** |
| `avg/peak_dgrams_per_player_s` | 95.4176 / 160.159 | identical | **0.0%** |
| `avg_neighbors` / `max_neighbors` | 413.352 / 5414 | identical | **0.0%** |
| `avg_wire_gbps` / `avg_wire_kpps` | 18.4103 / 1908.35 | identical | **0.0%** |

CV on `total_tick_ms_p50`: A 3.50%, B 2.41% (powersave limit 5%: valid).
Per-pair p50 deltas: -12.44, -8.96, -9.74, -3.45, **+1.35**, -4.60%.
Per-pair p99 deltas: -22.00, -6.89, -1.10, **+15.67**, **+15.26**, +0.86%
(p99 is the noisy tail; the pre-registered gate is on the median).

Verdicts: p50-primary **PASS** (exit 0; improvement 7.19% >= -2%,
signs 5/6 >= 4). p99-primary **NO-WIN** (exit 1) *only* on the runner's
sign rule (3/6 < 4) -- its median is -1.75%, inside the declared <=2%
neutrality gate, guard p50 -7.19% passes, CV passes. The runner's sign
rule is a win-hunting gate; for this preparatory leaf the pre-registered
criterion is the median non-regression, so the p99 median result is a
pass with the sign caveat recorded.

**Interpretation (no win claimed):** the -7% p50 is an artifact of the
stub, not a production gain: sender mode keeps one pack spare per worker
instead of a per-viewer buffer, which shrinks the working set
(`pack_worker_ms_p50` -31.8%, RSS -90.8%). The queue handoff itself
(mutex acquire/push/pop/recycle, local drain) is inside the measured
sender path and does not regress p50/p99 beyond the 2% gate; E2.4 claims
any real send-path win. The sender-mode 200-bot check below exercises the
same stub with a real socket drain.



## Verdict

**kept** (preparatory leaf, no win claimed). Sender-mode enqueue with the
local-drain stub is CPU-neutral-or-better against inline on the locked
ABBA set: `total_tick_ms_p50` -7.19% (runner PASS) and
`total_tick_ms_p99` -1.75% median (runner NO-WIN only on the
win-hunting sign rule; the declared <=2% neutrality gate passes), CV
valid, wire bytes/datagrams/neighbours exactly identical, bounded
queues with zero drops at 20k. The p50 gain is a stub artifact (smaller
buffer working set), not a production win; E2.4 must prove the send-path
gain against M0.

## Conformance & checks (final tree)

- `cargo test --release`: 80 pass (server lib 35 incl. new sender tests;
  oracle 0 violations).
- `tide-bot --mode check` (inline default): tidepool **25/25 PASS**,
  openwater/archipelago **24/24 applicable PASS** (map has no locked
  layers, locked-LAYER row N/A) — both CONFORMANT.
- Sender mode on real sockets: openwater check **24/24 PASS**
  CONFORMANT, server log `slow-kicks 0 udp-tx-drops 0`.
- Fair play: userspace UDP send path on ordinary sockets, no kernel
  bypass, no bot special-casing (same code path for bots and humans).
- `check_file_limits.sh` OK; PR changed code LOC **498** (<=500).

## Rollback

Inline is the default and sender mode is opt-in (`--tx-mode sender`);
revert the PR to restore the previous tree. No data migration.

