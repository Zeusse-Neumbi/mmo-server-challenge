// S9 Captain's Log — Titans, Sea Life, Tidebook record, Stations.
import { icon } from './icons.js';
import { crest, titanMark } from './marks.js';
import { fishSvg } from '../../art/fish/render.js';
import { esc, money, fmtChits, fmtLb, fmtTide } from './dom.js';
import { surface, scrim, sheetClock, tierChip } from './surface.js';

const TABS = [['titans', 'Titans'], ['sealife', 'Sea Life'], ['tidebook', 'Tidebook'], ['stations', 'Stations']];
const STAMPS = [['Sighted', '1 tag'], ['Documented', '2 tags'], ['Certified', '3 tags']];
const ROMAN = ['I', 'II', 'III'];

function header(app) {
  const p = app.view.player, next = p.nextRank;
  const pct = next ? Math.min(100, Math.round((p.points / next.threshold) * 100)) : 100;
  const label = p.rankIndex >= 7 ? 'Keeper of the Almanac · Full Almanac' : next ? `Points: ${p.points} · Next rank at ${next.threshold} (${next.name})` : `Points: ${p.points}`;
  return `<div class="log-rank">
      <span class="rank-badge" aria-hidden="true">${'▲'.repeat(Math.max(0, Math.min(4, p.rankIndex)))}</span>
      <div class="rank-main"><b>${esc(p.callSign)}</b><span>${esc(p.rankName)} · ${p.stampsTotal} of ${p.stampsMax} stamps</span></div>
      <div class="log-stats"><span><em>Tide Marks</em><b>${Number(p.tideMarks).toLocaleString('en-US')}</b></span><span><em>Tide</em><b>${fmtTide(app.view.period)}</b></span></div>
    </div>
    <div class="log-progress"><div class="bar" role="meter" aria-valuemin="0" aria-valuemax="${next ? next.threshold : p.points}" aria-valuenow="${p.points}" aria-label="Rank progress: ${p.points} points"><i style="width:${pct}%"></i></div><span class="small muted">${label}</span></div>`;
}

function standingsBlock(app) {
  const st = app.client?.standings;
  if (!st) return `<section class="log-standings"><div class="zone-band"><b>Watch Standings · Top 5</b></div><p class="foot-note">Waiting for standings…</p></section>`;
  const rows = st.entries.map((e, i) => `<li class="standing-row"><span class="standing-pos">#${i + 1}</span><span class="rank-badge" aria-hidden="true">${'▲'.repeat(Math.max(0, Math.min(4, e.rankIndex)))}</span><span class="standing-name">${esc(e.callSign)}</span><span class="standing-meta">${e.stamps} stamps · ${e.points} pts · ${e.bestTitanWh ? fmtLb(e.bestTitanWh) + ' lb' : '—'}</span></li>`).join('');
  return `<section class="log-standings"><div class="zone-band"><b>Watch Standings · Top 5</b></div><ul class="standing-list">${rows}</ul><p class="foot-note">Your watch rank: #${st.yourRank} of ${st.totalWardens}</p></section>`;
}

function titansPane(app) {
  const p = app.view.player, filter = app.ui.logFilter || 'all';
  const chips = [['all', 'All'], ['stamped', 'Stamped'], ['unrecorded', 'Unrecorded']];
  const isSeen = (i) => {
    const landings = p.log.titanLandings[i] || 0, stamps = p.log.titanStamps[i] || [false, false, false];
    return !!(p.log.titanSighted && p.log.titanSighted[i]) || landings > 0 || stamps.some(Boolean);
  };
  const isStamped = (i) => (p.log.titanStamps[i] || [false, false, false]).some(Boolean);
  const matches = (i) => filter === 'stamped' ? isStamped(i) : filter === 'unrecorded' ? !isSeen(i) : true;
  const shown = app.data.titans.reduce((n, _t, i) => n + (matches(i) ? 1 : 0), 0);
  const countLabel = filter === 'all' ? 'Six residents. Three stamps each.' : `Showing ${shown} of 6.`;
  const cards = app.data.titans.map((t, i) => {
    const landings = p.log.titanLandings[i] || 0, stamps = p.log.titanStamps[i] || [false, false, false];
    const seen = isSeen(i);
    if (!matches(i)) return '';
    if (!seen) {
      return `<article class="titan-card is-unknown">
        <div class="titan-sil">${titanMark(t.art)}</div>
        <div class="titan-main"><div class="row row--between"><span class="dossier-kicker">${String(i + 1).padStart(2, '0')} · ${esc(t.creature)} · ${t.styles.length} phase${t.styles.length > 1 ? 's' : ''}</span><span class="tag">Unrecorded</span></div>
          <h3>Unrecorded</h3><p class="titan-hint">Surfaces on tide ${i + 1} of 6. Sight it at the Wake to learn its name.</p>
          <div class="mini-medals" aria-hidden="true"><span></span><span></span><span></span><em>0 of 3 stamps</em></div></div></article>`;
    }
    const pbH = p.log.titanBestWeightHundredths[i] || 0;
    const notes = t.fieldNotes || [];
    const noteList = [0, 1, 2].map((j) => {
      if (stamps[j]) return `<li class="fn is-open"><span class="fn-badge" aria-hidden="true">${ROMAN[j]}</span><p>${esc(notes[j] || '')}</p></li>`;
      return `<li class="fn is-locked"><span class="fn-badge" aria-hidden="true">${ROMAN[j]}</span><p><b>Field Note ${ROMAN[j]}</b> unlocks with the ${STAMPS[j][0]} stamp.</p></li>`;
    }).join('');
    const medals = STAMPS.map(([name, req], j) => {
      const stamp = (app.data.gameplay.stamps || [])[j] || { bonusCents: 0 };
      return `<div class="medal ${stamps[j] ? 'is-earned' : 'is-empty'}"><span class="medal-ring" aria-hidden="true"><span class="medal-pip"></span></span><b>${name}</b><span>${stamps[j] ? '+' + money(stamp.bonusCents) : req + ' · Not yet'}</span></div>`;
    }).join('');
    const base = t.baseBountyCents;
    return `<article class="titan-card is-known">
      <div class="titan-head"><div class="titan-plate">${titanMark(t.art)}</div><div class="titan-title"><span class="dossier-kicker">${String(i + 1).padStart(2, '0')} · ${esc(t.creature)} · ${t.styles.length} phase${t.styles.length > 1 ? 's' : ''}</span><h3>${esc(t.name)}</h3><span class="titan-style">${t.styles.map((s) => esc(s)).join(' → ')} · ${esc(t.pronouns)}</span></div></div>
      <div class="medals" aria-label="Stamps for ${esc(t.name)}">${medals}</div>
      <div class="titan-pb"><span>Personal best</span><b>${pbH ? fmtLb(pbH) + ' lb' : '—'}</b><em>${landings} landing${landings === 1 ? '' : 's'}</em></div>
      <ul class="fn-list">${noteList}</ul>
      <p class="titan-bounty">Ordinary ×1.0 ${money(base)} · Trophy ×1.5 ${money(Math.round(base * 1.5))} · Record ×3.0 ${money(base * 3)}</p>
      <p class="titan-hint">“${esc(t.tagRemark)}”</p></article>`;
  }).join('');
  return `<div class="log-toolbar"><span class="log-count">${countLabel}</span><div class="filter-chips" role="group" aria-label="Filter Titans">${chips.map(([k, l]) => `<button type="button" class="chip-btn" data-act="log-filter" data-fkey="log-f-${k}" data-filter="${k}" aria-pressed="${filter === k}">${l}</button>`).join('')}</div></div>
    <div class="titan-list">${cards || `<p class="filter-empty">No entries match these filters. <button type="button" class="link-btn" data-act="log-filter" data-fkey="log-f-all" data-filter="all">Clear filters</button></p>`}</div>
    <p class="foot-note log-lore">Stamps unlock field notes. A space is kept for the Sixty, a seasonal stamp not yet awarded.</p>`;
}

const fishArtCache = new Map();
function fishArt(name, silhouette) {
  const key = `${name}|${silhouette ? 'sil' : 'full'}`;
  if (fishArtCache.has(key)) return fishArtCache.get(key);
  let art;
  try { art = fishSvg(name, { width: 36, silhouette }); } catch (e) { art = icon('fish'); }
  fishArtCache.set(key, art);
  return art;
}

function sealifePane(app) {
  const log = app.view.player.log, launch = app.view.player.launchLevel;
  const zoneName = [0, 1, 2];
  return `<div class="log-toolbar"><span class="log-count">Sea Life · 23 species across three zones. ${log.seenCount} of 23 recorded.</span></div>
    ${log.byZone.map((z) => {
      const sps = app.data.species.species.filter((s) => s.zone === z.id);
      const locked = z.id > launch;
      const lockTxt = z.id === 1 ? 'Opens with the Bay Survey Launch' : 'Opens with the Offshore Cruiser';
      const rows = sps.map((sp) => {
        const seen = !!log.seen[sp.id];
        if (!seen) return `<li class="sl-row is-unseen"><span class="fish-plate is-sil" aria-hidden="true">${fishArt(sp.name, true)}</span><div class="sl-main"><b>Not yet recorded</b><span class="sl-hint">${locked ? lockTxt + '.' : 'Cast in ' + esc(z.name) + ' to record it.'}</span></div></li>`;
        const rar = app.data.species.rarities[sp.rarity] || app.data.species.rarities[0];
        const priceTxt = sp.price == null ? 'Release · $1/lb bounty' : '$' + Number(sp.price).toFixed(2) + '/lb';
        return `<li class="sl-row is-seen"><span class="fish-plate">${fishArt(sp.name, false)}</span><div class="sl-main"><b>${esc(sp.name)}</b>${tierChip(rar.name)}</div><div class="sl-meta"><span>${sp.typicalLo}–${sp.typicalHi} lb typical</span><span>${priceTxt} · PB ${log.personalBest[sp.id] ? fmtLb(log.personalBest[sp.id]) + ' lb' : '—'} · ×${log.speciesCounts[sp.id] || 0}</span></div></li>`;
      }).join('');
      return `<section class="zone-block"><div class="zone-band"><div class="row row--between"><b>${esc(z.name)}</b><span class="row" style="gap:6px"><span class="mono small">${z.seen} of ${z.total} recorded</span>${z.complete ? `<span class="stamp zone-stamp">Zone complete · +${money(z.rewardCents)}</span>` : ''}</span></div>
        <div class="zone-progress"><div class="bar" role="meter" aria-valuemin="0" aria-valuemax="${z.total}" aria-valuenow="${z.seen}" aria-label="${esc(z.name)}: ${z.seen} of ${z.total} recorded"><i style="width:${Math.round((z.seen / z.total) * 100)}%"></i></div><span>${z.complete ? `Recorded${z.completePaid ? ' · reward paid' : ''}` : `Reward on completion: ${money(z.rewardCents)}`}</span></div></div>
        <ul class="sl-list">${rows}</ul></section>`;
    }).join('')}`;
}

function tidebookPane(app) {
  const s = app.view.tidebook.session, best = s.bestCall, staked = app.view.tidebook.stakedShown ?? s.stakedChits;
  return `<div class="log-toolbar"><span class="log-count">Tidebook · Your calls this watch.</span><button type="button" class="chip-btn" data-act="log-open-tidebook" data-fkey="log-open-tidebook">Open Tidebook slip</button></div>
    <div class="tb-stat-grid">
      <div><em>Called right</em><b>${s.wins}</b></div><div><em>Missed</em><b>${s.losses}</b></div><div><em>Net chits</em><b>${s.netTenths >= 0 ? '+' : ''}${fmtChits(s.netTenths)}</b></div>
      <div><em>Best call</em><b>${best ? esc((app.data.atolls[best.atoll] || {}).name || 'Atoll') + ' · ' + Number(best.multiplier).toFixed(2) + '×' : 'Yet to call'}</b></div>
      <div><em>Streak</em><b>${s.streak} · best ${s.bestStreak}</b></div><div><em>Staked this session</em><b>${staked} chits</b></div>
    </div>
    <p class="foot-note">${s.settled ? `${s.settled} slip${s.settled === 1 ? '' : 's'} settled this watch. ` : 'Your first slip is on the Bureau. '}Chits are play money with no cash value.</p>
    <div class="explain-card"><b>How the tide decides</b><p>Two to four atolls are in reach each tide. The odds come from the reef’s geometry, not the crowd. The Pool returns 95%; 5% keeps the lamps lit. Chits have no cash value.</p><p class="small muted">Crowd picks only — the reef’s geometry sets the odds.</p></div>
    <div class="zone-band" style="margin-top:14px"><div class="row row--between"><b>Landing Book</b><span class="mono small">Called right ${s.wins}×</span></div></div>
    <ul class="landing-list">${app.data.atolls.map((a) => { const n = s.landingBook[a.index] || 0; return `<li class="landing-row ${n ? 'is-called' : ''}"><span class="crest-mini">${crest(a.crest)}</span><span class="landing-name">${esc(a.name)}</span><span class="landing-state">${n ? icon('check', 'ic ic--xs') + ' Called right ' + n + '×' : 'Yet to call'}</span></li>`; }).join('')}</ul>`;
}

function stationsPane(app) {
  const v = app.view.player, visited = v.stationsVisited, count = visited.filter(Boolean).length;
  const visitedTide = v.stationsVisitedTide || [];
  return `<div class="log-toolbar"><span class="log-count">Stations · Sixteen atolls. Sixteen files. ${count} of 16 visited.</span></div>
    <div class="station-list">${app.data.atolls.map((a) => `<article class="station-card ${visited[a.index] ? 'is-visited' : ''}">
      <div class="station-head"><span class="crest-plate">${crest(a.crest)}</span><div class="station-title"><span class="dossier-kicker">${esc(a.station.toUpperCase())} · STATION ${String(a.index + 1).padStart(2, '0')}</span><h3>${esc(a.name)}</h3><span class="small muted">“${esc(a.local)}”</span></div><span class="tag ${visited[a.index] ? 'tag--kelp' : ''}">${visited[a.index] ? 'Visited' : 'Not yet visited'}</span></div>
      ${visited[a.index] ? `<p class="station-dossier">${esc(a.dossier[0])}</p><p class="station-dossier">${esc(a.dossier[1])}</p><p class="station-perk">Dossier opened · Tide ${fmtTide(visitedTide[a.index] >= 0 && visitedTide[a.index] != null ? visitedTide[a.index] : app.view.period)} · first visit +$15</p>` : `<p class="station-heard">“${esc(a.heard)}”</p><p class="station-perk">Visit within 140 m to open the dossier (+$15).</p>`}
    </article>`).join('')}</div>`;
}

export function render(app, sheet) {
  const device = app.layout === 'desktop' ? 'desktop' : 'phone';
  const tab = ['titans', 'sealife', 'tidebook', 'stations'].includes(sheet.tab) ? sheet.tab : 'titans';
  let pane; let body;
  if (tab === 'titans') pane = titansPane(app); else if (tab === 'sealife') pane = sealifePane(app); else if (tab === 'tidebook') pane = tidebookPane(app); else pane = stationsPane(app);
  const tabs = `<div class="log-tabs" role="tablist" aria-label="Captain’s Log tabs">${TABS.map(([k, l]) => `<button type="button" role="tab" class="log-tab" id="log-tab-${k}" data-act="log-tab" data-fkey="log-tab-${k}" data-tab="${k}" aria-selected="${tab === k}">${l}</button>`).join('')}</div>`;
  body = `${header(app)}${standingsBlock(app)}${tabs}<div class="log-panel" role="tabpanel" aria-labelledby="log-tab-${tab}">${pane}</div>`;
  return scrim() + surface(device, {
    label: 'Captain’s Log', kicker: 'Bureau of Titanology · L-1', title: 'Captain’s Log', cls: 'sheet--page',
    chip: sheetClock(app), body,
  });
}

export const actions = {
  'log-tab': (app, el) => { if (app.sheet) app.sheet.tab = el.dataset.tab; },
  'log-filter': (app, el) => { app.ui.logFilter = el.dataset.filter || 'all'; },
  'log-open-tidebook': (app) => app.openSheet('tidebook', {}),
};
