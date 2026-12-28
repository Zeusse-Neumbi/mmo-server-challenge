// Deterministic randomness + small numeric helpers shared by the local sim
// (bots, state, fishing, adapter) and its tests. Browser-safe ESM: no Date,
// no Math.random, no timers, no environment access.

export { SplitMix64, largestRemainder } from '../engine/hotspot.js';

export const TAU = Math.PI * 2;

const MASK64 = (1n << 64n) - 1n;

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
