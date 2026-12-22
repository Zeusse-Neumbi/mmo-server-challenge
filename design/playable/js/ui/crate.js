// S15 Supply Crate pick — blocking reveal, choose one to keep.
import { icon } from './icons.js';
import { esc, money } from './dom.js';
import { sheetClock, tierChip } from './surface.js';

const STAT_ICON = ['reel', 'wave', 'rod', 'table', 'fish', 'timer'];

export function render(app, dialog) {
  const d = dialog.data || { tier: 0, cards: [] };
  const device = app.layout === 'desktop' ? 'desktop' : 'phone';
  const crate = app.data.crates.crates[d.tier] || app.data.crates.crates[0];
  const stats = app.data.crates.stats, rarities = app.data.species.rarities;
  const sel = app.ui.crateSel;
  const cards = (d.cards || []).map((c) => {
    const st = stats[c.stat] || { name: 'Upgrade', description: '' };
    const rar = rarities[c.rarity] || rarities[0];
    const pct = Math.round(c.boost * 100);
    const on = sel === c.index;
    const label = `${rar.name}. ${st.name} plus ${pct} percent. ${st.description}${on ? ' Selected.' : ''}`;
    return `<button type="button" class="pick-card" role="radio" aria-checked="${on}" aria-pressed="${on}" data-act="crate-pick" data-fkey="crate-card-${c.index}" data-index="${c.index}" aria-label="${esc(label)}">
      <span class="pick-mark" aria-hidden="true">${icon(STAT_ICON[c.stat] || 'crate', 'ic ic--lg')}</span>
      <span class="pick-info"><span class="pick-tier tier-${esc(rar.name.toLowerCase())}">${tierChip(rar.name)}</span><span class="pick-name">${esc(st.name)} <b>+${pct}%</b></span><span class="pick-desc">${esc(st.description)}</span></span>
      <span class="pick-sel">${icon('check', 'ic ic--xs')} Selected</span>
      <span class="pick-check" aria-hidden="true">${icon('check', 'ic ic--sm')}</span>
    </button>`;
  }).join('');
  const chosen = sel != null ? (d.cards || []).find((c) => c.index === sel) : null;
  const chosenStat = chosen ? stats[chosen.stat] : null;
  const keepLabel = chosen ? `Keep ${esc(chosenStat.name)} +${Math.round(chosen.boost * 100)}%` : 'Keep one upgrade';
  return `<section class="pick-modal pick-modal--${device} almanac grain" role="dialog" aria-modal="true" aria-labelledby="pick-title" aria-describedby="pick-inst">
    <header class="pick-head">
      <div class="sh-kicker">Supply Crate · ${esc(crate.name)}</div>
      <h2 class="h1" id="pick-title" tabindex="-1" data-autofocus data-fkey="dialog-title">Open Supply Crate</h2>
      <div class="pick-meta">${sheetClock(app)}<span class="tag tag--brass">Paid ${money(d.priceCents ?? crate.basePriceCents)}</span></div>
      <p class="pick-sub" id="pick-inst">${esc(crate.name)} · Three field upgrades revealed. Choose one to keep.</p>
    </header>
    <div class="pick-body" role="radiogroup" aria-label="Choose one upgrade to keep">${cards}</div>
    <footer class="pick-foot">
      <small>Choose one to keep. Your pick is final.</small>
      <button type="button" class="btn btn--primary btn--lg" data-act="crate-keep" data-fkey="crate-keep" ${chosen ? '' : 'disabled'}>${keepLabel}</button>
    </footer>
  </section>`;
}

export const actions = {
  'crate-pick': (app, el) => { app.ui.crateSel = Number(el.dataset.index); app.invalidate('crate-pick'); },
  'crate-keep': (app) => { if (app.ui.crateSel == null) return; app.client.pickCrate(Number(app.ui.crateSel)); },
};
