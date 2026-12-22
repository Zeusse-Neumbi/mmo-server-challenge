// Determinism, tick budgeting, event delivery order, snapshot isolation,
// bot fleet invariants (bounds, crowds 10–49 and 50+ for some seeds).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DATA, makeAdapter, join, advanceTicks, lastOf, allOf, clearEvents, findWinToggles,
  castAndWaitBite, sailToAtoll,
} from './sim-helpers.mjs';
import { hotspotAt } from '../js/engine/hotspot.js';

test('two adapters with the same seed and command sequence are deep-equal (events + views)', () => {
  function script(seed) {
    const { adapter, events } = makeAdapter({ seed });
    join(adapter, 'Determinism');
    adapter.send({ type: 'C_SYNC' });
    advanceTicks(adapter, 300);
    let v = adapter.getView();
    adapter.send({ type: 'C_CAST', x: v.player.x + 40, y: v.player.y + 10 });
    for (let i = 0; i < 150 && !lastOf(events, 'S_BITE'); i++) adapter.advance(50);
    adapter.send({ type: 'C_HOOK' });
    const fs = lastOf(events, 'S_FIGHT_START');
    const win = findWinToggles(fs);
    adapter.send({ type: 'C_FIGHT_END', toggles: win.toggles });
    advanceTicks(adapter, 30);
    adapter.send({ type: 'C_USE' });
    advanceTicks(adapter, 25);
    adapter.send({ type: 'C_TIDE_SIGN', atoll: adapter.getView().tidebook.candidates[0].atoll, stake: 2 });
    adapter.send({ type: 'C_TIDE_GLANCE' });
    adapter.send({ type: 'C_CHAT', text: 'same sea' });
    advanceTicks(adapter, 1200);
    adapter.send({ type: 'C_TIDE_SETTLE', period: 0 });
    v = adapter.getView();
    adapter.send({ type: 'C_CAST', x: v.player.x + 30, y: v.player.y + 15 });
    advanceTicks(adapter, 80);
    return { events, view: adapter.getView() };
  }
  const a = script(12345);
  const b = script(12345);
  assert.equal(JSON.stringify(a.events), JSON.stringify(b.events));
  assert.equal(JSON.stringify(a.view), JSON.stringify(b.view));
  assert.ok(a.events.length > 20);
  assert.ok(a.events.some((e) => e.type === 'S_CAUGHT'));
  assert.ok(a.events.some((e) => e.type === 'S_TURN'));
  assert.ok(a.events.some((e) => e.type === 'S_TIDE_RESULT'));
  assert.ok(a.events.some((e) => e.type === 'S_USE_RESULT'));
  // Different seed -> different hotspot, fleet and RNG stream.
  const c = script(54321).view;
  assert.notDeepEqual(a.view.hotspot, c.hotspot);
  assert.notDeepEqual(a.view.bots.slice(0, 5), c.bots.slice(0, 5));
  // String seeds are accepted and deterministic too.
  const s1 = makeAdapter({ seed: 'tide-alpha' });
  const s2 = makeAdapter({ seed: 'tide-alpha' });
  join(s1.adapter); join(s2.adapter);
  advanceTicks(s1.adapter, 400); advanceTicks(s2.adapter, 400);
  assert.equal(JSON.stringify(s1.adapter.getView()), JSON.stringify(s2.adapter.getView()));
  assert.equal(JSON.stringify(s1.events), JSON.stringify(s2.events));
});

test('advance(ms) consumes whole 50 ms ticks from an accumulated budget and never drops time', () => {
  const { adapter } = makeAdapter({ seed: 42 });
  join(adapter);
  adapter.advance(49);
  assert.equal(adapter.getView().tick, 0);
  adapter.advance(1);
  assert.equal(adapter.getView().tick, 1);
  adapter.advance(25);
  assert.equal(adapter.getView().tick, 1);
  adapter.advance(25);
  assert.equal(adapter.getView().tick, 2);
  adapter.advance(0); adapter.advance(-500); adapter.advance(NaN); adapter.advance(Infinity);
  assert.equal(adapter.getView().tick, 2);
  adapter.advance(50 * 1198); // 2 + 1198 = 1200: exactly the Turn
  const v = adapter.getView();
  assert.equal(v.tick, 1200);
  assert.equal(v.period, 1);
  assert.equal(v.periodTick, 0);
  assert.equal(v.phase, 'surfacing');
  assert.equal(v.secondsToTurn, 60);
  adapter.advance(51); // one tick + 1 ms carried
  assert.equal(adapter.getView().tick, 1201);
  adapter.advance(49);
  assert.equal(adapter.getView().tick, 1202);
  // No per-call clamp inside the adapter: a huge step advances 60 s worth.
  adapter.advance(60000);
  assert.equal(adapter.getView().tick, 2402);
  assert.equal(adapter.getView().period, 2);
});

test('subscribers receive queued events synchronously and in order; unsubscribe works', () => {
  const { adapter } = makeAdapter({ seed: 42 });
  const a = [], b = [];
  const offA = adapter.subscribe((e) => a.push(e.type));
  const offB = adapter.subscribe((e) => b.push(e.type));
  adapter.send({ type: 'C_HELLO', callSign: 'Order' });
  assert.deepEqual(a, ['S_JOINED', 'S_FEED']);
  assert.deepEqual(b, ['S_JOINED', 'S_FEED']);
  offA();
  adapter.send({ type: 'C_TIDE_GLANCE' });
  assert.deepEqual(a, ['S_JOINED', 'S_FEED']);
  assert.deepEqual(b, ['S_JOINED', 'S_FEED', 'S_TIDE_GLANCE']);
  // A subscriber reacting to an event with a command gets its reply after the current batch.
  const c = [];
  const env = makeAdapter({ seed: 42 });
  env.adapter.subscribe((e) => {
    c.push(e.type);
    if (e.type === 'S_PHASE' && e.phase === 'open') env.adapter.send({ type: 'C_TIDE_GLANCE' });
  });
  join(env.adapter);
  advanceTicks(env.adapter, 40);
  const openIdx = c.indexOf('S_PHASE');
  assert.ok(openIdx > 0);
  assert.deepEqual(c.slice(openIdx, openIdx + 3), ['S_PHASE', 'S_FEED', 'S_FEED']);
  assert.equal(c[c.length - 1], 'S_TIDE_GLANCE');
  const glanceEv = lastOf(env.events, 'S_TIDE_GLANCE');
  assert.equal(glanceEv.asOfTick, 40);
  offB();
});

test('getView() snapshots are isolated from later ticks and from caller mutation', () => {
  const { adapter } = makeAdapter({ seed: 42 });
  join(adapter);
  adapter.send({ type: 'C_CAST', x: 2087.5, y: 2047.5 });
  adapter.send({ type: 'C_TIDE_GLANCE' });
  const snap = adapter.getView();
  // view.bots is the live fleet array for the renderer; everything else is a snapshot.
  const snapText = () => JSON.stringify({ ...snap, bots: snap.bots.length });
  const before = snapText();
  advanceTicks(adapter, 20);
  assert.equal(snapText(), before, 'old snapshot is unchanged by later ticks');
  const now = adapter.getView();
  assert.notEqual(now.cast, null);
  assert.notEqual(now.tick, snap.tick);
  // mutating a returned view does not corrupt simulation state
  now.player.stats[0] = 99;
  now.player.hold.push({ speciesId: 0 });
  now.player.log.seen[0] = true;
  now.tidebook.candidates[0].percent = 999;
  now.tidebook.balanceTenths = -1;
  now.crates.offers[0].priceCents = 1;
  now.player.x = -500;
  const fresh = adapter.getView();
  assert.equal(fresh.player.stats[0], 0);
  assert.equal(fresh.player.hold.length, 0);
  assert.equal(fresh.player.log.seen[0], false);
  assert.notEqual(fresh.tidebook.candidates[0].percent, 999);
  assert.equal(fresh.tidebook.balanceTenths, 200);
  assert.equal(fresh.crates.offers[0].priceCents, 1000);
  assert.equal(fresh.player.x, 2047.5);
  assert.equal(fresh.player.y, 2047.5);
});

test('Turn event order at tick 1200: S_TURN (new period values) -> S_PHASE surfacing -> feed', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  // sign a slip so TIDEBOOK_SETTLED is part of the Turn feed
  const cand = adapter.getView().tidebook.candidates[0].atoll;
  adapter.send({ type: 'C_TIDE_SIGN', atoll: cand, stake: 1 });
  advanceTicks(adapter, 1199);
  assert.equal(adapter.getView().tick, 1199);
  clearEvents(events);
  adapter.advance(50);
  assert.equal(adapter.getView().tick, 1200);
  assert.deepEqual(events.map((e) => e.type), ['S_TURN', 'S_PHASE', 'S_FEED', 'S_FEED']);
  const hs = hotspotAt(42, 1, DATA.gameplay);
  const turn = events[0];
  assert.equal(turn.period, 1);
  assert.equal(turn.atollIndex, hs.atollIndex);
  assert.equal(turn.atollName, DATA.atolls[hs.atollIndex].name);
  assert.equal(turn.hotspotX, hs.x);
  assert.equal(turn.hotspotY, hs.y);
  assert.equal(turn.titanId, 1); // Old Perigee on tide 2 of the cycle
  assert.equal(turn.titanName, 'Old Perigee');
  assert.deepEqual(events[1], { type: 'S_PHASE', period: 1, phase: 'surfacing', tickInPeriod: 0, label: 'Surfacing' });
  assert.equal(events[2].id, 'TIDE_TURN');
  assert.equal(events[2].tick, 1200);
  assert.equal(events[3].id, 'TIDEBOOK_SETTLED');
  assert.equal(events[3].kind, 'pool');
  assert.equal(events[3].tick, 1200);
  assert.equal(events[3].text, 'The tide has turned. Check your Tidebook slip for the result.');
  // Phase boundaries within the tide
  clearEvents(events);
  advanceTicks(adapter, 40);
  assert.deepEqual(events.filter((e) => e.type === 'S_PHASE'), [{ type: 'S_PHASE', period: 1, phase: 'open', tickInPeriod: 40, label: 'Open water' }]);
  clearEvents(events);
  advanceTicks(adapter, 860); // tick 2100
  assert.deepEqual(events.filter((e) => e.type === 'S_PHASE'), [{ type: 'S_PHASE', period: 1, phase: 'lastcall', tickInPeriod: 900, label: 'Last call' }]);
  clearEvents(events);
  advanceTicks(adapter, 100); // tick 2200
  const hush = events.filter((e) => e.type === 'S_PHASE');
  assert.deepEqual(hush, [{ type: 'S_PHASE', period: 1, phase: 'hush', tickInPeriod: 1000, label: 'The Hush' }]);
  assert.equal(events.find((e) => e.type === 'S_TIDE_LOCKED').hadSlip, false);
});

test('unknown / malformed commands are rejected with BAD_INPUT; repeated C_SYNC never resets state', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  adapter.send(null);
  adapter.send({});
  adapter.send({ type: 'C_NOPE' });
  assert.equal(lastOf(events, 'S_REJECT').op, 'C_NOPE');
  assert.equal(lastOf(events, 'S_REJECT').reason, 'BAD_INPUT');
  advanceTicks(adapter, 100);
  adapter.send({ type: 'C_MOVE', dx: 1, dy: 0 });
  advanceTicks(adapter, 10);
  adapter.send({ type: 'C_MOVE', dx: 0, dy: 0 });
  const before = adapter.getView();
  clearEvents(events);
  adapter.send({ type: 'C_SYNC', callSign: 'Someone Else' });
  adapter.send({ type: 'C_HELLO', callSign: 'Someone Else' });
  const after = adapter.getView();
  assert.equal(allOf(events, 'S_JOINED').length, 2);
  assert.equal(after.tick, before.tick);
  assert.equal(after.player.callSign, before.player.callSign, 'name is fixed after the first join');
  assert.equal(after.player.x, before.player.x);
  assert.equal(after.player.cashCents, before.player.cashCents);
  assert.equal(allOf(events, 'S_FEED').length, 0);
});

test('bot fleet: 1000 deterministic bots stay in bounds and produce Wake crowds of 10–49 most tides', () => {
  const env = makeAdapter({ seed: 42 });
  join(env.adapter);
  let v = env.adapter.getView();
  assert.equal(v.bots.length, 1000);
  assert.equal(v.fleetSize, 1001);
  assert.equal(v.nearbyCount >= 1 && v.nearbyCount <= 1001, true);
  const ids = new Set(v.bots.map((b) => b.id));
  assert.equal(ids.size, 1000);
  for (const b of v.bots) {
    assert.ok(b.x >= 0 && b.x <= 10000 && b.y >= 0 && b.y <= 10000);
    assert.ok(b.launch >= 0 && b.launch <= 2);
    assert.ok(b.rank >= 0 && b.rank <= 7);
    assert.ok(b.kind === 'chaser' || b.kind === 'roamer');
    const len = Math.hypot(b.dx, b.dy);
    assert.ok(len === 0 || Math.abs(len - 1) < 1e-9, 'heading is unit length or zero');
  }
  // Move a while and check bounds + crowds + the view count formula.
  advanceTicks(env.adapter, 930);
  v = env.adapter.getView();
  for (const b of v.bots) assert.ok(b.x >= 0 && b.x <= 10000 && b.y >= 0 && b.y <= 10000);
  const hs = v.hotspot;
  let manual = 0;
  for (const b of v.bots) {
    const dx = b.x - hs.x, dy = b.y - hs.y;
    if (dx * dx + dy * dy <= 250 * 250) manual++;
  }
  const pdx = v.player.x - hs.x, pdy = v.player.y - hs.y;
  const playerIn = pdx * pdx + pdy * pdy <= 250 * 250;
  assert.equal(v.wakeCrowd, manual + (playerIn ? 1 : 0));
  // Seed 42 tide 0 at tick 930 has a healthy but not Stampede crowd.
  assert.ok(v.wakeCrowd >= 10 && v.wakeCrowd < 50, `seed 42 tide 0 crowd ${v.wakeCrowd}`);

  // Several seeds: tide-0 crowds land in the 10–49 "Wake" band, never all 1000.
  const crowds = [];
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const e = makeAdapter({ seed });
    join(e.adapter);
    advanceTicks(e.adapter, 930);
    crowds.push(e.adapter.getView().wakeCrowd);
  }
  for (const c of crowds) assert.ok(c >= 10 && c < 50, `tide-0 crowd ${c} in 10..49 (${crowds.join(',')})`);
  assert.ok(crowds.some((c) => c >= 20));
  assert.ok(crowds.every((c) => c < 50), 'not every tide is a Stampede');

  // 50+ exists: seed 14 tide 3 reaches Stampede by t = 46.5 s.
  const big = makeAdapter({ seed: 14 });
  join(big.adapter);
  advanceTicks(big.adapter, 3 * 1200 + 930);
  assert.ok(big.adapter.getView().wakeCrowd >= 50, `seed 14 tide 3 crowd ${big.adapter.getView().wakeCrowd}`);
  // and the fleet does not all pile onto the Wake
  assert.ok(big.adapter.getView().wakeCrowd < 200);
});

test('bots keep their own RNG stream: gameplay draws are unaffected by bot updates', () => {
  // Two seeds with identical gameplay seed but a different fleet? Bots use
  // SplitMix64(hashSeed(seed) ^ "BOTS"), gameplay uses ^ "game"; the same
  // seed sequence of casts gives the same fish fight seeds on a second
  // adapter even after different numbers of ticks (bots only read state).
  const a = makeAdapter({ seed: 777 });
  const b = makeAdapter({ seed: 777 });
  join(a.adapter); join(b.adapter);
  advanceTicks(a.adapter, 5);
  advanceTicks(b.adapter, 300); // different amount of bot motion before the cast
  // Same cast command at different ticks draws from the same RNG stream.
  const va = a.adapter.getView().player;
  a.adapter.send({ type: 'C_CAST', x: va.x + 40, y: va.y });
  const vb = b.adapter.getView().player;
  b.adapter.send({ type: 'C_CAST', x: vb.x + 40, y: vb.y });
  assert.equal(a.adapter.getView().cast.speciesId, b.adapter.getView().cast.speciesId);
  assert.equal(a.adapter.getView().cast.weightHundredths, b.adapter.getView().cast.weightHundredths);
  assert.equal(a.adapter.getView().cast.biteTick - 5, b.adapter.getView().cast.biteTick - 300);
  // Docking helper still works after scripted sailing
  const c = makeAdapter({ seed: 42 });
  join(c.adapter);
  assert.equal(sailToAtoll(c.adapter, 0, 12), true);
  assert.equal(c.adapter.getView().player.docked, true);
  assert.equal(c.adapter.getView().player.stationsVisited[0], true);
});
