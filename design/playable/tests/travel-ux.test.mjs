// Travel UX: click-to-approach-and-cast, ETA pill branches, underway dredge.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DATA, makeAdapter, join } from './sim-helpers.mjs';
import { GameClient } from '../js/client.js';
import { travelPillInfo, wakeStopRadius } from '../js/ui/hud-travel.js';
import { updateHud } from '../js/ui/hud.js';
import { handleSimEvent } from '../js/ui/events.js';
import { createApp } from '../js/ui/app.js';
import { coreActions } from '../js/ui/app-lifecycle.js';

function fakeClient(viewOverrides = {}) {
  const view = { tick: 0, period: 0, player: { x: 0, y: 0, moving: false }, cast: null, ...viewOverrides };
  const sent = [];
  const adapter = { getView: () => view, subscribe: () => () => {}, send: (m) => sent.push(m), advance() {} };
  const c = new GameClient({ adapter, data: DATA, callSign: 'Tester' });
  return { c, view, sent };
}
function armPending(c) {
  c.setApproachCast(200, 0); c.updateCourse();
  c.view.player.x = 60; c.updateCourse();
  return c.pendingAutoCast;
}

test('setApproachCast sails to stop, waits 2 ticks and !moving, fires C_CAST once', () => {
  const { c, view, sent } = fakeClient();
  c.setApproachCast(500, 0);
  assert.equal(c.course.autoCast, true);
  assert.equal(c.course.stop, 148);
  assert.equal(c.pin, null);
  c.updateCourse();
  assert.ok(sent.some((m) => m.type === 'C_MOVE' && m.dx === 1 && m.dy === 0));
  view.player.x = 352; c.updateCourse();
  assert.equal(c.course, null);
  assert.ok(c.pendingAutoCast);
  assert.equal(c.pendingAutoCast.fireTick, 2);
  assert.equal(c.pendingAutoCast.expiresTick, 20);
  assert.ok(sent.some((m) => m.type === 'C_MOVE' && m.dx === 0 && m.dy === 0));
  sent.length = 0;
  view.tick = 1; c.updateCourse();
  assert.equal(sent.filter((m) => m.type === 'C_CAST').length, 0, 'waits for fireTick');
  view.tick = 2; view.player.moving = true; c.updateCourse();
  assert.ok(c.pendingAutoCast, 'waits until stopped');
  view.player.moving = false; c.updateCourse();
  assert.equal(sent.filter((m) => m.type === 'C_CAST').length, 1, 'fires once');
  assert.equal(c.pendingAutoCast, null);
  view.tick = 3; c.updateCourse();
  assert.equal(sent.filter((m) => m.type === 'C_CAST').length, 1, 'never re-fires');
});

test('pendingAutoCast cancels on manual input, cancelCourse, openSheet, fight and expires after 20 ticks', () => {
  const fightEv = { type: 'S_FIGHT_START', seed: 42, isTitan: false, speciesId: 0, params: { h: 0.3, fill: 0.004, drain: 0.002, sc: 1, rs: 1, style: 0, max_ticks: 2400 } };
  for (const cancel of [
    (c) => c.setMove(1, 0), (c) => c.setPin(999, 0), (c) => c.cancelCourse(),
    (c) => c.onEvent(fightEv), (c) => c.onEvent({ type: 'S_CAST_OK' }),
  ]) {
    const { c } = fakeClient();
    armPending(c);
    assert.ok(c.pendingAutoCast);
    cancel(c);
    assert.equal(c.pendingAutoCast, null);
  }
  const prevDoc = globalThis.document;
  globalThis.document = { activeElement: null };
  try {
    const { c, view } = fakeClient({ tidebook: { slip: null } });
    armPending(c);
    const app = createApp({ root: null, data: DATA });
    Object.assign(app, { screen: 'world', client: c, view, overlayRoot: { inert: false }, input: null, invalidate() {} });
    app.openSheet('settings');
    assert.equal(c.pendingAutoCast, null);
    assert.equal(c.course, null);
  } finally { globalThis.document = prevDoc; }
  const { c, view, sent } = fakeClient();
  armPending(c);
  view.player.moving = true;
  for (let t = 1; t <= 20; t++) { view.tick = t; c.updateCourse(); }
  assert.ok(c.pendingAutoCast, 'still armed at tick 20');
  view.tick = 21; c.updateCourse();
  assert.equal(c.pendingAutoCast, null, 'expired after 20 ticks');
  assert.equal(sent.filter((m) => m.type === 'C_CAST').length, 0);
});

test('travelPillInfo covers active course, dock, reachable Wake and too-far likely atoll', () => {
  const atolls = DATA.atolls;
  const app = {
    data: DATA,
    client: { course: null },
    view: {
      player: { x: 0, y: 0, holdCount: 0, holdCap: 6, taggedThisPeriod: false },
      hotspot: { x: 5000, y: 5000, atollName: 'Emerald Reef', wakeCastRadius: 280 },
      tidebook: { candidates: [{ atoll: 2, p: 0.4 }, { atoll: 5, p: 0.9 }] },
      periodTick: 100, wakeCloseTick: 1140, phase: 'open',
    },
  };
  app.client.course = { x: 1000, y: 0, stop: 148, label: 'casting spot' };
  let info = travelPillInfo(app);
  assert.equal(info.act, 'cancel-course');
  assert.equal(info.cls, 'is-active');
  assert.equal(info.text, 'Sailing · casting spot · 9s');
  app.client.course = null;
  app.view.player.x = atolls[1].cx + 300; app.view.player.y = atolls[1].cy; app.view.player.holdCount = 6;
  info = travelPillInfo(app);
  assert.equal(info.act, 'sail-dock');
  assert.equal(info.cls, 'is-dock');
  assert.match(info.text, new RegExp(`${atolls[1].name} · 3s`));
  app.view.player.holdCount = 1; app.view.periodTick = 1140;
  assert.equal(travelPillInfo(app).act, 'sail-dock', 'diving with fish routes to dock');
  app.view.player.holdCount = 0; app.view.periodTick = 100;
  app.view.player.x = 3000; app.view.player.y = 5000;
  info = travelPillInfo(app);
  assert.equal(info.act, 'sail-wake');
  assert.equal(info.cls, 'is-wake');
  assert.equal(info.text, 'Sail to Wake · 16s');
  app.view.periodTick = 1000;
  info = travelPillInfo(app);
  assert.equal(info.act, 'sail-likely');
  assert.equal(info.cls, 'is-far');
  assert.equal(info.dest, 5);
  assert.equal(info.text, `Too far (16s) · Next: ${atolls[5].name}`);
});

test('travelPillInfo hides when Wake is too far and Tidebook candidates are empty', () => {
  const app = {
    data: DATA, client: { course: null },
    view: {
      player: { x: 3000, y: 5000, holdCount: 0, holdCap: 6, taggedThisPeriod: false },
      hotspot: { x: 5000, y: 5000, atollName: 'Emerald Reef', wakeCastRadius: 280 },
      tidebook: { candidates: [] }, periodTick: 1000, wakeCloseTick: 1140, phase: 'open',
    },
  };
  assert.deepEqual(travelPillInfo(app), { show: false });
});

test('sail-wake stop radius and ETA match the travel pill prediction', () => {
  const app = {
    data: DATA, toast() {},
    client: { course: null, setCoursePoint(x, y, opts) { this.course = { x, y, atollIndex: null, ...opts }; } },
    view: {
      player: { x: 3000, y: 5000, holdCount: 0, holdCap: 6, taggedThisPeriod: false },
      hotspot: { x: 5000, y: 5000, atollName: 'Emerald Reef', wakeCastRadius: 280 },
      tidebook: { candidates: [] }, periodTick: 100, wakeCloseTick: 1140, phase: 'open',
    },
  };
  const before = travelPillInfo(app);
  assert.equal(before.act, 'sail-wake');
  assert.equal(before.text, 'Sail to Wake · 16s');
  assert.equal(wakeStopRadius(app), 420);
  coreActions()['sail-wake'](app);
  assert.equal(app.client.course.stop, 420);
  const after = travelPillInfo(app);
  assert.equal(after.act, 'cancel-course');
  assert.equal(after.text, 'Sailing · the Wake · 16s');
});

test('tapWater beyond castRange or while moving sets approach-cast course instead of pin', () => {
  const calls = { approach: [], pin: [], cast: [], invalid: [] };
  const app = createApp({ root: null, data: DATA });
  Object.assign(app, {
    screen: 'world', sheet: null, dialog: null, invalidate: (r) => calls.invalid.push(r),
    view: { player: { x: 0, y: 0, moving: false }, cast: null },
    client: {
      fight: null,
      setApproachCast: (x, y) => calls.approach.push([x, y]),
      setPin: (x, y) => calls.pin.push([x, y]),
      castAt: (x, y) => calls.cast.push([x, y]),
    },
  });
  app.tapWater(300, 0);
  assert.deepEqual(calls.approach, [[300, 0]]);
  assert.deepEqual(calls.pin, []);
  assert.deepEqual(calls.invalid, ['course']);
  app.tapWater(50, 0);
  assert.deepEqual(calls.cast, [[50, 0]]);
  app.view.player.moving = true;
  app.tapWater(50, 0);
  assert.deepEqual(calls.approach, [[300, 0], [50, 0]]);
  const pinC = fakeClient().c;
  pinC.setPin(-100, 20000);
  assert.deepEqual(pinC.pin, { x: 0, y: DATA.gameplay.world.size });
});

test('out-of-map taps clamp to world bounds, reach stop and auto-cast in-bounds water', () => {
  for (const wx of [-2000, -100]) {
    const { adapter } = makeAdapter({ seed: 45 });
    const client = new GameClient({ adapter, data: DATA, callSign: 'Tester' });
    client.join();
    adapter.devSetPosition(300, 500);
    client.refresh();
    const rejects = [];
    client.subscribe((ev) => { if (ev.type === 'S_REJECT') rejects.push(ev); });
    const app = createApp({ root: null, data: DATA });
    Object.assign(app, { screen: 'world', sheet: null, dialog: null, client, view: client.view, invalidate() {} });
    app.tapWater(wx, 500);
    assert.equal(client.course.x, 0);
    assert.equal(client.course.castX, 0);
    assert.ok(client.course.x >= 0 && client.course.x <= DATA.gameplay.world.size);
    let ticks = 0;
    while (ticks < 120 && !client.view.cast) { client.advanceTicks(1); ticks++; }
    assert.ok(ticks < 120, `tap ${wx} stopped and cast`);
    assert.equal(client.view.cast?.kind, 'fish');
    assert.ok(client.view.cast.x >= 0 && client.view.cast.x <= DATA.gameplay.world.size);
    assert.deepEqual(rejects, []);
  }
});

test('underway dredge class toggles on movement and S_USE_RESULT adds splash and honest toast', () => {
  const prevDoc = globalThis.document;
  globalThis.document = { getElementById: () => null };
  try {
    const { adapter } = makeAdapter({ seed: 42 }); join(adapter);
    const base = adapter.getView();
    const cls = {}, span = { textContent: '' };
    const dredge = { disabled: false, classList: { toggle(k, on) { cls[k] = !!on; } }, querySelector: (s) => s === 'span' ? span : null, setAttribute() {} };
    let fv = null;
    const app = { data: DATA, layout: 'phone', screen: 'world', view: base, client: { getFightView: () => fv }, root: { dataset: {} }, hudEls: { dredge }, prefs: {}, ui: {}, hint: null, sfx() {}, haptic() {}, invalidate() {} };
    const moving = { ...base, tick: 100, dredgeReadyTick: 0, cast: null, player: { ...base.player, moving: true } };
    app.view = moving; updateHud(app);
    assert.equal(cls['is-underway'], true);
    app.view = { ...moving, player: { ...moving.player, moving: false } }; updateHud(app);
    assert.equal(cls['is-underway'], false);
    app.view = { ...moving, dredgeReadyTick: 200 }; updateHud(app);
    assert.equal(cls['is-underway'], false, 'cooldown clears underway');
    fv = { phaseIndex: 0, paused: false, heroName: 'Fish', tagReady: false, styleLabel: 'Steady', styleHint: '', localDone: null, crossTurn: false, progress: 0, inside: true, phaseCount: 1, isTitan: false, toggleReel: false, pressed: false, bar: 0, h: 0.2, fish: 0.5, vel: 0, leapTelegraph: false };
    app.view = moving; updateHud(app);
    assert.equal(cls['is-underway'], false, 'fight clears underway');
  } finally { globalThis.document = prevDoc; }
  const fx = [], toasts = [];
  const app = { data: DATA, view: { player: { x: 12, y: 34 } }, addFx: (...a) => fx.push(a), toast: (t) => toasts.push(t), sfx() {}, invalidate() {} };
  for (const serverUrl of ['', 'ws://127.0.0.1:8090/ws']) {
    app.serverUrl = serverUrl;
    for (const reward of [1, 25, 100]) {
      handleSimEvent(app, { type: 'S_USE_RESULT', outcomeIndex: 0, reward });
      assert.equal(toasts.at(-1), `Dredge find: Brass Button · Tide Marks +${reward}`);
      assert.doesNotMatch(toasts.at(-1), /\+\$/);
    }
  }
  assert.equal(fx.length, 6);
  assert.deepEqual(fx[0], ['splash', 12, 34, 0.85]);
});
