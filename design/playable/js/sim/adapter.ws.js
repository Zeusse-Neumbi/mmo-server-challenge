// WebSocket adapter implementing the LocalAdapter contract over core v1 + C_TITANS/S_TITANS.
import { buildContext } from './config.js'; import { createInitialState, nearestAtoll } from './state.js'; import { buildView, buildRenderState } from './view.js'; import { createFeed } from './feed.js';
import { phaseAtTickInPeriod, phaseLabel, periodOf } from './clock.js'; import { hotspotAtoll } from '../engine/hotspot.js'; import { CORE_USE } from './economy.js'; import { encodeHello, encodeMove, encodeUse, encodeLayer, encodeTitansCmd, createFrameDecoder, decodeServerFrame, SyncReassembler, decodeSnapshot, REJECT_NAMES, CMD_NAMES } from './wire.js';
const CALLSIGN_RE = /^[A-Za-z0-9 _.-]+$/;
const TITANS_CMDS = new Set(['C_CAST', 'C_REEL_IN', 'C_HOOK', 'C_FIGHT_END', 'C_TAG', 'C_SELL', 'C_BUY_LAUNCH', 'C_OPEN_CRATE', 'C_PICK_CRATE', 'C_CHAT', 'C_TIDE_GLANCE', 'C_TIDE_SIGN', 'C_TIDE_TEAR', 'C_TIDE_SETTLE']);
const CORE_OPS = { 1: 'C_HELLO', 2: 'C_MOVE', 3: 'C_USE', 4: 'C_LAYER' }, CORE_REJECTS = { 15: 'RATE', 16: 'BAD_STATE', 17: 'LOCKED' };
export function createWsAdapter(options = {}) {
  const { data, url, WebSocketImpl = globalThis.WebSocket } = options, ctx = buildContext(data);
  const cleanCallSign = (raw) => { if (typeof raw !== 'string') return null; const t = raw.trim(); return t && t.length <= ctx.callsign.maxChars && CALLSIGN_RE.test(t) ? t : null; }; let callSign = cleanCallSign(options.callSign) || ctx.callsign.default;
  const state = createInitialState(ctx, { seed: 0, callSign }), fleetMap = new Map(), names = new Map(), subs = new Set(), queue = [];
  const fleet = { list: [], countWithin(x, y, r) { const r2 = r * r; let n = 0; for (const b of this.list) { const dx = b.x - x, dy = b.y - y; if (dx * dx + dy * dy <= r2) n += 1; } return n; } };
  state.bots = fleet; state.seed = 0; const feed = createFeed(ctx);
  const emit = (ev) => { for (const fn of subs) { try { fn(ev); } catch (e) { console.error(e); } } }; const feedEmit = (id, vars) => { const l = feed.line(id, vars); emit({ type: 'S_FEED', id: l.id, voice: l.voice, kind: l.kind, text: l.text, tick: state.tick }); };
  const atollName = (i) => (i == null ? null : ctx.atollNames[i] ?? null), titanFor = (period) => ctx.titans[((period % ctx.titans.length) + ctx.titans.length) % ctx.titans.length] || { id: 0, name: 'Titan' };
  const titanById = (id) => ctx.titans.find((t) => t.id === id) || ctx.titans[0] || { id: 0, name: 'Titan' }; const enrichCards = (cards) => cards.map((c) => ({ ...c, statKey: ctx.stats[c.stat]?.key ?? String(c.stat), statName: ctx.stats[c.stat]?.name ?? String(c.stat), rarityName: ctx.rarities[c.rarity]?.name ?? String(c.rarity) }));
  const resultUi = (r) => { const pickAtoll = r.pickAtoll ?? null, newAtoll = r.newAtoll ?? null; return { type: 'S_TIDE_RESULT', period: r.period, hadSlip: !!r.hadSlip, outcome: ['none', 'win', 'lose', 'void'][r.outcome] ?? 'none', pickAtoll, pickAtollName: r.pickAtollName || atollName(pickAtoll), newAtoll, newAtollName: r.newAtollName || atollName(newAtoll), atollName: atollName(newAtoll), stake: r.stake, stakeTenths: r.stakeTenths, returnTenths: r.returnTenths, balanceTenths: r.balanceTenths, courtesy: !!r.courtesy, courtesyTenths: r.courtesyTenths, creditTenths: r.creditTenths }; };
  let ws = null, closed = false, noticeSent = false, moveSeq = 0, useSeq = 0, layerSeq = 0, selfId = null, welcomed = false, helloQueued = false, joinedEmitted = false, feedStarted = false, acceptedUseTick = 0, fedPeriod = -1, lastTurnPeriod = -1, serverFleetSize = 0, serverWakeCrowd = 0, prevPhase = phaseAtTickInPeriod(state.tick % ctx.periodTicks), sync = new SyncReassembler();
  const decoder = createFrameDecoder();
  const sendBytes = (bytes) => { if (!bytes || closed || !ws) return; const rs = ws.readyState; if (rs === 1) { try { ws.send(bytes); } catch {} } else if (rs === 0 && queue.length < 64) queue.push(bytes); };
  const rejectLocal = (op, reason, message) => emit({ type: 'S_REJECT', op, reason, ...(message ? { message } : {}) }); const notice = () => { if (closed || noticeSent) return; noticeSent = true; emit({ type: 'S_REJECT', op: 'WS', reason: 'BAD_STATE', message: 'Connection to tide server lost.' }); };
  if (typeof WebSocketImpl === 'function' && url) {
    try {
      ws = new WebSocketImpl(url); ws.binaryType = 'arraybuffer'; ws.onopen = () => { for (const f of queue.splice(0)) { try { ws.send(f); } catch {} } };
      ws.onmessage = (ev) => { const d = ev && ev.data; let bytes; if (d instanceof ArrayBuffer) bytes = new Uint8Array(d); else if (ArrayBuffer.isView(d)) bytes = new Uint8Array(d.buffer, d.byteOffset, d.byteLength); else return;
        let frames; try { frames = decoder.push(bytes); } catch { decoder.reset(); return; } for (const f of frames) { try { handle(decodeServerFrame(f.op, f.payload)); } catch (e) { console.error(e); } } };
      ws.onclose = notice; ws.onerror = notice;
    } catch { ws = null; queueMicrotask(notice); }
  }
  function applySnapshot(s) {
    state.tick = s.tick; state.period = s.period; state.joined = true; state.callSign = s.callSign || state.callSign; serverFleetSize = s.fleetSize; serverWakeCrowd = s.wakeCrowd;
    const p = state.player; p.callSign = state.callSign; p.x = s.x; p.y = s.y; p.dirX = s.dirX; p.dirY = s.dirY; p.launchLevel = s.launchLevel; p.cashCents = s.cashCents; p.tideMarks = s.tideMarks; p.stats = s.stats.slice(); p.eff = s.eff.slice(); p.hold = s.hold.map((f) => ({ ...f }));
    p.stationsVisited = s.stations.map((st) => st.visited); p.stationsVisitedTide = s.stations.map((st) => (st.visitedTide == null ? -1 : st.visitedTide));
    p.log = { seen: s.seen.slice(), personalBest: s.personalBest.slice(), speciesCounts: s.speciesCounts.slice(), titanLandings: s.titans.map((t) => t.landings), titanBestWeightHundredths: s.titans.map((t) => t.bestWeightHundredths), titanStamps: s.titans.map((t) => t.stamps.slice()), titanSighted: s.titans.map((t) => t.sighted), seaZoneRewardsPaid: s.zones.slice() };
    p.taggedPeriods = []; if (s.taggedPeriod != null) p.taggedPeriods.push(s.taggedPeriod); if (s.taggedThisPeriod && !p.taggedPeriods.includes(s.period)) p.taggedPeriods.push(s.period); state.lastTaggedPeriod = s.taggedPeriod;
    const hs = { x: s.hotspotX, y: s.hotspotY, atollIndex: s.hotspotAtoll ?? hotspotAtoll(s.hotspotX, s.hotspotY, ctx.geo) }; state.hotspots[s.period] = hs;
    const tb = state.tidebook, sl = s.tidebook.slip, ps = s.tidebook.pendingSettlement; tb.balanceTenths = s.tidebook.balanceTenths; tb.slip = sl ? { ...sl, atollName: sl.atollName || atollName(sl.atoll), locked: !!sl.locked } : null; tb.unsettled = new Map();
    if (ps) tb.unsettled.set(ps.period, { ...ps, atollName: ps.atollName || atollName(ps.atoll), locked: !!ps.locked }); tb.lastResult = s.tidebook.lastResult ? resultUi(s.tidebook.lastResult) : null;
    tb.session = { ...s.tidebook.session, bestCall: s.tidebook.session.bestCall ? { ...s.tidebook.session.bestCall } : null, landingBook: s.tidebook.session.landingBook.slice() }; state.candidatesCache = new Map([[s.period, s.tidebook.candidates.map((c) => ({ ...c, atollName: atollName(c.atoll) }))]]);
    state.crates = { bought: ctx.crates.map((_, i) => s.crates[i]?.bought ?? 0), sinceEpic: ctx.crates.map((_, i) => s.crates[i]?.sinceEpic ?? 0), sinceLegendary: ctx.crates.map((_, i) => s.crates[i]?.sinceLegendary ?? 0), pendingPick: s.pendingPick ? { tier: s.pendingPick.tier, priceCents: s.pendingPick.priceCents, cards: enrichCards(s.pendingPick.cards) } : null };
    state.cast = s.cast ? { x: s.cast.x, y: s.cast.y, kind: s.cast.kind === 1 ? 'titan' : 'fish', zone: s.cast.zone, phase: s.cast.castPhase === 1 ? 'biting' : 'waiting', speciesId: s.cast.speciesId, titanId: s.cast.titanId, castTick: s.cast.castTick, biteTick: s.cast.biteTick, windowMs: s.cast.windowMs, hookUntilTick: s.cast.deadlineTick || null, wake: { crowd: s.cast.wakeCrowd, badge: s.cast.wakeBadge || null }, atollIndex: hs.atollIndex, atollName: atollName(hs.atollIndex) } : null;
    state.fight = s.fight ? { isTitan: s.fight.isTitan, titanId: s.fight.titanId, speciesId: s.fight.speciesId, ready: s.fight.ready, period: s.fight.period, phases: s.fight.phases, pauseOnPhaseChange: s.fight.pauseOnPhaseChange, wake: { crowd: s.fight.wakeCrowd, badge: s.fight.wakeBadge || null, bountyMult: s.fight.wakeBountyMult, promoteBand: s.fight.wakePromoteBand }, atollIndex: s.fight.atollIndex, atollName: atollName(s.fight.atollIndex) } : null;
    state.dredge = { readyTick: s.dredgeReadyTick, pending: s.hasPendingUse ? { replyTick: s.useReplyTick } : null }; state.chatReadyTick = s.chatReadyTick;
    state.lastChat = s.lastChat ? { type: 'S_CHAT', from: s.lastChat.fromId === 0 ? 'own' : s.lastChat.fromId, voice: s.lastChat.voice, text: s.lastChat.text, tick: s.lastChat.tick } : null; prevPhase = phaseAtTickInPeriod(s.periodTick);
  }
  function doTurn(period, hs, force) {
    if (!state.joined) return; const titan = titanFor(period), atollIndex = hs ? hs.atollIndex : 0, an = atollName(atollIndex);
    if (force || lastTurnPeriod !== period) { lastTurnPeriod = period; const log = state.player.log; if (log) log.titanSighted[((period % ctx.titans.length) + ctx.titans.length) % ctx.titans.length] = true; emit({ type: 'S_TURN', period, atollIndex, atollName: an, titanId: titan.id, titanName: titan.name, hotspotX: hs ? hs.x : 0, hotspotY: hs ? hs.y : 0 }); }
    if (fedPeriod !== period) { fedPeriod = period; feedStarted = true; prevPhase = 'surfacing'; emit({ type: 'S_PHASE', period, phase: 'surfacing', tickInPeriod: 0, label: phaseLabel('surfacing') }); feedEmit('TIDE_TURN', { atoll: an, titan: titan.name }); }
  }
  function rollPeriod(period, hs, force = false) {
    state.period = period;
    if (!state.hotspots[period]) {
      const prev = state.hotspots[period - 1] || state.hotspots[state.hotspots.length - 1] || hs || { x: 0, y: 0, atollIndex: 0 };
      state.hotspots[period] = { ...prev };
    }
    const tb = state.tidebook, oldSlip = tb.slip && tb.slip.period === period - 1 ? tb.slip : null;
    if (oldSlip) tb.unsettled.set(oldSlip.period, { ...oldSlip, locked: true });
    tb.slip = null; doTurn(period, state.hotspots[period], force);
    if (oldSlip && state.joined) feedEmit('TIDEBOOK_SETTLED', {});
  }
  function onPhase(period, phase, tickInPeriod) {
    if (!state.joined || phase === prevPhase) return; prevPhase = phase; emit({ type: 'S_PHASE', period, phase, tickInPeriod, label: phaseLabel(phase) }); const hs = state.hotspots[period], an = atollName(hs ? hs.atollIndex : 0), tn = titanFor(period).name;
    if (phase === 'open') { feedEmit('WAKE_CAST', { atoll: an, titan: tn }); const rid = feed.rotationId(period); if (rid) feedEmit(rid, { atoll: an, titan: tn }); } else if (phase === 'lastcall') { feedEmit('LAST_CALL', {}); feedEmit('TIDEBOOK_LAST', {}); } else if (phase === 'hush') { const n = Math.ceil((ctx.periodTicks - tickInPeriod) / ctx.tickHz); feedEmit('HUSH', { n }); feedEmit('TIDEBOOK_CLOSED', { n }); }
  }
  function onTitans(ev) {
    const p = state.player, tb = state.tidebook;
    switch (ev.type) {
      case 'S_SYNC_CHUNK': { let bytes; try { bytes = sync.push(ev.syncId, ev.chunkIdx, ev.chunkCount, ev.data); } catch { sync = new SyncReassembler(); return; } if (!bytes) return; const snap = decodeSnapshot(bytes); if (!snap) return; applySnapshot(snap);
        if (welcomed && !joinedEmitted) { joinedEmitted = true; fedPeriod = snap.period; prevPhase = phaseAtTickInPeriod(snap.periodTick); emit({ type: 'S_JOINED', callSign: snap.callSign || callSign, tick: snap.tick, period: snap.period, periodTick: snap.periodTick });
          if (!feedStarted) { feedStarted = true; const hsnap = state.hotspots[snap.period]; feedEmit('TIDE_TURN', { atoll: atollName(hsnap ? hsnap.atollIndex : snap.hotspotAtoll), titan: titanById(snap.titanId).name }); } } break; }
      case 'S_CAST_OK': { const isTitan = ev.kind === 1, kind = isTitan ? 'titan' : 'fish', hs = state.hotspots[state.period]; state.fight = null; if (ev.wakeCrowd > 0) serverWakeCrowd = ev.wakeCrowd;
        state.cast = { x: ev.x, y: ev.y, kind, zone: ev.zone, phase: 'waiting', speciesId: null, titanId: isTitan ? ev.titanId : null, castTick: state.tick, biteTick: ev.biteTick, windowMs: 0, hookUntilTick: null, wake: { crowd: ev.wakeCrowd, badge: ev.wakeBadge || null }, atollIndex: hs ? hs.atollIndex : null, atollName: hs ? atollName(hs.atollIndex) : null };
        emit({ type: 'S_CAST_OK', x: ev.x, y: ev.y, kind, zone: ev.zone, biteTick: ev.biteTick, ...(isTitan ? { titanId: ev.titanId, wakeCrowd: ev.wakeCrowd, wakeBadge: ev.wakeBadge || null } : {}) }); break; }
      case 'S_REEL_IN': { state.cast = null; const hush = ev.reason === 1, isTitan = ev.titanId !== 0xff; emit({ type: 'S_REEL_IN', ...(hush ? { reason: 'hush', isTitan, ...(isTitan ? { titanId: ev.titanId } : {}) } : {}) }); break; }
      case 'S_NIBBLE': emit({ type: 'S_NIBBLE' }); break;
      case 'S_BITE': if (state.cast) { state.cast.phase = 'biting'; state.cast.windowMs = ev.windowMs; state.cast.hookUntilTick = ev.deadlineTick; } emit({ type: 'S_BITE', windowMs: ev.windowMs, deadlineTick: ev.deadlineTick, isTitan: ev.isTitan !== 0, ...(ev.isTitan ? { titanId: ev.titanId } : {}) }); break;
      case 'S_MISSED': state.cast = null; emit({ type: 'S_MISSED', isTitan: ev.isTitan !== 0, ...(ev.isTitan ? { titanId: ev.titanId } : {}) }); break;
      case 'S_SPOOKED': { state.cast = null; const reason = ['early', 'titan_missed', 'hush'][ev.reason] || 'early'; emit({ type: 'S_SPOOKED', isTitan: ev.isTitan !== 0, reason, ...(ev.isTitan ? { titanId: ev.titanId, lockoutUntilTick: ev.lockoutUntilTick } : {}) }); break; }
      case 'S_FIGHT_START': { const prevCast = state.cast; state.cast = null; const isTitan = ev.isTitan !== 0, params = { h: ev.h, fill: ev.fill, drain: ev.drain, sc: ev.sc, rs: ev.rs, style: ev.style, maxTicks: ev.maxTicks };
        const wake = isTitan && prevCast?.wake ? { crowd: prevCast.wake.crowd, badge: prevCast.wake.badge, bountyMult: prevCast.wake.bountyMult ?? null, promoteBand: prevCast.wake.promoteBand ?? 0 } : null, atollIndex = isTitan ? (prevCast?.atollIndex ?? null) : null, atoll = atollName(atollIndex);
        state.fight = { isTitan, titanId: isTitan ? ev.titanId : null, speciesId: isTitan ? null : ev.speciesId, ready: false, period: state.period, phases: isTitan ? ev.phases : null, pauseOnPhaseChange: !!ev.pauseOnPhaseChange, wake, atollIndex, atollName: atoll };
        emit({ type: 'S_FIGHT_START', seed: ev.seed, params, isTitan, ...(isTitan ? { titanId: ev.titanId, phases: ev.phases.map((x) => ({ ...x })), pauseOnPhaseChange: !!ev.pauseOnPhaseChange } : { speciesId: ev.speciesId }) }); break; }
      case 'S_TAG_READY': if (state.fight) state.fight.ready = true; emit({ type: 'S_TAG_READY', titanId: ev.titanId, period: ev.period, ticks: ev.ticks, phasesReached: ev.phasesReached }); break;
      case 'S_CAUGHT': { state.fight = null; const sp = ctx.speciesById.get(ev.speciesId), flags = { first: !!(ev.flags & 1), personalBest: !!(ev.flags & 2), release: !!(ev.flags & 4), trophy: !!(ev.flags & 8), record: !!(ev.flags & 16), flagged: !!(ev.flags & 32) }; p.cashCents = ev.cashCents;
        if (p.log) { p.log.seen[ev.speciesId] = true; if (flags.personalBest) p.log.personalBest[ev.speciesId] = ev.weightHundredths; if (p.log.speciesCounts[ev.speciesId] != null) p.log.speciesCounts[ev.speciesId] += 1; if (ev.dexRewardCents > 0 && sp) p.log.seaZoneRewardsPaid[sp.zone] = true; }
        if (!flags.release) p.hold.push({ speciesId: ev.speciesId, weightHundredths: ev.weightHundredths, band: ev.band, valueCents: ev.valueCents });
        emit({ type: 'S_CAUGHT', speciesId: ev.speciesId, speciesName: sp ? sp.name : `Species ${ev.speciesId}`, weightHundredths: ev.weightHundredths, weightLb: ev.weightHundredths / 100, band: ev.band, bandName: ctx.bands[ev.band]?.name ?? String(ev.band), valueCents: ev.valueCents, bountyCents: ev.bountyCents, dexRewardCents: ev.dexRewardCents, flags, isTitan: false, holdCount: ev.holdCount, holdCap: ev.holdCap, cashCents: ev.cashCents }); break; }
      case 'S_ESCAPED': { const prevFight = state.fight; state.fight = null; state.cast = null; const titan = ev.kind === 1; emit({ type: 'S_ESCAPED', kind: titan ? 'titan' : 'fish', reason: 'escaped', ticks: ev.ticks, ...(titan ? { titanId: ev.titanId, titanName: titanById(ev.titanId).name, period: ev.period } : {}) });
        if (titan) feedEmit('TITAN_ESCAPE', { atoll: prevFight?.atollName ?? atollName(state.hotspots[state.period]?.atollIndex), titan: titanById(ev.titanId).name }); break; }
      case 'S_TAG_RESULT': { const prevFight = state.fight; state.fight = null; state.cast = null; state.lastTaggedPeriod = state.lastTaggedPeriod == null ? ev.period : Math.max(state.lastTaggedPeriod, ev.period); p.cashCents = ev.cashCents; if (!p.taggedPeriods.includes(ev.period)) p.taggedPeriods.push(ev.period); if (ev.wakeCrowd > 0) serverWakeCrowd = ev.wakeCrowd;
        if (p.log && p.log.titanLandings[ev.titanId] != null) { p.log.titanLandings[ev.titanId] = ev.landings; p.log.titanBestWeightHundredths[ev.titanId] = ev.personalBestHundredths; p.log.titanSighted[ev.titanId] = true; }
        const sti = ev.stampTierIndex === 0xff ? -1 : ev.stampTierIndex; if (sti >= 0 && p.log && p.log.titanStamps[ev.titanId]) for (let i = 0; i <= sti && i < p.log.titanStamps[ev.titanId].length; i++) p.log.titanStamps[ev.titanId][i] = true;
        const seenCount = p.log ? p.log.seen.reduce((a, v) => a + (v ? 1 : 0), 0) : 0, stampsTotal = p.log ? p.log.titanStamps.reduce((a, sl) => a + sl.reduce((b, v) => b + (v ? 1 : 0), 0), 0) : ev.stampsTotal, rank = ctx.rules.computeRank(stampsTotal, seenCount), tn = titanById(ev.titanId).name;
        emit({ type: 'S_TAG_RESULT', period: ev.period, titanId: ev.titanId, titanName: tn, band: ev.band, bandName: ctx.bands[ev.band]?.name ?? String(ev.band), rolledBand: ev.rolledBand, promoteBand: ev.promoteBand, wakeBadge: ev.wakeBadge || null, wakeCrowd: ev.wakeCrowd, wakeBountyMult: ev.wakeBountyMult, baseBountyCents: ev.baseBountyCents, bountyCents: ev.bountyCents, stampTier: sti >= 0 ? ctx.stamps[sti]?.name ?? null : null, stampTierIndex: sti, stampBonusCents: ev.stampBonusCents, landings: ev.landings, personalBestLb: ev.personalBestHundredths / 100, personalBestHundredths: ev.personalBestHundredths, weightHundredths: ev.weightHundredths, weightLb: ev.weightHundredths / 100, newStamp: !!ev.newStamp, rankIndex: ev.rankIndex, rankName: rank.rankName, points: ev.points, fullAlmanac: !!ev.fullAlmanac, stampsTotal: ev.stampsTotal, stampsMax: ev.stampsMax, cashCents: ev.cashCents });
        feedEmit('TAG_SEEN', { titan: tn, atoll: prevFight?.atollName ?? atollName(state.hotspots[ev.period]?.atollIndex) }); break; }
      case 'S_SELL': p.cashCents = ev.cashCents; p.hold = []; emit({ type: 'S_SELL', count: ev.count, totalCents: ev.totalCents, cashCents: ev.cashCents }); break;
      case 'S_BOUGHT': p.cashCents = ev.cashCents; p.launchLevel = ev.launchLevel; emit({ type: 'S_BOUGHT', kind: 'launch', level: ev.level, name: ctx.launches[ev.level]?.name ?? `Launch ${ev.level}`, priceCents: ev.priceCents, cashCents: ev.cashCents, holdCap: ev.holdCap, launchLevel: ev.launchLevel }); break;
      case 'S_CRATE_REVEAL': { const cards = enrichCards(ev.cards), cr = state.crates; cr.pendingPick = { tier: ev.tier, priceCents: ev.priceCents, cards }; p.cashCents = ev.cashCents; const idx = ctx.crates.findIndex((c) => c.tier === ev.tier), best = Math.max(...ev.cards.map((c) => c.rarity));
        if (idx >= 0) { cr.bought[idx] += 1; cr.sinceEpic[idx] = best >= 2 ? 0 : cr.sinceEpic[idx] + 1; cr.sinceLegendary[idx] = best >= 3 ? 0 : cr.sinceLegendary[idx] + 1; } emit({ type: 'S_CRATE_REVEAL', tier: ev.tier, priceCents: ev.priceCents, cards: cards.map((c) => ({ ...c })), cashCents: ev.cashCents }); break; }
      case 'S_CRATE_KEPT': state.crates.pendingPick = null; p.stats = ev.stats.slice(); p.eff = ev.eff.slice(); emit({ type: 'S_CRATE_KEPT', tier: ev.tier, index: ev.index, stat: ev.stat, statKey: ctx.stats[ev.stat]?.key ?? String(ev.stat), statName: ctx.stats[ev.stat]?.name ?? String(ev.stat), rarity: ev.rarity, rarityName: ctx.rarities[ev.rarity]?.name ?? String(ev.rarity), boost: ev.boost, eff: ev.eff.slice(), stats: ev.stats.slice() }); break;
      case 'S_TIDE_GLANCE': emit({ type: 'S_TIDE_GLANCE', period: ev.period, totalSlips: ev.totalSlips, split: ev.split.map((s) => ({ ...s, atollName: atollName(s.atoll) })), asOfTick: ev.asOfTick }); break;
      case 'S_TIDE_SIGNED': { tb.balanceTenths = ev.balanceTenths; tb.slip = { atoll: ev.atoll, atollName: atollName(ev.atoll), stake: ev.stake, stakeTenths: ev.stakeTenths, period: ev.period, percent: ev.percent, multiplierCents: ev.multiplierCents, multiplier: ev.multiplier, returnsTenths: ev.returnsTenths, locked: false };
        emit({ type: 'S_TIDE_SIGNED', period: ev.period, atoll: ev.atoll, atollName: atollName(ev.atoll), stake: ev.stake, stakeTenths: ev.stakeTenths, percent: ev.percent, multiplierCents: ev.multiplierCents, multiplier: ev.multiplier, returnsTenths: ev.returnsTenths, balanceTenths: ev.balanceTenths }); break; }
      case 'S_TIDE_TORN': tb.balanceTenths = ev.balanceTenths; tb.slip = null; emit({ type: 'S_TIDE_TORN', period: ev.period, refundTenths: ev.refundTenths, balanceTenths: ev.balanceTenths }); break;
      case 'S_TIDE_LOCKED': if (tb.slip) tb.slip.locked = true; emit({ type: 'S_TIDE_LOCKED', period: ev.period, hadSlip: !!ev.hadSlip, ...(ev.hadSlip ? { atoll: ev.atoll, atollName: atollName(ev.atoll), stake: ev.stake } : {}) }); break;
      case 'S_TIDE_RESULT': { const pickAtoll = ev.pickAtoll === 0xff ? null : ev.pickAtoll, newAtoll = ev.newAtoll === 0xff ? null : ev.newAtoll, outcome = ['none', 'win', 'lose', 'void'][ev.outcome] ?? 'none';
        const res = { type: 'S_TIDE_RESULT', period: ev.period, hadSlip: !!ev.hadSlip, outcome, pickAtoll, pickAtollName: atollName(pickAtoll), newAtoll, newAtollName: atollName(newAtoll), atollName: atollName(newAtoll), stake: ev.stake, stakeTenths: ev.stakeTenths, returnTenths: ev.returnTenths, balanceTenths: ev.balanceTenths, courtesy: !!ev.courtesy, courtesyTenths: ev.courtesyTenths, creditTenths: ev.creditTenths };
        const held = tb.unsettled.get(ev.period) || (tb.slip && tb.slip.period === ev.period ? tb.slip : null), fresh = !!ev.hadSlip && !tb.resultCache.has(ev.period); tb.balanceTenths = ev.balanceTenths; tb.lastResult = res; tb.unsettled.delete(ev.period); if (tb.slip && tb.slip.period === ev.period) tb.slip = null; tb.resultCache.set(ev.period, ev); while (tb.resultCache.size > 16) tb.resultCache.delete(tb.resultCache.keys().next().value);
        const s = tb.session; if (s && fresh) { s.settled += 1; s.stakedChits += ev.stake; if (outcome === 'win') { s.wins += 1; s.streak += 1; s.bestStreak = Math.max(s.bestStreak, s.streak); const wa = held ? held.atoll : pickAtoll; if (wa != null) s.landingBook[wa] = (s.landingBook[wa] || 0) + 1; if (held && (!s.bestCall || held.multiplier > s.bestCall.multiplier)) s.bestCall = { atoll: held.atoll, atollName: held.atollName || atollName(held.atoll), multiplier: held.multiplier }; } else if (outcome === 'lose') { s.losses += 1; s.streak = 0; } s.netTenths += ev.creditTenths - ev.stakeTenths; }
        emit({ ...res }); break; }
      case 'S_CHAT': { const c = { type: 'S_CHAT', from: ev.fromId === 0 ? 'own' : ev.fromId, voice: ev.voice, text: ev.text, tick: ev.tick }; if (ev.fromId === 0) { state.lastChat = c; state.chatReadyTick = Math.max(state.chatReadyTick, ev.tick + ctx.chat.cooldownTicks); } emit({ ...c }); break; }
      case 'S_REJECT': { const op = ev.cmdKind === 0xff ? 'CORE' : CMD_NAMES[ev.cmdKind] || 'C_TITANS'; emit({ type: 'S_REJECT', op, reason: REJECT_NAMES[ev.reason], ...(ev.message ? { message: ev.message } : {}) }); break; } default: break;
    }
  }
  function rebuildFleet() { fleet.list.length = 0; for (const b of fleetMap.values()) fleet.list.push(b); }
  function upsertFleet(id, x, y, flags) { if (id === selfId) return; let b = fleetMap.get(id); if (!b) { fleetMap.set(id, { id, x, y, dx: 0, dy: 0, launch: (flags & 3) < 3 ? flags & 3 : 0, rank: id % 8, pennant: id % 6, kind: 'roamer', name: names.get(id) || `Warden ${id}` }); return; }
    const ddx = x - b.x, ddy = y - b.y, len = Math.hypot(ddx, ddy); if (len > 1e-6) { b.dx = ddx / len; b.dy = ddy / len; } else { b.dx = 0; b.dy = 0; } b.launch = (flags & 3) < 3 ? flags & 3 : b.launch; b.x = x; b.y = y; }
  function handle(ev) {
    if (!ev) return; const p = state.player;
    switch (ev.op) {
      case 'S_WELCOME': welcomed = true; joinedEmitted = false; selfId = ev.playerId; state.tick = ev.tick; p.x = ev.x; p.y = ev.y; callSign = ev.name || callSign; state.callSign = callSign; p.callSign = callSign; sendBytes(encodeTitansCmd({ type: 'C_SYNC', callSign })); break;
      case 'S_INFO': names.set(ev.id, ev.name); { const b = fleetMap.get(ev.id); if (b) b.name = ev.name; } break;
      case 'S_STATE': for (const r of ev.records) upsertFleet(r.id, r.x, r.y, r.flags); rebuildFleet(); break;
      case 'S_LEAVE': for (const id of ev.ids) { if (fleetMap.delete(id)) names.delete(id); } rebuildFleet(); break;
      case 'S_HOTSPOT': { const period = periodOf(ev.tick), hs = { x: ev.x, y: ev.y, atollIndex: hotspotAtoll(ev.x, ev.y, ctx.geo) }; state.tick = ev.tick; state.hotspots[period] = hs; if (period > state.period) rollPeriod(period, hs, true); else { state.period = period; doTurn(period, hs, lastTurnPeriod !== period); } break; }
      case 'S_TICK_END': { state.tick = ev.tick; p.x = ev.x; p.y = ev.y; const period = periodOf(ev.tick), pt = ev.tick % ctx.periodTicks, near = nearestAtoll(ctx, ev.x, ev.y);
        if (near.dist <= ctx.dockRadius && !p.stationsVisited[near.index]) { p.stationsVisited[near.index] = true; p.stationsVisitedTide[near.index] = period; }
        if (period > state.period) rollPeriod(period, { x: ev.x, y: ev.y, atollIndex: 0 }, false);
        if (state.joined && pt === ctx.standByTick) feedEmit('STAND_BY', { n: 3 }); onPhase(period, phaseAtTickInPeriod(pt), pt); break; }
      case 'S_RESULT': { const o = CORE_USE.outcomes[ev.outcome] || { name: 'unknown', reward: 0 }; state.dredge.pending = null; state.dredge.readyTick = Math.max(state.dredge.readyTick, acceptedUseTick + CORE_USE.cooldownTicks); p.tideMarks = ev.balance; p.cashCents += o.reward; emit({ type: 'S_USE_RESULT', outcomeIndex: ev.outcome, name: o.name, reward: o.reward, tideMarks: ev.balance, balance: ev.balance, tick: state.tick }); break; }
      case 'S_REJECT': if (ev.opcode === 3) state.dredge.pending = null; emit({ type: 'S_REJECT', op: CORE_OPS[ev.opcode] || `OP_${ev.opcode}`, reason: CORE_REJECTS[ev.reason] || 'BAD_INPUT' }); break; case 'S_TITANS': onTitans(ev); break; default: break;
    }
  }
  function send(msg) {
    if (!msg || typeof msg.type !== 'string' || closed) return;
    const type = msg.type;
    switch (type) {
      case 'C_HELLO': case 'C_RESUME': case 'C_SYNC': { const cs = cleanCallSign(msg.callSign ?? msg.name); if (cs) { callSign = cs; state.callSign = cs; state.player.callSign = cs; } if (type !== 'C_SYNC' && !welcomed) { if (!helloQueued) { helloQueued = true; sendBytes(encodeHello(callSign)); } } else { joinedEmitted = false; sendBytes(encodeTitansCmd({ type: 'C_SYNC', callSign: cs || callSign })); } break; }
      case 'C_MOVE': { if (!Number.isFinite(msg.dx) || !Number.isFinite(msg.dy)) { rejectLocal('C_MOVE', 'BAD_INPUT', 'Bad direction.'); break; } moveSeq = (moveSeq + 1) >>> 0; sendBytes(encodeMove(moveSeq, msg.dx, msg.dy)); const dx = msg.dx, dy = msg.dy, len = Math.hypot(dx, dy); state.player.dirX = len > 1e-6 ? Math.fround(dx / len) : 0; state.player.dirY = len > 1e-6 ? Math.fround(dy / len) : 0; break; }
      case 'C_USE': { if (state.cast || state.fight) { rejectLocal('C_USE', 'BAD_STATE', 'Not while your line is out.'); break; } if (state.dredge.pending || state.tick < state.dredge.readyTick) { rejectLocal('C_USE', 'RATE', 'Dredge is still coming up.'); break; } state.dredge.pending = { replyTick: state.tick + CORE_USE.replyTicks }; acceptedUseTick = state.tick; useSeq = (useSeq + 1) >>> 0; sendBytes(encodeUse(useSeq)); break; }
      case 'C_CHAT': { const text = typeof msg.text === 'string' ? msg.text.trim() : '', bytes = new TextEncoder().encode(text).length; if (!text || bytes > ctx.chat.maxBytes || /\p{Cc}/u.test(text)) { rejectLocal('C_CHAT', 'BAD_INPUT', 'Say something short and plain.'); break; } if (state.tick < state.chatReadyTick) { rejectLocal('C_CHAT', 'RATE', 'Radio is cooling down.'); break; } state.chatReadyTick = state.tick + ctx.chat.cooldownTicks; sendBytes(encodeTitansCmd({ type: 'C_CHAT', text })); break; }
      case 'C_CAST': { if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y)) { rejectLocal('C_CAST', 'BAD_INPUT', 'Cast at a point on the water.'); break; } sendBytes(encodeTitansCmd(msg)); break; }
      case 'C_LAYER': layerSeq = (layerSeq + 1) >>> 0; sendBytes(encodeLayer(layerSeq, msg.layer)); break;
      default: if (TITANS_CMDS.has(type)) sendBytes(encodeTitansCmd(msg)); else rejectLocal(type, 'BAD_INPUT', 'Unknown command.'); break;
    }
  }
  function subscribe(fn) { if (typeof fn !== 'function') return () => {}; subs.add(fn); return () => subs.delete(fn); }
  function close() { closed = true; queue.length = 0; if (ws) { try { ws.close(); } catch {} } }
  const getView = () => { const v = buildView(state, ctx); v.fleetSize = Math.max(serverFleetSize, v.fleetSize); v.wakeCrowd = Math.max(serverWakeCrowd, v.wakeCrowd); return v; };
  const getRenderState = () => { const r = buildRenderState(state, ctx); r.fleetSize = Math.max(serverFleetSize, fleet.list.length + 1); r.wakeCrowd = Math.max(serverWakeCrowd, r.wakeCrowd); return r; };
  return { send, subscribe, advance() {}, getView, getRenderState, close, context: ctx, seed: 0 };
}
