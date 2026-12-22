// S4 Archipelago Chart, S13 Session/connection states, S15 Supply Crate opener.
import { icon } from './icons.js';
import { ATOLLS, PICK_CARDS } from './data.js';
import { esc } from './util.js';
import { worldScene } from './hud.js';
import { tideChip, clockChip, tierChip } from './chrome.js';
import { chartSVG, CHART_POS } from './chart.js';

function legendList() {
  return `<ul class="legend-list">
    <li><span class="lg-glyph lg-wake" aria-hidden="true"></span> Wake · The Commodore</li>
    <li><span class="lg-glyph lg-you" aria-hidden="true">▲</span> You</li>
    <li><span class="lg-glyph lg-warden" aria-hidden="true"></span> Warden</li>
    <li><span class="lg-glyph lg-station" aria-hidden="true">3</span> Station · numbered medallion</li>
    <li><span class="lg-glyph lg-vis" aria-hidden="true">1</span> Visited</li>
    <li><span class="lg-glyph lg-unvis" aria-hidden="true">9</span> Not yet visited</li>
    <li><span class="lg-glyph lg-range" aria-hidden="true"></span> 200 m Wake · 250 m crowd · 140 m dock</li>
  </ul>`;
}

function buildChart(device, mode, ui) {
  const selName = ui.chartSel || 'Siren Atoll';
  const sel = ATOLLS.find((a) => a.name === selName) || ATOLLS[2];
  const zoom = ui.chartZoom || 1;
  const hits = ATOLLS.map((a) => {
    const p = CHART_POS[a.n];
    const x = (p.x / 720) * 100, y = (p.y / 560) * 100;
    const dist = a.n === 3 ? '2,140 m, northeast' : a.n === 1 ? '420 m, southwest' : 'station order';
    return `<button type="button" class="atoll-hit ${a.name === sel.name ? 'is-sel' : ''}" style="left:${x}%;top:${y}%" data-act="chart-sel" data-atoll="${esc(a.name)}" aria-label="${esc(a.name)}, ${esc(a.station)}, ${dist}. Select for details." aria-pressed="${a.name === sel.name}"></button>`;
  }).join('');
  const zoomRow = `<div class="chart-tools-row" role="group" aria-label="Chart controls">
      <span class="chart-tools-label">Chart controls</span>
      <button type="button" class="chart-tool" data-act="chart-zoom" data-z="out" aria-label="Zoom out">−</button>
      <button type="button" class="chart-tool" data-act="chart-zoom" data-z="in" aria-label="Zoom in">+</button>
      <button type="button" class="chart-tool" data-act="chart-zoom" data-z="fit" aria-label="Fit all">Fit all</button>
      <button type="button" class="chart-tool" data-act="chart-zoom" data-z="me" aria-label="Centre on me">Centre on me</button>
    </div>`;
  const mapHtml = `<div class="chart-map-col">
      ${zoomRow}
      <div class="chart-map-wrap">
        <div class="chart-zoom-layer" style="--z:${zoom}">${chartSVG(mode, device !== 'desktop')}${hits}</div>
        ${mode === 'error' ? `<div class="chart-error almanac"><span class="err-glyph">${icon('alert', 'ic ic--lg')}</span><h3>Chart didn’t load.</h3><p>The rest of the watch continues. Retry the chart plate.</p><button type="button" class="btn btn--primary" data-act="go" data-screen="S4" data-state="open">Retry</button></div>` : ''}
      </div>
    </div>`;
  const selected = `<div class="chart-selected">
      <div class="cs-main"><span class="dossier-kicker">Selected station · REF ${String(sel.n).padStart(2, '0')}/09</span><b>${esc(sel.name)} · ${esc(sel.station)}</b><span>${sel.n === 3 ? '2,140 m · northeast · Wake' : sel.n === 1 ? '420 m · southwest · your station' : 'Station order · 2 to 4 atolls in reach each tide'}</span></div>
      <button type="button" class="btn btn--primary" data-act="set-course" data-atoll="${esc(sel.name)}">Set course</button>
    </div>`;
  const nearest = `<p class="chart-nearest">${icon('pin', 'ic ic--sm')} <span>Nearest station: Coral Keys · 420 m · ${mode === 'hush' ? 'Wake dashed: Titan diving — tide turns in 0:07' : 'Wake at Siren Atoll · 2,140 m northeast'}</span></p>`;
  const candidateLine = mode === 'hush' ? '' : `<p class="chart-cands"><b>Tidebook candidate arcs:</b> Siren Atoll 38% · 2.50× &nbsp;·&nbsp; Tidebreaker 34% · 2.79× &nbsp;·&nbsp; Coral Keys 28% · 3.39×</p>`;
  const chip = mode === 'hush' ? clockChip('0:07', 'The Hush', true) : clockChip('0:32', 'Open water');
  const close = `<button type="button" class="icon-btn" data-act="go" data-screen="S2" data-state="idle" aria-label="Close Chart">${icon('close')}</button>`;
  const hidden = `<p class="sr-only">You are in Reef Shallows near Coral Keys. Wake at Siren Atoll, 2,140 m northeast. Nearest station Coral Keys, 420 m. Tidebook candidates: Siren Atoll 38%, Tidebreaker 34%, Coral Keys 28%.</p>`;
  if (device === 'desktop') {
    return `<section class="chart-dialog almanac grain" role="dialog" aria-modal="true" aria-label="Archipelago Chart">
      <header class="chart-head">
        <div><div class="sh-kicker">Chart R-9 · Tide 4,104</div><h2 class="sh-title" style="font-size:28px">Archipelago Chart</h2></div>
        <div class="sheet-head-r">${chip}${close}</div>
      </header>
      <div class="chart-body">
        ${mapHtml}
        <aside class="chart-side">
          <div class="chart-side-block"><div class="kicker">Legend</div>${legendList()}</div>
          ${nearest}
          ${selected}
          ${candidateLine}
          <p class="chart-hint">Select an atoll marker or use Tab + Enter. Set course closes the chart and auto-sails at cruising speed; cancel with the stick, a new pin, arrival or opening a sheet.</p>
          ${hidden}
        </aside>
      </div>
    </section>`;
  }
  return `<section class="page-full almanac grain chart-page" role="dialog" aria-modal="true" aria-label="Archipelago Chart">
    <header class="chart-head chart-head--phone">
      <div class="sh-top"><div class="row" style="gap:8px;min-width:0"><button type="button" class="icon-btn" data-act="go" data-screen="S2" data-state="idle" aria-label="Close Chart">${icon('close')}</button><div style="min-width:0"><div class="sh-kicker">Chart R-9 · Tide 4,104</div><h2 class="sh-title" style="font-size:21px">Archipelago Chart</h2></div></div></div>
      <div class="sh-meta">${mode === 'hush' ? clockChip('0:07', 'The Hush', true) : clockChip('0:32', 'Open water')}</div>
    </header>
    <div class="chart-page-body">
      ${mapHtml}
      <div class="chart-tray">
        ${nearest}
        ${selected}
        ${candidateLine}
        <p class="chart-hint">Set course auto-sails at cruising speed; cancel with the stick, a new pin, arrival or opening a sheet.</p>
        <div class="chart-legend-tray"><div class="kicker">Legend</div>${legendList()}</div>
        ${hidden}
      </div>
    </div>
  </section>`;
}

export function renderS4(device, stateKey, ui) {
  const mode = ['open', 'hush', 'error'].includes(stateKey) ? stateKey : 'open';
  return worldScene(device, mode === 'hush' ? 'hush' : 'idle', { scrim: true, overlay: buildChart(device, mode, ui) });
}

// ── S13 ────────────────────────────────────────────────────────────────
function sessCard(inner, label) {
  return `<div class="sess-wrap"><section class="sess-card almanac grain" role="alertdialog" aria-modal="true" aria-labelledby="sess-title" aria-label="${label}">${inner}</section></div>`;
}

export function renderS13(device, stateKey, ui) {
  const key = ['reconnecting', 'back', 'lost', 'loaderror'].includes(stateKey) ? stateKey : 'reconnecting';
  if (key === 'back') {
    return worldScene(device, 'idle', { toast: 'Back on the air.' });
  }
  if (key === 'loaderror') {
    return worldScene(device, 'idle', {
      scrim: true,
      extra: sessCard(`<div class="sess-glyph">${icon('alert', 'ic ic--lg')}</div>
        <div class="kicker">Station One · Tide desk</div>
        <h2 id="sess-title">No answer from Station One.</h2>
        <p>Check your connection and try again.</p>
        <div class="sess-actions"><button type="button" class="btn btn--primary btn--lg btn--block" data-act="go" data-screen="S0" data-state="loading">Try again</button>
        <button type="button" class="btn btn--ghost btn--block" data-act="s0-check">Check connection</button></div>`, 'Loading error'),
    });
  }
  if (key === 'lost') {
    return worldScene(device, 'hush', {
      scrim: true,
      extra: sessCard(`<div class="sess-glyph">${icon('radio', 'ic ic--lg')}</div>
        <div class="kicker">Session ended</div>
        <h2 id="sess-title">This watch has ended.</h2>
        <p>Sessions live in memory, so this watch cannot be rejoined.</p>
        <div class="sess-cols">
          <div class="kept"><h4>Kept</h4><ul><li>Call sign</li><li>Settings</li><li>Orientation tips</li></ul></div>
          <div class="lost"><h4>Lost</h4><ul><li>Cash, hold, launches</li><li>Captain’s Log, stamps, rank</li><li>Tide Marks</li><li>Tidebook record, balance, slip</li></ul></div>
        </div>
        <div class="sess-actions">
          <button type="button" class="btn btn--primary btn--lg btn--block" data-act="s13-fresh">Start a fresh watch</button>
          <details class="sess-details"><summary>How sessions work</summary><p>Sessions live in memory. Refreshing or closing ends the watch. Only call sign, settings and orientation tips are kept. A fresh watch starts with 20 chits, an empty hold and a clean Log.</p></details>
        </div>`, 'Session ended'),
    });
  }
  return worldScene(device, 'idle', {
    scrim: true,
    extra: sessCard(`<div class="sess-glyph">${icon('radio', 'ic ic--lg')}</div>
      <div class="kicker">Connection lost</div>
      <h2 id="sess-title">Reconnecting… 3 s</h2>
      <p>Connection lost. Reconnecting. The sea holds its place for three seconds.</p>
      <div class="sess-bar" role="progressbar" aria-valuemin="0" aria-valuemax="3" aria-valuenow="1" aria-label="Reconnecting"><i style="width:38%"></i></div>
      <p class="helper">If the line does not answer, this watch ends; only call sign, settings and tips are kept.</p>`, 'Reconnecting'),
  });
}

// ── S15 Pick-One ──────────────────────────────────────────────────────
export function renderS15(device, stateKey, ui) {
  const selected = stateKey === 'selected' ? (ui.pickSel || 'lure') : (ui.pickSel || null);
  const icons = { reel: 'reel', lure: 'fish', rod: 'rod' };
  const cards = PICK_CARDS.map((c, i) => {
    const on = selected === c.key;
    const label = `${c.tier}. ${c.name} plus ${c.boost} percent. ${c.desc}${on ? ' Selected.' : ''}`;
    return `<button type="button" class="pick-card" data-act="pick-card" data-key="${c.key}" aria-pressed="${on}" aria-label="${esc(label)}">
      <span class="pick-mark" aria-hidden="true">${icon(icons[c.key] || 'crate', 'ic ic--lg')}</span>
      <span class="pick-info">
        <span class="pick-tier tier-${c.tier.toLowerCase()}">${tierChip(c.tier)}</span>
        <span class="pick-name">${esc(c.name)} <b>+${c.boost}%</b></span>
        <span class="pick-desc">${esc(c.desc)}</span>
      </span>
      <span class="pick-sel">${icon('check', 'ic ic--xs')} Selected</span>
      <span class="pick-check" aria-hidden="true">${icon('check', 'ic ic--sm')}</span>
    </button>`;
  }).join('');
  const selCard = PICK_CARDS.find((c) => c.key === selected);
  const keepLabel = selCard ? `Keep ${selCard.name} +${selCard.boost}%` : 'Keep one upgrade';
  const modal = `<section class="pick-modal pick-modal--${device} almanac grain" role="dialog" aria-modal="true" aria-labelledby="pick-title" aria-describedby="pick-inst">
      <header class="pick-head">
        <div class="sh-kicker">Supply Crate · Tackle Tin</div>
        <h2 class="h1" id="pick-title">Open Supply Crate</h2>
        <div class="pick-meta">${clockChip('0:37', 'Open water')}<span class="tag tag--brass">Paid $10</span></div>
        <p class="pick-sub" id="pick-inst">Tackle Tin · Three field upgrades revealed.</p>
      </header>
      <div class="pick-body">${cards}</div>
      <footer class="pick-foot">
        <small>Choose one to keep. Your pick is final.</small>
        <button type="button" class="btn btn--primary btn--lg" data-act="pick-keep" ${selCard ? '' : 'disabled'}>${keepLabel}</button>
      </footer>
    </section>`;
  return worldScene(device, 'idle', { scrim: true, extra: modal });
}
