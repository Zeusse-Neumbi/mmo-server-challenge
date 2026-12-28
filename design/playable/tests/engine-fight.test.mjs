import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STYLES, FightSim, replay, TitanFight, replayTitan,
} from '../js/engine/fight.js';
import * as web from '../../../web/sim.js';

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const FIGHT_FIELDS = [
  's', 'h', 'fill', 'drain', 'sc', 'rs', 'style', 'max', 'bar', 'bv',
  'fish', 'tgt', 'spd', 'timer', 'prog', 't', 'inside', 'top',
];

function assertSimState(ours, theirs, label) {
  for (const key of FIGHT_FIELDS) {
    assert.ok(Object.is(ours[key], theirs[key]), `${label}: field ${key}: ${ours[key]} !== ${theirs[key]}`);
  }
}

test('STYLES is the canonical style list', () => {
  assert.deepEqual(STYLES, ['steady', 'darter', 'bulldog', 'runner', 'jumper']);
  assert.deepEqual(STYLES, web.STYLES);
});

test('FightSim and replay match web/sim.js on 100 random seeds, params and toggles', () => {
  const rng = makeRng(0x51ed270b);
  for (let n = 0; n < 100; n++) {
    const params = {
      h: 0.18 + rng() * 0.25,
      fill: 0.0012 + rng() * 0.0024,
      drain: 0.0010 + rng() * 0.0018,
      sc: 0.4 + rng() * 0.6,
      rs: 0.8 + rng() * 0.8,
      style: n % STYLES.length,
      max_ticks: 7200,
    };
    const seed = Math.floor(rng() * 4294967296);
    const toggles = [];
    let t = Math.floor(rng() * 20);
    while (t < params.max_ticks) {
      toggles.push(t);
      t += 2 + Math.floor(rng() * 95);
    }

    const expected = web.replay(seed, params, toggles);
    const actual = replay(seed, params, toggles);
    assert.deepEqual(actual, expected, `replay mismatch case ${n}`);

    const ours = new FightSim(seed, params);
    const theirs = new web.FightSim(seed, params);
    assertSimState(ours, theirs, `case ${n} init`);
    let pressed = false;
    let ti = 0;
    let ourResult = null;
    let theirResult = null;
    for (let tick = 0; tick < params.max_ticks; tick++) {
      while (ti < toggles.length && toggles[ti] <= tick) { pressed = !pressed; ti++; }
      ourResult = ours.step(pressed);
      theirResult = theirs.step(pressed);
      assert.equal(ourResult, theirResult, `case ${n} tick ${tick} result`);
      assertSimState(ours, theirs, `case ${n} tick ${tick}`);
      if (ourResult) break;
    }
    assert.equal(ourResult !== null, true, `case ${n} ended`);
  }
});

const LEDGER_PARAMS = { h: 0.3, fill: 0.002, drain: 0.0016, sc: 0.42, rs: 1.45 };
const keepInside = (tf) => tf.sim.fish > tf.sim.bar + tf.sim.h * 0.5;

test('TitanFight switches style at thresholds and retargets on the next step', () => {
  const tf = new TitanFight(42, LEDGER_PARAMS, {
    phases: [
      { style: 'steady', threshold: 0 },
      { style: 'bulldog', threshold: 0.55 },
    ],
    pauseOnPhaseChange: false,
    timeoutTicks: 2400,
  });
  assert.equal(tf.phaseCount, 2);
  assert.equal(tf.phaseIndex, 0);
  assert.equal(tf.style, 0);
  assert.equal(tf.sim.style, 0);
  assert.equal(tf.paused, false);
  assert.equal(tf.progress, 0.3);
  assert.equal(tf.inside, false);

  let switchedAt = -1;
  for (let i = 0; i < 2400; i++) {
    const prev = tf.phaseIndex;
    const r = tf.step(keepInside(tf));
    if (tf.phaseIndex !== prev) {
      assert.equal(prev, 0);
      assert.equal(tf.phaseIndex, 1);
      assert.ok(tf.progress >= 0.55);
      assert.equal(tf.style, 2);
      assert.equal(tf.sim.style, 2);
      assert.equal(tf.sim.timer, 0);
      assert.equal(r, null);
      switchedAt = i;
      break;
    }
  }
  assert.ok(switchedAt > 0, 'phase 1 reached');
  // The next active step retargets with the new (bulldog) style.
  const r = tf.step(keepInside(tf));
  assert.equal(r, null);
  assert.ok(tf.sim.timer > 0, 'retargeted after timer=0');
});

test('TitanFight Comma pause freezes simulation for exactly 60 fight ticks', () => {
  const tf = new TitanFight(42, { h: 0.27, fill: 0.0022, drain: 0.0018, sc: 0.52, rs: 1.35 }, {
    phases: [
      { style: 'darter', threshold: 0 },
      { style: 'darter', threshold: 0.55 },
    ],
    pauseOnPhaseChange: true,
    timeoutTicks: 2400,
  });
  let switched = false;
  for (let i = 0; i < 1000; i++) {
    const prev = tf.phaseIndex;
    const r = tf.step(keepInside(tf));
    assert.equal(r, null);
    if (tf.phaseIndex !== prev) {
      switched = true;
      break;
    }
  }
  assert.equal(switched, true);
  assert.equal(tf.paused, true);
  assert.equal(tf.pauseTicksLeft, 60);
  const before = {
    prog: tf.sim.prog, bar: tf.sim.bar, bv: tf.sim.bv, fish: tf.sim.fish,
    tgt: tf.sim.tgt, spd: tf.sim.spd, timer: tf.sim.timer, t: tf.sim.t,
    inside: tf.sim.inside,
  };
  for (let i = 0; i < 60; i++) {
    const r = tf.step(i % 2 === 0); // input ignored while paused
    assert.equal(r, null);
    assert.equal(tf.pauseTicksLeft, 59 - i);
    assert.equal(tf.paused, i < 59);
    for (const key of Object.keys(before)) {
      assert.equal(tf.sim[key], before[key], `paused tick ${i} changed ${key}`);
    }
  }
  assert.equal(tf.paused, false);
  assert.equal(tf.pauseTicksLeft, 0);
  // 61st call advances the simulation again.
  assert.equal(tf.step(keepInside(tf)), null);
  assert.equal(tf.sim.t, before.t + 1);
  assert.ok(tf.sim.timer > 0, 'next active step retargeted');
});

test('TitanFight Ledger runs three phases steady -> bulldog -> runner and tags ready', () => {
  const tf = new TitanFight(42, LEDGER_PARAMS, {
    phases: [
      { style: 'steady', threshold: 0 },
      { style: 'bulldog', threshold: 0.55 },
      { style: 'runner', threshold: 0.80 },
    ],
    pauseOnPhaseChange: false,
    timeoutTicks: 2400,
  });
  // Once progress reaches 100%, the fight is frozen tag-ready until C_TAG.
  assert.equal(tf.phaseCount, 3);
  const seen = [0];
  const styles = [tf.style];
  let result = null;
  let ticks = 0;
  for (let i = 0; i < 2400; i++) {
    const prev = tf.phaseIndex;
    result = tf.step(keepInside(tf));
    ticks = i + 1;
    if (tf.phaseIndex !== prev) {
      seen.push(tf.phaseIndex);
      styles.push(tf.style);
      assert.ok(tf.progress >= [0, 0.55, 0.80][tf.phaseIndex]);
    }
    if (result) break;
  }
  assert.equal(result, 'tag_ready');
  assert.deepEqual(seen, [0, 1, 2]);
  assert.deepEqual(styles, [0, 2, 3]);
  assert.equal(tf.phaseIndex, 2);
  assert.equal(tf.progress, 1);
  assert.ok(ticks < 1000);
});

test('TitanFight timeout with progress below 100% escapes', () => {
  const params = { h: 0.3, fill: 0.002, drain: 0.001, sc: 0.4, rs: 1.4 };
  const tf = new TitanFight(7, params, {
    phases: [{ style: 'steady', threshold: 0 }],
    pauseOnPhaseChange: false,
    timeoutTicks: 25,
  });
  let r = null;
  for (let i = 0; i < 25; i++) r = tf.step(false);
  assert.equal(r, 'escaped');
  assert.ok(tf.progress < 1);
  assert.equal(tf.outcome, 'escaped');
  // Idempotent after finish; state stays frozen.
  const frozen = { bar: tf.sim.bar, fish: tf.sim.fish, t: tf.sim.t, prog: tf.sim.prog };
  assert.equal(tf.step(true), 'escaped');
  assert.deepEqual({ bar: tf.sim.bar, fish: tf.sim.fish, t: tf.sim.t, prog: tf.sim.prog }, frozen);
});

test('TitanFight timeout freezes at progress 1 only once prog >= 1', () => {
  const params = { h: 0.3, fill: 0.002, drain: 0.001, sc: 0.4, rs: 1.4 };
  const tf = new TitanFight(7, params, {
    phases: [{ style: 'steady', threshold: 0 }],
    pauseOnPhaseChange: false,
    timeoutTicks: 25,
  });
  tf.sim.prog = 1;
  assert.equal(tf._timeout(), 'tag_ready');
  assert.equal(tf.progress, 1);
  // Idempotent after finish; state stays frozen while awaiting C_TAG.
  const frozen = { bar: tf.sim.bar, fish: tf.sim.fish, t: tf.sim.t };
  assert.equal(tf.step(true), 'tag_ready');
  assert.equal(tf.sim.bar, frozen.bar);
  assert.equal(tf.sim.fish, frozen.fish);
  assert.equal(tf.sim.t, frozen.t);
});

test('TitanFight escapes when progress reaches zero before timeout', () => {
  const tf = new TitanFight(9, { h: 0.3, fill: 0.002, drain: 0.01, sc: 0.4, rs: 1.4 }, {
    phases: [{ style: 'steady', threshold: 0 }],
    pauseOnPhaseChange: false,
    timeoutTicks: 500,
  });
  let r = null;
  let ticks = 0;
  for (let i = 0; i < 500; i++) {
    r = tf.step(false);
    ticks = i + 1;
    if (r) break;
  }
  assert.equal(r, 'escaped');
  assert.equal(tf.outcome, 'escaped');
  assert.ok(tf.progress <= 0);
  assert.ok(ticks < 500);
});

test('TitanFight timeout counts pause ticks and escapes below 100%', () => {
  const tf = new TitanFight(42, { h: 0.27, fill: 0.0022, drain: 0.0018, sc: 0.52, rs: 1.35 }, {
    phases: [
      { style: 'darter', threshold: 0 },
      { style: 'darter', threshold: 0.55 },
    ],
    pauseOnPhaseChange: true,
    timeoutTicks: 150,
  });
  let r = null;
  let ended = 0;
  for (let i = 0; i < 150; i++) {
    r = tf.step(keepInside(tf));
    ended = i + 1;
    if (r) break;
  }
  assert.equal(r, 'escaped');
  assert.equal(ended, 150);
  assert.ok(tf.progress < 1);
});

test('replayTitan matches manual TitanFight stepping and toggle semantics', () => {
  const params = { h: 0.3, fill: 0.002, drain: 0.0016, sc: 0.42, rs: 1.45 };
  const opts = {
    phases: [
      { style: 'steady', threshold: 0 },
      { style: 'bulldog', threshold: 0.55 },
      { style: 'runner', threshold: 0.80 },
    ],
    pauseOnPhaseChange: true,
    timeoutTicks: 2400,
  };
  const toggles = [0, 37, 111, 240, 390, 520, 700, 999];
  const out = replayTitan(123456, params, opts, toggles);
  assert.deepEqual(Object.keys(out).sort(), ['phaseIndex', 'progress', 'result', 'style', 'ticks']);
  assert.ok(out.result === 'tag_ready' || out.result === 'escaped');
  assert.deepEqual(replayTitan(123456, params, opts, toggles), out);

  // Manual loop with identical toggle handling.
  const tf = new TitanFight(123456, params, opts);
  let pressed = false;
  let ti = 0;
  let manual = null;
  for (let t = 0; t < opts.timeoutTicks; t++) {
    while (ti < toggles.length && toggles[ti] <= t) { pressed = !pressed; ti++; }
    const r = tf.step(pressed);
    if (r) {
      manual = { result: r, ticks: t + 1, phaseIndex: tf.phaseIndex, style: tf.style, progress: tf.progress };
      break;
    }
  }
  assert.deepEqual(out, manual);
});

test('replayTitan escapes at timeout with progress below 100%', () => {
  const params = { h: 0.3, fill: 0.002, drain: 0.001, sc: 0.4, rs: 1.4 };
  const opts = { phases: [{ style: 'steady', threshold: 0 }], pauseOnPhaseChange: false, timeoutTicks: 20 };
  const out = replayTitan(3, params, opts, []);
  assert.equal(out.result, 'escaped');
  assert.equal(out.ticks, 20);
  assert.ok(out.progress < 1);
  assert.equal(out.phaseIndex, 0);
  assert.equal(out.style, 0);
});
