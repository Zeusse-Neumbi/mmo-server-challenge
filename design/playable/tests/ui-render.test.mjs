// Pure UI render + small DOM-helper regressions (Node has no browser DOM).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DATA, makeAdapter, join, advanceTicks } from './sim-helpers.mjs';
import { GameClient } from '../js/client.js';
import * as tidebook from '../js/ui/tidebook.js';
import * as logbook from '../js/ui/logbook.js';
import * as quartermaster from '../js/ui/quartermaster.js';
import * as forecast from '../js/ui/forecast.js';
import * as catchUI from '../js/ui/catch.js';
import * as hud from '../js/ui/hud.js';
import * as chart from '../js/ui/chart.js';
import * as joinScreen from '../js/ui/join.js';
import * as fightBar from '../js/ui/fight-bar.js';
import { lampwickArenaDim } from '../js/ui/render/world.js';
import { createSeaLayer } from '../js/ui/render/sea.js';
import { hintAnnounceKey } from '../js/ui/hint.js';
import { trapTab } from '../js/ui/dom.js';

function makeApp(adapter, client = null) {
  return {
    data: DATA, layout: 'phone', screen: 'world', view: adapter.getView(), client,
    glance: null, lastSlip: null, lastSell: null, lastBought: null, lastKept: null, tideResult: null,
    ui: { logFilter: 'all', tbDraft: null, tbReview: false, tbEdit: false, tbResult: null, crateSel: null },
    sheet: { kind: 'log', tab: 'titans' },
  };
}

test('Tidebook render uses the live tide number and Change slip refunds before re-signing', () => {
  const { adapter } = makeAdapter({ seed: 1 });
  join(adapter);
  const client = new GameClient({ adapter, data: DATA, callSign: 'Tester' });
  const app = makeApp(adapter, client);
  const cand = app.view.tidebook.candidates[0];
  assert.match(tidebook.render(app), /No chits on the Pool yet\./);
  client.signSlip(cand.atoll, 15);
  app.view = client.view;
  let html = tidebook.render(app);
  assert.match(html, /Tide 1/);
  assert.doesNotMatch(html, /4,104/);
  assert.match(html, /Staked 15 chits this session\./);

  tidebook.actions['tb-change'](app);
  app.view = client.view;
  assert.equal(app.view.tidebook.slip, null, 'slip cleared while editing');
  assert.equal(app.view.tidebook.balanceTenths, 200, 'escrowed stake refunded');
  assert.equal(app.ui.tbEdit, true);
  assert.deepEqual(app.ui.tbDraft, { atoll: cand.atoll, stake: 15 });
  html = tidebook.render(app);
  assert.match(html, /Review slip/);
  assert.doesNotMatch(html, /data-act="tb-review"[^>]*disabled/);

  assert.equal(client.signedPeriods.has(0), false, 'tear-up clears client settlement tracking');
  client.signSlip(cand.atoll, 15);
  app.view = client.view;
  assert.equal(app.view.tidebook.balanceTenths, 50);
});

test('signed Tidebook receipt has a 1-tap Set course that routes to the picked atoll', () => {
  const { adapter } = makeAdapter({ seed: DATA.gameplay.demoSeed });
  join(adapter);
  const client = new GameClient({ adapter, data: DATA, callSign: 'Tester' });
  const app = makeApp(adapter, client);
  const cand = app.view.tidebook.candidates[0];
  client.signSlip(cand.atoll, 5);
  app.view = client.view;
  app.closeSheet = () => {}; app.toast = () => {};
  const html = tidebook.render(app);
  assert.match(html, /data-act="tb-course"/);
  assert.match(html, new RegExp(`data-atoll="${cand.atoll}"`));
  assert.match(html, />Set course</);
  tidebook.actions['tb-course'](app, { dataset: { atoll: String(cand.atoll) } });
  assert.equal(client.course && client.course.atollIndex, cand.atoll);
  app.glance = { period: 0, totalSlips: 1, split: [], asOfTick: 1 };
  tidebook.actions['tb-tear'](app);
  assert.equal(app.glance, null, 'tear-up clears stale glance');
});

test('void settlement result headline says called off, not missed', () => {
  const { adapter } = makeAdapter({ seed: 1 });
  join(adapter);
  const app = makeApp(adapter);
  app.ui.tbResult = { period: 0, hadSlip: true, outcome: 'void', pickAtoll: 5, newAtoll: 2, stake: 10, stakeTenths: 100, returnTenths: 100, balanceTenths: 200, courtesy: false, courtesyTenths: 0, creditTenths: 100 };
  const html = tidebook.render(app);
  assert.match(html, /Tide called off/); assert.match(html, /Called off\./);
  assert.doesNotMatch(html, /Missed\.|Turn settled/);
});

test('Captain Log names the current Titan on join, then each surfaced Titan after the Turn', () => {
  const { adapter } = makeAdapter({ seed: 1 });
  join(adapter);
  const app = makeApp(adapter);
  let html = logbook.render(app, { kind: 'log', tab: 'titans' });
  assert.match(html, /The Commodore/);
  assert.match(html, /Surfaces on tide 2 of 6/);
  assert.doesNotMatch(html, /Surfaces on tide 1 of 6/);

  app.ui.logFilter = 'unrecorded';
  html = logbook.render(app, { kind: 'log', tab: 'titans' });
  assert.match(html, /Showing 5 of 6\./);
  app.ui.logFilter = 'stamped';
  html = logbook.render(app, { kind: 'log', tab: 'titans' });
  assert.match(html, /Showing 0 of 6\./);
  const emptyLog = { ...app.view.player.log, titanSighted: app.view.player.log.titanSighted.map(() => false), titanLandings: app.view.player.log.titanLandings.map(() => 0), titanStamps: app.view.player.log.titanStamps.map(() => [false, false, false]) };
  html = logbook.render({ ...app, view: { ...app.view, player: { ...app.view.player, log: emptyLog } } }, { kind: 'log', tab: 'titans' });
  assert.match(html, /Showing 0 of 6\./);
  assert.match(html, /No entries match these filters\./);
  assert.match(html, /Clear filters/);
  app.ui.logFilter = 'all';

  advanceTicks(adapter, 1200);
  app.view = adapter.getView();
  html = logbook.render(app, { kind: 'log', tab: 'titans' });
  assert.match(html, /Old Perigee/);
  assert.doesNotMatch(html, /Surfaces on tide 2 of 6/);
  assert.match(html, /Surfaces on tide 3 of 6/);
});

test('Quartermaster renders live soft-pity crate odds and all six gear skills before upgrades', () => {
  const { adapter } = makeAdapter({ seed: 1 });
  join(adapter);
  adapter.devState().crates.sinceEpic[0] = 9;
  const app = makeApp(adapter);
  app.view = adapter.getView();
  let html = quartermaster.render(app, { kind: 'quartermaster', tab: 'crates' });
  assert.match(html, /Common 44% · Rare 22% · Epic 34% · Legendary 0%/);
  assert.match(html, /Epic or better: 34%/);
  html = quartermaster.render(app, { kind: 'quartermaster', tab: 'gear' });
  assert.equal((html.match(/class="gear-row"/g) || []).length, 6);
  assert.match(html, /No upgrades yet/);
  assert.match(html, /Reel Speed/);
  assert.match(html, /Bite Speed/);
});

test('Tidebook footer and Log show the same staked total for an open slip', () => {
  const { adapter } = makeAdapter({ seed: 1 });
  join(adapter);
  const app = makeApp(adapter);
  const cand = app.view.tidebook.candidates[0];
  adapter.send({ type: 'C_TIDE_SIGN', atoll: cand.atoll, stake: 5 });
  app.view = adapter.getView();
  assert.match(tidebook.render(app), /Staked 5 chits this session\./);
  const logHtml = logbook.render(app, { kind: 'log', tab: 'tidebook' });
  assert.match(logHtml, /<em>Staked this session<\/em><b>5 chits<\/b>/);
});

test('Tide Forecast shows the hook rule, gated crowd line and tagged state', () => {
  const { adapter } = makeAdapter({ seed: 1 });
  join(adapter);
  const app = makeApp(adapter);
  let html = forecast.render(app);
  assert.match(html, /Titan hooks close at 0:57\./);
  assert.match(html, /Tidebook books close at 0:50/);
  assert.match(html, /200 m Wake · 280 m cast ring\./);
  assert.doesNotMatch(html, /Wardens at the Wake · /);
  assert.doesNotMatch(html, /Tagged this tide/);

  // Last casts (1000..1139) keep the Wake live; only from wake close (1140) is it quiet.
  app.view = { ...app.view, phase: 'hush', periodTick: 1050, wakeCloseTick: 1140 };
  html = forecast.render(app);
  assert.match(html, /THE WAKE · LAST CASTS/);
  assert.doesNotMatch(html, /Wake is quiet/);
  app.view = { ...app.view, periodTick: 1140 };
  html = forecast.render(app);
  assert.match(html, /The Hush — the Wake is quiet\./);
  app.view = adapter.getView();

  const hs = app.view.hotspot;
  adapter.devSetPosition(hs.x + 20, hs.y + 20);
  app.view = adapter.getView();
  html = forecast.render(app);
  assert.match(html, new RegExp(`${app.view.wakeCrowd} Wardens at the Wake · `));

  adapter.devState().player.taggedPeriods.push(0);
  app.view = adapter.getView();
  html = forecast.render(app);
  assert.match(html, /Tagged this tide<\/b> — ordinary fishing at the Wake\./);
});

test('Catch Card shows at most one record tag, in priority order, and Epic fish use the ribbon', () => {
  const { adapter } = makeAdapter({ seed: 1 });
  join(adapter);
  const app = makeApp(adapter);
  const tagTexts = (html) => [...html.matchAll(/class="tag tag--(?:kelp|brass|red)">([^<]+)</g)].map((m) => m[1]);
  const species = DATA.species.species;
  const epicId = species.findIndex((s) => s.rarity === 2 && s.price != null);
  const legendId = species.findIndex((s) => s.rarity === 3 && s.price != null);
  assert.ok(epicId >= 0 && legendId >= 0);

  const base = { weightHundredths: 500, valueCents: 1000, holdCount: 1, holdCap: 6 };
  let html = catchUI.render(app, { data: { ...base, speciesId: epicId, flags: {}, band: 0 } });
  assert.doesNotMatch(html, /stamp--kelp">(?:New|Best|Record|Trophy)/);
  assert.match(html, /stamp--kelp">Logged</);
  assert.deepEqual(tagTexts(html), []);

  html = catchUI.render(app, { data: { ...base, speciesId: legendId, flags: {}, band: 0 } });
  assert.deepEqual(tagTexts(html), ['Legendary']);

  html = catchUI.render(app, { data: { ...base, speciesId: legendId, flags: { first: true, personalBest: true, record: true }, band: 2 } });
  assert.deepEqual(tagTexts(html), ['New species']);
  assert.match(html, /stamp--kelp">New</);

  html = catchUI.render(app, { data: { ...base, speciesId: epicId, flags: { personalBest: true, trophy: true }, band: 1 } });
  assert.deepEqual(tagTexts(html), ['Trophy']);
  assert.match(html, /stamp--kelp">Trophy</);
});

test('hint announcements ignore ticking numbers and compass drift', () => {
  const a = { step: 2, title: 'Read the tide', text: 'The tide turns in 0:57. A Titan is up at Tidebreaker, 2474 m S. Open Chart and Set course.' };
  const b = { ...a, text: 'The tide turns in 0:52. A Titan is up at Tidebreaker, 2200 m SW. Open Chart and Set course.' };
  assert.equal(hintAnnounceKey(a), hintAnnounceKey(b));
  assert.notEqual(hintAnnounceKey(a), hintAnnounceKey({ ...a, step: 3, title: 'Titan' }));
  assert.notEqual(hintAnnounceKey(a), hintAnnounceKey({ ...a, text: 'The tide turns in 0:57. The Hush — the tide turns in 0:57.' }));
});

test('fight bar replaces the static band meter in both HUD shells and exposes live parts', () => {
  for (const layout of ['phone', 'desktop']) {
    const html = hud.hudRootHtml({ layout, preferences: {} });
    assert.match(html, /data-hud="fight-bar"/, `${layout} mounts the fight bar`);
    assert.match(html, new RegExp(`fight-bar--${layout}`), `${layout} variant`);
    assert.doesNotMatch(html, /band-meter/, `${layout} drops the static band meter`);
  }
  const markup = fightBar.fightBarHtml('phone');
  for (const part of ['window', 'fish', 'progress', 'tick-55', 'tick-80', 'pause', 'leap', 'state']) {
    assert.match(markup, new RegExp(`data-fb="${part}"`), `fight bar part: ${part}`);
  }
  assert.match(markup, /data-fb="tick-55"[^>]*style="bottom:55%"/);
  assert.match(markup, /data-fb="tick-80"[^>]*style="bottom:80%"/);
  assert.match(markup, /data-fb="pause"[^>]*>…</);
  assert.match(markup, /data-fb="leap"[^>]*>LEAP!</);
});

test('fight bar model tracks catch window, fish, phase ticks and inside/snapping', () => {
  const fv = {
    bar: 0.3, h: 0.25, fish: 0.7, vel: 0.05, progress: 0.62, inside: true,
    phaseCount: 2, isTitan: true, paused: false, leapTelegraph: false, toggleReel: false, pressed: false,
  };
  const m = fightBar.fightBarModel(fv);
  assert.equal(m.windowTopPct, 45);
  assert.equal(m.windowHPct, 25);
  assert.equal(m.fishTopPct, 30);
  assert.equal(m.progressPct, 62);
  assert.equal(m.state, 'Taut');
  assert.equal(m.inside, true);
  assert.equal(m.snapping, false);
  assert.deepEqual(m.ticks.map((t) => [t.pct, t.visible, t.passed]), [[55, true, true], [80, false, false]]);

  const out = fightBar.fightBarModel({ ...fv, inside: false, progress: 0.82, phaseCount: 3, vel: -0.05 });
  assert.equal(out.state, 'Snapping!');
  assert.equal(out.snapping, true);
  assert.ok(out.lean < 0, 'vel leans the fish marker');
  assert.deepEqual(out.ticks.map((t) => [t.pct, t.visible, t.passed]), [[55, true, true], [80, true, true]]);

  const slack = fightBar.fightBarModel({ ...fv, toggleReel: true, pressed: false });
  assert.equal(slack.state, 'Slack');
  assert.equal(slack.slack, true);
});

test('fight bar model carries The Comma pause and Jumper LEAP cues', () => {
  const base = {
    bar: 0.4, h: 0.2, fish: 0.5, vel: 0, progress: 0.55, inside: true,
    phaseCount: 2, phaseIndex: 1, isTitan: true, toggleReel: false, pressed: false,
  };
  const pause = fightBar.fightBarModel({ ...base, heroName: 'The Comma', paused: true, pauseTicksLeft: 42 });
  assert.equal(pause.paused, true);
  assert.match(pause.ariaLabel, /Paused/);
  const leap = fightBar.fightBarModel({ ...base, heroName: 'Old Perigee', leapTelegraph: true });
  assert.equal(leap.leap, true);
  assert.match(leap.ariaLabel, /Leap incoming/);
});

function fakeFightBarRoot() {
  const mk = () => {
    const classes = new Set();
    return {
      hidden: false, textContent: '',
      style: { props: {}, setProperty(k, v) { this.props[k] = v; } },
      classList: { toggle(c, on) { if (on) classes.add(c); else classes.delete(c); }, contains(c) { return classes.has(c); } },
      classes,
    };
  };
  const els = {
    window: mk(), fish: mk(), progress: mk(), 'tick-55': mk(), 'tick-80': mk(),
    pause: mk(), leap: mk(), state: mk(),
  };
  const root = mk();
  root.hidden = true;
  root.attrs = {};
  root.setAttribute = (k, v) => { root.attrs[k] = v; };
  root.querySelector = (sel) => {
    const match = /data-fb="([^"]+)"/.exec(sel);
    return match ? els[match[1]] || null : null;
  };
  return { root, els };
}

test('updateFightBar patches live positions, phase ticks and pause/leap/snapping states', () => {
  const { root, els } = fakeFightBarRoot();
  const app = { hudEls: { 'fight-bar': root } };
  const fv = {
    bar: 0.3, h: 0.25, fish: 0.7, vel: -0.04, progress: 0.62, inside: true,
    phaseCount: 2, isTitan: true, paused: false, leapTelegraph: false, toggleReel: false, pressed: false,
  };
  fightBar.updateFightBar(app, fv);
  assert.equal(root.hidden, false);
  assert.equal(els.window.style.top, '45%');
  assert.equal(els.window.style.height, '25%');
  assert.equal(els.fish.style.top, '30%');
  assert.ok(Number(els.fish.style.props['--fb-lean']) < 0);
  assert.equal(els.progress.style.height, '62%');
  assert.equal(els['tick-55'].hidden, false);
  assert.equal(els['tick-55'].classes.has('is-passed'), true);
  assert.equal(els['tick-80'].hidden, true);
  assert.equal(els.pause.hidden, true);
  assert.equal(els.leap.hidden, true);
  assert.equal(els.state.textContent, 'Taut');
  assert.equal(root.classes.has('is-inside'), true);
  assert.equal(root.classes.has('is-titan'), true);

  fightBar.updateFightBar(app, { ...fv, inside: false, paused: true, leapTelegraph: true, phaseCount: 3, progress: 0.82 });
  assert.equal(root.classes.has('is-snapping'), true);
  assert.equal(root.classes.has('is-paused'), true);
  assert.equal(root.classes.has('is-leap'), true);
  assert.equal(els.pause.hidden, false);
  assert.equal(els.leap.hidden, false);
  assert.equal(els.state.textContent, 'Snapping!');
  assert.equal(els['tick-80'].hidden, false);
  assert.equal(els['tick-80'].classes.has('is-passed'), true);
  assert.match(root.attrs['aria-label'], /Snapping!/);

  fightBar.updateFightBar(app, null);
  assert.equal(root.hidden, true);
});

test('Lampwick phase-2 dim paints the arena canvas only and never the HUD', () => {
  const appFor = (fv) => ({ data: DATA, client: { getFightView: () => fv } });
  const lampwick = { isTitan: true, titanId: 4, heroName: 'The Lampwick', phaseIndex: 1 };
  assert.equal(lampwickArenaDim(appFor(lampwick)), 1, 'phase 2 active');
  assert.equal(lampwickArenaDim(appFor({ ...lampwick, phaseIndex: 0 })), 0, 'phase 1 not dimmed');
  assert.equal(lampwickArenaDim(appFor({ isTitan: true, titanId: 0, heroName: 'The Commodore', phaseIndex: 1 })), 0, 'other Titans not dimmed');
  assert.equal(lampwickArenaDim({ data: DATA, client: null }), 0, 'no fight no dim');

  const calls = [];
  const ctx = {
    save() { calls.push('save'); },
    restore() { calls.push('restore'); },
    fillRect(...args) { calls.push(['rect', ...args]); },
    set fillStyle(v) { calls.push(['style', v]); },
  };
  const sea = createSeaLayer({ W: 320, H: 180 });
  sea.drawArenaDim(ctx, 0);
  assert.equal(calls.length, 0, 'zero dim is a no-op');
  sea.drawArenaDim(ctx, 1);
  assert.deepEqual(calls.find((c) => c[0] === 'rect'), ['rect', 0, 0, 320, 180]);
  assert.ok(calls.some((c) => c[0] === 'style' && /^rgba\(2, 10, 14, 0\.360\)$/.test(c[1])));
  const phoneHtml = hud.hudRootHtml({ layout: 'phone', preferences: {} });
  assert.match(phoneHtml, /hud--phone/);
  assert.doesNotMatch(phoneHtml, /arena-dim|screen-dim/);
});

test('trapTab wraps from non-tabbable modal titles in both directions', () => {
  const prevDoc = globalThis.document;
  try {
    const mk = (name) => ({ name, focused: false, getAttribute: () => null, offsetParent: {}, getClientRects: () => [{}], focus() { globalThis.document.activeElement = this; this.focused = true; } });
    const first = mk('first'), last = mk('last'), title = mk('title');
    const list = [first, last];
    const root = { contains: (el) => el === title || list.includes(el), querySelectorAll: () => list };
    globalThis.document = { activeElement: title };
    let prevented = 0;
    const ev = (shiftKey) => ({ key: 'Tab', shiftKey, preventDefault: () => { prevented += 1; } });
    assert.equal(trapTab(ev(true), root), true);
    assert.equal(globalThis.document.activeElement, last);
    assert.equal(prevented, 1);
    globalThis.document.activeElement = title;
    assert.equal(trapTab(ev(false), root), true);
    assert.equal(globalThis.document.activeElement, first);
    globalThis.document.activeElement = first;
    assert.equal(trapTab(ev(false), root), false, 'normal interior tab is not intercepted');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Chart, Join, Log Stations and Landing Book support all 16 stations', () => {
  const { adapter } = makeAdapter({ seed: DATA.gameplay.demoSeed });
  join(adapter);
  const app = makeApp(adapter);
  app.sheet = { kind: 'chart', sel: 15, zoom: 1 };
  let html = chart.render(app, app.sheet);
  for (const a of DATA.atolls) assert.ok(html.includes(a.name), `chart names ${a.name}`);
  assert.equal((html.match(/class="atoll-hit/g) || []).length, 16);
  assert.match(html, /REF 16\/16/);
  assert.match(html, /SIXTEEN REEFS/);
  const joinHtml = joinScreen.render({ layout: 'phone', callSign: 'Tester', ui: { callEdit: false }, prefs: { sound: true, captions: true } });
  assert.match(joinHtml, /The Sixteen Reefs/);
  assert.doesNotMatch(joinHtml, /Nine Reefs/);
  html = logbook.render(app, { kind: 'log', tab: 'stations' });
  assert.match(html, /Stations · Sixteen atolls\. Sixteen files\. 1 of 16 visited\./);
  assert.equal((html.match(/class="station-card/g) || []).length, 16);
  assert.match(html, /Abyssal Gate/);
  html = logbook.render(app, { kind: 'log', tab: 'tidebook' });
  assert.equal((html.match(/class="landing-row/g) || []).length, 16);
  assert.match(html, /Abyssal Gate/);
});
