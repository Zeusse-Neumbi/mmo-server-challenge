# 0002 — temporal-coherence survey

**Status:** decided — kept (default `TIDE_SURVEY_EVERY=4`)
**Source:** DOORBUSTER #8, Ghost Town #6, Starfall Meadow #5, Hell Casino #3
**Bottleneck:** B1

## Hypothesis
Scanning the full 155u ring every tick wastes CPU: far players only need a
record every 4th tick. Surveying 1-in-4 ticks (near-50 scan between) cuts
fan-out time at high density without violating visibility (far enter/leave
may lag 4 ticks; near enter must be immediate — near scan runs every tick).

## Independent variable
`TIDE_SURVEY_EVERY` ∈ {1,2,4,8} (game.rs `build_view`; 1 = stock scan+due-send).

## Results (local, hold, instant warmup)
| count | every | verdict | fanout ms | B/p/s | tick p95 |
|---|---|---|---:|---:|---:|
| 4500 | 1 | pass | 24.1 | 18,939 | 19 |
| 4500 | 4 | pass | 29.1 | 19,251 | 27 |
| 5500 | 1 | pass | 41.0 | 24,007 | 34 |
| 5500 | 4 | pass | 31.6 | 23,050 | 27 |
| 4500 | 8 | **fail vis 59.5%** | 25.6 | 14,166 | 26 |

every=8 fails visibility exactly as the contract predicts (far lag >4 ticks) —
the optimum sits on the rule boundary, every=4.

## Mechanism / caveat
Win grows with density (scan cost ∝ candidates); at 4,500 the retained-vis
loop on near ticks roughly cancels the saving. A zero-set design (DOORBUSTER
prev4 history) should do better — future experiment. Patch: `stack-v1.patch`.
