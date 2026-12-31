// Local adapter first-visit atoll discovery bonus (+$15, once, while moving).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DATA, makeAdapter, join, advanceTicks, allOf, lastOf } from './sim-helpers.mjs';

test('sailing into an unvisited atoll awards 1500 cents once and marks visited', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  assert.equal(adapter.getView().player.cashCents, 0);
  assert.equal(adapter.getView().player.stationsVisited[1], false);
  const a1 = DATA.atolls.find((a) => a.index === 1);
  adapter.devSetPosition(a1.cx + 160, a1.cy);
  adapter.send({ type: 'C_MOVE', dx: -1, dy: 0 });
  advanceTicks(adapter, 8);
  const ev = lastOf(events, 'S_STATION_DISCOVERED');
  assert.deepEqual(ev, { type: 'S_STATION_DISCOVERED', atoll: 1, period: 0, bonusCents: 1500, cashCents: 1500 });
  let v = adapter.getView().player;
  assert.equal(v.stationsVisited[1], true);
  assert.equal(v.stationsVisitedTide[1], 0);
  assert.equal(v.cashCents, 1500);
  advanceTicks(adapter, 10);
  assert.equal(allOf(events, 'S_STATION_DISCOVERED').length, 1, 'never double-pays');
  assert.equal(adapter.getView().player.cashCents, 1500);
  adapter.send({ type: 'C_MOVE', dx: 0, dy: 0 });
  const a2 = DATA.atolls.find((a) => a.index === 2);
  adapter.devSetPosition(a2.cx, a2.cy);
  advanceTicks(adapter, 5);
  v = adapter.getView().player;
  assert.equal(v.stationsVisited[2], false, 'stationary does not discover');
  assert.equal(v.cashCents, 1500);
});

test('home station Coral Keys pays the first-visit bonus on first sail-in', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  assert.equal(adapter.getView().player.stationsVisited[0], false);
  const a0 = DATA.atolls.find((a) => a.index === 0);
  adapter.devSetPosition(a0.cx + 160, a0.cy);
  adapter.send({ type: 'C_MOVE', dx: -1, dy: 0 });
  advanceTicks(adapter, 8);
  assert.deepEqual(lastOf(events, 'S_STATION_DISCOVERED'), { type: 'S_STATION_DISCOVERED', atoll: 0, period: 0, bonusCents: 1500, cashCents: 1500 });
  assert.equal(adapter.getView().player.stationsVisited[0], true);
  assert.equal(adapter.getView().player.cashCents, 1500);
});
