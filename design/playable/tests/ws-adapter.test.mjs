// Wire codec + WsAdapter integration tests (deterministic mock socket, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DATA } from './sim-helpers.mjs';
import { createWsAdapter } from '../js/sim/adapter.ws.js';
import { resolveServerUrl } from '../js/main.js';
import { GameClient } from '../js/client.js';
import { Writer, frame, encodeHello, encodeMove, encodeUse, encodeLayer, encodeTitansCmd, encodeClientFrame, decodeServerFrame, createFrameDecoder, splitFrames, SyncReassembler, decodeSnapshot, REJECT_NAMES, CMD_NAMES, C_HELLO, C_MOVE, C_USE, C_TITANS, S_TITANS, S_WELCOME, S_STATE, S_INFO, S_LEAVE, S_RESULT, S_HOTSPOT, S_TICK_END, S_REJECT } from '../js/sim/wire.js';
const hex = (b) => Buffer.from(b).toString('hex'), dv = (u) => new DataView(u.buffer, u.byteOffset, u.byteLength);
const W = (fn) => { const w = new Writer(); fn(w); return w.out(); };
const sCore = (op, fn) => frame(op, W(fn || (() => {})));
const sTitans = (kind, fn) => frame(S_TITANS, W((w) => { w.u8(1).u8(kind); if (fn) fn(w); }));
const sentFrame = (ws, i = -1) => splitFrames(ws.sent.at(i))[0], lastSent = (ws) => ws.sent.at(-1);
const tp = (kind, fn) => decodeServerFrame(S_TITANS, W((w) => { w.u8(1).u8(kind); fn(w); }));
class MockWS {
  constructor(url) { this.url = url; this.binaryType = ''; this.readyState = 0; this.sent = []; MockWS.last = this; }
  send(d) { this.sent.push(d instanceof Uint8Array ? d.slice() : new Uint8Array(d)); }
  close() { this.readyState = 3; if (this.onclose) this.onclose({}); }
  open() { this.readyState = 1; if (this.onopen) this.onopen({}); }
  push(b) { const u = b instanceof Uint8Array ? b : new Uint8Array(b); this.onmessage({ data: u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) }); }
}
function makeSnapshot() {
  const w = new Writer();
  w.u8(1).u32(10).u32(0).u32(10).u8(0).f64(500).f64(600).u8(2).f64(200).u8(0).u16(12).u32(3); // header + hotspot + titan/wake/fleet
  w.str('Ada').f64(510).f64(520).f64(1).f64(0).u8(1).u8(2).u8(1).u64(12345).u32(17).u32(9).u8(3).u16(4).u16(18).u8(0); // player
  for (let i = 0; i < 6; i++) w.f64((i + 1) / 10); for (let i = 0; i < 6; i++) w.f64((i + 1) / 10); // stats, eff
  w.u16(1).u8(5).u32(1234).u8(1).u64(555).u16(2).u8(0).u32(0xffffffff).u8(1).u32(3); // hold, stations (0 unvisited, 1 visited)
  w.u32(88).u8(0).u16(1).u8(1).u16(1).u32(1200).u16(1).u32(4); // dredge, seen, pb, speciesCounts
  w.u8(1).u32(2).u32(1500).u8(3).u8(1).u8(0).u8(0).u8(1).u16(1).u8(0).u32(0xffffffff).u8(1); // titans (3 stamps), zones, tagged
  w.u8(1).f64(510).f64(560).u8(0).u8(1).u8(0).u8(5).u8(0xff).u32(8).u32(20).u32(0).u32(900).u16(3).str('Wake').u8(0); // cast
  w.u8(1).u8(0).u8(5).u8(0xff).u8(0).u32(0).u8(0xff).u16(3).str('Wake').f64(1.15).u8(0).u8(2).u8(0).f64(0).u8(1).f64(0.55).u8(1); // fight
  w.u64(170).u16(200).u8(25).u8(1).u8(0).u8(1).u8(2).u32(100).f64(0.25).u8(25).u32(380).f64(3.8); // tidebook config + candidate
  w.u8(1).u8(2).str('Siren Atoll').u16(5).u32(50).u32(0).u8(25).u32(380).f64(3.8).u32(190).u8(0); // open slip
  w.u8(1).u8(2).str('Siren Atoll').u16(5).u32(50).u32(0).u8(25).u32(380).f64(3.8).u32(190).u8(1); // pending settlement
  w.u8(1).u32(0).u8(1).u8(1).u8(2).str('Siren Atoll').u8(2).str('Siren Atoll').u16(5).u32(50).u32(190).u64(310).u8(0).u32(0).u32(190); // result
  w.u32(5).u32(1).u32(0).i64(-10).u32(1).u32(1).u32(1).u8(0).u16(3).u32(0).u32(0).u32(1); // session, bestCall none, landingBook
  w.u16(3).u16(2).u32(1).u32(0).u16(0).u32(1).u32(0).u16(0).u32(0).u32(0).u8(1).u8(1).u64(5000).u8(3); // 3 crate rows + pending pick
  w.u8(0).u8(1).u8(2).f64(0.061).u8(1).u8(4).u8(1).f64(0.034).u8(2).u8(5).u8(0).f64(0.011); // cards
  w.u32(100).u8(1).u32(0).str('Ada').str('hello').u32(120); // chat
  return w.out();
}
test('wire codec: frames, client commands, server decoders, sync reassembly and snapshot', () => {
  assert.equal(REJECT_NAMES.length, 17); assert.equal(CMD_NAMES.length, 16); assert.equal(CMD_NAMES[14], 'C_TIDE_SETTLE'); assert.equal(CMD_NAMES[15], 'C_STANDINGS');
  assert.equal(hex(encodeHello('Ada')), '05000103416461'); assert.equal(hex(encodeMove(7, 0.5, -0.25)), '0d0002070000000000003f000080be');
  assert.equal(hex(encodeUse(9)), '05000309000000'); assert.equal(hex(encodeLayer(3, 2)), '0600040300000002');
  assert.equal(hex(encodeClientFrame({ type: 'C_HELLO', callSign: 'Ada' })), '05000103416461');
  const cmds = [
    [{ type: 'C_SYNC', callSign: 'Ada' }, '010003416461'], [{ type: 'C_CAST', x: 1.5, y: -2.25 }, '0101000000000000f83f00000000000002c0'],
    [{ type: 'C_REEL_IN' }, '0102'], [{ type: 'C_HOOK' }, '0103'], [{ type: 'C_FIGHT_END', toggles: [0, 3, 17, 60] }, '010404000000030011003c00'],
    [{ type: 'C_TAG' }, '0105ffffffff'], [{ type: 'C_SELL' }, '0106'], [{ type: 'C_BUY_LAUNCH', level: 2 }, '010702'], [{ type: 'C_OPEN_CRATE', tier: 1 }, '010801'],
    [{ type: 'C_PICK_CRATE', index: 2 }, '010902'], [{ type: 'C_CHAT', text: 'hello' }, '010a0568656c6c6f'], [{ type: 'C_TIDE_GLANCE' }, '010b'],
    [{ type: 'C_TIDE_SIGN', atoll: 5, stake: 25 }, '010c051900'], [{ type: 'C_TIDE_TEAR' }, '010d'], [{ type: 'C_TIDE_SETTLE', period: 12 }, '010e0c000000'], [{ type: 'C_STANDINGS' }, '010f'],
  ];
  for (const [m, body] of cmds) { const f = encodeTitansCmd(m); assert.equal(f[2], C_TITANS); assert.equal(f[0] | (f[1] << 8), f.length - 2); assert.equal(hex(f).slice(6), body); }
  assert.equal(hex(encodeTitansCmd({ type: 'C_TAG', period: 4 })).slice(6), '010504000000');
  const both = new Uint8Array([...encodeHello('Ada'), ...encodeUse(9)]);
  assert.deepEqual(createFrameDecoder().push(both).map((f) => f.op), [C_HELLO, C_USE]);
  const dec = createFrameDecoder(); assert.equal(dec.push(both.subarray(0, 3)).length, 0); assert.equal(dec.push(both.subarray(3)).length, 2);
  assert.throws(() => createFrameDecoder().push(new Uint8Array([0, 0, 1])));
  assert.deepEqual(decodeServerFrame(S_WELCOME, W((w) => w.u32(42).u32(10).f32(500.5).f32(250.25).str('Ada'))), { op: 'S_WELCOME', playerId: 42, tick: 10, x: 500.5, y: 250.25, name: 'Ada' });
  assert.deepEqual(decodeServerFrame(S_STATE, W((w) => w.u32(9).u16(1).u32(7).f32(1.5).f32(2.5).u8(3))), { op: 'S_STATE', tick: 9, records: [{ id: 7, x: 1.5, y: 2.5, flags: 3 }] });
  assert.deepEqual(decodeServerFrame(S_RESULT, W((w) => w.u32(2).u16(3).u64(99))), { op: 'S_RESULT', seq: 2, outcome: 3, balance: 99 });
  assert.deepEqual(decodeServerFrame(S_TICK_END, W((w) => w.u32(5).u32(4).f32(1).f32(2).u8(0).u8(0))), { op: 'S_TICK_END', tick: 5, lastMoveSeq: 4, x: 1, y: 2, flags: 0, layer: 0 });
  assert.deepEqual(tp(1, (w) => w.u8(1).f64(1.25).f64(2.5).u8(2).u8(3).u16(42).str('Wake').u32(77)), { op: 'S_TITANS', type: 'S_CAST_OK', kind: 1, x: 1.25, y: 2.5, zone: 2, titanId: 3, wakeCrowd: 42, wakeBadge: 'Wake', biteTick: 77 });
  assert.deepEqual(tp(7, (w) => w.u32(9).f64(0.3).f64(0.1).f64(0.2).f64(0.4).f64(1.4).u8(1).u16(7200).u8(1).u8(2).u8(0xff).u8(1).u8(0).f64(0).u8(1)), { op: 'S_TITANS', type: 'S_FIGHT_START', seed: 9, h: 0.3, fill: 0.1, drain: 0.2, sc: 0.4, rs: 1.4, style: 1, maxTicks: 7200, isTitan: 1, titanId: 2, speciesId: 255, phases: [{ style: 0, threshold: 0 }], pauseOnPhaseChange: 1 });
  assert.deepEqual(tp(22, (w) => w.u8(1).u8(1).str('bad')), { op: 'S_TITANS', type: 'S_REJECT', cmdKind: 1, reason: 1, message: 'bad' });
  assert.equal(tp(22, (w) => w.u8(1).u8(17).str('')), null); // unknown reject reason 17
  assert.deepEqual(tp(23, (w) => w.u8(3).u32(4).u64(1500).u64(9500)), { op: 'S_TITANS', type: 'S_STATION_DISCOVERED', atoll: 3, period: 4, bonusCents: 1500, cashCents: 9500 });
  assert.equal(tp(23, (w) => w.u8(16).u32(0).u64(0).u64(0)), null); // atoll >= 16 rejected
  assert.deepEqual(tp(24, (w) => w.u32(7).str('Ada').u8(2).u8(1).u32(12345).u8(0xff).u32(4)), { op: 'S_TITANS', type: 'S_TITAN_TAGGED_PEER', fromId: 7, callSign: 'Ada', titanId: 2, band: 1, weightHundredths: 12345, atoll: 255, period: 4 });
  assert.equal(tp(24, (w) => w.u32(7).str('bad!').u8(2).u8(1).u32(1).u8(0).u32(4)), null);
  assert.equal(tp(24, (w) => w.u32(7).str('Ada').u8(6).u8(1).u32(1).u8(0).u32(4)), null);
  assert.equal(tp(24, (w) => w.u32(7).str('Ada').u8(2).u8(3).u32(1).u8(0).u32(4)), null);
  assert.equal(tp(24, (w) => w.u32(7).str('Ada').u8(2).u8(1).u32(1).u8(16).u32(4)), null);
  assert.deepEqual(tp(25, (w) => w.u8(1).str('Ada').u8(3).u16(2).u32(4).u32(12345).u16(1).u16(7)), { op: 'S_TITANS', type: 'S_STANDINGS', entries: [{ callSign: 'Ada', rankIndex: 3, stamps: 2, points: 4, bestTitanWh: 12345 }], yourRank: 1, totalWardens: 7 });
  assert.equal(tp(25, (w) => { const e = (n) => { w.str('Ada').u8(0).u16(0).u32(0).u32(0); }; w.u8(6); for (let i = 0; i < 6; i++) e(i); w.u16(1).u16(1); }), null);
  assert.equal(tp(25, (w) => w.u8(1).str('Ada').u8(8).u16(0).u32(0).u32(0).u16(1).u16(1)), null);
  assert.equal(tp(25, (w) => w.u8(1).str('bad!').u8(0).u16(0).u32(0).u32(0).u16(1).u16(1)), null);
  assert.equal(tp(25, (w) => w.u8(1).str('bad\n').u8(0).u16(0).u32(0).u32(0).u16(1).u16(1)), null);
  assert.equal(tp(25, (w) => w.u8(1).str('a'.repeat(17)).u8(0).u16(0).u32(0).u32(0).u16(1).u16(1)), null);
  assert.equal(tp(24, (w) => w.u32(7).str('bad\n').u8(2).u8(1).u32(1).u8(0).u32(4)), null);
  assert.equal(tp(24, (w) => w.u32(7).str('a'.repeat(17)).u8(2).u8(1).u32(1).u8(0).u32(4)), null);
  assert.deepEqual(tp(25, (w) => w.u8(0).u16(0).u16(0)), { op: 'S_TITANS', type: 'S_STANDINGS', entries: [], yourRank: 0, totalWardens: 0 });
  assert.equal(tp(25, (w) => { w.u8(5); for (let i = 0; i < 5; i++) w.str('W' + i).u8(i).u16(i).u32(i).u32(i); w.u16(5).u16(5); }).entries.length, 5);
  assert.equal(tp(25, (w) => w.u8(0).u16(3).u16(2)), null);
  assert.equal(tp(25, (w) => w.u8(0).u16(0).u16(2)), null);
  assert.equal(tp(25, (w) => { w.u8(2); for (let i = 0; i < 2; i++) w.str('A').u8(0).u16(0).u32(0).u32(0); w.u16(1).u16(1); }), null);
  const ra = new SyncReassembler(), p1 = new Uint8Array([1, 2, 3]), p2 = new Uint8Array(1200).fill(7), p3 = new Uint8Array([9]);
  assert.equal(ra.push(5, 1, 3, p2), null); assert.equal(ra.push(5, 2, 3, p3), null);
  const done = ra.push(5, 0, 3, p1); assert.equal(done.length, 1204); assert.equal(done[0], 1); assert.equal(done[3], 7);
  assert.throws(() => ra.push(1, 0, 33, new Uint8Array(1))); assert.throws(() => ra.push(1, 0, 2, new Uint8Array(1201)));
  assert.throws(() => new SyncReassembler().push(1, 0, 0, new Uint8Array(1))); assert.throws(() => new SyncReassembler().push(1, 2, 2, new Uint8Array(1)));
  const dup = new SyncReassembler(); dup.push(1, 0, 2, new Uint8Array([1])); assert.throws(() => dup.push(1, 0, 2, new Uint8Array([1])));
  const mm = new SyncReassembler(); mm.push(1, 0, 2, new Uint8Array([1])); assert.throws(() => mm.push(2, 1, 2, new Uint8Array([1])));
  const over = new SyncReassembler(); for (let i = 0; i < 27; i++) over.push(1, i, 32, new Uint8Array(1200)); assert.throws(() => over.push(1, 27, 32, new Uint8Array(1200)));
  const snap = decodeSnapshot(makeSnapshot());
  assert.equal(snap.version, 1); assert.equal(snap.tick, 10); assert.equal(snap.period, 0); assert.equal(snap.periodTick, 10); assert.equal(snap.callSign, 'Ada'); assert.equal(snap.cashCents, 12345);
  assert.equal(snap.tideMarks, 17); assert.equal(snap.hold[0].weightHundredths, 1234); assert.equal(snap.stations[0].visited, false); assert.equal(snap.stations[0].visitedTide, null); assert.equal(snap.stations[1].visitedTide, 3);
  assert.equal(snap.taggedPeriod, null); assert.equal(snap.taggedThisPeriod, true); assert.equal(snap.cast.speciesId, 5); assert.equal(snap.cast.titanId, null);
  assert.equal(snap.fight.phases.length, 2); assert.equal(snap.fight.phases[1].threshold, 0.55); assert.equal(snap.tidebook.balanceTenths, 170);
  assert.equal(snap.tidebook.slip.atoll, 2); assert.equal(snap.tidebook.pendingSettlement.locked, true); assert.equal(snap.tidebook.lastResult.outcome, 1);
  assert.equal(snap.tidebook.session.netTenths, -10); assert.equal(snap.tidebook.session.bestCall, null); assert.equal(snap.titans[0].stamps.length, 3);
  assert.equal(snap.crates.length, 3); assert.equal(snap.pendingPick.cards.length, 3); assert.equal(snap.lastChat.text, 'hello'); assert.equal(snap.chatReadyTick, 100); assert.equal(snap.eff[5], 0.6);
  const raw = makeSnapshot(), badVer = raw.slice(); badVer[0] = 2;
  assert.equal(decodeSnapshot(badVer), null); assert.equal(decodeSnapshot(new Uint8Array([...raw, 0])), null);
  const nan = raw.slice(); dv(nan).setFloat64(14, NaN, true); assert.equal(decodeSnapshot(nan), null);
  assert.equal(decodeSnapshot(raw.slice(0, 20)), null); assert.equal(decodeSnapshot(new Uint8Array(32769)), null);
  const badHold = W((w) => w.u8(1).u32(0).u32(0).u32(0).u8(0).f64(0).f64(0).u8(0).f64(0).u8(0).u16(0).u32(0).str('').f64(0).f64(0).f64(0).f64(0).u8(0).u8(0).u8(0).u64(0).u32(0).u32(0).u8(0).u16(0).u16(0).u8(0).f64(0).f64(0).f64(0).f64(0).f64(0).f64(0).f64(0).f64(0).f64(0).f64(0).f64(0).f64(0).u16(31));
  assert.equal(decodeSnapshot(badHold), null);
  assert.equal(decodeServerFrame(0xa1, new Uint8Array([1, 2])), null); assert.equal(decodeServerFrame(0xb7, new Uint8Array([1, 2])), null);
  assert.equal(decodeServerFrame(S_TITANS, new Uint8Array([2, 0])), null); assert.equal(decodeServerFrame(S_TITANS, new Uint8Array([1, 99])), null); assert.equal(decodeServerFrame(S_TITANS, new Uint8Array([1, 3, 0])), null);
});
test('WsAdapter + GameClient: M1-M8 join, sync, fleet, actions, cooldowns and translations', () => {
  const adapter = createWsAdapter({ url: 'ws://test', data: DATA, callSign: 'Ada', WebSocketImpl: MockWS });
  const ws = MockWS.last, events = [], client = new GameClient({ adapter, data: DATA, callSign: 'Ada' }), atoll2 = DATA.atolls.find((a) => a.index === 2).name;
  client.subscribe((ev) => events.push(ev)); let v = adapter.getView();
  assert.deepEqual(v.bots, []); assert.equal(v.fleetSize, 1); assert.equal(v.nearbyCount, 1); assert.equal(v.player.hold.length, 0);
  assert.ok(v.hotspot && v.hotspot.atollName && v.titan && v.player.log && v.tidebook.candidates && v.crates.offers && adapter.getRenderState().player);
  client.join(); assert.equal(ws.sent.length, 0); ws.open(); assert.equal(ws.sent.length, 1);
  let f = sentFrame(ws); assert.equal(f.op, C_HELLO); assert.equal(new TextDecoder().decode(f.payload.subarray(1)), 'Ada');
  ws.push(sCore(S_WELCOME, (w) => w.u32(42).u32(10).f32(510).f32(520).str('Ada')));
  assert.equal(ws.sent.length, 2); f = sentFrame(ws); assert.equal(f.op, C_TITANS); assert.equal(f.payload[0], 1); assert.equal(f.payload[1], 0); assert.equal(new TextDecoder().decode(f.payload.subarray(3)), 'Ada');
  ws.push(sCore(S_HOTSPOT, (w) => w.u32(1200).f32(500).f32(500).f32(200)));
  assert.equal(adapter.getView().tick, 1200); assert.equal(adapter.getView().period, 1); assert.equal(events.length, 0);
  ws.push(sCore(S_TICK_END, (w) => w.u32(1200).u32(0).f32(510).f32(520).u8(0).u8(0))); assert.equal(events.length, 0);
  const raw = makeSnapshot(), mid = Math.floor(raw.length / 2), parts = [raw.subarray(0, mid), raw.subarray(mid)];
  ws.push(sTitans(0, (w) => w.u32(9).u16(1).u16(2).u16(parts[1].length).raw(parts[1]))); assert.equal(events.filter((e) => e.type === 'S_JOINED').length, 0);
  ws.push(sTitans(0, (w) => w.u32(9).u16(0).u16(2).u16(parts[0].length).raw(parts[0]))); assert.equal(events.filter((e) => e.type === 'S_JOINED').length, 1);
  assert.equal(events.find((e) => e.type === 'S_JOINED').callSign, 'Ada'); assert.equal(events.filter((e) => e.type === 'S_FEED' && e.id === 'TIDE_TURN').length, 1);
  v = adapter.getView(); let rs = adapter.getRenderState();
  assert.equal(v.player.callSign, 'Ada'); assert.equal(v.tick, 10); assert.equal(v.period, 0); assert.equal(v.player.cashCents, 12345); assert.equal(v.player.hold.length, 1);
  assert.equal(v.fleetSize, 3); assert.equal(v.wakeCrowd, 12); assert.equal(rs.fleetSize, 3); assert.equal(rs.wakeCrowd, 12);
  assert.equal(v.tidebook.candidates[0].atollName, atoll2); assert.equal(v.crates.offers.length, DATA.crates.crates.length); assert.equal(v.crates.offers[1].sinceEpic, 1);
  assert.equal(v.player.stationsVisited[0], false); assert.ok(v.player.hold[0].name && v.hotspot.atollName && v.titan.name && v.player.rankName && v.player.log.byZone.length && v.player.nextRank !== undefined && v.tidebook.session.landingBook.length === 3 && v.cast && v.fight && v.lastChat);
  ws.push(sCore(S_INFO, (w) => w.u32(7).str('Mira')));
  ws.push(sCore(S_STATE, (w) => w.u32(11).u16(3).u32(42).f32(510).f32(520).u8(0).u32(7).f32(530).f32(520).u8(1).u32(8).f32(540).f32(520).u8(2)));
  v = adapter.getView(); assert.equal(v.bots.length, 2); assert.equal(v.fleetSize, 3); assert.ok(v.nearbyCount >= 1 && !v.bots.some((b) => b.id === 42)); assert.equal(v.bots.find((b) => b.id === 7).name, 'Mira');
  assert.deepEqual(Object.keys(v.bots[0]).sort(), ['act', 'dx', 'dy', 'id', 'kind', 'launch', 'name', 'pennant', 'rank', 'x', 'y']);
  ws.push(sCore(S_STATE, (w) => w.u32(12).u16(2).u32(7).f32(560).f32(520).u8(2).u32(8).f32(540).f32(520).u8(4))); let b7 = adapter.getView().bots.find((b) => b.id === 7);
  assert.equal(b7.dx, 1); assert.equal(b7.launch, 2); assert.equal(adapter.getView().bots.find((b) => b.id === 8).act, 1);
  ws.push(sCore(S_STATE, (w) => w.u32(13).u16(1).u32(7).f32(560).f32(520).u8(2))); b7 = adapter.getView().bots.find((b) => b.id === 7);
  assert.equal(b7.dx, 0); assert.equal(b7.dy, 0);
  ws.push(sCore(S_LEAVE, (w) => w.u32(14).u16(1).u32(7))); assert.equal(adapter.getView().bots.length, 1);
  ws.push(sCore(S_HOTSPOT, (w) => w.u32(0).f32(500).f32(500).f32(200))); assert.ok(events.some((e) => e.type === 'S_TURN' && e.period === 0));
  ws.push(sCore(S_TICK_END, (w) => w.u32(40).u32(0).f32(900).f32(900).u8(0).u8(0)));
  assert.ok(events.some((e) => e.type === 'S_PHASE' && e.phase === 'open') && events.some((e) => e.type === 'S_FEED' && e.id === 'WAKE_CAST'));
  ws.push(sCore(S_TICK_END, (w) => w.u32(1140).u32(0).f32(900).f32(900).u8(0).u8(0))); assert.ok(events.some((e) => e.type === 'S_FEED' && e.id === 'STAND_BY'));
  ws.push(sCore(S_TICK_END, (w) => w.u32(1200).u32(0).f32(512).f32(522).u8(0).u8(0)));
  assert.ok(events.some((e) => e.type === 'S_TURN' && e.period === 1) && events.some((e) => e.type === 'S_FEED' && e.id === 'TIDE_TURN' && e.tick === 1200) && events.some((e) => e.type === 'S_FEED' && e.id === 'TIDEBOOK_SETTLED'));
  const turnIdx = events.findIndex((e) => e.type === 'S_TURN' && e.period === 1), phIdx = events.findIndex((e, i) => i > turnIdx && e.type === 'S_PHASE' && e.phase === 'surfacing'), feedIdx = events.findIndex((e, i) => i > turnIdx && e.type === 'S_FEED' && e.id === 'TIDE_TURN' && e.tick === 1200);
  assert.ok(turnIdx >= 0 && phIdx > turnIdx && feedIdx > phIdx);
  v = adapter.getView(); assert.equal(v.tidebook.slip, null); assert.ok(v.tidebook.pendingSettlement); assert.equal(v.player.stationsVisited[0], false); assert.equal(v.player.stationsVisitedTide[0], -1); assert.equal(v.player.log.titanSighted[1], true);
  ws.push(sTitans(10, (w) => w.u8(0).u8(0).u8(0xff).u32(0).u16(0))); assert.equal(adapter.getView().cast, null); assert.equal(adapter.getView().fight, null);
  adapter.send({ type: 'C_MOVE', dx: 1, dy: 0 }); adapter.send({ type: 'C_MOVE', dx: 0, dy: 1 });
  const m1 = sentFrame(ws, -2), m2 = sentFrame(ws, -1); assert.equal(m1.op, C_MOVE); assert.equal(m2.op, C_MOVE);
  assert.equal(dv(m1.payload).getUint32(0, true), 1); assert.equal(dv(m2.payload).getUint32(0, true), 2); assert.equal(dv(m1.payload).getFloat32(4, true), 1); assert.equal(dv(m2.payload).getFloat32(8, true), 1);
  let sentN = ws.sent.length; adapter.send({ type: 'C_MOVE', dx: Infinity, dy: 0 }); assert.equal(ws.sent.length, sentN); assert.deepEqual([events.at(-1).op, events.at(-1).reason], ['C_MOVE', 'BAD_INPUT']);
  events.length = 0; v = adapter.getView(); const cashBefore = v.player.cashCents; assert.equal(v.canDredge, true); assert.equal(v.useBusy, false);
  client.dredge(); f = sentFrame(ws); assert.equal(f.op, C_USE); assert.equal(dv(f.payload).getUint32(0, true), 1);
  v = adapter.getView(); assert.equal(v.useBusy, true); assert.equal(v.useReplyTick, 1202); assert.equal(v.canDredge, false);
  sentN = ws.sent.length; adapter.send({ type: 'C_USE' }); assert.equal(ws.sent.length, sentN); assert.deepEqual([events.at(-1).op, events.at(-1).reason], ['C_USE', 'RATE']);
  ws.push(sCore(S_RESULT, (w) => w.u32(1).u16(2).u64(1245)));
  assert.deepEqual(events.find((e) => e.type === 'S_USE_RESULT'), { type: 'S_USE_RESULT', outcomeIndex: 2, name: 'rare', reward: 25, tideMarks: 1245, balance: 1245, tick: 1200 });
  v = adapter.getView(); assert.equal(v.player.tideMarks, 1245); assert.equal(v.player.cashCents, cashBefore + 25); assert.equal(v.dredgeReadyTick, 1220); assert.equal(v.useBusy, false);
  ws.push(sCore(S_TICK_END, (w) => w.u32(1220).u32(0).f32(512).f32(522).u8(0).u8(0))); adapter.send({ type: 'C_USE' }); assert.equal(adapter.getView().useBusy, true);
  ws.push(sCore(S_REJECT, (w) => w.u8(3).u8(15))); assert.equal(adapter.getView().useBusy, false); assert.deepEqual([events.at(-1).op, events.at(-1).reason], ['C_USE', 'RATE']);
  events.length = 0; sentN = ws.sent.length; adapter.send({ type: 'C_CAST', x: NaN, y: 0 }); assert.equal(ws.sent.length, sentN); assert.deepEqual([events.at(-1).op, events.at(-1).reason], ['C_CAST', 'BAD_INPUT']);
  client.castAt(510, 530); f = sentFrame(ws); assert.equal(f.op, C_TITANS); assert.equal(f.payload[1], 1);
  ws.push(sTitans(1, (w) => w.u8(0).f64(510).f64(530).u8(1).u8(0xff).u16(0).str('').u32(80)));
  assert.equal(events.at(-1).type, 'S_CAST_OK'); assert.equal(events.at(-1).kind, 'fish'); assert.equal(adapter.getView().cast.kind, 'fish');
  ws.push(sTitans(4, (w) => w.u32(1000).u32(90).u8(0).u8(0xff)));
  assert.equal(events.at(-1).type, 'S_BITE'); assert.equal(events.at(-1).windowMs, 1000); assert.equal(adapter.getView().cast.biting, true);
  client.hook(); assert.equal(sentFrame(ws).payload[1], 3);
  ws.push(sTitans(7, (w) => w.u32(42).f64(0.3).f64(0.002).f64(0.002).f64(1).f64(1).u8(0).u16(7200).u8(0).u8(0xff).u8(5).u8(0).u8(0)));
  let ev = events.at(-1); assert.equal(ev.type, 'S_FIGHT_START'); assert.equal(ev.isTitan, false); assert.equal(ev.params.maxTicks, 7200); assert.ok(client.fight);
  ws.push(sTitans(9, (w) => w.u8(5).u32(1234).u8(1).u64(2400).u64(0).u64(5000).u8(11).u16(2).u16(6).u64(15000)));
  ev = events.at(-1); let cv = adapter.getView();
  assert.deepEqual(ev.flags, { first: true, personalBest: true, release: false, trophy: true, record: false, flagged: false }); assert.equal(cv.player.cashCents, 15000); assert.equal(cv.player.hold.length, 2); assert.equal(cv.player.log.seaZoneRewardsPaid[0], true);
  ws.push(sTitans(11, (w) => w.u32(0).u8(2).u8(2).u8(1).u8(1).str('Stampede').u16(55).f64(1.3).u64(50000).u64(195000).u8(1).u64(5000).u32(2).u32(12345).u32(12345).u8(1).u8(3).u32(4).u8(0).u16(2).u16(18).u64(250000)));
  ev = events.filter((e) => e.type === 'S_TAG_RESULT').at(-1); assert.equal(ev.type, 'S_TAG_RESULT'); assert.ok(ev.rankName); assert.equal(ev.bandName, 'Record'); assert.equal(ev.stampTier, 'Documented'); assert.equal(ev.personalBestLb, 123.45); assert.equal(ev.weightLb, 123.45); assert.ok(events.some((e) => e.type === 'S_FEED' && e.id === 'TAG_SEEN'));
  assert.equal(adapter.getView().player.taggedPeriod, 0);
  client.castAt(510, 530); ws.push(sTitans(1, (w) => w.u8(1).f64(510).f64(530).u8(1).u8(2).u16(42).str('Wake').u32(130)));
  ws.push(sTitans(7, (w) => w.u32(43).f64(0.3).f64(0.002).f64(0.002).f64(1).f64(1).u8(0).u16(7200).u8(1).u8(2).u8(0xff).u8(1).u8(0).f64(0).u8(0)));
  cv = adapter.getView(); assert.equal(cv.fight.wake.crowd, 42); assert.equal(cv.fight.wake.badge, 'Wake'); assert.equal(cv.wakeCrowd, 42); assert.ok(cv.fight.atollName);
  ws.push(sTitans(10, (w) => w.u8(1).u8(0).u8(2).u32(1).u16(12))); assert.ok(events.some((e) => e.type === 'S_FEED' && e.id === 'TITAN_ESCAPE'));
  ws.push(sTitans(12, (w) => w.u16(2).u64(1200).u64(251200))); ev = events.at(-1);
  assert.deepEqual([ev.type, ev.count, ev.totalCents], ['S_SELL', 2, 1200]); assert.equal(adapter.getView().player.hold.length, 0);
  ws.push(sTitans(13, (w) => w.u8(0).u8(1).u64(10000).u64(240000).u16(15).u8(1))); ev = events.at(-1);
  assert.equal(ev.name, 'Bay Survey Launch'); assert.equal(adapter.getView().player.launchLevel, 1);
  ws.push(sTitans(14, (w) => w.u8(1).u64(5000).u8(3).u8(0).u8(1).u8(2).f64(0.061).u8(1).u8(4).u8(1).f64(0.034).u8(2).u8(5).u8(0).f64(0.011).u64(235000)));
  ev = events.at(-1); cv = adapter.getView(); assert.equal(ev.type, 'S_CRATE_REVEAL'); assert.equal(ev.cards[0].statName, adapter.context.stats[1].name); assert.equal(ev.cards[0].rarityName, adapter.context.rarities[2].name);
  assert.equal(cv.crates.boxesBought[1], 1); assert.equal(cv.crates.sinceEpic[1], 0); assert.equal(cv.crates.sinceLegendary[1], 1); assert.ok(cv.crates.pendingPick);
  ws.push(sTitans(15, (w) => w.u8(1).u8(0).u8(1).u8(2).f64(0.061).f64(0.1).f64(0.2).f64(0.3).f64(0.4).f64(0.5).f64(0.6).f64(1).f64(2).f64(3).f64(4).f64(5).f64(6)));
  ev = events.at(-1); assert.equal(ev.type, 'S_CRATE_KEPT'); assert.equal(ev.statName, adapter.context.stats[1].name); assert.equal(adapter.getView().crates.pendingPick, null); assert.equal(adapter.getView().player.stats[5], 6);
  ws.push(sTitans(17, (w) => w.u32(1).u8(2).u16(5).u32(50).u8(25).u32(380).f64(3.8).u32(190).u64(170)));
  ev = events.at(-1); assert.equal(ev.type, 'S_TIDE_SIGNED'); assert.equal(ev.atollName, atoll2); assert.equal(adapter.getView().tidebook.slip.period, 1);
  const settle = (balance) => sTitans(20, (w) => w.u32(0).u8(1).u8(1).u8(2).u8(2).u16(5).u32(50).u32(190).u64(balance).u8(0).u32(0).u32(190));
  ws.push(settle(310)); ev = events.at(-1); cv = adapter.getView();
  assert.equal(ev.type, 'S_TIDE_RESULT'); assert.equal(ev.outcome, 'win'); assert.equal(ev.atollName, atoll2); assert.equal(cv.tidebook.pendingSettlement, null); assert.equal(cv.tidebook.slip.period, 1);
  assert.deepEqual([cv.tidebook.session.settled, cv.tidebook.session.wins, cv.tidebook.session.stakedChits, cv.tidebook.session.streak, cv.tidebook.session.bestStreak, cv.tidebook.session.netTenths], [2, 2, 10, 2, 2, 130]);
  assert.equal(cv.tidebook.session.landingBook[2], 2); assert.deepEqual(cv.tidebook.session.bestCall, { atoll: 2, atollName: atoll2, multiplier: 3.8 });
  ws.push(settle(310)); cv = adapter.getView(); assert.deepEqual([cv.tidebook.session.settled, cv.tidebook.session.wins, cv.tidebook.session.stakedChits, cv.tidebook.session.netTenths], [2, 2, 10, 130]); assert.equal(cv.tidebook.slip.period, 1);
  ws.push(sTitans(20, (w) => w.u32(2).u8(0).u8(0).u8(0xff).u8(2).u16(0).u32(0).u32(0).u64(310).u8(0).u32(0).u32(0)));
  cv = adapter.getView(); assert.equal(cv.tidebook.lastResult.period, 2); assert.equal(cv.tidebook.session.settled, 2); assert.equal(cv.tidebook.slip.period, 1);
  events.length = 0; client.sendChat('  hello  '); f = sentFrame(ws); assert.equal(f.op, C_TITANS); assert.equal(f.payload[1], 10); assert.equal(new TextDecoder().decode(f.payload.subarray(3)), 'hello');
  cv = adapter.getView(); assert.equal(cv.chatReadyTick, 1260);
  sentN = ws.sent.length; client.sendChat('again'); assert.equal(ws.sent.length, sentN); assert.deepEqual([events.at(-1).op, events.at(-1).reason], ['C_CHAT', 'RATE']);
  adapter.send({ type: 'C_CHAT', text: 'ba\nd' }); assert.deepEqual([events.at(-1).op, events.at(-1).reason], ['C_CHAT', 'BAD_INPUT']);
  ws.push(sTitans(21, (w) => w.u32(0).str('Ada').str('hello').u32(1220)));
  assert.deepEqual(events.at(-1), { type: 'S_CHAT', from: 'own', voice: 'Ada', text: 'hello', tick: 1220 }); assert.equal(adapter.getView().lastChat.text, 'hello'); assert.equal(adapter.getView().chatReadyTick, 1260);
  ws.push(sTitans(21, (w) => w.u32(7).str('Mira').str('hi').u32(1221))); assert.equal(events.at(-1).from, 7); assert.equal(adapter.getView().lastChat.text, 'hello');
  ws.push(sTitans(22, (w) => w.u8(1).u8(1).str('Out of casting range.')));
  assert.equal(events.at(-1).op, 'C_CAST'); assert.equal(events.at(-1).reason, 'OUT_OF_RANGE'); assert.equal(events.at(-1).message, 'Out of casting range.');
  const n = events.length;
  assert.doesNotThrow(() => { ws.push(sCore(0xa1, (w) => w.u8(1))); ws.push(sCore(0xb7, (w) => w.u8(1))); ws.push(frame(S_TITANS, W((w) => w.u8(2).u8(1)))); ws.push(sTitans(99)); ws.push(frame(S_TITANS, W((w) => w.u8(1).u8(1).u8(0)))); });
  assert.equal(events.length, n); ws.onerror(); assert.equal(events.at(-1).op, 'WS'); ws.onclose(); assert.equal(events.filter((e) => e.op === 'WS').length, 1); assert.doesNotThrow(() => adapter.close());
});
test('WsAdapter bounds outbound queue at 64 and intentional close emits no reject', () => {
  const adapter = createWsAdapter({ url: 'ws://test', data: DATA, callSign: 'Ada', WebSocketImpl: MockWS }), ws = MockWS.last, events = [];
  adapter.subscribe((e) => events.push(e)); for (let i = 0; i < 80; i++) adapter.send({ type: 'C_TIDE_GLANCE' });
  ws.open(); assert.equal(ws.sent.length, 64); adapter.advance(50); assert.equal(adapter.seed, 0);
  adapter.close(); assert.equal(events.filter((e) => e.op === 'WS').length, 0); adapter.send({ type: 'C_TIDE_GLANCE' }); assert.equal(ws.sent.length, 64);
});
function signedPeriod0() {
  const adapter = createWsAdapter({ url: 'ws://test', data: DATA, callSign: 'Ada', WebSocketImpl: MockWS });
  const ws = MockWS.last, events = [], client = new GameClient({ adapter, data: DATA, callSign: 'Ada' });
  client.subscribe((ev) => events.push(ev)); client.join(); ws.open();
  ws.push(sCore(S_WELCOME, (w) => w.u32(42).u32(10).f32(510).f32(520).str('Ada')));
  const raw = makeSnapshot(); ws.push(sTitans(0, (w) => w.u32(9).u16(0).u16(1).u16(raw.length).raw(raw)));
  assert.equal(events.filter((e) => e.type === 'S_JOINED').length, 1);
  ws.push(sTitans(20, (w) => w.u32(0).u8(1).u8(1).u8(2).u8(2).u16(5).u32(50).u32(190).u64(310).u8(0).u32(0).u32(190)));
  ws.push(sTitans(17, (w) => w.u32(0).u8(2).u16(5).u32(50).u8(25).u32(380).f64(3.8).u32(190).u64(170)));
  return { adapter, ws, events };
}
test('S_HOTSPOT(1200) before S_TICK_END(1200) rolls the period-0 slip into unsettled once', () => {
  const { adapter, ws, events } = signedPeriod0();
  let v = adapter.getView(); assert.equal(v.tidebook.slip.period, 0); assert.equal(v.tidebook.pendingSettlement, null);
  events.length = 0; ws.push(sCore(S_HOTSPOT, (w) => w.u32(1200).f32(500).f32(500).f32(200)));
  v = adapter.getView(); assert.equal(v.period, 1); assert.equal(v.tidebook.slip, null);
  assert.equal(v.tidebook.pendingSettlement.period, 0); assert.equal(v.tidebook.pendingSettlement.locked, true);
  assert.equal(events.filter((e) => e.type === 'S_FEED' && e.id === 'TIDEBOOK_SETTLED').length, 1);
  events.length = 0; ws.push(sCore(S_TICK_END, (w) => w.u32(1200).u32(0).f32(510).f32(520).u8(0).u8(0)));
  assert.equal(events.filter((e) => e.type === 'S_FEED' && e.id === 'TIDEBOOK_SETTLED').length, 0);
});
test('S_TICK_END(1200) before S_HOTSPOT(1200) settles once, then uses the real period-1 hotspot', () => {
  const { adapter, ws, events } = signedPeriod0();
  events.length = 0; ws.push(sCore(S_TICK_END, (w) => w.u32(1200).u32(0).f32(510).f32(520).u8(0).u8(0)));
  let v = adapter.getView();
  assert.equal(v.period, 1); assert.equal(v.tidebook.slip, null); assert.equal(v.tidebook.pendingSettlement.period, 0);
  assert.equal(events.filter((e) => e.type === 'S_FEED' && e.id === 'TIDEBOOK_SETTLED').length, 1);
  assert.equal(events.filter((e) => e.type === 'S_TURN').length, 0);
  ws.push(sCore(S_HOTSPOT, (w) => w.u32(1200).f32(500).f32(500).f32(200)));
  const turn = events.find((e) => e.type === 'S_TURN'), tide = events.find((e) => e.type === 'S_FEED' && e.id === 'TIDE_TURN');
  assert.equal(events.filter((e) => e.type === 'S_TURN').length, 1); assert.equal(events.filter((e) => e.type === 'S_FEED' && e.id === 'TIDE_TURN').length, 1);
  assert.deepEqual([turn.period, turn.hotspotX, turn.hotspotY, turn.atollName], [1, 500, 500, 'Coral Keys']);
  assert.match(tide.text, /Coral Keys/); assert.doesNotMatch(tide.text, /Siren Atoll/);
  events.length = 0; ws.push(sCore(S_HOTSPOT, (w) => w.u32(0).f32(900).f32(900).f32(200)));
  assert.equal(adapter.getView().period, 1); assert.equal(events.filter((e) => e.type === 'S_TURN').length, 0);
});
test('WsAdapter surfaces a throwing WebSocket constructor as S_REJECT WS', async () => {
  const events = [];
  const adapter = createWsAdapter({ url: 'ws://test', data: DATA, callSign: 'Ada', WebSocketImpl: class { constructor() { throw new Error('bad url'); } } });
  adapter.subscribe((e) => events.push(e));
  await Promise.resolve();
  assert.equal(events.length, 1);
  assert.deepEqual([events[0].type, events[0].op, events[0].reason], ['S_REJECT', 'WS', 'BAD_STATE']);
  assert.doesNotThrow(() => adapter.close());
});
test('resolveServerUrl selects /ws under /playable, honors explicit local/server overrides and rejects unsafe schemes', () => {
  const loc = (pathname, search = '', protocol = 'http:', host = '127.0.0.1:8090') => ({ pathname, search, protocol, host });
  assert.equal(resolveServerUrl(null), null);
  assert.equal(resolveServerUrl(loc('/playable/', '?local=1')), null);
  assert.equal(resolveServerUrl(loc('/playable/')), 'ws://127.0.0.1:8090/ws');
  assert.equal(resolveServerUrl(loc('/playable/', '', 'https:', 'tide.example')), 'wss://tide.example/ws');
  assert.equal(resolveServerUrl(loc('/playable/', '?server=/ws')), 'ws://127.0.0.1:8090/ws');
  assert.equal(resolveServerUrl(loc('/', '?server=/ws', 'https:', 'tide.example')), 'wss://tide.example/ws');
  assert.equal(resolveServerUrl(loc('/playable/', '?server=ws://127.0.0.1:8090/ws')), 'ws://127.0.0.1:8090/ws');
  assert.equal(resolveServerUrl(loc('/playable/', '?server=javascript:alert(1)')), null);
  assert.equal(resolveServerUrl(loc('/playable/', '?server=//evil.example/ws')), null);
  assert.equal(resolveServerUrl(loc('/playable/', '?server=ws://')), null);
  assert.equal(resolveServerUrl(loc('/playable/', '?server=ws://host:99999/ws')), null);
  assert.equal(resolveServerUrl(loc('/playable/', '?server=http://evil')), null);
  assert.equal(resolveServerUrl(loc('/playable/', '?server=https://evil')), null);
  assert.equal(resolveServerUrl(loc('/playable/', '?server=ws://example/ws', 'https:', 'tide.example')), null);
  assert.equal(resolveServerUrl(loc('/index.html')), null);
  assert.equal(resolveServerUrl(loc('/playable-other')), null);
  assert.equal(resolveServerUrl(loc('/playable2')), null);
  assert.equal(resolveServerUrl(loc('/playable/', '', 'http:', '')), null);
  assert.equal(resolveServerUrl(loc('/', '?server=/ws', 'http:', '127.0.0.1:8090')), 'ws://127.0.0.1:8090/ws');
  assert.equal(resolveServerUrl(loc('/', '?server=', 'http:', '127.0.0.1:8090')), null);
});

test('WsAdapter kind 23 updates station discovery state, cash and emits event', () => {
  const adapter = createWsAdapter({ url: 'ws://test', data: DATA, callSign: 'Ada', WebSocketImpl: MockWS });
  const ws = MockWS.last, events = []; adapter.subscribe((ev) => events.push(ev));
  ws.push(sCore(S_TICK_END, (w) => w.u32(5).u32(0).f32(500).f32(500).u8(0).u8(0)));
  assert.equal(adapter.getView().player.stationsVisited[0], false, 'stationary S_TICK_END keeps station unvisited');
  ws.push(sTitans(23, (w) => w.u8(3).u32(4).u64(1500).u64(9500)));
  const v = adapter.getView();
  assert.equal(v.player.stationsVisited[3], true); assert.equal(v.player.stationsVisitedTide[3], 4); assert.equal(v.player.cashCents, 9500);
  assert.deepEqual(events.at(-1), { type: 'S_STATION_DISCOVERED', atoll: 3, period: 4, bonusCents: 1500, cashCents: 9500 });
});
