// Boot: load data, create the app + renderer, run the single rAF loop.
import { createApp } from './ui/app.js';

const DATA = ['gameplay', 'species', 'atolls', 'titans', 'crates', 'feed'];

export function resolveServerUrl(loc) {
  if (!loc || !loc.host) return null;
  const params = new URLSearchParams(loc.search || '');
  if (params.get('local') === '1') return null;
  const raw = params.get('server');
  const wsBase = `${loc.protocol === 'https:' ? 'wss:' : 'ws:'}//${loc.host}`;
  if (raw) {
    let url;
    try {
      url = raw.startsWith('/') && !raw.startsWith('//') ? new URL(raw, wsBase) : new URL(raw);
    } catch { return null; }
    if ((url.protocol !== 'ws:' && url.protocol !== 'wss:') || !url.host) return null;
    if (loc.protocol === 'https:' && url.protocol === 'ws:') return null;
    return url.href;
  }
  const path = loc.pathname || '';
  if (path === '/playable' || path.startsWith('/playable/')) return `${wsBase}/ws`;
  return null;
}

async function loadData() {
  const pairs = await Promise.all(DATA.map(async (name) => {
    const res = await fetch(`./data/${name}.json`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`${name}.json ${res.status}`);
    return [name, await res.json()];
  }));
  return Object.fromEntries(pairs);
}

export function bootError(err) {
  console.error(err);
  const layer = document.getElementById('boot-layer');
  if (!layer) return;
  layer.innerHTML = `<div class="scene scene--load" data-device="phone">
    <div class="load-shade"></div>
    <div class="load-error-card almanac" role="alertdialog" aria-modal="true" aria-labelledby="boot-err-title">
      <div class="err-glyph">!</div>
      <div class="kicker">Station One · Tide desk</div>
      <h2 id="boot-err-title">No answer from Station One.</h2>
      <p>Check your connection and try again.</p>
      <div class="load-error-actions"><button type="button" class="btn btn--primary btn--lg" data-act="retry-boot">Try again</button></div>
    </div>
  </div>`;
  const retry = layer.querySelector && layer.querySelector('[data-act="retry-boot"]');
  if (retry) { retry.addEventListener('click', () => window.location.reload()); if (retry.focus) retry.focus(); }
}

async function run() {
  let data;
  try { data = await loadData(); } catch (err) { bootError(err); return; }
  const params = new URLSearchParams(location.search);
  const seedParam = params.get('seed');
  let seedOverride = null;
  if (seedParam != null && seedParam !== '') {
    const n = Number(seedParam);
    seedOverride = Number.isFinite(n) ? n : hashString(seedParam);
  }
  const root = document.getElementById('app');
  const app = createApp({ root, data, seedOverride, debug: params.get('debug') === '1' });
  app.serverUrl = resolveServerUrl(location);
  if (app.debug) {
    window.__oott = {
      app,
      get client() { return app.client; },
      get adapter() { return app.adapter; },
      get view() { return app.client ? app.client.view : null; },
      advance(ticks = 1) {
        for (let i = 0; i < ticks; i++) { app.client.advanceTicks(1); app.view = app.client.view; }
        app.invalidate('debug');
        app.pulse(performance.now());
        if (app.renderer) app.renderer.render(performance.now(), 0);
        return app.client.view;
      },
      renderer() { return app.renderer; },
    };
  }

  // Renderer is optional at boot: a failure must not prevent the game loop.
  try {
    const mod = await import('./ui/render/world.js');
    app.renderer = mod.createRenderer(app, document.getElementById('world'));
  } catch (err) {
    console.warn('Renderer unavailable:', err);
    app.renderer = null;
  }

  await app.init();

  let raf = 0, last = performance.now(), running = false;
  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(100, Math.max(0, now - last));
    last = now;
    if (app.screen === 'world' && app.client) {
      app.client.frame(dt);
      app.view = app.client.view;
    }
    if (app.renderer) { try { app.renderer.render(now, dt); } catch (err) { console.error('render', err); } }
    if (app.screen === 'world') app.pulse(now);
  }
  function start() { if (!running) { running = true; last = performance.now(); raf = requestAnimationFrame(frame); } }
  function stop() { running = false; cancelAnimationFrame(raf); }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { stop(); app.sound.suspend(); }
    else { start(); app.sound.resume(); }
  });
  // Debug fast-forward can request a paused clock later; normal boot starts now.
  if (!params.has('paused')) start();
  if (params.get('screen') === 'join' && app.ui) app.showJoin();
}

function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) || 1;
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') run().catch((err) => bootError(err));
