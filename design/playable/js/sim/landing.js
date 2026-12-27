// Fight resolution: replay the client's toggle list through the shared rules
// (engine/fight.js), apply fish catches to hold/log/cash, and settle Titan
// tags (band roll, Wake bonus, bounty, stamps, rank). C_FIGHT_END is never
// wall-clock checked; C_TAG is idempotent per tide.

import { STAT, fishValueCents, bountyCents } from '../engine/rules.js';
import { replay, replayTitan } from '../engine/fight.js';
import { bandName, getTitan, validateToggles } from './fishing.js';

/** Inhuman fight input: more than 15 button changes per second (rules.rs). */
export function looksInhuman(toggles, ticks) {
  return toggles / Math.max(ticks / 60, 1) > 15;
}

/** Weighted Titan band roll (gameplay.bands default 85/12/3). */
export function rollBandIndex(bands, u) {
  const total = bands.reduce((a, b) => a + b.weight, 0);
  let acc = 0;
  for (let i = 0; i < bands.length; i++) {
    acc += bands[i].weight / total;
    if (u < acc) return i;
  }
  return bands.length - 1;
}

/** Titan weight in hundredths inside the rolled band's ordered sub-range. */
export function rollTitanWeight(titan, band, u) {
  const wLo = titan.weightLb?.[0] ?? 100;
  const wHi = titan.weightLb?.[1] ?? wLo;
  const lo = Math.round(wLo * 100);
  const hi = Math.max(lo, Math.round(wHi * 100));
  const span = hi - lo + 1;
  const cut1 = Math.min(hi, lo + Math.floor(span / 3));
  const cut2 = Math.min(hi, lo + Math.floor((span * 2) / 3));
  const idx = Math.max(0, Math.min(2, Math.trunc(band)));
  const start = idx === 0 ? lo : idx === 1 ? cut1 : cut2;
  const end = Math.max(start, idx === 0 ? cut1 - 1 : idx === 1 ? cut2 - 1 : hi);
  const f = Math.max(0, Math.min(0.999999999, Number(u) || 0));
  return start + Math.floor(f * (end - start + 1));
}

/** C_FIGHT_END {toggles} -> S_CAUGHT | S_ESCAPED | S_TAG_READY */
export function fightEnd(state, ctx, msg, emit, reject, feed) {
  const rej = (reason, message) => reject('C_FIGHT_END', reason, message);
  const f = state.fight;
  if (!f) return rej('BAD_STATE', 'No fight is in progress.');
  if (f.ready) return rej('BAD_STATE', 'The Titan is already at the surface — tap Tag.');
  const toggles = msg.toggles === undefined ? [] : msg.toggles;
  if (!validateToggles(toggles, f.params.maxTicks)) return rej('BAD_INPUT', 'Invalid fight input.');

  let rep;
  if (f.isTitan) {
    const r = replayTitan(f.seed, f.params, {
      phases: f.phases,
      pauseOnPhaseChange: f.pauseOnPhaseChange,
      timeoutTicks: f.params.maxTicks,
    }, toggles);
    rep = { outcome: r.result, ticks: r.ticks, phasesReached: r.phaseIndex + 1, progress: r.progress };
  } else {
    const r = replay(f.seed, f.params, toggles);
    rep = { outcome: r.result, ticks: r.ticks, phasesReached: 1, progress: 0 };
  }

  if (!f.isTitan) {
    state.fight = null;
    if (rep.outcome === 'landed') emit(recordCatch(state, ctx, f, toggles, rep));
    else emit({ type: 'S_ESCAPED', kind: 'fish', reason: 'escaped', ticks: rep.ticks });
    return;
  }
  if (rep.outcome === 'tag_ready') {
    f.ready = true;
    f.lastReplay = { ticks: rep.ticks, phasesReached: rep.phasesReached };
    emit({ type: 'S_TAG_READY', titanId: f.titanId, period: f.period, ticks: rep.ticks, phasesReached: rep.phasesReached });
    return;
  }
  const titan = getTitan(ctx, f.titanId);
  state.fight = null;
  emit({
    type: 'S_ESCAPED', kind: 'titan', reason: 'escaped',
    titanId: f.titanId, titanName: titan.name, period: f.period, ticks: rep.ticks,
  });
  if (feed) feed('TITAN_ESCAPE', { atoll: f.atollName, titan: titan.name });
}

function recordCatch(state, ctx, f, toggles, rep) {
  const p = state.player;
  const log = p.log;
  const sp = ctx.speciesById.get(f.speciesId);
  const w = f.weightHundredths;
  const valueCents = fishValueCents(sp, w, p.eff[STAT.MARKET]);
  const bounty = bountyCents(sp, w);
  const first = !log.seen[sp.id];
  const pb = w > (log.personalBest[sp.id] || 0);
  log.seen[sp.id] = true;
  if (pb) log.personalBest[sp.id] = w;
  log.speciesCounts[sp.id] += 1;
  const release = sp.price == null;
  if (release) p.cashCents += bounty;
  else p.hold.push({ speciesId: sp.id, weightHundredths: w, band: f.band, valueCents });
  let dexRewardCents = 0;
  const zoneSpecies = ctx.speciesList.filter((s) => s.zone === sp.zone);
  const zoneComplete = zoneSpecies.length > 0 && zoneSpecies.every((s) => log.seen[s.id]);
  if (zoneComplete && !log.seaZoneRewardsPaid[sp.zone]) {
    log.seaZoneRewardsPaid[sp.zone] = true;
    const z = ctx.zones.find((zz) => zz.id === sp.zone);
    dexRewardCents = z ? z.rewardCents ?? 0 : 0;
    p.cashCents += dexRewardCents;
  }
  const flagged = looksInhuman(toggles.length, rep.ticks);
  const holdCap = (ctx.launches[p.launchLevel] || ctx.launches[0]).hold;
  return {
    type: 'S_CAUGHT',
    speciesId: sp.id,
    speciesName: sp.name,
    weightHundredths: w,
    weightLb: w / 100,
    band: f.band,
    bandName: bandName(ctx, f.band),
    valueCents,
    bountyCents: bounty,
    dexRewardCents,
    flags: { first, personalBest: pb, release, trophy: f.band === 1, record: f.band === 2, flagged },
    isTitan: false,
    holdCount: p.hold.length,
    holdCap,
    cashCents: p.cashCents,
  };
}

/** C_TAG {period?} — idempotent per period; pays bounty + any new stamp bonus. */
export function tagTitan(state, ctx, msg, emit, reject, feed) {
  const rej = (reason, message) => reject('C_TAG', reason, message);
  const f = state.fight;
  if (!f || !f.isTitan || !f.ready) {
    let key = Number.isInteger(msg.period) ? msg.period : null;
    if (key == null && !state.fight && state.lastTaggedPeriod != null) key = state.lastTaggedPeriod;
    if (key != null && state.tagCache.has(key)) {
      emit({ ...state.tagCache.get(key) });
      return;
    }
    return rej('NOT_READY', 'No Titan is ready to tag.');
  }
  const period = f.period;
  if (state.tagCache.has(period)) {
    state.fight = null;
    emit({ ...state.tagCache.get(period) });
    return;
  }
  const p = state.player;
  const log = p.log;
  if (p.taggedPeriods.includes(period)) return rej('BAD_STATE', 'This Titan already wears your tag.');
  const titan = getTitan(ctx, f.titanId);
  const bands = ctx.bands;
  const rolled = rollBandIndex(bands, state.rng.f64());
  const promote = Math.max(0, Math.floor(f.wake?.promoteBand ?? 0));
  const band = Math.min(bands.length - 1, rolled + promote);
  const bandMult = bands[band].mult;
  const wakeMult = f.wake?.bountyMult ?? 1;
  const baseBountyCents = titan.baseBountyCents;
  const bounty = Math.round((baseBountyCents * bandMult * wakeMult) / 100) * 100;
  const weightHundredths = rollTitanWeight(titan, band, state.rng.f64());
  const prevBest = log.titanBestWeightHundredths[titan.id] ?? 0;
  const bestHundredths = Math.max(prevBest, weightHundredths);
  const landings = (log.titanLandings[titan.id] ?? 0) + 1;

  const stamps = ctx.stamps;
  let stampTierIndex = -1;
  for (let i = 0; i < stamps.length; i++) {
    if (landings >= stamps[i].landings) stampTierIndex = i;
  }
  // Stamp slots are monotonic: slot i flips (and pays its bonus once) on the
  // landing that reaches stamps[i].landings.
  const slots = log.titanStamps[titan.id];
  let newStamp = false;
  let stampBonusCents = 0;
  if (stampTierIndex >= 0) {
    if (!slots[stampTierIndex]) {
      newStamp = true;
      stampBonusCents = stamps[stampTierIndex].bonusCents ?? 0;
    }
    for (let i = 0; i <= stampTierIndex && i < slots.length; i++) slots[i] = true;
  }
  log.titanLandings[titan.id] = landings;
  log.titanBestWeightHundredths[titan.id] = bestHundredths;
  p.cashCents += bounty + stampBonusCents;
  p.taggedPeriods.push(period);
  state.lastTaggedPeriod = Math.max(state.lastTaggedPeriod ?? -1, period);

  let seenCount = 0;
  for (const s of log.seen) if (s) seenCount += 1;
  let stampsTotal = 0;
  for (const sl of log.titanStamps) for (const s of sl) if (s) stampsTotal += 1;
  const fullAlmanac = stampsTotal >= ctx.fullAlmanacStamps;
  const rank = ctx.rules.computeRank(stampsTotal, seenCount);
  const result = {
    type: 'S_TAG_RESULT',
    period,
    titanId: titan.id,
    titanName: titan.name,
    band,
    bandName: bands[band].name,
    rolledBand: rolled,
    promoteBand: promote,
    wakeBadge: f.wake?.badge ?? null,
    wakeCrowd: f.wake?.crowd ?? 0,
    wakeBountyMult: wakeMult,
    baseBountyCents,
    bountyCents: bounty,
    stampTier: stampTierIndex >= 0 ? stamps[stampTierIndex].name : null,
    stampTierIndex,
    stampBonusCents,
    landings,
    personalBestLb: bestHundredths / 100,
    weightHundredths,
    weightLb: weightHundredths / 100,
    newStamp,
    rankIndex: rank.rankIndex,
    rankName: rank.rankName,
    points: rank.points,
    fullAlmanac,
    stampsTotal,
    stampsMax: ctx.fullAlmanacStamps,
    cashCents: p.cashCents,
  };
  state.fight = null;
  state.cast = null;
  state.tagCache.set(period, result);
  emit({ ...result });
  if (feed) feed('TAG_SEEN', { titan: titan.name, atoll: f.atollName });
}
