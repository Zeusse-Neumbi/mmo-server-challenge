# 0015 — zero-set survey (persistent visible set)

**Status:** running
**Source:** DOORBUSTER #8 (prev4-history AOI)
**Bottleneck:** B1 (peak minutes; official v1 cliff analysis)

## Hypothesis
Exp 0002's temporal survey still rebuilds the visible list every tick:
stamp all visible (O(V)), scan, push retained far players into vis_new
(O(V)). At official density V is ~4x local and fan-out spikes 30->57 ms in
hotspot-jump minutes. A persistent per-viewer hash set of (slot,id):
full ticks unchanged (stamp scan + set rebuild from new vis); near ticks
skip stamping/retain entirely — near candidates probe the set (hit = send,
miss = enter+insert into vis append-only). Semantics identical: far enters
only on full ticks (<=4 tick lag), leaves only on full ticks, near enters
immediate.

## Independent variable
`TIDE_ZEROSET` (1 = on). Protocol: hold 5,500 and 6,000 x 45 s openwest
A/B same binary (local effect expected small — density lower than
official; conformance check at 200 bots validates visibility semantics),
plus local ramp with defaults.

## Results
- Conformance (200 bots, 70 s, zero-set on): **CONFORMANT** (visibility semantics preserved).
- Hold 6,000 x 45 s pairs (senders=2): off 19.89 / on 18.68 ms; on 20.83 / off 19.55 ms
  → locally neutral at pilot density (visible sets small; stamp+retain cheap).
- Hold **6,500 with zero-set on: PASS** (p95 27/35 ms, fanout 20.41 ms) — past the
  old local cliff; the full v2 stack (flush8+senders2+rebase/shed+bobber+zero-set)
  ramps to 7,000 locally (void only from local bot-generator overload).
- Official v1 logs (11,500; spike fanout 57 ms @12.5k) show the O(V) rebuild
  scales with visible-set size, ~4x local. **Verdict: kept default-on**
  (TIDE_ZEROSET=0 opts out); self-healing — set rebuilt from vis every full
  survey (≤4 ticks), so near-tick errors cannot accumulate.
