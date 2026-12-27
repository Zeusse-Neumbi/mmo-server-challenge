// Every Tidepool / Tides of Titans formula, ported from
// crates/common/src/rules.rs. Browser-safe ESM: no JSON imports, no DOM, no
// Math.random. Data-dependent formulas are bound once by makeRules(data);
// pure formulas are also exported directly for the local adapter.

export const NUM_STATS = 6;
export const STAT = Object.freeze({ REEL: 0, LINE: 1, ROD: 2, MARKET: 3, LUCK: 4, BITE: 5 });
export const BAND_NORMAL = 0;
export const BAND_TROPHY = 1;
export const BAND_RECORD = 2;
export const HOOK_WINDOW_MIN_MS = 500;
export const HOOK_WINDOW_MAX_MS = 1500;

/** Pure floor-to-2-decimals used for the Tidebook payout multiplier. */
export const round2 = (v) => Math.floor(v * 100 + 1e-9) / 100;
export const round3 = (v) => Math.round(v * 1000) / 1000;
export const round6 = (v) => Math.round(v * 1e6) / 1e6;

/** Exact integer Tidebook payout multiplier in hundredths: floor(95 * total / hits). */
export function payoutMultiplierCents(hits, total, minPayout = 1.01) {
  const minCents = Math.round(minPayout * 100);
  if (!(hits > 0) || !(total > 0)) return minCents;
  return Math.max(minCents, Math.floor((95 * total) / hits));
}

/** Tidebook payout multiplier: max(minPayout, floor2(0.95 / p)). */
export function payoutMultiplier(p, minPayout = 1.01) {
  const minCents = Math.round(minPayout * 100);
  if (!(p > 0)) return minCents / 100;
  return Math.max(minCents, Math.floor(95 / p + 1e-9)) / 100;
}
export const MULTIPLIER = payoutMultiplier;

/** Exact tenth-chit return for a whole-chit stake and integer-cent multiplier. */
export function returnsTenths(stake, multiplierCents) {
  return Math.floor((stake * multiplierCents) / 10);
}

const DEFAULT_CAPS = [0.6, 0.35, 0.35, 0.5, 1.0, 0.6];
const DEFAULT_RARITIES = [
  { boostLo: 0.01, boostHi: 0.02 },
  { boostLo: 0.03, boostHi: 0.05 },
  { boostLo: 0.06, boostHi: 0.09 },
  { boostLo: 0.12, boostHi: 0.15 },
];

function statEffWithCaps(i, total, caps) {
  const cap = caps[i];
  return cap * (1 - Math.exp(-total / cap));
}

export function statEff(i, total, caps = DEFAULT_CAPS) {
  return statEffWithCaps(i, total, caps);
}

export function statEffs(totals, caps = DEFAULT_CAPS) {
  const out = new Array(caps.length);
  for (let i = 0; i < caps.length; i++) out[i] = statEffWithCaps(i, totals[i], caps);
  return out;
}

/** Base difficulty plus up to +0.25 for fish heavier than the median, 0..1. */
export function fightDifficulty(sp, weightHundredths) {
  const median = Math.sqrt(sp.typicalLo * sp.typicalHi);
  const weightLb = weightHundredths / 100;
  const extra = 0.25 * Math.max(0, Math.log(weightLb / median)) / Math.log(sp.recordLb / median);
  return Math.min(sp.difficulty / 100 + extra, 1);
}

export function fightParams(sp, difficulty, rod, reel, line) {
  return {
    h: round6(0.2 * (1 + rod)),
    fill: round6(0.0025 * (1 + reel)),
    drain: round6(0.0022 * (1 + 0.6 * difficulty) * (1 - line)),
    sc: round6(0.6 + 0.9 * difficulty),
    rs: round6(1.3 - 0.7 * difficulty),
    style: sp.fight,
    maxTicks: 7200,
  };
}

export function hookWindowMs(sp) {
  const raw = Math.round(1500 - sp.difficulty * 10);
  return Math.min(HOOK_WINDOW_MAX_MS, Math.max(HOOK_WINDOW_MIN_MS, raw));
}

/**
 * Species weight. Third argument is the wake boolean (inside hotspot): true
 * adds the 0.75 frenzy bonus. A numeric third argument is accepted as a raw
 * bonus for older callers.
 */
export function speciesWeight(sp, luck, wake) {
  let bonus;
  if (wake === true) bonus = 0.75;
  else if (typeof wake === 'number') bonus = wake;
  else bonus = wake ? 0.75 : 0;
  return sp.spawnWeight * (1 + (luck + bonus) * sp.rarity);
}

/** Weighted species draw: smallest -ln(1-u)/w wins, one draw per species. */
export function pickSpecies(speciesList, luck, frenzy, draws) {
  const next = typeof draws === 'function' ? draws : () => draws.shift();
  let best = null;
  let bestKey = Infinity;
  for (const sp of speciesList) {
    const w = sp.spawnWeight * (1 + (luck + (frenzy ? 0.75 : 0)) * sp.rarity);
    const u = next();
    if (!(w > 0)) continue;
    const key = -Math.log(1 - u) / w;
    if (key < bestKey) {
      bestKey = key;
      best = sp;
    }
  }
  return best;
}

function rollWeightCore(sp, luck, u, a, b) {
  const rec = 0.0005 * (1 + 2 * luck);
  const tro = 0.0105 * (1 + luck);
  let w;
  let band;
  if (u < rec) {
    w = sp.recordLb * (0.85 + 0.15 * a);
    band = BAND_RECORD;
  } else if (u < tro) {
    w = sp.typicalHi + (sp.recordLb - sp.typicalHi) * 0.6 * a;
    band = BAND_TROPHY;
  } else {
    const mu = (Math.log(sp.typicalLo) + Math.log(sp.typicalHi)) / 2;
    const sg = Math.log(sp.typicalHi / sp.typicalLo) / 2.5631;
    const g = Math.sqrt(-2 * Math.log(1 - a)) * Math.cos(2 * Math.PI * b);
    const raw = Math.exp(mu + sg * g);
    w = Math.max(0.2, Math.min(raw, sp.typicalHi * 1.35));
    band = BAND_NORMAL;
  }
  w = w < 10 ? Math.round(w * 100) / 100 : Math.round(w * 10) / 10;
  return [Math.round(w * 100), band];
}

function asRollResult(weightHundredths, band) {
  const arr = [weightHundredths, band];
  Object.defineProperties(arr, {
    weightHundredths: { value: weightHundredths },
    band: { value: band },
  });
  return arr;
}

/** Weight roll: array [weightHundredths, band] (also .weightHundredths/.band). */
export function rollWeight(sp, luck, u, a, b) {
  const out = rollWeightCore(sp, luck, u, a, b);
  return asRollResult(out[0], out[1]);
}

export function fishValueCents(sp, weightHundredths, marketEff) {
  if (sp.price == null) return 0;
  return Math.round((weightHundredths / 100) * sp.price * (1 + marketEff) * 100);
}

export function bountyCents(sp, weightHundredths) {
  return sp.price == null ? weightHundredths : 0;
}

export function boxPriceCents(box, bought) {
  const x = 1 + 0.12 * bought;
  return Math.round(box.basePriceCents * x * Math.sqrt(x));
}

export function boxOdds(box, sinceEpic, sinceLegendary) {
  let e = box.pEpic;
  let l = box.pLegendary;
  if (box.epicSoft != null && sinceEpic >= box.epicSoft) {
    e += ((sinceEpic - box.epicSoft + 1) * Math.max(0.34 - box.pEpic, 0)) /
      Math.max(box.epicPity - box.epicSoft, 1);
  }
  if (box.pLegendary > 0 && box.legendarySoft != null && box.legendaryPity != null) {
    if (sinceLegendary >= box.legendarySoft) {
      l += ((sinceLegendary - box.legendarySoft + 1) * Math.max(0.34 - box.pLegendary, 0)) /
        Math.max(box.legendaryPity - box.legendarySoft, 1);
    }
  }
  l = Math.min(l, 1);
  e = Math.min(e, 1 - l);
  const r = Math.min(box.pRare, 1 - l - e);
  const c = Math.max(1 - l - e - r, 0);
  return [c, r, e, l];
}

export function tierFromU(odds, u) {
  if (u < odds[3]) return 3;
  if (u < odds[3] + odds[2]) return 2;
  if (u < odds[3] + odds[2] + odds[1]) return 1;
  return 0;
}

export function boostAmount(rarity, u) {
  const r = typeof rarity === 'object' && rarity !== null ? rarity : DEFAULT_RARITIES[rarity];
  return round3(r.boostLo + u * (r.boostHi - r.boostLo));
}

export function looksInhuman(toggles, ticks) {
  return toggles / Math.max(ticks / 60, 1) > 15;
}

export function rollBand(bands, u) {
  const total = bands.reduce((a, b) => a + b.weight, 0);
  let acc = 0;
  for (let i = 0; i < bands.length; i++) {
    acc += bands[i].weight / total;
    if (u < acc) return i;
  }
  return bands.length - 1;
}

export function wakeForCrowd(wakeBonus, crowd) {
  for (const row of wakeBonus) {
    if (crowd >= row.minCrowd && crowd <= row.maxCrowd) return row;
  }
  return wakeBonus[0];
}

export function makeRules(data) {
  const gameplay = data.gameplay;
  const speciesData = data.species;
  const cratesData = data.crates;
  const caps = cratesData.stats.map((s) => s.cap);
  const rarities = speciesData.rarities;
  const ranks = gameplay.ranks;
  const fullAlmanacRankDefault = gameplay.fullAlmanacRank ?? 7;
  const fullAlmanacStamps = gameplay.fullAlmanacStamps ?? 18;
  const minPayout = gameplay.tidebook?.minPayout ?? 1.01;
  const wakeRows = gameplay.wakeBonus || [];
  const bands = gameplay.bands || [];

  function statEff(i, total) {
    return statEffWithCaps(i, total, caps);
  }

  function statEffs(totals) {
    const out = new Array(NUM_STATS);
    for (let i = 0; i < NUM_STATS; i++) out[i] = statEffWithCaps(i, totals[i], caps);
    return out;
  }

  function speciesWeight(sp, luck, wake) {
    return sp.spawnWeight * (1 + (luck + (wake ? 0.75 : 0)) * sp.rarity);
  }

  function pickSpecies(speciesList, luck, frenzy, draws) {
    const next = typeof draws === 'function' ? draws : () => draws.shift();
    let best = null;
    let bestKey = Infinity;
    for (const sp of speciesList) {
      const w = speciesWeight(sp, luck, !!frenzy);
      const u = next();
      if (!(w > 0)) continue;
      const key = -Math.log(1 - u) / w;
      if (key < bestKey) {
        bestKey = key;
        best = sp;
      }
    }
    return best;
  }

  function rollWeight(sp, luck, u, a, b) {
    const out = rollWeightCore(sp, luck, u, a, b);
    return asRollResult(out[0], out[1]);
  }

  function boostAmount(rarity, u) {
    const r = typeof rarity === 'object' && rarity !== null ? rarity : rarities[rarity];
    return round3(r.boostLo + u * (r.boostHi - r.boostLo));
  }

  function computeRank(stampsEarned, seenCount, fullAlmanacRank = fullAlmanacRankDefault) {
    const points = stampsEarned + Math.floor(seenCount / 4);
    let rankIndex = 0;
    for (let i = 0; i < ranks.length; i++) {
      if (ranks[i].threshold <= points) rankIndex = i;
    }
    if (rankIndex >= fullAlmanacRank && stampsEarned < fullAlmanacStamps) {
      rankIndex = fullAlmanacRank - 1;
    }
    rankIndex = Math.max(0, Math.min(rankIndex, ranks.length - 1));
    const rank = ranks[rankIndex];
    const next = ranks[rankIndex + 1];
    return {
      rankIndex,
      rankName: rank ? rank.name : '',
      points,
      nextRank: next ? { threshold: next.threshold, name: next.name } : null,
      fullAlmanac: stampsEarned >= fullAlmanacStamps,
    };
  }

  function bundleMultiplier(p) {
    return payoutMultiplier(p, minPayout);
  }

  function bundleMultiplierCents(hits, total) {
    return payoutMultiplierCents(hits, total, minPayout);
  }

  return {
    statEff,
    statEffs,
    fightDifficulty,
    round6,
    fightParams,
    hookWindowMs,
    speciesWeight,
    pickSpecies,
    rollWeight,
    fishValueCents,
    bountyCents,
    boxPriceCents,
    boxOdds,
    tierFromU,
    boostAmount,
    computeRank,
    round2,
    returnsTenths,
    MULTIPLIER: bundleMultiplier,
    payoutMultiplier: bundleMultiplier,
    payoutMultiplierCents: bundleMultiplierCents,
    wakeForCrowd: (crowd) => wakeForCrowd(wakeRows, crowd),
    looksInhuman,
    rollBand: (u) => rollBand(bands, u),
  };
}

// Backwards-compatible alias for callers that used the earlier bundle name.
export const createRules = makeRules;
