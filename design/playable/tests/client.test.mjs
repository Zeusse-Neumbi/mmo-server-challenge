// Client facade regressions: pin lifecycle, manual movement and casting.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLocalAdapter } from '../js/sim/adapter.local.js';
import { GameClient } from '../js/client.js';
import { DATA } from './sim-helpers.mjs';

function makeClient() {
  const adapter = createLocalAdapter({ seed: 1, data: DATA, dev: true });
  const client = new GameClient({ adapter, data: DATA, callSign: 'Tester' });
  client.join();
  for (let i = 0; i < 42; i++) client.advanceTicks(1);
  return client;
}

test('pin clears on manual movement and on casting', () => {
  const c = makeClient();
  const p = c.view.player;
  c.setPin(p.x + 500, p.y);
  assert.ok(c.pin, 'pin set');
  c.setMove(1, 0);
  assert.equal(c.pin, null, 'manual movement clears a pending pin');
  c.setMove(0, 0);
  c.setPin(p.x + 500, p.y);
  c.castAt(p.x + 50, p.y);
  assert.equal(c.pin, null, 'casting clears a pending pin');
  assert.ok(c.view.cast, 'cast accepted');
});

test('tearing up a slip cancels the automatic Turn settlement', () => {
  const c = makeClient();
  const cand = c.view.tidebook.candidates[0];
  c.signSlip(cand.atoll, 5);
  assert.ok(c.signedPeriods.has(0), 'signed period tracked');
  c.tearSlip();
  assert.ok(!c.signedPeriods.has(0), 'torn period removed');
  assert.equal(c.view.tidebook.slip, null);
  let settles = 0;
  const send = c.send.bind(c);
  c.send = (msg) => { if (msg.type === 'C_TIDE_SETTLE') settles += 1; return send(msg); };
  for (let i = 0; i < 1200; i++) c.advanceTicks(1);
  assert.equal(c.view.period, 1);
  assert.equal(settles, 0, 'no settlement is sent for a torn slip');
});

test('setting a pin while moving does not zero the movement vector', () => {
  const c = makeClient();
  const p = c.view.player;
  c.setMove(1, 0);
  c.setPin(p.x + 400, p.y);
  assert.deepEqual(c.lastMoveSent, { dx: 1, dy: 0 });
  const x0 = c.view.player.x;
  c.advanceTicks(4);
  assert.ok(c.view.player.x > x0 + 10, 'the boat keeps sailing until Set course');
});

function makeFightClient(ev) {
  let emit = null;
  const view = { period: 0, player: { x: 0, y: 0 } };
  const adapter = {
    getView: () => view,
    subscribe: (fn) => { emit = fn; return () => {}; },
    send() {},
    advance() {},
  };
  const client = new GameClient({ adapter, data: DATA, callSign: 'Tester' });
  emit(ev);
  return client;
}
function fightStart({ seed = 42, style = 0, speciesId = 0 } = {}) {
  return {
    type: 'S_FIGHT_START', seed, isTitan: false, speciesId,
    params: { h: 0.3, fill: 0.004, drain: 0.002, sc: 1, rs: 1, style, max_ticks: 2400 },
  };
}

test('getFightView exposes live catch-bar and fish physics without dropping view fields', () => {
  const c = makeFightClient(fightStart());
  const sim = c.fight.pred;
  let fv = c.getFightView();
  assert.ok(fv, 'fight view available');
  assert.equal(fv.bar, sim.bar);
  assert.equal(fv.h, sim.h);
  assert.equal(fv.fish, sim.fish);
  assert.ok(Number.isFinite(fv.vel), 'fish velocity is finite');
  assert.equal(fv.vel, (sim.tgt - sim.fish) * sim.spd);
  assert.equal(fv.leapTelegraph, false, 'steady fish does not telegraph a leap');
  for (const key of ['isTitan', 'titanId', 'heroName', 'phaseIndex', 'phaseCount', 'styleLabel', 'styleHint', 'progress', 'inside', 'paused', 'pauseTicksLeft', 'tagReady', 'localDone', 'crossTurn', 'toggleReel', 'pressed']) {
    assert.ok(key in fv, `existing field preserved: ${key}`);
  }
  c.setReelDown(true);
  c.stepPrediction(17);
  fv = c.getFightView();
  assert.equal(fv.bar, sim.bar);
  assert.equal(fv.fish, sim.fish);
  assert.equal(fv.progress, Math.max(0, Math.min(1, sim.prog)));
  assert.notEqual(fv.bar, 0.35, 'bar moved after a held reel step');
});

test('leapTelegraph peeks exactly 24 ticks ahead for Jumper style only', () => {
  // seed 1's first jumper retarget draws a leap (u1 < 0.3).
  const jumper = makeFightClient(fightStart({ seed: 1, style: 4 }));
  assert.equal(jumper.getFightView().leapTelegraph, true, 'upcoming leap is telegraphed');

  jumper.stepPrediction(17);
  const sim = jumper.fight.pred;
  assert.ok(sim.tgt >= 0.85 && sim.spd > 0.05, 'first tick enters a leap');
  assert.equal(jumper.getFightView().leapTelegraph, false, 'active leap is not re-telegraphed');

  const c24 = makeFightClient(fightStart({ seed: 1, style: 4 }));
  Object.assign(c24.fight.pred, { fish: 0.2, tgt: 0.2, spd: 0.02, timer: 24 });
  assert.equal(c24.getFightView().leapTelegraph, true, 'retarget on tick 24 is inside the horizon');
  const c25 = makeFightClient(fightStart({ seed: 1, style: 4 }));
  Object.assign(c25.fight.pred, { fish: 0.2, tgt: 0.2, spd: 0.02, timer: 25 });
  assert.equal(c25.getFightView().leapTelegraph, false, 'retarget on tick 25 is outside the horizon');

  const steady = makeFightClient(fightStart({ seed: 1, style: 0 }));
  assert.equal(steady.getFightView().leapTelegraph, false, 'non-jumper never telegraphs');
  jumper.fight.localDone = 'landed';
  assert.equal(jumper.getFightView().leapTelegraph, false, 'no telegraph after local end');
});
