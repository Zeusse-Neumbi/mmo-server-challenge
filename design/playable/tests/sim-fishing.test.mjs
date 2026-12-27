// Local adapter: join/view schema, movement, cast rules, fish fights, catch
// recording, hold, selling, spooks/misses and special catch flags.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DATA, makeAdapter, join, advanceTicks, advanceUntil, lastOf, allOf, clearEvents,
  castAndWaitBite, catchOne, findWinToggles, findEscapeToggles, sailToAtoll,
} from './sim-helpers.mjs';
import { hotspotAt, hotspotAtoll } from '../js/engine/hotspot.js';
import { makeRules } from '../js/engine/rules.js';
import { hookWindowMs } from '../js/engine/rules.js';
import { STYLES } from '../js/engine/fight.js';

const RULES = makeRules(DATA);

function fillHold(adapter, n = 6) {
  const hold = adapter.devState().player.hold;
  hold.length = 0;
  for (let i = 0; i < n; i++) hold.push({ speciesId: 0, weightHundredths: 1000, band: 0, valueCents: 1040 });
  return hold;
}

test('view schema at join: clock, hotspot, titan, player, tidebook, crates, bots', () => {
  const { adapter, events } = makeAdapter({ seed: 42, callSign: '  Ada  ' });
  let v = adapter.getView();
  assert.equal(v.joined, false);
  assert.equal(v.tick, 0);
  assert.equal(v.period, 0);
  assert.equal(v.periodTick, 0);
  assert.equal(v.t, 0);
  assert.equal(v.phase, 'surfacing');
  assert.equal(v.phaseLabel, 'Surfacing');
  assert.equal(v.secondsToTurn, 60);
  assert.equal(v.callSign, 'Ada');
  assert.equal(v.hotspot.atollIndex, hotspotAt(42, 0, DATA.gameplay).atollIndex);
  assert.equal(v.hotspot.atollName, DATA.atolls[v.hotspot.atollIndex].name);
  assert.equal(v.hotspot.x, hotspotAt(42, 0, DATA.gameplay).x);
  assert.equal(v.hotspot.y, hotspotAt(42, 0, DATA.gameplay).y);
  assert.equal(v.hotspot.radius, 200);
  assert.equal(v.titan.id, 0);
  assert.equal(v.titan.name, 'The Commodore');
  assert.equal(typeof v.wakeCrowd, 'number');
  assert.ok(v.wakeCrowd >= 0 && v.wakeCrowd <= 1001);

  join(adapter, '  Ada  ');
  assert.equal(events[0].type, 'S_JOINED');
  assert.equal(events[0].callSign, 'Ada');
  assert.equal(events[0].tick, 0);
  assert.equal(events[1].type, 'S_FEED');
  assert.equal(events[1].id, 'TIDE_TURN');
  assert.equal(events[1].kind, 'bureau');
  assert.equal(events[1].voice, 'Tide Bulletin');
  assert.equal(events[1].text, 'The tide turns to Siren Atoll. The Commodore is surfacing at the Wake.');
  v = adapter.getView();
  assert.equal(v.joined, true);

  const p = v.player;
  assert.equal(p.callSign, 'Ada');
  assert.equal(p.x, 500 + 260);
  assert.equal(p.y, 500 + 260);
  assert.equal(p.dirX, 0);
  assert.equal(p.dirY, 0);
  assert.equal(p.moving, false);
  assert.equal(p.cashCents, 0);
  assert.equal(p.tideMarks, 0);
  assert.deepEqual(p.hold, []);
  assert.equal(p.holdCount, 0);
  assert.equal(p.holdCap, 6);
  assert.equal(p.holdValueCents, 0);
  assert.equal(p.launchLevel, 0);
  assert.deepEqual(p.launches, [true, false, false]);
  assert.deepEqual(p.stats, [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(p.eff, [0, 0, 0, 0, 0, 0]);
  assert.equal(p.rankIndex, 0);
  assert.equal(p.rankName, 'Deputy Warden');
  assert.equal(p.points, 0);
  assert.equal(p.stampsTotal, 0);
  assert.equal(p.stampsMax, 18);
  assert.equal(p.fullAlmanac, false);
  assert.deepEqual(p.nextRank, { threshold: 1, name: 'Tide Warden' });
  assert.deepEqual(p.stationsVisited, Array.from({ length: 16 }, (_, i) => i === 0));
  assert.equal(p.docked, false);
  assert.equal(p.taggedThisPeriod, false);
  const log = p.log;
  assert.equal(log.seen.length, 23);
  assert.equal(log.seenCount, 0);
  assert.equal(log.personalBest.length, 23);
  assert.equal(log.speciesCounts.length, 23);
  assert.equal(log.titanLandings.length, 6);
  assert.equal(log.titanBestWeightHundredths.length, 6);
  assert.equal(log.titanStamps.length, 6);
  assert.ok(log.titanStamps.every((s) => s.length === 3 && s.every((x) => x === false)));
  assert.equal(log.seaZoneRewardsPaid.length, 3);
  assert.deepEqual(log.byZone.map((z) => [z.id, z.name, z.seen, z.total, z.complete, z.rewardCents, z.completePaid]), [
    [0, 'Reef Shallows', 0, 7, false, 5000, false],
    [1, 'Mid-Sea Channels', 0, 9, false, 40000, false],
    [2, 'Abyssal Deep', 0, 7, false, 250000, false],
  ]);

  const tb = v.tidebook;
  assert.equal(tb.balanceTenths, 200);
  assert.equal(tb.maxStake, 25);
  assert.equal(tb.windowOpen, true);
  assert.equal(tb.locked, false);
  assert.equal(tb.slip, null);
  assert.equal(tb.lastResult, null);
  assert.ok(tb.candidates.length >= 2 && tb.candidates.length <= 4);
  assert.equal(tb.candidates.reduce((a, c) => a + c.percent, 0), 100);
  for (const c of tb.candidates) {
    assert.equal(c.atollName, DATA.atolls[c.atoll].name);
    assert.ok(c.hits > 0 && c.multiplier >= 1.01);
  }
  assert.deepEqual(tb.session, {
    stakedChits: 0, wins: 0, losses: 0, netTenths: 0, bestCall: null, streak: 0, bestStreak: 0,
    landingBook: new Array(16).fill(0), settled: 0,
  });

  const cr = v.crates;
  assert.deepEqual(cr.boxesBought, [0, 0, 0]);
  assert.deepEqual(cr.sinceEpic, [0, 0, 0]);
  assert.deepEqual(cr.sinceLegendary, [0, 0, 0]);
  assert.equal(cr.pendingPick, null);
  assert.equal(cr.offers.length, 3);
  assert.deepEqual(cr.offers.map((o) => [o.tier, o.name, o.priceCents, o.unlocked, o.affordable, o.canStart, o.maxBought]), [
    [0, 'Tackle Tin', 1000, true, false, false, 20],
    [1, "Surveyor's Crate", 5000, false, false, false, 30],
    [2, 'Deep-Sea Case', 30000, false, false, false, null],
  ]);
  assert.equal(v.canDredge, true);
  assert.equal(v.dredgeReadyTick, 0);
  assert.equal(v.useBusy, false);
  assert.equal(v.chatReadyTick, 0);
  assert.equal(v.cast, null);
  assert.equal(v.fight, null);
  assert.equal(v.fleetSize, 1001);
  assert.equal(v.bots.length, 1000);
  assert.equal(v.nearbyCount >= 1, true);
  for (const key of ['id', 'x', 'y', 'dx', 'dy', 'launch', 'rank', 'pennant', 'kind']) {
    assert.ok(key in v.bots[0], `bot field ${key}`);
  }
});

test('call sign validation: trimmed ASCII [A-Za-z0-9 _.-]{1,16}, fallback to default', () => {
  const cases = [
    [undefined, 'Warden 27'],
    ['', 'Warden 27'],
    ['   ', 'Warden 27'],
    ['Ada!', 'Warden 27'],
    ['  Ada\n', 'Ada'], // trimmed to a valid call sign
    ['A\u0001da', 'Warden 27'], // control character inside
    ['12345678901234567', 'Warden 27'],
    ['A'.repeat(16), 'A'.repeat(16)],
    ['  A.B-C_9 x  ', 'A.B-C_9 x'],
    ['café', 'Warden 27'],
  ];
  for (const [raw, expected] of cases) {
    const { adapter, events } = makeAdapter({ seed: 5, callSign: undefined });
    join(adapter, raw);
    const joined = lastOf(events, 'S_JOINED');
    assert.equal(joined.callSign, expected, `callSign ${JSON.stringify(raw)}`);
    assert.equal(adapter.getView().player.callSign, expected);
  }
  // Options call sign is used when C_HELLO has none/invalid; repeated C_SYNC re-emits S_JOINED.
  const { adapter, events } = makeAdapter({ seed: 5, callSign: 'Option Name' });
  join(adapter, undefined);
  assert.equal(lastOf(events, 'S_JOINED').callSign, 'Option Name');
  clearEvents(events);
  adapter.send({ type: 'C_SYNC' });
  assert.equal(allOf(events, 'S_JOINED').length, 1);
  assert.equal(allOf(events, 'S_JOINED')[0].callSign, 'Option Name');
  assert.equal(allOf(events, 'S_FEED').length, 0, 'repeated sync does not replay the Turn feed');
  assert.equal(adapter.getView().tick, 0);
});

test('C_MOVE: unit direction, fixed 5 u/tick, stop, clamp to world, world-view fields', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  const start = adapter.getView().player;
  adapter.send({ type: 'C_MOVE', dx: 3, dy: 4 });
  let p = adapter.getView().player;
  assert.deepEqual([p.dirX, p.dirY], [Math.fround(0.6), Math.fround(0.8)]);
  assert.equal(p.moving, true);
  advanceTicks(adapter, 10);
  p = adapter.getView().player;
  assert.ok(Math.abs(p.x - (start.x + 30)) < 1e-9);
  assert.ok(Math.abs(p.y - (start.y + 40)) < 1e-9);
  adapter.send({ type: 'C_MOVE', dx: 0, dy: 0 });
  advanceTicks(adapter, 5);
  assert.deepEqual([adapter.getView().player.x, adapter.getView().player.y, adapter.getView().player.moving], [p.x, p.y, false]);
  // invalid direction is rejected and does not change velocity
  clearEvents(events);
  adapter.send({ type: 'C_MOVE', dx: 'left', dy: 1 });
  assert.equal(lastOf(events, 'S_REJECT').reason, 'BAD_INPUT');
  // clamp at the world edge
  adapter.devSetPosition(9990, 9990);
  adapter.send({ type: 'C_MOVE', dx: 1, dy: 1 });
  advanceTicks(adapter, 10);
  assert.deepEqual([adapter.getView().player.x, adapter.getView().player.y], [10000, 10000]);
  adapter.send({ type: 'C_MOVE', dx: 0, dy: 0 });
});

test('casting rejects: OUT_OF_RANGE, BAD_STATE (moving/line out), NOT_WATER, ZONE_LOCKED, BAD_INPUT, COOLER_FULL', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  const rej = () => lastOf(events, 'S_REJECT');
  const cast = (x, y) => { clearEvents(events); adapter.send({ type: 'C_CAST', x, y }); return lastOf(events, 'S_REJECT'); };
  let p = adapter.getView().player;

  assert.equal(cast(p.x + 81, p.y).reason, 'OUT_OF_RANGE');
  assert.equal(cast('x', p.y).reason, 'BAD_INPUT');
  assert.equal(cast(p.x + 40, p.y), null, 'valid cast accepted');
  assert.equal(lastOf(events, 'S_CAST_OK').kind, 'fish');
  assert.equal(cast(p.x + 41, p.y).reason, 'BAD_STATE', 'second cast while line out');
  clearEvents(events);
  adapter.send({ type: 'C_REEL_IN' });
  assert.equal(lastOf(events, 'S_REEL_IN').type, 'S_REEL_IN');

  // moving blocks casting; movement cancels a waiting line
  adapter.send({ type: 'C_CAST', x: p.x + 40, y: p.y });
  clearEvents(events);
  adapter.send({ type: 'C_MOVE', dx: 1, dy: 0 });
  assert.equal(lastOf(events, 'S_REEL_IN').type, 'S_REEL_IN', 'moving cancels the line');
  assert.equal(adapter.getView().cast, null);
  assert.equal(cast(p.x + 40, p.y).reason, 'BAD_STATE', 'stop to cast');
  adapter.send({ type: 'C_MOVE', dx: 0, dy: 0 });

  // not water: within 80 u but outside the world bounds
  adapter.devSetPosition(10, 10);
  assert.equal(cast(-5, 10).reason, 'NOT_WATER');

  // zone locked: zone 1 water (600 u from atoll centre) needs the Bay Survey Launch
  adapter.devSetPosition(500 + 600, 500);
  const zr = cast(500 + 630, 500);
  assert.equal(zr.reason, 'ZONE_LOCKED');
  assert.match(zr.message, /Bay Survey Launch/);

  // hold full blocks an ordinary cast
  adapter.devSetPosition(760, 760);
  fillHold(adapter, 6);
  assert.equal(cast(800, 760).reason, 'COOLER_FULL');
  fillHold(adapter, 0);
  assert.equal(cast(800, 760), null);
});

test('fish cast → nibbles → bite → hook → replayed fight → S_CAUGHT → dock & sell', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  const v0 = adapter.getView();
  clearEvents(events);
  const tx = v0.player.x + 40, ty = v0.player.y;
  adapter.send({ type: 'C_CAST', x: tx, y: ty });
  const castOk = lastOf(events, 'S_CAST_OK');
  assert.equal(castOk.kind, 'fish');
  assert.equal(castOk.zone, 0);
  assert.ok(castOk.biteTick - 0 <= 50, 'first cast bite capped at 2.5 s (50 ticks)');
  let cv = adapter.getView().cast;
  assert.equal(cv.waiting, true);
  assert.equal(cv.biting, false);
  assert.equal(cv.kind, 'fish');
  assert.equal(cv.deadlineTick, null);
  assert.equal(typeof cv.speciesId, 'number');

  // advance tick by tick to the bite: nibbles happen before the bite, max 2
  let bite = null, nibbles = 0;
  for (let i = 0; i < 200 && !bite; i++) {
    adapter.advance(50);
    nibbles += allOf(events, 'S_NIBBLE').length - nibbles;
    bite = lastOf(events, 'S_BITE');
    if (!bite) assert.ok(!allOf(events, 'S_MISSED').length, 'no miss before bite');
  }
  assert.ok(bite, 'bite arrives');
  assert.ok(nibbles >= 0 && nibbles <= 2);
  assert.equal(bite.isTitan, false);
  const biteTick = adapter.getView().tick;
  assert.equal(biteTick, castOk.biteTick);
  const species = DATA.species.species[adapter.devState().cast.speciesId];
  assert.equal(bite.windowMs, hookWindowMs(species));
  assert.equal(bite.deadlineTick, biteTick + Math.ceil(bite.windowMs / 50));
  cv = adapter.getView().cast;
  assert.equal(cv.biting, true);
  assert.equal(cv.deadlineTick, bite.deadlineTick);

  // hook inside the window
  const castSnap = { ...adapter.devState().cast };
  clearEvents(events);
  adapter.send({ type: 'C_HOOK' });
  const fs = lastOf(events, 'S_FIGHT_START');
  assert.ok(fs);
  assert.equal(fs.isTitan, false);
  assert.equal(fs.speciesId, species.id);
  assert.ok(Number.isInteger(fs.seed) && fs.seed >= 0 && fs.seed < 4294967296);
  assert.deepEqual(Object.keys(fs.params).sort(), ['drain', 'fill', 'h', 'maxTicks', 'rs', 'sc', 'style']);
  assert.equal(fs.params.maxTicks, 7200);
  assert.equal(fs.params.style, species.fight);
  assert.equal(STYLES[fs.params.style], DATA.species.styles[species.fight]);
  // Params are the rules' fightParams rounded to 6 decimals for this exact cast.
  const difficulty = RULES.fightDifficulty(species, castSnap.weightHundredths);
  const expectedParams = RULES.fightParams(species, difficulty, 0, 0, 0);
  assert.deepEqual(fs.params, {
    h: expectedParams.h, fill: expectedParams.fill, drain: expectedParams.drain,
    sc: expectedParams.sc, rs: expectedParams.rs, style: expectedParams.style, maxTicks: 7200,
  });
  assert.equal(adapter.getView().cast, null);
  const fv = adapter.getView().fight;
  assert.equal(fv.isTitan, false);
  assert.equal(fv.ready, false);
  assert.equal(fv.period, 0);

  // during the fight: casts, movement, reel-in and dredge are rejected
  clearEvents(events);
  adapter.send({ type: 'C_MOVE', dx: 1, dy: 0 });
  assert.equal(lastOf(events, 'S_REJECT').op, 'C_MOVE');
  assert.equal(lastOf(events, 'S_REJECT').reason, 'BAD_STATE');
  adapter.send({ type: 'C_CAST', x: tx, y: ty });
  assert.equal(lastOf(events, 'S_REJECT').reason, 'BAD_STATE');
  adapter.send({ type: 'C_REEL_IN' });
  assert.equal(lastOf(events, 'S_REJECT').reason, 'BAD_STATE');
  adapter.send({ type: 'C_USE' });
  assert.equal(lastOf(events, 'S_REJECT').reason, 'BAD_STATE');
  adapter.send({ type: 'C_HOOK' });
  assert.equal(lastOf(events, 'S_REJECT').reason, 'BAD_STATE');
  assert.equal(adapter.getView().player.moving, false);

  // invalid toggle lists are rejected without disturbing the fight
  for (const bad of [[5, 5], [6, 5], [7200], [-1], [1.5], ['3'], null, 'nope']) {
    clearEvents(events);
    adapter.send({ type: 'C_FIGHT_END', toggles: bad });
    assert.equal(lastOf(events, 'S_REJECT').reason, 'BAD_INPUT', `toggles ${JSON.stringify(bad)}`);
  }
  assert.ok(adapter.getView().fight);

  // incomplete toggle list (not winning) is valid too: test the winning scripted list
  const win = findWinToggles(fs);
  assert.ok(win && win.result === 'landed');
  clearEvents(events);
  adapter.send({ type: 'C_FIGHT_END', toggles: win.toggles });
  const caught = lastOf(events, 'S_CAUGHT');
  assert.ok(caught);
  const expectedValue = RULES.fishValueCents(species, adapter.getView().player.log.personalBest[species.id], 0);
  assert.equal(caught.speciesId, species.id);
  assert.equal(caught.isTitan, false);
  assert.ok(Number.isInteger(caught.weightHundredths) && caught.weightHundredths > 0);
  assert.equal(caught.weightLb, caught.weightHundredths / 100);
  assert.ok(caught.band >= 0 && caught.band <= 2);
  assert.equal(caught.valueCents, expectedValue);
  assert.equal(caught.bountyCents, 0);
  assert.equal(caught.valueCents, RULES.fishValueCents(species, caught.weightHundredths, 0));
  assert.equal(caught.flags.first, true);
  assert.equal(caught.flags.personalBest, true);
  assert.equal(caught.flags.release, false);
  assert.equal(caught.flags.flagged, win.toggles.length / Math.max(win.ticks / 60, 1) > 15);
  assert.equal(caught.holdCount, 1);
  assert.equal(caught.holdCap, 6);
  assert.equal(caught.cashCents, 0);
  assert.equal(caught.dexRewardCents, 0);

  const v = adapter.getView();
  assert.equal(v.fight, null);
  assert.equal(v.cast, null);
  assert.equal(v.player.holdCount, 1);
  assert.equal(v.player.holdCap, 6);
  assert.equal(v.player.holdValueCents, caught.valueCents);
  assert.equal(v.player.hold[0].speciesId, species.id);
  assert.equal(v.player.hold[0].name, species.name);
  assert.equal(v.player.hold[0].weightHundredths, caught.weightHundredths);
  assert.equal(v.player.hold[0].valueCents, caught.valueCents);
  assert.equal(v.player.log.seen[species.id], true);
  assert.equal(v.player.log.seenCount, 1);
  assert.equal(v.player.log.personalBest[species.id], caught.weightHundredths);
  assert.equal(v.player.log.speciesCounts[species.id], 1);
  assert.equal(v.player.log.byZone[0].seen, 1);

  // sell: not docked at spawn -> NOT_AT_TOWN; sail to Station One -> S_SELL
  clearEvents(events);
  adapter.send({ type: 'C_SELL' });
  assert.equal(lastOf(events, 'S_REJECT').reason, 'NOT_AT_TOWN');
  assert.equal(sailToAtoll(adapter, 0, 10), true);
  const dockedView = adapter.getView();
  assert.equal(dockedView.player.docked, true);
  assert.equal(dockedView.player.stationsVisited[0], true);
  clearEvents(events);
  adapter.send({ type: 'C_SELL' });
  const sold = lastOf(events, 'S_SELL');
  assert.deepEqual(sold, { type: 'S_SELL', count: 1, totalCents: caught.valueCents, cashCents: caught.valueCents });
  assert.equal(adapter.getView().player.holdCount, 0);
  assert.equal(adapter.getView().player.cashCents, caught.valueCents);
  clearEvents(events);
  adapter.send({ type: 'C_SELL' });
  assert.equal(lastOf(events, 'S_REJECT').reason, 'EMPTY');
});

test('a fish fight can be escaped (S_ESCAPED) with no catch and no penalty', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  const p = adapter.getView().player;
  const r = castAndWaitBite(adapter, events, p.x + 40, p.y);
  assert.ok(r.bite);
  clearEvents(events);
  adapter.send({ type: 'C_HOOK' });
  const fs = lastOf(events, 'S_FIGHT_START');
  const esc = findEscapeToggles(fs);
  assert.ok(esc && esc.result === 'escaped');
  clearEvents(events);
  adapter.send({ type: 'C_FIGHT_END', toggles: esc.toggles });
  const ev = lastOf(events, 'S_ESCAPED');
  assert.equal(ev.kind, 'fish');
  assert.equal(ev.reason, 'escaped');
  const v = adapter.getView();
  assert.equal(v.fight, null);
  assert.equal(v.cast, null);
  assert.equal(v.player.holdCount, 0);
  assert.equal(v.player.cashCents, 0);
  assert.equal(v.player.log.seenCount, 0);
  clearEvents(events);
  adapter.send({ type: 'C_FIGHT_END', toggles: [] });
  assert.equal(lastOf(events, 'S_REJECT').reason, 'BAD_STATE');
});

test('hook window: early hook spooks, expiry misses, hooking on the deadline tick still works', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  const p = adapter.getView().player;
  const tx = p.x + 40, ty = p.y;

  // early hook while waiting
  adapter.send({ type: 'C_CAST', x: tx, y: ty });
  clearEvents(events);
  adapter.send({ type: 'C_HOOK' });
  let sp = lastOf(events, 'S_SPOOKED');
  assert.equal(sp.isTitan, false);
  assert.equal(sp.reason, 'early');
  assert.equal(adapter.getView().cast, null);

  // expiry without hooking: S_MISSED at deadlineTick + 1
  const r = castAndWaitBite(adapter, events, tx, ty);
  assert.ok(r.bite);
  const deadline = r.bite.deadlineTick;
  clearEvents(events);
  while (adapter.getView().tick <= deadline) {
    adapter.advance(50);
    if (adapter.getView().tick <= deadline) assert.equal(lastOf(events, 'S_MISSED'), null);
  }
  const missed = lastOf(events, 'S_MISSED');
  assert.ok(missed);
  assert.equal(missed.isTitan, false);
  assert.equal(adapter.getView().tick, deadline + 1);
  assert.equal(adapter.getView().cast, null);
  assert.equal(lastOf(events, 'S_SPOOKED'), null, 'fish bite expiry is a miss, not a spook');

  // hooking exactly on deadlineTick is still inside the window
  const r2 = castAndWaitBite(adapter, events, tx, ty);
  assert.ok(r2.bite);
  const deadline2 = r2.bite.deadlineTick;
  while (adapter.getView().tick < deadline2) adapter.advance(50);
  assert.equal(adapter.getView().cast.biting, true);
  clearEvents(events);
  adapter.send({ type: 'C_HOOK' });
  assert.ok(lastOf(events, 'S_FIGHT_START'), 'hook on the deadline tick starts the fight');
  assert.equal(lastOf(events, 'S_MISSED'), null);
});

test('first cast after join is capped at 2.5 s; later casts use the full 3–15 s bite range', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  const p = adapter.getView().player;
  const tx = p.x + 40, ty = p.y;
  clearEvents(events);
  adapter.send({ type: 'C_CAST', x: tx, y: ty });
  const first = lastOf(events, 'S_CAST_OK');
  assert.ok(first.biteTick - 0 <= 50);
  adapter.send({ type: 'C_REEL_IN' });
  advanceTicks(adapter, 1);
  let laterMin = Infinity;
  for (let i = 0; i < 8; i++) {
    clearEvents(events);
    const t0 = adapter.getView().tick;
    adapter.send({ type: 'C_CAST', x: tx, y: ty });
    const ok = lastOf(events, 'S_CAST_OK');
    assert.ok(ok);
    const dt = ok.biteTick - t0;
    laterMin = Math.min(laterMin, dt);
    assert.ok(dt >= 60 && dt <= 300, `later bite delay ticks ${dt} in [3s, 15s]`);
    adapter.send({ type: 'C_REEL_IN' });
    advanceTicks(adapter, 1);
  }
  assert.ok(laterMin >= 60);
});

test('hold full: ordinary casts rejected, selling at dock frees space', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  fillHold(adapter, 6);
  const p = adapter.getView().player;
  clearEvents(events);
  adapter.send({ type: 'C_CAST', x: p.x + 40, y: p.y });
  assert.equal(lastOf(events, 'S_REJECT').reason, 'COOLER_FULL');
  // not docked at spawn: cannot sell
  adapter.send({ type: 'C_SELL' });
  assert.equal(lastOf(events, 'S_REJECT').reason, 'NOT_AT_TOWN');
  // dock at the station and sell all six
  adapter.devSetPosition(500, 500);
  clearEvents(events);
  adapter.send({ type: 'C_SELL' });
  const sold = lastOf(events, 'S_SELL');
  assert.equal(sold.count, 6);
  assert.equal(sold.totalCents, 6 * 1040);
  assert.equal(sold.cashCents, 6 * 1040);
  assert.equal(adapter.getView().player.holdCount, 0);
  clearEvents(events);
  adapter.send({ type: 'C_CAST', x: 500 + 40, y: 500 });
  assert.equal(lastOf(events, 'S_CAST_OK').kind, 'fish');
});

test('release-only fish pays a $1/lb bounty on the spot and never uses a hold slot', () => {
  const { adapter, events } = makeAdapter({ seed: 3 });
  join(adapter);
  const p = adapter.getView().player;
  let releaseCatch = null;
  let attempts = 0;
  while (!releaseCatch && attempts < 60) {
    attempts++;
    adapter.devState().player.hold.length = 0;
    const r = catchOne(adapter, events, p.x + 40, p.y, { maxWait: 400 });
    assert.ok(r.end, 'catch completes');
    if (r.end.type === 'S_CAUGHT' && r.end.flags.release) releaseCatch = r.end;
  }
  assert.ok(releaseCatch, 'found a release-only catch');
  const sp = DATA.species.species[releaseCatch.speciesId];
  assert.equal(sp.price, null);
  assert.equal(releaseCatch.valueCents, 0);
  assert.equal(releaseCatch.bountyCents, releaseCatch.weightHundredths);
  assert.equal(releaseCatch.flags.release, true);
  assert.equal(releaseCatch.holdCount, 0);
  assert.equal(releaseCatch.cashCents, releaseCatch.bountyCents);
  assert.equal(adapter.getView().player.cashCents, releaseCatch.bountyCents);
  assert.equal(adapter.getView().player.holdCount, 0);
  assert.equal(adapter.getView().player.log.seen[releaseCatch.speciesId], true);
  assert.ok(attempts <= 60);
});

test('completing a zone pays the dex reward once (Reef Shallows $50)', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  const st = adapter.devState();
  const reefIds = DATA.species.species.filter((s) => s.zone === 0).map((s) => s.id);
  for (const id of reefIds) if (id !== 0) st.player.log.seen[id] = true;
  assert.equal(adapter.getView().player.log.seenCount, 6);
  const target = DATA.species.species[0]; // Sheepshead
  const p = adapter.getView().player;
  let rewardEvt = null;
  for (let i = 0; i < 80 && !rewardEvt; i++) {
    st.player.hold.length = 0;
    const r = catchOne(adapter, events, p.x + 40, p.y, { maxWait: 400 });
    assert.ok(r.end);
    if (r.end.speciesId === target.id) rewardEvt = r.end;
  }
  assert.ok(rewardEvt, 'caught the missing Reef species');
  assert.equal(rewardEvt.flags.first, true);
  assert.equal(rewardEvt.dexRewardCents, 5000);
  assert.equal(rewardEvt.cashCents, 5000);
  const v = adapter.getView();
  assert.equal(v.player.log.byZone[0].complete, true);
  assert.equal(v.player.log.byZone[0].completePaid, true);
  assert.equal(v.player.log.seaZoneRewardsPaid[0], true);
  assert.equal(v.player.cashCents, 5000);
  // the next Reef catch pays no second dex reward
  st.player.hold.length = 0;
  const again = catchOne(adapter, events, p.x + 40, p.y, { maxWait: 400 });
  assert.ok(again.end.type === 'S_CAUGHT');
  assert.equal(again.end.dexRewardCents, 0);
  assert.equal(adapter.getView().player.cashCents, 5000);
  assert.equal(adapter.getView().player.log.byZone[0].rewardCents, 5000);
});

test('Wake-adjacent ordinary casts apply the 0.75 species frenzy rarity bonus', () => {
  const predict = (adapter, zone, wake, rng) => {
    const rngCopy = rng.clone();
    let best = null;
    let bestK = Infinity;
    for (const s of adapter.context.speciesList) {
      if (s.zone !== zone) continue;
      const w = RULES.speciesWeight(s, 0, wake);
      const k = -Math.log(1 - rngCopy.f64()) / w;
      if (k < bestK) { bestK = k; best = s; }
    }
    return best;
  };
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 42]) {
    const { adapter, events } = makeAdapter({ seed });
    join(adapter);
    const hs = adapter.getView().hotspot;
    adapter.devSetPosition(hs.x, hs.y);
    const st = adapter.devState();
    st.player.taggedPeriods.push(0); // Wake cast is ordinary fishing once tagged
    st.firstCastDone = true;
    const zone = adapter.getView().player.zone;
    for (let cast = 0; cast < 20; cast++) {
      const before = st.rng.clone();
      const wakeSpecies = predict(adapter, zone, true, before);
      const plainSpecies = predict(adapter, zone, false, before);
      clearEvents(events);
      adapter.send({ type: 'C_CAST', x: hs.x, y: hs.y });
      const ok = lastOf(events, 'S_CAST_OK');
      assert.equal(ok.kind, 'fish');
      const actual = adapter.getView().cast.speciesId;
      if (wakeSpecies.id !== plainSpecies.id) {
        assert.equal(actual, wakeSpecies.id, `seed ${seed} cast ${cast} uses Wake frenzy weights`);
        assert.notEqual(actual, plainSpecies.id);
        return;
      }
      assert.equal(actual, wakeSpecies.id);
      adapter.send({ type: 'C_REEL_IN' });
    }
  }
  assert.fail('no seed differentiated the Wake frenzy species roll');
});

test('fish bite 1.5 s floor applies after Wake/structure multipliers', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  advanceTicks(adapter, 40);
  const hs = adapter.getView().hotspot;
  adapter.devSetPosition(hs.x, hs.y);
  const st = adapter.devState();
  st.player.taggedPeriods.push(0); // Wake cast becomes ordinary fishing
  st.player.stats = [0, 0, 0, 0, 0, 3]; // high Bite Speed
  st.player.eff = adapter.context.rules.statEffs(st.player.stats);
  st.firstCastDone = true;
  let sawFloor = false;
  for (let i = 0; i < 30; i++) {
    clearEvents(events);
    const t0 = adapter.getView().tick;
    adapter.send({ type: 'C_CAST', x: hs.x, y: hs.y });
    const ok = lastOf(events, 'S_CAST_OK');
    assert.equal(ok.kind, 'fish');
    const dt = ok.biteTick - t0;
    assert.ok(dt >= 30, `bite delay ${dt} ticks must stay at or above 1.5 s (30 ticks)`);
    if (dt === 30) sawFloor = true;
    adapter.send({ type: 'C_REEL_IN' });
    advanceTicks(adapter, 1);
  }
  assert.ok(sawFloor, 'at least one cast hits the 1.5 s floor exactly');
});
