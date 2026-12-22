// S9 Captain's Log — four tabs on almanac paper (phone full page, desktop 420px rail).
import { icon } from './icons.js';
import { crest, titanMark } from './marks.js';
import { ATOLLS, TITANS, SEALIFE, WATCH } from './data.js';
import { esc } from './util.js';
import { worldScene } from './hud.js';
import { surface, clockChip, tierChip } from './chrome.js';

const TABS = [['titans', 'Titans', '1'], ['sealife', 'Sea Life', ''], ['tidebook', 'Tidebook', ''], ['stations', 'Stations', '']];
const RANK_CHEV = '▲▲';

function tabsBar(active) {
  return `<div class="log-tabs" role="tablist" aria-label="Captain's Log tabs">
    ${TABS.map(([k, l, badge]) => `<button type="button" role="tab" class="log-tab" id="log-tab-${k}" aria-selected="${active === k}" data-act="log-tab" data-tab="${k}">${l}${badge ? `<span class="tab-badge" aria-label="${badge} new item">${badge}</span>` : ''}</button>`).join('')}
  </div>`;
}

function logHeader() {
  return `<div class="log-rank">
    <span class="rank-badge" aria-hidden="true">${RANK_CHEV}</span>
    <div class="rank-main"><b>Warden 27</b><span>${esc(WATCH.rank)} · ${WATCH.stamps} of ${WATCH.stampsTotal} stamps</span></div>
    <div class="log-stats">
      <span><em>Tide Marks</em><b>${WATCH.marks}</b></span>
      <span><em>Session</em><b>${WATCH.sessionClock}</b></span>
    </div>
  </div>
  <div class="log-progress"><div class="bar" role="meter" aria-valuemin="0" aria-valuemax="7" aria-valuenow="${WATCH.points}" aria-label="Rank progress: ${WATCH.points} of 7 points to ${WATCH.nextRank.name}"><i style="width:${Math.round((WATCH.points / WATCH.nextRank.at) * 100)}%"></i></div><span class="small muted">Points: ${WATCH.points} · Next rank at ${WATCH.nextRank.at}</span></div>`;
}

function stampSlot(label, req, pay, earned, metal, detail) {
  return `<div class="medal ${earned ? 'is-earned metal-' + metal : 'is-empty'}">
    <span class="medal-ring" aria-hidden="true"><span class="medal-pip"></span></span>
    <b>${label}</b>
    <span>${earned ? `${pay} · ${req}` : `${req} · Not yet`}</span>
  </div>`;
}

function fieldNotes(t) {
  return `<ul class="fn-list">
    ${[0, 1, 2].map((i) => {
      const roman = ['I', 'II', 'III'][i];
      const open = t.notes[i] && (t.n === 1 ? i < 2 : i < 1);
      if (open) return `<li class="fn is-open"><span class="fn-badge" aria-hidden="true">${roman}</span><p>${esc(t.notes[i])}</p></li>`;
      const req = ['Sighted', 'Documented', 'Certified'][i];
      return `<li class="fn is-locked"><span class="fn-badge" aria-hidden="true">${roman}</span><p><b>Field Note ${roman}</b> unlocks with the ${req} stamp.</p></li>`;
    }).join('')}
  </ul>`;
}

function titanCard(t, filter) {
  const seen = t.key === 'commodore' || t.key === 'perigee' || t.key === 'comma';
  if (filter === 'stamped' && !seen) return '';
  if (filter === 'unrecorded' && seen) return '';
  if (!seen) {
    return `<article class="titan-card is-unknown">
      <div class="titan-sil">${titanMark(t.kind)}</div>
      <div class="titan-main">
        <div class="row row--between"><span class="dossier-kicker">${String(t.n).padStart(2, '0')} · ${t.form} · ${t.phases} phase${t.phases > 1 ? 's' : ''}</span><span class="tag">Unrecorded</span></div>
        <h3>Unrecorded</h3>
        <p class="titan-hint">Surfaces on tide ${t.tideOrder} of 6. Sight it at the Wake to learn its name.</p>
        <div class="mini-medals" aria-hidden="true"><span></span><span></span><span></span><em>0 of 3 stamps</em></div>
      </div>
    </article>`;
  }
  const earned = t.key === 'commodore' ? [true, true, false] : [true, false, false];
  const best = t.key === 'commodore' ? { w: '1,250 lb', n: 3 } : t.key === 'perigee' ? { w: '2,100 lb', n: 1 } : { w: '340 lb', n: 1 };
  const styleLine = t.styles.join(' → ');
  return `<article class="titan-card is-known ${t.key === 'commodore' ? 'is-new' : ''}">
    <div class="titan-head">
      <div class="titan-plate">${titanMark(t.kind)}</div>
      <div class="titan-title">
        <span class="dossier-kicker">${String(t.n).padStart(2, '0')} · ${t.form} · ${t.phases} phase${t.phases > 1 ? 's' : ''}</span>
        <h3>${esc(t.name)}</h3>
        <span class="titan-style">${styleLine}</span>
      </div>
    </div>
    <div class="medals" aria-label="Stamps for ${esc(t.name)}">
      ${stampSlot('Sighted', '1 tag', '+$25', earned[0], 'bronze')}
      ${stampSlot('Documented', '3 tags', '+$50', earned[1], 'silver')}
      ${stampSlot('Certified', '6 tags', '+$100', earned[2], 'gold')}
    </div>
    <div class="titan-pb"><span>Personal best</span><b>${best.w}</b><em>${best.n} landing${best.n > 1 ? 's' : ''}</em></div>
    ${fieldNotes(t)}
    <p class="titan-bounty">Ordinary ×1.0 $${t.base} · Trophy ×1.5 $${Math.round(t.base * 1.5)} · Record ×3.0 $${Math.round(t.base * 3)}</p>
  </article>`;
}

function titansPane(ui) {
  const f = ui.logFilter || 'all';
  const chips = [['all', 'All'], ['stamped', 'Stamped'], ['unrecorded', 'Unrecorded']];
  const cards = TITANS.map((t) => titanCard(t, f)).join('');
  return `<div class="log-toolbar">
      <span class="log-count">Six residents. Three stamps each.</span>
      <div class="filter-chips" role="group" aria-label="Filter Titans">${chips.map(([k, l]) => `<button type="button" class="chip-btn" data-act="log-filter" data-filter="${k}" aria-pressed="${f === k}">${l}</button>`).join('')}</div>
    </div>
    <div class="titan-list">${cards || '<p class="filter-empty">No entries match these filters. <button class="link-btn" data-act="log-filter" data-filter="all">Clear</button></p>'}</div>
    <p class="foot-note log-lore">A space is kept for the Sixty, a seasonal stamp not yet awarded.</p>`;
}

function sealifePane() {
  const totalAll = SEALIFE.reduce((n, z) => n + z.total, 0);
  const seenAll = SEALIFE.reduce((n, z) => n + z.rows.filter((r) => r.seen).length, 0);
  return `<div class="log-toolbar"><span class="log-count">Sea Life · ${totalAll} species across three zones. ${seenAll} of ${totalAll} recorded.</span></div>
    ${SEALIFE.map((z) => {
      const seenN = z.rows.filter((r) => r.seen).length;
      const complete = seenN === z.total;
      return `<section class="zone-block">
        <div class="zone-band">
          <div class="row row--between"><b>${esc(z.zone)}</b><span class="row" style="gap:6px"><span class="mono small">${seenN} of ${z.total} recorded</span>${complete ? '<span class="stamp zone-stamp">Complete</span>' : ''}</span></div>
          <div class="zone-progress"><div class="bar" role="meter" aria-valuemin="0" aria-valuemax="${z.total}" aria-valuenow="${seenN}" aria-label="${esc(z.zone)}: ${seenN} of ${z.total} recorded"><i style="width:${(seenN / z.total * 100).toFixed(0)}%"></i></div><span>${complete ? `Zone complete · +${esc(z.reward)}` : `Reward on completion: ${esc(z.reward)}`}</span></div>
          ${z.unlocked ? '' : `<p class="zone-lock">${icon('lock', 'ic ic--xs')} Opens with the Offshore Cruiser</p>`}
        </div>
        <ul class="sl-list">
          ${z.rows.map((r) => r.seen ? `<li class="sl-row is-seen">
              <span class="fish-plate">${icon('fish')}</span>
              <div class="sl-main"><b>${esc(r.name)}</b>${tierChip(r.tier)}</div>
              <div class="sl-meta"><span>${esc(r.size)}</span><span>sells $${r.price} · PB ${esc(r.pb)} · ×${r.count}</span></div>
            </li>` : `<li class="sl-row is-unseen">
              <span class="fish-plate is-sil" aria-hidden="true">${icon('fish')}</span>
              <div class="sl-main"><b>Not yet recorded</b><span class="sl-hint">${z.unlocked ? 'Cast in ' + esc(z.zone) + ' to record it.' : 'Needs Offshore Cruiser.'}</span></div>
            </li>`).join('')}
        </ul>
      </section>`;
    }).join('')}`;
}

function tidebookPane() {
  const calls = { 3: 2, 4: 1 };
  return `<div class="log-toolbar"><span class="log-count">Tidebook · Your calls this watch.</span><button type="button" class="chip-btn" data-act="go" data-screen="S10" data-state="open">Open Tidebook slip</button></div>
    <div class="tb-stat-grid">
      <div><em>Called right</em><b>2</b></div><div><em>Missed</em><b>1</b></div><div><em>Net chits</em><b>+9</b></div>
      <div><em>Best call</em><b>Siren Atoll · 2.50×</b></div><div><em>Streak</em><b>1</b></div><div><em>Staked</em><b>12 chits</b></div>
    </div>
    <p class="foot-note">Staked 12 chits this session. Chits are play money with no cash value.</p>
    <div class="explain-card">
      <b>How the tide decides</b>
      <p>Two to four atolls are in reach each tide. The odds come from the reef’s geometry, not the crowd. The Pool returns 95%; 5% keeps the lamps lit. Chits have no cash value.</p>
      <p class="small muted">Crowd picks only — the reef’s geometry sets the odds.</p>
    </div>
    <div class="zone-band" style="margin-top:14px"><div class="row row--between"><b>Landing Book</b><span class="mono small">Called right 2×</span></div></div>
    <ul class="landing-list">
      ${ATOLLS.map((a) => {
        const c = calls[a.n] || 0;
        return `<li class="landing-row ${c ? 'is-called' : ''}"><span class="crest-mini">${crest(a.crest)}</span><span class="landing-name">${esc(a.name)}</span><span class="landing-state">${c ? `${icon('check', 'ic ic--xs')} Called right ${c}×` : 'Yet to call'}</span></li>`;
      }).join('')}
    </ul>`;
}

function stationsPane() {
  const visitedN = ATOLLS.filter((a) => a.visited).length;
  return `<div class="log-toolbar"><span class="log-count">Stations · Nine atolls. Nine files. ${visitedN} of 9 visited.</span></div>
    <div class="station-list">
      ${ATOLLS.map((a) => `<article class="station-card ${a.visited ? 'is-visited' : ''}">
        <div class="station-head">
          <span class="crest-plate">${crest(a.crest)}</span>
          <div class="station-title"><span class="dossier-kicker">${a.station.toUpperCase()} · ${a.zone.toUpperCase()}</span><h3>${esc(a.name)}</h3></div>
          <span class="tag ${a.visited ? 'tag--kelp' : ''}">${a.visited ? 'Visited' : 'Not yet visited'}</span>
        </div>
        ${a.visited
          ? `<p class="station-dossier">${esc(a.dossier[0])}</p><p class="station-dossier">${esc(a.dossier[1])}</p><p class="station-perk">Dossier opened · Tide 4,104 · station perk: flavour only</p>`
          : `<p class="station-heard">“${esc(a.heard)}”</p><p class="station-perk">Visit to open the dossier.</p>`}
      </article>`).join('')}
    </div>`;
}

export function renderS9(device, stateKey, ui) {
  const active = ['titans', 'sealife', 'tidebook', 'stations'].includes(stateKey) ? stateKey : 'titans';
  let pane = '';
  if (active === 'titans') pane = titansPane(ui);
  else if (active === 'sealife') pane = sealifePane();
  else if (active === 'tidebook') pane = tidebookPane();
  else pane = stationsPane();
  const overlay = surface(device, {
    label: 'Captain\u2019s Log', kicker: 'Bureau of Titanology · L-1', title: 'Captain\u2019s Log',
    chip: clockChip('0:37', 'Open water'), cls: 'sheet--page',
    body: `${logHeader()}${tabsBar(active)}<div class="tab-panel log-panel" role="tabpanel" aria-labelledby="log-tab-${active}">${pane}</div>`,
  });
  return worldScene(device, 'idle', { scrim: true, overlay, toast: ui.toast || '' });
}
