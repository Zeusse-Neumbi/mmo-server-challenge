// S7 Catch Card — special catch record (new, personal best, trophy/record, epic+).
import { icon } from './icons.js';
import { esc, money, exactMoney, fmtLb, fmtTide } from './dom.js';
import { sheetClock, tierChip } from './surface.js';
import { fishSvg } from '../../art/fish/render.js';

export function render(app, dialog) {
  const desktop = app.layout === 'desktop';
  const d = dialog.data || {};
  const sp = app.data.species.species[d.speciesId] || { name: d.speciesName || 'Catch', zone: 0, rarity: 0, typicalLo: 1, typicalHi: 5, price: 1 };
  const rar = app.data.species.rarities[sp.rarity] || app.data.species.rarities[0];
  const zone = app.data.species.zones[sp.zone] || app.data.species.zones[0];
  const flags = d.flags || {};
  const isRelease = !!flags.release;
  const wt = fmtLb(d.weightHundredths);
  let art = '';
  try { art = fishSvg(sp.name, { width: 230 }); } catch (e) { art = `<span class="fish-mark">${icon('fish', 'ic ic--xl')}</span>`; }
  let tag = null;
  if (flags.first) tag = ['tag--kelp', 'New species', 'New'];
  else if (flags.record || d.band === 2) tag = ['tag--red', 'Record class', 'Record'];
  else if (d.band === 1 || flags.trophy) tag = ['tag--brass', 'Trophy', 'Trophy'];
  else if (flags.personalBest) tag = ['tag--brass', 'Personal best', 'Best'];
  else if (sp.rarity >= 3) tag = ['tag--red', 'Legendary', 'Legendary'];
  const badge = tag ? `<span class="tag ${tag[0]}">${tag[1]}</span>` : '';
  const valueBig = isRelease ? `Bounty +${exactMoney(d.bountyCents)}` : money(d.valueCents);
  const line = flags.first
    ? `<span class="tag tag--sea">New in your Captain’s Log</span> ${esc(sp.name)} is recorded in the Log.`
    : flags.personalBest ? `A new personal best for ${esc(sp.name)}.` : `${esc(sp.name)} is logged in your Captain’s Log.`;
  const dex = d.dexRewardCents > 0 ? `<div class="inline-receipt" style="margin:0">${icon('check', 'ic ic--sm')} <span>Zone complete · ${esc(zone.name)} · +${money(d.dexRewardCents)}</span></div>` : '';
  return `<button type="button" class="dialog-scrim" data-act="close-dialog" tabindex="-1" aria-label="Close Catch Card"></button>
  <div class="dialog-center"><section class="catch-card ${desktop ? 'catch-card--desktop' : ''} almanac grain" role="dialog" aria-modal="true" aria-labelledby="cc-title">
    <header class="cc-head"><div class="row row--between"><div><div class="sh-kicker">Form C-3 · Catch record · Tide ${fmtTide(app.view.period)}</div><h2 class="sh-title" id="cc-title" tabindex="-1" data-autofocus data-fkey="dialog-title">Catch Card</h2></div><button type="button" class="icon-btn" data-act="close-dialog" aria-label="Close Catch Card" data-fkey="catch-close">${icon('close')}</button></div></header>
    <div class="cc-meta">${sheetClock(app)}</div>
    <div class="cc-body">
      <div class="cc-plate">${art}<span class="stamp stamp--kelp">${tag ? tag[2] : 'Logged'}</span></div>
      <div class="cc-title-row"><div><h3 class="cc-species">${esc(sp.name)}</h3><div class="row" style="gap:6px;flex-wrap:wrap">${tierChip(rar.name)}${badge}</div></div><div class="cc-weight" aria-label="${wt} pounds"><b>${wt}</b><span>lb</span></div></div>
      <p class="cc-newline">${line}</p>${dex}
      <div class="cc-facts">
        <div><span class="kicker">Value</span><b>${valueBig}</b><small>${isRelease ? 'no hold slot used' : `hold ${d.holdCount ?? app.view.player.holdCount} of ${d.holdCap ?? app.view.player.holdCap}`}</small></div>
        <div><span class="kicker">Zone</span><b>${esc(zone.name)}</b><small>${sp.typicalLo}–${sp.typicalHi} lb typical</small></div>
      </div>
      <p class="cc-factline">${esc(sp.name)} · ${esc(rar.name)} · ${esc(zone.name)} · ${wt} lb.${isRelease ? ' Release-only species pay a $1/lb conservation bounty on the spot and take no hold slot.' : ''}${flags.first ? ' First recorded for your Captain’s Log.' : ''}</p>
      <button type="button" class="btn btn--primary btn--lg btn--block" data-act="close-dialog" data-fkey="catch-back">Back to fishing</button>
    </div>
  </section></div>`;
}

export const actions = {};

/** Space dismisses an open Catch Card unless a control owns the key (native buttons click themselves). */
export function catchSpaceDismiss(e, doc = typeof document !== 'undefined' ? document : null) {
  if (!doc || (e.key !== ' ' && e.key !== 'Spacebar') || e.repeat) return false;
  const card = doc.querySelector('.dialog-root .catch-card');
  if (!card) return false;
  const t = e.target;
  if (t && t.closest && t.closest('button, a, input, select, textarea, summary')) return false;
  e.preventDefault();
  const close = card.querySelector('[data-act="close-dialog"]');
  if (close && close.click) close.click();
  return true;
}
if (typeof document !== 'undefined') document.addEventListener('keydown', (e) => { catchSpaceDismiss(e); });
