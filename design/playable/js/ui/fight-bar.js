// Vertical brass-and-glass catch column for the 60 Hz fight overlay.
// Pure model + HTML builders keep it testable in Node; updateFightBar patches
// the mounted DOM in place from app.pulse (no re-render, no layout thrash).
import { icon } from './icons.js';
import { clamp } from './util.js';

export const PHASE_TICKS = [55, 80];

const round2 = (n) => Math.round(n * 100) / 100;

export function fightBarHtml(variant = 'phone') {
  const v = variant === 'desktop' ? 'desktop' : 'phone';
  return `<div class="fight-bar fight-bar--${v}" data-hud="fight-bar" role="img" aria-label="Catch bar" hidden>
    <div class="fb-frame" aria-hidden="true">
      <div class="fb-track">
        <span class="fb-window" data-fb="window"></span>
        <span class="fb-notch"></span>
        <span class="fb-fish" data-fb="fish">${icon('fish')}</span>
        <span class="fb-pause" data-fb="pause" hidden>…</span>
        <span class="fb-leap" data-fb="leap" hidden>LEAP!</span>
      </div>
      <div class="fb-rail">
        <span class="fb-progress" data-fb="progress"></span>
        <span class="fb-tick fb-tick--55" data-fb="tick-55" data-pct="55" style="bottom:55%"><i></i><b>55</b></span>
        <span class="fb-tick fb-tick--80" data-fb="tick-80" data-pct="80" style="bottom:80%"><i></i><b>80</b></span>
      </div>
    </div>
    <span class="fb-state" data-fb="state">Ready</span>
  </div>`;
}

/** Derive every visual state from getFightView() at one instant. */
export function fightBarModel(fv) {
  if (!fv) return null;
  const bar = clamp(Number(fv.bar) || 0, 0, 1);
  const h = clamp(Number(fv.h) || 0, 0, 1);
  const fish = clamp(Number(fv.fish) || 0, 0, 1);
  const progress = clamp(Number(fv.progress) || 0, 0, 1);
  const vel = Number(fv.vel) || 0;
  const inside = !!fv.inside;
  const slack = inside && !!fv.toggleReel && !fv.pressed;
  const state = !inside ? 'Snapping!' : slack ? 'Slack' : 'Taut';
  const paused = !!fv.paused;
  const leap = !!fv.leapTelegraph;
  const phaseCount = Math.max(1, Number(fv.phaseCount) || 1);
  const pct = progress * 100;
  const ticks = PHASE_TICKS.map((tickPct, i) => ({
    pct: tickPct,
    visible: phaseCount > i + 1,
    passed: pct >= tickPct,
  }));
  return {
    windowTopPct: round2((1 - clamp(bar + h, 0, 1)) * 100),
    windowHPct: round2(h * 100),
    fishTopPct: round2((1 - fish) * 100),
    progressPct: round2(pct),
    lean: round2(clamp(vel * 14, -1, 1)),
    inside,
    snapping: !inside,
    slack,
    state,
    paused,
    leap,
    phaseCount,
    isTitan: !!fv.isTitan,
    ticks,
    ariaLabel: `Catch bar. ${state}.${paused ? ' Paused.' : ''}${leap ? ' Leap incoming.' : ''}`,
  };
}

function bind(root) {
  if (root.__fbEls) return root.__fbEls;
  const q = (name) => root.querySelector(`[data-fb="${name}"]`);
  root.__fbEls = {
    window: q('window'), fish: q('fish'), progress: q('progress'),
    tick55: q('tick-55'), tick80: q('tick-80'),
    pause: q('pause'), leap: q('leap'), state: q('state'),
  };
  return root.__fbEls;
}

function setHidden(node, hidden) { if (node) node.hidden = !!hidden; }
function setText(node, text) { if (node && node.textContent !== text) node.textContent = text; }

function applyTick(node, tick) {
  if (!node) return;
  setHidden(node, !tick.visible);
  node.classList.toggle('is-passed', tick.passed);
}

/** 60 Hz DOM patch; safe no-op when the HUD has not mounted a fight bar. */
export function updateFightBar(app, fv) {
  const raw = app && app.hudEls ? app.hudEls['fight-bar'] : null;
  const root = Array.isArray(raw) ? raw[0] : raw;
  if (!root) return null;
  if (!fv) { setHidden(root, true); return null; }
  const m = fightBarModel(fv);
  const els = bind(root);
  setHidden(root, false);
  root.classList.toggle('is-inside', m.inside);
  root.classList.toggle('is-snapping', m.snapping);
  root.classList.toggle('is-slack', m.slack);
  root.classList.toggle('is-paused', m.paused);
  root.classList.toggle('is-leap', m.leap);
  root.classList.toggle('is-titan', m.isTitan);
  if (els.window) {
    els.window.style.top = `${m.windowTopPct}%`;
    els.window.style.height = `${m.windowHPct}%`;
  }
  if (els.fish) {
    els.fish.style.top = `${m.fishTopPct}%`;
    if (els.fish.style.setProperty) els.fish.style.setProperty('--fb-lean', String(m.lean));
  }
  if (els.progress) els.progress.style.height = `${m.progressPct}%`;
  applyTick(els.tick55, m.ticks[0]);
  applyTick(els.tick80, m.ticks[1]);
  setHidden(els.pause, !m.paused);
  setHidden(els.leap, !m.leap);
  setText(els.state, m.state);
  if (root.__fbAria !== m.ariaLabel) {
    if (root.setAttribute) root.setAttribute('aria-label', m.ariaLabel);
    root.__fbAria = m.ariaLabel;
  }
  return m;
}
