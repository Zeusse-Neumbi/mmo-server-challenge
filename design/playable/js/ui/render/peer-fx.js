// Zero-byte peer action FX: reads core S_STATE activity bits already decoded
// onto fleet entries (act 1..4) to draw subtle cast/fight hints on nearby boats.
import { TAU, C } from './palette.js';

function drawBobber(ctx, bx, by, r, gold) {
  ctx.fillStyle = 'rgba(4,18,22,0.45)';
  ctx.beginPath(); ctx.ellipse(bx, by + r * 0.35, r * 1.15, r * 0.7, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = gold ? C.gold : '#D8573F';
  ctx.beginPath(); ctx.arc(bx, by, r, 0, TAU); ctx.fill();
  ctx.fillStyle = gold ? '#FBE9BE' : C.foam;
  ctx.beginPath(); ctx.arc(bx, by, r, Math.PI, TAU); ctx.fill();
}

function line(ctx, x0, y0, x1, y1, bend) {
  ctx.beginPath(); ctx.moveTo(x0, y0);
  if (bend) ctx.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + bend, x1, y1);
  else ctx.lineTo(x1, y1);
  ctx.stroke();
}

export function drawPeerFx(ctx, b, x, y, ang, L, t) {
  const act = b.act | 0;
  if (act <= 0 || act > 4) return;
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const bx = L * 0.56;
  const stop = t === 0;
  if (act === 1) {
    const px = bx + L * 0.34, py = Math.sin(t * 1.7 + b.id) * L * 0.04;
    ctx.globalAlpha = 0.5; ctx.strokeStyle = C.foam; ctx.lineWidth = 1;
    line(ctx, bx, 0, px, py, L * 0.07);
    ctx.globalAlpha = 0.9; drawBobber(ctx, px, py, Math.max(1.5, L * 0.045), false);
  } else if (act === 2) {
    const px = bx + L * 0.33, py = L * 0.02;
    ctx.globalAlpha = 0.72; ctx.strokeStyle = C.goldHi; ctx.lineWidth = 1.1;
    line(ctx, bx, 0, px, py, L * 0.02);
    const ph = stop ? 0.35 : (t * 1.6) % 1;
    ctx.strokeStyle = C.gold; ctx.globalAlpha = (1 - ph) * 0.85; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(px, py, L * 0.09 + ph * L * 0.13, 0, TAU); ctx.stroke();
    ctx.globalAlpha = 0.95; drawBobber(ctx, px, py, Math.max(1.7, L * 0.05), true);
  } else if (act === 3) {
    const fx = bx + L * 0.32, fy = L * 0.1 + (stop ? 0 : Math.sin(t * 5.3) * L * 0.04);
    ctx.globalAlpha = 0.88; ctx.strokeStyle = C.foam; ctx.lineWidth = 1.25;
    line(ctx, bx, 0, fx, fy, 0);
    ctx.globalAlpha = 0.68; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(fx, fy, Math.max(4, L * 0.15), 0, TAU); ctx.stroke();
    ctx.globalAlpha = 0.4; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.arc(fx, fy, Math.max(6, L * 0.22), 0.3, 2.5); ctx.stroke();
  } else {
    const fx = bx + L * 0.36, fy = -L * 0.06;
    const pulse = stop ? 0.5 : 0.5 + 0.5 * Math.sin(t * 4.2 + b.id);
    ctx.globalAlpha = 0.75; ctx.strokeStyle = C.goldHi; ctx.lineWidth = 1.4;
    line(ctx, bx, 0, fx, fy, 0);
    ctx.globalAlpha = 0.32 + pulse * 0.32; ctx.strokeStyle = C.gold; ctx.lineWidth = 1.8 + pulse * 0.7;
    ctx.beginPath(); ctx.arc(0, 0, L * (0.7 + pulse * 0.08), 0, TAU); ctx.stroke();
    ctx.globalAlpha = 0.22; ctx.strokeStyle = C.goldHi; ctx.lineWidth = 1;
    ctx.setLineDash([L * 0.12, L * 0.1]); ctx.lineDashOffset = stop ? 0 : -t * L * 0.5;
    ctx.beginPath(); ctx.arc(0, 0, L * (0.88 + pulse * 0.06), 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}
