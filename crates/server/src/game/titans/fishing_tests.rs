//! M2b tests: server cast/hook/fight/tag lifecycle, timers and fail-closed rejects.
use super::{HoldFish, TitansFight, World};
use crate::game::row_buckets::{aoi_mode, AoiMode};
use crate::game::tests::peer;
use crate::game::types::{GameplayMode, TICK_HZ};
use tide::archipelago::archipelago_map;
use tide::map::TerrainMap;
use tide::proto::{for_each_frame, CMsg, S_TITANS};
use tide::rng::SplitMix64;
use tide::sim::FightParams;
use tide::titans::data::titans_data;
use tide::titans::fight::{TitanFight, TitanFightOpts, TitanOutcome, TitanPhase};
use tide::titans::proto::{decode_server, encode_client, StandingEntry, TitansCmd, TitansEvt, TitansReject};
use tide::titans::{economy, rules};
fn events(buf: &[u8]) -> Vec<TitansEvt> {
    let (mut p, mut out) = (0usize, Vec::new());
    while p + 2 <= buf.len() { let n = u16::from_le_bytes([buf[p], buf[p + 1]]) as usize; if buf[p + 2] == S_TITANS { out.push(decode_server(&buf[p + 3..p + 2 + n]).expect("S_TITANS")); } p += 2 + n; }
    out
}
fn titans_bytes(buf: &[u8]) -> usize { let mut n = 0; let _ = for_each_frame(buf, |op, b| { if op == S_TITANS { n += b.len() + 3; } true }); n }
fn send(w: &mut World, slot: usize, cmd: &TitansCmd) -> Vec<TitansEvt> { w.views[slot].events.clear(); w.handle(slot, CMsg::Titans(encode_client(cmd))); events(&w.views[slot].events) }
fn tick_at(w: &mut World, slot: usize, tick: u32) -> Vec<TitansEvt> { w.tick = tick; w.views[slot].events.clear(); w.simulate_titans(); events(&w.views[slot].events) }
fn world_at(hotspot: (f64, f64)) -> (World, usize) {
    let mut w = World::new_seeded_mode(1, archipelago_map(), GameplayMode::Titans); w.udp = true; let slot = w.alive.len(); w.add_player(1000, peer(), "Ada"); w.xs[slot] = 500.0; w.ys[slot] = 500.0;
    { let tw = w.titans.as_mut().unwrap(); tw.hotspot.x = hotspot.0; tw.hotspot.y = hotspot.1; } (w, slot)
}
fn fish_world() -> (World, usize) { world_at((3000.0, 3000.0)) }
fn titan_world() -> (World, usize) { world_at((500.0, 500.0)) }
fn fish_seed(release: bool, first: bool) -> u64 {
    (0u64..).find(|&s| { let c = rules::cast_fish(&mut SplitMix64(s), 40, first, 0, 0.0, 0.0, false, false); titans_data().species.species[c.species_id as usize].price.is_none() == release }).unwrap()
}
fn cast_fish(w: &mut World, slot: usize, release: bool, tick: u32) -> Vec<TitansEvt> {
    let first = w.titans.as_ref().and_then(|tw| tw.players.get(&slot)).is_some_and(|tp| tp.first_cast_done); w.rng = SplitMix64(fish_seed(release, first)); w.tick = tick; send(w, slot, &TitansCmd::Cast { x: 500.0, y: 500.0 })
}
fn hook_fish(w: &mut World, slot: usize, release: bool, tick: u32) {
    let evs = cast_fish(w, slot, release, tick); let bite = match evs.last().unwrap() { TitansEvt::CastOk { kind: 0, bite_tick, .. } => *bite_tick, e => panic!("{e:?}") };
    assert!(matches!(tick_at(w, slot, bite).last(), Some(TitansEvt::Bite { is_titan: 0, .. })));
    assert!(matches!(send(w, slot, &TitansCmd::Hook).last(), Some(TitansEvt::FightStart { is_titan: 0, max_ticks: 7200, .. })));
}
fn win_titan(seed: u32, p: FightParams, phases: Vec<TitanPhase>, pause: bool) -> Vec<u16> {
    let mut tf = TitanFight::new(seed, p, TitanFightOpts::new(phases, pause, p.max_ticks)); let (mut pressed, mut toggles) = (false, Vec::new());
    for t in 0..p.max_ticks as u32 {
        let want = tf.sim.bar + p.h * 0.5 < tf.sim.fish; if want != pressed { toggles.push(t as u16); pressed = want; }
        if let Some(o) = tf.step(pressed) { assert_eq!(o, TitanOutcome::TagReady); return toggles; }
    } panic!("titan never became tag-ready")
}
#[test]
fn fish_catch_hold_release_flags_and_zone_reward() {
    let (mut w, slot) = fish_world(); let evs = cast_fish(&mut w, slot, false, 40);
    assert!(matches!(evs.last(), Some(TitansEvt::CastOk { kind: 0, zone: 0, titan_id: 0xFF, wake_crowd: 0, .. })));
    let (sid, bite, weight) = { let c = w.titans.as_ref().unwrap().players[&slot].cast.as_ref().unwrap(); (c.species_id, c.bite_tick, c.weight_hundredths) };
    { let tp = w.titans.as_mut().unwrap().players.get_mut(&slot).unwrap(); for s in &titans_data().species.species { if s.zone == 0 && s.id != sid { tp.seen[s.id as usize] = true; } } }
    assert!(matches!(tick_at(&mut w, slot, bite).last(), Some(TitansEvt::Bite { is_titan: 0, .. })) && matches!(send(&mut w, slot, &TitansCmd::Hook).last(), Some(TitansEvt::FightStart { is_titan: 0, max_ticks: 7200, .. })));
    { let f = w.titans.as_mut().unwrap().players.get_mut(&slot).unwrap().fight.as_mut().unwrap(); f.params.h = 1.0; f.params.fill = 1.0; f.params.drain = 0.0; f.band = 2; }
    let evs = send(&mut w, slot, &TitansCmd::FightEnd { toggles: (0..100).collect() });
    let sp = &titans_data().species.species[sid as usize];
    let TitansEvt::Caught { species_id, weight_hundredths, band, value_cents, bounty_cents, dex_reward_cents, flags, hold_count, hold_cap, cash_cents } = evs.last().unwrap() else { panic!("{evs:?}") };
    assert_eq!((*species_id, *weight_hundredths, *band, *bounty_cents, *dex_reward_cents, *flags, *hold_count, *hold_cap, *cash_cents), (sid, weight, 2, 0, 5000, 51, 1, 6, 5000));
    assert_eq!(*value_cents, rules::fish_value_cents(sp, weight, 0.0));
    { let tp = &w.titans.as_ref().unwrap().players[&slot]; assert!(tp.seen[sid as usize] && tp.personal_best[sid as usize] == weight && tp.species_counts[sid as usize] == 1 && tp.sea_zone_rewards_paid[0] && tp.hold.len() == 1 && tp.fight.is_none()); }
    assert_eq!(w.players[slot].as_ref().unwrap().cents, 5000);
    let evs = cast_fish(&mut w, slot, true, 40);
    assert!(matches!(evs.last(), Some(TitansEvt::CastOk { kind: 0, titan_id: 0xFF, .. })));
    let (rid, rbite, rweight) = { let c = w.titans.as_ref().unwrap().players[&slot].cast.as_ref().unwrap(); assert!(titans_data().species.species[c.species_id as usize].price.is_none()); (c.species_id, c.bite_tick, c.weight_hundredths) };
    { let tp = w.titans.as_mut().unwrap().players.get_mut(&slot).unwrap(); tp.seen[rid as usize] = true; tp.personal_best[rid as usize] = u32::MAX; }
    tick_at(&mut w, slot, rbite); send(&mut w, slot, &TitansCmd::Hook);
    { let f = w.titans.as_mut().unwrap().players.get_mut(&slot).unwrap().fight.as_mut().unwrap(); f.params.h = 1.0; f.params.fill = 1.0; f.params.drain = 0.0; f.band = 0; }
    let evs = send(&mut w, slot, &TitansCmd::FightEnd { toggles: vec![0] });
    let TitansEvt::Caught { species_id, value_cents, bounty_cents, dex_reward_cents, flags, hold_count, cash_cents, .. } = evs.last().unwrap() else { panic!("{evs:?}") };
    assert_eq!((*species_id, *value_cents, *bounty_cents, *dex_reward_cents, *flags, *hold_count, *cash_cents), (rid, 0, rweight as u64, 0, 4, 1, 5000 + rweight as u64));
    assert_eq!(w.players[slot].as_ref().unwrap().cents, 5000 + rweight as u64);
}
#[test]
fn titan_fight_tag_wake_stamps_rank_and_idempotent_retry() {
    let (mut w, slot) = titan_world(); for i in 0..10u32 { let s = w.alive.len(); w.add_player(2000 + i, peer(), "bot"); w.xs[s] = 510.0 + i as f32; w.ys[s] = 500.0; }
    w.tick = 40; w.encode_and_grid(); if aoi_mode() == AoiMode::Chord { assert!(w.grid.dirty.is_empty(), "chord uses row_buckets"); }
    let evs = send(&mut w, slot, &TitansCmd::Cast { x: 500.0, y: 500.0 });
    let (bite, tid) = match evs.last().unwrap() { TitansEvt::CastOk { kind: 1, zone: 0, titan_id, wake_crowd: 11, wake_badge, bite_tick, .. } => { assert_eq!(wake_badge, "Wake"); (*bite_tick, *titan_id) }, e => panic!("{e:?}") };
    { let c = w.titans.as_ref().unwrap().players[&slot].cast.as_ref().unwrap(); assert_eq!((c.atoll_index, c.wake_promote_band), (0, 0)); assert!((c.wake_bounty_mult - 1.15).abs() < 1e-12); }
    let evs = tick_at(&mut w, slot, bite);
    match evs.last().unwrap() { TitansEvt::Bite { window_ms, deadline_tick, is_titan: 1, titan_id, .. } => { assert_eq!(*titan_id, tid); assert_eq!(*deadline_tick, bite + window_ms.div_ceil(50).max(1)); }, e => panic!("{e:?}") }
    let evs = send(&mut w, slot, &TitansCmd::Hook);
    let (seed, params, phases, pause) = match evs.last().unwrap() {
        TitansEvt::FightStart { seed, h, fill, drain, sc, rs, style, max_ticks, is_titan: 1, titan_id, species_id: 0xFF, phases, pause_on_phase_change, .. } => {
            assert_eq!((*titan_id, *max_ticks), (tid, 2400));
            (*seed, FightParams { h: *h, fill: *fill, drain: *drain, sc: *sc, rs: *rs, style: *style, max_ticks: *max_ticks }, phases.iter().map(|p| TitanPhase { style: p.style, threshold: p.threshold }).collect::<Vec<_>>(), *pause_on_phase_change != 0)
        } e => panic!("{e:?}"),
    };
    assert_eq!(w.titans.as_ref().unwrap().players[&slot].fight.as_ref().unwrap().deadline_tick, bite + 800);
    let evs = send(&mut w, slot, &TitansCmd::FightEnd { toggles: win_titan(seed, params, phases, pause) });
    let TitansEvt::TagReady { titan_id, period: 0, ticks, phases_reached } = evs.last().unwrap() else { panic!("{evs:?}") };
    assert!(*titan_id == tid && *ticks > 0 && *phases_reached >= 1 && w.titans.as_ref().unwrap().players[&slot].fight.as_ref().unwrap().ready);
    let res = send(&mut w, slot, &TitansCmd::Tag { period: u32::MAX }).pop().unwrap();
    let TitansEvt::TagResult { period, titan_id, band, rolled_band, promote_band, wake_badge, wake_crowd, wake_bounty_mult, base_bounty_cents, bounty_cents, stamp_tier_index, stamp_bonus_cents, landings, personal_best_hundredths, weight_hundredths, new_stamp, rank_index, points, full_almanac, stamps_total, stamps_max, cash_cents } = res.clone() else { panic!("{res:?}") };
    let d = titans_data(); let titan = &d.titans[tid as usize];
    assert_eq!((period, titan_id, promote_band, wake_crowd), (0, tid, 0, 11)); assert_eq!(band, rolled_band);
    assert_eq!((wake_badge.as_str(), wake_bounty_mult, base_bounty_cents), ("Wake", 1.15, titan.base_bounty_cents));
    assert_eq!(bounty_cents, rules::titan_bounty_cents(titan, d.gameplay.bands[band as usize].mult, 1.15));
    assert_eq!((stamp_tier_index, stamp_bonus_cents, landings, new_stamp, stamps_total, stamps_max), (0, 2500, 1, 1, 1, 18));
    assert_eq!((rank_index, points, full_almanac, personal_best_hundredths), (1, 1, 0, weight_hundredths));
    assert_eq!((cash_cents, bounty_cents + 2500), (w.players[slot].as_ref().unwrap().cents, cash_cents));
    { let tp = &w.titans.as_ref().unwrap().players[&slot]; assert_eq!((tp.titan_landings[tid as usize], tp.titan_best_wh[tid as usize], tp.titan_stamps[tid as usize][0]), (1, weight_hundredths, true)); assert!(tp.fight.is_none() && tp.tagged_period == Some(0) && tp.tag_cache.len() == 1); }
    assert_eq!(send(&mut w, slot, &TitansCmd::Tag { period: u32::MAX }), vec![res.clone()]);
    assert_eq!(send(&mut w, slot, &TitansCmd::Tag { period: 0 }), vec![res.clone()]);
    { let tp = w.titans.as_mut().unwrap().players.get_mut(&slot).unwrap(); tp.fight = Some(TitansFight { is_titan: 1, ready: true, period: 0, titan_id: 0, ..Default::default() }); }
    assert_eq!(send(&mut w, slot, &TitansCmd::Tag { period: u32::MAX }), vec![res]);
    assert!(w.titans.as_ref().unwrap().players[&slot].fight.is_none() && w.players[slot].as_ref().unwrap().cents == cash_cents);
}
#[test]
fn core_move_cancels_cast_and_fight() {
    let (mut w, slot) = fish_world(); send(&mut w, slot, &TitansCmd::Cast { x: 500.0, y: 500.0 });
    w.views[slot].events.clear(); w.handle(slot, CMsg::Move { seq: 1, dx: 1.0, dy: 0.0 });
    assert_eq!(events(&w.views[slot].events), vec![TitansEvt::ReelIn { reason: 0, titan_id: 0xFF }]);
    assert!(w.titans.as_ref().unwrap().players[&slot].cast.is_none());
    w.dirs[slot] = (0.0, 0.0); hook_fish(&mut w, slot, false, 40); w.views[slot].events.clear(); w.handle(slot, CMsg::Move { seq: 2, dx: 0.0, dy: 1.0 });
    assert_eq!(events(&w.views[slot].events), vec![TitansEvt::Escaped { kind: 0, reason: 0, titan_id: 0xFF, period: 0, ticks: 0 }]);
    assert!(w.titans.as_ref().unwrap().players[&slot].fight.is_none());
}
#[test]
fn wake_close_calm_cancels_titan_cast_without_lockout_spook_or_missed() {
    let (mut w, slot) = titan_world(); w.tick = 999;
    assert!(matches!(send(&mut w, slot, &TitansCmd::Cast { x: 500.0, y: 500.0 }).last(), Some(TitansEvt::CastOk { kind: 1, .. })));
    let evs = tick_at(&mut w, slot, 1000);
    assert!(evs.iter().any(|e| matches!(e, TitansEvt::TideLocked { .. })), "Tidebook locks at 1000: {evs:?}");
    assert!(!evs.iter().any(|e| matches!(e, TitansEvt::ReelIn { .. })), "Titan cast survives tick 1000: {evs:?}");
    assert!(w.titans.as_ref().unwrap().players[&slot].cast.is_some());
    send(&mut w, slot, &TitansCmd::ReelIn);
    w.tick = 1050;
    assert!(matches!(send(&mut w, slot, &TitansCmd::Cast { x: 500.0, y: 500.0 }).last(), Some(TitansEvt::CastOk { kind: 1, .. })), "Titan cast succeeds between lockTick 1000 and wakeCloseTick 1140");
    send(&mut w, slot, &TitansCmd::ReelIn);
    w.tick = 1135; assert!(matches!(send(&mut w, slot, &TitansCmd::Cast { x: 500.0, y: 500.0 }).last(), Some(TitansEvt::CastOk { kind: 1, .. })));
    let evs = tick_at(&mut w, slot, 1139);
    assert!(!evs.iter().any(|e| matches!(e, TitansEvt::ReelIn { .. })), "Titan line stays out until wake close: {evs:?}");
    assert!(w.titans.as_ref().unwrap().players[&slot].cast.is_some());
    let evs = tick_at(&mut w, slot, 1140);
    assert_eq!(evs, vec![TitansEvt::ReelIn { reason: 1, titan_id: 0 }]);
    let tp = &w.titans.as_ref().unwrap().players[&slot]; assert!(tp.cast.is_none() && tp.titan_lockout_until == 0 && tp.fight.is_none());
}
#[test]
fn wake_close_skipped_tick_still_cancels_on_1141() {
    let (mut w, slot) = titan_world(); w.tick = 1135;
    assert!(matches!(send(&mut w, slot, &TitansCmd::Cast { x: 500.0, y: 500.0 }).last(), Some(TitansEvt::CastOk { kind: 1, .. })));
    let evs = tick_at(&mut w, slot, 1139);
    assert!(evs.iter().any(|e| matches!(e, TitansEvt::TideLocked { .. })) && !evs.iter().any(|e| matches!(e, TitansEvt::ReelIn { .. })));
    let evs = tick_at(&mut w, slot, 1141);
    assert_eq!(evs, vec![TitansEvt::ReelIn { reason: 1, titan_id: 0 }]);
    let tp = &w.titans.as_ref().unwrap().players[&slot]; assert!(tp.cast.is_none() && tp.titan_lockout_until == 0 && tp.fight.is_none());
}
#[test]
fn wake_close_tick_hook_calm_cancels_before_simulate() {
    let (mut w, slot) = titan_world(); w.tick = 1135; assert!(matches!(send(&mut w, slot, &TitansCmd::Cast { x: 500.0, y: 500.0 }).last(), Some(TitansEvt::CastOk { kind: 1, .. })));
    { let c = w.titans.as_mut().unwrap().players.get_mut(&slot).unwrap().cast.as_mut().unwrap(); c.phase = 1; c.deadline_tick = 1145; } w.tick = 1140;
    assert_eq!(send(&mut w, slot, &TitansCmd::Hook), vec![TitansEvt::ReelIn { reason: 1, titan_id: 0 }]);
    let tp = &w.titans.as_ref().unwrap().players[&slot]; assert!(tp.cast.is_none() && tp.fight.is_none() && tp.titan_lockout_until == 0);
}
#[test]
fn wake_cast_radius_and_close_tick_boundaries() {
    let (mut w, slot) = titan_world(); w.tick = 100; w.xs[slot] = 670.0; w.ys[slot] = 500.0;
    let evs = send(&mut w, slot, &TitansCmd::Cast { x: 770.0, y: 500.0 });
    assert!(matches!(evs.last(), Some(TitansEvt::CastOk { kind: 1, .. })), "d_hot 270 is inside wakeCastRadius: {evs:?}");
    let (mut w2, s2) = titan_world(); w2.tick = 100; w2.xs[s2] = 690.0; w2.ys[s2] = 500.0;
    let evs = send(&mut w2, s2, &TitansCmd::Cast { x: 790.0, y: 500.0 });
    assert!(matches!(evs.last(), Some(TitansEvt::CastOk { kind: 0, .. })), "d_hot 290 falls back to fish: {evs:?}");
    let (mut w3, s3) = titan_world(); w3.tick = 1140;
    let evs = send(&mut w3, s3, &TitansCmd::Cast { x: 500.0, y: 500.0 });
    assert!(matches!(evs.last(), Some(TitansEvt::CastOk { kind: 0, .. })), "wake close tick 1140 falls back to fish: {evs:?}");
}
#[test]
fn cast_range_boundaries_155_and_165() {
    let (mut w, slot) = fish_world(); w.tick = 100;
    let evs = send(&mut w, slot, &TitansCmd::Cast { x: 655.0, y: 500.0 });
    assert!(matches!(evs.last(), Some(TitansEvt::CastOk { kind: 0, zone: 0, .. })), "155 u cast accepted: {evs:?}");
    send(&mut w, slot, &TitansCmd::ReelIn);
    assert_eq!(send(&mut w, slot, &TitansCmd::Cast { x: 665.0, y: 500.0 }), vec![TitansEvt::Reject { cmd_kind: 1, reason: TitansReject::OutOfRange, message: String::new() }]);
}
#[test]
fn open_map_cast_uses_archipelago_water() {
    let mut w = World::new_seeded_mode(1, TerrainMap::open(), GameplayMode::Titans); let slot = w.alive.len(); w.add_player(1000, peer(), "Ada"); w.xs[slot] = 500.0; w.ys[slot] = 500.0;
    let evs = send(&mut w, slot, &TitansCmd::Cast { x: 500.0, y: 500.0 }); assert!(matches!(evs.last(), Some(TitansEvt::CastOk { .. })), "{evs:?}");
}
#[test]
fn early_hook_and_missed_bite_apply_titan_lockout() {
    let (mut w, slot) = titan_world(); w.tick = 40; let evs = send(&mut w, slot, &TitansCmd::Cast { x: 500.0, y: 500.0 });
    let tid = match evs.last().unwrap() { TitansEvt::CastOk { kind: 1, titan_id, .. } => *titan_id, e => panic!("{e:?}") };
    assert_eq!(send(&mut w, slot, &TitansCmd::Hook), vec![TitansEvt::Spooked { is_titan: 1, reason: 0, titan_id: tid, lockout_until_tick: 100 }]);
    { let tp = w.titans.as_mut().unwrap().players.get_mut(&slot).unwrap(); assert!(tp.cast.is_none() && tp.fight.is_none() && tp.titan_lockout_until == 100); } w.tick = 100;
    let evs = send(&mut w, slot, &TitansCmd::Cast { x: 500.0, y: 500.0 });
    assert!(matches!(evs.last(), Some(TitansEvt::CastOk { kind: 1, titan_id: t, .. }) if *t == tid));
    let bite = w.titans.as_ref().unwrap().players[&slot].cast.as_ref().unwrap().bite_tick;
    let evs = tick_at(&mut w, slot, bite);
    let dead = match evs.last().unwrap() { TitansEvt::Bite { deadline_tick, is_titan: 1, titan_id, .. } => { assert_eq!(*titan_id, tid); *deadline_tick }, e => panic!("{e:?}") };
    let tick = dead + 1;
    assert_eq!(tick_at(&mut w, slot, tick), vec![TitansEvt::Missed { is_titan: 1, titan_id: tid }, TitansEvt::Spooked { is_titan: 1, reason: 1, titan_id: tid, lockout_until_tick: tick + 60 }]);
    let tp = &w.titans.as_ref().unwrap().players[&slot];
    assert!(tp.cast.is_none() && tp.fight.is_none() && tp.titan_lockout_until == tick + 60);
}
#[test]
fn titan_fight_deadline_times_out_at_800_ticks() {
    let (mut w, slot) = titan_world(); w.tick = 40; let evs = send(&mut w, slot, &TitansCmd::Cast { x: 500.0, y: 500.0 });
    let bite = match evs.last().unwrap() { TitansEvt::CastOk { kind: 1, bite_tick, .. } => *bite_tick, e => panic!("{e:?}") }; tick_at(&mut w, slot, bite);
    assert!(matches!(send(&mut w, slot, &TitansCmd::Hook).last(), Some(TitansEvt::FightStart { is_titan: 1, max_ticks: 2400, .. })));
    let deadline = w.titans.as_ref().unwrap().players[&slot].fight.as_ref().unwrap().deadline_tick; assert_eq!(deadline, bite + 800);
    assert_eq!(tick_at(&mut w, slot, deadline + 1), vec![TitansEvt::Escaped { kind: 1, reason: 0, titan_id: 0, period: 0, ticks: 2400 }]);
    assert!(w.titans.as_ref().unwrap().players[&slot].fight.is_none());
    let (mut w2, s2) = titan_world(); w2.tick = 40; send(&mut w2, s2, &TitansCmd::Cast { x: 500.0, y: 500.0 });
    let bite2 = w2.titans.as_ref().unwrap().players[&s2].cast.as_ref().unwrap().bite_tick; tick_at(&mut w2, s2, bite2); send(&mut w2, s2, &TitansCmd::Hook);
    let dl = w2.titans.as_ref().unwrap().players[&s2].fight.as_ref().unwrap().deadline_tick; w2.tick = dl + 1;
    assert_eq!(send(&mut w2, s2, &TitansCmd::FightEnd { toggles: vec![] }), vec![TitansEvt::Escaped { kind: 1, reason: 0, titan_id: 0, period: 0, ticks: 2400 }]);
    assert!(w2.titans.as_ref().unwrap().players[&s2].fight.is_none());
}
#[test]
fn fail_closed_casts_reel_and_toggles_reject() {
    let rej = |cmd: u8, reason: TitansReject| TitansEvt::Reject { cmd_kind: cmd, reason, message: String::new() };
    let (mut w, slot) = fish_world();
    assert_eq!(send(&mut w, slot, &TitansCmd::Cast { x: 700.0, y: 500.0 }), vec![rej(1, TitansReject::OutOfRange)]);
    w.xs[slot] = 10.0; w.ys[slot] = 500.0;
    assert_eq!(send(&mut w, slot, &TitansCmd::Cast { x: -5.0, y: 500.0 }), vec![rej(1, TitansReject::NotWater)]);
    w.xs[slot] = 940.0; w.ys[slot] = 500.0;
    let clamped = send(&mut w, slot, &TitansCmd::Cast { x: 1000.0, y: 500.0 });
    assert!(matches!(clamped.last(), Some(TitansEvt::CastOk { kind: 0, zone: 0, .. })), "Skiff zone-1 cast clamps to zone 0: {clamped:?}");
    assert_eq!(send(&mut w, slot, &TitansCmd::ReelIn), vec![TitansEvt::ReelIn { reason: 0, titan_id: 0xFF }]);
    w.xs[slot] = 500.0; w.ys[slot] = 500.0; w.dirs[slot] = (1.0, 0.0);
    assert_eq!(send(&mut w, slot, &TitansCmd::Cast { x: 500.0, y: 500.0 }), vec![rej(1, TitansReject::BadState)]);
    w.dirs[slot] = (0.0, 0.0);
    { let tp = w.titans.as_mut().unwrap().players.get_mut(&slot).unwrap(); tp.hold = vec![HoldFish::default(); economy::hold_cap(w.boat_lv[slot]) as usize]; }
    assert_eq!(send(&mut w, slot, &TitansCmd::Cast { x: 500.0, y: 500.0 }), vec![rej(1, TitansReject::CoolerFull)]);
    assert_eq!(send(&mut w, slot, &TitansCmd::ReelIn), vec![rej(2, TitansReject::BadState)]);
    let (mut w2, s2) = fish_world(); hook_fish(&mut w2, s2, false, 40);
    assert_eq!(send(&mut w2, s2, &TitansCmd::FightEnd { toggles: vec![5, 5] }), vec![rej(4, TitansReject::BadInput)]);
    assert_eq!(send(&mut w2, s2, &TitansCmd::FightEnd { toggles: vec![10, 5] }), vec![rej(4, TitansReject::BadInput)]);
    assert!(w2.titans.as_ref().unwrap().players[&s2].fight.is_some());
    assert_eq!(send(&mut w2, s2, &TitansCmd::ReelIn), vec![rej(2, TitansReject::BadState)]);
}
#[test]
fn disconnect_mid_fight_cleans_up() {
    let (mut w, slot) = fish_world(); hook_fish(&mut w, slot, false, 40);
    let deadline = w.titans.as_ref().unwrap().players[&slot].fight.as_ref().unwrap().deadline_tick; w.remove_player(slot);
    let tw = w.titans.as_mut().unwrap(); assert!(!tw.has_player(slot) && tw.players.is_empty());
    w.tick = deadline + 10; w.views[slot].events.clear(); w.simulate_titans();
    assert!(w.views[slot].events.is_empty() && w.titans.as_ref().unwrap().players.is_empty()); assert_eq!(titans_bytes(&w.bcast), 0);
}
#[test]
fn activity_bits_track_fish_cast_bite_fight_idle_cancel_and_timeouts() {
    use tide::proto::{state_act, ACT_BITING, ACT_FIGHTING, ACT_IDLE, ACT_WAITING};
    let (mut w, s) = fish_world(); let evs = cast_fish(&mut w, s, false, 40);
    assert_eq!(state_act(w.states[s]), ACT_WAITING);
    let bite = match evs.last().unwrap() { TitansEvt::CastOk { bite_tick, .. } => *bite_tick, e => panic!("{e:?}") };
    assert!(matches!(tick_at(&mut w, s, bite).last(), Some(TitansEvt::Bite { .. })));
    assert_eq!(state_act(w.states[s]), ACT_BITING);
    send(&mut w, s, &TitansCmd::Hook); assert_eq!(state_act(w.states[s]), ACT_FIGHTING);
    { let f = w.titans.as_mut().unwrap().players.get_mut(&s).unwrap().fight.as_mut().unwrap(); f.params.h = 1.0; f.params.fill = 1.0; f.params.drain = 0.0; }
    assert!(matches!(send(&mut w, s, &TitansCmd::FightEnd { toggles: vec![0] }).last(), Some(TitansEvt::Caught { .. })));
    assert_eq!(state_act(w.states[s]), ACT_IDLE);
    let (mut w2, s2) = fish_world(); let evs = cast_fish(&mut w2, s2, false, 40);
    let bite2 = match evs.last().unwrap() { TitansEvt::CastOk { bite_tick, .. } => *bite_tick, e => panic!("{e:?}") };
    let evs = tick_at(&mut w2, s2, bite2);
    let deadline2 = match evs.last().unwrap() { TitansEvt::Bite { deadline_tick, .. } => *deadline_tick, e => panic!("{e:?}") };
    assert_eq!(state_act(w2.states[s2]), ACT_BITING);
    tick_at(&mut w2, s2, deadline2 + 1); assert_eq!(state_act(w2.states[s2]), ACT_IDLE, "expired bite");
    cast_fish(&mut w2, s2, false, 40); send(&mut w2, s2, &TitansCmd::Hook); assert_eq!(state_act(w2.states[s2]), ACT_IDLE, "early spook");
    cast_fish(&mut w2, s2, false, 40); send(&mut w2, s2, &TitansCmd::ReelIn); assert_eq!(state_act(w2.states[s2]), ACT_IDLE, "reel in");
    hook_fish(&mut w2, s2, false, 40); let dl = w2.titans.as_ref().unwrap().players[&s2].fight.as_ref().unwrap().deadline_tick;
    assert!(matches!(tick_at(&mut w2, s2, dl + 1).last(), Some(TitansEvt::Escaped { .. }))); assert_eq!(state_act(w2.states[s2]), ACT_IDLE, "fight timeout");
}
#[test]
fn activity_bits_track_titan_fight_tag_and_wake_close_cancel() {
    use tide::proto::{state_act, ACT_BITING, ACT_IDLE, ACT_TITAN_FIGHT, ACT_WAITING};
    let (mut w, s) = titan_world(); w.tick = 40; let evs = send(&mut w, s, &TitansCmd::Cast { x: 500.0, y: 500.0 });
    assert_eq!(state_act(w.states[s]), ACT_WAITING);
    let bite = match evs.last().unwrap() { TitansEvt::CastOk { bite_tick, .. } => *bite_tick, e => panic!("{e:?}") };
    tick_at(&mut w, s, bite); assert_eq!(state_act(w.states[s]), ACT_BITING);
    let evs = send(&mut w, s, &TitansCmd::Hook); assert_eq!(state_act(w.states[s]), ACT_TITAN_FIGHT);
    let (seed, params, phases, pause) = match evs.last().unwrap() {
        TitansEvt::FightStart { seed, h, fill, drain, sc, rs, style, max_ticks, phases, pause_on_phase_change, .. } => (*seed, FightParams { h: *h, fill: *fill, drain: *drain, sc: *sc, rs: *rs, style: *style, max_ticks: *max_ticks }, phases.iter().map(|p| TitanPhase { style: p.style, threshold: p.threshold }).collect::<Vec<_>>(), *pause_on_phase_change != 0),
        e => panic!("{e:?}"),
    };
    let evs = send(&mut w, s, &TitansCmd::FightEnd { toggles: win_titan(seed, params, phases, pause) });
    assert!(matches!(evs.last(), Some(TitansEvt::TagReady { .. })) && state_act(w.states[s]) == ACT_TITAN_FIGHT);
    assert!(matches!(send(&mut w, s, &TitansCmd::Tag { period: u32::MAX }).last(), Some(TitansEvt::TagResult { .. })));
    assert_eq!(state_act(w.states[s]), ACT_IDLE);
    let (mut w2, s2) = titan_world(); w2.tick = 1135; send(&mut w2, s2, &TitansCmd::Cast { x: 500.0, y: 500.0 });
    tick_at(&mut w2, s2, 1140); assert_eq!(state_act(w2.states[s2]), ACT_IDLE, "wake close cancel");
    w2.tick = 1135; send(&mut w2, s2, &TitansCmd::Cast { x: 500.0, y: 500.0 });
    w2.dirs[s2] = (1.0, 0.0); w2.views[s2].events.clear(); w2.handle(s2, CMsg::Move { seq: 1, dx: 1.0, dy: 0.0 });
    assert_eq!(state_act(w2.states[s2]), ACT_IDLE, "move cancels action");
}
#[test]
fn bots_only_titans_mode_allocates_no_state_or_bytes() {
    let mut w = World::new_seeded_mode(1, TerrainMap::open(), GameplayMode::Titans); for i in 0..100u32 { w.add_player(2000 + i, peer(), "bot"); }
    for v in &mut w.views { v.events.clear(); } w.bcast.clear();
    for _ in 0..3 {
        w.simulate(); let tw = w.titans.as_ref().unwrap(); assert!(tw.players.is_empty() && tw.player_bits.is_empty());
        for v in &w.views { assert_eq!(titans_bytes(&v.events), 0); } assert_eq!(titans_bytes(&w.bcast), 0); w.end_tick();
    }
}
#[test]
fn fresh_titan_tag_fanfares_to_other_humans_only_and_cached_retry_is_silent() {
    let (mut w, slot) = titan_world(); w.tick = 40;
    w.add_player(2001, peer(), "Mira"); let other = w.alive.len() - 1; w.xs[other] = 520.0; w.ys[other] = 500.0;
    send(&mut w, other, &TitansCmd::Standings);
    let mut bots = Vec::new();
    for i in 0..3u32 { let b = w.alive.len(); w.add_player(3000 + i, peer(), "bot"); w.xs[b] = 510.0; w.ys[b] = 500.0; bots.push(b); }
    let evs = send(&mut w, slot, &TitansCmd::Cast { x: 500.0, y: 500.0 });
    let (bite, tid) = match evs.last().unwrap() { TitansEvt::CastOk { kind: 1, titan_id, bite_tick, .. } => (*bite_tick, *titan_id), e => panic!("{e:?}") };
    tick_at(&mut w, slot, bite);
    let evs = send(&mut w, slot, &TitansCmd::Hook);
    let (seed, params, phases, pause) = match evs.last().unwrap() {
        TitansEvt::FightStart { seed, h, fill, drain, sc, rs, style, max_ticks, phases, pause_on_phase_change, .. } => {
            (*seed, FightParams { h: *h, fill: *fill, drain: *drain, sc: *sc, rs: *rs, style: *style, max_ticks: *max_ticks }, phases.iter().map(|p| TitanPhase { style: p.style, threshold: p.threshold }).collect::<Vec<_>>(), *pause_on_phase_change != 0)
        } e => panic!("{e:?}"),
    };
    send(&mut w, slot, &TitansCmd::FightEnd { toggles: win_titan(seed, params, phases, pause) });
    let atoll = w.titans.as_ref().unwrap().players[&slot].fight.as_ref().unwrap().atoll_index;
    send(&mut w, slot, &TitansCmd::Standings);
    assert!(!w.titans.as_ref().unwrap().standings_dirty);
    for v in &mut w.views { v.events.clear(); } w.bcast.clear();
    let tag = send(&mut w, slot, &TitansCmd::Tag { period: u32::MAX });
    let TitansEvt::TagResult { band, weight_hundredths, .. } = tag.last().unwrap().clone() else { panic!("{tag:?}") };
    assert!(!tag.iter().any(|e| matches!(e, TitansEvt::TitanTaggedPeer { .. })), "tagger gets no peer event");
    assert_eq!(events(&w.views[other].events), vec![TitansEvt::TitanTaggedPeer { from_id: w.ids[slot], call_sign: "Ada".into(), titan_id: tid, band, weight_hundredths, atoll, period: 0 }]);
    for &b in &bots { assert!(w.views[b].events.is_empty(), "bot slot {b} got fanfare bytes"); }
    assert!(w.bcast.is_empty(), "peer fanfare never writes broadcast");
    w.views[other].events.clear();
    let retry = send(&mut w, slot, &TitansCmd::Tag { period: u32::MAX });
    assert_eq!(retry, tag, "cached Tag retry replays TagResult");
    assert!(w.views[other].events.is_empty(), "cached Tag retry must not re-fanfare");
    assert!(w.titans.as_ref().unwrap().standings_dirty, "fresh tag invalidates cached standings");
    w.tick = 40 + TICK_HZ;
    let st = send(&mut w, other, &TitansCmd::Standings);
    assert!(matches!(st.last(), Some(TitansEvt::Standings { entries, total_wardens: 2, your_rank: 2, .. }) if entries[0].call_sign == "Ada" && entries[0].stamps == 1), "standings reflect fresh tag: {st:?}");
}
#[test]
fn watch_standings_tiebreak_top5_ranks_rate_limit_and_zero_bot_bytes() {
    let (mut w, slot) = titan_world();
    let specs: [(&str, usize, usize, u32); 7] = [("Zed", 2, 0, 100), ("Ada", 2, 0, 100), ("Bea", 2, 4, 100), ("Cid", 2, 0, 200), ("Dan", 3, 0, 50), ("Eve", 4, 0, 10), ("Fin", 1, 0, 999)];
    let mut slots = vec![slot];
    for i in 1..specs.len() { let s = w.alive.len(); w.add_player(5000 + i as u32, peer(), "p"); w.xs[s] = 520.0 + i as f32; w.ys[s] = 500.0; slots.push(s); }
    for (i, &(call, stamps, seen, best)) in specs.iter().enumerate() {
        let s = slots[i]; w.ensure_titans_player(s);
        let tp = w.titans.as_mut().unwrap().players.get_mut(&s).unwrap();
        tp.call_sign = call.into();
        for k in 0..stamps { tp.titan_stamps[k / 3][k % 3] = true; }
        for k in 0..seen { tp.seen[k] = true; }
        tp.titan_best_wh[0] = best;
    }
    let mut bots = Vec::new();
    for i in 0..4u32 { let b = w.alive.len(); w.add_player(6000 + i, peer(), "bot"); w.xs[b] = 500.0; w.ys[b] = 500.0; bots.push(b); }
    for v in &mut w.views { v.events.clear(); } w.bcast.clear();
    let entry = |call: &str, stamps: u32, seen: u32, best: u32| { let r = rules::compute_rank(stamps, seen); StandingEntry { call_sign: call.into(), rank_index: r.rank_index as u8, stamps: stamps as u16, points: r.points, best_titan_wh: best } };
    let expected = vec![entry("Eve", 4, 0, 10), entry("Dan", 3, 0, 50), entry("Bea", 2, 4, 100), entry("Cid", 2, 0, 200), entry("Ada", 2, 0, 100)];
    assert_eq!(send(&mut w, slot, &TitansCmd::Standings), vec![TitansEvt::Standings { entries: expected, your_rank: 6, total_wardens: 7 }], "tick 0 first request works");
    assert_eq!(send(&mut w, slot, &TitansCmd::Standings), vec![TitansEvt::Reject { cmd_kind: 15, reason: TitansReject::Rate, message: String::new() }]);
    w.tick = TICK_HZ;
    assert!(matches!(send(&mut w, slot, &TitansCmd::Standings).last(), Some(TitansEvt::Standings { your_rank: 6, total_wardens: 7, .. })), "standings recover at +TICK_HZ");
    for &b in &bots { assert!(w.views[b].events.is_empty(), "bot slot {b} got standings bytes"); }
    assert!(w.bcast.is_empty(), "standings never writes broadcast");
}
#[test]
fn standings_cache_hits_ties_identical_call_signs_by_slot_and_invalidates_on_disconnect() {
    let (mut w, slot) = titan_world();
    w.add_player(8000, peer(), "Ada"); let s1 = w.alive.len() - 1; w.xs[s1] = 520.0; w.ys[s1] = 500.0;
    w.ensure_titans_player(s1);
    w.titans.as_mut().unwrap().players.get_mut(&s1).unwrap().call_sign = "Ada".into();
    let r0 = send(&mut w, slot, &TitansCmd::Standings);
    assert!(matches!(r0.as_slice(), [TitansEvt::Standings { entries, your_rank: 1, total_wardens: 2 }] if entries.len() == 2 && entries[0].call_sign == "Ada" && entries[1].call_sign == "Ada"), "{r0:?}");
    let top_ptr = w.titans.as_ref().unwrap().cached_standings.as_ref().unwrap().top.as_ptr();
    assert!(!w.titans.as_ref().unwrap().standings_dirty);
    let r1 = send(&mut w, s1, &TitansCmd::Standings);
    assert!(matches!(r1.as_slice(), [TitansEvt::Standings { your_rank: 2, total_wardens: 2, .. }]), "same-tick second requester gets cached accurate rank: {r1:?}");
    assert_eq!(w.titans.as_ref().unwrap().cached_standings.as_ref().unwrap().top.as_ptr(), top_ptr, "cache hit does not rebuild");
    w.remove_player(s1);
    w.tick = TICK_HZ;
    let r2 = send(&mut w, slot, &TitansCmd::Standings);
    assert!(matches!(r2.as_slice(), [TitansEvt::Standings { entries, your_rank: 1, total_wardens: 1, .. }] if entries.len() == 1), "disconnect invalidates cache: {r2:?}");
}
#[test]
fn over_128_humans_peer_tag_uses_2500u_radius_and_skips_dead() {
    let (mut w, slot) = titan_world(); w.tick = 40;
    let mut humans = Vec::new();
    for i in 0..129u32 { let s = w.alive.len(); w.add_player(7000 + i, peer(), "h"); w.xs[s] = 5000.0; w.ys[s] = 500.0; w.ensure_titans_player(s); humans.push(s); }
    let (near, far, dead, gone) = (humans[0], humans[1], humans[2], humans[3]);
    w.xs[near] = 3000.0; w.xs[far] = 3000.5; w.xs[dead] = 3000.0; w.xs[gone] = 3000.0; w.alive[dead] = false;
    w.remove_player(gone);
    let evs = send(&mut w, slot, &TitansCmd::Cast { x: 500.0, y: 500.0 });
    let bite = match evs.last().unwrap() { TitansEvt::CastOk { bite_tick, .. } => *bite_tick, e => panic!("{e:?}") };
    tick_at(&mut w, slot, bite);
    let evs = send(&mut w, slot, &TitansCmd::Hook);
    let (seed, params, phases, pause) = match evs.last().unwrap() { TitansEvt::FightStart { seed, h, fill, drain, sc, rs, style, max_ticks, phases, pause_on_phase_change, .. } => (*seed, FightParams { h: *h, fill: *fill, drain: *drain, sc: *sc, rs: *rs, style: *style, max_ticks: *max_ticks }, phases.iter().map(|p| TitanPhase { style: p.style, threshold: p.threshold }).collect::<Vec<_>>(), *pause_on_phase_change != 0), e => panic!("{e:?}") };
    send(&mut w, slot, &TitansCmd::FightEnd { toggles: win_titan(seed, params, phases, pause) });
    assert!(w.titans.as_ref().unwrap().players.len() > 128);
    for v in &mut w.views { v.events.clear(); } w.bcast.clear();
    send(&mut w, slot, &TitansCmd::Tag { period: u32::MAX });
    assert!(matches!(events(&w.views[near].events).as_slice(), [TitansEvt::TitanTaggedPeer { .. }]), "2500u boundary human receives fanfare");
    assert!(w.views[far].events.is_empty(), "out-of-range human gets no fanfare");
    assert!(w.views[dead].events.is_empty(), "dead human gets no fanfare");
    assert!(w.views[gone].events.is_empty(), "disconnected human gets no fanfare");
}
