// Transient HUD overlays: onboarding hint, turn/settlement banner, catch ribbon,
// tag card + receipt. Pure string builders from app state.
import { icon } from './icons.js';
import { esc, fmtChits, fmtTide } from './dom.js';

const STAMP_NAMES = ['Sighted', 'Documented', 'Certified'];

export function settlementSentence(app, ev) {
  if (!ev || !ev.hadSlip || ev.outcome === 'none') return '';
  const atoll = (app.data.atolls[ev.newAtoll] || {}).name || 'the Wake';
  let s;
  if (ev.outcome === 'win') {
    const net = ev.returnTenths - ev.stakeTenths;
    s = `The tide turned at ${atoll}. Your slip returns ${fmtChits(ev.returnTenths)} chits (+${fmtChits(net)}).`;
  } else if (ev.outcome === 'void') {
    s = `The tide was called off at ${atoll}. Your ${fmtChits(ev.stakeTenths)}-chit stake was returned.`;
  } else {
    s = `The tide turned at ${atoll}. The sea keeps this one.`;
  }
  if (ev.courtesy) s += ` Courtesy chit +1.0 · Balance ${fmtChits(ev.balanceTenths)}.`;
  else if (ev.outcome === 'win' || ev.outcome === 'void') s += ` Balance ${fmtChits(ev.balanceTenths)}.`;
  return s;
}


const CAPTIONS = {
  bell: 'Tide bell — the tide turns', cast: 'Cast — line out', nibble: 'Nibble — watch the bobber',
  bite: 'Bite — hook now', hook: 'Hooked — hold to reel', land: 'Catch landed', slip: 'Slip stamped',
  lock: 'Books locked', win: 'Slip settled — right', lose: 'Slip settled — missed',
  tag: 'Stamp — Titan tagged', tagReady: 'Tag ready — tap to land it', crate: 'Supply Crate opened', error: 'Error',
};
export function captionText(name) { return CAPTIONS[name] || ''; }
function captionHtml(app, now) {
  const c = app.caption;
  if (!c || !app.prefs.captions || now >= c.until) return '';
  return `<div class="caption-line">${icon('sound', 'ic ic--xs')}<span>${esc(c.text)}</span></div>`;
}

function hintHtml(app, hint) {
  if (!hint) return '';
  const desktop = app.layout === 'desktop';
  return `<div class="orient-card ${desktop ? 'orient-card--desktop' : ''}" role="note" data-step="${hint.step}" data-title="${esc(hint.title)}" data-open="${esc(hint.open || '')}">
    <div class="row row--between">
      <span class="kicker" style="color:var(--hud-brass)">Tip ${hint.step + 1} of 6 · ${esc(hint.title)}</span>
      <button type="button" class="link-btn" data-act="skip-tips">Skip tips</button>
    </div>
    <p class="orient-main">${esc(hint.text)}</p>
    ${hint.open ? `<button type="button" class="btn btn--secondary btn--sm" data-act="hint-open" data-sheet="${esc(hint.open)}">Open ${esc(hint.openLabel || 'Tidebook')}</button>` : ''}
  </div>`;
}

function ribbonHtml(app) {
  const r = app.ribbon;
  if (!r || app.dialog) return '';
  const d = r.data;
  const sp = d.species ? d.species.name : `species #${d.speciesId + 1}`;
  const wt = (d.weightHundredths / 100).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  const rel = d.flags && d.flags.release;
  const value = rel ? `+$${(d.bountyCents / 100).toFixed(2).replace(/\.00$/, '')} release bounty` : `$${Math.round((d.valueCents || 0) / 100)}`;
  const sub = r.deferred ? 'Special catch — tap to open the card' : `${wt} lb · ${value} · hold ${d.holdCount ?? app.view.player.holdCount}/${d.holdCap ?? app.view.player.holdCap}${r.special ? ' · New' : ''}`;
  const cls = `catch-ribbon ${r.deferred ? 'catch-ribbon--deferred' : ''} ${app.layout === 'desktop' ? 'catch-ribbon--desktop' : ''}`;
  return `<div class="${cls}">
    <div class="catch-ribbon-main"><b>${esc(sp)}</b><span>${esc(sub)}</span></div>
    <button type="button" class="icon-btn" data-act="ribbon-expand" aria-label="Open Catch Card">${icon('chevron-right')}</button>
  </div>`;
}

function tagLoadingHtml(app) {
  const t = app.tagCard;
  if (!t || t.collapsed || app.dialog) return '';
  const ev = t.data;
  const titan = app.data.titans[ev.titanId] || app.data.titans[0];
  const tierIdx = ev.stampTierIndex != null ? ev.stampTierIndex : STAMP_NAMES.indexOf(ev.stampTier);
  const stampName = tierIdx >= 0 ? STAMP_NAMES[tierIdx] : null;
  const bandParts = [ev.bandName ? `${ev.bandName} ×${bandMult(ev.bandName)}` : null, ev.wakeBadge ? `${ev.wakeBadge} ×${ev.wakeBountyMult}` : null].filter(Boolean);
  const desktop = app.layout === 'desktop';
  const pb = ev.personalBestLb != null ? `${Number(ev.personalBestLb).toLocaleString('en-US', { maximumFractionDigits: 1 })} lb` : '—';
  return `<section class="tag-card ${desktop ? 'tag-card--desktop' : ''} almanac grain" role="region" aria-label="Tagged ${esc(titan.name)}">
    <div class="tag-card-top">
      <div class="tc-head"><span class="kicker">Tag record · Tide ${fmtTide(ev.period != null ? ev.period : app.view.period)}</span><span class="tag">${esc(ev.bandName || 'Ordinary')} band</span></div>
      <span class="tag-stamp">TAGGED</span>
    </div>
    <div class="tag-card-body">
      <h3>${esc(titan.name)}</h3>
      <div class="tag-bounty"><b>${money(ev.bountyCents)}</b><span>Base ${money(ev.baseBountyCents)}${bandParts.length ? ' × ' + bandParts.join(' × ') : ''}<br>${ev.landings} landing${ev.landings === 1 ? '' : 's'} · PB ${pb}</span></div>
      <div class="tag-stamp-row">${ev.newStamp && stampName ? `<span class="stamp stamp--kelp">${esc(stampName)} stamp</span><span>+${money(ev.stampBonusCents || 0)} stamp bonus</span>` : '<span class="tag">No new stamp this landing</span>'}<span>· ${esc(ev.rankName || '')} · ${ev.points || 0} pts</span></div>
      <div class="tag-note"><small>${esc(titan.name)}${ev.newStamp && stampName ? ' · ' + esc(stampName) + ' logged' : ''}</small><p>${esc(titan.tagRemark)}</p></div>
      <p class="tag-next">${ev.fullAlmanac ? 'Full Almanac. Every stamp in the book.' : `Stamp slots: ${ev.landings} landing${ev.landings === 1 ? '' : 's'} on this Titan.`}</p>
    </div>
    <div class="tag-actions"><button type="button" class="btn btn--secondary" data-act="open-tag-log">Open Captain’s Log</button><button type="button" class="btn btn--primary" data-act="dismiss-tag">Keep fishing</button></div>
  </section>`;
}
function bandMult(name) {
  const n = String(name || '').toLowerCase();
  return n === 'trophy' ? '1.5' : n === 'record' ? '3.0' : '1.0';
}
function money(cents) { return '$' + Math.round((Number(cents) || 0) / 100).toLocaleString('en-US'); }

function tagReceiptHtml(app) {
  const r = app.tagReceipt;
  if (!r || app.dialog) return '';
  const ev = r.data;
  const titan = app.data.titans[ev.titanId] || app.data.titans[0];
  const desktop = app.layout === 'desktop';
  return `<button type="button" class="tag-receipt ${desktop ? 'tag-receipt--desktop' : ''}" data-act="open-tag-log">${icon('stamp')}<span>Tagged ${esc(titan.name)} · ${money(ev.bountyCents)} → Log</span></button>`;
}

export function renderHudOverlays(app, now) {
  let banner = '';
  if (app.settleRibbon && now < app.settleRibbon.until) {
    const ev = app.settleRibbon.data;
    const text = settlementSentence(app, ev);
    if (text) banner = `<div class="turn-banner settle-ribbon ${app.layout === 'desktop' ? 'turn-banner--desktop' : ''}">${icon(ev.outcome === 'win' ? 'check' : 'dash')}<span>${esc(text)}</span></div>`;
  } else if (app.turnBanner && now < app.turnBanner.until) {
    banner = `<div class="turn-banner ${app.layout === 'desktop' ? 'turn-banner--desktop' : ''}">${icon('bell')}<span><b>The tide turns</b> — ${esc(app.turnBanner.text)}</span></div>`;
  }
  return {
    hint: hintHtml(app, app.hint),
    banner,
    ribbon: ribbonHtml(app),
    caption: captionHtml(app, now),
    tag: tagLoadingHtml(app),
    receipt: tagReceiptHtml(app),
  };
}

export { STAMP_NAMES };
