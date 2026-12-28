// The Sixteen Reefs: each atoll illustration is painted once into a cached
// offscreen canvas (quantised by on-screen pixel radius) and blitted per frame;
// medallion, visited dot and name plate stay vector-crisp on top.
import { TAU, C, hash, rng, makeCanvas, blobSub, clamp } from './palette.js';

const EXT = 132, R0 = 100;

const LAGOONS = {
  glass: { deep: '#0E7C72', mid: '#27A895', shallow: '#72DEC2', rim: '#B8F2DC' },
  spire: { deep: '#0D4C61', mid: '#1D8492', shallow: '#4FC0BC', rim: '#8FE0D6' },
  reach: { deep: '#0E5266', mid: '#218C99', shallow: '#55C5C0', rim: '#95E2D8' },
  cay: { deep: '#167C84', mid: '#2FA6A2', shallow: '#6CD6C4', rim: '#A6EEDC' },
  default: { deep: '#126779', mid: '#259AA1', shallow: '#5FCBC2', rim: '#99E4D4' },
};
const ROOFS = [
  ['#C96D55', '#E08A6E', '#8E4636'], ['#3D7F88', '#5FA3AA', '#27545C'], ['#B46B3F', '#D28E5C', '#7C4426'],
  ['#7A9270', '#A0B48C', '#4F6046'], ['#8A5A3C', '#B27A54', '#5E3B26'],
];
const CORAL = ['#D98873', '#E3A58F', '#5BBFB4', '#C97A62', '#E7C27A'];

function drawBuilding(g, x, y, rot, w, h, rf, main) {
  g.save(); g.translate(x, y); g.rotate(rot);
  g.fillStyle = 'rgba(6,24,28,0.44)'; g.beginPath(); g.roundRect(-w / 2 + 1.5, -h / 2 + 1.9, w, h, 1.3); g.fill();
  g.fillStyle = '#EFE7D3'; g.strokeStyle = 'rgba(52,44,32,0.72)'; g.lineWidth = 0.9;
  g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, 1.2); g.fill(); g.stroke();
  const rw = w - 1.4, rh = h - 1.3;
  g.fillStyle = rf[1]; g.fillRect(-rw / 2, -rh / 2, rw, rh / 2);
  g.fillStyle = rf[0]; g.fillRect(-rw / 2, 0, rw, rh / 2);
  g.strokeStyle = rf[2]; g.lineWidth = 1.1;
  g.beginPath(); g.moveTo(-rw / 2, 0); g.lineTo(rw / 2, 0); g.stroke();
  g.strokeStyle = 'rgba(255,240,220,0.34)'; g.lineWidth = 0.7;
  g.beginPath(); g.moveTo(-rw / 2 + 0.4, -0.9); g.lineTo(rw / 2 - 0.4, -0.9); g.stroke();
  g.strokeStyle = 'rgba(40,28,20,0.26)'; g.lineWidth = 0.6;
  g.beginPath();
  for (let k = -1; k <= 1; k++) {
    const sx = k * rw * 0.27;
    g.moveTo(sx, -rh / 2); g.lineTo(sx, 0); g.moveTo(sx + rw * 0.1, 0); g.lineTo(sx + rw * 0.1, rh / 2);
  }
  g.stroke();
  if (main) {
    g.fillStyle = '#2B2620'; g.fillRect(rw * 0.22, -rh * 0.34, 1.9, 1.9);
    g.fillStyle = '#E7B85C'; g.fillRect(-2.6, rh / 2 + 0.2, 5.2, 1.1);
  }
  g.restore();
}

function paintAtoll(g, a, sizePx, tier) {
  const i = a.index, crest = a.crest || 'coral';
  const R = rng(i * 131 + 7);
  const half = sizePx / 2, s = half / EXT;
  const rich = tier !== 'low';
  g.save(); g.translate(half, half); g.scale(s, s);
  g.lineJoin = 'round'; g.lineCap = 'round';

  const dockA = 0.45 + hash(i * 7 + 3) * 5.4;
  const dx = Math.cos(dockA), dy = Math.sin(dockA), nx = -dy, ny = dx;
  const lag = LAGOONS[crest] || LAGOONS.default;
  const sandHi = crest === 'keys' ? '#EFD9AE' : '#EBD6A6';
  const sandMid = crest === 'shoal' ? '#D8C392' : '#CBB17C';

  // 1 · shoal halo
  const halo = g.createRadialGradient(-8, -10, R0 * 0.52, 0, 0, R0 * 1.31);
  halo.addColorStop(0, 'rgba(88,198,188,0.28)'); halo.addColorStop(0.7, 'rgba(70,178,178,0.17)');
  halo.addColorStop(0.9, 'rgba(54,146,162,0.08)'); halo.addColorStop(1, 'rgba(40,120,142,0)');
  g.fillStyle = halo; g.beginPath(); g.arc(0, 0, R0 * 1.31, 0, TAU); g.fill();

  // 2 · reef shelf
  g.beginPath(); blobSub(g, R0 * 1.06, i * 17 + 2, 0.045, 20);
  g.fillStyle = 'rgba(62,170,178,0.20)'; g.fill();
  g.strokeStyle = 'rgba(150,220,226,0.26)'; g.lineWidth = 1.6; g.stroke();
  g.beginPath(); blobSub(g, R0 * 0.985, i * 17 + 5, 0.04, 20);
  g.fillStyle = 'rgba(96,204,198,0.20)'; g.fill();
  g.strokeStyle = 'rgba(160,218,228,0.34)'; g.lineWidth = 1.3; g.setLineDash([5, 4.4]);
  g.beginPath(); g.arc(0, 0, R0 * 1.13, 0, TAU); g.stroke(); g.setLineDash([]);

  // 3 · irregular sand ring
  g.beginPath(); blobSub(g, R0 * 0.905, i * 19 + 1, 0.045, 22); blobSub(g, R0 * 0.60, i * 23 + 6, 0.05, 20, 1.5, -1);
  const sg = g.createLinearGradient(-R0 * 0.9, -R0 * 0.9, R0 * 0.8, R0);
  sg.addColorStop(0, sandHi); sg.addColorStop(0.45, sandMid); sg.addColorStop(1, '#B79D6C');
  g.fillStyle = sg; g.fill('evenodd');
  g.beginPath(); blobSub(g, R0 * 0.905, i * 19 + 1, 0.045, 22);
  g.strokeStyle = 'rgba(66,54,36,0.55)'; g.lineWidth = 2.6; g.stroke();
  g.save(); g.scale(0.963, 0.963);
  g.beginPath(); blobSub(g, R0 * 0.905, i * 19 + 1, 0.045, 22);
  g.strokeStyle = 'rgba(255,244,214,0.36)'; g.lineWidth = 1.4; g.stroke();
  g.restore();

  // channel through the sand at the dock
  {
    const wIn = 3.2, wOut = 4.6;
    g.beginPath();
    g.moveTo(dx * 54 - nx * wIn, dy * 54 - ny * wIn); g.lineTo(dx * 102 - nx * wOut, dy * 102 - ny * wOut);
    g.lineTo(dx * 102 + nx * wOut, dy * 102 + ny * wOut); g.lineTo(dx * 54 + nx * wIn, dy * 54 + ny * wIn);
    g.closePath();
    const cg = g.createLinearGradient(dx * 54, dy * 54, dx * 102, dy * 102);
    cg.addColorStop(0, lag.mid); cg.addColorStop(0.55, lag.shallow); cg.addColorStop(1, 'rgba(96,196,190,0.92)');
    g.fillStyle = cg; g.fill();
    g.strokeStyle = 'rgba(66,54,36,0.5)'; g.lineWidth = 1.3;
    g.beginPath();
    g.moveTo(dx * 54 - nx * wIn, dy * 54 - ny * wIn); g.lineTo(dx * 102 - nx * wOut, dy * 102 - ny * wOut);
    g.moveTo(dx * 54 + nx * wIn, dy * 54 + ny * wIn); g.lineTo(dx * 102 + nx * wOut, dy * 102 + ny * wOut);
    g.stroke();
  }

  // 4 · turquoise lagoon with clipped decor
  const lagPath = () => blobSub(g, R0 * 0.60, i * 23 + 6, 0.05, 20, 1.5, -1);
  g.beginPath(); lagPath();
  const lg = g.createRadialGradient(-10, -13, 3, 0, 0, R0 * 0.72);
  lg.addColorStop(0, lag.deep); lg.addColorStop(0.42, lag.mid); lg.addColorStop(0.8, lag.shallow); lg.addColorStop(1, lag.rim);
  g.fillStyle = lg; g.fill();
  g.save(); g.beginPath(); lagPath(); g.clip();
  const dgr = g.createRadialGradient(-6, 4, 2, -6, 4, R0 * 0.42);
  dgr.addColorStop(0, 'rgba(6,42,60,0.42)'); dgr.addColorStop(0.65, 'rgba(8,52,70,0.16)'); dgr.addColorStop(1, 'rgba(8,52,70,0)');
  g.fillStyle = dgr; g.fillRect(-R0, -R0, R0 * 2, R0 * 2);
  // sparkles
  g.fillStyle = 'rgba(238,255,250,0.42)';
  const nSpark = rich ? 12 : 6;
  for (let k = 0; k < nSpark; k++) {
    const an = R() * TAU, rr = R0 * (0.26 + R() * 0.28);
    g.beginPath(); g.arc(Math.cos(an) * rr, Math.sin(an) * rr, 0.9 + R() * 0.9, 0, TAU); g.fill();
  }
  // coral heads
  const heads = (rich ? 8 : 5) + (crest === 'glass' ? 4 : 0);
  for (let k = 0; k < heads; k++) {
    const an = (k / heads) * TAU + R() * 0.6, rr = R0 * (0.31 + R() * 0.22);
    const cx = Math.cos(an) * rr, cy = Math.sin(an) * rr, sz = 2.2 + R() * 2.2;
    g.fillStyle = 'rgba(5,36,48,0.4)'; g.beginPath(); g.arc(cx + 0.9, cy + 1.1, sz * 1.15, 0, TAU); g.fill();
    g.fillStyle = CORAL[k % CORAL.length];
    g.beginPath(); g.arc(cx, cy, sz, 0, TAU); g.fill();
    g.beginPath(); g.arc(cx + sz * 0.9, cy + sz * 0.35, sz * 0.62, 0, TAU); g.fill();
    g.beginPath(); g.arc(cx - sz * 0.55, cy + sz * 0.65, sz * 0.5, 0, TAU); g.fill();
  }
  // kelp / seagrass patches
  const patches = (rich ? 4 : 2) + (crest === 'spire' ? 2 : 0);
  for (let k = 0; k < patches; k++) {
    const an = (k / patches) * TAU + 0.5 + R() * 0.5, rr = R0 * (0.33 + R() * 0.2);
    const bx = Math.cos(an) * rr, by = Math.sin(an) * rr;
    for (let j = 0; j < 4; j++) {
      const jx = bx + (j - 1.5) * 3.1 + (R() - 0.5) * 1.5, jy = by + (R() - 0.5) * 3;
      const ln = 6 + R() * 5, dir = -1.2 + R() * 2.4;
      g.strokeStyle = j % 2 ? 'rgba(36,84,58,0.62)' : 'rgba(66,118,74,0.55)'; g.lineWidth = 1.7;
      g.beginPath(); g.moveTo(jx, jy);
      g.quadraticCurveTo(jx + Math.cos(dir) * ln * 0.5 + 2, jy - ln * 0.5, jx + Math.cos(dir) * ln, jy - ln);
      g.stroke();
    }
  }
  g.restore();
  g.beginPath(); lagPath(); g.strokeStyle = 'rgba(6,44,58,0.55)'; g.lineWidth = 2.4; g.stroke();
  g.save(); g.scale(0.988, 0.988);
  g.beginPath(); lagPath(); g.strokeStyle = 'rgba(214,250,244,0.32)'; g.lineWidth = 1.2; g.stroke();
  g.restore();

  // 5 · islets on the sand ring
  const nI = crest === 'keys' ? 5 : crest === 'cay' ? 4 : 3 + Math.floor(R() * 2);
  for (let k = 0; k < nI; k++) {
    let an = (k / nI) * TAU + 0.35 + R() * 0.55;
    if (Math.abs(Math.atan2(Math.sin(an - dockA), Math.cos(an - dockA))) < 0.42) an += 0.85;
    const rr = R0 * (68 + R() * 9) / 100;
    const ix = Math.cos(an) * rr, iy = Math.sin(an) * rr;
    const rx = (crest === 'cay' ? 10 : 13) + R() * 7, ry = 7 + R() * 4.5;
    g.save(); g.translate(ix, iy); g.rotate(an + Math.PI / 2 + (R() - 0.5) * 0.6);
    g.fillStyle = 'rgba(8,34,38,0.4)'; g.beginPath(); g.ellipse(1.6, 2.2, rx, ry, 0, 0, TAU); g.fill();
    g.fillStyle = sandHi; g.strokeStyle = 'rgba(104,86,54,0.55)'; g.lineWidth = 1.2;
    g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, TAU); g.fill(); g.stroke();
    g.fillStyle = crest === 'shoal' ? '#5E7A4C' : '#466342';
    g.beginPath(); g.ellipse(-1, -1, rx * 0.68, ry * 0.64, 0, 0, TAU); g.fill();
    g.fillStyle = crest === 'shoal' ? '#84A068' : '#6E8A55';
    g.beginPath(); g.ellipse(-2, -2, rx * 0.44, ry * 0.42, 0, 0, TAU); g.fill();
    const nt = 3 + Math.floor(R() * 3);
    for (let j = 0; j < nt; j++) {
      const tx = (R() - 0.5) * rx * 1.05, ty = (R() - 0.5) * ry * 0.95, tr = 2.1 + R() * 1.6;
      g.fillStyle = 'rgba(12,34,24,0.42)'; g.beginPath(); g.arc(tx + 0.8, ty + 1, tr, 0, TAU); g.fill();
      g.fillStyle = j % 2 ? '#3F6040' : '#537549'; g.beginPath(); g.arc(tx, ty, tr, 0, TAU); g.fill();
      g.fillStyle = 'rgba(160,192,124,0.55)'; g.beginPath(); g.arc(tx - tr * 0.3, ty - tr * 0.32, tr * 0.42, 0, TAU); g.fill();
    }
    if (k === 0) {
      const px = rx * 0.25, py = -ry * 0.1;
      g.strokeStyle = 'rgba(30,54,34,0.85)'; g.lineWidth = 1.4;
      for (let f = 0; f < 5; f++) {
        const fa = f / 5 * TAU - 0.3;
        g.beginPath(); g.moveTo(px, py);
        g.quadraticCurveTo(px + Math.cos(fa) * 5, py + Math.sin(fa) * 5 - 2, px + Math.cos(fa) * 9, py + Math.sin(fa) * 9);
        g.stroke();
      }
      g.fillStyle = '#8DA86A'; g.beginPath(); g.arc(px, py, 1.9, 0, TAU); g.fill();
    }
    g.restore();
  }

  // 6 · crest-specific shelf details
  if (crest === 'sirens') {
    for (let k = 0; k < 3; k++) {
      const an = dockA + 1.9 + k * 0.42, rr = R0 * (1.0 + k * 0.03);
      const sx = Math.cos(an) * rr, sy = Math.sin(an) * rr;
      g.fillStyle = 'rgba(8,28,34,0.5)'; g.beginPath(); g.ellipse(sx + 1.5, sy + 2, 7, 5, an, 0, TAU); g.fill();
      g.fillStyle = '#3E5A66'; g.strokeStyle = '#85A2AC'; g.lineWidth = 1.2;
      g.beginPath(); g.ellipse(sx, sy, 6.5, 4.2, an, 0, TAU); g.fill(); g.stroke();
    }
  } else if (crest === 'shoal') {
    g.fillStyle = 'rgba(236,220,180,0.72)';
    for (let k = 0; k < 2; k++) {
      const an = dockA + 2.2 + k * 1.5;
      g.save(); g.translate(Math.cos(an) * R0 * 1.0, Math.sin(an) * R0 * 1.0); g.rotate(an + 1.2);
      g.beginPath(); g.ellipse(0, 0, 13 - k * 3, 3.4, 0, 0, TAU); g.fill(); g.restore();
    }
  } else if (crest === 'spire') {
    g.strokeStyle = 'rgba(150,214,224,0.32)'; g.lineWidth = 1.4;
    for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(0, 0, R0 * (1.05 + k * 0.07), 0.4, 2.2); g.stroke(); }
  }

  // 7 · dock, pier head, moored dinghy
  const d0 = 59, d1 = 126;
  g.lineCap = 'butt';
  g.strokeStyle = 'rgba(7,24,28,0.48)'; g.lineWidth = 5.6;
  g.beginPath(); g.moveTo(dx * d0 + 1.3, dy * d0 + 1.6); g.lineTo(dx * d1 + 1.3, dy * d1 + 1.6); g.stroke();
  g.strokeStyle = '#8A6A45'; g.lineWidth = 3.8;
  g.beginPath(); g.moveTo(dx * d0, dy * d0); g.lineTo(dx * d1, dy * d1); g.stroke();
  g.strokeStyle = '#C69C6B'; g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(dx * d0 + nx * 0.9, dy * d0 + ny * 0.9); g.lineTo(dx * d1 + nx * 0.9, dy * d1 + ny * 0.9); g.stroke();
  g.strokeStyle = 'rgba(52,36,20,0.55)'; g.lineWidth = 0.85;
  g.beginPath();
  for (let r = 63; r <= d1 - 2; r += 4.2) {
    g.moveTo(dx * r - nx * 2.1, dy * r - ny * 2.1); g.lineTo(dx * r + nx * 2.1, dy * r + ny * 2.1);
  }
  g.stroke();
  g.save(); g.translate(dx * d1, dy * d1); g.rotate(dockA);
  g.fillStyle = 'rgba(7,24,28,0.45)'; g.beginPath(); g.roundRect(-1.6, -7.5, 5.4, 17, 1); g.fill();
  g.fillStyle = '#93714A'; g.strokeStyle = 'rgba(48,32,18,0.7)'; g.lineWidth = 1;
  g.beginPath(); g.roundRect(-2.2, -8.5, 4.6, 17, 1); g.fill(); g.stroke();
  g.strokeStyle = 'rgba(214,172,120,0.55)'; g.lineWidth = 0.9;
  g.beginPath(); g.moveTo(0.2, -7.4); g.lineTo(0.2, 7.4); g.stroke();
  g.fillStyle = '#2C2118';
  for (const b of [-8, 8]) { g.beginPath(); g.arc(0, b, 1.4, 0, TAU); g.fill(); }
  g.restore();
  g.save(); g.translate(dx * 106 + nx * 9.5, dy * 106 + ny * 9.5); g.rotate(dockA);
  g.fillStyle = '#E6DAC0'; g.strokeStyle = 'rgba(24,24,20,0.75)'; g.lineWidth = 1;
  if (crest === 'cay' || crest === 'breaker') {
    g.beginPath(); g.ellipse(0, 0, 8.5, 3.2, 0, 0, TAU); g.fill(); g.stroke();
    g.fillStyle = '#2B7C86'; g.fillRect(-3.5, -1.4, 4.5, 2.8);
    g.fillStyle = '#E7B85C'; g.fillRect(2.4, -1.4, 2.6, 2.8);
  } else {
    g.beginPath(); g.ellipse(0, 0, 6.6, 2.7, 0, 0, TAU); g.fill(); g.stroke();
    g.fillStyle = '#B4533F'; g.beginPath(); g.ellipse(0, 0, 3.2, 1.5, 0, 0, TAU); g.fill();
  }
  g.restore();

  // 8 · station buildings
  const roofBase = crest === 'gale' ? 1 : crest === 'breaker' ? 0 : crest === 'glass' ? 3 : crest === 'reach' ? 1 : i % ROOFS.length;
  const nB = crest === 'cay' ? 2 : 3 + (i % 2);
  const baseR = R0 * 0.445;
  for (let k = 0; k < nB; k++) {
    const offs = [0.52, -0.54, 1.12, -1.16][k];
    const ba = dockA + offs;
    const bx = Math.cos(ba) * baseR * (0.93 + 0.08 * (k % 2)), by = Math.sin(ba) * baseR * (0.93 + 0.08 * (k % 2));
    const w = k === 0 ? 13 : 10.5 + R() * 2.5, h = k === 0 ? 8.6 : 7 + R() * 1.6;
    const rot = ba + Math.PI / 2 + (k === 0 ? 0 : (R() - 0.5) * 0.5);
    drawBuilding(g, bx, by, rot, w, h, ROOFS[(roofBase + k) % ROOFS.length], k === 0);
  }

  // 9 · crest landmarks: mast (Gale/Reach), buoy (Spire)
  if (crest === 'gale' || crest === 'reach') {
    const ma = dockA - 0.95, mx = Math.cos(ma) * R0 * 0.8, my = Math.sin(ma) * R0 * 0.8;
    g.strokeStyle = 'rgba(6,24,28,0.5)'; g.lineWidth = 3.4; g.lineCap = 'round';
    g.beginPath(); g.moveTo(mx + 1, my + 1.4); g.lineTo(mx + 1, my - 13); g.stroke();
    g.strokeStyle = '#D8DFDC'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(mx, my); g.lineTo(mx, my - 14); g.stroke();
    g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(mx - 4, my - 9); g.lineTo(mx + 4, my - 9); g.moveTo(mx - 3, my - 5); g.lineTo(mx + 3, my - 5); g.stroke();
    g.strokeStyle = 'rgba(216,223,220,0.34)'; g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(mx, my - 11); g.lineTo(mx - 9, my + 3); g.moveTo(mx, my - 11); g.lineTo(mx + 9, my + 3); g.stroke();
    g.fillStyle = '#F07A62'; g.beginPath(); g.arc(mx, my - 14, 2.1, 0, TAU); g.fill();
  } else if (crest === 'spire') {
    const ba = dockA + 2.4, bx = Math.cos(ba) * R0 * 1.08, by = Math.sin(ba) * R0 * 1.08;
    g.fillStyle = 'rgba(8,26,30,0.4)'; g.beginPath(); g.arc(bx + 1.4, by + 1.8, 4.4, 0, TAU); g.fill();
    g.fillStyle = '#E7B85C'; g.beginPath(); g.arc(bx, by, 3.6, 0, TAU); g.fill();
    g.fillStyle = '#F5F4ED'; g.beginPath(); g.arc(bx, by, 1.6, 0, TAU); g.fill();
  }
  g.restore();
}

export function createAtollLayer(env) {
  const cache = new Map(), wCache = new Map();

  function measure(ctx, font, text) {
    const key = font + '|' + text;
    let w = wCache.get(key);
    if (w == null) { ctx.font = font; w = ctx.measureText(text).width; wCache.set(key, w); }
    return w;
  }

  function illustration(a, rawR) {
    const tier = env.tier();
    const bucket = Math.round(Math.log(Math.max(30, rawR) / 32) / Math.log(1.12));
    const physR = Math.min(768, Math.round(32 * Math.pow(1.12, bucket)));
    const key = physR + '|' + tier;
    const hit = cache.get(a.index);
    if (hit && hit.key === key) return hit.canvas;
    const cv = makeCanvas(physR * 2, physR * 2);
    paintAtoll(cv.getContext('2d'), a, physR * 2, tier);
    cache.set(a.index, { key, canvas: cv });
    return cv;
  }

  function draw(ctx, app, view) {
    const sports = view ? view.player.stationsVisited : [];
    const ppu = env.ppu, cam = env.cam, W = env.W, H = env.H, dpr = env.dpr;
    const z = ppu / 0.433, R = 86 * ppu, half = R * (EXT / 100);
    const m = half + 46;
    for (const a of app.data.atolls) {
      const x = (a.cx - cam.x) * ppu + W / 2, y = (a.cy - cam.y) * ppu + H / 2;
      if (x < -m || x > W + m || y < -m || y > H + m) continue;
      ctx.drawImage(illustration(a, half * dpr), x - half, y - half, half * 2, half * 2);
      ctx.save(); ctx.translate(x, y);
      const zc = clamp(z, 0.85, 1.25), visited = !!sports[a.index];
      if (visited) {
        const gx = R * 0.78, gy = -R * 0.78, gr = 2.6 * Math.max(0.9, z);
        ctx.fillStyle = 'rgba(10,20,22,0.74)'; ctx.beginPath(); ctx.arc(gx, gy, gr + 1.7, 0, TAU); ctx.fill();
        ctx.fillStyle = C.gold; ctx.beginPath(); ctx.arc(gx, gy, gr, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(255,240,200,0.78)'; ctx.beginPath(); ctx.arc(gx - gr * 0.28, gy - gr * 0.28, gr * 0.36, 0, TAU); ctx.fill();
      }
      // station medallion
      const mr = 9.5 * zc;
      ctx.fillStyle = 'rgba(4,14,18,0.45)'; ctx.beginPath(); ctx.arc(0.9, 1.4, mr + 1.5, 0, TAU); ctx.fill();
      ctx.fillStyle = C.night; ctx.strokeStyle = visited ? C.gold : '#8A8474'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(0, 0, mr, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = visited ? 'rgba(231,184,92,0.35)' : 'rgba(201,197,184,0.22)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(0, 0, mr - 2.2, 0, TAU); ctx.stroke();
      ctx.fillStyle = visited ? C.gold : '#E4E0D2';
      ctx.font = `600 ${Math.round(11 * Math.max(0.9, Math.min(1.2, z)))}px "IBM Plex Mono", ui-monospace, monospace`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(a.index + 1), 0, 0.6);
      // name plate
      const nm = a.name.toUpperCase(), fs = Math.max(9, Math.round(10.5 * Math.min(1.15, z)));
      const nf = `600 ${fs}px "Public Sans", system-ui, sans-serif`;
      const tw = measure(ctx, nf, nm) + 14, py = R * 1.1 + 4 * z, ph = fs + 8;
      ctx.fillStyle = 'rgba(14,16,15,0.8)'; ctx.beginPath(); ctx.roundRect(-tw / 2, py, tw, ph, 3); ctx.fill();
      ctx.strokeStyle = visited ? 'rgba(231,184,92,0.5)' : 'rgba(245,244,237,0.16)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect(-tw / 2 + 0.5, py + 0.5, tw - 1, ph - 1, 3); ctx.stroke();
      ctx.font = nf; ctx.fillStyle = '#F5F4ED'; ctx.textBaseline = 'middle'; ctx.fillText(nm, 0, py + ph / 2 + 0.5);
      ctx.restore();
    }
  }

  return { draw };
}
