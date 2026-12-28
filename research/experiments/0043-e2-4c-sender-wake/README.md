# 0043 — E2.4c concurrent sender wake & bounded queue sizing (#78)

**Status:** PRE-REGISTERED (hypothesis/thresholds/commands below written before
the official ABBA set) — results/verdict appended below; **not promoted**
(primary missed, CV invalid), sender stays opt-in.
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

Runner verdict from the saved JSONs (guard only; see the note below):

```bash
bash research/bench/cpu_ab.sh \
  --baseline 'research/runs-cpu/0043/*0043-ab-a*.json' \
  --candidate 'research/runs-cpu/0043/*0043-ab-b*.json' \
  --primary total_tick_ms_p50 --direction lower --min-improvement-pct 0 \
  --guard-metric total_tick_ms_p50 --guard-max-regression-pct 2 \
  --drift-metrics avg_bytes_per_player_s,avg_neighbors \
  --governor powersave --out research/runs-cpu/0043-verdict.json
```

**Note (corrected in preflight):** `total_tick_ms_p50` is only the **2% guard**
here, not a 5% primary win; `--min-improvement-pct 0` keeps the runner from
claiming a total-tick improvement that the gate does not require. The
pre-registered primary metrics are the closed-window **peak mean fan-out** and
**late ticks** (criteria 1–2), which `cpu_ab.sh` cannot read because they live
in the `window5s_*` arrays; they are computed per rep by the Python snippet
below. The earlier draft wrongly listed `total_tick_ms_p50` as both the 5%
primary and the 2% guard.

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

**Pack-mode ABBA gate set** (3 blocks = 6 matched pairs, current reworked
branch, `bench_fanout` with the legacy flags `--mode pack`, 20,000 players ×
700 ticks, warmup 40, `converge`, seed 42, archipelago terrain, 4 workers,
native release, powersave, locked host). Raw runs:
`/tmp/opencode/rebench/runs-cpu/e2-4c-gate/20261222-210440-1725852/`; runner
output: `/tmp/opencode/rebench/e2-4c-verdict.json`.

| Metric | Inline (A) | Sender (B) | Outcome |
|---|---|---|---|
| `total_tick_ms_p50` median | 30.354 ms | 30.876 ms | +1.717% → **guard pass** (≤2%) |
| Peak-window mean fan-out, closed windows (median) | 39.30 ms | 40.94 ms | **worse**; M0 anchor 38.84 ms → sender target ≤33.02 ms **not met** |
| Closed-window late ticks (median) | 0 | 6 | at target ≤6, not better |
| CV on `total_tick_ms_p50` | — | 5.63% | **> 5% → INCONCLUSIVE** |
| `avg_bytes_per_player_s`, `avg_neighbors` | — | — | identical |
| Queue drops | — | 3,201–9,013 of ~15.01 M enqueued | 0.021–0.060% → **pass** (≤0.1%) |
| RSS | 642.2 MiB | 146.7 MiB | sender bounded (≤632 MiB criterion) |

The E2.4c drop defect is fixed (from ~14.6 M blocks to ≤0.06% of enqueued),
but the promotion gate is not met and the A/B is CV-invalid.

**Disclosed send-null pilot** (20k × 120 ticks, *not* a gate rep): sender
total 65.3 ms vs inline 128.7 ms, but sender dropped **467,269 blocks**
(~20% of 2.33 M enqueued) with backpressure/pool exhaustion. The target-load
real-kernel check therefore fails; this is **not** a win.

## Verdict

**Not promoted: the default stays `inline`; `--tx-mode sender` remains
opt-in.** Drops are fixed and sender RSS is bounded, but the peak-window
fan-out primary missed (40.94 ms vs ≤33.02 ms), late ticks only reached the
target (6), `total_tick_ms_p50` was +1.72% inside the 2% guard, and the sender
CV of 5.63% > 5% makes the runner verdict **INCONCLUSIVE**. The disclosed
send-null pilot also fails the target-load real-kernel check (~20% drops).
Re-run the gate on a quieter host before considering any default change.
