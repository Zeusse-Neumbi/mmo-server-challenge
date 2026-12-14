# 0020 — Step 02b: true zero-set `prev4` AOI (2.3) + spatial LPT direct GSO packing (2.4)

Date: 2026-12-14. Branch `feat/step-02b-zeroset-gso` (Issue #4 PR 2 of 3, `Refs #4`).
All benchmarks serialized on the local 4-core powersave laptop, seed 42.

## What changed

- **Phase 2.3 — true zero-set `prev4` temporal-coherence AOI.** Deleted
  `View.vis`/`vis_new`, `Tl.stamp`, `view.unrel`: per-viewer AOI state is
  now 16 bytes (survey phase + last-survey tick/pos). INFO/LEAVE are
  recomputed exactly from: an 8-tick per-slot position/id ring
  (`hist_x/y/id`, written in `encode_and_grid`), per-slot `join_tick`,
  grid-order `prev4_*` arrays (sequential on the 99.9% delta==4 surveys),
  disconnect tombstones (`dead_ring`, snapshot in `remove_player` before
  slot reuse), and a chat-introduction ring (`chat_ring`: a speaker can
  force an INFO on a near tick without a ≤50u entry; the ring makes that
  introduction recomputable at the next survey/disconnect — without it,
  duplicate INFOs and missing LEAVEs occur, see below). Survey interval
  is fixed at 4 ticks, enter==exit==150u; the `TIDE_SURVEY_EVERY` /
  `TIDE_KEEP_R` env knobs are retired.
- **Phase 2.4 — spatial-order LPT fan-out + per-cell classification.**
  Viewers are scheduled in grid-cell order, densest cells first
  (LPT over the dirty-cell list, lock-free `AtomicUsize` cursor across
  Rayon workers), so same-cell viewers share hot cells and hotspot
  stragglers start at t=0. Per cell: `SKIP`, `INSIDE_BOTH` (bulk span,
  zero per-entity work), `INSIDE_NOW` (bulk span + INFO-only loop),
  `INSIDE_NEAR` (bulk span), `LEAVE_RING`, and exact perimeter loops,
  driven by per-cell `max_join`, `cell_fl` (incl. bobber+changed guard
  so bobber updates stay lossless) and prev4 AABBs maintained in the
  scatter pass. Disc-hugging row ranges avoid bbox-corner cells.
- **Single-copy direct `Packer` + pooled reliable buffers.**
  `Packer::push_state_slice(s)` stream STATE records from grid-order
  spans into datagrams (one copy per record, split by record across
  GSO segments); `push_tick_end` writes TICK_END directly. `send_tick`
  drops `s.st` before streaming; reliable frame bytes copy into pooled
  `SessState.spare_rel` buffers recycled on ack (cap 8). `view.unrel`
  deleted. `bench_fanout` now mirrors this exact path (single-phase
  build+pack in cell order, no per-frame `to_vec()` mirror) and reports
  `"zeroset": 1`. Reused scratch also in the grid counting pass
  (`dirty_parts`) and the minimap rebuild (no per-tick `Vec`).

## Correctness: O(N²) visibility oracle (**0 violations**)

`crates/server/src/game/oracle_tests.rs`: 400 players in a dense
600×600 box, 80 ticks, 5%/tick churn + immediate slot reuse, spawns
near survivors across the 50u/150u bands, ≤5 u/tick movement, and chat
traffic every tick. Ground-truth client view maintained purely from
emitted frames; all 6 invariants (over-share, missed near/far,
STATE-before-INFO, missing LEAVE ≤4 ticks, duplicate INFO) checked
for every pair every tick: **0 violations**
(400×400×80 pair-ticks). The oracle caught two real bugs during
development, both fixed and covered: (1) old-gen near-tick chat
introductions not recorded → duplicate INFO on repeated chats;
(2) chat-introduced entities owed a LEAVE but skipped by the prev4
AABB cell-skip → now guarded by a window-chat/leave-radius condition.
`cargo test --release`: 22 tests pass, zero warnings.
Loopback `tide-bot --mode check` (120 s): **25/25 CONFORMANT** on both
`tidepool_terrain.txt` and `venue_terrain.txt`.

## CPU results vs 0018/0019 (`cpu_bench.sh`, workers 4, venue terrain)

| label | metric | 0018 (v2) | 0019 | 0020 | Δ vs 0019 |
|---|---|---|---|---|---|
| venue-20k-mixed (×3 reps, med) | total_tick_ms_p50 | 69.48 | 70.39 | **~28.9*** | −59% |
| | total_tick_ms_p99 | 83.91 | ~97–114 | **~43.9*** | −55% |
| | fanout_pack_ms_p50 | 68.00 | 69.23 | **~26*** | −62% |
| | grid_ms_p50 | 1.21 | 0.77 | ~1.5 | +95% (see note) |
| | rss_mib | ~1,943 | ~1,508 | **~333** | −78% |
| venue-20k-steady | total p50 / p99 | 71.36 / — | 72.48 / — | 25.5 / 47.3 | −65% p50 |
| venue-20k-transit | total p50 / p99 | 68.41 / — | 68.10 / — | 33.3 / 43.9 | −51% |
| venue-22k-transit | total p99 | — | — | 68.5 | first measurement |
| venue-20k-mixed-allocs | allocs_per_tick | 147† | 8,830† | **8** | gate <20 met |

\* 0020 mixed p50/p99 are medians across 10 reps (3 batches of 3 + 1);
range 20.9–34.4 ms p50 — this powersave laptop varies ±40% run-to-run
(thermal/governor). † 0018/0019 alloc counts included the old bench
harness's per-frame `to_vec()` mirror (see 0019 note); the 0020 bench
mirrors the pooled production path, so the honest comparison is
bench-mode allocs = 8/tick (the bench packs directly into reused
per-slot buffers; production additionally copies reliable frames
into pooled session buffers by design — either way the old
per-frame `to_vec()` churn is gone).

**Gates:** `allocs_per_tick < 20` **met** (8). `total_tick_ms` p50 < 18 /
p99 < 25 on venue@20k mixed **NOT met on this host** (best reps
20.9/36.7; median ~28.9/~43.9) — same host-calibration caveat as
0019's grid gate: ~2.4× faster than 0019 here, and the remaining cost
is dominated by ~73 MB/tick of STATE memcpy + ~2.4M perimeter entity
visits at hotspot density; re-measure on the official box class.
`grid_ms` regressed 0.77→~1.5 ms (history-row write + prev4 scatter
AABB maintenance); it is ~5% of the tick and buys the fan-out win.
Bulk fast paths carry ~65% of sent STATE records (temporary counters,
removed before merge); the rest are perimeter/near visits.

## Loopback (`run.sh`, exp 0020)

- `--preset check` tidepool 200×120s: **CONFORMANT PASS** (fanout 1.35 ms).
- `--preset check` venue 200×120s: **CONFORMANT PASS** (fanout 1.59 ms).
- `--preset ab-hold` openwest 6,000×75s ×2 (`--workers 2`): both reps
  **valid=True, verdict pass**; bot tick p95/p99 = **33/43 ms** and
  **32/39 ms**, input p95/p99 = 74/83 ms, missed/dropped 0.0%.
  Vs 0019 openwest (34/82 and 40/126, rep2 verdict fail): p99 −48%/−69%,
  both reps pass now. Vs 0018 `--senders 0` (27/73): p95 slightly worse,
  p99 much better.

## Notes

- `avg_neighbors` in bench JSON is now STATE records *sent* per tick
  (near ticks send only ≤50u), not the old visible-set size.
- `cpu_results.csv` rows for 0020 record `git_sha=e163f8ca064c` (the
  merge base): `cpu_bench.sh` stamps `git rev-parse HEAD` at run time,
  i.e. before this branch's commit existed; the measured code is this
  commit (plus CodeRabbit follow-up fixes).
- `--mode cpu` keeps its pre-2.4 meaning (no-Packer wire estimate);
  `--mode pack` exercises the direct-Packer path. Gates used `pack`.
- One superseded `p24-venue-20k-allocs` CSV row (allocs=0) came from a
  bench build with a broken snapshot call (caught by a dead-code
  warning, fixed, rerun = 8); the row is left in the append-only CSV.
- Files: `history.rs` (ring proofs/helpers), `cells.rs` (classification
  scans), `ser.rs` (serialization), `fanout.rs` (LPT scheduling) keep
  every `.rs` ≤ 500 lines (`scripts/check_file_limits.sh` passes;
  allowlist still only `web/app.js`).
