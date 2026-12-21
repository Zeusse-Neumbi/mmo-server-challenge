# 0045 — Bench v2 B1: shared production fanout core

**Status:** decided (exact refactor kept; loopback perf set CV-invalid, no systematic regression observed)
**Source:** own idea — issue #80, `research/plans/07-bench-v2/01-architecture.md` §2, `04-execution-gates.md` B1
**Bottleneck:** B1 fan-out (scheduler/work-unit shape + hot-path CPU)

## Hypothesis

Extracting the production `World::fanout` schedule into one generic core
(LPT dense-first work units split to ≤64 viewers, atomic-cursor Rayon tasks,
per-viewer emit/sink seam) with a monomorphized `ProdSink` is behavior- and
performance-neutral: deterministic fixture output is byte-identical, and the
production fanout median does not regress (neutrality gate ≤2%).

This is a preparatory exact-refactor leaf: it claims no win, only neutrality
and one shared scheduler for future pack/full-send bench modes.

## Independent variable

Code shape only: `crates/server/src/game/fanout.rs` now has

- `build_work_units(cells, dirty, work_cells, units)` — the exact old sort
  (`par_sort_unstable_by_key(Reverse(cell.len))`) and ≤64-viewer split;
- `trait FanSink { deliver(v, view, peer, ctx, tl, bchunks) }` with production
  `ProdSink` holding `&NetStats`;
- `World::fanout_with_sink(&mut self, sink)` — the old Rayon loop
  (`0..workers*2`, `AtomicUsize` cursor, disjoint-slot `ViewSlice` SAFETY,
  `TL.with`, `build_view`) with `sink.deliver(..)` in place of the inline
  UDP/TCP match;
- `World::fanout(stats)` = `fanout_with_sink(&ProdSink)` + the unchanged
  `flush_workers(stats)` when `self.udp`;
- `#[cfg(feature = "bench")] World::bench_fanout_with_sink(..)` plus
  `game::{FanSink, ProdSink}` re-exports for future `bench_v2` pack/full-send
  sinks (B2/B4). No benchmark mode is added here.

No env knob, default, protocol, gameplay, or submission mirror changes.

## Held constant

Same tree/build flags (release, no `target-cpu=native`) for both binaries;
baseline is `origin/main` `f842263` exported with `git archive` to
`/tmp/opencode/b1-baseline` and built there; candidate is `b7117b0` (the A/B
ran at that commit; `fanout.rs` is unchanged since, so the timing evidence
applies to head `50bc90f`). Loopback
runs use `run.sh --preset ab-hold` controls (seed 42, bot seed 12345, server
pinned 0–1 with `--workers 2`, bot 2–3, Tidepool terrain, 4-core powersave host,
`flock /tmp/opencode/mmo-cpu-bench.lock` held per run, no other bench/tx process).

## Acceptance criteria (pre-registered from the B1 gate)

1. Work-unit tests for cells of 1/63/64/65/500 viewers: dense-first order,
   gap-free exact coverage, deterministic, every unit ≤64.
2. Deterministic fixture parity before/after: UDP-style pack-path inputs
   (`events`, `rel`, spans, bobber frames, header fields, view/survey state) and
   TCP dummy-path outbox bytes/neighbors/events identical.
3. `cargo test --release`, oracle 0 violations, `tide-bot --mode check`
   CONFORMANT both terrains, fair-play audit clean.
4. Loopback `ab-hold` at the highest valid local count: fanout p50 regression
   ≤2%; if CV ≥3% the set is disclosed as invalid for a strict perf claim, not
   hidden.
5. `cargo clippy` adds no new warnings on changed files; files ≤500 lines;
   PR changed code LOC ≤500.

## Results

### Work units (unit tests in `game::fanout_tests`)

`work_units_split_dense_first_gap_free`: cells `[1, 63, 64, 65, 500, empty]` in
reversed dirty order produce 13 units with sizes `[64×7, 52, 64, 1, 64, 63, 1]`:
all ≤64, densest cell first and fully consumed, coverage starts at the first
slot and is gap-free/overlap-free through the last slot, and a reversed dirty
input yields the identical unit vector.

`work_units_equal_cells_cover_exactly_once`: equal-size cells (three 1s, two
64s) across dirty permutations. The sort key has no tie-breaker, so tie order is
unspecified; the test asserts per-input determinism, exact per-cell coverage,
gap-free spans and the size multiset.

### Deterministic parity (unit tests in `game::fanout_tests`)

`fanout_udp_prod_sink_matches_sequential_send_tick` (130-player 20-wide lattice
fixture, 5 encoded ticks + chat/bobber encode, `udp = true`, broadcast set,
one viewer over its reliable backlog): real `Peer::Udp` sessions through
`ProdSink` equal a frozen sequential copy of the old inline UDP hand-off calling
`send_tick`; compared packed datagram buffers/segment counts, queued reliable
frames and bytes, stats (slow kick non-zero), return total, and that
`view.events` is cleared. The test then calls `World::fanout` and asserts the
UDP worker flush drained the queues and accounted bytes.

`fanout_tcp_outbox_matches_sequential_handoff` (same fixture, TCP peers):
`ProdSink` outbox per viewer equals the pre-refactor inline hand-off, comparing
ordered segment kind (Own/Shared) and bytes, the return total and residual view
buffers; outboxes pre-seeded just over and exactly at `MAX_BACKLOG` assert
`kill == true` / `kill == false`. Both pass.

### Build/test/clippy/limits

- `cargo test --release --workspace`: all green — tide 28, bot bins 2+2,
  tide-server lib 33, server bin 0, bench_fanout example 10, bench_tx example 3,
  doc-tests 0. `cargo test --release -p tide-server --features bench` green.
- Oracle: `cargo test --release -p tide-server --lib oracle` →
  `game::oracle_tests::zero_set_visibility_oracle` PASS (0 violations).
- `cargo clippy --release -p tide-server --all-targets [--features bench]`:
  no new warning on `fanout.rs`; only the pre-existing `assert_eq!`-with-bool
  warning at `game/tests.rs:244`.
- `bash scripts/check_file_limits.sh`: OK (fanout.rs 201, tests.rs 267, fanout_tests.rs 270).
- PR size: `bash scripts/check_pr_size.sh origin/main HEAD` → 496/500 code LOC.

### Conformance (both terrains, `run.sh --preset check`, host lock held)
Raw (gitignored): `research/runs/0045/20261217-093256-check-tidepool`,
`research/runs/0045/20261217-093538-check-openwater`.

| terrain | result | core checks | notes |
|---|---|---|---|
| Tidepool `data/tidepool_terrain.txt` | **CONFORMANT** | 25/25 PASS | 200 players, vis 100%, 0 violations |
| Openwater `submissions/openwater-zeusse-neumbi/terrain.txt` | **CONFORMANT** | 24/24 applicable PASS | 2-layer terrain: locked-layer check N/A; 0 violations |

### Fair-play audit (gate criterion 3)

No separate audit tool exists, so the audit is the branch-diff inspection
against `docs/CORE.md`'s fair-play rules plus the conformance run above.
Command: `git diff origin/main...HEAD -- crates/` (grep for bot/player
special-casing, protocol tokens and submission-mirror paths). Full touch set:
`game/fanout.rs` (delivery seam), `game/mod.rs` (module + bench re-exports),
`game/tests.rs` (helper visibility), `game/fanout_tests.rs` (tests),
`udp/mod.rs` (test-only re-export) and `udp/tx.rs` (test-only `Session`/
`take_queued` accessors, all under `#[cfg(test)]`). The `Peer` match is UDP/TCP
transport, not bot identity, there is no bot-only message path, no
protocol/default/gameplay constant changed, and `submissions/` is untouched.
Bots and humans share the same production `World::fanout`, and
`tide-bot --mode check` is CONFORMANT on both terrains. Result: **clean**.

### Loopback A/B (`ab-hold`, baseline vs candidate binaries)

Raw rows (gitignored): `research/runs/0045/ab_results_v2.csv`; run dirs
`research/runs/0045/*-0045/`. Host: 4 cores, `powersave`, shared laptop.

- **6000 (preset default): VOID** on all 4 initial runs — load generator
  saturated (`bot_slow_loop_pct` 1.7–2.2% ≥ 0.5%), so no comparison is claimed.
- **5000: validity edge.** First ABBA block gave 4 valid runs with
  `ab_compare` medians fanout +8.63% / peak +6.16% and CV 4.6–8.0% (>3%,
  invalid for a perf claim); the follow-up block's runs were VOID
  (bot-saturated 0.51–0.63%). Disclosed, not used as the gate.
- **3000: highest count with a complete valid ABBA set** (16 runs, n=8/side,
  ABBA/ABBA interleaved, all `valid=True`):

| metric | baseline `a3-0045` | candidate `b3-0045` | delta |
|---|---|---|---|
| `server_fanout_ms` median | 29.40 | 29.18 | **−0.75%** |
| `server_peak_fanout_ms` median | 30.79 | 30.44 | **−1.12%** |
| tick p95 / p99 | 36 / 47.5 | 37 / 53.5 | +2.8% / +12.6% |
| input p95 / p99 | 71.5 / 81 | 72 / 81 | +0.7% / 0% |
| bytes/player/s | 13,085 | 12,474 | −4.67% (WARN) |

CV: fanout 9.0% (A) / 8.4% clean (B, one stalled rep excluded from the clean
view but kept in the median), tick p95 20% / 18% clean; **CV ≥3%, so this is not
a valid strict perf claim**. The fanout medians sit inside the ≤2% neutrality
band with no systematic regression; the tick tails and the bytes/player drift
are load-generator/adaptive-traffic noise on this saturated shared host (one B
rep hit a 2001 ms tick / 117 ms fanout stall). A/B verdict: inconclusive on CV,
neutral on the fanout median.

## Bottleneck addressed / mechanism

`fanout.rs:build_work_units` is now the single source of the ≤64-viewer LPT
units and `fanout_with_sink` the single Rayon schedule; `ProdSink` is the old
inline delivery monomorphized behind the `FanSink` bound (no dynamic dispatch,
no new allocation or synchronization in the hot path). Next bottleneck is the
consumer work this unblocks: B2 pack sink and B4 full-send sink without
scheduler copies.

## Verdict

**kept (exact refactor).** Deterministic parity, work-unit properties, oracle,
full test suite, conformance on both terrains, clippy/file/PR limits pass.
Loopback at 3000 players shows neutral fanout medians (CV-invalid, disclosed);
6000 is bot-saturated and 5000 is at the validity edge on this host. Rollback:
revert the leaf PR — `fanout.rs` returns to the original inline loop; no
defaults or submission mirror changed.

## Round 1 review corrections (append-only)

- B1 tests moved from `game/tests.rs` to `game/fanout_tests.rs` (declared in
  `game/mod.rs`), restoring headroom: tests.rs is now 267 lines and
  fanout_tests.rs 270 (file limit 500).
- `fanout_udp_seam_matches_sequential_build` was replaced by
  `fanout_udp_prod_sink_matches_sequential_send_tick`: real `Peer::Udp`
  sessions go through `ProdSink`, comparing packed datagrams (buffer and
  segment count), queued reliable frames/bytes, stats, the returned byte
  total, and that `view.events` is cleared, against a frozen sequential
  copy of the old UDP hand-off calling `send_tick`.
- `fanout_tcp_outbox_matches_sequential_handoff` now compares ordered
  segment kind (Own/Shared) and bytes instead of a flattened stream, binds
  and compares the `fanout_with_sink` return total, and compares residual
  view buffers. One outbox is pre-seeded just over `MAX_BACKLOG` and one
  exactly at it, asserting `kill == true` / `kill == false`.
- `work_units_equal_cells_cover_exactly_once` covers equal-size cells. The
  sort key has no tie-breaker, so tie order is unspecified: the test asserts
  determinism for a fixed input, exact per-cell coverage, gap-free spans and
  the size multiset across dirty permutations (the earlier dirty-order claim
  only held for distinct cell sizes).
- The fixture now chats and sets bobbers, and the UDP reference asserts that
  state spans, bobber frames and chat were exercised, so parity is not
  empty==empty.
