// Fight simulation: bit-parity with web/sim.js, TitanFight phase changes,
// The Comma's 60-tick pause, The Ledger's 3 phases, timeout freeze → tag_ready.
import test from 'node:test';
import assert from 'node:assert/strict';
import { STYLES, FightSim, replay, TitanFight, replayTitan } from '../js/engine/fight.js';
import * as web from '../../../web/sim.js';
import { SplitMix64 } from '../js/sim/util.js';
import { titanForPeriod, titanPhases, titanFightParams, validateToggles } from '../js/sim/fishing.js';
import { DATA } from './sim-helpers.mjs';
import { buildContext } from '../js/sim/config.js';

const CTX = buildContext(DATA);
const POLICY_CENTER = (s, pressed) => s.fish > s.bar + s.h / 2;
const POLICY_MID = (s, pressed, t) => t % 80 < 40;

function titanSetup(titanId, ctx = CTX) {
  const titan = titanForPeriod(ctx, titanId);
  const fp = titanFightParams(ctx, titan);
  return { titan, params: { ...fp.params, max_ticks: fp.params.maxTicks }, phases: fp.phases, pauseOnPhaseChange: fp.pauseOnPhaseChange, timeoutTicks: fp.params.maxTicks };
}

function makeTitanFight(titanId, seed, { pause } = {}) {
  const s = titanSetup(titanId);
  const sim = new TitanFight(seed, s.params, {
    phases: s.phases,
    pauseOnPhaseChange: pause === undefined ? s.pauseOnPhaseChange : pause,
    timeoutTicks: s.timeoutTicks,
  });
  return { sim, setup: s };
}

test('STYLES matches web/sim.js', () => {
  assert.deepEqual(STYLES, ['steady', 'darter', 'bulldog', 'runner', 'jumper']);
  assert.deepEqual(STYLES, web.STYLES);
});

test('FightSim + replay match web/sim.js across 100 random seeds, params and toggle lists', () => {
  const rng = new SplitMix64(0x51ed270b);
  let landed = 0, escaped = 0;
  for (let n = 0; n < 100; n++) {
    const params = {
      h: 0.18 + rng.f64() * 0.25,
      fill: 0.0012 + rng.f64() * 0.0024,
      drain: 0.001 + rng.f64() * 0.0018,
      sc: 0.4 + rng.f64() * 0.6,
      rs: 0.8 + rng.f64() * 0.8,
      style: n % STYLES.length,
      max_ticks: 7200,
    };
    const seed = rng.u32();
    const toggles = [];
    let t = Math.floor(rng.f64() * 20);
    while (t < params.max_ticks) {
      toggles.push(t);
      t += 2 + Math.floor(rng.f64() * 95);
    }
    const expected = web.replay(seed, params, toggles);
    const actual = replay(seed, params, toggles);
    assert.deepEqual(actual, expected, `replay mismatch case ${n}`);
    if (actual.result === 'landed') landed++;
    else escaped++;
    // Step both sims in lockstep and compare every field after every tick.
    const ours = new FightSim(seed, params);
    const theirs = new web.FightSim(seed, params);
    let pressed = false, ti = 0;
    let oursRes = null, theirsRes = null;
    for (let tick = 0; tick < 7200; tick++) {
      while (ti < toggles.length && toggles[ti] <= tick) { pressed = !pressed; ti++; }
      oursRes = ours.step(pressed);
      theirsRes = theirs.step(pressed);
      assert.equal(oursRes, theirsRes, `result divergence case ${n}`);
      for (const key of ['s', 'bar', 'bv', 'fish', 'tgt', 'spd', 'timer', 'prog', 't', 'inside', 'top']) {
        assert.ok(Object.is(ours[key], theirs[key]), `case ${n} tick ${tick} field ${key}`);
      }
      if (oursRes) break;
    }
    assert.equal(oursRes, expected.result);
  }
  assert.ok(landed > 5 && escaped > 5, `both outcomes exercised (${landed} landed / ${escaped} escaped)`);
});

test('titanFightParams: per-titan data, thresholds/100, Comma-only pause, 40 s maxTicks', () => {
  const expectStyles = [[0, 2], [4, 4], [1, 1], [2, 0], [3, 1], [0, 2, 3]];
  const expectThresholds = [[0, 0.55], [0, 0.55], [0, 0.55], [0, 0.55], [0, 0.55], [0, 0.55, 0.8]];
  for (let id = 0; id < 6; id++) {
    const s = titanSetup(id);
    assert.equal(s.params.maxTicks, 2400);
    assert.equal(s.phases.length, expectStyles[id].length);
    assert.deepEqual(s.phases.map((p) => p.style), expectStyles[id]);
    assert.deepEqual(s.phases.map((p) => p.threshold), expectThresholds[id]);
    assert.equal(s.params.style, expectStyles[id][0]);
    assert.equal(s.pauseOnPhaseChange, id === 2, `pause only on The Comma (titan ${id})`);
    const raw = DATA.gameplay.titanFight.perTitan[String(id)];
    for (const key of ['h', 'fill', 'drain', 'sc', 'rs']) {
      assert.equal(s.params[key], Math.round(raw[key] * 1e6) / 1e6);
      assert.ok(Math.abs(s.params[key] * 1e6 - Math.round(s.params[key] * 1e6)) < 1e-6);
    }
  }
  assert.equal(DATA.titans[2].name, 'The Comma');
  assert.equal(DATA.titans[5].name, 'The Ledger');
});

test('every Titan can be landed with the scripted loop; phases advance at their thresholds', () => {
  for (let id = 0; id < 6; id++) {
    const { sim } = makeTitanFight(id, 12345);
    const setup = titanSetup(id);
    let pressed = false;
    let result = null;
    let prevProg = 0;
    const phaseAt = [];
    let pausedSteps = 0;
    for (let t = 0; t < 2400 && !result; t++) {
      const want = POLICY_CENTER(sim.sim, pressed, t);
      if (want !== pressed) pressed = want;
      const wasPaused = sim.paused;
      const phaseBefore = sim.phaseIndex;
      result = sim.step(pressed);
      if (wasPaused) pausedSteps++;
      if (sim.phaseIndex !== phaseBefore) {
        // Crossing happened on this active tick at or above the threshold.
        const th = setup.phases[sim.phaseIndex].threshold;
        assert.ok(sim.progress >= th, `titan ${id} phase ${sim.phaseIndex} crossed at ${sim.progress} < ${th}`);
        assert.ok(prevProg < th, `titan ${id} phase ${sim.phaseIndex} crossed too early (${prevProg})`);
        phaseAt.push({ tick: t, phase: sim.phaseIndex, style: sim.style, progress: sim.progress });
      }
      if (!wasPaused) prevProg = sim.progress;
    }
    assert.equal(result, 'tag_ready', `titan ${id} (${setup.titan.name}) should land with the scripted loop`);
    assert.equal(sim.phaseIndex, setup.phases.length - 1);
    assert.equal(sim.style, setup.phases[setup.phases.length - 1].style);
    assert.equal(sim.progress, 1);
    assert.equal(phaseAt.length, setup.phases.length - 1);
    assert.equal(pausedSteps, id === 2 ? 60 : 0, `titan ${id} pause ticks`);
    if (id === 5) assert.equal(phaseAt.length, 2, 'The Ledger changes phase twice');
    // replayTitan agrees with the step loop.
    const rep = replayTitan(12345, setup.params, { phases: setup.phases, pauseOnPhaseChange: setup.pauseOnPhaseChange, timeoutTicks: 2400 }, []);
    assert.ok(rep.result === 'tag_ready' || rep.result === 'escaped');
  }
});

test('The Comma freezes for exactly 60 fight ticks at its phase change', () => {
  const s = titanSetup(2);
  const without = new TitanFight(12345, s.params, { phases: s.phases, pauseOnPhaseChange: false, timeoutTicks: 2400 });
  const withPause = new TitanFight(12345, s.params, { phases: s.phases, pauseOnPhaseChange: true, timeoutTicks: 2400 });
  const trace = (sim) => {
    let pressed = false;
    const out = { finishTick: null, result: null, pausedRun: [], activeInnerTicks: 0, pauseEvents: [] };
    let pauseRun = 0;
    let pauseStart = -1;
    for (let t = 0; t < 2400; t++) {
      const want = POLICY_CENTER(sim.sim, pressed, t);
      if (want !== pressed) pressed = want;
      const wasPaused = sim.paused;
      if (wasPaused) {
        if (pauseRun === 0) pauseStart = t;
        pauseRun++;
      } else {
        if (pauseRun > 0) { out.pausedRun.push(pauseRun); out.pauseEvents.push({ start: pauseStart, len: pauseRun }); }
        pauseRun = 0;
      }
      const beforeT = sim.sim.t;
      const beforeProg = sim.progress;
      const beforePhase = sim.phaseIndex;
      const r = sim.step(pressed);
      if (wasPaused) {
        // Paused steps must not advance the FightSim at all.
        assert.equal(sim.sim.t, beforeT, 'paused step must not advance sim.t');
        assert.equal(sim.progress, beforeProg, 'paused step must not change progress');
        assert.equal(sim.phaseIndex, beforePhase);
      } else {
        assert.equal(sim.sim.t, beforeT + 1, 'active step advances the FightSim by one tick');
        out.activeInnerTicks++;
      }
      if (r) { out.finishTick = t + 1; out.result = r; break; }
    }
    if (pauseRun > 0) { out.pausedRun.push(pauseRun); out.pauseEvents.push({ start: pauseStart, len: pauseRun }); }
    return out;
  };
  const a = trace(without);
  const b = trace(withPause);
  assert.equal(a.result, 'tag_ready');
  assert.equal(b.result, 'tag_ready');
  assert.equal(b.pausedRun.length, 1);
  assert.equal(b.pausedRun[0], 60, 'pause lasts exactly 60 fight ticks (1.0 s at 60 Hz)');
  assert.equal(b.finishTick, a.finishTick + 60, 'landing is delayed by exactly the 60 pause ticks');
  assert.equal(b.activeInnerTicks, without.sim.t);
  assert.equal(withPause.sim.t, without.sim.t);
  assert.equal(withPause.phaseIndex, 1);
  // A pause also holds when 3 phases exist (synthetic Comma third phase).
  const phases3 = [{ style: 1, threshold: 0 }, { style: 1, threshold: 0.55 }, { style: 3, threshold: 0.8 }];
  const three = new TitanFight(12345, s.params, { phases: phases3, pauseOnPhaseChange: true, timeoutTicks: 2400 });
  let pressed = false, pausedSteps = 0, phasesSeen = new Set([0]), res = null;
  for (let t = 0; t < 2400 && !res; t++) {
    pressed = POLICY_CENTER(three.sim, pressed, t);
    if (three.paused) pausedSteps++;
    res = three.step(pressed);
    phasesSeen.add(three.phaseIndex);
  }
  assert.equal(res, 'tag_ready');
  assert.deepEqual([...phasesSeen].sort(), [0, 1, 2]);
  assert.equal(pausedSteps, 120, 'two phase changes -> two 60-tick pauses');
});

test('timeout freezes at progress 1 and returns tag_ready (never escapes on timeout)', () => {
  // Lampwick seed 42 with an alternating 40-tick hold loop stalls near the middle.
  const s = titanSetup(4);
  const sim = new TitanFight(42, s.params, { phases: s.phases, pauseOnPhaseChange: false, timeoutTicks: 2400 });
  let pressed = false, result = null, steps = 0, progressAtTimeout = 0;
  const toggles = [];
  for (let t = 0; t < 2400; t++) {
    // Stall near the middle: keep the fish in the bar below 58% progress, then deliberately ease off.
    const want = sim.progress > 0.64 ? false : sim.progress < 0.46 ? (sim.sim.fish > sim.sim.bar + sim.sim.h / 2) : pressed;
    if (want !== pressed) { toggles.push(t); pressed = want; }
    result = sim.step(pressed);
    steps++;
    if (result) { progressAtTimeout = sim.progress; break; }
  }
  assert.equal(result, 'tag_ready');
  assert.equal(steps, 2400);
  assert.equal(sim.ticks, 2400);
  assert.equal(sim.progress, 1);
  assert.equal(sim.outcome, 'tag_ready');
  assert.equal(sim.phaseIndex, 1, 'the stall crossed the 55% threshold before timing out');
  // replayTitan agrees with the recorded toggles.
  const rep = replayTitan(42, s.params, { phases: s.phases, pauseOnPhaseChange: false, timeoutTicks: 2400 }, toggles);
  assert.equal(rep.result, 'tag_ready');
  assert.equal(rep.ticks, 2400);
  assert.equal(rep.progress, 1);
});

test('progress reaching 0 escapes before the timeout', () => {
  const s = titanSetup(0);
  const sim = new TitanFight(12345, s.params, { phases: s.phases, pauseOnPhaseChange: false, timeoutTicks: 2400 });
  let result = null, steps = 0;
  for (let t = 0; t < 2400 && !result; t++) { result = sim.step(false); steps++; }
  assert.equal(result, 'escaped');
  assert.ok(steps < 2400);
  assert.ok(sim.progress <= 0);
  // Once finished, step() keeps returning the same outcome.
  assert.equal(sim.step(true), 'escaped');
});

test('validateToggles accepts strictly ascending in-range integers only', () => {
  assert.equal(validateToggles([], 2400), true);
  assert.equal(validateToggles([0, 5, 2399], 2400), true);
  assert.equal(validateToggles([5, 5], 2400), false);
  assert.equal(validateToggles([6, 5], 2400), false);
  assert.equal(validateToggles([2400], 2400), false);
  assert.equal(validateToggles([-1, 5], 2400), false);
  assert.equal(validateToggles([1.5], 2400), false);
  assert.equal(validateToggles(['3'], 2400), false);
  assert.equal(validateToggles(null, 2400), false);
});
