// Real-browser live-server E2E for /playable/: real tide-server (TIDE_GAMEPLAY=titans) + tide-bridge + 16 tide-bots + headless Chrome CDP. Run: node design/playable/tests/e2e_live_server.mjs; env CHROME_BIN, E2E_OUT.
import { spawn } from 'node:child_process';
import dgram from 'node:dgram';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const BIN = path.join(ROOT, 'target/release'), TERRAIN = 'data/archipelago_terrain.txt';
const OUT_DIR = process.env.E2E_OUT || '/tmp/opencode/titans-live-e2e', CHROME = process.env.CHROME_BIN || 'google-chrome';
// Seed 16 puts the period-0 hotspot at Emerald Reef (atoll 5, centre 3500,3500).
const SEED = 16, BOT_SEED = 1167329, HOTSPOT_ATOLL = 5, MAX_SAIL_DIST = 1400, BOT_COUNT = 16;
const FONT_FAMILIES = ['Fraunces', 'Public Sans', 'IBM Plex Mono'];
const CONFIGS = [
  { name: 'desktop-1440x900', width: 1440, height: 900, mobile: false }, { name: 'phone-390x844', width: 390, height: 844, mobile: true },
  { name: 'narrow-320x568', width: 320, height: 568, mobile: true }, { name: 'landscape-844x390', width: 844, height: 390, mobile: true },
  { name: 'left-handed-390x844', width: 390, height: 844, mobile: true, left: true },
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function assert(cond, msg) { if (!cond) throw new Error(msg); }
function eq(a, b, msg) { if (a !== b) throw new Error(`${msg}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); }
const children = new Set();
let chromeState = null;
const state = {};
function startChild(bin, args, opts = {}) {
  const proc = spawn(bin, args, { cwd: ROOT, detached: true, stdio: ['ignore', 'ignore', 'pipe'], ...opts });
  const c = { proc, log: '', bin, args, error: null };
  proc.on('error', (err) => { c.error = err; }); if (proc.stderr) proc.stderr.on('data', (d) => { c.log = (c.log + d).slice(-6000); });
  proc.once('exit', () => children.delete(c));
  children.add(c); return c;
}
function checkSpawn(c, name) { if (c.error) throw new Error(`${name} spawn failed: ${c.error.message}`); }
async function stopChild(c, grace = 350) {
  if (!c) return; const p = c.proc;
  if (!p || c.error || !p.pid || p.exitCode !== null || p.signalCode !== null) { children.delete(c); return; }
  const exited = new Promise((r) => p.once('exit', r)), kill = (sig) => { try { process.kill(-p.pid, sig); } catch { try { p.kill(sig); } catch { /* gone */ } } };
  kill('SIGTERM'); await Promise.race([exited, sleep(grace)]);
  if (p.exitCode === null && p.signalCode === null) { kill('SIGKILL'); await Promise.race([exited, sleep(300)]); }
  children.delete(c);
}
async function stopAll() {
  await Promise.all([...children].map((c) => stopChild(c)));
  if (state.profile) { try { fs.rmSync(state.profile, { recursive: true, force: true }); } catch { /* noop */ } state.profile = null; }
  chromeState = null;
}
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { stopAll().finally(() => process.exit(1)); });
function freePort() { return new Promise((res, rej) => { const s = net.createServer(); s.once('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); }); }
async function freeUdpRange(n) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const base = 20000 + Math.floor(Math.random() * 20000), socks = [];
    try { for (let i = 0; i < n; i++) { const s = dgram.createSocket('udp4'); socks.push(s); await new Promise((res, rej) => { s.once('error', rej); s.bind(base + i, '127.0.0.1', res); }); } for (const s of socks) s.close(); return base; } catch { for (const s of socks) { try { s.close(); } catch { /* noop */ } } }
  }
  throw new Error('no free consecutive UDP port range');
}
async function waitUntil(fn, timeout, label) { const end = Date.now() + timeout; while (Date.now() < end) { if (await fn()) return; await sleep(50); } throw new Error(`timeout waiting for ${label}`); }
async function startServer(port) {
  const c = startChild(path.join(BIN, 'tide-server'), ['--bind', '127.0.0.1', '--port', String(port), '--ports', '4', '--terrain', TERRAIN], { env: { ...process.env, TIDE_GAMEPLAY: 'titans', HOTSPOT_SEED: String(SEED), DEV_CHEATS: '0' } });
  try { await waitUntil(() => { checkSpawn(c, 'tide-server'); return /terrain: .*valid/.test(c.log); }, 12000, 'tide-server ready'); } catch (e) { throw new Error(`${e.message}${c.log ? `: ${c.log}` : ''}`); }
  return c;
}
async function startBridge(port, serverPort) {
  const c = startChild(path.join(BIN, 'tide-bridge'), ['--listen', `127.0.0.1:${port}`, '--transport', 'udp', '--playable', 'design/playable'], { env: { ...process.env, TIDE_SERVER: `127.0.0.1:${serverPort}` } });
  try { await waitUntil(async () => { checkSpawn(c, 'tide-bridge'); try { return (await fetch(`http://127.0.0.1:${port}/playable/`)).ok; } catch { return false; } }, 10000, 'tide-bridge /playable/'); } catch (e) { throw new Error(`${e.message}${c.log ? `: ${c.log}` : ''}`); }
  return c;
}
async function startBot(port) {
  const c = startChild(path.join(BIN, 'tide-bot'), ['--host', '127.0.0.1', '--port', String(port), '--ports', '4', '--seed', String(SEED), '--terrain', TERRAIN, '--threads', '2', '--transport', 'udp', '--mode', 'hold', '--warmup', 'instant', '--count', String(BOT_COUNT), '--bot-seed', String(BOT_SEED), '--secs', '900']);
  await new Promise((r) => setImmediate(r)); checkSpawn(c, 'tide-bot'); return c;
}
async function launchChrome() {
  const port = await freePort(); fs.mkdirSync('/tmp/opencode', { recursive: true });
  const profile = fs.mkdtempSync(path.join('/tmp/opencode', 'titans-live-e2e-chrome-')); state.profile = profile;
  const args = ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--disable-background-timer-throttling', '--autoplay-policy=no-user-gesture-required', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'];
  const c = startChild(CHROME, args); chromeState = c; c.port = port;
  for (let i = 0; i < 120; i++) { checkSpawn(c, 'Chrome'); try { if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) return c; } catch { /* retry */ } await sleep(100); }
  await stopChild(c); chromeState = null;
  throw new Error(`Chrome did not start (${CHROME}): ${c.log.slice(-500)}`);
}
class Page {
  constructor(wsUrl) { this.ws = new WebSocket(wsUrl); this.id = 0; this.pending = new Map(); this.handlers = []; this.events = null; }
  rejectAll(err) { for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(err); } this.pending.clear(); }
  async open() {
    await new Promise((res, rej) => {
      this.ws.onopen = res;
      this.ws.onerror = () => { this.rejectAll(new Error('CDP socket error')); rej(new Error('CDP socket error')); };
      this.ws.onclose = () => { this.rejectAll(new Error('CDP socket closed')); rej(new Error('CDP socket closed')); };
    });
    this.ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && this.pending.has(d.id)) { const p = this.pending.get(d.id); this.pending.delete(d.id); clearTimeout(p.timer); d.error ? p.reject(new Error(JSON.stringify(d.error))) : p.resolve(d.result); return; } for (const h of this.handlers) h(d); };
    this.ws.onclose = () => this.rejectAll(new Error('CDP socket closed'));
    this.ws.onerror = () => this.rejectAll(new Error('CDP socket error'));
  }
  send(method, params = {}) {
    return new Promise((res, rej) => {
      if (this.ws.readyState !== 1) { rej(new Error(`CDP socket not open: ${method}`)); return; }
      const id = ++this.id, timer = setTimeout(() => { this.pending.delete(id); rej(new Error(`CDP timeout: ${method}`)); }, 15000);
      this.pending.set(id, { resolve: res, reject: rej, timer }); this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) { const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(`page eval failed: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`); return r.result.value; }
  async waitFor(expression, label, timeout = 10000) { const end = Date.now() + timeout; while (Date.now() < end) { if (await this.eval(`!!(${expression})`)) return; await sleep(20); } throw new Error(`timeout waiting for ${label || expression}`); }
}
const PAGE_HELPERS = `(() => {
  const V = () => window.__oott.view, C = () => window.__oott.client;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const visible = (e) => {
    const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
    const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight && e.getClientRects().length > 0;
  };
  const H = {
    async point(sel) {
      const shown = (e) => { const cs = getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden' && e.getClientRects().length > 0 && e.getBoundingClientRect().width > 1 && e.getBoundingClientRect().height > 1; };
      const hit = (e) => { const r = e.getBoundingClientRect(); const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return h && (h === e || e.contains(h)); };
      const all = [...document.querySelectorAll(sel)].filter(shown), e = all.find((n) => visible(n) && hit(n)) || all.find(visible) || all[0];
      if (!e) throw new Error('no visible element: ' + sel);
      if (!visible(e) || !hit(e)) { e.scrollIntoView({ block: 'center', inline: 'center' }); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); if (!hit(e)) throw new Error('element covered: ' + sel); }
      const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
    },
    rect(sel) { const e = [...document.querySelectorAll(sel)].find(visible); if (!e) throw new Error('no visible element: ' + sel); const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; },
    overlaps() {
      const sels = ['#hud button', '#hud .radio-strip', '#hud .wake-chip-desktop', '#hud .s6-progress', '#hud .s6-readout', '#hud .phase-ribbon', '#hud .orient-card', '#hud .turn-banner'];
      const els = [...new Set(sels.flatMap((s) => [...document.querySelectorAll(s)]))].filter(visible), out = [];
      for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
        const a = els[i], b = els[j]; if (a.contains(b) || b.contains(a)) continue;
        const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(), ox = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), oy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (ox > 1 && oy > 1) out.push({ a: a.dataset.hud || a.dataset.act || a.className, b: b.dataset.hud || b.dataset.act || b.className, ox: Math.round(ox), oy: Math.round(oy) });
      }
      return out;
    },
    async liveFight(opts = {}) {
      const timeout = opts.timeout ?? 20000, el = [...document.querySelectorAll('[data-hud="primary"]')].find(visible) || document.querySelector('[data-hud="primary"]');
      if (!el) throw new Error('no primary button');
      const r = el.getBoundingClientRect(), pt = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      let down = false, presses = 0, lastDone = null;
      const fire = (v) => { if (v === down) return; down = v; el.dispatchEvent(new PointerEvent(v ? 'pointerdown' : 'pointerup', { bubbles: true, cancelable: true, pointerType: 'mouse', button: 0, buttons: v ? 1 : 0, pointerId: 7, clientX: pt.x, clientY: pt.y })); if (v) presses += 1; };
      const t0 = performance.now(); let frames = 0;
      while (performance.now() - t0 < timeout) {
        const c = C(), fv = c.getFightView();
        if (!fv) break;
        if (c.tagReady) { fire(false); break; }
        if (fv.localDone) { lastDone = fv.localDone; fire(false); if (lastDone === 'tag_ready') while (!c.tagReady && performance.now() - t0 < timeout) await wait(15); break; }
        if (!fv.paused) fire(fv.fish > fv.bar + fv.h / 2); else fire(false);
        frames += 1; await wait(8);
      }
      fire(false);
      return { frames, presses, done: lastDone, tagReady: !!C().tagReady, fighting: !!C().fight };
    },
    async walkTo(cx, cy, target, timeout = 2000) {
      const K = { KeyD: 'd', KeyA: 'a', KeyS: 's', KeyW: 'w' }, t0 = performance.now(), key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: K[code], bubbles: true, cancelable: true })); let codes = [];
      while (performance.now() - t0 < timeout) { const p = V().player, dx = cx - p.x, dy = cy - p.y; if (Math.hypot(dx, dy) <= target) break; const want = []; if (Math.abs(dx) > 6) want.push(dx > 0 ? 'KeyD' : 'KeyA'); if (Math.abs(dy) > 6) want.push(dy > 0 ? 'KeyS' : 'KeyW'); for (const c of codes) if (!want.includes(c)) key('keyup', c); for (const c of want) if (!codes.includes(c)) key('keydown', c); codes = want; await new Promise((r) => requestAnimationFrame(r)); }
      for (const c of codes) key('keyup', c); return Math.hypot(cx - V().player.x, cy - V().player.y); },
    async stopCourseNear(cx, cy, radius, timeout = 25000) {
      const t0 = performance.now(), K = { KeyD: 'd', KeyA: 'a', KeyS: 's', KeyW: 'w' };
      while (performance.now() - t0 < timeout) {
        const p = V().player, dx = cx - p.x, dy = cy - p.y, d = Math.hypot(dx, dy);
        if (!C().course && d > radius + 20) throw new Error('course ended before stop radius');
        if (d <= radius) {
          const codes = []; if (Math.abs(dx) > 1) codes.push(dx > 0 ? 'KeyD' : 'KeyA'); if (Math.abs(dy) > 1) codes.push(dy > 0 ? 'KeyS' : 'KeyW');
          for (const code of codes) { const ev = { code, key: K[code], bubbles: true, cancelable: true }; window.dispatchEvent(new KeyboardEvent('keydown', ev)); window.dispatchEvent(new KeyboardEvent('keyup', ev)); }
          return { d, x: p.x, y: p.y, codes };
        }
        await new Promise((r) => requestAnimationFrame(r));
      }
      throw new Error('stopCourseNear timeout');
    },
  };
  window.__e2e = H; return true;
})()`;
async function tap(page, sel, opts = {}) {
  const q = JSON.stringify(sel);
  for (let attempt = 0; attempt < 3; attempt++) {
    const pt = await page.eval(`__e2e.point(${q})`), before = await page.eval('window.__clicks ? window.__clicks.length : 0');
    if (opts.touch) {
      await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
      await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y });
      await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', buttons: 1, clickCount: 1 });
      await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', buttons: 0, clickCount: 1 });
    }
    for (let i = 0; i < 20; i++) { if (await page.eval(`(() => { if (!window.__clicks || window.__clicks.length <= ${before}) return false; const el = window.__lastClick; return !!(el && el.closest && el.closest(${q})); })()`)) { await sleep(25); return; } await sleep(10); }
  }
  await page.eval(`(() => { const e = [...document.querySelectorAll(${q})].find((n) => n.getClientRects().length); if (e) e.click(); })()`);
  await sleep(25);
}
async function key(page, type, code, k) { await page.send('Input.dispatchKeyEvent', { type, code, key: k, windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0) }); }
function newEvents() { return { console: [], exceptions: [], log: [], netFail: [], badStatus: [], requests: [], fontResponses: [], ignoredWs: [], ignoreWs: false, expectedWsUrl: null, wsReq: new Map() }; }
function wireEvents(page) {
  page.handlers.push((d) => {
    const ev = page.events; if (!ev) return; const p = d.params || {};
    const wsMsg = (s) => ev.ignoreWs && !!ev.expectedWsUrl && (s === `WebSocket connection to '${ev.expectedWsUrl}' failed` || (s.startsWith(`WebSocket connection to '${ev.expectedWsUrl}' failed:`) && /ERR_(CONNECTION_REFUSED|CONNECTION_RESET|EMPTY_RESPONSE)|WebSocket is closed before the connection is established/.test(s)));
    if (d.method === 'Runtime.consoleAPICalled') {
      const text = (p.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
      if (p.type === 'error' || p.type === 'warning') { if (wsMsg(text)) ev.ignoredWs.push(text); else ev.console.push(`[console.${p.type}] ${text}`); }
    } else if (d.method === 'Runtime.exceptionThrown') ev.exceptions.push(`[exception] ${p.exceptionDetails?.exception?.description || p.exceptionDetails?.text}`);
    else if (d.method === 'Log.entryAdded' && ['error', 'warning'].includes(p.entry?.level)) { const text = p.entry.text || ''; if (wsMsg(text)) ev.ignoredWs.push(text); else ev.log.push(`[log.${p.entry.level}] ${text}`); }
    else if (d.method === 'Network.requestWillBeSent') { const url = p.request?.url || ''; ev.requests.push(url); if (/^(wss?):/.test(url) || /\/ws(\?|$)/.test(url)) ev.wsReq.set(p.requestId, url); }
    else if (d.method === 'Network.loadingFailed') {
      const wsUrl = ev.wsReq.get(p.requestId);
      if (ev.ignoreWs && ev.expectedWsUrl && wsUrl === ev.expectedWsUrl) ev.ignoredWs.push(`loadingFailed ${p.errorText || ''} ${wsUrl}`);
      else ev.netFail.push(`${p.errorText} ${p.type || ''}`);
    } else if (d.method === 'Network.responseReceived') {
      const url = p.response?.url || ''; ev.requests.push(url);
      if ((p.response?.status || 0) >= 400) ev.badStatus.push(`${p.response.status} ${url}`);
      if (url.endsWith('.woff2')) ev.fontResponses.push({ url, status: p.response?.status });
    }
  });
}
function checkExternal(ev, name) {
  const bad = [];
  for (const u of ev.requests) {
    if (!u || /^(data:|blob:|about:)/.test(u)) continue;
    try { const host = new URL(u).hostname; if (host !== '127.0.0.1' && host !== 'localhost') bad.push(u); } catch { bad.push(u); }
  }
  assert(bad.length === 0, `${name}: external URL requests ${JSON.stringify([...new Set(bad)])}`);
}
async function checkFonts(page, ev, name) {
  await page.eval('document.fonts.ready.then(() => true)');
  const fonts = await page.eval('[...document.fonts].filter(f => f.status === "loaded").map(f => f.family)');
  for (const fam of FONT_FAMILIES) assert(fonts.includes(fam), `${name}: font ${fam} not loaded (${[...new Set(fonts)]})`);
  assert(ev.fontResponses.length >= 3 && ev.fontResponses.every((r) => r.status > 0 && r.status < 400), `${name}: font responses ${JSON.stringify(ev.fontResponses)}`);
}
async function checkErrors(page, ev, name) {
  const problems = [...ev.console, ...ev.exceptions, ...ev.log];
  assert(problems.length === 0, `${name}: console/page errors: ${JSON.stringify(problems.slice(0, 6))}`);
  assert(ev.netFail.length === 0, `${name}: failed network requests: ${JSON.stringify(ev.netFail.slice(0, 6))}`);
  assert(ev.badStatus.length === 0, `${name}: HTTP >= 400: ${JSON.stringify(ev.badStatus.slice(0, 6))}`);
  assert(ev.ignoredWs.length <= 6, `${name}: too many ignored WS errors ${JSON.stringify(ev.ignoredWs)}`);
  await checkFonts(page, ev, name); checkExternal(ev, name);
}
async function checkOverlap(page, name, label) { const out = await page.eval('__e2e.overlaps()'); assert(out.length === 0, `${name} ${label}: overlapping HUD boxes ${JSON.stringify(out)}`); }
async function takeShot(page, cfg, name) {
  const r = await page.send('Page.captureScreenshot', { format: 'png' }), buf = Buffer.from(r.data, 'base64');
  eq(buf.readUInt32BE(16), cfg.width, `${cfg.name} shot width`); eq(buf.readUInt32BE(20), cfg.height, `${cfg.name} shot height`);
  assert(buf.length > 5000, `${cfg.name} screenshot too small (${buf.length})`);
  const file = path.join(OUT_DIR, cfg.name, `${name}.png`); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, buf);
}
async function loadConfig(page, base, cfg) {
  await page.send('Emulation.setDeviceMetricsOverride', { width: cfg.width, height: cfg.height, deviceScaleFactor: 1, mobile: !!cfg.mobile });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: !!cfg.mobile, maxTouchPoints: 5 });
  const { identifier } = await page.send('Page.addScriptToEvaluateOnNewDocument', { source: 'try { localStorage.clear(); } catch (e) {}' });
  await page.send('Page.navigate', { url: `${base}/playable/?debug=1` });
  await page.waitFor('window.__oott && window.__oott.app && window.__oott.app.screen === "join" && document.querySelector(".join-cta")', `${cfg.name} join`, 12000);
  await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  await checkFonts(page, page.events, cfg.name);
  assert(await page.eval('getComputedStyle(document.querySelector(".join-cta")).fontFamily.includes("Public Sans")'), `${cfg.name}: Public Sans not applied`);
  await page.eval(PAGE_HELPERS);
  await page.eval('window.__clicks = []; document.addEventListener("click", (e) => { window.__lastClick = e.target; window.__clicks.push((e.target.closest && e.target.closest("[data-act]") || {}).dataset ? e.target.closest("[data-act]").dataset.act : e.target.tagName); }, true);');
  await tap(page, '[data-act="join-start"]', { touch: !!cfg.mobile });
  await page.waitFor('__oott.app.screen === "world" && __oott.view.joined && __oott.view.tick > 0', `${cfg.name} live join`, 10000);
  eq(await page.eval('__oott.app.serverUrl'), `ws://127.0.0.1:${state.bridgePort}/ws`, `${cfg.name}: WsAdapter server URL`);
  if (await page.eval('!!document.querySelector(".orient-card")')) await tap(page, '[data-act="skip-tips"]', { touch: !!cfg.mobile });
  assert(!(await page.eval('!!document.querySelector(".orient-card")')), `${cfg.name}: tips dismissed`);
}
async function liveMovement(page, cfg) {
  const before = await page.eval('({ x: __oott.view.player.x, y: __oott.view.player.y })');
  if (cfg.mobile) {
    const z = await page.eval('__e2e.rect(\'[data-hud="stick-zone"]\')'), zx = z.x + Math.min(z.w / 2, 110), zy = z.y + Math.min(z.h / 2, 80);
    await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: zx, y: zy, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
    await page.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: zx + 30, y: zy - 36, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
    await page.waitFor('__oott.view.player.moving && __oott.client.lastMoveSent.dx + __oott.client.lastMoveSent.dy !== 0', `${cfg.name} stick`, 1500);
    await sleep(420); await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    const code = before.x < 5000 ? 'KeyD' : 'KeyA', k = code === 'KeyD' ? 'd' : 'a';
    await key(page, 'keyDown', code, k); await sleep(420); await key(page, 'keyUp', code, k);
  }
  await page.waitFor('!__oott.view.player.moving', `${cfg.name} movement stop`, 2500);
  const moved = await page.eval('({ x: __oott.view.player.x, y: __oott.view.player.y })');
  assert(Math.hypot(moved.x - before.x, moved.y - before.y) > 8, `${cfg.name}: server-authoritative movement stayed put (${JSON.stringify([before, moved])})`);
  await sleep(120); return moved;
}
async function ensureBots(page) {
  if (await page.eval('__oott.view.fleetSize >= 17')) return;
  let ok = false;
  for (let i = 0; i < 6 && !ok; i++) {
    await sleep(i === 0 ? 2200 : 900); await page.eval('__oott.client.sync()');
    try { await page.waitFor('__oott.view.fleetSize >= 17', 'fleet sync', 1300); ok = true; } catch { /* retry */ }
  }
  assert(ok, `live fleet snapshot never reached ${BOT_COUNT + 1} players`);
}
async function waitFleetMove(page, timeout = 10000) {
  const end = Date.now() + timeout; let best = null, last = 'no nearby bots';
  while (Date.now() < end) {
    const obs = await page.eval('window.__fleetObs && window.__fleetObs.moved');
    if (obs && obs.delta > 0.5) return obs;
    if (await page.eval('__oott.view.bots.length')) {
      const b1 = await page.eval('__oott.view.bots.map((b) => [b.id, b.x, b.y])');
      await sleep(900);
      const b2 = await page.eval('__oott.view.bots.map((b) => [b.id, b.x, b.y])'), m = new Map(b2.map(([id, x, y]) => [id, [x, y]]));
      for (const [id, x, y] of b1) { const o = m.get(id); if (!o) continue; const d = Math.hypot(o[0] - x, o[1] - y); if (!best || d > best.delta) best = { id, delta: d, ms: 900, from: [x, y], to: o }; }
      if (best && best.delta > 0.5) return best;
      last = best ? `max matching bot delta ${best.delta.toFixed(2)}u` : 'no matching nearby bot IDs';
    } else await sleep(150);
  }
  throw new Error(`live tide-bot fleet movement not observed in AOI (${last})`);
}
async function runDesktopLoop(page, cfg, ev, atoll) {
  const steps = [], step = (s) => steps.push(s), e = (expr) => page.eval(expr);
  eq(await e('__oott.view.hotspot.atollIndex'), HOTSPOT_ATOLL, 'live hotspot atoll');
  await ensureBots(page);
  assert((await e('__oott.view.fleetSize')) >= BOT_COUNT + 1, 'tide-bot fleet present in live view');
  await e(`(() => { if (window.__fleetObs) return; const o = window.__fleetObs = { moved: null, hist: new Map() }; setInterval(() => { const v = window.__oott && window.__oott.view; if (!v || !Array.isArray(v.bots)) return; const now = performance.now(); for (const b of v.bots) { const h = o.hist.get(b.id) || []; h.push([now, b.x, b.y]); while (h.length && now - h[0][0] > 1250) h.shift(); o.hist.set(b.id, h); for (const [t, x, y] of h) { const dt = now - t; if (dt >= 800 && dt <= 1200) { const d = Math.hypot(b.x - x, b.y - y); if (d > 0.5 && !o.moved) o.moved = { id: b.id, delta: d, ms: Math.round(dt), from: [x, y], to: [b.x, b.y] }; } } } }, 100); })()`);
  const t0 = await e('__oott.view.tick'); await page.waitFor(`__oott.view.tick > ${t0} + 1`, 'live server ticks', 2500);
  step('join+ws-adapter+ticks');
  await liveMovement(page, cfg); step('fleet+movement');
  await tap(page, '[data-act="open"][data-sheet="chart"]', {});
  await page.waitFor('__oott.app.sheet && __oott.app.sheet.kind === "chart"', 'chart sheet');
  await tap(page, `[data-fkey="chart-atoll-${HOTSPOT_ATOLL}"]`, {}); eq(await e('__oott.app.sheet.sel'), HOTSPOT_ATOLL, 'chart hotspot selection');
  await tap(page, '[data-fkey="chart-course"]', {});
  await page.waitFor('__oott.app.sheet === null && __oott.client.course && __oott.client.course.atollIndex === ' + HOTSPOT_ATOLL, 'course set');
  const stopped = await e(`__e2e.stopCourseNear(${atoll.cx}, ${atoll.cy}, 560)`);
  await page.waitFor('!__oott.client.course && !__oott.view.player.moving', 'stopped at reef edge', 2500); await sleep(160);
  const castAt = await e('({ x: __oott.view.player.x, y: __oott.view.player.y, dhot: Math.hypot(__oott.view.player.x - __oott.view.hotspot.x, __oott.view.player.y - __oott.view.hotspot.y) })');
  assert(castAt.dhot > 440 && castAt.dhot < 660, `fish spot outside wake cast band: ${JSON.stringify({ stopped, castAt })}`);
  step('set-course+reef-stop');
  const fishBefore = await e('({ hold: __oott.view.player.holdCount, cash: __oott.view.player.cashCents })');
  await tap(page, '[data-hud="primary"]', {});
  await page.waitFor('__oott.view.cast && __oott.view.cast.kind === "fish"', 'fish cast ok', 3000);
  eq(await e('__oott.view.cast.zone'), 0, 'Skiff cast in Zone 1 clamps to Zone 0');
  await page.waitFor('__oott.view.cast && __oott.view.cast.biting', 'fish bite', 9000);
  assert((await e('document.querySelector("[data-hud=\\"primary\\"]").textContent')).includes('Hook'), 'hook verb shown');
  await sleep(140); await tap(page, '[data-hud="primary"]', {});
  await page.waitFor('!!__oott.client.fight && __oott.client.fight.isTitan === false', 'fish fight', 3000);
  const fight = await e('__e2e.liveFight({ timeout: 16000 })');
  await page.waitFor('!__oott.client.fight', 'fish server result', 5000);
  const afterFish = await e('({ hold: __oott.view.player.holdCount, cash: __oott.view.player.cashCents })');
  if (afterFish.hold === fishBefore.hold && afterFish.cash > fishBefore.cash) {
    const err = new Error(`release-only fish roll (bounty $${(afterFish.cash / 100).toFixed(2)}) — retrying a fresh server for a hold fish`); err.retryable = true; throw err;
  }
  eq(afterFish.hold, fishBefore.hold + 1, 'fish landed in hold');
  assert(fight.presses > 0, `live fight input did not land fish ${JSON.stringify(fight)}`);
  if (await e('__oott.app.dialog && __oott.app.dialog.kind === "catch"')) { await sleep(180); await tap(page, '[data-fkey="catch-back"]', {}); await page.waitFor('__oott.app.dialog === null', 'catch card dismissed'); }
  await checkOverlap(page, cfg.name, 'fish-fight'); step('fish-fight+hold');
  await tap(page, '[data-act="open"][data-sheet="chart"]', {});
  await page.waitFor('__oott.app.sheet && __oott.app.sheet.kind === "chart"', 'chart sheet 2');
  await tap(page, `[data-fkey="chart-atoll-${HOTSPOT_ATOLL}"]`, {}); await tap(page, '[data-fkey="chart-course"]', {});
  await page.waitFor('__oott.app.sheet === null && __oott.client.course && __oott.client.course.atollIndex === ' + HOTSPOT_ATOLL, 'titan course set');
  await page.waitFor('!__oott.client.course && !__oott.view.player.moving && Math.hypot(__oott.view.player.x - __oott.view.hotspot.x, __oott.view.player.y - __oott.view.hotspot.y) <= 280', 'arrive at wake', 12000);
  const wakeDist = await e('__e2e.walkTo(__oott.view.hotspot.x, __oott.view.hotspot.y, 50)'); await sleep(180); const pos0 = await e('({ x: __oott.view.player.x, y: __oott.view.player.y })'); await sleep(150);
  assert(wakeDist <= 70 && await e('!__oott.view.player.moving && Math.hypot(__oott.view.player.x - ' + pos0.x + ', __oott.view.player.y - ' + pos0.y + ') < 0.01'), `walked to wake & stopped (${wakeDist.toFixed(1)}u)`);
  assert(await e('__oott.view.player.docked'), 'docked at hotspot atoll'); const cashBeforeTitan = await e('__oott.view.player.cashCents');
  await tap(page, '[data-hud="primary"]', {});
  await page.waitFor('__oott.view.cast && __oott.view.cast.kind === "titan"', 'titan cast ok', 3000);
  await page.waitFor('__oott.view.cast && __oott.view.cast.biting', 'titan bite', 8000);
  await sleep(140); await tap(page, '[data-hud="primary"]', {});
  await page.waitFor('!!__oott.client.fight && __oott.client.fight.isTitan === true', 'titan fight', 3000);
  eq(await e('__oott.view.fight.phases.length'), 2, 'The Commodore fight phases');
  const tf = await e('__e2e.liveFight({ timeout: 22000 })');
  assert(tf.tagReady && tf.presses > 0, `live input did not reach Titan tag-ready ${JSON.stringify(tf)}`);
  await page.waitFor('__oott.client.tagReady', 'tag ready event', 2000);
  await checkOverlap(page, cfg.name, 'titan-fight');
  await tap(page, '[data-hud="primary"]', {});
  await page.waitFor('!__oott.client.fight && __oott.app.tagCard && __oott.app.tagCard.data.newStamp', 'tag result', 4000);
  const tag = await e('({ card: __oott.app.tagCard.data, stamps: __oott.view.player.stampsTotal, cash: __oott.view.player.cashCents, period: __oott.view.period })');
  eq(tag.card.titanId, 0, 'tagged The Commodore');
  eq(tag.cash, tag.card.cashCents, 'tag cash matches S_TAG_RESULT');
  eq(tag.card.cashCents - cashBeforeTitan, tag.card.bountyCents + tag.card.stampBonusCents, 'tag cash delta = bounty + stamp bonus');
  assert(tag.card.bountyCents > 0 && tag.card.stampBonusCents >= 2500 && tag.stamps >= 1 && tag.period === 0, `tag reward missing ${JSON.stringify(tag)}`);
  step('set-course+titan+tag');
  await tap(page, '[data-act="dismiss-tag"]', {}); await page.waitFor('__oott.app.tagCard === null', 'tag card dismissed');
  await tap(page, '[data-hud="ticket"]', {}); try { await page.waitFor('__oott.app.sheet && __oott.app.sheet.kind === "tidebook"', 'tidebook sheet'); } catch (err) { throw new Error(`tidebook open failed: ${JSON.stringify(await e('({ sheet: __oott.app.sheet, dialog: __oott.app.dialog && __oott.app.dialog.kind, fight: !!__oott.client.fight, screen: __oott.app.screen, tick: __oott.view.tick, phase: __oott.view.phase, clicks: window.__clicks.slice(-6), ticket: document.querySelector("[data-hud=ticket]") && document.querySelector("[data-hud=ticket]").textContent.trim() })'))}`); }
  await page.waitFor('document.querySelectorAll(".cand").length >= 2', 'tidebook candidates');
  await tap(page, '.cand', {}); assert(await e('__oott.app.ui.tbDraft.atoll != null'), 'candidate picked');
  await tap(page, '[data-fkey="tb-q1"]', {}); eq(await e('__oott.app.ui.tbDraft.stake'), 1, 'stake 1 chit');
  await tap(page, '[data-fkey="tb-review"]', {}); await page.waitFor('!!document.querySelector(".review-slip")', 'review slip');
  await tap(page, '[data-fkey="tb-sign"]', {}); await page.waitFor('__oott.view.tidebook.slip && __oott.view.tidebook.slip.period === 0', 'slip signed', 3000);
  const slip = await e('({ slip: __oott.view.tidebook.slip, bal: __oott.view.tidebook.balanceTenths })');
  eq(slip.slip.stake, 1, 'signed stake'); assert(slip.bal < 200, `chit balance escrowed ${slip.bal}`);
  await page.waitFor('__oott.view.tidebook.locked && __oott.view.phase === "hush"', 'hush lock', 25000);
  assert(await e('__oott.view.tidebook.slip && __oott.view.tidebook.slip.locked'), 'slip locked at Hush');
  await page.waitFor('__oott.view.period >= 1 && __oott.view.tidebook.lastResult && __oott.view.tidebook.session.settled >= 1', 'turn settlement', 18000);
  const settle = await e('({ res: __oott.view.tidebook.lastResult, sess: __oott.view.tidebook.session, ui: __oott.app.tideResult, card: !!document.querySelector(".result-card"), bal: __oott.view.tidebook.balanceTenths })');
  assert(settle.res.hadSlip && ['win', 'lose', 'void'].includes(settle.res.outcome) && settle.ui && settle.ui.period === 0 && settle.card, `settle result ${JSON.stringify(settle)}`);
  eq(settle.sess.settled, 1, 'session settled count'); eq(settle.sess.stakedChits, 1, 'session staked chits');
  assert(settle.sess.wins + settle.sess.losses <= 1 && settle.sess.netTenths === settle.res.creditTenths - settle.res.stakeTenths && settle.res.balanceTenths === settle.bal, `session stats ${JSON.stringify(settle)}`);
  step('tidebook+lock+settlement');
  const fleetMove = await waitFleetMove(page, 8000); step(`fleet-move(${fleetMove.id}:+${fleetMove.delta.toFixed(1)}u/${fleetMove.ms}ms)`);
  await tap(page, '[data-fkey="tb-next"]', {}); await tap(page, '[data-fkey="sheet-close"]', {}); await page.waitFor('__oott.app.sheet === null', 'tidebook closed');
  assert(await e('__oott.view.player.docked'), 'docked before trading');
  await tap(page, '[data-hud="wallet"]', {}); await page.waitFor('__oott.app.sheet && __oott.app.sheet.kind === "quartermaster"', 'quartermaster');
  eq(await e('__oott.app.sheet.tab'), 'sell', 'quartermaster sell tab');
  const trade0 = await e('({ cash: __oott.view.player.cashCents, hold: __oott.view.player.holdCount, val: __oott.view.player.holdValueCents })');
  assert(trade0.hold > 0, 'hold has fish to sell');
  await tap(page, '[data-act="qm-sell"]', {}); await page.waitFor('__oott.view.player.holdCount === 0', 'hold sold');
  const sold = await e('({ cash: __oott.view.player.cashCents, last: __oott.app.lastSell })');
  eq(sold.cash, trade0.cash + trade0.val, 'cash after sale'); assert(sold.last && sold.last.count >= 1, 'S_SELL recorded');
  await tap(page, '[data-act="qm-tab"][data-tab="crates"]', {}); await page.waitFor('!!document.querySelector("[data-act=\\"qm-open-crate\\"][data-tier=\\"0\\"]")', 'crates tab');
  await page.waitFor('!document.querySelector("[data-act=\\"qm-open-crate\\"][data-tier=\\"0\\"]").disabled', 'Tackle Tin affordable');
  const cratePrice = await e('__oott.view.crates.offers[0].priceCents'); assert(cratePrice <= sold.cash, `Tackle Tin price ${cratePrice} > cash ${sold.cash}`);
  await tap(page, '[data-act="qm-open-crate"][data-tier="0"]', {}); await page.waitFor('__oott.app.dialog && __oott.app.dialog.kind === "crate"', 'crate reveal');
  eq(await e('document.querySelectorAll(".pick-card").length'), 3, '3 crate cards');
  await tap(page, '.pick-card[data-index="0"]', {}); await page.waitFor('__oott.app.ui.crateSel === 0', 'crate card selected', 1500);
  await tap(page, '[data-act="crate-keep"]', {}); await page.waitFor('__oott.app.dialog === null', 'crate kept');
  const kept = await e('({ last: __oott.app.lastKept, stats: __oott.view.player.stats, cash: __oott.view.player.cashCents })');
  assert(kept.last && kept.stats.some((x) => x > 0), `crate upgrade applied ${JSON.stringify(kept)}`); eq(kept.cash, sold.cash - cratePrice, 'cash after crate');
  await tap(page, '[data-fkey="sheet-close"]', {}); await page.waitFor('__oott.app.sheet === null', 'quartermaster closed'); step('dock+sell+crate');
  await tap(page, '[data-act="open"][data-sheet="radio"]', {}); await page.waitFor('__oott.app.sheet && __oott.app.sheet.kind === "radio"', 'radio sheet');
  await tap(page, '#radio-input', { touch: false }); await page.send('Input.insertText', { text: 'Ahoy from the reef' }); await sleep(50);
  eq(await e('__oott.app.ui.radioDraft'), 'Ahoy from the reef', 'radio draft');
  const chatBefore = await e('__oott.client.chat.length');
  await tap(page, '[data-act="radio-send"]', {});
  await page.waitFor('__oott.view.lastChat && __oott.view.lastChat.text === "Ahoy from the reef" && __oott.view.lastChat.from === "own" && __oott.app.ui.radioDraft === "" && __oott.app.ui.radioErr === "" && !__oott.app.ui.radioPending', 'server chat echo + ack', 2500);
  eq(await e('__oott.client.chat.length'), chatBefore + 1, 'S_CHAT appended');
  assert(await e('document.querySelector(".radio-feed").textContent.includes("Ahoy from the reef")'), 'chat rendered');
  await tap(page, '[data-fkey="sheet-close"]', {}); await page.waitFor('__oott.app.sheet === null && __oott.app.dialog === null', 'radio closed cleanly'); step('chat');
  await takeShot(page, cfg, 'live-desktop'); await checkOverlap(page, cfg.name, 'idle');
  ev.expectedWsUrl = `ws://127.0.0.1:${state.bridgePort}/ws`; ev.ignoreWs = true;
  try {
    await page.eval('window.__oldAdapter = __oott.app.adapter'); await stopChild(state.bridge);
    await page.waitFor('__oott.app.screen === "reconnect" && document.querySelector("[data-act=\\"reconnect-ws\\"]")', 'reconnect card', 6000);
    state.bridge = await startBridge(state.bridgePort, state.serverPort);
    await tap(page, '[data-act="reconnect-ws"]', {});
    await page.waitFor('__oott.app.screen === "world" && __oott.view.joined && __oott.app.adapter !== window.__oldAdapter && __oott.app.adapter.getView().joined', 'rejoined', 8000);
    const rt0 = await e('__oott.view.tick'); await page.waitFor(`__oott.view.tick > ${rt0} + 1`, 'ticks after reconnect', 3000);
    assert(await e(`__oott.app.serverUrl === "ws://127.0.0.1:${state.bridgePort}/ws"`), 'reconnect keeps live WS URL');
    assert(await e('__oott.view.fleetSize') >= BOT_COUNT + 1, 'reconnect snapshot includes bot fleet');
    await sleep(150);
  } finally { ev.ignoreWs = false; ev.expectedWsUrl = null; }
  assert(ev.ignoredWs.length <= 6, `reconnect expected WS errors not bounded ${JSON.stringify(ev.ignoredWs)}`);
  step('reconnect');
  await tap(page, '[data-act="open"][data-sheet="settings"]', {}); await page.waitFor('__oott.app.sheet && __oott.app.sheet.kind === "settings"', 'settings sheet');
  await tap(page, '[data-act="leave-watch"]', {}); await page.waitFor('__oott.app.dialog && __oott.app.dialog.kind === "session"', 'leave watch dialog');
  await tap(page, '[data-act="session-fresh"]', {});
  await page.waitFor('__oott.app.screen === "world" && __oott.view.joined && __oott.view.player.cashCents === 0 && __oott.view.player.holdCount === 0', 'fresh watch joined', 8000);
  const ft0 = await e('__oott.view.tick'); await page.waitFor(`__oott.view.tick > ${ft0} + 1`, 'fresh watch ticks', 3000); step('fresh-watch');
  await checkErrors(page, ev, cfg.name); return steps;
}
async function runDesktop(page, base) {
  const cfg = CONFIGS[0]; let ev = newEvents(); page.events = ev; let lastErr = null;
  for (let boot = 1; boot <= 90; boot++) {
    if (boot > 1) {
      await page.send('Page.navigate', { url: 'about:blank' }); await sleep(60);
      await stopChild(state.bot); await stopChild(state.server);
      state.server = await startServer(state.serverPort); state.bot = await startBot(state.serverPort);
      page.events = ev = newEvents();
    }
    await loadConfig(page, base, cfg);
    const atoll = await page.eval('__oott.app.data.atolls[__oott.view.hotspot.atollIndex]');
    const dCenter = await page.eval(`Math.hypot(__oott.view.player.x - ${atoll.cx}, __oott.view.player.y - ${atoll.cy})`);
    if (dCenter < 440 || dCenter > MAX_SAIL_DIST) { lastErr = new Error(`spawn ${dCenter.toFixed(0)}u from atoll outside sail band`); continue; }
    try { return { boot, steps: await runDesktopLoop(page, cfg, ev, atoll), spawnDist: Math.round(dCenter) }; }
    catch (err) { if (err && err.retryable) { lastErr = err; continue; } throw err; }
  }
  throw lastErr || new Error('desktop live loop did not find a usable spawn');
}
async function runLiveConfig(page, base, cfg) {
  const ev = newEvents(); page.events = ev; await loadConfig(page, base, cfg);
  eq(await page.eval('__oott.app.layout'), cfg.mobile ? 'phone' : 'desktop', `${cfg.name}: layout`);
  await checkOverlap(page, cfg.name, 'idle');
  if (cfg.left) {
    await tap(page, '[data-act="open"][data-sheet="settings"]', { touch: true }); await page.waitFor('__oott.app.sheet && __oott.app.sheet.kind === "settings"', `${cfg.name} settings`);
    await tap(page, '[data-pref="leftHanded"]', { touch: true });
    assert(await page.eval('__oott.app.prefs.leftHanded && __oott.app.root.dataset.hand === "left"'), `${cfg.name}: left-handed pref`);
    await tap(page, '[data-fkey="sheet-close"]', { touch: true }); await page.waitFor('__oott.app.sheet === null', `${cfg.name} settings close`);
  }
  const t0 = await page.eval('__oott.view.tick'); await page.waitFor(`__oott.view.tick > ${t0} + 1`, `${cfg.name}: live ticks`, 2500);
  assert((await page.eval('__oott.view.fleetSize')) >= 2, `${cfg.name}: live fleet snapshot`);
  await liveMovement(page, cfg); await takeShot(page, cfg, 'live');
  await tap(page, '[data-act="open"][data-sheet="radio"]', { touch: !!cfg.mobile }); await page.waitFor('__oott.app.sheet && __oott.app.sheet.kind === "radio"', `${cfg.name} radio`);
  await tap(page, '#radio-input', { touch: false });
  const msg = `Ping from ${cfg.name}`; await page.send('Input.insertText', { text: msg }); await sleep(50);
  await tap(page, '[data-act="radio-send"]', { touch: !!cfg.mobile });
  await page.waitFor(`__oott.view.lastChat && __oott.view.lastChat.text === ${JSON.stringify(msg)} && __oott.view.lastChat.from === "own" && __oott.app.ui.radioDraft === "" && __oott.app.ui.radioErr === "" && !__oott.app.ui.radioPending`, `${cfg.name} chat echo`, 2500);
  await tap(page, '[data-fkey="sheet-close"]', { touch: !!cfg.mobile }); await page.waitFor('__oott.app.sheet === null && __oott.app.dialog === null', `${cfg.name} radio close`);
  await checkOverlap(page, cfg.name, 'post-chat'); await checkErrors(page, ev, cfg.name);
  return ['join+ws+ticks', 'fleet+movement', 'radio+chat', cfg.left ? 'left-handed' : null].filter(Boolean);
}
async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true }); fs.mkdirSync('/tmp/opencode', { recursive: true });
  for (const [name, file] of [['tide-server', path.join(BIN, 'tide-server')], ['tide-bridge', path.join(BIN, 'tide-bridge')], ['tide-bot', path.join(BIN, 'tide-bot')]]) assert(fs.existsSync(file), `missing ${name} release binary — run: cargo build --release -p tide-server -p tide-bot -p tide-bridge`);
  assert(fs.existsSync(path.join(ROOT, TERRAIN)), `missing terrain map ${TERRAIN}`);
  state.serverPort = await freeUdpRange(4); state.bridgePort = await freePort();
  const base = `http://127.0.0.1:${state.bridgePort}`;
  let exitCode = 0;
  try {
    state.server = await startServer(state.serverPort);
    state.bridge = await startBridge(state.bridgePort, state.serverPort);
    state.bot = await startBot(state.serverPort);
    chromeState = await launchChrome();
    const target = await (await fetch(`http://127.0.0.1:${chromeState.port}/json/new?about:blank`, { method: 'PUT' })).json();
    const page = new Page(target.webSocketDebuggerUrl); await page.open(); wireEvents(page);
    for (const m of ['Runtime.enable', 'Page.enable', 'Network.enable', 'Log.enable']) await page.send(m);
    await page.send('Network.setCacheDisabled', { cacheDisabled: true });
    const started = Date.now(), desktop = await runDesktop(page, base);
    console.log(`PASS ${CONFIGS[0].name} (${((Date.now() - started) / 1000).toFixed(1)}s, boot attempts ${desktop.boot}, spawn ${desktop.spawnDist}u): ${desktop.steps.join(' → ')}`);
    for (const cfg of CONFIGS.slice(1)) {
      const t = Date.now(), steps = await runLiveConfig(page, base, cfg);
      console.log(`PASS ${cfg.name} (${((Date.now() - t) / 1000).toFixed(1)}s): ${steps.join(' → ')}`);
    }
    console.log(`\nAll ${CONFIGS.length} live-server configs passed: 0 console/page errors, 0 failed network/font requests, 0 HUD overlaps, 0 external URLs. Screenshots: ${OUT_DIR}`);
    await page.ws.close();
  } catch (err) {
    exitCode = 1; console.error('LIVE E2E FAILED:', err && err.stack || err);
    if (state.server) console.error('tide-server log tail:\n' + state.server.log.slice(-1200));
    if (state.bot) console.error('tide-bot log tail:\n' + state.bot.log.slice(-800));
  } finally { try { await stopAll(); } catch { /* noop */ } }
  process.exit(exitCode);
}
main();
