// S10 Tidebook slip — live tenth-chit ledger, geometry odds, one slip per tide.
import { icon } from './icons.js';
import { esc, fmtChits, fmtClock, fmtTide } from './dom.js';
import { surface, scrim, sheetClock, topLine } from './surface.js';

const RULE = 'The tide turns to the atoll where the Wake surfaces. Odds come from the reef’s geometry, not the crowd.';
const FOOT_RULE = 'Chits are play money with no cash value. The Pool returns 95%; the other 5% keeps the lamps lit.';
const chitWord = (n) => `${n} ${n === 1 ? 'chit' : 'chits'}`;
const multCentsOf = (x) => Number.isInteger(x.multiplierCents) ? x.multiplierCents : Math.round(Number(x.multiplier) * 100);
export const returnsTenths = (stake, multiplierCents) => Math.floor((stake * multiplierCents) / 10);
const fmtMult = (x) => { const c = multCentsOf(x); return `${Math.floor(c / 100)}.${String(c % 100).padStart(2, '0')}`; };
const atollName = (app, idx) => (app.data.atolls[idx] || {}).name || 'Atoll';
function candName(app, c) { return c.atollName || atollName(app, c.atoll); }
function maxStake(app) { const tb = app.view.tidebook; return Math.max(0, Math.min(tb.maxStake, Math.floor(tb.balanceTenths / 10))); }
function draft(app) { if (!app.ui.tbDraft) app.ui.tbDraft = { atoll: null, stake: 0 }; return app.ui.tbDraft; }
function glanceSeconds(app) { const g = app.glance; if (!g) return 0; return Math.max(0, Math.ceil((app.data.gameplay.world.periodTicks - (g.asOfTick % app.data.gameplay.world.periodTicks)) / app.data.gameplay.world.tickHz)); }

function poolBlock(app) {
  const g = app.glance, v = app.view, tb = v.tidebook;
  const signed = tb.slip && tb.slip.period === v.period ? tb.slip : null;
  const glanceSome = g && g.period === v.period && g.totalSlips > 0;
  if (glanceSome || signed) {
    const parts = glanceSome ? g.split.map((s) => `${s.percent}% ${atollName(app, s.atoll)}`).join(' · ') : `100% ${esc(signed.atollName || atollName(app, signed.atoll))}`;
    return `<p class="pool-line"><b>Wardens’ split:</b> ${parts} · as of ${fmtClock(glanceSeconds(app))}</p>
      <p class="pool-note">Only slips signed in this watch appear here. Crowd picks only — the reef’s geometry sets the odds.</p>`;
  }
  return `<p class="pool-line"><b>Wardens’ split:</b> No chits on the Pool yet.</p>
    <p class="pool-note">Crowd picks only — the reef’s geometry sets the odds. Only slips signed in this watch appear here.</p>`;
}

function candList(app, d, disabled) {
  const cands = app.view.tidebook.candidates || [];
  return `<div class="cand-list" role="${disabled ? 'group' : 'radiogroup'}" aria-label="Where will the tide turn next?">
    ${cands.map((c) => {
      const sel = !disabled && d.atoll === c.atoll;
      const inner = `<span class="cand-radio" aria-hidden="true">${sel ? icon('check', 'ic ic--xs') : ''}</span>
        <span class="cand-main"><span class="cand-top"><b class="cand-name">${esc(candName(app, c))}</b><span class="cand-pct">${c.percent}%</span></span>
        <span class="cand-bar" aria-hidden="true"><i style="width:${c.percent}%"></i></span>
        <span class="cand-bottom"><span>Pays ${fmtMult(c)}× <em>(stake included)</em></span>${sel ? '<span class="cand-sel">Selected</span>' : ''}</span></span>`;
      return disabled
        ? `<div class="cand is-disabled" aria-disabled="true">${inner}</div>`
        : `<button type="button" class="cand ${sel ? 'is-sel' : ''}" role="radio" aria-checked="${sel}" data-act="tb-pick" data-fkey="tb-c-${c.atoll}" data-atoll="${c.atoll}" aria-label="${esc(candName(app, c))}, ${c.percent} percent, pays ${fmtMult(c)} times, includes stake.${sel ? ' Selected.' : ''}">${inner}</button>`;
    }).join('')}
  </div>`;
}

function stepper(app, d, max, disabled) {
  const val = d.stake || 0;
  return `<div class="stake-box">
    <div class="stake-head"><span class="field-label" style="margin:0">Stake</span><span class="kicker">Chits</span></div>
    <div class="stepper-row">
      <div class="stepper">
        <button type="button" class="step-btn" data-act="tb-step" data-fkey="tb-minus" data-d="-1" aria-label="Decrease stake" ${disabled || val <= 0 ? 'disabled' : ''}>−</button>
        <span class="step-val" data-fkey="tb-stake" aria-label="Stake: ${chitWord(val)}">${chitWord(val)}</span>
        <button type="button" class="step-btn" data-act="tb-step" data-fkey="tb-plus" data-d="1" aria-label="Increase stake" ${disabled || val >= max ? 'disabled' : ''}>+</button>
      </div>
      <div class="quick-row">
        <button type="button" class="chip-btn" data-act="tb-quick" data-fkey="tb-q1" data-v="1" ${disabled || max < 1 ? 'disabled' : ''}>1</button>
        <button type="button" class="chip-btn" data-act="tb-quick" data-fkey="tb-q5" data-v="5" ${disabled || max < 5 ? 'disabled' : ''}>5</button>
        <button type="button" class="chip-btn" data-act="tb-quick" data-fkey="tb-qmax" data-v="max" ${disabled || max < 1 ? 'disabled' : ''}>Max</button>
        ${val > 0 && !disabled ? '<button type="button" class="chip-btn" data-act="tb-quick" data-fkey="tb-qclear" data-v="clear" aria-label="Clear stake">Clear</button>' : ''}
      </div>
    </div>
    <p class="helper">${disabled ? 'Stake opens again after the Turn.' : `Choose 1–${max} chits. A lower stake is as easy as a higher one.`}</p>
    ${val > 0 && d.atoll != null && !disabled ? (() => {
      const c = (app.view.tidebook.candidates || []).find((x) => x.atoll === d.atoll);
      if (!c) return '';
      const r = returnsTenths(val, multCentsOf(c));
      return `<p class="return-line">Returns ${fmtChits(r)} chits (+${fmtChits(r - val * 10)}) if ${esc(candName(app, c))} lands.</p>`;
    })() : ''}
  </div>`;
}

function why() {
  return `<details class="fc-details tb-why"><summary>How the tide decides</summary>
    <p>${RULE} Two to four atolls are in reach each tide. The Pool returns 95%. The other 5% keeps the lamps lit. Chits are play money with no cash value.</p>
  </details>`;
}

function footHtml(app, primary, reason, staked, note) {
  return `${primary}${reason ? `<p class="tb-reason">${icon('info', 'ic ic--xs')} ${esc(reason)}</p>` : ''}
    <div class="tb-foot-rule"><span>Staked ${Number(staked || 0)} chits this session.</span><span>Play money</span></div>
    <p class="tb-rule">${FOOT_RULE}</p>${note ? `<p class="tb-note">${esc(note)}</p>` : ''}`;
}

function editor(app, d, closed) {
  const v = app.view, tb = v.tidebook;
  const zero = tb.balanceTenths < app.data.gameplay.tidebook.courtesyBelowTenths;
  const max = maxStake(app);
  const c = (tb.candidates || []).find((x) => x.atoll === d.atoll);
  let reason = '';
  if (closed) reason = 'Next slips open after the turn.';
  else if (zero) reason = 'Not enough chits for a slip. One courtesy chit arrives at the turn.';
  else if (d.atoll == null && !(d.stake > 0)) reason = 'Choose an atoll and a stake of at least 1 chit.';
  else if (d.atoll == null) reason = 'Choose an atoll.';
  else if (!(d.stake > 0)) reason = 'Choose a stake of at least 1 chit.';
  const can = !reason;
  const zeroNotice = zero ? `<div class="tb-zero">${icon('info', 'ic ic--sm')}<div><b>Not enough chits for a slip.</b><span>Your balance is under one chit. One courtesy chit arrives at the turn.</span></div></div>` : '';
  const closedNotice = closed ? `<div class="tb-zero tb-zero--lock">${icon('lock', 'ic ic--sm')}<div><b>Books closed. The tide turns in <span data-live="turn">${fmtClock(v.secondsToTurn)}</span>.</b><span>Next slips open after the turn.</span></div></div>` : '';
  const body = `${zeroNotice}${closedNotice}
    <h3 class="tb-q">Where will the tide turn next?</h3>
    <p class="tb-sub">Two to four atolls are in reach each tide. The odds come from the reef, not the crowd.</p>
    ${candList(app, d, zero || closed)}
    ${poolBlock(app)}
    ${closed ? '' : stepper(app, d, max, zero)}
    ${why()}`;
  const primary = closed
    ? `<button type="button" class="btn btn--primary btn--lg btn--block" disabled>Books closed · tide turns in <span data-live="turn">${fmtClock(v.secondsToTurn)}</span></button>`
    : `<button type="button" class="btn btn--primary btn--lg btn--block" data-act="tb-review" data-fkey="tb-review" ${can ? '' : 'disabled'}>Review slip</button>`;
  return { body, foot: footHtml(app, primary, reason, tb.session.stakedChits) };
}

function review(app, d) {
  const c = (app.view.tidebook.candidates || []).find((x) => x.atoll === d.atoll);
  if (!c) return editor(app, d, false);
  const returns = returnsTenths(d.stake, multCentsOf(c));
  const body = `<h3 class="tb-q">Review slip</h3>
    <div class="review-slip">
      <div class="review-row"><span>Atoll</span><b>${esc(candName(app, c))}</b></div>
      <div class="review-row"><span>Chance</span><b>${c.percent}%</b></div>
      <div class="review-row"><span>Stake</span><b>${chitWord(d.stake)}</b></div>
      <div class="review-row"><span>Pays</span><b>${fmtMult(c)}×</b></div>
      <div class="review-row is-total"><span>Returns if right</span><b>${fmtChits(returns)} chits</b></div>
      <div class="review-row"><span>Books close</span><b data-live="close">${fmtClock(Math.max(0, Math.ceil((app.data.gameplay.tidebook.lockTick - app.view.periodTick) / app.data.gameplay.world.tickHz)))}</b></div>
    </div>
    <p class="review-rule">${RULE}</p>
    <p class="helper">Signing moves ${chitWord(d.stake)} from your balance onto the slip. Tear it up before 0:50 to get them back. If the tide turns elsewhere, the sea keeps this one.</p>`;
  const primary = `<div class="btn-pair"><button type="button" class="btn btn--secondary" data-act="tb-back" data-fkey="tb-back">Back</button><button type="button" class="btn btn--primary" data-act="tb-sign" data-fkey="tb-sign">Sign slip · ${chitWord(d.stake)}</button></div>`;
  return { body, foot: footHtml(app, primary, '', app.view.tidebook.session.stakedChits) };
}

function receipt(app, slip, locked) {
  const returns = fmtChits(slip.returnsTenths);
  const body = `<div class="receipt ${locked ? 'is-locked' : ''}">
    <div class="receipt-top"><div><div class="dossier-kicker">Tidebook slip · Tide ${fmtTide(slip.period != null ? slip.period : app.view.period)}</div><h3>${esc(slip.atollName || atollName(app, slip.atoll))}</h3></div>
      <span class="stamp stamp--red stamp--lg">${locked ? 'LOCKED' : 'SLIP FILED'}</span></div>
    <div class="receipt-grid">
      <div><span>Stake</span><b>${chitWord(slip.stake)}</b></div><div><span>Pays</span><b>${fmtMult(slip)}×</b></div>
      <div><span>Chance</span><b>${slip.percent}%</b></div><div><span>Returns</span><b>${returns} chits</b></div>
    </div>
    <div class="perf"></div>
    <p class="receipt-note">Slip stamped: ${esc(slip.atollName || atollName(app, slip.atoll))} · ${chitWord(slip.stake)} · pays ${fmtMult(slip)}× · returns ${returns} chits. ${locked ? 'Books closed. The tide turns in <span data-live="turn">' + fmtClock(app.view.secondsToTurn) + '</span>.' : 'Books close in <span data-live="close">' + fmtClock(Math.max(0, Math.ceil((app.data.gameplay.tidebook.lockTick - app.view.periodTick) / app.data.gameplay.world.tickHz))) + '</span>.'}</p>
    <p class="receipt-bal">${locked ? 'Slip locked at 0:50. Stakes are escrowed until the Turn.' : `${fmtChits(app.view.tidebook.balanceTenths)} chits available · ${chitWord(slip.stake)} on this slip.`}</p>
  </div>
  <button type="button" class="btn btn--secondary btn--block" data-act="tb-course" data-fkey="tb-course" data-atoll="${slip.atoll}">Set course</button>`;
  if (locked) {
    return {
      body,
      foot: footHtml(app, `<button type="button" class="btn btn--primary btn--lg btn--block" disabled>Books closed · tide turns in <span data-live="turn">${fmtClock(app.view.secondsToTurn)}</span></button>`, 'Next slips open after the turn.', app.view.tidebook.session.stakedChits),
    };
  }
  const primary = `<div class="btn-pair"><button type="button" class="btn btn--secondary" data-act="tb-change" data-fkey="tb-change">Change slip</button><button type="button" class="btn btn--ghost" data-act="tb-tear" data-fkey="tb-tear">Tear up slip</button></div>`;
  return { body, foot: footHtml(app, primary, '', app.view.tidebook.session.stakedChits, 'Change refunds the stake and reopens this slip for editing; tear up returns it at once. Both close at 0:50.') };
}

function resultCard(app, ev) {
  const aName = atollName(app, ev.newAtoll);
  let lead, glyph, cls, amt, kicker, head;
  if (ev.outcome === 'win') {
    const net = ev.returnTenths - ev.stakeTenths;
    lead = `The tide turned at ${aName}. Your slip returns ${fmtChits(ev.returnTenths)} chits (+${fmtChits(net)}).`; glyph = 'check'; cls = 'is-win'; amt = `+${fmtChits(net)}`; kicker = 'Called it'; head = 'Right.';
  } else if (ev.outcome === 'void') {
    lead = `The tide was called off at ${aName}. Your ${fmtChits(ev.stakeTenths)}-chit stake was returned.`; glyph = 'refresh'; cls = 'is-lose'; amt = fmtChits(ev.stakeTenths); kicker = 'Tide called off'; head = 'Called off.';
  } else {
    lead = `The tide turned at ${aName}. The sea keeps this one.`; glyph = 'dash'; cls = 'is-lose'; amt = `−${fmtChits(ev.stakeTenths)}`; kicker = 'Turn settled'; head = 'Missed.';
  }
  const bal = ev.balanceTenths;
  const slipMult = (app.lastSlip && app.lastSlip.period === ev.period) ? fmtMult(app.lastSlip) : null;
  const multTxt = slipMult != null ? ' · ' + slipMult + '×' : '';
  const courtesy = ev.courtesy ? `<div class="result-courtesy">${icon('check', 'ic ic--sm')}<span><b>Courtesy chit +1.0 · Balance ${fmtChits(bal)}</b><em>Your balance was under one chit after settlement. No one sits out on the Pool’s account.</em></span></div>` : '';
  const body = `<div class="result-card ${cls}">
      <div class="result-top"><span class="result-glyph">${icon(glyph, 'ic ic--lg')}</span><div><div class="kicker">${kicker}</div><h3>${head}</h3></div><span class="result-amt">${amt}</span></div>
      <p class="result-line">${esc(lead)}</p>
      <div class="result-bal"><span>Balance</span><b>${fmtChits(bal)} chits</b><em>Next window is open.</em></div>
      ${courtesy}
      <div class="result-receipt"><span>Your slip</span><b>${esc(atollName(app, ev.pickAtoll))} · ${ev.stake} ${ev.stake === 1 ? 'chit' : 'chits'}${multTxt} → ${ev.outcome === 'win' ? fmtChits(ev.returnTenths) + ' chits' : ev.outcome === 'void' ? 'Returned' : 'Missed'}</b></div>
    </div>
    <p class="helper">${ev.outcome === 'win' ? 'The next window is open. No slip opens automatically; open one when you are ready.' : 'No re-stake. The next window is open; sign a fresh slip only when you choose to.'}</p>`;
  return {
    body,
    foot: footHtml(app, `<button type="button" class="btn btn--primary btn--lg btn--block" data-act="tb-next" data-fkey="tb-next">Next tide</button>`, '', app.view.tidebook.session.stakedChits),
  };
}

export function render(app) {
  const device = app.layout === 'desktop' ? 'desktop' : 'phone';
  const v = app.view, tb = v.tidebook, d = draft(app);
  let inner, closed = false;
  if (app.ui.tbResult && app.ui.tbResult.outcome !== 'none') {
    inner = resultCard(app, app.ui.tbResult); closed = v.phase === 'hush';
  } else if (tb.slip && tb.slip.period === v.period && !app.ui.tbEdit) {
    const locked = v.phase === 'hush' || !!tb.slip.locked;
    inner = receipt(app, tb.slip, locked); closed = locked;
  } else if (v.phase === 'hush' || tb.locked) {
    inner = editor(app, { atoll: null, stake: 0 }, true); closed = true;
  } else if (app.ui.tbEdit && tb.slip) {
    inner = app.ui.tbReview ? review(app, d) : editor(app, d, false);
  } else if (app.ui.tbReview && d.atoll != null && d.stake > 0) {
    inner = review(app, d);
  } else {
    inner = editor(app, d, false);
  }
  const curSlip = tb.slip && tb.slip.period === v.period ? tb.slip : null;
  const stakedShown = tb.stakedShown != null ? tb.stakedShown : tb.session.stakedChits + (curSlip ? curSlip.stake : 0);
  const withStaked = (html) => html.replace(/Staked [\d.]+ chits this session\./, `Staked ${stakedShown} chits this session.`);
  if (inner.foot) inner.foot = withStaked(inner.foot);
  const chipClosed = v.phase === 'hush';
  const sec = Math.max(0, Math.ceil((app.data.gameplay.tidebook.lockTick - v.periodTick) / app.data.gameplay.world.tickHz));
  const clockLeft = chipClosed ? `Books closed · ${fmtClock(v.secondsToTurn)}` : `${fmtClock(Math.min(50, sec))} to close`;
  const body = `<div class="tb-topline ${closed ? 'is-closed' : ''}">
    <span class="tb-clock"><span class="dot" aria-hidden="true"></span><span data-tb-clock>${clockLeft}</span></span>
    <span class="tb-balance"><b>${fmtChits(tb.balanceTenths)} chits</b><span class="tag tag--plain">Play money</span></span>
  </div>${inner.body}`;
  const overlay = surface(device, {
    label: 'Tidebook', kicker: `Form T-9 · Tide ${fmtTide(v.period)}`, title: 'Tidebook', cls: 'sheet--tall',
    body, foot: inner.foot,
  });
  return scrim() + overlay;
}

export const actions = {
  'tb-pick': (app, el) => { const d = draft(app); d.atoll = Number(el.dataset.atoll); app.ui.tbReview = false; },
  'tb-step': (app, el) => { const d = draft(app), max = maxStake(app); d.stake = Math.max(0, Math.min(max, (d.stake || 0) + Number(el.dataset.d))); app.ui.tbReview = false; },
  'tb-quick': (app, el) => {
    const d = draft(app), max = maxStake(app), v = el.dataset.v;
    d.stake = v === 'max' ? max : v === 'clear' ? 0 : Math.max(0, Math.min(max, Number(v) || 0));
    app.ui.tbReview = false;
  },
  'tb-review': (app) => {
    const d = draft(app), tb = app.view.tidebook;
    const c = (tb.candidates || []).find((x) => x.atoll === d.atoll);
    if (c && d.stake >= 1 && d.stake <= maxStake(app) && tb.balanceTenths >= 10) { app.ui.tbReview = true; app.ui.tbEdit = false; }
  },
  'tb-back': (app) => { if (app.ui.tbEdit) { app.ui.tbEdit = false; app.ui.tbReview = false; } else app.ui.tbReview = false; },
  'tb-sign': (app) => { const d = draft(app); app.client.signSlip(Number(d.atoll), Number(d.stake)); app.ui.tbReview = false; app.ui.tbEdit = false; },
  'tb-course': (app, el) => {
    const idx = Number(el.dataset.atoll);
    const a = app.data.atolls[idx];
    if (!a) return;
    app.client.setCourseAtoll(idx);
    app.closeSheet();
    app.toast(`Course set — sailing to ${a.name}.`);
  },
  'tb-tear': (app) => { app.client.tearSlip(); app.glance = null; app.ui.tbDraft = { atoll: null, stake: 0 }; app.ui.tbReview = false; app.ui.tbEdit = false; },
  'tb-change': (app) => { const s = app.view.tidebook.slip; if (!s) return; app.ui.tbDraft = { atoll: s.atoll, stake: s.stake }; app.ui.tbEdit = true; app.ui.tbReview = false; app.glance = null; app.client.tearSlip(); },
  'tb-next': (app) => { app.ui.tbResult = null; app.tideResult = null; app.ui.tbDraft = { atoll: null, stake: 0 }; app.ui.tbReview = false; app.ui.tbEdit = false; app.client.glance(); },
};
