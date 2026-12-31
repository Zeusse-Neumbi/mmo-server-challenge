//! M2a tests: gameplay flag, sparse allocation, chunked SYNC and core hooks.
use super::sync::decode_snapshot; use super::{HoldFish, TitansCast, TitansFight};
use crate::game::tests::peer; use crate::game::row_buckets::{aoi_mode, AoiMode};
use crate::game::types::{resolve_gameplay, GameplayMode, TICK_HZ}; use crate::game::World;
use tide::archipelago::archipelago_map; use tide::map::TerrainMap;
use tide::proto::{for_each_frame, CMsg, Put, S_RESULT, S_TITANS};
use tide::titans::proto::{decode_server, encode_client, SyncReassembler, TitansCmd, TitansDecodeErr, TitansEvt, TitansReject};
fn titans_frames(buf: &[u8]) -> Vec<Vec<u8>> {
    let (mut p, mut out) = (0usize, Vec::new());
    while p + 2 <= buf.len() { let n = u16::from_le_bytes([buf[p], buf[p + 1]]) as usize; assert!(p + 2 + n <= buf.len(), "truncated frame"); if buf[p + 2] == S_TITANS { assert!(n + 2 <= tide::udp::REL_MAX, "S_TITANS frame {n} > REL_MAX"); out.push(buf[p + 3..p + 2 + n].to_vec()); } p += 2 + n; }
    assert_eq!(p, buf.len(), "stray bytes"); out
}
fn sync_frames(w: &mut World, slot: usize, call: &str) -> Vec<Vec<u8>> {
    w.views[slot].events.clear(); w.handle(slot, CMsg::Titans(encode_client(&TitansCmd::Sync { call_sign: call.into() })));
    let f = titans_frames(&w.views[slot].events); assert!(!f.is_empty(), "SYNC emits fragments"); f
}
fn reassemble(frames: &[Vec<u8>]) -> Vec<u8> {
    let (mut ra, mut out) = (SyncReassembler::new(), None);
    for f in frames { let TitansEvt::SyncChunk { sync_id, chunk_idx, chunk_count, data } = decode_server(f).expect("decode chunk") else { panic!("not SyncChunk") }; let r = ra.push(sync_id, chunk_idx, chunk_count, &data).unwrap(); if r.is_some() { out = r; } }
    out.expect("complete snapshot")
}
fn world_titans() -> (World, usize) {
    let mut w = World::new_seeded(1, archipelago_map()); w.enable_titans(7);
    let slot = w.alive.len(); w.add_player(1000, peer(), "Tester"); w.xs[slot] = 500.0; w.ys[slot] = 500.0; (w, slot)
}
#[test]
fn gameplay_flag_resolution() {
    assert_eq!(resolve_gameplay(None), GameplayMode::Tidepool); assert_eq!(resolve_gameplay(Some("tidepool")), GameplayMode::Tidepool);
    assert_eq!(resolve_gameplay(Some("bogus")), GameplayMode::Tidepool); assert_eq!(resolve_gameplay(Some("titans")), GameplayMode::Titans);
}
#[test]
fn default_tidepool_ignores_titans_and_emits_nothing() {
    assert_eq!(resolve_gameplay(None), GameplayMode::Tidepool);
    let mut w = World::new_seeded_mode(1, TerrainMap::open(), resolve_gameplay(None)); assert!(w.titans.is_none(), "default gameplay is Tidepool");
    let slot = w.alive.len(); w.add_player(1000, peer(), "p"); w.views[slot].events.clear();
    w.handle(slot, CMsg::Titans(encode_client(&TitansCmd::Sync { call_sign: "Ada".into() })));
    assert!(w.titans.is_none() && w.views[slot].events.is_empty(), "C_TITANS ignored in Tidepool");
}
#[test]
fn bots_under_titans_allocate_no_state_or_bytes() {
    let mut w = World::new_seeded(1, TerrainMap::open()); w.enable_titans(7);
    for i in 0..100 { w.add_player(2000 + i as u32, peer(), &format!("b{i}")); }
    let tw = w.titans.as_ref().unwrap(); assert!(tw.players.is_empty() && tw.player_bits.is_empty(), "0 TitansPlayer allocations, 0 player_bits bytes");
    for v in &mut w.views { v.events.clear(); } w.bcast.clear();
    for _ in 0..5 {
        w.simulate(); let tw = w.titans.as_ref().unwrap(); assert!(tw.players.is_empty() && tw.player_bits.is_empty());
        for v in &w.views { assert!(titans_frames(&v.events).is_empty()); } assert!(titans_frames(&w.bcast).is_empty()); w.end_tick();
    }
}
#[test]
fn sync_chunks_actor_only_round_trip_and_multichunk() {
    let (mut w, slot) = world_titans(); let other = w.alive.len(); w.add_player(1001, peer(), "Other");
    w.xs[other] = 510.0; w.ys[other] = 500.0; w.views[other].events.clear();
    { let tw = w.titans.as_mut().unwrap(); tw.hotspot.x = 500.0; tw.hotspot.y = 500.0; }
    w.encode_and_grid(); assert!(w.titans.as_ref().unwrap().players.is_empty());
    let first = sync_frames(&mut w, slot, "Ada"); assert!(w.titans.as_ref().unwrap().players.contains_key(&slot) && w.titans.as_ref().unwrap().has_player(slot), "SYNC lazily allocates");
    let snap = decode_snapshot(&reassemble(&first)).expect("snapshot decodes");
    assert_eq!((snap.call_sign.as_str(), snap.cash_cents, snap.wake_crowd), ("Ada", 0, 2), "grid wake_crowd");
    assert!(titans_frames(&w.views[other].events).is_empty(), "peer must see no S_TITANS"); assert!(titans_frames(&w.bcast).is_empty(), "broadcast must see no S_TITANS");
    assert_eq!(decode_server(&sync_frames(&mut w, slot, "Ada")[0]).unwrap(), TitansEvt::Reject { cmd_kind: 0, reason: TitansReject::Rate, message: String::new() });
    w.tick += TICK_HZ; w.titans.as_mut().unwrap().players.get_mut(&slot).unwrap().hold = vec![HoldFish { species_id: 1, weight_hundredths: 1234, band: 0, value_cents: 55 }; 30];
    let many = sync_frames(&mut w, slot, "Ada"); assert!(many.len() > 1, "snapshot splits into multiple chunks");
    let (mut sid, mut idxs) = (None, Vec::new());
    for f in &many { let TitansEvt::SyncChunk { sync_id, chunk_idx, chunk_count, .. } = decode_server(f).unwrap() else { panic!("not chunk") }; assert!(sid.replace(sync_id).map_or(true, |old| old == sync_id), "shared sync_id"); assert_eq!(chunk_count as usize, many.len()); idxs.push(chunk_idx); }
    assert_eq!(idxs, (0..many.len() as u16).collect::<Vec<_>>(), "ascending chunk_idx");
    let raw = reassemble(&many); assert!(raw.len() > 1200, "raw snapshot len {} <= 1200", raw.len());
    assert_eq!(decode_snapshot(&raw).unwrap().call_sign, "Ada"); assert_eq!(w.titans.as_ref().unwrap().players.len(), 1);
}
#[test]
fn snapshot_decoder_fails_closed() {
    let (mut w, slot) = world_titans(); let raw = reassemble(&sync_frames(&mut w, slot, "Ada"));
    let mut bad = raw.clone(); bad[0] = 2; assert!(matches!(decode_snapshot(&bad), Err(TitansDecodeErr::UnknownVersion)));
    let mut bad = raw.clone(); bad.push(0); assert!(matches!(decode_snapshot(&bad), Err(TitansDecodeErr::Malformed)));
    let mut bad = raw.clone(); bad[14..22].copy_from_slice(&f64::NAN.to_le_bytes()); assert!(matches!(decode_snapshot(&bad), Err(TitansDecodeErr::Malformed)));
    let mut b = Vec::new();
    b.u8(1).u32(0).u32(0).u32(0).u8(0).f64(0.0).f64(0.0).u8(0).f64(0.0).u8(0).u16(0).u32(0)
        .str("").f64(0.0).f64(0.0).f64(0.0).f64(0.0).u8(0).u8(0).u8(0).u64(0).u32(0).u32(0).u8(0).u16(0).u16(0).u8(0);
    for _ in 0..12 { b.f64(0.0); } b.u16(31); assert!(matches!(decode_snapshot(&b), Err(TitansDecodeErr::Malformed)));
}
#[test]
fn core_use_results_and_snapshot_reflects_it() {
    let (mut w, slot) = world_titans(); w.tick = 10; w.views[slot].events.clear(); w.handle(slot, CMsg::Use { seq: 3 });
    let mut saw = false; let _ = for_each_frame(&w.views[slot].events, |op, _| { if op == S_RESULT { saw = true; } true }); assert!(saw, "core USE replies S_RESULT");
    let cp = w.players[slot].as_ref().unwrap(); let (cash, ready) = (cp.cents, 10 + tide::core::core().use_.cooldown_ticks); assert!(cash > 0 && cp.last_use == Some(10));
    let snap = decode_snapshot(&reassemble(&sync_frames(&mut w, slot, ""))).unwrap();
    assert_eq!((snap.cash_cents, snap.dredge_ready_tick), (cash, ready)); assert_eq!(snap.call_sign, "Tester", "empty call_sign defaults to core name");
}
#[test]
fn core_move_and_layer_cancel_titans_actions_and_remove_cleans_up() {
    let (mut w, slot) = world_titans(); sync_frames(&mut w, slot, "Ada");
    let set_state = |w: &mut World, cast: Option<TitansCast>, fight: Option<TitansFight>| {
        let tp = w.titans.as_mut().unwrap().players.get_mut(&slot).unwrap(); tp.cast = cast; tp.fight = fight;
    };
    assert!(w.titans.as_ref().unwrap().has_player(slot));
    set_state(&mut w, Some(TitansCast { kind: 1, titan_id: 2, ..Default::default() }), None);
    w.views[slot].events.clear(); w.handle(slot, CMsg::Move { seq: 1, dx: 0.0, dy: 0.0 }); assert!(w.titans.as_ref().unwrap().players[&slot].cast.is_some(), "zero move keeps line");
    w.handle(slot, CMsg::Move { seq: 2, dx: 1.0, dy: 0.0 });
    assert!(w.titans.as_ref().unwrap().players[&slot].cast.is_none() && w.titans.as_ref().unwrap().has_player(slot));
    let evs: Vec<_> = titans_frames(&w.views[slot].events).iter().map(|f| decode_server(f).unwrap()).collect();
    assert_eq!(evs, vec![TitansEvt::ReelIn { reason: 0, titan_id: 2 }]);
    set_state(&mut w, None, Some(TitansFight { is_titan: 1, titan_id: 3, period: 5, ..Default::default() }));
    w.views[slot].events.clear(); w.on_layer(slot, 1); assert_eq!(w.layers[slot], 1);
    assert!(w.titans.as_ref().unwrap().players[&slot].fight.is_none() && w.titans.as_ref().unwrap().has_player(slot));
    let evs: Vec<_> = titans_frames(&w.views[slot].events).iter().map(|f| decode_server(f).unwrap()).collect();
    assert_eq!(evs, vec![TitansEvt::Escaped { kind: 1, reason: 0, titan_id: 3, period: 5, ticks: 0 }]);
    set_state(&mut w, None, Some(TitansFight { is_titan: 1, titan_id: 3, period: 5, ..Default::default() }));
    w.remove_player(slot); let tw = w.titans.as_ref().unwrap(); assert!(!tw.players.contains_key(&slot) && !tw.has_player(slot) && !tw.player_bits.is_empty());
}
#[test]
fn unknown_or_malformed_frames_never_disconnect_or_allocate() {
    let (mut w, slot) = world_titans(); w.views[slot].events.clear();
    w.handle(slot, CMsg::Titans(vec![2, 0])); w.handle(slot, CMsg::Titans(vec![1, 99]));
    assert!(w.titans.as_ref().unwrap().players.is_empty(), "unknown never allocates"); assert!(w.players[slot].is_some(), "connection stays alive"); assert!(w.views[slot].events.is_empty(), "unknown ignored silently");
    w.handle(slot, CMsg::Titans(vec![1, 1, 0]));
    assert!(w.titans.as_ref().unwrap().players.is_empty() && w.players[slot].is_some(), "malformed never allocates or drops");
    let frames = titans_frames(&w.views[slot].events); assert_eq!(frames.len(), 1);
    assert_eq!(decode_server(&frames[0]).unwrap(), TitansEvt::Reject { cmd_kind: 0xFF, reason: TitansReject::BadInput, message: String::new() });
    w.views[slot].events.clear(); w.handle(slot, CMsg::Titans(encode_client(&TitansCmd::ReelIn)));
    assert!(w.titans.as_ref().unwrap().players.is_empty());
    let f = titans_frames(&w.views[slot].events); assert_eq!(decode_server(&f[0]).unwrap(), TitansEvt::Reject { cmd_kind: 2, reason: TitansReject::BadState, message: String::new() });
    assert!(w.titans.as_ref().unwrap().players.is_empty(), "unallocated REEL_IN rejects without allocating");
}
#[test]
fn chord_wake_crowd_stations_and_hotspot_pruning() {
    let mut w = World::new_seeded_mode(1, archipelago_map(), GameplayMode::Titans); w.udp = true;
    let slot = w.alive.len(); w.add_player(1000, peer(), "Tester"); w.xs[slot] = 500.0; w.ys[slot] = 500.0;
    for i in 0..11u32 { let s = w.alive.len(); w.add_player(2000 + i, peer(), "p"); w.xs[s] = 520.0 + i as f32; w.ys[s] = 500.0; }
    let out = w.alive.len(); w.add_player(3000, peer(), "p"); w.xs[out] = 900.0; w.ys[out] = 500.0;
    { let tw = w.titans.as_mut().unwrap(); tw.hotspot.x = 500.0; tw.hotspot.y = 500.0; }
    w.encode_and_grid(); if aoi_mode() == AoiMode::Chord { assert!(w.grid.dirty.is_empty(), "chord grid leaves dirty empty"); }
    let snap = decode_snapshot(&reassemble(&sync_frames(&mut w, slot, "Ada"))).unwrap(); assert_eq!(snap.wake_crowd, 12, "chord wake crowd exact");
    let atoll = tide::archipelago::nearest_atoll(500.0, 500.0).0; let tp = w.titans.as_ref().unwrap().players.get(&slot).unwrap();
    assert!(!tp.stations_visited[atoll], "stationary docked Sync leaves station unvisited");
    w.dirs[slot] = (1.0, 0.0); w.tick = 1; w.views[slot].events.clear(); w.simulate_titans();
    let disc = titans_frames(&w.views[slot].events); assert_eq!(disc.len(), 1);
    assert_eq!(decode_server(&disc[0]).unwrap(), TitansEvt::StationDiscovered { atoll: atoll as u8, period: 0, bonus_cents: 1500, cash_cents: 1500 });
    assert_eq!(w.players[slot].as_ref().unwrap().cents, 1500); w.dirs[slot] = (0.0, 0.0);
    w.titans.as_mut().unwrap().players.get_mut(&slot).unwrap().tidebook.hotspots.insert(0, tide::titans::clock::Hotspot::at(500.0, 500.0));
    w.tick = 15 * 1200; let snap2 = decode_snapshot(&reassemble(&sync_frames(&mut w, slot, "Ada"))).unwrap();
    let tp = w.titans.as_ref().unwrap().players.get(&slot).unwrap();
    assert!(tp.stations_visited[atoll] && tp.stations_visited_tide[atoll] == 0, "Sync snapshot preserves discovered station");
    let tb = &tp.tidebook;
    assert_eq!(snap2.period, 15); assert!(!tb.hotspots.contains_key(&0) && tb.hotspots.contains_key(&15), "hotspots pruned to recent periods");
}
