// Local adapter: hold/immediate-release fish, zone dex rewards, Wake frenzy
// and the 1.5 s bite floor ordering.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DATA, makeAdapter, join, advanceTicks, lastOf, clearEvents, catchOne,
} from './sim-helpers.mjs';
import { makeRules } from '../js/engine/rules.js';

const RULES = makeRules(DATA);

function fillHold(adapter, n = 6) {
  const hold = adapter.devState().player.hold;
  hold.length = 0;
  for (let i = 0; i < n; i++) hold.push({ speciesId: 0, weightHundredths: 1000, band: 0, valueCents: 1040 });
  return hold;
}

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
