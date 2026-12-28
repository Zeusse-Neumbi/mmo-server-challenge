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
import * as chartUI from '../js/ui/chart.js';
import * as settingsUI from '../js/ui/settings.js';
import { createFleetLayer, wakeDistanceLabel } from '../js/ui/render/fleet.js';
import { createSeaLayer } from '../js/ui/render/sea.js';
import { createWakeLayer } from '../js/ui/render/titans.js';
import { createMiniLayer } from '../js/ui/render/minimap.js';
import { createInput } from '../js/ui/input.js';
const css = (name) => fs.readFileSync(new URL(`../css/${name}`, import.meta.url), 'utf8');
const cssRules = (src) => {
  const rules = [];
  for (const m of src.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    for (const sel of m[1].split(',').map((s) => s.trim()).filter(Boolean)) rules.push({ sel, body: m[2], order: rules.length });
  }
  return rules;
};
function specificity(sel) {
  const s = sel.replace(/"[^"]*"|'[^']*'/g, '');
  const ids = (s.match(/#[\w-]+/g) || []).length;
  const attrs = (s.match(/\[[^\]]+\]/g) || []).length;
  const classes = (s.match(/\.[\w-]+/g) || []).length + (s.match(/:(?!:)[\w-]+(?:\([^)]*\))?/g) || []).length;
  const tags = (s.replace(/\[[^\]]+\]|#[\w-]+|\.[\w-]+|::?[\w-]+(?:\([^)]*\))?/g, '').match(/\b[a-z][\w-]*\b/gi) || []).length;
  return ids * 10000 + (classes + attrs) * 100 + tags;
}
function stickZonePointerEvents(rules, state) {
  const matches = rules.filter(({ sel, body }) => {
    if (!/pointer-events\s*:/.test(body)) return false;
    const parts = sel.split(/\s+/);
    if (parts.at(-1) !== '.stick-zone') return false;
    const root = parts.filter((p) => p !== '.hud' && p !== '.stick-zone').join('');
    return [...root.matchAll(/(#[\w-]+|\[data-[\w-]+="[^"]*"\]|\.[\w-]+)/g)].every((m) => {
      const tok = m[1];
      if (tok === '#app' || tok === '.scene') return true;
      const attr = /^\[data-([\w-]+)="([^"]*)"\]$/.exec(tok);
      return attr && state[attr[1]] === attr[2];
    });
  });
  matches.sort((a, b) => specificity(a.sel) - specificity(b.sel) || a.order - b.order);
  const body = matches.at(-1)?.body || '';
  return (/pointer-events\s*:\s*none/.test(body) ? 'none' : /pointer-events\s*:\s*auto/.test(body) ? 'auto' : null);
}
const noop = () => {};
function mkCtx(log = []) {
  const grad = () => ({ addColorStop: noop });
  return new Proxy({ log, measureText: () => ({ width: 10 }), createPattern: () => ({}), createLinearGradient: grad, createRadialGradient: grad, translate: (x, y) => log.push(['t', x, y]), drawImage: (...a) => log.push(['i', ...a]), fillText: (t) => log.push(['text', t]) }, {
    get: (t, p) => (p in t ? t[p] : noop),
    set: (t, p, v) => { if (p === 'lineDashOffset') log.push(['ld', v]); t[p] = v; return true; },
  });
}
function withDoc(fn, minis = []) {
  const prev = globalThis.document;
  globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => mkCtx() }), querySelectorAll: () => minis };
  try { return fn(); } finally { globalThis.document = prev; }
}
const stillEnv = (reduced, motion) => ({ W: 320, H: 180, dpr: 1, ppu: 0.43, cam: { x: 0, y: 0, lastDx: 0, lastDy: -1 }, reduced: () => reduced, motionReduced: () => motion, still: () => reduced || motion, tier: () => 'low', pose: {} });

test('high-contrast ticket chip keeps a visible foam border', () => {
  const hc = css('tools.css').split('/* ── Preference effects')[1].split('/* shell additions')[0];
  assert.ok(hc.split('\n').find((l) => l.includes('.ticket-chip') && l.includes('border-color: var(--foam)')), 'ticket chip has foam border');
  const paper = hc.split('\n').find((l) => l.includes('.cand') && l.includes('border-color: var(--ink)'));
  assert.ok(paper && !paper.includes('.ticket-chip'), 'paper ink override must not hit ticket chip');
});

test('callsign validation errors announce once through #sr-alert, not inline role=alert too', () => {
  const html = joinUI.render({ layout: 'phone', callSign: 'Tester', ui: { callEdit: true, callDraft: 'bad!', callErr: 'Use only letters, numbers, spaces, _ - .' }, prefs: { sound: true, captions: true } });
  assert.match(html, /id="callsign-err"/); assert.doesNotMatch(html, /id="callsign-err"[^>]*role="alert"/);
  const prevDoc = globalThis.document, prevWin = globalThis.window, regions = { 'sr-alert': { textContent: '' }, 'sr-status': { textContent: '' } };
  globalThis.document = { getElementById: (id) => regions[id] || null }; globalThis.window = { setTimeout: (fn) => { fn(); return 0; } };
  try { joinUI.actions['join-use']({ ui: { callDraft: 'bad!', callErr: '' } }); assert.match(regions['sr-alert'].textContent, /^Use only|letters/); assert.equal(regions['sr-status'].textContent, ''); }
  finally { globalThis.document = prevDoc; globalThis.window = prevWin; }
});

test('Text size S/M/L uses rem scaling, preserves !important and scales chart headings', () => {
  const tools = css('tools.css'), app = css('app.css');
  assert.doesNotMatch(tools, /zoom:/);
  assert.match(tools, /html\[data-text="S"\] \{ font-size: 0\.9rem; \}/);
  assert.match(tools, /html\[data-text="L"\] \{ font-size: 1\.2rem; \}/);
  assert.doesNotMatch(app, /\.orient-main[^{]*\{[^}]*font-size:\s*14px/);
  const style = { values: { 'font-size': '14px' }, pri: { 'font-size': 'important' }, getPropertyValue(k) { return this.values[k] || ''; }, getPropertyPriority(k) { return this.pri[k] || ''; }, setProperty(k, v, p) { this.values[k] = v; this.pri[k] = p; } };
  remifyFontSizes([{ cssRules: [{ cssRules: [{ style }] }] }]);
  assert.equal(style.values['font-size'], '0.875rem', 'nested px font size rewritten to rem'); assert.equal(style.pri['font-size'], 'important', 'priority preserved');
  assert.match(tools, /\.chart-dialog \.sh-title \{ font-size: 1\.75rem; \}/); assert.match(tools, /\.chart-page \.sh-title \{ font-size: 1\.3125rem; \}/);
  const { adapter } = makeAdapter({ seed: 1 }); joinAdapter(adapter);
  for (const layout of ['phone', 'desktop']) {
    const sheet = { kind: 'chart', sel: 0, zoom: 1, panX: 0, panY: 0 };
    const html = chartUI.render({ data: DATA, layout, view: adapter.getView(), ui: {}, client: null, sheet }, sheet);
    assert.doesNotMatch(html, /style="font-size/, `${layout} chart heading uses CSS rem`);
  }
});

test('screen reader polite announcements queue and space at least 800ms apart', () => {
  const prevDoc = globalThis.document, prevWin = globalThis.window, status = { textContent: '' }, timers = [];
  globalThis.document = { getElementById: (id) => (id === 'sr-status' ? status : null) };
  globalThis.window = { setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; } };
  try {
    announce('First event.'); announce('Second event.'); assert.equal(timers.length, 1, 'second announcement waits');
    timers.shift().fn(); assert.equal(status.textContent, 'First event.');
    const gap = timers.shift(); assert.ok(gap.ms >= 800, `polite gap ${gap.ms}ms >= 800ms`);
    announce('First event.', false, true); assert.equal(timers.length, 0, 'quiet hint drops while polite queue active');
    gap.fn(); timers.shift().fn(); assert.equal(status.textContent, 'Second event.');
  } finally { globalThis.document = prevDoc; globalThis.window = prevWin; }
});

test('Crate radio cards use aria-checked only with one canonical CSS rule', () => {
  const { adapter } = makeAdapter({ seed: 1 }); joinAdapter(adapter);
  const app = { layout: 'phone', data: DATA, ui: { crateSel: 1 }, view: adapter.getView() };
  const html = crateUI.render(app, { data: { tier: 0, cards: [{ index: 0, stat: '0', rarity: 0, boost: 0.1 }, { index: 1, stat: '1', rarity: 1, boost: 0.2 }] } });
  assert.equal((html.match(/role="radio"/g) || []).length, 2); assert.doesNotMatch(html, /aria-pressed/); assert.match(html, /role="radio" aria-checked="true"/);
  assert.doesNotMatch(css('paper.css'), /pick-card\[aria-pressed/);
  assert.equal((css('paper.css').match(/\.pick-card\[aria-checked="true"\] \{/g) || []).length, 1);
  assert.equal((css('app.css').match(/\.pick-card\[aria-checked="true"\] \{/g) || []).length, 0, 'app.css does not duplicate rule');
});

test('Catch Card × is focusable and Space dismisses it unless a control owns the key', () => {
  const { adapter } = makeAdapter({ seed: 1 }); joinAdapter(adapter);
  const html = catchUI.render({ layout: 'phone', data: DATA, view: adapter.getView() }, { data: { speciesId: 0, weightHundredths: 500, valueCents: 1000 } });
  assert.doesNotMatch(html, /aria-label="Close Catch Card"[^>]*tabindex="-1"/); assert.match(html, /aria-label="Close Catch Card" data-fkey="catch-close"/);
  let clicked = 0, prevented = 0;
  const close = { click: () => { clicked += 1; } }, card = { querySelector: (s) => (s === '[data-act="close-dialog"]' ? close : null) };
  const doc = { querySelector: (s) => (s === '.dialog-root .catch-card' ? card : null) };
  const ev = (key, target = {}) => ({ key, repeat: false, target, preventDefault() { prevented += 1; } });
  assert.equal(catchUI.catchSpaceDismiss(ev(' ', { closest: () => null }), doc), true); assert.equal(clicked, 1); assert.equal(prevented, 1);
  assert.equal(catchUI.catchSpaceDismiss(ev(' ', { closest: (s) => s.includes('button') ? {} : null }), doc), false, 'focused button keeps native Space');
  assert.equal(clicked, 1); assert.equal(catchUI.catchSpaceDismiss(ev('Enter', {}), doc), false);
});

test('reduceMotion/reducedVisuals flags, settings copy and On-screen controls CSS', () => {
  const prevDoc = globalThis.document, html = { dataset: {} }, root = { dataset: {} };
  globalThis.document = { documentElement: html };
  try {
    const ctx = { root, prefs: { sound: true, captions: true, reduceMotion: false, reducedVisuals: false, leftHanded: false, textSize: 'M', highContrast: false, quality: 'auto', reelMode: 'hold', onscreen: false }, sound: { setPrefs() {} }, client: null };
    const apply = lifecycleMethods().applyPrefs;
    apply.call(ctx); assert.equal(html.dataset.motion, 'normal'); assert.equal(html.dataset.visuals, 'normal'); assert.equal(html.dataset.text, 'M'); assert.equal(root.dataset.onscreen, '0');
    ctx.prefs.reduceMotion = true; apply.call(ctx); assert.equal(html.dataset.motion, 'reduce'); assert.equal(html.dataset.visuals, 'normal');
    ctx.prefs.reduceMotion = false; ctx.prefs.reducedVisuals = true; ctx.prefs.textSize = 'L'; ctx.prefs.onscreen = true; apply.call(ctx);
    assert.equal(html.dataset.motion, 'normal'); assert.equal(html.dataset.visuals, 'reduce'); assert.equal(html.dataset.text, 'L'); assert.equal(root.dataset.onscreen, '1');
  } finally { globalThis.document = prevDoc; }
  const appRules = cssRules(css('app.css'));
  assert.match(css('app.css'), /#app\[data-onscreen="1"\] \.hud \.stick-zone \{ display: block; pointer-events: auto; \}/);
  assert.equal(stickZonePointerEvents(appRules, { onscreen: '1', fight: '0', device: 'desktop' }), 'auto', 'on-screen stick is draggable on desktop outside fights');
  assert.equal(stickZonePointerEvents(appRules, { onscreen: '1', fight: '1', device: 'desktop' }), 'none', 'fight keeps stick pass-through with On-screen controls on');
  assert.equal(stickZonePointerEvents(appRules, { onscreen: '0', fight: '1', device: 'phone' }), 'none', 'phone fights ignore the stick zone');
  const worldSrc = fs.readFileSync(new URL('../js/ui/render/world.js', import.meta.url), 'utf8');
  assert.match(worldSrc, /const reduced = \(\) => !!app\.prefs\.reducedVisuals;/);
  assert.match(worldSrc, /const motionReduced = \(\) => !!app\.prefs\.reduceMotion;/);
  assert.match(worldSrc, /const still = \(\) => reduced\(\) \|\| motionReduced\(\);/);
  const { adapter } = makeAdapter({ seed: 1 }); joinAdapter(adapter);
  const settingsHtml = settingsUI.render({ layout: 'phone', screen: 'world', callSign: 'Tester', prefs: { sound: true, ambient: true, captions: true, haptics: false, reduceMotion: false, reducedVisuals: false, leftHanded: false, reelMode: 'hold', stick: 'floating', textSize: 'M', highContrast: false, quality: 'auto', onscreen: false }, view: adapter.getView() }, {});
  assert.match(settingsHtml, /Shows the on-screen stick for mouse or keyboard play/); assert.doesNotMatch(settingsHtml, /stick stays off/);
});

test('On-screen controls lets mouse drag the stick zone only when enabled', () => {
  const prevDoc = globalThis.document, listeners = {};
  const base = { classList: { add() {}, remove() {} }, style: { left: '', top: '' }, getBoundingClientRect: () => ({ left: 0, top: 0, width: 112, height: 112 }) }, knob = { style: { transform: '' } };
  const zone = { style: {}, classList: { add() {}, remove() {} }, closest: (s) => (s.includes('stick-zone') ? zone : null), getBoundingClientRect: () => ({ left: 0, top: 300, width: 200, height: 200 }), querySelector: (s) => (s.includes('base') ? base : knob), setPointerCapture() {}, releasePointerCapture() {} };
  globalThis.document = { getElementById: () => null };
  try {
    const app = { root: { addEventListener: (t, fn) => { listeners[t] = fn; } }, hudRoot: { querySelector: () => zone }, screen: 'world', sheet: null, dialog: null, layout: 'phone', data: DATA, prefs: { stick: 'fixed', leftHanded: false, reelMode: 'hold', onscreen: false }, client: { getFightView: () => null, setMove() {} }, view: { cast: null, player: { x: 0, y: 0 } }, renderer: { getZoom: () => 3 }, invalidate() {} };
    createInput(app);
    const ev = () => ({ target: zone, pointerType: 'mouse', button: 0, pointerId: 1, clientX: 60, clientY: 60, preventDefault() {} });
    listeners.pointerdown(ev()); assert.equal(base.style.left, '', 'mouse ignores stick when off');
    app.prefs.onscreen = true; listeners.pointerdown(ev()); assert.ok(base.style.left, 'mouse drags stick when on');
  } finally { globalThis.document = prevDoc; }
});

test('HUD collision CSS keeps overlays clear across narrow, landscape, desktop and left-handed modes', () => {
  const hudCss = css('hud.css'), appCss = css('app.css'), toolsCss = css('tools.css'), responsiveCss = css('responsive.css');
  assert.match(hudCss, /\.hud--phone:has\(\.turn-banner\) \.orient-card, \.hud--phone:has\(\.turn-banner\) \.wake-chip \{ display: none !important; \}/);
  assert.match(hudCss, /\.hud:has\(\.phase-ribbon:not\(\[hidden\]\)\) \.turn-banner \{ display: none !important; \}/);
  assert.match(hudCss, /\.tag-receipt--desktop \{[^}]*right: 24px;[^}]*top: 92px;/); assert.match(appCss, /\.hud--desktop \.caption-line \{ bottom: 304px; left: 16px; \}/);
  assert.match(toolsCss, /\.screen\[data-hand="left"\] \.hud--desktop \.minimap-card \{ left: auto; right: 16px; \}/);
  assert.match(toolsCss, /\.screen\[data-hand="left"\] \.hud--phone \.s6-progress \{ left: calc\(var\(--g\) \+ 166px\); right: var\(--g\); \}/);
  assert.match(toolsCss, /\.screen\[data-hand="left"\] \.hud--phone \.caption-line \{ left: auto; right: var\(--g, 20px\); \}/);
  assert.doesNotMatch(appCss, /\.screen--narrow/, 'narrow cascade lives only in responsive.css');
  assert.match(responsiveCss, /\.screen--narrow \.hud--phone \{ --sat: max\(10px/); assert.match(responsiveCss, /\.screen--landscape \.turn-banner \{ top: 142px; \}/);
  assert.doesNotMatch(hudCss, /\.d-dial \.dial \{ --dial: 62px; \}/); assert.equal((toolsCss.match(/\.chart-head--phone \{ display: block; \}/g) || []).length, 1); assert.equal((toolsCss.match(/\.chart-body \.chart-map-wrap \{/g) || []).length, 1);
});

test('off-screen Wake pointer clamps inside the viewport and formats under 1 km in metres', () => {
  assert.equal(wakeDistanceLabel(320), '320 m'); assert.equal(wakeDistanceLabel(999), '999 m'); assert.equal(wakeDistanceLabel(1000), '1.0k'); assert.equal(wakeDistanceLabel(2474), '2.5k');
  const log = [], ctx = mkCtx(log);
  withDoc(() => createFleetLayer({ ...stillEnv(false, false), ctx }).drawOffscreenWake(ctx, { hotspot: { x: 9000, y: 9000 }, player: { x: 8600, y: 8600 }, phase: 'open' }));
  const [x, y] = log.find((l) => l[0] === 't').slice(1);
  assert.ok(x >= 36 && x <= 320 - 36 && y >= 36 && y <= 180 - 36, `pointer clamped at ${x},${y}`); assert.equal(log.find((l) => l[0] === 'text')[1], '566 m');
});

test('Reduce motion stops sea/Wake/minimap animation; reducedVisuals simplifies layers', () => {
  withDoc(() => {
    const log = [], ctx = mkCtx(log), sea = createSeaLayer({ ...stillEnv(false, true), ctx });
    sea.drawBase(ctx, 1000); const steady = JSON.stringify(log.filter((l) => l[0] === 't'));
    log.length = 0; sea.drawBase(ctx, 9000); assert.equal(JSON.stringify(log.filter((l) => l[0] === 't')), steady, 'sea waves static under Reduce motion');
    const rig = { data: { species: { structures: [{ kind: 'rig', x: 100, y: 100, r: 50 }] } } }, logs = [], c1 = mkCtx(logs);
    createSeaLayer({ ...stillEnv(false, false), ctx: c1 }).drawStructures(c1, rig, 1000); const glowCount = logs.filter((l) => l[0] === 'i').length;
    logs.length = 0; const c2 = mkCtx(logs); createSeaLayer({ ...stillEnv(true, false), ctx: c2 }).drawStructures(c2, rig, 1000);
    assert.ok(logs.filter((l) => l[0] === 'i').length < glowCount, 'reducedVisuals skips rig glow layer');
    const wlog = [], wctx = mkCtx(wlog), wake = createWakeLayer({ ...stillEnv(false, true), ctx: wctx });
    const view = { hotspot: { x: 100, y: 100, radius: 80, atollName: 'Tidebreaker' }, titan: { id: 0, name: 'The Commodore' }, phase: 'open', secondsToTurn: 60, wakeCrowd: 23, player: { taggedThisPeriod: false }, fight: null };
    wake.draw(wctx, view, 1000); const wSteady = JSON.stringify(wlog.filter((l) => l[0] === 't'));
    wlog.length = 0; wake.draw(wctx, view, 9000); assert.equal(JSON.stringify(wlog.filter((l) => l[0] === 't')), wSteady, 'Wake drift static under Reduce motion');
  }, []);
  const mlog = [], mctx = mkCtx(mlog), mini = createMiniLayer({ ...stillEnv(false, true), ctx: mctx });
  const view = { player: { x: 100, y: 100, moving: true, dirX: 1, dirY: 0, stationsVisited: [] }, hotspot: { x: 150, y: 150 }, phase: 'open' };
  withDoc(() => mini.draw(1000, { data: { atolls: [] }, client: { course: { x: 200, y: 200 }, pin: null } }, view), [{ width: 200, height: 200, getContext: () => mctx }]);
  const offsets = mlog.filter((l) => l[0] === 'ld').map((l) => l[1]);
  assert.ok(offsets.length > 0 && offsets.every((v) => v === 0), 'minimap dashes static under Reduce motion');
});
