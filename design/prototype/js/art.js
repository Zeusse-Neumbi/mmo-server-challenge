// Procedural dusk sea for the world scene, join screen and Titan arena.
// One canvas per scene; a single rAF loop; static frame when motion is reduced.
import { TITAN_PATHS } from './marks.js';

const PAL = {
  skyTop: '#07151f', skyMid: '#0f2c3a', skyLow: '#455f63',
  glow: '#e8b06a', sun: '#f4d79f', seaTop: '#2b5d66', seaMid: '#163f4c', seaLow: '#081b26',
  brass: '#e7b85c', cream: '#f5f4ed', foam2: '#c9c5b8', sea: '#8fc1dd', stamp: '#f07a62',
  land: '#0b222c', landLit: '#c99754',
};

const ISLETS = [
  { n: 1, name: 'CORAL KEYS', x: 0.135, dy: 0.090, w: 0.19, kind: 'palms' },
  { n: 2, name: 'PELICAN SHOAL', x: 0.235, dy: -0.020, w: 0.095, kind: 'sand' },
  { n: 5, name: 'EMERALD REEF', x: 0.415, dy: 0.046, w: 0.085, kind: 'ring' },
  { n: 3, name: 'SIREN ATOLL', x: 0.705, dy: 0.010, w: 0.13, kind: 'rocks', wake: true },
  { n: 6, name: 'GALE HARBOR', x: 0.905, dy: -0.010, w: 0.08, kind: 'light' },
  { n: 4, name: 'TIDEBREAKER', x: 0.80, dy: 0.070, w: 0.11, kind: 'dock' },
  { n: 7, name: 'SUNKEN SPIRE', x: 0.155, dy: 0.225, w: 0.06, kind: 'buoy' },
  { n: 8, name: 'MARLIN CAY', x: 0.83, dy: 0.245, w: 0.065, kind: 'cay' },
  { n: 9, name: 'KRAKEN REACH', x: 0.545, dy: -0.032, w: 0.07, kind: 'mast' },
];

const pathCache = {};
function p2d(kind) {
  if (!pathCache[kind]) pathCache[kind] = new Path2D(TITAN_PATHS[kind] || TITAN_PATHS.grouper);
  return pathCache[kind];
}

function rnd(i) {
  const v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

function geomFor(device, mode) {
  const phone = device === 'phone';
  if (mode === 'titan') {
    return phone
      ? { hy: 0.235, sunX: 0.80, wake: [0.5, 0.56], wakeR: 68, player: [0.83, 0.675] }
      : { hy: 0.25, sunX: 0.82, wake: [0.5, 0.55], wakeR: 112, player: [0.81, 0.69] };
  }
  if (mode === 'orient') {
    return phone
      ? { hy: 0.37, sunX: 0.72, wake: [0.67, 0.50], wakeR: 43, player: [0.46, 0.70] }
      : { hy: 0.325, sunX: 0.735, wake: [0.645, 0.455], wakeR: 56, player: [0.425, 0.635] };
  }
  if (mode === 'join') {
    return phone
      ? { hy: 0.305, sunX: 0.71, wake: null, wakeR: 0, player: null }
      : { hy: 0.37, sunX: 0.76, wake: null, wakeR: 0, player: null };
  }
  return phone
    ? { hy: 0.30, sunX: 0.72, wake: [0.67, 0.44], wakeR: 43, player: [0.46, 0.655] }
    : { hy: 0.325, sunX: 0.735, wake: [0.645, 0.455], wakeR: 56, player: [0.425, 0.635] };
}

function sky(ctx, w, h, hy, gx, cfg, t) {
  const g = ctx.createLinearGradient(0, 0, 0, hy);
  g.addColorStop(0, PAL.skyTop); g.addColorStop(0.58, PAL.skyMid); g.addColorStop(0.9, '#3a5860'); g.addColorStop(1, '#8a7256');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, hy + 1);
  const warm = ctx.createLinearGradient(0, hy * 0.62, 0, hy);
  warm.addColorStop(0, 'rgba(232,176,106,0)'); warm.addColorStop(1, 'rgba(232,176,106,0.42)');
  ctx.fillStyle = warm; ctx.fillRect(0, hy * 0.62, w, hy * 0.38 + 1);
  const r = w * (cfg.device === 'phone' ? 0.062 : 0.032);
  const sx = gx * w, sy = hy - r * 0.34;
  const halo = ctx.createRadialGradient(sx, sy, r * 0.4, sx, sy, r * 5);
  halo.addColorStop(0, 'rgba(244,215,159,0.5)'); halo.addColorStop(0.35, 'rgba(232,176,106,0.2)'); halo.addColorStop(1, 'rgba(232,176,106,0)');
  ctx.fillStyle = halo; ctx.fillRect(sx - r * 5, sy - r * 5, r * 10, r * 5 + 2);
  ctx.fillStyle = PAL.sun; ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(244,215,159,0.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(sx, sy, r + 6, 0, Math.PI * 2); ctx.stroke();
  // layered dusk cloud bands, flat and low
  const clouds = [[0.2, 0.32, 0.3, 0.036], [0.72, 0.2, 0.36, 0.03], [0.46, 0.56, 0.26, 0.024], [0.9, 0.62, 0.22, 0.022], [0.08, 0.72, 0.2, 0.02]];
  clouds.forEach(([cx, cy, cw, ch], i) => {
    const drift = Math.sin(t * 0.02 + i) * 0.006;
    ctx.fillStyle = i === 1 ? 'rgba(240,196,140,0.17)' : 'rgba(9,27,37,0.5)';
    ctx.beginPath(); ctx.ellipse((cx + drift) * w, cy * hy, cw * w * 0.5, ch * hy + 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(240,196,140,0.08)';
    ctx.beginPath(); ctx.ellipse((cx + drift) * w, (cy + 0.022) * hy, cw * w * 0.38, 2.4, 0, 0, Math.PI * 2); ctx.fill();
  });
  // gulls
  ctx.strokeStyle = 'rgba(245,244,237,0.45)'; ctx.lineWidth = 1.3; ctx.lineCap = 'round';
  [[0.25, 0.3, 1], [0.31, 0.24, 0.8], [0.82, 0.38, 0.9], [0.7, 0.44, 0.7]].forEach(([gxp, gyp, s], i) => {
    const x = (gxp + Math.sin(t * 0.16 + i) * 0.012) * w, y = gyp * hy;
    ctx.beginPath(); ctx.moveTo(x - 6 * s, y); ctx.quadraticCurveTo(x - 2 * s, y - 4 * s, x, y); ctx.quadraticCurveTo(x + 2 * s, y - 4 * s, x + 6 * s, y); ctx.stroke();
  });
}

function sea(ctx, w, h, hy, gx, cfg, t) {
  const g = ctx.createLinearGradient(0, hy, 0, h);
  g.addColorStop(0, PAL.seaTop); g.addColorStop(0.22, PAL.seaMid); g.addColorStop(0.62, '#0d2835'); g.addColorStop(1, PAL.seaLow);
  ctx.fillStyle = g; ctx.fillRect(0, hy, w, h - hy);
  // horizon haze
  const hz = ctx.createLinearGradient(0, hy - 2, 0, hy + 22);
  hz.addColorStop(0, 'rgba(232,176,106,0.38)'); hz.addColorStop(1, 'rgba(232,176,106,0)');
  ctx.fillStyle = hz; ctx.fillRect(0, hy - 2, w, 24);
  // sun column
  const phone = cfg.device === 'phone';
  const n = 22;
  for (let k = 0; k < n; k++) {
    const yy = hy + 5 + k * k * (phone ? 0.44 : 0.62) + k * 1.5;
    if (yy > h * 0.86) break;
    const spread = 8 + k * (phone ? 4.2 : 5.2);
    const a = Math.max(0, 0.5 * (1 - k / n));
    const segs = 3;
    for (let s = 0; s < segs; s++) {
      const off = (rnd(k * 7 + s) - 0.5) * spread * 1.8 + Math.sin(t * 0.5 + k + s) * 2;
      const ww = spread * (0.32 + rnd(k + s * 3) * 0.5);
      ctx.fillStyle = `rgba(244,213,156,${(a * (0.55 + rnd(k * 3 + s) * 0.45)).toFixed(3)})`;
      ctx.beginPath(); ctx.ellipse(gx * w + off, yy, ww, 1.25 + k * 0.05, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
  // painted swell strokes in perspective
  const count = phone ? 54 : 76;
  for (let i = 0; i < count; i++) {
    const p = (i + 1) / count;
    const y = hy + (h - hy) * Math.pow(p, 1.62) + (rnd(i * 5) - 0.5) * 8;
    const len = (12 + p * (phone ? 150 : 230)) * (0.55 + rnd(i + 9) * 0.7);
    const speed = 2 + p * 10;
    let x = ((rnd(i * 3 + 1) * 1.3 * w) + t * speed * 0.16) % (w * 1.3) - w * 0.15;
    const a = 0.05 + p * 0.17;
    ctx.strokeStyle = `rgba(245,244,237,${a.toFixed(3)})`;
    ctx.lineWidth = 1 + p * 1.1; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + len * 0.5, y - (2 + p * 3), x + len, y); ctx.stroke();
    ctx.strokeStyle = `rgba(4,15,22,${(0.1 + p * 0.22).toFixed(3)})`;
    ctx.lineWidth = 1.4 + p * 1.8;
    ctx.beginPath(); ctx.moveTo(x + len * 0.1, y + 3 + p * 3); ctx.quadraticCurveTo(x + len * 0.55, y + 1 + p * 3, x + len * 1.05, y + 3 + p * 3); ctx.stroke();
  }
}

function islet(ctx, x, y, iw, isl, t, phone, w, hideBelow) {
  const ih = iw * 0.24;
  ctx.save();
  // water shadow
  ctx.fillStyle = 'rgba(4,14,20,0.45)';
  ctx.beginPath(); ctx.ellipse(x, y + 2, iw * 0.58, ih * 0.5 + 2, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = PAL.land;
  if (isl.kind === 'rocks') {
    ctx.beginPath(); ctx.ellipse(x, y, iw * 0.5, ih * 0.55, 0, 0, Math.PI * 2); ctx.fill();
    [[-0.24, 4.2, 1.6], [0.02, 6.2, 2.0], [0.24, 3.6, 1.4]].forEach(([ox, hh, ww]) => {
      const px = x + ox * iw, ph = ih * hh;
      ctx.beginPath(); ctx.moveTo(px - iw * 0.06 * ww, y + 1); ctx.lineTo(px - iw * 0.035 * ww, y - ph); ctx.lineTo(px + iw * 0.02 * ww, y - ph * 0.94); ctx.lineTo(px + iw * 0.06 * ww, y + 1); ctx.closePath(); ctx.fill();
    });
  } else if (isl.kind === 'light') {
    ctx.beginPath(); ctx.ellipse(x, y, iw * 0.5, ih * 0.5, 0, 0, Math.PI * 2); ctx.fill();
    const lx = x + iw * 0.12, lh = ih * 3.4;
    ctx.beginPath(); ctx.moveTo(lx - iw * 0.05, y); ctx.lineTo(lx - iw * 0.025, y - lh); ctx.lineTo(lx + iw * 0.025, y - lh); ctx.lineTo(lx + iw * 0.05, y); ctx.closePath(); ctx.fill();
    ctx.fillRect(lx - iw * 0.04, y - lh - iw * 0.05, iw * 0.08, iw * 0.05);
    const beam = ctx.createLinearGradient(lx, y - lh, lx - iw * 1.2, y - lh - iw * 0.3);
    beam.addColorStop(0, 'rgba(244,215,159,0.34)'); beam.addColorStop(1, 'rgba(244,215,159,0)');
    const sweep = Math.sin(t * 0.35) * 0.18;
    ctx.fillStyle = beam; ctx.beginPath(); ctx.moveTo(lx, y - lh); ctx.lineTo(lx - iw * (1.25 + sweep), y - lh - iw * 0.36); ctx.lineTo(lx - iw * (1.2 + sweep), y - lh + iw * 0.1); ctx.closePath(); ctx.fill();
    ctx.fillStyle = PAL.sun; ctx.beginPath(); ctx.arc(lx, y - lh + 1, 2.2, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.beginPath(); ctx.moveTo(x - iw * 0.52, y + 1);
    ctx.quadraticCurveTo(x - iw * 0.3, y - ih * 1.15, x - iw * 0.04, y - ih * 0.72);
    ctx.quadraticCurveTo(x + iw * 0.2, y - ih * 1.25, x + iw * 0.52, y + 1); ctx.closePath(); ctx.fill();
    if (isl.kind === 'ring') {
      ctx.fillStyle = 'rgba(43,93,102,0.9)'; ctx.beginPath(); ctx.ellipse(x + iw * 0.02, y - ih * 0.22, iw * 0.2, ih * 0.2, 0, 0, Math.PI * 2); ctx.fill();
    }
    // palms
    if (isl.kind === 'palms' || isl.kind === 'cay' || isl.kind === 'sand') {
      const palms = isl.kind === 'palms' ? [-0.2, 0.12] : [0.05];
      palms.forEach((ox, i) => {
        const px = x + ox * iw, ph = ih * (1.7 + i * 0.25);
        ctx.strokeStyle = PAL.land; ctx.lineWidth = Math.max(1.4, iw * 0.028); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(px, y - ih * 0.4); ctx.quadraticCurveTo(px + iw * 0.05, y - ph * 0.8, px + iw * 0.09, y - ph); ctx.stroke();
        ctx.lineWidth = Math.max(1.1, iw * 0.02);
        [[-1, -0.2], [-0.7, -0.55], [0.9, -0.3], [0.6, -0.62], [0.15, -0.74]].forEach(([dx, dy]) => {
          ctx.beginPath(); ctx.moveTo(px + iw * 0.09, y - ph); ctx.quadraticCurveTo(px + iw * (0.09 + dx * 0.1), y - ph + iw * dy * 0.12, px + iw * (0.09 + dx * 0.2), y - ph + iw * dy * 0.14); ctx.stroke();
        });
      });
    }
    if (isl.kind === 'mast') {
      const mx = x, mh = ih * 3.6;
      ctx.strokeStyle = PAL.land; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(mx, y); ctx.lineTo(mx, y - mh); ctx.stroke();
      ctx.fillStyle = PAL.sun; ctx.beginPath(); ctx.arc(mx, y - mh, 1.8, 0, Math.PI * 2); ctx.fill();
    }
    if (isl.kind === 'dock' || isl.kind === 'palms') {
      ctx.fillStyle = PAL.land;
      for (let k = 0; k < 4; k++) ctx.fillRect(x + iw * (0.28 + k * 0.07), y - 2, Math.max(1.2, iw * 0.016), 7 + (k % 2) * 2);
      ctx.fillRect(x + iw * 0.27, y + 2, iw * 0.24, 2);
    }
    if (isl.kind === 'buoy') {
      ctx.fillStyle = PAL.stamp; ctx.beginPath(); ctx.arc(x + iw * 0.15, y + 2, Math.max(2, iw * 0.08), 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(245,244,237,0.4)'; ctx.beginPath(); ctx.ellipse(x + iw * 0.15, y + 4, iw * 0.2, 2, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
  // sunlit rim
  ctx.strokeStyle = 'rgba(201,151,84,0.32)'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(x - iw * 0.34, y - ih * 0.15); ctx.quadraticCurveTo(x - iw * 0.16, y - ih * 0.86, x - iw * 0.02, y - ih * 0.68); ctx.stroke();
  // label
  const fs = phone ? 9.6 : 10.6;
  ctx.font = `500 ${fs}px "IBM Plex Mono", ui-monospace, monospace`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  const label = `${String(isl.n).padStart(2, '0')} ${isl.name}`;
  const ly = y + Math.max(7, ih * 0.5) + 4;
  const tw = ctx.measureText(label).width;
  const lx = Math.min(w - tw / 2 - 6, Math.max(tw / 2 + 6, x));
  // Labels that fall under the fixed top HUD band (ticket chip + hint pill) are suppressed; the islands stay drawn.
  if (!(hideBelow && ly < hideBelow)) {
    if (isl.wake) { ctx.fillStyle = 'rgba(20,20,19,0.72)'; ctx.fillRect(lx - tw / 2 - 6, ly - 3, tw + 12, fs + 6); }
    ctx.fillStyle = isl.wake ? PAL.brass : 'rgba(245,244,237,0.82)';
    ctx.fillText(label, lx, ly);
  }
  ctx.restore();
}

function boat(ctx, x, y, size, tone, t, i) {
  const bob = Math.sin(t * 0.9 + i * 1.7) * size * 0.12;
  const yy = y + bob;
  const col = tone === 1 ? PAL.sea : tone === 2 ? PAL.brass : PAL.cream;
  ctx.save();
  // wake tick
  ctx.strokeStyle = 'rgba(245,244,237,0.2)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x - size * 0.9, yy + size * 0.28); ctx.lineTo(x - size * 0.35, yy + size * 0.2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x + size * 0.35, yy + size * 0.2); ctx.lineTo(x + size * 0.9, yy + size * 0.28); ctx.stroke();
  // hull
  ctx.fillStyle = 'rgba(7,22,31,0.92)';
  ctx.beginPath(); ctx.moveTo(x - size, yy); ctx.lineTo(x + size, yy); ctx.lineTo(x + size * 0.55, yy + size * 0.48); ctx.lineTo(x - size * 0.55, yy + size * 0.48); ctx.closePath(); ctx.fill();
  ctx.fillStyle = col; ctx.globalAlpha = 0.85;
  ctx.fillRect(x - size * 0.62, yy - 1.6, size * 1.24, 1.6);
  // cabin / sail / light
  if (tone === 2) { ctx.beginPath(); ctx.moveTo(x, yy - 1.6); ctx.lineTo(x, yy - size * 1.7); ctx.lineTo(x + size * 0.8, yy - 2); ctx.closePath(); ctx.fill(); }
  else ctx.fillRect(x - size * 0.28, yy - size * 0.78, size * 0.56, size * 0.72);
  ctx.strokeStyle = 'rgba(245,244,237,0.32)'; ctx.lineWidth = 1;
  [0, 1].forEach((k) => {
    ctx.beginPath(); ctx.moveTo(x - size * (1.5 + k), yy + size * (0.5 + k * 0.22)); ctx.quadraticCurveTo(x, yy + size * (0.62 + k * 0.22), x + size * (1.5 + k), yy + size * (0.5 + k * 0.22)); ctx.stroke();
  });
  ctx.restore();
}

function ownLaunch(ctx, x, y, size, t, heading) {
  const bob = Math.sin(t * 1.1) * size * 0.06;
  const yy = y + bob;
  ctx.save();
  // wake trail
  ctx.strokeStyle = 'rgba(245,244,237,0.22)'; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
  for (let k = 0; k < 3; k++) {
    ctx.beginPath(); ctx.ellipse(x - size * (0.2 + k * 0.42), yy + size * (0.36 + k * 0.16), size * (0.9 + k * 0.55), size * (0.16 + k * 0.06), 0, 0.15, Math.PI - 0.15); ctx.stroke();
  }
  // hull with foam rim so it reads over dark water
  ctx.fillStyle = '#f5f4ed'; ctx.globalAlpha = 0.9;
  ctx.beginPath(); ctx.moveTo(x - size * 1.66, yy - size * 0.05);
  ctx.quadraticCurveTo(x, yy + size * 0.34, x + size * 1.9, yy - size * 0.12);
  ctx.lineTo(x + size * 1.7, yy + size * 0.2); ctx.lineTo(x - size * 1.4, yy + size * 0.3); ctx.closePath(); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#0a2029';
  ctx.beginPath(); ctx.moveTo(x - size * 1.6, yy - size * 0.08);
  ctx.quadraticCurveTo(x - size * 1.5, yy + size * 0.52, x - size * 0.7, yy + size * 0.56);
  ctx.lineTo(x + size * 0.9, yy + size * 0.56);
  ctx.quadraticCurveTo(x + size * 1.72, yy + size * 0.48, x + size * 1.85, yy - size * 0.16);
  ctx.lineTo(x + size * 1.1, yy - size * 0.12); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = PAL.brass; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x - size * 1.52, yy + size * 0.02); ctx.quadraticCurveTo(x, yy + size * 0.24, x + size * 1.76, yy - size * 0.06); ctx.stroke();
  ctx.fillStyle = 'rgba(20,20,19,0.55)'; ctx.beginPath(); ctx.ellipse(x, yy + size * 0.72, size * 2.1, size * 0.28, 0, 0, Math.PI * 2); ctx.fill();
  // cabin
  ctx.fillStyle = '#173c48'; ctx.fillRect(x - size * 0.55, yy - size * 0.66, size * 0.95, size * 0.62);
  ctx.strokeStyle = 'rgba(245,244,237,0.55)'; ctx.lineWidth = 1.2; ctx.strokeRect(x - size * 0.55, yy - size * 0.66, size * 0.95, size * 0.62);
  ctx.fillStyle = PAL.sun; ctx.fillRect(x - size * 0.32, yy - size * 0.5, size * 0.24, size * 0.2);
  ctx.fillStyle = PAL.brass; ctx.beginPath(); ctx.arc(x + size * 0.1, yy - size * 1.06, size * 0.12, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = PAL.cream; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(x + size * 0.1, yy - size * 0.95); ctx.lineTo(x + size * 0.1, yy - size * 0.62); ctx.stroke();
  // rod arc toward heading
  ctx.strokeStyle = 'rgba(245,244,237,0.72)'; ctx.lineWidth = 1.5;
  const dx = heading[0] * size * 2.3, dy = heading[1] * size * 2.0;
  ctx.beginPath(); ctx.moveTo(x + size * 0.5, yy - size * 0.5); ctx.quadraticCurveTo(x + size * 0.9 + dx * 0.4, yy - size * 1.75, x + size * 0.5 + dx, yy - size * 0.9 + dy); ctx.stroke();
  // ripples
  ctx.strokeStyle = 'rgba(245,244,237,0.25)'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.ellipse(x, yy + size * 0.62, size * 2.25, size * 0.32, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}

function wake(ctx, cx, cy, r, t, cfg) {
  const hush = cfg.state === 'hush';
  const titan = cfg.mode === 'titan';
  ctx.save();
  if (!hush) {
    const halo = ctx.createRadialGradient(cx, cy, r * 0.25, cx, cy, r * 2.7);
    halo.addColorStop(0, 'rgba(231,184,92,0.26)'); halo.addColorStop(0.55, 'rgba(231,184,92,0.08)'); halo.addColorStop(1, 'rgba(231,184,92,0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.ellipse(cx, cy, r * 2.7, r * 1.35, 0, 0, Math.PI * 2); ctx.fill();
  }
  // ripple rings
  ctx.lineWidth = 1.2;
  for (let k = 0; k < 3; k++) {
    const rr = r * (1.25 + k * 0.34) + (titan ? 0 : 0) + Math.sin(t * 0.7 + k) * 1.5;
    ctx.strokeStyle = `rgba(231,184,92,${hush ? 0.14 : (0.32 - k * 0.08).toFixed(2)})`;
    ctx.beginPath(); ctx.ellipse(cx, cy, rr, rr * 0.46, 0, 0, Math.PI * 2); ctx.stroke();
  }
  // double brass ring
  ctx.strokeStyle = hush ? 'rgba(231,184,92,0.55)' : PAL.brass;
  ctx.lineWidth = 2.2;
  ctx.setLineDash(hush ? [6, 6] : []);
  ctx.beginPath(); ctx.ellipse(cx, cy, r, r * 0.46, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash(hush ? [3, 5] : [5, 5]);
  ctx.lineWidth = 1.4; ctx.strokeStyle = hush ? 'rgba(201,197,184,0.4)' : 'rgba(231,184,92,0.72)';
  ctx.beginPath(); ctx.ellipse(cx, cy, r * 0.78, r * 0.36, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  // bubbles
  if (!hush) {
    ctx.fillStyle = 'rgba(245,244,237,0.82)';
    for (let i = 0; i < 11; i++) {
      const ph = (t * 0.22 + i / 11) % 1;
      const bx = cx + Math.sin(i * 2.3 + t * 0.8) * r * (0.35 + ph * 0.55);
      const by = cy - ph * r * 1.5 * (titan ? 1.4 : 1) + Math.sin(i) * r * 0.2;
      const br = (1.1 + (i % 3) * 0.8) * (titan ? 1.35 : 1);
      ctx.globalAlpha = (1 - ph) * 0.75 * (ph < 0.1 ? ph * 10 : 1);
      ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

function titan(ctx, cx, cy, r, kind, t, dim) {
  const size = r * 3.85;
  const s = size / 120;
  const bob = Math.sin(t * 0.8) * r * 0.03;
  const py = cy - 36 * s - r * 0.5 + bob;
  ctx.save();
  // shadow under the mass
  ctx.fillStyle = 'rgba(3,12,18,0.55)';
  ctx.beginPath(); ctx.ellipse(cx, cy + r * 0.3, r * 1.7, r * 0.62, 0, 0, Math.PI * 2); ctx.fill();
  // body
  ctx.save();
  ctx.translate(cx - 60 * s, py); ctx.scale(s, s);
  ctx.fillStyle = dim ? '#0a1a22' : '#07161f';
  ctx.fill(p2d(kind), 'evenodd');
  ctx.strokeStyle = 'rgba(245,244,237,0.24)'; ctx.lineWidth = 1.7 / s; ctx.stroke(p2d(kind));
  ctx.restore();
  // waterline ellipse hides the lower body so the Titan reads as rising through the Wake
  const wlTop = cy + r * 0.3;
  const g = ctx.createLinearGradient(0, wlTop, 0, wlTop + r * 0.85);
  g.addColorStop(0, 'rgba(20,56,70,0.92)'); g.addColorStop(1, 'rgba(8,27,38,0.98)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(cx, cy + r * 0.74, r * 2.05, r * 0.48, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(245,244,237,0.34)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.ellipse(cx, cy + r * 0.7, r * 1.9, r * 0.44, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(201,151,84,0.42)'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.ellipse(cx, cy + r * 0.72, r * 1.48, r * 0.3, 0, 0, Math.PI * 2); ctx.stroke();
  // bubbles
  ctx.fillStyle = 'rgba(245,244,237,0.7)';
  for (let i = 0; i < 12; i++) {
    const ph = (t * 0.26 + i / 12) % 1;
    ctx.globalAlpha = (1 - ph) * 0.7;
    ctx.beginPath(); ctx.arc(cx + Math.cos(i * 1.9) * r * (0.5 + ph * 1.2), cy + r * 0.4 - ph * r * 1.5, 1.2 + (i % 3) * 0.9, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function dock(ctx, w, h, hy, cfg) {
  const phone = cfg.device === 'phone';
  const y = hy + (h - hy) * (phone ? 0.36 : 0.42);
  const x0 = phone ? -12 : 40, len = phone ? 130 : 230;
  ctx.save();
  ctx.fillStyle = '#06151e';
  ctx.fillRect(x0, y, len, 12);
  for (let i = 0; i < 4; i++) ctx.fillRect(x0 + 16 + i * (len / 4.2), y - 16, 9, 46);
  ctx.strokeStyle = 'rgba(231,184,92,0.55)'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(x0 + 6, y + 2); ctx.lineTo(x0 + len - 6, y + 2); ctx.stroke();
  ctx.fillStyle = PAL.sun; ctx.beginPath(); ctx.arc(x0 + 30, y - 20, 3, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function draw(ctx, w, h, cfg, t) {
  const g = geomFor(cfg.device, cfg.mode);
  const hy = g.hy * h, gw = g.w * w;
  ctx.clearRect(0, 0, w, h);
  sky(ctx, w, h, hy, g.sunX, cfg, t);
  sea(ctx, w, h, hy, g.sunX, cfg, t);
  const phone = cfg.device === 'phone';
  const unit = w / (phone ? 390 : 1440);

  if (cfg.mode !== 'join' && cfg.mode !== 'titan') {
    ISLETS.slice().sort((a, b) => a.dy - b.dy).forEach((isl) => {
      if (isl.wake && cfg.mode === 'titan') return;
      islet(ctx, isl.x * w, hy + isl.dy * h, isl.w * w * (phone ? 1.0 : 0.62), isl, t, phone, w, cfg.hideTopLabels && cfg.mode !== 'titan' ? h * 0.30 : 0);
    });
  }
  if (cfg.mode === 'join') {
    // two small distant islets keep the horizon from feeling empty
    islet(ctx, 0.2 * w, hy + 4, 0.12 * w, { n: 2, name: 'PELICAN SHOAL', kind: 'sand' }, t, phone, w);
    islet(ctx, 0.88 * w, hy + 2, 0.1 * w, { n: 6, name: 'GALE HARBOR', kind: 'light' }, t, phone, w);
  }
  if (cfg.mode === 'titan') {
    islet(ctx, 0.16 * w, hy + 0.02 * h, 0.1 * w * (phone ? 1 : 0.7), { n: 1, name: 'CORAL KEYS', kind: 'palms' }, t, phone, w);
    islet(ctx, 0.9 * w, hy + 0.015 * h, 0.08 * w * (phone ? 1 : 0.7), { n: 6, name: 'GALE HARBOR', kind: 'light' }, t, phone, w);
  }

  // fleet
  if (g.wake) {
    const [wx, wy] = [g.wake[0] * w, g.wake[1] * h];
    const r = g.wakeR * unit;
    const crowdN = cfg.mode === 'titan' ? 16 : 26;
    for (let i = 0; i < crowdN; i++) {
      const ang = i * 2.39996 + 0.6;
      const dist = 0.32 + rnd(i * 7 + 2) * 1.0;
      const bx = wx + Math.cos(ang) * dist * r * 2.5;
      const by = wy + Math.sin(ang) * dist * r * 0.95 + r * 0.1;
      if (bx < 14 || bx > w - 14 || by > h * 0.78 || by < hy + 14) continue;
      if (g.player && Math.hypot(bx - g.player[0] * w, by - g.player[1] * h) < (phone ? 42 : 66)) continue;
      boat(ctx, bx, by, (2.6 + rnd(i) * 2.6) * (phone ? 1 : 1.25), Math.floor(rnd(i * 3) * 3), t, i);
    }
    if (cfg.mode !== 'titan') {
      for (let i = 0; i < 16; i++) {
        const bx = (0.06 + rnd(i * 11 + 4) * 0.88) * w;
        const by = hy + (0.14 + rnd(i * 5 + 1) * 0.6) * (h - hy);
        if (Math.abs(bx - wx) < r * 3 && Math.abs(by - wy) < r * 1.2) continue;
        if (g.player && Math.hypot(bx - g.player[0] * w, by - g.player[1] * h) < (phone ? 46 : 70)) continue;
        boat(ctx, bx, by, (2.2 + rnd(i) * 2.4) * (phone ? 1 : 1.3), Math.floor(rnd(i * 9) * 3), t, i + 40);
      }
    }
    if (cfg.mode === 'titan') {
      const dim = cfg.kind === 'angler' && cfg.phaseDim;
      if (dim) { ctx.fillStyle = 'rgba(6,16,22,0.34)'; ctx.fillRect(0, 0, w, h); }
      wake(ctx, wx, wy, r, t, cfg);
      titan(ctx, wx, wy, r, cfg.kind || 'grouper', t, dim);
      wake(ctx, wx, wy, r * 0.99, t + 3.1, cfg);
    } else {
      // shadow of the titan under the ring
      ctx.save(); ctx.globalAlpha = cfg.state === 'hush' ? 0.16 : 0.34;
      const s = (r * 2.1) / 120;
      ctx.translate(wx - 60 * s, wy - 34 * s); ctx.scale(s, s); ctx.fillStyle = '#04121a'; ctx.fill(p2d(cfg.kind || 'grouper'), 'evenodd'); ctx.restore();
      wake(ctx, wx, wy, r, t, cfg);
      if (cfg.mode === 'docked') dock(ctx, w, h, hy, cfg);
    }
    if (g.player) {
      const hx = (g.mode === 'titan') ? 1 : (g.wake[0] - g.player[0]) * (phone ? 1.4 : 1);
      const hyy = (g.wake[1] - g.player[1]) * (phone ? 1.6 : 1.4);
      ownLaunch(ctx, g.player[0] * w, g.player[1] * h, (phone ? 15 : 20) * unit, t, [hx, hyy]);
    }
  }
  // darken the lower edge for HUD legibility
  const bot = ctx.createLinearGradient(0, h * 0.82, 0, h);
  bot.addColorStop(0, 'rgba(7,20,28,0)'); bot.addColorStop(1, 'rgba(7,20,28,0.55)');
  ctx.fillStyle = bot; ctx.fillRect(0, h * 0.82, w, h * 0.18);
}

const instances = new Map();
let raf = null, lastTs = 0;

function reduceMotion() {
  const os = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return os || document.documentElement.dataset.motion === 'reduce' || document.documentElement.dataset.visuals === 'low';
}

function paint(inst, t) {
  const { canvas, ctx, cfg } = inst;
  const w = canvas.clientWidth || inst.w, h = canvas.clientHeight || inst.h;
  if (!w || !h) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw(ctx, w, h, cfg, t);
}

function frame(ts) {
  raf = null;
  const dt = Math.min((ts - lastTs) / 1000, 0.05);
  lastTs = ts;
  let alive = false;
  instances.forEach((inst) => {
    if (!inst.canvas.isConnected) { instances.delete(inst.canvas); return; }
    if (reduceMotion()) { if (!inst.static) { paint(inst, 2); inst.static = true; } return; }
    inst.static = false; inst.t += dt; paint(inst, inst.t); alive = true;
  });
  if (alive) raf = requestAnimationFrame(frame);
}

function kick() {
  if (raf != null) return;
  lastTs = performance.now() - 16;
  raf = requestAnimationFrame(frame);
}

export const WorldArt = {
  attach(canvas, cfg) {
    const inst = { canvas, ctx: canvas.getContext('2d'), cfg, t: 2, static: false, w: 0, h: 0 };
    instances.set(canvas, inst);
    paint(inst, inst.t);
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => { inst.static = false; paint(inst, reduceMotion() ? 2 : inst.t); });
      ro.observe(canvas);
    }
    kick();
  },
  refreshMotion() {
    instances.forEach((inst) => { inst.static = false; if (reduceMotion()) paint(inst, 2); });
    if (!reduceMotion()) kick(); else instances.forEach((inst) => paint(inst, 2));
  },
  clear() { instances.clear(); },
};

export const WORLD_GEO = geomFor;
