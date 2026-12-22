// 1,000 deterministic background Wardens. Bots never cast, bet, chat, dock
// or buy: they only sail and (for chasers) gather around the Wake so the
// Wake bonus has a real, readable crowd. All state derives from the seed;
// bot updates never touch the gameplay RNG stream.
//
// Public per-bot render fields: { id, x, y, dx, dy, launch, rank, pennant, kind }
//   dx, dy  unit heading while sailing, 0,0 while idling
//   kind    'chaser' (heads for the Wake) | 'roamer' (cycles the atolls)

import { SplitMix64, TAU, hashSeed, clamp } from './util.js';

export const BOT_TUNING = Object.freeze({
  count: 1000,
  chaserFraction: 0.45,
  speedMin: 60,
  speedMax: 100,
  // Chasers pick a loiter point this far from the hotspot centre.
  stopMin: 120,
  stopMax: 300,
  // Per-period reaction delay is uniform in [0, reactMaxS] seconds. Tuned so
  // ~45% chasers give a Wake crowd of 10–49 most tides and 50+ (Stampede)
  // every ~6–8 tides. Override with ctx.bots if needed.
  reactMaxS: 360,
  launchCount: 3,
  rankCount: 8,
  pennantCount: 6,
  roamMinRadius: 40,
  roamMaxRadius: 130,
  dwellMinMs: 1500,
  dwellMaxMs: 9000,
});

function hash32(a, b, c) {
  let h = (Math.imul(a >>> 0, 0x9e3779b1) + Math.imul(b >>> 0, 0x85ebca6b) + Math.imul(c >>> 0, 0xc2b2ae35) + 0x27d4eb2f) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39) >>> 0;
  h ^= h >>> 15;
  return h >>> 0;
}

function hash01(a, b, c) {
  return hash32(a, b, c) / 4294967296;
}

/**
 * Build the bot fleet. Returns { list, update(tick, period, hotspot, ctx),
 * countWithin(x, y, r) }. `ctx` supplies geo/step/periodTicks/atolls/size.
 */
export function createBots(ctx, seed, initialHotspot, tuningOverride = {}) {
  const T = { ...BOT_TUNING, ...(ctx.bots || {}), ...(tuningOverride || {}) };
  const seed32 = Number(BigInt.asUintN(32, hashSeed(seed)));
  const rng = new SplitMix64(hashSeed(seed) ^ 0x424f5453n);
  const size = ctx.size;
  const stepPerTick = ctx.stepPerTick; // world.speed / tickHz (5)
  const hz = ctx.tickHz;
  const atolls = ctx.atolls;
  const list = [];
  const nAtolls = atolls.length;

  const pointAround = (atollIndex, angle, radius) => {
    const a = atolls[atollIndex % nAtolls];
    return [
      clamp(a.cx + Math.cos(angle) * radius, 0, size),
      clamp(a.cy + Math.sin(angle) * radius, 0, size),
    ];
  };

  for (let id = 0; id < T.count; id++) {
    const launch = rng.below(T.launchCount);
    const rank = rng.below(T.rankCount);
    const pennant = rng.below(T.pennantCount);
    const isChaser = rng.f64() < T.chaserFraction;
    const speed = T.speedMin + rng.f64() * (T.speedMax - T.speedMin);
    const startAtoll = rng.below(nAtolls);
    const startAngle = rng.f64() * TAU;
    const startRadius = 200 + rng.f64() * 1300;
    const [sx, sy] = pointAround(startAtoll, startAngle, startRadius);
    const loiterAngle = rng.f64() * TAU;
    const stopRadius = T.stopMin + rng.f64() * (T.stopMax - T.stopMin);
    const dwellTicks = Math.round(((T.dwellMinMs + rng.f64() * (T.dwellMaxMs - T.dwellMinMs)) / 1000) * hz);
    const bot = {
      id,
      x: sx,
      y: sy,
      dx: 0,
      dy: 0,
      launch,
      rank,
      pennant,
      kind: isChaser ? 'chaser' : 'roamer',
      _speed: speed,
      _loiterAngle: loiterAngle,
      _stopR: stopRadius,
      _tx: sx,
      _ty: sy,
      _moving: false,
      _waitUntil: 0,
      _dwell: dwellTicks,
      _dwellUntil: 0,
      _atoll: startAtoll,
      _leg: 0,
    };
    list.push(bot);
  }

  const pointToward = (bot, tx, ty) => {
    const ddx = tx - bot.x;
    const ddy = ty - bot.y;
    const dist = Math.sqrt(ddx * ddx + ddy * ddy);
    const step = (bot._speed / 100) * stepPerTick;
    if (dist <= step || dist < 1e-9) {
      bot.x = tx;
      bot.y = ty;
      bot.dx = 0;
      bot.dy = 0;
      return true;
    }
    bot.dx = ddx / dist;
    bot.dy = ddy / dist;
    bot.x = clamp(bot.x + bot.dx * step, 0, size);
    bot.y = clamp(bot.y + bot.dy * step, 0, size);
    return false;
  };

  const setChaserTarget = (bot, period, hotspot) => {
    const a = bot._loiterAngle + period * 2.399963229728653; // golden angle
    bot._tx = clamp(hotspot.x + Math.cos(a) * bot._stopR, 0, size);
    bot._ty = clamp(hotspot.y + Math.sin(a) * bot._stopR, 0, size);
    const waitS = hash01(bot.id + 1, period + 1, seed32) * T.reactMaxS;
    bot._waitUntil = period * ctx.periodTicks + Math.round(waitS * hz);
    bot._moving = true;
  };

  const setRoamerTarget = (bot, period) => {
    bot._leg += 1;
    let next = hash32(bot.id + 17, bot._leg, seed32) % nAtolls;
    if (next === bot._atoll && nAtolls > 1) next = (next + 1 + (hash32(bot.id, bot._leg, 7) % (nAtolls - 1))) % nAtolls;
    bot._atoll = next;
    const angle = hash01(bot.id + 29, bot._leg + period, seed32) * TAU;
    const r = T.roamMinRadius + hash01(bot.id + 31, bot._leg, seed32) * (T.roamMaxRadius - T.roamMinRadius);
    [bot._tx, bot._ty] = pointAround(next, angle, r);
  };

  const initFleet = (period, hotspot) => {
    for (const bot of list) {
      if (bot.kind === 'chaser') setChaserTarget(bot, period, hotspot);
      else setRoamerTarget(bot, period + 1);
    }
  };

  let lastPeriod = 0;
  initFleet(0, initialHotspot || ctx.hotspot);

  const update = (tick, period, hotspot) => {
    if (period !== lastPeriod) {
      lastPeriod = period;
      for (const bot of list) {
        if (bot.kind === 'chaser') setChaserTarget(bot, period, hotspot);
      }
    }
    for (const bot of list) {
      if (bot.kind === 'chaser') {
        if (!bot._moving) continue;
        if (tick < bot._waitUntil) continue;
        if (pointToward(bot, bot._tx, bot._ty)) bot._moving = false;
      } else {
        if (bot._dwellUntil > tick) continue;
        if (bot._tx === bot.x && bot._ty === bot.y) {
          // arrived: idle, then choose the next atoll
          if (bot._dwellUntil === 0) {
            bot._dwellUntil = tick + Math.max(1, bot._dwell);
            bot.dx = 0;
            bot.dy = 0;
            continue;
          }
          if (tick < bot._dwellUntil) continue;
          bot._dwellUntil = 0;
          setRoamerTarget(bot, period);
          continue;
        }
        if (pointToward(bot, bot._tx, bot._ty)) {
          bot._dwellUntil = tick + Math.max(1, bot._dwell);
          bot.dx = 0;
          bot.dy = 0;
        }
      }
    }
  };

  const countWithin = (x, y, r) => {
    const r2 = r * r;
    let n = 0;
    for (const bot of list) {
      const ddx = bot.x - x;
      const ddy = bot.y - y;
      if (ddx * ddx + ddy * ddy <= r2) n += 1;
    }
    return n;
  };

  return { list, update, countWithin, tuning: T };
}
