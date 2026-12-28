// Deterministic hotspot path + Tidebook candidate scan (browser-safe).
// Ports crates/common/src/rng.rs (SplitMix64), crates/common/src/core.rs
// (HotspotPath / reflect), crates/common/src/map/parse.rs (snap_hotspot) and
// the Archipelago geometry (sixteen 4x4-cell Reef Atolls, origins
// 18/138/258/378 cells of 25 u on a 10,000 u world). No data imports, no DOM, no Math.random.

import { payoutMultiplierCents } from './rules.js';

export const TAU = Math.PI * 2;
export const ORIGINS = [18, 138, 258, 378];
export const SQUARE_CELLS = 4;
export const CELL = 25;
export const WORLD = 10000;
export const HOTSPOT_TRIES = 1000;
const GRID = WORLD / CELL; // 400
const MASK64 = (1n << 64n) - 1n;
const INV_2_53 = 1 / 9007199254740992;

export const DEFAULT_GEO = Object.freeze({
  size: WORLD,
  cell: CELL,
  grid: GRID,
  margin: 500,
  maxJump: 3000,
  origins: Object.freeze([...ORIGINS]),
  squareCells: SQUARE_CELLS,
  tries: HOTSPOT_TRIES,
});

/** Exact u64 splitmix64 port of rng.rs (BigInt state, Number outputs). */
export class SplitMix64 {
  constructor(seed = 0n) {
    if (typeof seed === 'bigint') {
      this.s = BigInt.asUintN(64, seed);
    } else if (typeof seed === 'number') {
      this.s = BigInt.asUintN(64, BigInt(Math.trunc(Number.isFinite(seed) ? seed : 0)));
    } else {
      this.s = fnv1a64(String(seed ?? ''));
    }
  }

  nextU64() {
    this.s = (this.s + 0x9e3779b97f4a7c15n) & MASK64;
    let z = this.s;
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64;
    return (z ^ (z >> 31n)) & MASK64;
  }

  /** Uniform in [0, 1) with 53 bits, exactly like SplitMix64::f64. */
  nextF64() {
    return Number(this.nextU64() >> 11n) * INV_2_53;
  }

  f64() { return this.nextF64(); }

  /** Uniform integer in [0, n), matching SplitMix64::below. */
  below(n) {
    if (!(n > 0)) return 0;
    return Number(((this.nextU64() >> 32n) * BigInt(Math.trunc(n))) >> 32n);
  }

  /** High 32 bits of the next draw (fight seeds). */
  u32() {
    return Number(this.nextU64() >> 32n);
  }

  clone() {
    const c = new SplitMix64(0);
    c.s = this.s;
    return c;
  }
}

function fnv1a64(text) {
  const bytes = new TextEncoder().encode(text);
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < bytes.length; i++) {
    h ^= BigInt(bytes[i]);
    h = (h * 0x100000001b3n) & MASK64;
  }
  return h;
}

function cfgOf(gameplay) {
  const g = gameplay || {};
  const w = g.world && typeof g.world === 'object' ? g.world : g;
  const t = g.tidebook && typeof g.tidebook === 'object' ? g.tidebook : g;
  return {
    size: w.size ?? WORLD,
    margin: w.hotspotMargin ?? w.margin ?? 500,
    maxJump: w.hotspotMaxJump ?? w.maxJump ?? 3000,
    rays: t.candidatesRays ?? t.rays ?? 4096,
    minPayout: t.minPayout ?? 1.01,
    origins: Array.isArray(g.origins) && g.origins.length ? g.origins : ORIGINS,
    squareCells: g.squareCells ?? SQUARE_CELLS,
    cell: g.cell ?? CELL,
    grid: g.grid ?? GRID,
    tries: g.tries ?? HOTSPOT_TRIES,
  };
}

/** Row-major atoll index (0..n²-1) for the cell containing (x, y), else -1. */
export function hotspotAtoll(x, y, geo) {
  const origins = geo?.origins ?? ORIGINS;
  const square = geo?.squareCells ?? SQUARE_CELLS;
  const cell = geo?.cell ?? CELL;
  const c = Math.floor(x / cell);
  const r = Math.floor(y / cell);
  let col = -1;
  let row = -1;
  for (let i = 0; i < origins.length; i++) {
    const o = origins[i];
    if (c >= o && c < o + square) col = i;
    if (r >= o && r < o + square) row = i;
  }
  return row < 0 || col < 0 ? -1 : row * origins.length + col;
}

export function isHotCell(c, r, geo) {
  const origins = geo?.origins ?? ORIGINS;
  const square = geo?.squareCells ?? SQUARE_CELLS;
  let colOk = false;
  let rowOk = false;
  for (let i = 0; i < origins.length; i++) {
    const o = origins[i];
    if (c >= o && c < o + square) colOk = true;
    if (r >= o && r < o + square) rowOk = true;
  }
  return colOk && rowOk;
}

export function hotAt(x, y, geo) {
  return hotspotAtoll(x, y, geo) >= 0;
}

/** Reflect v into [lo, hi] exactly like core.rs (rem_euclid fold). */
export function reflect(v, lo = 500, hi = 9500) {
  const span = hi - lo;
  const period = 2 * span;
  let t = ((v - lo) % period + period) % period;
  if (t > span) t = period - t;
  return lo + t;
}

/** TerrainMap::snap_hotspot: point if already hot, else nearest hot cell centre. */
export function snapHotspot(x, y, geo) {
  const cfg = cfgOf(geo);
  const { cell, grid, origins, squareCells } = cfg;
  const hot = (c, r) => isHotCell(c, r, cfg);
  const clampCell = (v) => {
    const c = Math.floor(v / cell);
    return c < 0 ? 0 : c > grid - 1 ? grid - 1 : c;
  };
  const c0 = clampCell(x);
  const r0 = clampCell(y);
  if (hot(c0, r0)) return [x, y];
  let bestD = Infinity;
  let bestI = -1;
  for (let ring = 1; ring < grid; ring++) {
    if (bestI >= 0 && (ring - 0.5) * cell > bestD) break;
    const rLo = Math.max(0, r0 - ring);
    const rHi = Math.min(grid - 1, r0 + ring);
    const cLo = Math.max(0, c0 - ring);
    const cHi = Math.min(grid - 1, c0 + ring);
    for (let r = rLo; r <= rHi; r++) {
      const onRow = Math.abs(r - r0) === ring;
      for (let c = cLo; c <= cHi; c++) {
        if (!onRow && Math.abs(c - c0) !== ring) continue;
        if (!hot(c, r)) continue;
        const cx = (c + 0.5) * cell;
        const cy = (r + 0.5) * cell;
        const d = Math.sqrt((cx - x) * (cx - x) + (cy - y) * (cy - y));
        const i = r * grid + c;
        if (d < bestD || (d === bestD && (bestI < 0 || i < bestI))) {
          bestD = d;
          bestI = i;
        }
      }
    }
  }
  if (bestI < 0) return [x, y];
  return [((bestI % grid) + 0.5) * cell, (Math.floor(bestI / grid) + 0.5) * cell];
}

/**
 * Seeded hotspot path. `gameplay` is gameplay.json (world.size /
 * hotspotMargin / hotspotMaxJump); defaults match the shipped values.
 */
export class HotspotPath {
  constructor(seed, gameplay) {
    this.cfg = cfgOf(gameplay);
    this.rng = new SplitMix64(seed);
    this.k = 0;
    this.x = 0;
    this.y = 0;
    const { size, margin, tries } = this.cfg;
    const span = size - 2 * margin;
    for (let i = 0; i < tries; i++) {
      const u = this.rng.nextF64();
      const v = this.rng.nextF64();
      this.x = margin + span * u;
      this.y = margin + span * v;
      if (hotspotAtoll(this.x, this.y, this.cfg) >= 0) return;
    }
    const [sx, sy] = snapHotspot(this.x, this.y, this.cfg);
    this.x = sx;
    this.y = sy;
  }

  advance() {
    const { size, margin, maxJump, tries } = this.cfg;
    const hi = size - margin;
    const x0 = this.x;
    const y0 = this.y;
    this.k += 1;
    for (let i = 0; i < tries; i++) {
      const angle = TAU * this.rng.nextF64();
      const nx = reflect(x0 + Math.cos(angle) * maxJump, margin, hi);
      const ny = reflect(y0 + Math.sin(angle) * maxJump, margin, hi);
      this.x = nx;
      this.y = ny;
      if (hotspotAtoll(nx, ny, this.cfg) >= 0) return this;
    }
    const [sx, sy] = snapHotspot(this.x, this.y, this.cfg);
    this.x = sx;
    this.y = sy;
    return this;
  }

  seek(k) {
    while (this.k < k) this.advance();
    return this;
  }
}

/** Hotspot for period `period` of `seed`. */
export function hotspotAt(seed, period, gameplay) {
  const p = new HotspotPath(seed, gameplay).seek(Math.max(0, Math.trunc(period)));
  return { k: p.k, x: p.x, y: p.y, atollIndex: hotspotAtoll(p.x, p.y, p.cfg) };
}

export function largestRemainder(weights, total = 100) {
  const sum = weights.reduce((a, b) => a + (b > 0 ? b : 0), 0);
  if (!(sum > 0) || !(total > 0)) return weights.map(() => 0);
  const exact = weights.map((w) => ((w > 0 ? w : 0) / sum) * total);
  const out = exact.map((e) => Math.floor(e));
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = exact
    .map((e, i) => ({ i, rem: e - Math.floor(e) }))
    .sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (let k = 0; k < order.length && left > 0; k++, left--) out[order[k].i] += 1;
  return out;
}

/** One reflected max-jump from (x, y) at `angle`. */
export function hotspotDistanceJump(x, y, angle, gameplay) {
  const cfg = cfgOf(gameplay);
  const { size, margin, maxJump } = cfg;
  const hi = size - margin;
  const nx = reflect(x + Math.cos(angle) * maxJump, margin, hi);
  const ny = reflect(y + Math.sin(angle) * maxJump, margin, hi);
  return { x: nx, y: ny, atoll: hotspotAtoll(nx, ny, cfg) };
}

/**
 * Tidebook candidates from the CURRENT hotspot position (x, y).
 * opts = { rays = gameplay.tidebook.candidatesRays ?? 4096, gameplay }.
 * Ray i leaves at angle TAU * (i + 0.5) / rays, jumps maxJump and reflects
 * off the [margin, size - margin] box. Returns rows sorted by hits desc then
 * atoll index: { atoll, hits, p, percent, multiplierCents, multiplier }.
 */
export function candidates(x, y, opts = {}, legacyGeo) {
  let rays;
  let gameplay;
  if (typeof opts === 'number') {
    rays = opts;
    gameplay = legacyGeo;
  } else if (opts && typeof opts === 'object') {
    gameplay = opts.gameplay ?? null;
    rays = opts.rays;
    if (!gameplay && (opts.world || opts.tidebook || opts.margin !== undefined ||
        opts.maxJump !== undefined || opts.hotspotMargin !== undefined || opts.size !== undefined ||
        opts.origins !== undefined)) {
      gameplay = opts;
    }
  }
  const cfg = cfgOf(gameplay);
  const rayCount = rays ?? cfg.rays;
  const hi = cfg.size - cfg.margin;
  const nAtolls = cfg.origins.length ** 2;
  const hits = new Array(nAtolls).fill(0);
  let total = 0;
  for (let i = 0; i < rayCount; i++) {
    const a = TAU * ((i + 0.5) / rayCount);
    const nx = reflect(x + Math.cos(a) * cfg.maxJump, cfg.margin, hi);
    const ny = reflect(y + Math.sin(a) * cfg.maxJump, cfg.margin, hi);
    const at = hotspotAtoll(nx, ny, cfg);
    if (at >= 0) {
      hits[at] += 1;
      total += 1;
    }
  }
  if (total === 0) return [];
  const percents = largestRemainder(hits, 100);
  const out = [];
  for (let at = 0; at < nAtolls; at++) {
    if (hits[at] <= 0) continue;
    const p = hits[at] / total;
    const multiplierCents = payoutMultiplierCents(hits[at], total, cfg.minPayout);
    out.push({ atoll: at, hits: hits[at], p, percent: percents[at], multiplierCents, multiplier: multiplierCents / 100 });
  }
  out.sort((a, b) => b.hits - a.hits || a.atoll - b.atoll);
  return out;
}

/** Centre (world units) of atoll `atollIndex` (row-major over origins). */
export function atollCentre(atollIndex, geo) {
  const cfg = cfgOf(geo);
  const n = cfg.origins.length;
  const i = atollIndex % n;
  const j = Math.floor(atollIndex / n);
  const half = cfg.squareCells / 2;
  return { x: (cfg.origins[i] + half) * cfg.cell, y: (cfg.origins[j] + half) * cfg.cell };
}
