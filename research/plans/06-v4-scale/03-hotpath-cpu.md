# Epic 3 — Hot-path CPU compression experiments (target 21,000)

**Goal:** after E2 removes send from the tick critical path, cut the remaining
scan/pack/grid/scheduling CPU on the official `converge` peak by another
~15–20% (cumulative ≤0.70×M0). Every leaf is an **independent, rejectable
experiment**, CPU-bench-first, one variable, one PR ≤500 code LOC, CodeRabbit
reviewed.

**Precondition:** E2 gate met (or E1.5 for parallel exploratory leaves that only
touch bench/off-by-default paths). **Decision rule:** if a leaf's CPU gate is
not met, no behavior merge: record the experiment evidence via a small docs PR,
close the leaf as `rejected`, keep baseline. If a merged leaf regresses later,
revert with a new small PR.

**Epic exit gate:** best combination of kept leaves on converge 20k/22k:
cumulative peak fanout/late **≤0.70×M0** (stretch 0.65) with p50 no regression
>2%, bytes/neighbors ±3% (unless byte-target leaf), oracle 0 violations,
25/25 check both terrains, loopback valid, allocs/RSS within bounds, evidence
complete. If gate missed, stop at best proven/epic boundary; no forced tweaks.

## Leaves (each ≤500 code LOC; split if estimate grows beyond 500)

### E3.1 — Cell size 32 u vs 25 u experiment
- **Hypothesis:** 32 u cells (313×313) cut cell metadata/grid scans vs 25 u
  (400×400 = 160k cells) while keeping classification accuracy; Hell uses 32 u.
- **Files:** `game/{types,grid,cells,history}.rs` + `game/mod.rs` spawn
  consumers if needed (≤500 LOC total diff); oracle tests must pass unchanged.
- **Spawn-grid safety (required):** terrain map remains 400 cells wide; do NOT
  decode terrain spawn cell indices with a changed `GRID` (currently
  `game/mod.rs:161-190` derives spawn coordinates using `GRID`). Either keep a
  separate `TERRAIN_GRID = 400` for terrain/spawn decoding or audit and update
  all spawn paths (`spawn_cells` in World construction, uniform/archipelago
  spawn in `game/mod.rs`) so positions stay clamped inside 0..10,000 and legal
  for layer 0; add a spawn test on open map and archipelago map (bounds +
  `allowed_at` + no out-of-world index) before benchmarking.
- **CPU gate:** converge 20k + transit 22k A/B: peak p99/fanout ≥5% better or
  a declared phase reduction ≥5% with no p50/bytes regression (same 5% bar as
  master §4.2); CV gate; oracle + spawn tests green; if rejected, restore
  constants via branch discard + evidence PR.
- **Rollback:** reject branch / revert PR (keep 25 u).

### E3.2 — LPT scheduling / work-unit layout experiment
- **Hypothesis:** per-tick `par_sort_unstable_by_key` over ~7k dirty cells and
  64-viewer unit splitting add barrier/tail overhead; bucket/2-wave dispatch or
  tuned units (16/32/64) cuts peak/tail.
- **Files:** `game/fanout.rs` (+ grid work_units fields/tests) ≤500 LOC.
- **CPU gate:** converge 20k A/B peak p99/fanout ≥5% (or phase reduction ≥5%
  with p50 no regression); record per-pair signs; else reject.
- **Rollback:** reject branch/revert.

### E3.3 — SIMD expansion for hot scalar loops (AVX2/AVX-512F, bit-exact)
- **Hypothesis:** DOORBUSTER keeps explicit masked AVX-512F/AVX2 kernels for all
  culling; our SIMD only covers PARTIAL/LEAVE. Extend to `cell_near` and
  `INSIDE_NOW` prev4 loop (non-FMA sub/mul/mul/add/cmp, runtime dispatch,
  scalar fallback, bit-identical boundary/NaN tests + oracle).
- **Files:** `game/simd.rs` (split into submodules if >500 new lines), `cells.rs`
  integration hooks, unit tests; keep files ≤500.
- **CPU gate:** on native build converge 20k A/B: peak p99/fanout ≥5% with p50
  no regression; if <5% reject with evidence (earlier near-loop SIMD was net
  loss on old bench — re-check on fixed converge bench, do not assume).
- **Rollback:** reject branch/revert; `simd` stays runtime-detected with scalar
  fallback.

### E3.4 — Packer / span / direct-TxBlock copy micro-optimizations
- **Hypothesis:** eliminate copies/overhead in serialize/streaming path after
  phase profile (e.g., pack directly into TxBlock slices, cache client sockaddr
  at join, fast-path common single-frame events, avoid lock re-checks, coalesce
  spans).
- **Files:** `game/{ser,aoi}.rs`, `udp/{pack,tx,session}.rs` (≤500 LOC per
  leaf; split into sub-leaves if >500: packed header fast path, sockaddr cache,
  direct TxBlock write).
- **CPU gate:** phase profile `pack`/`serialize` improves ≥5% on converge 20k
  A/B and total peak no regression; bytes exact; conformance; else reject.
- **Rollback:** reject/revert.

### E3.5 — Grid metadata / history pass micro-optimization
- **Hypothesis:** only if E1 phase profile shows grid/Step-5 metadata is ≥10% of
  tick: tighten Step-5 passes/layout/prefetch, reduce history writes/gathers;
  keep oracle exact.
- **Files:** `game/grid.rs`, tests/bench (≤500 LOC).
- **CPU gate:** declared grid phase ≥5% improvement on converge/transit A/B and
  total p50/p99 no regression; else reject.
- **Rollback:** reject/revert.

### E3.6 — Cumulative candidate verification & promotion pack
- **Files:** evidence/docs + bench config only (no new behavior beyond kept
  leaves; ≤500 code LOC if any glue).
- **Run:** converge 20k/22k, steady/transit 22k, 3 reps ABBA vs v3 baseline and
  vs E2 candidate; `cpu_results.csv` rows, experiment README, INDEX/SESSION.
- **CPU gate:** cumulative peak ≤0.70×M0 (stretch 0.65), p50 ≤1.02× baseline,
  bytes/neighbors ±3%, allocs/RSS bounds, oracle/tests/check 25/25 both terrains,
  loopback valid. If missed: no M2 push; rollback to best proven/E2 candidate.
- **Rollback:** keep best-proven prior candidate; record.
