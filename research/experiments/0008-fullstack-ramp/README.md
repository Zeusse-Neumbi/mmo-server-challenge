# 0008 — full stack local ramp

**Status:** decided — submission v1 assembled from exps 0002–0007
**Bottleneck:** B1+B5 combined

## Hypothesis
Stacking the kept wins (survey4 + keep150 + counting + recvmmsg + uniform
spawn + density terrain) raises the local ramp ceiling materially over stock.

## Results (local ramp: start500 step500 step-secs30 window20 half250, 2+2 cores)
| config | local score | B/p/s (bot) |
|---|---:|---:|
| stock Tidepool (0001) | 4,500 | ~19–45k |
| full stack + venue terrain | 6,250 | 14,727 |
| full stack + openwest terrain | 6,000 | 19,961 |

+33–39% locally. Failure mode at ceiling is still a cliff (p95 26 ms @6,000 →
1,354 ms @6,500 on venue) — locally that's CPU/loopback saturation; officially
the same shape is ENA allowance (experiments 0008-pacing/0009 next).

Submission: `submissions/openwater-zeusse-neumbi/` (openwest), conformance
25/25 PASS locally (200 bots, 75 s). Official score unknown until benchmarked.
