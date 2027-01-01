// GameClient — the only layer that talks to the transport adapter.
// UI state is ephemeral; every game change travels as C_* in / S_* out.
import { FightSim, TitanFight } from './engine/fight.js';
import { clamp } from './ui/util.js';

const STYLE_COPY = {
  steady: ['Steady', 'Even pull — keep the bar on it'],
  darter: ['Darter', 'Short darts — small corrections'],
  bulldog: ['Bulldog', 'Dives hard — chase it down'],
  runner: ['Runner', 'Long runs — save some line'],
  jumper: ['Jumper', 'Watch for leaps!'],
};

export class GameClient {
  constructor({ adapter, data, callSign }) {
    this.adapter = adapter;
    this.data = data;
    this.callSign = callSign;
    this.view = adapter.getView();
    this.listeners = new Set();
    this.feed = [];
    this.chat = [];
    this.lastFeedLine = null;
    this.standings = null;
    this._standingsReqAt = 0;
    this.fight = null;
    this.tagReady = false;
    this.reelDown = false;
    this.reelMode = 'hold';
    this.course = null;
    this.pin = null;
    this.pendingAutoCast = null;
    this.lastMoveSent = { dx: 0, dy: 0 };
    this.signedPeriods = new Set();
    this.dueTurnPeriods = [];
    this.unsubscribe = adapter.subscribe((ev) => this.onEvent(ev));
  }

  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(type, payload = {}) { const ev = { type, ...payload }; for (const fn of this.listeners) { try { fn(ev); } catch (e) { console.error(e); } } }

  refresh() { this.view = this.adapter.getView(); return this.view; }
  send(msg) { this.adapter.send(msg); this.refresh(); }

  /** Merge the cheap per-frame render state into this.view; false if unsupported. */
  patchRender() {
    if (typeof this.adapter.getRenderState !== 'function') return false;
    const rs = this.adapter.getRenderState();
    if (!rs || !this.view) return false;
    const { player, ...rest } = rs;
    Object.assign(this.view, rest);
    if (player && this.view.player) Object.assign(this.view.player, player);
    return true;
  }

  /** Main-loop hook: autopilot, 20 Hz sim advance, fight prediction. */
  frame(dtMs) {
    this.updateCourse();
    this.adapter.advance(dtMs);
    this.stepPrediction(dtMs);
    if (this.dueTurnPeriods.length) this.flushTurns();
    if (!this.patchRender()) this.refresh();
  }
  /** Explicit tick advance for debug/tests (no prediction stepping). */
  advanceTicks(n = 1) {
    const out = [];
    for (let i = 0; i < n; i++) {
      this.updateCourse();
      this.adapter.advance(50);
      this.refresh();
      if (this.dueTurnPeriods.length) this.flushTurns();
    }
    this.refresh();
    return out;
  }
  flushTurns() {
    const due = this.dueTurnPeriods.splice(0);
    for (const turnPeriod of due) {
      const prev = turnPeriod - 1;
      if (this.signedPeriods.has(prev)) this.send({ type: 'C_TIDE_SETTLE', period: prev });
    }
  }

  onEvent(ev) {
    switch (ev.type) {
      case 'S_TURN':
        this.dueTurnPeriods.push(ev.period);
        break;
      case 'S_FIGHT_START': {
        this.pendingAutoCast = null;
        const params = { ...ev.params, max_ticks: ev.params.max_ticks ?? ev.params.maxTicks ?? 7200 };
        let pred;
        if (ev.isTitan) {
          pred = new TitanFight(ev.seed, params, {
            phases: ev.phases || [],
            pauseOnPhaseChange: !!ev.pauseOnPhaseChange,
            timeoutTicks: params.max_ticks,
          });
        } else {
          pred = new FightSim(ev.seed, params);
        }
        const v = this.refresh();
        this.fight = {
          isTitan: !!ev.isTitan, titanId: ev.titanId, speciesId: ev.speciesId,
          phases: ev.phases || null, period: v ? v.period : 0,
          pred, params, tick: 0, toggles: [], lastPressed: false, acc: 0,
          localDone: null, sentEnd: false, tagReady: false,
        };
        this.tagReady = false;
        break;
      }
      case 'S_TAG_READY':
        this.tagReady = true;
        if (this.fight) this.fight.tagReady = true;
        break;
      case 'S_CAST_OK':
        this.pendingAutoCast = null;
        break;
      case 'S_CAUGHT':
      case 'S_ESCAPED':
      case 'S_TAG_RESULT':
        this.fight = null; this.tagReady = false; this.reelDown = false;
        break;
      case 'S_FEED':
        this.feed.push(ev);
        if (this.feed.length > 120) this.feed.shift();
        this.lastFeedLine = ev;
        break;
      case 'S_CHAT':
        this.chat.push(ev);
        if (this.chat.length > 120) this.chat.shift();
        break;
      case 'S_TIDE_SIGNED':
        this.signedPeriods.add(ev.period);
        break;
      case 'S_TIDE_TORN':
        this.signedPeriods.delete(ev.period);
        break;
      case 'S_TIDE_RESULT':
        this.signedPeriods.delete(ev.period);
        break;
      case 'S_STANDINGS':
        this.standings = ev;
        break;
      case 'S_REJECT':
        if (ev.op === 'C_MOVE' && this._movePrev) { this.lastMoveSent = this._movePrev; this._movePrev = null; }
        break;
      default: break;
    }
    this.refresh();
    for (const fn of this.listeners) { try { fn(ev); } catch (e) { console.error(e); } }
  }

  // ── commands ─────────────────────────────────────────────────────────
  join() { this._standingsReqAt = 0; this.send({ type: 'C_HELLO', callSign: this.callSign }); }
  sync() { this._standingsReqAt = 0; this.send({ type: 'C_SYNC', callSign: this.callSign }); }
  castAt(x, y) { this.pin = null; this.pendingAutoCast = null; this.send({ type: 'C_CAST', x, y }); }
  reelIn() { this.send({ type: 'C_REEL_IN' }); }
  hook() { this.send({ type: 'C_HOOK' }); }
  tag() { this.send({ type: 'C_TAG' }); }
  dredge() { this.send({ type: 'C_USE' }); }
  sellAll() { this.send({ type: 'C_SELL' }); }
  buyLaunch(level) { this.send({ type: 'C_BUY_LAUNCH', level }); }
  openCrate(tier) { this.send({ type: 'C_OPEN_CRATE', tier }); }
  pickCrate(index) { this.send({ type: 'C_PICK_CRATE', index }); }
  signSlip(atoll, stake) { this.send({ type: 'C_TIDE_SIGN', atoll, stake }); }
  tearSlip() { this.send({ type: 'C_TIDE_TEAR' }); }
  glance() { this.send({ type: 'C_TIDE_GLANCE' }); }
  requestStandings() { const now = Date.now(); if (this.standings && now - this._standingsReqAt < 1100) return; this._standingsReqAt = now; this.send({ type: 'C_STANDINGS' }); }
  sendChat(text) { this.send({ type: 'C_CHAT', text }); }
  settle(period) { this.send({ type: 'C_TIDE_SETTLE', period }); }

  // ── input / movement ─────────────────────────────────────────────────
  sendMove(dx, dy) {
    if (Math.abs(dx - this.lastMoveSent.dx) < 0.01 && Math.abs(dy - this.lastMoveSent.dy) < 0.01) return;
    this._movePrev = { ...this.lastMoveSent };
    this.lastMoveSent = { dx, dy };
    this.send({ type: 'C_MOVE', dx, dy });
  }
  setMove(dx, dy) {
    let x = Number(dx) || 0, y = Number(dy) || 0;
    const len = Math.hypot(x, y);
    if (len > 1e-6) { x /= len; y /= len; } else { x = 0; y = 0; }
    if (len > 1e-6) {
      this.pendingAutoCast = null;
      if (this.course) this.cancelCourse(true);
      if (this.pin) this.pin = null;
    }
    this.sendMove(x, y);
  }
  setApproachCast(wx, wy) {
    const size = this.data?.gameplay?.world?.size ?? 10000;
    const castRange = this.data?.gameplay?.world?.castRange ?? 160;
    wx = Math.min(Math.max(wx, 0), size); wy = Math.min(Math.max(wy, 0), size);
    this.course = { x: wx, y: wy, atollIndex: null, stop: Math.max(24, castRange - 12), autoCast: true, castX: wx, castY: wy, label: 'casting spot' };
    this.pin = null;
    this.pendingAutoCast = null;
  }
  setCoursePoint(x, y, opts = {}) {
    this.course = { x, y, atollIndex: null, stop: opts.stop ?? 24, label: opts.label ?? 'pinned water' };
    this.pin = null;
    this.pendingAutoCast = null;
  }
  setCourseAtoll(index) {
    const a = this.data.atolls[index];
    if (!a) return;
    this.course = { x: a.cx, y: a.cy, atollIndex: index, stop: 70, label: a.name };
    this.pin = null;
    this.pendingAutoCast = null;
  }
  setPin(x, y) { const size = this.data?.gameplay?.world?.size ?? 10000; this.pin = { x: Math.min(Math.max(x, 0), size), y: Math.min(Math.max(y, 0), size) }; this.pendingAutoCast = null; if (this.course) this.cancelCourse(true); }
  clearPin() { this.pin = null; }
  cancelCourse(silent = false) {
    this.pendingAutoCast = null;
    if (!this.course) return;
    const c = this.course;
    this.course = null;
    if (this.lastMoveSent.dx || this.lastMoveSent.dy) this.sendMove(0, 0);
    if (!silent) this.emit('L_COURSE_CANCELLED', { course: c });
  }
  updateCourse() {
    const v = this.view;
    if (!v) return;
    if (!this.course && this.pendingAutoCast) {
      const pending = this.pendingAutoCast;
      const tick = v.tick ?? 0;
      if (this.fight || v.cast || tick > pending.expiresTick) this.pendingAutoCast = null;
      else if (tick >= pending.fireTick && !v.player?.moving) { this.pendingAutoCast = null; this.castAt(pending.x, pending.y); }
      return;
    }
    const c = this.course;
    if (!c) return;
    const dx = c.x - v.player.x, dy = c.y - v.player.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= c.stop) {
      const done = this.course;
      this.course = null;
      this.sendMove(0, 0);
      if (done.autoCast) {
        const tick = this.view?.tick ?? 0;
        this.pendingAutoCast = { x: done.castX, y: done.castY, fireTick: tick + 2, expiresTick: tick + 20 };
      } else {
        this.emit('L_COURSE_DONE', { course: done });
      }
      return;
    }
    this.sendMove(dx / dist, dy / dist);
  }

  // ── fight prediction (shared deterministic FlightSim, server replay) ──
  setReelDown(down) { this.reelDown = !!down; }
  setReelMode(mode) { this.reelMode = mode; }
  pressedForReel() { return !!this.reelDown; }

  stepPrediction(dtMs) {
    const f = this.fight;
    if (!f || f.localDone) return;
    f.acc += Math.min(Math.max(dtMs, 0), 100);
    const stepMs = 1000 / 60;
    let guard = 0;
    while (f.acc >= stepMs && !f.localDone && guard++ < 12) {
      f.acc -= stepMs;
      const pressed = this.pressedForReel();
      if (pressed !== f.lastPressed) {
        // Toggle recorded at the tick index where the new state begins.
        f.toggles.push(f.tick);
        f.lastPressed = pressed;
      }
      let res = null;
      try { res = f.pred.step(pressed); } catch (e) { console.error('fight step failed', e); res = 'escaped'; }
      f.tick++;
      if (res === 'landed' || res === 'escaped' || res === 'tag_ready') {
        f.localDone = res;
        if (!f.sentEnd) {
          f.sentEnd = true;
          this.send({ type: 'C_FIGHT_END', toggles: f.toggles.slice() });
        }
        break;
      }
    }
  }

  // Jumper leaps show the LEAP! telegraph ~0.4 s (24 ticks) ahead, matching
  // web/client/hud.js: peek with a copy of the deterministic sim.
  leapTelegraph(f, sim) {
    if (f.localDone || sim.style !== 4) return false;
    if (sim.tgt >= 0.85 && sim.spd > 0.05) return false;
    const pressed = this.pressedForReel();
    const peek = Object.assign(Object.create(Object.getPrototypeOf(sim)), sim);
    for (let i = 0; i < 24; i++) {
      peek.step(pressed);
      if (peek.tgt >= 0.85 && peek.spd > 0.05) return true;
    }
    return false;
  }

  getFightView() {
    const f = this.fight;
    if (!f) return null;
    const pred = f.pred;
    const sim = pred.sim || pred;
    const rawProg = pred.progress != null ? pred.progress : (sim.prog != null ? sim.prog : 0);
    const progress = clamp(rawProg, 0, 1);
    const inside = pred.inside != null ? pred.inside : !!sim.inside;
    const styleIdx = sim.style != null ? sim.style : (f.params.style || 0);
    const sc = STYLE_COPY[['steady', 'darter', 'bulldog', 'runner', 'jumper'][styleIdx]] || STYLE_COPY.steady;
    const phaseCount = f.phases && f.phases.length ? f.phases.length : 1;
    let phaseIndex = pred.phaseIndex;
    if (phaseIndex == null) {
      phaseIndex = 0;
      if (f.phases) {
        for (let i = 0; i < f.phases.length; i++) if (progress >= f.phases[i].threshold) phaseIndex = Math.max(phaseIndex, i);
      }
    }
    let heroName = 'Fish';
    if (f.isTitan) {
      const t = this.data.titans[f.titanId];
      heroName = t ? t.name : 'Titan';
    } else if (f.speciesId != null) {
      const sp = this.data.species.species[f.speciesId];
      heroName = sp ? sp.name : 'Fish';
    }
    return {
      isTitan: f.isTitan, titanId: f.titanId, heroName,
      phaseIndex, phaseCount, styleLabel: sc[0], styleHint: sc[1],
      progress, inside,
      bar: sim.bar, h: sim.h, fish: sim.fish,
      vel: (sim.tgt - sim.fish) * sim.spd,
      leapTelegraph: this.leapTelegraph(f, sim),
      paused: !!pred.paused, pauseTicksLeft: pred.pauseTicksLeft || 0,
      tagReady: !!f.tagReady, localDone: f.localDone,
      crossTurn: !!(this.view && this.view.period !== f.period),
      toggleReel: this.reelMode === 'toggle', pressed: !!this.reelDown,
    };
  }
}

export function createGameClient({ adapter, data, callSign }) {
  return new GameClient({ adapter, data, callSign });
}
