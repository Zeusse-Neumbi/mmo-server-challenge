// Travel ETA pill and shared chart distance helpers.
import { icon } from './icons.js';
import { esc, wakeDiving } from './dom.js';

/** Nearest atoll to a point: { atoll, dist, index }. */
export function nearestStation(view, atolls) {
  let best = { atoll: atolls[0], dist: Infinity, index: 0 };
  for (let i = 0; i < atolls.length; i++) {
    const a = atolls[i];
    const d = Math.hypot(view.player.x - a.cx, view.player.y - a.cy);
    if (d < best.dist) best = { atoll: a, dist: d, index: i };
  }
  return best;
}
export const compass8 = (dx, dy) => {
  // screen-world y grows south; 0° = north
  const ang = (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360;
  return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(ang / 45) % 8];
};
export function distanceText(m) {
  if (m >= 1000) return (m / 1000).toFixed(1) + 'k';
  return Math.round(m) + ' m';
}

export function travelPillInfo(app) {
  const v = app.view, p = v.player, world = app.data.gameplay.world;
  const speed = world.speed ?? 100;
  const hz = world.tickHz ?? 20;
  const castRange = world.castRange ?? 160;
  const wakeCastRadius = v.hotspot?.wakeCastRadius ?? world.wakeCastRadius ?? v.hotspot?.radius ?? 200;
  const wakeCloseTick = v.wakeCloseTick ?? world.wakeCloseTick ?? app.data.gameplay.tidebook.lockTick;
  const etaFor = (dist, stop) => Math.ceil(Math.max(0, dist - stop) / speed);
  const c = app.client && app.client.course;
  if (c) {
    const eta = etaFor(Math.hypot(c.x - p.x, c.y - p.y), c.stop || 0);
    return { show: true, cls: 'is-active', icon: 'arrow-ne', act: 'cancel-course', text: `Sailing · ${c.label} · ${eta}s`, label: `Sailing to ${c.label}, about ${eta} seconds. Tap to stop.` };
  }
  const near = nearestStation(v, app.data.atolls);
  const diving = wakeDiving(v, app.data);
  if (p.holdCount >= p.holdCap || (diving && p.holdCount > 0)) {
    const eta = etaFor(near.dist, 70);
    return { show: true, cls: 'is-dock', icon: 'dock', act: 'sail-dock', text: `Nearest Dock · ${near.atoll.name} · ${eta}s`, label: `Sail to ${near.atoll.name} to sell hold, about ${eta} seconds.` };
  }
  const stopWake = wakeCastRadius + castRange - 20;
  const distWake = Math.hypot(v.hotspot.x - p.x, v.hotspot.y - p.y);
  if (!diving && !p.taggedThisPeriod && distWake > stopWake) {
    const eta = etaFor(distWake, stopWake);
    const wakeLeft = Math.max(0, Math.ceil((wakeCloseTick - (v.periodTick ?? 0)) / hz));
    if (eta <= wakeLeft - 5) {
      return { show: true, cls: 'is-wake', icon: 'arrow-ne', act: 'sail-wake', text: `Sail to Wake · ${eta}s`, label: `Sail to the Wake at ${v.hotspot.atollName}, about ${eta} seconds.` };
    }
    const top = (v.tidebook?.candidates || []).slice().sort((a, b) => (b.p ?? 0) - (a.p ?? 0))[0];
    if (top) {
      const atollName = top.atollName || app.data.atolls[top.atoll]?.name || near.atoll.name;
      const atollIndex = top.atoll ?? near.index;
      return { show: true, cls: 'is-far', icon: 'compass', act: 'sail-likely', dest: atollIndex, text: `Too far (${eta}s) · Next: ${atollName}`, label: `Wake is about ${eta} seconds away with ${wakeLeft} seconds left. Sail toward ${atollName}.` };
    }
    if (near.dist > 70) {
      const dockEta = etaFor(near.dist, 70);
      return { show: true, cls: 'is-dock', icon: 'dock', act: 'sail-dock', text: `Nearest Dock · ${near.atoll.name} · ${dockEta}s`, label: `Sail to ${near.atoll.name} to sell hold, about ${dockEta} seconds.` };
    }
  }
  return { show: false };
}

export function updateTravelUi(app) {
  const raw = app.hudEls ? app.hudEls.travel : null;
  const btn = Array.isArray(raw) ? raw[0] : raw;
  if (!btn) return;
  const fight = app.client?.getFightView ? app.client.getFightView() : null;
  const info = fight ? { show: false } : travelPillInfo(app);
  const overlay = app.hudEls.overlays;
  const covered = !!(overlay && overlay.querySelector && overlay.querySelector('.orient-card, .turn-banner'));
  const show = !fight && info.show && !covered;
  btn.hidden = !show;
  if (!show) return;
  btn.className = `travel-pill ${info.cls || ''}`;
  btn.dataset.act = info.act || '';
  const html = `${icon(info.icon, 'ic ic--sm')}<span>${esc(info.text)}</span>`;
  if (btn.__html !== html) { btn.innerHTML = html; btn.__html = html; }
  btn.setAttribute('aria-label', info.label || info.text);
}
