// World scene builders: phone + desktop HUD, S6 fight layer, S5 forecast, S14 tag, S7 ribbon.
import { icon } from './icons.js';
import { bureauSeal } from './marks.js';
import { miniChartSVG } from './chart.js';
import { WATCH } from './data.js';
import { esc, money } from './util.js';
import { buildFight, primaryBtn, forecastPop, tagCard, catchRibbon } from './hud-extra.js';

const DIAL_C = 2 * Math.PI * 33;
const TICK_LINES = (() => {
  let s = '';
  for (let i = 0; i < 60; i++) {
    const a = (i * 6 - 90) * Math.PI / 180, major = i % 5 === 0;
    const r1 = 38.5 - (major ? 3.4 : 1.5), r2 = 38.5;
    s += `<line x1="${(40 + Math.cos(a) * r1).toFixed(2)}" y1="${(40 + Math.sin(a) * r1).toFixed(2)}" x2="${(40 + Math.cos(a) * r2).toFixed(2)}" y2="${(40 + Math.sin(a) * r2).toFixed(2)}" stroke="${major ? 'var(--hud-brass)' : 'var(--foam-muted)'}" stroke-width="${major ? 1.5 : 0.9}" opacity="${major ? 0.95 : 0.6}"/>`;
  }
  return s;
})();

export function dialRing(sec, hush = false) {
  const frac = Math.max(0.02, Math.min(1, sec / 60));
  const dash = (frac * DIAL_C).toFixed(2);
  const time = sec >= 60 ? '1:00' : `0:${String(sec).padStart(2, '0')}`;
  return `<span class="dial-face" aria-hidden="true"></span>
    <svg viewBox="0 0 80 80" aria-hidden="true">
      <circle cx="40" cy="40" r="33" fill="none" stroke="var(--night-panel)" stroke-width="4"/>
      <circle cx="40" cy="40" r="33" fill="none" stroke="${hush ? 'var(--hud-brass)' : 'var(--hud-sea)'}" stroke-width="4" stroke-dasharray="${dash} ${DIAL_C.toFixed(2)}" transform="rotate(-90 40 40)"/>
      ${TICK_LINES}
    </svg>
    <span class="dial-time">${time}</span>`;
}

const HUD_STATES = {
  idle: {
    sec: 37, phase: 'Open water', ticket: 'Tidebook · closes 0:27',
    primary: { label: 'Cast', icon: 'rod', act: 'verb', verb: 'cast', aria: 'Cast line' },
    hint: { phone: 'Tap the water to cast.', desktop: 'Click the water or press Space to cast.' }, hintIcon: 'rod',
  },
  line: {
    sec: 37, phase: 'Open water', ticket: 'Tidebook · closes 0:27',
    primary: { label: 'Reel in', icon: 'reel', act: 'verb', verb: 'reel-in', aria: 'Reel in line' },
    cap: 'Line out — wait for the bite.',
    hint: { phone: 'Line out. Wait for the bite.', desktop: 'Line out. Wait for the bite.' }, hintIcon: 'wave', art: 'line',
  },
  bite: {
    sec: 37, phase: 'Open water', ticket: 'Tidebook · closes 0:27',
    primary: { label: 'Hook!', icon: 'fish', act: 'verb', verb: 'hook', cls: 'is-hook', aria: 'Hook! Tap now', key: 'Space' },
    cap: '<strong>Bite!</strong> Tap now.',
    hint: { phone: 'Bite! Tap now.', desktop: 'Bite! Click now.' }, hintIcon: 'alert', art: 'bite',
  },
  reel: {
    sec: 37, phase: 'Open water', ticket: 'Tidebook · closes 0:27',
    primary: { label: 'Reel (hold)', icon: 'reel', act: 'hold', cls: 'is-down', arc: 0.64, tension: 'Taut', aria: 'Reel: hold to reel', key: 'Space' },
    cap: 'Hold to raise; release to drop.',
    hint: { phone: 'Hold to keep the fish in your bar.', desktop: 'Hold Space or the mouse to keep the fish in your bar.' }, hintIcon: 'reel', art: 'reel', dredgeOff: true,
  },
  catch: {
    sec: 42, phase: 'Open water', ticket: 'Tidebook · closes 0:32', hold: 4,
    primary: { label: 'Cast', icon: 'rod', act: 'verb', verb: 'cast', aria: 'Cast line' },
    hint: null, art: null, radio: 'Tide Bulletin · The Wake is open at Siren Atoll. Cast inside the gold ring.',
  },
  hush: {
    sec: 7, phase: 'The Hush', dialCls: 'is-hush', phaseCls: 'is-hush',
    ticket: 'Books closed · 0:07', ticketCls: 'is-locked', ticketIcon: 'lock',
    primary: { label: 'Cast', icon: 'rod', act: 'verb', verb: 'cast', aria: 'Cast line (ordinary fishing)' },
    hint: { phone: 'The Hush — the tide turns in 0:07. Regular fishing still works.', desktop: 'The Hush — the tide turns in 0:07. Regular fishing still works.' }, hintIcon: 'timer',
    art: 'hush', wake: 'hush', radio: 'Tide Bulletin · The Hush. 7 seconds to the turn. Hold your line.',
  },
  docked: {
    sec: 37, phase: 'Open water', ticket: 'Tidebook · closes 0:27',
    primary: { label: 'Dock & sell', icon: 'dock', act: 'dock', aria: 'Dock and sell hold at Siren Atoll', key: 'E' },
    cap: 'In range · Siren Atoll',
    hint: { phone: 'Dock to sell your hold and refit.', desktop: 'Press E or Dock & sell to open the Quartermaster\u2019s Table.' }, hintIcon: 'dock',
    art: 'docked', radio: 'Quartermaster\u2019s Table: scales checked, prices posted.',
  },
  dockempty: {
    sec: 37, phase: 'Open water', ticket: 'Tidebook · closes 0:27', hold: 0,
    primary: { label: 'Dock', icon: 'dock', act: 'dock', aria: 'Dock at Siren Atoll', key: 'E' },
    cap: 'In range · Siren Atoll · hold empty',
    hint: { phone: 'Hold empty. Dock to browse the Quartermaster\u2019s Table.', desktop: 'Press E or Dock to open the Quartermaster\u2019s Table.' }, hintIcon: 'dock',
    art: 'docked', radio: 'Quartermaster\u2019s Table: scales checked, prices posted.',
  },
  holdfull: {
    sec: 37, phase: 'Open water', ticket: 'Tidebook · closes 0:27', hold: 6, holdFull: true,
    primary: { label: 'Set course', icon: 'arrow-ne', act: 'course', aria: 'Set course to Siren Atoll' },
    cap: 'Hold full — dock at Siren Atoll to sell.',
    hint: { phone: 'Hold full. Set course for Siren Atoll to sell.', desktop: 'Hold full. Set course for Siren Atoll to sell.' }, hintIcon: 'alert',
    art: 'holdfull', radio: 'Tide Bulletin · The Wake is open at Siren Atoll. Cast inside the gold ring.',
  },
  turn: {
    sec: 60, phase: 'Surfacing', phaseCls: 'is-last', ticket: 'Tidebook · closes 0:50',
    primary: { label: 'Cast', icon: 'rod', act: 'verb', verb: 'cast', aria: 'Cast line' },
    hint: null, turnBanner: 'The tide turns — Old Perigee at Siren Atoll', kind: 'manta',
    radio: 'The tide turns to Siren Atoll. Old Perigee is surfacing at the Wake.',
  },
  tagged: {
    sec: 12, phase: 'Last call', phaseCls: 'is-last', ticket: 'Tidebook · closes 0:02',
    primary: { label: 'Cast', icon: 'rod', act: 'verb', verb: 'cast', aria: 'Cast line (ordinary fishing at the Wake)' },
    hint: null, radio: 'Tide Bulletin · Last call. The Hush begins in two seconds.',
  },
  orient: {
    sec: 37, phase: 'Open water', ticket: 'Tidebook · closes 0:27',
    primary: { label: 'Cast', icon: 'rod', act: 'verb', verb: 'cast', aria: 'Cast line' },
    hint: null, orient: true,
  },
};

function ticketChip(st, staticChip, expanded) {
  const cls = ['ticket-chip', st.ticketCls || '', staticChip ? 'is-static' : ''].filter(Boolean).join(' ');
  const tag = staticChip ? 'div' : 'button';
  const attrs = staticChip ? '' : ` type="button" data-act="go" data-screen="S10" data-state="open" aria-haspopup="dialog" aria-expanded="${expanded ? 'true' : 'false'}"`;
  const inner = `${st.ticketIcon ? icon(st.ticketIcon, 'ic ic--sm') : '<span class="tick-sq" aria-hidden="true"></span>'}<span>${esc(st.ticket)}</span>`;
  return `<${tag} class="${cls}"${attrs}>${inner}</${tag}>`;
}

function wakeTag(st) {
  const hush = st.wake === 'hush';
  return `<div class="wake-tag ${hush ? 'is-hush' : ''}"><b>${hush ? 'TITAN DIVING' : 'THE WAKE · SIREN ATOLL'}</b><span>${hush ? 'Tide turns in 0:07' : st.turnBanner ? 'Old Perigee is surfacing' : 'The Commodore · 34 Wardens'}</span></div>`;
}

function radioLine(st) {
  return st.radio || 'Tide Bulletin · The Wake is open at Siren Atoll. Cast inside the gold ring.';
}

function holdPieces(st) {
  const hold = st.hold != null ? st.hold : WATCH.hold, cap = WATCH.capacity;
  return { hold, cap, pct: Math.round((hold / cap) * 100), full: !!st.holdFull };
}

function bobber(bite, desktop) {
  const pos = desktop ? 'left: calc(42.5% + 46px); top: calc(63.5% - 58px);' : 'left: calc(46% + 36px); top: calc(65.5% - 46px);';
  return `<div class="bobber-wrap" style="${pos}" aria-hidden="true">${bite ? '<span class="bite-ring"></span><span class="bite-ring bite-ring--2"></span>' : '<span class="bobber-ripple"></span>'}<span class="bobber ${bite ? 'is-under' : ''}"></span></div>`;
}

function orientCard(desktop, st) {
  const hush = st && st.wake === 'hush';
  return `<div class="orient-card ${desktop ? 'orient-card--desktop' : ''}" role="note">
    <div class="row row--between"><span class="kicker" style="color:var(--hud-brass)">${hush ? 'The Hush' : 'Tip 1 of 6 · Cast'}</span><button type="button" class="link-btn" data-act="skip-tips">Skip tips</button></div>
    <p class="orient-main">${hush ? 'The Hush — the tide turns in 0:07. Watch the dial.' : (desktop ? 'Click the water or press Space to cast.' : 'Tap the water to cast.')}</p>
  </div>`;
}

function phoneHud(st, cfg) {
  const hp = holdPieces(st), hush = st.wake === 'hush', hint = st.hint ? st.hint.phone : null;
  const fight = !!cfg.fight;
  const dialState = hush ? 'hush' : 'open';
  const dialLabel = hush ? 'The Hush. Books closed. 7 seconds to the turn.' : st.sec >= 60 ? 'The tide turns.' : `${st.sec} seconds to the turn.`;
  const dialInner = dialRing(st.sec, hush);
  const nav = [['S9', 'titans', 'Log', 'book', true], ['S10', 'open', 'Tidebook', 'ticket', false], ['S8', 'docked', 'Table', 'table', false], ['S11', 'feed', 'Radio', 'radio', false]];
  const cluster = [];
  if (st.primary.arc != null) cluster.push(`<div class="tension-pill ${st.primary.tension === 'Snapping!' ? 'is-danger' : st.primary.tension === 'Slack' ? 'is-slack' : ''}"><span class="tp-shape" aria-hidden="true"></span><span class="tp-k">Line</span><span class="tp-state" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(st.primary.arc * 100)}" aria-valuetext="Tension: ${st.primary.tension}" aria-label="Line tension">${st.primary.tension}</span></div>`);
  if (st.cap) cluster.push(`<div class="action-caption">${st.cap}</div>`);
  if (!fight) cluster.push(`<button type="button" class="dredge-btn ${st.dredgeOff ? 'is-disabled' : ''}" data-act="dredge" aria-label="${st.dredgeOff ? 'Reel in to clear your line.' : 'Dredge. Finds a Dredge find for Tide Marks.'}" ${st.dredgeOff ? 'disabled' : ''}>${icon('dredge')}<span>Dredge</span></button>`);
  cluster.push(primaryBtn(st.primary));
  const wallet = fight
    ? `<div class="wallet-chip is-static"><span class="wallet-l1">Warden 27 <span class="rank-chev" aria-hidden="true">▲▲</span></span><span class="wallet-l2">${money(WATCH.cash)}</span></div>`
    : `<button type="button" class="wallet-chip" data-act="go" data-screen="S8" data-state="docked" data-tab="sell" aria-label="Cash: ${money(WATCH.cash)}. Open Quartermaster's Table."><span class="wallet-l1">Warden 27 <span class="rank-chev" aria-hidden="true">▲▲</span></span><span class="wallet-l2">${money(WATCH.cash)}</span></button>`;
  const holdChip = fight
    ? `<div class="hold-chip is-static ${hp.full ? 'is-full' : ''}"><span class="hold-cap">${hp.full ? 'Full' : 'Hold'}</span><span class="hold-bar" aria-hidden="true"><i style="width:${hp.pct}%"></i></span><span class="hold-val">${hp.hold}/${hp.cap}</span></div>`
    : `<button type="button" class="hold-chip ${hp.full ? 'is-full' : ''}" data-act="go" data-screen="S8" data-state="docked" data-tab="sell" aria-label="Hold: ${hp.hold} of ${hp.cap} fish. Open Quartermaster's Table."><span class="hold-cap">${hp.full ? 'Full' : 'Hold'}</span><span class="hold-bar" aria-hidden="true"><i style="width:${hp.pct}%"></i></span><span class="hold-val">${hp.hold}/${hp.cap}</span></button>`;
  return `
  <div class="hud hud--phone">
    <div class="hud-top">
      <div class="hud-left">
        ${wallet}${holdChip}
        <button type="button" class="mini-chart-chip" data-act="go" data-screen="S4" data-state="open" aria-label="Open chart. Wake 2,140 m northeast.">${miniChartSVG('chip')}<span class="chip-dist">2.1k NE</span></button>
      </div>
      <div class="hud-center">
        ${fight ? `<div class="dial ${st.dialCls || ''}" role="timer" aria-label="Tide Dial: ${dialLabel}">${dialInner}</div>` : `<button type="button" class="dial ${st.dialCls || ''}" data-act="go" data-screen="S5" data-state="${dialState}" role="timer" aria-label="Tide Dial: ${dialLabel} Open Tide Forecast." aria-haspopup="dialog" aria-keyshortcuts="V">${dialInner}</button>`}
        <div class="dial-phase ${st.phaseCls || ''}">${esc(st.phase)}</div>
        ${fight ? ticketChip(st, true) : ticketChip(st, false, cfg.expandedTicket)}
        ${cfg.crowd || ''}
      </div>
      <div class="hud-right">
        <button type="button" class="hud-icon" data-act="go" data-screen="S3" data-state="default" aria-label="How to play and tips">?</button>
        <button type="button" class="hud-icon" data-act="go" data-screen="S12" data-state="default" aria-label="Settings &amp; Help">${icon('settings')}</button>
      </div>
    </div>
    ${hint ? `<div class="hint-pill">${icon(st.hintIcon || 'info')}<span>${esc(hint)}</span></div>` : ''}
    ${st.orient ? orientCard(false, st) : ''}
    ${st.turnBanner ? `<div class="turn-banner">${icon('bell')}<span><b>The tide turns</b> — ${esc(st.turnBanner.replace('The tide turns — ', ''))}</span></div>` : ''}
    ${fight ? '' : wakeTag(st)}
    <div class="nameplate">Warden 27 <span class="rank-chev" aria-hidden="true">▲▲</span></div>
    ${st.art === 'line' || st.art === 'bite' ? bobber(st.art === 'bite', false) : ''}
    ${cfg.ribbon || ''}
    ${fight ? cfg.fightHtml : ''}
    <div class="action-cluster">${cluster.join('')}</div>
    ${fight ? cfg.progressHtml : ''}
    <div class="radio-strip" aria-hidden="true"><b>Radio</b><span>${esc(radioLine(st).replace(/^Tide Bulletin · /, ''))}</span></div>
    <div class="stick-zone" aria-hidden="true"><div class="stick-base"><div class="stick-knob"></div></div><span class="stick-label">Sail</span></div>
    <nav class="bottom-nav" aria-label="Destinations">
      ${nav.map(([screen, state, label, ic, badge]) => `<button type="button" class="nav-dest" data-act="go" data-screen="${screen}" data-state="${state}" aria-label="${label}${badge ? ' (new stamp)' : ''}">${icon(ic)}<span>${label}</span>${badge ? '<span class="nav-badge" aria-hidden="true"></span>' : ''}</button>`).join('')}
    </nav>
  </div>`;
}

function nextTitanShort(hush, st, time) {
  if (hush) return 'Old Perigee in 0:07';
  if (st.turnBanner) return 'The Comma in 0:50';
  return `Old Perigee in ${time}`;
}

function desktopHud(st, cfg) {
  const hp = holdPieces(st), hush = st.wake === 'hush', hint = st.hint ? st.hint.desktop : null;
  const fight = !!cfg.fight;
  const time = st.sec >= 60 ? '1:00' : `0:${String(st.sec).padStart(2, '0')}`;
  const nav = [['S4', 'open', 'Chart', 'chart'], ['S9', 'titans', 'Log', 'book'], ['S8', 'docked', 'Table', 'table'], ['S11', 'feed', 'Radio', 'radio']];
  const cluster = [];
  if (!fight && st.primary.arc != null) cluster.push(`<div class="tension-pill ${st.primary.tension === 'Snapping!' ? 'is-danger' : st.primary.tension === 'Slack' ? 'is-slack' : ''}"><span class="tp-shape" aria-hidden="true"></span><span class="tp-k">Line</span><span class="tp-state" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(st.primary.arc * 100)}" aria-valuetext="Tension: ${st.primary.tension}" aria-label="Line tension">${st.primary.tension}</span></div>`);
  if (!fight && st.cap) cluster.push(`<div class="action-caption">${st.cap}</div>`);
  if (!fight) cluster.push(`<button type="button" class="dredge-btn ${st.dredgeOff ? 'is-disabled' : ''}" data-act="dredge" aria-label="${st.dredgeOff ? 'Reel in to clear your line.' : 'Dredge. Finds a Dredge find for Tide Marks.'}" ${st.dredgeOff ? 'disabled' : ''}>${icon('dredge')}<span>Dredge</span></button>`);
  cluster.push(primaryBtn(st.primary));
  const keys = hush
    ? [['T', 'Dredge'], ['V', 'Forecast'], ['M', 'Chart'], ['Space', 'Cast (ordinary)']]
    : st.primary.label === 'Dock & sell' ? [['E', 'Dock & sell'], ['Space', 'Cast'], ['T', 'Dredge'], ['V', 'Forecast']]
    : st.primary.label === 'Set course' ? [['Space', 'Set course'], ['V', 'Forecast'], ['M', 'Chart'], ['T', 'Dredge']]
    : [['Space', st.primary.label === 'Reel in' ? 'Reel in' : st.primary.label], ['T', 'Dredge'], ['V', 'Forecast'], ['M', 'Chart'], ['E', 'Dock'], ['R', 'Radio']];
  const topLeft = `
      <div class="dtop-left">
        <div class="d-brand">${bureauSeal()}<div><b>Tides of Titans</b><span>Bureau of Titanology</span></div></div>
        <div class="d-station"><b>Siren Atoll · Station Three</b><span>${esc(WATCH.here)}</span></div>
        <div class="d-wallet is-static" aria-label="Cash: ${money(WATCH.cash)}"><span class="wl"><em>Warden 27 <span class="rank-chev">▲▲</span></em><b>${money(WATCH.cash)}</b></span></div>
        <div class="d-wallet is-static ${hp.full ? 'is-full' : ''}" aria-label="Hold: ${hp.hold} of ${hp.cap} fish"><span class="wl"><em>${hp.full ? 'Hold full' : 'Hold'}</em><b>${hp.hold}/${hp.cap}</b></span><span class="hold-bar" aria-hidden="true"><i style="width:${hp.pct}%"></i></span></div>
      </div>`;
  const topLeftLive = `
      <div class="dtop-left">
        <div class="d-brand">${bureauSeal()}<div><b>Tides of Titans</b><span>Bureau of Titanology</span></div></div>
        <div class="d-station"><b>Siren Atoll · Station Three</b><span>${esc(WATCH.here)}</span></div>
        <button type="button" class="d-wallet" data-act="go" data-screen="S8" data-state="docked" data-tab="sell" aria-label="Cash: ${money(WATCH.cash)}. Rank: ${WATCH.rank}. Open Quartermaster's Table."><span class="wl"><em>Warden 27 <span class="rank-chev">▲▲</span></em><b>${money(WATCH.cash)}</b></span></button>
        <button type="button" class="d-wallet ${hp.full ? 'is-full' : ''}" data-act="go" data-screen="S8" data-state="docked" data-tab="sell" aria-label="Hold: ${hp.hold} of ${hp.cap} fish. Open Quartermaster's Table."><span class="wl"><em>${hp.full ? 'Hold full' : 'Hold'}</em><b>${hp.hold}/${hp.cap}</b></span><span class="hold-bar" aria-hidden="true"><i style="width:${hp.pct}%"></i></span></button>
      </div>`;
  const dialEl = fight
    ? `<div class="d-dial" role="timer" aria-label="Tide Dial: ${st.sec} seconds to the turn."><span class="dial ${st.dialCls || ''}">${dialRing(st.sec, hush)}</span><span class="d-dial-time"><span class="big">${time}</span><span class="ph">${esc(st.phase)}</span></span><span class="d-dial-next"><b>Titan Tide</b><span>Now: The Commodore</span><span>Next: ${esc(nextTitanShort(hush, st, time))}</span></span></div>`
    : `<button type="button" class="d-dial" data-act="go" data-screen="S5" data-state="${hush ? 'hush' : 'open'}" aria-label="Tide Dial: ${st.sec >= 60 ? 'the tide turns' : st.sec + ' seconds to the turn'}. Open Tide Forecast." aria-keyshortcuts="V" aria-haspopup="dialog"><span class="dial ${st.dialCls || ''}">${dialRing(st.sec, hush)}</span><span class="d-dial-time"><span class="big">${time}</span><span class="ph">${esc(st.phase)}</span></span><span class="d-dial-next"><b>Titan Tide</b><span>Now: The Commodore</span><span>Next: ${esc(nextTitanShort(hush, st, time))}</span></span></button>`;
  return `
  <div class="hud hud--desktop">
    <header class="dtop">
      ${fight ? topLeft : topLeftLive}
      ${dialEl}
      <div class="dtop-right">
        ${nav.map(([screen, state, label, ic]) => `<button type="button" class="dnav-btn" data-act="go" data-screen="${screen}" data-state="${state}">${icon(ic)}<span>${label}</span></button>`).join('')}
        <span class="d-vr" aria-hidden="true"></span>
        <button type="button" class="hud-icon" data-act="go" data-screen="S3" data-state="default" aria-label="How to play and tips">?</button>
        <button type="button" class="hud-icon" data-act="go" data-screen="S12" data-state="default" aria-label="Settings &amp; Help">${icon('settings')}</button>
      </div>
    </header>
    <div class="d-under">${fight ? ticketChip(st, true) : ticketChip(st, false, cfg.expandedTicket)}${cfg.crowd || ''}</div>
    ${hint ? `<div class="hint-pill">${icon(st.hintIcon || 'info')}<span>${esc(hint)}</span></div>` : ''}
    ${st.orient ? orientCard(true, st) : ''}
    ${st.turnBanner ? `<div class="turn-banner turn-banner--desktop">${icon('bell')}<span><b>The tide turns</b> — ${esc(st.turnBanner.replace('The tide turns — ', ''))}</span></div>` : ''}
    ${fight ? '' : wakeTag(st)}
    <div class="nameplate">Warden 27 <span class="rank-chev" aria-hidden="true">▲▲</span></div>
    ${st.art === 'line' || st.art === 'bite' ? bobber(st.art === 'bite', true) : ''}
    ${cfg.ribbon || ''}
    ${fight ? cfg.fightHtml + cfg.readoutHtml : ''}
    <div class="action-cluster">${cluster.join('')}</div>
    <button type="button" class="minimap-card" data-act="go" data-screen="S4" data-state="open" aria-label="Open chart. Wake 2,140 m northeast.">
      <span class="minimap-head"><span>Chart · R-9</span><b>2.1k NE</b></span>${miniChartSVG('card')}
    </button>
    <div class="radio-dock">
      <button type="button" class="radio-strip--desktop" data-act="go" data-screen="S11" data-state="feed" aria-label="Open Radio. ${esc(radioLine(st))}">
        <span class="rs-text"><span class="rs-k">Tide Bulletin · ${time}</span><span class="rs-line">${esc(radioLine(st).replace(/^(Tide Bulletin|The tide turns) ·? ?/, ''))}</span></span>
        <span class="rs-key">Enter to chat</span>
      </button>
      <button type="button" class="hud-icon" data-act="sound" aria-label="Sound: on" aria-pressed="true">${icon('sound')}</button>
      <button type="button" class="hud-icon" data-act="describe" aria-label="Hear surroundings" aria-keyshortcuts="I">${icon('ear')}</button>
    </div>
    <div class="keyrow" aria-hidden="true">${keys.map(([k, l]) => `<span class="key-chip"><kbd>${esc(k)}</kbd>${esc(l)}</span>`).join('')}</div>
  </div>`;
}

export function worldScene(device, hudKey, cfg = {}) {
  const base = HUD_STATES[hudKey] || HUD_STATES.idle;
  const fight = !!cfg.fight;
  let scene = { ...base };
  let fightData = null;
  if (fight) {
    fightData = buildFight(device, cfg.fight);
    scene = {
      ...scene, sec: fightData.sec, ticket: fightData.ticket, primary: fightData.primary,
      cap: fightData.cap, hint: { phone: fightData.hint, desktop: fightData.hint }, wake: 'normal', art: null,
    };
  }
  const hush = !fight && (hudKey === 'hush' || !!cfg.forceHush);
  if (hush) { scene = { ...scene, phase: 'The Hush', phaseCls: 'is-hush', dialCls: 'is-hush', wake: 'hush', sec: 7, ticket: 'Books closed · 0:07', ticketCls: 'is-locked', ticketIcon: 'lock' }; }
  if (cfg.override) scene = { ...scene, ...cfg.override };
  const artCfg = fight ? fightData.art : {
    device, mode: hudKey === 'orient' ? 'orient' : (scene.art === 'docked' ? 'docked' : 'idle'), kind: scene.kind || 'grouper',
    state: hush ? 'hush' : 'idle', hideTopLabels: device === 'phone',
  };
  const hudCfg = fight ? {
    fight: true, crowd: fightData.crowd, fightHtml: fightData.fightHtml, progressHtml: fightData.progressHtml,
    readoutHtml: fightData.readoutHtml, expandedTicket: true,
  } : { expandedTicket: !!cfg.expandedTicket };
  if (cfg.ribbon) hudCfg.ribbon = catchRibbon(device, cfg.ribbon);
  const hud = device === 'desktop' ? desktopHud(scene, hudCfg) : phoneHud(scene, hudCfg);
  const overlays = [
    cfg.forecast ? forecastPop(device, cfg.forecast) : '',
    cfg.tag ? tagCard(device, cfg.tag) : '',
    cfg.extra || '',
  ].join('');
  const liveHint = fight && cliff(fightData) ? fightData.hint : scene.hint ? scene.hint[device] : '';
  return `<div class="scene scene--world" data-device="${device}" data-hud="${fight ? (hush ? 'hush' : 's6') : hudKey}" data-mode="${artCfg.mode}" data-state="${hush ? 'hush' : 'idle'}" data-fight="${fight ? '1' : '0'}">
    <canvas class="world-canvas" data-world-cfg='${esc(JSON.stringify(artCfg))}' role="img" aria-label="Fishing world view (visual). ${esc(worldSummary(hudKey, fight, hush))}"></canvas>
    ${hud}
    ${overlays}
    ${cfg.scrim ? '<div class="scrim" aria-hidden="true"></div>' : ''}
    ${cfg.overlay || ''}
    ${cfg.toast ? `<div class="toast-wrap"><div class="toast">${esc(cfg.toast)}</div></div>` : ''}
    <div class="sr-only" data-hint-live>${esc(liveHint)}</div>
    <div class="sr-only" id="world-summary">${esc(worldSummary(hudKey, fight, hush))} Cash $128. Tidebook: 20 chits of play money, no cash value.</div>
  </div>`;
}

function cliff(x) { return x && x.hint; }

function worldSummary(hudKey, fight, hush) {
  if (fight) return 'Titan hooked at the Wake. Hold Reel to raise the line; release to drop. 34 Wardens at the Wake.';
  if (hush) return 'The Hush. Books closed. 7 seconds to the turn. Wake at Siren Atoll is diving; regular fishing still works.';
  if (hudKey === 'docked') return 'Docked in range of Siren Atoll. Hold 3 of 6. Primary: Dock and sell.';
  if (hudKey === 'dockempty') return 'In range of Siren Atoll. Hold empty. Primary: Dock.';
  if (hudKey === 'holdfull') return 'Hold 6 of 6, full. Dock at Siren Atoll to sell.';
  if (hudKey === 'catch') return 'Catch logged. Open water, 42 seconds to the turn. Wake at Siren Atoll, 2,140 m northeast. Hold 4 of 6 fish.';
  return 'Open water, 37 seconds to the turn. Wake at Siren Atoll, 2,140 m northeast. 34 Wardens at the Wake. Hold 3 of 6.';
}

export function worldArtConfig(device, hudKey, cfg = {}) {
  if (cfg.fight) return buildFight(device, cfg.fight).art;
  const base = HUD_STATES[hudKey] || HUD_STATES.idle;
  if (hudKey === 'hush' || cfg.forceHush) return { device, mode: 'idle', kind: 'grouper', state: 'hush' };
  if (hudKey === 'docked') return { device, mode: 'docked', kind: 'grouper', state: 'idle' };
  if (hudKey === 'turn') return { device, mode: 'idle', kind: 'manta', state: 'idle' };
  return { device, mode: 'idle', kind: base.kind || 'grouper', state: 'idle' };
}
