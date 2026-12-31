// World HUD — mounted once per layout, patched in place from live state.
import { icon } from './icons.js';
import { bureauSeal } from './marks.js';
import { esc, money, fmtClock, fmtLb, fmtTide, clamp, wakeDiving } from './dom.js';
import { fightBarHtml, updateFightBar } from './fight-bar.js';

const DIAL_C = 2 * Math.PI * 33;
const PHASE_LABEL = { surfacing: 'Surfacing', open: 'Open water', lastcall: 'Last call', hush: 'The Hush' };
const STYLE_LABEL = {
  steady: ['Steady', 'Even pull — keep the bar on it'],
  darter: ['Darter', 'Short darts — small corrections'],
  bulldog: ['Bulldog', 'Dives hard — chase it down'],
  runner: ['Runner', 'Long runs — save some line'],
  jumper: ['Jumper', 'Watch for leaps!'],
};
const TICK_LINES = (() => {
  let s = '';
  for (let i = 0; i < 60; i++) {
    const a = (i * 6 - 90) * Math.PI / 180, major = i % 5 === 0;
    const r1 = 38.5 - (major ? 3.4 : 1.5), r2 = 38.5;
    s += `<line x1="${(40 + Math.cos(a) * r1).toFixed(2)}" y1="${(40 + Math.sin(a) * r1).toFixed(2)}" x2="${(40 + Math.cos(a) * r2).toFixed(2)}" y2="${(40 + Math.sin(a) * r2).toFixed(2)}" stroke="${major ? 'var(--hud-brass)' : 'var(--foam-muted)'}" stroke-width="${major ? 1.5 : 0.9}" opacity="${major ? 0.95 : 0.6}"/>`;
  }
  return s;
})();

export function phaseLabel(phase) { return PHASE_LABEL[phase] || 'Open water'; }
export function clockLabel(sec) { return sec >= 60 ? '1:00' : fmtClock(sec); }
export function rankChev(rankIndex) { return '▲'.repeat(Math.max(0, Math.min(4, rankIndex))); }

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
const compass8 = (dx, dy) => {
  // screen-world y grows south; 0° = north
  const ang = (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360;
  return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(ang / 45) % 8];
};
export function distanceText(m) {
  if (m >= 1000) return (m / 1000).toFixed(1) + 'k';
  return Math.round(m) + ' m';
}

export function ticketInfo(app) {
  const v = app.view, tb = v.tidebook, phase = v.phase;
  const closed = phase === 'hush';
  const hz = app.data.gameplay.world.tickHz;
  const lockTick = app.data.gameplay.tidebook.lockTick;
  const secToClose = clamp(Math.ceil((lockTick - v.periodTick) / hz), 0, 50);
  const lockSec = Math.max(0, Math.ceil((lockTick - v.periodTick) / hz));
  const turnSec = v.secondsToTurn;
  const slip = tb.slip && tb.slip.period === v.period ? tb.slip : null;
  const current = slip && (slip.signed !== false) ? slip : null;
  if (closed) {
    if (current) return { text: `Slip locked · ${clockLabel(turnSec)}`, cls: 'is-locked', icon: 'lock', label: `Slip locked. Books closed. ${turnSec} seconds to the turn. Open Tidebook.` };
    if (tb.balanceTenths < app.data.gameplay.tidebook.courtesyBelowTenths) return { text: '1 courtesy chit at turn', cls: 'is-locked', icon: 'hourglass', label: `Books closed. One courtesy chit arrives at the turn. ${turnSec} seconds to the turn. Open Tidebook.` };
    return { text: `Books closed · ${clockLabel(turnSec)}`, cls: 'is-locked', icon: 'lock', label: `Books closed. ${turnSec} seconds to the turn. Open Tidebook.` };
  }
  if (current) {
    return { text: `${current.atollName} · ${current.stake} ${current.stake === 1 ? 'chit' : 'chits'} · ${clockLabel(secToClose)}`, cls: 'is-signed', icon: null, label: `Slip on ${current.atollName}, ${current.stake} chits. Books close in ${lockSec} seconds. Open Tidebook.` };
  }
  if (tb.balanceTenths < app.data.gameplay.tidebook.courtesyBelowTenths) return { text: '1 courtesy chit at turn', cls: '', icon: null, label: 'Balance under one chit. One courtesy chit arrives at the turn. Open Tidebook.' };
  return { text: `Tidebook · closes ${clockLabel(secToClose)}`, cls: '', icon: null, label: `Tidebook. Slips close in ${lockSec} seconds. Open Tidebook.` };
}

/** The single contextual verb + caption. */
export function primaryInfo(app) {
  const v = app.view, p = v.player, c = app.client;
  const fv = c.getFightView ? c.getFightView() : null;
  if (fv) {
    if (fv.tagReady || fv.localDone === 'tag_ready') {
      return { label: 'Tag', icon: 'stamp', act: 'tag', caption: 'Tap to land it.', cls: 'is-tag', disabled: !fv.tagReady };
    }
    const toggle = app.prefs.reelMode === 'toggle';
    return {
      label: toggle ? 'Reel' : 'Reel (hold)', icon: 'reel', act: 'reel', cls: toggle ? '' : 'is-reel',
      caption: toggle ? 'Tap to latch the reel; tap again to let go.' : 'Hold to raise; release to drop.',
      disabled: !!fv.localDone && fv.localDone !== 'tag_ready',
    };
  }
  const cast = v.cast;
  if (cast && cast.biting) return { label: 'Hook!', icon: 'fish', act: 'hook', caption: '<strong>Bite!</strong> Tap now.', cls: 'is-bite', disabled: false };
  if (cast) return { label: 'Reel in', icon: 'reel', act: 'reel-in', caption: cast.kind === 'titan' ? 'Titan on the line — wait for the bite.' : 'Line out — wait for the bite.', cls: 'is-wait', disabled: false };
  const near = nearestStation(v, app.data.atolls);
  const holdFull = p.holdCount >= p.holdCap;
  const hs = v.hotspot;
  const world = app.data.gameplay.world;
  const wakeLive = v.periodTick < (world.wakeCloseTick ?? app.data.gameplay.tidebook.lockTick) && !p.taggedThisPeriod && Math.hypot(p.x - hs.x, p.y - hs.y) <= (world.wakeCastRadius ?? hs.radius) + world.castRange;
  if (app.client && app.client.pin) return { label: 'Set course', icon: 'arrow-ne', act: 'course', caption: 'Course pin set', disabled: false };
  if (wakeLive && !p.moving) return { label: 'Cast', icon: 'rod', act: 'cast', caption: `Wake in reach · ${v.titan.name}`, disabled: false };
  if (near.dist <= app.data.gameplay.world.dockRadius) {
    return { label: p.holdCount > 0 ? 'Dock & sell' : 'Dock', icon: 'dock', act: 'dock', caption: `In range · ${near.atoll.name}`, disabled: false };
  }
  if (holdFull) return { label: 'Set course', icon: 'arrow-ne', act: 'course', caption: `Hold full — set course to ${near.atoll.name} to sell`, disabled: false, dest: near };
  if (p.moving) return { label: 'Cast', icon: 'rod', act: 'cast', caption: 'Stop to cast', cls: 'is-wait', disabled: true };
  return { label: 'Cast', icon: 'rod', act: 'cast', caption: '', disabled: false };
}

function dialInner(hush) {
  return `<span class="dial-face" aria-hidden="true"></span>
    <svg viewBox="0 0 80 80" aria-hidden="true">
      <circle cx="40" cy="40" r="33" fill="none" stroke="var(--night-panel)" stroke-width="4"/>
      <circle data-hud="dial-arc" cx="40" cy="40" r="33" fill="none" stroke="${hush ? 'var(--hud-brass)' : 'var(--hud-sea)'}" stroke-width="4" stroke-dasharray="0 ${DIAL_C.toFixed(2)}" transform="rotate(-90 40 40)"/>
      ${TICK_LINES}
    </svg>
    <span class="dial-time" data-hud="dial-time">0:60</span>`;
}

const NAV = [
  ['log', 'Log', 'book'], ['tidebook', 'Tidebook', 'ticket'], ['quartermaster', 'Table', 'table'], ['radio', 'Radio', 'radio'],
];

function phoneHtml(app) {
  const sv = app.preferences;
  void sv;
  return `<div class="hud hud--phone">
    <div class="hud-top">
      <div class="hud-left">
        <button type="button" class="wallet-chip" data-hud="wallet" data-act="open" data-sheet="quartermaster" data-tab="sell" aria-label="Open Quartermaster's Table"></button>
        <button type="button" class="hold-chip" data-hud="hold" data-act="open" data-sheet="quartermaster" data-tab="sell" aria-label="Open Quartermaster's Table"></button>
        <button type="button" class="mini-chart-chip" data-hud="chart-chip" data-act="open" data-sheet="chart" aria-label="Open chart">
          <canvas data-minimap="chip" width="224" height="224" aria-hidden="true"></canvas>
          <span class="chip-dist" data-hud="chip-dist">—</span>
        </button>
      </div>
      <div class="hud-center">
        <button type="button" class="dial" data-hud="dial" data-act="open" data-sheet="forecast" aria-haspopup="dialog">${dialInner(false)}</button>
        <div class="dial-phase" data-hud="phase">Open water</div>
        <button type="button" class="ticket-chip" data-hud="ticket" data-act="open" data-sheet="tidebook" aria-haspopup="dialog"></button>
        <button type="button" class="wake-chip" data-hud="wake-chip" data-act="open" data-sheet="chart" hidden></button>
        <div class="crowd-badge" data-hud="crowd" hidden></div>
      </div>
      <div class="hud-right">
        <button type="button" class="hud-icon" data-act="open" data-sheet="settings" data-help="1" aria-label="How to play">?</button>
        <button type="button" class="hud-icon" data-act="open" data-sheet="settings" aria-label="Settings and Help">${icon('settings')}</button>
        <button type="button" class="hud-icon" data-act="toggle-sound" data-hud="sound" aria-label="Sound: on" aria-pressed="true">${icon('sound')}</button>
        <button type="button" class="hud-icon" data-act="describe" aria-label="Hear surroundings" aria-keyshortcuts="I">${icon('ear')}</button>
      </div>
    </div>
    <div class="hud-overlays" data-hud="overlays"></div>
    <div class="phase-ribbon" data-hud="ribbon" hidden></div>
    <div class="phase-ribbon is-cross" data-hud="ribbon-cross" hidden></div>
    <div class="s6-progress" data-hud="progress" hidden>
      <div class="s6-progress-head"><span data-hud="progress-name">Landing</span><b data-hud="progress-pct">0%</b></div>
      <div class="s6-bar"><i data-hud="progress-bar" style="width:0%"></i></div>
    </div>
    <div class="action-cluster">
      <div class="tension-pill" data-hud="tension" hidden><span class="tp-shape" aria-hidden="true"></span><span class="tp-k">Line</span><span class="tp-state" data-hud="tension-state" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-valuetext="Tension: Taut">Taut</span></div>
      <div class="action-caption" data-hud="caption" hidden></div>
      <button type="button" class="dredge-btn" data-hud="dredge" data-act="dredge" aria-label="Dredge">${icon('dredge')}<span>Dredge</span></button>
      <div class="action-main">
        ${fightBarHtml('phone')}
        <button type="button" class="primary-btn" data-hud="primary" data-act="primary" aria-keyshortcuts="Space">
          <svg class="tension-arc" data-hud="arc" viewBox="0 0 116 116" aria-hidden="true"><circle class="trk" cx="58" cy="58" r="50"/><circle class="fill" cx="58" cy="58" r="50" stroke-dasharray="0 314.16"/></svg>
          <span class="press-ring" aria-hidden="true"></span>
          <span data-hud="primary-icon">${icon('rod')}</span>
          <span class="primary-label" data-hud="primary-label">Cast</span>
        </button>
      </div>
    </div>
    <div class="radio-strip"><b>Radio</b><span data-hud="radio-line">Stand by for the tide.</span></div>
    <nav class="bottom-nav" aria-label="Destinations">
      ${NAV.map(([sheet, label, ic]) => `<button type="button" class="nav-dest" data-act="open" data-sheet="${sheet}" aria-label="Open ${label}">${icon(ic)}<span>${label}</span></button>`).join('')}
    </nav>
    <div class="stick-zone" data-hud="stick-zone" aria-hidden="true">
      <div class="stick-base" data-hud="stick-base"><div class="stick-knob" data-hud="stick-knob"></div></div>
      <span class="stick-label">Sail</span>
    </div>
  </div>`;
}

function desktopHtml(app) {
  void app;
  return `<div class="hud hud--desktop">
    <header class="dtop">
      <div class="dtop-left">
        <div class="d-brand">${bureauSeal()}<div><b>Tides of Titans</b><span>Bureau of Titanology</span></div></div>
        <span class="d-vr" aria-hidden="true"></span>
        <button type="button" class="d-wallet" data-hud="wallet" data-act="open" data-sheet="quartermaster" data-tab="sell" aria-label="Open Quartermaster's Table"></button>
        <button type="button" class="d-wallet" data-hud="hold" data-act="open" data-sheet="quartermaster" data-tab="sell" aria-label="Open Quartermaster's Table"></button>
      </div>
      <button type="button" class="d-dial" data-hud="dial" data-act="open" data-sheet="forecast" aria-haspopup="dialog">
        <span class="dial" data-hud="dial-inner">${dialInner(false)}</span>
        <span class="d-dial-time"><span class="big" data-hud="dial-time">0:60</span><span class="ph" data-hud="phase">Open water</span></span>
        <span class="d-dial-next"><b>Titan Tide</b><span data-hud="dial-next">Next: —</span></span>
      </button>
      <div class="dtop-right">
        <button type="button" class="dnav-btn" data-act="open" data-sheet="chart">${icon('chart')}<span>Chart</span></button>
        <button type="button" class="dnav-btn" data-act="open" data-sheet="log">${icon('book')}<span>Log</span></button>
        <button type="button" class="dnav-btn" data-act="open" data-sheet="quartermaster">${icon('table')}<span>Table</span></button>
        <button type="button" class="dnav-btn" data-act="open" data-sheet="radio">${icon('radio')}<span>Radio</span></button>
        <span class="d-vr" aria-hidden="true"></span>
        <button type="button" class="hud-icon" data-act="open" data-sheet="settings" data-help="1" aria-label="How to play">?</button>
        <button type="button" class="hud-icon" data-act="open" data-sheet="settings" aria-label="Settings and Help">${icon('settings')}</button>
      </div>
    </header>
    <div class="d-under">
      <button type="button" class="ticket-chip" data-hud="ticket" data-act="open" data-sheet="tidebook" aria-haspopup="dialog"></button>
      <div class="crowd-badge" data-hud="crowd" hidden></div>
    </div>
    <div class="hud-overlays" data-hud="overlays"></div>
    <div class="phase-ribbon" data-hud="ribbon" hidden></div>
    <div class="phase-ribbon is-cross" data-hud="ribbon-cross" hidden></div>
    <div class="s6-readout" data-hud="readout" hidden>
      <div class="tension-pill" data-hud="tension2"><span class="tp-shape" aria-hidden="true"></span><span class="tp-k">Line</span><span class="tp-state" data-hud="tension-state2">Taut</span></div>
      ${fightBarHtml('desktop')}
      <div class="band-scale"><span>Slack</span><b data-hud="tension-word2">Taut</b><span>Snapping!</span></div>
      <div class="s6-progress-head"><span data-hud="progress-name">Landing</span><b data-hud="progress-pct">0%</b></div>
      <div class="s6-bar"><i data-hud="progress-bar" style="width:0%"></i></div>
    </div>
    <div class="wake-chip-desktop" data-hud="wake-chip" hidden></div>
    <div class="action-cluster">
      <div class="action-caption" data-hud="caption" hidden></div>
      <button type="button" class="dredge-btn" data-hud="dredge" data-act="dredge" aria-label="Dredge">${icon('dredge')}<span>Dredge</span></button>
      <button type="button" class="primary-btn" data-hud="primary" data-act="primary" aria-keyshortcuts="Space">
        <svg class="tension-arc" data-hud="arc" viewBox="0 0 116 116" aria-hidden="true"><circle class="trk" cx="58" cy="58" r="50"/><circle class="fill" cx="58" cy="58" r="50" stroke-dasharray="0 314.16"/></svg>
        <span class="press-ring" aria-hidden="true"></span>
        <span data-hud="primary-icon">${icon('rod')}</span>
        <span class="primary-label" data-hud="primary-label">Cast</span>
      </button>
    </div>
    <button type="button" class="minimap-card" data-hud="chart-chip" data-act="open" data-sheet="chart" aria-label="Open chart">
      <span class="minimap-head"><span>Chart · R-16</span><b data-hud="chip-dist">—</b></span>
      <canvas data-minimap="card" width="356" height="340" aria-hidden="true"></canvas>
    </button>
    <div class="radio-dock">
      <button type="button" class="radio-strip--desktop" data-act="open" data-sheet="radio" aria-label="Open Radio" aria-keyshortcuts="R">
        <span class="rs-text"><span class="rs-k">Radio · <span data-hud="radio-time">Tide</span></span><span class="rs-line" data-hud="radio-line">Stand by for the tide.</span></span>
        <span class="rs-key">R to chat</span>
      </button>
      <button type="button" class="hud-icon" data-act="toggle-sound" data-hud="sound" aria-label="Sound: on" aria-pressed="true">${icon('sound')}</button>
      <button type="button" class="hud-icon" data-act="describe" aria-label="Hear surroundings" aria-keyshortcuts="I">${icon('ear')}</button>
    </div>
    <div class="keyrow" aria-hidden="true"></div>
    <div class="stick-zone" data-hud="stick-zone" aria-hidden="true"><div class="stick-base" data-hud="stick-base"><div class="stick-knob" data-hud="stick-knob"></div></div></div>
  </div>`;
}

export function mountHud(app, root) {
  root.innerHTML = app.layout === 'desktop' ? desktopHtml(app) : phoneHtml(app);
  root.setAttribute('aria-hidden', 'false');
  cacheEls(app, root);
}

function cacheEls(app, root) {
  const h = {};
  root.querySelectorAll('[data-hud]').forEach((el) => {
    const k = el.getAttribute('data-hud');
    if (!h[k]) h[k] = el; else if (Array.isArray(h[k])) h[k].push(el); else h[k] = [h[k], el];
  });
  app.hudEls = h;
}
function el(app, key) { const v = app.hudEls ? app.hudEls[key] : null; return Array.isArray(v) ? v[0] : v || null; }

function setText(node, text) { if (node && node.textContent !== text) node.textContent = text; }
function setHTML(node, html) { if (node && node.__html !== html) { node.innerHTML = html; node.__html = html; } }
function toggle(node, on) { if (node) node.hidden = !on; }

function walletHTML(app) {
  const p = app.view.player;
  const desktop = app.layout === 'desktop';
  if (desktop) {
    return `<span class="wl"><em>${esc(p.callSign)} <span class="rank-chev" aria-hidden="true">${rankChev(p.rankIndex)}</span></em><b>${money(p.cashCents)}</b></span>`;
  }
  return `<span class="wallet-l1">${esc(p.callSign)} <span class="rank-chev" aria-hidden="true">${rankChev(p.rankIndex)}</span></span><span class="wallet-l2">${money(p.cashCents)}</span>`;
}
function holdHTML(app) {
  const p = app.view.player;
  const full = p.holdCount >= p.holdCap;
  const pct = Math.round((p.holdCount / Math.max(1, p.holdCap)) * 100);
  if (app.layout === 'desktop') {
    return `<span class="wl"><em>${full ? 'Hold full' : 'Hold'}</em><b>${p.holdCount}/${p.holdCap}</b></span><span class="hold-bar" aria-hidden="true"><i style="width:${pct}%"></i></span>`;
  }
  return `<span class="hold-cap">${full ? 'Full' : 'Hold'}</span><span class="hold-bar" aria-hidden="true"><i style="width:${pct}%"></i></span><span class="hold-val">${p.holdCount}/${p.holdCap}</span>`;
}

export function updateHud(app) {
  if (!app.hudEls) return;
  const v = app.view, p = v.player;
  const hush = v.phase === 'hush', diving = wakeDiving(v, app.data), lastCasts = hush && !diving;
  const fight = app.client.getFightView ? app.client.getFightView() : null;

  // chips
  const wal = el(app, 'wallet'); if (wal) { setHTML(wal, walletHTML(app)); wal.setAttribute('aria-label', `Cash ${money(p.cashCents)}, rank ${p.rankName}. Open Quartermaster's Table.`); wal.classList.toggle('is-full', false); }
  const hold = el(app, 'hold'); const full = p.holdCount >= p.holdCap;
  if (hold) { setHTML(hold, holdHTML(app)); hold.classList.toggle('is-full', full); hold.setAttribute('aria-label', `Hold ${p.holdCount} of ${p.holdCap} fish. Open Quartermaster's Table.`); }

  // dial
  const sec = v.secondsToTurn;
  const timeTxt = clockLabel(sec);
  const frac = clamp(sec / 60, 0.02, 1);
  const dash = (frac * DIAL_C).toFixed(2);
  app.hudEls['dial-time'] && (Array.isArray(app.hudEls['dial-time']) ? app.hudEls['dial-time'] : [app.hudEls['dial-time']]).forEach((n) => setText(n, timeTxt));
  const arc = el(app, 'dial-arc');
  if (arc) { arc.setAttribute('stroke-dasharray', `${dash} ${DIAL_C.toFixed(2)}`); arc.setAttribute('stroke', fight ? 'var(--hud-sea)' : hush ? 'var(--hud-brass)' : 'var(--hud-sea)'); }
  const dial = el(app, 'dial');
  if (dial) {
    dial.classList.toggle('is-hush', hush);
    dial.setAttribute('aria-label', `Tide Dial: ${v.phase === 'hush' ? 'The Hush. Books closed. ' : ''}${sec >= 60 ? 'the tide turns' : sec + ' seconds to the turn'}. Open Tide Forecast.`);
    dial.setAttribute('aria-disabled', fight ? 'true' : 'false');
  }
  const phaseEl = el(app, 'phase');
  if (phaseEl) { setText(phaseEl, phaseLabel(v.phase)); phaseEl.classList.toggle('is-hush', hush); phaseEl.classList.toggle('is-last', v.phase === 'lastcall' || v.phase === 'surfacing'); }
  const nextEl = el(app, 'dial-next');
  if (nextEl) {
    const nextT = app.data.titans[(v.period + 1) % app.data.titans.length];
    const nextSec = Math.max(0, Math.ceil((60 - v.t) / 10) * 10);
    setText(nextEl, `Now: ${v.titan.name} · Next: ${nextT.name} in ${clockLabel(sec)}`);
  }
  const soundBtn = el(app, 'sound');
  if (soundBtn) { soundBtn.setAttribute('aria-pressed', String(!!app.prefs.sound)); soundBtn.setAttribute('aria-label', `Sound: ${app.prefs.sound ? 'on' : 'off'}`); soundBtn.classList.toggle('is-active', !!app.prefs.sound); }

  // ticket
  const ti = ticketInfo(app);
  const ticket = el(app, 'ticket');
  if (ticket) {
    const wasDisabled = ticket.disabled;
    const dis = !!fight;
    if (ticket.disabled !== dis) ticket.disabled = dis;
    if (wasDisabled !== ticket.disabled) { /* noop: keep focusable DOM stable */ }
    ticket.className = 'ticket-chip ' + (ti.cls || '');
    const html = `${ti.icon ? icon(ti.icon, 'ic ic--sm') : '<span class="tick-sq" aria-hidden="true"></span>'}<span>${esc(ti.text)}</span>`;
    setHTML(ticket, html);
    ticket.setAttribute('aria-label', ti.label);
    ticket.setAttribute('aria-disabled', dis ? 'true' : 'false');
    ticket.classList.toggle('is-calling', !!(app.hint && app.hint.step === 4 && v.phase !== 'hush'));
  }

  // wake chip / minimap distance
  const dist = Math.hypot(v.hotspot.x - p.x, v.hotspot.y - p.y);
  const comp = compass8(v.hotspot.x - p.x, v.hotspot.y - p.y);
  const chipDist = el(app, 'chip-dist');
  if (chipDist) setText(chipDist, `${distanceText(dist)} ${comp}`);
  const wakeChip = el(app, 'wake-chip');
  if (wakeChip) {
    const show = !fight && dist > 1500 && app.layout !== 'desktop';
    toggle(wakeChip, show);
    if (show) { const title = diving ? 'TITAN DIVING' : lastCasts ? 'THE WAKE · LAST CASTS' : 'THE WAKE · ' + esc(v.hotspot.atollName).toUpperCase(); wakeChip.className = 'wake-chip ' + (diving ? 'is-hush' : ''); setHTML(wakeChip, `<b>${title}</b><span>${diving ? `Tide turns in ${clockLabel(sec)}` : `${esc(v.titan.name)} · ${v.wakeCrowd} Wardens · ${distanceText(dist)} ${comp}`}</span>`); wakeChip.setAttribute('aria-label', `Wake at ${v.hotspot.atollName}, ${Math.round(dist)} metres ${comp}. Open Chart.`); }
  }

  // crowd badge: sampled once at cast (or on hook) and fixed for the encounter
  const crowd = el(app, 'crowd');
  const nearWake = Math.hypot(p.x - v.hotspot.x, p.y - v.hotspot.y) <= app.data.gameplay.world.wakeCrowdRadius + 120;
  const encounter = fight ? (v.fight && v.fight.wake ? v.fight.wake : { crowd: v.wakeCrowd, badge: null }) : (v.cast && v.cast.kind === 'titan' ? { crowd: v.cast.wakeCrowd, badge: v.cast.wakeBadge } : null);
  const crowdCount = encounter ? encounter.crowd : v.wakeCrowd;
  const crowdActive = !!(fight || (v.cast && v.cast.kind === 'titan'));
  const crowdShow = crowdCount >= 10 && (crowdActive || (nearWake && !diving));
  if (crowd) {
    toggle(crowd, crowdShow);
    if (crowdShow) {
      const badge = encounter && encounter.badge !== undefined ? encounter.badge : (crowdCount >= 50 ? 'Stampede' : 'Wake');
      const wb = badge === 'Stampede' ? '+30% · Stampede' : '+15% · Wake';
      setHTML(crowd, `${icon('wave', 'ic ic--sm')}<span>${crowdCount} at the Wake · ${wb}</span>`);
    }
  }
  const fv = app.client.getFightView ? app.client.getFightView() : null;
  updateFightUi(app, fv);

  // primary / caption / dredge
  const pi = primaryInfo(app);
  const primary = el(app, 'primary');
  if (primary) {
    primary.className = 'primary-btn ' + (pi.cls || '') + (app.client.reelDown && pi.act === 'reel' ? ' is-down' : '');
    const lab = el(app, 'primary-label'); setText(lab, pi.label);
    const ic = el(app, 'primary-icon');
    if (ic && ic.__name !== pi.icon) { ic.innerHTML = icon(pi.icon); ic.__name = pi.icon; }
    if (primary.disabled !== !!pi.disabled) primary.disabled = !!pi.disabled;
    primary.setAttribute('aria-label', pi.label === 'Reel (hold)' ? 'Reel: hold to reel' : pi.label === 'Dock & sell' ? 'Dock and sell hold' : pi.label);
    primary.setAttribute('aria-disabled', pi.disabled ? 'true' : 'false');
  }
  const cap = el(app, 'caption');
  if (cap) {
    const text = pi.caption || '';
    toggle(cap, !!text);
    if (text) { if (cap.__html !== text) { cap.innerHTML = text; cap.__html = text; } }
  }
  const dredge = el(app, 'dredge');
  if (dredge) {
    const cd = Math.max(0, (v.dredgeReadyTick || 0) - v.tick);
    const dis = !!fight || cd > 0;
    if (dredge.disabled !== dis) dredge.disabled = dis;
    dredge.classList.toggle('is-disabled', dis);
    const lbl = dredge.querySelector('span');
    if (lbl) setText(lbl, cd > 0 ? `${Math.ceil(cd / 20)}s` : 'Dredge');
    dredge.setAttribute('aria-label', cd > 0 ? `Dredge ready in ${Math.ceil(cd / 20)} seconds` : 'Dredge. Finds a Dredge find for Tide Marks.');
  }

  // radio strip
  updateRadioStrip(app);

  // sound/hud
  // keep layout-level classes in sync
  const appEl = app.root;
  appEl.dataset.fight = fight ? '1' : '0';
  appEl.dataset.state = hush ? 'hush' : 'idle';
  updateWorldSummary(app);
}

export function updateRadioStrip(app) {
  if (!app.hudEls) return;
  const line = app.lastFeedLine ? app.lastFeedLine.text : 'Stand by for the tide.';
  const radioLine = el(app, 'radio-line'); if (radioLine) setText(radioLine, line);
  const radioTime = el(app, 'radio-time'); if (radioTime) setText(radioTime, app.lastFeedLine ? app.lastFeedLine.voice : 'Tide');
}

export function updateWorldSummary(app) {
  const v = app.view, p = v.player;
  const dist = Math.round(Math.hypot(v.hotspot.x - p.x, v.hotspot.y - p.y));
  const comp = compass8(v.hotspot.x - p.x, v.hotspot.y - p.y);
  const fv = app.client.getFightView ? app.client.getFightView() : null;
  const state = fv ? `Fighting ${fv.heroName}${fv.isTitan ? ' (Titan)' : ''}, phase ${fv.phaseIndex + 1} of ${fv.phaseCount}, landing ${Math.round(fv.progress * 100)} percent.` : v.cast ? (v.cast.biting ? 'Bite! Hook now.' : 'Line out, waiting for a bite.') : p.moving ? 'Sailing.' : 'Idle.';
  const text = `Tide ${fmtTide(v.period)}: ${phaseLabel(v.phase)}, ${v.secondsToTurn} seconds to the turn. Wake at ${v.hotspot.atollName}, ${dist} metres ${comp}. ${v.wakeCrowd} Wardens at the Wake. Hold ${p.holdCount} of ${p.holdCap}. Cash ${money(p.cashCents)}. Chits ${v.tidebook.balanceTenths / 10} play money. ${v.titan.name} is up. ${state}`;
  const sum = document.getElementById('world-summary');
  if (sum && sum.__text !== text) { sum.textContent = text; sum.__text = text; }
}

function ribbonKey(fv) {
  return fv ? [fv.phaseIndex, fv.paused ? 1 : 0, fv.heroName, fv.tagReady ? 1 : 0, fv.styleLabel, fv.localDone || '', fv.crossTurn ? 1 : 0].join('|') : '';
}

export function updateFightUi(app, fv) {
  const ribbon = el(app, 'ribbon'), cross = el(app, 'ribbon-cross');
  const progress = el(app, 'progress'), readout = el(app, 'readout');
  const tension = el(app, 'tension'), tension2 = el(app, 'tension2');
  const arc = el(app, 'arc');
  updateFightBar(app, fv);
  if (!fv) {
    app._ribbonKey = '';
    [ribbon, cross, progress, readout, tension, tension2].forEach((n) => { if (n) n.hidden = true; });
    if (arc) arc.style.setProperty('--t', '0');
    return;
  }
  const key = ribbonKey(fv);
  if (app._ribbonKey !== key) {
    app._ribbonKey = key;
    const pips = Array.from({ length: fv.phaseCount }, (_, i) => `<span class="phase-pip ${i < fv.phaseIndex ? 'is-done' : i === fv.phaseIndex ? 'is-now' : ''}">${i + 1}</span>`).join('');
    const html = `<div class="ribbon-row"><span class="ribbon-name">${esc(fv.heroName)}</span><span class="ribbon-phase">${fv.isTitan ? 'Titan' : 'Fish'} · Phase ${fv.phaseIndex + 1} of ${fv.phaseCount}</span></div>
      <div class="ribbon-mid"><div class="phase-pips" aria-hidden="true">${pips}</div><div class="phase-style"><b>${esc(fv.styleLabel)}</b><span>${esc(fv.styleHint)}</span></div></div>
      ${fv.paused ? '<div class="ribbon-pause" aria-hidden="true">…</div>' : ''}
      <div class="ribbon-call">${fv.tagReady ? 'Line landed — tap Tag to land it.' : fv.localDone === 'tag_ready' ? 'Line landed — waiting for the Tag call.' : fv.paused ? 'It holds still for exactly one second. No input needed.' : 'Hold to raise the bar; release to drop. Keep the fish inside.'}</div>`;
    if (ribbon) { ribbon.innerHTML = html; ribbon.hidden = !!fv.crossTurn; }
    if (cross) { cross.hidden = !fv.crossTurn; if (fv.crossTurn) cross.innerHTML = `<div class="ribbon-row"><span class="ribbon-name">${esc(fv.heroName)}</span><span class="ribbon-phase">Still on the line</span></div><div class="ribbon-call">The tide has turned. This fight keeps its old Titan and rules.</div>`; }
  }
  const pct = Math.round(clamp(fv.progress, 0, 1) * 100);
  const showProgress = app.layout !== 'desktop';
  if (progress) progress.hidden = !showProgress;
  if (readout) readout.hidden = showProgress;
  app.hudEls['progress-pct'] && (Array.isArray(app.hudEls['progress-pct']) ? app.hudEls['progress-pct'] : [app.hudEls['progress-pct']]).forEach((n) => setText(n, pct + '%'));
  const pn = el(app, 'progress-name'); if (pn) setText(pn, fv.isTitan ? 'Landing the Titan' : 'Landing');
  const bars = app.hudEls['progress-bar'] ? (Array.isArray(app.hudEls['progress-bar']) ? app.hudEls['progress-bar'] : [app.hudEls['progress-bar']]) : [];
  bars.forEach((b) => { if (b.style.width !== pct + '%') b.style.width = pct + '%'; });
  const state = !fv.inside ? 'Snapping!' : fv.toggleReel && !fv.pressed ? 'Slack' : 'Taut';
  [tension, tension2].forEach((n) => { if (n) { n.hidden = false; n.classList.toggle('is-danger', state === 'Snapping!'); n.classList.toggle('is-slack', state === 'Slack'); } });
  [el(app, 'tension-state'), el(app, 'tension-state2')].forEach((n) => {
    if (!n) return;
    setText(n, state);
    if (n.getAttribute('aria-valuenow') !== String(pct)) n.setAttribute('aria-valuenow', String(pct));
    const vt = `Tension: ${state}`; if (n.getAttribute('aria-valuetext') !== vt) n.setAttribute('aria-valuetext', vt);
  });
  const tw = el(app, 'tension-word2'); if (tw) setText(tw, state);
  if (arc) arc.style.setProperty('--t', fv.progress.toFixed(3));
  if (progress) progress.classList.toggle('is-full', fv.progress >= 1);
  if (readout) readout.classList.toggle('is-danger', state === 'Snapping!');
}

const OVERLAY_SLOTS = ['hint', 'banner', 'ribbon', 'caption', 'tag', 'receipt'];
export function setHudOverlays(app, parts) {
  const host = el(app, 'overlays');
  if (!host) return;
  for (const key of OVERLAY_SLOTS) {
    let slot = host.querySelector(`:scope > [data-ov="${key}"]`);
    if (!slot) { slot = document.createElement('div'); slot.className = 'ov-slot'; slot.dataset.ov = key; host.appendChild(slot); }
    const html = parts[key] || '';
    if (key === 'hint' && html) {
      const ex = slot.querySelector('.orient-card'), h = app.hint;
      if (ex && h && ex.dataset.step === String(h.step) && ex.dataset.title === h.title && ex.dataset.open === (h.open || '')) {
        const main = ex.querySelector('.orient-main');
        if (main && main.textContent !== h.text) main.textContent = h.text;
        continue;
      }
    }
    if (slot.__html !== html) { slot.innerHTML = html; slot.__html = html; }
  }
}

export function hudRootHtml(app) {
  return app.layout === 'desktop' ? desktopHtml(app) : phoneHtml(app);
}
export const update = updateHud;
