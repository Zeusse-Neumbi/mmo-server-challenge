// S10 Tidebook slip — tenth-chit ledger, phone sheet / desktop 420px rail.
import { icon } from './icons.js';
import { worldScene } from './hud.js';
import { surface } from './chrome.js';
import { esc, fmtChits } from './util.js';

const CANDS = [
  { atoll: 'Siren Atoll', pct: 38, mult: 2.50 },
  { atoll: 'Tidebreaker', pct: 34, mult: 2.79 },
  { atoll: 'Coral Keys', pct: 28, mult: 3.39 },
];
const SAMPLE = { atoll: 'Siren Atoll', stake: 10 };
const COURTESY = { atoll: 'Siren Atoll', stake: 1 };
const RULE = 'The tide turns to the atoll where the Wake surfaces. Odds come from the reef\u2019s geometry, not the crowd.';
const FOOT_RULE = 'Chits are play money with no cash value. The Pool returns 95%; the other 5% keeps the lamps lit.';
const START_TENTHS = 200; // 20-chit allowance

// Whole-tenth chit maths: return_tenths = floor(stake_chits x 10 x multiplier).
const retTenths = (stake, mult) => Math.floor(stake * 10 * mult + 1e-9);
const netTenths = (stake, mult) => retTenths(stake, mult) - stake * 10;
const chitsWord = (n) => `${n} ${n === 1 ? 'chit' : 'chits'}`;

function draftFor(state, ui) {
  if (state === 'open' || state === 'zero') return ui.tbDraft || { atoll: null, stake: 0 };
  if (state === 'courtesy') return COURTESY;
  if (state === 'hushjoin' || state === 'closed-unsigned') return { atoll: null, stake: 0 };
  return ui.tbDraft || SAMPLE;
}

function candBy(name) { return CANDS.find((c) => c.atoll === name) || null; }

function candList(d, { disabled = false } = {}) {
  return `<div class="cand-list" role="${disabled ? 'group' : 'radiogroup'}" aria-label="Where will the tide turn next?">
    ${CANDS.map((c) => {
      const sel = !disabled && d.atoll === c.atoll;
      const inner = `<span class="cand-radio" aria-hidden="true">${sel ? icon('check', 'ic ic--xs') : ''}</span>
        <span class="cand-main">
          <span class="cand-top"><b class="cand-name">${esc(c.atoll)}</b><span class="cand-pct">${c.pct}%</span></span>
          <span class="cand-bar" aria-hidden="true"><i style="width:${c.pct}%"></i></span>
          <span class="cand-bottom"><span>Pays ${c.mult.toFixed(2)}× <em>(stake included)</em></span>${sel ? '<span class="cand-sel">Selected</span>' : ''}</span>
        </span>`;
      return disabled
        ? `<div class="cand is-disabled" aria-disabled="true">${inner}</div>`
        : `<button type="button" class="cand ${sel ? 'is-sel' : ''}" role="radio" aria-checked="${sel}" data-act="tb-pick" data-atoll="${esc(c.atoll)}" aria-label="${esc(c.atoll)}, ${c.pct} percent, pays ${c.mult.toFixed(2)} times, includes stake.${sel ? ' Selected.' : ''}">${inner}</button>`;
    }).join('')}
  </div>`;
}

function poolBlock() {
  return `<p class="pool-line"><b>Wardens\u2019 split:</b> 54% Siren Atoll · 28% Tidebreaker · 18% Coral Keys · as of 0:18</p>
    <p class="pool-note">Crowd picks only — the reef\u2019s geometry sets the odds.</p>`;
}

function stepper(d, max, disabled) {
  const val = d.stake || 0;
  return `<div class="stake-box">
    <div class="stake-head"><span class="field-label" style="margin:0">Stake</span><span class="kicker">Chits</span></div>
    <div class="stepper-row">
      <div class="stepper">
        <button type="button" class="step-btn" data-act="tb-step" data-d="-1" aria-label="Decrease stake" ${disabled || val <= 0 ? 'disabled' : ''}>−</button>
        <span class="step-val" aria-label="Stake: ${chitsWord(val)}">${chitsWord(val)}</span>
        <button type="button" class="step-btn" data-act="tb-step" data-d="1" aria-label="Increase stake" ${disabled || val >= max ? 'disabled' : ''}>+</button>
      </div>
      <div class="quick-row">
        <button type="button" class="chip-btn" data-act="tb-quick" data-v="1" aria-label="Set stake to 1 chit" ${disabled || max < 1 ? 'disabled' : ''}>1</button>
        <button type="button" class="chip-btn" data-act="tb-quick" data-v="5" aria-label="Set stake to 5 chits" ${disabled || max < 5 ? 'disabled' : ''}>5</button>
        <button type="button" class="chip-btn" data-act="tb-quick" data-v="max" aria-label="Set maximum stake, ${max} chits" ${disabled || max < 1 ? 'disabled' : ''}>Max</button>
        ${val > 0 && !disabled ? '<button type="button" class="chip-btn" data-act="tb-quick" data-v="0" aria-label="Clear stake">Clear</button>' : ''}
      </div>
    </div>
    <p class="helper">${disabled ? 'Stake opens again after the Turn.' : `Choose 1–${max} chits. A lower stake is as easy as a higher one.`}</p>
    ${val > 0 && d.atoll && !disabled ? `<p class="return-line">Returns ${fmtChits(retTenths(val, candBy(d.atoll).mult))} chits (+${fmtChits(netTenths(val, candBy(d.atoll).mult))}) if ${esc(d.atoll)} lands.</p>` : ''}
  </div>`;
}

function whyDetails() {
  return `<details class="fc-details tb-why"><summary>How the tide decides</summary>
    <p>The tide turns to the atoll where the Wake surfaces. Two to four atolls are in reach each tide. The odds come from the reef\u2019s geometry, not the crowd. The Pool returns 95%. The other 5% keeps the lamps lit. Chits are play money with no cash value.</p>
  </details>`;
}

function foot({ primary, reason, staked, note }) {
  return `${primary}${reason ? `<p class="tb-reason">${icon('info', 'ic ic--xs')} ${esc(reason)}</p>` : ''}
    <div class="tb-foot-rule"><span>Staked ${chitsWord(staked)} this session.</span><span>Play money</span></div>
    <p class="tb-rule">${FOOT_RULE}</p>${note ? `<p class="tb-note">${note}</p>` : ''}`;
}

function editorBody(state, d, balanceTenths) {
  const zero = balanceTenths < 10;
  const max = Math.min(25, Math.floor(balanceTenths / 10));
  let reason = '';
  if (zero) reason = 'Not enough chits for a slip. One courtesy chit arrives at the turn.';
  else if (!d.atoll && !(d.stake > 0)) reason = 'Choose an atoll and a stake of at least 1 chit.';
  else if (!d.atoll) reason = 'Choose an atoll.';
  else if (!(d.stake > 0)) reason = 'Choose a stake of at least 1 chit.';
  const can = !reason;
  const zeroNotice = zero ? `<div class="tb-zero">${icon('info', 'ic ic--sm')}<div><b>Not enough chits for a slip.</b><span>Your balance is under one chit. One courtesy chit arrives at the turn.</span></div></div>` : '';
  const body = `${zeroNotice}
    <h3 class="tb-q">Where will the tide turn next?</h3>
    <p class="tb-sub">Two to four atolls are in reach each tide. The odds come from the reef, not the crowd.</p>
    ${candList(d, { disabled: zero })}
    ${poolBlock()}
    ${stepper(d, max, zero)}
    ${whyDetails()}`;
  const primary = `<button type="button" class="btn btn--primary btn--lg btn--block" data-act="tb-to-review" ${can ? '' : 'disabled'}>Review slip</button>`;
  // Zero balance explains itself once in the notice above; keep the pinned footer free of a repeated reason line.
  return { body, foot: foot({ primary, reason: zero || can ? '' : reason, staked: 0 }) };
}

function closedUnsignedBody(hushJoin) {
  const time = hushJoin ? '0:06' : '0:07';
  const lead = hushJoin
    ? `Books are closed for this tide. Next slips open in ${time}.`
    : `Books closed. The tide turns in ${time}.`;
  const sub = hushJoin
    ? 'Watch the dial; slips open again after the Turn.'
    : 'Books closed — next slips open after the turn.';
  const body = `<div class="tb-zero tb-zero--lock">${icon('lock', 'ic ic--sm')}<div><b>${lead}</b><span>${sub}</span></div></div>
    <h3 class="tb-q">Where will the tide turn next?</h3>
    <p class="tb-sub">Two to four atolls are in reach each tide. The odds come from the reef, not the crowd.</p>
    ${candList({ atoll: null, stake: 0 }, { disabled: true })}
    ${poolBlock()}`;
  const primary = `<button type="button" class="btn btn--primary btn--lg btn--block" disabled>Books closed · next slips open in ${time}</button>`;
  return { body, foot: foot({ primary, reason: 'Next slips open after the turn.', staked: 0 }) };
}

function reviewBody(d, ui) {
  const c = candBy(d.atoll);
  const ret = fmtChits(retTenths(d.stake, c.mult));
  const body = `<h3 class="tb-q">Review slip</h3>
    <div class="review-slip">
      <div class="review-row"><span>Atoll</span><b>${esc(c.atoll)}</b></div>
      <div class="review-row"><span>Chance</span><b>${c.pct}%</b></div>
      <div class="review-row"><span>Stake</span><b>${chitsWord(d.stake)}</b></div>
      <div class="review-row"><span>Pays</span><b>${c.mult.toFixed(2)}×</b></div>
      <div class="review-row is-total"><span>Returns if right</span><b>${ret} chits</b></div>
      <div class="review-row"><span>Books close</span><b>0:18</b></div>
    </div>
    <p class="review-rule">${RULE}</p>
    <p class="helper">Signing moves ${chitsWord(d.stake)} from your balance onto the slip. Tear it up before 0:50 to get them back. If the tide turns elsewhere, the sea keeps this one.</p>`;
  const primary = `<div class="btn-pair"><button type="button" class="btn btn--secondary" data-act="tb-back">Back</button><button type="button" class="btn btn--primary" data-act="tb-sign" ${ui.tbBusy ? 'disabled' : ''}>${ui.tbBusy ? 'Stamping…' : `Sign slip · ${chitsWord(d.stake)}`}</button></div>`;
  return { body, foot: foot({ primary, staked: 0 }) };
}

function receiptBody(d, balanceTenths, locked) {
  const c = candBy(d.atoll);
  const ret = fmtChits(retTenths(d.stake, c.mult));
  const body = `<div class="receipt ${locked ? 'is-locked' : ''}">
      <div class="receipt-top">
        <div><div class="dossier-kicker">Tidebook slip · Tide 4,104</div><h3>${esc(c.atoll)}</h3></div>
        <span class="stamp stamp--red stamp--lg">${locked ? 'LOCKED' : 'SLIP FILED'}</span>
      </div>
      <div class="receipt-grid">
        <div><span>Stake</span><b>${chitsWord(d.stake)}</b></div>
        <div><span>Pays</span><b>${c.mult.toFixed(2)}×</b></div>
        <div><span>Chance</span><b>${c.pct}%</b></div>
        <div><span>Returns</span><b>${ret} chits</b></div>
      </div>
      <div class="perf"></div>
      <p class="receipt-note">Slip stamped: ${esc(c.atoll)} · ${chitsWord(d.stake)} · pays ${c.mult.toFixed(2)}× · returns ${ret} chits. ${locked ? 'Books closed. The tide turns in 0:07.' : 'Books close in 0:18.'}</p>
      <p class="receipt-bal">${locked ? 'Slip locked at 0:50. Stakes are escrowed until the Turn.' : `${fmtChits(balanceTenths)} chits available · ${chitsWord(d.stake)} on this slip.`}</p>
    </div>`;
  if (locked) {
    return {
      body,
      foot: foot({
        primary: `<button type="button" class="btn btn--primary btn--lg btn--block" disabled>Books closed · tide turns in 0:07</button>`,
        reason: 'Next slips open after the turn.', staked: d.stake,
      }),
    };
  }
  const primary = `<div class="btn-pair"><button type="button" class="btn btn--secondary" data-act="tb-change">Change slip</button><button type="button" class="btn btn--ghost" data-act="tb-tear">Tear up slip</button></div>`;
  return { body, foot: foot({ primary, staked: d.stake, note: 'Change refunds your stake and reopens the slip; tear up returns it at once. Both close at 0:50.' }) };
}

function resultBody(kind) {
  const winRet = fmtChits(retTenths(10, 2.50)); // 25
  const winNet = fmtChits(netTenths(10, 2.50));  // 15
  if (kind === 'win') {
    return {
      body: `<div class="result-card is-win">
          <div class="result-top"><span class="result-glyph">${icon('check', 'ic ic--lg')}</span><div><div class="kicker">Called it</div><h3>Right.</h3></div><span class="result-amt">+${winNet}</span></div>
          <p class="result-line">The tide turned at Siren Atoll. Your slip returns <b>${winRet} chits (+${winNet})</b>.</p>
          <div class="result-bal"><span>Balance</span><b>${fmtChits(350)} chits</b><em>Next window is open.</em></div>
          <div class="result-receipt"><span>Your slip</span><b>Siren Atoll · 10 chits · 2.50× → ${winRet} chits</b></div>
        </div>
        <p class="helper">Next window closes in 0:58. No slip opens automatically; open one when you are ready.</p>`,
      foot: foot({ primary: `<button type="button" class="btn btn--primary btn--lg btn--block" data-act="tb-next">Next tide</button>`, staked: 10 }),
    };
  }
  if (kind === 'courtesy') {
    return {
      body: `<div class="result-card is-lose">
          <div class="result-top"><span class="result-glyph">${icon('dash', 'ic ic--lg')}</span><div><div class="kicker">Turn settled</div><h3>Missed.</h3></div><span class="result-amt">−${fmtChits(10)}</span></div>
          <p class="result-line">The tide turned at Gale Harbor. The sea keeps this one.</p>
          <div class="result-bal"><span>Balance</span><b>${fmtChits(14)} chits</b><em>Next window is open.</em></div>
          <div class="result-courtesy">${icon('check', 'ic ic--sm')}<span><b>Courtesy chit +1.0 · Balance ${fmtChits(14)}</b><em>Your balance was under one chit after settlement. No one sits out on the Pool\u2019s account.</em></span></div>
          <div class="result-receipt"><span>Your slip</span><b>Siren Atoll · 1 chit · 2.50× → Missed</b></div>
        </div>
        <p class="helper">The courtesy chit is credited in the same settlement. Next window closes in 0:58.</p>`,
      foot: foot({ primary: `<button type="button" class="btn btn--primary btn--lg btn--block" data-act="tb-next">Next tide</button>`, staked: 1 }),
    };
  }
  return {
    body: `<div class="result-card is-lose">
        <div class="result-top"><span class="result-glyph">${icon('dash', 'ic ic--lg')}</span><div><div class="kicker">Turn settled</div><h3>Missed.</h3></div><span class="result-amt">−${fmtChits(100)}</span></div>
        <p class="result-line">The tide turned at Gale Harbor. The sea keeps this one.</p>
        <div class="result-bal"><span>Balance</span><b>${fmtChits(100)} chits</b><em>Next window is open.</em></div>
        <div class="result-receipt"><span>Your slip</span><b>Siren Atoll · 10 chits · 2.50× → Missed</b></div>
      </div>
      <p class="helper">No re-stake. Next window closes in 0:58; open a fresh slip when you are ready.</p>`,
    foot: foot({ primary: `<button type="button" class="btn btn--primary btn--lg btn--block" data-act="tb-next">Next tide</button>`, staked: 10 }),
  };
}

export function renderS10(device, stateKey, ui) {
  const state = ['open', 'review', 'placed', 'closed', 'closed-unsigned', 'hushjoin', 'win', 'lose', 'courtesy', 'zero'].includes(stateKey) ? stateKey : 'open';
  const d = draftFor(state, ui);
  let balanceTenths = START_TENTHS, sec = 18, closed = false, clockTxt = '0:18 to close', staked = 0, inner, worldHud = 'idle', headRight = '';
  // The HUD behind the sheet carries the same moment as the in-sheet clock (ticket chip + dial stay coherent).
  const override = {};
  if (state === 'open') { override.sec = 28; override.ticket = 'Tidebook · closes 0:18'; inner = editorBody('open', d, START_TENTHS); }
  else if (state === 'zero') { balanceTenths = 0; sec = 44; clockTxt = '0:44 to close'; staked = 20; override.sec = 54; override.ticket = '1 courtesy chit at turn'; inner = editorBody('zero', d, 0); }
  else if (state === 'review') { override.sec = 28; override.ticket = 'Tidebook · closes 0:18'; inner = reviewBody(d, ui); }
  else if (state === 'placed') { balanceTenths = START_TENTHS - d.stake * 10; staked = d.stake; override.sec = 28; override.ticket = `${d.atoll} · ${chitsWord(d.stake)} · 0:18`; override.ticketCls = 'is-signed'; override.ticketIcon = null; inner = receiptBody(d, balanceTenths, false); }
  else if (state === 'closed') { balanceTenths = START_TENTHS - d.stake * 10; sec = 7; closed = true; clockTxt = 'Books closed · 0:07'; staked = d.stake; worldHud = 'hush'; override.sec = 7; override.ticket = 'Slip locked · 0:07'; override.ticketCls = 'is-locked'; override.ticketIcon = 'lock'; inner = receiptBody(d, balanceTenths, true); }
  else if (state === 'closed-unsigned') { sec = 7; closed = true; clockTxt = 'Books closed · 0:07'; worldHud = 'hush'; inner = closedUnsignedBody(false); }
  else if (state === 'hushjoin') { sec = 6; closed = true; clockTxt = 'Books closed · 0:06'; worldHud = 'hush'; override.sec = 6; override.ticket = 'Books closed · 0:06'; override.ticketCls = 'is-locked'; override.ticketIcon = 'lock'; inner = closedUnsignedBody(true); }
  else if (state === 'win') { sec = 58; balanceTenths = 350; clockTxt = '0:58 to close'; staked = 10; override.sec = 58; override.ticket = 'Tidebook · closes 0:48'; inner = resultBody('win'); headRight = `<span class="tb-head-chip">Right · ${fmtChits(350)} chits</span>`; }
  else if (state === 'lose') { sec = 58; balanceTenths = 100; clockTxt = '0:58 to close'; staked = 10; override.sec = 58; override.ticket = 'Tidebook · closes 0:48'; inner = resultBody('lose'); headRight = `<span class="tb-head-chip">Missed · ${fmtChits(100)} chits</span>`; }
  else if (state === 'courtesy') { sec = 58; balanceTenths = 14; clockTxt = '0:58 to close'; staked = 1; override.sec = 58; override.ticket = 'Tidebook · closes 0:48'; inner = resultBody('courtesy'); headRight = `<span class="tb-head-chip">Missed · ${fmtChits(14)} chits</span>`; }
  const body = `<div class="tb-topline ${closed ? 'is-closed' : ''}">
      <span class="tb-clock"><span class="dot" aria-hidden="true"></span>${clockTxt}</span>
      <span class="tb-balance"><b>${fmtChits(balanceTenths)} chits</b><span class="tag tag--plain">Play money</span></span>
    </div>${inner.body}`;
  const overlay = surface(device, {
    label: 'Tidebook', kicker: 'Form T-9 · Tide 4,104', title: 'Tidebook', cls: 'sheet--tall',
    right: headRight, chip: '', body, foot: inner.foot,
  });
  return worldScene(device, worldHud, { scrim: true, overlay, override, toast: ui.toast || '' });
}
