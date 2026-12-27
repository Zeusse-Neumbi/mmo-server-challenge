// Tidebook: one-slip ledger in tenths, sign/change/tear, lock at the Hush,
// honest single-watch glance, Turn settlement (win/lose/void/none), courtesy
// chit, idempotent C_TIDE_SETTLE and session stats.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DATA, makeAdapter, join, advanceTicks, lastOf, allOf, clearEvents } from './sim-helpers.mjs';
import { hotspotAt } from '../js/engine/hotspot.js';

function setup(seed = 1) {
  const env = makeAdapter({ seed: seed === 1 ? DATA.gameplay.demoSeed : seed });
  join(env.adapter);
  return env;
}

test('C_TIDE_GLANCE is honest local truth: no slip -> totalSlips 0 and empty split', () => {
  const { adapter, events } = setup(1);
  clearEvents(events);
  adapter.send({ type: 'C_TIDE_GLANCE' });
  let g = lastOf(events, 'S_TIDE_GLANCE');
  assert.equal(g.period, 0);
  assert.equal(g.totalSlips, 0);
  assert.deepEqual(g.split, []);
  assert.equal(g.asOfTick, 0);

  const cands = adapter.getView().tidebook.candidates;
  assert.deepEqual(cands.map((c) => c.atoll), [5, 0, 8]); // demoSeed, tide 0 (left-edge atoll 4)
  adapter.send({ type: 'C_TIDE_SIGN', atoll: 5, stake: 2 });
  advanceTicks(adapter, 3);
  clearEvents(events);
  adapter.send({ type: 'C_TIDE_GLANCE' });
  g = lastOf(events, 'S_TIDE_GLANCE');
  assert.equal(g.totalSlips, 1);
  assert.equal(g.asOfTick, 3);
  assert.deepEqual(g.split.map((s) => [s.atoll, s.count, s.percent]), [[5, 1, 100]]);
  // changing the slip moves the single glance entry; no crowd bets are invented
  adapter.send({ type: 'C_TIDE_SIGN', atoll: 8, stake: 3 });
  clearEvents(events);
  adapter.send({ type: 'C_TIDE_GLANCE' });
  g = lastOf(events, 'S_TIDE_GLANCE');
  assert.equal(g.totalSlips, 1);
  assert.deepEqual(g.split.map((s) => [s.atoll, s.count, s.percent]), [[8, 1, 100]]);
});

test('sign / change / tear: stake 1..25 whole chits, escrow in tenths, refunds, rejections', () => {
  const { adapter, events } = setup(1);
  const reject = () => lastOf(events, 'S_REJECT');
  const send = (msg) => { clearEvents(events); adapter.send(msg); };
  // validations
  send({ type: 'C_TIDE_SIGN', atoll: 0, stake: 10 });
  assert.equal(lastOf(events, 'S_TIDE_SIGNED').period, 0);
  adapter.send({ type: 'C_TIDE_TEAR' });
  const tries = [
    [{ atoll: 5, stake: 10.5 }, 'BAD_INPUT'],
    [{ atoll: 5, stake: 0 }, 'BAD_INPUT'],
    [{ atoll: 5, stake: -1 }, 'BAD_INPUT'],
    [{ atoll: '5', stake: 1 }, 'BAD_INPUT'],
    [{ atoll: 2, stake: 1 }, 'BAD_INPUT'], // not a candidate this tide
    [{ atoll: 5, stake: 26 }, 'OUT_OF_RANGE'],
    [{ atoll: 5, stake: 21 }, 'NO_MONEY'], // 210 tenths > 200
    [{ atoll: 5, stake: 20.0000001 }, 'BAD_INPUT'],
  ];
  for (const [msg, reason] of tries) {
    send({ type: 'C_TIDE_SIGN', ...msg });
    assert.equal(reject().op, 'C_TIDE_SIGN');
    assert.equal(reject().reason, reason, JSON.stringify(msg));
  }
  assert.equal(adapter.getView().tidebook.balanceTenths, 200);
  assert.equal(adapter.getView().tidebook.slip, null);

  // sign 10 chits on Emerald Reef (50%, 1.9x)
  send({ type: 'C_TIDE_SIGN', atoll: 5, stake: 10 });
  let ev = lastOf(events, 'S_TIDE_SIGNED');
  assert.deepEqual(
    { period: ev.period, atoll: ev.atoll, stake: ev.stake, percent: ev.percent, multiplier: ev.multiplier, returnsTenths: ev.returnsTenths, balanceTenths: ev.balanceTenths },
    { period: 0, atoll: 5, stake: 10, percent: 50, multiplier: 1.9, returnsTenths: 190, balanceTenths: 100 },
  );
  let v = adapter.getView();
  assert.equal(v.tidebook.balanceTenths, 100);
  assert.deepEqual(v.tidebook.slip, {
    atoll: 5, atollName: 'Emerald Reef', stake: 10, stakeTenths: 100, period: 0,
    percent: 50, multiplier: 1.9, returnsTenths: 190, locked: false,
  });
  assert.equal(v.tidebook.session.stakedChits, 0, 'session staked counts settled slips only');

  // change the slip: old escrow (100) refunded, new stake (15 -> 150) debited
  send({ type: 'C_TIDE_SIGN', atoll: 0, stake: 15 });
  ev = lastOf(events, 'S_TIDE_SIGNED');
  assert.equal(ev.atoll, 0);
  assert.equal(ev.stake, 15);
  assert.equal(ev.percent, 25);
  assert.equal(ev.returnsTenths, Math.floor(15 * 10 * 3.8));
  assert.equal(ev.balanceTenths, 50);
  assert.equal(adapter.getView().tidebook.balanceTenths, 50);
  assert.equal(adapter.getView().tidebook.session.stakedChits, 0);

  // an unaffordable change is rejected and leaves the current slip untouched
  send({ type: 'C_TIDE_SIGN', atoll: 8, stake: 25 }); // 250 tenths; only 50 + 150 = 200 available
  assert.equal(reject().reason, 'NO_MONEY');
  assert.equal(adapter.getView().tidebook.slip.atoll, 0);
  assert.equal(adapter.getView().tidebook.slip.stake, 15);
  assert.equal(adapter.getView().tidebook.balanceTenths, 50);

  // stake that equals the whole available balance (including refund of old) is fine
  send({ type: 'C_TIDE_SIGN', atoll: 5, stake: 20 });
  ev = lastOf(events, 'S_TIDE_SIGNED');
  assert.equal(ev.balanceTenths, 0);
  assert.equal(adapter.getView().tidebook.balanceTenths, 0);
  v = adapter.getView();
  assert.equal(v.tidebook.session.stakedChits, 0);
  assert.equal(v.tidebook.slip.stake, 20);
  // tear up: full refund in tenths
  send({ type: 'C_TIDE_TEAR' });
  const torn = lastOf(events, 'S_TIDE_TORN');
  assert.deepEqual(torn, { type: 'S_TIDE_TORN', period: 0, refundTenths: 200, balanceTenths: 200 });
  v = adapter.getView();
  assert.equal(v.tidebook.slip, null);
  assert.equal(v.tidebook.balanceTenths, 200);
  // tearing up again is rejected
  send({ type: 'C_TIDE_TEAR' });
  assert.equal(reject().op, 'C_TIDE_TEAR');
  assert.equal(reject().reason, 'NO_SLIP');
});

test('slip locks at t = 50.0 (tick 1000): lock event, late sign/tear rejected, unsigned still locks', () => {
  const { adapter, events } = setup(1);
  adapter.send({ type: 'C_TIDE_SIGN', atoll: 5, stake: 5 });
  clearEvents(events);
  advanceTicks(adapter, 999);
  let v = adapter.getView();
  assert.equal(v.tick, 999);
  assert.equal(v.periodTick, 999);
  assert.equal(v.phase, 'lastcall');
  assert.equal(v.tidebook.windowOpen, true);
  assert.equal(v.tidebook.locked, false);
  assert.equal(v.tidebook.slip.locked, false);
  assert.equal(allOf(events, 'S_TIDE_LOCKED').length, 0);
  // still editable at tick 999
  adapter.send({ type: 'C_TIDE_SIGN', atoll: 8, stake: 7 });
  assert.equal(adapter.getView().tidebook.slip.atoll, 8);
  assert.equal(adapter.getView().tidebook.slip.stake, 7);
  assert.equal(adapter.getView().tidebook.balanceTenths, 130);

  clearEvents(events);
  advanceTicks(adapter, 1);
  assert.equal(adapter.getView().tick, 1000);
  const types = events.map((e) => e.type);
  const lock = events.find((e) => e.type === 'S_TIDE_LOCKED');
  assert.ok(lock);
  assert.deepEqual(
    { period: lock.period, hadSlip: lock.hadSlip, atoll: lock.atoll, stake: lock.stake },
    { period: 0, hadSlip: true, atoll: 8, stake: 7 },
  );
  assert.ok(types.indexOf('S_PHASE') < types.indexOf('S_TIDE_LOCKED'), 'phase hush first, then lock');
  assert.equal(events.find((e) => e.type === 'S_PHASE').phase, 'hush');
  v = adapter.getView();
  assert.equal(v.phase, 'hush');
  assert.equal(v.tidebook.locked, true);
  assert.equal(v.tidebook.windowOpen, false);
  assert.equal(v.tidebook.slip.locked, true);
  assert.equal(v.secondsToTurn, 10);
  // no late edits
  clearEvents(events);
  adapter.send({ type: 'C_TIDE_SIGN', atoll: 5, stake: 1 });
  assert.equal(lastOf(events, 'S_REJECT').reason, 'LOCKED');
  adapter.send({ type: 'C_TIDE_TEAR' });
  assert.equal(lastOf(events, 'S_REJECT').reason, 'LOCKED');
  assert.equal(adapter.getView().tidebook.balanceTenths, 130);
  assert.equal(adapter.getView().tidebook.slip.atoll, 8);

  // no slip signed: lock still fires with hadSlip false
  const env2 = setup(1);
  advanceTicks(env2.adapter, 1000);
  const lock2 = lastOf(env2.events, 'S_TIDE_LOCKED');
  assert.equal(lock2.hadSlip, false);
  assert.equal('atoll' in lock2, false);
  assert.equal(env2.adapter.getView().tidebook.locked, true);
});

test('win at the Turn: C_TIDE_SETTLE pays floor(stake*10*mult) tenths, updates session, is idempotent', () => {
  const { adapter, events } = setup(1);
  const next = hotspotAt(45, 1, DATA.gameplay);
  assert.equal(next.atollIndex, 5);
  const cands = adapter.getView().tidebook.candidates;
  assert.deepEqual(cands.map((c) => [c.atoll, c.percent, c.multiplier]), [[5, 50, 1.9], [0, 25, 3.8], [8, 25, 3.8]]);
  assert.deepEqual(cands.map((c) => c.atoll), [5, 0, 8]);

  adapter.send({ type: 'C_TIDE_SIGN', atoll: 5, stake: 10 });
  assert.equal(adapter.getView().tidebook.balanceTenths, 100);
  clearEvents(events);
  advanceTicks(adapter, 1200); // Turn -> period 1
  const turn = lastOf(events, 'S_TURN');
  assert.equal(turn.period, 1);
  assert.equal(turn.atollIndex, 5);
  assert.equal(turn.titanId, 1);
  assert.equal(turn.hotspotX, next.x);
  assert.equal(turn.hotspotY, next.y);
  // the feed tells everyone the tide turned; settlement itself is NOT automatic
  assert.ok(allOf(events, 'S_FEED').some((f) => f.id === 'TIDEBOOK_SETTLED'));
  let v = adapter.getView();
  assert.equal(v.period, 1);
  assert.equal(v.tidebook.slip, null, 'new window starts without an open slip');
  assert.equal(v.tidebook.pendingSettlement.period, 0);
  assert.equal(v.tidebook.lastResult, null);
  assert.equal(v.tidebook.balanceTenths, 100);

  clearEvents(events);
  adapter.send({ type: 'C_TIDE_SETTLE', period: 0 });
  const res = lastOf(events, 'S_TIDE_RESULT');
  assert.ok(res);
  assert.deepEqual(
    {
      period: res.period, hadSlip: res.hadSlip, outcome: res.outcome, pickAtoll: res.pickAtoll, newAtoll: res.newAtoll,
      stake: res.stake, stakeTenths: res.stakeTenths, returnTenths: res.returnTenths, balanceTenths: res.balanceTenths,
      courtesy: res.courtesy, courtesyTenths: res.courtesyTenths, creditTenths: res.creditTenths,
    },
    {
      period: 0, hadSlip: true, outcome: 'win', pickAtoll: 5, newAtoll: 5, stake: 10, stakeTenths: 100,
      returnTenths: 190, balanceTenths: 290, courtesy: false, courtesyTenths: 0, creditTenths: 190,
    },
  );
  v = adapter.getView();
  assert.equal(v.tidebook.balanceTenths, 290);
  assert.equal(v.tidebook.pendingSettlement, null);
  assert.equal(v.tidebook.lastResult.outcome, 'win');
  assert.deepEqual(v.tidebook.session, {
    stakedChits: 10, wins: 1, losses: 0, netTenths: 90, bestCall: { atoll: 5, atollName: 'Emerald Reef', multiplier: 1.9 },
    streak: 1, bestStreak: 1, landingBook: [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], settled: 1,
  });
  // idempotent repeats: same reply, no double credit
  clearEvents(events);
  adapter.send({ type: 'C_TIDE_SETTLE', period: 0 });
  assert.deepEqual(lastOf(events, 'S_TIDE_RESULT'), res);
  adapter.send({ type: 'C_TIDE_SETTLE', period: 0 });
  assert.deepEqual(lastOf(events, 'S_TIDE_RESULT'), res);
  assert.equal(adapter.getView().tidebook.balanceTenths, 290);
  assert.equal(adapter.getView().tidebook.session.settled, 1);
  // not-yet-turned / bad requests
  clearEvents(events);
  adapter.send({ type: 'C_TIDE_SETTLE', period: 1 });
  assert.equal(lastOf(events, 'S_REJECT').reason, 'NOT_READY');
  adapter.send({ type: 'C_TIDE_SETTLE', period: 9 });
  assert.equal(lastOf(events, 'S_REJECT').reason, 'NOT_READY');
  adapter.send({ type: 'C_TIDE_SETTLE' });
  assert.equal(lastOf(events, 'S_REJECT').reason, 'BAD_INPUT');
});

test('lose keeps the stake; balance below 1 chit earns a courtesy chit in the same result', () => {
  // All-in loss: 20 chits staked, balance 0 -> lose -> courtesy +10 tenths.
  {
    const { adapter, events } = setup(1);
    adapter.send({ type: 'C_TIDE_SIGN', atoll: 0, stake: 20 });
    assert.equal(adapter.getView().tidebook.balanceTenths, 0);
    advanceTicks(adapter, 1200);
    // the client keys by the new period k on the first tick of the period
    clearEvents(events);
    adapter.send({ type: 'C_TIDE_SETTLE', period: 1 });
    const res = lastOf(events, 'S_TIDE_RESULT');
    assert.equal(res.period, 0, 'result is keyed by the settled slip tide');
    assert.equal(res.outcome, 'lose');
    assert.equal(res.pickAtoll, 0);
    assert.equal(res.newAtoll, 5);
    assert.equal(res.returnTenths, 0);
    assert.equal(res.stake, 20);
    assert.equal(res.stakeTenths, 200);
    assert.equal(res.courtesy, true);
    assert.equal(res.courtesyTenths, 10);
    assert.equal(res.creditTenths, 10);
    assert.equal(res.balanceTenths, 10);
    const v = adapter.getView();
    assert.equal(v.tidebook.balanceTenths, 10);
    assert.deepEqual(v.tidebook.session, {
      stakedChits: 20, wins: 0, losses: 1, netTenths: -190, bestCall: null,
      streak: 0, bestStreak: 0, landingBook: new Array(16).fill(0), settled: 1,
    });
    // Repeating with either key returns the cached reply, never a second courtesy chit.
    clearEvents(events);
    adapter.send({ type: 'C_TIDE_SETTLE', period: 0 });
    assert.deepEqual(lastOf(events, 'S_TIDE_RESULT'), res);
    adapter.send({ type: 'C_TIDE_SETTLE', period: 1 });
    assert.deepEqual(lastOf(events, 'S_TIDE_RESULT'), res);
    assert.equal(adapter.getView().tidebook.balanceTenths, 10);
  }
  // Small loss leaving 19.0 chits: no courtesy chit.
  {
    const { adapter, events } = setup(1);
    adapter.send({ type: 'C_TIDE_SIGN', atoll: 0, stake: 1 });
    advanceTicks(adapter, 1200);
    clearEvents(events);
    adapter.send({ type: 'C_TIDE_SETTLE', period: 0 });
    const res = lastOf(events, 'S_TIDE_RESULT');
    assert.equal(res.outcome, 'lose');
    assert.equal(res.returnTenths, 0);
    assert.equal(res.courtesy, false);
    assert.equal(res.courtesyTenths, 0);
    assert.equal(res.creditTenths, 0);
    assert.equal(res.balanceTenths, 190);
    assert.equal(adapter.getView().tidebook.session.netTenths, -10);
  }
});

test('no slip held: outcome none, no balance change and no courtesy chit', () => {
  const { adapter, events } = setup(1);
  advanceTicks(adapter, 1200);
  clearEvents(events);
  adapter.send({ type: 'C_TIDE_SETTLE', period: 0 });
  const res = lastOf(events, 'S_TIDE_RESULT');
  assert.deepEqual(
    {
      period: res.period, hadSlip: res.hadSlip, outcome: res.outcome, pickAtoll: res.pickAtoll, newAtoll: res.newAtoll,
      stake: res.stake, stakeTenths: res.stakeTenths, returnTenths: res.returnTenths, balanceTenths: res.balanceTenths,
      courtesy: res.courtesy, courtesyTenths: res.courtesyTenths, creditTenths: res.creditTenths,
    },
    {
      period: 0, hadSlip: false, outcome: 'none', pickAtoll: null, newAtoll: 5, stake: 0, stakeTenths: 0,
      returnTenths: 0, balanceTenths: 200, courtesy: false, courtesyTenths: 0, creditTenths: 0,
    },
  );
  assert.equal(adapter.getView().tidebook.session.settled, 0);
  clearEvents(events);
  adapter.send({ type: 'C_TIDE_SETTLE', period: 0 });
  assert.deepEqual(lastOf(events, 'S_TIDE_RESULT'), res);
});

test('void turn (new hotspot not in the candidate list) refunds the stake', () => {
  const { adapter, events } = setup(1);
  adapter.send({ type: 'C_TIDE_SIGN', atoll: 5, stake: 10 });
  advanceTicks(adapter, 1200);
  // Real geometry always lands inside a candidate atoll; force the void branch.
  adapter.devState().hotspots[1].atollIndex = 2; // 2 was not in [5, 0, 8]
  clearEvents(events);
  adapter.send({ type: 'C_TIDE_SETTLE', period: 0 });
  const res = lastOf(events, 'S_TIDE_RESULT');
  assert.equal(res.outcome, 'void');
  assert.equal(res.hadSlip, true);
  assert.equal(res.newAtoll, 2);
  assert.equal(res.returnTenths, 100);
  assert.equal(res.creditTenths, 100);
  assert.equal(res.balanceTenths, 200);
  assert.equal(res.courtesy, false);
  const s = adapter.getView().tidebook.session;
  assert.equal(s.wins, 0);
  assert.equal(s.losses, 0);
  assert.equal(s.streak, 0);
  assert.equal(s.netTenths, 0);
  assert.equal(s.settled, 1);
  assert.equal(s.landingBook[5], 0);
});

test('session record across four tides: wins, streak, best call, landing book, loss resets streak', () => {
  const { adapter, events } = setup(1);
  const nextAtoll = (k) => hotspotAt(45, k + 1, DATA.gameplay).atollIndex;
  // tide 0: pick 5 (next 5) 10 chits at 1.9x -> win +190 tenths
  adapter.send({ type: 'C_TIDE_SIGN', atoll: 5, stake: 10 });
  advanceTicks(adapter, 1200);
  clearEvents(events);
  adapter.send({ type: 'C_TIDE_SETTLE', period: 0 });
  let res = lastOf(events, 'S_TIDE_RESULT');
  assert.equal(res.outcome, 'win');
  assert.equal(res.returnTenths, 190);
  assert.equal(res.balanceTenths, 290);

  // tide 1: pick 6 (next 6) 20 chits at 3.8x -> win +760 tenths
  assert.equal(nextAtoll(1), 6);
  let v = adapter.getView();
  assert.ok(v.tidebook.candidates.some((c) => c.atoll === 6 && c.multiplier === 3.8));
  adapter.send({ type: 'C_TIDE_SIGN', atoll: 6, stake: 20 });
  assert.equal(adapter.getView().tidebook.balanceTenths, 90);
  advanceTicks(adapter, 1200);
  clearEvents(events);
  adapter.send({ type: 'C_TIDE_SETTLE', period: 1 });
  res = lastOf(events, 'S_TIDE_RESULT');
  assert.equal(res.outcome, 'win');
  assert.equal(res.returnTenths, 760);
  assert.equal(res.balanceTenths, 850);
  v = adapter.getView();
  assert.deepEqual(v.tidebook.session.bestCall, { atoll: 6, atollName: 'Gale Harbor', multiplier: 3.8 });
  assert.equal(v.tidebook.session.streak, 2);
  assert.equal(v.tidebook.session.bestStreak, 2);
  assert.equal(v.tidebook.session.landingBook[5], 1);
  assert.equal(v.tidebook.session.landingBook[6], 1);

  // tide 2: pick 5 (next 5) 5 chits at 3.99x -> win +199 tenths
  assert.equal(nextAtoll(2), 5);
  v = adapter.getView();
  assert.ok(v.tidebook.candidates.some((c) => c.atoll === 5 && c.multiplier === 3.99));
  adapter.send({ type: 'C_TIDE_SIGN', atoll: 5, stake: 5 });
  advanceTicks(adapter, 1200);
  clearEvents(events);
  adapter.send({ type: 'C_TIDE_SETTLE', period: 2 });
  res = lastOf(events, 'S_TIDE_RESULT');
  assert.equal(res.outcome, 'win');
  assert.equal(res.returnTenths, 199);
  assert.equal(res.balanceTenths, 999);

  // tide 3: pick 1 (next 4) 10 chits -> lose, streak resets, best streak kept
  assert.equal(nextAtoll(3), 4);
  v = adapter.getView();
  assert.deepEqual(v.tidebook.candidates.map((c) => c.atoll), [1, 4, 6, 9]);
  adapter.send({ type: 'C_TIDE_SIGN', atoll: 1, stake: 10 });
  advanceTicks(adapter, 1200);
  clearEvents(events);
  adapter.send({ type: 'C_TIDE_SETTLE', period: 3 });
  res = lastOf(events, 'S_TIDE_RESULT');
  assert.equal(res.outcome, 'lose');
  assert.equal(res.newAtoll, 4);
  assert.equal(res.balanceTenths, 899);
  assert.equal(res.courtesy, false);
  v = adapter.getView();
  assert.equal(v.period, 4);
  assert.deepEqual(v.tidebook.session, {
    stakedChits: 45, wins: 3, losses: 1, netTenths: 699,
    bestCall: { atoll: 5, atollName: 'Emerald Reef', multiplier: 3.99 },
    streak: 0, bestStreak: 3, landingBook: [0, 0, 0, 0, 0, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0], settled: 4,
  });
  assert.equal(v.tidebook.balanceTenths, 899);
});
