// Tidebook command handlers (sign / tear up / glance / settle) and the
// per-tide hooks for the lock tick and the Turn. All chits are integer
// tenths of a chit; stakes are whole chits 1..maxStake. The Pool returns
// `returnRate` (0.95): returnsTenths = floor(stake * multiplierCents / 10).
// One signed slip per period; signing again replaces it (old escrow is
// refunded first). Turn carries slips into a bounded per-period map awaiting
// C_TIDE_SETTLE; settlement is idempotent per period and cached.

import { returnsTenths } from '../engine/rules.js';
import { candidatesForPeriod } from './candidates.js';

const UNSETTLED_MAX = 8;

export function tideIsLocked(state, ctx) {
  return state.tick % ctx.periodTicks >= ctx.lockTick;
}

function currentSlip(state) {
  const tb = state.tidebook;
  return tb.slip && tb.slip.period === state.period ? tb.slip : null;
}

/** C_TIDE_SIGN {atoll, stake} -> S_TIDE_SIGNED. Replaces an open slip. */
export function tideSign(state, ctx, msg, emit, reject) {
  const tb = state.tidebook;
  const cfg = ctx.tidebookCfg;
  const period = state.period;
  if (tideIsLocked(state, ctx)) {
    return reject('C_TIDE_SIGN', 'LOCKED', 'Books closed — next slips open after the turn.');
  }
  if (!Number.isInteger(msg.atoll)) return reject('C_TIDE_SIGN', 'BAD_INPUT', 'Choose an atoll.');
  const cands = candidatesForPeriod(state, ctx, period);
  const cand = cands.find((c) => c.atoll === msg.atoll);
  if (!cand) return reject('C_TIDE_SIGN', 'BAD_INPUT', 'That atoll is not in reach this tide.');
  if (!Number.isInteger(msg.stake) || msg.stake < 1) {
    return reject('C_TIDE_SIGN', 'BAD_INPUT', 'Stake at least 1 chit.');
  }
  if (msg.stake > cfg.maxStake) {
    return reject('C_TIDE_SIGN', 'OUT_OF_RANGE', `Max stake is ${cfg.maxStake} chits.`);
  }
  const existing = currentSlip(state);
  const available = tb.balanceTenths + (existing ? existing.stakeTenths : 0);
  if (msg.stake * 10 > available) {
    return reject('C_TIDE_SIGN', 'NO_MONEY', 'Not enough chits for that stake.');
  }
  if (existing) tb.balanceTenths += existing.stakeTenths; // refund escrow of the replaced slip
  const stakeTenths = msg.stake * 10;
  tb.balanceTenths -= stakeTenths;
  const slipReturns = returnsTenths(msg.stake, cand.multiplierCents);
  tb.slip = {
    atoll: cand.atoll,
    atollName: cand.atollName,
    stake: msg.stake,
    stakeTenths,
    period,
    percent: cand.percent,
    multiplierCents: cand.multiplierCents,
    multiplier: cand.multiplier,
    returnsTenths: slipReturns,
    locked: false,
  };
  emit({
    type: 'S_TIDE_SIGNED',
    period,
    atoll: cand.atoll,
    atollName: cand.atollName,
    stake: msg.stake,
    stakeTenths,
    percent: cand.percent,
    multiplierCents: cand.multiplierCents,
    multiplier: cand.multiplier,
    returnsTenths: slipReturns,
    balanceTenths: tb.balanceTenths,
  });
}

/** C_TIDE_TEAR {} -> S_TIDE_TORN. Refunds the escrowed stake in full. */
export function tideTear(state, ctx, msg, emit, reject) {
  const tb = state.tidebook;
  const period = state.period;
  if (tideIsLocked(state, ctx)) {
    return reject('C_TIDE_TEAR', 'LOCKED', 'Books closed — the slip is locked until the turn.');
  }
  const slip = currentSlip(state);
  if (!slip) return reject('C_TIDE_TEAR', 'NO_SLIP', 'No slip to tear up.');
  tb.balanceTenths += slip.stakeTenths;
  tb.slip = null;
  emit({
    type: 'S_TIDE_TORN',
    period,
    refundTenths: slip.stakeTenths,
    balanceTenths: tb.balanceTenths,
  });
}

/** C_TIDE_GLANCE {} -> S_TIDE_GLANCE. This watch's own signed slip only. */
export function tideGlance(state, ctx, msg, emit) {
  const slip = currentSlip(state);
  const split = slip ? [{ atoll: slip.atoll, atollName: slip.atollName, count: 1, percent: 100 }] : [];
  emit({
    type: 'S_TIDE_GLANCE',
    period: state.period,
    totalSlips: slip ? 1 : 0,
    split,
    asOfTick: state.tick,
  });
}

/** Lock tick (tickInPeriod === lockTick): lock the signed slip and announce it. */
export function tideOnLock(state, ctx, emit) {
  const tb = state.tidebook;
  const slip = currentSlip(state);
  if (slip) slip.locked = true;
  emit({
    type: 'S_TIDE_LOCKED',
    period: state.period,
    hadSlip: !!slip,
    ...(slip ? { atoll: slip.atoll, atollName: slip.atollName, stake: slip.stake } : {}),
  });
  return { hadSlip: !!slip };
}

/**
 * Turn: carry any signed slip into the bounded per-period `unsettled` map
 * (awaiting an explicit C_TIDE_SETTLE) and clear the open slip so the new
 * window starts empty. Older unsettled slips survive multi-Turn skips; if
 * the map exceeds its bound the oldest slip is refunded in full. Returns
 * { hadSlip } for the radio.
 */
export function tideOnTurn(state) {
  const tb = state.tidebook;
  const old = tb.slip && tb.slip.period === state.period - 1 ? tb.slip : null;
  tb.slip = null;
  if (old) tb.unsettled.set(old.period, { ...old, locked: true });
  while (tb.unsettled.size > UNSETTLED_MAX) {
    const oldest = Math.min(...tb.unsettled.keys());
    tb.balanceTenths += tb.unsettled.get(oldest).stakeTenths;
    tb.unsettled.delete(oldest);
  }
  return { hadSlip: !!old };
}

/**
 * C_TIDE_SETTLE {period} -> S_TIDE_RESULT. `period` is the tide whose slip is
 * settled (the tide that just ended; new hotspot is the one realized at its
 * Turn). A client keying by the NEW period k is also accepted while its
 * predecessor awaits settlement or has a cached result. Cached per period;
 * repeats re-emit the same result with no balance change. Outcome 'none' (no
 * slip held) never changes the balance and never pays a courtesy chit.
 */
export function tideSettle(state, ctx, msg, emit, reject) {
  const tb = state.tidebook;
  const cfg = ctx.tidebookCfg;
  const cur = state.period;
  if (!Number.isInteger(msg.period)) return reject('C_TIDE_SETTLE', 'BAD_INPUT', 'Missing tide period.');
  let target = msg.period;
  if (target === cur && cur > 0 && (tb.unsettled.has(cur - 1) || tb.resultCache.has(cur - 1))) {
    target = cur - 1; // alias keyed by the new period k, including cached retries
  }
  if (tb.resultCache.has(target)) {
    emit({ ...tb.resultCache.get(target) });
    return;
  }
  if (target >= cur) {
    return reject('C_TIDE_SETTLE', 'NOT_READY', 'The tide has not turned yet.');
  }
  const newHs = state.hotspots[target + 1];
  const newAtoll = newHs ? newHs.atollIndex : state.hotspots[cur].atollIndex;
  const held = tb.unsettled.get(target) ?? null;
  const result = {
    type: 'S_TIDE_RESULT',
    period: target,
    hadSlip: !!held,
    outcome: 'none',
    pickAtoll: held ? held.atoll : null,
    pickAtollName: held ? held.atollName : null,
    newAtoll,
    newAtollName: ctx.atollNames[newAtoll] ?? null,
    stake: held ? held.stake : 0,
    stakeTenths: held ? held.stakeTenths : 0,
    returnTenths: 0,
    balanceTenths: tb.balanceTenths,
    courtesy: false,
    courtesyTenths: 0,
    creditTenths: 0,
  };
  if (!held) {
    tb.resultCache.set(target, result);
    tb.lastResult = result;
    emit({ ...result });
    return;
  }
  const cands = candidatesForPeriod(state, ctx, target);
  const inCandidates = cands.some((c) => c.atoll === newAtoll);
  if (!inCandidates) {
    result.outcome = 'void';
    result.returnTenths = held.stakeTenths;
  } else if (newAtoll === held.atoll) {
    result.outcome = 'win';
    result.returnTenths = returnsTenths(held.stake, held.multiplierCents);
  } else {
    result.outcome = 'lose';
    result.returnTenths = 0;
  }
  tb.balanceTenths += result.returnTenths;
  if (tb.balanceTenths < cfg.courtesyBelowTenths) {
    result.courtesy = true;
    result.courtesyTenths = cfg.courtesyCreditTenths;
    tb.balanceTenths += result.courtesyTenths;
  }
  result.creditTenths = result.returnTenths + result.courtesyTenths;
  result.balanceTenths = tb.balanceTenths;

  const s = tb.session;
  s.settled += 1;
  s.stakedChits += held.stake; // session "staked" counts slips carried into settlement
  if (result.outcome === 'win') {
    s.wins += 1;
    s.streak += 1;
    if (s.streak > s.bestStreak) s.bestStreak = s.streak;
    s.landingBook[held.atoll] += 1;
    if (!s.bestCall || held.multiplier > s.bestCall.multiplier) {
      s.bestCall = { atoll: held.atoll, atollName: held.atollName, multiplier: held.multiplier };
    }
  } else if (result.outcome === 'lose') {
    s.losses += 1;
    s.streak = 0;
  }
  s.netTenths += result.creditTenths - held.stakeTenths;
  tb.unsettled.delete(target);
  tb.resultCache.set(target, result);
  tb.lastResult = result;
  emit({ ...result });
}
