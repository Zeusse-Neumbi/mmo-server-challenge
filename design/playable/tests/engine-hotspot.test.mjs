import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  SplitMix64, ORIGINS, SQUARE_CELLS, CELL, WORLD,
  hotspotAtoll, isHotCell, hotAt, reflect, snapHotspot, HotspotPath,
  hotspotAt, hotspotDistanceJump, candidates, atollCentre,
} from '../js/engine/hotspot.js';

const load = (name) => JSON.parse(fs.readFileSync(new URL(`../data/${name}`, import.meta.url), 'utf8'));
const gameplay = load('gameplay.json');
const atolls = load('atolls.json');
const MASK64 = (1n << 64n) - 1n;

test('SplitMix64 matches rng.rs fixtures and accepts number/bigint/string seeds', () => {
  const rng = new SplitMix64(0);
  assert.equal(rng.nextU64(), 0xe220a8397b1dcdafn);
  assert.equal(rng.nextU64(), 0x6e789e6aa1b965f4n);
  assert.equal(new SplitMix64(0n).nextU64(), 0xe220a8397b1dcdafn);
  assert.equal(new SplitMix64(0).nextF64(), Number(0xe220a8397b1dcdafn >> 11n) / 2 ** 53);
  for (const seed of [0, 1, 42, -1, 2n ** 64n + 5n]) {
    const a = new SplitMix64(seed);
    const b = new SplitMix64(seed);
    for (let i = 0; i < 5; i++) {
      const u = a.nextU64();
      assert.equal(u, b.nextU64());
      assert.ok(u >= 0n && u <= MASK64);
    }
  }
  const s1 = new SplitMix64('tide-pool');
  const s2 = new SplitMix64('tide-pool');
  const s3 = new SplitMix64('tide-po0l');
  assert.equal(s1.nextU64(), s2.nextU64());
  assert.notEqual(new SplitMix64('tide-pool').nextU64(), s3.nextU64());
  const r = new SplitMix64(12345);
  for (let i = 0; i < 200; i++) {
    const v = r.nextF64();
    assert.ok(v >= 0 && v < 1);
    assert.ok(r.below(7) < 7);
  }
});

test('geometry constants, hotspotAtoll and atollCentre', () => {
  assert.deepEqual(ORIGINS, [18, 138, 258, 378]);
  assert.equal(SQUARE_CELLS, 4);
  assert.equal(CELL, 25);
  assert.equal(WORLD, 10000);
  for (let i = 0; i < 16; i++) {
    const c = atollCentre(i);
    assert.equal(c.x, atolls[i].cx);
    assert.equal(c.y, atolls[i].cy);
    assert.equal(hotspotAtoll(c.x, c.y), i);
    assert.equal(hotAt(c.x, c.y), true);
    const ox = ORIGINS[i % 4] * CELL;
    const oy = ORIGINS[Math.floor(i / 4)] * CELL;
    assert.equal(hotspotAtoll(ox, oy), i);
    assert.equal(hotspotAtoll(ox + SQUARE_CELLS * CELL - 1, oy + SQUARE_CELLS * CELL - 1), i);
    assert.equal(hotspotAtoll(ox - 1, oy), -1);
    assert.equal(hotspotAtoll(ox, oy - 1), -1);
    assert.equal(hotspotAtoll(ox + SQUARE_CELLS * CELL, oy), -1);
    assert.equal(hotspotAtoll(ox, oy + SQUARE_CELLS * CELL), -1);
    assert.equal(isHotCell(ORIGINS[i % 4] + 1, ORIGINS[Math.floor(i / 4)] + 1), true);
  }
  assert.equal(hotspotAtoll(0, 0), -1);
  assert.equal(hotspotAtoll(5000, 5000), -1);
  assert.equal(hotspotAtoll(9999, 9999), -1);
  assert.equal(hotspotAtoll(10000, 10000), -1);
  assert.equal(isHotCell(0, 0), false);
});

test('16-atoll roster matches main archipelago.rs and web/terrain.js', () => {
  const names = ['Coral Keys', 'Pelican Shoal', 'Siren Atoll', 'Driftwood Cay', 'Tidebreaker', 'Emerald Reef', 'Gale Harbor', 'Amber Shoal', 'Sunken Spire', 'Marlin Cay', 'Kraken Reach', 'Pearl Basin', 'Stormwatch', 'Cobalt Reef', 'Trident Key', 'Abyssal Gate'];
  const grid = [500, 3500, 6500, 9500];
  assert.equal(atolls.length, 16);
  assert.deepEqual(atolls.map((a) => a.name), names);
  atolls.forEach((a, i) => {
    assert.equal(a.index, i);
    assert.equal(a.originCell, ORIGINS[i % 4]);
    assert.equal(a.cx, grid[i % 4]);
    assert.equal(a.cy, grid[Math.floor(i / 4)]);
    assert.equal(hotspotAtoll(a.cx, a.cy), i);
    const c = atollCentre(i);
    assert.deepEqual([c.x, c.y], [a.cx, a.cy]);
    assert.ok(a.dossier.length === 2 && a.dossier.every((line) => typeof line === 'string' && line.length > 0));
    assert.ok(typeof a.crest === 'string' && a.crest.length > 0);
  });
  assert.equal(new Set(atolls.map((a) => a.crest)).size, 16);
  assert.deepEqual(load('species.json').structures, []);
});

test('reflect folds into [lo, hi] exactly', () => {
  assert.equal(reflect(500), 500);
  assert.equal(reflect(9500), 9500);
  assert.equal(reflect(5000), 5000);
  assert.equal(reflect(0, 0, 10), 0);
  assert.equal(reflect(10, 0, 10), 10);
  assert.equal(reflect(11, 0, 10), 9);
  assert.equal(reflect(-1, 0, 10), 1);
  assert.equal(reflect(19, 0, 10), 1);
  assert.equal(reflect(21, 0, 10), 1);
  assert.equal(reflect(9700), 9300);
  assert.equal(reflect(200), 800);
  assert.equal(reflect(500 + 18000), 500);
  assert.equal(reflect(500 - 18000), 500);
  assert.equal(reflect(500 - 17999), 501);
});

test('snapHotspot keeps hot points and snaps misses to nearest hot cell centre', () => {
  assert.deepEqual(snapHotspot(3500, 3500), [3500, 3500]);
  assert.deepEqual(snapHotspot(500, 500), [500, 500]);
  assert.deepEqual(snapHotspot(1900, 1800), [537.5, 537.5]);
  for (const [x, y] of [[0, 0], [5000, 5000], [1900, 1800], [9999, 9999], [3600, 1700]]) {
    const [sx, sy] = snapHotspot(x, y);
    assert.ok(hotAt(sx, sy), `snap (${x},${y}) -> (${sx},${sy}) not hot`);
  }
});

test('HotspotPath is deterministic, bounded and always on hot cells over 200 seeds x 50 periods', () => {
  for (let seed = 0; seed < 200; seed++) {
    const p = new HotspotPath(seed, gameplay);
    const q = new HotspotPath(seed, gameplay);
    for (let k = 0; k < 50; k++) {
      assert.equal(p.k, k);
      assert.equal(p.x, q.x);
      assert.equal(p.y, q.y);
      assert.ok(p.x >= 500 && p.x <= 9500, `seed ${seed} k ${k} x ${p.x}`);
      assert.ok(p.y >= 500 && p.y <= 9500, `seed ${seed} k ${k} y ${p.y}`);
      assert.ok(hotspotAtoll(p.x, p.y) >= 0, `seed ${seed} k ${k} not hot (${p.x},${p.y})`);
      p.advance();
      q.advance();
    }
  }
  for (const seed of [0, 1, 42, 987654321]) {
    const a = new HotspotPath(seed, gameplay).seek(25);
    const b = new HotspotPath(seed, gameplay);
    for (let i = 0; i < 25; i++) b.advance();
    assert.equal(a.k, 25);
    assert.equal(a.x, b.x);
    assert.equal(a.y, b.y);
    const h = hotspotAt(seed, 25, gameplay);
    assert.deepEqual(h, { k: 25, x: a.x, y: a.y, atollIndex: hotspotAtoll(a.x, a.y) });
  }
  const s1 = new HotspotPath('demo-seed', gameplay);
  const s2 = new HotspotPath('demo-seed', gameplay);
  assert.equal(s1.x, s2.x);
  assert.equal(s1.y, s2.y);
  assert.ok(hotAt(s1.x, s1.y));
});

test('candidates at all 16 atoll centres: 2/3/4 candidates, percentages sum 100, multipliers valid', () => {
  const printed = [];
  for (let i = 0; i < 16; i++) {
    const c = atollCentre(i);
    const rows = candidates(c.x, c.y, { gameplay });
    const col = i % 4, row = Math.floor(i / 4);
    const neighbours = [];
    if (col > 0) neighbours.push(i - 1);
    if (col < 3) neighbours.push(i + 1);
    if (row > 0) neighbours.push(i - 4);
    if (row < 3) neighbours.push(i + 4);
    neighbours.sort((a, b) => a - b);
    assert.equal(rows.length, neighbours.length, `atoll ${i} candidate count`);
    assert.deepEqual(rows.map((r) => r.atoll).sort((a, b) => a - b), neighbours);
    const totalHits = rows.reduce((a, r) => a + r.hits, 0);
    let percentSum = 0;
    for (let j = 0; j < rows.length; j++) {
      const r = rows[j];
      assert.ok(Number.isInteger(r.hits) && r.hits > 0);
      assert.equal(r.p, r.hits / totalHits);
      assert.ok(Number.isInteger(r.percent) && r.percent >= 0);
      percentSum += r.percent;
      const wantCents = Math.max(101, Math.floor((95 * totalHits) / r.hits));
      assert.equal(r.multiplierCents, wantCents);
      assert.equal(r.multiplier, wantCents / 100);
      assert.ok(r.multiplier >= gameplay.tidebook.minPayout);
      if (j > 0) {
        const prev = rows[j - 1];
        assert.ok(prev.hits > r.hits || (prev.hits === r.hits && prev.atoll < r.atoll));
      }
    }
    assert.equal(percentSum, 100, `atoll ${i} percent sum`);
    printed.push(`  atoll ${i} (${c.x},${c.y}): ` + rows.map((r) => `#${r.atoll} hits=${r.hits} p=${r.p.toFixed(4)} ${r.percent}% x${r.multiplier}`).join(' | '));
  }
  console.log('candidate outcomes at 16 atoll centres:\n' + printed.join('\n'));

  // Exact fixture for the corner and centre cases.
  const corner0 = candidates(500, 500, { gameplay });
  assert.deepEqual(corner0.map((r) => [r.atoll, r.hits, r.p, r.percent, r.multiplierCents, r.multiplier]), [[1, 44, 0.5, 50, 190, 1.9], [4, 44, 0.5, 50, 190, 1.9]]);
  const centre5 = candidates(3500, 3500, { gameplay });
  assert.deepEqual(centre5.map((r) => [r.atoll, r.hits, r.percent, r.multiplier]), [
    [1, 22, 25, 3.8], [4, 22, 25, 3.8], [6, 22, 25, 3.8], [9, 22, 25, 3.8],
  ]);
  // Default options equal explicit rays=4096 and the gameplay default.
  assert.deepEqual(candidates(500, 500, { gameplay }), candidates(500, 500, { rays: 4096, gameplay }));
  assert.deepEqual(candidates(500, 500, { gameplay }), candidates(500, 500, { rays: 4096 }));
});

test('candidates at seeded hotspots are sorted, integer-percent and respect minPayout override', () => {
  for (const seed of [0, 1, 2, 7, 42, 123]) {
    const p = new HotspotPath(seed, gameplay).seek(3);
    const rows = candidates(p.x, p.y, { gameplay });
    assert.ok(rows.length > 0, `seed ${seed} has candidates`);
    assert.equal(new Set(rows.map((r) => r.atoll)).size, rows.length);
    const total = rows.reduce((a, r) => a + r.hits, 0);
    assert.equal(rows.reduce((a, r) => a + r.percent, 0), 100);
    assert.equal(rows.reduce((a, r) => a + r.p, 0), 1);
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      assert.ok(r.atoll >= 0 && r.atoll <= 15);
      assert.equal(r.p, r.hits / total);
      assert.ok(r.multiplier >= gameplay.tidebook.minPayout);
      if (i > 0) {
        const prev = rows[i - 1];
        assert.ok(prev.hits > r.hits || (prev.hits === r.hits && prev.atoll < r.atoll));
      }
    }
  }
  const rich = { ...gameplay, tidebook: { ...gameplay.tidebook, minPayout: 5 } };
  const rows = candidates(500, 500, { gameplay: rich });
  assert.ok(rows.every((r) => r.multiplier === 5));
  const jump = hotspotDistanceJump(500, 500, 0, gameplay);
  assert.equal(jump.atoll, hotspotAtoll(jump.x, jump.y));
  assert.ok(hotspotAtoll(jump.x, jump.y) >= 0 || jump.atoll === -1);
});
