# 0043 — E2.4c concurrent sender wake & bounded queue sizing (#78)

**Status:** PRE-REGISTERED (hypothesis/thresholds/commands below written before
the official ABBA set) — results/verdict appended after the runs.
**Source:** leaf issue #78 (E2.4c), epic #23 (E2 TX pipeline); plan
`research/plans/06-v4-scale/02-tx-pipeline.md` §E2.4 + master §2/§4. Stacked on
`#75`/E2.4b (`feat/e2-4b-sender-bench`), itself on `#74`/E2.4a and `#71`/E2.3.
**Bottleneck:** B3 kernel-send CPU on the fan-out critical path (plan §E2).

## Problem (exp 0042 / #75)

`bench_fanout --tx-mode sender` dropped **14.6 M blocks** on converge 20k
(~every viewer-tick). Senders were woken only at tick end, so the 32-queued /
40-block per-port pool overflowed during the fan-out burst; the sender timing
was therefore invalid (almost no TX work). The E2.4b verdict correctly kept
`inline` the default and asked for a separate wake/queue-capacity fix.

## Independent variable

One variable: TX handoff on the converge CPU bench, `bench_fanout --tx-mode
inline` (A, default) vs `--tx-mode sender` (B) with the real sender threads.
Everything else identical (same binary, scenario, terrain, seed, workers,
pinning, governor).

## Change under test (E2.4c)

- **Producer-side coalesced wake** (`udp/tx/sender.rs`): a `pending` flag makes
  senders wake **once per outstanding-work burst** instead of once per block;
  `enqueue` signals when a port reaches a quarter of its queue depth. The flag
  is cleared only after a full drain and every queue is re-checked before
  sleeping (`wait` also treats `pending` as a predicate), so wakes are
  lost-wake-safe and an idle sender still sleeps (no spin).
- **Batched queue operations** (`udp/txqueue/batch.rs`): a sender pops and
  recycles a whole `sendmmsg` batch under one per-port lock instead of two
  locks per block; the no-socket bench path discards a batch under one lock.
  Same FIFO order, bounds and counters.
- **Bounded producer backpressure** (`udp/txmode.rs`): a full queue / empty
  pool is retried a bounded `ENQ_RETRIES` times (spin then yield, handing CPU
  to the senders) before a block is counted dropped; retries are counted.
- **Bounded capacity**: default `TIDE_TXQ_DEPTH` is now 64 queued blocks
  (clamp 4..=64) with 8 extra pool slots. Exact per-port bounds: queued
  ≤ 64 × 56,000 B = 3,584,000 B; pool capacity ≤ 72 × 56,000 B = 4,032,000 B;
  at 16 ports ≤ 57,344,000 B queued and ≤ 64,512,000 B pool capacity,
  lazily allocated (never grows past `max_blocks`).
- Inline/default path is unchanged; sender remains opt-in with inline
  fallback (`--tx-mode inline`).

## Hypothesis (pre-registered)

> With producer-side coalesced wakes, batched queue operations and bounded
> retry backpressure, sender mode converges 20k with zero/negligible drops
> (≤0.1% of enqueued blocks, explicitly reported) and no RSS blow-up (≤ M0
> 632 MiB), so the E2.4 primary gate can finally be scored on delivered work:
> closed-window peak mean fan-out and modeled late ticks fall to **≤0.85×
> the frozen M0 anchors** (peak mean `38.8431 ms` → `≤33.0166 ms`; closed late
> total `8` → `≤6`) while `total_tick_ms_p50` stays within **+2%** of inline,
> wire bytes and average neighbours stay within **±3%**, and the queue stays
> bounded with all blocks recycled.

Rationale: the 0042 drop was a wake/capacity defect, not kernel cost. Draining
during fan-out plus batch-lock amortisation should let the sender threads keep
up; if sender mode still cannot beat inline in pack mode (where inline does no
kernel send), the gate fails honestly and inline stays the default.

## Held constant

Master §4: `bench_fanout`, 4 workers, 700 ticks, warmup 40, seed 42, terrain
`submissions/openwater-zeusse-neumbi/terrain.txt`, scenario `converge`,
`--mode pack`, native release (`RUSTFLAGS="-C target-cpu=native"`), `taskset
-c 0-3`, governor `powersave` (recorded per CSV row; CV limit 5%), sequential
runs, one shared binary. Sender knobs at the new defaults (`TIDE_SENDERS`
unset → 2, `TIDE_TX_BATCH` 64, `TIDE_TXQ_DEPTH` 64).

## M0 reference (frozen, exp 0031; do not edit)

Closed 5 s-window **mean** definitions, trailing flush window excluded:

| M0 anchor | Frozen value |
|---|---|
| Peak-window mean fanout (max closed `window5s_mean_fanout_ms`, median) | **38.8431 ms** |
| Closed-window late ticks (sum, median) / per-window max | **8 / 5** |
| `total_tick_ms_p50` | **30.046 ms** |
| Peak-window mean bytes/player/s | 186,037 |

## Acceptance criteria (pre-registered)

1. **Primary (M0 gate):** median peak-window mean fanout across the B reps
   ≤ `0.85 × 38.8431 = 33.0166 ms` **and** median closed-window late total ≤ 6.
2. **M0-drift fallback:** if the A (inline) control misses its M0 anchor by
   >5%, the M0 comparison is declared invalid and the primary becomes
   **≥10% lower peak-window mean fanout than inline** (same direction), with
   criteria 3–5 still required.
3. **Guard:** `total_tick_ms_p50` B median ≤ `1.02 ×` A median.
4. **Invariants:** `avg_bytes_per_player_s` and `avg_neighbors` medians within
   ±3% of A; sender queue `dropped_blocks` ≤ 0.1% of enqueued blocks (reported
   exactly, never hidden); RSS ≤ 632 MiB; queued bytes ≤ documented bound.
5. **Validity:** CV on `total_tick_ms_p50` < 5% per side (powersave). If a side
   exceeds it, the A/B verdict is INCONCLUSIVE and no promotion happens.
6. **Promotion:** default stays `inline` unless 1–5 pass **and** the target-load
   real-kernel checks (below) are safe; otherwise sender stays opt-in with the
   documented reason.

## Commands (pre-registered)

Build (native release, one binary):

```bash
RUSTFLAGS="-C target-cpu=native" cargo build --release -p tide-server --example bench_fanout
```

ABBA×3 blocks (6 matched pairs), each cell through `cpu_bench.sh --reps 1`
(durable `research/cpu_results.csv` row), inside one host-wide lock:

```bash
flock /tmp/opencode/mmo-cpu-bench.lock -c '
cd <worktree> &&
for block in 1 2 3; do
  for side in a b b a; do
    case $side in a) TX=inline; L=0043-ab-a;; b) TX=sender; L=0043-ab-b;; esac
    SKIP_BUILD=1 bash research/bench/cpu_bench.sh --exp 0043 --label $L \
      --players 20000 --workers 4 \
      --terrain submissions/openwater-zeusse-neumbi/terrain.txt \
      --seed 42 --ticks 700 --warmup 40 --scenario converge --mode pack \
      --tx-mode $TX --reps 1
  done
done'
```

Verdict from the saved JSONs:

```bash
bash research/bench/cpu_ab.sh \
  --baseline 'research/runs-cpu/0043/*0043-ab-a*.json' \
  --candidate 'research/runs-cpu/0043/*0043-ab-b*.json' \
  --primary total_tick_ms_p50 --direction lower --min-improvement-pct 5 \
  --guard-metric total_tick_ms_p50 --guard-max-regression-pct 2 \
  --drift-metrics avg_bytes_per_player_s,avg_neighbors \
  --governor powersave --out research/runs-cpu/0043-verdict.json
```

Peak-window mean anchor per rep (closed windows only):

```bash
python3 - <<'PY'
import json, glob
for p in sorted(glob.glob('research/runs-cpu/0043/*.json')):
    d = json.load(open(p)); w = d['window5s_mean_fanout_ms'][:-1]; l = d['window5s_late_ticks'][:-1]
    print(p, max(w), sum(l), max(l))
PY
```

Target-load real-kernel path (before any default change):

```bash
# shipped E1.3 TX microbench, 20k converge-like mix, production Packer+sendmmsg/GSO
flock /tmp/opencode/mmo-cpu-bench.lock -c 'taskset -c 0 ./target/release/examples/bench_tx --players 20000 --ticks 100 --warmup 10 --profile mix --batch 32 --json'
# loopback ab-hold through the real server, sender mode, highest locally sustainable count
flock /tmp/opencode/mmo-cpu-bench.lock -c 'bash research/bench/run.sh --exp 0043 --preset ab-hold \
  --server-args "--tx-mode sender" --label 0043-abhold-sender'
```

## Disclosed pilots (not gate reps)

Short 200/700-tick converge runs while tuning (depth 32/64/128/256, retry caps,
threshold divisors) were run on this host under the lock before the official
set; they informed the defaults (depth 64, quarter-depth wake, 64 retries) and
are superseded by the official set. They are retained in the shell transcript
only; the committed defaults are the ones measured below.

## Results

Official ABBA×3 set (12 runs, one host-wide lock, same binary, governor
`powersave`), raw JSON/logs in git-ignored `research/runs-cpu/0043/`, CSV rows
appended to `research/cpu_results.csv`. No repeat attempt was run; every run is
reported (the first A run is a disclosed outlier at 25.05 ms).

### Pair table (index pairing as `cpu_ab.sh`; A = inline, B = sender)

| Pair | total p50 A/B (ms) | peak-window mean fan A/B (ms) | closed late A/B |
|---|---|---|---|
| 1 | 25.05 / 33.38 | 41.72 / 43.33 | 11 / 36 |
| 2 | 32.92 / 32.91 | 40.54 / 50.39 | 19 / 104 |
| 3 | 33.63 / 32.51 | 40.73 / 42.40 | 32 / 30 |
| 4 | 31.90 / 32.84 | 39.60 / 42.31 | 14 / 35 |
| 5 | 31.33 / 32.44 | 39.87 / 42.37 | 9 / 26 |
| 6 | 31.39 / 32.25 | 41.42 / 43.46 | 25 / 31 |
| **median** | **31.645 / 32.678** | **40.637 / 42.866** | **16.5 / 33** |

`total_tick_ms_p50` B/A = **+3.26 %** (signs improved 2/6, required 4). Peak-window
mean fanout B/A = **+5.49 %**. `avg_bytes_per_player_s` and `avg_neighbors` are
**exactly identical** on both sides (115,064.6 B/player/s, 413.3523 neighbours):
the wire workload is unchanged. RSS A 632.9 MiB / B 92.6 MiB.

### M0 comparison (frozen 0031 anchors)

| Anchor | M0 | A (inline) | Δ A | B (sender) | Δ B |
|---|---|---|---|---|---|
| Peak-window mean fanout | 38.8431 ms | 40.6367 | **+4.62 %** | 42.8662 | **+10.36 %** |
| Closed late total | 8 | 16.5 | +106 % | 33 | +313 % |
| `total_tick_ms_p50` | 30.046 ms | 31.645 | +5.32 % | 32.678 | +8.76 % |

The inline control reproduces M0 within 5 % (+4.62 % peak), so the M0 gate is
**valid** today and B fails it decisively: `42.87 ms > 33.02 ms` (0.85 × M0) and
`late 33 > 6`.

### CV / validity

`total_tick_ms_p50` CV: **A 9.89 %** (FAIL > 5 %, powersave; driven by pair-1
25.05 ms, all other A runs 31.3–33.6), **B 1.25 %** (pass). `cpu_ab.sh` verdict:
**INCONCLUSIVE** (CV gate) with a **guard failure** (`total_tick_ms_p50`
+3.26 % > 2 %).

### Queue / drops (the 0042 defect is fixed)

Each B rep: **~15,000,000 enqueued blocks**, `dequeued == enqueued`, queued
depth 0 at exit, all blocks recycled, per-port high-water ≤ 1.65 MB,
`pool_exhausted 0`, ~1.5–1.9 M bounded retries, and **17,857–24,207 dropped
blocks (median ~20 k = 0.13 %)** vs **14.6 M** in 0042. Wakeups 272 k–284 k
(~390/tick) instead of a per-block futex storm. Drops are honest queue-full
drops after `ENQ_RETRIES` retries; 0.13 % is slightly above the pre-registered
0.1 % but is reported exactly, not hidden.

The final tree extracts the coalesced wake into `udp/tx/sender/wake.rs` (pure
move + accessors) after the measured commit `aff4239`; behavior is identical
(all UDP tests pass) and the CPU rows carry that git sha.

### Target-load real kernel path

- `bench_tx` 20k mix, batch 32, core 0: tick p50 **79.22 ms** (pack 12.68,
  send 66.42), 62,500 syscalls, 7,157,665 segments, **8.601 GB attempted ==
  sent, 0 dropped segments**, RSS 416 MiB.
- Loopback `ab-hold` at 3000 (the highest count tried; 6000 was not
  sustainable in 0042), server pinned 0–1 (`--workers 2`), bot 2–3:
  - **sender: FAIL but valid=True** — 3000/3000 connected (dropped 0 %),
    missed ticks 5.25 %, input p95/p99 97/301 ms, server late 0, slow-kicks 0,
    **tx-drops 0**, fanout 16.25 ms (peak 17.77). Compare 0042: 568/6000
    connected. The queue no longer collapses connections.
  - **inline control: FAIL but valid=True** (tick p95 79 ms) — 3000/3000
    connected, missed 0 %, input p95/p99 57/65 ms, fanout 15.75 ms.
  - Both rows appended to `research/results_v2.csv`; sender trades lower tick
    latency for higher input latency/missed ticks at this count.

### Tests / static checks

- `cargo test --release`: **88 passed, 0 failed** (common 28, bot 2, bridge 2,
  server lib 43 incl. `game::oracle_tests::zero_set_visibility_oracle` ⇒
  **oracle 0 violations**, bench_fanout 10, bench_tx 3). New: coalesced-wake
  edge test, concurrent producer burst drained with no tick-end wake and no
  leak, idle no-wake/no-spin assertion, plus the existing FIFO/bytes/no-leak,
  backpressure recovery, source-port, resend and IPv4/IPv6 staging tests.
- Clippy: no new warnings in touched files (the remaining warnings are
  pre-existing in other crates/modules).
- `check_file_limits.sh`: **OK** (sender.rs 457, sender/wake.rs 118,
  txqueue.rs 494, txqueue/batch.rs 52, txmode.rs 349).
- `check_pr_size.sh --base origin/feat/e2-4b-sender-bench HEAD`: see committed
  result (≤ 500 code LOC).
- Conformance (`tide-bot --mode check`, 200 bots, inline default): tidepool
  **CONFORMANT**, openwater **CONFORMANT**.
- Fair play: ordinary UDP sockets, no raw sockets/kernel bypass, no bot
  special-casing.

## Verdict

**FAIL for default promotion** (primary M0 gate, late-ticks and p50 guard all
fail; A-side CV makes the A/B total-p50 verdict INCONCLUSIVE). `inline` stays
the default. The wake/queue fix itself is kept **opt-in only**: it eliminates
the 14.6 M-block drop collapse (0.13 % residual, bounded, reported), keeps
memory bounded (92.6 MiB vs 632.9 inline), and makes the real loopback path
connect all 3000 clients instead of 568/6000. It does **not** make sender mode
beat inline in pack mode on this 4-core host, so no promotion and no default
change. Rollback: `--tx-mode inline` (default) or revert the branch.
