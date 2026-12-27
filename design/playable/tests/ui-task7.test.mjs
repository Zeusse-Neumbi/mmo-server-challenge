// G1-7 regressions: responsive HUD collisions, a11y fixes, preference wiring,
// rem text scaling, polite announce queue and off-screen Wake pointer.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DATA, makeAdapter, join as joinAdapter } from './sim-helpers.mjs';
import { announce, remifyFontSizes } from '../js/ui/dom.js';
import { lifecycleMethods } from '../js/ui/app-lifecycle.js';
import * as joinUI from '../js/ui/join.js';
import * as crateUI from '../js/ui/crate.js';
import * as catchUI from '../js/ui/catch.js';
import { createFleetLayer, wakeDistanceLabel } from '../js/ui/render/fleet.js';
import { createInput } from '../js/ui/input.js';

const css = (name) => fs.readFileSync(new URL(`../css/${name}`, import.meta.url), 'utf8');

test('high-contrast ticket chip keeps a visible foam border', () => {
  const tools = css('tools.css');
  const hc = tools.split('/* ── Preference effects')[1].split('/* shell additions')[0];
  const hud = hc.split('\n').find((line) => line.includes('.ticket-chip') && line.includes('border-color: var(--foam)'));
  assert.ok(hud, 'HUD high-contrast rule includes ticket-chip with foam border');
  const paperCardRule = hc.split('\n').find((line) => line.includes('.cand') && line.includes('border-color: var(--ink)'));
  assert.ok(paperCardRule && !paperCardRule.includes('.ticket-chip'), 'paper-card ink override must not hit the HUD ticket chip');
});

test('callsign validation errors announce once through #sr-alert, not inline role=alert too', () => {
  const html = joinUI.render({ layout: 'phone', callSign: 'Tester', ui: { callEdit: true, callDraft: 'bad!', callErr: 'Use only letters, numbers, spaces, _ - .' }, prefs: { sound: true, captions: true } });
  assert.match(html, /id="callsign-err"/);
  assert.doesNotMatch(html, /id="callsign-err"[^>]*role="alert"/);
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  const regions = { 'sr-alert': { textContent: '' }, 'sr-status': { textContent: '' } };
  globalThis.document = { getElementById: (id) => regions[id] || null };
  globalThis.window = { setTimeout: (fn) => { fn(); return 0; } };
  try {
    const app = { ui: { callDraft: 'bad!', callErr: '' } };
    joinUI.actions['join-use'](app);
    assert.match(regions['sr-alert'].textContent, /^Use only|letters/);
    assert.equal(regions['sr-status'].textContent, '');
  } finally { globalThis.document = prevDoc; globalThis.window = prevWin; }
});

test('Text size S/M/L uses rem root scaling instead of zoom and does not shrink the orient card', () => {
  const tools = css('tools.css');
  const app = css('app.css');
  assert.doesNotMatch(tools, /zoom:/);
  assert.match(tools, /html\[data-text="S"\] \{ font-size: 0\.9rem; \}/);
  assert.match(tools, /html\[data-text="L"\] \{ font-size: 1\.2rem; \}/);
  assert.doesNotMatch(app, /\.orient-main[^{]*\{[^}]*font-size:\s*14px/);
  const style = { values: { 'font-size': '14px' }, getPropertyValue(k) { return this.values[k] || ''; }, setProperty(k, v) { this.values[k] = v; } };
  const nested = { cssRules: [{ style }] };
  remifyFontSizes([{ cssRules: [nested] }]);
  assert.equal(style.values['font-size'], '0.875rem', 'nested px font size is rewritten to rem');
});

test('screen reader polite announcements queue and space at least 800ms apart', () => {
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  const status = { textContent: '' };
  const timers = [];
  globalThis.document = { getElementById: (id) => (id === 'sr-status' ? status : null) };
  globalThis.window = { setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; } };
  try {
    announce('First event.');
    announce('Second event.');
    assert.equal(timers.length, 1, 'second announcement waits in the queue');
    timers.shift().fn();
    assert.equal(status.textContent, 'First event.');
    const gap = timers.shift();
    assert.ok(gap.ms >= 800, `polite gap ${gap.ms}ms is >= 800ms`);
    announce('First event.', false, true);
    assert.equal(timers.length, 0, 'quiet hint drops while polite queue is active');
    gap.fn();
    timers.shift().fn();
    assert.equal(status.textContent, 'Second event.');
  } finally { globalThis.document = prevDoc; globalThis.window = prevWin; }
});

test('Crate radio cards drop aria-pressed and style selection with aria-checked', () => {
  const { adapter } = makeAdapter({ seed: 1 });
  joinAdapter(adapter);
  const app = { layout: 'phone', data: DATA, ui: { crateSel: 1 }, view: adapter.getView() };
  const html = crateUI.render(app, { data: { tier: 0, cards: [{ index: 0, stat: '0', rarity: 0, boost: 0.1 }, { index: 1, stat: '1', rarity: 1, boost: 0.2 }] } });
  assert.equal((html.match(/role="radio"/g) || []).length, 2);
  assert.doesNotMatch(html, /aria-pressed/);
  assert.match(html, /role="radio" aria-checked="true"/);
  assert.doesNotMatch(css('paper.css'), /pick-card\[aria-pressed/);
  assert.match(css('paper.css'), /\.pick-card\[aria-checked="true"\]/);
  assert.match(css('app.css'), /\.pick-card\[aria-checked="true"\]/);
});

test('Catch Card × is focusable and Space dismisses it unless a control owns the key', () => {
  const { adapter } = makeAdapter({ seed: 1 });
  joinAdapter(adapter);
  const app = { layout: 'phone', data: DATA, view: adapter.getView() };
  const html = catchUI.render(app, { data: { speciesId: 0, weightHundredths: 500, valueCents: 1000 } });
  assert.doesNotMatch(html, /aria-label="Close Catch Card"[^>]*tabindex="-1"/);
  assert.match(html, /aria-label="Close Catch Card" data-fkey="catch-close"/);
  let clicked = 0, prevented = 0;
  const close = { click: () => { clicked += 1; } };
  const card = { querySelector: (sel) => (sel === '[data-act="close-dialog"]' ? close : null) };
  const doc = { querySelector: (sel) => (sel === '.dialog-root .catch-card' ? card : null) };
  const ev = (key, target = {}) => ({ key, repeat: false, target, preventDefault() { prevented += 1; } });
  assert.equal(catchUI.catchSpaceDismiss(ev(' ', { closest: () => null }), doc), true);
  assert.equal(clicked, 1);
  assert.equal(prevented, 1);
  assert.equal(catchUI.catchSpaceDismiss(ev(' ', { closest: (s) => s.includes('button') ? {} : null }), doc), false, 'focused button keeps native Space');
  assert.equal(clicked, 1);
  assert.equal(catchUI.catchSpaceDismiss(ev('Enter', {}), doc), false);
});

test('reduceMotion and reducedVisuals set distinct root flags; On-screen controls is exposed', () => {
  const prevDoc = globalThis.document;
  const html = { dataset: {} }, root = { dataset: {} };
  globalThis.document = { documentElement: html };
  try {
    const ctx = { root, prefs: { sound: true, captions: true, reduceMotion: false, reducedVisuals: false, leftHanded: false, textSize: 'M', highContrast: false, quality: 'auto', reelMode: 'hold', onscreen: false }, sound: { setPrefs() {} }, client: null };
    const apply = lifecycleMethods().applyPrefs;
    apply.call(ctx);
    assert.equal(html.dataset.motion, 'normal');
    assert.equal(html.dataset.visuals, 'normal');
    assert.equal(html.dataset.text, 'M');
    assert.equal(root.dataset.onscreen, '0');
    ctx.prefs.reduceMotion = true;
    apply.call(ctx);
    assert.equal(html.dataset.motion, 'reduce');
    assert.equal(html.dataset.visuals, 'normal', 'Reduce motion leaves Reduced visuals independent');
    ctx.prefs.reduceMotion = false; ctx.prefs.reducedVisuals = true; ctx.prefs.textSize = 'L'; ctx.prefs.onscreen = true;
    apply.call(ctx);
    assert.equal(html.dataset.motion, 'normal');
    assert.equal(html.dataset.visuals, 'reduce');
    assert.equal(html.dataset.text, 'L');
    assert.equal(root.dataset.onscreen, '1');
  } finally { globalThis.document = prevDoc; }
  const appCss = css('app.css');
  assert.match(appCss, /#app\[data-onscreen="1"\] \.hud \.stick-zone \{ display: block; pointer-events: auto; \}/);
  const worldSrc = fs.readFileSync(new URL('../js/ui/render/world.js', import.meta.url), 'utf8');
  assert.match(worldSrc, /const reduced = \(\) => !!app\.prefs\.reducedVisuals;/);
  assert.match(worldSrc, /const motionReduced = \(\) => !!app\.prefs\.reduceMotion;/);
});

test('On-screen controls lets mouse drag the stick zone only when enabled', () => {
  const prevDoc = globalThis.document;
  const listeners = {};
  const base = { classList: { add() {}, remove() {} }, style: { left: '', top: '' }, getBoundingClientRect: () => ({ left: 0, top: 0, width: 112, height: 112 }) };
  const knob = { style: { transform: '' } };
  const zone = { style: {}, classList: { add() {}, remove() {} }, closest: (s) => (s.includes('stick-zone') ? zone : null), getBoundingClientRect: () => ({ left: 0, top: 300, width: 200, height: 200 }), querySelector: (s) => (s.includes('base') ? base : knob), setPointerCapture() {}, releasePointerCapture() {} };
  globalThis.document = { getElementById: () => null };
  try {
    const app = {
      root: { addEventListener: (t, fn) => { listeners[t] = fn; } }, hudRoot: { querySelector: () => zone },
      screen: 'world', sheet: null, dialog: null, layout: 'phone', data: DATA,
      prefs: { stick: 'fixed', leftHanded: false, reelMode: 'hold', onscreen: false },
      client: { getFightView: () => null, setMove() {} }, view: { cast: null, player: { x: 0, y: 0 } },
      renderer: { getZoom: () => 3 }, invalidate() {},
    };
    createInput(app);
    const ev = () => ({ target: zone, pointerType: 'mouse', button: 0, pointerId: 1, clientX: 60, clientY: 60, preventDefault() {} });
    listeners.pointerdown(ev());
    assert.equal(base.style.left, '', 'mouse ignores stick when On-screen controls is off');
    app.prefs.onscreen = true;
    listeners.pointerdown(ev());
    assert.ok(base.style.left, 'mouse drags stick when On-screen controls is on');
  } finally { globalThis.document = prevDoc; }
});

test('HUD collision CSS keeps overlays clear across narrow, landscape, desktop and left-handed modes', () => {
  const hudCss = css('hud.css'), appCss = css('app.css'), toolsCss = css('tools.css'), responsiveCss = css('responsive.css');
  assert.match(hudCss, /\.hud--phone:has\(\.turn-banner\) \.orient-card, \.hud--phone:has\(\.turn-banner\) \.wake-chip \{ display: none !important; \}/);
  assert.match(hudCss, /\.tag-receipt--desktop \{[^}]*right: 24px;[^}]*top: 92px;/);
  assert.match(appCss, /\.hud--desktop \.caption-line \{ bottom: 304px; left: 16px; \}/);
  assert.match(toolsCss, /\.screen\[data-hand="left"\] \.hud--desktop \.minimap-card \{ left: auto; right: 16px; \}/);
  assert.match(toolsCss, /\.screen\[data-hand="left"\] \.hud--phone \.s6-progress \{ left: calc\(var\(--g\) \+ 166px\); right: var\(--g\); \}/);
  assert.match(toolsCss, /\.screen\[data-hand="left"\] \.hud--phone \.caption-line \{ left: auto; right: var\(--g, 20px\); \}/);
  assert.doesNotMatch(appCss, /\.screen--narrow/, 'narrow HUD cascade lives only in responsive.css');
  assert.match(responsiveCss, /\.screen--narrow \.hud--phone \{ --sat: max\(10px/);
  assert.match(responsiveCss, /\.screen--landscape \.turn-banner \{ top: 142px; \}/);
  assert.doesNotMatch(hudCss, /\.d-dial \.dial \{ --dial: 62px; \}/);
  assert.equal((toolsCss.match(/\.chart-head--phone \{ display: block; \}/g) || []).length, 1);
  assert.equal((toolsCss.match(/\.chart-body \.chart-map-wrap \{/g) || []).length, 1);
});

test('off-screen Wake pointer clamps inside the viewport and formats under 1 km in metres', () => {
  assert.equal(wakeDistanceLabel(320), '320 m');
  assert.equal(wakeDistanceLabel(999), '999 m');
  assert.equal(wakeDistanceLabel(1000), '1.0k');
  assert.equal(wakeDistanceLabel(2474), '2.5k');
  const translates = [], texts = [];
  const ctx = {
    save() {}, restore() {}, translate(x, y) { translates.push([x, y]); }, rotate() {}, beginPath() {}, arc() {},
    fill() {}, stroke() {}, moveTo() {}, lineTo() {}, closePath() {}, fillRect() {}, fillText(t) { texts.push(t); },
    createRadialGradient: () => ({ addColorStop() {} }),
    set fillStyle(v) {}, set strokeStyle(v) {}, set lineWidth(v) {}, set font(v) {}, set textAlign(v) {}, set textBaseline(v) {},
  };
  const prevDoc = globalThis.document;
  globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx }) };
  try {
    const env = { W: 320, H: 180, dpr: 1, ppu: 0.43, ctx, cam: { x: 0, y: 0 }, reduced: () => false, tier: () => 'high', pose: {} };
    const fleet = createFleetLayer(env);
    const view = { hotspot: { x: 9000, y: 9000 }, player: { x: 8600, y: 8600 }, phase: 'open' };
    fleet.drawOffscreenWake(ctx, view);
    assert.equal(translates.length, 1);
    const [x, y] = translates[0];
    assert.ok(x >= 36 && x <= 320 - 36 && y >= 36 && y <= 180 - 36, `pointer clamped at ${x},${y}`);
    assert.equal(texts[0], '566 m');
  } finally { globalThis.document = prevDoc; }
});
