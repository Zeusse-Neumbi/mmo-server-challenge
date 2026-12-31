// The Wake: gold glow, ripple rings, bubbles, drifting glints, per-Titan
// silhouettes and accents (hat, cloud shadow, buoys, postbox, lure, ticks).
import { TAU, hash, glowSprite, drawGlow } from './palette.js';
import { PAL, drawTitan } from './titan-shapes.js';
import { fmtClock } from '../dom.js';

function drawBubbles(ctx, id, R, t, red, diving, tier) {
  const n = tier === 'low' ? 7 : 11;
  for (let k = 0; k < n; k++) {
    const h1 = hash(k * 17 + id * 31 + 3), h2 = hash(k * 23 + id * 11 + 7), h3 = hash(k * 5 + id * 3 + 1);
    let ph, x, y, size;
    if (id === 2) {
      ph = red ? 0.5 : (t * 0.24 + h1) % 1;
      const u = k / (n - 1);
      x = -R * 0.52 + u * R * 1.04 + (h2 - 0.5) * 10; y = R * 0.2 * Math.sin(u * 6.5 + 0.5) - ph * 24; size = 1.6 + h3 * 1.9;
    } else if (id === 1) {
      ph = red ? 0.5 : (t * 0.12 + h1) % 1;
      const a = k * 2.2 + ph * 2.6, rr = R * (0.16 + (k / n) * 0.52);
      x = Math.cos(a) * rr; y = Math.sin(a) * rr * 0.72 - ph * 8; size = 1.3 + h3 * 1.8;
    } else if (id === 3) {
      ph = red ? 0.5 : (t * 0.2 + h1) % 1;
      x = (k % 2 ? 1 : -1) * R * 0.42 + (h2 - 0.5) * 16; y = R * 0.34 - ph * R * 0.62 + (k % 3) * 9; size = 1.4 + h3 * 1.7;
    } else if (id === 4) {
      ph = red ? 0.5 : (t * 0.2 + h1) % 1;
      x = -R * 0.5 + (k / (n - 1)) * R * 1.0; y = R * 0.5 - ph * R * 0.75; size = 1.1 + (k / n) * 2.6;
    } else if (id === 5) {
      ph = red ? 0.5 : (t * 0.16 + h1) % 1;
      const g = k % 3;
      x = (g - 1) * 16 + (h2 - 0.5) * 4; y = R * 0.3 - ph * R * 0.5 - g * 5; size = 2.4 - g * 0.4;
    } else {
      const pp = red ? 0.5 : (t * 0.22 + Math.floor(k / 3) * 0.1 + h1 * 0.3) % 1;
      const a = h2 * TAU, rr = R * (0.2 + h3 * 0.3);
      x = Math.cos(a) * rr; y = Math.sin(a) * rr * 0.8 - pp * 26 + 8; size = 1.5 + h3 * 2.2; ph = pp;
    }
    const alpha = (diving ? 0.24 : 0.62) * (1 - ph * 0.82);
    if (alpha <= 0.02) continue;
    ctx.strokeStyle = `rgba(226,244,242,${alpha.toFixed(3)})`; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(x, y, size, 0, TAU); ctx.stroke();
    ctx.fillStyle = `rgba(226,244,242,${(alpha * 0.2).toFixed(3)})`; ctx.fill();
    ctx.fillStyle = `rgba(255,255,255,${(alpha * 0.85).toFixed(3)})`;
    ctx.beginPath(); ctx.arc(x - size * 0.32, y - size * 0.32, Math.max(0.5, size * 0.24), 0, TAU); ctx.fill();
  }
}

function drawCrabDressing(ctx, R, t, red, diving) {
  ctx.globalAlpha = diving ? 0.42 : 0.95;
  const bobA = (k) => (red ? 0 : Math.sin(t * 1.6 + k * 1.7) * 3);
  for (let k = 0; k < 4; k++) {
    const a = 0.6 + k * 1.57 + 0.2, rr = R * 1.07;
    const bx = Math.cos(a) * rr, by = Math.sin(a) * rr + bobA(k);
    ctx.fillStyle = 'rgba(6,22,26,0.5)'; ctx.beginPath(); ctx.ellipse(bx + 1.5, by + 2.5, 5.4, 4.2, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(214,238,238,0.38)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(bx, by + 2.4, 8, 4, 0, 0, TAU); ctx.stroke();
    ctx.fillStyle = k % 2 ? '#F07A62' : '#F0E7D2'; ctx.beginPath(); ctx.arc(bx, by, 4.4, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(12,22,24,0.82)'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.fillStyle = 'rgba(255,250,240,0.72)'; ctx.beginPath(); ctx.arc(bx - 1.3, by - 1.4, 1.2, 0, TAU); ctx.fill();
  }
  // red postbox on a spar at the ring's upper right
  ctx.save(); ctx.translate(R * 0.66, -R * 0.74 + bobA(9) * 0.4); ctx.rotate(0.12);
  ctx.strokeStyle = 'rgba(10,20,22,0.78)'; ctx.lineWidth = 3.4; ctx.beginPath(); ctx.moveTo(0, 11); ctx.lineTo(0, -2); ctx.stroke();
  ctx.strokeStyle = '#C9B58D'; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(0, 11); ctx.lineTo(0, -2); ctx.stroke();
  ctx.fillStyle = '#C7423A'; ctx.strokeStyle = 'rgba(10,20,22,0.85)'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.roundRect(-6.5, -15, 13, 15, 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#E0685D'; ctx.beginPath(); ctx.roundRect(-5.4, -14, 10.8, 4, 1.2); ctx.fill();
  ctx.fillStyle = '#1A1412'; ctx.fillRect(-4, -9, 8, 2.2);
  ctx.fillStyle = '#F5F4ED'; ctx.fillRect(2.6, -6.4, 2.4, 2.4);
  ctx.restore();
  ctx.globalAlpha = 1;
}

export function createWakeLayer(env) {
  const glows = PAL.map((p) => glowSprite(p.glow, 128));
  const cloudSpr = glowSprite('3,16,22', 96);
  const wCache = new Map();

  function tw(ctx, font, text) {
    const key = font + '|' + text;
    let w = wCache.get(key);
    if (w == null) { ctx.font = font; w = ctx.measureText(text).width; wCache.set(key, w); }
    return w;
  }

  function draw(ctx, view, now) {
    const hs = view.hotspot, ppu = env.ppu, W = env.W, H = env.H;
    const x = (hs.x - env.cam.x) * ppu + W / 2, y = (hs.y - env.cam.y) * ppu + H / 2;
    const R = hs.radius * ppu, fog = R + 150;
    if (x < -fog || x > W + fog || y < -fog || y > H + fog) return;
    const wakeCloseTick = view.wakeCloseTick ?? 1000;
    const diving = view.periodTick != null ? view.periodTick >= wakeCloseTick : view.phase === 'hush';
    const lastCasts = !diving && view.phase === 'hush';
    const red = env.still ? env.still() : env.reduced(), tier = env.tier();
    const t = red ? 0 : now / 1000;
    const id = ((view.titan.id % 6) + 6) % 6, pal = PAL[id];

    ctx.save(); ctx.translate(x, y);

    // soft wake glow
    if (!diving && !env.reduced()) drawGlow(ctx, glows[id], 0, 0, R * 1.85, 0.7);

    // expanding ripple rings
    if (!diving) {
      if (!red) {
        for (let i = 0; i < 3; i++) {
          const ph = (t * 0.22 + i / 3) % 1;
          ctx.globalAlpha = (1 - ph) * 0.32;
          ctx.strokeStyle = `rgba(${pal.glow},1)`; ctx.lineWidth = 2 - ph;
          ctx.beginPath(); ctx.arc(0, 0, R * (0.74 + ph * 0.36), 0, TAU); ctx.stroke();
        }
      } else {
        ctx.globalAlpha = 0.24; ctx.strokeStyle = `rgba(${pal.glow},1)`; ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.arc(0, 0, R * 0.84, 0, TAU); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, R * 0.94, 0, TAU); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // Perigee's little cloud shadow drifting across the Wake
    if (id === 1) {
      const cx = (red ? -R * 0.08 : Math.sin(t * 0.24) * R * 0.26 - R * 0.04);
      const cy = -R * 0.3 + (red ? 0 : Math.cos(t * 0.31) * R * 0.1);
      drawGlow(ctx, cloudSpr, cx, cy, R * 0.46, diving ? 0.1 : 0.24);
    }

    // Titan shadow under the surface
    const bob = (red ? 0 : Math.sin(t * 0.7 + id) * 3 * ppu) + 4 * ppu;
    const sway = red ? 0 : Math.sin(t * 0.42 + id * 1.7) * 0.045;
    const ts = ppu * 1.22;
    ctx.save(); ctx.translate(0, bob); ctx.rotate(sway); ctx.scale(ts, ts);
    drawTitan(ctx, id, {
      fill: diving ? 'rgba(4,22,28,0.4)' : 'rgba(4,22,28,0.72)',
      edge: diving ? 'rgba(201,197,184,0.2)' : `rgba(${pal.glow},0.55)`,
      detail: diving ? 'rgba(201,197,184,0.18)' : 'rgba(172,216,226,0.38)',
      hat: diving ? 'rgba(201,197,184,0.24)' : 'rgba(231,184,92,0.8)',
      lureCol: diving ? 'rgba(201,197,184,0.4)' : '#F7D58A',
      lure: diving ? 0 : 0.9,
    });
    if (!diving) {
      // water-refraction arcs sliding over the body
      const sh = red ? 0 : Math.sin(t * 0.9 + id) * 5;
      ctx.strokeStyle = 'rgba(176,228,236,0.15)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-36 + sh, -20); ctx.quadraticCurveTo(0, -30, 40 + sh, -17); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-30 - sh, 20); ctx.quadraticCurveTo(6, 30, 44 - sh, 19); ctx.stroke();
    }
    ctx.restore();

    // ring halo + base ring
    if (!diving) {
      ctx.strokeStyle = `rgba(${pal.glow},0.14)`; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.stroke();
    }
    ctx.strokeStyle = diving ? 'rgba(201,197,184,0.2)' : `rgba(${pal.glow},0.34)`; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(0, 0, R * 0.995, 0, TAU); ctx.stroke();
    ctx.strokeStyle = diving ? 'rgba(201,197,184,0.55)' : pal.ring; ctx.lineWidth = 2.4;
    ctx.setLineDash(diving ? [3, 7] : [13, 7]); ctx.lineDashOffset = red || diving ? 0 : -t * 10;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    ctx.strokeStyle = diving ? 'rgba(201,197,184,0.22)' : `rgba(${pal.glow},0.32)`; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.arc(0, 0, R * 0.72, 0, TAU); ctx.stroke();

    // outer cast ring (wakeCastRadius) while the Wake still accepts Titan casts
    if (!diving) {
      const Rcast = ((hs.wakeCastRadius ?? hs.radius) / hs.radius) * R;
      ctx.strokeStyle = 'rgba(231,184,92,0.34)'; ctx.lineWidth = 1.1;
      ctx.setLineDash([4, 8]); ctx.lineDashOffset = red ? 0 : -t * 6;
      ctx.beginPath(); ctx.arc(0, 0, Rcast, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    }

    // per-Titan ring accents
    if (id === 5) {
      ctx.strokeStyle = diving ? 'rgba(201,197,184,0.22)' : 'rgba(156,166,232,0.55)'; ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let k = 0; k < 48; k++) {
        const a = k / 48 * TAU, r0 = R * (k % 4 === 0 ? 0.815 : 0.85);
        ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); ctx.lineTo(Math.cos(a) * R * 0.89, Math.sin(a) * R * 0.89);
      }
      ctx.stroke();
    } else if (id === 2) {
      ctx.fillStyle = diving ? 'rgba(201,197,184,0.24)' : 'rgba(240,176,124,0.65)';
      for (let k = 0; k < 20; k++) {
        const a = k / 20 * TAU + (red ? 0 : t * 0.06);
        ctx.beginPath(); ctx.arc(Math.cos(a) * R * 0.86, Math.sin(a) * R * 0.86, 1.8, 0, TAU); ctx.fill();
      }
    } else if (id === 1) {
      ctx.strokeStyle = diving ? 'rgba(201,197,184,0.18)' : 'rgba(214,232,228,0.42)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(0, 0, R * 1.035, 0, TAU); ctx.stroke();
    }

    // drifting gold glints
    if (!diving && !env.reduced()) {
      ctx.fillStyle = pal.hi;
      for (let k = 0; k < 9; k++) {
        const a = k * 2.399 + (red ? 0 : t * 0.12), rr = R * (0.78 + hash(k * 7 + 2) * 0.2);
        const twk = 0.5 + 0.5 * Math.sin((red ? 0.7 : t * 1.3 + k * 1.7));
        ctx.globalAlpha = 0.25 + 0.5 * twk;
        ctx.beginPath(); ctx.arc(Math.cos(a) * rr, Math.sin(a) * rr, 1.3 + (k % 2) * 0.8, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    drawBubbles(ctx, id, R, t, red, diving, tier);
    if (id === 3) drawCrabDressing(ctx, R, t, red, diving);

    // label (hidden during a live fight — the HUD ribbon names the Titan)
    if (!view.fight) {
      const title = diving ? 'THE HUSH · TITAN DIVING' : lastCasts ? 'THE WAKE · LAST CASTS' : `THE WAKE · ${hs.atollName.toUpperCase()}`;
      const tagged = !!(view.player && view.player.taggedThisPeriod);
      const sub = diving ? `Tide turns in ${fmtClock(view.secondsToTurn)}` : `${view.titan.name} · ${view.wakeCrowd} Wardens${tagged ? ' · TAGGED' : ''}`;
      const tf = '600 11px "IBM Plex Mono", ui-monospace, monospace';
      const sf = '500 11px "Public Sans", system-ui, sans-serif';
      const subTxt = sub.slice(0, 46);
      const twd = Math.min(280, Math.max(140, Math.max(tw(ctx, tf, title), tw(ctx, sf, subTxt)) + 26));
      const nearTop = (y - R - 45) < 190;
      const boxY = nearTop ? R + 12 : -R - 45;
      ctx.fillStyle = 'rgba(12,16,15,0.86)'; ctx.beginPath(); ctx.roundRect(-twd / 2, boxY, twd, 34, 5); ctx.fill();
      ctx.strokeStyle = diving ? '#9A968A' : pal.ring; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect(-twd / 2 + 0.5, boxY + 0.5, twd - 1, 33, 5); ctx.stroke();
      if (!diving) {
        ctx.strokeStyle = `rgba(${pal.glow},0.35)`; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(-twd / 2 + 8, boxY + 2); ctx.lineTo(twd / 2 - 8, boxY + 2); ctx.stroke();
      }
      ctx.font = tf; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = diving ? '#C9C5B8' : pal.ring; ctx.fillText(title, 0, boxY + 11);
      ctx.font = sf; ctx.fillStyle = '#F5F4ED'; ctx.fillText(subTxt, 0, boxY + 25);
    }
    ctx.restore();
  }

  return { draw };
}
