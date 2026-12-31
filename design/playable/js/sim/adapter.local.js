// Deterministic local simulation + transport adapter for the playable slice.
//
//   import { createLocalAdapter } from './sim/adapter.local.js';
//   const adapter = createLocalAdapter({ seed, callSign, data });
//   adapter.subscribe((evt) => { ... });   // returns unsubscribe()
//   adapter.send({ type: 'C_HELLO', callSign: 'Ada' });
//   adapter.advance(50 * n);               // whole 20 Hz ticks, caller clamps
//   const view = adapter.getView();        // read-only snapshot
//
// No wall clock, no timers, no Math.random: time only moves through
// advance(ms), and every random draw comes from SplitMix64 streams seeded
// from `seed` (hotspot path, gameplay RNG, bot fleet).
//
// COMMANDS (adapter.send)
//   C_HELLO {callSign?} / C_SYNC {callSign?} / C_RESUME -> S_JOINED (first
//       join sets call sign: trimmed ASCII [A-Za-z0-9 _.-]{1,16}, else default)
//   C_MOVE {dx,dy}        unit direction (zero stops); moving cancels a line;
//                         rejected during a fight
//   C_CAST {x,y}          -> S_CAST_OK {x,y,kind:'fish'|'titan',zone,...}
//   C_REEL_IN {}          cancels a waiting/biting line -> S_REEL_IN {}
//   C_HOOK {}             waiting line -> S_SPOOKED {reason:'early'};
//                         bite window -> S_FIGHT_START (past window -> S_MISSED)
//   C_FIGHT_END {toggles} sorted strictly ascending 0-based fight ticks ->
//                         fish: S_CAUGHT | S_ESCAPED{kind:'fish'};
//                         titan: S_TAG_READY | S_ESCAPED{kind:'titan'}
//   C_TAG {period?}       tag a ready Titan -> S_TAG_RESULT (idempotent/tide)
//   C_SELL {}             docked only, sells whole hold -> S_SELL
//   C_BUY_LAUNCH {level}  docked, next tier only -> S_BOUGHT {kind:'launch'}
//   C_OPEN_CRATE {tier}   docked, not closing window -> S_CRATE_REVEAL
//   C_PICK_CRATE {index}  0..2 from pendingPick -> S_CRATE_KEPT
//   C_USE {}              Dredge (core USE): reply after 2 ticks, 20-tick
//                         cooldown -> S_USE_RESULT
//   C_CHAT {text}         trimmed, <=120 UTF-8 bytes, no control chars,
//                         2 s cooldown -> S_CHAT
//   C_TIDE_GLANCE {}      -> S_TIDE_GLANCE (this watch's own slip only)
//   C_TIDE_SIGN {atoll,stake} whole chits 1..25, atoll must be a candidate;
//                         replaces an open slip (old escrow refunded) ->
//                         S_TIDE_SIGNED; locked at tickInPeriod 1000
//   C_TIDE_TEAR {}        refunds and clears the open slip -> S_TIDE_TORN
//   C_TIDE_SETTLE {period} settles the slip of the tide that just ended
//                         (period = slip's tide; the new period k is also
//                         accepted while its predecessor's slip is held) ->
//                         S_TIDE_RESULT, cached per period
//
// EVENTS (adapter.subscribe)
//   S_JOINED {callSign,tick}                  S_PHASE {period,phase,tickInPeriod}
//   S_TURN {period,atollIndex,titanId,hotspotX,hotspotY}
//   S_CAST_OK {x,y,kind,zone}                 S_REEL_IN {}
//   S_NIBBLE {}                               S_BITE {windowMs,deadlineTick,isTitan,titanId?}
//   S_MISSED {isTitan}                        S_SPOOKED {isTitan,reason:'early'|'titan_missed'|'hush'?}
//   S_FIGHT_START {seed,params,isTitan,titanId?,phases?,pauseOnPhaseChange?}
//   S_TAG_READY {}                            S_CAUGHT {speciesId,weightHundredths,...,flags}
//   S_ESCAPED {kind,reason}                   S_TAG_RESULT {period,titanId,band,...,cashCents}
//   S_USE_RESULT {outcomeIndex,name,reward}   S_SELL {count,totalCents,cashCents}
//   S_BOUGHT {kind:'launch',level,name,priceCents,cashCents,holdCap,launchLevel}
//   S_CRATE_REVEAL {tier,priceCents,cards}    S_CRATE_KEPT {stat,boost,eff,...}
//   S_TIDE_GLANCE {period,totalSlips,split,asOfTick}
//   S_TIDE_SIGNED {period,atoll,stake,percent,multiplier,returnsTenths,balanceTenths}
//   S_TIDE_TORN {period,refundTenths,balanceTenths}
//   S_TIDE_LOCKED {period,hadSlip,atoll?,stake?}
//   S_TIDE_RESULT {period,hadSlip,outcome,pickAtoll,newAtoll,stake,stakeTenths,returnTenths,
//                  balanceTenths,courtesy,courtesyTenths,creditTenths}
//   S_FEED {id,voice,kind,text,tick}          S_CHAT {from:'own',voice,text,tick}
//   S_REJECT {op,reason,message?}
//
// S_REJECT reasons: BAD_STATE, OUT_OF_RANGE, NOT_WATER, ZONE_LOCKED,
// COOLER_FULL, NOT_AT_TOWN, EMPTY, NO_MONEY, ALREADY_OWNED, NEED_BOAT,
// SOLD_OUT, PENDING_BOX, LOCKED, BAD_INPUT, RATE, NO_SLIP, NOT_READY.
//
// Events emitted between ticks (send) or during a tick (advance) are queued
// and delivered synchronously, in order, before send()/advance() returns.
// At wake close (tickInPeriod 1140) a Titan line that is not hooked yet is
// cancelled calmly with S_REEL_IN {reason:'hush'} (no spook, no lockout).
// view.bots is the live bot fleet array for the renderer; every other view
// field is a fresh snapshot. A dev:true option adds test-only helpers
// (devGrantCash, devSetPosition, devState); main.js never passes it.

import { isFiniteNumber, clamp } from './util.js';
import { hotspotAtoll } from '../engine/hotspot.js';
import { phaseLabel } from './clock.js';
import { buildContext } from './config.js';
import { createInitialState, nearestAtoll } from './state.js';
import { buildView, buildRenderState } from './view.js';
import { createFeed } from './feed.js';
import { tideSign, tideTear, tideGlance, tideSettle, tideOnLock, tideOnTurn } from './tidebook.js';
import { castLine, reelIn, hookLine, tickCast, cancelTitanAtHush, titanForPeriod } from './fishing.js';
import { fightEnd, tagTitan } from './landing.js';
import { sellHold, buyLaunch, openCrate, pickCrate, requestUse, resolveUse } from './economy.js';

const CALLSIGN_RE = /^[A-Za-z0-9 _.-]+$/;
const f32 = Math.fround;

function cleanCallSign(raw, ctx) {
  if (typeof raw !== 'string') return null;
  const t = raw.trim();
  if (!t || t.length > ctx.callsign.maxChars || !CALLSIGN_RE.test(t)) return null;
  return t;
}

export function createLocalAdapter(options = {}) {
  const { data, dev = false } = options;
  const ctx = buildContext(data);
  const seed = options.seed === undefined || options.seed === null ? (ctx.gameplay.demoSeed ?? 1) : options.seed;
  const startName = cleanCallSign(options.callSign, ctx) || ctx.callsign.default;
  const state = createInitialState(ctx, { seed, callSign: startName });
  const feed = createFeed(ctx);
  let subscribers = [];
  let queue = [];
  let flushing = false;
  let accMs = 0;

  const emit = (evt) => { queue.push(evt); };
  const reject = (op, reason, message) => { queue.push({ type: 'S_REJECT', op, reason, ...(message ? { message } : {}) }); };
  const feedEmit = (id, vars, fallback) => {
    const l = feed.line(id, vars, fallback);
    emit({ type: 'S_FEED', id: l.id, voice: l.voice, kind: l.kind, text: l.text, tick: state.tick });
  };

  function flush() {
    if (flushing) return;
    flushing = true;
    try {
      while (queue.length) {
        const batch = queue;
        queue = [];
        for (const evt of batch) {
          for (const fn of subscribers.slice()) fn(evt);
        }
      }
    } finally {
      flushing = false;
    }
  }

  function emitTurnFeed() {
    const hs = state.hotspots[state.period];
    const titan = titanForPeriod(ctx, state.period);
    feedEmit('TIDE_TURN', { atoll: ctx.atollNames[hs.atollIndex], titan: titan.name });
  }

  function emitRotation() {
    const id = feed.rotationId(state.period);
    if (!id) return;
    const hs = state.hotspots[state.period];
    const titan = titanForPeriod(ctx, state.period);
    feedEmit(id, { atoll: ctx.atollNames[hs.atollIndex], titan: titan.name });
  }

  function join(msg) {
    if (!state.joined) {
      const clean = cleanCallSign(msg.callSign !== undefined ? msg.callSign : msg.name, ctx);
      if (clean) {
        state.player.callSign = clean;
        state.callSign = clean;
      }
      state.joined = true;
    }
    emit({
      type: 'S_JOINED', callSign: state.player.callSign, tick: state.tick,
      period: state.period, periodTick: state.tick % ctx.periodTicks,
    });
    if (!state.feedStarted) {
      state.feedStarted = true;
      emitTurnFeed();
    }
  }

  function move(msg) {
    const p = state.player;
    if (state.fight) return reject('C_MOVE', 'BAD_STATE', 'Hold the line.');
    if (!isFiniteNumber(msg.dx) || !isFiniteNumber(msg.dy)) return reject('C_MOVE', 'BAD_INPUT', 'Bad direction.');
    const dx = f32(msg.dx), dy = f32(msg.dy), len = f32(Math.sqrt(f32(f32(dx * dx) + f32(dy * dy))));
    if (len > 1e-6 && Number.isFinite(len)) {
      p.dirX = f32(dx / len); p.dirY = f32(dy / len);
    } else {
      p.dirX = 0;
      p.dirY = 0;
    }
    if (state.cast && (p.dirX !== 0 || p.dirY !== 0)) {
      state.cast = null;
      emit({ type: 'S_REEL_IN' });
    }
  }

  function chat(msg) {
    const p = state.player;
    const text = typeof msg.text === 'string' ? msg.text.trim() : '';
    const bytes = new TextEncoder().encode(text).length;
    if (!text || bytes > ctx.chat.maxBytes || /\p{Cc}/u.test(text)) {
      return reject('C_CHAT', 'BAD_INPUT', 'Say something short and plain.');
    }
    if (state.tick < state.chatReadyTick) return reject('C_CHAT', 'RATE', 'Radio is cooling down.');
    state.chatReadyTick = state.tick + ctx.chat.cooldownTicks;
    const evt = { type: 'S_CHAT', from: 'own', voice: p.callSign, text, tick: state.tick };
    state.lastChat = evt;
    emit(evt);
  }

  function send(msg) {
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
    const type = msg.type;
    switch (type) {
      case 'C_HELLO':
      case 'C_SYNC':
      case 'C_RESUME': join(msg); break;
      case 'C_MOVE': move(msg); break;
      case 'C_CAST': castLine(state, ctx, msg, emit, reject); break;
      case 'C_REEL_IN': reelIn(state, ctx, msg, emit, reject); break;
      case 'C_HOOK': hookLine(state, ctx, msg, emit, reject); break;
      case 'C_FIGHT_END': fightEnd(state, ctx, msg, emit, reject, feedEmit); break;
      case 'C_TAG': tagTitan(state, ctx, msg, emit, reject, feedEmit); break;
      case 'C_SELL': sellHold(state, ctx, msg, emit, reject); break;
      case 'C_BUY_LAUNCH': buyLaunch(state, ctx, msg, emit, reject); break;
      case 'C_OPEN_CRATE': openCrate(state, ctx, msg, emit, reject); break;
      case 'C_PICK_CRATE': pickCrate(state, ctx, msg, emit, reject); break;
      case 'C_USE': requestUse(state, ctx, msg, emit, reject); break;
      case 'C_CHAT': chat(msg); break;
      case 'C_TIDE_GLANCE': tideGlance(state, ctx, msg, emit); break;
      case 'C_TIDE_SIGN': tideSign(state, ctx, msg, emit, reject); break;
      case 'C_TIDE_TEAR': tideTear(state, ctx, msg, emit, reject); break;
      case 'C_TIDE_SETTLE': tideSettle(state, ctx, msg, emit, reject); break;
      case 'C_STANDINGS': {
        const v = buildView(state, ctx), p = v.player;
        emit({ type: 'S_STANDINGS', entries: [{ callSign: p.callSign, rankIndex: p.rankIndex, stamps: p.stampsTotal, points: p.points, bestTitanWh: Math.max(0, ...p.log.titanBestWeightHundredths) }], yourRank: 1, totalWardens: 1 });
        break;
      }
      default: reject(type, 'BAD_INPUT', 'Unknown command.');
    }
    flush();
  }

  function runTick() {
    state.tick += 1;
    const tick = state.tick;
    const periodTick = tick % ctx.periodTicks;
    const p = state.player;

    // 1. Tide boundaries, phases, feed.
    if (periodTick === 0) {
      state.path.advance();
      state.period = tick / ctx.periodTicks;
      if (ctx.titans.length) p.log.titanSighted[state.period % ctx.titans.length] = true;
      const hs = { x: state.path.x, y: state.path.y, atollIndex: hotspotAtoll(state.path.x, state.path.y, ctx.geo) };
      state.hotspots[state.period] = hs;
      const turn = tideOnTurn(state);
      const titan = titanForPeriod(ctx, state.period);
      const atollName = ctx.atollNames[hs.atollIndex];
      emit({
      type: 'S_TURN', period: state.period, atollIndex: hs.atollIndex, atollName,
      titanId: titan.id, titanName: titan.name, hotspotX: hs.x, hotspotY: hs.y,
    });
      emit({ type: 'S_PHASE', period: state.period, phase: 'surfacing', tickInPeriod: 0, label: phaseLabel('surfacing') });
      feedEmit('TIDE_TURN', { atoll: atollName, titan: titan.name });
      if (turn.hadSlip) feedEmit('TIDEBOOK_SETTLED', {});
    } else if (periodTick === ctx.surfacingEnd) {
      emit({ type: 'S_PHASE', period: state.period, phase: 'open', tickInPeriod: periodTick, label: phaseLabel('open') });
      const hs = state.hotspots[state.period];
      feedEmit('WAKE_CAST', { atoll: ctx.atollNames[hs.atollIndex], titan: titanForPeriod(ctx, state.period).name });
      emitRotation();
    } else if (periodTick === ctx.openEnd) {
      emit({ type: 'S_PHASE', period: state.period, phase: 'lastcall', tickInPeriod: periodTick, label: phaseLabel('lastcall') });
      feedEmit('LAST_CALL', {});
      feedEmit('TIDEBOOK_LAST', {});
    } else if (periodTick === ctx.lockTick) {
      emit({ type: 'S_PHASE', period: state.period, phase: 'hush', tickInPeriod: periodTick, label: phaseLabel('hush') });
      tideOnLock(state, ctx, emit);
      const n = Math.ceil((ctx.periodTicks - periodTick) / ctx.tickHz);
      feedEmit('HUSH', { n });
      feedEmit('TIDEBOOK_CLOSED', { n });
    } else if (periodTick === ctx.standByTick) {
      feedEmit('STAND_BY', { n: 3 });
    }
    if (periodTick >= ctx.wakeCloseTick) cancelTitanAtHush(state, emit);

    // 2. Player movement (fixed core speed, f32 like core::step_terrain).
    if (p.dirX !== 0 || p.dirY !== 0) {
      p.x = clamp(f32(p.x + f32(p.dirX * ctx.stepPerTick)), 0, ctx.size);
      p.y = clamp(f32(p.y + f32(p.dirY * ctx.stepPerTick)), 0, ctx.size);
      const near = nearestAtoll(ctx, p.x, p.y);
      if (near.dist <= ctx.dockRadius && !p.stationsVisited[near.index]) {
        p.stationsVisited[near.index] = true; p.stationsVisitedTide[near.index] = state.period;
        p.cashCents += ctx.atollDiscoveryCents;
        emit({ type: 'S_STATION_DISCOVERED', atoll: near.index, period: state.period, bonusCents: ctx.atollDiscoveryCents, cashCents: p.cashCents });
      }
    }

    // 3. Line timers (nibbles, bites, missed windows).
    tickCast(state, ctx, emit);

    // 4. Pending Dredge (core USE) reply.
    resolveUse(state, ctx, emit);

    // 5. Background fleet.
    state.bots.update(tick, state.period, state.hotspots[state.period]);
  }

  function advance(ms) {
    if (!isFiniteNumber(ms) || ms <= 0) return;
    accMs += ms;
    while (accMs >= ctx.tickMs) {
      accMs -= ctx.tickMs;
      runTick();
      flush();
    }
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    subscribers.push(fn);
    return () => {
      const i = subscribers.indexOf(fn);
      if (i >= 0) subscribers.splice(i, 1);
    };
  }

  const adapter = {
    send,
    subscribe,
    advance,
    getView: () => buildView(state, ctx),
    getRenderState: () => buildRenderState(state, ctx),
    // Read-only introspection for UI/tests (do not mutate).
    context: ctx,
    seed,
  };

  if (dev) {
    // Test-only helpers; never enabled by main.js.
    adapter.devGrantCash = (cents) => {
      state.player.cashCents += Math.trunc(Number(cents) || 0);
      return state.player.cashCents;
    };
    adapter.devSetPosition = (x, y) => {
      state.player.x = clamp(Number(x) || 0, 0, ctx.size);
      state.player.y = clamp(Number(y) || 0, 0, ctx.size);
    };
    adapter.devState = () => state;
  }
  return adapter;
}
