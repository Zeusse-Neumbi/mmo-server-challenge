// Fishing actions: cast, reel in, hook, and the per-tick cast timers.
// Deterministic: every random draw comes from state.rng (SplitMix64 seeded
// from the session seed). Fight replay + tag live in landing.js.
//
// Cast target -> outcome
//   * Titan cast: target within hotspotRadius (200 u) of the hotspot,
//     tickInPeriod < lockTick (1,000), not tagged this period, and not in
//     the 3 s Titan spook lockout. Allowed even when the hold is full.
//   * Fish cast: weighted species roll for the target zone. Wake-adjacent
//     targets and structure targets bite faster; the first cast after join
//     is capped at firstCastBiteCapS.

import {
  STAT, speciesWeight, rollWeight, fightDifficulty, hookWindowMs, fightParams,
} from '../engine/rules.js';
import { styleIndex } from '../engine/fight.js';
import { round6, isFiniteNumber } from './util.js';
import { zoneAt } from './state.js';

export const TITAN_COMMA_ID = 2;

export function titanForPeriod(ctx, period) {
  const n = ctx.titans.length;
  return ctx.titans[((period % n) + n) % n];
}

export function getTitan(ctx, titanId) {
  return ctx.titans.find((t) => t.id === titanId) || ctx.titans[titanId] || ctx.titans[0];
}

/** Wake bonus row for a crowd count (rows sorted by minCrowd in gameplay.json). */
export function wakeRowForCrowd(wakeBonus, crowd) {
  for (const row of wakeBonus) {
    if (crowd >= row.minCrowd && crowd <= row.maxCrowd) return row;
  }
  return wakeBonus[0];
}

export function bandName(ctx, band) {
  return ctx.bands[band]?.name ?? String(band);
}

/** Phases for a Titan: [{style: numeric, threshold: fraction 0..1}] (first 0). */
export function titanPhases(titan) {
  const styles = titan.styles || [];
  const thresholds = titan.thresholds || [];
  return styles.map((style, i) => {
    let th = 0;
    if (i > 0) {
      th = Number(thresholds[i - 1] ?? (i === 1 ? 55 : 80));
      if (th > 1) th = th / 100;
    }
    return { style: styleIndex(style), threshold: th };
  });
}

/**
 * TitanFight inputs from gameplay.titanFight (rounded to 6 decimals).
 * Returns { params: {h,fill,drain,sc,rs,style,maxTicks}, phases, pauseOnPhaseChange }.
 */
export function titanFightParams(ctx, titan, eff) {
  const cfg = ctx.titanFightCfg || {};
  const per = cfg.perTitan || {};
  const base = per[String(titan.id)] ?? per[titan.id] ?? cfg.base ?? { h: 0.3, fill: 0.0015, drain: 0.001875, sc: 0.42, rs: 1.45 };
  const stats = eff || [];
  const rod = Number(stats[STAT.ROD]) || 0;
  const reel = Number(stats[STAT.REEL]) || 0;
  const line = Number(stats[STAT.LINE]) || 0;
  const phases = titanPhases(titan);
  const params = {
    h: round6(base.h * (1 + rod)),
    fill: round6(base.fill * (1 + reel)),
    drain: round6(base.drain * (1 - line)),
    sc: round6(base.sc),
    rs: round6(base.rs),
    style: phases[0].style,
    maxTicks: ctx.titanTimeoutTicks,
  };
  const pauseOnPhaseChange = titan.pauseOnPhaseChange !== undefined ? !!titan.pauseOnPhaseChange : titan.id === TITAN_COMMA_ID;
  return { params, phases, pauseOnPhaseChange };
}

function fishParams(ctx, species, difficulty, eff) {
  const params = fightParams(species, difficulty, eff[STAT.ROD], eff[STAT.REEL], eff[STAT.LINE]);
  params.maxTicks = ctx.maxTicks;
  return params;
}

function inAnyStructure(ctx, x, y) {
  for (const s of ctx.structures) {
    const dx = x - s.x;
    const dy = y - s.y;
    if (dx * dx + dy * dy <= s.r * s.r) return true;
  }
  return false;
}

function rollNibbles(state, ctx, delayS, biteTick) {
  const n = state.rng.below(3);
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = delayS * (0.3 + 0.55 * state.rng.f64());
    const tick = state.tick + Math.max(1, Math.ceil(t * ctx.tickHz));
    if (tick < biteTick) out.push(tick);
  }
  out.sort((a, b) => a - b);
  return out;
}

/** C_CAST {x, y} -> S_CAST_OK | S_REJECT */
export function castLine(state, ctx, msg, emit, reject) {
  const rej = (reason, message) => reject('C_CAST', reason, message);
  const p = state.player;
  const x = msg.x;
  const y = msg.y;
  if (!isFiniteNumber(x) || !isFiniteNumber(y)) return rej('BAD_INPUT', 'Cast at a point on the water.');
  if (state.cast || state.fight) return rej('BAD_STATE', 'A line is already out.');
  if (p.dirX !== 0 || p.dirY !== 0) return rej('BAD_STATE', 'Stop to cast.');
  const dx = x - p.x;
  const dy = y - p.y;
  if (Math.sqrt(dx * dx + dy * dy) > ctx.castRange) return rej('OUT_OF_RANGE', 'Out of casting range.');
  if (!(x >= 0 && y >= 0 && x <= ctx.size && y <= ctx.size)) return rej('NOT_WATER', 'Cast at fishable water.');
  const zone = zoneAt(ctx, x, y);
  const launch = ctx.launches[p.launchLevel] || ctx.launches[0];
  const zoneMax = launch.zoneMax ?? p.launchLevel;
  if (zone > zoneMax) {
    let needed = null;
    for (let l = p.launchLevel + 1; l < ctx.launches.length; l++) {
      needed = ctx.launches[l];
      if ((needed.zoneMax ?? l) >= zone) break;
    }
    return rej('ZONE_LOCKED', `Needs ${needed ? needed.name : 'a bigger launch'}.`);
  }
  const hs = state.hotspots[state.period];
  const periodTick = state.tick % ctx.periodTicks;
  const titan = titanForPeriod(ctx, state.period);
  const dHot = Math.sqrt((x - hs.x) * (x - hs.x) + (y - hs.y) * (y - hs.y));
  const tagged = p.taggedPeriods.includes(state.period);
  const titanEligible =
    ctx.titans.length > 0 &&
    dHot <= ctx.hotspotRadius &&
    periodTick < ctx.lockTick &&
    !tagged &&
    state.tick >= state.titanLockoutUntilTick;
  if (p.hold.length >= launch.hold && !titanEligible) {
    return rej('COOLER_FULL', 'Hold full — dock at a station to sell.');
  }
  if (titanEligible) castTitan(state, ctx, emit, x, y, zone, titan, hs);
  else castFish(state, ctx, emit, x, y, zone, hs);
}

function castTitan(state, ctx, emit, x, y, zone, titan, hs) {
  const p = state.player;
  const combat = ctx.combat;
  const crowdBots = state.bots.countWithin(hs.x, hs.y, ctx.wakeCrowdRadius);
  const pdx = p.x - hs.x;
  const pdy = p.y - hs.y;
  const playerIn = pdx * pdx + pdy * pdy <= ctx.wakeCrowdRadius * ctx.wakeCrowdRadius;
  const crowd = crowdBots + (playerIn ? 1 : 0);
  const row = wakeRowForCrowd(ctx.wakeBonus, crowd);
  const wake = {
    crowd,
    badge: row.badge ?? null,
    bountyMult: row.bountyMult ?? 1,
    biteDeltaS: row.biteDeltaS ?? 0,
    promoteBand: row.promoteBand ?? 0,
    atollIndex: hs.atollIndex,
    atollName: ctx.atollNames[hs.atollIndex],
  };
  const minS = combat.titanBiteMinS ?? 1.2;
  const maxS = combat.titanBiteMaxS ?? 2.8;
  const u = state.rng.f64();
  const raw = (minS + u * (maxS - minS)) * (1 - p.eff[STAT.BITE]);
  let delay = Math.max(combat.titanBiteFloorS ?? 0.9, raw - (wake.biteDeltaS || 0));
  if (!state.firstCastDone) delay = Math.min(delay, combat.firstCastBiteCapS ?? 2.5);
  const biteTick = state.tick + Math.max(1, Math.ceil(delay * ctx.tickHz));
  const nibbles = rollNibbles(state, ctx, delay, biteTick);
  state.firstCastDone = true;
  state.cast = {
    x, y, kind: 'titan', zone, phase: 'waiting', period: state.period,
    titanId: titan.id, titanName: titan.name,
    biteTick, nibbles, nibIndex: 0,
    windowMs: titan.biteWindowMs, hookUntilTick: null, castTick: state.tick,
    wake, atollIndex: hs.atollIndex, atollName: ctx.atollNames[hs.atollIndex],
  };
  emit({
    type: 'S_CAST_OK', x, y, kind: 'titan', zone,
    titanId: titan.id, wakeCrowd: crowd, wakeBadge: wake.badge, biteTick,
  });
}

function castFish(state, ctx, emit, x, y, zone, hs) {
  const p = state.player;
  const rng = state.rng;
  const combat = ctx.combat;
  const luck = p.eff[STAT.LUCK];
  const dHot = Math.sqrt((x - hs.x) * (x - hs.x) + (y - hs.y) * (y - hs.y));
  const inWake = dHot <= ctx.hotspotRadius;
  let sp = null;
  let bestK = Infinity;
  for (const s of ctx.speciesList) {
    if (s.zone !== zone) continue;
    const w = speciesWeight(s, luck, inWake);
    const k = -Math.log(1 - rng.f64()) / w;
    if (k < bestK) { bestK = k; sp = s; }
  }
  if (!sp) sp = ctx.speciesList[0];
  const [weightHundredths, band] = rollWeight(sp, luck, rng.f64(), rng.f64(), rng.f64());
  const difficulty = fightDifficulty(sp, weightHundredths);
  const u = rng.f64();
  const minS = combat.fishBiteMinS ?? 3;
  const maxS = combat.fishBiteMaxS ?? 15;
  let delay = (minS + u * (maxS - minS)) * (1 - p.eff[STAT.BITE]);
  if (inWake) delay *= combat.wakeBiteFactor ?? 0.5;
  if (inAnyStructure(ctx, x, y)) delay *= combat.structureBiteFactor ?? 0.6;
  delay = Math.max(1.5, delay);
  if (!state.firstCastDone) delay = Math.min(delay, combat.firstCastBiteCapS ?? 2.5);
  const biteTick = state.tick + Math.max(1, Math.ceil(delay * ctx.tickHz));
  const nibbles = rollNibbles(state, ctx, delay, biteTick);
  state.firstCastDone = true;
  state.cast = {
    x, y, kind: 'fish', zone, phase: 'waiting', period: state.period,
    speciesId: sp.id, weightHundredths, band, difficulty,
    biteTick, nibbles, nibIndex: 0,
    windowMs: hookWindowMs(sp), hookUntilTick: null, castTick: state.tick,
  };
  emit({ type: 'S_CAST_OK', x, y, kind: 'fish', zone, biteTick });
}

/** C_REEL_IN {} -> S_REEL_IN (cancels a waiting/biting line). */
export function reelIn(state, ctx, msg, emit, reject) {
  if (!state.cast) return reject('C_REEL_IN', 'BAD_STATE', 'No line is out.');
  state.cast = null;
  emit({ type: 'S_REEL_IN' });
}

function startFightEvent(params, extra) {
  return {
    type: 'S_FIGHT_START', seed: extra.seed,
    params: { h: params.h, fill: params.fill, drain: params.drain, sc: params.sc, rs: params.rs, style: params.style, maxTicks: params.maxTicks },
    isTitan: extra.isTitan,
    ...(extra.isTitan ? { titanId: extra.titanId, phases: extra.phases, pauseOnPhaseChange: extra.pauseOnPhaseChange } : { speciesId: extra.speciesId }),
  };
}

/** C_HOOK {} — early hook spooks; inside the window it starts the fight. */
export function hookLine(state, ctx, msg, emit, reject) {
  const rej = (reason, message) => reject('C_HOOK', reason, message);
  const cast = state.cast;
  if (!cast) return rej('BAD_STATE', 'No line is out.');
  const lockoutTicks = () => Math.round((ctx.combat.fleeLockoutS ?? 3) * ctx.tickHz);
  if (cast.phase === 'waiting') {
    state.cast = null;
    const isTitan = cast.kind === 'titan';
    if (isTitan) state.titanLockoutUntilTick = state.tick + lockoutTicks();
    emit({
      type: 'S_SPOOKED', isTitan, reason: 'early',
      ...(isTitan ? { titanId: cast.titanId, lockoutUntilTick: state.titanLockoutUntilTick } : {}),
    });
    return;
  }
  if (cast.hookUntilTick != null && state.tick > cast.hookUntilTick) {
    expireBite(state, ctx, emit);
    return;
  }
  const seed = state.rng.u32();
  if (cast.kind === 'fish') {
    const sp = ctx.speciesById.get(cast.speciesId);
    const params = fishParams(ctx, sp, cast.difficulty, state.player.eff);
    state.fight = {
      isTitan: false, speciesId: cast.speciesId, speciesName: sp.name,
      weightHundredths: cast.weightHundredths, band: cast.band, difficulty: cast.difficulty,
      seed, params, phases: null, pauseOnPhaseChange: false, ready: false,
      period: state.period, atollIndex: null, atollName: null,
    };
    state.cast = null;
    emit(startFightEvent(params, { seed, isTitan: false, speciesId: cast.speciesId }));
    return;
  }
  const titan = getTitan(ctx, cast.titanId);
  const fp = titanFightParams(ctx, titan, state.player.eff);
  state.fight = {
    isTitan: true, titanId: titan.id, titanName: titan.name, seed,
    params: fp.params, phases: fp.phases, pauseOnPhaseChange: fp.pauseOnPhaseChange,
    ready: false, period: cast.period, wake: cast.wake,
    atollIndex: cast.atollIndex, atollName: cast.atollName,
  };
  state.cast = null;
  emit(startFightEvent(fp.params, {
    seed, isTitan: true, titanId: titan.id,
    phases: fp.phases.map((p) => ({ style: p.style, threshold: p.threshold })),
    pauseOnPhaseChange: fp.pauseOnPhaseChange,
  }));
}

function expireBite(state, ctx, emit) {
  const cast = state.cast;
  if (!cast) return;
  state.cast = null;
  const isTitan = cast.kind === 'titan';
  if (!isTitan) {
    emit({ type: 'S_MISSED', isTitan: false });
    return;
  }
  state.titanLockoutUntilTick = state.tick + Math.round((ctx.combat.fleeLockoutS ?? 3) * ctx.tickHz);
  emit({ type: 'S_MISSED', isTitan: true, titanId: cast.titanId });
  emit({
    type: 'S_SPOOKED', isTitan: true, reason: 'titan_missed', titanId: cast.titanId,
    lockoutUntilTick: state.titanLockoutUntilTick,
  });
}

/** Per-tick cast timers: nibbles, bite start, hook-window expiry. */
export function tickCast(state, ctx, emit) {
  const c = state.cast;
  if (!c) return;
  const tick = state.tick;
  if (c.phase === 'waiting') {
    while (c.nibIndex < c.nibbles.length && c.nibbles[c.nibIndex] <= tick) {
      emit({ type: 'S_NIBBLE' });
      c.nibIndex += 1;
    }
    if (tick >= c.biteTick) {
      c.phase = 'biting';
      c.hookUntilTick = tick + Math.max(1, Math.ceil(c.windowMs / ctx.tickMs));
      emit({
        type: 'S_BITE', windowMs: c.windowMs, deadlineTick: c.hookUntilTick,
        isTitan: c.kind === 'titan',
        ...(c.kind === 'titan' ? { titanId: c.titanId } : {}),
      });
    }
  } else if (c.phase === 'biting' && tick > c.hookUntilTick) {
    expireBite(state, ctx, emit);
  }
}

/**
 * Hush (tickInPeriod === lockTick): a not-yet-hooked Titan line cancels
 * calmly with S_REEL_IN {reason:'hush'} — no lockout, no spook, no missed.
 */
export function cancelTitanAtHush(state, emit) {
  const c = state.cast;
  if (!c || c.kind !== 'titan') return false;
  state.cast = null;
  emit({ type: 'S_REEL_IN', reason: 'hush', isTitan: true, titanId: c.titanId });
  return true;
}

/** Sorted strictly ascending integer toggle ticks within [0, maxTicks). */
export function validateToggles(toggles, maxTicks) {
  if (!Array.isArray(toggles)) return false;
  let prev = -1;
  for (const t of toggles) {
    if (!Number.isInteger(t) || t < 0 || t >= maxTicks || t <= prev) return false;
    prev = t;
  }
  return true;
}
