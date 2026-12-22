# 04 — Implementation ideas toward a higher single-box player ceiling

**Status:** research report, hypothesis-first. Not a benchmark result and not a
merge decision.
**Scope:** Openwater server (`crates/server`, `crates/common`), Bench v2 and
Bench v1 evidence on the local 4-core host, recent rebench artifacts under
`/tmp/opencode/rebench`.
**Date:** 2026-12-22.
**Baseline commit for evidence:** `d226914` (main, "production sender threads").
**Current AOI candidate under evaluation:** `3b058bd` (branch
`feat/e3-5-chat-window-v2`, "exact per-viewer chat window for survey fast paths").

Two tags are used throughout:

- **[EVIDENCE]** — a measured number from a benchmark run, a verdict file, or a
  code invariant that is true by construction.
- **[HYPOTHESIS]** — a proposed change whose magnitude is estimated, not
  measured. Every hypothesis has the experiment that would decide it.

Hard constraints applied to every idea: fair play (no bot special-casing, no
kernel bypass, normal kernel networking only), frozen core protocol
(`docs/CORE.md`, `docs/PROTOCOL.md`), and one PR ≤500 changed code lines with one
independent variable.

---

## 1. Evidence baseline

### 1.1 Host and topology

The local host is a 4-core/4-thread laptop (`i7-1165G7`, powersave governor), per
`/tmp/opencode/rebench/chatwin/base-1.json`. The target is an AWS
`c6in.2xlarge`: 8 vCPU = **4 physical cores with SMT**, 12.5 Gbps baseline.
Every local run is therefore `topology_limited=true`
(`research/experiments/0053-benchv2-b5-topology/README.md`). Local numbers are
valid as **relative A/B deltas**, not as absolute ceilings. Production defaults
`--workers` to all cores (8 on the target); the bench defaults to
`min(cores, 4)`. That difference matters for absolute headroom but not for a
relative A/B of one code change.

### 1.2 Current phase shares (pack mode, 20k, 700 ticks, seed 42)

From `/tmp/opencode/rebench/l3r-warmA.json` (`--profile standard --mode pack
--scenario converge --workload realistic`, archipelago terrain):

| Phase | p50 | Share of `total_tick_ms_p50` (41.41 ms) |
|---|---:|---:|
| `total_tick_ms` | 41.41 ms | 100% |
| `fanout_pack_ms` (wall) | 39.56 ms | 95.5% (includes `build_view` + Packer) |
| `scan_worker_ms` (summed, sampled) | 132.08 ms | scan is the dominant part of fanout |
| `pack_worker_ms` (summed, sampled) | 15.70 ms | ~3.8 ms wall / 4 workers |
| `grid_ms` | 1.26 ms | 3.0% |
| `sim_ms` | 0.37 ms | 0.9% |
| `late_ticks_total` | 165 | — |

Other content: `avg_neighbors` 232.45, `avg_payload_bytes_per_player_s` 63,934,
`enters_per_tick` 48,894.95, `leaves_per_tick` 48,236.59. `enters_per_tick` is
~2.4 INFO per viewer per tick: the 150 u boundary is busy. INFO/LEAVE bytes are
~2% of payload (22 B INFO + 6 B LEAVE vs 13 B × 232 STATE), so reducing
boundary churn cannot move more than ~2% of bytes.

### 1.3 Recent verdicts (use these as priors, not as targets)

| Experiment | Result | Verdict |
|---|---|---|
| E3.5 chat-window exact gating (`3b058bd`) | **r2 final:** `total_tick_ms_p50` 47.09 → 26.05 ms (**−44.69%**), `scan_worker_ms_p50` 153.66 → 72.88 (−52.57%), fanout p50 45.30 → 24.27 (−46.42%), peak-window mean fanout 46.93 → 25.67 (−45.30%), late ticks 367.5 → 38.5 (−89.52%); 6/6 pairs; drift 0; CV 1.76/3.95%; guard PASS | **PASS** (`e3-5-chat-window-verdict-r2.json`). r1 was `INCONCLUSIVE` (candidate CV 11.48% > 5%) with the same direction and 6/6 pairs; that failure is retained as history. Pack mode only. |
| L1 prev-AABB (`751ac1b`, tri-state `prev4` AABB) | `scan_worker_ms_p50` 144.34 → 145.03 (**+0.475%**, worse); `total_tick_ms_p50` guard −1.006%; signs **1/6**; CV 4.22/3.04% valid | **NO-WIN** (`e3-5-prev-aabb-verdict.json`) |
| E3.1 cell size 32 u | `scan_worker_ms_p50` 131.91 → 132.25 (−0.26%) | **NO-WIN** |
| E3.2 LPT scheduler variants | `fanout_pack_ms_p99` 55.398 → 55.283 (+0.21%) | **NO-WIN** (4/6 signs but <5%) |
| E3.3 SIMD NEAR/INSIDE_NOW | `window5s_mean_fanout_ms_median` 41.44 → 42.68 (−2.98%) | **NO-WIN** (0/6 signs) |
| E3.5 grid/history share | `grid_ms_p50` 1.060 / `total_tick_ms_p50` 30.046 = **3.55%** | **REJECTED / not worth it** (10% share gate, exp 0036) |
| E2.1 socket-level `UDP_SEGMENT` | `send_tick_ms_p50` **−1.28%** | **REJECTED** (≪5% gate, exp 0032) |
| E2.4c sender mode | `total_tick_ms_p50` 30.35 → 30.88 (**+1.72%** in pack mode); send-null fanout p50 127.3 → 63.7 ms but the sender stub dropped ~20% of enqueued blocks | **INCONCLUSIVE** (CV 5.63%) |

### 1.4 What the evidence can and cannot say

- It **can** rank AOI work: after chat-window gating the scan is still ~65% of
  the tick (scan 72.0 worker-ms / 4 workers ≈ 18 ms wall of 26 ms).
- It **cannot** validate sender-thread throughput. Bench v2 has no runnable
  sender mode (B6 is pending, #85); `bench_fanout --tx-mode sender` uses a local-drain
  stub. The ~20% dropped blocks in the E2.4c send-null pilot
  (`dropped_blocks: 467,269` of `enqueued_blocks: 2,336,069`, 26.5M backpressure
  events, 4.3M pool-exhaustion events, `high_water_bytes` 2.45 MB) are a
  property of that stub and the 32-block/port queue, **not** proof that production
  sender threads drop 20%.
- Pack mode never enters the `TxQueue` (`PackSink` calls the Packer directly), so
  its zero drop counters say **nothing** about sender drops. "No drops in pack"
  is not a fix.
- It **cannot** measure RX scaling: the pack bench runs no RX threads
  (`rx_threads=0`).

---

## 2. Ranking summary

Scales: Impact 1 (noise) – 5 (could raise the hold ceiling by ≥1k or cut the peak
≥15%); Confidence 1 (speculative) – 5 (mechanism proven/exact equivalence);
Effort 1 (≤50 LOC or no code) – 5 (epic); Risk 1 (oracle-covered) – 5 (contract
or map risk). "Indep." = benchable independently of the E2.4/sender stack.

| # | ID | Area | Hypothesis (short) | Impact | Conf. | Effort | Risk | Indep. | ~LOC |
|---:|---|---|---|---:|---:|---:|---:|---|---:|
| 1 | A1 | AOI | Chat-speaker single-range scan instead of 2 partitions per row | 3 | 5 | 1 | 1 | yes | 30 |
| 2 | I1 | AOI | Bench-only sub-phase counters (chat/dead/prev-test/SIMD) | 3 | 5 | 1 | 1 | yes | 120 |
| 3 | A3 | AOI | Occupancy bitset to skip empty cells before touching 160k `CellMeta` | 3 | 3 | 1 | 1 | yes | 80 |
| 4 | U1 | TX | Real sender-thread throughput bench + queue-depth/batch sweep | 5 | 2 | 3 | 3 | no | 300 |
| 5 | S1 | World | Peak-flattening map candidates (desynchronize convergence) | 5 | 2 | 5 | 4 | yes | 200+data |
| 6 | U2 | TX | Drop-oldest backpressure policy instead of drop-newest | 3 | 3 | 2 | 3 | no | 80 |
| 7 | U3 | TX | Zero/low-code micro-sweeps: ports, flush batch, `MAX_SEGS` | 2 | 3 | 1 | 1 | yes (inline) | 5 |
| 8 | A4 | AOI | Hoist the 10-way grid invariant check out of every viewer | 1 | 5 | 1 | 1 | yes | 20 |
| 9 | A6 | AOI | Phase-aware LPT cost (survey viewers cost ~5–10× near) | 2 | 1 | 3 | 2 | yes | 100 |
| 10 | A8 | AOI | Dead-ring work: measure, then index/box-prefilter | 2 | 2 | 3 | 2 | yes | 200 |
| 11 | A5 | AOI | Hot-field layout (pair/interleave prev4 and positions) | 2 | 1 | 3 | 3 | yes | 250 |
| 12 | A7 | AOI | Mask-run span emission in perimeter/leave loops | 1 | 3 | 1 | 1 | yes | 60 |
| 13 | P2 | Proto | Keep radius 155 hysteresis (core-legal, oracle caveat) | 1 | 2 | 1 | 3 | yes | 40 |
| 14 | M1 | Scale | Worker/sender/RX/port budget sweep on an 8-vCPU target | 3 | 2 | 1 | 1 | partly | 0 |
| 15 | S2 | Sim | `TIDE_REBASE_TICKS` × `TIDE_SHED` sweep on paced runs | 1 | 2 | 1 | 1 | yes | 0 |
| 16 | U4 | RX | RX thread/port scaling and session-lookup cost | 3 | 2 | 2 | 2 | no | 150 |
| 17 | P1 | Proto | Reuse broadcast chunks when the broadcast is unchanged | 1 | 3 | 1 | 1 | yes | 30 |

**Tested and rejected:** A2 (per-cell `prev4` AABB short-circuits) was implemented as
L1 (`751ac1b`) and measured `NO-WIN` (`e3-5-prev-aabb-verdict.json`):
`scan_worker_ms_p50` 144.343 → 145.029 ms (+0.475%), `total_tick_ms_p50` −1.006%,
1/6 pairs improved, between-run CV 4.22/3.04% (valid). It is not a top idea.

Priority is judgment, not a formula: 1–3 are cheap, oracle-covered and target the
phase that dominates the tick; 4–5 have the largest ceiling but the weakest
local validation; 6–7 are small pipeline wins; 8–17 are lower expected value.

---

## 3. AOI / survey hot path after chat-window gating

### 3.1 Where the remaining time goes

`build_view` (`crates/server/src/game/aoi.rs:212`) runs for every viewer every
tick. On a survey tick (1/4 of viewers) it scans the union of the 150 u disc
around the viewer now and the 150 + 5·delta disc around its `prev_t` position,
cell by cell (`cells.rs::cell_survey`). On a near tick it scans the 50 u disc
(`cell_near`). The per-cell cost is: two or three box tests, then a bulk span or
a per-entity loop. The dominant per-entity work is the exact `in_prev` test
(`prev4_id == id && in_disc(prev4_x, prev4_y, pvx, pvy, AOI2)`), about
232 neighbors × 5,000 survey viewers ≈ **1.16M tests/tick** [EVIDENCE from
neighbors × players / 4; per-tick count is arithmetic].

Around that scan, `Viewer::chat` (`aoi.rs:140`) and `Viewer::dead`
(`aoi.rs:199`) run per viewer every tick and per survey viewer respectively.
Neither is broken out by the bench today [EVIDENCE: absent from
`bench_v2/metrics.rs`].

### A1. Chat-speaker single-range scan

- **Where:** `crates/server/src/game/aoi.rs`, `Viewer::chat` (lines 140–196).
- **Change [HYPOTHESIS]:** the loop over `cy in cy0..=cy1` does two
  `partition_point` calls per row. Because the per-row cell ranges
  `[cy*GRID+cx0, cy*GRID+cx1]` are contiguous and ordered, their union is exactly
  the single range `[cy0*GRID+cx0, cy1*GRID+cx1]`. Replace the row loop with one
  `partition_point` pair and one speaker loop. Optionally linear-scan when
  `speakers.len() <= 16` (two binary searches can cost more than the scan).
- **Why:** 20,000 viewers × ~13 rows × 2 = **~520k `partition_point` calls per
  tick** [EVIDENCE: arithmetic from GRID=400, CELL=25, AOI=150]. Realistic chats:
  20% users, one chat per 200–800 ticks per user, ~8–10 speakers/tick (measured
  `ingress_chats` 6,902 over 700 ticks ≈ 9.9/tick). Each partition is ~3
  comparisons on a 10-element vector. The magnitude is a hypothesis, but the
  operation count is not.
- **Experiment:** pack-mode A/B, standard 700-tick converge, `total_tick_ms_p50`
  primary, `scan_worker_ms_p50` diagnostic. Optionally add an I1 counter of
  speakers examined.
- **Expected ceiling:** eliminates ~97% of the partition work. If `chat()` is
  4–10% of the post-gating tick, the ceiling is ~4–10%; if it is 1%, the ceiling
  is 1%. Floor is 0 (no regression expected).
- **Invariants/tests:** `chat_from` must be identical in content and order
  (speakers are visited in cell order in both versions). Existing
  `game/tests.rs::chat_speaker_delivered_on_near_tick`; oracle invariants
  (CHAT only from known, INFO/LEAVE bookkeeping); a new equivalence test comparing
  the single-range filter against brute-force `bbox && in_disc` over randomized
  speaker lists and viewer positions.
- **Regression risks:** none semantic. A huge speaker list would make the
  bbox range iterate speakers outside the disc, but each is rejected by
  `in_disc`; the previous version did the same per row.
- **Independent of E2.4/sender:** yes. **Rough size:** ~30 LOC.

### A2. Per-cell `prev4` AABB short-circuits in survey classification (TESTED: NO-WIN)

> **Result (2026-12-22, L1, `751ac1b`): `NO-WIN`.** `scan_worker_ms_p50`
> 144.343 → 145.029 ms (+0.475%), `total_tick_ms_p50` guard −1.006%, signs 1/6,
> between-run CV 4.22/3.04% (valid), drift 0 (`e3-5-prev-aabb-verdict.json`).
> Do not re-promote this design without a materially different hypothesis; the
> rest of this section is the original hypothesis, kept for the record.

- **Where:** `crates/server/src/game/cells.rs::cell_survey` (lines 82–297);
  metadata from `grid.rs` Step 5 (`cell_prev4_aabb`, `cell_max_join`,
  `cell_fl`).
- **Change [HYPOTHESIS]:** `cell_prev4_aabb[cell]` is the exact AABB of the
  cell's members at `tick-4`. It is valid only when `fast_prev` (delta == 4 and
  tick ≥ 4). Three uses:
  1. **LEAVE ring** (`near_now2 > AOI2`, `fast_prev`, `!window_chat`): if
     `box_near2(aabb, pvx, pvy) > AOI2`, no member was inside the disc at
     `prev_t`, so no LEAVE can be owed → return. Skip the per-entity loop.
  2. **INSIDE_NOW bulk** (`far_now2 <= AOI2`, old-gen, no bob, `fast_prev`,
     `!window_chat`): if `box_near2(aabb, pvx, pvy) > AOI2`, every member is
     new → push the whole-cell span and every member (except self) into
     `enters` without the id/disc test.
  3. **PARTIAL perimeter** (`fast_prev`): if the AABB is entirely outside, the
     `prev` mask is 0 without computing the prev distance (scalar path sets
     `in_prev=false`; SIMD can take a scalar branch or a flag).
- **Why:** ~1.16M exact `in_prev` tests/tick. The AABB decision is one box test
  per cell (~200 cells × 5k survey viewers ≈ 1M box tests) and can eliminate a
  fraction of the 1.16M entity tests. During convergence (the peak) cells that
  were just entered have their prev AABB outside, so the peak phase benefits
  most. Magnitude unmeasured.
- **Experiment:** pack A/B standard converge; `scan_worker_ms_p50` primary (or
  `total_tick_ms_p50` with scan as guard); I1 counters for cells resolved per
  branch.
- **Expected ceiling:** bounded by the resolved fraction × the eliminated
  per-entity test. If 30% of prev tests vanish, ~0.35M tests/tick.
- **Invariants/tests:** all six oracle invariants; a new unit test that runs the
  fast and scalar classification on the same random world and asserts identical
  `Tl` outputs (spans, enters, leaves, bobs) for every cell; determinism.
- **Regression risks:** (a) using a stale AABB for empty cells — the occupancy
  check must come first; (b) using the AABB when `fast_prev` is false (first
  survey after join, delta 1–3) — must be gated; (c) chat-introduced entities can
  be owed a LEAVE even when the prev AABB is outside, so branches 1 and 2 must
  require `!window_chat` (the exact per-viewer flag from `3b058bd`).
- **Independent of E2.4/sender:** yes. **Rough size:** ~80–120 LOC.

### I1. Bench-only sub-phase counters

- **Where:** bench-gated counters in `crates/server/src/game/aoi.rs` (chat,
  dead, cells visited, prev tests, SIMD vs scalar perimeter, enters/leaves),
  surfaced through `crates/server/examples/bench_v2/{sink.rs,metrics.rs}`.
- **Change [HYPOTHESIS]:** sample (1/16 viewers) and accumulate nanoseconds for
  `chat()`, `dead()`, and the survey classification branches, plus counts.
- **Why:** A1, A2, A8, A9 currently have no measured share. Optimizing an
  unmeasured 1% is worse than not doing it. The chat-window result itself shows
  how large an unmeasured per-viewer loop can be.
- **Experiment:** no A/B; an overhead gate (≤1% on `total_tick_ms_p50`, sampled)
  and then a baseline profile table.
- **Expected ceiling:** information only.
- **Invariants/tests:** only compiled with `feature = "bench"`; zero production
  diff; deterministic counters for a fixed seed.
- **Regression risks:** timer overhead if unsampled.
- **Independent:** yes. **Rough size:** ~120 LOC.

### A3. Occupancy bitset for the cell loop

- **Where:** `Grid` (`crates/server/src/game/types.rs:167`), `encode_and_grid`
  (`grid.rs`), the cell loop in `build_view` (`aoi.rs:313–315`).
- **Change [HYPOTHESIS]:** add `occupied: Vec<u64>` (160,000 bits = 20 KB).
  Clear and set from `dirty` once per tick (≈7k sets). In the scan, test the bit
  before reading `cells[cell].count(gen)`.
- **Why:** the scan touches ~1.2M cell metadata entries per tick
  (5k survey × ~200 + 15k near × ~13). `CellMeta` is 16 B over 2.56 MB, larger
  than L2; the bitset is 20 KB and L2-resident. Replacing a random 16 B load from
  a 2.56 MB array with a bit test from 20 KB can only help if those loads miss.
  That is the hypothesis to test.
- **Experiment:** pack A/B; `grid_ms_p50` must not regress >2%, `total_tick_ms_p50`
  and `scan_worker_ms_p50` decide.
- **Expected ceiling:** the L2-miss fraction of the 1.2M touches; plausibly
  2–5% of the tick, possibly 0.
- **Invariants/tests:** in debug builds assert `bit == (count(gen) > 0)` for every
  cell after encode; oracle; a wrap test (generation wrap) already exists
  (`tests.rs::gen_wrap_restarts_at_one_and_counts_both_cells`).
- **Regression risks:** per-cell bit arithmetic can cost more than a hot
  `CellMeta` load when the working set is already cached. The A/B decides; do
  not assume a win.
- **Independent:** yes. **Rough size:** ~60–100 LOC.

### A4. Hoist the grid invariant check out of every viewer

- **Where:** `aoi.rs::build_view` assert (lines 229–236).
- **Change [HYPOTHESIS]:** it evaluates a 10-term `&&` chain for every viewer
  (200k comparisons/tick). Maintain `Grid::hot_len` (the minimum payload length)
  when arrays are resized, assert `hot_len >= items.len()` plus the one
  `slot_to_grid` bound, or move the full check to the fanout entry (once per
  tick) and keep a `debug_assert!` in `build_view`.
- **Why:** pure overhead, no semantic value in steady state.
- **Experiment:** pack A/B; expected ≤0.5%.
- **Expected ceiling:** ~0.5% of the tick.
- **Invariants/tests:** a shortened public array must still panic before any
  unchecked read (add a `#[should_panic]` test with a shrunk `px`).
- **Regression risks:** weakening the safety net if the check is removed
  entirely. Keep an equivalent check.
- **Independent:** yes. **Rough size:** ~20 LOC. (Also remove the dead `FL_DUE`
  computation in `grid.rs:293` and the write-only `active_bobbers`; they are
  cleanup, not performance.)

### A6. Phase-aware LPT cost

- **Where:** `fanout.rs::build_work_units` (line 38), `grid.rs` work-unit scratch,
  `views[v].phase` and `slot_cell` from `encode_and_grid`.
- **Change [HYPOTHESIS]:** LPT sorts cells by occupancy only. A survey viewer
  costs ~5–10× a near viewer. Count survey viewers per cell during encode
  (`(tick & 3) == view.phase`) and sort by `len + C * survey_count` (or a
  two-wave dispatch: survey-heavy units first).
- **Why:** tail stragglers set p99 and the 5 s peak; E3.2 only tested occupancy
  LPT variants, not phase-aware cost.
- **Experiment:** pack A/B; `fanout_pack_ms_p99` / `pack_worker_ms_max` primary,
  p50 guard.
- **Expected ceiling:** tail only; 2–5% p99 if imbalance is real.
- **Invariants/tests:** work units remain a gap-free partition of `dirty` cells,
  ≤64 viewers, deterministic; oracle.
- **Regression risks:** the extra per-tick counting pass costs as much as it
  saves; E3.2 evidence is a warning.
- **Independent:** yes. **Rough size:** ~100 LOC.

### A8. Dead-ring work: measure first, then prefilter/index

- **Where:** `aoi.rs::dead` (lines 199–208), `history.rs::dead_was_known`
  (line 111), `dead_ring` in `types.rs`.
- **Change [HYPOTHESIS]:** with churn, ~50 tombstones/tick × 5k survey viewers =
  ~250k `dead_was_known` calls/tick, each doing an id compare and a disc test
  (plus ring gathers for new players and `chat_introduced`). First measure with
  I1. If it matters: (a) precompute a per-tombstone prev AABB/id and reject with
  one box test; (b) attach tombstones to their cell and test them during
  `cell_survey` so only viewers whose scan covers that cell see them; or (c) a
  per-tick tombstone bounding box for an O(1) reject when the whole set is far.
- **Why:** it is O(dead × survey_viewers), unlike most work which is O(area).
- **Experiment:** pack A/B; `scan_worker_ms_p50`; I1 counters for dead calls and
  accepted leaves.
- **Expected ceiling:** the dead() share; unknown today.
- **Invariants/tests:** oracle invariant 5 (missing LEAVE within 4 ticks) is the
  exact guard; determinism.
- **Regression risks:** changing when a LEAVE is emitted; oracle catches.
- **Independent:** yes. **Rough size:** ~200 LOC.

### A5. Hot-field layout (pair/interleave arrays)

- **Where:** `Grid` arrays (`types.rs:179–189`), `grid.rs` Step 4, `cells.rs`,
  `simd.rs`.
- **Change [HYPOTHESIS]:** the per-entity loop touches `px, py, prev4_x,
  prev4_y, prev4_id, gid, fl, join_tick` = up to 8 streams. Interleave
  `(prev4_x, prev4_y)` as `[f32;2]`, or `(prev4_id, gid)` as `[u32;2]`, or
  `(px, py)` as `[f32;2]` for the scalar paths.
- **Why:** fewer streams and better locality per entity. Hardware prefetchers
  already handle ~8 sequential streams, so the expected gain is small and could
  be negative.
- **Experiment:** pack A/B; oracle; SIMD bit-identical tests.
- **Expected ceiling:** unknown, possibly 0.
- **Invariants/tests:** `simd.rs` masks must remain bit-identical to scalar
  (existing tests); oracle.
- **Regression risks:** SIMD loads assume contiguous `f32` lanes; an interleaved
  layout needs deinterleave shuffles and risks subtle lane-order bugs. Do not
  interleave arrays used by SIMD without a bit-exact test.
- **Independent:** yes. **Rough size:** 150–300 LOC (probably split).

### A7. Mask-run span emission

- **Where:** `cells.rs` SIMD LEAVE_ONLY / PARTIAL loops; `aoi.rs::push_span`.
- **Change [HYPOTHESIS]:** instead of `push_span(k, k+1)` per set lane, derive
  contiguous runs from the mask and push one span per run.
- **Why:** fewer span entries and fewer coalescing checks. Expected small.
- **Experiment:** pack A/B plus a span-count counter.
- **Expected ceiling:** <1%.
- **Invariants/tests:** spans must stay ascending and gap-free per run; oracle.
- **Regression risks:** ordering bugs; low.
- **Independent:** yes. **Rough size:** ~60 LOC.

### 3.2 Shared invariants and oracle plan for every AOI idea

- Run `cargo test --release -p tide-server` including
  `game/oracle_tests.rs::zero_set_visibility_oracle` (400 players × 80 ticks,
  5%/tick churn with slot reuse, chat traffic, 6 invariants).
- Add a fast-path equivalence test for each new branch: same world, run the new
  branch and the scalar reference, assert identical `Tl`
  (`enters`, `leaves`, `state_spans`, `bobs`, `chat_from`).
- Keep the emitted order deterministic: entities are visited in ascending
  grid-order `k`, rows ascend, spans coalesce forward only. Any reordering is a
  wire-format change, not an optimization.
- A/B with ABBA pairs ≥3, CV <5% (powersave), guard `total_tick_ms_p50`
  regression ≤2%, drift `avg_payload_bytes_per_player_s,avg_neighbors` ±3%.
  The chat-window r1 result is a reminder that a 40% median with 11% CV is
  INCONCLUSIVE: the r2 PASS came from a clean rerun, not a lowered threshold.
  Collect more pairs or a quieter host before claiming a win.

---

## 4. UDP TX/RX pipeline

### 4.1 Current shape

- TX: fanout workers pack per viewer (`tx.rs::send_tick`), then either send
  inline with `sendmmsg`/GSO (`send_batch`) or, in sender mode, enqueue
  `TxBlock`s into per-port bounded queues (`txmode.rs::enqueue/handoff`) drained
  by sender threads (`tx/sender.rs`). Inline is the default.
- RX: `min(ports, 2)` epoll threads, `recvmmsg` batches of 128, 4 batches per
  socket per round (`rx.rs`), then hash lookup + per-session mutex
  (`session.rs::on_datagram`).

### 4.2 What E2.4c actually showed

- **Pack mode:** sender mode adds a queue round-trip and measured **+1.72%**
  `total_tick_ms_p50` (30.35 → 30.88), CV 5.63% → INCONCLUSIVE. Pack mode has no
  kernel send, so there is nothing to offload: this is expected and is not a
  sender verdict.
- **Send-null (sender stub):** fanout p50 **127.3 → 63.7 ms** because kernel
  sends leave the workers. But the queue dropped ~20% of blocks and logged
  26.5M backpressure events. The stub drains only every 16th viewer, and the
  per-port queue holds 32 blocks, so a whole tick's ~1,250 blocks/port cannot be
  buffered. That is a sizing/drain problem, not a send-speed problem.
- **Production sender threads** have unit tests but no throughput bench.

### U1. Real sender-thread bench + queue sizing sweep (prerequisite)

- **Where:** `crates/server/examples/bench_v2/` (B6 sender-send wiring),
  `udp/txqueue.rs`, `udp/txmode.rs`, `udp/tx/sender.rs`.
- **Change [HYPOTHESIS]:** wire a runnable sender mode into `bench_v2` that
  starts the production `SenderPool` on loopback discard sinks, then sweep
  `TIDE_TXQ_DEPTH {4,8,16,32,64}`, `TIDE_TX_BATCH {64,128}`, senders {2,4}.
  Measure per-port high-water, dropped blocks, send-worker time, fanout, total,
  and delivered/segments (the existing `receiver_ok` validity rule).
- **Why:** this is the only way to know whether sender offload helps on the
  official box; E2.4c cannot answer it.
- **Experiment:** ABBA pairs of inline-send vs sender-send at the same players,
  plus a one-variable depth sweep.
- **Expected ceiling:** removing 5–12 ms of send from the peak tick on the
  official box (plan 02). Locally, 4 cores are shared by workers + senders, so
  expect a much smaller or negative delta.
- **Invariants/tests:** per-port FIFO, reliable resend/ack, `checked_out == 0`
  after shutdown, `recycled == dequeued`, byte-identical payloads, no slow
  kicks, receiver loss ≤0.1%.
- **Regression risks:** queue memory (`depth × block_bytes × ports`; at depth
  64 and 56 KB blocks that is ~57 MB worst case), added latency, and the
  currently observed drop policy.
- **Independent of E2.4/sender:** no (it is the sender stack). **Rough size:**
  ~300 LOC bench plumbing.

### U2. Drop-oldest backpressure policy

- **Where:** `udp/txmode.rs::enqueue_move/enqueue_copy`, `udp/txqueue.rs::try_push`.
- **Change [HYPOTHESIS]:** when the queue is full or the pool is exhausted, pop
  the oldest queued block, recycle it, and retry the push (count both events).
  Today the *newest* block is dropped.
- **Why:** STATE is a snapshot: the newest data is the most useful. Reliable
  frames retry after `RESEND_TICKS` either way. Dropping the oldest should
  reduce staleness at the same drop rate.
- **Experiment:** the U1 bench; metrics: dropped blocks, average tick lag of
  delivered STATE, resend count, fanout. Compare against drop-newest.
- **Expected ceiling:** same throughput, fresher delivery; possibly fewer
  effective losses.
- **Invariants/tests:** surviving blocks preserve per-client FIFO; reliable
  frames still retry; no block leak; `ooo` reassembly already tolerates
  reordering on the client side.
- **Regression risks:** a reliable frame in a dropped oldest block is delayed by
  up to `RESEND_TICKS`; per-client latency could rise.
- **Independent:** no. **Rough size:** ~80 LOC.

### U3. Zero/low-code TX micro-sweeps

- **Where:** `bench_v2` flags/env only: `--ports {4,8,16,32}` in
  `--mode inline-send`, `TIDE_FLUSH_BATCH {8,16,32,64,128}`,
  `MAX_SEGS` 40 → 64 (`udp/tx.rs:153`) in a separate code PR if the sweep
  motivates it.
- **Change [HYPOTHESIS]:** find the best port count and `sendmmsg` batch on the
  full-send path. Exp 0027's `bench_tx` sweep found batch 32 best locally
  (68.6/64.4/56.3/62.9 ms at 1/8/32/128); ports were never swept.
- **Why:** zero code, direct measurement of syscall/staging overhead.
- **Experiment:** one-variable sweeps, 3 pairs each, `fanout_full_ms_p50`,
  `flush_ms`, `send_calls`, `segments`, validity via receiver loss.
- **Expected ceiling:** a few % of the full-send tick.
- **Invariants/tests:** bytes/segments identical across ports; receiver valid.
- **Regression risks:** none (configuration only).
- **Independent:** yes for inline-send. **Rough size:** 0–5 LOC.

### U4. RX scaling and session-lookup cost

- **Where:** `udp/session.rs::start` (lines 147–184, `num_rx = nports.min(2)`),
  `udp/rx.rs` (`RX_BATCH`, budgets), `IoThread::on_datagram`.
- **Change [HYPOTHESIS]:** make RX threads configurable {2,4}; try `RX_BATCH`
  256; optionally a small per-socket session cache or a precomputed hash key in
  the session map. Measure RX CPU per datagram and drop/latency counters.
- **Why:** the target has 8 vCPU; 2 RX threads each own 8 ports and do a hash
  lookup + session mutex per datagram (~1.2M datagrams/s at 20k, ~1.8M/s at
  peak). This is invisible in the pack bench (`rx_threads=0`).
- **Experiment:** needs real client traffic (bots) or a new RX microbench;
  counts per thread, inbox depth, input latency. Not a pack-mode experiment.
- **Expected ceiling:** unknown; only relevant if RX is a bottleneck.
- **Invariants/tests:** fairness budget unchanged, no session leak, `check`
  25/25 both terrains.
- **Regression risks:** more threads competing with fanout on 8 vCPU.
- **Independent:** no. **Rough size:** ~150 LOC.

---

## 5. Simulation, world, map, memory, multicore

Phase shares say where not to spend: `sim_ms` 0.37 ms (0.9%), `grid_ms` 1.26 ms
(3.0%, and exp 0036 explicitly closes grid/history optimization). The remaining
big lever outside AOI/TX is the **convergence peak**, which is a world/map shape
property, not a per-tick loop.

### S1. Peak-flattening map candidates

- **Where:** `data/archipelago_terrain.txt` (data), `crates/common/src/archipelago.rs`
  (generator constants), `crates/common/examples/gen_archipelago.rs`; bench via
  `bench_v2 --terrain <candidate>` (the realistic workload already steers
  converge Swarmers with a BFS `Field`, `workload.rs::flow/follow`, so a walled
  map can be measured today); chase check via the bot runner.
- **Change [HYPOTHESIS]:** generate 3–5 map variants that desynchronize arrival
  at the hotspot (asymmetric gates, staggered channels, choke points) while
  keeping 9 atolls, the free-3/hotspot-2 rules and the same theme.
- **Why:** the official 19k run is steady-healthy (35–37 ms fanout) but peaks at
  47.3 ms average / 53.8 ms worst and 2.01 GB/s during the ~30 s convergence
  spike; 20k fails there, not in steady state. Flattening the peak is the most
  direct way to raise the hold ceiling.
- **Experiment:** pack standard converge A/B current vs candidate; primary
  `window5s_peak_fanout_ms_max` or `peak_bytes_per_player_s`, guard steady
  bytes/neighbors; then `chase-hold` on seeds 42/567781045/1337 requiring ≥65%
  within 1.5 r **per period**; then `TerrainMap::validate()` and 1000-seed
  `HotspotPath` fallback stats.
- **Expected ceiling:** ≥15% peak reduction is the plan target; realistically
  0 if the crowd still converges in one wave.
- **Invariants/tests:** every map rule, hotspot lands on legal cells, identical
  bot/human code path, no bot special-casing.
- **Regression risks:** chase rule failure, client rendering mismatch, and the
  bench flow-field not matching real bot kinematics (E4.1 fidelity).
- **Independent:** yes (pack mode). **Rough size:** data + ~200 code LOC.

### S2. `TIDE_REBASE_TICKS` × `TIDE_SHED` sweep

- **Where:** `game/types.rs::rebase_ticks/shed_on`, `game/pacing.rs`.
- **Change [HYPOTHESIS]:** sweep `{1,2,4}` × `{0,1}` on `--profile paced`.
  Rebase is what turned one late tick into a ~100 ms apparent p50 on the
  official 20k run; a lower threshold drops backlog sooner, a higher one avoids
  schedule shifts.
- **Experiment:** paced 20k × 120 ticks, ABBA; real late ticks, 5 s window late,
  rebases.
- **Expected ceiling:** late-tick tail, not throughput.
- **Invariants/tests:** `TickPacer` production vectors unchanged (they are
  tested in `pacing.rs`).
- **Regression risks:** interpretation is hard because the bot measures jitter
  against a rolling best schedule; local paced runs are topology-limited.
- **Independent:** yes. **Rough size:** 0 LOC (env only).

### M1. Budget sweep on an 8-vCPU target

- **Where:** `main.rs` `--workers/--senders/--ports`, `udp/session.rs::num_rx`,
  `bench_v2` topology flags.
- **Change [HYPOTHESIS]:** on a real 8-vCPU host sweep workers {4,6,8}, senders
  {0,2,4}, RX {2,4}, ports {8,16}. Production defaults workers = 8, bench
  defaults to 4: the local evidence is not the production topology.
- **Why:** 8 vCPU = 4 physical cores with SMT; scan is memory-bound and may not
  scale 2×. `parallel_efficiency` (0.97–0.98 on 4 cores) will expose SMT
  inefficiency.
- **Experiment:** `--core-budget matched`, pack and inline-send, ABBA.
- **Expected ceiling:** 5–10% from a better worker/RX/sender split if any.
- **Invariants/tests:** none beyond the existing topology unit tests.
- **Regression risks:** oversubscription; always record `topology_limited`.
- **Independent:** partly (pack modes; sender modes need U1).
- **Rough size:** 0 LOC.

### P1. Reuse broadcast chunks across ticks

- **Where:** `game/fanout.rs::fanout_with_sink` (`chunk_broadcast`),
  `udp/pack.rs::chunk_broadcast`.
- **Change [HYPOTHESIS]:** keep the last broadcast byte string and its chunked
  `Arc` vector; rebuild only when `bcast` changed.
- **Why:** allocation/copy per tick, but broadcast is small or empty in
  archipelago mode (`S_WORLD` suppressed). Low value.
- **Expected ceiling:** <1%.
- **Invariants/tests:** chunk contents identical; bench allocs/tick.
- **Regression risks:** stale chunks if not invalidated; low.
- **Independent:** yes. **Rough size:** ~30 LOC.

### P2. Keep-radius hysteresis (155)

- **Where:** `game/types.rs` (AOI), `history.rs`/`cells.rs` exact `in_prev`
  tests, `aoi.rs` leave radius.
- **Change [HYPOTHESIS]:** keep an entity "known" until it is 155 away (the core
  `aoi_keep`), instead of dropping at 150. STATE is still only sent inside 150,
  so the neighbor count does not grow; only INFO/LEAVE churn falls (currently
  ~49k each per tick).
- **Why:** fewer boundary flaps. But the prev scan disc grows from 170 to 175
  (≈6% more cells) and INFO/LEAVE are only ~2% of bytes. The old exp 0003 chose
  150 in the per-viewer-set design; the zero-set tradeoff differs, but the
  expected value is small.
- **Experiment:** pack A/B; enters/leaves, scan, total, bytes.
- **Expected ceiling:** ~1–2% of bytes saved, partly offset by scan.
- **Invariants/tests:** "never >155", near every tick, far every 4 ticks. The
  current oracle invariant 5 re-validates at 150 within 4 ticks; testing this
  idea requires an explicit, documented oracle change to 155 semantics. That is
  a contract-reading change, not a free optimization.
- **Regression risks:** medium (oracle semantics, stale entities).
- **Independent:** yes. **Rough size:** ~40 LOC.

---

## 6. Protocol / serialization / packing

The core wire format is frozen: 13-byte STATE records (`u32 id, f32 x, f32 y,
u8 flags`), per-frame headers, INFO with a name, LEAVE with ids. There is no
protocol-compatible way to compress STATE or change its cadence:
`docs/CORE.md` requires near (≤50) every tick and far (≤150) at least every
4th tick; the current design already sends far exactly every 4th tick and near
every tick. The 4-tick survey is also what the 8-row history proofs rely on.
That is why the protocol section contains only P1 (broadcast reuse) and P2
(hysteresis) above, and why "update compression" is in the do-not-pursue list.

Packing micro-notes (not worth a PR on their own): the Packer already streams
STATE records directly from grid spans with one copy; the final segment is not
padded; `TICK_END` is 21 B per viewer; LEAVE is batched to 300 ids per datagram.

---

## 7. What NOT to pursue, based on evidence

| Idea | Why not |
|---|---|
| Cell size 32 u (or larger) | E3.1: `scan_worker_ms_p50` −0.26% → NO-WIN. 25 u stays. |
| LPT / work-unit size variants | E3.2: `fanout_pack_ms_p99` +0.21% → NO-WIN. |
| More SIMD (NEAR, INSIDE_NOW) | E3.3: window mean fanout −2.98% (0/4 signs) → NO-WIN. Extend SIMD only if I1 shows a new hot scalar loop. |
| Grid/history metadata pass | Exp 0036: `grid_ms` is 3.55% of the tick, below the 10% gate; historical max 5.72%. |
| Socket-level `UDP_SEGMENT` GSO | E2.1: −1.28% `send_tick` p50 ≪ 5% gate; candidate reverted. |
| `SO_SNDBUF`/sysctl changes without drops | Official 19k run: `udp-tx-drops 0`, ENA allowance counters 0. Nothing to fix. |
| Bigger `sendmmsg` batches blindly | Exp 0027 sweep: batch 128 was worse than 32 locally (62.9 vs 56.3 ms). Sweep, don't assume. |
| Mid-ring / update-compression cadence (50–150 u every 2 ticks) | Needs a scan of the annulus on non-survey ticks (the zero-set design has no per-viewer set), likely >500 LOC, and changes client update semantics. The far rule already permits 4-tick cadence. |
| Hysteresis without an oracle-semantics change | Invariant 5 currently requires re-validation at 150 within 4 ticks; P2 is only meaningful if that reading is explicitly changed. Ceiling ~1–2%. |
| Optimizing `simulate` movement | `sim_ms` 0.37 ms = 0.9% of the tick. |
| Spawn stratification | Uniform spawn density is already low; the binding phase is convergence at the hotspot. |
| Kernel bypass / AF_XDP / DPDK / raw sockets / custom qdisc | Fair-play rules forbid it. |
| Bot special-casing | Fair-play rules forbid it. |
| Sender-mode conclusions from pack mode | Pack mode never enters the TxQueue; E2.4c's +1.72% is expected overhead, not a sender verdict. |

---

## 8. Suggested order

1. **I1** (instrument) and **A1** (chat single-range) in parallel; A1 is small and
   provably equivalent.
2. **A3** (occupancy bitset); keep only if the A/B is positive. **A2** was tested as
   L1 and rejected (`NO-WIN`), so it is not in the sequence.
3. Re-baseline. If scan is still dominant, **A6** or **A8** based on I1's shares.
4. In parallel, **U3** (no-code TX sweeps) and **U1** (real sender bench) if the
   sender stack is in scope; **S1** (map) if the peak is the target.
5. **M1** whenever an 8-vCPU host is available; treat local 4-core numbers as
   relative only.

Every AOI PR must include the oracle and a fast-path equivalence test. Every TX
PR must state whether its evidence is pack, inline-send, or sender-send, and
must not present one as another.

---

## Appendix A. Commands

Pack-mode A/B (the pattern used for the recent rebench):

```bash
BASE=/tmp/opencode/rebench/bins/baseline-bench_v2
CAND=/path/to/candidate-bench_v2
TERRAIN=data/archipelago_terrain.txt
LOCK=/tmp/opencode/mmo-cpu-bench.lock
COMMON="--profile standard --mode pack --terrain $TERRAIN --seed 42 --warmup 40 --ticks 700 \
        --scenario converge --workload realistic --json"
flock $LOCK bash research/bench/cpu_ab.sh --pairs 3 --out-dir /tmp/opencode/rebench/runs-cpu/<name> \
  --baseline-cmd  "taskset -c 0-3 $BASE $COMMON > \"\$CPU_AB_OUT\"" \
  --candidate-cmd "taskset -c 0-3 $CAND $COMMON > \"\$CPU_AB_OUT\"" \
  --primary total_tick_ms_p50 --direction lower --min-improvement-pct 5 \
  --guard-metric total_tick_ms_p50 --guard-max-regression-pct 2 \
  --cv-metric total_tick_ms_p50 --governor powersave \
  --drift-metrics avg_payload_bytes_per_player_s,avg_neighbors \
  --out /tmp/opencode/rebench/<name>-verdict.json
```

Zero-code full-send sweeps:

```bash
for P in 4 8 16 32; do
  taskset -c 0-3 target/release/examples/bench_v2 --profile standard --mode inline-send \
    --ports $P --terrain data/archipelago_terrain.txt --seed 42 --json > /tmp/opencode/rebench/ports-$P.json
done
for B in 8 16 32 64 128; do
  TIDE_FLUSH_BATCH=$B taskset -c 0-3 target/release/examples/bench_v2 --profile standard \
    --mode inline-send --terrain data/archipelago_terrain.txt --seed 42 --json > /tmp/opencode/rebench/batch-$B.json
done
```

Sender-stub depth sweep (until U1 exists):

```bash
for D in 4 8 16 32 64; do
  TIDE_TXQ_DEPTH=$D taskset -c 0-3 target/release/examples/bench_fanout --players 20000 --workers 4 \
    --terrain data/archipelago_terrain.txt --seed 42 --ticks 200 --warmup 20 --scenario converge \
    --mode send-null --tx-mode sender --json > /tmp/opencode/rebench/txq-$D.json
done
```

## Appendix B. File/function index

| Area | File | Symbols |
|---|---|---|
| AOI scan | `crates/server/src/game/aoi.rs` | `Viewer`, `push_span`, `push_span_cell`, `chat`, `dead`, `build_view`, `row_range` |
| Cell classification | `crates/server/src/game/cells.rs` | `cell_first`, `cell_near`, `cell_survey` |
| History/exactness | `crates/server/src/game/history.rs` | `in_disc`, `spawned_after`, `entered_near`, `chat_introduced`, `alive_known`, `dead_was_known`, `box_near2`, `box_far2` |
| Grid | `crates/server/src/game/grid.rs` | `encode_and_grid` (Steps 1–5) |
| Types | `crates/server/src/game/types.rs` | `Grid`, `CellMeta`, `View`, `FanCtx`, `Tl`, constants |
| SIMD | `crates/server/src/game/simd.rs` | `level`, `masks_both`, `mask_prev` |
| Fanout | `crates/server/src/game/fanout.rs` | `build_work_units`, `fanout_with_sink`, `FanSink`, `ProdSink` |
| TX | `crates/server/src/udp/tx.rs`, `tx/sender.rs`, `txqueue.rs`, `txmode.rs` | `send_tick`, `send_batch`, `flush_workers`, `Drain::drain_once`, `TxQueue`, `enqueue`, `handoff` |
| Pack | `crates/server/src/udp/pack.rs` | `Packer`, `push_state_slice`, `push_state_spans`, `chunk_broadcast` |
| RX | `crates/server/src/udp/rx.rs`, `session.rs` | `drain_sock`, `IoThread::run`, `on_datagram`, `start` |
| Bench | `crates/server/examples/bench_v2/*`, `bench_fanout/*` | `PackSink`, `FullSendSink`, `Workload`, `scenario` |
| Oracle | `crates/server/src/game/oracle_tests.rs` | `zero_set_visibility_oracle` (6 invariants) |
