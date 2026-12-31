//! M4 fair-play tests: bots-only zero added Titans extension (`S_TITANS` 0xB1)
//! frames/bytes with byte-identical bot `events`+`bcast` vs Tidepool on both
//! terrains, and mixed human+bot load with mid-action disconnects and pruning.
//! Pre-fanout buffers are inspected here; post-fanout wire bytes are covered by
//! the ABBA `bench_fanout` 0.000% drift proof. JOIN/LEAVE use direct
//! `add_player`/`remove_player` helpers rather than `World::drain`
//! (`NetEv::Close` / `CMsg::Hello`).
use super::HoldFish;
use crate::game::tests::peer;
use crate::game::types::{GameplayMode, World};
use tide::archipelago::ATOLLS;
use tide::map::TerrainMap;
use tide::proto::{for_each_frame, CMsg, EXT_FIRST, S_TITANS};
use tide::sim::FightParams;
use tide::titans::clock::{Hotspot, PERIOD_TICKS};
use tide::titans::fight::{TitanFight, TitanFightOpts, TitanOutcome, TitanPhase};
use tide::titans::proto::{decode_server, encode_client, TitansCmd, TitansEvt};
use tide::titans::tidebook::candidates;

fn load_terrain(path: &str) -> TerrainMap {
    let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..").join(path);
    TerrainMap::load(p.to_str().unwrap()).expect("load terrain file")
}

/// Exact framing decode over a complete frame stream: returns
/// `(S_TITANS frames, S_TITANS bytes, extension(>=0xA0) frames, extension bytes)`.
fn wire_stats(buf: &[u8]) -> (usize, usize, usize, usize) {
    let (mut tf, mut tb, mut ef, mut eb) = (0usize, 0usize, 0usize, 0usize);
    let consumed = for_each_frame(buf, |op, payload| {
        let n = payload.len() + 3;
        if op == S_TITANS { tf += 1; tb += n; }
        if op >= EXT_FIRST { ef += 1; eb += n; }
        true
    })
    .expect("well-formed framed stream");
    assert_eq!(consumed, buf.len(), "stray trailing bytes");
    (tf, tb, ef, eb)
}

fn evs_of(buf: &[u8]) -> Vec<TitansEvt> {
    let mut out = Vec::new();
    let consumed = for_each_frame(buf, |op, payload| {
        if op == S_TITANS {
            out.push(decode_server(payload).expect("decode S_TITANS"));
        }
        true
    })
    .expect("well-formed framed stream");
    assert_eq!(consumed, buf.len(), "stray trailing bytes");
    out
}

fn send(w: &mut World, slot: usize, cmd: TitansCmd) -> Vec<TitansEvt> {
    w.views[slot].events.clear();
    w.handle(slot, CMsg::Titans(encode_client(&cmd)));
    evs_of(&w.views[slot].events)
}

fn tick_at(w: &mut World, slot: usize, tick: u32) -> Vec<TitansEvt> {
    w.tick = tick;
    w.views[slot].events.clear();
    w.simulate();
    evs_of(&w.views[slot].events)
}

/// Direct JOIN helper (does NOT clear `views[s].events`, so join frames remain
/// observable; note this bypasses `World::drain` / `CMsg::Hello`).
fn add_at(w: &mut World, conn: u32, name: &str, x: f32, y: f32) -> usize {
    w.add_player(conn, peer(), name);
    let s = *w.conn_slot.get(&conn).expect("new player slot");
    w.xs[s] = x;
    w.ys[s] = y;
    s
}

/// Add the same bot to both worlds and assert join-tick events are identical.
fn add_both(ctrl: &mut World, treat: &mut World, conn: u32, name: &str, x: f32, y: f32, label: &str) -> usize {
    let sc = add_at(ctrl, conn, name, x, y);
    let st = add_at(treat, conn, name, x, y);
    assert_eq!(sc, st, "{label}: slot parity");
    assert_eq!(ctrl.views[sc].events, treat.views[st].events, "{label}: join events differ for {name}");
    sc
}

/// Mixed-load check: core-only bots must never receive S_TITANS frames/bytes.
/// Inspects pre-fanout `events` + `bcast`; baseline Tidepool extension opcodes
/// (`S_WALLET`/`S_WORLD`/`S_FEED`/`S_CHAT`) are allowed and unchanged.
fn assert_bots_clean(w: &World, bots: &[usize], ctx: &str) {
    let tw = w.titans.as_ref().expect("titans enabled");
    for &s in bots {
        assert!(!tw.has_player(s), "{ctx}: bot slot {s} set player_bits");
        assert!(!tw.players.contains_key(&s), "{ctx}: bot slot {s} allocated TitansPlayer");
        let (tf, tb, _, _) = wire_stats(&w.views[s].events);
        assert_eq!((tf, tb), (0, 0), "{ctx}: S_TITANS to bot slot {s}");
    }
    let (tf, tb, _, _) = wire_stats(&w.bcast);
    assert_eq!((tf, tb), (0, 0), "{ctx}: S_TITANS in broadcast");
}

/// Differential check: bot events + bcast byte-identical between Tidepool
/// control and Titans treatment, 0 S_TITANS bytes, 0 added extension bytes,
/// 0 TitansPlayer allocations / player_bits.
fn assert_diff_clean(ctrl: &World, treat: &World, bots: &[usize], label: &str, tick: u32) {
    assert_eq!(ctrl.bcast, treat.bcast, "{label} @tick {tick}: bcast differs");
    let (ctf, ctb, cef, ceb) = wire_stats(&ctrl.bcast);
    let (ttf, ttb, tef, teb) = wire_stats(&treat.bcast);
    assert_eq!((ttf, ttb), (0, 0), "{label} @tick {tick}: S_TITANS in bcast");
    assert_eq!((cef, ceb), (tef, teb), "{label} @tick {tick}: bcast extension bytes differ");
    assert_eq!((ctf, ctb), (0, 0), "{label} @tick {tick}: ctrl bcast S_TITANS");
    for &s in bots {
        let ce = &ctrl.views[s].events;
        let te = &treat.views[s].events;
        assert_eq!(ce, te, "{label} @tick {tick}: bot slot {s} events differ");
        let (ctf, ctb, cef, ceb) = wire_stats(ce);
        let (ttf, ttb, tef, teb) = wire_stats(te);
        assert_eq!((ttf, ttb), (0, 0), "{label} @tick {tick}: S_TITANS to bot slot {s}");
        assert_eq!((ctf, ctb), (0, 0), "{label} @tick {tick}: ctrl S_TITANS to bot slot {s}");
        assert_eq!((cef, ceb), (tef, teb), "{label} @tick {tick}: extension bytes differ on bot slot {s}");
    }
    let tw = treat.titans.as_ref().expect("titans enabled");
    assert!(ctrl.titans.is_none(), "{label}: control must be Tidepool");
    assert!(tw.players.is_empty(), "{label} @tick {tick}: TitansPlayer allocated");
    assert!(tw.player_bits.iter().all(|&b| b == 0), "{label} @tick {tick}: player_bits set");
}

fn win_titan(seed: u32, p: FightParams, phases: Vec<TitanPhase>, pause: bool) -> Vec<u16> {
    let mut tf = TitanFight::new(seed, p, TitanFightOpts::new(phases, pause, p.max_ticks));
    let (mut pressed, mut toggles) = (false, Vec::new());
    for t in 0..p.max_ticks as u32 {
        let want = tf.sim.bar + p.h * 0.5 < tf.sim.fish;
        if want != pressed {
            toggles.push(t as u16);
            pressed = want;
        }
        if tf.step(pressed) == Some(TitanOutcome::TagReady) {
            return toggles;
        }
    }
    panic!("titan never became tag-ready");
}

fn bots_only_case(map: TerrainMap, label: &str) {
    let mut ctrl = World::new_seeded_mode(1, map.clone(), GameplayMode::Tidepool);
    let mut treat = World::new_seeded_mode(1, map, GameplayMode::Titans);
    ctrl.udp = true;
    treat.udp = true;
    let mut bots = Vec::new();
    for i in 0..24u32 {
        let conn = 2000 + i;
        let name = format!("bot{i}");
        let x = 500.0 + (i % 6) as f32 * 10.0;
        let y = 500.0 + (i / 6) as f32 * 10.0;
        bots.push(add_both(&mut ctrl, &mut treat, conn, &name, x, y, label));
    }
    assert_diff_clean(&ctrl, &treat, &bots, label, 0);
    let mut joined: Option<usize> = None;
    for tick in 0..=PERIOD_TICKS as u32 {
        if tick == 50 {
            let s = add_both(&mut ctrl, &mut treat, 9001, "latejoin", 520.0, 520.0, label);
            joined = Some(s);
            bots.push(s);
        }
        if tick == 620 {
            if let Some(s) = joined.take() {
                ctrl.remove_player(s);
                treat.remove_player(s);
                bots.retain(|&b| b != s);
            }
        }
        for (idx, &s) in bots.iter().enumerate() {
            if tick % 3 != (idx as u32 % 3) {
                continue;
            }
            let seq = tick.wrapping_mul(31).wrapping_add(idx as u32).wrapping_add(1);
            // Core-only opcodes (MOVE/USE/LAYER); CMsg::Chat is C_CHAT=0xA8,
            // a legacy Tidepool extension opcode, so it is not sent here.
            let msg = match (tick / 3 + idx as u32) % 4 {
                0 => CMsg::Move { seq, dx: 1.0, dy: 0.0 },
                1 => CMsg::Use { seq },
                2 => CMsg::Layer { seq, layer: (idx & 1) as u8 },
                _ => CMsg::Move { seq, dx: 0.0, dy: -1.0 },
            };
            ctrl.handle(s, msg.clone());
            treat.handle(s, msg);
        }
        if tick == 700 {
            // A second core-only JOIN after the first LEAVE (slot reuse).
            let s = add_both(&mut ctrl, &mut treat, 9002, "rejoin", 530.0, 530.0, label);
            bots.push(s);
        }
        ctrl.simulate();
        treat.simulate();
        assert_diff_clean(&ctrl, &treat, &bots, label, tick);
        for w in [&mut ctrl, &mut treat] {
            for v in &mut w.views {
                v.events.clear();
                v.out.clear();
            }
            w.bcast.clear();
            w.end_tick();
        }
    }
    assert_eq!(ctrl.tick, treat.tick, "{label}: tick parity");
    assert!(treat.tick > PERIOD_TICKS as u32, "{label}: ran past turn boundary");
    // Note: with 0 human Titans players, simulate_titans() early-returns before
    // advance_titans_clock(), so lock/TideLocked/turn pruning are exercised by
    // the 24-period mixed test below rather than this bots-only test.
}

#[test]
fn bots_only_zero_added_titans_bytes_and_allocs_both_terrains() {
    bots_only_case(load_terrain("data/archipelago_terrain.txt"), "archipelago");
    bots_only_case(TerrainMap::open(), "open");
}

#[test]
fn mixed_load_bots_stay_clean_and_disconnects_reclaim_state() {
    let map = load_terrain("data/archipelago_terrain.txt");
    let mut w = World::new_seeded_mode(1, map, GameplayMode::Titans);
    w.udp = true;
    w.tick = 0;

    let mut bots = Vec::new();
    for i in 0..16u32 {
        let s = add_at(&mut w, 2000 + i, &format!("bot{i}"), 510.0 + (i % 8) as f32 * 2.0, 500.0 + (i / 8) as f32 * 4.0);
        bots.push(s);
    }
    let h_main = add_at(&mut w, 1000, "Ada", 500.0, 500.0);
    let h_dock = add_at(&mut w, 1001, "Dock", ATOLLS[0].1 as f32, ATOLLS[0].2 as f32);
    send(&mut w, h_main, TitansCmd::Sync { call_sign: String::new() });
    send(&mut w, h_dock, TitansCmd::Sync { call_sign: String::new() });
    assert_bots_clean(&w, &bots, "initial sync");

    let mut results_seen = 0usize;
    for p in 0..=23u32 {
        let base = p * PERIOD_TICKS as u32;
        w.tick = base;
        for (idx, &s) in bots.iter().enumerate() {
            let seq = p * 100 + idx as u32;
            let msg = match (p as usize + idx) % 3 {
                0 => CMsg::Move { seq, dx: 1.0, dy: 0.0 },
                1 => CMsg::Use { seq },
                _ => CMsg::Layer { seq, layer: (idx & 1) as u8 },
            };
            w.handle(s, msg);
        }
        w.simulate();
        assert_bots_clean(&w, &bots, &format!("p{p} turn"));

        // Settle the previous period after the turn (exercises result pruning).
        if p > 0 {
            let ev = send(&mut w, h_main, TitansCmd::TideSettle { period: p - 1 });
            assert!(ev.iter().any(|e| matches!(e, TitansEvt::TideResult { .. })), "p{p} settle: {ev:?}");
            if ev.iter().any(|e| matches!(e, TitansEvt::TideResult { had_slip: 1, .. })) {
                results_seen += 1;
            }
            assert_bots_clean(&w, &bots, &format!("p{p} settle"));
        }

        {
            let tw = w.titans.as_mut().unwrap();
            tw.hotspot.x = 500.0;
            tw.hotspot.y = 500.0;
        }
        let cands = {
            let tw = w.titans.as_ref().unwrap();
            let h = tw.hotspot_history.get(&p).cloned().unwrap_or_else(|| Hotspot::at(tw.hotspot.x, tw.hotspot.y));
            candidates(h.x, h.y)
        };
        assert!(!cands.is_empty(), "p{p}: candidates");
        let atoll = cands[0].atoll as u8;

        // Nearby Titan chat within 150u of the bots.
        w.tick = base + 10;
        let signed = send(&mut w, h_main, TitansCmd::TideSign { atoll, stake: 1 });
        assert!(signed.iter().any(|e| matches!(e, TitansEvt::TideSigned { period, .. } if *period == p)), "p{p} sign: {signed:?}");
        assert_bots_clean(&w, &bots, &format!("p{p} sign"));
        let chat = send(&mut w, h_main, TitansCmd::Chat { text: format!("nearby p{p}") });
        assert!(chat.iter().any(|e| matches!(e, TitansEvt::Chat { .. })), "p{p} chat: {chat:?}");
        assert_bots_clean(&w, &bots, &format!("p{p} chat"));

        // Full titan cast -> hook -> fight_end -> tag lifecycle every 5 periods.
        if p % 5 == 0 {
            w.tick = base + 20;
            let cast = send(&mut w, h_main, TitansCmd::Cast { x: 500.0, y: 500.0 });
            let bite = match cast.last().unwrap() {
                TitansEvt::CastOk { kind: 1, bite_tick, .. } => *bite_tick,
                e => panic!("p{p} titan cast: {e:?}"),
            };
            assert_bots_clean(&w, &bots, &format!("p{p} cast"));
            let bite_ev = tick_at(&mut w, h_main, bite);
            assert!(bite_ev.iter().any(|e| matches!(e, TitansEvt::Bite { is_titan: 1, .. })), "p{p} bite: {bite_ev:?}");
            assert_bots_clean(&w, &bots, &format!("p{p} bite"));
            let hook = send(&mut w, h_main, TitansCmd::Hook);
            let (seed, params, phases, pause) = match hook.last().unwrap() {
                TitansEvt::FightStart { seed, h, fill, drain, sc, rs, style, max_ticks, is_titan: 1, phases, pause_on_phase_change, .. } => (
                    *seed,
                    FightParams { h: *h, fill: *fill, drain: *drain, sc: *sc, rs: *rs, style: *style, max_ticks: *max_ticks },
                    phases.iter().map(|x| TitanPhase { style: x.style, threshold: x.threshold }).collect::<Vec<_>>(),
                    *pause_on_phase_change != 0,
                ),
                e => panic!("p{p} hook: {e:?}"),
            };
            assert_bots_clean(&w, &bots, &format!("p{p} hook"));
            let toggles = win_titan(seed, params, phases, pause);
            let ended = send(&mut w, h_main, TitansCmd::FightEnd { toggles });
            assert!(ended.iter().any(|e| matches!(e, TitansEvt::TagReady { .. })), "p{p} fight_end: {ended:?}");
            assert_bots_clean(&w, &bots, &format!("p{p} fight_end"));
            let tagged = send(&mut w, h_main, TitansCmd::Tag { period: u32::MAX });
            assert!(tagged.iter().any(|e| matches!(e, TitansEvt::TagResult { .. })), "p{p} tag: {tagged:?}");
            assert_bots_clean(&w, &bots, &format!("p{p} tag"));
        }

        // Mid-cast disconnect: clean removal of player and player_bits.
        if p % 3 == 1 {
            w.tick = base + 30;
            let s = add_at(&mut w, 6000 + p, "castdisc", 503.0, 500.0);
            send(&mut w, s, TitansCmd::Sync { call_sign: String::new() });
            assert_bots_clean(&w, &bots, &format!("p{p} castdisc sync"));
            let cast = send(&mut w, s, TitansCmd::Cast { x: 503.0, y: 500.0 });
            assert!(cast.iter().any(|e| matches!(e, TitansEvt::CastOk { .. })), "p{p} castdisc cast: {cast:?}");
            assert!(w.titans.as_ref().unwrap().players[&s].cast.is_some());
            w.remove_player(s);
            let tw = w.titans.as_ref().unwrap();
            assert!(!tw.players.contains_key(&s) && !tw.has_player(s), "p{p} castdisc reclaim");
            assert_bots_clean(&w, &bots, &format!("p{p} castdisc removed"));
        }

        // Mid-fight disconnect: clean removal of player and player_bits.
        if p % 3 == 2 {
            w.tick = base + 40;
            let s = add_at(&mut w, 7000 + p, "fightdisc", 504.0, 500.0);
            send(&mut w, s, TitansCmd::Sync { call_sign: String::new() });
            let cast = send(&mut w, s, TitansCmd::Cast { x: 504.0, y: 500.0 });
            let bite = match cast.last().unwrap() {
                TitansEvt::CastOk { kind: 1, bite_tick, .. } => *bite_tick,
                e => panic!("p{p} fightdisc cast: {e:?}"),
            };
            tick_at(&mut w, s, bite);
            let hook = send(&mut w, s, TitansCmd::Hook);
            assert!(hook.iter().any(|e| matches!(e, TitansEvt::FightStart { .. })), "p{p} fightdisc hook: {hook:?}");
            assert!(w.titans.as_ref().unwrap().players[&s].fight.is_some());
            w.remove_player(s);
            let tw = w.titans.as_ref().unwrap();
            assert!(!tw.players.contains_key(&s) && !tw.has_player(s), "p{p} fightdisc reclaim");
            assert_bots_clean(&w, &bots, &format!("p{p} fightdisc removed"));
        }

        // Dock economy: SELL and OPEN_CRATE / PICK_CRATE.
        if p % 4 == 1 {
            w.tick = base + 35;
            let tp = w.titans.as_mut().unwrap().players.get_mut(&h_dock).unwrap();
            tp.hold = vec![HoldFish { species_id: 1, weight_hundredths: 100, band: 0, value_cents: 40 }];
            let sold = send(&mut w, h_dock, TitansCmd::Sell);
            assert!(sold.iter().any(|e| matches!(e, TitansEvt::Sell { count: 1, .. })), "p{p} sell: {sold:?}");
            assert_bots_clean(&w, &bots, &format!("p{p} sell"));
        }
        if p % 6 == 2 {
            w.tick = base + 36;
            w.players[h_dock].as_mut().unwrap().cents = 5000;
            let opened = send(&mut w, h_dock, TitansCmd::OpenCrate { tier: 0 });
            assert!(opened.iter().any(|e| matches!(e, TitansEvt::CrateReveal { cards, .. } if cards.len() == 3)), "p{p} crate: {opened:?}");
            let picked = send(&mut w, h_dock, TitansCmd::PickCrate { index: 0 });
            assert!(picked.iter().any(|e| matches!(e, TitansEvt::CrateKept { .. })), "p{p} pick: {picked:?}");
            assert_bots_clean(&w, &bots, &format!("p{p} crate"));
        }

        // Lock tick and history/result pruning bounds.
        let lock = tick_at(&mut w, h_main, base + 1000);
        assert!(lock.iter().any(|e| matches!(e, TitansEvt::TideLocked { period, .. } if *period == p)), "p{p} lock: {lock:?}");
        assert_bots_clean(&w, &bots, &format!("p{p} lock"));
        let tw = w.titans.as_ref().unwrap();
        assert!(tw.hotspot_history.len() <= 12, "p{p} hotspot_history {}", tw.hotspot_history.len());
        for tp in tw.players.values() {
            assert!(tp.tidebook.results.len() <= 18, "p{p} results {}", tp.tidebook.results.len());
        }
        for v in &mut w.views {
            v.events.clear();
            v.out.clear();
        }
        w.bcast.clear();
    }
    assert!(results_seen > 0, "tidebook results exercised");

    let final_results = w.titans.as_ref().unwrap().players[&h_main].tidebook.results.len();
    assert!(final_results > 0 && final_results <= 18, "final results {final_results}");
    assert!(w.titans.as_ref().unwrap().hotspot_history.len() <= 12);
    w.remove_player(h_main);
    w.remove_player(h_dock);
    let tw = w.titans.as_ref().unwrap();
    assert!(tw.players.is_empty(), "all humans removed -> no TitansPlayer");
    assert!(tw.player_bits.iter().all(|&b| b == 0), "all player_bits cleared");
    assert_bots_clean(&w, &bots, "final humans removed");
}
