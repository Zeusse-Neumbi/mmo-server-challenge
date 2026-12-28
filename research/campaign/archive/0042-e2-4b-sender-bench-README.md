# 0042 — E2.4b real-sender bench integration, primary CPU gate, default promotion (#75)

**Status:** PRE-REGISTERED (hypothesis/thresholds below written before the
official ABBA set) — results/verdict appended after the runs.
**Source:** leaf issue #75 (E2.4b), epic #23 (E2 TX pipeline); plan
`research/plans/06-v4-scale/02-tx-pipeline.md` §E2.4 + master §2/§4; split from
leaf #37. Depends on #71 (E2.3) and #74 (E2.4a), both unmerged at branch-off.
**Bottleneck:** B3 kernel-send CPU on the fan-out critical path (plan §E2).

## Independent variable

One variable: TX handoff on the converge CPU bench, `bench_fanout --tx-mode
inline` (A, default) vs `--tx-mode sender` (B) with the **real E2.4a sender
threads** draining the bounded per-port `TxBlock` queues (16 bench ports,
default 2 senders on this 4-core host, batch 64, queue depth 32). Same
binary, scenario, terrain, seeds, build and pinning; only the mode differs.

## Change under test (bench wiring, E2.4b)

- `bench_fanout` sender mode now starts the production sender pool instead of
  the E2.3 game-thread stub: `start_senders_on` gets caller-provided port
  sockets (`udp/tx/sender.rs`), the pool is woken once at tick end
  (`drain_or_wake`), and `stop_senders` performs the final drain/join before
  the queue snapshot.
- In `send-null` the bench binds one loopback sender socket per port (32 MiB
  SO_SNDBUF) plus a loopback discard sink (never read, 8 MiB SO_RCVBUF), so the
  sender threads exercise the real kernel `sendmmsg`/GSO path. In `pack` no
  port socket is attached: senders pop and recycle without a kernel send,
  exactly like inline `pack` (which performs no send), keeping the M0-
  comparable A/B workload identical.
- Sender-thread busy wall time is accumulated in the sender counters and
  reported through the existing `send_worker_ms` field (documented: summed
  sender-thread busy ms per tick; inline keeps the sampled in-worker send).
- Inline/default path and all deterministic outputs are unchanged.

## Hypothesis (pre-registered)

> Real sender threads draining per-port TxBlocks offload send work from the
> fan-out workers enough that, on the converge 20k CPU bench (pack), the
> closed-window peak mean fan-out and modeled late ticks fall to **≤0.85× the
> frozen M0 anchors** (peak-window mean fanout `38.8431 ms` → ≤`33.0166 ms`;
> closed late total `8` → ≤`6`) while `total_tick_ms_p50` stays within
> **+2 %** of inline, wire bytes and average neighbours stay within **±3 %**,
> the sender queue high-water stays bounded with **0 dropped blocks**, and RSS
> stays bounded.

Rationale: E2.3 (stub drain on the game thread) already removed the
`rayon::broadcast(flush_workers)` barrier and gave −7.19 % `total_tick_ms_p50`
in pack; moving the drain to dedicated sender threads should remove the
remaining send/recycle cost from fan-out. This host is 4 vCPU, so the two
sender threads also compete with the four rayon workers; the gate decides
whether the offload still wins.

## Held constant

Master §4: `bench_fanout`, 4 workers, 700 ticks, warmup 40, seed 42, terrain
`submissions/openwater-zeusse-neumbi/terrain.txt`, scenario `converge`,
`--mode pack`, native release (`RUSTFLAGS="-C target-cpu=native"`), `taskset
-c 0-3`, governor `powersave` (recorded per CSV row; CV limit 5 %), sequential
runs, one shared binary. Sender knobs at defaults (`TIDE_SENDERS` unset → 2,
`TIDE_TX_BATCH` 64, `TIDE_TXQ_DEPTH` 32).

## M0 reference (frozen, exp 0031; do not edit)

Closed 5 s-window **mean** definitions, trailing flush window excluded
(`array[:-1]`):

| M0 anchor | Frozen value |
|---|---|
| Peak-window mean fanout (`max(window5s_mean_fanout_ms[closed])`, median of reps) | **38.8431 ms** |
| Closed-window late ticks (sum `window5s_late_ticks[closed]`, median) / per-window max | **8 / 5** |
| `total_tick_ms_p50` | **30.046 ms** |
| Peak-window mean bytes/player/s | 186,037 |

Exact delta: `delta_pct = (candidate_med - m0) / m0 * 100`.

## Acceptance criteria (pre-registered)

1. **Primary (M0 gate):** median peak-window mean fanout across the 6 B reps
   ≤ `0.85 × 38.8431 = 33.0166 ms` **and** median closed-window late total ≤
   `6` (floor of `0.85 × 8`).
2. **Guard:** `total_tick_ms_p50` B median ≤ `1.02 ×` A median (cpu_ab
   `--guard-metric total_tick_ms_p50 --guard-max-regression-pct 2`).
3. **Invariants:** `avg_bytes_per_player_s` and `avg_neighbors` medians within
   ±3 % of A; sender queue `dropped_blocks == 0`, queued bytes ≤ the documented
   bound (≤28.7 MiB at defaults), RSS bounded (≤ M0 632 MiB).
4. **Validity:** CV on `total_tick_ms_p50` < 5 % per side (powersave). If the A
   (inline) anchor does not reproduce M0 within 5 %, the M0 comparison is
   declared invalid (host drift) and the verdict is INCONCLUSIVE; sender-vs-
   inline still decides promotion (no win → no promotion).
5. **No promotion** unless 1–4 pass. On failure keep `inline` the default;
   sender remains opt-in with inline fallback.

## Commands (pre-registered)

Build (native release, one binary):

```bash
RUSTFLAGS="-C target-cpu=native" cargo build --release -p tide-server --example bench_fanout
```

ABBA×3 blocks (6 matched pairs), each cell through `cpu_bench.sh --reps 1`
so every run gets a durable `research/cpu_results.csv` row, all inside one
host-wide lock:

```bash
flock /tmp/opencode/mmo-cpu-bench.lock -c '
cd <worktree> &&
for block in 1 2 3; do
  for side in a b b a; do
    case $side in a) TX=inline; L=0042-ab-a;; b) TX=sender; L=0042-ab-b;; esac
    SKIP_BUILD=1 bash research/bench/cpu_bench.sh --exp 0042 --label $L \
      --players 20000 --workers 4 \
      --terrain submissions/openwater-zeusse-neumbi/terrain.txt \
      --seed 42 --ticks 700 --warmup 40 --scenario converge --mode pack \
      --tx-mode $TX --reps 1
  done
done'
```

Verdict from the saved JSONs (run order preserved by timestamp):

```bash
bash research/bench/cpu_ab.sh \
  --baseline 'research/runs-cpu/0042/*0042-ab-a*.json' \
  --candidate 'research/runs-cpu/0042/*0042-ab-b*.json' \
  --primary total_tick_ms_p50 --direction lower --min-improvement-pct 5 \
  --guard-metric total_tick_ms_p50 --guard-max-regression-pct 2 \
  --drift-metrics avg_bytes_per_player_s,avg_neighbors \
  --governor powersave --out research/runs-cpu/0042-verdict.json
```

Peak-window mean anchor per rep (closed windows only):

```bash
python3 - <<'PY'
import json
for p in [...]:
    d = json.load(open(p))
    w = d["window5s_mean_fanout_ms"][:-1]
    l = d["window5s_late_ticks"][:-1]
    print(p, max(w), sum(l), max(l))
PY
```

Target-load real-kernel path (before any default change):

```bash
# shipped E1.3 TX microbench, 20k converge-like mix, production Packer+sendmmsg/GSO
flock /tmp/opencode/mmo-cpu-bench.lock -c 'taskset -c 0 ./target/release/examples/bench_tx --players 20000 --ticks 100 --warmup 10 --profile mix --batch 32 --json'
# loopback ab-hold through the real server, sender mode, highest locally sustainable count
flock /tmp/opencode/mmo-cpu-bench.lock -c 'bash research/bench/run.sh --exp 0042 --preset ab-hold \
  --server-args "--tx-mode sender" --label 0042-abhold-sender'
```

## Disclosed pilots (not gate reps)

Exploratory short runs while wiring the bench (all under the host lock):
30–80-tick 20k converge runs at defaults, plus one 700-tick inline and one
700-tick sender pack run. They already showed (a) the tick-end wake lets a
20k burst outrun the 40-block/port pool, so most blocks are dropped, and (b) an
experimental producer-side kick reduced drops but caused a futex/context-switch
storm and was reverted (not in this branch). The official ABBA set below is
run on the final tree; all pilot numbers are superseded by it and are retained
in the shell transcript only.

## Results

Official ABBA×3 set (12 runs, one host-wide lock, same binary, governor
`powersave`), raw JSON/logs in git-ignored `research/runs-cpu/0042/` (paths in
`sources` of `research/runs-cpu/0042-verdict.json`), CSV rows appended to
`research/cpu_results.csv`. No repeat attempt was run; every run is reported.

### Pair table (A = inline, B = sender; closed-window anchors)

| Pair | total p50 A/B (ms) | peak-window mean fan A/B (ms) | closed late A/B |
|---|---|---|---|
| 1 | 24.752 / 30.506 | 42.814 / 40.150 | 46 / 20 |
| 2 | 32.219 / 33.222 | 44.332 / 41.601 | 72 / 48 |
| 3 | 31.382 / 30.574 | 43.090 / 41.531 | 45 / 20 |
| 4 | 32.488 / 31.686 | 40.865 / 42.750 | 30 / 61 |
| 5 | 31.849 / 32.386 | 43.188 / 40.356 | 33 / 14 |
| 6 | 31.917 / 31.052 | 42.045 / 40.085 | 17 / 15 |
| **median** | **31.883 / 31.369** | **42.952 / 40.944** | **39 / 20** |

`total_tick_ms_p50` B/A = **−1.61 %** (pair signs improved 3/6, required 4;
cpu_ab `NO-WIN` on magnitude 1.61 % < 5 %). `fanout_pack_ms_p50` −1.94 %;
per-window late max median 26 → 10.5; peak-window mean bytes and
`avg_neighbors` **exactly identical** (drift 0.00 %); RSS 631.7 → 102.4 MiB.
`send_worker_ms_p50` A 0 → B 0.038 ms (sender-thread busy, documented metric).

### M0 comparison (exact deltas vs frozen 0031 anchors)

| Anchor | M0 | A (inline) | Δ A | B (sender) | Δ B |
|---|---|---|---|---|---|
| Peak-window mean fanout | 38.8431 ms | 42.9523 | **+10.58 %** | 40.9439 | **+5.41 %** |
| Closed late total | 8 | 39 | +387 % | 20 | +150 % |
| `total_tick_ms_p50` | 30.046 ms | 31.883 | +6.11 % | 31.369 | +4.40 % |

The inline control itself misses M0 by +10.58 % (peak) and +6.11 % (p50), so
the M0 comparison is **host-drift invalid** (>5 %); the gate cannot be scored
against M0 today. Even taking B absolutely, `40.9439 ms > 33.0166 ms`
(0.85 × M0) and `20 > 6` late.

### CV / validity

`total_tick_ms_p50` CV: **A 9.65 %** (FAIL > 5 %, powersave), **B 3.41 %**
(pass). A's spread is driven by pair-1 (24.75 ms); all A runs otherwise
31.4–32.5 ms. cpu_ab verdict: **INCONCLUSIVE** (exit 2, CV gate), with the
guard passing (−1.61 %) and no drift warnings.

### Queue / drops (the decisive failure)

Every B run dropped **14,642,2xx blocks** (`dropped_blocks` 14,642,087…
14,642,501; ~0.48 GB/run) while A dropped none: the tick-end coalesced wake
lets a 20k-client burst (1,250 blocks/port) outrun the 40-block/port pool, so
most enqueued client ticks never reach a socket. Per-port high-water stayed
bounded (~1.55 MiB, ≤ 28.7 MiB bound) and RSS fell to 102 MiB, but the queue
drops make the sender-side latency/late improvements uninterpretable as
delivered work. `txq_snapshot` is printed per run in the `.log` files.

### Target-load real kernel path

- `bench_tx` 20k, batch 32, core 0, 100 ticks (`--profile mix`, converge-like
  mean 319.6 records/viewer-tick): tick p50 **79.57 ms**, pack 13.76 ms, send
  **65.97 ms**, 62,500 syscalls, 7.16 M segments, **8.60 GB attempted ==
  sent, 0 dropped segments**. `--profile peak` (converge-spike scale): tick
  86.75 ms, send 70.25 ms, 10.29 GB sent, 0 dropped. Equivalence: `bench_tx`
  uses the production `Packer` and production-equivalent `sendmmsg`/GSO
  staging on the same packet mix; it does not run the sender-thread pipeline,
  so it bounds the kernel send cost, not the queue/wake design.
- Loopback `ab-hold` 6000, server pinned 0–1 (`--workers 2`), bot 2–3:
  - **sender mode: FAIL** (`valid=True`): only **568/6000 players
    connected**, dropped connections **99.68 %**, missed ticks 12.05 %, input
    p99 580 ms, protocol violations 679, login timeouts 78.79 %; server late
    0, slow-kicks 0, tx-drops 0 (the losses are the bounded TX queue, not the
    kernel). This reproduces the queue-drop failure end to end.
  - **inline control: VOID (bot-saturated)**: all 6000 connected, dropped
    0 %, server fanout 44.4 ms (peak 64.4), late 14, but bot `slow_loop`
    0.99 % ≥ 0.5 % ⇒ `valid=False`. The host could not sustain a valid
    6000-bot hold today, so no higher "locally sustainable count" was
    established; the connection collapse above is sender-specific (inline
    kept every client).
  - `results_v2.csv`: both rows appended (read the void flag).

### Tests / static checks

- `cargo test --release`: **86 passed, 0 failed** (common 28, bot 2, bridge
  2, server lib 41 incl. `game::oracle_tests::zero_set_visibility_oracle`
  ⇒ **oracle 0 violations**, bench_fanout 10, bench_tx 3).
- Clippy: no new warnings in touched files (`sender.rs`, `sender_bench.rs`,
  `main.rs`, `cli.rs`, `txmode.rs`); the 8 `bench_fanout` + 24 lib warnings
  are pre-existing (exp 0039 note) and line-shifted only.
- `check_file_limits.sh`: **OK** (sender.rs 477, main.rs 465,
  sender_bench.rs 92).
- `check_pr_size.sh origin/feat/e2-4a-sender-core HEAD`: see the committed
  result (≤ 500 code LOC).
- Conformance (`tide-bot --mode check`, 200 bots): inline tidepool **25/25**,
  inline openwater **24/24 applicable**, sender tidepool **25/25**; all
  CONFORMANT, `slow-kicks 0 udp-tx-drops 0`.
- Fair play: ordinary UDP sockets (`try_clone`), ordinary loopback sink in
  the bench, no raw sockets/kernel bypass, no bot special-casing.

## Verdict

**rejected for default promotion** (sender mode not promoted; `inline`
stays the default). The primary M0 gate is not met (`anchor 40.94 ms >
33.02 ms`, `late 20 > 6`), the A-side CV invalidates the A/B total-p50 verdict
(INCONCLUSIVE), the host does not reproduce M0 (inline +10.6 %), and the
decisive invariant fails: **14.6 M dropped blocks per CPU run** and an
end-to-end loopback collapse (568/6000 clients). The bench wiring and
`send_worker_ms` metric are measurement-only and change no shipped behavior;
the sender wake/queue capacity needs a separate fix leaf (producer-side wake
or a larger/streamed block budget) before E2.4b can be re-gated. Rollback:
keep `inline`; revert this branch.


## Rollback

`inline` is and stays the default on any failure; sender is opt-in
(`--tx-mode sender`) and the bench wiring is measurement-only (no shipped
behavior). Revert this branch to restore the previous tree. No data migration.
