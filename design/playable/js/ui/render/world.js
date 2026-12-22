// Top-down procedural world renderer: the Nine Reefs, Wake, boats, lines, FX.
// Canvas only; reads app.client.view / app.prefs / app.fx; never mutates state.
import { clamp } from '../dom.js';

const C = {
  sea0: '#081E26', sea1: '#0E323C', sea2: '#164953', wave: 'rgba(143,193,221,0.07)',
  reef: 'rgba(143,193,221,0.16)', sand: '#CDB889', sandLo: '#8E7C58', leaf: '#4E6A44', leaf2: '#6D8852',
  gold: '#E7B85C', goldSoft: 'rgba(231,184,92,0.20)', seaLight: '#8FC1DD', foam: '#F5F4ED',
  night: '#141413', hull: '#E8DFC8', hullTrim: '#1B365D', coral: '#C96D55', dusk: 'rgba(8,18,22,0.55)',
};
const TAU = Math.PI * 2;

export function createRenderer(app, canvas) {
  const ctx = canvas.getContext('2d');
  let W = 1, H = 1, dpr = 1, zoom = app.layout === 'desktop' ? 3.2 : 2.6, ppu = 0.43;
  const cam = { x: 1787.5, y: 1787.5 };
  let t0 = performance.now(), lastMini = 0, camReady = false;
  const atollFx = new Map();

  function tier() {
    const q = app.prefs.quality;
    if (q === 'high') return 'high'; if (q === 'mid') return 'mid'; if (q === 'low') return 'low';
    try { return window.matchMedia('(pointer: coarse)').matches ? 'mid' : 'high'; } catch (e) { return 'mid'; }
  }
  const dprCap = () => ({ high: 2, mid: 1.5, low: 1 })[tier()];
  function resize() {
    const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, dprCap());
    if (w === W && h === H && canvas.width === Math.round(w * dpr)) return;
    W = w; H = h;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  }
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(resize).observe(canvas);
  window.addEventListener('resize', resize);
  resize();

  const viewOf = () => (app.client && app.client.view) || null;
  const reduced = () => !!(app.prefs.reduceMotion || app.prefs.reducedVisuals);
  const normZoom = () => zoom / (app.layout === 'desktop' ? 3.2 : 2.6);

  function hash(n) { let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) >>> 0; x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35) >>> 0; return ((x ^ (x >>> 16)) >>> 0) / 4294967296; }

  function atollDecor(i) {
    if (atollFx.has(i)) return atollFx.get(i);
    const d = { isles: [], palms: [], dockA: hash(i * 7 + 3) * TAU };
    const n = 6 + Math.floor(hash(i * 13 + 5) * 5);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * TAU + hash(i * 31 + k) * 0.9, r = 22 + hash(i * 17 + k * 3) * 38;
      d.isles.push({ x: Math.cos(a) * r, y: Math.sin(a) * r * 0.82, rx: 9 + hash(i + k * 9) * 14, ry: 6 + hash(i * 3 + k) * 9, rot: hash(k + i) * 1.4 - 0.7 });
    }
    atollFx.set(i, d);
    return d;
  }

  // ── sea + static-ish background ──────────────────────────────────────
  function drawSea(now) {
    const g = ctx.createLinearGradient(0, 0, W * 0.35, H);
    g.addColorStop(0, C.sea0); g.addColorStop(0.55, C.sea1); g.addColorStop(1, C.sea2);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // faint bathymetric contours in world space
    ctx.save();
    ctx.lineWidth = 1; ctx.strokeStyle = C.wave;
    const step = 380 * ppu;
    if (step > 22) {
      const ox = ((-cam.x * ppu + W / 2) % step + step) % step;
      const oy = ((-cam.y * ppu + H / 2) % step + step) % step;
      for (let x = ox - step; x < W + step; x += step) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
      for (let y = oy - step; y < H + step; y += step) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    }
    // shimmer strokes
    const drift = reduced() ? 0 : (now * 0.012) % 80;
    ctx.strokeStyle = 'rgba(245,244,237,0.055)'; ctx.lineWidth = 1.25;
    const gap = 46;
    for (let y = -gap + ((drift) % gap); y < H + gap; y += gap) {
      const row = Math.round((y - drift) / gap);
      ctx.beginPath();
      for (let x = -20; x < W + 20; x += 28) {
        const yy = y + Math.sin((x + row * 53 + (reduced() ? 0 : now * 0.04)) * 0.021) * 3.2;
        if (x === -20) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  const S = (wx, wy) => [(wx - cam.x) * ppu + W / 2, (wy - cam.y) * ppu + H / 2];
  const onScreen = (sx, sy, m = 80) => sx > -m && sx < W + m && sy > -m && sy < H + m;

  function drawStructures(view) {
    const st = app.data.species.structures || [];
    for (const s of st) {
      const [x, y] = S(s.x, s.y);
      if (!onScreen(x, y, 30)) continue;
      const r = Math.max(2, s.r * ppu * 0.55);
      ctx.save(); ctx.translate(x, y);
      if (s.kind === 'rig') {
        ctx.fillStyle = 'rgba(20,20,19,0.65)'; ctx.strokeStyle = 'rgba(231,184,92,0.65)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(-r, -r); ctx.lineTo(r, r); ctx.moveTo(r, -r); ctx.lineTo(-r, r); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, r * 0.35, 0, TAU); ctx.fill();
      } else if (s.kind === 'wreck') {
        ctx.strokeStyle = 'rgba(201,197,184,0.5)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(0, 0, r * 1.3, r * 0.45, 0.6, 0, TAU); ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(14,50,60,0.55)'; ctx.strokeStyle = 'rgba(143,193,221,0.32)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); ctx.stroke();
      }
      ctx.restore();
    }
  }

  // ── atolls ───────────────────────────────────────────────────────────
  function drawAtolls(view, now) {
    const sports = view ? view.player.stationsVisited : [];
    for (const a of app.data.atolls) {
      const [x, y] = S(a.cx, a.cy);
      if (!onScreen(x, y, 200)) continue;
      const z = ppu / 0.433;
      const R = 86 * ppu;
      const d = atollDecor(a.index);
      ctx.save(); ctx.translate(x, y);
      // shallow reef shelf
      ctx.fillStyle = 'rgba(143,193,221,0.13)'; ctx.beginPath(); ctx.arc(0, 0, R * 1.16, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(143,193,221,0.32)'; ctx.lineWidth = 1.3; ctx.setLineDash([5 * z, 4 * z]); ctx.beginPath(); ctx.arc(0, 0, R * 1.12, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
      // sand ring
      ctx.fillStyle = C.sand; ctx.globalAlpha = 0.86; ctx.beginPath(); ctx.arc(0, 0, R * 0.93, 0, TAU); ctx.fill(); ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(142,124,88,0.35)'; ctx.beginPath(); ctx.arc(0, R * 0.08, R * 0.7, 0, TAU); ctx.fill();
      // lagoon
      const lg = ctx.createRadialGradient(-R * 0.2, -R * 0.2, R * 0.08, 0, 0, R * 0.62);
      lg.addColorStop(0, '#2A8A92'); lg.addColorStop(0.65, '#1B6C79'); lg.addColorStop(1, '#145562');
      ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(0, 0, R * 0.64, 0, TAU); ctx.fill();
      // small islets
      for (const is of d.isles) {
        ctx.save(); ctx.translate(is.x * ppu, is.y * ppu); ctx.rotate(is.rot);
        ctx.fillStyle = C.leaf; ctx.beginPath(); ctx.ellipse(0, 0, is.rx * ppu, is.ry * ppu, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = C.leaf2; ctx.beginPath(); ctx.ellipse(-is.rx * ppu * 0.2, -is.ry * ppu * 0.25, is.rx * ppu * 0.6, is.ry * ppu * 0.55, 0, 0, TAU); ctx.fill();
        ctx.restore();
      }
      // dock + station buildings
      const da = d.dockA;
      ctx.strokeStyle = '#3A2E22'; ctx.lineWidth = Math.max(2, 3 * z); ctx.beginPath(); ctx.moveTo(Math.cos(da) * R * 0.38, Math.sin(da) * R * 0.38); ctx.lineTo(Math.cos(da) * R * 1.2, Math.sin(da) * R * 1.2); ctx.stroke();
      ctx.fillStyle = '#F0E8D4'; ctx.strokeStyle = '#3D3B35'; ctx.lineWidth = 1;
      for (let b = 0; b < 3; b++) {
        const ba = da + 0.3 + b * 0.55, br = R * 0.48;
        const bx = Math.cos(ba) * br, by = Math.sin(ba) * br;
        ctx.beginPath(); ctx.rect(bx - 3.2 * z, by - 2.2 * z, 6.4 * z, 4.4 * z); ctx.fill(); ctx.stroke();
        ctx.fillStyle = b === 1 ? C.coral : '#8A5A3C'; ctx.beginPath(); ctx.moveTo(bx - 4 * z, by - 2.2 * z); ctx.lineTo(bx, by - 5 * z); ctx.lineTo(bx + 4 * z, by - 2.2 * z); ctx.fill();
        ctx.fillStyle = '#F0E8D4';
      }
      // station medallion
      ctx.fillStyle = C.night; ctx.strokeStyle = sports[a.index] ? C.gold : '#6F6A5E'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(0, 0, 9.5 * Math.max(0.85, Math.min(1.25, z)), 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = sports[a.index] ? C.gold : '#C9C5B8'; ctx.font = `600 ${Math.round(11 * Math.max(0.9, Math.min(1.2, z)))}px "IBM Plex Mono", ui-monospace, monospace`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(a.index + 1), 0, 0.6);
      // name plate
      const nm = a.name.toUpperCase(), fs = Math.max(9, Math.round(10.5 * Math.min(1.15, z)));
      ctx.font = `600 ${fs}px "Public Sans", system-ui, sans-serif`;
      const tw = ctx.measureText(nm).width + 12;
      ctx.fillStyle = 'rgba(20,20,19,0.74)'; ctx.beginPath(); ctx.roundRect(-tw / 2, R * 1.1 + 4 * z, tw, fs + 7, 3); ctx.fill();
      ctx.fillStyle = C.foam; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(nm, 0, R * 1.1 + 4 * z + (fs + 7) / 2 + 0.5);
      if (sports[a.index]) { ctx.fillStyle = C.gold; ctx.beginPath(); ctx.arc(R * 0.78, -R * 0.78, 2.6 * z, 0, TAU); ctx.fill(); }
      ctx.restore();
    }
  }

  // ── Wake + Titan shadow ──────────────────────────────────────────────
  function titanPath(id) {
    switch (id % 6) {
      case 0: ctx.beginPath(); ctx.moveTo(-38, 0); ctx.quadraticCurveTo(-30, -22, 4, -20); ctx.quadraticCurveTo(32, -18, 44, 0); ctx.quadraticCurveTo(32, 18, 4, 20); ctx.quadraticCurveTo(-30, 22, -38, 0); ctx.moveTo(-34, 0); ctx.lineTo(-58, -16); ctx.lineTo(-58, 16); ctx.closePath(); break;
      case 1: ctx.beginPath(); ctx.moveTo(0, -34); ctx.quadraticCurveTo(30, -10, 58, 0); ctx.quadraticCurveTo(30, 10, 0, 34); ctx.quadraticCurveTo(-30, 10, -58, 0); ctx.quadraticCurveTo(-30, -10, 0, -34); ctx.moveTo(0, 22); ctx.lineTo(8, 52); ctx.lineTo(-8, 52); ctx.closePath(); break;
      case 2: ctx.beginPath(); ctx.moveTo(-52, 4); ctx.bezierCurveTo(-28, -26, -18, 22, 2, -4); ctx.bezierCurveTo(18, -24, 26, 20, 50, -6); ctx.lineTo(60, -14); ctx.lineTo(56, 2); ctx.lineTo(60, 16); ctx.lineTo(50, 8); ctx.bezierCurveTo(26, 28, 16, -12, 0, 8); ctx.bezierCurveTo(-18, 30, -28, -6, -52, 12); ctx.closePath(); break;
      case 3: ctx.beginPath(); ctx.arc(0, 4, 34, Math.PI, 0); ctx.lineTo(38, 22); ctx.lineTo(-38, 22); ctx.closePath(); ctx.moveTo(28, -12); ctx.lineTo(50, -26); ctx.lineTo(44, -8); ctx.closePath(); ctx.moveTo(-28, -12); ctx.lineTo(-50, -26); ctx.lineTo(-44, -8); ctx.closePath(); break;
      case 4: ctx.beginPath(); ctx.moveTo(-36, 8); ctx.quadraticCurveTo(-24, -20, 8, -22); ctx.quadraticCurveTo(34, -18, 46, 4); ctx.quadraticCurveTo(26, 24, -4, 22); ctx.quadraticCurveTo(-28, 20, -36, 8); ctx.closePath(); ctx.moveTo(4, -21); ctx.quadraticCurveTo(2, -52, 22, -50); ctx.arc(26, -46, 6, 0, TAU); break;
      default: ctx.beginPath(); ctx.moveTo(-48, 0); ctx.quadraticCurveTo(-40, -24, -4, -22); ctx.quadraticCurveTo(36, -20, 52, 0); ctx.quadraticCurveTo(36, 20, -4, 22); ctx.quadraticCurveTo(-40, 24, -48, 0); ctx.moveTo(-46, 0); ctx.lineTo(-66, -20); ctx.lineTo(-60, 0); ctx.lineTo(-66, 20); ctx.closePath();
    }
  }
  function drawWake(view, now) {
    const hs = view.hotspot; const [x, y] = S(hs.x, hs.y);
    const R = hs.radius * ppu;
    if (!onScreen(x, y, R + 140)) return;
    const hush = view.phase === 'hush';
    const t = now / 1000;
    ctx.save(); ctx.translate(x, y);
    if (!hush) {
      const g = ctx.createRadialGradient(0, 0, R * 0.22, 0, 0, R * 1.35);
      g.addColorStop(0, 'rgba(231,184,92,0.20)'); g.addColorStop(0.55, 'rgba(231,184,92,0.10)'); g.addColorStop(1, 'rgba(231,184,92,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R * 1.35, 0, TAU); ctx.fill();
    }
    ctx.strokeStyle = hush ? 'rgba(201,197,184,0.55)' : C.gold; ctx.lineWidth = 2.2;
    ctx.setLineDash(hush ? [3, 7] : [13, 7]); ctx.lineDashOffset = reduced() || hush ? 0 : -t * 10;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    ctx.strokeStyle = hush ? 'rgba(201,197,184,0.22)' : 'rgba(231,184,92,0.3)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(0, 0, R * 0.72, 0, TAU); ctx.stroke();
    // Titian shadow under the surface
    ctx.save(); ctx.translate(0, Math.sin(reduced() ? 0 : t * 0.7) * 3 * ppu + 4 * ppu); ctx.scale(ppu * 1.35, ppu * 1.35);
    ctx.globalAlpha = hush ? 0.2 : 0.6; ctx.fillStyle = '#04171C'; ctx.strokeStyle = 'rgba(231,184,92,0.35)'; ctx.lineWidth = 1.2;
    titanPath(view.titan.id); ctx.fill(); ctx.stroke(); ctx.restore();
    // bubbles
    if (!reduced() && !hush) {
      ctx.fillStyle = 'rgba(245,244,237,0.55)';
      for (let i = 0; i < 8; i++) {
        const ph = ((t * (0.12 + (i % 3) * 0.03) + i * 0.37) % 1);
        const a = i * 2.3 + view.period, r = R * (0.2 + (i % 4) * 0.17);
        ctx.globalAlpha = (1 - ph) * 0.6; ctx.beginPath(); ctx.arc(Math.cos(a) * r, Math.sin(a) * r * 0.7 - ph * 10, 1.3 + (i % 3) * 0.4, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    // label (hidden during a live fight — the HUD ribbon names the Titan; moved below near the top edge)
    if (!view.fight) {
      const title = hush ? 'THE HUSH · TITAN DIVING' : `THE WAKE · ${hs.atollName.toUpperCase()}`;
      const sub = hush ? `Tide turns in 0:${String(view.secondsToTurn).padStart(2, '0')}` : `${view.titan.name} · ${view.wakeCrowd} Wardens${view.taggedThisPeriod ? ' · TAGGED' : ''}`;
      ctx.font = '600 11px "IBM Plex Mono", ui-monospace, monospace'; ctx.textAlign = 'center';
      const tw = Math.max(ctx.measureText(title).width, 140) + 20;
      const nearTop = (S(hs.x, hs.y)[1] - R - 45) < 190;
      const boxY = nearTop ? R + 12 : -R - 45;
      ctx.fillStyle = 'rgba(20,20,19,0.82)'; ctx.strokeStyle = hush ? '#9A968A' : C.gold; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect(-tw / 2, boxY, tw, 34, 5); ctx.fill(); ctx.stroke();
      ctx.fillStyle = hush ? '#C9C5B8' : C.gold; ctx.textBaseline = 'middle'; ctx.fillText(title, 0, boxY + 11);
      ctx.font = '500 11px "Public Sans", system-ui, sans-serif'; ctx.fillStyle = '#F5F4ED'; ctx.fillText(sub.slice(0, 34), 0, boxY + 25);
    }
    ctx.restore();
  }

  // ── boats ────────────────────────────────────────────────────────────
  const PENNANTS = ['#E7B85C', '#8FC1DD', '#8FC9A4', '#F07A62', '#F5F4ED', '#B8A1E0'];
  const HULLS = [['#D9C7A2', '#B9A781', '#EADFC7'], ['#E7E1CF', '#BFD6D2', '#D7E3DD'], ['#D9E6EB', '#B6CDD7', '#EFE8D5']];
  function drawBoat(px, py, ang, launch, colorHull, opts = {}) {
    const z = Math.max(0.7, Math.min(1.8, ppu / 0.433));
    const len = (opts.player ? 22 : 11 + launch * 2.6) * z * (opts.scale || 1);
    ctx.save(); ctx.translate(px, py); ctx.rotate(ang);
    if (opts.wake) {
      ctx.strokeStyle = 'rgba(245,244,237,0.32)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(-len * 0.45, -len * 0.16); ctx.quadraticCurveTo(-len * 1.3, -len * 0.34, -len * 1.85, -len * 0.22); ctx.moveTo(-len * 0.45, len * 0.16); ctx.quadraticCurveTo(-len * 1.3, len * 0.34, -len * 1.85, len * 0.22); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(5,18,22,0.35)'; ctx.beginPath(); ctx.ellipse(0, len * 0.14, len * 0.5, len * 0.2, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = colorHull; ctx.strokeStyle = opts.player ? C.foam : 'rgba(20,20,19,0.75)'; ctx.lineWidth = opts.player ? 1.6 : 1;
    ctx.beginPath(); ctx.moveTo(len * 0.58, 0); ctx.quadraticCurveTo(len * 0.22, -len * 0.26, -len * 0.36, -len * 0.2); ctx.lineTo(-len * 0.46, 0); ctx.lineTo(-len * 0.36, len * 0.2); ctx.quadraticCurveTo(len * 0.22, len * 0.26, len * 0.58, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = opts.player ? C.hullTrim : 'rgba(20,20,19,0.55)'; ctx.beginPath(); ctx.moveTo(len * 0.16, 0); ctx.lineTo(-len * 0.34, 0); ctx.lineTo(-len * 0.26, -len * 0.1); ctx.lineTo(len * 0.08, -len * 0.11); ctx.closePath(); ctx.fill();
    if (opts.player) {
      ctx.fillStyle = C.gold; ctx.beginPath(); ctx.arc(-len * 0.08, 0, len * 0.07, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(143,193,221,0.5)'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(0, 0, len * 0.78, 0, TAU); ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(20,20,19,0.55)'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(-len * 0.1, -len * 0.12); ctx.lineTo(-len * 0.1, -len * 0.38); ctx.stroke();
      ctx.fillStyle = opts.pennant || C.gold; ctx.beginPath(); ctx.moveTo(-len * 0.1, -len * 0.38); ctx.lineTo(len * 0.1, -len * 0.32); ctx.lineTo(-len * 0.1, -len * 0.26); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  function drawFleet(view, now) {
    const p = view.player, zp = ppu / 0.433;
    // bots (cull by viewport)
    const bots = view.bots || [];
    for (let i = 0; i < bots.length; i++) {
      const b = bots[i];
      const [x, y] = S(b.x, b.y);
      if (x < -30 || x > W + 30 || y < -30 || y > H + 30) continue;
      const moving = (b.dx || b.dy) !== 0;
      const ang = Math.atan2(b.dy || 0, b.dx || 0);
      drawBoat(x, y, ang, b.launch || 0, HULLS[b.launch || 0][b.id % 3], { pennant: PENNANTS[b.pennant || 0], wake: moving && !reduced() && zp > 1.2, scale: 0.92 });
    }
    // player boat
    const [px, py] = S(p.x, p.y);
    let ang = Math.atan2(cam.lastDy || 0, cam.lastDx || 1);
    if (p.moving) { ang = Math.atan2(p.dirY || 0, p.dirX || 0); cam.lastDx = p.dirX; cam.lastDy = p.dirY; }
    drawBoat(px, py, ang, p.launchLevel, HULLS[p.launchLevel || 0][0], { player: true, wake: p.moving && !reduced(), scale: 1 });
  }

  // ── line, cast, fight, course, fx ────────────────────────────────────
  function drawCast(view, now) {
    const p = view.player, [px, py] = S(p.x, p.y);
    if (view.cast) {
      const [bx, by] = S(view.cast.x, view.cast.y);
      const midX = (px + bx) / 2, midY = (py + by) / 2 - 22 * Math.max(0.6, ppu / 0.433);
      ctx.strokeStyle = 'rgba(245,244,237,0.8)'; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.quadraticCurveTo(midX, midY, bx, by); ctx.stroke();
      const t = now / 1000;
      if (view.cast.biting) {
        ctx.strokeStyle = C.gold; ctx.lineWidth = 2.2;
        for (let i = 0; i < 2; i++) { const ph = ((t * 1.4 + i * 0.5) % 1); ctx.globalAlpha = 1 - ph; ctx.beginPath(); ctx.arc(bx, by, 8 + ph * 26, 0, TAU); ctx.stroke(); }
        ctx.globalAlpha = 1;
      } else if (!reduced()) {
        const ph = (t * 0.8) % 1; ctx.strokeStyle = 'rgba(143,193,221,0.6)'; ctx.lineWidth = 1.2; ctx.globalAlpha = 1 - ph; ctx.beginPath(); ctx.ellipse(bx, by, 6 + ph * 16, 4 + ph * 9, 0, 0, TAU); ctx.stroke(); ctx.globalAlpha = 1;
      }
      ctx.fillStyle = view.cast.biting ? C.gold : C.foam; ctx.beginPath(); ctx.arc(bx, by, view.cast.biting ? 4.2 : 3.4, 0, TAU); ctx.fill();
    }
    if (view.fight) {
      const f = view.fight, [fx, fy] = S(p.x + 46 * (cam.lastDx || 0.7), p.y + 46 * (cam.lastDy || 0.7) * 0.4);
      ctx.strokeStyle = 'rgba(245,244,237,0.65)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(fx, fy); ctx.stroke();
      const cr = view.cast || view.fight;
      const isT = f.isTitan;
      ctx.save(); ctx.translate(fx, fy); ctx.scale(isT ? 0.9 : 0.32, isT ? 0.9 : 0.32);
      ctx.fillStyle = isT ? 'rgba(4,23,28,0.75)' : 'rgba(231,184,92,0.85)';
      if (isT) titanPath(f.titanId || 0); else { ctx.beginPath(); ctx.ellipse(0, 0, 16, 7, 0, 0, TAU); ctx.moveTo(-14, 0); ctx.lineTo(-26, -8); ctx.lineTo(-26, 8); ctx.closePath(); }
      ctx.fill(); ctx.strokeStyle = isT ? 'rgba(231,184,92,0.5)' : 'rgba(20,20,19,0.5)'; ctx.lineWidth = 2; ctx.stroke(); ctx.restore();
      const t = (now / 1000) % 1;
      ctx.strokeStyle = isT ? C.gold : 'rgba(245,244,237,0.55)'; ctx.globalAlpha = 1 - t; ctx.beginPath(); ctx.arc(fx, fy, 10 + t * 24, 0, TAU); ctx.stroke(); ctx.globalAlpha = 1;
    }
    // pin / course
    const course = app.client && app.client.course, pin = app.client && app.client.pin;
    if (course) {
      const [cx, cy] = S(course.x, course.y);
      ctx.save(); ctx.strokeStyle = C.seaLight; ctx.lineWidth = 1.6; ctx.setLineDash([7, 6]); ctx.lineDashOffset = reduced() ? 0 : -(now * 0.02) % 13;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(cx, cy); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = C.gold; ctx.strokeStyle = C.night; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(cx, cy, 5, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.restore();
    } else if (pin) {
      const [qx, qy] = S(pin.x, pin.y); ctx.save(); ctx.translate(qx, qy);
      ctx.fillStyle = C.gold; ctx.strokeStyle = C.night; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(0, -9, 5, 0, TAU); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(0, 6); ctx.stroke();
      ctx.restore();
    }
  }
  function drawFx(now) {
    if (!app.fx || !app.fx.length) return;
    for (const f of app.fx) {
      const age = (now - f.at) / 1200; if (age < 0 || age > 1) continue;
      const [x, y] = S(f.x, f.y);
      ctx.save(); ctx.globalAlpha = (1 - age) * 0.75; ctx.strokeStyle = f.kind === 'splash' ? C.foam : C.seaLight; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.ellipse(x, y, (6 + age * 26) * (f.scale || 1), (4 + age * 15) * (f.scale || 1), 0, 0, TAU); ctx.stroke(); ctx.restore();
    }
  }
  function drawOffscreenWake(view) {
    const [wx, wy] = S(view.hotspot.x, view.hotspot.y);
    if (onScreen(wx, wy, 10)) return;
    const cx = W / 2, cy = H / 2, ang = Math.atan2(wy - cy, wx - cx), m = Math.min(W, H) * 0.4;
    const x = cx + Math.cos(ang) * m, y = cy + Math.sin(ang) * m;
    const dist = Math.round(Math.hypot(view.hotspot.x - view.player.x, view.hotspot.y - view.player.y));
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.fillStyle = 'rgba(20,20,19,0.82)'; ctx.strokeStyle = C.gold; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(0, 0, 18, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = C.gold; ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(2, -5); ctx.lineTo(2, 5); ctx.closePath(); ctx.fill();
    ctx.rotate(-ang); ctx.font = '600 10px "IBM Plex Mono", ui-monospace, monospace'; ctx.fillStyle = C.foam; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(`${(dist / 1000).toFixed(1)}k`, 0, 1);
    ctx.restore();
  }

  // ── minimap ──────────────────────────────────────────────────────────
  function drawMini(view, now) {
    if (now - lastMini < 140) return; lastMini = now;
    const p = view.player;
    for (const el of document.querySelectorAll('#hud [data-minimap]')) {
      const c = el.getContext ? el : el.getContext('2d') ? el : null; if (!c) continue;
      const g = el.getContext && el.getContext('2d'); if (!g) continue;
      const w = el.width, h = el.height, pad = Math.min(w, h) * 0.09, sc = (Math.min(w, h) - pad * 2) / 10000;
      g.clearRect(0, 0, w, h); g.fillStyle = '#0C262E'; g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(143,193,221,0.16)'; g.lineWidth = 1;
      for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(pad + (w - 2 * pad) * i / 4, pad); g.lineTo(pad + (w - 2 * pad) * i / 4, h - pad); g.moveTo(pad, pad + (h - 2 * pad) * i / 4); g.lineTo(w - pad, pad + (h - 2 * pad) * i / 4); g.stroke(); }
      for (const a of app.data.atolls) {
        const x = pad + a.cx * sc, y = pad + a.cy * sc, r = Math.max(3, w * 0.022);
        g.fillStyle = view.player.stationsVisited[a.index] ? '#CDB889' : '#786F5A'; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
        g.fillStyle = 'rgba(20,20,19,0.7)'; g.beginPath(); g.arc(x, y, r * 0.45, 0, TAU); g.fill();
      }
      const wx = pad + view.hotspot.x * sc, wy = pad + view.hotspot.y * sc;
      g.strokeStyle = C.gold; g.lineWidth = Math.max(1.5, w * 0.012); g.beginPath(); g.arc(wx, wy, Math.max(6, w * 0.055), 0, TAU); g.stroke();
      if (app.client.course) { const cx = pad + app.client.course.x * sc, cy = pad + app.client.course.y * sc; g.strokeStyle = '#8FC1DD'; g.setLineDash([4, 4]); g.lineWidth = 1.2; g.beginPath(); g.moveTo(pad + p.x * sc, pad + p.y * sc); g.lineTo(cx, cy); g.stroke(); g.setLineDash([]); }
      const px = pad + p.x * sc, py = pad + p.y * sc;
      g.fillStyle = C.foam; g.strokeStyle = C.night; g.lineWidth = 1.5; g.beginPath(); g.arc(px, py, Math.max(3.5, w * 0.024), 0, TAU); g.fill(); g.stroke();
    }
  }

  function render(now, dt) {
    resize();
    const view = viewOf();
    const d = Math.min(0.1, Math.max(0, (dt || 16) / 1000));
    ppu = (Math.min(W, H) / 900) * normZoom();
    const px = view && view.player ? view.player.x : cam.x, py = view && view.player ? view.player.y : cam.y;
    if (!camReady) { cam.x = px; cam.y = py; camReady = true; cam.lastDx = 0; cam.lastDy = -1; }
    else { const k = 1 - Math.pow(0.002, d); cam.x += (px - cam.x) * k; cam.y += (py - cam.y) * k; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    drawSea(now);
    if (view) {
      drawStructures(view);
      drawAtolls(view, now);
      drawWake(view, now);
      drawFleet(view, now);
      drawCast(view, now);
      drawOffscreenWake(view);
      drawMini(view, now);
    }
    drawFx(now);
  }

  return {
    render,
    getZoom: () => zoom,
    setZoom(z) { zoom = clamp(Number(z) || 3, 1.2, 6.0); },
    screenToWorld(cx, cy) { return { x: cam.x + (cx - W / 2) / ppu, y: cam.y + (cy - H / 2) / ppu }; },
    resize,
  };
}
