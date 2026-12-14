# 0011 — extension traffic audit (bobbers)

**Status:** running
**Source:** Hell Casino #3 flags-byte pattern; Tidepool ext audit
**Bottleneck:** B8

## Audit findings (code)
- `S_BOBBERS` (0xA6): every viewer, every tick, one 6-byte entry per *sent*
  player with a cast out — pure repeats: a bobber offset is fixed from cast
  to clear. Web client stores it persistently per entity (`web/app.js`
  S.BOBBERS handler) and only draws it while activity > 0.
- `S_WORLD` minimap: ~1 KB broadcast at density interval — small.
- `S_WALLET` on USE/layer/catch events only — small.
- `S_FEED`: rare events only — negligible.

## Hypothesis
Gating bobber entries to cast (FL_CHANGED) and enter ticks cuts repeated
ext bytes with zero client-visible change. Variable: `TIDE_BOBBER_GATE`
(1 = gated). Protocol: hold 5,500 x 45 s openwest, A/B same binary.

## Results (hold 5,500 x 45 s, openwest)
| gate | bytes/player/s (bot) | fanout ms | verdict |
|---|---|---:|---|
| 0 | 13,775 | 25.71 | pass |
| 1 | 13,797 | 26.18 | pass |

Bobber repeats are <2% of traffic (bots cast rarely at the hotspot), so the
gate is byte-neutral locally. **Verdict: kept default-on** — lossless by
construction (client persists offsets), removes guaranteed-waste work,
protects the NIC budget at official density where fishing fraction differs.
