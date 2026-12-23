// Shared palette, deterministic hash, blob path helpers and cached sprite factories.
export const TAU = Math.PI * 2;

export const C = {
  seaInk: '#05161D', sea0: '#071C25', sea1: '#0B2A35', sea2: '#11404B',
  seaLight: '#8FC1DD', foam: '#F5F4ED', night: '#141413',
  gold: '#E7B85C', goldHi: '#F7D58A', goldLo: '#A97C32',
  hullTrim: '#1B365D', coral: '#C96D55',
  sand: '#D6BF8C', sandLo: '#9C8659', sandHi: '#EDDCB0',
  leaf: '#4E6A44', leaf2: '#6D8852',
};

export function hash(n) {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
}

export function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
export function mod(v, m) { return ((v % m) + m) % m; }
export function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
}

/** Add a smooth, closed, wobbly blob subpath (no beginPath). */
export function blobSub(ctx, r, seed, wob = 0.06, n = 14, ox = 0, oy = 0) {
  const a1 = hash(seed * 3 + 1) * TAU, a2 = hash(seed * 5 + 2) * TAU, a3 = hash(seed * 7 + 3) * TAU;
  const w1 = wob * (0.55 + hash(seed * 11 + 4) * 0.45);
  const w2 = wob * (0.3 + hash(seed * 13 + 5) * 0.4);
  const w3 = wob * 0.2;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const rr = r * (1 + w1 * Math.sin(a * 2 + a1) + w2 * Math.sin(a * 3 + a2) + w3 * Math.sin(a * 5 + a3));
    pts.push([ox + Math.cos(a) * rr, oy + Math.sin(a) * rr]);
  }
  smoothClosed(ctx, pts);
}

export function smoothClosed(ctx, pts) {
  const n = pts.length;
  if (!n) return;
  const l = pts[n - 1], f = pts[0];
  ctx.moveTo((l[0] + f[0]) / 2, (l[1] + f[1]) / 2);
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    ctx.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
  }
  ctx.closePath();
}

const glowCache = new Map();
/** Soft radial light sprite tinted with an "r,g,b" triple (cached per colour + size). */
export function glowSprite(triple, size = 128) {
  const key = triple + ':' + size;
  const hit = glowCache.get(key);
  if (hit) return hit;
  const c = makeCanvas(size, size), g = c.getContext('2d'), r = size / 2;
  const gr = g.createRadialGradient(r, r, 0, r, r, r);
  gr.addColorStop(0, `rgba(${triple},0.95)`);
  gr.addColorStop(0.26, `rgba(${triple},0.55)`);
  gr.addColorStop(0.58, `rgba(${triple},0.16)`);
  gr.addColorStop(1, `rgba(${triple},0)`);
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  glowCache.set(key, c);
  return c;
}

/** Draw a centred glow sprite scaled to radius `rad` CSS px. */
export function drawGlow(ctx, sprite, x, y, rad, alpha) {
  if (alpha <= 0.002) return;
  const prev = ctx.globalAlpha;
  ctx.globalAlpha = prev * alpha;
  ctx.drawImage(sprite, x - rad, y - rad, rad * 2, rad * 2);
  ctx.globalAlpha = prev;
}
