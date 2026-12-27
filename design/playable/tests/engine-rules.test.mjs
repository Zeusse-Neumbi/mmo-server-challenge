import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  makeRules, round2, round6, payoutMultiplier, payoutMultiplierCents, returnsTenths, MULTIPLIER,
} from '../js/engine/rules.js';
import { SplitMix64 as EngineSplitMix64, largestRemainder } from '../js/engine/hotspot.js';
import { SplitMix64 as SimSplitMix64, largestRemainder as simLargestRemainder } from '../js/sim/util.js';
import { looksInhuman as ruleLooksInhuman, rollBand } from '../js/engine/rules.js';
import { looksInhuman as simLooksInhuman, rollBandIndex } from '../js/sim/landing.js';

const load = (name) => JSON.parse(fs.readFileSync(new URL(`../data/${name}`, import.meta.url), 'utf8'));
const data = { gameplay: load('gameplay.json'), species: load('species.json'), crates: load('crates.json') };
const rules = makeRules(data);
const sp = (id) => data.species.species[id];
const box = (tier) => data.crates.crates[tier];

function close(a, b, eps = 1e-12) {
  assert.ok(Math.abs(a - b) <= eps, `${a} !~ ${b}`);
}
function assertOdds(actual, expected) {
  assert.equal(actual.length, 4);
  for (let i = 0; i < 4; i++) close(actual[i], expected[i]);
}

test('round2 / round6 / payout multipliers', () => {
  assert.equal(round2(1.999), 1.99);
  assert.equal(round2(0.1 + 0.2), 0.3);
  assert.equal(round2(0.95 / 0.4), 2.37);
  assert.equal(round6(0.1234567), 0.123457);
  assert.equal(payoutMultiplier(0.5), 1.9);
  assert.equal(payoutMultiplier(0.4), 2.37);
  assert.equal(payoutMultiplier(0.99), 1.01);
  assert.equal(MULTIPLIER(0.4), 2.37);
  assert.equal(rules.payoutMultiplier(0.5), 1.9);
  assert.equal(rules.MULTIPLIER(0.99), 1.01);
  assert.equal(rules.round2(1.999), 1.99);
});

test('exact integer Tidebook odds helpers and single-source shared math helpers', () => {
  assert.deepEqual([payoutMultiplierCents(44, 86, 1.01), payoutMultiplierCents(37, 81, 1.01), payoutMultiplierCents(1, 1, 1.01), payoutMultiplierCents(0, 10, 1.01)], [185, 207, 101, 101]);
  assert.deepEqual([returnsTenths(10, 113), returnsTenths(10, 207), returnsTenths(15, 389)], [113, 207, 583]);
  assert.deepEqual([rules.payoutMultiplierCents(44, 86), rules.returnsTenths(10, 207)], [185, 207]);
  assert.deepEqual([EngineSplitMix64 === SimSplitMix64, largestRemainder === simLargestRemainder, ruleLooksInhuman === simLooksInhuman, rollBand === rollBandIndex], [true, true, true, true]);
  assert.deepEqual(largestRemainder([44, 21, 21], 100), [51, 25, 24]);
  assert.equal(ruleLooksInhuman(160, 600), true);
  assert.equal(rollBand([{ weight: 85 }, { weight: 12 }, { weight: 3 }], 0.9), 1);
});

test('statEff and statEffs match diminishing returns', () => {
  assert.equal(rules.statEff(0, 0), 0);
  close(rules.statEff(0, 0.6), 0.6 * (1 - Math.exp(-1)));
  close(rules.statEff(3, 0.25), 0.5 * (1 - Math.exp(-0.5)));
  const effs = rules.statEffs([0, 0.35, 0.35, 0.5, 1, 0.6]);
  assert.equal(effs.length, 6);
  const expected = [0, 0.22124219558999517, 0.22124219558999517, 0.31606027941427883, 0.6321205588285577, 0.3792723352971346];
  for (let i = 0; i < 6; i++) close(effs[i], expected[i]);
});

test('fightDifficulty ports the median/log formula and clamps at 1', () => {
  assert.equal(rules.fightDifficulty(sp(0), 100), 0.15);
  close(rules.fightDifficulty(sp(0), 500), 0.23925501318383358);
  assert.equal(rules.fightDifficulty(sp(0), 1000000000), 1);
  const med = Math.sqrt(sp(0).typicalLo * sp(0).typicalHi);
  const want = Math.min(sp(0).difficulty / 100 + 0.25 * Math.log(5 / med) / Math.log(sp(0).recordLb / med), 1);
  assert.equal(rules.fightDifficulty(sp(0), 500), want);
});

test('fightParams rounds to 6 decimals and mirrors rules.rs', () => {
  assert.deepEqual(rules.fightParams(sp(0), 0.15, 0.1, 0.2, 0.05), {
    h: 0.22,
    fill: 0.003,
    drain: 0.002278,
    sc: 0.735,
    rs: 1.195,
    style: 0,
    maxTicks: 7200,
  });
  const p = rules.fightParams(sp(6), 0.85, 0.25, 0.4, 0.2);
  assert.equal(p.style, 4);
  assert.equal(p.maxTicks, 7200);
  assert.equal(p.h, 0.25);
  assert.equal(p.fill, 0.0035);
});

test('hookWindowMs clamps and rounds', () => {
  assert.equal(rules.hookWindowMs(sp(0)), 1350);
  assert.equal(rules.hookWindowMs({ difficulty: 92 }), 580);
  assert.equal(rules.hookWindowMs({ difficulty: 120 }), 500);
  assert.equal(rules.hookWindowMs({ difficulty: -10 }), 1500);
  assert.equal(rules.hookWindowMs({ difficulty: 15.4 }), 1346);
});

test('speciesWeight and pickSpecies use Efraimidis-Spirakis draws', () => {
  assert.equal(rules.speciesWeight(sp(4), 0, false), 10);
  assert.equal(rules.speciesWeight(sp(4), 0, true), 17.5);
  assert.equal(rules.speciesWeight(sp(6), 0.5, false), 5);
  close(rules.speciesWeight(sp(6), 0.5, true), 9.5);

  const list = [sp(0), sp(4)]; // weights 25 and 10 at luck 0, not frenzy
  const seq = (...vals) => {
    let i = 0;
    return () => vals[i++];
  };
  // keys: sp0 -ln(0.5)/25 = .0277; sp4 -ln(0.5)/10 = .0693 -> sp0.
  assert.equal(rules.pickSpecies(list, 0, false, seq(0.5, 0.5)).id, 0);
  // keys: sp0 -ln(0.1)/25 = .0921; sp4 -ln(0.5)/10 = .0693 -> sp4.
  assert.equal(rules.pickSpecies(list, 0, false, seq(0.9, 0.5)).id, 4);
  // Determinism with repeated draws.
  const rng = () => 0.42;
  assert.equal(rules.pickSpecies(data.species.species, 0.3, true, rng).id, rules.pickSpecies(data.species.species, 0.3, true, rng).id);
  assert.equal(rules.pickSpecies([], 0, false, rng), null);
});

test('rollWeight matches deterministic band fixtures', () => {
  assert.deepEqual(rules.rollWeight(sp(0), 0, 0.0001, 0.3, 0.7), [1910, 2]);
  assert.deepEqual(rules.rollWeight(sp(0), 0, 0.005, 0.3, 0.7), [793, 1]);
  assert.deepEqual(rules.rollWeight(sp(0), 0, 0.5, 0.3, 0.7), [190, 0]);
  assert.deepEqual(rules.rollWeight(sp(10), 0.5, 0.001, 0.25, 0.8), [2450, 1]);
  // Bounds: clamp [0.2, typicalHi*1.35] and integer hundredths.
  for (let i = 0; i < 100; i++) {
    const a = i / 100;
    const b = ((i * 37) % 100) / 100;
    const [wh, band] = rules.rollWeight(sp(7), 0.25, 0.5, a, b);
    assert.ok(Number.isInteger(wh));
    assert.ok(wh >= 20 && wh <= Math.round(sp(7).typicalHi * 1.35 * 100));
    assert.equal(band, 0);
  }
});

test('fishValueCents and bountyCents', () => {
  assert.equal(rules.fishValueCents(sp(0), 500, 0), 520);
  assert.equal(rules.fishValueCents(sp(0), 500, 0.5), 780);
  assert.equal(rules.fishValueCents(sp(5), 500, 0.5), 0);
  assert.equal(rules.bountyCents(sp(5), 250), 250);
  assert.equal(rules.bountyCents(sp(0), 250), 0);
});

test('boxPriceCents uses basePriceCents * x * sqrt(x)', () => {
  const cases = [
    [0, 0, 1000], [0, 1, 1185], [0, 5, 2024],
    [1, 0, 5000], [1, 1, 5926], [1, 5, 10119],
    [2, 0, 30000], [2, 1, 35559], [2, 5, 60716],
  ];
  for (const [tier, bought, want] of cases) {
    assert.equal(rules.boxPriceCents(box(tier), bought), want, `tier ${tier} bought ${bought}`);
  }
});

test('boxOdds ports soft pity and clamps', () => {
  assertOdds(rules.boxOdds(box(0), 0, 0), [0.75, 0.22, 0.03, 0]);
  assertOdds(rules.boxOdds(box(0), 5, 0), [0.688, 0.22, 0.092, 0]);
  assertOdds(rules.boxOdds(box(0), 10, 0), [0.378, 0.22, 0.402, 0]);
  assertOdds(rules.boxOdds(box(1), 0, 0), [0.45, 0.38, 0.15, 0.02]);
  assertOdds(rules.boxOdds(box(1), 0, 25), [0.42866666666666664, 0.38, 0.15, 0.04133333333333333]);
  assertOdds(rules.boxOdds(box(1), 10, 40), [0, 0.2606666666666667, 0.378, 0.36133333333333334]);
  assertOdds(rules.boxOdds(box(2), 4, 14), [0.2, 0.42, 0.3, 0.08]);
  assertOdds(rules.boxOdds(box(2), 5, 15), [0.166, 0.42, 0.308, 0.106]);
  assertOdds(rules.boxOdds(box(2), 10, 25), [0, 0.286, 0.348, 0.366]);
  assertOdds(rules.boxOdds(box(2), 100, 100), [0, 0, 0, 1]);
  for (const b of data.crates.crates) {
    for (const [e, l] of [[0, 0], [4, 14], [5, 25], [10, 40], [99, 99]]) {
      const o = rules.boxOdds(b, e, l);
      close(o[0] + o[1] + o[2] + o[3], 1);
      assert.ok(o.every((v) => v >= 0 && v <= 1));
    }
  }
});

test('tierFromU and boostAmount', () => {
  const odds = [0.75, 0.22, 0.03, 0];
  assert.equal(rules.tierFromU([0.75, 0.22, 0.03, 0], 0), 2);
  assert.equal(rules.tierFromU(odds, 0.029), 2);
  assert.equal(rules.tierFromU(odds, 0.03), 1);
  assert.equal(rules.tierFromU(odds, 0.249), 1);
  assert.equal(rules.tierFromU(odds, 0.25), 0);
  assert.equal(rules.tierFromU(odds, 0.99), 0);
  assert.deepEqual([0, 0.5, 1].map((u) => rules.boostAmount(0, u)), [0.01, 0.015, 0.02]);
  assert.deepEqual([0, 0.5, 1].map((u) => rules.boostAmount(3, u)), [0.12, 0.135, 0.15]);
});

test('computeRank uses stamps + floor(seen/4) and gates Keeper on full almanac', () => {
  assert.deepEqual(rules.computeRank(0, 0), {
    rankIndex: 0, rankName: 'Deputy Warden', points: 0,
    nextRank: { threshold: 1, name: 'Tide Warden' }, fullAlmanac: false,
  });
  assert.deepEqual(rules.computeRank(1, 0), {
    rankIndex: 1, rankName: 'Tide Warden', points: 1,
    nextRank: { threshold: 2, name: 'Wake Watcher' }, fullAlmanac: false,
  });
  assert.deepEqual(rules.computeRank(0, 16), {
    rankIndex: 3, rankName: 'Linekeeper', points: 4,
    nextRank: { threshold: 7, name: 'Reef Inspector' }, fullAlmanac: false,
  });
  assert.equal(rules.computeRank(0, 40).rankIndex, 5);
  assert.equal(rules.computeRank(0, 40).rankName, 'Stormreader');
  assert.equal(rules.computeRank(0, 56).rankIndex, 6);
  assert.equal(rules.computeRank(0, 56).rankName, 'Titanographer');
  // 18 points without all 18 stamps caps at rank 6 and stays locked.
  const locked = rules.computeRank(0, 72);
  assert.deepEqual(locked, {
    rankIndex: 6, rankName: 'Titanographer', points: 18,
    nextRank: { threshold: 18, name: 'Keeper of the Almanac' }, fullAlmanac: false,
  });
  assert.deepEqual(rules.computeRank(17, 4), locked);
  const keeper = rules.computeRank(18, 0);
  assert.deepEqual(keeper, {
    rankIndex: 7, rankName: 'Keeper of the Almanac', points: 18,
    nextRank: null, fullAlmanac: true,
  });
  assert.equal(rules.computeRank(0, 0, 7).rankIndex, 0);
});
