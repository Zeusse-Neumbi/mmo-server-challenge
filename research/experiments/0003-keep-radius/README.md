# 0003 — keep radius 150 (not 155)

**Status:** decided — kept (default `TIDE_KEEP_R=150`)
**Source:** Hell Casino #3, Starfall Meadow #5 (both exit view at 150u)
**Bottleneck:** B5

## Hypothesis
The 150–155u hysteresis band is optional: contract requires seeing everyone
≤150u and nobody >155u. Exiting at 150u shrinks far-pair area by ~6%.

## Results (local, hold 5,500, survey=4)
| keep | verdict | fanout ms | B/p/s |
|---|---|---:|---:|
| 155 | pass | 32.6 | 23,618 |
| 150 | pass | 32.1 | 22,675 (−4.0%) |

## Verdict
Kept. Small, free, no visibility loss (100.000% both arms).
