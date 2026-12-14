# 0012 — SIMD distance prefilter in build_view scan

**Status:** running
**Source:** DOORBUSTER #8, ABYSS #9, Million-Pound Fish #11
**Bottleneck:** B1

## Hypothesis
The per-candidate scalar distance test (dx*dx+dy*dy vs r_now^2) in `build_view`
runs over every player in the circle-clipped row segment, including the
cell-corner candidates outside the circle. An AVX2 prefilter (8-wide,
non-FMA mul+add so results are bit-identical to scalar) computes all 8
distances at once and skips chunks whose mask is zero; set bits run the
unchanged scalar body. Expected: fan-out ms drops with density; semantics
(visible sets, sends, leaves) unchanged.

## Independent variable
`TIDE_SIMD` ∈ {1 (default, runtime AVX2 detect), 0 (scalar path)}.
Local build is generic x86-64, so the AVX2 kernel is a
`#[target_feature(enable="avx2")]` function behind runtime detection —
works with or without `-C target-cpu=native` (submission build).

## Protocol
Hold 5,500 x 45 s, openwest terrain, defaults (survey=4, keep=150, uniform
spawn), ramp warmup, 2+2 cores. A/B same binary, toggle only. Primary
metric: server fanout ms (median); secondary: verdict, bytes/player/s,
fanout at 6,000 if 5,500 shows a clear win.

## Results (hold 5,500 x 45 s, openwest, same binary)
| TIDE_SIMD | fanout ms (2 runs) | verdict |
|---|---|---|
| 0 (scalar) | 25.84, 25.65 | pass |
| 1 (AVX2) | 27.26, 26.29 | pass |

Neutral-to-negative: row segments are circle-clipped, so most candidates are
in-range and the distance test isn't the cost — the scalar body (stamp,
pushes, packing) is. **Verdict: not kept as default** (opt-in via
`TIDE_SIMD=1`); DOORBUSTER's SIMD gain came from cell classification at
official density, not per-candidate distance.
