//! M2c tests: Quartermaster, crates, nearby radio chat and Tidebook lifecycle.
use super::HoldFish;
use crate::game::tests::peer;
use crate::game::types::{GameplayMode, World};
use tide::archipelago::{archipelago_map, ATOLLS};
use tide::map::TerrainMap;
use tide::proto::{CMsg, S_TITANS};
use tide::titans::clock::{Hotspot, PERIOD_TICKS};
use tide::titans::data::titans_data;
use tide::titans::proto::{decode_server, encode_client, TitansCmd, TitansEvt, TitansReject};
use tide::titans::tidebook::{candidates, Candidate};
fn titan_frames(buf: &[u8]) -> Vec<Vec<u8>> { let (mut p, mut out) = (0usize, Vec::new()); while p + 2 <= buf.len() { let n = u16::from_le_bytes([buf[p], buf[p + 1]]) as usize; if buf[p + 2] == S_TITANS { out.push(buf[p + 3..p + 2 + n].to_vec()); } p += 2 + n; } out }
fn evs(w: &World, slot: usize) -> Vec<TitansEvt> { titan_frames(&w.views[slot].events).into_iter().map(|f| decode_server(&f).unwrap()).collect() }
fn send(w: &mut World, slot: usize, cmd: TitansCmd) -> Vec<TitansEvt> { w.views[slot].events.clear(); w.handle(slot, CMsg::Titans(encode_client(&cmd))); evs(w, slot) }
fn rej(cmd: u8, reason: TitansReject) -> TitansEvt { TitansEvt::Reject { cmd_kind: cmd, reason, message: String::new() } }
fn world_map(map: TerrainMap) -> (World, usize) { let mut w = World::new_seeded_mode(1, map, GameplayMode::Titans); let s = w.alive.len(); w.add_player(1000, peer(), "Tester"); w.xs[s] = 500.0; w.ys[s] = 500.0; w.views[s].events.clear(); (w, s) }
fn world_t() -> (World, usize) { world_map(archipelago_map()) }
fn add(w: &mut World, conn: u32, name: &str) -> usize { let s = w.alive.len(); w.add_player(conn, peer(), name); s }
fn dock(w: &mut World, s: usize, a: usize) { w.xs[s] = ATOLLS[a].1 as f32; w.ys[s] = ATOLLS[a].2 as f32; }
fn cur_cands(w: &World, p: u32) -> Vec<Candidate> { let h = w.titans.as_ref().unwrap().hotspot_history[&p]; candidates(h.x, h.y) }
fn clear_all(w: &mut World) { for v in &mut w.views { v.events.clear(); } w.bcast.clear(); }
#[test] fn sell_requires_dock_and_nonempty_hold() {
    let (mut w, s) = world_t(); w.xs[s] = 0.0; w.ys[s] = 0.0;
    assert_eq!(send(&mut w, s, TitansCmd::Sell), vec![rej(6, TitansReject::NotAtTown)]);
    dock(&mut w, s, 0); assert_eq!(send(&mut w, s, TitansCmd::Sell), vec![rej(6, TitansReject::Empty)]);
    let fish = HoldFish { species_id: 1, weight_hundredths: 100, band: 0, value_cents: 40 };
    w.titans.as_mut().unwrap().players.get_mut(&s).unwrap().hold = vec![fish.clone(), fish];
    assert_eq!(send(&mut w, s, TitansCmd::Sell), vec![TitansEvt::Sell { count: 2, total_cents: 80, cash_cents: 80 }]);
    assert_eq!(w.players[s].as_ref().unwrap().cents, 80); assert!(w.titans.as_ref().unwrap().players[&s].hold.is_empty());
}
#[test] fn buy_launch_gates_and_unlocks_layers() {
    let mut map = TerrainMap::from_cells(vec![7u8; archipelago_map().cells.len()]).with_layers(0b0011, 0b0010); map.layers = 2;
    let (mut w, s) = world_map(map); w.xs[s] = 0.0; w.ys[s] = 0.0;
    assert_eq!(send(&mut w, s, TitansCmd::BuyLaunch { level: 1 }), vec![rej(7, TitansReject::NotAtTown)]);
    dock(&mut w, s, 0); assert_eq!(send(&mut w, s, TitansCmd::BuyLaunch { level: 5 }), vec![rej(7, TitansReject::BadInput)]);
    assert_eq!(send(&mut w, s, TitansCmd::BuyLaunch { level: 0 }), vec![rej(7, TitansReject::AlreadyOwned)]);
    assert_eq!(send(&mut w, s, TitansCmd::BuyLaunch { level: 2 }), vec![rej(7, TitansReject::NeedBoat)]);
    assert_eq!(send(&mut w, s, TitansCmd::BuyLaunch { level: 1 }), vec![rej(7, TitansReject::NoMoney)]);
    w.views[s].events.clear(); w.on_layer(s, 2); assert_eq!(w.layers[s], 0, "layer 2 locked before launch");
    w.players[s].as_mut().unwrap().cents = 10000;
    assert_eq!(send(&mut w, s, TitansCmd::BuyLaunch { level: 1 }), vec![TitansEvt::Bought { kind: 0, level: 1, price_cents: 10000, cash_cents: 0, hold_cap: 15, launch_level: 1 }]);
    let p = w.players[s].as_ref().unwrap(); assert_eq!((p.cents, p.boat_level, w.boat_lv[s]), (0, 1, 1));
    assert_eq!(tide::proto::state_vessel(w.states[s]), 1, "vessel bits sync"); w.on_layer(s, 2); assert_eq!(w.layers[s], 2, "bought launch unlocks next layer");
}
#[test] fn crate_gating_reveal_pick_pity_and_soldout() {
    let (mut w, s) = world_t(); w.xs[s] = 0.0; w.ys[s] = 0.0;
    assert_eq!(send(&mut w, s, TitansCmd::OpenCrate { tier: 0 }), vec![rej(8, TitansReject::NotAtTown)]);
    dock(&mut w, s, 0); assert_eq!(send(&mut w, s, TitansCmd::OpenCrate { tier: 7 }), vec![rej(8, TitansReject::BadInput)]);
    assert_eq!(send(&mut w, s, TitansCmd::OpenCrate { tier: 1 }), vec![rej(8, TitansReject::NeedBoat)]);
    assert_eq!(send(&mut w, s, TitansCmd::OpenCrate { tier: 0 }), vec![rej(8, TitansReject::NoMoney)]);
    assert_eq!(send(&mut w, s, TitansCmd::PickCrate { index: 0 }), vec![rej(9, TitansReject::BadState)]);
    w.players[s].as_mut().unwrap().cents = 5000;
    let rev = send(&mut w, s, TitansCmd::OpenCrate { tier: 0 });
    let TitansEvt::CrateReveal { tier, price_cents, cards, cash_cents } = &rev[0] else { panic!("{rev:?}") };
    assert_eq!((*tier, *price_cents, cards.len(), *cash_cents), (0, 1000, 3, 4000));
    assert_eq!(cards.iter().map(|c| c.index).collect::<Vec<_>>(), vec![0, 1, 2]);
    assert_eq!(cards.iter().map(|c| c.stat).collect::<std::collections::HashSet<_>>().len(), 3);
    assert_eq!(send(&mut w, s, TitansCmd::OpenCrate { tier: 0 }), vec![rej(8, TitansReject::PendingBox)]);
    assert_eq!(send(&mut w, s, TitansCmd::PickCrate { index: 3 }), vec![rej(9, TitansReject::BadInput)]);
    let kept = send(&mut w, s, TitansCmd::PickCrate { index: 1 });
    let TitansEvt::CrateKept { index, stat, rarity, boost, eff, stats, .. } = &kept[0] else { panic!("{kept:?}") };
    let card = &cards[1]; assert_eq!((*index, card.stat, card.rarity, card.boost), (1, *stat, *rarity, *boost));
    let tp = w.titans.as_ref().unwrap().players.get(&s).unwrap(); assert!(tp.crates.pending_pick.is_none() && tp.stats == *stats && tp.eff == *eff);
    assert_eq!(send(&mut w, s, TitansCmd::PickCrate { index: 0 }), vec![rej(9, TitansReject::BadState)]);
    w.tick = titans_data().gameplay.world.phase_ticks.open_end; assert_eq!(send(&mut w, s, TitansCmd::OpenCrate { tier: 0 }), vec![rej(8, TitansReject::Locked)]);
    w.tick = 0; w.players[s].as_mut().unwrap().cents = 1_000_000;
    { let cr = &mut w.titans.as_mut().unwrap().players.get_mut(&s).unwrap().crates; cr.bought[0] = 20; cr.since_epic[0] = 0; }
    assert_eq!(send(&mut w, s, TitansCmd::OpenCrate { tier: 0 }), vec![rej(8, TitansReject::SoldOut)]);
    { let cr = &mut w.titans.as_mut().unwrap().players.get_mut(&s).unwrap().crates; cr.bought[0] = 1; cr.since_epic[0] = 9; }
    let pity = send(&mut w, s, TitansCmd::OpenCrate { tier: 0 }); let TitansEvt::CrateReveal { cards, .. } = &pity[0] else { panic!("{pity:?}") };
    assert!(cards.iter().any(|c| c.rarity >= 2), "10th crate since Epic pity floor");
    assert_eq!(w.titans.as_ref().unwrap().players[&s].crates.since_epic[0], 0);
}
#[test] fn tide_sign_replace_tear_and_lock_boundaries() {
    let (mut w, s) = world_t(); let cands = cur_cands(&w, 0); let a = cands[0].atoll as u8;
    let b = cands.iter().find(|c| c.atoll as u8 != a).map(|c| c.atoll as u8).unwrap_or(a);
    let ev = send(&mut w, s, TitansCmd::TideSign { atoll: a, stake: 2 });
    let TitansEvt::TideSigned { period, atoll, stake, stake_tenths, balance_tenths, .. } = &ev[0] else { panic!("{ev:?}") };
    assert_eq!((*period, *atoll, *stake, *stake_tenths, *balance_tenths), (0, a, 2, 20, 180));
    let ev = send(&mut w, s, TitansCmd::TideSign { atoll: b, stake: 3 });
    let TitansEvt::TideSigned { atoll, stake_tenths, balance_tenths, .. } = &ev[0] else { panic!("{ev:?}") };
    assert_eq!((*atoll, *stake_tenths, *balance_tenths), (b, 30, 170), "replace refunds old escrow");
    assert_eq!(send(&mut w, s, TitansCmd::TideTear), vec![TitansEvt::TideTorn { period: 0, refund_tenths: 30, balance_tenths: 200 }]);
    assert_eq!(send(&mut w, s, TitansCmd::TideTear), vec![rej(13, TitansReject::NoSlip)]);
    send(&mut w, s, TitansCmd::TideSign { atoll: a, stake: 1 });
    w.tick = 1000; w.views[s].events.clear(); w.simulate_titans();
    assert_eq!(evs(&w, s), vec![TitansEvt::TideLocked { period: 0, had_slip: 1, atoll: a, stake: 1 }]);
    w.views[s].events.clear(); w.simulate_titans(); assert!(evs(&w, s).is_empty(), "lock once per period");
    assert_eq!(send(&mut w, s, TitansCmd::TideSign { atoll: a, stake: 1 }), vec![rej(12, TitansReject::Locked)]);
    assert_eq!(send(&mut w, s, TitansCmd::TideTear), vec![rej(13, TitansReject::Locked)]);
    let (mut w2, s2) = world_t(); send(&mut w2, s2, TitansCmd::TideGlance);
    w2.tick = 1000; w2.views[s2].events.clear(); w2.simulate_titans();
    assert_eq!(evs(&w2, s2), vec![TitansEvt::TideLocked { period: 0, had_slip: 0, atoll: 0xFF, stake: 0 }]);
}
#[test] fn tide_turn_settle_win_session_idempotent_and_no_future_hotspot() {
    let (mut w, s) = world_t(); let cands = cur_cands(&w, 0); let a = cands[0].atoll as u8;
    let ev = send(&mut w, s, TitansCmd::TideSign { atoll: a, stake: 10 });
    let TitansEvt::TideSigned { returns_tenths, multiplier, .. } = ev[0] else { panic!("{ev:?}") };
    w.tick = PERIOD_TICKS as u32; w.views[s].events.clear(); w.simulate_titans();
    { let tp = w.titans.as_ref().unwrap().players.get(&s).unwrap(); assert!(tp.tidebook.slip.is_none() && tp.tidebook.unsettled.contains_key(&0) && tp.tide_session.settled == 0); }
    w.titans.as_mut().unwrap().hotspot_history.insert(1, Hotspot::at(ATOLLS[a as usize].1, ATOLLS[a as usize].2));
    let res = send(&mut w, s, TitansCmd::TideSettle { period: 0 }); let want_bal = 100 + returns_tenths as u64;
    assert_eq!(res, vec![TitansEvt::TideResult { period: 0, had_slip: 1, outcome: 1, pick_atoll: a, new_atoll: a, stake: 10, stake_tenths: 100, return_tenths: returns_tenths, balance_tenths: want_bal, courtesy: 0, courtesy_tenths: 0, credit_tenths: returns_tenths }]);
    let tp = w.titans.as_ref().unwrap().players.get(&s).unwrap(); let ss = &tp.tide_session;
    assert_eq!((ss.settled, ss.staked_chits, ss.wins, ss.losses, ss.streak, ss.best_streak, ss.net_tenths), (1, 10, 1, 0, 1, 1, returns_tenths as i64 - 100));
    assert_eq!(ss.landing_book[a as usize], 1); assert_eq!(ss.best_call.as_ref().map(|b| (b.atoll, b.multiplier)), Some((a, multiplier)));
    assert_eq!(send(&mut w, s, TitansCmd::TideSettle { period: 0 }), res);
    assert_eq!(send(&mut w, s, TitansCmd::TideSettle { period: 1 }), res, "new-period alias cached retry");
    let tp = w.titans.as_ref().unwrap().players.get(&s).unwrap();
    assert_eq!((tp.tidebook.balance_tenths, tp.tide_session.settled, tp.tide_session.wins), (want_bal, 1, 1), "no double count");
    assert!(w.titans.as_ref().unwrap().hotspot_history.keys().all(|&p| p <= 1), "no future hotspot");
    assert!(tp.tidebook.hotspots.keys().all(|&p| p <= 1), "no future hotspot leaked to tidebook");
}
#[test] fn tide_settle_lose_courtesy_alias_and_void() {
    let (mut w, s) = world_t(); let cands = cur_cands(&w, 0); let a = cands[0].atoll as u8;
    send(&mut w, s, TitansCmd::TideSign { atoll: a, stake: 20 });
    w.tick = PERIOD_TICKS as u32; w.views[s].events.clear(); w.simulate_titans();
    let b = cands.iter().find(|c| c.atoll as u8 != a).unwrap().atoll as u8;
    w.titans.as_mut().unwrap().hotspot_history.insert(1, Hotspot::at(ATOLLS[b as usize].1, ATOLLS[b as usize].2));
    let res = send(&mut w, s, TitansCmd::TideSettle { period: 1 });
    assert_eq!(res, vec![TitansEvt::TideResult { period: 0, had_slip: 1, outcome: 2, pick_atoll: a, new_atoll: b, stake: 20, stake_tenths: 200, return_tenths: 0, balance_tenths: 10, courtesy: 1, courtesy_tenths: 10, credit_tenths: 10 }]);
    let ss = &w.titans.as_ref().unwrap().players.get(&s).unwrap().tide_session;
    assert_eq!((ss.settled, ss.staked_chits, ss.wins, ss.losses, ss.streak, ss.best_streak, ss.net_tenths), (1, 20, 0, 1, 0, 0, -190)); assert!(ss.best_call.is_none());
    assert_eq!(send(&mut w, s, TitansCmd::TideSettle { period: 1 }), res);
    assert_eq!(w.titans.as_ref().unwrap().players[&s].tidebook.balance_tenths, 10);
    let (mut w2, s2) = world_t(); let c2 = cur_cands(&w2, 0); let aa = c2[0].atoll as u8;
    send(&mut w2, s2, TitansCmd::TideSign { atoll: aa, stake: 5 });
    w2.tick = PERIOD_TICKS as u32; w2.views[s2].events.clear(); w2.simulate_titans();
    let v = (0..16u8).find(|&x| c2.iter().all(|k| k.atoll as u8 != x)).expect("candidate gap");
    w2.titans.as_mut().unwrap().hotspot_history.insert(1, Hotspot { x: 0.0, y: 0.0, atoll_index: v as i32 });
    let res2 = send(&mut w2, s2, TitansCmd::TideSettle { period: 0 });
    assert_eq!(res2, vec![TitansEvt::TideResult { period: 0, had_slip: 1, outcome: 3, pick_atoll: aa, new_atoll: v, stake: 5, stake_tenths: 50, return_tenths: 50, balance_tenths: 200, courtesy: 0, courtesy_tenths: 0, credit_tenths: 50 }]);
    let ss2 = &w2.titans.as_ref().unwrap().players.get(&s2).unwrap().tide_session;
    assert_eq!((ss2.settled, ss2.staked_chits, ss2.wins, ss2.losses, ss2.net_tenths), (1, 5, 0, 0, 0));
}
#[test] fn glance_counts_only_humans_and_emits_zero_bytes_to_bots() {
    let (mut w, s0) = world_t(); let s1 = add(&mut w, 1001, "Other"); w.xs[s1] = 510.0; w.ys[s1] = 500.0;
    for i in 0..50u32 { add(&mut w, 2000 + i, &format!("b{i}")); }
    for sl in [s0, s1] { w.views[sl].events.clear(); w.handle(sl, CMsg::Titans(encode_client(&TitansCmd::Sync { call_sign: String::new() }))); }
    let cands = cur_cands(&w, 0); assert!(cands.len() >= 2); let (a, b) = (cands[0].atoll as u8, cands[1].atoll as u8);
    send(&mut w, s0, TitansCmd::TideSign { atoll: a, stake: 1 }); send(&mut w, s1, TitansCmd::TideSign { atoll: b, stake: 1 });
    clear_all(&mut w);
    let ev = send(&mut w, s0, TitansCmd::TideGlance);
    let TitansEvt::TideGlance { period, total_slips, split, as_of_tick } = &ev[0] else { panic!("{ev:?}") };
    assert_eq!((*period, *total_slips, *as_of_tick), (0, 2, w.tick)); assert_eq!(split.len(), 2);
    for sp in split { assert_eq!((sp.count, sp.percent), (1, 50)); assert!(sp.atoll == a || sp.atoll == b); }
    assert!(split[0].atoll < split[1].atoll, "tie sorted atoll asc");
    assert_eq!(w.titans.as_ref().unwrap().players.len(), 2, "50 bots fabricate 0 slips/players");
    for sl in 2..w.alive.len() { assert!(titan_frames(&w.views[sl].events).is_empty(), "0 S_TITANS bytes to bot slot {sl}"); }
    assert!(titan_frames(&w.bcast).is_empty());
}
#[test] fn chat_aoi_cooldown_validation_and_zero_leaks() {
    let (mut w, s) = world_t(); let near = add(&mut w, 1001, "Near"); let far = add(&mut w, 1002, "Far"); let bot = add(&mut w, 1003, "Bot");
    w.xs[s] = 5000.0; w.ys[s] = 5000.0; w.xs[near] = 5150.0; w.ys[near] = 5000.0; w.xs[far] = 5151.0; w.ys[far] = 5000.0;
    for sl in [s, near, far] { w.handle(sl, CMsg::Titans(encode_client(&TitansCmd::Sync { call_sign: if sl == s { "Ada".into() } else { String::new() } }))); }
    clear_all(&mut w);
    assert_eq!(send(&mut w, s, TitansCmd::Chat { text: "  hello  ".into() }), vec![TitansEvt::Chat { from_id: 0, voice: "Ada".into(), text: "hello".into(), tick: 0 }]);
    assert_eq!(evs(&w, near), vec![TitansEvt::Chat { from_id: w.ids[s], voice: "Ada".into(), text: "hello".into(), tick: 0 }]);
    assert!(evs(&w, far).is_empty() && evs(&w, bot).is_empty() && titan_frames(&w.bcast).is_empty());
    let tp = w.titans.as_ref().unwrap().players.get(&s).unwrap();
    assert_eq!((tp.chat_ready_tick, tp.last_chat.as_ref().map(|c| (c.from_id, c.text.as_str()))), (40, Some((0, "hello"))));
    assert_eq!(send(&mut w, s, TitansCmd::Chat { text: "again".into() }), vec![rej(10, TitansReject::Rate)]);
    w.tick = 40; assert_eq!(send(&mut w, s, TitansCmd::Chat { text: "x".repeat(120) }).len(), 1, "120 bytes accepted");
    for bad in [String::from("   "), "x".repeat(121), String::from("a\nb")] { let ev = send(&mut w, s, TitansCmd::Chat { text: bad });
        assert!(ev.iter().any(|e| matches!(e, TitansEvt::Reject { reason: TitansReject::BadInput, .. })), "{ev:?}"); }
    w.tick = 80; clear_all(&mut w); send(&mut w, s, TitansCmd::Chat { text: "ok".into() });
    assert!(evs(&w, bot).is_empty() && titan_frames(&w.bcast).is_empty());
}
#[test] fn clock_large_jump_guard_bounds_history_and_bots_only_stay_sparse() {
    let (mut w, s) = world_t(); send(&mut w, s, TitansCmd::TideGlance);
    w.tick = (15 * PERIOD_TICKS) as u32; w.simulate_titans();
    { let tw = w.titans.as_ref().unwrap(); assert_eq!(tw.last_period, 15); assert!(tw.hotspot_history.len() <= 11 && tw.hotspot_history.keys().all(|&p| p <= 15) && tw.hotspot_history.contains_key(&15));
      let mut p = tide::titans::clock::TitansHotspotPath::new(1); p.seek(15); assert_eq!((tw.hotspot.x, tw.hotspot.y), (p.x, p.y), "hotspot parity after large jump"); }
    let cur = 10_050u32; w.tick = cur * PERIOD_TICKS as u32; w.simulate_titans();
    { let tw = w.titans.as_ref().unwrap(); assert_eq!(tw.last_period, cur); assert!(tw.hotspot_history.len() <= 11 && tw.hotspot_history.keys().all(|&p| p <= cur));
      let mut p = tide::titans::clock::TitansHotspotPath::new(1); p.seek(cur as u64); assert_eq!((tw.hotspot.x, tw.hotspot.y), (p.x, p.y), "hotspot parity >10k periods"); }
    w.views[s].events.clear(); send(&mut w, s, TitansCmd::TideGlance);
    assert!(w.titans.as_ref().unwrap().players.get(&s).unwrap().tidebook.hotspots.keys().all(|&p| p <= cur as i64), "never store future hotspots");
    let mut wb = World::new_seeded_mode(1, TerrainMap::open(), GameplayMode::Titans);
    for i in 0..100u32 { add(&mut wb, 2000 + i, &format!("b{i}")); }
    clear_all(&mut wb);
    for _ in 0..5 { wb.simulate(); assert!(wb.titans.as_ref().unwrap().players.is_empty() && wb.titans.as_ref().unwrap().player_bits.is_empty()); assert!(titan_frames(&wb.bcast).is_empty()); for v in &wb.views { assert!(titan_frames(&v.events).is_empty()); } wb.end_tick(); }
}
#[test] fn tide_results_cache_is_bounded() {
    let (mut w, s) = world_t(); w.tick = (30 * PERIOD_TICKS) as u32; send(&mut w, s, TitansCmd::TideGlance);
    for p in 0..30u32 { send(&mut w, s, TitansCmd::TideSettle { period: p }); } assert!(w.titans.as_ref().unwrap().players[&s].tidebook.results.len() <= 17);
}
#[test] fn station_discovery_awards_once_while_moving_never_on_sync_and_zero_to_bots() {
    let (mut w, s) = world_t(); let bot = add(&mut w, 2001, "bot"); w.xs[s] = 900.0; w.ys[s] = 500.0;
    assert!(send(&mut w, s, TitansCmd::Sync { call_sign: "Ada".into() }).iter().all(|e| !matches!(e, TitansEvt::StationDiscovered { .. })));
    assert!(!w.titans.as_ref().unwrap().players[&s].stations_visited[0] && w.players[s].as_ref().unwrap().cents == 0);
    clear_all(&mut w); w.xs[s] = 500.0; w.ys[s] = 520.0; w.dirs[s] = (1.0, 0.0); w.tick = 7; w.simulate_titans();
    assert_eq!(evs(&w, s), vec![TitansEvt::StationDiscovered { atoll: 0, period: 0, bonus_cents: 1500, cash_cents: 1500 }]);
    { let tp = &w.titans.as_ref().unwrap().players[&s]; assert!(tp.stations_visited[0] && tp.stations_visited_tide[0] == 0); }
    clear_all(&mut w); w.tick = 8; w.simulate_titans();
    assert!(evs(&w, s).is_empty() && w.players[s].as_ref().unwrap().cents == 1500, "no double pay");
    assert!(titan_frames(&w.views[bot].events).is_empty() && titan_frames(&w.bcast).is_empty(), "0 bytes to bots");
    let (mut w2, s2) = world_t(); assert!(send(&mut w2, s2, TitansCmd::Sync { call_sign: "Ada".into() }).iter().all(|e| !matches!(e, TitansEvt::StationDiscovered { .. })));
    w2.tick = 9; w2.views[s2].events.clear(); w2.simulate_titans();
    assert!(!w2.titans.as_ref().unwrap().players[&s2].stations_visited[0] && w2.players[s2].as_ref().unwrap().cents == 0, "stationary docked Sync leaves station unvisited");
}
#[test] fn first_join_post_lock_has_no_spurious_tide_locked() {
    let mut w = World::new_seeded_mode(1, archipelago_map(), GameplayMode::Titans); w.tick = 2200; let s = add(&mut w, 1000, "Tester");
    let ev = send(&mut w, s, TitansCmd::Chat { text: "hi".into() }); assert_eq!(ev.len(), 1, "chat join emits no lock");
    w.views[s].events.clear(); w.simulate_titans(); assert!(evs(&w, s).is_empty(), "no spurious TideLocked after simulate");
    let tp = w.titans.as_ref().unwrap().players.get(&s).unwrap(); assert_eq!((tp.tidebook.tick, tp.tidebook.period), (2200, 1)); assert!(tp.titan_sighted[1]);
}
