// Builds the read-only view the UI reads (adapter.getView()). A fresh plain
// object is returned on every call so callers may keep or diff snapshots.
// `view.bots` is the live fleet array for the renderer (read-only by contract).

import { phaseAtTickInPeriod, phaseLabel, secondsToTurn } from './clock.js';
import { candidatesForPeriod } from './candidates.js';
import { dockedAt, zoneAt } from './state.js';

export function computeTitanStampsTotal(player) {
  let n = 0;
  for (const slots of player.log.titanStamps) for (const s of slots) if (s) n += 1;
  return n;
}

function copySlip(slip) {
  if (!slip) return null;
  return {
    atoll: slip.atoll,
    atollName: slip.atollName,
    stake: slip.stake,
    stakeTenths: slip.stakeTenths,
    period: slip.period,
    percent: slip.percent,
    multiplierCents: slip.multiplierCents,
    multiplier: slip.multiplier,
    returnsTenths: slip.returnsTenths,
    locked: !!slip.locked,
  };
}

// Lightweight per-frame state for client.frame(); avoids rebuilding the full
// snapshot (arrays/logs) at 60 Hz. Everything else refreshes on events/sends.
export function buildRenderState(state, ctx) {
  const tick = state.tick;
  const periodTick = tick % ctx.periodTicks;
  const phase = phaseAtTickInPeriod(periodTick);
  const hs = state.hotspots[state.period];
  const p = state.player;
  const crowdAtWake = state.bots.countWithin(hs.x, hs.y, ctx.wakeCrowdRadius);
  const inWake = dist2(p.x, p.y, hs.x, hs.y) <= ctx.wakeCrowdRadius * ctx.wakeCrowdRadius;
  return {
    tick,
    period: state.period,
    periodTick,
    t: periodTick / ctx.tickHz,
    phase,
    phaseLabel: phaseLabel(phase),
    secondsToTurn: secondsToTurn(tick),
    wakeCrowd: crowdAtWake + (inWake ? 1 : 0),
    canDredge: !state.cast && !state.fight && !state.dredge.pending && tick >= state.dredge.readyTick,
    useBusy: !!state.dredge.pending,
    useReplyTick: state.dredge.pending ? state.dredge.pending.replyTick : 0,
    chatReadyTick: state.chatReadyTick,
    dredgeReadyTick: state.dredge.readyTick,
    player: {
      x: p.x,
      y: p.y,
      dirX: p.dirX,
      dirY: p.dirY,
      moving: p.dirX !== 0 || p.dirY !== 0,
      docked: dockedAt(ctx, p.x, p.y),
      zone: zoneAt(ctx, p.x, p.y),
      stationsVisited: p.stationsVisited.slice(),
      stationsVisitedTide: p.stationsVisitedTide.slice(),
    },
  };
}

export function buildView(state, ctx) {
  const tick = state.tick;
  const periodTick = tick % ctx.periodTicks;
  const phase = phaseAtTickInPeriod(periodTick);
  const hs = state.hotspots[state.period];
  const hotspotAtollName = ctx.atollNames[hs.atollIndex] ?? null;
  const titan = ctx.titans[state.period % ctx.titans.length];
  const p = state.player;
  const log = p.log;
  const launch = ctx.launches[p.launchLevel] || ctx.launches[0];
  const holdCap = launch ? launch.hold : 6;
  const docked = dockedAt(ctx, p.x, p.y);
  const crowdAtWake = state.bots.countWithin(hs.x, hs.y, ctx.wakeCrowdRadius);
  const playerAtWake = dist2(p.x, p.y, hs.x, hs.y) <= ctx.wakeCrowdRadius * ctx.wakeCrowdRadius;

  const hold = p.hold.map((f) => {
    const sp = ctx.speciesById.get(f.speciesId);
    return {
      speciesId: f.speciesId,
      name: sp ? sp.name : `Species ${f.speciesId}`,
      weightHundredths: f.weightHundredths,
      weightLb: f.weightHundredths / 100,
      valueCents: f.valueCents,
      rarity: sp ? sp.rarity : 0,
      band: f.band,
    };
  });
  const holdValueCents = hold.reduce((a, f) => a + f.valueCents, 0);

  const seenCount = log.seen.reduce((a, s) => a + (s ? 1 : 0), 0);
  const stampsTotal = computeTitanStampsTotal(p);
  const rank = ctx.rules.computeRank(stampsTotal, seenCount);
  const fullAlmanac = stampsTotal >= ctx.fullAlmanacStamps;

  const byZone = ctx.zones.map((z) => {
    const ids = ctx.speciesList.filter((s) => s.zone === z.id);
    const seen = ids.reduce((a, s) => a + (log.seen[s.id] ? 1 : 0), 0);
    return {
      id: z.id,
      name: z.name,
      seen,
      total: ids.length,
      complete: ids.length > 0 && seen === ids.length,
      rewardCents: z.rewardCents ?? 0,
      completePaid: !!log.seaZoneRewardsPaid[z.id],
    };
  });

  const taggedThisPeriod = p.taggedPeriods.includes(state.period);

  // ----- Tidebook -----
  const tb = state.tidebook;
  const candidates = candidatesForPeriod(state, ctx, state.period).map((c) => ({ ...c }));
  const locked = periodTick >= ctx.lockTick;
  const slip = copySlip(tb.slip);
  const pendingKeys = tb.unsettled && tb.unsettled.size ? [...tb.unsettled.keys()] : [];
  const pending = pendingKeys.length ? copySlip(tb.unsettled.get(Math.max(...pendingKeys))) : null;
  const result = tb.lastResult ? { ...tb.lastResult } : null;
  const session = tb.session;

  // ----- Crates -----
  const closing = periodTick >= ctx.openEnd;
  const cr = state.crates;
  const offers = ctx.crates.map((crate, i) => {
    const priceCents = ctx.rules.boxPriceCents(crate, cr.bought[i]);
    const unlocked = p.launchLevel >= crate.launchLevel;
    const soldOut = crate.maxBought != null && cr.bought[i] >= crate.maxBought;
    const affordable = p.cashCents >= priceCents;
    const canStart = docked && unlocked && !cr.pendingPick && !soldOut && affordable && !closing;
    const odds = ctx.rules.boxOdds(crate, cr.sinceEpic[i], cr.sinceLegendary[i]);
    return {
      tier: crate.tier,
      key: crate.key,
      name: crate.name,
      priceCents,
      basePriceCents: crate.basePriceCents,
      launchLevel: crate.launchLevel,
      unlocked,
      maxBought: crate.maxBought ?? null,
      bought: cr.bought[i],
      soldOut,
      affordable,
      canStart,
      docked,
      odds,
      sinceEpic: cr.sinceEpic[i],
      sinceLegendary: cr.sinceLegendary[i],
    };
  });
  let pendingPick = null;
  if (cr.pendingPick) {
    pendingPick = {
      tier: cr.pendingPick.tier,
      priceCents: cr.pendingPick.priceCents,
      cards: cr.pendingPick.cards.map((card) => ({ ...card })),
    };
  }

  // ----- Cast / fight -----
  let cast = null;
  if (state.cast) {
    const c = state.cast;
    cast = {
      x: c.x,
      y: c.y,
      kind: c.kind,
      zone: c.zone,
      waiting: c.phase === 'waiting',
      biting: c.phase === 'biting',
      deadlineTick: c.hookUntilTick ?? null,
      biteTick: c.biteTick,
      windowMs: c.windowMs,
      hookWindowMs: c.windowMs,
      titanId: c.kind === 'titan' ? c.titanId : null,
      speciesId: c.kind === 'fish' ? c.speciesId : null,
      wakeBadge: c.wake ? c.wake.badge : null,
      wakeCrowd: c.wake ? c.wake.crowd : 0,
      castTick: c.castTick,
    };
  }
  let fight = null;
  if (state.fight) {
    const f = state.fight;
    fight = {
      isTitan: f.isTitan,
      titanId: f.isTitan ? f.titanId : null,
      speciesId: f.isTitan ? null : f.speciesId,
      ready: !!f.ready,
      period: f.period,
      replaysRemaining: 0,
      phases: f.phases ? f.phases.map((ph) => ({ style: ph.style, threshold: ph.threshold })) : null,
      pauseOnPhaseChange: !!f.pauseOnPhaseChange,
      wake: f.wake ? { crowd: f.wake.crowd, badge: f.wake.badge, bountyMult: f.wake.bountyMult, promoteBand: f.wake.promoteBand } : null,
      atollIndex: f.atollIndex ?? null,
      atollName: f.atollName ?? null,
    };
  }

  const canDredge = !state.cast && !state.fight && !state.dredge.pending && tick >= state.dredge.readyTick;

  return {
    tick,
    period: state.period,
    periodTick,
    wakeCloseTick: ctx.wakeCloseTick,
    t: periodTick / ctx.tickHz,
    phase,
    phaseLabel: phaseLabel(phase),
    secondsToTurn: secondsToTurn(tick),
    joined: state.joined,
    callSign: p.callSign,
    hotspot: {
      x: hs.x,
      y: hs.y,
      atollIndex: hs.atollIndex,
      atollName: hotspotAtollName,
      radius: ctx.hotspotRadius,
      wakeCastRadius: ctx.wakeCastRadius,
    },
    titan: { ...titan, cycleIndex: state.period % ctx.titans.length },
    wakeCrowd: crowdAtWake + (playerAtWake ? 1 : 0),
    player: {
      callSign: p.callSign,
      x: p.x,
      y: p.y,
      dirX: p.dirX,
      dirY: p.dirY,
      moving: p.dirX !== 0 || p.dirY !== 0,
      cashCents: p.cashCents,
      tideMarks: p.tideMarks,
      hold,
      holdCount: hold.length,
      holdCap,
      holdValueCents,
      launchLevel: p.launchLevel,
      launches: ctx.launches.map((l) => l.level <= p.launchLevel),
      stats: p.stats.slice(),
      eff: p.eff.slice(),
      rankIndex: rank.rankIndex,
      rankName: rank.rankName,
      points: rank.points,
      stampsTotal,
      stampsMax: ctx.fullAlmanacStamps,
      fullAlmanac,
      nextRank: rank.nextRank ? { ...rank.nextRank } : null,
      stationsVisited: p.stationsVisited.slice(),
      stationsVisitedTide: p.stationsVisitedTide.slice(),
      docked,
      zone: zoneAt(ctx, p.x, p.y),
      log: {
        seen: log.seen.slice(),
        seenCount,
        byZone,
        personalBest: log.personalBest.slice(),
        speciesCounts: log.speciesCounts.slice(),
        titanLandings: log.titanLandings.slice(),
        titanBestWeightHundredths: log.titanBestWeightHundredths.slice(),
        titanStamps: log.titanStamps.map((slots) => slots.slice()),
        titanSighted: log.titanSighted.slice(),
        seaZoneRewardsPaid: log.seaZoneRewardsPaid.slice(),
      },
      taggedThisPeriod,
      taggedPeriod: state.lastTaggedPeriod,
    },
    cast,
    fight,
    tidebook: {
      balanceTenths: tb.balanceTenths,
      allowanceTenths: ctx.tidebookCfg.allowanceTenths,
      maxStake: ctx.tidebookCfg.maxStake,
      windowOpen: !locked,
      locked,
      candidates,
      slip,
      lastResult: result,
      pendingSettlement: pending,
      stakedShown: session.stakedChits + (slip && slip.period === state.period ? slip.stake : 0),
      session: {
        stakedChits: session.stakedChits,
        wins: session.wins,
        losses: session.losses,
        netTenths: session.netTenths,
        bestCall: session.bestCall ? { ...session.bestCall } : null,
        streak: session.streak,
        bestStreak: session.bestStreak,
        landingBook: session.landingBook.slice(),
        settled: session.settled,
      },
    },
    crates: {
      boxesBought: cr.bought.slice(),
      sinceEpic: cr.sinceEpic.slice(),
      sinceLegendary: cr.sinceLegendary.slice(),
      pendingPick,
      offers,
      closing,
    },
    canDredge,
    dredgeReadyTick: state.dredge.readyTick,
    useBusy: !!state.dredge.pending,
    useReplyTick: state.dredge.pending ? state.dredge.pending.replyTick : 0,
    chatReadyTick: state.chatReadyTick,
    lastChat: state.lastChat ? { ...state.lastChat } : null,
    nearbyCount: 1 + state.bots.countWithin(p.x, p.y, ctx.wakeCrowdRadius),
    fleetSize: state.bots.list.length + 1,
    bots: state.bots.list,
  };
}

function dist2(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}
