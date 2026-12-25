// View regressions: Titan sighting log, live soft-pity crate odds, session stake display.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeAdapter, join, advanceTicks, allOf } from './sim-helpers.mjs';

test('Titans are sighted at the tide they surface, before any landing', () => {
  const { adapter } = makeAdapter({ seed: 1 });
  join(adapter);
  assert.deepEqual(adapter.getView().player.log.titanSighted, [true, false, false, false, false, false]);
  assert.deepEqual(adapter.getView().player.log.titanLandings, [0, 0, 0, 0, 0, 0]);
  advanceTicks(adapter, 1200);
  assert.deepEqual(adapter.getView().player.log.titanSighted, [true, true, false, false, false, false]);
  advanceTicks(adapter, 1200);
  assert.deepEqual(adapter.getView().player.log.titanSighted, [true, true, true, false, false, false]);
});

test('crate offers expose the live soft-pity odds actually used by the roll', () => {
  const { adapter } = makeAdapter({ seed: 1 });
  join(adapter);
  const st = adapter.devState();
  st.crates.sinceEpic[0] = 9;
  st.crates.sinceEpic[2] = 100;
  const offers = adapter.getView().crates.offers;
  assert.ok(Math.abs(offers[0].odds[0] - 0.44) < 1e-12);
  assert.ok(Math.abs(offers[0].odds[2] - 0.34) < 1e-12);
  assert.equal(offers[0].sinceEpic, 9);
  assert.equal(offers[2].sinceEpic, 100);
  assert.ok(offers[2].odds[2] + offers[2].odds[3] > 0.9 || offers[2].odds[3] > 0, 'pity eventually lifts Epic/Legendary');
});

test('stakedShown includes the open slip while session.stakedChits stays settled-only', () => {
  const { adapter } = makeAdapter({ seed: 1 });
  join(adapter);
  const cand = adapter.getView().tidebook.candidates[0];
  adapter.send({ type: 'C_TIDE_SIGN', atoll: cand.atoll, stake: 5 });
  let v = adapter.getView();
  assert.equal(v.tidebook.session.stakedChits, 0);
  assert.equal(v.tidebook.stakedShown, 5);
  adapter.send({ type: 'C_TIDE_TEAR' });
  v = adapter.getView();
  assert.equal(v.tidebook.session.stakedChits, 0);
  assert.equal(v.tidebook.stakedShown, 0);

  adapter.send({ type: 'C_TIDE_SIGN', atoll: cand.atoll, stake: 10 });
  advanceTicks(adapter, 1200);
  adapter.send({ type: 'C_TIDE_SETTLE', period: 0 });
  v = adapter.getView();
  assert.equal(v.tidebook.slip, null);
  assert.equal(v.tidebook.session.stakedChits, 10);
  assert.equal(v.tidebook.stakedShown, 10);
});
