# 0006 — uniform whole-map spawns

**Status:** decided — kept (default `TIDE_SPAWN=uniform`)
**Source:** Arena #4, Meadow #5, Snow #7 (quietest-of-8), Xenofauna #12 (√n spiral)
**Bottleneck:** B5

## Hypothesis
Beach-strip spawns concentrate 20% users + 1%/min churn rejoins on a 1-D line;
uniform spawns over all layer-0 cells thin the crowd a viewer sees.

## Results (local, hold 5,500, survey=4 keep=150, Tidepool terrain)
| spawn | B/p/s | fanout ms | verdict |
|---|---:|---:|---|
| beach | 23,004 | 32.2 | pass |
| uniform | 19,630 (−14.7%) | 31.6 | pass |

## Bug found & fixed
Initial uniform implementation (random points + legal check, 64 tries) could
fall back to an illegal cell (~0.1% of bots), each failing terrain checks every
tick — caught by openwest ramp (0.2002% terrain failures). Fixed by
precomputing `spawn_cells` (all layer-0 cells) and sampling from the list.
