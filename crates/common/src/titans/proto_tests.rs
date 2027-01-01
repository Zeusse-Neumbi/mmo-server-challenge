use super::proto::*;
use crate::proto::{begin, end, parse_client, put_client, CMsg, C_TITANS, S_TITANS};
use crate::udp::REL_MAX;

fn cmd(c: TitansCmd) { let raw = encode_client(&c); assert!(raw[0] == TITANS_PROTO_VERSION && decode_client(&raw) == Ok(c)); }
fn evt(e: TitansEvt) { let raw = encode_server(&e); assert!(raw[0] == TITANS_PROTO_VERSION && decode_server(&raw) == Ok(e)); }
fn sframe(e: &TitansEvt) -> Vec<u8> { let mut b = Vec::new(); let a = begin(&mut b, S_TITANS); b.extend_from_slice(&encode_server(e)); end(&mut b, a); b }
fn mal<T: PartialEq + std::fmt::Debug>(r: Result<T, TitansDecodeErr>) { assert_eq!(r, Err(TitansDecodeErr::Malformed)); }
fn cast_badge(b: &str) -> Vec<u8> { encode_server(&TitansEvt::CastOk { kind: 0, x: 0.0, y: 0.0, zone: 0, titan_id: 0xFF, wake_crowd: 0, wake_badge: b.into(), bite_tick: 0 }) }
fn tag_result(b: &str) -> TitansEvt { TitansEvt::TagResult { period: 7, titan_id: 2, band: 2, rolled_band: 1, promote_band: 1, wake_badge: b.into(), wake_crowd: 55, wake_bounty_mult: 1.3, base_bounty_cents: 50_000, bounty_cents: 195_000, stamp_tier_index: 1, stamp_bonus_cents: 5_000, landings: 2, personal_best_hundredths: 12_345, weight_hundredths: 12_345, new_stamp: 1, rank_index: 3, points: 4, full_almanac: 0, stamps_total: 2, stamps_max: 18, cash_cents: 250_000 } }

#[test]
fn round_trip_every_command() {
    cmd(TitansCmd::Sync { call_sign: "Ada".into() }); cmd(TitansCmd::Sync { call_sign: String::new() });
    cmd(TitansCmd::Cast { x: 12.5, y: -3.25 }); cmd(TitansCmd::ReelIn); cmd(TitansCmd::Hook);
    cmd(TitansCmd::FightEnd { toggles: vec![0, 3, 17, 60] }); cmd(TitansCmd::Tag { period: 4 });
    cmd(TitansCmd::Tag { period: u32::MAX }); cmd(TitansCmd::Sell); cmd(TitansCmd::BuyLaunch { level: 2 });
    cmd(TitansCmd::OpenCrate { tier: 1 }); cmd(TitansCmd::PickCrate { index: 2 });
    cmd(TitansCmd::Chat { text: "hello tide".into() }); cmd(TitansCmd::TideGlance);
    cmd(TitansCmd::TideSign { atoll: 5, stake: 25 }); cmd(TitansCmd::TideTear);
    cmd(TitansCmd::TideSettle { period: 12 }); cmd(TitansCmd::Standings);
}

#[test]
fn round_trip_every_event() {
    evt(TitansEvt::SyncChunk { sync_id: 9, chunk_idx: 1, chunk_count: 3, data: vec![1, 2, 3] });
    evt(TitansEvt::CastOk { kind: 1, x: 1.25, y: 2.5, zone: 2, titan_id: 3, wake_crowd: 42, wake_badge: "Wake".into(), bite_tick: 77 });
    evt(TitansEvt::ReelIn { reason: 1, titan_id: 2 }); evt(TitansEvt::Nibble);
    evt(TitansEvt::Bite { window_ms: 900, deadline_tick: 1234, is_titan: 1, titan_id: 2 });
    evt(TitansEvt::Missed { is_titan: 1, titan_id: 2 });
    evt(TitansEvt::Spooked { is_titan: 1, reason: 1, titan_id: 2, lockout_until_tick: 99 });
    evt(TitansEvt::FightStart { seed: 123_456, h: 0.3, fill: 0.0015, drain: 0.001875, sc: 0.42, rs: 1.45, style: 1, max_ticks: 7200, is_titan: 1, titan_id: 2, species_id: 0xFF, phases: vec![Phase { style: 0, threshold: 0.0 }, Phase { style: 4, threshold: 0.55 }], pause_on_phase_change: 1 });
    evt(TitansEvt::TagReady { titan_id: 2, period: 7, ticks: 1234, phases_reached: 2 });
    evt(TitansEvt::Caught { species_id: 5, weight_hundredths: 1234, band: 1, value_cents: 2400, bounty_cents: 0, dex_reward_cents: 5000, flags: 0b10_0011, hold_count: 3, hold_cap: 6, cash_cents: 99_999 });
    evt(TitansEvt::Escaped { kind: 1, reason: 0, titan_id: 2, period: 7, ticks: 7200 });
    evt(tag_result("Stampede"));
    evt(TitansEvt::Sell { count: 6, total_cents: 12_300, cash_cents: 250_000 });
    evt(TitansEvt::Bought { kind: 0, level: 1, price_cents: 10_000, cash_cents: 240_000, hold_cap: 15, launch_level: 1 });
    evt(TitansEvt::CrateReveal { tier: 1, price_cents: 5000, cards: vec![Card { index: 0, stat: 1, rarity: 2, boost: 0.061 }, Card { index: 1, stat: 4, rarity: 1, boost: 0.034 }, Card { index: 2, stat: 5, rarity: 0, boost: 0.011 }], cash_cents: 235_000 });
    evt(TitansEvt::CrateKept { tier: 1, index: 0, stat: 1, rarity: 2, boost: 0.061, eff: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6], stats: [1.0, 2.0, 3.0, 4.0, 5.0, 6.0] });
    evt(TitansEvt::TideGlance { period: 7, total_slips: 1, split: vec![GlanceSplit { atoll: 5, count: 1, percent: 100 }], as_of_tick: 88 });
    evt(TitansEvt::TideSigned { period: 7, atoll: 5, stake: 3, stake_tenths: 30, percent: 25, multiplier_cents: 380, multiplier: 3.8, returns_tenths: 114, balance_tenths: 170 });
    evt(TitansEvt::TideTorn { period: 7, refund_tenths: 30, balance_tenths: 200 });
    evt(TitansEvt::TideLocked { period: 7, had_slip: 1, atoll: 5, stake: 3 });
    evt(TitansEvt::TideResult { period: 7, had_slip: 1, outcome: 1, pick_atoll: 5, new_atoll: 5, stake: 3, stake_tenths: 30, return_tenths: 114, balance_tenths: 314, courtesy: 0, courtesy_tenths: 0, credit_tenths: 114 });
    evt(TitansEvt::Chat { from_id: 0, voice: "Ada".into(), text: "hello tide".into(), tick: 42 });
    evt(TitansEvt::Reject { cmd_kind: 1, reason: TitansReject::OutOfRange, message: "Out of casting range.".into() });
    evt(TitansEvt::Reject { cmd_kind: 10, reason: TitansReject::Rate, message: String::new() });
    evt(TitansEvt::StationDiscovered { atoll: 5, period: 7, bonus_cents: 1500, cash_cents: 4200 });
    evt(TitansEvt::TitanTaggedPeer { from_id: 7, call_sign: "Ada".into(), titan_id: 2, band: 1, weight_hundredths: 12_345, atoll: 0xFF, period: 4 });
    evt(TitansEvt::Standings { entries: vec![StandingEntry { call_sign: "Ada".into(), rank_index: 3, stamps: 2, points: 4, best_titan_wh: 12_345 }], your_rank: 1, total_wardens: 7 });
    evt(TitansEvt::Standings { entries: vec![], your_rank: 0, total_wardens: 0 });
    evt(TitansEvt::Standings { entries: (0..5).map(|i| StandingEntry { call_sign: format!("W{i}"), rank_index: i as u8, stamps: i as u16, points: i as u32, best_titan_wh: i as u32 }).collect(), your_rank: 5, total_wardens: 5 });
    let rejects = [TitansReject::BadState, TitansReject::OutOfRange, TitansReject::NotWater, TitansReject::ZoneLocked, TitansReject::CoolerFull, TitansReject::NotAtTown, TitansReject::Empty, TitansReject::NoMoney, TitansReject::AlreadyOwned, TitansReject::NeedBoat, TitansReject::SoldOut, TitansReject::PendingBox, TitansReject::Locked, TitansReject::BadInput, TitansReject::Rate, TitansReject::NoSlip, TitansReject::NotReady];
    for (i, reason) in rejects.into_iter().enumerate() { assert_eq!(reason.code(), i as u8); evt(TitansEvt::Reject { cmd_kind: 0, reason, message: String::new() }); }
}

#[test]
fn sync_chunking_bounds_and_reassembly() {
    let payload: Vec<u8> = (0..3000u32).map(|i| (i % 251) as u8).collect();
    let chunks = split_sync_chunks(9, &payload).unwrap();
    assert_eq!(chunks.len(), 3);
    let mut wire = Vec::new();
    for c in &chunks { let f = sframe(c); assert!(f.len() <= REL_MAX, "frame {} > {REL_MAX}", f.len()); wire.push(decode_server(&encode_server(c)).unwrap()); }
    let mut ra = SyncReassembler::new();
    let mut done = None;
    for i in [1usize, 2, 0] {
        let TitansEvt::SyncChunk { sync_id, chunk_idx, chunk_count, data } = &wire[i] else { panic!("not a chunk") };
        let r = ra.push(*sync_id, *chunk_idx, *chunk_count, data).unwrap();
        if i == 0 { done = r } else { assert!(r.is_none()) }
    }
    assert_eq!(done.as_deref(), Some(payload.as_slice()));
    let empty = split_sync_chunks(1, &[]).unwrap();
    assert!(empty.len() == 1 && matches!(empty[0], TitansEvt::SyncChunk { data: ref d, .. } if d.is_empty()));
    assert!(split_sync_chunks(1, &vec![0u8; MAX_SYNC_BYTES + 1]).is_err());
    let TitansEvt::SyncChunk { sync_id, chunk_idx, chunk_count, data } = &wire[0] else { panic!() };
    let mut dup = SyncReassembler::new();
    assert!(dup.push(*sync_id, *chunk_idx, *chunk_count, data).unwrap().is_none());
    mal(dup.push(*sync_id, *chunk_idx, *chunk_count, data));
    let mut mismatch = SyncReassembler::new();
    assert!(mismatch.push(9, 0, 3, data).unwrap().is_none());
    mal(mismatch.push(10, 1, 3, data)); mal(mismatch.push(9, 1, 4, data));
    let mut over = SyncReassembler::new();
    mal(over.push(1, 0, 33, &[0])); mal(over.push(1, 0, 2, &[0; SYNC_CHUNK_MAX_DATA + 1]));
    let mut bytes = SyncReassembler::new();
    for i in 0..28u16 { let r = bytes.push(1, i, 32, &[0u8; SYNC_CHUNK_MAX_DATA]); assert_eq!(r.is_err(), i == 27, "cap at chunk {i}"); }
}

#[test]
fn unknown_version_kind_and_parse_client_never_drops() {
    assert_eq!(decode_client(&[2, 0]), Err(TitansDecodeErr::UnknownVersion));
    assert_eq!(decode_server(&[0, 0]), Err(TitansDecodeErr::UnknownVersion));
    assert_eq!(decode_client(&[TITANS_PROTO_VERSION, 16]), Err(TitansDecodeErr::UnknownKind));
    assert_eq!(decode_server(&[TITANS_PROTO_VERSION, 26]), Err(TitansDecodeErr::UnknownKind));
    for raw in [vec![2, 0], vec![TITANS_PROTO_VERSION, 99], vec![TITANS_PROTO_VERSION, 1, 0], vec![]] { assert!(matches!(parse_client(C_TITANS, &raw), Some(CMsg::Titans(_))), "0xB0 must never drop: {raw:?}"); }
    let mut frame = Vec::new();
    put_client(&mut frame, &CMsg::Titans(vec![TITANS_PROTO_VERSION, 99]));
    assert!(frame[2] == C_TITANS && matches!(parse_client(C_TITANS, &frame[3..]), Some(CMsg::Titans(_))));
}

#[test]
fn malformed_payloads_fail_closed() {
    for bad in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        let mut raw = vec![TITANS_PROTO_VERSION, 1];
        raw.extend_from_slice(&bad.to_le_bytes()); raw.extend_from_slice(&0.0f64.to_le_bytes());
        mal(decode_client(&raw));
        let mut evt = cast_badge(""); evt[3..11].copy_from_slice(&bad.to_le_bytes());
        mal(decode_server(&evt));
    }
    let mut huge = vec![TITANS_PROTO_VERSION, 4]; huge.extend_from_slice(&(MAX_TOGGLES as u16 + 1).to_le_bytes());
    mal(decode_client(&huge));
    mal(decode_client(&[TITANS_PROTO_VERSION, 4, 1, 0]));
    mal(decode_client(&encode_client(&TitansCmd::Chat { text: "a".repeat(121) })));
    mal(decode_client(&encode_client(&TitansCmd::Chat { text: "hi\nthere".into() })));
    mal(decode_client(&encode_client(&TitansCmd::Chat { text: String::new() })));
    mal(decode_client(&[TITANS_PROTO_VERSION, 10, 2, 0xFF, 0xFE]));
    mal(decode_client(&encode_client(&TitansCmd::Sync { call_sign: "a".repeat(17) })));
    mal(decode_client(&encode_client(&TitansCmd::Sync { call_sign: "bad!".into() })));
    let chunk = |i: u16, c: u16, n: u16| { let mut v = vec![TITANS_PROTO_VERSION, 0, 0, 0, 0, 0]; v.extend_from_slice(&i.to_le_bytes()); v.extend_from_slice(&c.to_le_bytes()); v.extend_from_slice(&n.to_le_bytes()); v };
    for (i, c, n) in [(0, 0, 0), (1, 1, 0), (0, 1, 1201)] { mal(decode_server(&chunk(i, c, n))); }
    let mut fs = encode_server(&TitansEvt::FightStart { seed: 0, h: 1.0, fill: 1.0, drain: 1.0, sc: 1.0, rs: 1.0, style: 0, max_ticks: 1, is_titan: 0, titan_id: 0xFF, species_id: 0, phases: vec![], pause_on_phase_change: 0 });
    let k = fs.len() - 2; fs[k] = 9; mal(decode_server(&fs));
    mal(decode_server(&encode_server(&TitansEvt::CrateReveal { tier: 0, price_cents: 0, cards: vec![], cash_cents: 0 })));
    mal(decode_server(&encode_server(&TitansEvt::TideGlance { period: 0, total_slips: 0, split: vec![GlanceSplit { atoll: 0, count: 0, percent: 0 }; 17], as_of_tick: 0 })));
    for bad in ["bad\n".to_string(), "b".repeat(121)] {
        mal(decode_server(&cast_badge(&bad)));
        mal(decode_server(&encode_server(&tag_result(&bad))));
        mal(decode_server(&encode_server(&TitansEvt::Chat { from_id: 0, voice: bad, text: "ok".into(), tick: 0 })));
    }
    mal(decode_server(&encode_server(&TitansEvt::Chat { from_id: 0, voice: "Ada".into(), text: "x".repeat(121), tick: 0 })));
    let raw = encode_client(&TitansCmd::Cast { x: 1.0, y: 2.0 });
    mal(decode_client(&raw[..raw.len() - 1]));
    let mut trailing = raw.clone(); trailing.push(0);
    mal(decode_client(&trailing));
    let evt = encode_server(&TitansEvt::Nibble);
    let mut trailing = evt.clone(); trailing.push(0);
    mal(decode_server(&trailing));
    mal(decode_server(&evt[..1]));
    mal(decode_server(&[TITANS_PROTO_VERSION, 22, 0, 17, 0]));
    for atoll in [16u8, 255] { mal(decode_server(&encode_server(&TitansEvt::StationDiscovered { atoll, period: 0, bonus_cents: 1500, cash_cents: 1500 }))); }
    let peer = |call_sign: &str, titan_id: u8, band: u8, atoll: u8| TitansEvt::TitanTaggedPeer { from_id: 7, call_sign: call_sign.into(), titan_id, band, weight_hundredths: 1, atoll, period: 0 };
    for (call_sign, titan_id, band, atoll) in [("bad!", 0, 0, 0), ("bad\n", 0, 0, 0), ("Ada", 6, 0, 0), ("Ada", 0, 3, 0), ("Ada", 0, 0, 16)] { mal(decode_server(&encode_server(&peer(call_sign, titan_id, band, atoll)))); }
    mal(decode_server(&encode_server(&peer(&"a".repeat(17), 0, 0, 0))));
    let st = |entries: Vec<StandingEntry>| TitansEvt::Standings { entries, your_rank: 1, total_wardens: 1 };
    let entry = |call_sign: &str, rank_index: u8| StandingEntry { call_sign: call_sign.into(), rank_index, stamps: 1, points: 1, best_titan_wh: 0 };
    mal(decode_server(&encode_server(&st(vec![entry("Ada", 0); 6]))));
    mal(decode_server(&encode_server(&st(vec![entry("Ada", 8)]))));
    mal(decode_server(&encode_server(&st(vec![entry("bad!", 0)]))));
    mal(decode_server(&encode_server(&st(vec![entry("bad\n", 0)]))));
    mal(decode_server(&encode_server(&st(vec![entry(&"a".repeat(17), 0)]))));
    for (entries, your_rank, total_wardens) in [(vec![], 1u16, 0u16), (vec![entry("Ada", 0)], 3, 2), (vec![], 0, 1), (vec![entry("Ada", 0), entry("Bo", 0)], 1, 1)] {
        mal(decode_server(&encode_server(&TitansEvt::Standings { entries, your_rank, total_wardens }))); }
}
