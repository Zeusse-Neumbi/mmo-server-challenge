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
  assert.match(html, /Showing 1 of 6\./);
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
  assert.match(html, /Titan hooks close at 0:50\./);
  assert.match(html, /Gold ring · 200 m\./);
  assert.doesNotMatch(html, /Wardens at the Wake · /);
  assert.doesNotMatch(html, /Tagged this tide/);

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
