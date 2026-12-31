// End-to-end first-session promise through GameClient + LocalAdapter:
// fish at spawn -> Set course to Tidebreaker -> tag The Commodore -> sign and
// settle a Tidebook slip -> dock and sell. Pure Node, fixed 20 Hz, no DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLocalAdapter } from '../js/sim/adapter.local.js';
import { GameClient } from '../js/client.js';
import { DATA, lastOf, allOf, clearEvents } from './sim-helpers.mjs';

function makeSession() {
  const adapter = createLocalAdapter({ seed: DATA.gameplay.demoSeed, data: DATA, dev: true });
  const client = new GameClient({ adapter, data: DATA, callSign: 'Tester' });
  const events = [];
  client.subscribe((ev) => events.push(ev));
  client.join();
  return { adapter, client, events };
}

function advanceUntilView(client, pred, maxTicks, message) {
  for (let i = 0; i <= maxTicks; i++) {
    if (pred(client.view)) return i;
    if (i === maxTicks) break;
    client.advanceTicks(1);
  }
  assert.fail(message);
}

function advanceUntilEvent(client, events, type, maxTicks, message) {
  for (let i = 0; i < maxTicks; i++) {
    client.advanceTicks(1);
    const ev = lastOf(events, type);
    if (ev) return { event: ev, ticks: i + 1 };
  }
  assert.fail(`${message} (no ${type} within ${maxTicks} ticks)`);
}

/** Emulate one 50 ms client frame's sim tick + 60 Hz fight prediction step. */
function stepClientFightFrame(client, usePause = false) {
  const pred = client.fight.pred;
  const sim = pred.sim || pred;
  if (!usePause || !pred.paused) {
    client.setReelDown(sim.fish > sim.bar + sim.h / 2);
  }
  client.advanceTicks(1);
  client.stepPrediction(50);
}

function runFirstSession() {
  const { client, events } = makeSession();
  assert.equal(client.view.joined, true, 'joined the watch');
  assert.equal(client.view.callSign, 'Tester');
  assert.ok(lastOf(events, 'S_JOINED'), 'S_JOINED received');

  // 1. Open water, cast within 160 m of spawn, hook and greedily land a fish.
  advanceUntilView(client, (v) => v.phase === 'open', 200, 'Open water begins');
  assert.equal(client.view.phase, 'open');
  const spawn = { x: client.view.player.x, y: client.view.player.y };
  const castRange = DATA.gameplay.world.castRange;
  const target = { x: spawn.x + 20, y: spawn.y };
  assert.ok(Math.hypot(target.x - spawn.x, target.y - spawn.y) <= castRange, 'cast target within 160 m of spawn');
  const holdBefore = client.view.player.holdCount;

  clearEvents(events);
  client.castAt(target.x, target.y);
  const castOk = lastOf(events, 'S_CAST_OK');
  assert.ok(castOk, `fish cast accepted: ${JSON.stringify(lastOf(events, 'S_REJECT'))}`);
  assert.equal(castOk.kind, 'fish');
  assert.equal(lastOf(events, 'S_REJECT'), null);

  const bite = advanceUntilEvent(client, events, 'S_BITE', 400, 'fish bite arrives');
  assert.equal(bite.event.isTitan, false);
  clearEvents(events);
  client.hook();
  const fishStart = lastOf(events, 'S_FIGHT_START');
  assert.ok(fishStart && fishStart.isTitan === false, 'fish fight starts after hook');
  assert.ok(client.fight, 'client predicts the hooked fish fight');
  assert.ok(client.view.cast === null && client.view.fight, 'adapter moved cast -> fight');

  let fishFrames = 0;
  while (client.fight && !client.fight.localDone && fishFrames < 2000) {
    const pred = client.fight.pred;
    const sim = pred.sim || pred;
    client.setReelDown(sim.fish > sim.bar + sim.h / 2);
    client.advanceTicks(1);
    client.stepPrediction(50);
    fishFrames++;
  }
  const caught = lastOf(events, 'S_CAUGHT');
  assert.ok(caught, `fish landed: ${JSON.stringify(lastOf(events, 'S_ESCAPED') || lastOf(events, 'S_REJECT'))}`);
  assert.equal(lastOf(events, 'S_ESCAPED'), null);
  assert.equal(caught.holdCount, holdBefore + 1, 'S_CAUGHT increments the hold');
  assert.equal(client.view.player.holdCount, holdBefore + 1);
  assert.ok(client.view.player.hold.length > holdBefore, 'hold contains the caught fish');

  // 2. Set course to Tidebreaker (real autopilot movement, no teleport).
  const atollIdx = DATA.atolls.findIndex((a) => a.name === 'Tidebreaker');
  assert.ok(atollIdx >= 0, 'Tidebreaker exists in data');
  assert.equal(client.view.hotspot.atollIndex, atollIdx, 'demoSeed Wake sits at Tidebreaker');
  const atoll = DATA.atolls[atollIdx];
  const startPos = { x: client.view.player.x, y: client.view.player.y };
  const startTick = client.view.tick;
  const startPeriod = client.view.period;

  clearEvents(events);
  client.setCourseAtoll(atollIdx);
  assert.ok(client.course && client.course.atollIndex === atollIdx, 'course set to Tidebreaker');
  let courseTicks = 0;
  while (!lastOf(events, 'L_COURSE_DONE') && courseTicks < 1200) {
    client.advanceTicks(1);
    courseTicks++;
  }
  assert.ok(lastOf(events, 'L_COURSE_DONE'), 'L_COURSE_DONE fired');
  assert.equal(client.course, null, 'course clears on arrival');
  assert.ok(courseTicks > 0, 'sailing consumed real ticks');
  assert.equal(client.view.tick, startTick + courseTicks);
  const arrival = client.view.player;
  const moved = Math.hypot(arrival.x - startPos.x, arrival.y - startPos.y);
  assert.ok(moved > 2000, `Set course moved the player (${moved.toFixed(1)} m)`);
  const fromCentre = Math.hypot(arrival.x - atoll.cx, arrival.y - atoll.cy);
  assert.ok(fromCentre <= 70 + 1e-9, `arrival within 70 m of Tidebreaker centre (${fromCentre.toFixed(2)} m)`);
  assert.equal(client.view.period, startPeriod, 'arrived within the same tide');
  assert.ok(
    client.view.periodTick < DATA.gameplay.world.phaseTicks.openEnd,
    `arrived during Open water (periodTick ${client.view.periodTick})`,
  );

  // 3. C_MOVE toward the Wake, cast Titan, greedy tag-ready fight, Tag.
  const hs = client.view.hotspot;
  assert.equal(hs.atollIndex, atollIdx);
  assert.equal(client.view.titan.id, 0);
  assert.equal(client.view.titan.name, 'The Commodore');
  clearEvents(events);
  for (let i = 0; i < 200; i++) {
    const p = client.view.player;
    const dx = hs.x - p.x;
    const dy = hs.y - p.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= 35) break;
    client.setMove(dx / dist, dy / dist);
    client.advanceTicks(1);
  }
  client.setMove(0, 0);
  assert.equal(lastOf(events, 'S_REJECT'), null, 'C_MOVE toward the Wake accepted');
  assert.equal(client.view.player.moving, false, 'stopped before casting');
  const distToWake = Math.hypot(client.view.player.x - hs.x, client.view.player.y - hs.y);
  assert.ok(distToWake <= castRange, `within cast range of Wake (${distToWake.toFixed(1)} m)`);

  clearEvents(events);
  client.castAt(hs.x, hs.y);
  const titanCast = lastOf(events, 'S_CAST_OK');
  assert.ok(titanCast, `titan cast accepted: ${JSON.stringify(lastOf(events, 'S_REJECT'))}`);
  assert.equal(titanCast.kind, 'titan');
  assert.equal(titanCast.titanId, 0);
  assert.ok(
    Math.hypot(titanCast.x - hs.x, titanCast.y - hs.y) <= DATA.gameplay.world.hotspotRadius,
    'C_CAST landed within 200 m of the Wake',
  );
  assert.equal(client.view.cast.kind, 'titan');

  clearEvents(events);
  const titanBite = advanceUntilEvent(client, events, 'S_BITE', 200, 'titan bite arrives');
  assert.equal(titanBite.event.isTitan, true);
  assert.equal(titanBite.event.titanId, 0);
  clearEvents(events);
  client.hook();
  const titanStart = lastOf(events, 'S_FIGHT_START');
  assert.ok(titanStart && titanStart.isTitan === true && titanStart.titanId === 0, 'titan fight starts');
  assert.equal(typeof titanStart.pauseOnPhaseChange, 'boolean', 'pauseOnPhaseChange reaches the client');
  const fightView = client.getFightView();
  assert.ok(fightView && fightView.isTitan && fightView.heroName === 'The Commodore', 'Titan fight view');
  assert.equal(fightView.phaseCount, titanStart.phases.length);

  let titanFrames = 0;
  while (client.fight && !client.fight.localDone && titanFrames < 4000) {
    const fv = client.getFightView();
    assert.ok(fv && fv.isTitan && fv.titanId === 0, 'titan fight view stays live');
    assert.equal(fv.paused, !!client.fight.pred.paused, 'view mirrors TitanFight pause state');
    stepClientFightFrame(client, titanStart.pauseOnPhaseChange);
    titanFrames++;
  }
  const ready = lastOf(events, 'S_TAG_READY');
  assert.ok(ready, `Titan reaches tag-ready: ${JSON.stringify(lastOf(events, 'S_ESCAPED') || lastOf(events, 'S_REJECT'))}`);
  assert.equal(lastOf(events, 'S_ESCAPED'), null);
  assert.equal(ready.titanId, 0);
  assert.equal(client.view.fight && client.view.fight.ready, true, 'adapter fight is ready');
  assert.equal(client.tagReady, true);
  const readyView = client.getFightView();
  assert.ok(readyView && readyView.tagReady === true && readyView.localDone === 'tag_ready');
  assert.ok(readyView.progress >= 1 - 1e-9, 'tag-ready at 100% progress');

  clearEvents(events);
  client.tag();
  const tagResult = lastOf(events, 'S_TAG_RESULT');
  assert.ok(tagResult, `S_TAG_RESULT: ${JSON.stringify(lastOf(events, 'S_REJECT'))}`);
  assert.equal(lastOf(events, 'S_REJECT'), null);
  assert.equal(tagResult.titanId, 0);
  assert.equal(tagResult.landings, 1);
  assert.ok(tagResult.stampTier, 'first tag earns a stamp');
  assert.ok(tagResult.newStamp, 'first landing flips the Sighted stamp');
  assert.ok(client.view.player.log.titanLandings[0] >= 1, 'titanLandings[0] incremented');
  assert.ok(client.view.player.cashCents > 0, 'titan bounty paid cash');
  assert.equal(client.view.player.cashCents, tagResult.cashCents);
  assert.equal(client.view.player.stampsTotal, 1);
  assert.equal(client.view.fight, null);
  assert.equal(client.view.cast, null);

  // 4. Next open Tidebook window: glance, sign 1-5 chits, lock at 0:50, Turn settles.
  advanceUntilView(
    client,
    (v) => v.phase === 'open' && v.tidebook.windowOpen,
    2400,
    'Tidebook window open',
  );
  assert.equal(client.view.tidebook.locked, false);
  assert.equal(client.view.tidebook.slip, null, 'new Tidebook window starts without a slip');
  const signedPeriod = client.view.period;

  clearEvents(events);
  client.glance();
  const glance = lastOf(events, 'S_TIDE_GLANCE');
  assert.ok(glance, 'S_TIDE_GLANCE received');
  assert.equal(glance.period, signedPeriod);
  assert.equal(glance.totalSlips, 0);
  assert.deepEqual(glance.split, []);
  assert.equal(glance.asOfTick, client.view.tick);

  const candidates = client.view.tidebook.candidates;
  assert.ok(candidates.length > 0, 'Tidebook has real candidates');
  const cand = candidates[0];
  assert.ok(DATA.atolls.some((a) => a.index === cand.atoll), 'candidate is a real atoll');
  const balanceBeforeSign = client.view.tidebook.balanceTenths;
  const stake = Math.min(5, Math.floor(balanceBeforeSign / 10));
  assert.ok(stake >= 1 && stake <= 5, `stake ${stake} is 1..5 chits`);
  assert.ok(stake * 10 <= balanceBeforeSign, 'stake fits the balance');

  clearEvents(events);
  client.signSlip(cand.atoll, stake);
  const signed = lastOf(events, 'S_TIDE_SIGNED');
  assert.ok(signed, `slip signed: ${JSON.stringify(lastOf(events, 'S_REJECT'))}`);
  assert.equal(lastOf(events, 'S_REJECT'), null);
  assert.equal(signed.period, signedPeriod);
  assert.equal(signed.atoll, cand.atoll);
  assert.equal(signed.stake, stake);
  assert.equal(signed.balanceTenths, balanceBeforeSign - stake * 10);
  let tb = client.view.tidebook;
  assert.ok(tb.slip, 'slip open after signing');
  assert.equal(tb.slip.atoll, cand.atoll);
  assert.equal(tb.slip.stake, stake);
  assert.equal(tb.slip.locked, false);
  assert.equal(tb.slip.returnsTenths, Math.floor(stake * 10 * cand.multiplier));
  assert.equal(tb.balanceTenths, signed.balanceTenths);

  clearEvents(events);
  let lockTicks = 0;
  while (!lastOf(events, 'S_TIDE_LOCKED') && lockTicks < 1200) {
    client.advanceTicks(1);
    lockTicks++;
  }
  const lockEv = lastOf(events, 'S_TIDE_LOCKED');
  assert.ok(lockEv, 'S_TIDE_LOCKED fired at tickInPeriod 1000');
  assert.equal(lockEv.period, signedPeriod);
  assert.equal(lockEv.hadSlip, true);
  assert.equal(lockEv.atoll, cand.atoll);
  assert.equal(lockEv.stake, stake);
  assert.equal(client.view.periodTick, DATA.gameplay.tidebook.lockTick);
  assert.equal(client.view.tidebook.locked, true);
  assert.equal(client.view.tidebook.windowOpen, false);
  assert.equal(client.view.tidebook.slip && client.view.tidebook.slip.locked, true);

  let turnTicks = 0;
  while (client.view.period === signedPeriod && turnTicks < 400) {
    client.advanceTicks(1);
    turnTicks++;
  }
  assert.equal(client.view.period, signedPeriod + 1, 'Turn advances the tide');
  const turn = lastOf(events, 'S_TURN');
  assert.ok(turn && turn.period === signedPeriod + 1, 'S_TURN for the next tide');
  const result = lastOf(events, 'S_TIDE_RESULT');
  assert.ok(result, 'client.flushTurns auto-issued C_TIDE_SETTLE at the Turn');
  assert.equal(allOf(events, 'S_TIDE_RESULT').length, 1, 'settled exactly once');
  assert.ok(events.indexOf(result) > events.indexOf(turn), 'settlement follows the Turn');
  assert.equal(lastOf(events, 'S_REJECT'), null);
  assert.equal(result.period, signedPeriod);
  assert.equal(result.hadSlip, true);
  assert.equal(result.pickAtoll, cand.atoll);
  assert.equal(result.stake, stake);
  assert.equal(result.stakeTenths, stake * 10);
  assert.ok(result.outcome === 'win' || result.outcome === 'lose', `real outcome: ${result.outcome}`);

  const expectedReturn = result.outcome === 'win' ? signed.returnsTenths : 0;
  const preCourtesy = signed.balanceTenths + expectedReturn;
  const courtesyThreshold = DATA.gameplay.tidebook.courtesyBelowTenths;
  const expectedCourtesy = preCourtesy < courtesyThreshold;
  const expectedBalance = preCourtesy
    + (expectedCourtesy ? DATA.gameplay.tidebook.courtesyCreditTenths : 0);
  assert.equal(result.returnTenths, expectedReturn, 'win credits return; lose keeps the stake');
  assert.equal(result.courtesy, expectedCourtesy, 'courtesy rule matches post-outcome balance');
  assert.equal(result.courtesyTenths, expectedCourtesy ? DATA.gameplay.tidebook.courtesyCreditTenths : 0);
  assert.equal(result.creditTenths, expectedReturn + result.courtesyTenths);
  assert.equal(result.balanceTenths, expectedBalance, 'settlement balanceTenths consistent');
  tb = client.view.tidebook;
  assert.equal(tb.slip, null, 'slip cleared at the Turn');
  assert.equal(tb.balanceTenths, expectedBalance, 'view balance matches settlement');
  assert.equal(tb.session.settled, 1, 'one slip settled this watch');
  assert.equal(tb.session.stakedChits, stake);
  assert.equal(tb.session.wins, result.outcome === 'win' ? 1 : 0);
  assert.equal(tb.session.losses, result.outcome === 'lose' ? 1 : 0);
  assert.equal(tb.session.netTenths, result.creditTenths - signed.stakeTenths);
  assert.ok(tb.lastResult && tb.lastResult.period === signedPeriod);

  // 5. Dock and sell: still docked at Tidebreaker; otherwise Set course to nearest.
  if (!client.view.player.docked) {
    const p = client.view.player;
    let nearest = DATA.atolls[0].index;
    let nearestDist = Infinity;
    for (const a of DATA.atolls) {
      const d = Math.hypot(a.cx - p.x, a.cy - p.y);
      if (d < nearestDist) { nearestDist = d; nearest = a.index; }
    }
    client.setCourseAtoll(nearest);
    advanceUntilView(client, (v) => v.player.docked, 1200, 'arrive docked at nearest atoll');
    if (client.course) client.cancelCourse(true);
  }
  assert.equal(client.view.player.docked, true, 'within 140 m of a station dock');
  const holdBeforeSell = client.view.player.holdCount;
  assert.ok(holdBeforeSell > 0, 'hold still has the caught fish before selling');
  const cashBeforeSell = client.view.player.cashCents;
  const holdValue = client.view.player.holdValueCents;
  clearEvents(events);
  client.sellAll();
  const sold = lastOf(events, 'S_SELL');
  assert.ok(sold, `S_SELL received: ${JSON.stringify(lastOf(events, 'S_REJECT'))}`);
  assert.equal(lastOf(events, 'S_REJECT'), null);
  assert.equal(sold.count, holdBeforeSell);
  assert.equal(sold.totalCents, holdValue);
  const afterSell = client.view.player;
  assert.equal(afterSell.holdCount, 0, 'hold cleared by selling');
  assert.equal(afterSell.hold.length, 0);
  assert.equal(afterSell.cashCents, cashBeforeSell + holdValue, 'cash increased by hold value');
  assert.ok(afterSell.cashCents > cashBeforeSell, 'cash increased');
  assert.equal(sold.cashCents, afterSell.cashCents);

  return {
    cashCents: afterSell.cashCents,
    holdCount: afterSell.holdCount,
    hold: afterSell.hold.map((f) => ({ ...f })),
    tidebookBalanceTenths: client.view.tidebook.balanceTenths,
    titanLandings: afterSell.log.titanLandings.slice(),
    titanStamps: afterSell.log.titanStamps.map((slots) => slots.slice()),
    session: client.view.tidebook.session,
    tick: client.view.tick,
  };
}

test('first-session promise: fish, Set course, Titan tag, Tidebook slip, dock and sell', () => {
  runFirstSession();
});

test('first-session promise is deterministic across two fresh demo-seed watches', () => {
  const first = runFirstSession();
  const second = runFirstSession();
  assert.deepEqual(second, first, 'cash, hold, Tidebook balance and Titan log match');
});
