// Onboarding hint selection — one event-driven step at a time, never blocking.
import { phaseLabel } from './hud.js';
import { announce, fmtClock, wakeDiving } from './dom.js';

export function hotspotDistance(view) {
  return Math.hypot(view.hotspot.x - view.player.x, view.hotspot.y - view.player.y);
}

function compass(dx, dy) {
  const ang = (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360;
  return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(ang / 45) % 8];
}

export function hintStepIndex(app) {
  const mask = app.orientation.mask || 0;
  for (let i = 0; i < 6; i++) if (!(mask & (1 << i))) return i;
  return -1;
}

/** Returns { step, title, text, open? } or null. */
export function computeHint(app) {
  if (app.orientation.skipped) return null;
  if (app.screen !== 'world') return null;
  if (app.sheet || app.dialog || app.client.fight) return null;
  const v = app.view;
  if (!v) return null;
  const step = hintStepIndex(app);
  if (step < 0) return null;
  const hush = v.phase === 'hush', diving = wakeDiving(v, app.data);
  const clock = fmtClock(v.secondsToTurn);
  const dist = hotspotDistance(v);
  const atoll = v.hotspot.atollName;
  const comp = compass(v.hotspot.x - v.player.x, v.hotspot.y - v.player.y);
  const nearWake = dist <= app.data.gameplay.world.hotspotRadius + 70;
  // Steps before the current one must be complete; bit order handles that.
  if (step === 0) {
    if (hush) return { step, title: 'The Hush', text: `The tide turns in ${clock}. Watch the dial.` };
    return { step, title: 'Cast', text: app.layout === 'desktop' ? 'Click the water or press Space to cast.' : 'Tap the water to cast.' };
  }
  if (step === 1) {
    if (v.cast && v.cast.biting) return { step, title: 'Catch', text: 'Bite! Tap Hook now, then hold to keep the fish in your line.' };
    if (v.cast) return { step, title: 'Catch', text: 'Wait for the bite. Tap Hook when the bobber goes under.' };
    return { step, title: 'Catch', text: app.layout === 'desktop' ? 'Cast again, then hold Space or the mouse to keep the bar on the fish.' : 'Cast again, then hold the reel button to keep the fish in your line.' };
  }
  if (step === 2) {
    if (nearWake) return { step, title: 'Read the tide', text: diving ? `The Hush — the tide turns in ${clock}.` : `You’re at the Wake. The tide turns in ${clock}.` };
    if (diving) return { step, title: 'Read the tide', text: `The Hush — the tide turns in ${clock}. The next Wake opens after the Turn.` };
    return { step, title: 'Read the tide', text: `The tide turns in ${clock}. A Titan is up at ${atoll}, ${Math.round(dist)} m ${comp}. Open Chart and Set course, or follow the gold wake.` };
  }
  if (step === 3) {
    if (diving) return { step, title: 'Titan', text: `The Hush — the tide turns in ${clock}. The Titan dives until the Turn.` };
    if (nearWake) return { step, title: 'Titan', text: 'Cast inside the Wake. Hook the Titan, hold to reel, then tap Tag at the end.' };
    return { step, title: 'Titan', text: `Sail to ${atoll}, ${Math.round(dist)} m ${comp}. Cast inside the gold ring to hook the Titan.` };
  }
  if (step === 4) {
    if (hush) return null;
    return { step, title: 'Tidebook', text: 'The Pool gives every Warden 20 chits. Pick where the tide turns next.', open: 'tidebook', openLabel: 'Tidebook' };
  }
  if (step === 5) {
    const p = v.player;
    let near = null;
    for (const a of app.data.atolls) {
      const d = Math.hypot(p.x - a.cx, p.y - a.cy);
      if (d <= app.data.gameplay.world.dockRadius) { near = a; break; }
    }
    if (near) return { step, title: 'Dock', text: p.holdCount > 0 ? `Dock at ${near.name} and sell your hold at the Quartermaster’s Table.` : `Dock at ${near.name} to refit your launch and gear.`, open: 'quartermaster', openLabel: 'Quartermaster’s Table' };
    if (p.holdCount > 0) return { step, title: 'Dock', text: 'Hold a catch? Sail to a station and dock within 140 m to sell it.' };
    return null;
  }
  return null;
}

/** Key for visible hint text (distance/clock changes refresh the card). */
export function hintKey(hint) {
  if (!hint) return '';
  return `${hint.step}|${hint.title}|${hint.text}|${hint.open || ''}`;
}

/** Stable identity for screen-reader announcement: ignore ticking numbers and compass drift. */
export function hintAnnounceKey(hint) {
  if (!hint) return '';
  return `${hint.step}|${hint.title}|${hint.open || ''}|${hint.text.replace(/\d+(?:\.\d+)?/g, '#').replace(/\b(?:N|NE|E|SE|S|SW|W|NW)\b/g, '·')}`;
}

/** Recompute the current hint; updates the card on any change but only announces meaningful variants. */
export function refreshHint(app) {
  if (app.screen !== 'world') return false;
  const h = computeHint(app);
  const k = hintKey(h);
  if (k === app.hintKey) { app.hint = h; return false; }
  app.hintKey = k; app.hint = h;
  if (h) {
    const ak = hintAnnounceKey(h);
    if (ak !== app.hintAnnounceKey) {
      app.hintAnnounceKey = ak;
      announce(`Tip ${h.step + 1} of 6: ${h.title}. ${h.text}`, false, true);
    }
  }
  return true;
}

export { phaseLabel };
