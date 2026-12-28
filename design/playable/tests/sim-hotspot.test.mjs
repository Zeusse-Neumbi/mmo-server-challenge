// Engine hotspot path, reflection, snap fallback and Tidebook candidate scan.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HotspotPath, hotspotAt, hotspotAtoll, hotAt, isHotCell, snapHotspot, reflect,
  candidates, atollCentre, hotspotDistanceJump,
} from '../js/engine/hotspot.js';
import { DATA, makeAdapter, join } from './sim-helpers.mjs';
import { createFeed } from '../js/sim/feed.js';

const GAMEPLAY = DATA.gameplay;

test('hotspotAtoll maps the 16 atoll squares and rejects open ocean', () => {
  for (let i = 0; i < 16; i++) {
    const c = atollCentre(i);
    assert.equal(hotspotAtoll(c.x, c.y), i);
    assert.equal(hotAt(c.x, c.y), true);
    // square corners (inside)
    assert.equal(hotspotAtoll(c.x - 49.9, c.y - 49.9), i);
    assert.equal(hotspotAtoll(c.x + 49.9, c.y + 49.9), i);
    // just outside the square
    assert.equal(hotspotAtoll(c.x + 51, c.y), -1);
    assert.equal(hotspotAtoll(c.x, c.y + 51), -1);
  }
  assert.equal(hotspotAtoll(0, 0), -1);
  assert.equal(hotspotAtoll(5000, 5000), -1);
  assert.equal(hotspotAtoll(10000, 10000), -1); // clamped to cell 399, not hot
  assert.equal(isHotCell(18, 18), true);
  assert.equal(isHotCell(21, 21), true);
  assert.equal(isHotCell(22, 18), false);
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
  assert.deepEqual(snapHotspot(3500, 3500), [3500, 3500]);
  const [sx, sy] = snapHotspot(1900, 1800);
  assert.ok(hotAt(sx, sy), 'snapped point must be hot');
  // Nearest hot cell is the corner of Coral Keys (cell 21,21 -> 537.5, 537.5).
  assert.deepEqual([sx, sy], [537.5, 537.5]);
  // deterministic + always hot for ocean points
  for (const [x, y] of [[0, 0], [5000, 5000], [10000, 10000], [2000, 2000], [3600, 1700]]) {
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

test('candidates at all 16 atoll centres: 2 corner / 3 edge / 4 centre, percents sum 100', () => {
  const expectedNeighbours = {};
  for (let i = 0; i < 16; i++) {
    const col = i % 4, row = Math.floor(i / 4);
    const list = [];
    if (col > 0) list.push(i - 1);
    if (col < 3) list.push(i + 1);
    if (row > 0) list.push(i - 4);
    if (row < 3) list.push(i + 4);
    expectedNeighbours[i] = list.sort((a, b) => a - b);
  }
  for (let i = 0; i < 16; i++) {
    const c = atollCentre(i);
    const row = candidates(c.x, c.y, { rays: 4096, gameplay: GAMEPLAY });
    assert.equal(row.length, expectedNeighbours[i].length, `atoll ${i} candidates`);
    assert.deepEqual(row.map((r) => r.atoll).sort((a, b) => a - b), expectedNeighbours[i]);
    assert.equal(row.reduce((a, r) => a + r.percent, 0), 100);
    assert.ok(Math.abs(row.reduce((a, r) => a + r.p, 0) - 1) < 1e-12);
    for (const r of row) {
      assert.ok(r.hits > 0);
      assert.equal(r.p, r.hits / row.reduce((a, q) => a + q.hits, 0));
    }
    for (let k = 1; k < row.length; k++) {
      assert.ok(row[k - 1].hits > row[k].hits || (row[k - 1].hits === row[k].hits && row[k - 1].atoll < row[k].atoll));
    }
  }
  // Corner: two candidates at 50% / 1.90x. Centre: four at 25% / 3.80x.
  const corner = candidates(500, 500, { rays: 4096, gameplay: GAMEPLAY });
  assert.deepEqual(corner.map((r) => [r.atoll, r.percent, r.multiplier]), [[1, 50, 1.9], [4, 50, 1.9]]);
  const centre = candidates(3500, 3500, { rays: 4096, gameplay: GAMEPLAY });
  assert.deepEqual(centre.map((r) => [r.atoll, r.percent, r.multiplier]), [[1, 25, 3.8], [4, 25, 3.8], [6, 25, 3.8], [9, 25, 3.8]]);
  const edge = candidates(3500, 500, { rays: 4096, gameplay: GAMEPLAY });
  assert.ok(edge.length === 3);
  assert.equal(edge.reduce((a, r) => a + r.percent, 0), 100);
  assert.deepEqual(edge.map((r) => r.percent), [50, 25, 25]);
  assert.deepEqual(edge.map((r) => r.atoll), [5, 0, 2]);
  assert.deepEqual(edge.map((r) => r.multiplier), [1.9, 3.8, 3.8]);
});

test('candidates are deterministic, in range, and always include the realized next hotspot', () => {
  for (let seed = 1; seed <= 25; seed++) {
    for (let k = 0; k < 3; k++) {
      const hs = hotspotAt(seed, k, GAMEPLAY);
      const a = candidates(hs.x, hs.y, { rays: 4096, gameplay: GAMEPLAY });
      const b = candidates(hs.x, hs.y, { rays: 4096, gameplay: GAMEPLAY });
      assert.deepEqual(a, b);
      assert.ok(a.length >= 2 && a.length <= 4, `seed ${seed} k ${k} has ${a.length} candidates`);
      assert.equal(a.reduce((s, r) => s + r.percent, 0), 100);
      const totalHits = a.reduce((s, r) => s + r.hits, 0);
      for (const r of a) {
        assert.ok(r.atoll >= 0 && r.atoll <= 15);
        assert.ok(r.percent >= 1 && r.percent <= 100);
        const cents = Math.max(101, Math.floor((95 * totalHits) / r.hits));
        assert.equal(r.multiplierCents, cents);
        assert.equal(r.multiplier, cents / 100);
        assert.ok(r.multiplier >= 1.01);
      }
      // The deterministic landing for the next tide is one of the scan's rays.
      const next = hotspotAt(seed, k + 1, GAMEPLAY);
      assert.ok(a.some((r) => r.atoll === next.atollIndex), `seed ${seed}: next atoll ${next.atollIndex} not in candidates ${a.map((r) => r.atoll)}`);
    }
  }
});

test('largest-remainder percent rounding is deterministic and sums to 100', () => {
  // seed 0 tide 1 at 2,048 rays: hits 20/11/11 (total 42) -> exact 47.62/26.19/26.19:
  // the extra percent goes to the largest remainder (atoll 5).
  const hs = hotspotAt(0, 1, GAMEPLAY);
  const row = candidates(hs.x, hs.y, { rays: 2048, gameplay: GAMEPLAY });
  const total = row.reduce((a, r) => a + r.hits, 0);
  assert.equal(total, 42);
  assert.deepEqual(row.map((r) => [r.atoll, r.hits, r.percent]), [[5, 20, 48], [0, 11, 26], [2, 11, 26]]);
});

test('demoSeed Wake is one hop from spawn on the 4x4 grid', () => {
  const hs = hotspotAt(DATA.gameplay.demoSeed, 0, DATA.gameplay);
  assert.ok(hs.atollIndex >= 0 && hs.atollIndex < 16 && hotAt(hs.x, hs.y));
  const atoll = (i) => DATA.atolls.find((a) => a.index === i);
  const spawn = atoll(DATA.gameplay.spawn.atoll), wake = atoll(hs.atollIndex);
  assert.equal(Math.abs(spawn.index % 4 - wake.index % 4) + Math.abs(Math.floor(spawn.index / 4) - Math.floor(wake.index / 4)), 1, `${wake.name} must be one hop from ${spawn.name}`);
});

test('player C_MOVE steps in f32 like core::step_terrain', () => {
  const { adapter } = makeAdapter({ seed: 42 });
  join(adapter);
  const f32 = Math.fround, start = adapter.getView().player;
  const ux = f32(1), uy = f32(1.9), len = f32(Math.sqrt(f32(f32(ux * ux) + f32(uy * uy))));
  const dirX = f32(ux / len), dirY = f32(uy / len);
  adapter.send({ type: 'C_MOVE', dx: 1, dy: 1.9 });
  let p = adapter.getView().player;
  assert.deepEqual([p.dirX, p.dirY], [dirX, dirY], 'C_MOVE normalizes in f32');
  let ex = start.x, ey = start.y;
  for (let i = 0; i < 100; i++) { adapter.advance(50); ex = f32(ex + f32(dirX * 5)); ey = f32(ey + f32(dirY * 5)); }
  p = adapter.getView().player; assert.deepEqual([p.x, p.y], [ex, ey]);
  assert.notEqual(p.x, start.x + 100 * (1 / Math.hypot(1, 1.9)) * 5, 'f64 normalization would drift from the server');
});

test('radio feed templates substitute every one of the 16 station names', () => {
  const feed = createFeed(makeAdapter({ seed: 42 }).adapter.context);
  for (const a of DATA.atolls) {
    assert.equal(feed.line('TIDE_TURN', { atoll: a.name, titan: 'The Commodore' }).text, `The tide turns to ${a.name}. The Commodore is surfacing at the Wake.`);
    assert.equal(feed.line('WAKE_CAST', { atoll: a.name, titan: 'The Commodore' }).text, `The Wake is open at ${a.name}. Cast inside the gold ring.`);
  }
});
