// Real-browser E2E playtest for the standalone playable slice.
// Serves design/ locally, drives headless Chrome over CDP (no dependencies), runs the full
// human loop across every viewport/handedness config, asserts zero console/network/font
// errors and zero HUD overlaps, and saves screenshots for visual inspection.
// Run: node design/playable/tests/e2e_playtest.mjs
// Env: CHROME_BIN (default google-chrome), E2E_OUT (default /tmp/opencode/titans-e2e)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DESIGN_DIR = path.dirname(ROOT);
const OUT_DIR = process.env.E2E_OUT || '/tmp/opencode/titans-e2e';
const CHROME = process.env.CHROME_BIN || 'google-chrome';
const SEED = 45;
const FONT_FAMILIES = ['Fraunces', 'Public Sans', 'IBM Plex Mono'];
const CONFIGS = [
  { name: 'desktop-1440x900', width: 1440, height: 900, mobile: false, left: false, lampwick: true, settings: true },
  { name: 'phone-390x844', width: 390, height: 844, mobile: true, left: false, lampwick: true, pan: true, touch: true },
  { name: 'narrow-320x568', width: 320, height: 568, mobile: true, left: false },
  { name: 'landscape-844x390', width: 844, height: 390, mobile: true, left: false },
  { name: 'left-handed-390x844', width: 390, height: 844, mobile: true, left: true, toggleLeft: true },
];
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function assert(cond, msg) { if (!cond) throw new Error(msg); }
function eq(actual, expected, msg) { if (actual !== expected) throw new Error(`${msg}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`); }
function startServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    const file = path.resolve(DESIGN_DIR, urlPath.replace(/^\/+/, '') || 'index.html');
    const target = urlPath.endsWith('/') ? path.join(file, 'index.html') : file;
    if (!target.startsWith(DESIGN_DIR)) { res.writeHead(403).end(); return; }
    fs.readFile(target, (err, body) => {
      if (err) { res.writeHead(404).end('not found'); return; }
      res.writeHead(200, { 'content-type': MIME[path.extname(target)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(body);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port })));
}
function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer(); s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}
async function launchChrome() {
  const port = await freePort();
  const profile = fs.mkdtempSync(path.join('/tmp/opencode', 'titans-e2e-chrome-'));
  // Synth touch from CDP does not grant user activation; allow the test's audio unlock like a real gesture.
  const args = ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--disable-background-timer-throttling', '--autoplay-policy=no-user-gesture-required', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'];
  const proc = spawn(CHROME, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = ''; proc.stderr.on('data', (d) => { stderr += d; });
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/json/version`); if (r.ok) return { proc, port, profile }; } catch { /* retry */ }
    await sleep(100);
  }
  proc.kill('SIGKILL'); throw new Error(`Chrome did not start (${CHROME}): ${stderr.slice(-500)}`);
}
class Page {
  constructor(wsUrl) { this.ws = new WebSocket(wsUrl); this.id = 0; this.pending = new Map(); this.handlers = []; this.events = null; }
  async open() {
    await new Promise((resolve, reject) => { this.ws.onopen = resolve; this.ws.onerror = reject; });
    this.ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.id && this.pending.has(d.id)) { const p = this.pending.get(d.id); this.pending.delete(d.id); d.error ? p.reject(new Error(JSON.stringify(d.error))) : p.resolve(d.result); return; }
      for (const h of this.handlers) h(d);
    };
  }
  send(method, params = {}) { return new Promise((resolve, reject) => { const id = ++this.id; this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`page eval failed: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
    return r.result.value;
  }
  async waitFor(expression, label, timeout = 8000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) { if (await this.eval(`!!(${expression})`)) return; await sleep(40); }
    throw new Error(`timeout waiting for ${label || expression}`);
  }
}
const PAGE_HELPERS = `(() => {
  const A = () => window.__oott.app, V = () => window.__oott.view, C = () => window.__oott.client;
  const visible = (e) => {
    const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
    const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight && e.getClientRects().length > 0;
  };
  const H = {
    paint(ms = 16) { const a = A(); a.view = a.client.view; a._lastHudAt = -1e9; a.pulse(performance.now()); if (a.renderer) a.renderer.render(performance.now(), ms); return a.view; },
    frame(ms = 50, render = true) { const a = A(); a.client.frame(ms); a.view = a.client.view; a._lastHudAt = -1e9; a.pulse(performance.now()); if (render && a.renderer) a.renderer.render(performance.now(), ms); return a.client.view; },
    advance(ticks) { window.__oott.advance(ticks); return V(); },
    advanceUntil(pred, chunk = 20, max = 20000) {
      const f = new Function('v', 'c', 'return (' + pred + ')(v, c)');
      for (let n = 0; n <= max; n += chunk) { window.__oott.advance(chunk); if (f(V(), C())) return n + chunk; }
      throw new Error('advanceUntil timeout: ' + pred);
    },
    point(sel) {
      const shown = (e) => { const cs = getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden' && e.getClientRects().length > 0 && e.getBoundingClientRect().width > 1 && e.getBoundingClientRect().height > 1; };
      const hit = (e) => { const r = e.getBoundingClientRect(); const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return h && (h === e || e.contains(h)); };
      const all = [...document.querySelectorAll(sel)].filter(shown);
      const e = all.find((n) => visible(n) && hit(n)) || all.find(visible) || all[0];
      if (!e) throw new Error('no visible element: ' + sel);
      if (!visible(e) || !hit(e)) { e.scrollIntoView({ block: 'center', inline: 'center' }); if (!hit(e)) throw new Error('element covered: ' + sel); }
      const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
    },
    rect(sel) {
      const e = [...document.querySelectorAll(sel)].find(visible); if (!e) throw new Error('no visible element: ' + sel);
      const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height };
    },
    overlaps() {
      const sels = ['#hud button', '#hud .radio-strip', '#hud .wake-chip-desktop', '#hud .s6-progress', '#hud .s6-readout', '#hud .phase-ribbon', '#hud .orient-card', '#hud .turn-banner'];
      const els = [...new Set(sels.flatMap((s) => [...document.querySelectorAll(s)]))].filter(visible), out = [];
      for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
        const a = els[i], b = els[j]; if (a.contains(b) || b.contains(a)) continue;
        const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
        const ox = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), oy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (ox > 1 && oy > 1) out.push({ a: a.dataset.hud || a.dataset.act || a.className, b: b.dataset.hud || b.dataset.act || b.className, ox: Math.round(ox), oy: Math.round(oy) });
      }
      return out;
    },
    startFight() { H.fight = { pt: H.point('[data-hud="primary"]'), last: false, frames: 0, maxPhase: 0, phases: [], pausedSeen: 0, presses: 0 }; return H.fight.pt; },
    press(down) {
      const f = H.fight; if (!f || f.last === down) return;
      const el = [...document.querySelectorAll('[data-hud="primary"]')].find(visible) || document.querySelector('[data-hud="primary"]');
      el.dispatchEvent(new PointerEvent(down ? 'pointerdown' : 'pointerup', { bubbles: true, cancelable: true, pointerType: 'mouse', button: 0, buttons: down ? 1 : 0, pointerId: 7, clientX: f.pt.x, clientY: f.pt.y }));
      f.last = down; if (down) f.presses += 1;
    },
    stepFight(opts = {}) {
      const a = A(), f = H.fight, max = opts.max || 4000;
      for (let i = 0; i < max; i++) {
        const fv = a.client.getFightView(); if (!fv) break;
        if (fv.phaseIndex > f.maxPhase) { f.maxPhase = fv.phaseIndex; f.phases.push({ phase: fv.phaseIndex, frame: f.frames, progress: fv.progress, tick: V().tick }); }
        if (fv.paused) f.pausedSeen += 1;
        if (opts.minProgress != null && fv.progress >= opts.minProgress && fv.phaseIndex >= (opts.minPhase || 0)) return { stopped: true, fv, f };
        if (opts.minPhase != null && fv.phaseIndex >= opts.minPhase) return { stopped: true, fv, f };
        if (!fv.paused) H.press(fv.fish > fv.bar + fv.h / 2);
        H.frame(50, f.frames % 4 === 0); f.frames += 1;
        if (a.client.fight && a.client.fight.localDone && opts.untilDone) break;
        if (!a.client.fight) break;
        if (opts.frames != null && f.frames >= (opts.startFrame || 0) + opts.frames) break;
      }
      H.press(false);
      return { stopped: false, fv: a.client.getFightView(), done: a.client.fight ? a.client.fight.localDone : null, f };
    },
    fightBarPos() {
      const bar = document.querySelector('[data-hud="fight-bar"]'); if (!bar || bar.hidden) return null;
      const win = bar.querySelector('[data-fb="window"]'), fish = bar.querySelector('[data-fb="fish"]'), prog = bar.querySelector('[data-fb="progress"]');
      const br = bar.getBoundingClientRect(), fr = fish.getBoundingClientRect();
      return { bar: [Math.round(br.x), Math.round(br.y), Math.round(br.width), Math.round(br.height)], winTop: win.style.top, winH: win.style.height, fishTop: fish.style.top, fishY: Math.round(fr.y), progH: prog.style.height };
    },
  };
  window.__e2e = H; return true;
})()`;
async function tap(page, sel, opts = {}) {
  const pt = await page.eval(`__e2e.point(${JSON.stringify(sel)})`);
  if (opts.touch) {
    await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
    await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y });
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', buttons: 1, clickCount: 1 });
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', buttons: 0, clickCount: 1 });
  }
  await sleep(25);
}
async function drag(page, x1, y1, x2, y2, touch) {
  const point = (x, y) => ({ x, y });
  const steps = [1, 2, 3, 4, 5].map((i) => [x1 + ((x2 - x1) * i) / 5, y1 + ((y2 - y1) * i) / 5]);
  if (touch) {
    await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...point(x1, y1), id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
    for (const [x, y] of steps) { await page.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...point(x, y), id: 1, radiusX: 4, radiusY: 4, force: 1 }] }); await sleep(8); }
    await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1, y: y1 });
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x1, y: y1, button: 'left', buttons: 1, clickCount: 1 });
    for (const [x, y] of steps) { await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 }); await sleep(8); }
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', buttons: 0, clickCount: 1 });
  }
  await sleep(25);
}
function pngDims(buf) { return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }; }
async function runConfig(page, base, cfg) {
  const shots = [], log = { steps: [], overlaps: [] };
  const ev = (expr) => page.eval(expr);
  const takeShot = async (name) => {
    const r = await page.send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(r.data, 'base64'), dims = pngDims(buf);
    eq(dims.w, cfg.width, `${cfg.name} ${name} screenshot width`); eq(dims.h, cfg.height, `${cfg.name} ${name} screenshot height`);
    assert(buf.length > 5000, `${cfg.name} ${name} screenshot is blank/tiny (${buf.length} bytes)`);
    const file = path.join(OUT_DIR, cfg.name, `${name}.png`);
    fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, buf);
    shots.push({ name, file, bytes: buf.length });
  };
  const checkOverlap = async (label) => {
    const out = await ev('__e2e.overlaps()');
    log.overlaps.push({ label, count: out.length, out });
    assert(out.length === 0, `${cfg.name} ${label}: HUD overlap ${JSON.stringify(out)}`);
  };
  const events = { console: [], exceptions: [], log: [], netFail: [], badStatus: [], requests: [], fontResponses: [] };
  page.events = events;
  await page.send('Emulation.setDeviceMetricsOverride', { width: cfg.width, height: cfg.height, deviceScaleFactor: 1, mobile: !!cfg.mobile });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: !!cfg.mobile, maxTouchPoints: 5 });
  const { identifier } = await page.send('Page.addScriptToEvaluateOnNewDocument', { source: 'try { localStorage.clear(); } catch (e) {}' });
  await page.send('Page.navigate', { url: `${base}/playable/?debug=1&seed=${SEED}&paused=1&local=1` });
  await page.waitFor('window.__oott && window.__oott.app && window.__oott.app.screen === "join" && document.querySelector(".join-cta")', `${cfg.name} join`);
  await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  await page.eval('document.fonts.ready.then(() => true)');
  await ev(PAGE_HELPERS);
  const fonts = await ev(`[...document.fonts].filter(f => f.status === 'loaded').map(f => f.family)`);
  for (const fam of FONT_FAMILIES) assert(fonts.includes(fam), `${cfg.name}: font ${fam} not loaded (${[...new Set(fonts)]})`);
  assert(await ev(`getComputedStyle(document.querySelector('.join-cta')).fontFamily.includes('Public Sans')`), `${cfg.name}: Public Sans not applied`);
  await takeShot('join'); log.steps.push('fonts+join');
  await tap(page, '[data-act="join-start"]', cfg);
  await page.waitFor('__oott.app.screen === "world" && __oott.view.joined', `${cfg.name} world`);
  eq(await ev('__oott.app.layout'), cfg.mobile ? 'phone' : 'desktop', `${cfg.name} layout`);
  eq(await ev('__oott.view.period'), 0, 'period 0');
  assert(await ev('!!document.querySelector("#world").width && !!document.querySelector("#world").height'), `${cfg.name}: canvas sized`);
  log.steps.push('join');
  await ev(`__e2e.advanceUntil("(v) => v.phase === 'open'", 10, 400)`);
  eq(await ev('__oott.view.phase'), 'open', 'open water');
  if (cfg.touch) {
    const zone = await ev(`__e2e.rect('[data-hud="stick-zone"]')`), zx = zone.x + Math.min(zone.w / 2, 120), zy = zone.y + Math.min(zone.h / 2, 80);
    await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: zx, y: zy, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
    await page.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: zx + 30, y: zy - 36, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
    await sleep(20);
    const moving = await ev('({ moving: __oott.view.player.moving, dx: __oott.client.lastMoveSent.dx, dy: __oott.client.lastMoveSent.dy })');
    await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(20);
    assert(moving.moving && (Math.abs(moving.dx) + Math.abs(moving.dy) > 0.2), `${cfg.name}: touch stick did not move (${JSON.stringify(moving)})`);
    eq(await ev('__oott.view.player.moving'), false, `${cfg.name}: touch stick release stops`);
    const z0 = await ev('__oott.renderer().getZoom()'), cx = cfg.width / 2, cy = cfg.height * 0.52;
    await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx - 35, y: cy, id: 1 }, { x: cx + 35, y: cy, id: 2 }] });
    await page.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx - 65, y: cy, id: 1 }, { x: cx + 65, y: cy, id: 2 }] });
    await sleep(20);
    const z1 = await ev('__oott.renderer().getZoom()');
    await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    assert(z1 > z0, `${cfg.name}: pinch zoom did not change zoom (${z0} -> ${z1})`);
    await ev('__oott.renderer().setZoom(2.6)'); log.steps.push('touch-stick', 'pinch-zoom');
  }
  await ev('__e2e.advance(1)');
  await tap(page, '[data-act="skip-tips"]', cfg);
  eq(await ev('!!document.querySelector(".orient-card")'), false, `${cfg.name}: tips skipped`);
  if (cfg.settings) {
    await tap(page, '[data-act="open"][data-sheet="settings"]', cfg);
    await tap(page, '[data-pref="sound"]', cfg); eq(await ev('__oott.app.prefs.sound'), false, `${cfg.name}: settings toggle works`);
    await tap(page, '[data-pref="sound"]', cfg); eq(await ev('__oott.app.prefs.sound'), true, `${cfg.name}: settings toggle restores`);
    await tap(page, '[data-fkey="sheet-close"]', cfg);
  }
  if (cfg.toggleLeft) {
    await tap(page, '[data-act="open"][data-sheet="settings"]', cfg);
    await tap(page, '[data-pref="leftHanded"]', cfg);
    eq(await ev('__oott.app.prefs.leftHanded && __oott.app.root.dataset.hand'), 'left', `${cfg.name}: left-handed pref`);
    assert(await ev(`document.querySelector('[data-pref="leftHanded"]').getAttribute('aria-checked') === 'true'`), `${cfg.name}: left-handed switch state`);
    await tap(page, '[data-fkey="sheet-close"]', cfg);
    eq(await ev('__oott.app.root.dataset.hand'), 'left', `${cfg.name}: root hand left`); log.steps.push('left-handed');
  }
  eq(await ev('__oott.app.root.dataset.hand'), cfg.left ? 'left' : 'right', `${cfg.name}: hand`);
  await ev('__e2e.paint()'); await checkOverlap('idle'); await takeShot('live-sea'); log.steps.push('live-sea');
  // Fish fight: cast → bite → hook → moving bar/fish marker → land → Catch Card.
  await tap(page, '[data-hud="primary"]', cfg);
  eq(await ev('__oott.view.cast && __oott.view.cast.kind'), 'fish', `${cfg.name}: fish cast`);
  await ev(`__e2e.advanceUntil("(v) => v.cast && v.cast.biting", 5, 400)`);
  eq(await ev('__oott.view.cast.biting'), true, `${cfg.name}: fish bite`); await ev('__e2e.paint()');
  assert((await ev(`document.querySelector('[data-hud="primary"]').textContent.trim()`)).includes('Hook'), `${cfg.name}: hook verb shown`);
  await sleep(140); // human-scale debounce (>120ms) between primary taps
  await tap(page, '[data-hud="primary"]', cfg);
  assert(await ev('!!__oott.client.fight && __oott.client.fight.isTitan === false'), `${cfg.name}: fish fight started`);
  await ev('__e2e.startFight()'); await ev('__e2e.stepFight({ minProgress: 0.12 })'); await ev('__e2e.paint()');
  const p1 = await ev('__e2e.fightBarPos()');
  assert(p1 && p1.bar[2] > 0 && p1.bar[3] > 0, `${cfg.name}: fight bar visible`);
  await ev('__e2e.stepFight({ frames: 3 })'); await ev('__e2e.paint()');
  const p2 = await ev('__e2e.fightBarPos()');
  assert(p1.fishTop !== p2.fishTop || p1.winTop !== p2.winTop || p1.fishY !== p2.fishY, `${cfg.name}: fight bar/fish marker did not move (${JSON.stringify([p1, p2])})`);
  assert(await ev(`document.querySelector('[data-hud="fight-bar"] [data-fb="fish"]') !== null`), `${cfg.name}: fish marker in DOM`);
  await checkOverlap('fish-fight'); await takeShot('fish-fight');
  await ev('__e2e.stepFight({ untilDone: true })');
  eq(await ev('__oott.view.player.holdCount'), 1, `${cfg.name}: fish landed`);
  eq(await ev('__oott.view.cast'), null, `${cfg.name}: cast cleared`);
  eq(await ev('__oott.app.dialog && __oott.app.dialog.kind'), 'catch', `${cfg.name}: catch card shown`);
  await sleep(180); // human-scale beat clears the 150 ms catch-card open guard
  await tap(page, '[data-fkey="catch-back"]', cfg);
  eq(await ev('__oott.app.dialog'), null, `${cfg.name}: catch card dismissed`); log.steps.push('fish-fight');
  // Chart → 16 atolls → Chart pan (phone) → Set course to Tidebreaker.
  await tap(page, '[data-act="open"][data-sheet="chart"]', cfg);
  await page.waitFor('__oott.app.sheet && __oott.app.sheet.kind === "chart"', `${cfg.name} chart`);
  eq(await ev('document.querySelectorAll(".atoll-hit").length'), 16, `${cfg.name}: 16 atoll selectors`);
  assert(await ev(`(document.querySelector(".chart-svg")?.getAttribute("aria-label") || "").includes("Sixteen Reefs")`), `${cfg.name}: chart names Sixteen Reefs`);
  if (cfg.pan) {
    await tap(page, '[data-fkey="chart-zoom-in"]', cfg); await tap(page, '[data-fkey="chart-zoom-in"]', cfg);
    const map = await ev(`__e2e.rect('.chart-map-wrap')`);
    const before = await ev('({ z: __oott.app.sheet.zoom, x: __oott.app.sheet.panX, y: __oott.app.sheet.panY })');
    await drag(page, map.x + map.w * 0.5, map.y + map.h * 0.5, map.x + map.w * 0.5 + 60, map.y + map.h * 0.5 + 30, true);
    const after = await ev('({ x: __oott.app.sheet.panX, y: __oott.app.sheet.panY })');
    assert(before.z > 1.2 && (after.x !== before.x || after.y !== before.y), `${cfg.name}: chart pan did not move (${JSON.stringify([before, after])})`);
    await tap(page, '[data-fkey="chart-zoom-fit"]', cfg); log.steps.push('chart-pan');
  }
  await tap(page, '[data-fkey="chart-atoll-4"]', cfg);
  eq(await ev('__oott.app.sheet.sel'), 4, `${cfg.name}: Tidebreaker selected`);
  await ev('__e2e.paint()'); await takeShot('chart-16-atoll');
  await tap(page, '[data-fkey="chart-course"]', cfg);
  eq(await ev('__oott.app.sheet'), null, `${cfg.name}: chart closed by Set course`);
  eq(await ev('__oott.client.course && __oott.client.course.atollIndex'), 4, `${cfg.name}: course to Tidebreaker`);
  const courseTicks = await ev(`__e2e.advanceUntil("(v, c) => v.player.docked && !c.course", 25, 1400)`);
  assert(courseTicks > 0 && courseTicks < 1200, `${cfg.name}: course took ${courseTicks} ticks`);
  eq(await ev('__oott.view.period'), 0, `${cfg.name}: arrived same tide`);
  assert(await ev('__oott.view.player.docked && Math.hypot(__oott.view.player.x - __oott.view.hotspot.x, __oott.view.player.y - __oott.view.hotspot.y) <= 90'), `${cfg.name}: arrived near Wake`);
  await ev('__e2e.paint()'); log.steps.push('chart+set-course');
  // Multi-phase Titan fight (phases 1→2, style change) → Tag.
  await tap(page, '[data-hud="primary"]', cfg);
  eq(await ev('__oott.view.cast && __oott.view.cast.kind'), 'titan', `${cfg.name}: Titan cast`);
  await ev(`__e2e.advanceUntil("(v) => v.cast && v.cast.biting", 5, 300)`); await ev('__e2e.paint()'); await sleep(140);
  await tap(page, '[data-hud="primary"]', cfg);
  assert(await ev('!!__oott.client.fight && __oott.client.fight.isTitan === true'), `${cfg.name}: Titan fight started`);
  eq(await ev('__oott.view.fight.phases.length'), 2, `${cfg.name}: Commodore is multi-phase`);
  await ev('__e2e.startFight()'); await ev('__e2e.stepFight({ minProgress: 0.12 })'); await ev('__e2e.paint()');
  const fv1 = await ev('__oott.client.getFightView()');
  eq(fv1.phaseIndex, 0, `${cfg.name}: Titan phase 1`);
  assert((await ev(`document.querySelector('.phase-ribbon').textContent`)).includes('Phase 1 of 2'), `${cfg.name}: phase 1 ribbon`);
  await takeShot('titan-phase-1');
  await ev('__e2e.stepFight({ minPhase: 1 })'); await ev('__e2e.paint()');
  const fv2 = await ev('__oott.client.getFightView()');
  assert(fv2.phaseIndex >= 1, `${cfg.name}: Titan phase 2 reached`);
  assert((await ev(`document.querySelector('.phase-ribbon').textContent`)).includes('Phase 2 of 2'), `${cfg.name}: phase 2 ribbon`);
  const phases = await ev('__e2e.fight.phases');
  assert(phases.some((p) => p.phase === 1) && fv2.styleLabel !== fv1.styleLabel, `${cfg.name}: style changes between phases`);
  await checkOverlap('titan-fight'); await takeShot('titan-phase-2');
  const end = await ev('__e2e.stepFight({ untilDone: true })');
  assert(end.done === 'tag_ready' || (await ev('__oott.client.tagReady')), `${cfg.name}: Titan reaches tag-ready (${JSON.stringify(end.done)})`);
  await ev('__e2e.paint()');
  assert((await ev(`document.querySelector('[data-hud="primary"]').textContent.trim()`)).includes('Tag'), `${cfg.name}: Tag verb shown`);
  await takeShot('titan-tag-ready');
  await tap(page, '[data-hud="primary"]', cfg);
  eq(await ev('__oott.view.fight'), null, `${cfg.name}: tagged`);
  assert(await ev('__oott.view.player.stampsTotal >= 1 && __oott.view.player.cashCents > 0'), `${cfg.name}: tag reward logged`);
  assert(await ev('!!document.querySelector(".tag-card")'), `${cfg.name}: tag card shown`);
  await takeShot('tag-card');
  await tap(page, '[data-act="dismiss-tag"]', cfg); eq(await ev('__oott.app.tagCard'), null, `${cfg.name}: tag card dismissed`); log.steps.push('titan+tag');
  // Tidebook slip → review/sign → Set course → lock at 0:50 → Turn settlement.
  await ev(`__e2e.advanceUntil("(v) => v.period === 1 && v.phase === 'open' && v.periodTick >= 60", 20, 800)`);
  eq(await ev('__oott.view.period'), 1, `${cfg.name}: next tide`);
  assert(await ev('__oott.view.tidebook.candidates.length > 0'), `${cfg.name}: Tidebook candidates`);
  await tap(page, '[data-hud="ticket"]', cfg);
  await page.waitFor('__oott.app.sheet && __oott.app.sheet.kind === "tidebook"', `${cfg.name} tidebook`);
  assert(await ev('document.querySelectorAll(".cand").length >= 2'), `${cfg.name}: candidates rendered`);
  await ev('__e2e.paint()'); await takeShot('tidebook');
  await tap(page, '.cand', cfg); assert(await ev('__oott.app.ui.tbDraft.atoll != null'), `${cfg.name}: candidate picked`);
  await tap(page, '[data-fkey="tb-q1"]', cfg); eq(await ev('__oott.app.ui.tbDraft.stake'), 1, `${cfg.name}: stake 1`);
  await tap(page, '[data-fkey="tb-review"]', cfg); assert(await ev('!!document.querySelector(".review-slip")'), `${cfg.name}: review slip`);
  await tap(page, '[data-fkey="tb-sign"]', cfg);
  assert(await ev('!!__oott.view.tidebook.slip && __oott.view.tidebook.slip.period === 1'), `${cfg.name}: slip signed`);
  const slipAtoll = await ev('__oott.view.tidebook.slip.atoll');
  await ev('__e2e.paint()'); await takeShot('tidebook-slip');
  await tap(page, '[data-fkey="tb-course"]', cfg);
  eq(await ev('__oott.app.sheet'), null, `${cfg.name}: Set course closes Tidebook`);
  eq(await ev('__oott.client.course && __oott.client.course.atollIndex'), slipAtoll, `${cfg.name}: course set to slip atoll`);
  const beforeMove = await ev('({ x: __oott.view.player.x, y: __oott.view.player.y })');
  await ev('__e2e.advance(20)');
  const afterMove = await ev('({ x: __oott.view.player.x, y: __oott.view.player.y, moving: __oott.view.player.moving })');
  assert(afterMove.moving && Math.hypot(afterMove.x - beforeMove.x, afterMove.y - beforeMove.y) > 1, `${cfg.name}: Set course sails`);
  await tap(page, '[data-hud="ticket"]', cfg); await ev('__e2e.paint()');
  await ev(`__e2e.advanceUntil("(v) => v.tidebook.locked", 20, 1200)`);
  eq(await ev('__oott.view.tidebook.locked'), true, `${cfg.name}: books lock at 0:50`);
  await ev(`__e2e.advanceUntil("(v) => v.tidebook.session.settled >= 1", 20, 500)`);
  eq(await ev('__oott.view.tidebook.session.settled'), 1, `${cfg.name}: slip settled at Turn`);
  assert(await ev('!!__oott.view.tidebook.lastResult && !!document.querySelector(".result-card")'), `${cfg.name}: settlement result card`);
  await ev('__e2e.paint()'); await takeShot('tidebook-settlement');
  await tap(page, '[data-fkey="tb-next"]', cfg); await tap(page, '[data-fkey="sheet-close"]', cfg);
  eq(await ev('__oott.app.sheet'), null, `${cfg.name}: Tidebook closed`); log.steps.push('tidebook+settlement');
  // Dock & Sell, then Supply Crate open/pick/keep.
  if (!(await ev('__oott.view.player.docked'))) {
    await tap(page, '[data-hud="wallet"]', cfg); await tap(page, '[data-act="qm-course"]', cfg);
    await ev(`__e2e.advanceUntil("(v) => v.player.docked", 25, 1200)`);
  }
  eq(await ev('__oott.view.player.docked'), true, `${cfg.name}: docked before trading`);
  await tap(page, '[data-hud="wallet"]', cfg);
  await page.waitFor('__oott.app.sheet && __oott.app.sheet.kind === "quartermaster"', `${cfg.name} quartermaster`);
  eq(await ev('__oott.app.sheet.tab'), 'sell', `${cfg.name}: QM sell tab`);
  const cash0 = await ev('__oott.view.player.cashCents'), holdVal = await ev('__oott.view.player.holdValueCents');
  assert((await ev('__oott.view.player.holdCount')) > 0, `${cfg.name}: hold has fish`);
  await ev('__e2e.paint()'); await takeShot('quartermaster');
  await tap(page, '[data-act="qm-sell"]', cfg);
  eq(await ev('__oott.view.player.holdCount'), 0, `${cfg.name}: sold hold`);
  eq(await ev('__oott.view.player.cashCents'), cash0 + holdVal, `${cfg.name}: cash from sale`);
  assert(await ev('!!__oott.app.lastSell'), `${cfg.name}: S_SELL recorded`); log.steps.push('dock+sell');
  await tap(page, '[data-act="qm-tab"][data-tab="crates"]', cfg);
  await page.waitFor('!!document.querySelector("[data-act=\\"qm-open-crate\\"][data-tier=\\"0\\"]")', `${cfg.name} crates tab`);
  assert(await ev(`!document.querySelector('[data-act="qm-open-crate"][data-tier="0"]').disabled`), `${cfg.name}: Tackle Tin affordable`);
  await tap(page, '[data-act="qm-open-crate"][data-tier="0"]', cfg);
  await page.waitFor('__oott.app.dialog && __oott.app.dialog.kind === "crate"', `${cfg.name} crate dialog`);
  eq(await ev('document.querySelectorAll(".pick-card").length'), 3, `${cfg.name}: 3 crate cards`);
  await ev('__e2e.paint()'); await takeShot('supply-crate');
  await tap(page, '.pick-card[data-index="0"]', cfg); eq(await ev('__oott.app.ui.crateSel'), 0, `${cfg.name}: crate card selected`);
  await tap(page, '[data-act="crate-keep"]', cfg); eq(await ev('__oott.app.dialog'), null, `${cfg.name}: crate pick kept`);
  assert(await ev('!!__oott.app.lastKept && __oott.view.player.stats.some(x => x > 0)'), `${cfg.name}: crate upgrade applied`);
  await tap(page, '[data-fkey="sheet-close"]', cfg); eq(await ev('__oott.app.sheet'), null, `${cfg.name}: Quartermaster closed`); log.steps.push('supply-crate');
  // Captain's Log (Titans + 16 station dossiers) and Radio chat.
  await tap(page, '[data-act="open"][data-sheet="log"]', cfg);
  await page.waitFor('__oott.app.sheet && __oott.app.sheet.kind === "log"', `${cfg.name} log`);
  assert(await ev(`(() => { const t = document.querySelector('.log-panel').textContent; return t.includes('The Commodore') && t.includes('Sighted') && !!document.querySelector('.titan-card.is-known .medal.is-earned'); })()`), `${cfg.name}: Log records tagged Titan`);
  await ev('__e2e.paint()'); await takeShot('log');
  await tap(page, '[data-act="log-tab"][data-tab="stations"]', cfg);
  eq(await ev('document.querySelectorAll(".station-card").length'), 16, `${cfg.name}: 16 station dossiers`);
  assert(await ev(`document.querySelector('.log-panel').textContent.includes('Sixteen atolls')`), `${cfg.name}: Stations copy is Sixteen Reefs`);
  await ev('__e2e.paint()'); await takeShot('log-stations');
  await tap(page, '[data-fkey="sheet-close"]', cfg); log.steps.push('log');
  await tap(page, '[data-act="open"][data-sheet="radio"]', cfg);
  await page.waitFor('__oott.app.sheet && __oott.app.sheet.kind === "radio"', `${cfg.name} radio`);
  await tap(page, '#radio-input', cfg); await page.send('Input.insertText', { text: 'Ahoy from the reef' }); await sleep(40);
  eq(await ev('__oott.app.ui.radioDraft'), 'Ahoy from the reef', `${cfg.name}: radio input`);
  const chatBefore = await ev('__oott.client.chat.length');
  await tap(page, '[data-act="radio-send"]', cfg);
  eq(await ev('__oott.client.chat.length'), chatBefore + 1, `${cfg.name}: chat sent`);
  assert(await ev(`document.querySelector('.radio-feed').textContent.includes('Ahoy from the reef')`), `${cfg.name}: chat rendered`);
  eq(await ev('document.querySelector("#radio-input").value'), '', `${cfg.name}: composer cleared`);
  await ev('__e2e.paint()'); await takeShot('radio');
  await tap(page, '[data-fkey="sheet-close"]', cfg); eq(await ev('__oott.app.sheet'), null, `${cfg.name}: Radio closed`); log.steps.push('radio');
  // Lampwick phase-2 arena dim (time-skip to tide 5 on desktop/phone).
  if (cfg.lampwick) {
    await ev(`__e2e.advanceUntil("(v) => v.period === 4 && v.phase === 'open' && v.periodTick >= 40", 100, 4000)`);
    eq(await ev('__oott.view.titan.name'), 'The Lampwick', `${cfg.name}: Lampwick tide`);
    await ev('__oott.client.setCourseAtoll(__oott.view.hotspot.atollIndex)');
    await ev(`__e2e.advanceUntil("(v) => v.player.docked && !__oott.client.course", 25, 1400)`); await ev('__e2e.paint()');
    await tap(page, '[data-hud="primary"]', cfg);
    assert(await ev('__oott.view.cast && __oott.view.cast.kind === "titan"'), `${cfg.name}: Lampwick cast`);
    await ev(`__e2e.advanceUntil("(v) => v.cast && v.cast.biting", 5, 300)`); await sleep(140);
    await tap(page, '[data-hud="primary"]', cfg);
    assert(await ev('!!__oott.client.fight && __oott.client.fight.isTitan && __oott.client.fight.titanId === 4'), `${cfg.name}: Lampwick fight`);
    await ev('__e2e.startFight()'); await ev('__e2e.stepFight({ minPhase: 1 })'); await ev('__e2e.paint()');
    const lfv = await ev('__oott.client.getFightView()');
    eq(lfv.titanId, 4, `${cfg.name}: Lampwick id`); assert(lfv.phaseIndex >= 1, `${cfg.name}: Lampwick phase 2`);
    const dim = await ev(`import(${JSON.stringify(`${base}/playable/js/ui/render/world.js`)}).then(m => m.lampwickArenaDim(window.__oott.app))`);
    eq(dim, 1, `${cfg.name}: Lampwick arena dim active`);
    await ev('__oott.renderer().render(performance.now(), 16)'); await checkOverlap('lampwick-fight'); await takeShot('lampwick-dim'); log.steps.push('lampwick-dim');
  }
  // Error/network/font gates.
  const external = events.requests.filter((u) => !u.startsWith(base) && !u.startsWith('data:'));
  const consoleProblems = [...events.console, ...events.exceptions, ...events.log];
  assert(consoleProblems.length === 0, `${cfg.name}: console errors: ${JSON.stringify(consoleProblems.slice(0, 5))}`);
  assert(events.netFail.length === 0, `${cfg.name}: failed requests: ${JSON.stringify(events.netFail.slice(0, 5))}`);
  assert(events.badStatus.length === 0, `${cfg.name}: bad HTTP status: ${JSON.stringify(events.badStatus.slice(0, 5))}`);
  assert(external.length === 0, `${cfg.name}: external requests: ${JSON.stringify(external)}`);
  assert(events.fontResponses.length >= 3 && events.fontResponses.every((r) => r.status === 200), `${cfg.name}: font responses ${JSON.stringify(events.fontResponses)}`);
  log.steps.push('zero-errors+fonts');
  return { shots, log, fontRes: events.fontResponses };
}
async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const { server, port } = await startServer(), base = `http://127.0.0.1:${port}`, chrome = await launchChrome();
  let exitCode = 0;
  try {
    const target = await (await fetch(`http://127.0.0.1:${chrome.port}/json/new?about:blank`, { method: 'PUT' })).json();
    const page = new Page(target.webSocketDebuggerUrl); await page.open();
    page.handlers.push((d) => {
      const ev = page.events; if (!ev) return; const p = d.params || {};
      if (d.method === 'Runtime.consoleAPICalled') {
        const text = (p.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        if (p.type === 'error') ev.console.push(`[console.error] ${text}`); else if (p.type === 'warning') ev.console.push(`[console.warn] ${text}`);
      } else if (d.method === 'Runtime.exceptionThrown') ev.exceptions.push(`[exception] ${p.exceptionDetails?.exception?.description || p.exceptionDetails?.text}`);
      else if (d.method === 'Log.entryAdded' && ['error', 'warning'].includes(p.entry?.level)) ev.log.push(`[log.${p.entry.level}] ${p.entry.text}`);
      else if (d.method === 'Network.requestWillBeSent') ev.requests.push(p.request?.url || '');
      else if (d.method === 'Network.loadingFailed') ev.netFail.push(`${p.errorText} ${p.type || ''}`);
      else if (d.method === 'Network.responseReceived') {
        ev.requests.push(p.response?.url || '');
        if ((p.response?.status || 0) >= 400) ev.badStatus.push(`${p.response.status} ${p.response.url}`);
        if ((p.response?.url || '').endsWith('.woff2')) ev.fontResponses.push({ url: p.response.url, status: p.response.status });
      }
    });
    await page.send('Runtime.enable'); await page.send('Page.enable'); await page.send('Network.enable'); await page.send('Log.enable');
    const results = [];
    for (const cfg of CONFIGS) {
      const started = Date.now(), { shots, log, fontRes } = await runConfig(page, base, cfg), ms = Date.now() - started;
      results.push({ cfg, ms, shots, log, fontRes });
      console.log(`PASS ${cfg.name} (${(ms / 1000).toFixed(1)}s): ${log.steps.join(' → ')} · ${shots.length} shots · ${log.overlaps.length} overlap checks · fonts ${fontRes.length}`);
    }
    console.log(`\nAll ${CONFIGS.length} configs passed. Screenshots: ${OUT_DIR}`);
    for (const r of results) console.log(`  ${r.cfg.name}: ${r.shots.map((s) => s.name).join(', ')}`);
    await page.ws.close();
  } catch (err) {
    exitCode = 1; console.error('E2E FAILED:', err && err.stack || err);
  } finally {
    try { chrome.proc.kill('SIGTERM'); } catch { /* noop */ }
    await sleep(200);
    try { chrome.proc.kill('SIGKILL'); } catch { /* noop */ }
    try { fs.rmSync(chrome.profile, { recursive: true, force: true }); } catch { /* noop */ }
    server.close();
  }
  process.exit(exitCode);
}
main();
