// Titan progression through the local adapter: Hush cancellation, spook
// lockouts, stamps/Full Almanac, weight bands, gear stats, 150 ms-lag bot wins
// and session economy pacing.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DATA, makeAdapter, join, advanceTicks, lastOf, allOf, clearEvents, findWinToggles,
} from './sim-helpers.mjs';
import { TitanFight } from '../js/engine/fight.js';
import { buildContext } from '../js/sim/config.js';
import { titanFightParams, titanForPeriod } from '../js/sim/fishing.js';
import { rollTitanWeight } from '../js/sim/landing.js';

const CTX = buildContext(DATA);

function teleportToWake(adapter, offset = 20) {
  const hs = adapter.getView().hotspot;
  adapter.devSetPosition(hs.x + offset, hs.y);
  return hs;
}

function waitForBite(adapter, events, maxTicks = 80) {
  for (let i = 0; i < maxTicks; i++) {
    adapter.advance(50);
    const bite = lastOf(events, 'S_BITE');
    if (bite) return bite;
    if (lastOf(events, 'S_REJECT') || lastOf(events, 'S_REEL_IN')) return null;
  }
  return null;
}

/** Teleport to the current Wake, cast, hook and win the fight; returns events. */
function fightCurrentTitan(adapter, events, { tag = true, maxTicks = 90 } = {}) {
  const hs = teleportToWake(adapter);
  clearEvents(events);
  adapter.send({ type: 'C_CAST', x: hs.x, y: hs.y });
  const castOk = lastOf(events, 'S_CAST_OK');
  assert.ok(castOk, `titan cast accepted: ${JSON.stringify(lastOf(events, 'S_REJECT'))}`);
  assert.equal(castOk.kind, 'titan');
  clearEvents(events);
  const bite = waitForBite(adapter, events, maxTicks);
  assert.ok(bite, 'titan bite arrives');
  assert.equal(bite.isTitan, true);
  clearEvents(events);
  adapter.send({ type: 'C_HOOK' });
  const fightStart = lastOf(events, 'S_FIGHT_START');
  assert.ok(fightStart, 'fight starts');
  assert.equal(fightStart.isTitan, true);
  const win = findWinToggles(fightStart);
  assert.ok(win && win.result === 'tag_ready', 'scripted loop reaches tag_ready');
  clearEvents(events);
  adapter.send({ type: 'C_FIGHT_END', toggles: win.toggles });
  const tagReady = lastOf(events, 'S_TAG_READY');
  assert.ok(tagReady, `S_TAG_READY: ${JSON.stringify(lastOf(events, 'S_ESCAPED') || lastOf(events, 'S_REJECT'))}`);
  let tagResult = null;
  if (tag) {
    clearEvents(events);
    adapter.send({ type: 'C_TAG' });
    tagResult = lastOf(events, 'S_TAG_RESULT');
    assert.ok(tagResult, 'S_TAG_RESULT');
  }
  return { castOk, bite, fightStart, win, tagReady, tagResult };
}

test('pending Titan bite at 0:57 cancels calmly at wake close; Hush casts near the Wake are ordinary fish', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  // at the Hush (tick 1000) the books lock, but the Wake stays live until 1140
  advanceTicks(adapter, 1000);
  assert.ok(events.some((e) => e.type === 'S_PHASE' && e.phase === 'hush' && e.tickInPeriod === 1000));
  assert.ok(events.some((e) => e.type === 'S_TIDE_LOCKED' && e.hadSlip === false));
  assert.equal(adapter.getView().phase, 'hush');
  advanceTicks(adapter, 125); // tick 1125, inside lockTick..wakeCloseTick
  const hs = teleportToWake(adapter);
  clearEvents(events);
  adapter.send({ type: 'C_CAST', x: hs.x, y: hs.y });
  const ok = lastOf(events, 'S_CAST_OK');
  assert.equal(ok.kind, 'titan');
  // advance to wake close (tick 1140)
  while (adapter.getView().tick < 1140) adapter.advance(50);
  const hushEvs = events.slice();
  const reel = hushEvs.find((e) => e.type === 'S_REEL_IN');
  assert.ok(reel, 'pending titan line is reeled in at wake close');
  assert.equal(reel.reason, 'hush');
  assert.equal(reel.isTitan, true);
  assert.equal(hushEvs.some((e) => e.type === 'S_SPOOKED' || e.type === 'S_MISSED'), false, 'no spook, no miss, no lockout');
  assert.equal(adapter.devState().titanLockoutUntilTick, 0);
  assert.equal(adapter.getView().cast, null);
  assert.equal(adapter.getView().fight, null);
  assert.equal(adapter.getView().phase, 'hush');
  assert.equal(adapter.getView().secondsToTurn, 3);

  // Casting at the Wake after wake close is ordinary fishing.
  clearEvents(events);
  adapter.send({ type: 'C_CAST', x: hs.x, y: hs.y });
  const hushCast = lastOf(events, 'S_CAST_OK');
  assert.equal(hushCast.kind, 'fish');
  assert.equal(adapter.getView().cast.kind, 'fish');
  adapter.send({ type: 'C_REEL_IN' });

  // Next tide: titan fishing is open again (new titan, no lockout carried).
  clearEvents(events);
  advanceTicks(adapter, 1200 - 1140);
  const v = adapter.getView();
  assert.equal(v.period, 1);
  assert.ok(allOf(events, 'S_TURN').some((e) => e.period === 1));
  const hs1 = v.hotspot;
  adapter.devSetPosition(hs1.x + 20, hs1.y);
  clearEvents(events);
  adapter.send({ type: 'C_CAST', x: hs1.x, y: hs1.y });
  assert.equal(lastOf(events, 'S_CAST_OK').kind, 'titan');
  assert.equal(lastOf(events, 'S_CAST_OK').titanId, 1);
});

test('Titan spooks: early hook and missed window lock the Titan out for 3 s (casts become ordinary fishing)', () => {
  {
    // early hook while the line is waiting
    const { adapter, events } = makeAdapter({ seed: 42 });
    join(adapter);
    advanceTicks(adapter, 100);
    const hs = teleportToWake(adapter);
    clearEvents(events);
    adapter.send({ type: 'C_CAST', x: hs.x, y: hs.y });
    assert.equal(lastOf(events, 'S_CAST_OK').kind, 'titan');
    clearEvents(events);
    adapter.send({ type: 'C_HOOK' });
    const sp = lastOf(events, 'S_SPOOKED');
    assert.equal(sp.isTitan, true);
    assert.equal(sp.reason, 'early');
    assert.equal(sp.lockoutUntilTick, 100 + 60);
    assert.equal(adapter.devState().titanLockoutUntilTick, 160);
    assert.equal(adapter.getView().cast, null);
  }
  {
    // missed hook window after the bite
    const { adapter, events } = makeAdapter({ seed: 42 });
    join(adapter);
    advanceTicks(adapter, 100);
    const hs = teleportToWake(adapter);
    clearEvents(events);
    adapter.send({ type: 'C_CAST', x: hs.x, y: hs.y });
    clearEvents(events);
    const bite = waitForBite(adapter, events);
    assert.equal(bite.isTitan, true);
    const deadline = bite.deadlineTick;
    while (adapter.getView().tick <= deadline) adapter.advance(50);
    const missed = lastOf(events, 'S_MISSED');
    const sp = lastOf(events, 'S_SPOOKED');
    assert.equal(missed.isTitan, true);
    assert.equal(sp.isTitan, true);
    assert.equal(sp.reason, 'titan_missed');
    const lockout = deadline + 1 + 60;
    assert.equal(adapter.devState().titanLockoutUntilTick, lockout);
    assert.equal(adapter.getView().cast, null);

    // during lockout, a cast at the Wake is an ordinary fish cast
    clearEvents(events);
    adapter.send({ type: 'C_CAST', x: hs.x, y: hs.y });
    const during = lastOf(events, 'S_CAST_OK');
    assert.equal(during.kind, 'fish');
    adapter.send({ type: 'C_REEL_IN' });

    // after 3 s the Wake accepts a Titan cast again (still before the Hush)
    const wait = lockout - adapter.getView().tick + 1;
    advanceTicks(adapter, wait);
    assert.ok(adapter.getView().periodTick < 1000);
    clearEvents(events);
    adapter.send({ type: 'C_CAST', x: hs.x, y: hs.y });
    assert.equal(lastOf(events, 'S_CAST_OK').kind, 'titan');
    assert.equal(lastOf(events, 'S_CAST_OK').titanId, 0);
  }
});

test('stamps: thresholds 1 / 2 / 3 (18 stamps) pay Sighted, Documented, Certified and gate Full Almanac', () => {
  assert.deepEqual(DATA.gameplay.stamps.map((s) => s.landings), [1, 2, 3]);
  assert.equal(DATA.gameplay.fullAlmanacStamps, DATA.titans.length * DATA.gameplay.stamps.length);
  // 2nd landing earns Documented (+$50).
  {
    const { adapter, events } = makeAdapter({ seed: 42 });
    join(adapter);
    const st = adapter.devState();
    st.player.log.titanLandings[0] = 1;
    st.player.log.titanStamps[0] = [true, false, false];
    const r = fightCurrentTitan(adapter, events);
    assert.equal(r.tagResult.landings, 2);
    assert.equal(r.tagResult.stampTier, 'Documented');
    assert.equal(r.tagResult.stampTierIndex, 1);
    assert.equal(r.tagResult.newStamp, true);
    assert.equal(r.tagResult.stampBonusCents, 5000);
    assert.equal(r.tagResult.cashCents, r.tagResult.bountyCents + 5000);
    assert.deepEqual(adapter.getView().player.log.titanStamps[0], [true, true, false]);
  }
  // 3rd landing earns Certified (+$100) and completes all 18 stamps -> rank 7.
  {
    const { adapter, events } = makeAdapter({ seed: 42 });
    join(adapter);
    const st = adapter.devState();
    for (let t = 1; t < 6; t++) { st.player.log.titanLandings[t] = 3; st.player.log.titanStamps[t] = [true, true, true]; }
    st.player.log.titanLandings[0] = 2;
    st.player.log.titanStamps[0] = [true, true, false];
    let v = adapter.getView();
    assert.equal(v.player.stampsTotal, 17);
    assert.equal(v.player.rankIndex, 6);
    assert.equal(v.player.rankName, 'Titanographer');
    assert.equal(v.player.nextRank.name, 'Keeper of the Almanac');
    const r = fightCurrentTitan(adapter, events);
    assert.equal(r.tagResult.landings, 3);
    assert.equal(r.tagResult.stampTier, 'Certified');
    assert.equal(r.tagResult.stampTierIndex, 2);
    assert.equal(r.tagResult.newStamp, true);
    assert.equal(r.tagResult.stampBonusCents, 10000);
    assert.equal(r.tagResult.fullAlmanac, true);
    assert.equal(r.tagResult.points, 18);
    assert.equal(r.tagResult.rankIndex, 7);
    assert.equal(r.tagResult.rankName, 'Keeper of the Almanac');
    v = adapter.getView();
    assert.equal(v.player.fullAlmanac, true);
    assert.equal(v.player.stampsTotal, 18);
    assert.equal(v.player.rankIndex, 7);
    assert.equal(v.player.nextRank, null);
  }
  // 18 points without Full Almanac stays capped at rank 6 (Titanographer).
  {
    const { adapter, events } = makeAdapter({ seed: 42 });
    join(adapter);
    const st = adapter.devState();
    for (let t = 1; t < 5; t++) { st.player.log.titanLandings[t] = 3; st.player.log.titanStamps[t] = [true, true, true]; }
    st.player.log.titanLandings[0] = 2;
    st.player.log.titanStamps[0] = [true, true, false]; // 12 + 2 = 14 stamps before tagging
    const seenIds = DATA.species.species.slice(0, 16).map((s) => s.id);
    for (const id of seenIds) st.player.log.seen[id] = true;
    let v = adapter.getView();
    assert.equal(v.player.stampsTotal, 14);
    assert.equal(v.player.points, 14 + 4);
    assert.equal(v.player.rankIndex, 6);
    const r = fightCurrentTitan(adapter, events);
    assert.equal(r.tagResult.stampTier, 'Certified');
    assert.equal(r.tagResult.stampBonusCents, 10000);
    assert.equal(r.tagResult.stampsTotal, 15);
    assert.equal(r.tagResult.points, 19);
    assert.equal(r.tagResult.fullAlmanac, false);
    assert.equal(r.tagResult.rankIndex, 6, 'points alone never reach Keeper without Full Almanac');
    assert.equal(r.tagResult.rankName, 'Titanographer');
  }
});

test('Titan weights roll inside ordered band ranges (Ordinary < Trophy < Record)', () => {
  for (const titan of DATA.titans) {
    const ranges = [0, 1, 2].map((band) => {
      const lo = rollTitanWeight(titan, band, 0);
      const hi = rollTitanWeight(titan, band, 0.999999999);
      assert.ok(lo >= titan.weightLb[0] * 100 && hi <= titan.weightLb[1] * 100, `${titan.name} band ${band} in weightLb`);
      assert.ok(Number.isInteger(lo) && Number.isInteger(hi) && lo <= hi);
      return [lo, hi];
    });
    assert.ok(ranges[0][1] < ranges[1][0], `${titan.name}: Ordinary < Trophy`);
    assert.ok(ranges[1][1] < ranges[2][0], `${titan.name}: Trophy < Record`);
  }
});

test('gear stats ROD/REEL/LINE measurably adjust Titan fight params', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  const st = adapter.devState();
  const stats = [0.25, 0.2, 0.25, 0, 0, 0]; // REEL, LINE, ROD
  st.player.stats = stats.slice();
  st.player.eff = adapter.context.rules.statEffs(stats);
  advanceTicks(adapter, 100);
  const hs = teleportToWake(adapter);
  clearEvents(events);
  adapter.send({ type: 'C_CAST', x: hs.x, y: hs.y });
  assert.equal(lastOf(events, 'S_CAST_OK').kind, 'titan');
  clearEvents(events);
  assert.ok(waitForBite(adapter, events));
  clearEvents(events);
  adapter.send({ type: 'C_HOOK' });
  const fs = lastOf(events, 'S_FIGHT_START');
  const raw = DATA.gameplay.titanFight.perTitan['0'];
  const eff = st.player.eff;
  const round6 = (v) => Math.round(v * 1e6) / 1e6;
  assert.ok(fs.params.h > raw.h, 'ROD raises the catch window');
  assert.equal(fs.params.h, round6(raw.h * (1 + eff[2])));
  assert.ok(fs.params.fill > raw.fill, 'REEL raises fill');
  assert.equal(fs.params.fill, round6(raw.fill * (1 + eff[0])));
  assert.ok(fs.params.drain < raw.drain, 'LINE lowers drain');
  assert.equal(fs.params.drain, round6(raw.drain * (1 - eff[1])));
  // Pure helper agrees with the S_FIGHT_START payload.
  const direct = titanFightParams(CTX, titanForPeriod(CTX, 0), eff);
  assert.deepEqual(fs.params, { ...direct.params, maxTicks: direct.params.maxTicks });
});

test('150 ms-lag bot lands all 6 Titans legitimately within 40 s; fill/drain ratios stay 1.15–1.45', () => {
  const LAG = Math.round(0.15 * 60); // 9 fight ticks at 60 Hz
  const seeds = [1, 2, 3, 4, 5, 42, 12345];
  for (let id = 0; id < 6; id++) {
    const raw = DATA.gameplay.titanFight.perTitan[String(id)];
    const ratio = raw.drain / raw.fill;
    assert.ok(ratio >= 1.15 && ratio <= 1.45, `titan ${id} drain/fill ratio ${ratio.toFixed(3)}`);
    const titan = titanForPeriod(CTX, id);
    const fp = titanFightParams(CTX, titan);
    for (const seed of seeds) {
      const tf = new TitanFight(seed, { ...fp.params, max_ticks: fp.params.maxTicks }, {
        phases: fp.phases, pauseOnPhaseChange: fp.pauseOnPhaseChange, timeoutTicks: fp.params.maxTicks,
      });
      const history = [];
      let pressed = false;
      let result = null;
      let ticks = 0;
      for (let t = 0; t < 2400; t++) {
        history.push({ fish: tf.sim.fish, bar: tf.sim.bar, h: tf.sim.h });
        const obs = history[Math.max(0, history.length - 1 - LAG)];
        const want = obs.fish > obs.bar + obs.h / 2;
        if (want !== pressed) pressed = want;
        result = tf.step(pressed);
        if (result) { ticks = t + 1; break; }
      }
      assert.equal(result, 'tag_ready', `${titan.name} seed ${seed} lands with 150 ms input lag`);
      assert.ok(ticks < 2400, `${titan.name} seed ${seed} lands before the 40 s timeout (${ticks})`);
      assert.equal(tf.progress, 1);
    }
  }
});

test('session economy pacing: whole-dollar bounties and 1/2/3 stamps fit a 10–15 minute watch', () => {
  const stamps = DATA.gameplay.stamps;
  assert.deepEqual(stamps.map((s) => s.landings), [1, 2, 3]);
  assert.equal(DATA.gameplay.fullAlmanacStamps, 18);
  for (const titan of DATA.titans) assert.equal(titan.baseBountyCents % 100, 0);
  const bands = DATA.gameplay.bands;
  const totalWeight = bands.reduce((a, b) => a + b.weight, 0);
  const expectedBandMult = bands.reduce((a, b) => a + (b.weight / totalWeight) * b.mult, 0);
  const meanBase = DATA.titans.reduce((a, t) => a + t.baseBountyCents, 0) / DATA.titans.length;
  const perTag = meanBase * expectedBandMult * 1.15; // typical Wake crowd; no Stampede cliff
  const oneCycle = perTag * DATA.titans.length + stamps[0].bonusCents * DATA.titans.length;
  assert.ok(oneCycle > 10000, 'one full 6-tide cycle comfortably covers the $100 Bay Survey Launch');
  assert.ok(oneCycle > 35000 && oneCycle < 35000 * 2, 'one cycle covers the $350 Offshore Cruiser without skipping ahead');
  const tenMin = perTag * 10 + stamps[0].bonusCents * 6 + stamps[1].bonusCents * 4;
  assert.ok(tenMin > oneCycle && tenMin < 35000 * 3, '10–15 minute Titan income stays meaningful without running away');
});
