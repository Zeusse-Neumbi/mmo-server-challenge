# 0019 — Step 02a: modularize game/udp, quick-win TX (2.1), dirty-cell grid (2.2)

Date: 2026-12-14. Branch `feat/step-02a-quickwins-grid` (Issue #4 PR 1 of 3).
All benchmarks serialized on the local 4-core powersave laptop, seed 42.

## What changed

- **Modularization (Issue #4):** `crates/server/src/game.rs` (2,162 L) split into
  `game/{mod,types,grid,aoi,sim,fishing,tests}.rs`; `udp.rs` (751 L) split into
  `udp/{mod,pack,tx,rx,session}.rs`. Every file ≤425 lines.
  `.file-size-allowlist` now contains only `web/app.js`.
- **Phase 2.1:** TX is always inline (`--senders` accepted, ignored; async
  sender pool + global `RETURNED` mutex deleted); `s.st` dropped before
  `unrel`/`finish`/`tx.push`; `send_batch` stages through a thread-local
  `SendScratch` (zero heap allocs by construction); `flush_batch` default
  8→32 (`TIDE_FLUSH_BATCH`); `recvmmsg` slots reset `msg_namelen`/`msg_len`
  before every call; Exp-0015 `view.set` hash table and dead
  `TIDE_SIMD`/`TIDE_CLASSIFY`/`TIDE_ZEROSET` branches removed (clean
  stamp-based `vis`/`vis_new` AOI; bench JSON `zeroset` key kept, `0` until
  Phase 2.3's true zero-set `prev4`); `FL_CHAT` replaced by
  `grid.chat_speakers` (empty = zero cost, no chat frame dropped) and
  bobbers gated by `FL_BOB`/`active_bobbers` (no `bob[q]` reads when
  nobody is casting).
- **Phase 2.2:** dirty-cell counting sort — generation-tagged packed
  `CellMeta{len,off,cursor,gen}` (16 B/cell), parallel counting by cell
  range, prefix sum over `dirty` only, and one fused pass writing
  contiguous grid-order `px/py/gid/fl/rec` (+ `slot_to_grid`); `build_view`
  reads `&g.rec[k]`. Software prefetch on the serial slot pass;
  reciprocal-multiply `cell_xy`.

## CPU results vs 0018 baseline (`cpu_bench.sh`, workers 4, venue terrain)

| label | metric | 0018 (v2) | 0019 | Δ |
|---|---|---|---|---|
| venue-20k-mixed (×3) | grid_ms_p50 | 1.21 | **0.77** | −36% |
| | total_tick_ms_p50 | 69.48 | 70.39 (med) | +1.3% |
| | total_tick_ms_p99 | 83.91 | ~97–114 | worse (tail noisy) |
| | fanout_pack_ms_p50 | 68.00 | 69.23 (med) | +1.8% |
| | rss_mib | ~1,943 | ~1,508 | −22% (no per-viewer hash set) |
| venue-20k-steady | total p50 / grid | 71.36 / 1.23 | 72.48 / 0.77 | grid −37% |
| venue-20k-transit | total p50 / grid | 68.41 / 1.23 | 68.10 / 0.76 | grid −38% |
| venue-20k-mixed-allocs | allocs_per_tick | 147* | 8,830* | see note |

\* Alloc counts are not comparable across 0018→0019: the Step-01 final
harness (post-CodeRabbit-fix) mirrors production `send_tick`'s per-frame
`to_vec()` copies inside the bench pack closure, which the 0018-recorded
147/tick baseline predates. Production `send_batch` itself allocates
nothing (thread-local `SendScratch`, reused staging vectors); the
remaining bench allocs are the harness's reliable-queue mirroring +
`Packer` buffer reuse model, addressed by Phase 2.4's pooled chunks.

**Grid gate (<0.40 ms): NOT met on this host** — 0.77 ms vs 1.21 baseline.
Phase profile (instrumented, 20k mixed): slot pass ~0.19–0.26 ms,
parallel count ~0.30–0.35, prefix+scatter ~0.13–0.18, fused ~0.19–0.24.
Every variant tried (serial-only, parallel count by slots/cells, atomic
CAS counting, scatter-fused serial) landed 0.76–1.05 ms: on this
powersave laptop (~1.3–2.4 GHz, fan-out evicts caches every tick so each
pass re-streams slot arrays from DRAM) the remaining cost is
DRAM-latency, not the 160k-cell loops (now O(occupied)). The plan's
0.40 ms target appears calibrated to higher-clock hardware; re-measure
on the official box class before Phase 2.3.

Total tick is within noise of baseline (+1.3% median): the mandated
removal of the Exp-0015 hash set costs ≈+3% fan-out (exactly the
0018 zeroset=0 delta), roughly canceling the grid win. Phase 2.3's
true zero-set `prev4` is the intended recovery.

## Loopback (`run.sh`)

- `--preset check` (tidepool): **25/25 CONFORMANT PASS** (grid 0.16 ms,
  fanout 1.26 ms @200 players).
- `--preset ab-hold` openwest 6,000×75s ×2 (`--workers 2`, inline TX):
  both `valid=True`; tick p95/p99 = 34/82 ms and 40/126 ms, input
  p95/p99 = 78/93 ms both reps, bytes ≈18,260 B/p/s. Vs 0018
  `--senders 0` baseline (tick 27/73, input 72/87): slightly worse,
  consistent with the stamp-path fan-out cost above; vs `--senders 2`
  (tick median 82.5/101.5): better p95. Rep 2 verdict fail is the bot's
  tick_p99/missed-tick threshold at this density, valid=True.
- `--preset ab-hold` tidepool 6,000×75s ×2: valid=True but FAIL
  (tick p95 353/457 ms) — tidepool at 6k on 2 workers is over capacity
  (fanout ~45 ms ≈ tick budget); not comparable to the openwest 0018
  baseline. Recorded in `results_v2.csv` as `p22-ab-rep1/2`.

`cargo test --release`: 20/20 PASS (18 pre-existing + 2 new grid/chat
unit tests in `game/tests.rs`). `bash scripts/check_file_limits.sh`: OK.

Per-run artifacts live in `research/runs/0019/` + `research/runs-cpu/0019/`
on the measurement host (gitignored / not committed, as in 0018); durable
rows are in `research/cpu_results.csv` + `research/results_v2.csv`.
