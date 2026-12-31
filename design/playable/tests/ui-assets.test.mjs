// G1-5 regressions: sea patterns, fonts, marks, heading snap, Wake copy,
// render-state frame split and bot Turn reset.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA, makeAdapter, join, advanceTicks } from './sim-helpers.mjs';
import { GameClient } from '../js/client.js';
import { BOT_TUNING } from '../js/sim/bots.js';
import { CRESTS, TITAN_PATHS, crest, titanMark } from '../js/ui/marks.js';
import { renderBoot } from '../js/ui/boot.js';
import * as logbook from '../js/ui/logbook.js';
import { createSeaLayer } from '../js/ui/render/sea.js';
import { createFleetLayer } from '../js/ui/render/fleet.js';
import { drawPeerFx } from '../js/ui/render/peer-fx.js';
import { createWakeLayer } from '../js/ui/render/titans.js';
import { createMiniLayer } from '../js/ui/render/minimap.js';
const PLAYABLE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DESIGN = path.resolve(PLAYABLE, '..');
function fakeCtx(log = []) {
  let fill = null;
  const ctx = {
    log, createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }),
    createPattern: (tile, repeat) => { log.push(['createPattern', tile, repeat]); return { __pattern: true }; },
    measureText: () => ({ width: 10 }), fillText: (...a) => log.push(['fillText', ...a]),
    rotate: (a) => log.push(['rotate', a]), drawImage: (...a) => log.push(['drawImage', ...a]),
  };
  Object.defineProperty(ctx, 'fillStyle', { get: () => fill, set: (v) => { fill = v; log.push(['fillStyle', v]); } });
  for (const m of ['save', 'restore', 'scale', 'translate', 'beginPath', 'moveTo', 'lineTo', 'quadraticCurveTo', 'bezierCurveTo', 'arc', 'ellipse', 'closePath', 'fill', 'stroke', 'fillRect', 'clearRect', 'strokeRect', 'roundRect', 'setLineDash', 'rect', 'clip']) ctx[m] = () => {};
  return ctx;
}
function withDocument(fn, selectorEls = null) {
  const prev = globalThis.document;
  globalThis.document = {
    createElement: () => { const ctx = fakeCtx(); return { width: 1, height: 1, getContext: () => ctx }; },
    querySelectorAll: () => selectorEls || [],
  };
  try { return fn(); } finally { globalThis.document = prev; }
}
const lastRotate = (ctx) => ctx.log.filter((c) => c[0] === 'rotate').at(-1)[1];
test('sea contours and waves draw with CanvasPattern, not raw canvas fillStyle', () => {
  const ctx = fakeCtx();
  withDocument(() => {
    const sea = createSeaLayer({ W: 320, H: 180, ctx, dpr: 1, ppu: 0.43, cam: { x: 5, y: 7 }, reduced: () => true, tier: () => 'low' });
    sea.drawBase(ctx, 0);
  });
  const patterns = ctx.log.filter((c) => c[0] === 'createPattern');
  assert.equal(patterns.length, 3, 'contours + two wave tiles');
  assert.ok(patterns.every((p) => p[2] === 'repeat'));
  const fills = ctx.log.filter((c) => c[0] === 'fillStyle').map((c) => c[1]);
  assert.ok(fills.filter((v) => v && v.__pattern).length >= 3, 'pattern used as fillStyle');
  assert.ok(!fills.some((v) => v && typeof v.getContext === 'function'), 'no raw canvas fillStyle');
});
test('self-hosted fonts resolve under playable/fonts with no external URLs or prototype paths', () => {
  const tokens = fs.readFileSync(path.join(DESIGN, 'tokens.css'), 'utf8');
  assert.match(tokens, /@import url\("\.\/playable\/fonts\/fonts\.css"\)/);
  assert.match(tokens, /@import url\("\.\/playable\/fonts\/publicsans\.css"\)/);
  assert.doesNotMatch(tokens, /prototype\/fonts|https?:\/\//);
  const css = ['fonts/fonts.css', 'fonts/publicsans.css'].map((rel) => [rel, fs.readFileSync(path.join(PLAYABLE, rel), 'utf8')]);
  const allCss = css.map(([, s]) => s).join('\n');
  for (const family of ['Fraunces', 'Public Sans', 'IBM Plex Mono']) assert.match(allCss, new RegExp(`font-family: '${family}'`));
  for (const [rel, src] of css) {
    assert.ok(!/https?:\/\//.test(src), `${rel} has external URL`);
    for (const m of src.matchAll(/url\(([^)]+)\)/g)) {
      const file = path.resolve(path.dirname(path.join(PLAYABLE, rel)), m[1].replace(/['"]/g, ''));
      assert.ok(fs.existsSync(file), `${rel} missing ${m[1]}`);
      assert.equal(fs.readFileSync(file).subarray(0, 4).toString(), 'wOF2', `${m[1]} is woff2`);
    }
  }
  const html = fs.readFileSync(path.join(PLAYABLE, 'index.html'), 'utf8');
  assert.doesNotMatch(html, /prototype\/fonts|https?:\/\//);
  for (const m of html.matchAll(/href="(\.\/fonts\/[^"]+)"/g)) assert.ok(fs.existsSync(path.join(PLAYABLE, m[1])), `preload ${m[1]}`);
});
test('marks cover all 16 atoll crests and 6 Titan art keys; boot and Sea Life render art', () => {
  assert.deepEqual(Object.keys(CRESTS).sort(), DATA.atolls.map((a) => a.crest).sort());
  assert.deepEqual(Object.keys(TITAN_PATHS).sort(), DATA.titans.map((t) => t.art).sort());
  for (const a of DATA.atolls) assert.match(crest(a.crest), /^<svg class="crest /);
  for (const t of DATA.titans) assert.match(titanMark(t.art), /^<svg class="titan-mark /);
  assert.match(renderBoot(), /Tides<br>of Titans/);
  const { adapter } = makeAdapter({ seed: 1 });
  join(adapter);
  const app = { data: DATA, layout: 'phone', screen: 'world', view: adapter.getView(), client: null, ui: { logFilter: 'all' } };
  app.view.player.log.seen[0] = true;
  const html = logbook.render(app, { kind: 'log', tab: 'sealife' });
  assert.ok(html.includes(`aria-label="${DATA.species.species[0].name}"`), 'seen species uses fishSvg');
  assert.match(html, /<linearGradient/, 'full fish illustration');
  assert.match(html, /fill="#1d3a52"/, 'unseen silhouette fishSvg');
  assert.equal(logbook.render(app, { kind: 'log', tab: 'sealife' }), html, 'repeated Sea Life render HTML is stable (fish art IDs memoized)');
});
test('boat and minimap headings persist after stopping (dx/dy === 0)', () => {
  withDocument(() => {
    const cam = { x: 0, y: 0, lastDx: 0, lastDy: -1 };
    const fleet = createFleetLayer({ W: 320, H: 180, ppu: 0.43, cam, reduced: () => true, tier: () => 'high', pose: {} });
    const ctx = fakeCtx();
    const view = { bots: [], player: { x: 100, y: 100, moving: true, dirX: 0, dirY: -1 } };
    fleet.drawFleet(ctx, view, 0);
    const moving = lastRotate(ctx);
    view.player.moving = false; view.player.dirX = 0; view.player.dirY = 0;
    fleet.drawFleet(ctx, view, 0);
    assert.ok(Math.abs(moving + Math.PI / 2) < 1e-9);
    assert.ok(Math.abs(lastRotate(ctx) - moving) < 1e-9, 'player heading persists on stop');
    const bot = { id: 1, x: 100, y: 100, dx: 1, dy: 0, launch: 0, rank: 0, pennant: 0 };
    const bview = { bots: [bot], player: { x: 0, y: 0, moving: false, dirX: 0, dirY: 0 } };
    const ctx2 = fakeCtx();
    fleet.drawFleet(ctx2, bview, 0);
    assert.equal(ctx2.log.filter((c) => c[0] === 'rotate')[0][1], 0);
    bot.dx = 0; bot.dy = 0;
    const ctx3 = fakeCtx();
    fleet.drawFleet(ctx3, bview, 0);
    assert.equal(ctx3.log.filter((c) => c[0] === 'rotate')[0][1], 0, 'bot heading persists on stop');
  });
  const mini = fakeCtx();
  withDocument(() => {
    const cam = { lastDx: 0, lastDy: -1 };
    const layer = createMiniLayer({ W: 320, H: 180, ppu: 0.43, cam, reduced: () => true });
    const view = { player: { x: 100, y: 100, moving: true, dirX: 1, dirY: 0, stationsVisited: DATA.atolls.map(() => false) }, hotspot: { x: 200, y: 200 }, phase: 'open' };
    const app = { data: { atolls: DATA.atolls }, client: { course: null, pin: null } };
    layer.draw(1000, app, view);
    assert.equal(lastRotate(mini), 0);
    view.player.moving = false; view.player.dirX = 0; view.player.dirY = 0;
    layer.draw(1200, app, view);
    assert.equal(lastRotate(mini), 0, 'minimap heading persists on stop');
  }, [{ width: 200, height: 200, getContext: () => mini }]);
});
test('Wake banner reads player.taggedThisPeriod and formats the hush clock as 1:00', () => {
  const ctx = fakeCtx(), hushCtx = fakeCtx(), lastCtx = fakeCtx();
  withDocument(() => {
    const wake = createWakeLayer({ W: 320, H: 180, ppu: 0.43, cam: { x: 0, y: 0 }, reduced: () => true, tier: () => 'high' });
    const view = { hotspot: { x: 100, y: 100, radius: 80, wakeCastRadius: 112, atollName: 'Tidebreaker' }, titan: { id: 0, name: 'The Commodore' }, phase: 'open', wakeCloseTick: 1140, secondsToTurn: 60, wakeCrowd: 23, player: { taggedThisPeriod: true }, fight: null };
    wake.draw(ctx, view, 0);
    assert.ok(ctx.log.some((c) => c[0] === 'fillText' && c[1].includes('· TAGGED')));
    wake.draw(lastCtx, { ...view, periodTick: 1000, phase: 'hush', wakeCloseTick: 1140, player: { taggedThisPeriod: false } }, 0);
    assert.ok(lastCtx.log.some((c) => c[0] === 'fillText' && c[1].includes('THE WAKE · LAST CASTS')));
    assert.ok(!lastCtx.log.some((c) => c[0] === 'fillText' && c[1].includes('TITAN DIVING')));
    wake.draw(hushCtx, { ...view, periodTick: 1140, phase: 'hush', wakeCloseTick: 1140, player: { taggedThisPeriod: false } }, 0);
    assert.ok(hushCtx.log.some((c) => c[0] === 'fillText' && c[1].includes('Tide turns in 1:00')));
    assert.ok(hushCtx.log.some((c) => c[0] === 'fillText' && c[1].includes('THE HUSH · TITAN DIVING')));
    assert.ok(!hushCtx.log.some((c) => c[0] === 'fillText' && c[1].includes('0:60')));
  });
});
test('client.frame() uses lightweight render state instead of rebuilding view twice', () => {
  const { adapter } = makeAdapter({ seed: 1 });
  join(adapter);
  const client = new GameClient({ adapter, data: DATA, callSign: 'Tester' });
  client.setMove(1, 0);
  let builds = 0;
  const getView = adapter.getView.bind(adapter);
  adapter.getView = () => { builds += 1; return getView(); };
  const x0 = client.view.player.x;
  client.frame(50);
  assert.ok(builds <= 1, `buildView calls in one frame: ${builds}`);
  assert.ok(client.view.player.x > x0, 'lightweight state still advances player x');
});
test('station discovery emits S_STATION_DISCOVERED and refreshes the view once', () => {
  const { adapter } = makeAdapter({ seed: 1 });
  join(adapter);
  const client = new GameClient({ adapter, data: DATA, callSign: 'Tester' });
  const st = DATA.atolls.find((a) => a.index === 1);
  adapter.devSetPosition(st.cx + 160, st.cy);
  client.setMove(-1, 0);
  assert.equal(client.view.player.stationsVisited[1], false);
  let builds = 0;
  const getView = adapter.getView.bind(adapter);
  adapter.getView = () => { builds += 1; return getView(); };
  for (let i = 0; i < 10; i++) client.frame(50);
  assert.equal(adapter.devState().player.stationsVisited[1], true, 'adapter docked in tick path');
  assert.equal(client.view.player.stationsVisited[1], true, 'view stationsVisited updated');
  assert.equal(client.view.player.docked, true);
  assert.equal(builds, 1, 'only the S_STATION_DISCOVERED event refreshes the full view');
  const html = logbook.render({ data: DATA, layout: 'phone', view: client.view, client, ui: {} }, { kind: 'log', tab: 'stations' });
  assert.match(html, /Stations · Sixteen atolls\. Sixteen files\. 1 of 16 visited\./);
  assert.match(html, /first visit \+\$15/);
  assert.match(html, /Visit within 140 m to open the dossier \(\+\$15\)\./);
});
test('bot chasers clear dx/dy at Turn and reaction delay fits the 60 s tide', () => {
  assert.equal(BOT_TUNING.reactMaxS, 60);
  assert.equal(DATA.gameplay.bots.reactMaxS, 60);
  const { adapter } = makeAdapter({ seed: 1 });
  join(adapter);
  advanceTicks(adapter, 600);
  assert.ok(adapter.getView().bots.some((b) => b.kind === 'chaser' && (b.dx || b.dy)), 'chasers are sailing');
  advanceTicks(adapter, 600);
  const v = adapter.getView();
  assert.equal(v.tick, 1200);
  const waiting = v.bots.filter((b) => b.kind === 'chaser' && b._waitUntil > v.tick);
  assert.ok(waiting.length > 0);
  for (const b of waiting) { assert.equal(b.dx, 0); assert.equal(b.dy, 0); }
});

test('peer-fx draws subtle action hints for decoded act 1..4 and nothing at 0', () => {
  const calls = { arc: 0, stroke: 0, fill: 0 };
  const ctx = fakeCtx();
  for (const m of ['arc', 'stroke', 'fill']) ctx[m] = () => { calls[m] += 1; };
  drawPeerFx(ctx, { id: 1, act: 0 }, 100, 100, 0, 30, 1.5);
  assert.equal(calls.arc + calls.stroke + calls.fill, 0);
  for (const act of [1, 2, 3, 4]) {
    const before = calls.arc + calls.stroke + calls.fill;
    drawPeerFx(ctx, { id: act, act }, 100, 100, 0.4, 30, 1.5);
    assert.ok(calls.arc + calls.stroke + calls.fill > before, `act ${act} draws`);
    const stopped = { arc: 0, stroke: 0, fill: 0 }, sctx = fakeCtx();
    for (const m of ['arc', 'stroke', 'fill']) sctx[m] = () => { stopped[m] += 1; };
    drawPeerFx(sctx, { id: act, act }, 100, 100, 0.4, 30, 0);
    assert.ok(stopped.arc + stopped.stroke + stopped.fill > 0, `act ${act} static under reduced motion`);
    assert.ok(!ctx.log.some((c) => c[0] === 'rotate' && c[1] !== 0.4));
  }
});
