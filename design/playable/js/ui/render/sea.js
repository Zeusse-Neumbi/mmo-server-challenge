// Sea surface: layered depth gradient, world-anchored bathymetric contours,
// two drifting wave-texture tiles, vignette, and cached rig/wreck/reef sprites.
import { TAU, hash, rng, makeCanvas, mod, glowSprite, drawGlow } from './palette.js';

const TILE_A = 236, TILE_B = 420, TILE_C = 460, SPR = 220;

function drawPattern(ctx, tile, size, ox, oy, res, W, H) {
  if (!tile) return;
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) return;
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(1 / res, 1 / res);
  ctx.fillStyle = pattern;
  ctx.fillRect(-ox * res, -oy * res, W * res, H * res);
  ctx.restore();
}

function buildWaves(res, size, count, seed, spec) {
  const c = makeCanvas(size * res, size * res), g = c.getContext('2d');
  g.scale(res, res); g.lineCap = 'round';
  const R = rng(seed);
  for (let pass = 0; pass < 2; pass++) {
    g.strokeStyle = pass ? spec.bright : spec.dim;
    g.lineWidth = pass ? spec.w2 : spec.w1;
    g.beginPath();
    const n = Math.round(count * (pass ? spec.share : 1));
    for (let i = 0; i < n; i++) {
      const x = R() * size, y = R() * size;
      const l = spec.len[0] + R() * (spec.len[1] - spec.len[0]);
      const h = spec.h[0] + R() * (spec.h[1] - spec.h[0]);
      const skew = (R() - 0.5) * h * 0.9;
      for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
        const cx = x + ox * size, cy = y + oy * size;
        if (cx + l < 0 || cx - l > size || cy + h + 6 < 0 || cy - h - 6 > size) continue;
        g.moveTo(cx - l, cy + skew * 0.2);
        g.quadraticCurveTo(cx - l * 0.45, cy - h, cx, cy);
        g.quadraticCurveTo(cx + l * 0.45, cy + h * 0.55, cx + l, cy - skew * 0.25);
      }
    }
    g.stroke();
  }
  // fine foam specks (baked, very low contrast)
  g.fillStyle = 'rgba(226,244,244,0.10)';
  const dots = Math.round(count * 0.45);
  for (let i = 0; i < dots; i++) {
    const x = R() * size, y = R() * size, w = 1.4 + R() * 2.4;
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
      const cx = x + ox * size, cy = y + oy * size;
      if (cx < -w || cx > size + w || cy < 0 || cy > size) continue;
      g.fillRect(cx, cy, w, 1);
    }
  }
  return c;
}

function buildContours(res, size, seed) {
  const c = makeCanvas(size * res, size * res), g = c.getContext('2d');
  g.scale(res, res); g.lineCap = 'round'; g.lineJoin = 'round';
  const R = rng(seed), lines = 6, sp = size / lines;
  for (let pass = 0; pass < 2; pass++) {
    g.strokeStyle = pass ? 'rgba(148,208,222,0.085)' : 'rgba(138,198,216,0.048)';
    g.lineWidth = pass ? 1.5 : 1;
    g.beginPath();
    for (let k = 0; k < lines; k++) {
      if ((k % 3 === 1) !== !!pass) continue;
      const y0 = (k + 0.45) * sp;
      const n1 = 1 + Math.floor(R() * 2), n2 = 2 + Math.floor(R() * 2);
      const p1 = R() * TAU, p2 = R() * TAU;
      const a1 = sp * (0.15 + R() * 0.10), a2 = sp * (0.05 + R() * 0.045);
      const fy = (x) => a1 * Math.sin(TAU * n1 * x / size + p1) + a2 * Math.sin(TAU * n2 * x / size + p2);
      for (let oy = -1; oy <= 1; oy++) {
        g.moveTo(0, y0 + oy * size + fy(0));
        for (let x = 10; x <= size; x += 10) g.lineTo(x, y0 + oy * size + fy(x));
      }
    }
    g.stroke();
  }
  // a couple of closed shoal rings for topo texture
  g.strokeStyle = 'rgba(148,208,222,0.07)'; g.lineWidth = 1.2;
  for (let s = 0; s < 2; s++) {
    const cx = size * (0.22 + s * 0.52) + R() * size * 0.08;
    const cy = size * (0.28 + s * 0.36) + R() * size * 0.08;
    for (let ring = 1; ring <= 3; ring++) {
      g.beginPath();
      for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
        g.moveTo(cx + ox * size + ring * 17, cy + oy * size);
        g.ellipse(cx + ox * size, cy + oy * size, ring * 17, ring * 10.5, 0.35, 0, TAU);
      }
      g.stroke();
    }
  }
  return c;
}

// ── structure sprites (unit: main radius 72 around centre 110) ─────────
function paintRig(g) {
  const r = 72;
  g.save(); g.translate(SPR / 2, SPR / 2); g.lineCap = 'round';
  for (const a of [0.78, 2.36, 3.93, 5.5]) {
    g.strokeStyle = 'rgba(7,17,21,0.72)'; g.lineWidth = 9;
    g.beginPath(); g.moveTo(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55); g.lineTo(Math.cos(a) * r * 1.48, Math.sin(a) * r * 1.48); g.stroke();
    g.strokeStyle = '#344A52'; g.lineWidth = 4.2;
    g.beginPath(); g.moveTo(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55); g.lineTo(Math.cos(a) * r * 1.48, Math.sin(a) * r * 1.48); g.stroke();
  }
  g.strokeStyle = 'rgba(74,106,116,0.55)'; g.lineWidth = 2.4;
  g.beginPath(); g.arc(0, 0, r * 1.15, 0, TAU); g.stroke();
  g.fillStyle = 'rgba(6,18,22,0.5)'; g.beginPath(); g.arc(3.5, 4.5, r * 0.88, 0, TAU); g.fill();
  g.fillStyle = '#1B2C33'; g.strokeStyle = '#486571'; g.lineWidth = 3;
  g.beginPath();
  for (let k = 0; k < 8; k++) { const a = k / 8 * TAU + 0.39, px = Math.cos(a) * r * 0.86, py = Math.sin(a) * r * 0.86; if (k === 0) g.moveTo(px, py); else g.lineTo(px, py); }
  g.closePath(); g.fill(); g.stroke();
  g.strokeStyle = 'rgba(126,158,168,0.2)'; g.lineWidth = 1.8;
  for (let k = -3; k <= 3; k++) { g.beginPath(); g.moveTo(-r * 0.6, k * r * 0.2); g.lineTo(r * 0.6, k * r * 0.2); g.stroke(); }
  g.strokeStyle = 'rgba(231,184,92,0.82)'; g.lineWidth = 3.2;
  g.beginPath(); g.moveTo(-r * 0.4, -r * 0.4); g.lineTo(r * 0.4, r * 0.4); g.moveTo(r * 0.4, -r * 0.4); g.lineTo(-r * 0.4, r * 0.4); g.stroke();
  g.strokeStyle = 'rgba(231,184,92,0.5)'; g.lineWidth = 2.2;
  g.beginPath(); g.rect(-r * 0.4, -r * 0.4, r * 0.8, r * 0.8); g.stroke();
  g.fillStyle = '#E7B85C';
  for (const a of [0.78, 2.36, 3.93, 5.5]) { g.beginPath(); g.arc(Math.cos(a) * r * 1.48, Math.sin(a) * r * 1.48, 3.4, 0, TAU); g.fill(); }
  g.strokeStyle = '#A9B8BA'; g.lineWidth = 3.4; g.lineCap = 'round';
  g.beginPath(); g.moveTo(0, 0); g.lineTo(r * 0.64, -r * 0.2); g.stroke();
  g.strokeStyle = 'rgba(16,22,24,0.85)'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(r * 0.64, -r * 0.2); g.lineTo(r * 0.64, r * 0.16); g.stroke();
  g.fillStyle = '#E7B85C'; g.beginPath(); g.arc(r * 0.64, r * 0.21, 3.6, 0, TAU); g.fill();
  g.fillStyle = '#141413'; g.beginPath(); g.arc(0, 0, r * 0.17, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(231,184,92,0.75)'; g.lineWidth = 2.2; g.stroke();
  g.restore();
}

function paintWreck(g) {
  const r = 72;
  g.save(); g.translate(SPR / 2, SPR / 2);
  const sh = g.createRadialGradient(0, 0, 4, 0, 0, r * 1.35);
  sh.addColorStop(0, 'rgba(205,184,137,0.16)'); sh.addColorStop(1, 'rgba(205,184,137,0)');
  g.fillStyle = sh; g.beginPath(); g.ellipse(0, 0, r * 1.3, r * 0.95, 0.3, 0, TAU); g.fill();
  g.rotate(0.55);
  // broken hull halves
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(6,16,20,0.5)'; g.lineWidth = 14;
  g.beginPath(); g.moveTo(-r * 0.85, -r * 0.26); g.quadraticCurveTo(-r * 0.25, -r * 0.46, r * 0.22, -r * 0.14); g.stroke();
  g.beginPath(); g.moveTo(-r * 0.5, r * 0.36); g.quadraticCurveTo(0.1 * r, r * 0.5, r * 0.78, r * 0.2); g.stroke();
  g.strokeStyle = '#3A3327'; g.lineWidth = 9;
  g.beginPath(); g.moveTo(-r * 0.85, -r * 0.26); g.quadraticCurveTo(-r * 0.25, -r * 0.46, r * 0.22, -r * 0.14); g.stroke();
  g.beginPath(); g.moveTo(-r * 0.5, r * 0.36); g.quadraticCurveTo(r * 0.1, r * 0.5, r * 0.78, r * 0.2); g.stroke();
  g.strokeStyle = 'rgba(176,156,122,0.75)'; g.lineWidth = 2.4;
  for (let k = 0; k < 4; k++) {
    const x = -r * 0.62 + k * r * 0.26;
    g.beginPath(); g.moveTo(x, -r * 0.36 + Math.abs(k - 1.5) * 3); g.lineTo(x + 4, -r * 0.12); g.stroke();
    g.beginPath(); g.moveTo(x - r * 0.1, r * 0.3); g.lineTo(x - r * 0.06, r * 0.5); g.stroke();
  }
  g.strokeStyle = 'rgba(190,176,146,0.6)'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(r * 0.06, -r * 0.18); g.lineTo(r * 0.3, -r * 0.62); g.stroke();
  g.fillStyle = 'rgba(143,193,221,0.5)'; g.beginPath(); g.arc(-r * 0.9, r * 0.1, 2.6, 0, TAU); g.fill();
  g.beginPath(); g.arc(-r * 0.72, -r * 0.46, 2, 0, TAU); g.fill();
  g.restore();
}

function paintReef(g) {
  const r = 72;
  g.save(); g.translate(SPR / 2, SPR / 2);
  const sh = g.createRadialGradient(0, 0, 6, 0, 0, r * 1.28);
  sh.addColorStop(0, 'rgba(86,196,186,0.30)'); sh.addColorStop(0.7, 'rgba(62,168,176,0.16)'); sh.addColorStop(1, 'rgba(40,130,150,0)');
  g.fillStyle = sh; g.beginPath(); g.arc(0, 0, r * 1.28, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(150,220,224,0.28)'; g.lineWidth = 2; g.setLineDash([7, 6]);
  g.beginPath(); g.arc(0, 0, r * 0.92, 0, TAU); g.stroke(); g.setLineDash([]);
  const R = rng(41);
  const cols = ['#D98873', '#E3A58F', '#57BEB4', '#E7B85C', '#C97A62'];
  for (let i = 0; i < 13; i++) {
    const a = R() * TAU, d = r * (0.12 + R() * 0.62), sz = 4 + R() * 5.5;
    g.fillStyle = 'rgba(8,40,46,0.35)'; g.beginPath(); g.arc(Math.cos(a) * d + 2, Math.sin(a) * d + 2.5, sz, 0, TAU); g.fill();
    g.fillStyle = cols[i % cols.length]; g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d, sz, 0, TAU); g.fill();
  }
  g.strokeStyle = 'rgba(38,86,58,0.7)'; g.lineWidth = 3.4; g.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const a = R() * TAU, d = r * (0.3 + R() * 0.42);
    g.beginPath(); g.moveTo(Math.cos(a) * d, Math.sin(a) * d);
    g.quadraticCurveTo(Math.cos(a) * d + 7, Math.sin(a) * d - 9, Math.cos(a) * d + 13, Math.sin(a) * d - 4); g.stroke();
  }
  g.restore();
}

export function createSeaLayer(env) {
  let gW = 0, gH = 0, grad = null, dusk = null, vignette = null, topShade = null, botShade = null;
  let tileKey = '', res = 1;
  let wavesA = null, wavesB = null, contours = null, ctKey = '';
  let sprRig = null, sprWreck = null, sprReef = null, sprLamp = null;

  function ensureGradients() {
    const W = env.W, H = env.H, ctx = env.ctx;
    if (W === gW && H === gH) return;
    gW = W; gH = H;
    grad = ctx.createLinearGradient(0, 0, W * 0.34, H);
    grad.addColorStop(0, '#05161E'); grad.addColorStop(0.34, '#0A2632');
    grad.addColorStop(0.68, '#0F3A46'); grad.addColorStop(1, '#174F58');
    dusk = ctx.createRadialGradient(W * 0.6, H * 0.16, 0, W * 0.6, H * 0.16, Math.max(W, H) * 0.95);
    dusk.addColorStop(0, 'rgba(96,178,172,0.20)'); dusk.addColorStop(0.45, 'rgba(62,140,146,0.09)'); dusk.addColorStop(1, 'rgba(20,60,72,0)');
    const vign = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.30, W / 2, H / 2, Math.hypot(W, H) * 0.58);
    vign.addColorStop(0, 'rgba(3,12,16,0)'); vign.addColorStop(0.62, 'rgba(3,12,16,0.10)'); vign.addColorStop(1, 'rgba(3,12,16,0.44)');
    vignette = vign;
    const tb = Math.min(118, H * 0.2), bb = Math.min(104, H * 0.19);
    topShade = ctx.createLinearGradient(0, 0, 0, tb);
    topShade.addColorStop(0, 'rgba(3,11,15,0.34)'); topShade.addColorStop(1, 'rgba(3,11,15,0)');
    botShade = ctx.createLinearGradient(0, H - bb, 0, H);
    botShade.addColorStop(0, 'rgba(3,11,15,0)'); botShade.addColorStop(1, 'rgba(3,11,15,0.36)');
  }

  function ensureTiles(tier) {
    const r = tier === 'high' ? Math.min(2, Math.max(1.25, env.dpr)) : tier === 'mid' ? Math.min(1.5, Math.max(1, env.dpr)) : 1;
    const key = tier + ':' + r.toFixed(2);
    if (key === tileKey) return;
    tileKey = key; res = r;
    wavesA = buildWaves(r, TILE_A, 34, 101, {
      dim: 'rgba(168,220,232,0.075)', bright: 'rgba(228,244,244,0.115)', w1: 1.15, w2: 1.5,
      len: [5, 12], h: [1.2, 2.5], share: 0.42,
    });
    wavesB = buildWaves(r, TILE_B, 15, 207, {
      dim: 'rgba(150,206,220,0.052)', bright: 'rgba(196,230,236,0.07)', w1: 1.6, w2: 2.1,
      len: [18, 42], h: [3, 5.6], share: 0.45,
    });
    ctKey = '';
  }

  function ensureContours(ppu, tier) {
    const key = tier + ':' + Math.round(Math.log(ppu) / Math.log(1.07));
    if (key === ctKey) return;
    ctKey = key;
    contours = buildContours(res, TILE_C, 303);
  }

  function drawBase(ctx, now) {
    ensureGradients();
    const W = env.W, H = env.H, ppu = env.ppu, cam = env.cam, tier = env.tier();
    ensureTiles(tier); ensureContours(ppu, tier);
    ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = dusk; ctx.fillRect(0, 0, W, H);
    // world-anchored bathymetric contour pattern
    const sx = -cam.x * ppu + W / 2, sy = -cam.y * ppu + H / 2;
    if (contours) drawPattern(ctx, contours, TILE_C, mod(sx, TILE_C), mod(sy, TILE_C), res, W, H);
    // drifting wave texture (static offsets under reduce-motion)
    const t = (env.still ? env.still() : env.reduced()) ? 0 : now / 1000;
    drawPattern(ctx, wavesB, TILE_B, mod(-t * 3.0 + 37, TILE_B), mod(t * 1.15 + 21, TILE_B), res, W, H);
    drawPattern(ctx, wavesA, TILE_A, mod(t * 6.2 + 91, TILE_A), mod(t * 2.5 + 57, TILE_A), res, W, H);
  }

  function drawVignette(ctx) {
    ensureGradients();
    const W = env.W, H = env.H;
    ctx.fillStyle = vignette; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = topShade; ctx.fillRect(0, 0, W, Math.min(118, H * 0.2));
    ctx.fillStyle = botShade; ctx.fillRect(0, H - Math.min(104, H * 0.19), W, Math.min(104, H * 0.19));
  }

  function ensureSprites() {
    if (sprRig) return;
    const mk = (paint) => { const c = makeCanvas(SPR, SPR); paint(c.getContext('2d')); return c; };
    sprRig = mk(paintRig); sprWreck = mk(paintWreck); sprReef = mk(paintReef);
    sprLamp = glowSprite('231,184,92', 64);
  }

  // Phase-2 Lampwick arena tint: flat, contrast-safe, canvas-only (HUD is DOM).
  function drawArenaDim(ctx, amount) {
    if (!(amount > 0)) return;
    const a = Math.min(0.4, 0.36 * amount).toFixed(3);
    ctx.save();
    ctx.fillStyle = `rgba(2, 10, 14, ${a})`;
    ctx.fillRect(0, 0, env.W, env.H);
    ctx.restore();
  }

  function drawStructures(ctx, app, now) {
    ensureSprites();
    const st = app.data.species.structures || [];
    const ppu = env.ppu, cam = env.cam, W = env.W, H = env.H;
    const t = (env.still ? env.still() : env.reduced()) ? 0 : now / 1000;
    for (const s of st) {
      const x = (s.x - cam.x) * ppu + W / 2, y = (s.y - cam.y) * ppu + H / 2;
      const r = Math.max(2, s.r * ppu * 0.55), ext = r * (SPR / 2) / 72;
      if (x < -ext || x > W + ext || y < -ext || y > H + ext) continue;
      if (s.kind === 'rig') {
        ctx.drawImage(sprRig, x - ext, y - ext, ext * 2, ext * 2);
        const pulse = (env.still ? env.still() : env.reduced()) ? 0.75 : 0.45 + 0.4 * (0.5 + 0.5 * Math.sin(t * 2.1 + s.x * 0.01));
        if (!env.reduced()) drawGlow(ctx, sprLamp, x, y, Math.max(9, r * 0.55), pulse);
        ctx.fillStyle = 'rgba(255,236,190,' + (0.55 + pulse * 0.4).toFixed(2) + ')';
        ctx.beginPath(); ctx.arc(x, y, Math.max(1.4, r * 0.075), 0, TAU); ctx.fill();
      } else {
        ctx.drawImage(s.kind === 'wreck' ? sprWreck : sprReef, x - ext, y - ext, ext * 2, ext * 2);
      }
    }
  }

  return { drawBase, drawVignette, drawStructures, drawArenaDim };
}
