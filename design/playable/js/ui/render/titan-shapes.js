// Six top-down Titan silhouettes drawn in local units (forward = +x, body span
// roughly ±75 x ±60). Shared by the Wake watermark and the fight splash layer.
import { TAU, glowSprite } from './palette.js';

export const PAL = [
  { ring: '#E7B85C', hi: '#F7D58A', glow: '231,184,92', label: 'amber' },   // 0 Commodore · grouper
  { ring: '#E6D6AA', hi: '#F6EDCE', glow: '212,228,222' },                  // 1 Perigee · manta
  { ring: '#E0955C', hi: '#F3BD8A', glow: '224,149,92' },                   // 2 Comma · ribbon eel
  { ring: '#E7B85C', hi: '#F7D58A', glow: '231,184,92' },                   // 3 Harbourmaster · hermit crab
  { ring: '#F0B45A', hi: '#FAD28B', glow: '240,180,90' },                   // 4 Lampwick · angler
  { ring: '#D9C27C', hi: '#F0DDA6', glow: '178,170,224' },                  // 5 Ledger · coelacanth
];

export const LURE = [69, -42];

// Ribbon-eel spine (precomputed once).
const EEL = (() => {
  const pts = [];
  for (let i = 0; i <= 36; i++) {
    const x = -68 + (i / 36) * 122;
    pts.push([x, 27 * Math.sin(x * 0.062 + 0.55)]);
  }
  return pts;
})();

let lampSprite = null;

function eelStroke(ctx, width, color, a, b) {
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(EEL[a][0], EEL[a][1]);
  for (let i = a + 1; i <= b; i++) ctx.lineTo(EEL[i][0], EEL[i][1]);
  ctx.stroke();
}

/** Draw a Titan silhouette. opts: { fill, edge, detail, hat, lureCol, lure, tier } */
export function drawTitan(ctx, id, o) {
  const idm = ((id % 6) + 6) % 6;
  ctx.save();
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.fillStyle = o.fill; ctx.strokeStyle = o.edge; ctx.lineWidth = 2.2;

  if (idm === 0) {
    // The Commodore — broad grouper, heavy tail, pectoral fans, top-hat barnacle
    ctx.beginPath(); ctx.moveTo(-38, 0);
    ctx.bezierCurveTo(-48, -10, -58, -22, -72, -24); ctx.bezierCurveTo(-77, -12, -73, -4, -66, 0);
    ctx.bezierCurveTo(-73, 4, -77, 12, -72, 24); ctx.bezierCurveTo(-58, 22, -48, 10, -38, 0);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-44, 0);
    ctx.bezierCurveTo(-46, -21, -28, -34, 0, -35); ctx.bezierCurveTo(24, -36, 44, -25, 55, -11);
    ctx.bezierCurveTo(60, -5, 60, 5, 55, 11); ctx.bezierCurveTo(44, 25, 24, 36, 0, 35);
    ctx.bezierCurveTo(-28, 34, -46, 21, -44, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(6, 27 * s);
      ctx.bezierCurveTo(14, 41 * s, 28, 48 * s, 43, 45 * s);
      ctx.bezierCurveTo(37, 35 * s, 27, 28 * s, 16, 23 * s); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = o.detail;
    ctx.beginPath(); ctx.arc(37, -12, 2.5, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(37, 12, 2.5, 0, TAU); ctx.fill();
    ctx.strokeStyle = o.detail; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(58, -7); ctx.quadraticCurveTo(49, -3, 48, 0); ctx.quadraticCurveTo(49, 3, 58, 7); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(22, -19); ctx.quadraticCurveTo(14, 0, 22, 19); ctx.stroke();
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-8, -25); ctx.quadraticCurveTo(-14, -16, -10, -8);
    ctx.moveTo(-18, 8); ctx.quadraticCurveTo(-24, 16, -18, 24);
    ctx.moveTo(-2, 12); ctx.quadraticCurveTo(-8, 20, -4, 27);
    ctx.stroke();
    // hat-barnacle on the crown
    ctx.fillStyle = o.hat; ctx.beginPath(); ctx.arc(31, 0, 9.6, 0, TAU); ctx.fill();
    ctx.strokeStyle = o.fill; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.arc(31, 0, 6.3, 0, TAU); ctx.stroke();
    ctx.fillStyle = o.fill; ctx.beginPath(); ctx.arc(31, 0, 3.3, 0, TAU); ctx.fill();
  } else if (idm === 1) {
    // Old Perigee — manta with trailing wings, cephalic lobes and whip tail
    ctx.beginPath(); ctx.moveTo(46, 0);
    ctx.bezierCurveTo(36, -8, 20, -26, 2, -42); ctx.bezierCurveTo(-14, -56, -36, -64, -57, -64);
    ctx.bezierCurveTo(-53, -46, -49, -28, -42, -14); ctx.bezierCurveTo(-48, -8, -48, 8, -42, 14);
    ctx.bezierCurveTo(-49, 28, -53, 46, -57, 64); ctx.bezierCurveTo(-36, 64, -14, 56, 2, 42);
    ctx.bezierCurveTo(20, 26, 36, 8, 46, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-42, 0); ctx.bezierCurveTo(-56, -2, -72, 8, -90, 24);
    ctx.bezierCurveTo(-74, 15, -58, 8, -42, 6); ctx.closePath(); ctx.fill();
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(45, 7 * s); ctx.quadraticCurveTo(55, 14 * s, 64, 6 * s);
      ctx.quadraticCurveTo(56, 3 * s, 44, 2 * s); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.strokeStyle = o.detail; ctx.lineWidth = 2;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(8, 20 * s); ctx.quadraticCurveTo(-16, 40 * s, -44, 55 * s);
      ctx.moveTo(-6, 18 * s); ctx.quadraticCurveTo(-24, 32 * s, -40, 41 * s);
      ctx.stroke();
    }
    ctx.fillStyle = o.detail;
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(31, 13 * s, 2.3, 0, TAU); ctx.fill(); }
    ctx.lineWidth = 1.8;
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
      ctx.beginPath(); ctx.moveTo(14 - k * 4, (9 + k * 1.6) * s); ctx.lineTo(11 - k * 4, (14 + k * 1.6) * s); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(30, 0); ctx.lineTo(-36, 0); ctx.stroke();
  } else if (idm === 2) {
    // The Comma — ribbon eel, tapering tail, curled tail tip, head with ribbon stripe
    const segs = [[0, 5, 5], [4, 13, 9.5], [12, 36, 14]];
    for (const s of segs) { eelStroke(ctx, s[2] + 3.4, o.edge, s[0], s[1]); eelStroke(ctx, s[2], o.fill, s[0], s[1]); }
    // tail hook curling like a comma
    ctx.strokeStyle = o.edge; ctx.lineWidth = 8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-66, 14); ctx.quadraticCurveTo(-78, 24, -72, 34); ctx.stroke();
    ctx.strokeStyle = o.fill; ctx.lineWidth = 4.4;
    ctx.beginPath(); ctx.moveTo(-66, 14); ctx.quadraticCurveTo(-78, 24, -72, 34); ctx.stroke();
    // head
    const hx = EEL[36][0], hy = EEL[36][1];
    ctx.fillStyle = o.fill; ctx.strokeStyle = o.edge; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.ellipse(hx, hy, 11, 9.4, -0.28, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = o.detail; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    eelStroke(ctx, 2.8, o.detail, 10, 34);
    ctx.fillStyle = o.detail;
    ctx.beginPath(); ctx.arc(hx + 3, hy - 6, 2.2, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(hx + 3, hy + 6, 2.2, 0, TAU); ctx.fill();
    ctx.strokeStyle = o.detail; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(hx + 10, hy - 2); ctx.lineTo(hx + 7, hy); ctx.lineTo(hx + 10, hy + 2); ctx.stroke();
  } else if (idm === 3) {
    // The Harbourmaster — ridged spiral shell, jointed legs, pincers, eye stalks
    const legs = [[[-14, -22], [-30, -38], [-24, -50]], [[0, -27], [-8, -45], [4, -54]], [[14, -24], [12, -42], [28, -48]]];
    for (const s of [1, -1]) for (const pts of legs) {
      const trace = () => {
        ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1] * s);
        ctx.lineTo(pts[1][0], pts[1][1] * s); ctx.lineTo(pts[2][0], pts[2][1] * s); ctx.stroke();
      };
      ctx.strokeStyle = o.edge; ctx.lineWidth = 8; trace();
      ctx.strokeStyle = o.fill; ctx.lineWidth = 4.4; trace();
    }
    for (const s of [1, -1]) {
      const arm = () => { ctx.beginPath(); ctx.moveTo(16, 12 * s); ctx.quadraticCurveTo(28, 18 * s, 38, 25 * s); ctx.stroke(); };
      ctx.strokeStyle = o.edge; ctx.lineWidth = 10.5; arm();
      ctx.strokeStyle = o.fill; ctx.lineWidth = 6.2; arm();
      ctx.fillStyle = o.fill; ctx.strokeStyle = o.edge; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(36, 20 * s); ctx.quadraticCurveTo(50, 20 * s, 61, 30 * s);
      ctx.quadraticCurveTo(50, 34 * s, 40, 31 * s); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(36, 28 * s); ctx.quadraticCurveTo(48, 36 * s, 53, 45 * s);
      ctx.quadraticCurveTo(42, 40 * s, 35, 32 * s); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = o.fill; ctx.strokeStyle = o.edge; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(-10, 0, 30, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = o.detail; ctx.lineWidth = 2.2;
    for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(-10 - k * 2.6, k * 1.4, 22 - k * 7, 0.5, 4.6); ctx.stroke(); }
    ctx.lineWidth = 1.8;
    for (let k = 0; k < 9; k++) {
      const a = k / 9 * TAU;
      ctx.beginPath(); ctx.moveTo(-10 + Math.cos(a) * 15, Math.sin(a) * 15); ctx.lineTo(-10 + Math.cos(a) * 27, Math.sin(a) * 27); ctx.stroke();
    }
    ctx.strokeStyle = o.fill; ctx.lineWidth = 4;
    for (const s of [1, -1]) { ctx.beginPath(); ctx.moveTo(18, 8 * s); ctx.lineTo(34, 11 * s); ctx.stroke(); }
    ctx.fillStyle = o.detail;
    for (const s of [1, -1]) { ctx.beginPath(); ctx.arc(36, 11 * s, 2.9, 0, TAU); ctx.fill(); }
  } else if (idm === 4) {
    // The Lampwick — heavy angler with jaw teeth and a glowing lure
    ctx.beginPath(); ctx.moveTo(-38, 0);
    ctx.bezierCurveTo(-48, -10, -58, -21, -72, -23); ctx.bezierCurveTo(-77, -12, -73, -3, -67, 0);
    ctx.bezierCurveTo(-73, 3, -77, 12, -72, 23); ctx.bezierCurveTo(-58, 21, -48, 10, -38, 0);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-44, 0);
    ctx.bezierCurveTo(-46, -22, -24, -36, 2, -36); ctx.bezierCurveTo(26, -36, 45, -26, 55, -12);
    ctx.bezierCurveTo(60, -4, 60, 4, 55, 12); ctx.bezierCurveTo(45, 26, 26, 36, 2, 36);
    ctx.bezierCurveTo(-24, 36, -46, 22, -44, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    for (const s of [1, -1]) {
      ctx.beginPath(); ctx.moveTo(4, 26 * s); ctx.bezierCurveTo(12, 40 * s, 26, 47 * s, 40, 44 * s);
      ctx.bezierCurveTo(34, 34 * s, 24, 27 * s, 14, 22 * s); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.strokeStyle = o.detail; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(56, -13); ctx.quadraticCurveTo(40, -7, 38, 0); ctx.quadraticCurveTo(40, 7, 56, 13); ctx.stroke();
    ctx.fillStyle = o.detail;
    for (let k = 0; k < 3; k++) {
      const y = -7 + k * 7;
      ctx.beginPath(); ctx.moveTo(54, y - 1.6); ctx.lineTo(47, y); ctx.lineTo(54, y + 1.6); ctx.closePath(); ctx.fill();
    }
    ctx.beginPath(); ctx.arc(36, -13, 2.7, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(36, 13, 2.7, 0, TAU); ctx.fill();
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(18, -20); ctx.quadraticCurveTo(10, 0, 18, 20); ctx.stroke();
    // illicium stalk
    ctx.lineWidth = 4.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(28, -17); ctx.quadraticCurveTo(26, -44, 48, -48); ctx.quadraticCurveTo(60, -49, 67, -43); ctx.stroke();
    ctx.fillStyle = o.lureCol; ctx.beginPath(); ctx.arc(LURE[0], LURE[1], 7, 0, TAU); ctx.fill();
    ctx.strokeStyle = o.edge; ctx.lineWidth = 1.6; ctx.stroke();
    if (o.lure > 0) {
      if (!lampSprite) lampSprite = glowSprite('240,180,90', 64);
      const prev = ctx.globalAlpha;
      ctx.globalAlpha = prev * o.lure;
      ctx.drawImage(lampSprite, LURE[0] - 34, LURE[1] - 34, 68, 68);
      ctx.globalAlpha = prev;
    }
  } else {
    // The Ledger — coelacanth with three-lobed tail, lobed fins and scale rows
    ctx.beginPath(); ctx.moveTo(-40, 0);
    ctx.bezierCurveTo(-50, -8, -58, -22, -74, -27); ctx.bezierCurveTo(-68, -15, -64, -5, -62, 0);
    ctx.bezierCurveTo(-64, 5, -68, 15, -74, 27); ctx.bezierCurveTo(-58, 22, -50, 8, -40, 0);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-42, -3); ctx.lineTo(-62, -4); ctx.lineTo(-58, 0); ctx.lineTo(-62, 4); ctx.lineTo(-42, 3); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-42, 0);
    ctx.bezierCurveTo(-42, -20, -22, -30, 2, -30); ctx.bezierCurveTo(26, -30, 46, -20, 54, -7);
    ctx.bezierCurveTo(58, -1, 58, 3, 54, 9); ctx.bezierCurveTo(45, 24, 24, 32, 2, 32);
    ctx.bezierCurveTo(-22, 32, -42, 20, -42, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    for (const s of [1, -1]) {
      ctx.beginPath(); ctx.moveTo(12, 26 * s); ctx.bezierCurveTo(18, 40 * s, 10, 50 * s, 0, 48 * s);
      ctx.bezierCurveTo(-2, 40 * s, 2, 32 * s, 4, 26 * s); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-18, 28 * s); ctx.bezierCurveTo(-14, 40 * s, -22, 46 * s, -30, 42 * s);
      ctx.bezierCurveTo(-30, 36 * s, -26, 30 * s, -24, 28 * s); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.strokeStyle = o.detail; ctx.lineWidth = 2;
    for (let k = 0; k < 6; k++) {
      const x = -28 + k * 12;
      ctx.beginPath(); ctx.moveTo(x, -21); ctx.quadraticCurveTo(x + 8, 0, x, 21); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(-36, 0); ctx.lineTo(40, 0); ctx.stroke();
    ctx.fillStyle = o.detail;
    ctx.beginPath(); ctx.arc(36, -12, 2.5, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(36, 12, 2.5, 0, TAU); ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(44, -7); ctx.quadraticCurveTo(38, -1, 44, 4); ctx.stroke();
  }
  ctx.restore();
}
