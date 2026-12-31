//! Canonical `data/titans/*.json`, compiled into every binary.

use crate::archipelago::ATOLLS;
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};
use std::sync::OnceLock;

pub const GAMEPLAY_JSON: &str = include_str!("../../../../data/titans/gameplay.json");
pub const SPECIES_JSON: &str = include_str!("../../../../data/titans/species.json");
pub const ATOLLS_JSON: &str = include_str!("../../../../data/titans/atolls.json");
pub const TITANS_JSON: &str = include_str!("../../../../data/titans/titans.json");
pub const CRATES_JSON: &str = include_str!("../../../../data/titans/crates.json");
pub const FEED_JSON: &str = include_str!("../../../../data/titans/feed.json");

#[derive(Debug)]
pub struct TitansData {
    pub gameplay: GameplayData,
    pub species: SpeciesData,
    pub atolls: Vec<Atoll>,
    pub titans: Vec<Titan>,
    pub crates: CratesData,
    pub feed: FeedData,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GameplayData {
    pub version: u32,
    pub demo_seed: u64,
    pub world: World,
    pub spawn: Spawn,
    pub bots: Bots,
    pub tidebook: Tidebook,
    pub stamps: Vec<Stamp>,
    pub bands: Vec<Band>,
    pub wake_bonus: Vec<WakeBonus>,
    pub ranks: Vec<Rank>,
    pub full_almanac_rank: u8,
    pub full_almanac_stamps: u32,
    pub stamp_total_per_titan: u8,
    pub chat: Chat,
    pub callsign: Callsign,
    pub combat: Combat,
    pub titan_fight: TitanFight,
    pub tidebook_ranks: BTreeMap<String, serde_json::Value>,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct World {
    pub size: f64,
    pub tick_hz: u32,
    pub fight_hz: u32,
    pub period_ticks: u32,
    pub speed: f64,
    pub hotspot_margin: f64,
    pub hotspot_max_jump: f64,
    pub hotspot_radius: f64,
    pub cast_range: f64,
    pub wake_cast_radius: f64,
    pub wake_close_tick: u32,
    pub dock_radius: f64,
    pub atoll_discovery_cents: u64,
    pub wake_crowd_radius: f64,
    pub phase_ticks: PhaseTicks,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PhaseTicks {
    pub surfacing_end: u32,
    pub open_end: u32,
    pub last_call_end: u32,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Spawn {
    pub atoll: u8,
    pub offset_x: f64,
    pub offset_y: f64,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Bots {
    pub react_max_s: f64,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Tidebook {
    pub allowance_tenths: u32,
    pub max_stake: u32,
    pub return_rate: f64,
    pub min_payout: f64,
    pub courtesy_below_tenths: u32,
    pub courtesy_credit_tenths: u32,
    pub candidates_rays: u32,
    pub lock_tick: u32,
    pub quick_stakes: Vec<u32>,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Stamp {
    pub landings: u32,
    pub name: String,
    pub bonus_cents: u64,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Band {
    pub key: String,
    pub name: String,
    pub weight: f64,
    pub mult: f64,
    pub min_lb: Option<String>,
    pub max_lb: Option<String>,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WakeBonus {
    pub badge: Option<String>,
    pub min_crowd: u32,
    pub max_crowd: u32,
    pub bounty_mult: f64,
    pub bite_delta_s: f64,
    pub promote_band: Option<u8>,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(deny_unknown_fields)]
pub struct Rank {
    pub threshold: u32,
    pub name: String,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Chat {
    pub max_bytes: u32,
    pub cooldown_ms: u32,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Callsign {
    pub max_chars: u32,
    #[serde(rename = "default")]
    pub default_callsign: String,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Combat {
    pub fish_bite_min_s: f64,
    pub fish_bite_max_s: f64,
    pub first_cast_bite_cap_s: f64,
    pub wake_bite_factor: f64,
    pub structure_bite_factor: f64,
    pub flee_lockout_s: f64,
    pub titan_bite_min_s: f64,
    pub titan_bite_max_s: f64,
    pub titan_bite_floor_s: f64,
    pub titan_timeout_s: f64,
    pub titan_pause_s: f64,
    pub titan_target_min_s: f64,
    pub titan_target_max_s: f64,
    pub ledger_target_min_s: f64,
    pub ledger_target_max_s: f64,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TitanFight {
    pub base: FightTuning,
    pub per_titan: BTreeMap<u8, FightTuning>,
    pub max_ticks: u32,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(deny_unknown_fields)]
pub struct FightTuning {
    pub h: f64,
    pub fill: f64,
    pub drain: f64,
    pub sc: f64,
    pub rs: f64,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(deny_unknown_fields)]
pub struct SpeciesData {
    pub zones: Vec<Zone>,
    pub rarities: Vec<Rarity>,
    pub styles: Vec<String>,
    pub structures: Vec<Structure>,
    pub species: Vec<Species>,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Zone {
    pub id: u8,
    pub key: String,
    pub name: String,
    pub reward_cents: u64,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Rarity {
    pub id: u8,
    pub key: String,
    pub name: String,
    pub boost_lo: f64,
    pub boost_hi: f64,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(deny_unknown_fields)]
pub struct Structure {
    pub kind: String,
    pub x: f64,
    pub y: f64,
    pub r: f64,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Species {
    pub id: u8,
    pub zone: u8,
    pub name: String,
    pub typical_lo: f64,
    pub typical_hi: f64,
    pub record_lb: f64,
    pub price: Option<f64>,
    pub rarity: u8,
    pub fight: u8,
    pub difficulty: u32,
    pub spawn_weight: u32,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Atoll {
    pub index: u8,
    pub name: String,
    pub station: String,
    pub local: String,
    pub origin_cell: u32,
    pub cx: f64,
    pub cy: f64,
    pub crest: String,
    pub dossier: Vec<String>,
    pub heard: String,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Titan {
    pub id: u8,
    pub name: String,
    pub file: String,
    pub fisher: String,
    pub watch: String,
    pub pronouns: String,
    pub styles: Vec<String>,
    pub thresholds: Vec<f64>,
    pub base_bounty_cents: u64,
    pub bite_window_ms: u32,
    pub weight_lb: [f64; 2],
    pub creature: String,
    pub art: String,
    pub wake: String,
    pub tag_remark: String,
    pub field_notes: Vec<String>,
    pub board_line: String,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(deny_unknown_fields)]
pub struct CratesData {
    pub launches: Vec<Launch>,
    pub stats: Vec<Stat>,
    pub crates: Vec<Crate>,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Launch {
    pub level: u8,
    pub key: String,
    pub name: String,
    pub hold: u32,
    pub price_cents: u64,
    pub zone_max: u8,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(deny_unknown_fields)]
pub struct Stat {
    pub key: String,
    pub name: String,
    pub cap: f64,
    pub description: String,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Crate {
    pub tier: u8,
    pub key: String,
    pub name: String,
    pub launch_level: u8,
    pub base_price_cents: u64,
    pub max_bought: Option<u32>,
    pub p_common: f64,
    pub p_rare: f64,
    pub p_epic: f64,
    pub p_legendary: f64,
    pub epic_pity: u32,
    pub epic_soft: Option<u32>,
    pub legendary_pity: Option<u32>,
    pub legendary_soft: Option<u32>,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(deny_unknown_fields)]
pub struct FeedData {
    pub dispatch: Vec<DispatchLine>,
}
#[derive(Deserialize, Debug, Clone)]
#[serde(deny_unknown_fields)]
pub struct DispatchLine {
    pub id: String,
    pub voice: String,
    pub line: String,
}

pub fn titans_data() -> &'static TitansData {
    static DATA: OnceLock<TitansData> = OnceLock::new();
    DATA.get_or_init(|| {
        let data = TitansData {
            gameplay: serde_json::from_str(GAMEPLAY_JSON).expect("data/titans/gameplay.json is invalid"),
            species: serde_json::from_str(SPECIES_JSON).expect("data/titans/species.json is invalid"),
            atolls: serde_json::from_str(ATOLLS_JSON).expect("data/titans/atolls.json is invalid"),
            titans: serde_json::from_str(TITANS_JSON).expect("data/titans/titans.json is invalid"),
            crates: serde_json::from_str(CRATES_JSON).expect("data/titans/crates.json is invalid"),
            feed: serde_json::from_str(FEED_JSON).expect("data/titans/feed.json is invalid"),
        };
        validate(&data);
        data
    })
}

fn assert_ordered<T>(items: &[T], name: &str, id: impl Fn(&T) -> usize) {
    for (i, item) in items.iter().enumerate() {
        assert_eq!(id(item), i, "{name} ids must be 0..n in order");
    }
}

fn validate(data: &TitansData) {
    assert_eq!(data.atolls.len(), 16, "expected 16 atolls");
    assert_ordered(&data.atolls, "atoll", |a| a.index as usize);
    for (atoll, &(_, cx, cy)) in data.atolls.iter().zip(&ATOLLS) {
        assert!((atoll.cx - cx).abs() < 1e-9 && (atoll.cy - cy).abs() < 1e-9, "atoll {} centre mismatch", atoll.index);
    }
    assert_eq!(data.titans.len(), 6, "expected 6 titans");
    assert_ordered(&data.titans, "titan", |t| t.id as usize);
    assert_ordered(&data.species.species, "species", |s| s.id as usize);
    assert_ordered(&data.species.zones, "zone", |z| z.id as usize);
    assert_ordered(&data.species.rarities, "rarity", |r| r.id as usize);
    for species in &data.species.species {
        assert!(
            (species.zone as usize) < data.species.zones.len() && (species.rarity as usize) < data.species.rarities.len() && (species.fight as usize) < data.species.styles.len(),
            "species {} references an unknown zone, rarity, or style",
            species.id
        );
    }
    assert!(data.gameplay.world.wake_cast_radius >= data.gameplay.world.hotspot_radius, "wakeCastRadius must cover hotspotRadius");
    assert!(data.gameplay.tidebook.lock_tick <= data.gameplay.world.wake_close_tick && data.gameplay.world.wake_close_tick < data.gameplay.world.period_ticks, "wakeCloseTick must sit in [lockTick, periodTicks)");
    assert!(data.gameplay.tidebook_ranks.is_empty(), "tidebookRanks must stay empty until typed");
    assert_eq!(data.gameplay.titan_fight.per_titan.len(), 6, "expected 6 perTitan entries");
    assert!(data.gameplay.titan_fight.per_titan.keys().copied().eq(0u8..6), "perTitan keys must be 0..6");
    assert_eq!(data.crates.launches.len(), 3, "expected 3 launches");
    assert_ordered(&data.crates.launches, "launch level", |l| l.level as usize);
    assert_eq!(data.crates.stats.len(), 6, "expected 6 stats");
    let stat_keys = ["reel", "line", "rod", "market", "luck", "bite"];
    for (stat, key) in data.crates.stats.iter().zip(stat_keys) {
        assert_eq!(stat.key.as_str(), key, "stats must be in canonical order");
    }
    assert_eq!(data.crates.crates.len(), 3, "expected 3 crate tiers");
    assert_ordered(&data.crates.crates, "crate tier", |c| c.tier as usize);
    assert!(!data.feed.dispatch.is_empty(), "feed dispatch must not be empty");
    let mut ids = BTreeSet::new();
    for line in &data.feed.dispatch {
        assert!(!line.id.is_empty() && !line.line.is_empty(), "feed lines must be populated");
        assert!(ids.insert(line.id.as_str()), "duplicate feed id {}", line.id);
    }
}
