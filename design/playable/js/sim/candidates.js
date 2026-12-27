// Tidebook candidates for a period, computed from that period's hotspot +
// the deterministic 4,096-ray scan, cached per period and named from atolls.

import { candidates } from '../engine/hotspot.js';

export function candidatesForPeriod(state, ctx, period = state.period) {
  const cached = state.candidatesCache.get(period);
  if (cached) return cached;
  const hs = state.hotspots[period];
  if (!hs) return [];
  const rays = ctx.tidebookCfg.candidatesRays;
  const list = candidates(hs.x, hs.y, { rays, gameplay: ctx.data.gameplay }).map((c) => ({
    atoll: c.atoll,
    atollName: ctx.atollNames[c.atoll] ?? `Atoll ${c.atoll + 1}`,
    hits: c.hits,
    p: c.p,
    percent: c.percent,
    multiplierCents: c.multiplierCents,
    multiplier: c.multiplier,
  }));
  state.candidatesCache.set(period, list);
  return list;
}
