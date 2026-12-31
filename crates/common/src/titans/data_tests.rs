use super::data::*;
use std::path::Path;

#[test]
fn canonical_values_load_from_all_six_files() {
    let d = titans_data();
    assert_eq!(d.gameplay.version, 1);
    assert_eq!(d.gameplay.demo_seed, 45);
    assert_eq!(d.gameplay.world.period_ticks, 1200);
    assert_eq!(d.gameplay.world.atoll_discovery_cents, 1500);
    assert_eq!((d.crates.launches[2].price_cents, d.crates.crates[2].base_price_cents), (35000, 15000));
    assert_eq!((d.titans[2].bite_window_ms, d.titans[4].bite_window_ms), (900, 850));
    assert_eq!(d.gameplay.world.phase_ticks.open_end, 900);
    assert_eq!((d.gameplay.world.cast_range, d.gameplay.world.wake_cast_radius, d.gameplay.world.wake_close_tick), (160.0, 280.0, 1140));
    assert_eq!(d.gameplay.tidebook.candidates_rays, 4096);
    assert_eq!((d.gameplay.tidebook.allowance_tenths, d.gameplay.tidebook.max_stake), (200, 25));
    assert!((d.gameplay.tidebook.return_rate - 0.95).abs() < 1e-12);
    assert_eq!(d.gameplay.stamps.len(), 3);
    assert_eq!(d.gameplay.stamps.iter().map(|s| s.landings).collect::<Vec<_>>(), vec![1, 2, 3]);
    assert_eq!(d.gameplay.bands.len(), 3);
    assert!(d.gameplay.bands[0].min_lb.is_none());
    assert_eq!(d.gameplay.bands[1].min_lb.as_deref(), Some("typicalHi"));
    assert_eq!(d.gameplay.bands[2].max_lb.as_deref(), Some("recordLb*1.2"));
    assert_eq!(d.gameplay.wake_bonus.len(), 3);
    assert_eq!((d.gameplay.wake_bonus[1].badge.as_deref(), d.gameplay.wake_bonus[1].promote_band), (Some("Wake"), Some(0)));
    assert_eq!(d.gameplay.titan_fight.per_titan[&5].drain, 0.00156);
    let species = &d.species;
    assert_eq!((species.zones.len(), species.rarities.len(), species.styles.len(), species.species.len()), (3, 4, 5, 23));
    assert!(species.structures.is_empty());
    assert_eq!(species.species[0].price, Some(1.04));
    assert_eq!(species.species[5].price, None);
    assert_eq!(d.atolls[0].name, "Coral Keys");
    assert_eq!((d.titans[0].name.as_str(), d.titans[0].base_bounty_cents, d.titans[0].weight_lb), ("The Commodore", 3000, [500.0, 750.0]));
    assert_eq!((d.crates.crates[0].max_bought, d.crates.crates[2].max_bought, d.crates.crates[2].legendary_pity), (Some(20), None, Some(25)));
    assert_eq!((d.feed.dispatch.len(), d.feed.dispatch[0].id.as_str()), (16, "TIDE_TURN"));
}

#[test]
fn unknown_fields_are_rejected() {
    let err = serde_json::from_str::<Rank>(r#"{"threshold":0,"name":"x","extra":1}"#).unwrap_err();
    assert!(err.to_string().contains("unknown field"), "{err}");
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
