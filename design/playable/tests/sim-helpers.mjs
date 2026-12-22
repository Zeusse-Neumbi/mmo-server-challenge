// Shared helpers for the sim-*.test.mjs suites (Node only; uses fs to load
// the JSON data files that main.js fetches over HTTP in the browser).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLocalAdapter } from '../js/sim/adapter.local.js';
import { FightSim, TitanFight, STYLES } from '../js/engine/fight.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.resolve(HERE, '../data');
export const DATA_FILES = ['gameplay', 'species', 'atolls', 'titans', 'crates', 'feed'];

export function loadData() {
  const data = {};
  for (const name of DATA_FILES) {
    data[name] = JSON.parse(fs.readFileSync(path.join(DATA_DIR, `${name}.json`), 'utf8'));
  }
  return data;
}

export const DATA = loadData();

export function makeAdapter(opts = {}) {
  const events = [];
  const adapter = createLocalAdapter({ seed: 42, callSign: 'Tester', data: DATA, dev: true, ...opts });
  adapter.subscribe((ev) => events.push(ev));
  return { adapter, events };
}

export function join(adapter, callSign) {
  adapter.send(callSign === undefined ? { type: 'C_HELLO' } : { type: 'C_HELLO', callSign });
}

export function advanceTicks(adapter, n) {
  for (let i = 0; i < n; i++) adapter.advance(50);
}

/** Advance 1 tick at a time until pred(view, events) is truthy (maxTicks cap). */
export function advanceUntil(adapter, pred, maxTicks = 2000) {
  for (let i = 0; i < maxTicks; i++) {
    adapter.advance(50);
    if (pred(adapter.getView())) return true;
  }
  return false;
}

export function lastOf(events, type) {
  for (let i = events.length - 1; i >= 0; i--) if (events[i].type === type) return events[i];
  return null;
}

export function allOf(events, type) {
  return events.filter((e) => e.type === type);
}

export function clearEvents(events) {
  events.length = 0;
}

/** Sail in a straight line toward (tx, ty) until within stopDist, then stop. */
export function sailTo(adapter, tx, ty, stopDist = 0, maxTicks = 4000) {
  for (let i = 0; i < maxTicks; i++) {
    const p = adapter.getView().player;
    const dx = tx - p.x;
    const dy = ty - p.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= stopDist) {
      adapter.send({ type: 'C_MOVE', dx: 0, dy: 0 });
      return true;
    }
    adapter.send({ type: 'C_MOVE', dx: dx / dist, dy: dy / dist });
    adapter.advance(50);
    if (dist <= stopDist) {
      adapter.send({ type: 'C_MOVE', dx: 0, dy: 0 });
      return true;
    }
  }
  adapter.send({ type: 'C_MOVE', dx: 0, dy: 0 });
  return false;
}

/** Sail to the centre of atoll `index` so the player is docked. */
export function sailToAtoll(adapter, index, stopDist = 20) {
  const a = adapter.context.atolls.find((x) => x.index === index);
  return sailTo(adapter, a.cx, a.cy, stopDist);
}

/** Move the player to the centre of the current hotspot (for Wake casts). */
export function sailToWake(adapter, stopDist = 30) {
  const hs = adapter.getView().hotspot;
  return sailTo(adapter, hs.x, hs.y, stopDist);
}

function makeSim(ev) {
  const params = { ...ev.params, max_ticks: ev.params.max_ticks ?? ev.params.maxTicks ?? 7200 };
  if (ev.isTitan) {
    return {
      sim: new TitanFight(ev.seed, params, {
        phases: ev.phases || [],
        pauseOnPhaseChange: !!ev.pauseOnPhaseChange,
        timeoutTicks: params.max_ticks,
      }),
      params,
      titan: true,
    };
  }
  return { sim: new FightSim(ev.seed, params), params, titan: false };
}

/**
 * Run a local fight with a closed-loop policy and return {result, ticks, toggles}.
 * policy(simState, pressed, tick) -> wanted pressed boolean. Works for both
 * FightSim (fish) and TitanFight (titan; simState is the inner FightSim).
 */
export function runFightPolicy(ev, policy) {
  const { sim, params, titan } = makeSim(ev);
  const inner = () => (titan ? sim.sim : sim);
  const toggles = [];
  let pressed = false;
  for (let t = 0; t < params.max_ticks; t++) {
    const want = !!policy(inner(), pressed, t, sim);
    if (want !== pressed) {
      toggles.push(t);
      pressed = want;
    }
    const r = sim.step(pressed);
    if (r) return { result: r, ticks: t + 1, toggles };
  }
  return { result: 'escaped', ticks: params.max_ticks, toggles };
}

const WIN_POLICIES = [
  // Follow the fish with the bar centre.
  (s, pressed) => s.fish > s.bar + s.h / 2,
  // Hysteresis: press only when the fish is above the bar, release when below.
  (s, pressed) => (s.fish > s.bar + s.h ? true : s.fish < s.bar ? false : pressed),
  // Look-ahead bang-bang toward the retarget.
  (s, pressed, t) => (s.tgt > s.bar + s.h / 2 ? true : s.tgt < s.bar + s.h / 2 ? false : pressed),
];

const ESCAPE_POLICIES = [
  () => false,
  () => true,
  (s, pressed, t) => t % 40 < 20,
  (s, pressed) => s.fish < s.bar + s.h / 2, // anti-policy: push the bar away from the fish
];

/** Find scripted toggles that land the fight (fish 'landed' / titan 'tag_ready'). */
export function findWinToggles(ev) {
  for (const policy of WIN_POLICIES) {
    const r = runFightPolicy(ev, policy);
    if (r.result === 'landed' || r.result === 'tag_ready') return r;
  }
  return null;
}

/** Find scripted toggles that lose the fight ('escaped'). */
export function findEscapeToggles(ev) {
  for (const policy of ESCAPE_POLICIES) {
    const r = runFightPolicy(ev, policy);
    if (r.result === 'escaped') return r;
  }
  return null;
}

/** Cast at (x, y) and advance until the S_BITE event is observed. */
export function castAndWaitBite(adapter, events, x, y, maxTicks = 400) {
  events.length = 0;
  adapter.send({ type: 'C_CAST', x, y });
  if (lastOf(events, 'S_REJECT')) return { rejected: lastOf(events, 'S_REJECT') };
  let bite = null;
  const start = events.length;
  for (let i = 0; i < maxTicks; i++) {
    adapter.advance(50);
    bite = lastOf(events, 'S_BITE');
    if (bite) break;
    if (lastOf(events, 'S_MISSED') || lastOf(events, 'S_REEL_IN')?.reason === 'hush') break;
  }
  return { bite, castOk: events.slice(0, start).find((e) => e.type === 'S_CAST_OK') || lastOf(events, 'S_CAST_OK'), events: events.slice(start) };
}

/**
 * Cast, wait for the bite, hook, and win the fight with the scripted policy.
 * Returns { start, end, catcher } where start/end are the S_CAST_OK and the
 * final S_CAUGHT / S_TAG_READY-to-be events. Assumes the player is positioned
 * so that the cast at (x, y) is valid. `fightFilter` can reject fight starts
 * (e.g. wait for a fish fight rather than a Titan).
 */
export function catchOne(adapter, events, x, y, { maxWait = 400, fightFilter = null, maxCasts = 12 } = {}) {
  for (let attempt = 0; attempt < maxCasts; attempt++) {
    const r = castAndWaitBite(adapter, events, x, y, maxWait);
    if (r.rejected || !r.bite) continue;
    events.length = 0;
    adapter.send({ type: 'C_HOOK' });
    const start = lastOf(events, 'S_FIGHT_START');
    if (!start) continue;
    if (fightFilter && !fightFilter(start)) {
      // Not the fight we want: escape it deliberately and try again.
      const esc = findEscapeToggles(start);
      events.length = 0;
      adapter.send({ type: 'C_FIGHT_END', toggles: esc ? esc.toggles : [] });
      continue;
    }
    const win = findWinToggles(start);
    if (!win) return { failed: true, start };
    events.length = 0;
    adapter.send({ type: 'C_FIGHT_END', toggles: win.toggles });
    const end = events.find((e) => e.type === 'S_CAUGHT' || e.type === 'S_TAG_READY' || e.type === 'S_ESCAPED');
    return { start, end, toggles: win.toggles, ticks: win.ticks, result: win.result };
  }
  return { failed: true };
}

export { STYLES };
