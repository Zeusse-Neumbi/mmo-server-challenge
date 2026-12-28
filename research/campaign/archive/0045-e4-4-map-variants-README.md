# 0045 — E4.4 map-variant screening (pre-merge exploratory pilot)

**Status:** pilot evidence only — **no candidate carried forward** (no map family
shows a ≥15 % peak reduction; best deterministic-anchor delta is −2.4 %). No PR,
no merge, no engine/map change.
**Source:** leaf E4.4, epic #25; plan `research/plans/06-v4-scale/04-peak-flattening-map.md`
§E4.4. Follows the E4.3 pilot (exp 0044), where all four E4.2 ring-wall/channel
candidates failed the gate and the walled maps *concentrated* the fleet
(avg neighbours 540–601 vs 239).
**Branch:** `e4-4-map-variants` off `origin/feat/e4-1-terrain-bench`
(`8d58fcc`, includes #71 + E4.1 `--converge-nav flow`). E4.1/E4.2 are **not
merged**; this is the pre-merge exploratory screening the issue asks for, not a
formal E4.4 verdict.

**Bottleneck:** the ~30 s hotspot-convergence fan-out/bytes peak (terrain lever).
Question: can a map layout that *spreads* routes/arrival timing (rather than
narrowing gates) lower the 20k converge peak by ≥15 % without hurting steady
bytes, while keeping all map rules?

## Pre-registered hypothesis

> On 20k converge, `--converge-nav flow`, 700 ticks, seed 42, a map variant from
> the atoll-size sweep, a scattered mid-ocean obstacle field, or a wide-gap
> detour wall lowers the closed-window peak mean **fanout ms** or peak mean
> **bytes/player/s** by **≥15 %** vs the current submission map, with
> closed-window median (steady) mean bytes not worse than +3 %, passing
> `TerrainMap::validate()`; such a candidate would then get ABBA ×3 and, if the
> gate still holds, multi-seed real-bot `chase-hold`.

Gate (plan §E4.3/#48, unchanged): peak fanout **or** peak bytes ≥15 % lower,
steady bytes not worse >3 %, map valid, chase every period ≥65 % on ≥3 seeds.

## Independent variable

Terrain map only, one family/variable at a time, always starting from the
shipped 9-atoll map (`archipelago::map_with(7)`, `free 3`, `hotspot 2`; current
submission map sha256 `18c4a044…e79d1ac`, byte-identical to
`data/archipelago_terrain.txt`):

1. **Atoll size sweep** `map_with(s)` for s ∈ {4,6,10,12} screened (s ∈ {5,7,8,9}
   not run; shipped s=7 is the baseline). Keeps 9 atolls, spacing, hot2/free3.
2. **Scattered small coral blocks** far from every atoll (keepout ≥20 cells from
   the atoll square): deterministic staggered lattice + SplitMix64 jitter,
   2×2 blocks at ~1/2/4/8 % and 3×3 at ~4 %.
3. **Wide-gap detour walls** (open-water corridors rather than choke gates): a
   1-cell wall at column/row 250 with one or two 100-cell-wide gaps.

Generator (temporary, not committed): `crates/common/examples/gen_e44_variants.rs`,
run as `cargo run -p tide --release --example gen_e44_variants -- --out /tmp/opencode/e44`.
It is deterministic (fixed SplitMix64 seeds 4400+i), and every map is checked
with `TerrainMap::validate()` plus the 1,000-seed × 15-period `HotspotPath` scan
before screening.

## Held constant

Master plan §4 / exp 0041/0044: 20,000 players, 4 workers, 700 measured ticks,
warmup 40, seed 42, `--scenario converge --mode pack --converge-nav flow`,
native release build in this worktree (`RUSTFLAGS="-C target-cpu=native"`),
`taskset -c 0-3`, governor **`powersave`**, all runs sequential under
`flock /tmp/opencode/mmo-cpu-bench.lock` (no other bench/tx process ran).
One discarded warm-up rep (`atoll-s5`) preceded the screen. Closed-window
definitions: mean arrays minus the trailing flush window; peak = max,
steady = median.

## Commands

```bash
RUSTFLAGS="-C target-cpu=native" cargo build --release -p tide-server --example bench_fanout
flock /tmp/opencode/mmo-cpu-bench.lock -c '
  taskset -c 0-3 ./target/release/examples/bench_fanout \
    --players 20000 --workers 4 --terrain <map> --seed 42 --ticks 700 --warmup 40 \
    --scenario converge --mode pack --converge-nav flow --json > <out>.json'
```

Raw runs (not durable, /tmp): `/tmp/opencode/e44/runs/*-screen-<map>.json`,
candidate maps `/tmp/opencode/e44/candidates/`, summary
`/tmp/opencode/e44/summary.{md,json}`. No CSV row: this pilot is not a formal
experiment (stacked unmerged branch).

## Results

One screen rep per map. Peak fanout is host-noisy (exp 0041 CV ~11 %); peak
bytes, steady bytes and avg neighbours are deterministic map-driven fields, so
one rep is conclusive for them. Deltas vs the current-map rep in this session.

| candidate | validate | blocked % | p0 snap % | jump min/mean/max | peak fanout ms (Δ) | peak bytes B/p/s (Δ) | steady bytes (Δ) | avg neighbours |
|---|---|---:|---:|---|---:|---:|---:|---:|
| **current s=7** | ok | 0.00 | 2.80 | 3000/3000/3000 | 36.54 | 91,426 | 59,835 | 239.3 |
| atoll-s4 | ok | 0.00 | 29.80 | 3000/3000/3000 | 36.72 (+0.5 %) | 90,575 (−0.9 %) | 59,851 (+0.0 %) | 238.6 |
| atoll-s6 | ok | 0.00 | 6.80 | 3000/3000/3000 | 37.26 (+2.0 %) | 90,874 (−0.6 %) | 59,825 (−0.0 %) | 239.3 |
| atoll-s10 | ok | 0.00 | 0.10 | 3000/3000/3000 | 39.85 (+9.1 %) | 98,079 (+7.3 %) | 60,084 (+0.4 %) | 244.4 |
| atoll-s12 | ok | 0.00 | 0.00 | 18.3/2992.5/3000 | 38.56 (+5.5 %) | 89,282 (−2.3 %) | 59,876 (+0.1 %) | 238.9 |
| b2-d1 | ok | 0.86 | 2.80 | 3000/3000/3000 | 37.24 (+1.9 %) | 94,512 (+3.4 %) | 62,401 (+4.3 %) | 245.1 |
| b2-d2 | ok | 1.82 | 2.80 | 3000/3000/3000 | 37.16 (+1.7 %) | 100,044 (+9.4 %) | 69,961 (+16.9 %) | 264.6 |
| b2-d4 | ok | 3.47 | 2.80 | 3000/3000/3000 | 36.41 (−0.4 %) | 98,703 (+8.0 %) | 71,331 (+19.2 %) | 263.9 |
| b2-d8 | ok | 7.24 | 2.80 | 3000/3000/3000 | 41.64 (+14.0 %) | 121,508 (+32.9 %) | 86,476 (+44.5 %) | 319.2 |
| b3-d4 | ok | 3.52 | 2.80 | 3000/3000/3000 | 38.22 (+4.6 %) | 103,887 (+13.6 %) | 75,048 (+25.4 %) | 276.6 |
| wall-v-1gap | ok | 0.19 | 2.80 | 3000/3000/3000 | 36.27 (−0.7 %) | 90,819 (−0.7 %) | 60,279 (+0.7 %) | 240.3 |
| wall-v-2gap | ok | 0.12 | 2.80 | 3000/3000/3000 | 38.04 (+4.1 %) | 90,698 (−0.8 %) | 60,105 (+0.5 %) | 239.2 |
| wall-h-1gap | ok | 0.19 | 2.80 | 3000/3000/3000 | 50.07 (+37.0 %) | 89,258 (−2.4 %) | 60,222 (+0.6 %) | 240.0 |
| wall-h-2gap | ok | 0.12 | 2.80 | 3000/3000/3000 | 41.87 (+14.6 %) | 91,812 (+0.4 %) | 60,280 (+0.7 %) | 240.0 |

Every candidate passes `TerrainMap::validate()` (blocked ≤20 %, connected, no
dead 10×10, free 3/hotspot 2, layer 0 free, hotspot cells exist, free-layer
connected). Two hotspot-scan caveats: s=4/s=6 exceed the plan's period-0 snap
target (≤5 %; 29.8 %/6.8 %) and s=12 has a non-3,000 u jump (min 18.3 u). All
other candidates keep p0 2.80 %, rest fallback 0 %, jumps exactly 3,000 u.

### Reading the numbers

- **No candidate reaches even −10 % on the deterministic anchor.** The best
  peak-bytes deltas are s12 −2.3 %, wall-h-1gap −2.4 %, s4 −0.9 %, s6 −0.6 %,
  wall-v-1gap −0.7 %; all are within run-to-run phase noise, and s10 is +7.3 %.
- **Scatter fields are monotonically worse.** More blocks ⇒ more detours ⇒
  higher avg neighbours (239 → 245/265/264/319/277) and higher steady/peak bytes
  (up to +44 %/+33 % at 8 %). This reproduces the E4.3 lesson in a different
  family: obstacles concentrate rather than desynchronise.
- **Wide-gap walls do not spread arrival either.** They leave avg neighbours at
  ~240 (no concentration) but peak bytes is flat (−2.4 % to +0.4 %) and peak
  fanout is worse/noisy (wall-h-1gap +37 %).
- **Atoll size is essentially a no-op for routing** (atolls are passable on
  layer 0 in both layers; the whole 3×3 pattern just shifts). Peak bytes stays
  89–98k and steady bytes 59.8–60.1k.
- **The peak is still the last closed window and still rising** in every run
  (baseline mean-bytes windows `…, 59596, 91426 | 81772`). The 700-tick run ends
  before convergence completes, so a small "improvement" would mostly be a
  phase shift into the flush window, not flattening. That is why the tiny
  deltas above are not treated as signal.

## Gate verdict

**No candidate meets "peak fanout OR peak bytes ≥15 % lower" with steady bytes
within +3 %.** No candidate reached the ≥10 % "close" bar, so no ABBA ×3 set and
no real-bot `chase-hold` was run (per protocol: only after the CPU gate).

## Recommendation

**No-go for the map lever as a way to flatten the converge peak.** Close E4.4
with this negative evidence: atoll size is inert, scattered blocks increase
crowding monotonically, and wide-gap detour walls neither spread timing nor
reduce the peak. None of the families looks plausible with more tuning, and the
gate must not be lowered. If peak flattening is still pursued it needs a
different mechanism (e.g., changing the converge personal-target spread logic
or arrival pacing in the bench/bot model), not another map layout. Keep the
current map.

## Blockers / caveats

- E4.1 (#46) and E4.2 (#47) are unmerged; this pilot is on a stacked branch and
  is not a formal E4.4 verdict.
- Single-rep screens (peak fanout host-noisy); the deterministic fields are
  conclusive for the no-go, so no confirmation set was spent.
- Raw runs/candidate maps live in `/tmp/opencode/e44` (not durable, not in git).

## Rollback

Keep the current map; nothing to restore. No runtime, shipped terrain,
generator or engine file changed; the temporary generator was deleted before
committing this report.
