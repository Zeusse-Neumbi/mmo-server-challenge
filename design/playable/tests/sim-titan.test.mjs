// Titan encounters through the local adapter: cast eligibility, Wake bonuses
// from real bots, hook window, spooks/lockout, replay, tag + bounty + stamps
// + rank, The Comma pause, The Ledger 3 phases, timeout freeze, cross-Turn
// fights, and pending-bite cancellation at the Hush.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DATA, makeAdapter, join, advanceTicks, lastOf, allOf, clearEvents, findWinToggles, findEscapeToggles, runFightPolicy,
} from './sim-helpers.mjs';
import { TitanFight } from '../js/engine/fight.js';
import { buildContext } from '../js/sim/config.js';
import { titanFightParams, titanForPeriod } from '../js/sim/fishing.js';
import { rollTitanWeight } from '../js/sim/landing.js';

const CTX = buildContext(DATA);

function wholeDollarCents(cents) { return Math.round((Number(cents) || 0) / 100) * 100; }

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

test('Titan flow: cast in Wake with hold full, hook, escape (no tag consumed), re-cast, tag, idempotent C_TAG', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  // fill the hold: 6 fish must not block a Titan cast (Titans use no hold slot)
  const st = adapter.devState();
  for (let i = 0; i < 6; i++) st.player.hold.push({ speciesId: 0, weightHundredths: 1000, band: 0, valueCents: 1040 });
  const hs = teleportToWake(adapter, 30);
  const preCast = adapter.getView();
  clearEvents(events);
  adapter.send({ type: 'C_CAST', x: hs.x, y: hs.y });
  const ok = lastOf(events, 'S_CAST_OK');
  assert.equal(ok.kind, 'titan');
  assert.equal(ok.titanId, 0);
  assert.equal(ok.zone, 0);
  assert.equal(ok.biteTick <= 50, true, 'first cast bite capped at 2.5 s');
  assert.equal(ok.wakeCrowd, preCast.wakeCrowd, 'teleport puts the player inside the 250 u Wake radius');
  const expectedBadge = ok.wakeCrowd >= 50 ? 'Stampede' : ok.wakeCrowd >= 10 ? 'Wake' : null;
  assert.equal(ok.wakeBadge, expectedBadge);
  assert.equal(adapter.getView().cast.kind, 'titan');
  assert.equal(adapter.getView().player.holdCount, 6);

  // bite arrives with the titan's own window
  clearEvents(events);
  const bite = waitForBite(adapter, events);
  assert.equal(bite.isTitan, true);
  assert.equal(bite.titanId, 0);
  assert.equal(bite.windowMs, DATA.titans[0].biteWindowMs);
  assert.equal(bite.deadlineTick, adapter.getView().tick + Math.ceil(bite.windowMs / 50));
  const nibbles = allOf(events, 'S_NIBBLE').length;
  assert.ok(nibbles <= 2);

  clearEvents(events);
  adapter.send({ type: 'C_HOOK' });
  const fs = lastOf(events, 'S_FIGHT_START');
  const raw = DATA.gameplay.titanFight.perTitan['0'];
  assert.equal(fs.isTitan, true);
  assert.equal(fs.titanId, 0);
  assert.deepEqual(fs.params, { h: raw.h, fill: raw.fill, drain: raw.drain, sc: raw.sc, rs: raw.rs, style: 0, maxTicks: 2400 });
  assert.deepEqual(fs.phases, [{ style: 0, threshold: 0 }, { style: 2, threshold: 0.55 }]);
  assert.equal(fs.pauseOnPhaseChange, false);
  assert.equal(typeof fs.seed, 'number');
  const fv = adapter.getView().fight;
  assert.equal(fv.isTitan, true);
  assert.equal(fv.titanId, 0);
  assert.equal(fv.ready, false);
  assert.equal(fv.period, 0);
  assert.equal(fv.phases.length, 2);

  // C_TAG before the fight is won is rejected
  clearEvents(events);
  adapter.send({ type: 'C_TAG' });
  assert.equal(lastOf(events, 'S_REJECT').op, 'C_TAG');
  assert.equal(lastOf(events, 'S_REJECT').reason, 'NOT_READY');

  // escape the fight: no tag consumed, hold untouched, feed line derived from own event
  const esc = findEscapeToggles(fs);
  assert.ok(esc && esc.result === 'escaped');
  clearEvents(events);
  adapter.send({ type: 'C_FIGHT_END', toggles: esc.toggles });
  const escaped = lastOf(events, 'S_ESCAPED');
  assert.equal(escaped.kind, 'titan');
  assert.equal(escaped.titanId, 0);
  const feedEsc = lastOf(events, 'S_FEED');
  assert.equal(feedEsc.id, 'TITAN_ESCAPE');
  assert.equal(feedEsc.text, 'The line slipped at Siren Atoll. The Commodore is still up.');
  let v = adapter.getView();
  assert.equal(v.fight, null);
  assert.equal(v.player.holdCount, 6);
  assert.equal(v.player.log.titanLandings[0], 0);
  assert.equal(v.player.taggedThisPeriod, false);
  assert.equal(v.player.cashCents, 0);

  // re-cast in the same tide (still untagged, no lockout after an escape)
  const hs2 = adapter.getView().hotspot;
  adapter.devSetPosition(hs2.x + 20, hs2.y);
  clearEvents(events);
  adapter.send({ type: 'C_CAST', x: hs2.x, y: hs2.y });
  const recastOk = lastOf(events, 'S_CAST_OK');
  assert.equal(recastOk.kind, 'titan');
  clearEvents(events);
  assert.ok(waitForBite(adapter, events));
  clearEvents(events);
  adapter.send({ type: 'C_HOOK' });
  const fs2 = lastOf(events, 'S_FIGHT_START');
  const win = findWinToggles(fs2);
  assert.ok(win && win.result === 'tag_ready');
  clearEvents(events);
  adapter.send({ type: 'C_FIGHT_END', toggles: win.toggles });
  const ready = lastOf(events, 'S_TAG_READY');
  assert.equal(ready.titanId, 0);
  assert.equal(ready.period, 0);
  // 100% is not yet a tag: Tag must be tapped explicitly.
  v = adapter.getView();
  assert.equal(v.fight.ready, true);
  assert.equal(v.player.taggedThisPeriod, false);
  assert.equal(v.player.cashCents, 0);
  clearEvents(events);
  adapter.send({ type: 'C_FIGHT_END', toggles: win.toggles });
  assert.equal(lastOf(events, 'S_REJECT').reason, 'BAD_STATE');

  clearEvents(events);
  adapter.send({ type: 'C_TAG' });
  const res = lastOf(events, 'S_TAG_RESULT');
  assert.ok(res);
  const bands = DATA.gameplay.bands;
  assert.equal(res.period, 0);
  assert.equal(res.titanId, 0);
  assert.ok(res.band >= 0 && res.band <= 2);
  assert.equal(res.band, res.rolledBand, 'no Stampede -> no promotion');
  assert.equal(res.wakeBadge, recastOk.wakeBadge);
  assert.equal(res.wakeBountyMult, recastOk.wakeBadge === 'Stampede' ? 1.3 : recastOk.wakeBadge === 'Wake' ? 1.15 : 1.0);
  assert.equal(res.wakeCrowd, recastOk.wakeCrowd, 'Wake snapshot is taken at cast time');
  assert.equal(res.baseBountyCents, DATA.titans[0].baseBountyCents);
  assert.equal(res.bountyCents % 100, 0, 'bounty is rounded to whole dollars');
  assert.equal(res.bountyCents, wholeDollarCents(res.baseBountyCents * bands[res.band].mult * res.wakeBountyMult));
  assert.equal(res.bandName, bands[res.band].name);
  assert.equal(res.stampTier, 'Sighted');
  assert.equal(res.stampTierIndex, 0);
  assert.equal(res.stampBonusCents, 2500);
  assert.equal(res.newStamp, true);
  assert.equal(res.landings, 1);
  assert.ok(res.personalBestLb >= 500 && res.personalBestLb <= 750);
  assert.ok(res.weightHundredths >= rollTitanWeight(DATA.titans[0], res.band, 0));
  assert.ok(res.weightHundredths <= rollTitanWeight(DATA.titans[0], res.band, 0.999999999));
  assert.ok(Number.isInteger(res.weightHundredths));
  assert.equal(res.rankIndex, 1);
  assert.equal(res.rankName, 'Tide Warden');
  assert.equal(res.points, 1);
  assert.equal(res.fullAlmanac, false);
  assert.equal(res.cashCents, res.bountyCents + 2500);
  const feedTag = lastOf(events, 'S_FEED');
  assert.equal(feedTag.id, 'TAG_SEEN');
  assert.equal(feedTag.text, 'A Warden has tagged The Commodore at Siren Atoll. The Wake is still up.');

  v = adapter.getView();
  assert.equal(v.fight, null);
  assert.equal(v.cast, null);
  assert.equal(v.player.holdCount, 6, 'Titans never use a hold slot');
  assert.equal(v.player.taggedThisPeriod, true);
  assert.equal(v.player.taggedPeriod, 0);
  assert.equal(v.player.cashCents, res.cashCents);
  assert.equal(v.player.tideMarks, 0, 'bounty is cash, never Tide Marks');
  assert.deepEqual(v.player.log.titanLandings, [1, 0, 0, 0, 0, 0]);
  assert.deepEqual(v.player.log.titanStamps[0], [true, false, false]);
  assert.equal(v.player.log.titanBestWeightHundredths[0], res.weightHundredths);
  assert.equal(v.player.stampsTotal, 1);
  assert.equal(v.player.rankIndex, 1);
  assert.equal(v.player.rankName, 'Tide Warden');

  // C_TAG is idempotent per period: same reply, no double pay.
  clearEvents(events);
  adapter.send({ type: 'C_TAG' });
  assert.deepEqual(lastOf(events, 'S_TAG_RESULT'), res);
  adapter.send({ type: 'C_TAG', period: 0 });
  assert.deepEqual(lastOf(events, 'S_TAG_RESULT'), res);
  assert.equal(adapter.getView().player.cashCents, res.cashCents);
  assert.equal(adapter.getView().player.log.titanLandings[0], 1);

  // one tag per tide: further Wake casts in the same period are ordinary fishing
  st.player.hold.length = 0;
  const hs3 = adapter.getView().hotspot;
  clearEvents(events);
  adapter.send({ type: 'C_CAST', x: hs3.x, y: hs3.y });
  const afterTag = lastOf(events, 'S_CAST_OK');
  assert.equal(afterTag.kind, 'fish', 'already tagged -> ordinary fishing');
});

test('The Comma: pauseOnPhaseChange reaches S_FIGHT_START and the tag pays its data bounty', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  advanceTicks(adapter, 2400);
  const v = adapter.getView();
  assert.equal(v.period, 2);
  assert.equal(v.periodTick, 0);
  assert.equal(v.titan.id, 2);
  assert.equal(v.titan.name, 'The Comma');
  const r = fightCurrentTitan(adapter, events);
  assert.equal(r.castOk.titanId, 2);
  assert.equal(r.bite.windowMs, 750);
  assert.equal(r.fightStart.pauseOnPhaseChange, true);
  assert.deepEqual(r.fightStart.phases, [{ style: 1, threshold: 0 }, { style: 1, threshold: 0.55 }]);
  assert.equal(r.fightStart.params.style, 1);
  assert.equal(r.fightStart.params.maxTicks, 2400);
  // the scripted winning loop includes the 60-tick pause
  const nopause = runFightPolicy({ ...r.fightStart, pauseOnPhaseChange: false }, (s, p) => s.fish > s.bar + s.h / 2);
  assert.equal(r.win.ticks, nopause.ticks + 60, 'Comma landing takes exactly 60 extra fight ticks');
  assert.equal(r.tagResult.titanId, 2);
  assert.equal(r.tagResult.period, 2);
  assert.equal(r.tagResult.baseBountyCents, DATA.titans[2].baseBountyCents);
  assert.equal(r.tagResult.bountyCents, wholeDollarCents(r.tagResult.baseBountyCents * DATA.gameplay.bands[r.tagResult.band].mult * r.tagResult.wakeBountyMult));
  assert.equal(r.tagResult.bountyCents % 100, 0);
  assert.equal(r.tagResult.stampTier, 'Sighted');
});

test('The Ledger: 3 phases (steady -> bulldog -> runner), thresholds 55% / 80%', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  advanceTicks(adapter, 6000);
  const v = adapter.getView();
  assert.equal(v.period, 5);
  assert.equal(v.titan.id, 5);
  assert.equal(v.titan.name, 'The Ledger');
  const r = fightCurrentTitan(adapter, events);
  assert.equal(r.castOk.titanId, 5);
  assert.deepEqual(r.fightStart.phases, [
    { style: 0, threshold: 0 }, { style: 2, threshold: 0.55 }, { style: 3, threshold: 0.8 },
  ]);
  assert.equal(r.fightStart.pauseOnPhaseChange, false);
  assert.equal(r.win.result, 'tag_ready');
  assert.equal(r.win.ticks >= 0, true);
  assert.equal(r.tagResult.titanId, 5);
  assert.equal(r.tagResult.baseBountyCents, DATA.titans[5].baseBountyCents);
  assert.equal(r.tagResult.bountyCents, wholeDollarCents(r.tagResult.baseBountyCents * DATA.gameplay.bands[r.tagResult.band].mult * r.tagResult.wakeBountyMult));
  assert.equal(r.tagResult.bountyCents % 100, 0);
});

test('timeout at 40 s escapes when progress is below 100%', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  advanceTicks(adapter, 4800);
  assert.equal(adapter.getView().titan.id, 4);
  assert.equal(adapter.getView().titan.name, 'The Lampwick');
  const hs = teleportToWake(adapter);
  clearEvents(events);
  adapter.send({ type: 'C_CAST', x: hs.x, y: hs.y });
  assert.equal(lastOf(events, 'S_CAST_OK').kind, 'titan');
  clearEvents(events);
  assert.ok(waitForBite(adapter, events));
  clearEvents(events);
  adapter.send({ type: 'C_HOOK' });
  const fs = lastOf(events, 'S_FIGHT_START');
  assert.equal(fs.params.maxTicks, 2400);
  // A stalling hold pattern keeps progress below 100% for the whole 40 s.
  const local = runFightPolicy(fs, (s, p, t, w) => (w.progress > 0.64 ? false : w.progress < 0.46 ? (s.fish > s.bar + s.h / 2) : p));
  assert.equal(local.result, 'escaped');
  assert.equal(local.ticks, 2400);
  clearEvents(events);
  adapter.send({ type: 'C_FIGHT_END', toggles: local.toggles });
  const escaped = lastOf(events, 'S_ESCAPED');
  assert.ok(escaped, 'timeout below 100% is an escape');
  assert.equal(escaped.kind, 'titan');
  assert.equal(escaped.titanId, 4);
  assert.equal(escaped.ticks, 2400);
  assert.equal(lastOf(events, 'S_TAG_READY'), null);
  const v = adapter.getView();
  assert.equal(v.fight, null);
  assert.equal(v.player.taggedThisPeriod, false, 'no tag consumed');
  assert.equal(v.player.cashCents, 0);
  assert.equal(v.player.log.titanLandings[4], 0);
});

test('Wake bonus: 10–49 bots gives Wake (+15%), 50+ gives Stampede (+30%, smoothed without band cliff)', () => {
  // Wake: seed 1, period 0, tick 930 -> 23 bots inside 250 u.
  {
    const { adapter, events } = makeAdapter({ seed: 1 });
    join(adapter);
    advanceTicks(adapter, 930);
    const pre = adapter.getView();
    assert.ok(pre.wakeCrowd >= 10 && pre.wakeCrowd < 50, `seed 1 crowd at 930 = ${pre.wakeCrowd}`);
    assert.equal(pre.periodTick, 930);
    const r = fightCurrentTitan(adapter, events);
    assert.equal(r.castOk.wakeBadge, 'Wake');
    assert.equal(r.castOk.wakeCrowd, pre.wakeCrowd + 1, 'the player joins the Wake crowd');
    assert.equal(r.tagResult.wakeBadge, 'Wake');
    assert.equal(r.tagResult.wakeCrowd, pre.wakeCrowd + 1);
    assert.equal(r.tagResult.wakeBountyMult, 1.15);
    assert.equal(r.tagResult.promoteBand, 0);
    assert.equal(r.tagResult.band, r.tagResult.rolledBand);
    assert.equal(r.tagResult.bountyCents, wholeDollarCents(r.tagResult.baseBountyCents * DATA.gameplay.bands[r.tagResult.band].mult * 1.15));
    assert.equal(r.tagResult.bountyCents % 100, 0);
  }
  // Stampede: seed 14, period 3, tick 3600 + 930 -> 50 bots inside 250 u.
  {
    const { adapter, events } = makeAdapter({ seed: 14 });
    join(adapter);
    advanceTicks(adapter, 3 * 1200 + 930);
    const pre = adapter.getView();
    assert.equal(pre.period, 3);
    assert.ok(pre.wakeCrowd >= 50, `seed 14 crowd at period 3 tick 930 = ${pre.wakeCrowd}`);
    const r = fightCurrentTitan(adapter, events);
    assert.equal(r.castOk.kind, 'titan');
    assert.equal(r.castOk.wakeBadge, 'Stampede');
    assert.equal(r.castOk.wakeCrowd, pre.wakeCrowd + 1);
    const dt = r.castOk.biteTick - (3 * 1200 + 930);
    assert.ok(dt >= 18 && dt <= 50, `Stampede bite delay ticks ${dt} (floor 0.9 s, first-cast cap 2.5 s)`);
    assert.equal(r.tagResult.wakeBadge, 'Stampede');
    assert.equal(r.tagResult.wakeBountyMult, 1.3);
    assert.equal(r.tagResult.promoteBand, 0, 'Stampede is a flat +30% bonus, no band cliff');
    assert.equal(r.tagResult.band, r.tagResult.rolledBand);
    const bands = DATA.gameplay.bands;
    assert.equal(r.tagResult.baseBountyCents, DATA.titans[3].baseBountyCents); // The Harbourmaster on tide 3
    assert.equal(r.tagResult.bountyCents, wholeDollarCents(r.tagResult.baseBountyCents * bands[r.tagResult.band].mult * 1.3));
    assert.equal(r.tagResult.bountyCents % 100, 0);
  }
  // No badge below 10: pick a moment with fewer than 10 bots at the Wake.
  {
    const { adapter, events } = makeAdapter({ seed: 42 });
    join(adapter);
    let guard = 0;
    while (adapter.getView().wakeCrowd >= 9 && guard < 900) { advanceTicks(adapter, 1); guard++; }
    const pre = adapter.getView();
    assert.ok(pre.wakeCrowd < 9, `crowd ${pre.wakeCrowd} at tick ${pre.tick}`);
    const hs = teleportToWake(adapter);
    clearEvents(events);
    adapter.send({ type: 'C_CAST', x: hs.x, y: hs.y });
    const ok = lastOf(events, 'S_CAST_OK');
    assert.equal(ok.kind, 'titan');
    assert.equal(ok.wakeBadge, null);
    assert.equal(ok.wakeCrowd, pre.wakeCrowd + 1);
  }
});

test('cross-Turn: tag-ready fight persists; C_TAG stamps the old tide and leaves the new tide untagged', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  advanceTicks(adapter, 895);
  const hs = teleportToWake(adapter);
  clearEvents(events);
  adapter.send({ type: 'C_CAST', x: hs.x, y: hs.y });
  assert.equal(lastOf(events, 'S_CAST_OK').kind, 'titan');
  clearEvents(events);
  const bite = waitForBite(adapter, events);
  assert.ok(bite && adapter.getView().tick < 1000);
  clearEvents(events);
  adapter.send({ type: 'C_HOOK' });
  const fs = lastOf(events, 'S_FIGHT_START');
  assert.equal(fs.titanId, 0);
  const win = findWinToggles(fs);
  clearEvents(events);
  adapter.send({ type: 'C_FIGHT_END', toggles: win.toggles });
  assert.ok(lastOf(events, 'S_TAG_READY'));
  const readyTick = adapter.getView().tick;
  assert.ok(readyTick < 1200);

  // cross the Turn without tagging
  clearEvents(events);
  advanceTicks(adapter, 1200 - readyTick + 5);
  assert.ok(allOf(events, 'S_TURN').some((e) => e.period === 1));
  let v = adapter.getView();
  assert.equal(v.period, 1);
  assert.notEqual(v.titan.id, 0, 'new tide surfaces a new Titan');
  assert.equal(v.fight.ready, true, 'tag-ready fight survives the Turn');
  assert.equal(v.fight.period, 0);
  assert.equal(v.fight.titanId, 0);
  assert.equal(v.player.taggedThisPeriod, false);
  assert.equal(v.hotspot.atollIndex, adapter.devState().hotspots[1].atollIndex);

  clearEvents(events);
  adapter.send({ type: 'C_TAG' });
  const res = lastOf(events, 'S_TAG_RESULT');
  assert.equal(res.period, 0, 'stamps the tide the Titan was hooked in');
  assert.equal(res.titanId, 0);
  assert.equal(res.landings, 1);
  assert.equal(res.stampTier, 'Sighted');
  v = adapter.getView();
  assert.equal(v.player.taggedThisPeriod, false, 'new tide is still untagged');
  assert.equal(v.player.taggedPeriod, 0);
  assert.equal(v.player.log.titanLandings[0], 1);
  // Old tide is now tagged (idempotent) and cannot be tagged again.
  clearEvents(events);
  adapter.send({ type: 'C_TAG', period: 0 });
  assert.deepEqual(lastOf(events, 'S_TAG_RESULT'), res);

  // The new tide's Titan (Old Perigee) can be engaged immediately.
  const hs1 = v.hotspot;
  adapter.devSetPosition(hs1.x + 20, hs1.y);
  clearEvents(events);
  adapter.send({ type: 'C_CAST', x: hs1.x, y: hs1.y });
  const ok = lastOf(events, 'S_CAST_OK');
  assert.equal(ok.kind, 'titan');
  assert.equal(ok.titanId, 1);
  // a repeated C_TAG for the old tide while the new fight is pending returns the cached reply
  clearEvents(events);
  adapter.send({ type: 'C_TAG' });
  assert.equal(lastOf(events, 'S_TAG_RESULT').period, 0);
  assert.equal(adapter.getView().player.cashCents, res.cashCents);
});

test('pending Titan bite at 0:50 cancels calmly at the Hush; Hush casts near the Wake are ordinary fish', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  advanceTicks(adapter, 975);
  const hs = teleportToWake(adapter);
  clearEvents(events);
  adapter.send({ type: 'C_CAST', x: hs.x, y: hs.y });
  const ok = lastOf(events, 'S_CAST_OK');
  assert.equal(ok.kind, 'titan');
  // advance to the Hush (tick 1000)
  while (adapter.getView().tick < 1000) adapter.advance(50);
  const hushEvs = events.slice();
  assert.ok(hushEvs.some((e) => e.type === 'S_PHASE' && e.phase === 'hush' && e.tickInPeriod === 1000));
  const reel = hushEvs.find((e) => e.type === 'S_REEL_IN');
  assert.ok(reel, 'pending titan line is reeled in at the Hush');
  assert.equal(reel.reason, 'hush');
  assert.equal(reel.isTitan, true);
  assert.equal(hushEvs.some((e) => e.type === 'S_SPOOKED' || e.type === 'S_MISSED'), false, 'no spook, no miss, no lockout');
  assert.equal(adapter.devState().titanLockoutUntilTick, 0);
  assert.equal(adapter.getView().cast, null);
  assert.equal(adapter.getView().fight, null);
  assert.equal(adapter.getView().phase, 'hush');
  assert.equal(adapter.getView().secondsToTurn, 10);
  assert.ok(hushEvs.some((e) => e.type === 'S_TIDE_LOCKED' && e.hadSlip === false));

  // Casting at the Wake in the Hush is ordinary fishing.
  clearEvents(events);
  adapter.send({ type: 'C_CAST', x: hs.x, y: hs.y });
  const hushCast = lastOf(events, 'S_CAST_OK');
  assert.equal(hushCast.kind, 'fish');
  assert.equal(adapter.getView().cast.kind, 'fish');
  adapter.send({ type: 'C_REEL_IN' });

  // Next tide: titan fishing is open again (new titan, no lockout carried).
  clearEvents(events);
  advanceTicks(adapter, 1200 - 1000);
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
  assert.ok(oneCycle < 75000, 'one cycle does not immediately hand over the $750 Offshore Cruiser');
  const tenMin = perTag * 10 + stamps[0].bonusCents * 6 + stamps[1].bonusCents * 4;
  assert.ok(tenMin > oneCycle && tenMin < 75000 * 2, '10–15 minute Titan income stays meaningful without running away');
});
