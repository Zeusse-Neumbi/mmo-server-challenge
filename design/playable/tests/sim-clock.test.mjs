// Tide clock helpers: period, tick-in-period, phases, labels, countdown.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TICK_HZ, TICK_MS, PERIOD_TICKS, PHASES, PHASE_LABELS,
  periodOf, tickInPeriod, phaseAtTickInPeriod, phaseAt, phaseLabel, secondsToTurn,
  secondsIntoPeriod, msToTicks, SURFACING_END_TICK, OPEN_END_TICK, LOCK_TICK, STAND_BY_TICK,
} from '../js/sim/clock.js';

test('clock constants match the frozen core contract', () => {
  assert.equal(TICK_HZ, 20);
  assert.equal(TICK_MS, 50);
  assert.equal(PERIOD_TICKS, 1200);
  assert.equal(SURFACING_END_TICK, 40);
  assert.equal(OPEN_END_TICK, 900);
  assert.equal(LOCK_TICK, 1000);
  assert.equal(STAND_BY_TICK, 1140);
  assert.deepEqual(PHASES, ['surfacing', 'open', 'lastcall', 'hush']);
  assert.deepEqual(PHASE_LABELS, {
    surfacing: 'Surfacing', open: 'Open water', lastcall: 'Last call', hush: 'The Hush',
  });
});

test('period and tick-in-period split at every 1,200 ticks', () => {
  assert.equal(periodOf(0), 0);
  assert.equal(periodOf(1199), 0);
  assert.equal(periodOf(1200), 1);
  assert.equal(periodOf(2399), 1);
  assert.equal(periodOf(2400), 2);
  assert.equal(periodOf(123456), 102);
  assert.equal(tickInPeriod(0), 0);
  assert.equal(tickInPeriod(1199), 1199);
  assert.equal(tickInPeriod(1200), 0);
  assert.equal(tickInPeriod(1201), 1);
  assert.equal(tickInPeriod(1239), 39);
});

test('phase boundaries: Surfacing 0–39, Open water 40–899, Last call 900–999, The Hush 1000–1199', () => {
  const expected = [
    [0, 'surfacing'], [1, 'surfacing'], [39, 'surfacing'],
    [40, 'open'], [41, 'open'], [899, 'open'],
    [900, 'lastcall'], [999, 'lastcall'],
    [1000, 'hush'], [1140, 'hush'], [1199, 'hush'],
    [1200, 'surfacing'], [1240, 'open'], [2100, 'lastcall'], [2200, 'hush'], [2400, 'surfacing'],
  ];
  for (const [tick, phase] of expected) {
    assert.equal(phaseAt(tick), phase, `tick ${tick}`);
    assert.equal(phaseAtTickInPeriod(tickInPeriod(tick)), phase);
  }
  assert.equal(phaseLabel('surfacing'), 'Surfacing');
  assert.equal(phaseLabel('open'), 'Open water');
  assert.equal(phaseLabel('lastcall'), 'Last call');
  assert.equal(phaseLabel('hush'), 'The Hush');
  // The lock tick is exactly 1,000: Last call ends and The Hush begins there.
  assert.equal(phaseAt(999), 'lastcall');
  assert.equal(phaseAt(1000), 'hush');
});

test('secondsToTurn = ceil((1200 - tickInPeriod) / 20); 0:60 at period start', () => {
  const cases = [
    [0, 60], [1, 60], [19, 60], [20, 59], [21, 59], [40, 58], [41, 58],
    [119, 55], [900, 15], [999, 11], [1000, 10], [1100, 5], [1140, 3],
    [1179, 2], [1180, 1], [1198, 1], [1199, 1], [1200, 60], [1219, 60], [1220, 59],
  ];
  for (const [tick, secs] of cases) {
    assert.equal(secondsToTurn(tick), secs, `tick ${tick}`);
    assert.ok(Number.isInteger(secondsToTurn(tick)));
  }
  for (let tick = 0; tick < 3600; tick += 7) {
    const s = secondsToTurn(tick);
    assert.ok(s >= 1 && s <= 60);
    assert.equal(s, Math.ceil((1200 - (tick % 1200)) / 20));
  }
});

test('secondsIntoPeriod and msToTicks', () => {
  assert.equal(secondsIntoPeriod(0), 0);
  assert.equal(secondsIntoPeriod(50), 2.5);
  assert.equal(secondsIntoPeriod(1250), 2.5);
  assert.equal(msToTicks(1000), 20);
  assert.equal(msToTicks(750), 15);
  assert.equal(msToTicks(600), 12);
  assert.equal(msToTicks(1), 1);
  assert.equal(msToTicks(50), 1);
  assert.equal(msToTicks(0), 1);
});
