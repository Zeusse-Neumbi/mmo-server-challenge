// Mini chart canvases inside the HUD (phone chip + desktop card): cached
// survey background, atolls, Wake ring, course line, pin, viewport box, player.
import { TAU, C } from './palette.js';
import { wakeDiving } from '../dom.js';

const bgCache = new Map();

function buildBg(w, h, ox, oy, m, app) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d'), mn = Math.min(w, h);
  const grad = g.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#0A2630'); grad.addColorStop(0.55, '#0F3A44'); grad.addColorStop(1, '#071A22');
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
  const glow = g.createRadialGradient(ox + m * 0.45, oy + m * 0.4, 0, ox + m * 0.5, oy + m * 0.5, m * 0.78);
  glow.addColorStop(0, 'rgba(86,178,172,0.20)'); glow.addColorStop(1, 'rgba(40,110,130,0)');
  g.fillStyle = glow; g.fillRect(0, 0, w, h);
  // soft bathymetric sweeps
  g.strokeStyle = 'rgba(143,193,221,0.09)'; g.lineWidth = Math.max(1, mn * 0.004);
  for (let k = 1; k <= 3; k++) {
    g.beginPath(); g.ellipse(ox + m * 0.52, oy + m * 0.56, m * (0.2 + k * 0.14), m * (0.12 + k * 0.09), -0.5, 0, TAU); g.stroke();
  }
  // atoll shoal halos (static)
  const sc = m / 10000;
  for (const a of app.data.atolls) {
    const ax = ox + a.cx * sc, ay = oy + a.cy * sc;
    const hg = g.createRadialGradient(ax, ay, 0, ax, ay, mn * 0.075);
    hg.addColorStop(0, 'rgba(92,196,188,0.20)'); hg.addColorStop(1, 'rgba(92,196,188,0)');
    g.fillStyle = hg; g.beginPath(); g.arc(ax, ay, mn * 0.075, 0, TAU); g.fill();
  }
  // graticule
  g.strokeStyle = 'rgba(143,193,221,0.11)'; g.lineWidth = 1;
  g.beginPath();
  for (let i = 1; i < 4; i++) {
    g.moveTo(ox + m * i / 4, oy); g.lineTo(ox + m * i / 4, oy + m);
    g.moveTo(ox, oy + m * i / 4); g.lineTo(ox + m, oy + m * i / 4);
  }
  g.stroke();
  g.fillStyle = 'rgba(190,222,234,0.22)';
  for (let i = 1; i < 4; i++) for (let j = 1; j < 4; j++) {
    g.beginPath(); g.arc(ox + m * i / 4, oy + m * j / 4, Math.max(0.8, mn * 0.004), 0, TAU); g.fill();
  }
  // chart frame + corner brackets
  g.strokeStyle = 'rgba(245,244,237,0.14)'; g.lineWidth = 1;
  g.strokeRect(ox + 0.5, oy + 0.5, m - 1, m - 1);
  const c = mn * 0.065, bw = Math.max(1.6, mn * 0.008);
  g.strokeStyle = 'rgba(231,184,92,0.55)'; g.lineWidth = bw; g.lineCap = 'square';
  g.beginPath();
  g.moveTo(ox, oy + c); g.lineTo(ox, oy); g.lineTo(ox + c, oy);
  g.moveTo(ox + m - c, oy); g.lineTo(ox + m, oy); g.lineTo(ox + m, oy + c);
  g.moveTo(ox + m, oy + m - c); g.lineTo(ox + m, oy + m); g.lineTo(ox + m - c, oy + m);
  g.moveTo(ox + c, oy + m); g.lineTo(ox, oy + m); g.lineTo(ox, oy + m - c);
  g.stroke();
  // north mark
  const nx = ox + m - mn * 0.062, ny = oy + mn * 0.095;
  g.fillStyle = 'rgba(245,244,237,0.55)';
  g.beginPath(); g.moveTo(nx, ny - mn * 0.045); g.lineTo(nx - mn * 0.018, ny); g.lineTo(nx, ny - mn * 0.012); g.lineTo(nx + mn * 0.018, ny); g.closePath(); g.fill();
  g.font = `600 ${Math.round(mn * 0.04)}px "IBM Plex Mono", ui-monospace, monospace`;
  g.fillStyle = 'rgba(245,244,237,0.55)'; g.textAlign = 'center'; g.textBaseline = 'top';
  g.fillText('N', nx, ny + mn * 0.01);
  return cv;
}

export function createMiniLayer(env) {
  let last = 0;

  function draw(now, app, view) {
    if (!view || now - last < 140) return;
    last = now;
    const red = env.still ? env.still() : env.reduced(), t = red ? 0 : now / 1000;
    const p = view.player, hs = view.hotspot, diving = wakeDiving(view, app.data);
    const course = app.client && app.client.course, pin = app.client && app.client.pin;
    const els = document.querySelectorAll('#hud [data-minimap]');
    for (let e = 0; e < els.length; e++) {
      const el = els[e], g = el.getContext && el.getContext('2d');
      if (!g) continue;
      const w = el.width, h = el.height, mn = Math.min(w, h);
      const pad = mn * 0.105, m = mn - pad * 2, ox = (w - m) / 2, oy = (h - m) / 2, sc = m / 10000;
      const key = w + 'x' + h + ':' + app.data.atolls.length;
      let bg = bgCache.get(key);
      if (!bg) { bg = buildBg(w, h, ox, oy, m, app); bgCache.set(key, bg); }
      g.clearRect(0, 0, w, h);
      g.drawImage(bg, 0, 0);
      const mx = (wx) => ox + wx * sc, my = (wy) => oy + wy * sc;
      const lw = Math.max(1.5, mn * 0.008);

      // course line + pin under the markers
      if (course) {
        g.strokeStyle = 'rgba(168,214,238,0.92)'; g.lineWidth = lw; g.setLineDash([mn * 0.022, mn * 0.018]);
        g.lineDashOffset = red ? 0 : -(now * 0.02) % (mn * 0.04);
        g.beginPath(); g.moveTo(mx(p.x), my(p.y)); g.lineTo(mx(course.x), my(course.y)); g.stroke(); g.setLineDash([]);
        const cx = mx(course.x), cy = my(course.y), cr = Math.max(3.5, mn * 0.018);
        g.fillStyle = 'rgba(12,18,18,0.8)'; g.strokeStyle = C.gold; g.lineWidth = lw;
        g.beginPath(); g.arc(cx, cy, cr, 0, TAU); g.fill(); g.stroke();
        g.fillStyle = C.gold; g.beginPath(); g.arc(cx, cy, cr * 0.42, 0, TAU); g.fill();
      }
      if (pin) {
        const qx = mx(pin.x), qy = my(pin.y), pr = Math.max(3, mn * 0.016);
        g.fillStyle = C.gold; g.strokeStyle = C.night; g.lineWidth = lw;
        g.beginPath(); g.arc(qx, qy - pr * 1.5, pr, 0, TAU); g.fill(); g.stroke();
        g.fillStyle = C.gold; g.fillRect(qx - lw * 0.5, qy - pr * 0.6, lw, pr * 1.6);
      }

      // atolls
      const ar = Math.max(4.5, mn * 0.027);
      for (const a of app.data.atolls) {
        const ax = mx(a.cx), ay = my(a.cy), vis = !!p.stationsVisited[a.index];
        g.fillStyle = vis ? '#DBC593' : '#8E8062';
        g.strokeStyle = 'rgba(8,18,22,0.8)'; g.lineWidth = Math.max(1, lw * 0.6);
        g.beginPath(); g.arc(ax, ay, ar, 0, TAU); g.fill(); g.stroke();
        g.fillStyle = vis ? '#2C9196' : '#4F625E';
        g.beginPath(); g.arc(ax, ay, ar * 0.5, 0, TAU); g.fill();
        if (vis) {
          g.strokeStyle = 'rgba(231,184,92,0.85)'; g.lineWidth = lw * 0.8;
          g.beginPath(); g.arc(ax, ay, ar + mn * 0.012, 0, TAU); g.stroke();
        }
      }

      // Wake ring
      const wx = mx(hs.x), wy = my(hs.y), wr = Math.max(8, mn * 0.058);
      const wcol = diving ? '#9A968A' : C.gold;
      const wg = g.createRadialGradient(wx, wy, wr * 0.2, wx, wy, wr * 2.1);
      wg.addColorStop(0, diving ? 'rgba(201,197,184,0.14)' : 'rgba(231,184,92,0.26)'); wg.addColorStop(1, 'rgba(231,184,92,0)');
      if (!env.reduced()) { g.fillStyle = wg; g.beginPath(); g.arc(wx, wy, wr * 2.1, 0, TAU); g.fill(); }
      g.strokeStyle = wcol; g.lineWidth = Math.max(1.8, mn * 0.0105); g.setLineDash(diving ? [3, 3] : [mn * 0.028, mn * 0.02]);
      g.lineDashOffset = red ? 0 : -t * 6; g.lineCap = 'round';
      g.beginPath(); g.arc(wx, wy, wr, 0, TAU); g.stroke(); g.setLineDash([]);
      g.fillStyle = diving ? 'rgba(201,197,184,0.55)' : 'rgba(231,184,92,0.75)';
      g.beginPath(); g.arc(wx, wy, wr * 0.26, 0, TAU); g.fill();

      // viewport box
      const hw = env.W / 2 / env.ppu, hh = env.H / 2 / env.ppu;
      const vx0 = Math.max(ox, mx(p.x - hw)), vy0 = Math.max(oy, my(p.y - hh));
      const vx1 = Math.min(ox + m, mx(p.x + hw)), vy1 = Math.min(oy + m, my(p.y + hh));
      if (vx1 > vx0 && vy1 > vy0) {
        g.fillStyle = 'rgba(245,244,237,0.055)'; g.fillRect(vx0, vy0, vx1 - vx0, vy1 - vy0);
        g.strokeStyle = 'rgba(245,244,237,0.34)'; g.lineWidth = Math.max(1, lw * 0.7);
        g.strokeRect(vx0, vy0, vx1 - vx0, vy1 - vy0);
      }

      // player marker with heading
      const pxs = mx(p.x), pys = my(p.y), pr = Math.max(4, mn * 0.027);
      let ang = -Math.PI / 2;
      const pdx = p.dirX || 0, pdy = p.dirY || 0;
      if (p.moving && (pdx !== 0 || pdy !== 0)) { ang = Math.atan2(pdy, pdx); env.cam.lastDx = pdx; env.cam.lastDy = pdy; }
      else if (Number.isFinite(env.cam.lastDx) && Number.isFinite(env.cam.lastDy) && (env.cam.lastDx !== 0 || env.cam.lastDy !== 0)) ang = Math.atan2(env.cam.lastDy, env.cam.lastDx);
      const pulse = red ? 1.75 : 1.7 + 0.28 * Math.sin(t * 3.2);
      g.strokeStyle = 'rgba(143,193,221,0.45)'; g.lineWidth = Math.max(1.2, lw * 0.7);
      g.beginPath(); g.arc(pxs, pys, pr * pulse, 0, TAU); g.stroke();
      g.save(); g.translate(pxs, pys); g.rotate(ang);
      g.fillStyle = C.foam; g.strokeStyle = C.night; g.lineWidth = Math.max(1.2, lw * 0.75); g.lineJoin = 'round';
      g.beginPath(); g.moveTo(pr * 1.55, 0); g.lineTo(-pr * 0.7, -pr * 0.72); g.lineTo(-pr * 0.22, 0); g.lineTo(-pr * 0.7, pr * 0.72); g.closePath(); g.fill(); g.stroke();
      g.restore();
      g.fillStyle = C.gold; g.strokeStyle = C.night; g.lineWidth = Math.max(1, lw * 0.6);
      g.beginPath(); g.arc(pxs, pys, pr * 0.42, 0, TAU); g.fill(); g.stroke();
    }
  }

  return { draw };
}
