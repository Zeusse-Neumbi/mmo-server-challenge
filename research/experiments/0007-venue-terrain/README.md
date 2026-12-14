# 0007 — density-shaping terrain

**Status:** decided — openwest kept for submission v1; pure venue deferred to a rethemed game
**Source:** Hell Casino #3 (venues), DOORBUSTER #8 (atriums), Ghost #6 (open)
**Bottleneck:** B5

## Hypothesis
Tidepool's terrain clips the hotspot disc into the shore strip (half the disc
unstandable for free-layer bots), packing swarmers at ~2× density. Maps where
the full disc is standable — or where the hotspot hops between far venues and
crowds spend the minute in transit — should cut bytes/player sharply.

## Results (local, hold 5,500, ramp warmup like official, survey=4 keep=150 uniform spawn)
| terrain | verdict | B/p/s | fanout ms |
|---|---|---:|---:|
| tidepool (stock) | pass | 24,215 | 31.6 |
| openwest (`1`→`3` land) | pass | 15,046 (−38%) | 27.9 |
| open (no map) | pass | 13,223 (−45%) | 24.1 |
| venue (9 squares, Hell-style) | pass | 10,056 (−58%) | 23.5 |

Instant-warmup runs first showed venue/open "failing" the 50%-chaser rule —
an artifact: uniform spawns avg ~5,200u from the hotspot, so with all-at-once
connects many chasers are still walking at the first jump sample. Official
holds ramp-warmup over minutes; with ramp warmup all maps pass the chase rule.

## Verdict
Openwest for v1: −38% bytes, boats/fishing still coherent. Pure venue is
better dense (−58%) but breaks Tidepool boats (no layer-2/3 cells); revisit
with a game designed around venues. Files: `venue_terrain.txt`, `openwest_terrain.txt`, `gen_venue.py`.
