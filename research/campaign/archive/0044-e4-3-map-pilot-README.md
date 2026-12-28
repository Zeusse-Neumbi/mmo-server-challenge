# 0044 — E4.3 map-candidate pilot (converge-map CPU screen + chase decision)

**Status:** pilot evidence only — **no candidate carried forward** (CPU gate fails
for all four E4.2 maps). No PR, no merge, no engine/map change.
**Source:** leaf issue #48 (E4.3), epic #25; plan
`research/plans/06-v4-scale/04-peak-flattening-map.md` §E4.3 + master §4.
**Branch:** `e4-3-map-pilot` off `origin/feat/e4-1-terrain-bench`
(`8d58fcc`, includes #71 + E4.1 nav flow). E4.1/E4.2 are **not merged**; this is
the pre-merge exploratory pilot the issue asks for, not the formal E4.3 run.

**Bottleneck:** the ~30 s hotspot-convergence fan-out/bytes peak (terrain lever).
Question: does any E4.2 candidate map beat the current map on the converge CPU
bench and clear the ≥15 % peak gate?

## Pre-registered hypothesis (before running)

> On 20k converge, `--converge-nav flow`, 700 ticks, seed 42, at least one of the
> four E4.2 candidate maps (`walled-2gates`, `walled-4gates`, `channels`,
> `asym-gates`) lowers the closed-window peak mean **fanout ms** or peak mean
> **bytes/player/s** by **≥15 %** vs the current submission map, while its
> closed-window median (steady) mean bytes is **not worse than +3 %**, and it
> passes `TerrainMap::validate()`; such a candidate would then be run through
> real-bot `chase-hold` on seeds 42 / 567781045 / 1337 with every period ≥65 %.

Gate (issue #48 / plan §E4.3): peak fanout **or** peak bytes ≥15 % lower, steady
bytes not worse >3 %, map valid, chase every period ≥65 % on ≥3 seeds.

## Independent variable

Terrain map only: current `submissions/openwater-zeusse-neumbi/terrain.txt`
(byte-identical to `data/archipelago_terrain.txt`, sha256
`18c4a044…e79d1ac`) vs one E4.2 candidate at a time. Candidate files were copied
unchanged from the E4.2 worktree
(`…/e4-2-map-candidates/research/experiments/0038-e4-2-map-candidates/candidates/`,
sha256 `walled-2gates f8212fda…`, `walled-4gates 64fc2fab…`,
`channels 5ee97c49…`, `asym-gates fe8dd463…`) into `candidates/` here; the bench
was given that absolute/relative path.

## Held constant

Master plan §4 / exp 0041: 20,000 players, 4 workers, 700 measured ticks,
warmup 40, seed 42, `--scenario converge --mode pack --converge-nav flow`,
native release build (`RUSTFLAGS="-C target-cpu=native"`, binary built in this
worktree), `taskset -c 0-3`, sequential runs under the host-wide
`flock /tmp/opencode/mmo-cpu-bench.lock` (no other bench/tx process ran; the
flock was held for each whole set), governor **`powersave`** (CV limit <5 %).
One warm-up pilot (current/flow, discarded, no CSV row) preceded the screen.
Official M0/closed-window definitions: mean aggregates, trailing flush window
excluded (6 closed windows for 700 ticks).

## Commands

```bash
RUSTFLAGS="-C target-cpu=native" cargo build --release -q -p tide-server --example bench_fanout
flock /tmp/opencode/mmo-cpu-bench.lock -c 'bash <script>'
# each run:
taskset -c 0-3 ./target/release/examples/bench_fanout \
  --players 20000 --workers 4 --terrain <map> --seed 42 --ticks 700 --warmup 40 \
  --scenario converge --mode pack --converge-nav flow --json > <out>.json
# screen: current + 4 candidates, 1 rep each (after the warm-up pilot)
# confirm: ABBA x3 blocks (6 pairs) current (A) vs channels (B), order A B B A
```

Raw runs (gitignored): `research/runs-cpu/0044/`
(`*-screen-<map>-flow.json`, `ab-channels/{A,B}{1..6}.json`,
`warmup-pilot-current-flow.json`). Durable rows: `research/cpu_results.csv`
exp `0044`, labels `e4-3-screen-<map>-flow`, `e4-3-ab-channels-A`,
`e4-3-ab-channels-B` (17 rows).

## Results

### Screen (1 rep each, flow, 20k, 700t, seed 42; ratios over closed windows)

Peak/steady are `max`/`median` of the 6 closed-window **means**; ratios are
max÷median. Deltas are vs the current-map screen rep.

| map | peak fanout ms (Δ) | peak bytes B/p/s (Δ) | steady bytes (Δ) | bytes ratio | fanout ratio | `total_tick_ms_p50` (Δ) | avg bytes (Δ) | avg neighbours |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **current** | 30.13 | 91,425 | 59,835 | 1.528 | 1.314 | 24.58 | 67,538 | 239.3 |
| `walled-2gates` | 36.36 (+20.7 %) | 164,777 (+80.2 %) | 164,168 (+174.4 %) | 1.004 | 1.076 | 35.08 (+42.7 %) | 159,664 (+136.4 %) | 577.3 |
| `walled-4gates` | 44.49 (+47.7 %) | 170,460 (+86.5 %) | 170,137 (+184.3 %) | 1.002 | 1.209 | 36.92 (+50.2 %) | 149,725 (+121.7 %) | 539.6 |
| `channels` | 32.72 (+8.6 %) | 91,128 (−0.3 %) | 60,114 (+0.5 %) | 1.516 | 1.367 | 24.74 (+0.7 %) | 67,813 (+0.4 %) | 239.6 |
| `asym-gates` | 49.89 (+65.6 %) | 192,058 (+110.1 %) | 172,530 (+188.3 %) | 1.113 | 1.395 | 37.04 (+50.7 %) | 166,312 (+146.3 %) | 601.1 |

`asym-gates` had 7 closed windows (run crossed an extra 5 s boundary); all others
6. `avg bytes` / `avg neighbours` are deterministic map-driven fields
(identical every rep of a map), so even one rep is conclusive for them: the
ring-wall maps **concentrate** the fleet (neighbours ~540–600 vs 239) instead of
desynchronising it. `channels` is behaviourally identical to current.

### Confirmation ABBA ×3 (6 pairs) — current (A) vs `channels` (B)

`channels` was the only candidate not clearly worse, so it got the CV-documented
set.

| metric | A median | B median | Δ (B vs A) | CV A | CV B |
|---|---:|---:|---:|---:|---:|
| peak mean fanout ms | 34.18 | 32.11 | **−6.1 %** | 8.49 % | 2.83 % |
| peak mean bytes B/p/s | 90,874 | 91,128 | **+0.28 %** | 0.29 % | 0.33 % |
| steady (median) mean bytes | 59,825 | 60,112 | **+0.48 %** | — | — |
| bytes ratio | 1.519 | 1.516 | −0.2 % | 0.28 % | 0.32 % |
| fanout ratio | 1.371 | 1.360 | −0.9 % | 21.1 % | 6.1 % |
| `total_tick_ms_p50` | 26.19 | 25.42 | −2.9 % | 11.86 % | 4.36 % |

Paired peak-bytes deltas: +0.89, +0.28, +0.60, −0.59, +0.28, +0.60 % (5/6 worse).
Paired peak-fanout deltas: −3.8, +6.6, +4.6, −8.4, −11.6, −16.0 % (mixed signs,
3/6 lower) — not a consistent win even before the 15 % threshold.

CV honesty note: A `total_tick_ms_p50` CV is 11.86 % (>5 % powersave), driven by
the first A rep (19.34 ms, first-run boost after the screen); the peak-bytes
anchor is stable (CV 0.29 %/0.33 %). The bytes gate is deterministic and fails
regardless of the p50 CV.

## Gate verdict

- `walled-2gates`, `walled-4gates`, `asym-gates`: **reject** — peak bytes +80 % to
  +110 % and steady bytes +174 % to +188 % worse; no ambiguity.
- `channels`: **reject** — peak bytes +0.28 % (needs −15 %), steady bytes +0.48 %
  (within +3 % but not an improvement), peak fanout −6.1 % with mixed pair signs
  (needs −15 %). Best case is neutral.
- **No candidate meets "peak fanout OR peak bytes ≥15 % lower".**

## Map validation

All four candidates already passed `TerrainMap::validate()` in E4.2
(`e4-2-summary.json`, copied from exp 0038: `validate.ok = true`, blocked
0.49–0.55 % ≤20 %, 2 layers, 159,559–159,659 states, connected, no dead 10×10
window, hotspot cells present, 1000-seed scan p0 fallback 2.8 % / later 0 % /
jump 3000 u). This pilot did not re-run the validator (the E4.2 example lives on
the unmerged E4.2 branch); the candidate files are byte-identical copies
(sha256 above) and `bench_fanout` parsed each one via `TerrainMap::load`
successfully. Ruleset note from E4.2 stands for any future real-bot run: blocked
cells make `is_archipelago_map()` false, so `TIDE_RULES=archipelago` must be
forced.

## Chase gate

**Skipped** per the issue instruction ("If CPU gate fails for all candidates,
skip chase"). No candidate earned a `chase-hold` run, so no per-seed/per-period
table exists. Blocked-by note for the formal E4.3 after E4.1/E4.2 merge: run
`SEED=<seed> bash research/bench/run.sh --exp 0044 --label <cand>-s<seed>
--terrain <candidate> --preset chase-hold` with `TIDE_RULES=archipelago`, and
parse every period's `within 1.5 radii` line (≥65 % every period, complete data).

## Recommendation

**Do not carry any of the four E4.2 maps to formal E4.3.** The ring-wall family
increases crowding at the gates and roughly doubles steady/peak bytes; `channels`
is neutral. If the map lever is pursued further, a new candidate design should
aim to *spread* spawn/route distribution (the opposite of narrowing gates) and be
screened with this same flow bench first.

## Blockers

- E4.1 (#46) and E4.2 (#47) are unmerged; this pilot is on a stacked branch and
  must not be treated as a formal E4.3 verdict.
- No candidate has signal, so the multi-seed chase gate was not exercised.

## Rollback

Keep the current map; discard all candidates. No runtime, shipped terrain,
generator or engine file changed (`git diff` on this branch is docs + CSV rows +
candidate map copies only).
