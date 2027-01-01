// JS wire codec for docs/PROTOCOL.md core v1 + docs/TITANS_PROTOCOL.md 0xB0/0xB1.
export const C_HELLO = 0x01, C_MOVE = 0x02, C_USE = 0x03, C_LAYER = 0x04, C_TITANS = 0xb0, S_TITANS = 0xb1, TITANS_PROTO_VERSION = 1, SNAPSHOT_VERSION = 1;
export const S_WELCOME = 0x81, S_STATE = 0x82, S_LEAVE = 0x83, S_INFO = 0x84, S_RESULT = 0x85, S_HOTSPOT = 0x86, S_TICK_END = 0x87, S_REJECT = 0x88;
export const SYNC_CHUNK_MAX_DATA = 1200, MAX_SYNC_CHUNKS = 32, MAX_SYNC_BYTES = 32768, MAX_TOGGLES = 7200, MAX_CHAT_BYTES = 120;
export const REJECT_NAMES = Object.freeze(['BAD_STATE', 'OUT_OF_RANGE', 'NOT_WATER', 'ZONE_LOCKED', 'COOLER_FULL', 'NOT_AT_TOWN', 'EMPTY', 'NO_MONEY', 'ALREADY_OWNED', 'NEED_BOAT', 'SOLD_OUT', 'PENDING_BOX', 'LOCKED', 'BAD_INPUT', 'RATE', 'NO_SLIP', 'NOT_READY']);
export const CMD_NAMES = Object.freeze(['C_SYNC', 'C_CAST', 'C_REEL_IN', 'C_HOOK', 'C_FIGHT_END', 'C_TAG', 'C_SELL', 'C_BUY_LAUNCH', 'C_OPEN_CRATE', 'C_PICK_CRATE', 'C_CHAT', 'C_TIDE_GLANCE', 'C_TIDE_SIGN', 'C_TIDE_TEAR', 'C_TIDE_SETTLE', 'C_STANDINGS']);
const ENC = new TextEncoder(), DEC = new TextDecoder('utf-8', { fatal: true }), CC = /\p{Cc}/u, CALLSIGN = /^[A-Za-z0-9 _.-]*$/;
const BAD = new Error('malformed'), fail = () => { throw BAD; }, safe = (fn) => { try { return fn(); } catch { return null; } };
export class Writer {
  constructor() { this.a = new Uint8Array(128); this.n = 0; this.d = new DataView(this.a.buffer); } grow(k) { if (this.n + k <= this.a.length) return; const b = new Uint8Array(Math.max(this.a.length * 2, this.n + k)); b.set(this.a); this.a = b; this.d = new DataView(b.buffer); }
  u8(v) { this.grow(1); this.a[this.n++] = v & 255; return this; } u16(v) { this.grow(2); this.d.setUint16(this.n, v >>> 0, true); this.n += 2; return this; } u32(v) { this.grow(4); this.d.setUint32(this.n, v >>> 0, true); this.n += 4; return this; }
  u64(v) { this.grow(8); this.d.setBigUint64(this.n, BigInt(Math.trunc(Number(v))) & 0xffffffffffffffffn, true); this.n += 8; return this; } i64(v) { this.grow(8); this.d.setBigInt64(this.n, BigInt(Math.trunc(Number(v))), true); this.n += 8; return this; }
  f32(v) { this.grow(4); this.d.setFloat32(this.n, Number(v), true); this.n += 4; return this; } f64(v) { this.grow(8); this.d.setFloat64(this.n, Number(v), true); this.n += 8; return this; } raw(b) { this.grow(b.length); this.a.set(b, this.n); this.n += b.length; return this; }
  str(s) { const b = ENC.encode(String(s ?? '')), n = Math.min(b.length, 255); return this.u8(n).raw(b.subarray(0, n)); } out() { return this.a.slice(0, this.n); }
}
export function frame(op, payload) { return new Writer().u16(payload.length + 1).u8(op).raw(payload).out(); }
class Reader {
  constructor(b) { this.b = b; this.d = new DataView(b.buffer, b.byteOffset, b.byteLength); this.p = 0; } need(n) { if (n < 0 || this.p + n > this.b.length) fail(); }
  u8() { this.need(1); return this.b[this.p++]; } u16() { this.need(2); const v = this.d.getUint16(this.p, true); this.p += 2; return v; } u32() { this.need(4); const v = this.d.getUint32(this.p, true); this.p += 4; return v; }
  u64() { this.need(8); const v = Number(this.d.getBigUint64(this.p, true)); this.p += 8; return v; } i64() { this.need(8); const v = Number(this.d.getBigInt64(this.p, true)); this.p += 8; return v; } f32() { this.need(4); const v = this.d.getFloat32(this.p, true); this.p += 4; return v; }
  f64() { this.need(8); const v = this.d.getFloat64(this.p, true); this.p += 8; if (!Number.isFinite(v)) fail(); return v; } bytes(n) { this.need(n); const v = this.b.slice(this.p, this.p + n); this.p += n; return v; } done() { if (this.p !== this.b.length) fail(); }
  str(max = MAX_CHAT_BYTES, ctrl = true) { const n = this.u8(); this.need(n); if (n > max) fail(); let s; try { s = DEC.decode(this.b.subarray(this.p, this.p + n)); } catch { fail(); } this.p += n; if (ctrl && CC.test(s)) fail(); return s; }
}
export const encodeHello = (name) => frame(C_HELLO, new Writer().str(name).out()), encodeMove = (seq, dx, dy) => frame(C_MOVE, new Writer().u32(seq).f32(dx).f32(dy).out());
export const encodeUse = (seq) => frame(C_USE, new Writer().u32(seq).out()), encodeLayer = (seq, layer) => frame(C_LAYER, new Writer().u32(seq).u8(layer).out());
const TITANS_CMD = {
  C_SYNC: [0, (w, m) => w.str(m.callSign ?? m.name ?? '')], C_CAST: [1, (w, m) => w.f64(m.x).f64(m.y)], C_REEL_IN: [2, () => {}], C_HOOK: [3, () => {}], C_FIGHT_END: [4, (w, m) => { const t = m.toggles || []; if (t.length > MAX_TOGGLES) fail(); w.u16(t.length); for (const v of t) w.u16(v); }],
  C_TAG: [5, (w, m) => w.u32(m.period == null ? 0xffffffff : m.period)], C_SELL: [6, () => {}], C_BUY_LAUNCH: [7, (w, m) => w.u8(m.level)], C_OPEN_CRATE: [8, (w, m) => w.u8(m.tier)], C_PICK_CRATE: [9, (w, m) => w.u8(m.index)],
  C_CHAT: [10, (w, m) => w.str(m.text ?? '')], C_TIDE_GLANCE: [11, () => {}], C_TIDE_SIGN: [12, (w, m) => w.u8(m.atoll).u16(m.stake)], C_TIDE_TEAR: [13, () => {}], C_TIDE_SETTLE: [14, (w, m) => w.u32(m.period)], C_STANDINGS: [15, () => {}],
};
export const encodeTitansCmd = (msg) => { const e = msg && TITANS_CMD[msg.type]; if (!e) return null; const w = new Writer().u8(TITANS_PROTO_VERSION).u8(e[0]); e[1](w, msg); return frame(C_TITANS, w.out()); };
export function encodeClientFrame(msg) {
  if (!msg || typeof msg.type !== 'string') return null;
  if (msg.type === 'C_HELLO' || msg.type === 'C_RESUME') return encodeHello(msg.callSign ?? msg.name ?? ''); if (msg.type === 'C_MOVE') return encodeMove(msg.seq ?? 0, msg.dx, msg.dy);
  if (msg.type === 'C_USE') return encodeUse(msg.seq ?? 0); if (msg.type === 'C_LAYER') return encodeLayer(msg.seq ?? 0, msg.layer); return encodeTitansCmd(msg);
}
export function createFrameDecoder(onFrame) {
  let buf = new Uint8Array(0);
  function push(chunk) {
    const c = chunk instanceof Uint8Array ? chunk : ArrayBuffer.isView(chunk) ? new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength) : new Uint8Array(chunk);
    const next = new Uint8Array(buf.length + c.length); next.set(buf); next.set(c, buf.length); buf = next; const out = []; let p = 0;
    while (buf.length - p >= 2) { const len = buf[p] | (buf[p + 1] << 8); if (len === 0) { buf = new Uint8Array(0); throw new Error('zero-length frame'); } if (buf.length - p - 2 < len) break;
      const item = { op: buf[p + 2], payload: buf.slice(p + 3, p + 2 + len) }; out.push(item); if (onFrame) onFrame(item.op, item.payload); p += 2 + len; }
    buf = buf.slice(p); return out;
  }
  return { push, reset() { buf = new Uint8Array(0); } };
}
export function splitFrames(bytes) { return createFrameDecoder().push(bytes); }
export class SyncReassembler {
  constructor() { this.reset(); }
  reset() { this.syncId = null; this.chunkCount = 0; this.chunks = []; this.received = 0; this.bytes = 0; } fail() { this.reset(); throw new Error('bad sync chunk'); }
  push(syncId, chunkIdx, chunkCount, data) {
    const d = data instanceof Uint8Array ? data : new Uint8Array(data || 0);
    if (chunkCount === 0 || chunkCount > MAX_SYNC_CHUNKS || chunkIdx >= chunkCount || d.length > SYNC_CHUNK_MAX_DATA) this.fail();
    if (this.syncId === null) { this.syncId = syncId; this.chunkCount = chunkCount; this.chunks = new Array(chunkCount).fill(null); } else if (this.syncId !== syncId || this.chunkCount !== chunkCount) this.fail();
    if (this.chunks[chunkIdx] !== null || this.bytes + d.length > MAX_SYNC_BYTES) this.fail(); this.chunks[chunkIdx] = d; this.received += 1; this.bytes += d.length; if (this.received < this.chunkCount) return null;
    const parts = this.chunks; this.reset(); let total = 0; for (const p of parts) { if (!p) this.fail(); total += p.length; }
    const out = new Uint8Array(total); let off = 0; for (const p of parts) { out.set(p, off); off += p.length; } return out;
  }
}
function readTitansEvt(r) {
  if (r.u8() !== TITANS_PROTO_VERSION) fail(); const k = r.u8(); let ev;
  switch (k) {
    case 0: { const syncId = r.u32(), chunkIdx = r.u16(), chunkCount = r.u16(), n = r.u16(); if (n > SYNC_CHUNK_MAX_DATA || chunkCount === 0 || chunkCount > MAX_SYNC_CHUNKS || chunkIdx >= chunkCount) fail(); ev = { type: 'S_SYNC_CHUNK', syncId, chunkIdx, chunkCount, data: r.bytes(n) }; break; }
    case 1: ev = { type: 'S_CAST_OK', kind: r.u8(), x: r.f64(), y: r.f64(), zone: r.u8(), titanId: r.u8(), wakeCrowd: r.u16(), wakeBadge: r.str(), biteTick: r.u32() }; break; case 2: ev = { type: 'S_REEL_IN', reason: r.u8(), titanId: r.u8() }; break; case 3: ev = { type: 'S_NIBBLE' }; break;
    case 4: ev = { type: 'S_BITE', windowMs: r.u32(), deadlineTick: r.u32(), isTitan: r.u8(), titanId: r.u8() }; break; case 5: ev = { type: 'S_MISSED', isTitan: r.u8(), titanId: r.u8() }; break; case 6: ev = { type: 'S_SPOOKED', isTitan: r.u8(), reason: r.u8(), titanId: r.u8(), lockoutUntilTick: r.u32() }; break;
    case 7: { const seed = r.u32(), h = r.f64(), fill = r.f64(), drain = r.f64(), sc = r.f64(), rs = r.f64(), style = r.u8(), maxTicks = r.u16(), isTitan = r.u8(), titanId = r.u8(), speciesId = r.u8(), n = r.u8(); if (n > 8) fail(); const phases = []; for (let i = 0; i < n; i++) phases.push({ style: r.u8(), threshold: r.f64() }); ev = { type: 'S_FIGHT_START', seed, h, fill, drain, sc, rs, style, maxTicks, isTitan, titanId, speciesId, phases, pauseOnPhaseChange: r.u8() }; break; }
    case 8: ev = { type: 'S_TAG_READY', titanId: r.u8(), period: r.u32(), ticks: r.u16(), phasesReached: r.u8() }; break; case 9: ev = { type: 'S_CAUGHT', speciesId: r.u8(), weightHundredths: r.u32(), band: r.u8(), valueCents: r.u64(), bountyCents: r.u64(), dexRewardCents: r.u64(), flags: r.u8(), holdCount: r.u16(), holdCap: r.u16(), cashCents: r.u64() }; break;
    case 10: ev = { type: 'S_ESCAPED', kind: r.u8(), reason: r.u8(), titanId: r.u8(), period: r.u32(), ticks: r.u16() }; break;
    case 11: { const period = r.u32(), titanId = r.u8(), band = r.u8(), rolledBand = r.u8(), promoteBand = r.u8(), wakeBadge = r.str(), wakeCrowd = r.u16(), wakeBountyMult = r.f64(), baseBountyCents = r.u64(), bountyCents = r.u64(), stampTierIndex = r.u8(), stampBonusCents = r.u64(), landings = r.u32(), personalBestHundredths = r.u32(), weightHundredths = r.u32(), newStamp = r.u8(), rankIndex = r.u8(), points = r.u32(), fullAlmanac = r.u8(), stampsTotal = r.u16(), stampsMax = r.u16(), cashCents = r.u64(); ev = { type: 'S_TAG_RESULT', period, titanId, band, rolledBand, promoteBand, wakeBadge, wakeCrowd, wakeBountyMult, baseBountyCents, bountyCents, stampTierIndex, stampBonusCents, landings, personalBestHundredths, weightHundredths, newStamp, rankIndex, points, fullAlmanac, stampsTotal, stampsMax, cashCents }; break; }
    case 12: ev = { type: 'S_SELL', count: r.u16(), totalCents: r.u64(), cashCents: r.u64() }; break; case 13: ev = { type: 'S_BOUGHT', kind: r.u8(), level: r.u8(), priceCents: r.u64(), cashCents: r.u64(), holdCap: r.u16(), launchLevel: r.u8() }; break;
    case 14: { const tier = r.u8(), priceCents = r.u64(), n = r.u8(); if (n !== 3) fail(); const cards = []; for (let i = 0; i < 3; i++) cards.push({ index: r.u8(), stat: r.u8(), rarity: r.u8(), boost: r.f64() }); ev = { type: 'S_CRATE_REVEAL', tier, priceCents, cards, cashCents: r.u64() }; break; }
    case 15: { const tier = r.u8(), index = r.u8(), stat = r.u8(), rarity = r.u8(), boost = r.f64(), eff = [], stats = []; for (let i = 0; i < 6; i++) eff.push(r.f64()); for (let i = 0; i < 6; i++) stats.push(r.f64()); ev = { type: 'S_CRATE_KEPT', tier, index, stat, rarity, boost, eff, stats }; break; }
    case 16: { const period = r.u32(), totalSlips = r.u16(), n = r.u8(); if (n > 16) fail(); const split = []; for (let i = 0; i < n; i++) split.push({ atoll: r.u8(), count: r.u32(), percent: r.u8() }); ev = { type: 'S_TIDE_GLANCE', period, totalSlips, split, asOfTick: r.u32() }; break; }
    case 17: ev = { type: 'S_TIDE_SIGNED', period: r.u32(), atoll: r.u8(), stake: r.u16(), stakeTenths: r.u32(), percent: r.u8(), multiplierCents: r.u32(), multiplier: r.f64(), returnsTenths: r.u32(), balanceTenths: r.u64() }; break; case 18: ev = { type: 'S_TIDE_TORN', period: r.u32(), refundTenths: r.u32(), balanceTenths: r.u64() }; break; case 19: ev = { type: 'S_TIDE_LOCKED', period: r.u32(), hadSlip: r.u8(), atoll: r.u8(), stake: r.u16() }; break;
    case 20: ev = { type: 'S_TIDE_RESULT', period: r.u32(), hadSlip: r.u8(), outcome: r.u8(), pickAtoll: r.u8(), newAtoll: r.u8(), stake: r.u16(), stakeTenths: r.u32(), returnTenths: r.u32(), balanceTenths: r.u64(), courtesy: r.u8(), courtesyTenths: r.u32(), creditTenths: r.u32() }; break;
    case 21: { const fromId = r.u32(), voice = r.str(), text = r.str(); if (!text.length) fail(); ev = { type: 'S_CHAT', fromId, voice, text, tick: r.u32() }; break; } case 22: { const cmdKind = r.u8(), reason = r.u8(); if (reason >= REJECT_NAMES.length) fail(); ev = { type: 'S_REJECT', cmdKind, reason, message: r.str() }; break; } case 23: { const atoll = r.u8(), period = r.u32(), bonusCents = r.u64(), cashCents = r.u64(); if (atoll >= 16) fail(); ev = { type: 'S_STATION_DISCOVERED', atoll, period, bonusCents, cashCents }; break; }
    case 24: { const fromId = r.u32(), callSign = r.str(16), titanId = r.u8(), band = r.u8(), weightHundredths = r.u32(), atoll = r.u8(), period = r.u32(); if (!CALLSIGN.test(callSign) || titanId >= 6 || band >= 3 || (atoll >= 16 && atoll !== 0xff)) fail(); ev = { type: 'S_TITAN_TAGGED_PEER', fromId, callSign, titanId, band, weightHundredths, atoll, period }; break; }
    case 25: { const n = r.u8(); if (n > 5) fail(); const entries = []; for (let i = 0; i < n; i++) { const callSign = r.str(16), rankIndex = r.u8(); if (!CALLSIGN.test(callSign) || rankIndex >= 8) fail(); entries.push({ callSign, rankIndex, stamps: r.u16(), points: r.u32(), bestTitanWh: r.u32() }); } const yourRank = r.u16(), totalWardens = r.u16(); if (entries.length > totalWardens || (totalWardens === 0 && yourRank !== 0) || (totalWardens > 0 && (yourRank === 0 || yourRank > totalWardens))) fail(); ev = { type: 'S_STANDINGS', entries, yourRank, totalWardens }; break; }
    default: fail();
  } r.done(); return ev;
}
export function decodeServerFrame(op, payload) {
  return safe(() => {
    const r = new Reader(payload instanceof Uint8Array ? payload : new Uint8Array(payload || 0)); if (op === S_TITANS) return { op: 'S_TITANS', ...readTitansEvt(r) }; let ev;
    switch (op) {
      case S_WELCOME: ev = { op: 'S_WELCOME', playerId: r.u32(), tick: r.u32(), x: r.f32(), y: r.f32(), name: r.str(255, false) }; break;
      case S_STATE: { const tick = r.u32(), n = r.u16(); if (n > 4000) fail(); const records = []; for (let i = 0; i < n; i++) records.push({ id: r.u32(), x: r.f32(), y: r.f32(), flags: r.u8() }); r.done(); return { op: 'S_STATE', tick, records }; }
      case S_LEAVE: { const tick = r.u32(), n = r.u16(); if (n > 16000) fail(); const ids = []; for (let i = 0; i < n; i++) ids.push(r.u32()); r.done(); return { op: 'S_LEAVE', tick, ids }; }
      case S_INFO: ev = { op: 'S_INFO', id: r.u32(), name: r.str(255, false) }; break; case S_RESULT: ev = { op: 'S_RESULT', seq: r.u32(), outcome: r.u16(), balance: r.u64() }; break; case S_HOTSPOT: ev = { op: 'S_HOTSPOT', tick: r.u32(), x: r.f32(), y: r.f32(), radius: r.f32() }; break;
      case S_TICK_END: ev = { op: 'S_TICK_END', tick: r.u32(), lastMoveSeq: r.u32(), x: r.f32(), y: r.f32(), flags: r.u8(), layer: r.u8() }; break; case S_REJECT: ev = { op: 'S_REJECT', opcode: r.u8(), reason: r.u8() }; break; default: return null;
    } r.done(); return ev;
  });
}
function readSlip(r) { const atoll = r.u8(), atollName = r.str(), stake = r.u16(), stakeTenths = r.u32(), period = r.u32(), percent = r.u8(), multiplierCents = r.u32(), multiplier = r.f64(), returnsTenths = r.u32(), locked = r.u8() !== 0; return { atoll, atollName, stake, stakeTenths, period, percent, multiplierCents, multiplier, returnsTenths, locked }; }
function readResult(r) { const period = r.u32(), hadSlip = r.u8() !== 0, outcome = r.u8(), pick = r.u8(), pickAtollName = r.str(), newAtoll = r.u8(), newAtollName = r.str(), stake = r.u16(), stakeTenths = r.u32(), returnTenths = r.u32(), balanceTenths = r.u64(), courtesy = r.u8() !== 0, courtesyTenths = r.u32(), creditTenths = r.u32(); return { period, hadSlip, outcome, pickAtoll: pick === 0xff ? null : pick, pickAtollName, newAtoll: newAtoll === 0xff ? null : newAtoll, newAtollName, stake, stakeTenths, returnTenths, balanceTenths, courtesy, courtesyTenths, creditTenths }; }
export function decodeSnapshot(raw) {
  return safe(() => {
    const b = raw instanceof Uint8Array ? raw : new Uint8Array(raw || 0); if (b.length > MAX_SYNC_BYTES) fail(); const r = new Reader(b); if (r.u8() !== SNAPSHOT_VERSION) fail();
    const tick = r.u32(), period = r.u32(), periodTick = r.u32(), phase = r.u8(), hotspotX = r.f64(), hotspotY = r.f64(), hotspotAtoll = r.u8(), hotspotRadius = r.f64(), titanId = r.u8(), wakeCrowd = r.u16(), fleetSize = r.u32();
    const callSign = r.str(16); if (!CALLSIGN.test(callSign)) fail(); const x = r.f64(), y = r.f64(), dirX = r.f64(), dirY = r.f64(), launchLevel = r.u8(), zone = r.u8(), docked = r.u8() !== 0;
    const cashCents = r.u64(), tideMarks = r.u32(), points = r.u32(), rankIndex = r.u8(), stampsTotal = r.u16(), stampsMax = r.u16(), fullAlmanac = r.u8() !== 0;
    const stats = [], eff = []; for (let i = 0; i < 6; i++) stats.push(r.f64()); for (let i = 0; i < 6; i++) eff.push(r.f64()); const holdCount = r.u16(); if (holdCount > 30) fail(); const hold = []; for (let i = 0; i < holdCount; i++) hold.push({ speciesId: r.u8(), weightHundredths: r.u32(), band: r.u8(), valueCents: r.u64() });
    const stationsLen = r.u16(); if (stationsLen > 16) fail(); const stations = []; for (let i = 0; i < stationsLen; i++) { const v = r.u8(), t = r.u32(); stations.push({ visited: v !== 0, visitedTide: t === 0xffffffff ? null : t }); }
    const dredgeReadyTick = r.u32(), hasPendingUse = r.u8() !== 0, useReplyTick = hasPendingUse ? r.u32() : 0; const seenLen = r.u16(); if (seenLen > 255) fail(); const seen = []; for (let i = 0; i < seenLen; i++) seen.push(r.u8() !== 0);
    const pbLen = r.u16(); if (pbLen > 255) fail(); const personalBest = []; for (let i = 0; i < pbLen; i++) personalBest.push(r.u32()); const scLen = r.u16(); if (scLen > 255) fail(); const speciesCounts = []; for (let i = 0; i < scLen; i++) speciesCounts.push(r.u32());
    const titanCount = r.u8(); if (titanCount > 16) fail(); const titans = []; for (let i = 0; i < titanCount; i++) { const landings = r.u32(), bestWeightHundredths = r.u32(), slotsLen = r.u8(); if (slotsLen > 8) fail(); const stamps = []; for (let j = 0; j < slotsLen; j++) stamps.push(r.u8() !== 0); titans.push({ landings, bestWeightHundredths, stamps, sighted: r.u8() !== 0 }); }
    const zonesLen = r.u16(); if (zonesLen > 16) fail(); const zones = []; for (let i = 0; i < zonesLen; i++) zones.push(r.u8() !== 0); const taggedRaw = r.u32(), taggedPeriod = taggedRaw === 0xffffffff ? null : taggedRaw, taggedThisPeriod = r.u8() !== 0; let cast = null;
    if (r.u8() !== 0) { const cx = r.f64(), cy = r.f64(), kind = r.u8(), czone = r.u8(), castPhase = r.u8(), sr = r.u8(), tr = r.u8(), castTick = r.u32(), biteTick = r.u32(), deadlineTick = r.u32(), windowMs = r.u32(), wc = r.u16(), wb = r.str(), wpb = r.u8(); cast = { x: cx, y: cy, kind, zone: czone, castPhase, speciesId: sr === 0xff ? null : sr, titanId: tr === 0xff ? null : tr, castTick, biteTick, deadlineTick, windowMs, wakeCrowd: wc, wakeBadge: wb, wakePromoteBand: wpb }; }
    let fight = null; if (r.u8() !== 0) { const isTitan = r.u8() !== 0, sr = r.u8(), tr = r.u8(), ready = r.u8() !== 0, fperiod = r.u32(), ar = r.u8(), wc = r.u16(), wb = r.str(), wbm = r.f64(), wpb = r.u8(), plen = r.u8(); if (plen > 8) fail(); const phases = []; for (let i = 0; i < plen; i++) phases.push({ style: r.u8(), threshold: r.f64() }); fight = { isTitan, speciesId: sr === 0xff ? null : sr, titanId: tr === 0xff ? null : tr, ready, period: fperiod, atollIndex: ar === 0xff ? null : ar, wakeCrowd: wc, wakeBadge: wb, wakeBountyMult: wbm, wakePromoteBand: wpb, phases, pauseOnPhaseChange: r.u8() !== 0 }; }
    const tidebook = { balanceTenths: r.u64(), allowanceTenths: r.u16(), maxStake: r.u8(), windowOpen: r.u8() !== 0, locked: r.u8() !== 0 }; const cn = r.u8(); if (cn > 16) fail(); const candidates = []; for (let i = 0; i < cn; i++) candidates.push({ atoll: r.u8(), hits: r.u32(), p: r.f64(), percent: r.u8(), multiplierCents: r.u32(), multiplier: r.f64() });
    tidebook.candidates = candidates; tidebook.slip = r.u8() !== 0 ? readSlip(r) : null; tidebook.pendingSettlement = r.u8() !== 0 ? readSlip(r) : null; tidebook.lastResult = r.u8() !== 0 ? readResult(r) : null;
    tidebook.session = { stakedChits: r.u32(), wins: r.u32(), losses: r.u32(), netTenths: r.i64(), streak: r.u32(), bestStreak: r.u32(), settled: r.u32() }; tidebook.session.bestCall = r.u8() !== 0 ? { atoll: r.u8(), atollName: r.str(), multiplier: r.f64() } : null;
    const lb = r.u16(); if (lb > 16) fail(); tidebook.session.landingBook = []; for (let i = 0; i < lb; i++) tidebook.session.landingBook.push(r.u32()); const cratesLen = r.u16(); if (cratesLen > 8) fail(); const crates = []; for (let i = 0; i < cratesLen; i++) crates.push({ bought: r.u16(), sinceEpic: r.u32(), sinceLegendary: r.u32() }); let pendingPick = null;
    if (r.u8() !== 0) { const tier = r.u8(), priceCents = r.u64(), n = r.u8(); if (n !== 3) fail(); const cards = []; for (let i = 0; i < 3; i++) cards.push({ index: r.u8(), stat: r.u8(), rarity: r.u8(), boost: r.f64() }); pendingPick = { tier, priceCents, cards }; }
    const chatReadyTick = r.u32(); let lastChat = null; if (r.u8() !== 0) { const fromId = r.u32(), voice = r.str(), text = r.str(), ct = r.u32(); lastChat = { fromId, voice, text, tick: ct }; } r.done();
    return { version: SNAPSHOT_VERSION, tick, period, periodTick, phase, hotspotX, hotspotY, hotspotAtoll, hotspotRadius, titanId, wakeCrowd, fleetSize, callSign, x, y, dirX, dirY, launchLevel, zone, docked, cashCents, tideMarks, points, rankIndex, stampsTotal, stampsMax, fullAlmanac, stats, eff, hold, stations, dredgeReadyTick, hasPendingUse, useReplyTick, seen, personalBest, speciesCounts, titans, zones, taggedPeriod, taggedThisPeriod, cast, fight, tidebook, crates, pendingPick, chatReadyTick, lastChat };
  });
}
