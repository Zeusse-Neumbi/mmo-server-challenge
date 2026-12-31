// Fleet, player launch, cast line/bobber, fight splashes, course/pin markers,
// splash FX and the off-screen Wake pointer.
import { TAU, C, hash, clamp, makeCanvas, glowSprite, drawGlow } from './palette.js';
import { wakeDiving } from '../dom.js';
import { PAL, drawTitan } from './titan-shapes.js';
import { drawPeerFx } from './peer-fx.js';

const HULLS = [
  { hull: '#E4D2AA', deck: '#C9B389', trim: '#23445F' }, // skiff
  { hull: '#DCE7E1', deck: '#B4CBC5', trim: '#1B6166' }, // runabout
  { hull: '#CFE0E8', deck: '#A6C0CE', trim: '#1B365D' }, // trawler
];
const CABIN = [null, { wall: '#F3EEE2', roof: '#2F7F83', hi: '#4CA2A4' }, { wall: '#EADFC6', roof: '#C96D55', hi: '#E08A6E' }];
const PENNANTS = ['#E7B85C', '#8FC1DD', '#8FC9A4', '#F07A62', '#F5F4ED', '#B8A1E0'];
const HULL_L = 64, SPR = 84; // cached hull sprite: canonical length + square box, origin centred
const TIER_CAP = { high: 1000, mid: 420, low: 180 }; // per-tier cap on bot sprites drawn

function hullOuter(ctx, L) {
  ctx.beginPath();
  ctx.moveTo(L * 0.56, 0);
  ctx.bezierCurveTo(L * 0.46, -L * 0.16, L * 0.24, -L * 0.24, -L * 0.1, -L * 0.225);
  ctx.lineTo(-L * 0.38, -L * 0.2); ctx.lineTo(-L * 0.46, -L * 0.11);
  ctx.lineTo(-L * 0.46, L * 0.11); ctx.lineTo(-L * 0.38, L * 0.2);
  ctx.lineTo(-L * 0.1, L * 0.225);
  ctx.bezierCurveTo(L * 0.24, L * 0.24, L * 0.46, L * 0.16, L * 0.56, 0);
  ctx.closePath();
}
function hullInner(ctx, L) {
  ctx.beginPath();
  ctx.moveTo(L * 0.38, 0);
  ctx.bezierCurveTo(L * 0.3, -L * 0.105, L * 0.16, -L * 0.155, -L * 0.08, -L * 0.15);
  ctx.lineTo(-L * 0.3, -L * 0.13); ctx.lineTo(-L * 0.355, -L * 0.07);
  ctx.lineTo(-L * 0.355, L * 0.07); ctx.lineTo(-L * 0.3, L * 0.13);
  ctx.lineTo(-L * 0.08, L * 0.15);
  ctx.bezierCurveTo(L * 0.16, L * 0.155, L * 0.3, L * 0.105, L * 0.38, 0);
  ctx.closePath();
}

function paintBotHull(g, b) {
  const L = HULL_L, H = HULLS[b.type] || HULLS[0];
  if (b.type === 2) {
    g.fillStyle = '#232A2C'; g.beginPath(); g.roundRect(-L * 0.57, -L * 0.08, L * 0.12, L * 0.16, 1.4); g.fill();
  }
  hullOuter(g, L); g.fillStyle = H.hull; g.fill();
  g.strokeStyle = 'rgba(9,16,18,0.85)'; g.lineWidth = 1.15; g.stroke();
  hullInner(g, L);
  g.fillStyle = H.deck; g.fill();
  g.strokeStyle = 'rgba(30,32,30,0.35)'; g.lineWidth = 0.8; g.stroke();
  if (b.type >= 1) {
    const Cb = CABIN[b.type];
    g.fillStyle = Cb.wall; g.strokeStyle = 'rgba(10,18,20,0.7)'; g.lineWidth = 0.9;
    g.beginPath(); g.roundRect(-L * 0.26, -L * 0.115, L * 0.27, L * 0.23, 1.6); g.fill(); g.stroke();
    g.fillStyle = Cb.roof; g.beginPath(); g.roundRect(-L * 0.23, -L * 0.09, L * 0.15, L * 0.18, 1.2); g.fill();
    g.fillStyle = Cb.hi; g.fillRect(-L * 0.215, -L * 0.075, L * 0.12, L * 0.045);
    g.fillStyle = b.type === 1 ? '#E7B85C' : '#F5F4ED';
    g.beginPath(); g.arc(L * 0.02, 0, Math.max(1, L * 0.028), 0, TAU); g.fill();
  } else {
    g.fillStyle = 'rgba(255,244,214,0.28)';
    g.beginPath(); g.moveTo(L * 0.36, 0); g.lineTo(L * 0.18, -L * 0.1); g.lineTo(L * 0.18, L * 0.1); g.closePath(); g.fill();
    g.fillStyle = 'rgba(70,52,30,0.55)'; g.fillRect(L * 0.0, -L * 0.13, L * 0.05, L * 0.26);
    g.fillStyle = '#C96D55'; g.beginPath(); g.arc(-L * 0.2, 0, Math.max(1, L * 0.032), 0, TAU); g.fill();
  }
  g.strokeStyle = H.trim; g.lineWidth = Math.max(1.1, L * 0.03); g.lineCap = 'round';
  g.beginPath(); g.moveTo(L * 0.42, -L * 0.1); g.quadraticCurveTo(L * 0.12, -L * 0.2, -L * 0.2, -L * 0.185); g.stroke();
  g.beginPath(); g.moveTo(L * 0.42, L * 0.1); g.quadraticCurveTo(L * 0.12, L * 0.2, -L * 0.2, L * 0.185); g.stroke();
  // mast + pennant
  const mx = -L * 0.08, top = -L * 0.36;
  g.strokeStyle = 'rgba(22,26,26,0.78)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(mx, -L * 0.05); g.lineTo(mx, top); g.stroke();
  g.fillStyle = PENNANTS[b.pennant] || C.gold;
  g.beginPath(); g.moveTo(mx, top); g.lineTo(mx + L * 0.2, top + L * 0.05); g.lineTo(mx, top + L * 0.1); g.closePath(); g.fill();
}

function drawBoat(ctx, px, py, ang, L, b) {
  ctx.save(); ctx.translate(px, py); ctx.rotate(ang);
  // wake V + churned centre trail
  if (b.wake) {
    const k = b.player ? 1 : 0.74, vLen = b.player ? 1.95 : 1.65;
    ctx.lineCap = 'round';
    ctx.strokeStyle = `rgba(224,242,242,${(0.32 * k).toFixed(3)})`; ctx.lineWidth = b.player ? 1.8 : 1.25;
    ctx.beginPath();
    ctx.moveTo(-L * 0.42, -L * 0.15); ctx.quadraticCurveTo(-L * 1.05, -L * 0.34, -L * vLen, -L * 0.42);
    ctx.moveTo(-L * 0.42, L * 0.15); ctx.quadraticCurveTo(-L * 1.05, L * 0.34, -L * vLen, L * 0.42);
    ctx.stroke();
    ctx.strokeStyle = `rgba(224,242,242,${(0.2 * k).toFixed(3)})`; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-L * 0.44, -L * 0.08); ctx.quadraticCurveTo(-L * 1.0, -L * 0.18, -L * 1.5, -L * 0.2);
    ctx.moveTo(-L * 0.44, L * 0.08); ctx.quadraticCurveTo(-L * 1.0, L * 0.18, -L * 1.5, L * 0.2);
    ctx.stroke();
    ctx.strokeStyle = b.player ? 'rgba(240,250,248,0.55)' : 'rgba(238,248,246,0.3)'; ctx.lineWidth = b.player ? 1.6 : 1.2;
    ctx.setLineDash([L * 0.16, L * 0.14]); ctx.lineDashOffset = b.trail || 0;
    ctx.beginPath(); ctx.moveTo(-L * 0.5, 0); ctx.lineTo(-L * (b.player ? 1.7 : 1.4), 0); ctx.stroke();
    ctx.setLineDash([]);
  }
  // shadow
  ctx.fillStyle = 'rgba(4,16,20,0.36)'; ctx.beginPath(); ctx.ellipse(0, L * 0.15, L * 0.47, L * 0.19, 0, 0, TAU); ctx.fill();
  if (b.player) {
    // water ring + heading arc
    ctx.strokeStyle = 'rgba(143,193,221,0.42)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(0, 0, L * 0.78, 0, TAU); ctx.stroke();
    ctx.strokeStyle = 'rgba(231,184,92,0.55)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(0, 0, L * 0.78, -0.55, 0.55); ctx.stroke();
    // outboard
    ctx.fillStyle = '#232A2C'; ctx.strokeStyle = 'rgba(8,14,16,0.85)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(-L * 0.58, -L * 0.085, L * 0.14, L * 0.17, 1.6); ctx.fill(); ctx.stroke();
    hullOuter(ctx, L); ctx.fillStyle = '#EFE4C8'; ctx.fill();
    ctx.strokeStyle = 'rgba(10,18,20,0.9)'; ctx.lineWidth = 1.8; ctx.stroke();
    hullInner(ctx, L); ctx.fillStyle = '#C9B58C'; ctx.fill();
    ctx.strokeStyle = 'rgba(60,44,26,0.5)'; ctx.lineWidth = 1; ctx.stroke();
    // deck planks
    ctx.strokeStyle = 'rgba(122,98,64,0.35)'; ctx.lineWidth = 0.9;
    ctx.beginPath();
    for (let k = -1; k <= 1; k++) { ctx.moveTo(-L * 0.3, k * L * 0.065); ctx.lineTo(L * 0.3, k * L * 0.065); }
    ctx.stroke();
    // navy gunwale stripes
    ctx.strokeStyle = C.hullTrim; ctx.lineWidth = Math.max(1.6, L * 0.04); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(L * 0.43, -L * 0.105); ctx.quadraticCurveTo(L * 0.1, -L * 0.185, -L * 0.24, -L * 0.17); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(L * 0.43, L * 0.105); ctx.quadraticCurveTo(L * 0.1, L * 0.185, -L * 0.24, L * 0.17); ctx.stroke();
    // thwarts
    ctx.fillStyle = '#8A6F48';
    ctx.fillRect(-L * 0.2, -L * 0.135, L * 0.05, L * 0.27);
    ctx.fillRect(-L * 0.34, -L * 0.105, L * 0.04, L * 0.21);
    // helm console + wheel
    ctx.fillStyle = '#1B365D'; ctx.strokeStyle = 'rgba(8,14,16,0.8)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(-L * 0.09, -L * 0.085, L * 0.13, L * 0.17, 1.5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(143,193,221,0.75)'; ctx.beginPath(); ctx.roundRect(-L * 0.055, -L * 0.06, L * 0.035, L * 0.12, 1); ctx.fill();
    ctx.fillStyle = C.gold; ctx.beginPath(); ctx.arc(-L * 0.02, 0, Math.max(1.6, L * 0.042), 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(20,20,19,0.8)'; ctx.lineWidth = 1; ctx.stroke();
    // bow lantern + rod
    ctx.fillStyle = C.gold; ctx.beginPath(); ctx.arc(L * 0.42, 0, Math.max(1.5, L * 0.036), 0, TAU); ctx.fill();
    ctx.strokeStyle = '#E9DFC4'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(L * 0.2, -L * 0.09); ctx.quadraticCurveTo(L * 0.44, -L * 0.13, L * 0.58, -L * 0.04); ctx.stroke();
  } else {
    const s = L / HULL_L;
    ctx.drawImage(b.hull, -SPR * s / 2, -SPR * s / 2, SPR * s, SPR * s);
    if (b.rank >= 6 && !b.lod) {
      const mx = -L * 0.08, top = -L * 0.36;
      ctx.fillStyle = 'rgba(245,244,237,0.9)';
      ctx.beginPath(); ctx.moveTo(mx, top + L * 0.11); ctx.lineTo(mx + L * 0.13, top + L * 0.14); ctx.lineTo(mx, top + L * 0.17); ctx.closePath(); ctx.fill();
    }
  }
  ctx.restore();
}

function drawFish(ctx, wig) {
  ctx.save(); ctx.lineJoin = 'round';
  ctx.save(); ctx.translate(-14, 0); ctx.rotate(wig);
  ctx.fillStyle = '#D6A656'; ctx.strokeStyle = 'rgba(12,18,20,0.85)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(2, 0); ctx.lineTo(-12, -9); ctx.quadraticCurveTo(-8, 0, -12, 9); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.fillStyle = '#E7B85C'; ctx.strokeStyle = 'rgba(12,18,20,0.9)'; ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.moveTo(17, 0); ctx.bezierCurveTo(8, -9, -6, -8, -14, 0); ctx.bezierCurveTo(-6, 8, 8, 9, 17, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#C48B3E';
  ctx.beginPath(); ctx.moveTo(1, -6.5); ctx.quadraticCurveTo(-3, -12, -8, -6); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(255,238,196,0.65)'; ctx.beginPath(); ctx.ellipse(2, -2.2, 7.5, 2.4, -0.08, 0, TAU); ctx.fill();
  ctx.fillStyle = '#141413'; ctx.beginPath(); ctx.arc(8, -1.8, 1.8, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(20,20,19,0.8)'; ctx.lineWidth = 1.1; ctx.beginPath(); ctx.moveTo(15, 1.4); ctx.lineTo(11, 2.2); ctx.stroke();
  ctx.restore();
}

function drawBobber(ctx, bx, by, biting, t, red, z) {
  if (biting) {
    ctx.strokeStyle = C.gold;
    if (!red) {
      for (let i = 0; i < 2; i++) {
        const ph = (t * 1.35 + i * 0.5) % 1;
        ctx.globalAlpha = (1 - ph) * 0.95; ctx.lineWidth = 2.6 - ph * 1.4;
        ctx.beginPath(); ctx.arc(bx, by, 9 + ph * 27, 0, TAU); ctx.stroke();
      }
    } else {
      ctx.globalAlpha = 0.9; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(bx, by, 13, 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.arc(bx, by, 21, 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    drawGlow(ctx, envGoldGlow, bx, by, 34 * z, red ? 0.5 : 0.42 + 0.22 * Math.sin(t * 9));
    ctx.strokeStyle = 'rgba(247,213,138,0.92)'; ctx.lineWidth = 1.7; ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const a = i * 1.57 + 0.78 + (red ? 0 : Math.sin(t * 5 + i) * 0.22);
      const r0 = 12 + (red ? 0 : 2 * Math.sin(t * 11 + i)), r1 = r0 + 5.5;
      ctx.beginPath(); ctx.moveTo(bx + Math.cos(a) * r0, by + Math.sin(a) * r0 * 0.85); ctx.lineTo(bx + Math.cos(a) * r1, by + Math.sin(a) * r1 * 0.85); ctx.stroke();
    }
  } else {
    ctx.strokeStyle = 'rgba(143,193,221,0.55)'; ctx.lineWidth = 1.2;
    if (!red) {
      for (let i = 0; i < 2; i++) {
        const ph = (t * 0.7 + i * 0.5) % 1;
        ctx.globalAlpha = (1 - ph) * 0.55;
        ctx.beginPath(); ctx.ellipse(bx, by, 6 + ph * 17, 4 + ph * 10, 0, 0, TAU); ctx.stroke();
      }
    } else {
      ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.ellipse(bx, by, 11, 6.5, 0, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 0.28; ctx.beginPath(); ctx.ellipse(bx, by, 17, 10, 0, 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = 'rgba(4,18,22,0.45)'; ctx.beginPath(); ctx.ellipse(bx, by + 1.6, 5.2 * z, 3.2 * z, 0, 0, TAU); ctx.fill();
  const br = (biting ? 4.6 : 3.8) * z, bobY = biting && !red ? Math.sin(t * 26) * 1.4 : 0;
  ctx.fillStyle = biting ? C.gold : '#D8573F'; ctx.beginPath(); ctx.arc(bx, by + bobY, br, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(12,20,22,0.82)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = biting ? '#FBE9BE' : C.foam; ctx.beginPath(); ctx.arc(bx, by + bobY, br, Math.PI, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.beginPath(); ctx.arc(bx - br * 0.32, by + bobY - br * 0.35, br * 0.26, 0, TAU); ctx.fill();
}

let envGoldGlow = null;

export function createFleetLayer(env) {
  envGoldGlow = glowSprite('247,213,138', 64);
  const hullCache = new Map();
  const botAngles = new Map();

  function hullSprite(type, pennant) {
    const key = type + ':' + pennant;
    let c = hullCache.get(key);
    if (!c) {
      c = makeCanvas(SPR, SPR);
      const g = c.getContext('2d');
      g.translate(SPR / 2, SPR / 2);
      paintBotHull(g, { type, pennant });
      hullCache.set(key, c);
    }
    return c;
  }

  function drawFleet(ctx, view, now) {
    const ppu = env.ppu, cam = env.cam, W = env.W, H = env.H;
    const stop = env.still ? env.still() : env.reduced();
    const t = stop ? 0 : now / 1000;
    const z = Math.max(0.7, Math.min(1.8, ppu / 0.433));
    const tier = env.tier(), cap = TIER_CAP[tier] || TIER_CAP.high;
    const bots = view.bots || [];
    let drawn = 0;
    for (let i = 0; i < bots.length; i++) {
      const b = bots[i];
      const x = (b.x - cam.x) * ppu + W / 2, y = (b.y - cam.y) * ppu + H / 2;
      if (x < -46 || x > W + 46 || y < -46 || y > H + 46) continue;
      if (drawn++ >= cap) break;
      const moving = (b.dx || b.dy) !== 0;
      let ang;
      if (moving) { ang = Math.atan2(b.dy, b.dx); botAngles.set(b.id, ang); }
      else ang = botAngles.has(b.id) ? botAngles.get(b.id) : hash(b.id * 7 + 11) * TAU;
      const type = b.launch || 0, rank = b.rank || 0, pennant = b.pennant || 0;
      const L = (10.5 + type * 2.9) * (1 + rank * 0.022) * z * 0.92;
      const lod = tier === 'low' || L < 15;
      drawBoat(ctx, x, y + (stop ? 0 : Math.sin(t * 1.4 + b.id) * 0.6), ang, L, {
        type, rank, pennant, moving, lod, wake: moving, hull: hullSprite(type, pennant),
        trail: stop ? 0 : (t * 30 + b.id * 7) % (L * 0.3),
      });
      drawPeerFx(ctx, b, x, y, ang, L, stop ? 0 : t);
    }
    // player launch
    const p = view.player;
    const px = (p.x - cam.x) * ppu + W / 2, py = (p.y - cam.y) * ppu + H / 2;
    const pdx = p.dirX || 0, pdy = p.dirY || 0;
    let ang = -Math.PI / 2;
    if (p.moving && (pdx !== 0 || pdy !== 0)) { ang = Math.atan2(pdy, pdx); cam.lastDx = pdx; cam.lastDy = pdy; }
    else if (Number.isFinite(cam.lastDx) && Number.isFinite(cam.lastDy) && (cam.lastDx !== 0 || cam.lastDy !== 0)) ang = Math.atan2(cam.lastDy, cam.lastDx);
    const bob = stop ? 0 : Math.sin(t * 1.8) * 0.9, L = 24 * z;
    drawBoat(ctx, px, py + bob, ang, L, { player: true, moving: p.moving, wake: p.moving, trail: stop ? 0 : (t * 36) % 12 });
    const ca = Math.cos(ang), sa = Math.sin(ang), lx = L * 0.56, ly = -L * 0.05;
    env.pose.x = px + lx * ca - ly * sa; env.pose.y = py + bob + lx * sa + ly * ca;
    env.pose.px = px; env.pose.py = py; env.pose.len = L; env.pose.ang = ang;
  }

  function drawCast(ctx, app, view, now) {
    const ppu = env.ppu, cam = env.cam, W = env.W, H = env.H;
    const stop = env.still ? env.still() : env.reduced();
    const t = stop ? 0 : now / 1000;
    const zc = Math.max(0.9, Math.min(1.45, ppu / 0.9));
    const p = view.player;
    const px = (p.x - cam.x) * ppu + W / 2, py = (p.y - cam.y) * ppu + H / 2;
    const pose = env.pose, tipX = pose.x || px, tipY = pose.y || py;

    if (view.cast) {
      const bx = (view.cast.x - cam.x) * ppu + W / 2, by = (view.cast.y - cam.y) * ppu + H / 2;
      const biting = !!view.cast.biting;
      const dx = bx - tipX, dy = by - tipY, d = Math.hypot(dx, dy) || 1;
      let nx = -dy / d, ny = dx / d; if (ny < 0) { nx = -nx; ny = -ny; }
      const sag = biting ? (stop ? 1.5 : 2.4 + Math.sin(t * 34) * 1.1) : Math.min(d * 0.15, 30 * zc) + 5;
      const cx = (tipX + bx) / 2 + nx * sag, cy = (tipY + by) / 2 + ny * sag;
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(4,16,20,0.4)'; ctx.lineWidth = 2.8;
      ctx.beginPath(); ctx.moveTo(tipX, tipY); ctx.quadraticCurveTo(cx, cy, bx, by); ctx.stroke();
      ctx.strokeStyle = biting ? 'rgba(247,213,138,0.96)' : 'rgba(245,244,237,0.88)';
      ctx.lineWidth = biting ? 1.7 : 1.3;
      ctx.beginPath(); ctx.moveTo(tipX, tipY); ctx.quadraticCurveTo(cx, cy, bx, by); ctx.stroke();
      drawBobber(ctx, bx, by, biting, t, stop, zc);
    }

    const course = app.client && app.client.course, pin = app.client && app.client.pin;
    if (course) {
      const cx = (course.x - cam.x) * ppu + W / 2, cy = (course.y - cam.y) * ppu + H / 2;
      const dx = cx - px, dy = cy - py, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
      ctx.strokeStyle = 'rgba(4,16,20,0.34)'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(cx, cy); ctx.stroke();
      ctx.strokeStyle = '#A8D6EE'; ctx.lineWidth = 1.7; ctx.setLineDash([8, 7]); ctx.lineDashOffset = stop ? 0 : -(now * 0.02) % 15;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(cx, cy); ctx.stroke(); ctx.setLineDash([]);
      if (d > 96) {
        for (const u of [0.38, 0.64]) {
          const mx = px + dx * u, my = py + dy * u, ox = -uy, oy = ux, s = 5.5;
          ctx.strokeStyle = 'rgba(238,248,250,0.9)'; ctx.lineWidth = 1.8; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(mx - ux * s * 0.4 - ox * s, my - uy * s * 0.4 - oy * s);
          ctx.lineTo(mx + ux * s * 0.5, my + uy * s * 0.5);
          ctx.lineTo(mx - ux * s * 0.4 + ox * s, my - uy * s * 0.4 + oy * s);
          ctx.stroke();
        }
      }
      const pr = stop ? 1 : 1 + 0.08 * Math.sin(t * 3);
      drawGlow(ctx, envGoldGlow, cx, cy, 26, 0.45);
      ctx.fillStyle = 'rgba(12,18,18,0.78)'; ctx.strokeStyle = C.gold; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(cx, cy, 8 * pr, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = C.gold; ctx.beginPath(); ctx.arc(cx, cy, 3.2, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(231,184,92,0.85)'; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
      ctx.beginPath();
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI / 2 + Math.PI / 4;
        ctx.moveTo(cx + Math.cos(a) * 10.5 * pr, cy + Math.sin(a) * 10.5 * pr);
        ctx.lineTo(cx + Math.cos(a) * 13.5 * pr, cy + Math.sin(a) * 13.5 * pr);
      }
      ctx.stroke();
    } else if (pin) {
      const qx = (pin.x - cam.x) * ppu + W / 2, qy = (pin.y - cam.y) * ppu + H / 2;
      ctx.save(); ctx.translate(qx, qy);
      ctx.strokeStyle = 'rgba(245,244,237,0.5)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.ellipse(0, 0, 7, 3, 0, 0, TAU); ctx.stroke();
      ctx.fillStyle = 'rgba(4,16,20,0.4)'; ctx.beginPath(); ctx.ellipse(0, 0, 4, 1.6, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = C.night; ctx.lineWidth = 3.8; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -12); ctx.stroke();
      ctx.strokeStyle = C.gold; ctx.lineWidth = 1.9; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -12); ctx.stroke();
      drawGlow(ctx, envGoldGlow, 0, -15, 18, 0.4);
      ctx.fillStyle = C.gold; ctx.strokeStyle = C.night; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(0, -15, 5.6, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = C.night; ctx.beginPath(); ctx.arc(0, -15, 2, 0, TAU); ctx.fill();
      ctx.restore();
    }
  }

  function drawFight(ctx, view, now) {
    const f = view.fight;
    if (!f) return;
    const ppu = env.ppu, cam = env.cam, W = env.W, H = env.H;
    const stop = env.still ? env.still() : env.reduced();
    const t = stop ? 0 : now / 1000;
    const z = Math.max(0.7, Math.min(1.8, ppu / 0.433));
    const p = view.player, pose = env.pose;
    const px = (p.x - cam.x) * ppu + W / 2, py = (p.y - cam.y) * ppu + H / 2;
    const tipX = pose.x || px, tipY = pose.y || py;
    const hasCam = Number.isFinite(cam.lastDx) && Number.isFinite(cam.lastDy) && (cam.lastDx !== 0 || cam.lastDy !== 0);
    const dx0 = hasCam ? cam.lastDx : 0.7, dy0 = hasCam ? cam.lastDy : -0.4;
    const isT = !!f.isTitan;
    const pull = stop ? 1.06 : 1.06 + 0.1 * Math.sin(t * 6.5);
    const side = stop ? 6 : Math.sin(t * 4.7) * 11;
    const fx = (p.x + 50 * dx0 * pull - dy0 * side - cam.x) * ppu + W / 2;
    const fy = (p.y + 50 * dy0 * pull + dx0 * side - cam.y) * ppu + H / 2;
    // taut line
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(4,16,20,0.4)'; ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.moveTo(tipX, tipY); ctx.lineTo(fx, fy); ctx.stroke();
    ctx.strokeStyle = isT ? 'rgba(247,213,138,0.96)' : 'rgba(245,244,237,0.92)'; ctx.lineWidth = 1.7;
    ctx.beginPath(); ctx.moveTo(tipX, tipY); ctx.lineTo(fx, fy); ctx.stroke();
    // splash at the player launch
    ctx.save(); ctx.translate(px, py);
    const R = (pose.len || 44) * 0.88, rot = stop ? 0.3 : t * 1.6;
    ctx.strokeStyle = 'rgba(236,248,246,0.74)'; ctx.lineWidth = 2.2;
    ctx.setLineDash([R * 0.42, R * 0.5]); ctx.lineDashOffset = -rot * R;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.stroke();
    ctx.strokeStyle = 'rgba(160,216,226,0.45)'; ctx.lineWidth = 1.5;
    ctx.setLineDash([R * 0.16, R * 0.36]); ctx.lineDashOffset = rot * R * 0.8;
    ctx.beginPath(); ctx.arc(0, 0, R * 1.16, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(245,250,248,0.82)';
    for (let i = 0; i < 7; i++) {
      const ph = stop ? 0.45 : (t * 1.7 + i / 7) % 1, a = i * 0.9 + (stop ? 0 : t * 0.6), rr = R * (0.92 + ph * 0.42);
      ctx.globalAlpha = (1 - ph) * 0.85;
      ctx.beginPath(); ctx.arc(Math.cos(a) * rr, Math.sin(a) * rr * 0.86, 1.2 + (1 - ph) * 1.8, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    // hooked fish / Titan under the surface
    const angF = Math.atan2(fy - py, fx - px), breathe = stop ? 1 : 1 + 0.05 * Math.sin(t * 6);
    const sc = (isT ? 0.36 : 0.3) * z * breathe;
    ctx.save(); ctx.translate(fx, fy);
    ctx.strokeStyle = isT ? 'rgba(231,184,92,0.5)' : 'rgba(168,214,232,0.52)'; ctx.lineWidth = 1.6;
    ctx.setLineDash(isT ? [7, 5] : [5, 5]); ctx.lineDashOffset = stop ? 0 : -t * 14;
    ctx.beginPath(); ctx.ellipse(0, 0, (isT ? 58 : 26) * sc, (isT ? 42 : 15) * sc, angF, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    if (isT) {
      const tid = f.titanId != null ? f.titanId : 0, pal = PAL[((tid % 6) + 6) % 6];
      ctx.rotate(angF * 0.22); ctx.scale(sc, sc);
      drawTitan(ctx, tid, { fill: 'rgba(5,24,30,0.84)', edge: `rgba(${pal.glow},0.75)`, detail: 'rgba(190,226,234,0.5)', hat: 'rgba(231,184,92,0.85)', lureCol: '#F7D58A', lure: 0.85 });
    } else {
      ctx.rotate(angF); ctx.scale(sc, sc);
      drawFish(ctx, stop ? 0.1 : Math.sin(t * 9) * 0.16);
    }
    ctx.restore();
    // pulsing ring at the fish
    if (!stop) {
      const ph = (t * 1.4) % 1;
      ctx.strokeStyle = isT ? C.gold : 'rgba(245,244,237,0.62)'; ctx.globalAlpha = (1 - ph) * 0.8; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(fx, fy, (isT ? 46 : 20) * z * 0.6 + ph * 26, 0, TAU); ctx.stroke(); ctx.globalAlpha = 1;
    } else {
      ctx.strokeStyle = isT ? C.gold : 'rgba(245,244,237,0.5)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(fx, fy, (isT ? 40 : 18) * z * 0.6 + 12, 0, TAU); ctx.stroke();
    }
  }

  function drawFx(ctx, app, now) {
    const fx = app.fx;
    if (!fx || !fx.length) return;
    const ppu = env.ppu, cam = env.cam, W = env.W, H = env.H;
    const stop = env.still ? env.still() : env.reduced();
    for (let i = 0; i < fx.length; i++) {
      const f = fx[i];
      let age = (now - f.at) / 1200;
      if (age < 0 || age > 1) continue;
      if (stop) age = 0.32;
      const x = (f.x - cam.x) * ppu + W / 2, y = (f.y - cam.y) * ppu + H / 2;
      if (x < -60 || x > W + 60 || y < -60 || y > H + 60) continue;
      const k = f.scale || 1, splash = f.kind === 'splash', a = (1 - age) * 0.8;
      ctx.save(); ctx.translate(x, y);
      ctx.strokeStyle = splash ? `rgba(245,244,237,${a.toFixed(3)})` : `rgba(143,193,221,${a.toFixed(3)})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.ellipse(0, 0, (6 + age * 27) * k, (4 + age * 16) * k, 0, 0, TAU); ctx.stroke();
      ctx.lineWidth = 1.2; ctx.globalAlpha = 0.55;
      ctx.beginPath(); ctx.ellipse(0, 0, (3 + age * 17) * k, (2 + age * 10) * k, 0, 0, TAU); ctx.stroke();
      if (splash && !env.reduced()) {
        ctx.fillStyle = `rgba(245,244,237,${(a * 0.9).toFixed(3)})`;
        for (let j = 0; j < 5; j++) {
          const an = j * 1.256 + (f.x % 3), rr = (5 + age * 24) * k;
          ctx.beginPath(); ctx.arc(Math.cos(an) * rr, Math.sin(an) * rr * 0.72, Math.max(0.6, 2.1 * k * (1 - age)), 0, TAU); ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  function drawOffscreenWake(ctx, view) {
    const hs = view.hotspot, ppu = env.ppu, cam = env.cam, W = env.W, H = env.H;
    const wx = (hs.x - cam.x) * ppu + W / 2, wy = (hs.y - cam.y) * ppu + H / 2;
    if (wx > -10 && wx < W + 10 && wy > -10 && wy < H + 10) return;
    const cx = W / 2, cy = H / 2, ang = Math.atan2(wy - cy, wx - cx);
    const pad = Math.min(36, W / 2, H / 2);
    const m = Math.max(0, Math.min(Math.min(W, H) * 0.37, W / 2 - pad, H / 2 - pad));
    const x = clamp(cx + Math.cos(ang) * m, pad, W - pad), y = clamp(cy + Math.sin(ang) * m, pad, H - pad);
    const dist = Math.hypot(hs.x - view.player.x, hs.y - view.player.y);
    const diving = wakeDiving(view), col = diving ? '#C9C5B8' : C.gold;
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = 'rgba(10,16,15,0.86)'; ctx.strokeStyle = col; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(0, 0, 20, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = diving ? 'rgba(201,197,184,0.3)' : 'rgba(231,184,92,0.35)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(0, 0, 16.5, 0, TAU); ctx.stroke();
    ctx.save(); ctx.rotate(ang);
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.moveTo(28, 0); ctx.lineTo(18.5, -6.2); ctx.lineTo(20.6, 0); ctx.lineTo(18.5, 6.2); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.font = '600 10px "IBM Plex Mono", ui-monospace, monospace'; ctx.fillStyle = '#F5F4ED'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(wakeDistanceLabel(dist), 0, -1);
    ctx.restore();
  }

  return { drawFleet, drawCast, drawFight, drawFx, drawOffscreenWake };
}

/** Off-screen Wake pointer distance: metres below 1 km, one-decimal km above. */
export function wakeDistanceLabel(dist) {
  const m = Math.max(0, Number(dist) || 0);
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)}k`;
}
