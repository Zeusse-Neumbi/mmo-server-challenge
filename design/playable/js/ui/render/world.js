// Top-down procedural world renderer: the Sixteen Reefs, Wake, boats, lines, FX.
// Canvas only; reads app.client.view / app.prefs / app.fx; never mutates state.
// Orchestrates layers under js/ui/render/ (palette, sea, atolls, titans, fleet, minimap).
import { clamp } from '../dom.js';
import { createSeaLayer } from './sea.js';
import { createAtollLayer } from './atolls.js';
import { createWakeLayer } from './titans.js';
import { createFleetLayer } from './fleet.js';
import { createMiniLayer } from './minimap.js';

/** The Lampwick's phase 2 dims the arena canvas only; the HUD is a separate DOM layer. */
export function lampwickArenaDim(app) {
  const fv = app && app.client && app.client.getFightView ? app.client.getFightView() : null;
  if (!fv || !fv.isTitan || (fv.phaseIndex || 0) < 1) return 0;
  const titans = app.data && app.data.titans;
  const rec = Array.isArray(titans) && fv.titanId != null
    ? titans.find((t) => t.id === fv.titanId) || titans[fv.titanId] || null
    : null;
  const name = rec ? rec.name : fv.heroName;
  return name === 'The Lampwick' ? 1 : 0;
}

export function createRenderer(app, canvas) {
  const ctx = canvas.getContext('2d');
  let W = 1, H = 1, dpr = 1;
  let zoom = app.layout === 'desktop' ? 3.2 : 2.6;
  const cam = { x: 1787.5, y: 1787.5, lastDx: 0, lastDy: -1 };
  let camReady = false;

  function tier() {
    const q = app.prefs.quality;
    if (q === 'high') return 'high'; if (q === 'mid') return 'mid'; if (q === 'low') return 'low';
    try { return window.matchMedia('(pointer: coarse)').matches ? 'mid' : 'high'; } catch (e) { return 'mid'; }
  }
  const dprCap = () => ({ high: 2, mid: 1.5, low: 1 })[tier()];
  const reduced = () => !!app.prefs.reducedVisuals;
  const motionReduced = () => !!app.prefs.reduceMotion;
  const still = () => reduced() || motionReduced();
  const normZoom = () => zoom / (app.layout === 'desktop' ? 3.2 : 2.6);

  const env = {
    W, H, dpr, ppu: 0.43, ctx, cam, reduced, motionReduced, still, tier,
    pose: { x: 0, y: 0, px: 0, py: 0, len: 0, ang: 0 },
  };

  const sea = createSeaLayer(env);
  const atolls = createAtollLayer(env);
  const wake = createWakeLayer(env);
  const fleet = createFleetLayer(env);
  const mini = createMiniLayer(env);

  let lastPaint = -Infinity;
  function resize() {
    const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, dprCap());
    if (w === W && h === H && canvas.width === Math.round(w * dpr)) return;
    W = w; H = h;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    env.W = W; env.H = H; env.dpr = dpr;
    lastPaint = -Infinity;
  }
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(resize).observe(canvas);
  window.addEventListener('resize', resize);
  resize();

  const viewOf = () => (app.client && app.client.view) || null;

  function render(now, dt) {
    // Modal sheets/dialogs cover or dim the world; throttle canvas work to <=30 fps.
    if ((app.sheet || app.dialog) && now - lastPaint < 1000 / 30) return;
    lastPaint = now;
    const view = viewOf();
    const d = Math.min(0.1, Math.max(0, (dt || 16) / 1000));
    env.ppu = (Math.min(W, H) / 900) * normZoom();
    const px = view && view.player ? view.player.x : cam.x, py = view && view.player ? view.player.y : cam.y;
    if (!camReady) { cam.x = px; cam.y = py; camReady = true; cam.lastDx = 0; cam.lastDy = -1; }
    else if (motionReduced()) { cam.x = px; cam.y = py; }
    else { const k = 1 - Math.pow(0.002, d); cam.x += (px - cam.x) * k; cam.y += (py - cam.y) * k; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    sea.drawBase(ctx, now);
    if (view) {
      sea.drawStructures(ctx, app, now);
      atolls.draw(ctx, app, view);
      wake.draw(ctx, view, now);
      fleet.drawFleet(ctx, view, now);
      fleet.drawCast(ctx, app, view, now);
      fleet.drawFight(ctx, view, now);
      fleet.drawFx(ctx, app, now);
      const dim = lampwickArenaDim(app);
      if (dim > 0) sea.drawArenaDim(ctx, dim);
      sea.drawVignette(ctx);
      fleet.drawOffscreenWake(ctx, view);
      mini.draw(now, app, view);
    } else {
      sea.drawVignette(ctx);
    }
  }

  return {
    render,
    getZoom: () => zoom,
    setZoom(z) { zoom = clamp(Number(z) || 3, 1.2, 6.0); },
    screenToWorld(cx, cy) { return { x: cam.x + (cx - W / 2) / env.ppu, y: cam.y + (cy - H / 2) / env.ppu }; },
    resize,
  };
}
