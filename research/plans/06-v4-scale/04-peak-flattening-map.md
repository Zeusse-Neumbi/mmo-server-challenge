# Epic 4 — Peak-flattening terrain/game experiment (target 21–22k)

**Goal:** besides pure CPU cuts, exploit the valid terrain lever to flatten the
~30 s hotspot-convergence spike: desynchronize chaser arrival routes so the
peak 5 s fanout/bytes drops, while keeping every map rule and the chase rule
comfortably satisfied. This is higher-risk/high-leverage and **parallel** to E3;
every map candidate is CPU-bench-first and rejectable.

**Precondition:** E1.1/E1.2 bench merged. Map experiments need a terrain-aware
convergence model (E4.1). Current `converge` scenario moves Swarmers straight to
the hotspot; walled maps need flow-field navigation in the bench or the CPU
bench cannot measure the map's effect.

**Hard map/legal rules:** `TerrainMap::validate()` all rules (blocked ≤20%,
connected, no dead 10×10 window, free 3 / hotspot 2, layer 0 free, hotspot
cells exist, free-layer connectivity); 1000-seed `HotspotPath` jump/fallback
scan; official hold chase rule ≥50% chasers within 1.5 r at 1 s before every
jump — target **≥65% on ≥3 explicit seeds**, checked per-period independently
of runner verdict: run
`SEED=<seed> bash research/bench/run.sh --exp NNNN --label <cand>-s<seed> --terrain <candidate-map> --preset chase-hold` (run.sh takes the hotspot seed via the `SEED` env var and the candidate via `--terrain`; verify command in E4.1) for seeds `42`, `567781045`, `1337`; parse `bot.log` per-period `within 1.5 radii` lines and require **complete per-period results for every seed, each period ≥65%**. Do NOT rely on `run.sh`'s PASS verdict alone (it reports pass at 55% and may aggregate whole-run when period lines are missing). Visual/game theme preserved (coral walls/channels/reef gates, not a stub); no bot special-casing; identical bot/human rules. **Map generator consistency:** if a candidate replaces `data/archipelago_terrain.txt`, existing tests compare it with `archipelago_map()` — the acceptance workflow must also update the generator/constants (`crates/common/src/archipelago.rs`, `gen_archipelago` example / any map tests) in the same accepted change set so tests pass. Map/data files are data artifacts; code/JS diffs must stay ≤500 LOC/PR (split map data update vs client rendering if needed).

**Epic exit gate:** either one accepted map candidate proven by E4 CPU bench
(peak fanout/bytes ≥15% better at 20k converge-map) + map validator + multi-seed
chase-hold ≥65% + full E2E, or explicit no-go decision recorded; combined with
E3 cumulative peak ≤0.65×M0 if pursuing 22k. Rollback = keep current
`archipelago_terrain.txt` / previous map.

## Leaves (each ≤500 code LOC; map data handled as data diff; split if larger)

### E4.1 — Terrain-aware convergence bench (flow-field bot proxy)
- **Files:** `bench_fanout/{scenario.rs,cli.rs}` (+ new `nav.rs` if needed;
  every file ≤500 lines).
- **Change:** in `converge` with a map, route Swarmers along a coarse grid BFS/
  flow field toward the active hotspot (using legal cell/layer transitions,
  respecting blocked cells / 5 u/tick movement), then pick personal 1.5r target;
  reuse `TerrainMap` exactly, no bot crate dependency if simpler; validate
  current archipelago map peak/steady ratios against real-bot official pattern
  (document tolerance; e.g., peak byte ratio ~1.5–2.0×, phase timing).
- **CPU gate:** current-map converge run deterministic, <45 s at 20k 700 ticks,
  CV gate; output comparable to E1.5 baselines; no regressions to existing
  scenarios; overhead bounded. If model cannot reproduce current official-like
  peak reasonably, fix before map experiments (no speculative map PRs).
- **Rollback:** branch only until gate.

### E4.2 — Map candidate generator & validator (offline research tool)
- **Files:** research script under `research/experiments/00xx-.../` or
  `crates/common/examples/gen_archipelago.rs` extension + map test fixtures
  (≤500 code LOC; generated maps data).
- **Change:** parameterized variants of the 9-reef map (coral wall segments /
  channels / asymmetric gates / choke layout) preserving 9 atolls + free3/hot2,
  deterministic seeds; validator runs `TerrainMap::validate`, 1,000-seed
  `HotspotPath` fallback/jump stats, and emits 3–5 candidate maps + summary.
- **Gate:** tool reproducible; candidate maps pass all validator rules + fallback
  targets (period-0 snap rate comparable ≤5%, jumps exact 3,000 u where
  applicable); no runtime server behavior change; evidence PR.
- **Rollback:** delete tool candidate files (keep evidence); no runtime change.

### E4.3 — Map candidate A experiment (converge-map CPU bench + chase gate)
- **Files:** candidate map data + bench script/evidence (no server code change).
- **Run:** converge-map 20k A/B current map vs candidate A ×3 pairs (CPU bench
  first); then real-bot `chase-hold` on ≥3 explicit seeds (42, 567781045,
  1337) with `SEED=<seed> ... --terrain <candidate map> --exp NNNN --preset
  chase-hold`, parsing every period's `within 1.5 radii` line and requiring
  complete per-period results ≥65% per seed (do not rely on runner
  verdict/55%/aggregate fallback); check map validation; compare peak
  bytes/fanout; record in experiment README/CSV.
- **Gate:** peak fanout or peak bytes **≥15% lower** at 20k with bytes/steady
  not worse >3%, chase-hold every period ≥65% across all seeds with complete
  period data, map valid; if accepted and map data replaces
  `data/archipelago_terrain.txt`, update generator/constants (`archipelago.rs`
  / map tests) so committed-map equality tests pass; if fail → reject with
  evidence, try next candidate leaf; if pass → PR map file(s) + generator
  update (data artifacts; if browser/terrain needs change split E4.5).
- **Rollback:** keep current map; no runtime change until accepted PR.

### E4.4 — Map candidate B/C experiments (optional, one variable each)
- **Files:** map data + evidence; one leaf per candidate (variant walls/channel
  density/atoll placement) only if A shows signal or is rejected and time
  remains. Same gate ≥15% peak reduction + chase/validator; reject/accept with
  evidence; no speculative stacking of variables.
- **Rollback:** keep best accepted/current map.

### E4.5 — Client / game adaptation for accepted map (if needed)
- **Files:** `web/` terrain rendering constants/mirror if wall visuals change +
  submission copy sync later (≤500 code LOC per PR; split visual/JS if needed);
  `terrain.txt`/data map copy handled as data files.
- **Change:** browser displays new reef/wall layout, minimap/compass still work,
  no console/network errors; server rules unchanged; E2E checks (join/move/USE/
  cast/bite/hook/catch/anchor/sell/shop/chat) recorded.
- **Gate:** CPU bench unaffected (client only); `tide-bot --mode check` 25/25
  on accepted map; Docker/browser E2E green; fair-play audit; CodeRabbit+CI.
- **Rollback:** revert client PR + map data via separate PRs if E2E/game fails.
