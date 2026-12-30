use super::clock::*;
use super::tidebook::*;
use crate::archipelago::ATOLLS;
use crate::rng::SplitMix64;
use serde_json::Value;
const GOLDEN: &str = include_str!("../../../../data/titans/golden_vectors.json");
const EPS: f64 = 1e-12;
fn golden() -> Value { serde_json::from_str(GOLDEN).unwrap() }
fn near(a: f64, b: f64) { assert!((a - b).abs() <= EPS, "{a} vs {b}"); }
fn drop_keys(mut v: Value, keys: &[&str]) -> Value {
    let obj = v.as_object_mut().unwrap(); for k in keys { obj.remove(*k); } v
}
fn assert_event(got: Value, want: &Value) {
    let want = drop_keys(want.clone(), &["type"]);
    let keys: &[&str] = if let Some(m) = want.get("multiplier") { near(got["multiplier"].as_f64().unwrap(), m.as_f64().unwrap()); &["multiplier"] } else { &[] };
    assert_eq!(drop_keys(got, keys), drop_keys(want, keys));
}
#[test]
fn splitmix64_matches_golden_vectors() {
    for stream in golden()["splitmix64"]["streams"].as_array().unwrap() {
        let mut rng = SplitMix64(stream["seed"].as_u64().unwrap());
        for step in stream["steps"].as_array().unwrap() {
            let want = step["u64"].as_str().unwrap().parse::<u64>().unwrap();
            assert_eq!(rng.next_u64(), want);
            near(rng.f64(), step["f64"].as_f64().unwrap());
            assert_eq!((rng.below(100) as u64, rng.below(4096) as u64), (step["below100"].as_u64().unwrap(), step["below4096"].as_u64().unwrap()));
        }
    }
}
#[test]
fn clock_matches_golden_vectors() {
    for row in golden()["clock"].as_array().unwrap() {
        let tick = row["tick"].as_i64().unwrap();
        assert_eq!(period_of(tick), row["period"].as_i64().unwrap());
        assert_eq!(tick_in_period(tick), row["periodTick"].as_i64().unwrap());
        let phase = phase_at_tick_in_period(tick_in_period(tick));
        assert_eq!(phase.as_str(), row["phase"].as_str().unwrap());
        assert_eq!((phase_at(tick), seconds_to_turn(tick)), (phase, row["secondsToTurn"].as_i64().unwrap()));
    }
    assert_eq!((tick_in_period(-1), period_of(-1)), (1199, -1));
    assert_eq!((titan_id_for_period(0), titan_id_for_period(7), titan_id_for_period(-1)), (0, 1, 5));
}
#[test]
fn hotspot_matches_golden_vectors() {
    let g = golden();
    for path in g["hotspot"]["paths"].as_array().unwrap() {
        let seed = path["seed"].as_u64().unwrap();
        let mut p = TitansHotspotPath::new(seed);
        for row in path["periods"].as_array().unwrap() {
            let period = row["period"].as_u64().unwrap();
            if period > 0 { p.advance(); }
            assert_eq!(p.k, period);
            near(p.x, row["x"].as_f64().unwrap()); near(p.y, row["y"].as_f64().unwrap());
            assert_eq!(hotspot_atoll(p.x, p.y) as i64, row["atollIndex"].as_i64().unwrap());
            assert_eq!(titan_id_for_period(period as i64) as u64, row["titanId"].as_u64().unwrap()); assert!(hot_at(p.x, p.y));
        }
        let mut q = TitansHotspotPath::new(seed);
        q.seek(12);
        assert_eq!((q.k, q.x, q.y), (p.k, p.x, p.y));
    }
    for row in g["hotspot"]["snap"].as_array().unwrap() {
        let (x, y) = (row["x"].as_f64().unwrap(), row["y"].as_f64().unwrap());
        let want = row["snapped"].as_array().unwrap();
        assert_eq!(snap_hotspot(x, y), (want[0].as_f64().unwrap(), want[1].as_f64().unwrap()));
    }
    for (i, &(name, cx, cy)) in ATOLLS.iter().enumerate() {
        assert!(!name.is_empty()); assert_eq!((atoll_centre(i), hotspot_atoll(cx, cy)), (Some((cx, cy)), i as i32));
    }
    assert!(is_hot_cell(18, 18) && !is_hot_cell(17, 18)); assert_eq!(atoll_centre(16), None);
}
#[test]
fn tidebook_candidates_odds_and_returns_match_golden_vectors() {
    let g = golden();
    for vec in g["tidebook"]["candidates"].as_array().unwrap() {
        let (x, y) = (vec["x"].as_f64().unwrap(), vec["y"].as_f64().unwrap());
        let rows = candidates(x, y);
        let total: u32 = rows.iter().map(|r| r.hits).sum();
        assert_eq!(total as u64, vec["total"].as_u64().unwrap(), "{}", vec["label"]);
        let want_rows = vec["rows"].as_array().unwrap();
        assert_eq!(rows.len(), want_rows.len());
        for (got, want) in rows.iter().zip(want_rows) {
            near(got.p, want["p"].as_f64().unwrap());
            near(got.multiplier, want["multiplier"].as_f64().unwrap());
            let keys: &[&str] = &["p", "multiplier"];
            assert_eq!(drop_keys(serde_json::to_value(got).unwrap(), keys), drop_keys(want.clone(), keys));
        }
        if let (Some(seed), Some(period)) = (vec["seed"].as_u64(), vec["period"].as_u64()) {
            let mut p = TitansHotspotPath::new(seed);
            p.seek(period);
            near(p.x, x); near(p.y, y);
            assert_eq!(hotspot_atoll(p.x, p.y) as i64, vec["atollIndex"].as_i64().unwrap());
        }
    }
    for row in g["tidebook"]["payoutMultiplierCents"].as_array().unwrap() {
        let got = payout_multiplier_cents(row["hits"].as_u64().unwrap(), row["total"].as_u64().unwrap(), row["minPayout"].as_f64().unwrap());
        assert_eq!(got, row["multiplierCents"].as_u64().unwrap());
    }
    for row in g["tidebook"]["returnsTenths"].as_array().unwrap() {
        assert_eq!(returns_tenths(row["stake"].as_u64().unwrap(), row["multiplierCents"].as_u64().unwrap()), row["returnsTenths"].as_u64().unwrap());
    }
    assert_eq!(largest_remainder(&[1, 1, 1], 100), vec![34, 33, 33]);
}
fn scenario_tidebook(seed: u64) -> Tidebook {
    let (mut tb, mut p) = (Tidebook::new(), TitansHotspotPath::new(seed));
    for period in 0..2 { if period > 0 { p.advance(); } tb.set_hotspot(period, p.x, p.y); }
    tb
}
#[test]
fn tidebook_scenarios_match_golden_vectors() {
    for sc in golden()["tidebook"]["scenarios"].as_array().unwrap() {
        let mut tb = scenario_tidebook(sc["seed"].as_u64().unwrap());
        if let Some(b) = sc["startingBalanceTenths"].as_u64() { tb.balance_tenths = b; }
        let mut turned = false;
        for w in sc["events"].as_array().unwrap() {
            let got = match w["type"].as_str().unwrap() {
                "S_TIDE_SIGNED" => serde_json::to_value(
                    tb.sign(w["atoll"].as_i64().unwrap() as i32, w["stake"].as_u64().unwrap() as u32).unwrap(),
                ).unwrap(),
                "S_TIDE_LOCKED" => { tb.tick = 1000; serde_json::to_value(tb.lock()).unwrap() }
                "S_TIDE_TORN" => serde_json::to_value(tb.tear().unwrap()).unwrap(),
                "S_TIDE_RESULT" => {
                    if !turned { tb.tick = 1200; tb.period = 1; assert!(tb.on_turn()); turned = true; }
                    let target = w["period"].as_i64().unwrap();
                    let ev = tb.settle(target).unwrap();
                    assert_eq!(tb.settle(target).unwrap(), ev);
                    assert_eq!(tb.balance_tenths, ev.balance_tenths);
                    serde_json::to_value(ev).unwrap()
                }
                other => panic!("unexpected event {other}"),
            };
            assert_event(got, w);
        }
        assert_eq!(tb.balance_tenths, sc["balanceTenths"].as_u64().unwrap(), "{}", sc["name"]);
        assert!(tb.slip.is_none() && sc["slip"].is_null());
    }
}
#[test]
fn tidebook_lock_replace_and_edge_rules() {
    let mut tb = scenario_tidebook(45);
    assert_eq!(tb.sign(5, 5).unwrap().balance_tenths, 150); assert_eq!(tb.sign(0, 5).unwrap().balance_tenths, 150);
    assert_eq!(tb.sign(0, 20).unwrap().balance_tenths, 0); assert_eq!(tb.sign(0, 21), Err(TideReject::NoMoney));
    assert_eq!(tb.tear().unwrap().balance_tenths, 200); assert_eq!(tb.tear(), Err(TideReject::NoSlip));
    tb.tick = 999; assert!(tb.sign(5, 5).is_ok());
    tb.tick = 1000; assert_eq!(tb.sign(5, 5), Err(TideReject::Locked)); assert_eq!(tb.tear(), Err(TideReject::Locked));
    tb.tick = 0; assert_eq!(tb.sign(1, 5), Err(TideReject::BadInput)); assert_eq!(tb.sign(5, 26), Err(TideReject::OutOfRange));
    let mut empty = scenario_tidebook(45); empty.tick = 1200; empty.period = 1;
    assert!(!empty.on_turn());
    let none = empty.settle(0).unwrap();
    assert_eq!((none.outcome, none.courtesy, none.balance_tenths), (Outcome::None, false, 200));
    assert_eq!(empty.settle(1).unwrap(), none); assert_eq!(empty.settle(2), Err(TideReject::NotReady));
    assert_eq!(serde_json::to_value(scenario_tidebook(45).lock()).unwrap(), serde_json::json!({"period": 0, "hadSlip": false}));
}
