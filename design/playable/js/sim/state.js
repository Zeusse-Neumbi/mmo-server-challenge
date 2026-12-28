// Initial authoritative state + small spatial queries shared by the local
// adapter. Everything is plain data; the adapter mutates it tick by tick.

import { SplitMix64, hashSeed, clamp } from './util.js';
import { HotspotPath, hotspotAtoll } from '../engine/hotspot.js';
import { createBots } from './bots.js';

// Domain separator for the gameplay RNG stream (independent of the hotspot
// path's SplitMix64(seed) and of the bot fleet's own stream).
const GAME_RNG_DOMAIN = 0x67616d65n; // "game"

export function nearestAtoll(ctx, x, y) {
  let best = 0;
  let bestD2 = Infinity;
  for (let i = 0; i < ctx.atolls.length; i++) {
    const a = ctx.atolls[i];
    const dx = x - a.cx;
    const dy = y - a.cy;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = i;
    }
  }
  return { index: ctx.atolls[best].index, dist: Math.sqrt(bestD2) };
}

/** Casting zone by distance to nearest atoll centre (1,150 boundary zone 1). */
export function zoneAt(ctx, x, y) {
  const d = nearestAtoll(ctx, x, y).dist;
  if (d <= 450) return 0;
  if (d <= 1150) return 1;
  return 2;
}

export function dockedAt(ctx, x, y) {
  return nearestAtoll(ctx, x, y).dist <= ctx.dockRadius;
}

export function createInitialState(ctx, { seed, callSign }) {
  const path = new HotspotPath(seed, ctx.data.gameplay);
  const hotspot = { x: path.x, y: path.y, atollIndex: hotspotAtoll(path.x, path.y, ctx.geo) };
  const nSp = ctx.speciesList.length;
  const nTitans = ctx.titans.length;
  const stampSlots = ctx.stamps.length || ctx.stampTotalPerTitan || 3;
  const spawnAtoll = ctx.atolls.find((a) => a.index === ctx.spawn.atoll) || ctx.atolls[0];
  const px = clamp(spawnAtoll.cx + ctx.spawn.offsetX, 0, ctx.size);
  const py = clamp(spawnAtoll.cy + ctx.spawn.offsetY, 0, ctx.size);
  const stats = new Array(ctx.numStats).fill(0);
  const stationsVisited = ctx.atolls.map((a) => a.index === spawnAtoll.index);
  const stationsVisitedTide = ctx.atolls.map((a) => a.index === spawnAtoll.index ? 0 : -1);
  const zones = ctx.zones;
  const crates = ctx.crates;

  const state = {
    seed,
    tick: 0,
    period: 0,
    joined: false,
    feedStarted: false,
    callSign,
    rng: new SplitMix64(hashSeed(seed) ^ GAME_RNG_DOMAIN),
    path,
    hotspots: [hotspot],
    bots: createBots(ctx, seed, hotspot),
    candidatesCache: new Map(),
    atollNames: ctx.atolls.map((a) => a.name),

    player: {
      callSign,
      x: px,
      y: py,
      dirX: 0,
      dirY: 0,
      cashCents: 0,
      tideMarks: 0,
      hold: [],
      launchLevel: 0,
      stats,
      eff: ctx.rules.statEffs(stats),
      stationsVisited,
      stationsVisitedTide,
      log: {
        seen: new Array(nSp).fill(false),
        personalBest: new Array(nSp).fill(0),
        speciesCounts: new Array(nSp).fill(0),
        titanLandings: new Array(nTitans).fill(0),
        titanBestWeightHundredths: new Array(nTitans).fill(0),
        titanStamps: ctx.titans.map(() => new Array(stampSlots).fill(false)),
        titanSighted: ctx.titans.map((_, i) => i === 0),
        seaZoneRewardsPaid: zones.map(() => false),
      },
      taggedPeriods: [],
    },

    firstCastDone: false,
    titanLockoutUntilTick: 0,

    cast: null,
    fight: null,

    tagCache: new Map(),
    lastTaggedPeriod: null,

    dredge: { readyTick: 0, pending: null },

    chatReadyTick: 0,
    lastChat: null,

    tidebook: {
      balanceTenths: ctx.tidebookCfg.allowanceTenths,
      slip: null,
      unsettled: new Map(),
      resultCache: new Map(),
      lastResult: null,
      session: {
        stakedChits: 0,
        wins: 0,
        losses: 0,
        netTenths: 0,
        bestCall: null,
        streak: 0,
        bestStreak: 0,
        landingBook: ctx.atolls.map(() => 0),
        settled: 0,
      },
    },

    crates: {
      bought: crates.map(() => 0),
      sinceEpic: crates.map(() => 0),
      sinceLegendary: crates.map(() => 0),
      pendingPick: null,
    },
  };
  return state;
}
