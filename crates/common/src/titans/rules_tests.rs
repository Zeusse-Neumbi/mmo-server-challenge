use super::data::*;
use super::economy::*;
use super::rules::*;
use crate::rng::SplitMix64;
use serde_json::Value;
fn golden() -> Value { serde_json::from_str(include_str!("../../../../data/titans/golden_vectors.json")).unwrap() }
fn arr<'a>(v: &'a Value, k: &str) -> &'a Vec<Value> { v[k].as_array().unwrap() }
fn n(v: &Value, k: &str) -> f64 { v[k].as_f64().unwrap() }
fn u(v: &Value, k: &str) -> u64 { v[k].as_u64().unwrap() }
fn s<'a>(v: &'a Value, k: &str) -> &'a str { v[k].as_str().unwrap() }
fn b(v: &Value, k: &str) -> bool { v[k].as_bool().unwrap() }
fn close(a: f64, b: f64) -> bool { (a - b).abs() <= 1e-12 }
fn fs(v: &Value) -> Vec<f64> { v.as_array().unwrap().iter().map(|x| x.as_f64().unwrap()).collect() }
fn us(v: &Value) -> Vec<u64> { v.as_array().unwrap().iter().map(|x| x.as_u64().unwrap()).collect() }
fn u32s(v: &Value) -> [u32; 3] { let a = us(v); [a[0] as u32, a[1] as u32, a[2] as u32] }
fn sp(id: u64) -> &'static Species { &titans_data().species.species[id as usize] }
fn zone_at(x: f64, y: f64) -> u8 {
    let d = titans_data().atolls.iter().map(|a| ((x - a.cx).powi(2) + (y - a.cy).powi(2)).sqrt()).fold(f64::INFINITY, f64::min);
    if d <= 450.0 { 0 } else if d <= 1150.0 { 1 } else { 2 }
}
fn hotspot(g: &Value, seed: u64) -> (f64, f64, u64) {
    let p = arr(&g["hotspot"], "paths").iter().find(|p| u(p, "seed") == seed).unwrap();
    let row = &arr(p, "periods")[0]; (n(row, "x"), n(row, "y"), u(row, "atollIndex"))
}
fn dummy_card() -> Card { Card { index: 0, stat: 0, stat_key: "reel", stat_name: "Reel Speed", rarity: 0, rarity_name: "Common", boost: 0.0 } }

#[test]
fn golden_rules_parity() {
    let g = golden(); let (r, d) = (&g["rules"], titans_data());
    for v in arr(r, "statEff") { let i = u(v, "index") as usize; assert!(close(stat_eff(i, n(v, "total")), n(v, "eff")) && close(d.crates.stats[i].cap, n(v, "cap"))); }
    for v in arr(r, "statEffs") {
        let totals: [f64; 6] = fs(&v["totals"]).try_into().unwrap();
        for (i, x) in fs(&v["effs"]).into_iter().enumerate() { assert!(close(stat_effs(&totals)[i], x), "{}", s(v, "label")); }
    }
    for v in arr(r, "fightDifficulty") { assert!(close(fight_difficulty(sp(u(v, "speciesId")), u(v, "weightHundredths") as u32), n(v, "difficulty"))); }
    for v in arr(r, "fightParams") {
        let p = fight_params(sp(u(v, "speciesId")), n(v, "difficulty"), n(v, "rod"), n(v, "reel"), n(v, "line")); let e = &v["params"];
        assert!(close(p.h, n(e, "h")) && close(p.fill, n(e, "fill")) && close(p.drain, n(e, "drain")) && close(p.sc, n(e, "sc")) && close(p.rs, n(e, "rs")));
        assert_eq!((p.style as u64, p.max_ticks as u64), (u(e, "style"), u(e, "maxTicks")));
    }
    for v in arr(r, "hookWindowMs") {
        let got = if v["speciesId"].is_null() { hook_window_for_difficulty(u(v, "difficulty") as u32) } else { assert_eq!(sp(u(v, "speciesId")).difficulty as u64, u(v, "difficulty")); hook_window_ms(sp(u(v, "speciesId"))) };
        assert_eq!(got as u64, u(v, "windowMs"));
    }
    for v in arr(r, "speciesWeight") { assert!(close(species_weight(sp(u(v, "speciesId")), n(v, "luck"), b(v, "wake")), n(v, "weight"))); }
    for v in arr(r, "pickSpecies") {
        let species: Vec<&Species> = us(&v["speciesIds"]).into_iter().map(sp).collect(); let mut it = fs(&v["draws"]).into_iter();
        let picked = pick_species(species.iter().copied(), n(v, "luck"), b(v, "frenzy"), &mut || it.next().unwrap());
        assert_eq!(picked.unwrap().id as u64, u(v, "pickedId")); assert!(it.next().is_none());
    }
    for v in arr(r, "rollWeight") { let (w, band) = roll_weight(sp(u(v, "speciesId")), n(v, "luck"), n(v, "u"), n(v, "a"), n(v, "b")); assert_eq!((w as u64, band as u64), (u(v, "weightHundredths"), u(v, "band"))); }
    for v in arr(r, "fishValueCents") { assert_eq!(fish_value_cents(sp(u(v, "speciesId")), u(v, "weightHundredths") as u32, n(v, "marketEff")), u(v, "valueCents")); }
    for v in arr(r, "bountyCents") { assert_eq!(bounty_cents(sp(u(v, "speciesId")), u(v, "weightHundredths") as u32), u(v, "bountyCents")); }
    for v in arr(r, "wakeRows") {
        let row = wake_row_for_crowd(u(v, "crowd") as u32);
        assert_eq!((row.badge, row.min_crowd as u64, row.max_crowd as u64, row.promote_band as u64), (v["badge"].as_str(), u(v, "minCrowd"), u(v, "maxCrowd"), u(v, "promoteBand")));
        assert!(close(row.bounty_mult, n(v, "bountyMult")) && close(row.bite_delta_s, n(v, "biteDeltaS")) && row.promote_band == 0);
    }
    for v in arr(r, "rollTitanWeight") { assert_eq!(roll_titan_weight(&d.titans[u(v, "titanId") as usize], v["band"].as_i64().unwrap() as i32, n(v, "u")) as u64, u(v, "weightHundredths")); }
    for v in arr(r, "boxPriceCents") { assert_eq!(box_price_cents(&d.crates.crates[u(v, "tier") as usize], u(v, "bought") as u32), u(v, "priceCents")); }
    for v in arr(r, "boxOdds") {
        let got = box_odds(&d.crates.crates[u(v, "tier") as usize], u(v, "sinceEpic") as u32, u(v, "sinceLegendary") as u32);
        for (i, x) in fs(&v["odds"]).into_iter().enumerate() { assert!(close(got[i], x), "{} {}", s(v, "label"), v["tier"]); }
    }
    for v in arr(r, "tierFromU") { let odds: [f64; 4] = fs(&v["odds"]).try_into().unwrap(); assert_eq!(tier_from_u(&odds, n(v, "u")) as u64, u(v, "tier")); } assert_eq!(tier_from_u(&[0.2, 0.42, 0.3, 0.08], f64::NAN), 0);
    for v in arr(r, "rollBand") { assert_eq!(roll_band(&d.gameplay.bands, n(v, "u")) as u64, u(v, "band")); }
    for v in arr(r, "boostAmount") { assert!(close(boost_amount(u(v, "rarity") as u8, n(v, "u")), n(v, "boost"))); }
    for v in arr(r, "biteTimers") {
        let (seed, tick, first) = (u(v, "seed"), u(v, "tick") as u32, b(v, "firstCastDone")); let eff = fs(&v["player"]["eff"]);
        let mut rng = game_rng(seed); assert_eq!(rng.0.to_string(), s(v, "rngInitialState"));
        let (cx, cy) = (n(&v["cast"], "x"), n(&v["cast"], "y")); let (cs, (hx, hy, atoll)) = (&v["castState"], hotspot(&g, seed));
        let in_wake = ((cx - hx).powi(2) + (cy - hy).powi(2)).sqrt() <= d.gameplay.world.wake_cast_radius;
        let zone = effective_zone(v["player"]["launchLevel"].as_u64().unwrap_or(0) as u8, zone_at(cx, cy));
        assert_eq!(u(cs, "zone") as u8, zone);
        if s(cs, "kind") == "fish" {
            let c = cast_fish(&mut rng, tick, first, zone, eff[STAT_LUCK], eff[STAT_BITE], in_wake, false);
            assert_eq!((u(cs, "speciesId") as u8, u(cs, "weightHundredths") as u32, u(cs, "band") as u8), (c.species_id, c.weight_hundredths, c.band));
            assert!(close(n(cs, "difficulty"), c.difficulty)); assert_eq!((u(cs, "windowMs") as u32, u(cs, "biteTick") as u32), (c.window_ms, c.bite_tick));
            assert_eq!(us(&cs["nibbles"]).into_iter().map(|x| x as u32).collect::<Vec<_>>(), c.nibbles);
        } else {
            let crowd = u(&cs["wake"], "crowd") as u32; let row = wake_row_for_crowd(crowd);
            let tc = cast_titan_timers(&mut rng, tick, first, eff[STAT_BITE], &row); let titan = &d.titans[0];
            assert_eq!((u(cs, "titanId") as u8, s(cs, "titanName")), (titan.id, titan.name.as_str()));
            assert_eq!((u(cs, "windowMs") as u32, u(cs, "biteTick") as u32), (titan.bite_window_ms, tc.bite_tick));
            assert_eq!(us(&cs["nibbles"]).into_iter().map(|x| x as u32).collect::<Vec<_>>(), tc.nibbles);
            let w = &cs["wake"]; assert_eq!((w["badge"].as_str(), u(w, "promoteBand"), u(w, "crowd") as u32, u(w, "atollIndex")), (row.badge, 0, crowd, atoll));
            assert!(close(n(w, "bountyMult"), row.bounty_mult) && close(n(w, "biteDeltaS"), row.bite_delta_s));
            assert_eq!(s(w, "atollName"), d.atolls[atoll as usize].name.as_str());
        }
        assert_eq!(rng.0.to_string(), s(v, "rngAfterState"));
    }
}

#[test]
fn golden_economy_parity() {
    let g = golden();
    for group in ["gating", "revealPick", "pity"] {
        for v in arr(&g["economy"], group) {
            let ini = &v["initial"]; let mut p = PlayerState::default();
            p.cash_cents = u(ini, "cashCents"); p.launch_level = u(ini, "launchLevel") as u8;
            let mut cr = CrateState { bought: u32s(&ini["bought"]), since_epic: u32s(&ini["sinceEpic"]), since_legendary: u32s(&ini["sinceLegendary"]), pending_pick: None };
            if ini["pendingPick"].is_object() {
                cr.pending_pick = Some(PendingPick { tier: u(&ini["pendingPick"], "tier") as u8, price_cents: u(&ini["pendingPick"], "priceCents"), cards: [dummy_card(); 3] });
            }
            let rng_init = s(v, "rngInitialState"); let mut rng = SplitMix64(rng_init.parse().unwrap()); assert_eq!(rng.0.to_string(), rng_init);
            let events = arr(v, "events");
            let res = open_crate(&mut p, &mut cr, &mut rng, u(ini, "tick") as u32, b(ini, "docked"), v["open"]["tier"].as_i64().unwrap());
            assert_eq!(rng.0.to_string(), s(v, "rngAfterOpenState"), "{}", s(v, "label"));
            if let Err(e) = &res {
                let ev = &events[0];
                assert_eq!((s(ev, "type"), s(ev, "reason"), s(ev, "message")), ("S_REJECT", e.reason.as_str(), e.message.as_str()));
            } else {
                let (rv, ev) = (res.as_ref().unwrap(), &events[0]);
                assert_eq!((s(ev, "type"), u(ev, "tier") as u8, u(ev, "priceCents"), u(ev, "cashCents")), ("S_CRATE_REVEAL", rv.tier, rv.price_cents, rv.cash_cents));
                for (k, e) in arr(ev, "cards").iter().enumerate() {
                    let c = rv.cards[k];
                    assert_eq!((u(e, "index") as u8, u(e, "stat") as u8, u(e, "rarity") as u8), (c.index, c.stat, c.rarity));
                    assert_eq!((s(e, "statKey"), s(e, "statName"), s(e, "rarityName")), (c.stat_key, c.stat_name, c.rarity_name));
                    assert!(close(n(e, "boost"), c.boost));
                }
                if let Some(pk) = v["pick"].as_object() {
                    let (kept, ke) = (pick_crate(&mut p, &mut cr, pk["index"].as_i64().unwrap()).unwrap(), &events[1]);
                    assert_eq!(s(ke, "type"), "S_CRATE_KEPT");
                    assert_eq!((u(ke, "tier") as u8, u(ke, "index") as u8, u(ke, "stat") as u8, u(ke, "rarity") as u8), (kept.tier, kept.index, kept.stat, kept.rarity));
                    assert_eq!((s(ke, "statKey"), s(ke, "statName"), s(ke, "rarityName")), (kept.stat_key, kept.stat_name, kept.rarity_name));
                    assert!(close(n(ke, "boost"), kept.boost));
                    for i in 0..6 { assert!(close(fs(&ke["eff"])[i], kept.eff[i]) && close(fs(&ke["stats"])[i], kept.stats[i])); }
                }
            }
            assert_eq!(rng.0.to_string(), s(v, "rngAfterState"));
            let st = &v["state"]; assert_eq!(u(st, "cashCents"), p.cash_cents);
            let (es, ee) = (fs(&st["stats"]), fs(&st["eff"]));
            for i in 0..6 { assert!(close(es[i], p.stats[i]) && close(ee[i], p.eff[i]), "{}", s(v, "label")); }
            let ec = &st["crates"];
            assert_eq!((u32s(&ec["bought"]), u32s(&ec["sinceEpic"]), u32s(&ec["sinceLegendary"])), (cr.bought, cr.since_epic, cr.since_legendary));
            match (&ec["pendingPick"], &cr.pending_pick) {
                (Value::Null, None) => {}
                (o, Some(pp)) => assert_eq!((u(o, "tier") as u8, u(o, "priceCents")), (pp.tier, pp.price_cents)),
                _ => panic!("pendingPick {}", s(v, "label")),
            }
        }
    }
}

#[test]
fn golden_tag_titan_parity() {
    let (g, d) = (golden(), titans_data());
    for v in arr(&g["fight"], "tagTitan") {
        let (titan, seed, crowd, prior) = (&d.titans[u(v, "titanId") as usize], u(v, "seed"), u(v, "crowd") as u32, u(v, "priorLandings") as u32);
        let row = wake_row_for_crowd(crowd);
        assert_eq!((row.badge, row.promote_band as u64), (v["wake"]["badge"].as_str(), u(&v["wake"], "promoteBand")));
        assert!(close(row.bounty_mult, n(&v["wake"], "bountyMult")));
        let mut stamps = [false; 3]; for slot in stamps.iter_mut().take(prior as usize) { *slot = true; }
        let mut rng = SplitMix64(seed); assert_eq!(rng.0.to_string(), s(v, "rngInitialState"));
        let out = tag_titan(titan, &row, prior, stamps.iter().filter(|&&b| b).count() as u32, stamps, 0, 0, 0, &mut rng); assert_eq!(rng.0.to_string(), s(v, "rngAfterState"));
        let r = &v["result"]; assert_eq!(s(r, "type"), "S_TAG_RESULT");
        assert_eq!((u(r, "band") as usize, s(r, "bandName"), u(r, "rolledBand") as usize, u(r, "promoteBand") as u8), (out.band, out.band_name, out.rolled_band, out.promote_band));
        assert_eq!((r["wakeBadge"].as_str(), u(r, "wakeCrowd") as u32, u(r, "promoteBand")), (row.badge, crowd, 0));
        assert!(close(n(r, "wakeBountyMult"), row.bounty_mult));
        assert_eq!((u(r, "baseBountyCents"), u(r, "bountyCents")), (out.base_bounty_cents, out.bounty_cents));
        assert_eq!((r["stampTier"].as_str(), r["stampTierIndex"].as_i64().unwrap()), (out.stamp_tier, out.stamp_tier_index as i64));
        assert_eq!((u(r, "stampBonusCents"), u(r, "landings") as u32, b(r, "newStamp")), (out.stamp_bonus_cents, out.landings, out.new_stamp));
        assert_eq!(u(r, "weightHundredths") as u32, out.weight_hundredths);
        assert!(close(n(r, "weightLb"), out.weight_hundredths as f64 / 100.0) && close(n(r, "personalBestLb"), out.best_weight_hundredths as f64 / 100.0));
        assert_eq!((u(r, "rankIndex") as usize, s(r, "rankName"), u(r, "points") as u32, b(r, "fullAlmanac")), (out.rank.rank_index, out.rank.rank_name, out.rank.points, out.rank.full_almanac));
        assert_eq!((u(r, "stampsTotal") as u32, u(r, "stampsMax") as u32, u(r, "cashCents")), (out.stamps_total, d.gameplay.full_almanac_stamps, out.cash_cents));
        assert_eq!((u(r, "period"), u(r, "titanId"), s(r, "titanName")), (u(v, "period"), titan.id as u64, titan.name.as_str()));
        let st = &v["state"];
        assert_eq!((u(st, "cashCents"), u(st, "landings") as u32, u(st, "bestWeightHundredths") as u32), (out.cash_cents, out.landings, out.best_weight_hundredths));
        assert_eq!(st["stamps"].as_array().unwrap().iter().map(|x| x.as_bool().unwrap()).collect::<Vec<_>>(), out.stamps.to_vec());
    }
}

#[test]
fn economy_launches_rank_and_timer_edges() {
    let mut p = PlayerState::default(); p.cash_cents = 10000; p.hold = vec![100, 250];
    assert_eq!(sell_hold(&mut p, false).unwrap_err().reason, RejectReason::NotAtTown);
    let sold = sell_hold(&mut p, true).unwrap(); assert_eq!((sold.count, sold.total_cents, p.cash_cents), (2, 350, 10350));
    assert_eq!(buy_launch(&mut p, true, 2).unwrap_err().reason, RejectReason::NeedBoat);
    let bought = buy_launch(&mut p, true, 1).unwrap(); assert_eq!((bought.level, bought.hold_cap, p.cash_cents), (1, 15, 350));
    assert_eq!(buy_launch(&mut p, true, 1).unwrap_err().reason, RejectReason::AlreadyOwned);
    assert_eq!(buy_launch(&mut p, true, 0).unwrap_err().reason, RejectReason::AlreadyOwned);
    assert_eq!((hold_cap(0), hold_cap(2)), (6, 30)); assert!(zone_allowed(1, 1) && !zone_allowed(0, 1) && zone_allowed(2, 2));
    assert_eq!((effective_zone(0, 0), effective_zone(0, 1), effective_zone(0, 2), effective_zone(1, 2), effective_zone(2, 2)), (0, 0, 0, 1, 2));
    assert_eq!(crate::titans::clock::wake_close_tick(), 1140);
    assert_eq!((compute_rank(18, 0).rank_index, compute_rank(18, 0).full_almanac, compute_rank(17, 0).rank_index, compute_rank(17, 0).full_almanac), (7, true, 6, false));
    assert_eq!((stamp_tier_index(1), stamp_bonus_cents(0), stamp_bonus_cents(1), stamp_bonus_cents(2)), (0, 2500, 5000, 10000));
    assert_eq!((stamp_tier_index(0), stamp_bonus_cents(-1), stamp_name(-1)), (-1, 0, None));
    assert!(close(fish_bite_delay(0.5, 0.0, false, true, true), fish_bite_delay(0.5, 0.0, false, false, true) * 0.6));
    let dry = fish_bite_delay(1.0, 0.0, false, false, true); assert!(close(dry, 15.0) && close(fish_bite_delay(1.0, 0.0, true, false, true), dry * 0.5));
    assert!(close(fish_bite_delay(1.0, 0.0, true, false, false), 2.5)); assert!(close(titan_bite_delay(0.0, 0.0, 0.5, true), 0.9));
    let (titan, wake) = (&titans_data().titans[0], wake_row_for_crowd(0)); let mut rng = SplitMix64(1);
    let out = tag_titan(titan, &wake, 0, 1, [true, false, false], 999_999, 5, 1234, &mut rng);
    assert_eq!((out.best_weight_hundredths, out.rank.points, out.cash_cents, out.new_stamp, out.stamp_bonus_cents, out.stamp_tier), (999_999, 1 + 5 / 4, 1234 + out.bounty_cents, false, 0, Some("Sighted")));
    let mut rng18 = SplitMix64(2); let out18 = tag_titan(titan, &wake, 0, 17, [false; 3], 0, 0, 0, &mut rng18);
    assert_eq!((out18.stamps_total, out18.rank.rank_index, out18.rank.full_almanac, out18.new_stamp), (18, 7, true, true));
}
