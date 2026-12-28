// The fight minigame. FightSim / STYLES / replay are a bit-identical port of
// web/sim.js (and therefore crates/common/src/sim.rs): only + - * / and
// comparisons on doubles, never Math.random.
//
// Toggle semantics (same as web/sim.js replay): 0-based fight-tick indices;
// every toggle at index <= t flips `pressed` before tick t is stepped.
//
// TitanFight layers the Titan rules on the same deterministic simulation:
//   * phase changes at progress thresholds (>=), switching style and setting
//     sim.timer = 0 so FightSim retargets on the next active step;
//   * pauseOnPhaseChange (The Comma) freezes the fight for exactly 60 fight
//     ticks (1.0 s): paused steps do not advance the simulation;
//   * timeoutTicks (default 2400 = 40 s at 60 Hz): if progress has reached
//     100% (sim.prog >= 1), freeze sim.prog = 1 and return 'tag_ready';
//     otherwise the Titan escapes.

export const STYLES = ['steady', 'darter', 'bulldog', 'runner', 'jumper'];
export const TITAN_PAUSE_TICKS = 60;
export const TITAN_MAX_TICKS = 2400;
export const FISH_MAX_TICKS = 7200;

/** Resolve a numeric style index or style name to 0..4 (unknown -> 0). */
export function styleIndex(style) {
  if (typeof style === 'number' && Number.isFinite(style)) {
    const i = Math.trunc(style);
    return i >= 0 && i < STYLES.length ? i : 0;
  }
  const i = STYLES.indexOf(String(style));
  return i >= 0 ? i : 0;
}

export class FightSim {
  constructor(seed, p) {
    this.s = seed;
    this.h = p.h;
    this.fill = p.fill;
    this.drain = p.drain;
    this.sc = p.sc;
    this.rs = p.rs;
    this.style = p.style;
    this.max = p.max_ticks !== undefined ? p.max_ticks : p.maxTicks;
    this.bar = 0.5 - p.h / 2;
    this.bv = 0;
    this.fish = 0.5;
    this.tgt = 0.5;
    this.spd = 0;
    this.timer = 0;
    this.prog = 0.3;
    this.t = 0;
    this.inside = false;
    this.top = 1 - this.h;
  }

  rnd() {
    this.s = (this.s * 1664525 + 1013904223) % 4294967296;
    return this.s / 4294967296;
  }

  retarget() {
    const u1 = this.rnd();
    const u2 = this.rnd();
    switch (this.style) {
      case 0: // steady
        this.tgt = 0.2 + u1 * 0.6;
        this.timer = Math.floor((90 + u2 * 60) * this.rs);
        this.spd = 0.015 * this.sc;
        break;
      case 1: // darter
        this.tgt = this.fish + (u1 - 0.5) * 0.5;
        if (this.tgt < 0.05) this.tgt = 0.05;
        if (this.tgt > 0.95) this.tgt = 0.95;
        this.timer = Math.floor((14 + u2 * 22) * this.rs);
        this.spd = 0.09 * this.sc;
        break;
      case 2: // bulldog
        this.tgt = u1 * u1 * 0.7;
        this.timer = Math.floor((40 + u2 * 50) * this.rs);
        this.spd = 0.035 * this.sc;
        break;
      case 3: // runner
        if (this.fish < 0.5) this.tgt = 0.75 + u1 * 0.2;
        else this.tgt = 0.05 + u1 * 0.2;
        this.timer = Math.floor((80 + u2 * 90) * this.rs);
        this.spd = 0.012 * this.sc;
        break;
      default: { // jumper
        const u3 = this.rnd();
        if (u1 < 0.3) {
          this.tgt = 0.85 + u2 * 0.13;
          this.timer = Math.floor((25 + u3 * 20) * this.rs);
          this.spd = 0.12 * this.sc;
        } else {
          this.tgt = 0.15 + u2 * 0.35;
          this.timer = Math.floor((50 + u3 * 60) * this.rs);
          this.spd = 0.02 * this.sc;
        }
      }
    }
  }

  // Advance one 1/60 s tick. Returns 'landed', 'escaped' or null.
  step(pressed) {
    if (pressed) this.bv = this.bv + 0.0011; else this.bv = this.bv - 0.0011;
    this.bv = this.bv * 0.93;
    this.bar = this.bar + this.bv;
    if (this.bar < 0) { this.bar = 0; this.bv = 0; }
    if (this.bar > this.top) { this.bar = this.top; this.bv = 0; }
    this.timer = this.timer - 1;
    if (this.timer <= 0) this.retarget();
    this.fish = this.fish + (this.tgt - this.fish) * this.spd;
    this.inside = this.fish >= this.bar && this.fish <= this.bar + this.h;
    if (this.inside) this.prog = this.prog + this.fill;
    else if (this.t >= 60) this.prog = this.prog - this.drain;
    this.t = this.t + 1;
    if (this.prog >= 1) return 'landed';
    if (this.prog <= 0) return 'escaped';
    if (this.t >= this.max) return 'escaped';
    return null;
  }
}

export function replay(seed, params, toggles) {
  const sim = new FightSim(seed, params);
  const togglesList = toggles || [];
  const max = params.max_ticks !== undefined ? params.max_ticks : params.maxTicks;
  let pressed = false;
  let ti = 0;
  for (let t = 0; t < max; t++) {
    while (ti < togglesList.length && togglesList[ti] <= t) { pressed = !pressed; ti++; }
    const r = sim.step(pressed);
    if (r) return { result: r, ticks: t + 1 };
  }
  return { result: 'escaped', ticks: max };
}

export class TitanFight {
  constructor(seed, params, opts = {}) {
    const o = opts || {};
    const supplied = (Array.isArray(o.phases) && o.phases.length)
      ? o.phases
      : (Array.isArray(params.phases) && params.phases.length ? params.phases : null);
    const rawPhases = supplied || [{ style: params.style !== undefined ? params.style : 0, threshold: 0 }];
    this.phases = rawPhases.map((p, i) => ({
      style: styleIndex(p.style),
      threshold: i === 0 ? 0 : Number(p.threshold),
    }));
    this.pauseOnPhaseChange = o.pauseOnPhaseChange !== undefined
      ? !!o.pauseOnPhaseChange
      : !!params.pauseOnPhaseChange;
    this.timeoutTicks = o.timeoutTicks !== undefined
      ? o.timeoutTicks
      : (params.timeoutTicks ?? params.maxTicks ?? params.max_ticks ?? TITAN_MAX_TICKS);
    this.pauseTicksLeft = 0;
    this.pausedTicksTotal = 0;
    this.ticks = 0;
    this.outcome = null;
    this.sim = new FightSim(seed, {
      h: params.h,
      fill: params.fill,
      drain: params.drain,
      sc: params.sc,
      rs: params.rs,
      style: this.phases[0].style,
      max_ticks: this.timeoutTicks,
    });
    this.phaseIndex = 0;
  }

  get phaseCount() { return this.phases.length; }
  get phasesReached() { return this.phaseIndex + 1; }
  get pausedTicks() { return this.pausedTicksTotal; }
  get style() { return this.sim.style; }
  get paused() { return this.pauseTicksLeft > 0; }
  get progress() { return this.sim.prog; }
  get inside() { return this.sim.inside; }

  _finish(outcome) {
    this.outcome = outcome;
    return outcome;
  }

  _timeout() {
    const sim = this.sim;
    if (sim.prog >= 1) {
      sim.prog = 1;
      return this._finish('tag_ready');
    }
    return this._finish('escaped');
  }

  step(pressed) {
    if (this.outcome) return this.outcome;
    const sim = this.sim;
    this.ticks += 1;

    if (this.pauseTicksLeft > 0) {
      this.pauseTicksLeft -= 1;
      if (this.ticks >= this.timeoutTicks) return this._timeout();
      return null;
    }

    const r = sim.step(pressed);
    if (r === 'escaped' && sim.prog <= 0) return this._finish('escaped');

    // Phase changes: crossing the next threshold (>=) changes style and sets
    // timer = 0 so the sim retargets on its next active step.
    let changed = false;
    while (
      this.phaseIndex + 1 < this.phases.length &&
      sim.prog >= this.phases[this.phaseIndex + 1].threshold
    ) {
      this.phaseIndex += 1;
      sim.style = this.phases[this.phaseIndex].style;
      sim.timer = 0;
      changed = true;
    }
    if (changed && this.pauseOnPhaseChange) {
      this.pauseTicksLeft += TITAN_PAUSE_TICKS;
      this.pausedTicksTotal += TITAN_PAUSE_TICKS;
    }

    if (r === 'landed' || sim.prog >= 1) {
      sim.prog = 1;
      return this._finish('tag_ready');
    }

    // Ignore FightSim's own max-escape until the Titan timeout decides:
    // tag_ready only at 100% progress, escaped below it.
    if (this.ticks >= this.timeoutTicks) return this._timeout();

    return null;
  }
}

export function replayTitan(seed, params, opts, toggles) {
  const sim = new TitanFight(seed, params, opts);
  const togglesList = toggles || [];
  const max = sim.timeoutTicks;
  let pressed = false;
  let ti = 0;
  for (let t = 0; t < max; t++) {
    while (ti < togglesList.length && togglesList[ti] <= t) { pressed = !pressed; ti++; }
    const r = sim.step(pressed);
    if (r) {
      return {
        result: r,
        ticks: t + 1,
        phaseIndex: sim.phaseIndex,
        style: sim.style,
        progress: sim.progress,
      };
    }
  }
  return {
    result: 'escaped',
    ticks: max,
    phaseIndex: sim.phaseIndex,
    style: sim.style,
    progress: sim.progress,
  };
}

/** Replay wrapper used by the local adapter: {outcome, ticks, phasesReached, progress, pausedTicks}. */
export function replayFight({ seed, params, toggles = [], titan = false }) {
  if (titan) {
    const opts = {
      phases: params.phases,
      pauseOnPhaseChange: params.pauseOnPhaseChange,
      timeoutTicks: params.timeoutTicks ?? params.maxTicks ?? params.max_ticks,
    };
    const sim = new TitanFight(seed, params, opts);
    const list = toggles || [];
    const max = sim.timeoutTicks;
    let pressed = false;
    let ti = 0;
    for (let t = 0; t < max; t++) {
      while (ti < list.length && list[ti] <= t) { pressed = !pressed; ti++; }
      const r = sim.step(pressed);
      if (r) {
        return {
          outcome: r, ticks: t + 1, phasesReached: sim.phaseIndex + 1,
          progress: sim.progress, pausedTicks: sim.pausedTicksTotal,
        };
      }
    }
    return {
      outcome: 'escaped', ticks: max, phasesReached: sim.phaseIndex + 1,
      progress: sim.progress, pausedTicks: sim.pausedTicksTotal,
    };
  }
  const max = params.max_ticks !== undefined ? params.max_ticks : params.maxTicks;
  const sim = new FightSim(seed, params);
  const list = toggles || [];
  let pressed = false;
  let ti = 0;
  for (let t = 0; t < max; t++) {
    while (ti < list.length && list[ti] <= t) { pressed = !pressed; ti++; }
    const r = sim.step(pressed);
    if (r) return { outcome: r, ticks: t + 1, phasesReached: 1, progress: sim.prog, pausedTicks: 0 };
  }
  return { outcome: 'escaped', ticks: max, phasesReached: 1, progress: sim.prog, pausedTicks: 0 };
}
