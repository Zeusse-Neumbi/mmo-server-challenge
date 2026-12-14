# 0004 — counting-sort grid

**Status:** decided — kept, *inconclusive locally*
**Source:** Arena #4, Meadow #5, Ghost #6, DOORBUSTER #8 (all counting-sort; stock Tidepool code actually parallel-sorts)
**Bottleneck:** B1 (grid rebuild)

## Hypothesis
Serial counting sort O(N+160k) beats parallel comparison sort O(N log N) +
160k binary searches, increasingly so as N grows.

## Results (local, hold 5,500)
| grid | grid ms | fanout ms | verdict |
|---|---:|---:|---|
| sort (stock) | 0.44–0.57 | ~32 | pass |
| counting | 0.74–0.90 | ~32 | pass |

Locally neutral-to-slightly-negative at 5.5k (serial 160k prefix dominates).
Kept on scaling grounds; revisit verdict at ≥15k on the official box.
Implementation: count → prefix into `start` → scatter; payload arrays still parallel.
