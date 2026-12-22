// Engine rules: stat effectiveness, fight params, hook windows, weight rolls,
// fish values, crate pricing/odds/pity math, boosts, payout multiplier, rank.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRules, payoutMultiplier, NUM_STATS } from '../js/engine/rules.js';
import { SplitMix64 } from '../js/sim/util.js';
import { DATA } from './sim-helpers.mjs';

const R = makeRules(DATA);
const SP = DATA.species.species;
const CRATES = DATA.crates.crates;
const CAPS = DATA.crates.stats.map((s) => s.cap);

test('statEff uses the caps from crates.json and diminishing returns', () => {
  assert.deepEqual(CAPS, [0.6, 0.35, 0.35, 0.5, 1.0, 0.6]);
  for (let i = 0; i < NUM_STATS; i++) {
    const cap = CAPS[i];
    assert.equal(R.statEff(i, 0), 0);
    assert.ok(Math.abs(R.statEff(i, cap) - cap * (1 - Math.exp(-1))) < 1e-12);
    assert.ok(Math.abs(R.statEff(i, cap * 3) - cap * (1 - Math.exp(-3))) < 1e-12);
    assert.ok(R.statEff(i, 1e6) <= cap && R.statEff(i, 1e6) > cap * 0.999999);
    // diminishing returns: each extra unit of stat adds less than the last
    const a = R.statEff(i, 0.1) - R.statEff(i, 0);
    const b = R.statEff(i, 1.1) - R.statEff(i, 1.0);
    assert.ok(a > b);
  }
  const totals = [0.1, 0.05, 0.04, 0.2, 0.3, 0.12];
  const effs = R.statEffs(totals);
  for (let i = 0; i < NUM_STATS; i++) assert.equal(effs[i], R.statEff(i, totals[i]));
});

test('fightDifficulty: base at median, up to +0.25 at record weight, capped at 1', () => {
  const sp = SP[0]; // Sheepshead: 1..5 lb typical, record 21.3, difficulty 15
  const median = Math.sqrt(5);
  assert.ok(Math.abs(R.fightDifficulty(sp, median * 100) - 0.15) < 1e-12);
  assert.ok(Math.abs(R.fightDifficulty(sp, 1000) - 0.3161350969214511) < 1e-12);
  assert.ok(Math.abs(R.fightDifficulty(sp, 2130) - 0.4) < 1e-12);
  assert.ok(R.fightDifficulty(sp, 4000) > 0.4 && R.fightDifficulty(sp, 4000) < 0.5);
  // lighter than median never subtracts
  assert.equal(R.fightDifficulty(sp, 50), 0.15);
  // capped at 1
  assert.equal(R.fightDifficulty(SP[22], 140200), 1);
  assert.equal(R.fightDifficulty(SP[21], 118200), 1);
  // every species: monotonic non-decreasing in weight, within [difficulty/100, 1]
  for (const s of SP) {
    let prev = -1;
    for (const wh of [10, 100, 500, 2000, 5000, 50000, 200000]) {
      const d = R.fightDifficulty(s, wh);
      assert.ok(d >= s.difficulty / 100 - 1e-12 && d <= 1);
      assert.ok(d >= prev, `${s.name} monotonic`);
      prev = d;
    }
  }
});

test('fightParams are rounded to 6 decimals exactly like Rust round_to', () => {
  const p = R.fightParams(SP[2], 0.316, 0, 0, 0);
  assert.deepEqual(p, {
    h: 0.2, fill: 0.0025, drain: 0.002617, sc: 0.8844, rs: 1.0788, style: 1, maxTicks: 7200,
  });
  const up = R.fightParams(SP[2], 0.5, 0.2, 0.3, 0.1);
  assert.deepEqual(up, { h: 0.24, fill: 0.00325, drain: 0.002574, sc: 1.05, rs: 0.95, style: 1, maxTicks: 7200 });
  for (const s of SP) {
    for (let k = 0; k < 25; k++) {
      const d = 0.1 + k * 0.037;
      const q = R.fightParams(s, d, 0.123456789, 0.987654321, 0.111111111);
      assert.equal(q.style, s.fight);
      for (const key of ['h', 'fill', 'drain', 'sc', 'rs']) {
        assert.ok(Math.abs(q[key] * 1e6 - Math.round(q[key] * 1e6)) < 1e-6, `${key} rounded to 6 decimals`);
      }
      assert.ok(Math.abs(q.h - Math.round(0.2 * 1.123456789 * 1e6) / 1e6) < 1e-12);
      assert.ok(q.drain > 0 && q.drain < 0.01);
    }
  }
});

test('hookWindowMs stays within 500..1500 ms and follows 1500 - difficulty*10', () => {
  for (const s of SP) {
    const w = R.hookWindowMs(s);
    assert.ok(Number.isInteger(w) && w >= 500 && w <= 1500);
    assert.equal(w, Math.min(1500, Math.max(500, Math.round(1500 - s.difficulty * 10))));
  }
  assert.equal(R.hookWindowMs(SP[0]), 1350); // difficulty 15
  assert.equal(R.hookWindowMs(SP[14]), 850); // difficulty 65
  assert.equal(R.hookWindowMs(SP[22]), 500); // difficulty 100
});

test('speciesWeight: spawnWeight * (1 + (luck + frenzy) * rarity)', () => {
  const common = SP[0];
  const legendary = SP[22];
  assert.equal(R.speciesWeight(common, 1, false), common.spawnWeight);
  assert.equal(R.speciesWeight(legendary, 0, false), legendary.spawnWeight);
  assert.ok(Math.abs(R.speciesWeight(legendary, 1, false) - legendary.spawnWeight * 4) < 1e-12);
  assert.ok(Math.abs(R.speciesWeight(legendary, 0.4, false) - legendary.spawnWeight * (1 + 1.2)) < 1e-12);
  assert.ok(Math.abs(R.speciesWeight(legendary, 0, true) - legendary.spawnWeight * (1 + 0.75 * 3)) < 1e-12);
});

test('rollWeight: bands, ranges, rounding and determinism', () => {
  const sp = SP[0]; // 1..5 lb typical, record 21.3
  assert.deepEqual(R.rollWeight(sp, 0, 0.5, 0, 0), [224, 0]); // sqrt(5) = 2.236 -> 2.24 lb -> 224
  assert.deepEqual(R.rollWeight(sp, 0, 0, 0, 0), [1810, 2]); // record band: 21.3 * 0.85 = 18.105 -> 18.1
  assert.deepEqual(R.rollWeight(sp, 0, 0.005, 0.5, 0), [989, 1]); // trophy band: 5 + 16.3*0.6*0.5 = 9.89
  assert.deepEqual(R.rollWeight(sp, 0, 0.5, 0, 0), R.rollWeight(sp, 0, 0.5, 0, 0));
  const rng = new SplitMix64(12345);
  let records = 0, trophies = 0, normals = 0;
  for (let i = 0; i < 20000; i++) {
    const [wh, band] = R.rollWeight(sp, 0, rng.f64(), rng.f64(), rng.f64());
    assert.ok(Number.isInteger(wh) && wh >= 20);
    if (band === 2) {
      records++;
      assert.ok(wh >= 1810 && wh <= 2130, `record wh ${wh}`);
    } else if (band === 1) {
      trophies++;
      assert.ok(wh >= 500 && wh <= 500 + (2130 - 500) * 0.6 + 1, `trophy wh ${wh}`);
    } else {
      normals++;
      assert.ok(wh <= 675, `normal wh ${wh}`); // typicalHi * 1.35 = 6.75 lb
    }
  }
  assert.ok(records >= 2 && records <= 25, `record frequency ${records}/20000 (~0.0005)`);
  assert.ok(trophies >= 150 && trophies <= 260, `trophy frequency ${trophies}/20000 (~0.0105)`);
  assert.equal(records + trophies + normals, 20000);
  // Luck widens trophy/record bands.
  const high = 0.0105 * (1 + 1); // luck 1 -> trophy threshold 0.021
  const counts = { lowBand: 0, highBand: 0 };
  const rng2 = new SplitMix64(777);
  for (let i = 0; i < 4000; i++) {
    const u = 0.012 + rng2.f64() * 0.008; // just above the luck-0 trophy threshold
    if (R.rollWeight(sp, 0, u, 0.5, 0.5)[1] === 0) counts.lowBand++;
    if (R.rollWeight(sp, 1, u, 0.5, 0.5)[1] === 1) counts.highBand++;
    assert.ok(u < high);
  }
  assert.equal(counts.lowBand, 4000);
  assert.equal(counts.highBand, 4000);
});

test('fishValueCents and bountyCents', () => {
  const sp = SP[0]; // Sheepshead $1.04/lb
  assert.equal(R.fishValueCents(sp, 224, 0), 233);
  assert.equal(R.fishValueCents(sp, 224, 0.5), 349);
  assert.equal(R.fishValueCents(sp, 1000, 0), 1040); // 10 lb * $1.04
  const releaseOnly = SP[5]; // Red Drum price null
  assert.equal(releaseOnly.price, null);
  assert.equal(R.fishValueCents(releaseOnly, 1234, 0.5), 0);
  assert.equal(R.bountyCents(releaseOnly, 1234), 1234); // $1/lb -> 1234 cents for 12.34 lb
  assert.equal(R.bountyCents(sp, 1234), 0);
  // every species: price null => release-only bounty, otherwise sale value
  for (const s of SP) {
    if (s.price == null) {
      assert.equal(R.fishValueCents(s, 500, 0), 0);
      assert.equal(R.bountyCents(s, 500), 500);
    } else {
      assert.equal(R.bountyCents(s, 500), 0);
      assert.ok(R.fishValueCents(s, 500, 0) > 0);
    }
  }
});

test('boxPriceCents: base * (1 + 0.12n)^1.5 rounded to cents', () => {
  assert.deepEqual([0, 1, 2, 5, 9, 19].map((n) => R.boxPriceCents(CRATES[0], n)), [1000, 1185, 1381, 2024, 3000, 5940]);
  assert.deepEqual([0, 1, 10, 29].map((n) => R.boxPriceCents(CRATES[1], n)), [5000, 5926, 16316, 47412]);
  assert.deepEqual([0, 1, 50].map((n) => R.boxPriceCents(CRATES[2], n)), [30000, 35559, 555608]);
  for (const box of CRATES) {
    let prev = 0;
    for (let n = 0; n < 40; n++) {
      const p = R.boxPriceCents(box, n);
      assert.ok(Number.isInteger(p) && p > prev);
      prev = p;
    }
  }
});

test('boxOdds: base odds, Epic soft pity and Legendary soft pity', () => {
  const t0 = CRATES[0]; // Tackle Tin: 0.75 / 0.22 / 0.03 / 0, epicPity 10, epicSoft 5
  const o0 = R.boxOdds(t0, 0, 0);
  assert.ok(Math.abs(o0[0] - 0.75) < 1e-12 && Math.abs(o0[1] - 0.22) < 1e-12 && Math.abs(o0[2] - 0.03) < 1e-12 && o0[3] === 0);
  assert.ok(Math.abs(R.boxOdds(t0, 4, 0)[2] - 0.03) < 1e-12); // soft pity starts at sinceEpic 5
  assert.ok(Math.abs(R.boxOdds(t0, 5, 0)[2] - 0.092) < 1e-12);
  assert.ok(Math.abs(R.boxOdds(t0, 9, 0)[2] - 0.34) < 1e-12); // 10th crate since last epic
  for (let se = 0; se < 15; se++) {
    const o = R.boxOdds(t0, se, 0);
    assert.ok(Math.abs(o[0] + o[1] + o[2] + o[3] - 1) < 1e-12);
  }
  const t2 = CRATES[2]; // Deep-Sea Case: legendaryPity 25, legendarySoft 15
  const a = R.boxOdds(t2, 0, 14);
  assert.ok(Math.abs(a[3] - 0.08) < 1e-12);
  const b = R.boxOdds(t2, 0, 15);
  assert.ok(Math.abs(b[3] - 0.106) < 1e-12);
  const c = R.boxOdds(t2, 0, 24);
  assert.ok(Math.abs(c[3] - 0.34) < 1e-12);
  assert.ok(Math.abs(c[0] + c[1] + c[2] + c[3] - 1) < 1e-12);
  const t1 = CRATES[1]; // Surveyor's: legendaryPity 40, soft 25, pLegendary 0.02
  assert.ok(Math.abs(R.boxOdds(t1, 0, 39)[3] - 0.34) < 1e-12);
  // Odds are always valid probabilities.
  for (const box of CRATES) {
    for (let se = 0; se <= 15; se++) {
      for (let sl = 0; sl <= 45; sl += 5) {
        const o = R.boxOdds(box, se, sl);
        for (const v of o) assert.ok(v >= -1e-12 && v <= 1 + 1e-12);
        assert.ok(Math.abs(o.reduce((x, y) => x + y, 0) - 1) < 1e-9);
      }
    }
  }
});

test('tierFromU maps uniforms to rarities and boostAmount rounds to 3 decimals', () => {
  const odds = [0.5, 0.3, 0.15, 0.05];
  assert.equal(R.tierFromU(odds, 0.0), 3);
  assert.equal(R.tierFromU(odds, 0.0499), 3);
  assert.equal(R.tierFromU(odds, 0.05), 2);
  assert.equal(R.tierFromU(odds, 0.1999), 2);
  assert.equal(R.tierFromU(odds, 0.2), 1);
  assert.equal(R.tierFromU(odds, 0.4999), 1);
  assert.equal(R.tierFromU(odds, 0.5), 0);
  assert.equal(R.tierFromU(odds, 0.999999), 0);
  assert.equal(R.boostAmount(0, 0.5), 0.015); // 0.010..0.020
  assert.equal(R.boostAmount(3, 0.5), 0.135); // 0.120..0.150
  assert.equal(R.boostAmount(2, 0), 0.06);
  for (let r = 0; r < 4; r++) {
    const def = DATA.species.rarities[r];
    const v = R.boostAmount(r, 0.3333);
    assert.equal(v, Math.round(v * 1000) / 1000);
    assert.ok(v >= def.boostLo && v <= def.boostHi);
  }
});

test('Tidebook payout multiplier: max(minPayout, floor2(0.95 / p))', () => {
  assert.equal(R.payoutMultiplier(0.25), 3.8);
  assert.equal(R.payoutMultiplier(0.5), 1.9);
  assert.equal(R.payoutMultiplier(1 / 3), 2.85);
  assert.equal(R.payoutMultiplier(1), 1.01);
  assert.equal(R.payoutMultiplier(0.96), 1.01);
  assert.equal(R.MULTIPLIER(0.25), 3.8);
  assert.equal(payoutMultiplier(0.2), 4.75);
  assert.equal(payoutMultiplier(0.01), 95);
});

test('computeRank: points = stamps + floor(seen/4); rank 7 needs Full Almanac', () => {
  const r = (stamps, seen) => R.computeRank(stamps, seen);
  assert.equal(r(0, 0).rankIndex, 0);
  assert.equal(r(0, 0).rankName, 'Deputy Warden');
  assert.equal(r(1, 0).rankIndex, 1);
  assert.equal(r(2, 0).rankIndex, 2);
  assert.equal(r(3, 0).rankIndex, 2);
  assert.equal(r(4, 0).rankIndex, 3);
  assert.equal(r(7, 0).rankIndex, 4);
  assert.equal(r(0, 16).rankIndex, 3); // 4 points from 16 species -> Linekeeper
  assert.equal(r(0, 16).points, 4);
  assert.equal(r(10, 0).rankIndex, 5);
  assert.equal(r(14, 0).rankIndex, 6);
  assert.equal(r(14, 0).rankName, 'Titanographer');
  assert.equal(r(17, 0).rankIndex, 6);
  // 18 points without Full Almanac must stay capped at rank 6 (Titanographer).
  assert.equal(r(14, 16).points, 18);
  assert.equal(r(14, 16).rankIndex, 6);
  assert.equal(r(17, 4).rankIndex, 6);
  // 18 stamps = Full Almanac -> rank 7 Keeper of the Almanac.
  assert.equal(r(18, 0).rankIndex, 7);
  assert.equal(r(18, 0).rankName, 'Keeper of the Almanac');
  assert.equal(r(18, 0).fullAlmanac, true);
  assert.equal(r(18, 0).nextRank, null);
  // nextRank pointer
  assert.deepEqual(r(1, 0).nextRank, { threshold: 2, name: 'Wake Watcher' });
  assert.equal(r(14, 16).nextRank.threshold, 18);
  assert.equal(r(14, 16).nextRank.name, 'Keeper of the Almanac');
});
