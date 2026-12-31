// S4 Archipelago Chart — live positions, Wake, candidates and Set course.
import { icon } from './icons.js';
import { crest } from './marks.js';
import { esc, fmtClock, fmtTide, wakeDiving } from './dom.js';
import { surface, scrim, sheetClock } from './surface.js';
import { nearestStation } from './hud.js';

const W = 10000, VBW = 720, VBH = 560;
const mx = (x) => (x / W) * VBW, my = (y) => (y / W) * VBH;
const COMP = (dx, dy) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360) / 45) % 8];
export const maxPan = (z) => Math.max(0, ((Number(z) || 1) - 1) / 2) * 100;
const clampPan = (x, z) => { const lim = maxPan(z); return Math.max(-lim, Math.min(lim, Number(x) || 0)); };

function mapSvg(app) {
  const v = app.view, p = v.player, hs = v.hotspot, diving = wakeDiving(v, app.data);
  const sel = app.sheet.sel;
  const cands = v.tidebook.candidates || [];
  const visited = p.stationsVisited;
  let s = `<svg class="chart-svg" viewBox="0 0 ${VBW} ${VBH}" role="img" aria-label="Archipelago chart of the Sixteen Reefs">
    <rect width="${VBW}" height="${VBH}" fill="#0F3540" rx="6"/>
    <g stroke="rgba(143,193,221,0.12)" stroke-width="1">${[1, 2, 3, 4, 5, 6, 7].map((i) => `<line x1="0" y1="${i * 70}" x2="${VBW}" y2="${i * 70}"/><line x1="${i * 90}" y1="0" x2="${i * 90}" y2="${VBH}"/>`).join('')}</g>
    <text x="16" y="24" fill="rgba(245,244,237,0.5)" font-family="IBM Plex Mono, monospace" font-size="10" letter-spacing="1.5">CHART R-16 · THE SIXTEEN REEFS · SURVEY 1956</text>
    <g>`;
  // candidate rays
  for (const c of cands) {
    const a = app.data.atolls[c.atoll];
    s += `<line x1="${mx(hs.x)}" y1="${my(hs.y)}" x2="${mx(a.cx)}" y2="${my(a.cy)}" stroke="${diving ? 'rgba(201,197,184,0.22)' : 'rgba(231,184,92,0.5)'}" stroke-width="1.3" stroke-dasharray="4 5"/>`;
  }
  // course / pin line
  const course = app.client && app.client.course, pin = app.client && app.client.pin;
  if (course) s += `<line x1="${mx(p.x)}" y1="${my(p.y)}" x2="${mx(course.x)}" y2="${my(course.y)}" stroke="#8FC1DD" stroke-width="1.6" stroke-dasharray="7 5"/>`;
  if (pin) s += `<circle cx="${mx(pin.x)}" cy="${my(pin.y)}" r="5" fill="#E7B85C" stroke="#141413" stroke-width="1.5"/>`;
  // atolls
  app.data.atolls.forEach((a, i) => {
    const x = mx(a.cx), y = my(a.cy), on = sel === i;
    s += `<g><circle cx="${x}" cy="${y}" r="${on ? 38 : 30}" fill="rgba(143,193,221,0.10)" stroke="${on ? '#E7B85C' : 'rgba(143,193,221,0.3)'}" stroke-width="${on ? 2 : 1}" ${on ? '' : 'stroke-dasharray="3 4"'}/>
      <circle cx="${x}" cy="${y}" r="13" fill="#D6C193" stroke="#8E7C58" stroke-width="1"/><circle cx="${x}" cy="${y}" r="6.5" fill="#1B6C79"/>
      <circle cx="${x}" cy="${y - 21}" r="9" fill="#141413" stroke="${visited[i] ? '#E7B85C' : '#8A867A'}" stroke-width="1.3"/>
      <text x="${x}" y="${y - 18}" text-anchor="middle" fill="${visited[i] ? '#E7B85C' : '#F5F4ED'}" font-family="IBM Plex Mono, monospace" font-size="9" font-weight="600">${i + 1}</text>
      <text x="${x}" y="${y + 35}" text-anchor="middle" fill="#F5F4ED" font-family="Public Sans, sans-serif" font-size="10" font-weight="600">${esc(a.name)}</text></g>`;
  });
  // candidate labels
  for (const c of cands) {
    const a = app.data.atolls[c.atoll];
    s += `<g><rect x="${mx(a.cx) - 21}" y="${my(a.cy) - 48}" width="42" height="16" rx="3" fill="#E7B85C"/><text x="${mx(a.cx)}" y="${my(a.cy) - 37}" text-anchor="middle" fill="#141413" font-family="IBM Plex Mono, monospace" font-size="9" font-weight="700">${c.percent}%</text></g>`;
  }
  // Wake
  const wx = mx(hs.x), wy = my(hs.y);
  s += `<g opacity="${diving ? 0.55 : 1}"><circle cx="${wx}" cy="${wy}" r="21" fill="none" stroke="${diving ? '#9A968A' : '#E7B85C'}" stroke-width="2" stroke-dasharray="${diving ? '3 5' : '6 4'}"/><circle cx="${wx}" cy="${wy}" r="12" fill="rgba(231,184,92,0.22)"/>
    <text x="${wx}" y="${wy - 27}" text-anchor="middle" fill="${diving ? '#C9C5B8' : '#E7B85C'}" font-family="IBM Plex Mono, monospace" font-size="9" font-weight="600">${diving ? 'THE HUSH' : 'WAKE · ' + esc(v.titan.name).toUpperCase()}</text></g>`;
  // player
  s += `<g><circle cx="${mx(p.x)}" cy="${my(p.y)}" r="8" fill="#F5F4ED" stroke="#141413" stroke-width="2"/><circle cx="${mx(p.x)}" cy="${my(p.y)}" r="2.5" fill="#E7B85C"/><text x="${mx(p.x) + 11}" y="${my(p.y) + 3}" fill="#F5F4ED" font-family="Public Sans, sans-serif" font-size="10" font-weight="600">You</text></g>
    </svg>`;
  return s;
}

function legend() {
  return `<ul class="legend-list"><li><span class="lg-glyph lg-wake" aria-hidden="true"></span> Wake · gold ring</li><li><span class="lg-glyph lg-you" aria-hidden="true">▲</span> You</li><li><span class="lg-glyph lg-warden" aria-hidden="true"></span> Warden fleet</li><li><span class="lg-glyph lg-station" aria-hidden="true">3</span> Station medallion</li><li><span class="lg-glyph lg-vis" aria-hidden="true">1</span> Visited</li><li><span class="lg-glyph lg-unvis" aria-hidden="true">9</span> Not yet visited</li><li><span class="lg-glyph lg-range" aria-hidden="true"></span> 200 m Wake (280 m cast) · 250 m crowd · 140 m dock</li></ul>`;
}

function info(app) {
  const v = app.view, p = v.player, hs = v.hotspot, diving = wakeDiving(v, app.data);
  const sel = app.sheet.sel != null ? app.sheet.sel : nearestStation(v, app.data.atolls).index;
  const a = app.data.atolls[sel] || app.data.atolls[0];
  const dist = Math.hypot(a.cx - p.x, a.cy - p.y), ang = COMP(a.cx - p.x, a.cy - p.y);
  const near = nearestStation(v, app.data.atolls);
  const cands = v.tidebook.candidates || [];
  return `<div class="chart-selected">
      <div class="cs-main"><span class="dossier-kicker">Selected station · REF ${String(sel + 1).padStart(2, '0')}/16</span><b>${esc(a.name)} · ${esc(a.station)}</b><span>${dist <= app.data.gameplay.world.dockRadius ? 'You are docked here' : `${Math.round(dist)} m ${ang} from you`}${v.player.stationsVisited[sel] ? ' · visited' : ' · not yet visited'}</span></div>
      <button type="button" class="btn btn--primary" data-act="chart-course" data-fkey="chart-course" data-atoll="${sel}">Set course</button>
    </div>
    <p class="chart-nearest">${icon('pin', 'ic ic--sm')} <span>Nearest station: ${esc(near.atoll.name)} · ${Math.round(near.dist)} m ${COMP(near.atoll.cx - p.x, near.atoll.cy - p.y)}. ${diving ? `The Hush — tide turns in <span data-live="turn">${fmtClock(v.secondsToTurn)}</span>.` : `Wake at ${esc(hs.atollName)} · ${esc(v.titan.name)} · ${v.wakeCrowd} Wardens.`}</span></p>
    <p class="chart-cands"><b>Tidebook candidates:</b> ${cands.length ? cands.map((c) => `${esc((app.data.atolls[c.atoll] || {}).name || '')} ${c.percent}% · ${Number(c.multiplier).toFixed(2)}×`).join(' · ') : '—'}</p>`;
}

function bodyHtml(app) {
  const v = app.view, z = app.sheet.zoom || 1;
  const lim = maxPan(z), px = clampPan(app.sheet.panX, z), py = clampPan(app.sheet.panY, z);
  const hits = app.data.atolls.map((a) => `<button type="button" class="atoll-hit ${app.sheet.sel === a.index ? 'is-sel' : ''}" style="left:${(a.cx / W) * 100}%;top:${(a.cy / W) * 100}%" data-act="chart-sel" data-fkey="chart-atoll-${a.index}" data-atoll="${a.index}" aria-label="${esc(a.name)}, ${esc(a.station)}. Select for details." aria-pressed="${app.sheet.sel === a.index}"></button>`).join('');
  const pan = `<div class="chart-pan-pad" role="group" aria-label="Pan chart"><button type="button" class="chart-tool" data-act="chart-pan" data-fkey="chart-pan-left" data-dx="-1" data-dy="0" aria-label="Pan left" ${px <= -lim ? 'disabled' : ''}>←</button><button type="button" class="chart-tool" data-act="chart-pan" data-fkey="chart-pan-up" data-dx="0" data-dy="-1" aria-label="Pan up" ${py <= -lim ? 'disabled' : ''}>↑</button><button type="button" class="chart-tool" data-act="chart-pan" data-fkey="chart-pan-down" data-dx="0" data-dy="1" aria-label="Pan down" ${py >= lim ? 'disabled' : ''}>↓</button><button type="button" class="chart-tool" data-act="chart-pan" data-fkey="chart-pan-right" data-dx="1" data-dy="0" aria-label="Pan right" ${px >= lim ? 'disabled' : ''}>→</button></div>`;
  const tools = `<div class="chart-tools-row" role="group" aria-label="Chart controls"><span class="chart-tools-label">Chart controls</span>${pan}<button type="button" class="chart-tool" data-act="chart-zoom" data-fkey="chart-zoom-out" data-z="out" aria-label="Zoom out" ${z <= 0.81 ? 'disabled' : ''}>−</button><button type="button" class="chart-tool" data-act="chart-zoom" data-fkey="chart-zoom-in" data-z="in" aria-label="Zoom in" ${z >= 2.19 ? 'disabled' : ''}>+</button><button type="button" class="chart-tool" data-act="chart-zoom" data-fkey="chart-zoom-fit" data-z="fit" aria-label="Fit all">Fit all</button><button type="button" class="chart-tool" data-act="chart-zoom" data-fkey="chart-zoom-me" data-z="me" aria-label="Centre on me">Centre on me</button></div>`;
  const map = `<div class="chart-map-col">${tools}<div class="chart-map-wrap"><div class="chart-zoom-layer" style="--z:${z};--px:${px}%;--py:${py}%">${mapSvg(app)}${hits}</div></div></div>`;
  const cands = v.tidebook.candidates || [];
  const candLine = `<p class="chart-cands"><b>Tidebook geometry:</b> ${v.phase === 'hush' ? 'Books closed for this tide.' : cands.map((c) => `${esc((app.data.atolls[c.atoll] || {}).name || '')} ${c.percent}% · pays ${Number(c.multiplier).toFixed(2)}×`).join(' · ')}</p>`;
  const hint = `<p class="chart-hint">Set course closes the chart and auto-sails at cruising speed; cancel with the stick, a new pin, arrival or opening a sheet. Pan: drag the chart or use the arrow controls. Zoom: use Chart controls.</p>`;
  const sr = `<p class="sr-only">You are in Reef zone. Wake at ${esc(v.hotspot.atollName)}. Nearest station ${esc(nearestStation(v, app.data.atolls).atoll.name)}.</p>`;
  return { map, candLine, hint, sr };
}

export function render(app, sheet) {
  const device = app.layout === 'desktop' ? 'desktop' : 'phone';
  const v = app.view, hush = v.phase === 'hush';
  const { map, candLine, hint, sr } = bodyHtml(app);
  const close = `<button type="button" class="icon-btn" data-act="close-sheet" data-fkey="sheet-close" aria-label="Close Chart">${icon('close')}</button>`;
  const legends = `<div class="chart-side-block"><div class="kicker">Legend</div>${legend()}</div>`;
  if (device === 'desktop') {
    return scrim() + `<section class="chart-dialog almanac grain" role="dialog" aria-modal="true" aria-label="Archipelago Chart">
      <header class="chart-head"><div><div class="sh-kicker">Chart R-16 · Tide ${fmtTide(v.period)}</div><h2 class="sh-title" tabindex="-1" data-fkey="sheet-title" data-autofocus>Archipelago Chart</h2></div><div class="sheet-head-r">${sheetClock(app)}${close}</div></header>
      <div class="chart-body">${map}<aside class="chart-side">${legends}${info(app)}${candLine}${hint}${sr}</aside></div></section>`;
  }
  return scrim() + `<section class="page-full almanac grain chart-page" role="dialog" aria-modal="true" aria-label="Archipelago Chart">
    <header class="chart-head chart-head--phone"><div class="sh-top"><div class="row" style="gap:8px;min-width:0"><button type="button" class="icon-btn" data-act="close-sheet" data-fkey="sheet-close" aria-label="Close Chart">${icon('close')}</button><div style="min-width:0"><div class="sh-kicker">Chart R-16 · Tide ${fmtTide(v.period)}</div><h2 class="sh-title" tabindex="-1" data-fkey="sheet-title">Archipelago Chart</h2></div></div></div><div class="sh-meta">${sheetClock(app)}<span class="mono small" data-live="phase-turn">${hush ? 'The Hush' : fmtClock(v.secondsToTurn) + ' to turn'}</span></div></header>
    <div class="chart-page-body">${map}<div class="chart-tray">${info(app)}${candLine}${hint}<div class="chart-legend-tray"><div class="kicker">Legend</div>${legend()}</div>${sr}</div></div></section>`;
}

export const actions = {
  'chart-sel': (app, el) => { if (app.sheet) app.sheet.sel = Number(el.dataset.atoll); },
  'chart-zoom': (app, el) => {
    if (!app.sheet) return;
    const s = app.sheet, z = el.dataset.z;
    if (z === 'in') s.zoom = Math.min(2.2, Math.round(((s.zoom || 1) + 0.2) * 10) / 10);
    else if (z === 'out') s.zoom = Math.max(0.8, Math.round(((s.zoom || 1) - 0.2) * 10) / 10);
    else if (z === 'fit') { s.zoom = 1; s.panX = 0; s.panY = 0; }
    else if (z === 'me') {
      const p = app.view.player;
      s.zoom = Math.max(1.8, s.zoom || 1);
      s.panX = clampPan((0.5 - p.x / W) * s.zoom * 100, s.zoom);
      s.panY = clampPan((0.5 - p.y / W) * s.zoom * 100, s.zoom);
      s.sel = nearestStation(app.view, app.data.atolls).index;
    }
    s.panX = clampPan(s.panX, s.zoom); s.panY = clampPan(s.panY, s.zoom);
  },
  'chart-pan': (app, el) => {
    if (!app.sheet) return;
    const s = app.sheet, z = s.zoom || 1;
    s.panX = clampPan((s.panX || 0) + Number(el.dataset.dx || 0) * 10, z); s.panY = clampPan((s.panY || 0) + Number(el.dataset.dy || 0) * 10, z);
  },
  'chart-course': (app, el) => {
    const idx = Number(el.dataset.atoll);
    const a = app.data.atolls[idx]; if (!a) return;
    app.client.setCourseAtoll(idx); app.closeSheet(); app.toast(`Course set — sailing to ${a.name}.`);
  },
};
