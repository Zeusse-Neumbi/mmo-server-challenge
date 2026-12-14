# 0017 — per-cell classification scanning

**Status:** implemented, benchmarking locally (2026-12-14)
**Source:** DOORBUSTER #8 (cell classification behind its −25–33% survey CPU)
**Bottleneck:** B1 (official peak fan-out; v1 official logs: 57 ms spikes @12.5k)

## Hypothesis
Most scan cells are fully inside the AOI (150u) or NEAR (50u) disc. For those,
per-candidate distance tests are provably redundant: classification computes
each cell's farthest-corner distance² once (closed-cell bounds = conservative,
same IEEE ops as the scalar path) and routes:
- fully inside NEAR → zero-set near body with no distance at all
- fully inside AOI+scan-radius → stamp body with no distance; near-send and
  chat decisions come from the classification flags (guaranteed bounds)
- partial cells → existing scalar/AVX2 distance scans unchanged
Cells entirely outside the scan disc are skipped wholesale (nearest-point test).

## Independent variable
`TIDE_CLASSIFY` (1 = on; default currently OFF pending A/B + conformance).

## Protocol
Conformance first (200 bots/70 s, classify on — visibility semantics are the
risk), then hold 6,000 and 6,500 x 45 s openwest A/B same binary
(senders=2, v2 defaults otherwise). Local effect expected small (distance is
cheap at local density per exp 0012); official-density effect is the bet,
same rationale as 0015 zero-set.

## Results (openwest, senders=2, v2 defaults otherwise)
- Conformance (200 bots/70 s, classify on): **CONFORMANT**.
- Hold 6,000 fanout: off 33.34 / on 34.49 (subagent-contention run, discarded);
  clean pair: off 22.93 / on 23.54 ms.
- Hold 6,500 fanout: off 25.63 / on 26.96 ms. Visibility 1.000 in all runs.
Consistent slight negative locally: per-cell classification overhead
(~169 cells/viewer/tick) costs more than the distance tests it saves,
because the stamp/probe/push body remains per candidate either way
(same reason exp 0012 SIMD was neutral).

## Verdict
**Not kept as default** (code retained behind `TIDE_CLASSIFY=1`, main tree
only — NOT synced to submission). At official density candidates/cell grow
~4× while classification overhead is per-cell constant, so the sign could
flip there; revisit only if v2 logs show distance-bound (not body-bound)
fan-out. The density lever (0016 venue) remains the primary path to 22k.
