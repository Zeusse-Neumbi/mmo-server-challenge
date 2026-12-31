// Deterministic JS golden parity vector generator for the Rust Titans port.
// Loads design/playable/data/*.json, invokes the real engine/sim modules under
// fixed seeds, and emits data/titans/golden_vectors.json. No wall clock, no
// Math.random, no external URLs. BigInt u64 values are decimal strings.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SplitMix64, HotspotPath, hotspotAtoll, snapHotspot, candidates } from '../js/engine/hotspot.js';
import { STYLES, FightSim, TitanFight, replay, replayTitan } from '../js/engine/fight.js';
import { periodOf, tickInPeriod, phaseAtTickInPeriod, secondsToTurn } from '../js/sim/clock.js';
import { buildContext } from '../js/sim/config.js';
import { createInitialState } from '../js/sim/state.js';
import { castLine, wakeRowForCrowd, titanFightParams, titanForPeriod } from '../js/sim/fishing.js';
import { rollTitanWeight as rollTitanWeightAt, tagTitan } from '../js/sim/landing.js';
import { openCrate, pickCrate } from '../js/sim/economy.js';
import { tideSign, tideTear, tideSettle, tideOnTurn, tideOnLock } from '../js/sim/tidebook.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA_FILES = ['gameplay', 'species', 'atolls', 'titans', 'crates', 'feed'];
const DATA = Object.fromEntries(DATA_FILES.map((n) => [n, JSON.parse(fs.readFileSync(path.resolve(HERE, `../data/${n}.json`), 'utf8'))]));
function collect() {
  const events = [];
  return { events, emit: (evt) => events.push(evt), reject: (op, reason, message) => events.push({ type: 'S_REJECT', op, reason, ...(message ? { message } : {}) }) };
}
function runPolicy(seed, params, opts, policy, isTitan) {
  const sim = isTitan ? new TitanFight(seed, params, opts) : new FightSim(seed, params);
  const max = isTitan ? sim.timeoutTicks : (params.max_ticks ?? params.maxTicks);
  const toggles = []; let pressed = false, result = 'escaped', ticks = max;
  for (let t = 0; t < max; t++) {
    const want = !!policy(isTitan ? sim.sim : sim, pressed, t);
    if (want !== pressed) { toggles.push(t); pressed = want; }
    const r = sim.step(pressed);
    if (r) { result = r; ticks = t + 1; break; }
  }
  return { result, ticks, toggles };
}
const WIN_POLICIES = [
  (s) => s.fish > s.bar + s.h / 2,
  (s, pressed) => (s.fish > s.bar + s.h ? true : s.fish < s.bar ? false : pressed),
  (s, pressed) => (s.tgt > s.bar + s.h / 2 ? true : s.tgt < s.bar + s.h / 2 ? false : pressed),
  (s, pressed) => (s.fish > s.bar + s.h * 0.75 ? true : s.fish < s.bar + s.h * 0.25 ? false : pressed),
  (s, pressed) => (s.tgt > s.bar + s.h * 0.6 ? true : s.tgt < s.bar + s.h * 0.4 ? false : pressed),
];
const ESC_POLICIES = [() => false, () => true, (s, p, t) => t % 40 < 20, (s) => s.fish < s.bar + s.h / 2];
function pickToggles(seed, params, opts, want, isTitan) {
  let best = null;
  for (const p of (want === 'escaped' ? ESC_POLICIES : WIN_POLICIES)) {
    const r = runPolicy(seed, params, opts, p, isTitan);
    if (r.result === want && (!best || r.toggles.length < best.toggles.length)) best = r;
  }
  if (!best) throw new Error(`no ${want} toggles for seed ${seed}`);
  return best.toggles;
}
function splitmix64Family() {
  const seeds = [1, 42, 45];
  const streams = seeds.map((seed) => {
    const rng = new SplitMix64(seed);
    const steps = Array.from({ length: 10 }, (_, step) => ({ step, u64: rng.nextU64().toString(), f64: rng.nextF64(), below100: rng.below(100), below4096: rng.below(4096) }));
    return { seed, steps };
  });
  return { seeds, streams };
}
const clockFamily = () => [0, 1, 39, 40, 899, 900, 999, 1000, 1199, 1200, 1240, 7200].map((tick) => {
  const periodTick = tickInPeriod(tick);
  return { tick, period: periodOf(tick), periodTick, phase: phaseAtTickInPeriod(periodTick), secondsToTurn: secondsToTurn(tick) };
});
function hotspotFamily(data, ctx) {
  const paths = [42, 45].map((seed) => {
    const p = new HotspotPath(seed, data.gameplay);
    const periods = Array.from({ length: 13 }, (_, period) => {
      if (period > 0) p.advance();
      return { period, x: p.x, y: p.y, atollIndex: hotspotAtoll(p.x, p.y, p.cfg), titanId: titanForPeriod(ctx, period).id };
    });
    return { seed, periods };
  });
  const pts = [['corner-0-0', 0, 0], ['corner-world', 10000, 10000], ['corner-max', 9999, 9999], ['margin-nw', 500, 500], ['margin-se', 9500, 9500], ['margin-w', 500, 5000], ['margin-s', 5000, 9500], ['out-negative', -100, -100], ['out-over', 10500, 5000], ['out-under', 5000, -50], ['reflected-1', 1900, 1800], ['reflected-2', 3600, 1700], ['centre', 5000, 5000]];
  const snap = pts.map(([label, x, y]) => ({ label, x, y, snapped: snapHotspot(x, y, data.gameplay) }));
  for (const a of data.atolls.filter((x) => x.index % 5 === 0)) snap.push({ label: `atoll-${a.index}`, x: a.cx, y: a.cy, snapped: snapHotspot(a.cx, a.cy, data.gameplay) });
  return { paths, snap };
}
function candidatesFamily() {
  const positions = [['seed45-period0', 45, 0], ['seed45-period1', 45, 1], ['seed45-period2', 45, 2], ['seed45-period5', 45, 5], ['center', null, null]];
  const rays = DATA.gameplay.tidebook.candidatesRays;
  return positions.map(([label, seed, period]) => {
    let x = 5000, y = 5000, atollIndex = -1;
    if (seed !== null) { const p = new HotspotPath(seed, DATA.gameplay).seek(period); x = p.x; y = p.y; atollIndex = hotspotAtoll(x, y, p.cfg); }
    const raw = candidates(x, y, { gameplay: DATA.gameplay });
    const total = raw.reduce((sum, c) => sum + c.hits, 0);
    const rows = raw.map((c) => ({ atoll: c.atoll, hits: c.hits, p: c.p, percent: c.percent, multiplierCents: c.multiplierCents, multiplier: c.multiplier }));
    return { label, seed, period, x, y, atollIndex, rays, total, rows };
  });
}
function payoutFamily(ctx) {
  const minPayout = DATA.gameplay.tidebook.minPayout;
  return [{ hits: 0, total: 4096 }, { hits: 1, total: 4096 }, { hits: 4096, total: 4096 }, { hits: 4095, total: 4096 }, { hits: 4000, total: 4096 }, { hits: 2048, total: 4096 }, { hits: 1000, total: 4096 }]
    .map((c) => ({ ...c, minPayout, multiplierCents: ctx.rules.payoutMultiplierCents(c.hits, c.total) }));
}
function returnsFamily(ctx) {
  const rows = [];
  for (const stake of [1, 5, 10, 25]) for (const multiplierCents of [101, 185, 389, 1000, 389120]) rows.push({ stake, multiplierCents, returnsTenths: ctx.rules.returnsTenths(stake, multiplierCents) });
  return rows;
}
function freshTideState(ctx, seed) {
  const state = createInitialState(ctx, { seed, callSign: 'Warden 27' });
  const p = new HotspotPath(seed, DATA.gameplay);
  state.hotspots = Array.from({ length: 2 }, (_, period) => { if (period > 0) p.advance(); return { x: p.x, y: p.y, atollIndex: hotspotAtoll(p.x, p.y, ctx.geo) }; });
  return state;
}
function tidebookScenarios(ctx) {
  const seed = DATA.gameplay.demoSeed;
  const candsFor = (s) => candidates(s.hotspots[0].x, s.hotspots[0].y, { gameplay: DATA.gameplay });
  const turn = (s) => { s.tick = ctx.periodTicks; s.period = 1; tideOnTurn(s); };
  const loseAtoll = (s) => candsFor(s).find((c) => c.atoll !== s.hotspots[1].atollIndex).atoll;
  const run = (name, fn) => { const s = freshTideState(ctx, seed); const l = collect(); const extra = fn(s, l); return { name, seed, ...extra, events: l.events, balanceTenths: s.tidebook.balanceTenths, slip: s.tidebook.slip }; };
  return [
    run('win', (s, l) => { const atoll = s.hotspots[1].atollIndex; tideSign(s, ctx, { atoll, stake: 5 }, l.emit, l.reject); s.tick = 1000; tideOnLock(s, ctx, l.emit); turn(s); tideSettle(s, ctx, { period: 0 }, l.emit, l.reject); return { atoll, stake: 5 }; }),
    run('lose-above-courtesy', (s, l) => { const atoll = loseAtoll(s); tideSign(s, ctx, { atoll, stake: 5 }, l.emit, l.reject); turn(s); tideSettle(s, ctx, { period: 0 }, l.emit, l.reject); return { atoll, stake: 5 }; }),
    run('lose-courtesy', (s, l) => { const atoll = loseAtoll(s); tideSign(s, ctx, { atoll, stake: 20 }, l.emit, l.reject); turn(s); tideSettle(s, ctx, { period: 0 }, l.emit, l.reject); return { atoll, stake: 20 }; }),
    run('lose-courtesy-balance-9', (s, l) => { s.tidebook.balanceTenths = 59; const atoll = loseAtoll(s); tideSign(s, ctx, { atoll, stake: 5 }, l.emit, l.reject); turn(s); tideSettle(s, ctx, { period: 0 }, l.emit, l.reject); return { atoll, stake: 5, startingBalanceTenths: 59 }; }),
    run('lose-courtesy-balance-10', (s, l) => { s.tidebook.balanceTenths = 60; const atoll = loseAtoll(s); tideSign(s, ctx, { atoll, stake: 5 }, l.emit, l.reject); turn(s); tideSettle(s, ctx, { period: 0 }, l.emit, l.reject); return { atoll, stake: 5, startingBalanceTenths: 60 }; }),
    run('torn-refund', (s, l) => { const atoll = candsFor(s)[0].atoll; tideSign(s, ctx, { atoll, stake: 7 }, l.emit, l.reject); tideTear(s, ctx, {}, l.emit, l.reject); return { atoll, stake: 7 }; }),
  ];
}
function fishCheckpoints(seed, params, toggles, ticks) {
  const sim = new FightSim(seed, params); const cps = []; let pressed = false, ti = 0;
  for (let t = 0; t < ticks; t++) {
    while (ti < toggles.length && toggles[ti] <= t) { pressed = !pressed; ti++; }
    sim.step(pressed);
    if (t === 0 || (t + 1) % 120 === 0 || t + 1 === ticks) cps.push({ t: t + 1, bar: sim.bar, fish: sim.fish, tgt: sim.tgt, prog: sim.prog, inside: sim.inside });
  }
  return cps;
}
function fishVector(label, style, seed, sp, params, toggles) {
  const rep = replay(seed, params, toggles);
  return { label, style, seed, speciesId: sp.id, params, toggles, outcome: rep.result, ticks: rep.ticks, checkpoints: fishCheckpoints(seed, params, toggles, rep.ticks) };
}
function fishFamily(ctx) {
  const vectors = [], landedSeeds = [1, 49, 12, 66, 75];
  for (let i = 0; i < STYLES.length; i++) {
    const style = STYLES[i], sp = DATA.species.species.find((s) => s.fight === i);
    const weight = Math.round(Math.sqrt(sp.typicalLo * sp.typicalHi) * 100);
    const params = ctx.rules.fightParams(sp, ctx.rules.fightDifficulty(sp, weight), 0, 0, 0); params.maxTicks = ctx.maxTicks;
    vectors.push(fishVector(`${style}-landed`, style, landedSeeds[i], sp, params, pickToggles(landedSeeds[i], params, null, 'landed', false)));
    vectors.push(fishVector(`${style}-escaped`, style, 12345, sp, params, pickToggles(12345, params, null, 'escaped', false)));
    if (i === 0) vectors.push(fishVector('steady-escaped-active', style, 12345, sp, params, runPolicy(12345, params, null, ESC_POLICIES[2], false).toggles));
  }
  const sp = DATA.species.species.find((s) => s.fight === 4);
  const weight = Math.round(Math.sqrt(sp.typicalLo * sp.typicalHi) * 100);
  const params = ctx.rules.fightParams(sp, ctx.rules.fightDifficulty(sp, weight), 0, 0, 0); params.maxTicks = ctx.maxTicks;
  vectors.push(fishVector('jumper-leap', 'jumper', 1, sp, params, pickToggles(1, params, null, 'landed', false)));
  return vectors;
}
function titanCheckpoints(seed, params, opts, toggles, ticks) {
  const sim = new TitanFight(seed, params, opts); const cps = []; let pressed = false, ti = 0, lastPhase = -1;
  for (let t = 0; t < ticks; t++) {
    while (ti < toggles.length && toggles[ti] <= t) { pressed = !pressed; ti++; }
    sim.step(pressed);
    const phaseChanged = sim.phaseIndex !== lastPhase;
    if (t === 0 || phaseChanged || (t + 1) % 480 === 0 || t + 1 === ticks) {
      cps.push({ t: t + 1, phase: sim.phaseIndex, style: sim.style, paused: sim.paused, pausedTicks: sim.pausedTicksTotal, prog: sim.progress, bar: sim.sim.bar, fish: sim.sim.fish });
      lastPhase = sim.phaseIndex;
    }
  }
  return { checkpoints: cps, pausedTicks: sim.pausedTicksTotal };
}
function titanVector(ctx, label, titanId, seed, toggles) {
  const titan = ctx.titans.find((t) => t.id === titanId);
  const fp = titanFightParams(ctx, titan, [0, 0, 0, 0, 0, 0]);
  const opts = { phases: fp.phases, pauseOnPhaseChange: fp.pauseOnPhaseChange, timeoutTicks: fp.params.maxTicks };
  const rep = replayTitan(seed, fp.params, opts, toggles);
  const sample = titanCheckpoints(seed, fp.params, opts, toggles, rep.ticks);
  return { label, titanId, name: titan.name, seed, params: fp.params, opts, toggles, outcome: rep.result, ticks: rep.ticks, phaseIndex: rep.phaseIndex, phasesReached: rep.phaseIndex + 1, style: rep.style, progress: rep.progress, pausedTicks: sample.pausedTicks, checkpoints: sample.checkpoints };
}
function titanFamily(ctx) {
  const ids = [0, 1, 2, 5], seeds = [37, 120, 49, 18];
  const vectors = ids.map((titanId, i) => {
    const titan = ctx.titans.find((t) => t.id === titanId);
    const fp = titanFightParams(ctx, titan, [0, 0, 0, 0, 0, 0]);
    const opts = { phases: fp.phases, pauseOnPhaseChange: fp.pauseOnPhaseChange, timeoutTicks: fp.params.maxTicks };
    return titanVector(ctx, `titan-${titanId}`, titanId, seeds[i], pickToggles(seeds[i], fp.params, opts, 'tag_ready', true));
  });
  vectors.push(titanVector(ctx, 'titan-0-timeout-2400', 0, 7, Array.from({ length: 48 }, (_, i) => i * 50)));
  return vectors;
}
function tagTitanVectors(ctx) {
  const cases = [
    ['commodore-ordinary-solo', 0, 1, 0, 0, 0],
    ['commodore-trophy-wake', 0, 23, 12, 1, 1],
    ['comma-record-stampede', 2, 44, 60, 2, 2],
    ['ledger-ordinary-stampede', 5, 1, 60, 0, 3],
  ];
  return cases.map(([label, titanId, rngSeed, crowd, priorLandings, period]) => {
    const state = createInitialState(ctx, { seed: rngSeed, callSign: 'Warden 27' });
    state.rng = new SplitMix64(rngSeed);
    const titan = ctx.titans.find((t) => t.id === titanId);
    state.player.log.titanLandings[titanId] = priorLandings;
    for (let i = 0; i < priorLandings; i++) state.player.log.titanStamps[titanId][i] = true;
    const row = wakeRowForCrowd(DATA.gameplay.wakeBonus, crowd);
    const atollIndex = 0, atollName = ctx.atollNames[atollIndex];
    const wake = { crowd, badge: row.badge ?? null, bountyMult: row.bountyMult ?? 1, biteDeltaS: row.biteDeltaS ?? 0, promoteBand: row.promoteBand ?? 0, atollIndex, atollName };
    state.fight = { isTitan: true, titanId, titanName: titan.name, seed: 0, params: null, phases: null, pauseOnPhaseChange: false, ready: true, period, wake, atollIndex, atollName };
    const rngInitialState = state.rng.s.toString();
    const log = collect();
    tagTitan(state, ctx, { type: 'C_TAG' }, log.emit, log.reject, null);
    const result = log.events.find((e) => e.type === 'S_TAG_RESULT') ?? null;
    return {
      label, titanId, seed: rngSeed, period, crowd, priorLandings,
      wake: { badge: wake.badge, bountyMult: wake.bountyMult, promoteBand: wake.promoteBand },
      rngInitialState, rngAfterState: state.rng.s.toString(),
      rejected: log.events.find((e) => e.type === 'S_REJECT') ?? null, result,
      state: {
        cashCents: state.player.cashCents, taggedPeriods: state.player.taggedPeriods.slice(),
        landings: state.player.log.titanLandings[titanId], stamps: state.player.log.titanStamps[titanId].slice(),
        bestWeightHundredths: state.player.log.titanBestWeightHundredths[titanId],
      },
    };
  });
}
function crateCase(ctx, label, opts) {
  const state = createInitialState(ctx, { seed: opts.seed ?? 42, callSign: 'Warden 27' });
  state.tick = opts.tick ?? 0;
  if (opts.docked) { const a = ctx.atolls.find((x) => x.index === 0); state.player.x = a.cx; state.player.y = a.cy; }
  state.player.launchLevel = opts.launchLevel ?? 0;
  state.player.cashCents = opts.cashCents ?? 0;
  if (opts.bought) state.crates.bought = opts.bought.slice();
  if (opts.sinceEpic) state.crates.sinceEpic = opts.sinceEpic.slice();
  if (opts.sinceLegendary) state.crates.sinceLegendary = opts.sinceLegendary.slice();
  if (opts.pendingPick !== undefined) state.crates.pendingPick = opts.pendingPick;
  const initial = { tick: state.tick, docked: !!opts.docked, launchLevel: state.player.launchLevel, cashCents: state.player.cashCents, bought: state.crates.bought.slice(), sinceEpic: state.crates.sinceEpic.slice(), sinceLegendary: state.crates.sinceLegendary.slice(), pendingPick: state.crates.pendingPick, rngState: state.rng.s.toString() };
  const log = collect();
  const open = { type: 'C_OPEN_CRATE', tier: opts.tier };
  openCrate(state, ctx, open, log.emit, log.reject);
  const rngAfterOpenState = state.rng.s.toString();
  const pick = opts.pickIndex !== undefined ? { type: 'C_PICK_CRATE', index: opts.pickIndex } : null;
  if (pick) pickCrate(state, ctx, pick, log.emit, log.reject);
  return {
    label, seed: opts.seed ?? 42, initial, open, pick, rngInitialState: initial.rngState, rngAfterOpenState, rngAfterState: state.rng.s.toString(), events: log.events,
    state: { cashCents: state.player.cashCents, stats: state.player.stats.slice(), eff: state.player.eff.slice(), crates: { bought: state.crates.bought.slice(), sinceEpic: state.crates.sinceEpic.slice(), sinceLegendary: state.crates.sinceLegendary.slice(), pendingPick: state.crates.pendingPick ? { tier: state.crates.pendingPick.tier, priceCents: state.crates.pendingPick.priceCents } : null } },
  };
}
function economyFamily(ctx) {
  const dockedBase = { docked: true, launchLevel: 0, cashCents: 5000 };
  const gating = [
    crateCase(ctx, 'locked', { ...dockedBase, tick: 900, tier: 0 }),
    crateCase(ctx, 'not-at-town', { docked: false, launchLevel: 0, cashCents: 5000, tier: 0 }),
    crateCase(ctx, 'pending-box', { ...dockedBase, tier: 0, pendingPick: { tier: 0, priceCents: 1000, cards: [] } }),
    crateCase(ctx, 'need-boat', { ...dockedBase, tier: 1 }),
    crateCase(ctx, 'sold-out', { ...dockedBase, tier: 0, bought: [20, 0, 0] }),
    crateCase(ctx, 'no-money', { ...dockedBase, cashCents: 999, tier: 0 }),
  ];
  const revealPick = [crateCase(ctx, 'normal-reveal-pick', { ...dockedBase, seed: 42, tier: 0, pickIndex: 1 })];
  const pity = [
    crateCase(ctx, 'first-box-rare-floor', { ...dockedBase, seed: 1, tier: 0 }),
    crateCase(ctx, 'non-first-no-rare-floor', { ...dockedBase, seed: 2, tier: 0, bought: [1, 0, 0] }),
    crateCase(ctx, 'forced-epic-pity', { ...dockedBase, seed: 1, tier: 0, bought: [1, 0, 0], sinceEpic: [9, 0, 0] }),
    crateCase(ctx, 'forced-legendary-pity', { docked: true, launchLevel: 2, cashCents: 100000, seed: 1, tier: 2, bought: [0, 0, 1], sinceLegendary: [0, 0, 24] }),
  ];
  return { gating, revealPick, pity };
}
function castTimerCase(ctx, label, { seed = DATA.gameplay.demoSeed, tick = 0, firstCastDone = false, launchLevel = 0, player = null, cast }) {
  const state = createInitialState(ctx, { seed, callSign: 'Warden 27' });
  state.tick = tick; state.firstCastDone = firstCastDone;
  state.player.launchLevel = launchLevel;
  if (player) { state.player.x = player.x; state.player.y = player.y; }
  const rngInitialState = state.rng.s.toString();
  castLine(state, ctx, cast, () => {}, () => {});
  const c = state.cast;
  const castState = c ? (c.kind === 'fish'
    ? { kind: c.kind, zone: c.zone, speciesId: c.speciesId, weightHundredths: c.weightHundredths, band: c.band, difficulty: c.difficulty, windowMs: c.windowMs, biteTick: c.biteTick, nibbles: c.nibbles }
    : { kind: c.kind, zone: c.zone, titanId: c.titanId, titanName: c.titanName, windowMs: c.windowMs, biteTick: c.biteTick, nibbles: c.nibbles, wake: c.wake }) : null;
  return { label, seed, tick, firstCastDone, player: { x: state.player.x, y: state.player.y, launchLevel: state.player.launchLevel, eff: state.player.eff.slice() }, cast, rngInitialState, rngAfterState: state.rng.s.toString(), castState };
}
function rulesFamily(ctx) {
  const R = ctx.rules, caps = DATA.crates.stats.map((s) => s.cap), spById = (id) => DATA.species.species.find((s) => s.id === id);
  const statEff = [0, 2, 4].flatMap((index) => [0, caps[index], caps[index] * 4].map((total) => ({ index, cap: caps[index], total, eff: R.statEff(index, total) })));
  const statEffs = [['zero', caps.map(() => 0)], ['mid', caps.map((c) => c * 0.5)], ['at-cap', caps.slice()], ['over-cap', caps.map((c) => c * 4)]]
    .map(([label, totals]) => ({ label, totals, effs: R.statEffs(totals) }));
  const ids = [0, 3, 6, 16, 22], fightDifficulty = [], fightParams = [], hookWindowMs = [];
  for (const id of ids) {
    const sp = spById(id);
    for (const weightHundredths of [Math.round(sp.typicalLo * 100), Math.round(Math.sqrt(sp.typicalLo * sp.typicalHi) * 100), Math.round(sp.recordLb * 120)]) fightDifficulty.push({ speciesId: id, weightHundredths, difficulty: R.fightDifficulty(sp, weightHundredths) });
    const diff = R.fightDifficulty(sp, Math.round(sp.typicalHi * 100));
    if ([0, 6, 22].includes(id)) for (const [rod, reel, line] of [[0, 0, 0], [0.2, 0.3, 0.1]]) fightParams.push({ speciesId: id, difficulty: diff, rod, reel, line, params: R.fightParams(sp, diff, rod, reel, line) });
    hookWindowMs.push({ speciesId: id, difficulty: sp.difficulty, windowMs: R.hookWindowMs(sp) });
  }
  for (const difficulty of [0, 100, 120]) hookWindowMs.push({ speciesId: null, difficulty, windowMs: R.hookWindowMs({ difficulty }) });
  const speciesWeight = [];
  for (const id of [0, 6, 22]) for (const luck of [0, 0.5]) for (const wake of [false, true]) { const sp = spById(id); speciesWeight.push({ speciesId: id, luck, wake, weight: R.speciesWeight(sp, luck, wake) }); }
  const zone0 = DATA.species.species.filter((s) => s.zone === 0).sort((a, b) => a.id - b.id);
  const pickSpecies = [['base', 7, 0, false], ['lucky-frenzy', 11, 0.5, true]].map(([label, seed, luck, frenzy]) => {
    const rng = new SplitMix64(seed); const draws = zone0.map(() => rng.nextF64());
    const picked = R.pickSpecies(zone0, luck, frenzy, draws.slice());
    return { label, speciesIds: zone0.map((s) => s.id), luck, frenzy, draws, pickedId: picked ? picked.id : null };
  });
  const rollWeight = [];
  for (const id of [0, 6]) {
    const sp = spById(id);
    for (const [luck, u, a, b] of [[0, 0.0001, 0.5, 0.5], [0, 0.005, 0.5, 0.5], [0.5, 0.5, 0.25, 0.75], [1, 0.0005, 0.1, 0.9], [0, 0.99, 0.5, 0.5]]) {
      const res = R.rollWeight(sp, luck, u, a, b);
      rollWeight.push({ speciesId: id, luck, u, a, b, weightHundredths: res[0], band: res[1] });
    }
  }
  const fishValueCents = [];
  for (const id of [0, 5]) { const sp = spById(id); for (const marketEff of [0, 0.25, 0.5]) fishValueCents.push({ speciesId: id, weightHundredths: 1234, marketEff, valueCents: R.fishValueCents(sp, 1234, marketEff) }); }
  const bountyCents = [0, 5, 6].map((id) => ({ speciesId: id, weightHundredths: 1234, bountyCents: R.bountyCents(spById(id), 1234) }));
  const wakeRows = [0, 9, 10, 49, 50, 100].map((crowd) => {
    const row = wakeRowForCrowd(DATA.gameplay.wakeBonus, crowd);
    return { crowd, badge: row.badge ?? null, minCrowd: row.minCrowd, maxCrowd: row.maxCrowd, bountyMult: row.bountyMult ?? 1, biteDeltaS: row.biteDeltaS ?? 0, promoteBand: row.promoteBand ?? 0 };
  });
  const rollTitanWeight = [];
  for (const titan of DATA.titans.filter((t) => [0, 1, 2, 5].includes(t.id))) for (const band of [0, 1, 2]) for (const u of [0, 0.999999999]) rollTitanWeight.push({ titanId: titan.id, band, u, weightHundredths: rollTitanWeightAt(titan, band, u) });
  const boxPriceCents = [];
  for (const box of DATA.crates.crates) for (const bought of [0, 1, 5, 10, 19]) boxPriceCents.push({ tier: box.tier, bought, priceCents: R.boxPriceCents(box, bought) });
  const boxOdds = [];
  const pushOdds = (tier, label, sinceEpic, sinceLegendary) => { const box = DATA.crates.crates.find((c) => c.tier === tier); boxOdds.push({ tier, label, sinceEpic, sinceLegendary, odds: R.boxOdds(box, sinceEpic, sinceLegendary) }); };
  for (const tier of [0, 1, 2]) {
    const box = DATA.crates.crates.find((c) => c.tier === tier);
    pushOdds(tier, 'base', 0, 0);
    for (const sinceEpic of [4, 5, 6]) pushOdds(tier, 'epic-soft', sinceEpic, 0);
    if (box.pLegendary > 0 && box.legendarySoft != null && box.legendaryPity != null) {
      for (const sinceLegendary of [box.legendarySoft - 1, box.legendarySoft, box.legendarySoft + 1]) pushOdds(tier, 'legendary-soft', 0, sinceLegendary);
      for (const sinceLegendary of [box.legendaryPity - 1, box.legendaryPity, box.legendaryPity + 1]) pushOdds(tier, 'legendary-hard', 0, sinceLegendary);
    }
  }
  const odds = R.boxOdds(DATA.crates.crates.find((c) => c.tier === 2), 0, 0);
  const tierFromU = [0, 0.0799999999, 0.08, 0.0800000001, 0.3799999999, 0.38, 0.3800000001, 0.7999999999, 0.8, 0.8000000001, 0.999].map((u) => ({ odds, u, tier: R.tierFromU(odds, u) }));
  const rollBand = [0, 0.8499999999, 0.85, 0.9699999999, 0.97, 1].map((u) => ({ u, band: R.rollBand(u) }));
  const boostAmount = [];
  for (let rarity = 0; rarity < DATA.species.rarities.length; rarity++) for (const u of [0, 0.5, 1]) boostAmount.push({ rarity, u, boost: R.boostAmount(rarity, u) });
  const hs = new HotspotPath(DATA.gameplay.demoSeed, DATA.gameplay);
  const biteTimers = [
    castTimerCase(ctx, 'fish-first-cast', { cast: { x: 760, y: 760 } }),
    castTimerCase(ctx, 'fish-repeat-cast', { tick: 100, firstCastDone: true, cast: { x: 760, y: 760 } }),
    castTimerCase(ctx, 'fish-nibbles', { seed: 42, cast: { x: 760, y: 760 } }),
    castTimerCase(ctx, 'fish-zone2-clamped-skiff', { launchLevel: 0, player: { x: 2000, y: 2000 }, cast: { x: 2000, y: 2000 } }),
    castTimerCase(ctx, 'titan-first-cast', { player: { x: hs.x + 10, y: hs.y + 10 }, cast: { x: hs.x, y: hs.y } }),
  ];
  if (biteTimers.find((v) => v.label === 'fish-zone2-clamped-skiff').castState.zone !== 0) throw new Error('Skiff Zone-2 cast must clamp to zone 0');
  return { statEff, statEffs, fightDifficulty, fightParams, hookWindowMs, speciesWeight, pickSpecies, rollWeight, fishValueCents, bountyCents, wakeRows, rollTitanWeight, boxPriceCents, boxOdds, tierFromU, rollBand, boostAmount, biteTimers };
}
export function generateGoldenVectors() {
  const ctx = buildContext(DATA);
  return {
    version: 1,
    splitmix64: splitmix64Family(),
    clock: clockFamily(),
    hotspot: hotspotFamily(DATA, ctx),
    tidebook: { candidates: candidatesFamily(), payoutMultiplierCents: payoutFamily(ctx), returnsTenths: returnsFamily(ctx), scenarios: tidebookScenarios(ctx) },
    fight: { fish: fishFamily(ctx), titan: titanFamily(ctx), tagTitan: tagTitanVectors(ctx) },
    economy: economyFamily(ctx),
    rules: rulesFamily(ctx),
  };
}
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const outDir = path.resolve(HERE, '../../../data/titans');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'golden_vectors.json'), JSON.stringify(generateGoldenVectors(), null, 2) + '\n');
}
