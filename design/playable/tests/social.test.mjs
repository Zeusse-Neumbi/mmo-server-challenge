// PR 4 social regressions: Watch Standings, peer Titan tag fanfare and Log render.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DATA, makeAdapter, join } from './sim-helpers.mjs';
import { createWsAdapter } from '../js/sim/adapter.ws.js';
import { GameClient } from '../js/client.js';
import { handleSimEvent } from '../js/ui/events.js';
import * as logbook from '../js/ui/logbook.js';
import { Writer, frame, S_TITANS } from '../js/sim/wire.js';

const W = (fn) => { const w = new Writer(); fn(w); return w.out(); };
const sTitans = (kind, fn) => frame(S_TITANS, W((w) => { w.u8(1).u8(kind); fn(w); }));
class MockWS {
  constructor(url) { this.url = url; this.readyState = 0; this.sent = []; MockWS.last = this; }
  send(d) { this.sent.push(d instanceof Uint8Array ? d.slice() : new Uint8Array(d)); }
  close() {}
  open() { this.readyState = 1; if (this.onopen) this.onopen({}); }
  push(b) { const u = b instanceof Uint8Array ? b : new Uint8Array(b); this.onmessage({ data: u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) }); }
}

test('local adapter C_STANDINGS throttles rapid requests and invalidates logbook standings', () => {
  const { adapter } = makeAdapter({ seed: 1 }); join(adapter);
  const sent = []; const send = adapter.send.bind(adapter); adapter.send = (m) => { sent.push(m.type); return send(m); };
  const client = new GameClient({ adapter, data: DATA, callSign: 'Tester' });
  const invalidated = [];
  const app = { data: DATA, layout: 'phone', screen: 'world', view: client.view, ui: { logFilter: 'all' }, sheet: { kind: 'log', tab: 'titans' }, client, invalidate: (r) => invalidated.push(r) };
  client.subscribe((ev) => handleSimEvent(app, ev));
  assert.equal(client.standings, null);
  client.requestStandings(); client.requestStandings();
  assert.equal(sent.filter((t) => t === 'C_STANDINGS').length, 1, 'rapid reopen skips duplicate C_STANDINGS');
  assert.deepEqual(client.standings, { type: 'S_STANDINGS', entries: [{ callSign: 'Tester', rankIndex: 0, stamps: 0, points: 0, bestTitanWh: 0 }], yourRank: 1, totalWardens: 1 });
  assert.deepEqual(invalidated, ['S_STANDINGS']);
  assert.match(logbook.render(app, app.sheet), /Your watch rank: #1 of 1/);
});

test('S_REJECT C_STANDINGS RATE is silent', () => {
  const prevD = globalThis.document, prevW = globalThis.window;
  const regions = { 'sr-status': { textContent: '' }, 'sr-alert': { textContent: '' } };
  globalThis.document = { getElementById: (id) => regions[id] || null }; globalThis.window = { setTimeout: (fn) => { fn(); return 0; } };
  const calls = { toasts: [], sfx: [], haptics: [], invalids: [] };
  const app = { data: DATA, view: { tick: 0 }, ui: {}, toast: (...a) => calls.toasts.push(a), sfx: (x) => calls.sfx.push(x), haptic: (x) => calls.haptics.push(x), invalidate: (r) => calls.invalids.push(r) };
  try {
    handleSimEvent(app, { type: 'S_REJECT', op: 'C_STANDINGS', reason: 'RATE' });
    assert.deepEqual(calls, { toasts: [], sfx: [], haptics: [], invalids: [] });
    assert.equal(regions['sr-status'].textContent, ''); assert.equal(regions['sr-alert'].textContent, '');
  } finally { globalThis.document = prevD; globalThis.window = prevW; }
});

test('ws adapter encodes C_STANDINGS and enriches peer tag and standings events', () => {
  const adapter = createWsAdapter({ url: 'ws://test', data: DATA, callSign: 'Ada', WebSocketImpl: MockWS });
  const ws = MockWS.last, events = [], ctx = adapter.context;
  adapter.subscribe((e) => events.push(e));
  ws.open();
  adapter.send({ type: 'C_STANDINGS' });
  assert.deepEqual(Array.from(ws.sent.at(-1)), [3, 0, 0xb0, 1, 15]);
  ws.push(sTitans(24, (w) => w.u32(7).str('Mira').u8(2).u8(1).u32(500).u8(2).u32(4)));
  assert.deepEqual(events.at(-1), { type: 'S_TITAN_TAGGED_PEER', fromId: 7, callSign: 'Mira', titanId: 2, titanName: ctx.titans.find((t) => t.id === 2).name, band: 1, bandName: ctx.bands[1].name, weightHundredths: 500, atoll: 2, atollName: ctx.atollNames[2], period: 4 });
  ws.push(sTitans(24, (w) => w.u32(7).str('Mira').u8(2).u8(1).u32(500).u8(0xff).u32(4)));
  assert.equal(events.at(-1).atoll, null); assert.equal(events.at(-1).atollName, null);
  ws.push(sTitans(25, (w) => w.u8(2).str('Ada').u8(1).u16(2).u32(3).u32(1200).str('Bo').u8(0).u16(0).u32(0).u32(0).u16(2).u16(5)));
  assert.deepEqual(events.at(-1), { type: 'S_STANDINGS', entries: [{ callSign: 'Ada', rankIndex: 1, stamps: 2, points: 3, bestTitanWh: 1200 }, { callSign: 'Bo', rankIndex: 0, stamps: 0, points: 0, bestTitanWh: 0 }], yourRank: 2, totalWardens: 5 });
});

function peerHarness(fight) {
  const inserted = [], toasts = [], invalids = [];
  const feedEl = { insertAdjacentHTML: (_p, html) => inserted.push(html) };
  const app = {
    data: DATA, view: { tick: 42, titan: DATA.titans[0], hotspot: { atollIndex: 0 } }, ui: {},
    client: { feed: [], chat: [], fight }, lastFeedLine: null, hudEls: { 'radio-line': { textContent: '' }, 'radio-time': { textContent: '' } },
    sheet: { kind: 'radio', filter: 'all' }, overlayRoot: { querySelector: (s) => s === '.radio-feed' ? feedEl : null },
    toast: (t, kind) => toasts.push([t, kind]), invalidate: (r) => invalids.push(r),
  };
  return { app, inserted, toasts, invalids };
}

test('peer Titan tag always adds radio/feed line, toasts idle and stays quiet during a fight', () => {
  const ev = { type: 'S_TITAN_TAGGED_PEER', fromId: 7, callSign: 'Mira', titanId: 2, titanName: 'Old Perigee', band: 1, bandName: 'Trophy', weightHundredths: 500, atoll: 2, atollName: 'Siren Atoll', period: 4 };
  const text = 'Mira tagged Old Perigee (Trophy, 5.00 lb) at Siren Atoll!';
  const idle = peerHarness(null); handleSimEvent(idle.app, ev);
  assert.equal(idle.app.client.feed.length, 1);
  assert.deepEqual(idle.app.client.feed[0], { type: 'S_FEED', id: 'PEER_TAG', voice: 'Bureau', kind: 'bureau', text, tick: 42 });
  assert.equal(idle.app.lastFeedLine.text, text);
  assert.equal(idle.inserted.length, 1); assert.match(idle.inserted[0], /Mira tagged Old Perigee/);
  assert.deepEqual(idle.toasts, [[text, 'good']]);
  assert.equal(idle.invalids.length, 0, 'idle peer tag does not invalidate sheets');
  const fighting = peerHarness({}); handleSimEvent(fighting.app, ev);
  assert.equal(fighting.app.client.feed.length, 1); assert.equal(fighting.inserted.length, 1, 'radio line still appended');
  assert.equal(fighting.toasts.length, 0, 'no toast during an active fight');
  assert.equal(fighting.invalids.length, 0, 'fight DOM is not invalidated');
});

test('logbook renders top-5 watch standings with escaped call signs and handles null standings', () => {
  const { adapter } = makeAdapter({ seed: 1 }); join(adapter);
  const app = { data: DATA, layout: 'phone', screen: 'world', view: adapter.getView(), ui: { logFilter: 'all' }, sheet: { kind: 'log', tab: 'titans' }, client: { standings: null } };
  let html = logbook.render(app, { kind: 'log', tab: 'titans' });
  assert.match(html, /Watch Standings · Top 5/);
  assert.match(html, /Waiting for standings…/);
  app.client.standings = { entries: [{ callSign: '<b>Bad</b>', rankIndex: 3, stamps: 2, points: 4, bestTitanWh: 12345 }, { callSign: 'Bo', rankIndex: 0, stamps: 1, points: 1, bestTitanWh: 0 }], yourRank: 3, totalWardens: 7 };
  html = logbook.render(app, { kind: 'log', tab: 'titans' });
  assert.match(html, /Watch Standings · Top 5/); assert.match(html, /#1/); assert.match(html, /#2/);
  assert.match(html, /&lt;b&gt;Bad&lt;\/b&gt;/); assert.ok(!html.includes('<b>Bad</b>'));
  assert.match(html, /▲▲▲/); assert.match(html, /2 stamps · 4 pts · /); assert.match(html, /—/);
  assert.match(html, /Your watch rank: #3 of 7/);
});
