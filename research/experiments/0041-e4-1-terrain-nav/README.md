# 0041 — e4-1 terrain-aware convergence bench (flow-field bot proxy)

**Status:** decided — **kept** (CPU gate PASS; no server behavior change)
**Source:** leaf issue #46 (E4.1), epic #25; plan
`research/plans/06-v4-scale/04-peak-flattening-map.md` §E4.1 + master §4.
**Bottleneck:** measurement fidelity for map candidates (E4.2/E4.3) — the
`converge` scenario walked Swarmers straight at the hotspot centre, so a
walled map could not be CPU-benchmarked: bots would pile up against walls
instead of routing through legal cells/layers like the real flow-field
followers.

## Hypothesis (pre-registered before running)

> Adding `bench_fanout --converge-nav flow` (one `tide::map::Field` BFS flow
> per hotspot jump, seeded on the hotspot circle over
> `TerrainMap::restricted()`, each Swarmer stepping downhill over legal
> (cell, layer) states with layer switches and a direct fallback) keeps the
> current archipelago map's official-like 5 s-window peak/steady pattern
> (mean bytes ratio in **1.5–2.0×**, mean fanout ratio **≥1.25×**), runs the
> 20k converge cell in **<45 s**, keeps CV on `total_tick_ms_p50` **<5%**
> (powersave), preserves `direct` mode byte-for-byte and leaves
> `steady`/`transit`/`mixed` deterministic fields unchanged.

## Independent variable

One variable: converge Swarmer steering, `--converge-nav direct` (A, the
default and the pre-E4.1 behavior) vs `flow` (B). Only the flag differs;
same binary, terrain, seed, scenario, players and ticks. `direct` takes the
old `unit_dir` branch unchanged (no extra RNG draws); `flow` consults the
cached field. New `crates/server/examples/bench_fanout/nav.rs`; edits in
`{cli,main,scenario}.rs`. No engine/server-source change.

## Held constant

Master plan §4: 20,000 players, 4 workers, 700 measured ticks, warmup 40,
seed 42, terrain `submissions/openwater-zeusse-neumbi/terrain.txt`,
`--mode pack`, native release build, `taskset -c 0-3`, sequential runs under
the host-wide `flock /tmp/opencode/mmo-cpu-bench.lock` (checked: no other
`bench_fanout`/`bench_tx` process while the set ran). Governor
**`powersave`** on every row (documented; CV limit <5%). Runs interleaved
`direct flow flow direct direct flow`.

## Commands (pre-registered)

```bash
RUSTFLAGS="-C target-cpu=native" cargo build --release -p tide-server --example bench_fanout
flock /tmp/opencode/mmo-cpu-bench.lock -c '
  cd <worktree>
  for side in direct flow flow direct direct flow; do
    taskset -c 0-3 ./target/release/examples/bench_fanout \
      --players 20000 --workers 4 \
      --terrain submissions/openwater-zeusse-neumbi/terrain.txt \
      --seed 42 --ticks 700 --warmup 40 --scenario converge --mode pack \
      --converge-nav $side --json > research/runs-cpu/0041/<stamp>-e4-1-$side-repN.json
  done'
# direct-vs-old binary preservation (base source archived to /tmp, never committed):
#   old  = /tmp/opencode/e4-base-target/release/examples/bench_fanout
#   new  = ./target/release/examples/bench_fanout
#   converge 20k x 700 and steady/transit/mixed 20k x 200, warmup 40, seed 42
# Ratios (M0 definition, exp 0031): per rep, over closed windows only
# (drop the trailing flush), ratio = max(mean array) / median(mean array):
python3 - <<'PY'
import json, statistics as st
j = json.load(open("research/runs-cpu/0041/<rep>.json"))
for k in ("window5s_mean_bytes_per_player_s", "window5s_mean_fanout_ms"):
    w = j[k][:-1]
    print(k, max(w) / st.median(w))
PY
```

Raw runs (gitignored): `research/runs-cpu/0041/` (6 converge JSONs, three
per side). Durable rows: `research/cpu_results.csv`, exp `0041`, labels
`e4-1-direct-20000-converge` / `e4-1-flow-20000-converge` (3 rows each).

## Acceptance criteria (pre-registered)

1. 20k converge 700 ticks completes **<45 s** per run on the local 4 cores.
2. CV on `total_tick_ms_p50` **<5%** per side (powersave) or the set is
   re-run and every attempt disclosed.
3. Current-map ratios comparable to the official-like pattern: median
   closed-window mean-bytes ratio in **1.5–2.0×** and mean-fanout ratio
   **≥1.25×** for the flow set; both closed-window ratios must stay defined
   and meaningful (≥2 closed windows per rep) for direct and flow.
4. `direct` is byte-identical to the pre-change binary on deterministic
   fields (bytes, datagrams, neighbours, enters/leaves); existing scenarios
   `steady`/`transit`/`mixed` deterministic fields unchanged old vs new.
5. Overhead bounded: flow `total_tick_ms_p50` must not regress >2% vs direct
   (it is expected to improve here, not regress).
6. `cargo test --release`, clippy, `check_file_limits.sh`, PR-size ≤500.

## Results

### Converge 20k x 700 (pack, native, cores 0-3, powersave; interleaved)

| side | `total_tick_ms_p50` (ms) | CV p50 | bytes ratio (per rep → median) | fanout ratio (per rep → median) | peak-window mean fanout (ms) | peak-window mean bytes (B/p/s) | late closed |
|---|---|---:|---|---|---:|---:|---:|
| direct | 35.855 / 36.014 / 36.187 | **0.46% ✓** | 1.9068 / 1.9255 / 1.7483 → **1.9068** | 1.3492 / 1.4542 / 1.5571 → **1.4542** | 48.08 (CV 12.2%, diagnostic) | 189,224 (CV 2.45%) | 121/111/168 |
| flow | 25.363 / 25.223 / 25.202 | **0.35% ✓** | 1.4610 / 1.5101 / 1.5285 → **1.5101** | 1.6499 / 1.4463 / 1.4486 → **1.4486** | 34.71 (CV 11.6%, diagnostic) | 90,328 (CV 2.10%) | 98/23/25 |

- **Runtime <45 s ✓**: stamp intervals plus p50 x 740 ticks give ~28–30 s
  per direct rep and ~24–26 s per flow rep (the harness's 1 s inter-run
  sleep is included in the intervals).
- **Ratios ✓**: direct 1.9068x bytes / 1.4542x fanout; flow 1.5101x bytes /
  1.4486x fanout. Both sit inside the official-like 1.5–2.0x bytes band and
  above the 1.25x fanout floor; each rep has 6–7 closed windows plus the
  trailing flush, so the ratios are meaningful. Flow's bytes ratio is at
  the lower edge of the band while its fanout ratio is higher: routing
  spreads arrival over more ticks, which is exactly the desynchronization
  E4.3 wants to measure.
- **Overhead bounded ✓**: flow p50 is **30.0% lower** than direct
  (25.223 vs 36.014 ms medians) because bots settle sooner along the field;
  no regression.
- Direct's p50 is higher than the frozen M0 30.05 ms (host state), but its
  deterministic fields are identical to M0 and to the pre-change binary
  (below); ratios are timing-window sensitive (M0 README) and are reported
  as medians of 3 reps here.

### Determinism / preservation

- `direct` new binary vs the archived pre-change binary (base
  `origin/feat/e2-3-enqueue`), same 20k converge config: every
  deterministic key identical (`avg/peak bytes`, `avg/peak dgrams`, wire
  Gbps/kpps, `avg_neighbors`, `max_neighbors`, `enters/leaves_per_tick`);
  only `late_ticks_total` differs (wall-clock dependent).
- Within the 0041 set, all three direct reps share identical deterministic
  fields (115,064.6 B/p/s avg, 207,620.5 peak, 413.352 neighbours, 5,414 max,
  58,208.9 enters/tick) and all three flow reps likewise (67,538.5 avg,
  117,828.8 peak, 239.292 neighbours, 4,687 max, 50,731.8 enters/tick).
- `steady`/`transit`/`mixed` 20k x 200 old vs new: deterministic fields
  (`avg/peak bytes`, `avg/peak dgrams`, wire Gbps/kpps, `avg_neighbors`,
  `max_neighbors`, `enters/leaves_per_tick`) identical in all three
  (`steady diff: []`, `transit diff: []`, `mixed diff: []`; p50 old/new
  71.11/71.57, 33.67/23.75, 36.51/36.36 ms — timing only, host-dependent).

## Tests / checks

- `cargo test --release -p tide-server --example bench_fanout`: 14 pass,
  including new `nav` tests — open map walks to the spot, synthetic wall
  routes around it, identical inputs give identical field/steps,
  unreachable state falls back to the direct direction — plus the existing
  converge role-mix / jump-order tests.
- Full workspace `cargo test --release`: 84 tests pass (28 tide + 2 bot +
  2 bridge + 35 server + 14 bench_fanout + 3 bench_tx), 0 failed.
- `cargo clippy --release -p tide-server --example bench_fanout`: no
  warnings in the touched bench files (pre-existing warnings in
  `tide`/`tide-server` libraries are unchanged and out of scope).
- `bash scripts/check_file_limits.sh`: OK (nav.rs 200 lines, every touched
  file <=500).
- `bash scripts/check_pr_size.sh origin/feat/e2-3-enqueue HEAD`: **252**
  changed code LOC (<=500).
- Server-affecting checklist: **N/A** — this leaf touches only the
  `bench_fanout` example; no engine/server source, protocol, map data or
  submission file changes, so the `tide-bot --mode check` 25/25 both-terrain
  run and fair-play audit have no referent (oracle tests still run inside
  `cargo test --release` and pass).

## Bottleneck addressed / mechanism

`nav.rs` builds one `Field` per jump (`Field::build(&map.restricted(),
Field::circle_seeds(...))`), then each Swarmer descends the distance field:
switch layer when that is strictly shorter, else move to the lowest-distance
legal 4-neighbour (ties head toward the target), with a short straight-leg
lookahead (8 cells) bounded by `TerrainMap::line_clear`. Movement itself is
still the production `step_terrain` at 5 u/tick in `World::simulate`, so
walls/blocked cells and layer rules are exactly the engine's. Unreachable or
local-minimum states fall back to `unit_dir` toward the target, so a bot can
never stall. The field is cached per jump; cost is one BFS (~160k states)
per converge jump, negligible against 740 ticks.

## Verdict

**kept.** The CPU gate passes (CV 0.46%/0.35%, <45 s, ratios 1.91x/1.45x
direct and 1.51x/1.45x flow, no existing-scenario change, bounded overhead).
Default stays `direct` so M0 remains reproducible; E4.2/E4.3 map candidates
are measured with `--converge-nav flow`. Rollback: delete the branch / revert
the PR; `direct` default and all engine files are untouched.
