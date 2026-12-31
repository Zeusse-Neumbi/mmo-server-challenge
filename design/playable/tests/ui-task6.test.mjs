// G1-6 regressions: movement recovery, live feed/sheet patching, fight/stamp/
// radio state, touch gestures, chart pan/zoom, boot retry and decoupled audio.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DATA, makeAdapter, join, advanceTicks } from './sim-helpers.mjs';
import { GameClient } from '../js/client.js';
import { handleSimEvent, syncTideCues } from '../js/ui/events.js';
import { createInput } from '../js/ui/input.js';
import { updateFightUi, updateHud, hudRootHtml } from '../js/ui/hud.js';
import { renderHudOverlays } from '../js/ui/hud-overlays.js';
import * as radio from '../js/ui/radio.js';
import { patchSheetClock } from '../js/ui/sheet-live.js';
import * as chart from '../js/ui/chart.js';
import * as logbook from '../js/ui/logbook.js';
import { createApp } from '../js/ui/app.js';
import { createSound } from '../js/audio/sound.js';

test('C_MOVE rejection keeps the last successful vector and retries after the fight', () => {
  const { adapter } = makeAdapter({ seed: 1 }); const c = new GameClient({ adapter, data: DATA, callSign: 'Tester' }); c.join(); c.setMove(1, 0);
  assert.deepEqual(c.lastMoveSent, { dx: 1, dy: 0 }); const state = adapter.devState(); state.fight = {}; c.setMove(0, 1); assert.deepEqual(c.lastMoveSent, { dx: 1, dy: 0 }, 'rejected move not cached');
  state.fight = null; c.setMove(0, 1); assert.deepEqual(c.lastMoveSent, { dx: 0, dy: 1 }); assert.deepEqual([c.view.player.dirX, c.view.player.dirY], [0, 1]);
  const events = [], sent = [], fake = { getView: () => ({ period: 0, player: { x: 0, y: 0 } }), subscribe: (fn) => { events.push(fn); return () => {}; }, send: (m) => sent.push(m), advance() {} };
  const delayed = new GameClient({ adapter: fake, data: DATA, callSign: 'T' }); delayed.setMove(1, 0); events[0]({ type: 'S_REJECT', op: 'C_MOVE' }); assert.deepEqual(delayed.lastMoveSent, { dx: 0, dy: 0 }, 'async reject rolls back'); delayed.setMove(1, 0); assert.equal(sent.filter((m) => m.type === 'C_MOVE').length, 2, 'next send retries');
});
test('S_FEED updates lastFeedLine and the HUD/radio log without rebuilding sheets', () => {
  const line = { textContent: '' }, voice = { textContent: '' }, inserted = [], feed = { insertAdjacentHTML: (_p, html) => inserted.push(html) };
  const app = { data: DATA, ui: {}, view: {}, client: { view: {}, feed: [], chat: [] }, lastFeedLine: null, hudEls: { 'radio-line': line, 'radio-time': voice }, sheet: { kind: 'radio', filter: 'all' }, overlayRoot: { querySelector: (s) => s === '.radio-feed' ? feed : null }, invalidate() { throw new Error('S_FEED must not rebuild the sheet'); } };
  const ev = { type: 'S_FEED', text: 'Tide news', voice: 'Tide Bulletin', kind: 'bureau', tick: 0 }; handleSimEvent(app, ev);
  assert.equal(app.lastFeedLine, ev); assert.equal(line.textContent, 'Tide news'); assert.equal(voice.textContent, 'Tide Bulletin'); assert.equal(inserted.length, 1); assert.match(inserted[0], /Tide news/);
});
test('fight ribbon resets between fights, rebuilds when crossTurn flips and desktop shows R to chat', () => {
  const mk = () => ({ hidden: false, innerHTML: '', style: { setProperty() {} }, classList: { toggle() {} } }); const ribbon = mk(), cross = mk(), app = { hudEls: { ribbon, 'ribbon-cross': cross, arc: mk() } };
  const fv = { phaseIndex: 0, paused: false, heroName: 'The Commodore', tagReady: false, styleLabel: 'Steady', styleHint: 'h', localDone: null, crossTurn: false, progress: 0, inside: true, phaseCount: 2, isTitan: true, bar: 0.3, h: 0.2, fish: 0.5, vel: 0, leapTelegraph: false, toggleReel: false, pressed: false };
  updateFightUi(app, fv); assert.equal(ribbon.hidden, false); assert.equal(cross.hidden, true);
  updateFightUi(app, { ...fv, crossTurn: true }); assert.equal(ribbon.hidden, true); assert.equal(cross.hidden, false); assert.match(cross.innerHTML, /tide has turned/);
  updateFightUi(app, null); assert.equal(app._ribbonKey, ''); updateFightUi(app, fv); assert.equal(ribbon.hidden, false, 'same-hero rematch rebuilds');
  const html = hudRootHtml({ layout: 'desktop', preferences: {} }); assert.match(html, /R to chat/); assert.doesNotMatch(html, /Enter to chat/);
});
test('repeat Titan landing hides the +$0 stamp bonus line and tag card chip', () => {
  const regions = { 'sr-status': { textContent: '' }, 'sr-alert': { textContent: '' } }, prevD = globalThis.document, prevW = globalThis.window;
  globalThis.document = { getElementById: (id) => regions[id] || null }; globalThis.window = { setTimeout: (fn) => { fn(); return 0; } };
  try {
    const app = { data: DATA, screen: 'world', orientation: { mask: 63 }, view: { period: 0, player: { rankName: 'Warden' } }, sfx() {}, haptic() {}, markStep() {}, invalidate() {} };
    const ev = { type: 'S_TAG_RESULT', titanId: 1, period: 0, newStamp: false, stampTier: 'Sighted', stampTierIndex: 0, stampBonusCents: 0, bountyCents: 100, rankName: 'Warden', points: 0, landings: 1 };
    handleSimEvent(app, ev); assert.doesNotMatch(regions['sr-status'].textContent, /stamp bonus|\+\$0/);
    const tagCard = { until: Date.now() + 1000, data: { ...ev, baseBountyCents: 100, bandName: 'Ordinary' } };
    const ov = renderHudOverlays({ data: DATA, layout: 'phone', view: app.view, prefs: { captions: true }, tagCard }, Date.now()); assert.match(ov.tag, /No new stamp this landing/); assert.doesNotMatch(ov.tag, /stamp bonus/);
  } finally { globalThis.document = prevD; globalThis.window = prevW; }
});
test('radio refuses the 121st send and disables the composer when full', () => {
  const chat = Array.from({ length: 120 }, (_, i) => ({ text: `m${i}`, voice: 'Tester', tick: i })), sent = [];
  const app = { layout: 'phone', data: DATA, ui: { radioDraft: 'hello', radioErr: '' }, view: { tick: 1000, chatReadyTick: 0, fleetSize: 1001, period: 0, phase: 'open', secondsToTurn: 60, player: { callSign: 'Tester' } }, client: { chat, feed: [], sendChat: (t) => sent.push(t) } };
  radio.actions['radio-send'](app); assert.equal(sent.length, 0); assert.match(app.ui.radioErr, /120/);
  const html = radio.render(app, { filter: 'all' }); assert.match(html, /data-act="radio-send"[^>]*disabled/); assert.match(html, />Full</);
});
test('fixed stick uses base centre, releases cleanly; hold reel bypasses lockout; pinch captures cleanly', () => {
  const prevDoc = globalThis.document, listeners = {}, moves = [], reels = [], zooms = [], taps = [], captured = new Set();
  const base = { style: { left: '', top: '' }, classList: { add() {}, remove() {} }, getBoundingClientRect: () => ({ left: 16, top: 422, width: 112, height: 112 }) }, knob = { style: { transform: '' } };
  const zone = { style: {}, classList: { add() {}, remove() {} }, closest: (s) => s.includes('stick-zone') ? zone : null, getBoundingClientRect: () => ({ left: 0, top: 400, width: 200, height: 200 }), querySelector: (s) => s.includes('base') ? base : knob, setPointerCapture() {}, hasPointerCapture: () => false, releasePointerCapture() {} };
  const pbtn = { classList: { add() {}, remove() {} }, setPointerCapture() {}, closest: (s) => s.includes('primary') ? pbtn : null };
  const worldEl = { id: 'world', getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 300 }), closest: () => null, setPointerCapture: (id) => captured.add(id), hasPointerCapture: (id) => captured.has(id), releasePointerCapture: (id) => captured.delete(id) };
  globalThis.document = { getElementById: (id) => id === 'world' ? worldEl : null }; let fv = null;
  const app = { root: { addEventListener: (t, fn) => { listeners[t] = fn; } }, hudRoot: { querySelector: () => zone }, screen: 'world', sheet: null, dialog: null, layout: 'phone', data: DATA, aimX: 0, aimY: 0, prefs: { stick: 'fixed', leftHanded: false, reelMode: 'hold', onscreen: true }, client: { getFightView: () => fv, setMove: (x, y) => moves.push([x, y]), setReelDown: (d) => reels.push(d), tag() {}, hook() {} }, view: { cast: null, player: { x: 0, y: 0 } }, renderer: { getZoom: () => 3, setZoom: (z) => zooms.push(z), screenToWorld: (x, y) => ({ x, y }) }, tapWater: (x, y) => taps.push([x, y]), invalidate() {} };
  try {
    createInput(app); const ev = (over) => ({ preventDefault() {}, button: 0, pointerType: 'touch', ...over }); const fire = (t, over) => listeners[t](ev(over));
    fire('pointerdown', { target: zone, pointerId: 1, clientX: 60, clientY: 478 }); fire('pointermove', { target: zone, pointerId: 1, clientX: 24, clientY: 478 });
    assert.match(knob.style.transform, /-48px/); assert.ok(moves.at(-1)[0] < -0.99); fire('pointerup', { target: zone, pointerId: 1, clientX: 24, clientY: 478 }); assert.equal(base.style.left, ''); assert.equal(base.style.top, '');
    for (const id of [10, 11, 12]) fire('pointerdown', { target: worldEl, pointerId: id, clientX: 100 + id * 10, clientY: 100 }); assert.equal(captured.size, 2, 'both pinch pointers captured; third ignored');
    fire('pointermove', { target: worldEl, pointerId: 11, clientX: 300, clientY: 100 }); assert.ok(zooms.length > 0);
    fire('pointerup', { target: worldEl, pointerId: 10, clientX: 300, clientY: 100 }); assert.equal(captured.size, 0, 'pinch releases captures');
    fire('pointerdown', { target: worldEl, pointerId: 30, clientX: 10, clientY: 20 }); fire('pointerup', { type: 'pointerup', target: worldEl, pointerId: 30, clientX: 10, clientY: 20 }); assert.deepEqual(taps, [[10, 20]], 'single touch taps water');
    fv = { tagReady: false, localDone: null }; fire('pointerdown', { target: pbtn, pointerId: 20, clientX: 10, clientY: 10 }); fire('pointerup', { target: pbtn, pointerId: 20, clientX: 10, clientY: 10 }); fire('pointerdown', { target: pbtn, pointerId: 21, clientX: 10, clientY: 10 }); assert.deepEqual(reels, [true, false, true]);
  } finally { globalThis.document = prevDoc; }
});
test('sheet-live patches inline timers in place at second resolution', () => {
  const mk = () => ({ __text: '', textContent: '', closest: () => null, getAttribute: () => null }), turn = mk(), phase = mk(), next = mk(), close = mk(); next.getAttribute = () => '2';
  const selectors = { '[data-live="turn"]': [turn], '[data-live="phase-turn"]': [phase], '[data-live="next"]': [next], '[data-live="close"]': [close], '[data-sheet-clock]': [] };
  const app = { root: { querySelectorAll: (s) => selectors[s] || [] }, overlayRoot: null, ui: {}, client: { chat: [] }, data: { gameplay: { tidebook: { lockTick: 1000 }, world: { tickHz: 20 } } }, view: { period: 0, phase: 'open', tick: 100, periodTick: 100, secondsToTurn: 42 } };
  patchSheetClock(app); assert.deepEqual([turn.textContent, phase.textContent, next.textContent, close.textContent], ['0:42', '0:42 to turn', '1:42', '0:45']);
  app.view = { ...app.view, phase: 'hush', secondsToTurn: 5, periodTick: 1100 }; patchSheetClock(app); assert.equal(phase.textContent, 'The Hush'); assert.equal(turn.textContent, '0:05');
});
test('Chart drops radialGradient and supports clamped accessible pan and zoom', () => {
  const { adapter } = makeAdapter({ seed: 1 }); join(adapter); const app = { data: DATA, layout: 'phone', screen: 'world', view: adapter.getView(), ui: {}, sheet: { kind: 'chart', sel: 0, zoom: 1.6, panX: 20, panY: -20 } }; const html = chart.render(app, app.sheet);
  assert.doesNotMatch(html, /radialGradient|url\(#/); assert.match(html, /--px:20%;--py:-20%/); assert.equal((html.match(/data-act="chart-pan"/g) || []).length, 4);
  chart.actions['chart-pan'](app, { dataset: { dx: '1', dy: '0' } }); assert.ok(Math.abs(app.sheet.panX - 30) < 1e-9, 'max pan at 1.6× is 30%');
  chart.actions['chart-pan'](app, { dataset: { dx: '1', dy: '0' } }); assert.ok(Math.abs(app.sheet.panX - 30) < 1e-9, 'pan clamps at edge');
  chart.actions['chart-zoom'](app, { dataset: { z: 'fit' } }); assert.equal(app.sheet.zoom, 1); assert.equal(app.sheet.panX, 0); assert.equal(app.sheet.panY, 0);
  chart.actions['chart-zoom'](app, { dataset: { z: 'me' } }); assert.ok(app.sheet.zoom >= 1.8); assert.ok(Math.abs(app.sheet.panX) <= chart.maxPan(app.sheet.zoom));
  assert.match(fs.readFileSync(new URL('../css/tools.css', import.meta.url), 'utf8'), /\.chart-map-wrap \{[^}]*touch-action: none;/);
});
test('Log Stamped filter requires a stamp and Stations show the real visited tide', () => {
  const { adapter } = makeAdapter({ seed: 1 }); join(adapter); const app = { data: DATA, layout: 'phone', screen: 'world', view: adapter.getView(), ui: { logFilter: 'stamped' } };
  let html = logbook.render(app, { kind: 'log', tab: 'titans' }); assert.match(html, /Showing 0 of 6\./);
  app.view = { ...app.view, player: { ...app.view.player, log: { ...app.view.player.log, titanStamps: app.view.player.log.titanStamps.map((s, i) => i === 0 ? [true, false, false] : s) } } };
  html = logbook.render(app, { kind: 'log', tab: 'titans' }); assert.match(html, /Showing 1 of 6\./); assert.match(html, /The Commodore/);
  app.view = { ...app.view, period: 4, player: { ...app.view.player, stationsVisited: app.view.player.stationsVisited.map((v, i) => i === 1 ? true : v), stationsVisitedTide: app.view.player.stationsVisitedTide.map((v, i) => i === 1 ? 1 : v) } };
  html = logbook.render(app, { kind: 'log', tab: 'stations' }); assert.match(html, /Pelican Shoal/); assert.match(html, /Dossier opened · Tide 2/);
});
test('sound decouples SFX and Ambient buses, ramps with anchors, ducks Hush and gates cues', () => {
  const prevW = globalThis.window, gains = [], oscs = [];
  const param = () => ({ value: 0, ops: [], cancelScheduledValues(t) { this.ops.push(['cancel', t]); }, setValueAtTime(v, t) { this.ops.push(['set', v, t]); }, linearRampToValueAtTime(v, t) { this.ops.push(['ramp', v, t]); }, exponentialRampToValueAtTime(v, t) { this.ops.push(['exp', v, t]); } });
  const ctx = { currentTime: 0, state: 'running', sampleRate: 100, destination: {}, resume() {}, suspend() {}, createGain() { const n = { gain: param(), connect() {} }; gains.push(n); return n; }, createOscillator() { const o = { type: '', frequency: param(), connect() {}, start() {}, stop() {} }; oscs.push(o); return o; }, createBuffer: (_c, len) => ({ getChannelData: () => new Float32Array(len) }), createBufferSource: () => ({ buffer: null, loop: false, connect() {}, start() {} }), createBiquadFilter: () => ({ type: '', frequency: { value: 0 }, Q: { value: 0 }, connect() {} }) };
  globalThis.window = { AudioContext: class { constructor() { return ctx; } } };
  try {
    const s = createSound(); s.setPrefs({ sound: true, ambient: true, haptics: false }); s.unlock(); const sfx = gains[1].gain, amb = gains[2].gain, last = (p) => p.ops.filter((o) => o[0] === 'ramp').at(-1)[1];
    assert.equal(last(sfx), 0.85); assert.equal(last(amb), 0.11); assert.deepEqual(sfx.ops.slice(0, 3).map((o) => o[0]), ['cancel', 'set', 'ramp']); assert.deepEqual(amb.ops.slice(0, 3).map((o) => o[0]), ['cancel', 'set', 'ramp']);
    sfx.value = 0.42; s.setPrefs({ sound: false }); assert.equal(last(sfx), 0); assert.equal(sfx.ops.filter((o) => o[0] === 'set').at(-1)[1], 0.42, 'anchors from live value'); assert.equal(last(amb), 0.11, 'Sound off leaves Ambient independent');
    s.setPrefs({ sound: true }); s.setHush(true); assert.equal(last(amb), 0, 'Hush ducks Ambient'); const before = oscs.length;
    s.play('phase'); assert.equal(oscs.length, before, 'non-Hush cue muted'); s.play('lock'); assert.ok(oscs.length > before, 'Hush cue allowed');
    const afterLock = oscs.length; s.setHush(false); s.play('phase'); s.play('tick2'); assert.ok(oscs.length > afterLock, 'phase-call and countdown cues available after Hush');
  } finally { globalThis.window = prevW; }
});
test('tide cues fire at Hush five seconds and on fight phase changes; boot retry and Wake cast step work', async () => {
  const prevD = globalThis.document, prevW = globalThis.window, prevErr = console.error, regions = { 'sr-status': { textContent: '' }, 'sr-alert': { textContent: '' } };
  globalThis.document = { getElementById: (id) => regions[id] || null }; globalThis.window = { setTimeout: (fn) => { fn(); return 0; } };
  const calls = [], cueApp = { view: { phase: 'hush', period: 0, secondsToTurn: 5 }, sfx: (n) => calls.push('sfx:' + n), haptic: (n) => calls.push('hap:' + n) };
  try {
    syncTideCues(cueApp, null); syncTideCues(cueApp, null); assert.deepEqual(calls, ['sfx:tick2', 'hap:tick2']); assert.equal(regions['sr-status'].textContent, 'Five seconds.');
    syncTideCues(cueApp, { phaseIndex: 0 }); const n = calls.length; syncTideCues(cueApp, { phaseIndex: 1 }); assert.ok(calls.slice(n).includes('sfx:phase'));
    let reloads = 0, onClick = null; const btn = { addEventListener: (t, fn) => { if (t === 'click') onClick = fn; } }, layer = { innerHTML: '', querySelector: (s) => s.includes('retry-boot') ? btn : null };
    globalThis.document = { getElementById: (id) => id === 'boot-layer' ? layer : null }; globalThis.window = { location: { reload: () => { reloads += 1; } } }; console.error = () => {};
    const { bootError } = await import('../js/main.js'); bootError(new Error('offline')); assert.match(layer.innerHTML, /data-act="retry-boot"/); onClick(); assert.equal(reloads, 1);
  } finally { console.error = prevErr; globalThis.document = prevD; globalThis.window = prevW; }
  const app = createApp({ root: null, data: DATA }), cast = []; app.client = { castAt: (x, y) => cast.push([x, y]) }; app.view = { phase: 'open', periodTick: 100, wakeCloseTick: 1140, player: { x: 0, y: 0, taggedThisPeriod: false, dirX: 1, dirY: 0 }, hotspot: { x: 280, y: 0, radius: 200, wakeCastRadius: 280, atollName: 'Wake' } };
  app.performPrimary({ act: 'cast' }); assert.deepEqual(cast, [[160, 0]], 'Wake-in-reach cast clamps at 160 m');
  cast.length = 0; app.view = { ...app.view, periodTick: 1140 };
  app.performPrimary({ act: 'cast' }); assert.deepEqual(cast, [[70, 0]], 'wake closed at 1140 falls back to 70 m cast');
});
test('HUD wake chip and hush audio switch at wake close 1140, not at Tidebook close 1000', () => {
  const prevDoc = globalThis.document; globalThis.document = { getElementById: () => null };
  try {
    const { adapter } = makeAdapter({ seed: 42 }); join(adapter);
    const hs = adapter.getView().hotspot;
    adapter.devSetPosition(hs.x > 8000 ? hs.x - 2000 : hs.x + 2000, hs.y);
    advanceTicks(adapter, 1050);
    const chip = { hidden: true, className: '', innerHTML: '', setAttribute() {} };
    const app = { data: DATA, layout: 'phone', screen: 'world', view: adapter.getView(), client: { getFightView: () => null }, root: { dataset: {} }, hudEls: { 'wake-chip': chip }, prefs: {}, ui: {}, hint: null, sfx() {}, haptic() {}, invalidate() {} };
    const hushCalls = []; app.sound = { setHush: (on) => hushCalls.push(on) };
    assert.equal(app.view.periodTick, 1050);
    updateHud(app);
    assert.equal(chip.hidden, false);
    assert.match(chip.innerHTML, /THE WAKE · LAST CASTS/);
    assert.match(chip.innerHTML, /Wardens/);
    assert.doesNotMatch(chip.innerHTML, /TITAN DIVING/);
    assert.doesNotMatch(chip.className, /is-hush/);
    syncTideCues(app, null); assert.equal(hushCalls.at(-1), false, 'last-casts window keeps hush audio off');
    handleSimEvent(app, { type: 'S_PHASE', phase: 'hush', tickInPeriod: 1000 }); assert.equal(hushCalls.at(-1), false, 'Hush phase at 1000 does not duck audio');
    advanceTicks(adapter, 90); app.view = adapter.getView();
    assert.equal(app.view.periodTick, 1140);
    updateHud(app);
    assert.match(chip.innerHTML, /TITAN DIVING/);
    assert.match(chip.className, /is-hush/);
    syncTideCues(app, null); assert.equal(hushCalls.at(-1), true, 'wake close turns hush audio on');
  } finally { globalThis.document = prevDoc; }
});
test('fresh sheet render drops stale <details open> while non-fresh rerenders preserve it', () => {
  const prevDoc = globalThis.document;
  globalThis.document = { activeElement: null, contains: () => false, getElementById: () => null };
  try {
    const makeHost = () => {
      const host = {
        _html: '', details: [],
        set innerHTML(html) {
          this._html = html;
          this.details = Array.from(html.matchAll(/<details\b([^>]*)>/g), (m) => ({ open: /\bopen\b/.test(m[1]) }));
        },
        get innerHTML() { return this._html; },
        querySelectorAll(sel) { return sel === 'details' ? this.details : []; },
        querySelector() { return null; },
        contains() { return false; },
      };
      host.innerHTML = '<details open><summary>Previous sheet</summary></details>';
      return host;
    };
    const app = createApp({ root: null, data: DATA });
    app.overlayRoot = makeHost(); app.screen = 'world'; app.layout = 'phone'; app.callSign = 'Tester';
    const { adapter } = makeAdapter({ seed: 1 }); join(adapter); app.view = adapter.getView();
    app.sheet = { kind: 'settings' }; app._sheetFresh = true;
    app.renderSheet();
    assert.equal(app.overlayRoot.details.length, 1);
    assert.equal(app.overlayRoot.details[0].open, false, 'fresh sheet does not inherit old details open state');
    app.overlayRoot.details[0].open = true;
    app._sheetFresh = false; app.prefs.sound = !app.prefs.sound;
    app.renderSheet();
    assert.equal(app.overlayRoot.details[0].open, true, 'non-fresh rerender preserves details open state');
  } finally { globalThis.document = prevDoc; }
});
function fakeLayer() {
  return {
    innerHTML: '', __html: '', inert: false, focused: false, dataset: {},
    classList: { toggle() {} }, addEventListener() {}, setAttribute() {}, contains() { return false; },
    querySelectorAll() { return []; }, querySelector(sel) {
      return sel.includes('reconnect-ws') && this.innerHTML.includes('data-act="reconnect-ws"') ? { focus: () => { this.focused = true; } } : null;
    },
  };
}
function fakeWindow() {
  return { innerWidth: 390, innerHeight: 844, setTimeout: () => 0, matchMedia: () => ({ matches: false }), localStorage: { getItem: () => null, setItem() {} } };
}
function wireLayers(app) {
  const layers = { boot: fakeLayer(), join: fakeLayer(), overlay: fakeLayer(), dialog: fakeLayer(), hud: fakeLayer(), toast: fakeLayer() };
  Object.assign(app, { bootLayer: layers.boot, joinLayer: layers.join, overlayRoot: layers.overlay, dialogRoot: layers.dialog, hudRoot: layers.hud, toastLayer: layers.toast });
  return layers;
}
test('reconnect card survives a startFreshWatch timer after an immediate WS rejection', async () => {
  const prevW = globalThis.window, prevWS = globalThis.WebSocket, timers = [];
  globalThis.window = { ...fakeWindow(), setTimeout: (fn) => { timers.push(fn); return timers.length; } };
  globalThis.WebSocket = class { constructor() { throw new Error('invalid ws'); } };
  try {
    const app = createApp({ root: fakeLayer(), data: DATA }); wireLayers(app);
    app.serverUrl = 'ws://bad';
    app.startFreshWatch();
    await Promise.resolve();
    assert.equal(app.screen, 'reconnect');
    assert.match(app.bootLayer.innerHTML, /data-act="reconnect-ws"/);
    assert.equal(app.bootLayer.focused, true);
    for (const fn of timers) fn();
    assert.equal(app.screen, 'reconnect');
    assert.match(app.bootLayer.innerHTML, /data-act="reconnect-ws"/);
  } finally { globalThis.window = prevW; globalThis.WebSocket = prevWS; }
});
test('mid-world WS drop clears modals, layers reconnect on top and reconnectWatch recovers to world', () => {
  const prevW = globalThis.window, prevWS = globalThis.WebSocket, prevD = globalThis.document;
  globalThis.window = fakeWindow();
  globalThis.WebSocket = class { constructor(url) { this.url = url; this.readyState = 0; } close() {} send() {} };
  globalThis.document = { getElementById: () => ({ textContent: '' }) };
  try {
    const root = fakeLayer(), app = createApp({ root, data: DATA }); wireLayers(app);
    app.serverUrl = 'ws://127.0.0.1:8090/ws'; app.screen = 'world'; app.sheet = { kind: 'log' }; app.dialog = { kind: 'session' };
    app.dialogRoot.innerHTML = '<div>stale dialog</div>'; app.overlayRoot.innerHTML = '<div>stale sheet</div>';
    app.showReconnect();
    assert.equal(app.screen, 'reconnect'); assert.equal(app.dialog, null); assert.equal(app.sheet, null);
    assert.equal(app.dialogRoot.innerHTML, ''); assert.equal(app.overlayRoot.innerHTML, '');
    assert.match(app.bootLayer.innerHTML, /data-act="reconnect-ws"/);
    assert.equal(app.bootLayer.inert, false); assert.equal(app.hudRoot.inert, true); assert.equal(app.overlayRoot.inert, true);
    assert.equal(app.dialogRoot.inert, true); assert.equal(app.joinLayer.inert, true);
    app.reconnectWatch();
    assert.equal(app.screen, 'world'); assert.equal(app.bootLayer.innerHTML, ''); assert.equal(app.dialogRoot.inert, false);
    assert.equal(app.hudRoot.inert, false); assert.equal(app.overlayRoot.inert, false); assert.equal(app.joinLayer.inert, false);
  } finally { globalThis.document = prevD; globalThis.window = prevW; globalThis.WebSocket = prevWS; }
});
test('async radio send disables while pending, clears on own S_CHAT and closes without discard', () => {
  const prevD = globalThis.document, prevW = globalThis.window;
  globalThis.document = { getElementById: () => null, activeElement: null, contains: () => false };
  globalThis.window = { setTimeout: () => 0, innerWidth: 390, innerHeight: 844, localStorage: { getItem: () => null, setItem() {} }, matchMedia: () => ({ matches: false }) };
  try {
    const sent = [], invalidated = [], dialogs = [];
    const app = createApp({ root: fakeLayer(), data: DATA }); wireLayers(app);
    app.screen = 'world'; app.layout = 'phone';
    app.ui.radioDraft = 'hello'; app.ui.radioPending = '';
    app.view = { tick: 1000, chatReadyTick: 0, fleetSize: 1001, period: 0, phase: 'open', secondsToTurn: 60, player: { callSign: 'Tester' } };
    app.client = { chat: [], feed: [], view: app.view, sendChat: (t) => sent.push(t) };
    app.sheet = { kind: 'radio', filter: 'all' };
    app.invalidate = (r) => invalidated.push(r);
    app.openDialog = (k) => dialogs.push(k);
    radio.actions['radio-send'](app);
    assert.deepEqual(sent, ['hello']);
    assert.equal(app.ui.radioPending, 'hello');
    assert.equal(app.ui.radioErr, '');
    assert.equal(app.ui.radioDraft, 'hello', 'draft stays until ack');
    let html = radio.render(app, app.sheet);
    assert.match(html, /data-act="radio-send"[^>]*disabled/);
    assert.match(html, />Sending…</);
    handleSimEvent(app, { type: 'S_CHAT', from: 'own', voice: 'Tester', text: 'hello', tick: 1000 });
    assert.equal(app.ui.radioPending, '');
    assert.equal(app.ui.radioDraft, '');
    assert.equal(app.ui.radioErr, '');
    assert.equal(app.ui._radioFresh, true);
    assert.deepEqual(invalidated, ['S_CHAT']);
    app.closeSheet();
    assert.equal(app.sheet, null);
    assert.deepEqual(dialogs, []);
    html = radio.render(app, { filter: 'all' });
    assert.match(html, />Send</);
  } finally { globalThis.document = prevD; globalThis.window = prevW; }
});
test('closeSheet during in-flight radio send closes without discard and clears pending', () => {
  const prevD = globalThis.document, prevW = globalThis.window;
  globalThis.document = { getElementById: () => null, activeElement: null, contains: () => false };
  globalThis.window = { setTimeout: () => 0, innerWidth: 390, innerHeight: 844, localStorage: { getItem: () => null, setItem() {} }, matchMedia: () => ({ matches: false }) };
  try {
    const dialogs = [], closed = [];
    const app = createApp({ root: fakeLayer(), data: DATA }); wireLayers(app);
    app.screen = 'boot'; app.sheet = { kind: 'radio', filter: 'all' };
    app.ui.radioDraft = 'hello'; app.ui.radioPending = 'hello'; app.ui.radioErr = '';
    app.openDialog = (k) => dialogs.push(k);
    app.invalidate = (r) => closed.push(r);
    app.closeSheet();
    assert.equal(app.sheet, null);
    assert.deepEqual(dialogs, [], 'no radioDiscard dialog for the in-flight pending draft');
    assert.equal(app.ui.radioPending, '');
    assert.equal(app.ui.radioDraft, '');
    assert.ok(closed.includes('close-sheet'));
  } finally { globalThis.document = prevD; globalThis.window = prevW; }
});
test('async radio rejection clears pending, sets radioErr while open and preserves draft', () => {
  const prevD = globalThis.document, prevW = globalThis.window, alert = { textContent: '' };
  globalThis.document = { getElementById: (id) => id === 'sr-alert' ? alert : null };
  globalThis.window = { setTimeout: (fn) => { fn(); return 0; } };
  try {
    const invalidated = [], toasts = [];
    const app = { data: DATA, sheet: { kind: 'radio', filter: 'all' }, ui: { radioDraft: 'hello', radioPending: 'hello', radioErr: '' }, view: { player: { x: 0, y: 0 }, chatReadyTick: 0, tick: 0 }, sfx() {}, haptic() {}, toast: (m) => toasts.push(m), markStep() {}, invalidate: (r) => invalidated.push(r) };
    handleSimEvent(app, { type: 'S_REJECT', op: 'C_CHAT', reason: 'RATE' });
    assert.equal(app.ui.radioPending, '');
    assert.equal(app.ui.radioDraft, 'hello');
    assert.match(app.ui.radioErr, /One moment/);
    assert.equal(toasts.length, 1);
    assert.match(alert.textContent, /One moment/);
    assert.deepEqual(invalidated, ['S_REJECT']);
    app.sheet = null; app.ui.radioPending = 'hello'; app.ui.radioErr = ''; toasts.length = 0; alert.textContent = '';
    handleSimEvent(app, { type: 'S_REJECT', op: 'C_CHAT', reason: 'RATE' });
    assert.equal(app.ui.radioPending, '');
    assert.equal(app.ui.radioDraft, 'hello');
    assert.equal(app.ui.radioErr, '', 'late rejection after Radio closed leaves no stale error');
    assert.equal(toasts.length, 1, 'toast still fires for late rejection');
    assert.match(alert.textContent, /One moment/, 'announce still fires for late rejection');
  } finally { globalThis.document = prevD; globalThis.window = prevW; }
});
test('synchronous LocalAdapter chat clears draft and pending immediately', () => {
  const { adapter } = makeAdapter({ seed: 1 }); const client = new GameClient({ adapter, data: DATA, callSign: 'Tester' }); join(adapter);
  const invalidated = [];
  const app = { data: DATA, ui: { radioDraft: 'hello', radioPending: '', radioErr: '' }, view: client.view, client, sheet: { kind: 'radio', filter: 'all' }, layout: 'phone', invalidate: (r) => invalidated.push(r) };
  client.subscribe((ev) => handleSimEvent(app, ev));
  radio.actions['radio-send'](app);
  assert.equal(app.ui.radioDraft, '');
  assert.equal(app.ui.radioPending, '');
  assert.equal(app.ui.radioErr, '');
  assert.equal(app.ui._radioFresh, true);
  assert.equal(client.chat.length, 1);
  assert.equal(client.chat[0].text, 'hello');
  assert.deepEqual(invalidated, ['S_CHAT']);
});
test('incoming other-Warden S_CHAT appends live without clearing an unsent draft or invalidating', () => {
  const inserted = [];
  const app = { ui: { radioDraft: 'my draft', radioPending: 'my draft' }, view: {}, client: { view: { marker: 1 }, feed: [], chat: [{ text: 'hi', tick: 1 }] }, sheet: { kind: 'radio', filter: 'all' }, overlayRoot: { querySelector: (s) => s === '.radio-feed' ? { insertAdjacentHTML: (_p, html) => inserted.push(html) } : null }, invalidate() { throw new Error('must not invalidate'); } };
  handleSimEvent(app, { type: 'S_CHAT', from: 7, voice: 'Other', text: 'hi', tick: 1 });
  assert.equal(app.ui.radioDraft, 'my draft');
  assert.equal(app.ui.radioPending, 'my draft');
  assert.equal(inserted.length, 1);
  assert.match(inserted[0], /Other/);
  assert.match(inserted[0], /hi/);
  assert.equal(app.ui._radioFresh, false);
});
test('sheet-live keeps radio send disabled and Sending… while pending', () => {
  const rs = { __label: '', textContent: '', disabled: false }, cool = { __text: '' };
  const app = { root: { querySelectorAll: () => [] }, overlayRoot: { querySelector: (s) => s === '[data-act="radio-send"]' ? rs : s === '[data-radio-cool]' ? cool : null }, ui: { radioDraft: 'hi', radioPending: 'hi' }, client: { chat: [] }, data: { gameplay: { tidebook: { lockTick: 1000 }, world: { tickHz: 20 } } }, view: { period: 0, phase: 'open', tick: 100, periodTick: 100, secondsToTurn: 42 } };
  patchSheetClock(app);
  assert.equal(rs.disabled, true);
  assert.equal(rs.textContent, 'Sending…');
  app.ui.radioPending = '';
  patchSheetClock(app);
  assert.equal(rs.disabled, false);
  assert.equal(rs.textContent, 'Send');
});
