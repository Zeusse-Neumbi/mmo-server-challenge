// Quartermaster (launches), supply crates (pricing, first-box guarantee,
// pity, caps, pending pick), Dredge (core USE), chat and deterministic feed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DATA, makeAdapter, join, advanceTicks, lastOf, allOf, clearEvents } from './sim-helpers.mjs';
import { makeRules } from '../js/engine/rules.js';

const RULES = makeRules(DATA);
const CRATES = DATA.crates.crates;

function docked(adapter, atoll = 0) {
  const a = adapter.context.atolls.find((x) => x.index === atoll);
  adapter.devSetPosition(a.cx, a.cy);
}

test('launches: docked, strictly next tier, price in cents, hold cap, zone unlock', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  const send = (msg) => { clearEvents(events); adapter.send(msg); return lastOf(events, 'S_REJECT'); };
  // not docked at spawn
  assert.equal(send({ type: 'C_BUY_LAUNCH', level: 1 }).reason, 'NOT_AT_TOWN');
  docked(adapter);
  assert.equal(send({ type: 'C_BUY_LAUNCH', level: 5 }).reason, 'BAD_INPUT');
  assert.equal(send({ type: 'C_BUY_LAUNCH', level: '1' }).reason, 'BAD_INPUT');
  assert.equal(send({ type: 'C_BUY_LAUNCH', level: 0 }).reason, 'ALREADY_OWNED');
  assert.equal(send({ type: 'C_BUY_LAUNCH', level: 2 }).reason, 'NEED_BOAT');
  assert.equal(send({ type: 'C_BUY_LAUNCH', level: 1 }).reason, 'NO_MONEY');

  adapter.devGrantCash(10000);
  clearEvents(events);
  adapter.send({ type: 'C_BUY_LAUNCH', level: 1 });
  let ev = lastOf(events, 'S_BOUGHT');
  assert.deepEqual(ev, {
    type: 'S_BOUGHT', kind: 'launch', level: 1, name: 'Bay Survey Launch', priceCents: 10000,
    cashCents: 0, holdCap: 15, launchLevel: 1,
  });
  let v = adapter.getView();
  assert.equal(v.player.launchLevel, 1);
  assert.equal(v.player.holdCap, 15);
  assert.deepEqual(v.player.launches, [true, true, false]);
  assert.equal(v.player.cashCents, 0);
  assert.equal(send({ type: 'C_BUY_LAUNCH', level: 1 }).reason, 'ALREADY_OWNED');
  assert.equal(send({ type: 'C_BUY_LAUNCH', level: 2 }).reason, 'NO_MONEY');

  // launch 1 opens zone 1; zone 2 casts clamp to the owned launch's zoneMax
  adapter.devSetPosition(500 + 600, 500);
  clearEvents(events);
  adapter.send({ type: 'C_CAST', x: 500 + 630, y: 500 });
  assert.equal(lastOf(events, 'S_CAST_OK').zone, 1);
  adapter.send({ type: 'C_REEL_IN' });
  adapter.devSetPosition(500 + 1200, 500);
  clearEvents(events);
  adapter.send({ type: 'C_CAST', x: 500 + 1230, y: 500 });
  assert.equal(lastOf(events, 'S_CAST_OK').zone, 1);
  adapter.send({ type: 'C_REEL_IN' });

  // buy tier 2
  docked(adapter);
  adapter.devGrantCash(75000);
  clearEvents(events);
  adapter.send({ type: 'C_BUY_LAUNCH', level: 2 });
  ev = lastOf(events, 'S_BOUGHT');
  assert.equal(ev.name, 'Offshore Cruiser');
  assert.equal(ev.priceCents, 75000);
  assert.equal(ev.holdCap, 30);
  assert.equal(ev.launchLevel, 2);
  assert.equal(ev.cashCents, 0);
  v = adapter.getView();
  assert.equal(v.player.holdCap, 30);
  assert.deepEqual(v.player.launches, [true, true, true]);
  assert.equal(send({ type: 'C_BUY_LAUNCH', level: 3 }).reason, 'BAD_INPUT');
  adapter.devSetPosition(500 + 1200, 500);
  clearEvents(events);
  adapter.send({ type: 'C_CAST', x: 500 + 1230, y: 500 });
  assert.equal(lastOf(events, 'S_CAST_OK').zone, 2);
  assert.equal(adapter.getView().cast.zone, 2);
});

test('crate open/pick: gating, price, reveal cards, kept boost applies to stats + eff', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  const rej = () => lastOf(events, 'S_REJECT');
  const send = (msg) => { clearEvents(events); adapter.send(msg); return lastOf(events, 'S_REJECT'); };
  // not docked -> NOT_AT_TOWN
  assert.equal(send({ type: 'C_OPEN_CRATE', tier: 0 }).reason, 'NOT_AT_TOWN');
  docked(adapter);
  assert.equal(send({ type: 'C_OPEN_CRATE', tier: 7 }).reason, 'BAD_INPUT');
  assert.equal(send({ type: 'C_OPEN_CRATE', tier: 1 }).reason, 'NEED_BOAT');
  assert.equal(send({ type: 'C_OPEN_CRATE', tier: 2 }).reason, 'NEED_BOAT');
  assert.equal(send({ type: 'C_OPEN_CRATE', tier: 0 }).reason, 'NO_MONEY');
  adapter.devGrantCash(2000);
  let v = adapter.getView();
  assert.equal(v.crates.offers[0].canStart, true);
  assert.equal(v.crates.offers[1].canStart, false);
  assert.equal(v.crates.offers[0].priceCents, 1000);

  clearEvents(events);
  adapter.send({ type: 'C_OPEN_CRATE', tier: 0 });
  const rev = lastOf(events, 'S_CRATE_REVEAL');
  assert.equal(rev.tier, 0);
  assert.equal(rev.priceCents, 1000);
  assert.equal(rev.cards.length, 3);
  assert.deepEqual(rev.cards.map((c) => c.index), [0, 1, 2]);
  assert.equal(new Set(rev.cards.map((c) => c.stat)).size, 3, 'three different stats');
  const best = Math.max(...rev.cards.map((c) => c.rarity));
  assert.ok(best >= 1, 'first crate of a tier guarantees at least a Rare');
  assert.ok(best <= 3);
  for (const card of rev.cards) {
    assert.ok(Number.isInteger(card.stat) && card.stat >= 0 && card.stat <= 5);
    const def = DATA.crates.stats[card.stat];
    assert.equal(card.statKey, def.key);
    assert.equal(card.statName, def.name);
    const rar = DATA.species.rarities[card.rarity];
    assert.ok(card.boost >= rar.boostLo - 1e-9 && card.boost <= rar.boostHi + 1e-9);
    assert.ok(Math.abs(card.boost * 1000 - Math.round(card.boost * 1000)) < 1e-6, 'rounded to 3 decimals');
  }
  v = adapter.getView();
  assert.equal(v.player.cashCents, 1000);
  assert.deepEqual(v.crates.boxesBought, [1, 0, 0]);
  assert.equal(v.crates.sinceEpic[0], best >= 2 ? 0 : 1);
  assert.equal(v.crates.sinceLegendary[0], best >= 3 ? 0 : 1);
  assert.deepEqual(v.crates.pendingPick.cards, rev.cards);
  assert.equal(v.crates.offers[0].priceCents, 1185);
  assert.equal(v.crates.offers[0].bought, 1);
  assert.equal(v.crates.offers[0].canStart, false, 'pending pick blocks the next purchase');

  // second open while a pick is pending is rejected
  assert.equal(send({ type: 'C_OPEN_CRATE', tier: 0 }).reason, 'PENDING_BOX');
  for (const bad of [3, -1, 1.5, '0', undefined]) {
    assert.equal(send({ type: 'C_PICK_CRATE', index: bad }).reason, 'BAD_INPUT');
  }
  assert.ok(adapter.getView().crates.pendingPick);
  // keep card 1
  const card = rev.cards[1];
  clearEvents(events);
  adapter.send({ type: 'C_PICK_CRATE', index: 1 });
  const kept = lastOf(events, 'S_CRATE_KEPT');
  assert.equal(kept.tier, 0);
  assert.equal(kept.index, 1);
  assert.equal(kept.stat, card.stat);
  assert.equal(kept.statName, card.statName);
  assert.equal(kept.boost, card.boost);
  v = adapter.getView();
  assert.equal(v.crates.pendingPick, null);
  const stats = [0, 0, 0, 0, 0, 0];
  stats[card.stat] = card.boost;
  assert.deepEqual(v.player.stats, stats);
  assert.deepEqual(v.player.eff, RULES.statEffs(stats));
  assert.deepEqual(kept.eff, RULES.statEffs(stats));
  assert.equal(send({ type: 'C_PICK_CRATE', index: 0 }).reason, 'BAD_STATE');

  // next crate costs 1185 cents; we only have 1000 left
  assert.equal(send({ type: 'C_OPEN_CRATE', tier: 0 }).reason, 'NO_MONEY');
  adapter.devGrantCash(100000);
  clearEvents(events);
  adapter.send({ type: 'C_OPEN_CRATE', tier: 0 });
  const rev2 = lastOf(events, 'S_CRATE_REVEAL');
  assert.equal(rev2.priceCents, 1185);
  assert.equal(adapter.getView().player.cashCents, 100000 + 1000 - 1185);
  const before = adapter.getView().player.stats.slice();
  clearEvents(events);
  adapter.send({ type: 'C_PICK_CRATE', index: 0 });
  const kept2 = lastOf(events, 'S_CRATE_KEPT');
  const after = adapter.getView().player.stats;
  assert.equal(after[rev2.cards[0].stat], before[rev2.cards[0].stat] + rev2.cards[0].boost);
  assert.ok(Math.abs(kept2.eff[rev2.cards[0].stat] - RULES.statEff(rev2.cards[0].stat, after[rev2.cards[0].stat])) < 1e-12);
});

test('crates pause for new purchases in the closing window (t >= 45 s); an open pick survives the Turn', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  docked(adapter);
  adapter.devGrantCash(1000000);
  advanceTicks(adapter, 899);
  clearEvents(events);
  adapter.send({ type: 'C_OPEN_CRATE', tier: 0 });
  const rev = lastOf(events, 'S_CRATE_REVEAL');
  assert.ok(rev, 'can open just before the closing window');
  // closing window begins at tick 900 (t = 45 s)
  advanceTicks(adapter, 1);
  assert.equal(adapter.getView().periodTick, 900);
  assert.equal(adapter.getView().crates.closing, true);
  assert.equal(adapter.getView().crates.offers[0].canStart, false);
  clearEvents(events);
  adapter.send({ type: 'C_OPEN_CRATE', tier: 0 });
  assert.equal(lastOf(events, 'S_REJECT').reason, 'LOCKED');
  // advance through the Hush and the Turn; the pending pick is still there
  advanceTicks(adapter, 1200 - 900 + 1);
  assert.equal(adapter.getView().period, 1);
  assert.ok(adapter.getView().crates.pendingPick, 'pending pick survives the Turn');
  assert.equal(adapter.getView().crates.closing, false);
  clearEvents(events);
  adapter.send({ type: 'C_PICK_CRATE', index: 2 });
  const kept = lastOf(events, 'S_CRATE_KEPT');
  assert.ok(kept);
  assert.equal(kept.index, 2);
  assert.equal(adapter.getView().crates.pendingPick, null);
  // new purchases are open again in the new tide
  clearEvents(events);
  adapter.send({ type: 'C_OPEN_CRATE', tier: 0 });
  assert.ok(lastOf(events, 'S_CRATE_REVEAL'));
});

test('Tackle Tin: 20-crate cap, first-crate Rare+, sinceEpic counter and 10th-crate Epic guarantee', () => {
  const { adapter, events } = makeAdapter({ seed: 8 });
  join(adapter);
  docked(adapter);
  adapter.devGrantCash(1000000);
  // First crate of the tier always has at least a Rare (every common roll is promoted).
  for (const seed of [1, 2, 3, 4, 5, 42, 99]) {
    const env = makeAdapter({ seed });
    join(env.adapter);
    docked(env.adapter);
    env.adapter.devGrantCash(5000);
    env.adapter.send({ type: 'C_OPEN_CRATE', tier: 0 });
    const first = lastOf(env.events, 'S_CRATE_REVEAL');
    assert.ok(Math.max(...first.cards.map((c) => c.rarity)) >= 1, `seed ${seed} first crate has Rare+`);
  }
  let pityTriggeredAt = -1;
  for (let n = 0; n < 20; n++) {
    const before = adapter.getView();
    const prevEpic = before.crates.sinceEpic[0];
    clearEvents(events);
    adapter.send({ type: 'C_OPEN_CRATE', tier: 0 });
    const rev = lastOf(events, 'S_CRATE_REVEAL');
    assert.ok(rev, `reveal ${n}`);
    const best = Math.max(...rev.cards.map((c) => c.rarity));
    if (prevEpic + 1 >= CRATES[0].epicPity) {
      assert.ok(best >= 2, `crate ${n} is the 10th since an Epic: must contain Epic+ (got ${best})`);
      if (pityTriggeredAt < 0) pityTriggeredAt = n;
    }
    const nextEpic = best >= 2 ? 0 : prevEpic + 1;
    adapter.send({ type: 'C_PICK_CRATE', index: 0 });
    const v = adapter.getView();
    assert.equal(v.crates.sinceEpic[0], nextEpic);
    assert.equal(v.crates.sinceLegendary[0], n + 1, 'Tackle Tin cannot roll a Legendary, the counter just climbs');
    assert.equal(v.crates.boxesBought[0], n + 1);
  }
  const v = adapter.getView();
  assert.equal(v.crates.offers[0].soldOut, true);
  assert.equal(v.crates.offers[0].maxBought, 20);
  assert.equal(v.crates.offers[0].canStart, false);
  clearEvents(events);
  adapter.send({ type: 'C_OPEN_CRATE', tier: 0 });
  assert.equal(lastOf(events, 'S_REJECT').reason, 'SOLD_OUT');
  // Seed 8 runs nine crates without an Epic, so the 10th was the hard-pity crate.
  assert.equal(pityTriggeredAt, 9);
});

test('hard pity: 10th crate since an Epic guarantees Epic+; 25th since a Legendary guarantees Legendary', () => {
  // Epic guarantee: sinceEpic[0] = 9 -> next Tackle Tin contains Epic or Legendary.
  for (const seed of [1, 2, 3, 42, 77]) {
    const { adapter, events } = makeAdapter({ seed });
    join(adapter);
    docked(adapter);
    adapter.devGrantCash(5000);
    adapter.devState().crates.sinceEpic[0] = 9;
    clearEvents(events);
    adapter.send({ type: 'C_OPEN_CRATE', tier: 0 });
    const rev = lastOf(events, 'S_CRATE_REVEAL');
    assert.ok(Math.max(...rev.cards.map((c) => c.rarity)) >= 2, `seed ${seed}: guaranteed Epic+ on the 10th crate`);
    assert.equal(adapter.getView().crates.sinceEpic[0], 0, 'Epic+ resets the counter');
  }
  // Legendary guarantee: sinceLegendary[2] = 24 -> next Deep-Sea Case has a Legendary.
  for (const seed of [1, 2, 3, 42, 77]) {
    const { adapter, events } = makeAdapter({ seed });
    join(adapter);
    docked(adapter);
    adapter.devGrantCash(100000);
    adapter.devState().player.launchLevel = 2;
    adapter.devState().crates.sinceLegendary[2] = 24;
    clearEvents(events);
    adapter.send({ type: 'C_OPEN_CRATE', tier: 2 });
    const rev = lastOf(events, 'S_CRATE_REVEAL');
    assert.ok(rev.cards.some((c) => c.rarity === 3), `seed ${seed}: guaranteed Legendary on the 25th crate`);
    assert.equal(adapter.getView().crates.sinceLegendary[2], 0);
    // keep one: the card applies even for a Legendary
    const card = rev.cards.find((c) => c.rarity === 3);
    clearEvents(events);
    adapter.send({ type: 'C_PICK_CRATE', index: card.index });
    const kept = lastOf(events, 'S_CRATE_KEPT');
    assert.equal(kept.rarity, 3);
    assert.equal(adapter.getView().player.stats[card.stat], card.boost);
  }
});

test('Deep-Sea Case: uncapped purchases, price curve, sinceLegendary counter, three distinct stats', () => {
  const { adapter, events } = makeAdapter({ seed: 7 });
  join(adapter);
  docked(adapter);
  adapter.devGrantCash(200000000);
  adapter.devState().player.launchLevel = 2;
  const crate = CRATES[2];
  let noLegStreak = 0;
  let spent = 0;
  for (let n = 0; n < 12; n++) {
    const price = RULES.boxPriceCents(crate, n);
    const vBefore = adapter.getView();
    assert.equal(vBefore.crates.offers[2].priceCents, price);
    assert.equal(vBefore.crates.sinceLegendary[2], noLegStreak);
    clearEvents(events);
    adapter.send({ type: 'C_OPEN_CRATE', tier: 2 });
    const rev = lastOf(events, 'S_CRATE_REVEAL');
    assert.ok(rev, `reveal ${n}`);
    assert.equal(rev.priceCents, price);
    spent += price;
    const rarities = rev.cards.map((c) => c.rarity);
    const best = Math.max(...rarities);
    const prevEpic = vBefore.crates.sinceEpic[2];
    if (n === 0) assert.ok(best >= 1, 'first crate of the tier guarantees a Rare+');
    if (prevEpic + 1 >= crate.epicPity) assert.ok(best >= 2, 'Epic guarantee applies to Deep-Sea too');
    assert.equal(new Set(rev.cards.map((c) => c.stat)).size, 3);
    noLegStreak = best >= 3 ? 0 : noLegStreak + 1;
    adapter.send({ type: 'C_PICK_CRATE', index: n % 3 });
    const v = adapter.getView();
    assert.equal(v.crates.sinceLegendary[2], noLegStreak);
    assert.equal(v.crates.sinceEpic[2], best >= 2 ? 0 : prevEpic + 1);
    assert.equal(v.player.cashCents, 200000000 - spent);
  }
  const v = adapter.getView();
  assert.equal(v.crates.boxesBought[2], 12);
  assert.equal(v.crates.offers[2].maxBought, null);
  assert.equal(v.crates.offers[2].soldOut, false);
  assert.equal(v.crates.offers[2].canStart, true);
});

test('Dredge (core USE): reply 2 ticks later, 20-tick cooldown, weighted reward table, blocked while fishing', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  let v = adapter.getView();
  assert.equal(v.canDredge, true);
  clearEvents(events);
  adapter.send({ type: 'C_USE' });
  assert.equal(events.length, 0, 'no immediate reply');
  v = adapter.getView();
  assert.equal(v.useBusy, true);
  assert.equal(v.canDredge, false);
  assert.equal(v.dredgeReadyTick, 20);
  advanceTicks(adapter, 1);
  assert.equal(lastOf(events, 'S_USE_RESULT'), null);
  advanceTicks(adapter, 1);
  const r1 = lastOf(events, 'S_USE_RESULT');
  assert.ok(r1, 'reply after exactly 2 ticks');
  assert.equal(adapter.getView().tick, 2);
  const names = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'];
  const rewards = [1, 5, 25, 100, 1000, 10000];
  assert.ok(r1.outcomeIndex >= 0 && r1.outcomeIndex <= 5);
  assert.equal(r1.name, names[r1.outcomeIndex]);
  assert.equal(r1.reward, rewards[r1.outcomeIndex]);
  assert.equal(r1.tideMarks, r1.reward);
  v = adapter.getView();
  assert.equal(v.player.tideMarks, r1.reward);
  assert.equal(v.player.cashCents, 0, 'Tide Marks never mix with cash');
  assert.equal(v.useBusy, false);
  assert.equal(v.canDredge, false, 'still cooling down until tick 20');

  // during cooldown: RATE
  clearEvents(events);
  adapter.send({ type: 'C_USE' });
  assert.equal(lastOf(events, 'S_REJECT').reason, 'RATE');
  assert.equal(lastOf(events, 'S_REJECT').op, 'C_USE');
  // blocked while a line is out
  advanceTicks(adapter, 18); // tick 20
  assert.equal(adapter.getView().canDredge, true);
  const tx = adapter.getView().player.x + 40, ty = adapter.getView().player.y;
  adapter.send({ type: 'C_CAST', x: tx, y: ty });
  clearEvents(events);
  adapter.send({ type: 'C_USE' });
  assert.equal(lastOf(events, 'S_REJECT').reason, 'BAD_STATE');
  adapter.send({ type: 'C_REEL_IN' });

  // deterministic weighted rolls over many idle cycles: rewards add up, table respected
  let total = adapter.getView().player.tideMarks;
  const seen = new Set();
  for (let i = 0; i < 40; i++) {
    while (!adapter.getView().canDredge) advanceTicks(adapter, 1);
    clearEvents(events);
    adapter.send({ type: 'C_USE' });
    advanceTicks(adapter, 2);
    const r = lastOf(events, 'S_USE_RESULT');
    assert.ok(r, `use ${i}`);
    assert.equal(r.name, names[r.outcomeIndex]);
    assert.equal(r.reward, rewards[r.outcomeIndex]);
    total += r.reward;
    seen.add(r.outcomeIndex);
    const vv = adapter.getView();
    assert.equal(vv.player.tideMarks, total);
    assert.equal(vv.dredgeReadyTick, r.tick + 18, '20-tick cooldown measured from the request tick');
  }
  assert.ok(seen.has(0) && (seen.has(1) || seen.has(2)), 'common outcomes appear in 40 rolls');
});

test('chat: trims, 120 UTF-8 bytes max, no control characters, 2 s cooldown, own voice only', () => {
  const { adapter, events } = makeAdapter({ seed: 42, callSign: 'Ada' });
  join(adapter, 'Ada');
  const rej = () => lastOf(events, 'S_REJECT');
  const send = (text) => { clearEvents(events); adapter.send({ type: 'C_CHAT', text }); return lastOf(events, 'S_CHAT'); };
  let ev = send('  hello tide  ');
  assert.deepEqual(ev, { type: 'S_CHAT', from: 'own', voice: 'Ada', text: 'hello tide', tick: 0 });
  assert.equal(adapter.getView().chatReadyTick, 40);
  assert.equal(adapter.getView().lastChat.text, 'hello tide');
  // cooldown 2000 ms = 40 ticks
  assert.equal(send('again'), null);
  assert.equal(rej().reason, 'RATE');
  advanceTicks(adapter, 39);
  assert.equal(send('again'), null);
  assert.equal(rej().reason, 'RATE');
  advanceTicks(adapter, 1); // tick 40
  assert.equal(send('again').text, 'again');
  // validation (after each accepted message advance past the cooldown)
  advanceTicks(adapter, 40);
  for (const bad of ['', '   ', 'a\u0000b', 'line\nbreak', 'tab\tinside', 'x'.repeat(121), 'é'.repeat(61), '😀'.repeat(31), 42, null]) {
    clearEvents(events);
    adapter.send({ type: 'C_CHAT', text: bad });
    assert.equal(rej().op, 'C_CHAT');
    assert.equal(rej().reason, 'BAD_INPUT', `text ${JSON.stringify(bad)}`);
  }
  // exactly 120 bytes is accepted: 120 ASCII and 60 two-byte chars
  assert.equal(send('x'.repeat(120)).text, 'x'.repeat(120));
  advanceTicks(adapter, 40);
  assert.equal(send('é'.repeat(60)).text, 'é'.repeat(60));
  advanceTicks(adapter, 40);
  assert.equal(send('  \tok  ').text, 'ok', 'outer whitespace/control is trimmed before validation');
  advanceTicks(adapter, 40);
  assert.equal(send('😀'.repeat(30)).text, '😀'.repeat(30)); // 120 bytes
});

test('radio feed: deterministic template lines at each threshold, one rotation line per tide, no leaks', () => {
  const { adapter, events } = makeAdapter({ seed: 42 });
  join(adapter);
  advanceTicks(adapter, 4800);
  const feeds = allOf(events, 'S_FEED');
  const byId = (id) => feeds.filter((f) => f.id === id);
  // Tick 0 (join): TIDE_TURN for tide 0.
  assert.equal(feeds[0].id, 'TIDE_TURN');
  assert.equal(feeds[0].tick, 0);
  assert.equal(feeds[0].text, 'The tide turns to Siren Atoll. The Commodore is surfacing at the Wake.');
  // Threshold ticks in tide 0
  const tick0 = (id) => byId(id).filter((f) => f.tick < 1200).map((f) => f.tick);
  assert.deepEqual(tick0('WAKE_CAST'), [40]);
  assert.deepEqual(tick0('LAST_CALL'), [900]);
  assert.deepEqual(tick0('TIDEBOOK_LAST'), [900]);
  assert.deepEqual(tick0('HUSH'), [1000]);
  assert.deepEqual(tick0('TIDEBOOK_CLOSED'), [1000]);
  assert.deepEqual(tick0('STAND_BY'), [1140]);
  const hush = byId('HUSH').find((f) => f.tick === 1000);
  assert.equal(hush.text, 'The Hush. 10 seconds to the turn. Hold your line.');
  assert.equal(hush.kind, 'bureau');
  assert.equal(hush.voice, 'Tide Bulletin');
  const closed = byId('TIDEBOOK_CLOSED').find((f) => f.tick === 1000);
  assert.equal(closed.text, 'Books closed. The tide turns in 10 seconds.');
  assert.equal(closed.kind, 'pool');
  assert.equal(closed.voice, "Keepers' Pool");
  assert.equal(byId('STAND_BY')[0].text, 'Stand by. The tide turns in three seconds.');
  assert.equal(byId('LAST_CALL')[0].text, 'Last call. The Hush begins in five seconds.');
  // 8 lines per tide: TIDE_TURN, WAKE_CAST, rotation, LAST_CALL, TIDEBOOK_LAST, HUSH, TIDEBOOK_CLOSED, STAND_BY
  const tide0 = feeds.filter((f) => f.tick < 1200);
  assert.equal(tide0.length, 8);
  const tide1 = feeds.filter((f) => f.tick >= 1200 && f.tick < 2400);
  assert.equal(tide1.length, 8);
  assert.equal(tide1[0].id, 'TIDE_TURN');
  assert.equal(tide1[0].tick, 1200);
  // TIDE_TURN names the new tide's atoll + titan
  const turn1 = byId('TIDE_TURN').find((f) => f.tick === 1200);
  const turnEv = allOf(events, 'S_TURN').find((e) => e.period === 1);
  assert.equal(turnEv.period, 1);
  assert.equal(turn1.text, `The tide turns to ${DATA.atolls[turnEv.atollIndex].name}. Old Perigee is surfacing at the Wake.`);
  // rotation lines: one per tide, MARKET -> WEATHER -> OVERHEARD -> INTERVAL_CLUB
  const rotations = [['MARKET', 40, 'trade'], ['WEATHER', 1240, 'weather'], ['OVERHEARD', 2440, 'overheard'], ['INTERVAL_CLUB', 3640, 'show']];
  for (const [id, tick, kind] of rotations) {
    const rows = byId(id);
    assert.equal(rows.length, 1, `rotation ${id} once`);
    assert.equal(rows[0].tick, tick);
    assert.equal(rows[0].kind, kind);
  }
  // no TIDEBOOK_SETTLED without a held slip
  assert.equal(byId('TIDEBOOK_SETTLED').length, 0);
  // every line is well-formed, short and fully substituted
  const allowedKinds = new Set(['bureau', 'pool', 'weather', 'overheard', 'show', 'trade']);
  for (const f of feeds) {
    assert.ok(allowedKinds.has(f.kind), `kind ${f.kind}`);
    assert.ok(typeof f.voice === 'string' && f.voice.length > 0);
    assert.ok(typeof f.text === 'string' && f.text.length > 0 && f.text.length <= 90, `length ${f.text.length}: ${f.text}`);
    assert.ok(!/[{}]/.test(f.text), `unsubstituted placeholder: ${f.text}`);
    assert.equal(typeof f.tick, 'number');
  }
  // joins mid-period still get one TURN line and only subsequent thresholds
  const mid = makeAdapter({ seed: 42 });
  advanceTicks(mid.adapter, 500);
  join(mid.adapter);
  clearEvents(mid.events);
  advanceTicks(mid.adapter, 700); // to tick 1200
  const ids = mid.events.filter((e) => e.type === 'S_FEED').map((e) => `${e.id}@${e.tick}`);
  assert.deepEqual(ids, ['LAST_CALL@900', 'TIDEBOOK_LAST@900', 'HUSH@1000', 'TIDEBOOK_CLOSED@1000', 'STAND_BY@1140', 'TIDE_TURN@1200']);
});
