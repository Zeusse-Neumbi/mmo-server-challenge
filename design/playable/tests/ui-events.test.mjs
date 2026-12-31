// UI event side-effects regressions (live-region copy, Catch Card vs ribbon, Turn resets).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DATA } from './sim-helpers.mjs';
import { handleSimEvent } from '../js/ui/events.js';
import { announce } from '../js/ui/dom.js';

function harness({ phase = 'open', period = 0 } = {}) {
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  const regions = { 'sr-status': { textContent: '' }, 'sr-alert': { textContent: '' } };
  globalThis.document = { getElementById: (id) => regions[id] || null };
  globalThis.window = { setTimeout: (fn) => { fn(); return 0; } };
  const calls = { steps: [], sfx: [], toasts: [], ribbons: [], cards: [] };
  const app = {
    data: DATA, screen: 'world', orientation: { mask: 0, skipped: false },
    ui: { tbDraft: { atoll: 4, stake: 9 }, tbReview: true, tbEdit: true, tbResult: {} },
    pendingCards: [], trace: [],
    view: {
      phase, period, tick: 10, periodTick: 10, secondsToTurn: 50,
      titan: DATA.titans[0], hotspot: { x: 100, y: 100, atollIndex: 0 }, wakeCrowd: 12,
      player: { holdCount: 1, holdCap: 6, taggedThisPeriod: false },
      tidebook: { balanceTenths: 200, slip: null, candidates: [] },
    },
    markStep(i) { calls.steps.push(i); },
    sfx(n) { calls.sfx.push(n); },
    haptic() {},
    toast(t) { calls.toasts.push(t); },
    showRibbon(d, special = false, ms = 2200, deferred = false) { calls.ribbons.push({ d, special, ms, deferred }); },
    openCatchCard(d, special = false) { calls.cards.push({ d, special }); },
    invalidate() {},
  };
  return { app, calls, regions, restore() { globalThis.document = prevDoc; globalThis.window = prevWin; } };
}

const catchEv = (speciesId, extra = {}) => ({
  type: 'S_CAUGHT', speciesId, weightHundredths: 250, valueCents: 900, bountyCents: 0,
  holdCount: 1, holdCap: 6, band: 0, bandName: 'Ordinary', flags: {}, ...extra,
});

const species = DATA.species.species;
const epicId = species.findIndex((s) => s.rarity === 2 && s.price != null);
const legendId = species.findIndex((s) => s.rarity === 3 && s.price != null);

test('Epic catches stay in the ribbon; legendary catches open the Catch Card without duplicate live copy', () => {
  const h = harness();
  try {
    handleSimEvent(h.app, catchEv(epicId));
    assert.equal(h.calls.cards.length, 0, 'Epic catch does not open Catch Card');
    assert.equal(h.calls.ribbons.length, 1);
    assert.equal(h.calls.ribbons[0].special, false);
    assert.match(h.regions['sr-status'].textContent, /^Logged: /);

    h.regions['sr-status'].textContent = '';
    handleSimEvent(h.app, catchEv(legendId));
    assert.equal(h.calls.cards.length, 1, 'legendary catch opens Catch Card');
    assert.equal(h.calls.cards[0].special, true);
    assert.equal(h.regions['sr-status'].textContent, '', 'dialog content is not duplicated in the live region');
  } finally { h.restore(); }
});

test('a special catch during Last call defers to a ribbon and announces the logged catch', () => {
  const h = harness({ phase: 'lastcall' });
  try {
    handleSimEvent(h.app, catchEv(legendId, { flags: { first: true, personalBest: true } }));
    assert.equal(h.calls.cards.length, 0);
    assert.equal(h.app.pendingCards.length, 1);
    assert.equal(h.calls.ribbons.length, 1);
    assert.equal(h.calls.ribbons[0].special, true);
    assert.equal(h.calls.ribbons[0].deferred, true);
    assert.match(h.regions['sr-status'].textContent, /^Logged: /);
  } finally { h.restore(); }
});

test('a quiet hint announcement never overwrites an event announcement in the same tick', () => {
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  const queue = [];
  const regions = { 'sr-status': { textContent: '' }, 'sr-alert': { textContent: '' } };
  globalThis.document = { getElementById: (id) => regions[id] || null };
  globalThis.window = { setTimeout: (fn) => { queue.push(fn); return 0; } };
  try {
    announce('Logged: Cobia, 2.5 lb, $9. Hold 1 of 6.');
    announce('Tip 3 of 6: Read the tide. The tide turns in 0:42.', false, true);
    while (queue.length) queue.shift()();
    assert.match(regions['sr-status'].textContent, /^Logged: Cobia/);
    assert.equal(regions['sr-alert'].textContent, '');

    announce('Bite! Hook now.', true);
    announce('Tip 2 of 6: Catch. Bite! Tap Hook now.', false, true);
    while (queue.length) queue.shift()();
    assert.equal(regions['sr-alert'].textContent, 'Bite! Hook now.');
    assert.match(regions['sr-status'].textContent, /^Tip 2 of 6/);
  } finally {
    globalThis.document = prevDoc; globalThis.window = prevWin;
  }
});

test('tearing up a slip clears the stale pool glance', () => {
  const h = harness();
  try {
    h.app.glance = { period: 0, totalSlips: 1, split: [], asOfTick: 5 };
    handleSimEvent(h.app, { type: 'S_TIDE_TORN', period: 0, refundTenths: 90, balanceTenths: 200 });
    assert.equal(h.app.glance, null);
  } finally { h.restore(); }
});

test('the Hush + lock announce once, and a Turn resets the unsigned Tidebook draft', () => {
  const h = harness();
  try {
    handleSimEvent(h.app, { type: 'S_PHASE', phase: 'hush' });
    handleSimEvent(h.app, { type: 'S_TIDE_LOCKED', period: 0, hadSlip: true });
    assert.equal(h.regions['sr-status'].textContent, 'The Hush. Books closed. Slip locked. Tide turns in 10 seconds.');
    assert.equal(h.calls.sfx.filter((x) => x === 'lock').length, 1, 'one lock cue at the Hush');

    handleSimEvent(h.app, { type: 'S_TURN', period: 1, atollIndex: 2, titanId: 1 });
    assert.deepEqual(h.app.ui.tbDraft, { atoll: null, stake: 0 });
    assert.equal(h.app.ui.tbReview, false);
    assert.equal(h.app.ui.tbEdit, false);
    assert.equal(h.app.ui.tbResult, null);
    assert.ok(h.calls.steps.includes(2), 'first Turn completes the read-the-tide hint step');
  } finally { h.restore(); }
});

test('station discovery toasts the atoll and cash bonus', () => {
  const h = harness();
  try {
    handleSimEvent(h.app, { type: 'S_STATION_DISCOVERED', atoll: 2, period: 0, bonusCents: 1500, cashCents: 1500 });
    assert.equal(h.calls.toasts.at(-1), 'Discovered Siren Atoll · +$15');
    assert.equal(h.calls.sfx.at(-1), 'soft');
  } finally { h.restore(); }
});
