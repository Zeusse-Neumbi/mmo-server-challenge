use super::data::*;
use std::collections::BTreeSet;
use std::path::Path;

#[test]
fn canonical_values_load_from_all_six_files() {
    let d = titans_data();
    assert_eq!(d.gameplay.version, 1);
    assert_eq!(d.gameplay.demo_seed, 45);
    assert_eq!(d.gameplay.world.period_ticks, 1200);
    assert_eq!(d.gameplay.world.phase_ticks.open_end, 900);
    assert_eq!(d.gameplay.tidebook.candidates_rays, 4096);
    assert_eq!((d.gameplay.tidebook.allowance_tenths, d.gameplay.tidebook.max_stake), (200, 25));
    assert!((d.gameplay.tidebook.return_rate - 0.95).abs() < 1e-12);
    assert_eq!(d.gameplay.stamps.len(), 3);
    assert_eq!(d.gameplay.stamps.iter().map(|s| s.landings).collect::<Vec<_>>(), vec![1, 2, 3]);
    assert_eq!(d.gameplay.bands.len(), 3);
    assert!(d.gameplay.bands[0].min_lb.is_none());
    assert!(matches!(&d.gameplay.bands[1].min_lb, Some(BandBound::Expr(s)) if s == "typicalHi"));
    assert!(matches!(&d.gameplay.bands[2].max_lb, Some(BandBound::Expr(s)) if s == "recordLb*1.2"));
    assert_eq!(d.gameplay.wake_bonus.len(), 3);
    assert_eq!((d.gameplay.wake_bonus[1].badge.as_deref(), d.gameplay.wake_bonus[1].promote_band), (Some("Wake"), Some(0)));
    assert_eq!(d.gameplay.titan_fight.per_titan.len(), 6);
    assert_eq!(d.gameplay.titan_fight.per_titan[&5].drain, 0.00156);
    assert!(d.gameplay.tidebook_ranks.is_empty());
    let species = &d.species;
    assert_eq!((species.zones.len(), species.rarities.len(), species.styles.len(), species.species.len()), (3, 4, 5, 23));
    assert!(species.structures.is_empty());
    assert_eq!(species.species[0].price, Some(1.04));
    assert_eq!(species.species[5].price, None);
    assert_eq!((d.atolls.len(), d.atolls[0].name.as_str(), d.atolls[0].cx, d.atolls[0].cy), (16, "Coral Keys", 500.0, 500.0));
    assert_eq!((d.titans.len(), d.titans[0].name.as_str(), d.titans[0].base_bounty_cents), (6, "The Commodore", 3000));
    assert_eq!(d.titans[0].weight_lb, [500.0, 750.0]);
    assert_eq!((d.crates.launches.len(), d.crates.stats.len(), d.crates.crates.len()), (3, 6, 3));
    assert_eq!((d.crates.crates[0].max_bought, d.crates.crates[2].max_bought, d.crates.crates[2].legendary_pity), (Some(20), None, Some(25)));
    assert_eq!((d.feed.dispatch.len(), d.feed.dispatch[0].id.as_str()), (16, "TIDE_TURN"));
}

#[test]
fn id_and_order_invariants_hold() {
    let d = titans_data();
    assert_eq!(d.atolls.iter().map(|a| a.index as usize).collect::<Vec<_>>(), (0..16).collect::<Vec<_>>());
    for (a, &(_, cx, cy)) in d.atolls.iter().zip(&crate::archipelago::ATOLLS) {
        assert_eq!((a.cx, a.cy), (cx, cy));
    }
    assert_eq!(d.titans.iter().map(|t| t.id as usize).collect::<Vec<_>>(), (0..6).collect::<Vec<_>>());
    assert_eq!(d.species.species.iter().map(|s| s.id as usize).collect::<Vec<_>>(), (0..23).collect::<Vec<_>>());
    assert_eq!(d.species.zones.iter().map(|z| z.id as usize).collect::<Vec<_>>(), vec![0, 1, 2]);
    assert_eq!(d.species.rarities.iter().map(|r| r.id as usize).collect::<Vec<_>>(), vec![0, 1, 2, 3]);
    assert_eq!(d.crates.launches.iter().map(|l| l.level as usize).collect::<Vec<_>>(), vec![0, 1, 2]);
    assert_eq!(d.crates.crates.iter().map(|c| c.tier as usize).collect::<Vec<_>>(), vec![0, 1, 2]);
    let keys = ["reel", "line", "rod", "market", "luck", "bite"];
    assert_eq!(d.crates.stats.iter().map(|s| s.key.as_str()).collect::<Vec<_>>(), keys);
    let mut ids = BTreeSet::new();
    for line in &d.feed.dispatch {
        assert!(ids.insert(line.id.as_str()), "duplicate feed id {}", line.id);
    }
}

#[test]
fn embedded_data_matches_design_copies_byte_for_byte() {
    let design_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../design/playable/data");
    let files = [
        ("gameplay.json", GAMEPLAY_JSON),
        ("species.json", SPECIES_JSON),
        ("atolls.json", ATOLLS_JSON),
        ("titans.json", TITANS_JSON),
        ("crates.json", CRATES_JSON),
        ("feed.json", FEED_JSON),
    ];
    for (name, embedded) in files {
        let path = design_dir.join(name);
        let disk = std::fs::read(&path).unwrap_or_else(|e| panic!("read {}: {e}", path.display()));
        assert_eq!(embedded.as_bytes(), disk.as_slice(), "{name} diverged from data/titans/{name}");
    }
}
