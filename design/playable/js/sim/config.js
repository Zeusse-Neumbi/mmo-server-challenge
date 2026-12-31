// Normalises the playable slice's six JSON files into one immutable context
// used by the local adapter and its helpers. Browser-safe: callers load the
// JSON (fetch / fs) and pass { gameplay, species, atolls, titans, crates, feed }.

import { makeRules, NUM_STATS } from '../engine/rules.js';
import { ORIGINS, SQUARE_CELLS, CELL, HOTSPOT_TRIES, atollCentre } from '../engine/hotspot.js';
import { TICK_HZ, TICK_MS, TICKS_PER_SECOND, PERIOD_TICKS, SURFACING_END_TICK, OPEN_END_TICK, LOCK_TICK } from './clock.js';

const DEFAULT_FEED_KIND = {
  TIDE_TURN: 'bureau',
  TITAN_SIGHTING: 'bureau',
  WAKE_CAST: 'bureau',
  LAST_CALL: 'bureau',
  HUSH: 'bureau',
  STAND_BY: 'bureau',
  TAG_SEEN: 'bureau',
  TITAN_ESCAPE: 'bureau',
  TIDEBOOK_OPEN: 'pool',
  TIDEBOOK_LAST: 'pool',
  TIDEBOOK_CLOSED: 'pool',
  TIDEBOOK_SETTLED: 'pool',
  MARKET: 'trade',
  WEATHER: 'weather',
  OVERHEARD: 'overheard',
  INTERVAL_CLUB: 'show',
};

function asArray(value, key) {
  if (Array.isArray(value)) return value.slice();
  if (value && Array.isArray(value[key])) return value[key].slice();
  return [];
}

export function buildContext(data) {
  if (!data || !data.gameplay) throw new Error('createLocalAdapter: data.gameplay is required');
  const gameplay = data.gameplay;
  const world = gameplay.world || {};
  const combat = gameplay.combat || {};
  const tbCfg = gameplay.tidebook || {};
  const tickHz = world.tickHz ?? TICK_HZ;
  const tickMs = 1000 / tickHz;
  const periodTicks = world.periodTicks ?? PERIOD_TICKS;
  const size = world.size ?? 10000;

  const speciesFile = data.species || {};
  const cratesFile = data.crates || {};
  const speciesList = asArray(speciesFile.species ? speciesFile : data.species, 'species').sort((a, b) => a.id - b.id);
  const zones = asArray(speciesFile.zones || data.zones, 'zones').sort((a, b) => a.id - b.id);
  const rarities = asArray(speciesFile.rarities || data.rarities, 'rarities').sort((a, b) => a.id - b.id);
  const structures = asArray(speciesFile.structures, 'structures');
  const launches = asArray(cratesFile.launches || data.launches, 'launches').sort((a, b) => a.level - b.level);
  const stats = asArray(cratesFile.stats || data.stats, 'stats');
  const crates = asArray(cratesFile.crates || data.crates, 'crates').sort((a, b) => a.tier - b.tier);
  const rawAtolls = asArray(data.atolls, 'atolls').sort((a, b) => a.index - b.index);
  const titans = asArray(data.titans, 'titans').sort((a, b) => a.id - b.id);
  const feedList = asArray(data.feed, 'dispatch');

  // Archipelago geometry: main's 4x4 atoll origins.
  const origins = Array.from(ORIGINS);
  const geo = {
    size,
    cell: CELL,
    grid: Math.round(size / CELL),
    margin: world.hotspotMargin ?? 500,
    maxJump: world.hotspotMaxJump ?? 3000,
    origins,
    squareCells: SQUARE_CELLS,
    tries: HOTSPOT_TRIES,
  };

  const atolls = rawAtolls.map((a, i) => {
    const c = atollCentre(a.index ?? i);
    return {
      ...a,
      index: a.index ?? i,
      cx: Number.isFinite(a.cx) ? a.cx : c.x,
      cy: Number.isFinite(a.cy) ? a.cy : c.y,
      originCell: a.originCell ?? geo.origins[a.index % geo.origins.length],
    };
  });

  const feedById = new Map();
  for (const f of feedList) {
    feedById.set(f.id, { id: f.id, voice: f.voice, line: f.line, kind: f.kind || DEFAULT_FEED_KIND[f.id] || 'bureau' });
  }

  const phaseTicks = world.phaseTicks || {};
  const surfacingEnd = phaseTicks.surfacingEnd ?? SURFACING_END_TICK;
  const openEnd = phaseTicks.openEnd ?? OPEN_END_TICK;
  const lastCallEnd = phaseTicks.lastCallEnd ?? LOCK_TICK;
  const lockTick = Math.min(lastCallEnd, tbCfg.lockTick ?? lastCallEnd);

  const ctx = {
    data,
    gameplay,
    world,
    combat,
    tbCfg,
    tickHz,
    tickMs,
    periodTicks,
    fightHz: world.fightHz ?? 60,
    size,
    stepPerTick: (world.speed ?? 100) / tickHz,
    castRange: world.castRange ?? 160,
    dockRadius: world.dockRadius ?? 140,
    atollDiscoveryCents: world.atollDiscoveryCents ?? 0,
    hotspotRadius: world.hotspotRadius ?? 200,
    wakeCastRadius: world.wakeCastRadius ?? world.hotspotRadius ?? 200,
    wakeCloseTick: world.wakeCloseTick ?? lockTick,
    wakeCrowdRadius: world.wakeCrowdRadius ?? 250,
    surfacingEnd,
    openEnd,
    lockTick,
    standByTick: Math.max(0, periodTicks - 3 * tickHz),
    geo,
    atolls,
    atollNames: atolls.map((a) => a.name),
    titans,
    speciesList,
    speciesById: new Map(speciesList.map((s) => [s.id, s])),
    zones,
    rarities,
    structures,
    launches,
    stats,
    crates,
    ranks: (gameplay.ranks || []).slice(),
    fullAlmanacRank: gameplay.fullAlmanacRank ?? 7,
    fullAlmanacStamps: gameplay.fullAlmanacStamps ?? 18,
    stampTotalPerTitan: gameplay.stampTotalPerTitan ?? 3,
    stamps: gameplay.stamps || [],
    bands: gameplay.bands || [],
    wakeBonus: gameplay.wakeBonus || [],
    feedById,
    rotationIds: ['MARKET', 'WEATHER', 'OVERHEARD', 'INTERVAL_CLUB'],
    spawn: {
      atoll: gameplay.spawn?.atoll ?? 0,
      offsetX: gameplay.spawn?.offsetX ?? 260,
      offsetY: gameplay.spawn?.offsetY ?? 260,
    },
    callsign: {
      maxChars: gameplay.callsign?.maxChars ?? 16,
      default: gameplay.callsign?.default ?? 'Warden 27',
    },
    chat: {
      maxBytes: gameplay.chat?.maxBytes ?? 120,
      cooldownTicks: Math.round((gameplay.chat?.cooldownMs ?? 2000) / tickMs) || (world.chatCooldownTicks ?? 40),
    },
    tidebookCfg: {
      allowanceTenths: tbCfg.allowanceTenths ?? 200,
      maxStake: tbCfg.maxStake ?? 25,
      returnRate: tbCfg.returnRate ?? 0.95,
      minPayout: tbCfg.minPayout ?? 1.01,
      courtesyBelowTenths: tbCfg.courtesyBelowTenths ?? 10,
      courtesyCreditTenths: tbCfg.courtesyCreditTenths ?? 10,
      candidatesRays: tbCfg.candidatesRays ?? 4096,
    },
    titanFightCfg: gameplay.titanFight || {},
    use: gameplay.use || null,
    bots: gameplay.bots || null,
    numStats: NUM_STATS,
  };
  ctx.rules = makeRules({ gameplay, species: speciesFile, crates: cratesFile });
  ctx.maxTicks = ctx.fightHz * 120; // 7,200 fight ticks = 2 minutes safety cap
  ctx.titanTimeoutTicks = Math.round((combat.titanTimeoutS ?? 40) * ctx.fightHz);
  ctx.titanPauseTicks = Math.round((combat.titanPauseS ?? 1) * ctx.fightHz);
  ctx.tickMs = tickMs || TICK_MS;
  ctx.ticksPerSecond = tickHz || TICKS_PER_SECOND;
  return ctx;
}
