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
