// S8 Quartermaster's Table — browse anywhere, buy and sell docked (≤140 m).
import { icon } from './icons.js';
import { esc, money, fmtLb } from './dom.js';
import { surface, scrim, sheetClock } from './surface.js';
import { nearestStation } from './hud.js';

function locRow(app, near, docked) {
  if (docked) return `<div class="loc-row"><span class="loc-chip is-docked">${icon('check', 'ic ic--sm')} Docked at ${esc(near.atoll.name)} · trades open</span></div>`;
  return `<div class="loc-row"><span class="loc-chip is-away">${icon('pin', 'ic ic--sm')} Away · nearest ${esc(near.atoll.name)} · ${Math.round(near.dist)} m</span><button type="button" class="chip-btn" data-act="qm-course" data-fkey="qm-course-row">Set course</button></div>`;
}

function groupHold(hold) {
  const map = new Map();
  for (const f of hold) {
    const g = map.get(f.speciesId) || { name: f.name, qty: 0, value: 0, weights: [] };
    g.qty += 1; g.value += f.valueCents; g.weights.push(fmtLb(f.weightHundredths) + ' lb'); map.set(f.speciesId, g);
  }
  return Array.from(map.values());
}

function sellTab(app, near) {
  const p = app.view.player, docked = p.docked, empty = p.holdCount === 0;
  const receipt = app.lastSell ? `<div class="inline-receipt">${icon('check', 'ic ic--sm')} <span>Sold ${app.lastSell.count} ${app.lastSell.count === 1 ? 'fish' : 'fish'} · +${money(app.lastSell.totalCents)}</span></div>` : '';
  if (!docked) {
    const groups = groupHold(p.hold);
    return `${locRow(app, near, false)}
      <div class="away-banner">${icon('alert', 'ic ic--sm')}<div><b>Dock at ${esc(near.atoll.name)} to trade.</b><span>Nearest station ${Math.round(near.dist)} m away. Browse every tab while away; sales and purchases unlock inside 140 m.</span></div></div>
      <div class="ledger-band">HOLD · ${p.holdCount} ${p.holdCount === 1 ? 'FISH' : 'FISH'} · ${money(p.holdValueCents)}</div>
      ${groups.length ? `<ul class="sell-list">${groups.map((g) => `<li class="sell-row"><span class="fish-plate">${icon('fish')}</span><div class="sell-main"><b>${esc(g.name)}</b><span>${g.qty} × ${g.weights.join(', ')}</span></div><span class="sell-amt">${money(g.value)}</span></li>`).join('')}</ul>` : `<div class="empty-state"><h3>Your hold is empty.</h3><p>Cast in fishable water or at the Wake; fish keep until you sell them here.</p></div>`}
      <div class="total-row"><span>Total aboard</span><b>${money(p.holdValueCents)}</b></div>`;
  }
  if (empty) {
    return `${locRow(app, near, true)}${receipt}
      <div class="empty-state"><span class="empty-glyph">${icon('hold', 'ic ic--xl')}</span><h3>Your hold is empty. The Quartermaster is not offended.</h3>
      <p>The sea is still open. Cast in fishable water or at the Wake; fish keep in your hold until you sell them here.</p>
      <button type="button" class="btn btn--secondary btn--sm" data-act="close-sheet" data-fkey="sheet-close">Back to the water</button></div>`;
  }
  const groups = groupHold(p.hold);
  return `${locRow(app, near, true)}${receipt}
    <ul class="sell-list">${groups.map((g) => `<li class="sell-row"><span class="fish-plate">${icon('fish')}</span><div class="sell-main"><b>${esc(g.name)}</b><span>${g.qty} × ${g.weights.join(', ')}</span></div><span class="sell-amt">${money(g.value)}</span></li>`).join('')}</ul>
    <div class="total-row"><span>Total · ${p.holdCount} ${p.holdCount === 1 ? 'fish' : 'fish'}</span><b>${money(p.holdValueCents)}</b></div>
    <p class="foot-note">One tap sells the whole hold. No extra confirmation, no market fee.</p>`;
}

function launchesTab(app, near) {
  const p = app.view.player, docked = p.docked;
  const receipt = app.lastBought ? `<div class="inline-receipt">${icon('check', 'ic ic--sm')} <span>${esc(app.lastBought.name)} bought · −${money(app.lastBought.priceCents)}</span></div>` : '';
  const cards = app.data.crates.launches.map((l) => {
    const owned = l.level <= p.launchLevel, next = l.level === p.launchLevel + 1;
    const short = Math.max(0, l.priceCents - p.cashCents);
    const zoneTxt = l.zoneMax === 0 ? 'Reef Shallows' : l.zoneMax === 1 ? 'Mid-Sea Channels' : 'Abyssal Deep';
    let reason = '', btn;
    if (owned) {
      btn = `<div class="owned-row">${icon('check', 'ic ic--sm')} <span>Owned · Active</span></div>`;
    } else if (!next) {
      reason = `Needs ${app.data.crates.launches[l.level - 1].name} first.`;
      btn = `<button type="button" class="btn btn--primary btn--block" disabled>Buy ${esc(l.name)} · ${money(l.priceCents)}</button>`;
    } else if (!docked) {
      reason = `Dock at ${near.atoll.name} to trade.`;
      btn = `<button type="button" class="btn btn--primary btn--block" disabled>Buy ${esc(l.name)} · ${money(l.priceCents)}</button>`;
    } else if (short > 0) {
      reason = `Not enough cash. You need ${money(short)} more.`;
      btn = `<button type="button" class="btn btn--primary btn--block" disabled>Buy ${esc(l.name)} · ${money(l.priceCents)}</button>`;
    } else {
      btn = `<button type="button" class="btn btn--primary btn--block" data-act="qm-buy-launch" data-fkey="qm-buy-${l.level}" data-level="${l.level}">Buy ${esc(l.name)} · ${money(l.priceCents)}</button>`;
    }
    return `<article class="qm-card ${owned ? 'is-owned' : ''}">
      <div class="qm-card-head"><h3>${esc(l.name)}</h3><span class="tag ${owned ? '' : 'tag--brass'}">${owned ? 'Owned' : money(l.priceCents)}</span></div>
      <ul class="spec-list">
        <li>${icon('hold', 'ic ic--sm')} Holds ${l.hold} fish</li>
        <li>${icon('chart', 'ic ic--sm')} Opens ${zoneTxt}</li>
        <li>${icon('wave', 'ic ic--sm')} Sailing speed is the same for all</li>
      </ul>
      ${reason ? `<p class="inline-reason">${icon('alert', 'ic ic--xs')} ${esc(reason)}</p>` : ''}${btn}
    </article>`;
  }).join('');
  return `${locRow(app, near, docked)}${receipt}
    <p class="tab-intro">Launches add hold space and open new waters. Sailing speed is the same for all.</p>
    <div class="card-stack">${cards}</div>
    <p class="foot-note">Zones: Reef Shallows → Mid-Sea Channels → Abyssal Deep. Stations are sixteen Reef Atolls in Station order.</p>`;
}

function cratesTab(app, near) {
  const p = app.view.player, cr = app.view.crates, docked = p.docked;
  const receipt = app.lastKept ? `<div class="inline-receipt">${icon('check', 'ic ic--sm')} <span>Kept ${esc(app.lastKept.statName)} +${Math.round(app.lastKept.boost * 100)}%</span></div>` : '';
  const pendingBtn = cr.pendingPick ? `<div class="inline-receipt"><span>Supply Crate open: choose one to keep.</span><button type="button" class="btn btn--primary btn--sm" data-act="qm-resume-crate" data-fkey="qm-resume-crate">Open crate</button></div>` : '';
  const cards = app.data.crates.crates.map((c, i) => {
    const o = cr.offers[i] || {};
    const od = Array.isArray(o.odds) && o.odds.length === 4 ? o.odds : [c.pCommon, c.pRare, c.pEpic, c.pLegendary];
    const common = Math.round(od[0] * 100), rare = Math.round(od[1] * 100), epic = Math.round(od[2] * 100), leg = Math.round(od[3] * 100);
    const epicPlus = Math.round((od[2] + od[3]) * 100);
    const since = cr.sinceEpic[i] || 0;
    const remain = Math.max(1, c.epicPity - since);
    let reason = '';
    if (!o.unlocked) reason = `Needs ${app.data.crates.launches[c.launchLevel].name}.`;
    else if (!docked) reason = `Dock at ${near.atoll.name} to trade.`;
    else if (o.soldOut) reason = `Sold out this watch${c.maxBought != null ? ' (' + c.maxBought + ' max)' : ''}.`;
    else if (cr.pendingPick) reason = 'Choose one to keep from the open Supply Crate first.';
    else if (cr.closing) reason = 'Supply Crates pause while the tide turns (0:45–1:00).';
    else if (!o.affordable) reason = `Not enough cash. You need ${money(Math.max(0, o.priceCents - p.cashCents))} more.`;
    const dis = !!reason;
    return `<article class="qm-card crate-card">
      <div class="qm-card-head"><h3>${esc(c.name)}</h3><span class="tag tag--brass">${money(o.priceCents ?? c.basePriceCents)}</span></div>
      <p class="qm-sub">Three field upgrades. ${c.maxBought != null ? 'Max ' + c.maxBought + '.' : 'Unlimited.'} Bought ${o.bought || 0}.${(o.bought || 0) === 0 ? ' First crate guarantees at least a Rare.' : ''}</p>
      <div class="odds-bar" role="img" aria-label="Common ${common}%, Rare ${rare}%, Epic ${epic}%, Legendary ${leg}%"><i class="odds-seg odds-0" style="width:${common}%"></i><i class="odds-seg odds-1" style="width:${rare}%"></i><i class="odds-seg odds-2" style="width:${epic}%"></i><i class="odds-seg odds-3" style="width:${leg}%"></i></div>
      <p class="odds-legend">Common ${common}% · Rare ${rare}% · Epic ${epic}% · Legendary ${leg}%</p>
      <div class="odds-epic"><span>Epic or better: ${epicPlus}%</span></div>
      <div class="guarantee"><span>Guaranteed Epic in ${remain} ${remain === 1 ? 'crate' : 'crates'}.</span></div>
      ${reason ? `<p class="inline-reason">${icon('alert', 'ic ic--xs')} ${esc(reason)}</p>` : ''}
      <button type="button" class="btn btn--primary btn--block" data-act="qm-open-crate" data-fkey="qm-crate-${c.tier}" data-tier="${c.tier}" ${dis ? 'disabled' : ''}>${o.soldOut ? 'Sold out' : 'Open · ' + money(o.priceCents ?? c.basePriceCents)}</button>
    </article>`;
  }).join('');
  return `${locRow(app, near, docked)}${receipt}${pendingBtn}
    <p class="tab-intro">Every Supply Crate holds three field upgrades. Choose one to keep, then the crate closes.</p>
    <div class="card-stack">${cards}</div>
    <p class="foot-note">Crates pause while the tide turns (0:45–1:00). Odds are summary bars; plain numbers are the rule.</p>`;
}

function gearTab(app) {
  const p = app.view.player, stats = app.data.crates.stats;
  const rows = stats.map((s, i) => {
    const val = (p.eff[i] || 0) * 100, cap = s.cap * 100, total = p.stats[i] || 0;
    return `<li class="gear-row"><div class="gear-top"><b>${esc(s.name)}</b><span class="gear-read">${val.toFixed(1)}% · cap ${Math.round(cap)}%</span></div>
      <p class="gear-desc">${esc(s.description)}</p>
      <div class="gear-bar" role="meter" aria-valuemin="0" aria-valuemax="${Math.round(cap)}" aria-valuenow="${val.toFixed(1)}" aria-label="${esc(s.name)} ${val.toFixed(1)} percent, cap ${Math.round(cap)} percent"><i style="width:${Math.min(100, (val / cap) * 100).toFixed(1)}%"></i></div>
      <p class="foot-note">Field points earned: ${total.toFixed(2)}</p></li>`;
  }).join('');
  const noUpgrades = !p.stats.some((x) => x > 0);
  const intro = noUpgrades
    ? `<div class="empty-state"><span class="empty-glyph">${icon('crate', 'ic ic--xl')}</span><h3>No upgrades yet. Open a Supply Crate and choose one to keep.</h3><p>Field upgrades come from Supply Crates.</p><button type="button" class="btn btn--secondary btn--sm" data-act="qm-tab" data-fkey="qm-tab-crates" data-tab="crates">Open a Supply Crate</button></div>
      <p class="tab-intro">The six skills below start at 0% and rise as you keep field upgrades.</p>`
    : '<p class="tab-intro">Field upgrades from Supply Crates. Read-only here; caps and diminishing returns apply.</p>';
  return `${intro}<ul class="gear-list">${rows}</ul>`;
}

export function render(app, sheet) {
  const device = app.layout === 'desktop' ? 'desktop' : 'phone';
  const v = app.view, p = v.player, near = nearestStation(v, app.data.atolls);
  const tab = ['sell', 'launches', 'crates', 'gear'].includes(sheet.tab) ? sheet.tab : 'sell';
  const tabs = [['sell', 'Sell'], ['launches', 'Launches'], ['crates', 'Crates'], ['gear', 'Gear']];
  let body = '', foot = '';
  if (tab === 'sell') {
    body = sellTab(app, near);
    if (p.docked && p.holdCount > 0) foot = `<button type="button" class="btn btn--primary btn--lg btn--block" data-act="qm-sell" data-fkey="qm-sell">Sell all · ${money(p.holdValueCents)}</button>`;
    else if (p.docked) foot = `<button type="button" class="btn btn--primary btn--lg btn--block" disabled>Sell all</button><p class="foot-note center" style="text-align:center;margin-top:6px">Nothing to sell yet.</p>`;
    else foot = `<button type="button" class="btn btn--primary btn--lg btn--block" data-act="qm-course" data-fkey="qm-course">Set course · ${esc(near.atoll.name)}</button>`;
  } else if (tab === 'launches') body = launchesTab(app, near);
  else if (tab === 'crates') body = cratesTab(app, near);
  else { body = gearTab(app); foot = `<button type="button" class="btn btn--secondary btn--block" data-act="qm-tab" data-fkey="qm-tab-crates" data-tab="crates">${icon('crate', 'ic ic--sm')} Open a Supply Crate</button>`; }
  const tabbar = `<div class="seg-tabs qm-tabs" role="tablist" aria-label="Quartermaster’s Table tabs">${tabs.map(([k, l]) => `<button type="button" role="tab" class="seg-tab" id="qm-tab-${k}" data-act="qm-tab" data-fkey="qm-tab-${k}" data-tab="${k}" aria-selected="${tab === k}">${l}</button>`).join('')}</div>`;
  const overlay = surface(device, {
    label: 'Quartermaster’s Table', kicker: 'Form Q-2 · Quartermaster', title: 'Quartermaster’s Table',
    chip: sheetClock(app), cls: 'sheet--page',
    body: `${tabbar}<div class="tab-panel" role="tabpanel" aria-labelledby="qm-tab-${tab}">${body}</div>`, foot,
  });
  return scrim() + overlay;
}

export const actions = {
  'qm-tab': (app, el) => { if (app.sheet) app.sheet.tab = el.dataset.tab; },
  'qm-sell': (app) => app.client.sellAll(),
  'qm-buy-launch': (app, el) => app.client.buyLaunch(Number(el.dataset.level)),
  'qm-open-crate': (app, el) => app.client.openCrate(Number(el.dataset.tier)),
  'qm-resume-crate': (app) => { const pp = app.view.crates.pendingPick; if (pp) app.openDialog('crate', { data: { tier: pp.tier, priceCents: pp.priceCents, cards: pp.cards } }); },
  'qm-course': (app) => { const near = nearestStation(app.view, app.data.atolls); app.client.setCourseAtoll(near.index); app.closeSheet(); app.toast(`Course set — sailing to ${near.atoll.name}.`); },
};
