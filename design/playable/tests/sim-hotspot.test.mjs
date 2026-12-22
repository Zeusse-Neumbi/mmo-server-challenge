// Engine hotspot path, reflection, snap fallback and Tidebook candidate scan.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HotspotPath, hotspotAt, hotspotAtoll, hotAt, isHotCell, snapHotspot, reflect,
  candidates, atollCentre, hotspotDistanceJump,
} from '../js/engine/hotspot.js';
import { DATA } from './sim-helpers.mjs';

const GAMEPLAY = DATA.gameplay;

test('hotspotAtoll maps the 9 atoll squares and rejects open ocean', () => {
  for (let i = 0; i < 9; i++) {
    const c = atollCentre(i);
    assert.equal(hotspotAtoll(c.x, c.y), i);
    assert.equal(hotAt(c.x, c.y), true);
    // square corners (inside)
    assert.equal(hotspotAtoll(c.x - 87.4, c.y - 87.4), i);
    assert.equal(hotspotAtoll(c.x + 87.4, c.y + 87.4), i);
    // one cell outside the square
    const out = hotspotAtoll(c.x + 88, c.y);
    assert.equal(out, -1);
    assert.equal(hotspotAtoll(c.x, c.y + 88), -1);
  }
  assert.equal(hotspotAtoll(0, 0), -1);
  assert.equal(hotspotAtoll(5000, 5000), -1);
  assert.equal(hotspotAtoll(10000, 10000), -1); // clamped to cell 399, not hot
  assert.equal(isHotCell(68, 68), true);
  assert.equal(isHotCell(74, 74), true);
  assert.equal(isHotCell(75, 68), false);
  assert.equal(isHotCell(400, 400), false);
});

test('reflect folds into [500, 9500] like Rust rem_euclid', () => {
  assert.equal(reflect(5000, 500, 9500), 5000);
  assert.equal(reflect(11000, 500, 9500), 8000); // 10500 folds to 18000-10500 = 7500 -> 8000
  assert.equal(reflect(-1000, 500, 9500), 2000); // 1500 past the low edge folds back in
  assert.equal(reflect(9999, 500, 9500), 9001);
  assert.equal(reflect(9500, 500, 9500), 9500);
  for (const v of [-123456.7, -20000, 0, 499.9, 500, 9499.9, 9500, 18000, 25000, 1e6]) {
    const r = reflect(v, 500, 9500);
    assert.ok(r >= 500 && r <= 9500, `reflect(${v}) = ${r}`);
  }
});

test('snapHotspot returns hot points untouched and snaps ocean points to a hot cell centre', () => {
  assert.deepEqual(snapHotspot(4787.5, 4787.5), [4787.5, 4787.5]);
  const [sx, sy] = snapHotspot(1900, 1800);
  assert.ok(hotAt(sx, sy), 'snapped point must be hot');
  // Nearest hot cells are (74, 71) and (74, 72), both 39.53 u away: the tie
  // goes to the lower cell index (row 71 -> y 1787.5).
  assert.deepEqual([sx, sy], [1862.5, 1787.5]);
  // deterministic + always hot for ocean points
  for (const [x, y] of [[0, 0], [5000, 5000], [10000, 10000], [3000, 1800], [1800, 3000]]) {
    const a = snapHotspot(x, y);
    const b = snapHotspot(x, y);
    assert.deepEqual(a, b);
    assert.ok(hotAt(a[0], a[1]), `snap(${x},${y}) hot`);
    assert.ok(Math.abs((a[0] - 12.5) % 25) < 1e-9 && Math.abs((a[1] - 12.5) % 25) < 1e-9);
  }
});

test('HotspotPath period 0 is deterministic, inside [500,9500] and on hot cells', () => {
  for (let seed = 0; seed < 25; seed++) {
    const a = new HotspotPath(seed, GAMEPLAY);
    const b = new HotspotPath(seed, GAMEPLAY);
    assert.equal(a.k, 0);
    assert.deepEqual([a.x, a.y], [b.x, b.y]);
    assert.ok(a.x >= 500 && a.x <= 9500 && a.y >= 500 && a.y <= 9500);
    assert.ok(hotAt(a.x, a.y));
    assert.equal(hotspotAtoll(a.x, a.y), hotspotAt(seed, 0, GAMEPLAY).atollIndex);
  }
  // different seeds give different hotspots
  assert.notDeepEqual([new HotspotPath(1, GAMEPLAY).x, new HotspotPath(1, GAMEPLAY).y], [new HotspotPath(2, GAMEPLAY).x, new HotspotPath(2, GAMEPLAY).y]);
  // string seeds are accepted and deterministic
  assert.deepEqual([new HotspotPath('tide', GAMEPLAY).x, new HotspotPath('tide', GAMEPLAY).y], [new HotspotPath('tide', GAMEPLAY).x, new HotspotPath('tide', GAMEPLAY).y]);
});

test('HotspotPath 1,000 seeds x 7 periods land only on hot cells (Rust gate 4.1 port)', () => {
  for (let seed = 0; seed < 1000; seed++) {
    const p = new HotspotPath(seed, GAMEPLAY);
    for (let k = 0; k < 7; k++) {
      assert.ok(p.x >= 500 && p.x <= 9500 && p.y >= 500 && p.y <= 9500, `seed ${seed} k ${k} bounds`);
      assert.ok(hotAt(p.x, p.y), `seed ${seed} period ${k} landed off-atoll at (${p.x}, ${p.y})`);
      p.advance();
    }
  }
});

test('each advance jumps exactly 3,000 u (reflected) when the first draws land hot', () => {
  const lo = 500, hi = 9500;
  const axisOpts = (from, to) => [to - from, 2 * lo - to - from, 2 * hi - to - from];
  for (let seed = 0; seed < 40; seed++) {
    const p = new HotspotPath(seed, GAMEPLAY);
    let jumps = 0;
    for (let k = 0; k < 6; k++) {
      const x0 = p.x, y0 = p.y;
      p.advance();
      // Reject draws are re-drawn, so the resolved landing is still one
      // folded max-jump from the previous point (snap fallback never hits
      // for these seeds; it would break the distance invariant).
      let best = Infinity;
      for (const dx of axisOpts(x0, p.x)) for (const dy of axisOpts(y0, p.y)) {
        best = Math.min(best, Math.abs(Math.hypot(dx, dy) - 3000));
      }
      if (best < 1e-6) jumps++;
      else {
        // Only a snap fallback can break the jump distance; it must still be
        // on a hot cell (covered by the 1,000-seed test).
        assert.ok(hotAt(p.x, p.y));
      }
    }
    assert.ok(jumps >= 5, `seed ${seed}: expected reflected 3,000 u jumps, got ${jumps}`);
  }
});

test('hotspotDistanceJump agrees with one ray of candidates', () => {
  const c = atollCentre(4);
  const angle = (Math.PI * 2 * (3 + 0.5)) / 2048;
  const j = hotspotDistanceJump(c.x, c.y, angle, GAMEPLAY);
  assert.ok(j.x >= 500 && j.x <= 9500 && j.y >= 500 && j.y <= 9500);
  assert.equal(j.atoll, hotspotAtoll(j.x, j.y));
});

test('candidates at all 9 atoll centres: 2 corner / 3 edge / 4 centre, percents sum 100', () => {
  const kinds = [0, 1, 0, 1, 2, 1, 0, 1, 0]; // rows of the 3x3 grid
  const expectCounts = kinds.map((k) => (k === 0 ? 2 : k === 1 ? 3 : 4));
  const expectedNeighbours = {
    0: [1, 3], 1: [0, 2, 4], 2: [1, 5],
    3: [0, 4, 6], 4: [1, 3, 5, 7], 5: [2, 4, 8],
    6: [3, 7], 7: [4, 6, 8], 8: [5, 7],
  };
  for (let i = 0; i < 9; i++) {
    const c = atollCentre(i);
    const row = candidates(c.x, c.y, { rays: 2048, gameplay: GAMEPLAY });
    assert.equal(row.length, expectCounts[i], `atoll ${i} candidates`);
    assert.deepEqual(row.map((r) => r.atoll).sort((a, b) => a - b), expectedNeighbours[i]);
    assert.equal(row.reduce((a, r) => a + r.percent, 0), 100);
    assert.ok(Math.abs(row.reduce((a, r) => a + r.p, 0) - 1) < 1e-12);
    for (const r of row) {
      assert.ok(r.hits > 0);
      assert.equal(r.p, r.hits / row.reduce((a, q) => a + q.hits, 0));
      // sorted by hits desc then atoll asc
    }
    for (let k = 1; k < row.length; k++) {
      assert.ok(row[k - 1].hits > row[k].hits || (row[k - 1].hits === row[k].hits && row[k - 1].atoll < row[k].atoll));
    }
  }
  // Corner: two candidates at 50% / 1.90x. Centre: four at 25% / 3.80x.
  const corner = candidates(1787.5, 1787.5, { rays: 2048, gameplay: GAMEPLAY });
  assert.deepEqual(corner.map((r) => [r.atoll, r.percent, r.multiplier]), [[1, 50, 1.9], [3, 50, 1.9]]);
  const centre = candidates(4787.5, 4787.5, { rays: 2048, gameplay: GAMEPLAY });
  assert.deepEqual(centre.map((r) => [r.atoll, r.percent, r.multiplier]), [[1, 25, 3.8], [3, 25, 3.8], [5, 25, 3.8], [7, 25, 3.8]]);
  const edge = candidates(4787.5, 1787.5, { rays: 2048, gameplay: GAMEPLAY });
  assert.ok(edge.length === 3);
  assert.equal(edge.reduce((a, r) => a + r.percent, 0), 100);
  // Whole percents from 1/3 shares must be 34/33/33 in some order (sum 100).
  assert.deepEqual(edge.map((r) => r.percent), [34, 33, 33]);
  assert.deepEqual(edge.map((r) => r.atoll), [0, 2, 4]);
  assert.deepEqual(edge.map((r) => r.multiplier), [2.85, 2.85, 2.85]);
});

test('candidates are deterministic, in range, and always include the realized next hotspot', () => {
  for (let seed = 1; seed <= 25; seed++) {
    for (let k = 0; k < 3; k++) {
      const hs = hotspotAt(seed, k, GAMEPLAY);
      const a = candidates(hs.x, hs.y, { rays: 2048, gameplay: GAMEPLAY });
      const b = candidates(hs.x, hs.y, { rays: 2048, gameplay: GAMEPLAY });
      assert.deepEqual(a, b);
      assert.ok(a.length >= 2 && a.length <= 4, `seed ${seed} k ${k} has ${a.length} candidates`);
      assert.equal(a.reduce((s, r) => s + r.percent, 0), 100);
      for (const r of a) {
        assert.ok(r.atoll >= 0 && r.atoll <= 8);
        assert.ok(r.percent >= 1 && r.percent <= 100);
        const formula = Math.max(1.01, Math.floor(100 * (0.95 / r.p)) / 100);
        assert.equal(r.multiplier, formula);
        assert.ok(r.multiplier >= 1.01);
      }
      // The deterministic landing for the next tide is one of the scan's rays.
      const next = hotspotAt(seed, k + 1, GAMEPLAY);
      assert.ok(a.some((r) => r.atoll === next.atollIndex), `seed ${seed}: next atoll ${next.atollIndex} not in candidates ${a.map((r) => r.atoll)}`);
    }
  }
});

test('largest-remainder percent rounding is deterministic and ties go to lower index', () => {
  // Three equal 20/60 shares: 33.33 each -> +1 to the lowest atoll index.
  const hs = atollCentre(1);
  const row = candidates(hs.x, hs.y, { rays: 2048, gameplay: GAMEPLAY });
  const total = row.reduce((a, r) => a + r.hits, 0);
  assert.equal(total, 60);
  assert.deepEqual(row.map((r) => [r.atoll, r.hits, r.percent]), [[0, 20, 34], [2, 20, 33], [4, 20, 33]]);
});
