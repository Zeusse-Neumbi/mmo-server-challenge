// S8 Quartermaster's Table — full-height page on phone, 420px paper rail on desktop.
import { icon } from './icons.js';
import { HOLD_FISH, LAUNCHES, CRATES, GEAR } from './data.js';
import { esc, money } from './util.js';
import { worldScene } from './hud.js';
import { surface, clockChip, pips } from './chrome.js';

const ZONES = ['Reef Shallows', 'Mid-Sea Channels', 'Abyssal Deep'];

function locRow(docked) {
  return docked
    ? `<div class="loc-row"><span class="loc-chip is-docked">${icon('check', 'ic ic--sm')} Docked at Siren Atoll · trades open</span></div>`
    : `<div class="loc-row"><span class="loc-chip is-away">${icon('pin', 'ic ic--sm')} Away · nearest Siren Atoll · 420 m</span><button type="button" class="chip-btn" data-act="qm-course">Set course</button></div>`;
}

function sellTab(docked, empty, ui) {
  const total = HOLD_FISH.reduce((n, f) => n + f.qty * f.each, 0);
  const hold = empty ? [] : HOLD_FISH;
  const head = `<div class="ledger-band">HOLD · ${empty ? 0 : 3} FISH · ${empty ? '$0' : '$' + total}</div>`;
  if (!docked) {
    return `${locRow(false)}
      <div class="away-banner">${icon('alert', 'ic ic--sm')}<div><b>Dock at Siren Atoll to trade.</b><span>Nearest Siren Atoll · 420 m. You can browse every tab while away; sales and purchases unlock inside 140 m.</span></div></div>
      ${head}
      <ul class="sell-list">${HOLD_FISH.map((f) => `<li class="sell-row"><span class="fish-plate">${icon('fish')}</span><div class="sell-main"><b>${esc(f.name)}</b><span>${f.qty} × ${money(f.each)} each · ${f.weight}</span></div><span class="sell-amt">${money(f.qty * f.each)}</span></li>`).join('')}</ul>
      <div class="total-row"><span>Total aboard</span><b>${money(total)}</b></div>`;
  }
  if (empty) {
    const receipt = ui.sold ? `<div class="inline-receipt">${icon('check', 'ic ic--sm')} <span>Sold 3 fish · +$30</span></div>` : '';
    return `${locRow(true)}${receipt}
      <div class="empty-state">
        <span class="empty-glyph">${icon('hold', 'ic ic--xl')}</span>
        <h3>Your hold is empty. The Quartermaster is not offended.</h3>
        <p>The sea is still open. Cast in fishable water or at the Wake; fish keep in your hold until you sell them here.</p>
        <button type="button" class="btn btn--secondary btn--sm" data-act="go" data-screen="S2" data-state="idle">Back to the water</button>
      </div>`;
  }
  return `${locRow(true)}${head}
    <ul class="sell-list">
      ${HOLD_FISH.map((f) => `<li class="sell-row"><span class="fish-plate">${icon('fish')}</span><div class="sell-main"><b>${esc(f.name)}</b><span>${f.qty} × ${money(f.each)} each · ${f.weight}</span></div><span class="sell-amt">${money(f.qty * f.each)}</span></li>`).join('')}
    </ul>
    <div class="total-row"><span>Total · 3 fish</span><b>${money(total)}</b></div>
    <p class="foot-note">One tap sells the whole hold. No extra confirmation, no market fee.</p>`;
}

function launchesTab(docked, ui) {
  const cards = LAUNCHES.map((l) => {
    const owned = l.key === 'skiff' || !!ui.owned[l.key];
    const prevOwned = l.key !== 'cruiser' || !!ui.owned.bay;
    const short = Math.max(0, l.price - ui.cash);
    let btn = '';
    let reason = '';
    if (owned) {
      btn = `<div class="owned-row">${icon('check', 'ic ic--sm')} <span>Owned · Active</span>${ui.justBought === l.key ? '<em>Just bought</em>' : ''}</div>`;
      if (ui.justBought === l.key) btn = `<div class="inline-receipt">${icon('check', 'ic ic--sm')} <span>${esc(l.name)} bought. ${l.key === 'bay' ? 'Hold now 15.' : 'The Deeps are open.'}</span></div>` + `<div class="owned-row">${icon('check', 'ic ic--sm')} <span>Owned · Active</span></div>`;
    } else if (!prevOwned) {
      reason = 'The Offshore Cruiser needs the Bay Survey Launch first.';
      btn = `<button type="button" class="btn btn--primary btn--block" disabled>Buy ${esc(l.name)} · ${money(l.price)}</button>`;
    } else if (!docked) {
      reason = 'Dock at Siren Atoll to trade.';
      btn = `<button type="button" class="btn btn--primary btn--block" disabled>Buy ${esc(l.name)} · ${money(l.price)}</button>`;
    } else if (short > 0) {
      reason = `Not enough cash. You need ${money(short)} more.`;
      btn = `<button type="button" class="btn btn--primary btn--block" disabled>Buy ${esc(l.name)} · ${money(l.price)}</button>`;
    } else {
      btn = `<button type="button" class="btn btn--primary btn--block" data-act="qm-buy-launch" data-key="${l.key}">Buy ${esc(l.name)} · ${money(l.price)}</button>`;
    }
    return `<article class="qm-card ${owned ? 'is-owned' : ''}">
      <div class="qm-card-head"><h3>${esc(l.name)}</h3><span class="tag ${owned ? '' : 'tag--brass'}">${owned ? 'Owned' : money(l.price)}</span></div>
      <ul class="spec-list">
        <li>${icon('hold', 'ic ic--sm')} Holds ${l.holds} fish</li>
        <li>${icon('chart', 'ic ic--sm')} ${esc(l.zones)}</li>
        <li>${icon('wave', 'ic ic--sm')} Sailing speed is the same for all</li>
      </ul>
      ${reason ? `<p class="inline-reason" id="reason-${l.key}">${icon('alert', 'ic ic--xs')} ${esc(reason)}</p>` : ''}
      ${btn}
    </article>`;
  }).join('');
  return `${locRow(docked)}
    <p class="tab-intro">Launches add hold space and open new waters. Sailing speed is the same for all.</p>
    <div class="card-stack">${cards}</div>
    <p class="foot-note">Zones: ${ZONES.join(' → ')}.</p>`;
}

function cratesTab(docked, ui) {
  const cards = CRATES.map((c) => {
    const owned = !!ui.owned[c.needs];
    const opened = (ui.cratesBought && ui.cratesBought[c.key]) || 0;
    const soldOut = c.max > 0 && opened >= c.max;
    const short = Math.max(0, c.price - ui.cash);
    const epicPlus = c.odds[2] + c.odds[3];
    const remain = c.every - (opened % c.every);
    let reason = '';
    if (!owned) reason = `Needs ${c.needsName}.`;
    else if (!docked) reason = 'Dock at Siren Atoll to trade.';
    else if (soldOut) reason = 'Sold out this watch.';
    else if (short > 0) reason = `Not enough cash. You need ${money(short)} more.`;
    const disabled = !!reason;
    const gpips = Array.from({ length: c.every }, (_, i) => `<i class="gpip ${i < opened % c.every ? 'is-on' : ''}"></i>`).join('');
    return `<article class="qm-card crate-card">
      <div class="qm-card-head"><h3>${esc(c.name)}</h3><span class="tag tag--brass">${money(c.price)}</span></div>
      <p class="qm-sub">Three field upgrades. ${c.max ? 'Max ' + c.max + '.' : 'Unlimited.'}${c.key === 'tin' ? ' Opened from the Station Skiff.' : ''}</p>
      <div class="odds-bar" role="img" aria-label="Common ${c.odds[0]} percent, Rare ${c.odds[1]} percent, Epic ${c.odds[2]} percent, Legendary ${c.odds[3]} percent">
        ${c.odds.map((o, i) => `<i class="odds-seg odds-${i}" style="width:${o}%"></i>`).join('')}
      </div>
      <p class="odds-legend">Common ${c.odds[0]}% · Rare ${c.odds[1]}% · Epic ${c.odds[2]}% · Legendary ${c.odds[3]}%</p>
      <div class="odds-epic"><span>Epic or better: ${epicPlus}%</span></div>
      <div class="guarantee"><span class="gpips" aria-hidden="true">${gpips}</span><span>Guaranteed Epic in ${remain} crate${remain === 1 ? '' : 's'}.</span></div>
      ${reason ? `<p class="inline-reason">${icon('alert', 'ic ic--xs')} ${esc(reason)}</p>` : ''}
      <button type="button" class="btn btn--primary btn--block" data-act="qm-open-crate" data-key="${c.key}" ${disabled ? 'disabled' : ''}>${soldOut ? 'Sold out' : 'Open · ' + money(c.price)}</button>
    </article>`;
  }).join('');
  return `${locRow(docked)}
    <p class="tab-intro">Every Supply Crate holds three field upgrades. Choose one to keep, then the crate closes.</p>
    <div class="card-stack">${cards}</div>
    <p class="foot-note">Crates pause while the tide turns (0:45–1:00). Odds are summary bars; plain numbers are the rule.</p>`;
}

function gearTab(ui) {
  const rows = GEAR.map((g) => {
    const val = g.min + ((ui.gearExtra && ui.gearExtra[g.key]) || 0) + (ui.gear && ui.gear[g.key] != null ? 0 : 0);
    const pct = Math.min(100, (val / 60) * 100);
    return `<li class="gear-row">
      <div class="gear-top"><b>${esc(g.name)}</b><span class="gear-read">${val}% · cap 60%</span></div>
      <p class="gear-desc">${esc(g.desc)}</p>
      <div class="gear-bar" role="meter" aria-valuemin="0" aria-valuemax="60" aria-valuenow="${val}" aria-label="${esc(g.name)} ${val} percent toward cap 60 percent"><i style="width:${pct.toFixed(1)}%"></i><span class="cap-tick" aria-hidden="true"></span></div>
    </li>`;
  }).join('');
  const any = GEAR.some((g) => g.min + ((ui.gearExtra && ui.gearExtra[g.key]) || 0) > 0);
  if (!any) {
    return `${locRow(true)}<div class="empty-state"><span class="empty-glyph">${icon('crate', 'ic ic--xl')}</span><h3>No upgrades yet. Open a Supply Crate and choose one to keep.</h3><p>Field upgrades come from Supply Crates.</p></div>`;
  }
  return `${locRow(true)}
    <p class="tab-intro">Field upgrades from Supply Crates. Watch-long, read-only here; caps and diminishing returns apply.</p>
    <ul class="gear-list">${rows}</ul>
    <p class="foot-note">Field upgrades come from Supply Crates.</p>`;
}

export function renderS8(device, stateKey, ui, tab) {
  const docked = stateKey !== 'away';
  const empty = stateKey === 'empty' || !!ui.sold;
  const activeTab = ['sell', 'launches', 'crates', 'gear'].includes(tab) ? tab : 'sell';
  const tabs = [['sell', 'Sell'], ['launches', 'Launches'], ['crates', 'Crates'], ['gear', 'Gear']];
  let body = '';
  let foot = '';
  if (activeTab === 'sell') {
    body = sellTab(docked, empty, ui);
    if (docked && !empty) foot = `<button type="button" class="btn btn--primary btn--lg btn--block" data-act="qm-sell">${ui.sellBusy ? 'Selling…' : 'Sell all · $30'}</button>`;
    else if (docked && empty) foot = `<button type="button" class="btn btn--primary btn--lg btn--block" disabled>Sell all</button><p class="foot-note center" style="text-align:center;margin-top:6px">Nothing to sell yet.</p>`;
    else foot = `<button type="button" class="btn btn--primary btn--lg btn--block" data-act="qm-course">Set course · Siren Atoll</button>`;
  } else if (activeTab === 'launches') body = launchesTab(docked, ui);
  else if (activeTab === 'crates') body = cratesTab(docked, ui);
  else {
    body = gearTab(ui);
    foot = `<button type="button" class="btn btn--secondary btn--block" data-act="qm-tab" data-tab="crates">${icon('crate', 'ic ic--sm')} Open a Supply Crate</button>`;
  }
  const tabbar = `<div class="seg-tabs qm-tabs" role="tablist" aria-label="Quartermaster's Table tabs">
    ${tabs.map(([k, l]) => `<button type="button" role="tab" class="seg-tab" id="qm-tab-${k}" aria-selected="${activeTab === k}" data-act="qm-tab" data-tab="${k}">${l}</button>`).join('')}
  </div>`;
  const overlay = surface(device, {
    label: 'Quartermaster\u2019s Table', kicker: 'Form Q-2 · Quartermaster', title: 'Quartermaster\u2019s Table',
    chip: clockChip('0:37', 'Open water'), body: `${tabbar}<div class="tab-panel" role="tabpanel" aria-labelledby="qm-tab-${activeTab}">${body}</div>`,
    foot, cls: 'sheet--page',
  });
  return worldScene(device, 'idle', { scrim: true, overlay, toast: ui.toast || '', expandedTicket: false });
}
