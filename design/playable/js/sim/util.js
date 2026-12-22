// Deterministic randomness + small numeric helpers shared by the local sim
// (bots, state, fishing, adapter) and its tests. Browser-safe ESM: no Date,
// no Math.random, no timers, no environment access.

export const TAU = Math.PI * 2;

const MASK64 = (1n << 64n) - 1n;
const INV_2_53 = 1 / 9007199254740992; // 2^-53

/**
 * splitmix64 port of crates/common/src/rng.rs. All 64-bit state is BigInt so
 * wraparound is exact; conversions to Number happen only for f64 / below / u32.
 */
export class SplitMix64 {
  constructor(seed = 0n) {
    this.s = BigInt.asUintN(64, typeof seed === 'bigint' ? seed : BigInt(Math.trunc(Number(seed) || 0)));
  }

  nextU64() {
    this.s = (this.s + 0x9e3779b97f4a7c15n) & MASK64;
    let z = this.s;
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64;
    return (z ^ (z >> 31n)) & MASK64;
  }

  /** Uniform in [0, 1) with 53 bits, exactly like the Rust f64(). */
  f64() {
    return Number(this.nextU64() >> 11n) * INV_2_53;
  }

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

/**
 * Accept a numeric or string seed. Numbers are truncated and wrapped to u64;
 * strings are hashed with FNV-1a 64-bit over their UTF-8 bytes.
 */
export function hashSeed(seed) {
  if (typeof seed === 'bigint') return BigInt.asUintN(64, seed);
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    return BigInt.asUintN(64, BigInt(Math.trunc(seed)));
  }
  const bytes = new TextEncoder().encode(String(seed ?? ''));
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < bytes.length; i++) {
    h ^= BigInt(bytes[i]);
    h = (h * 0x100000001b3n) & MASK64;
  }
  // One splitmix avalanche so short strings spread across the 64-bit space.
  h = (h + 0x9e3779b97f4a7c15n) & MASK64;
  h = ((h ^ (h >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
  h = ((h ^ (h >> 27n)) * 0x94d049bb133111ebn) & MASK64;
  return (h ^ (h >> 31n)) & MASK64;
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Rust `round_to`: (v * 10^d).round() / 10^d. */
export function roundTo(v, decimals) {
  const m = 10 ** decimals;
  return Math.round(v * m) / m;
}

export const round2 = (v) => Math.round(v * 100) / 100;
export const round6 = (v) => Math.round(v * 1e6) / 1e6;

/** True for finite JS numbers (rejects NaN, Infinity, numeric strings). */
export function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

/** True for integer JS numbers (rejects NaN, Infinity, floats-as-strings). */
export function isInt(v) {
  return typeof v === 'number' && Number.isInteger(v);
}

/**
 * Whole-number shares that sum to `total` (default 100) by largest remainder.
 * Ties on the fractional remainder go to the lower index. Returns all zeros
 * when the inputs sum to zero.
 */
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
