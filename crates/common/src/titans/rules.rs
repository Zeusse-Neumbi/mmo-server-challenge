//! Pure, IO-free Tides of Titans fishing rules, gear caps, Wake bonus and timers.
use crate::rng::SplitMix64;
use crate::sim::FightParams;
use crate::titans::data::{titans_data, Band, Species, Titan};

pub const NUM_STATS: usize = 6;
pub const STAT_REEL: usize = 0; pub const STAT_LINE: usize = 1; pub const STAT_ROD: usize = 2;
pub const STAT_MARKET: usize = 3; pub const STAT_LUCK: usize = 4; pub const STAT_BITE: usize = 5;
pub const BAND_NORMAL: u8 = 0; pub const BAND_TROPHY: u8 = 1; pub const BAND_RECORD: u8 = 2;
pub const GAME_RNG_DOMAIN: u64 = 0x6761_6d65; // "game"
/// Gameplay RNG substream, independent of the hotspot path stream.
pub fn game_rng(seed: u64) -> SplitMix64 { SplitMix64(seed ^ GAME_RNG_DOMAIN) }
pub(crate) fn sanitize(v: f64) -> f64 { if v.is_nan() { 0.0 } else { v } }
pub fn round2(v: f64) -> f64 { let v = sanitize(v); (v * 100.0 + 1e-9).floor() / 100.0 }
pub fn round3(v: f64) -> f64 { let v = sanitize(v); (v * 1000.0).round() / 1000.0 }
pub fn round6(v: f64) -> f64 { let v = sanitize(v); (v * 1e6).round() / 1e6 }
/// Diminishing returns: cap * (1 - e^(-total/cap)), cap from crates.json stats.
pub fn stat_eff(index: usize, total: f64) -> f64 { let cap = titans_data().crates.stats[index].cap; let total = sanitize(total); cap * (1.0 - (-total / cap).exp()) }
pub fn stat_effs(totals: &[f64; NUM_STATS]) -> [f64; NUM_STATS] { std::array::from_fn(|i| stat_eff(i, totals[i])) }
/// Base difficulty plus up to +0.25 for fish heavier than the median. 0..1.
pub fn fight_difficulty(sp: &Species, weight_hundredths: u32) -> f64 {
    let median = (sp.typical_lo * sp.typical_hi).sqrt();
    (sp.difficulty as f64 / 100.0 + 0.25 * (weight_hundredths as f64 / 100.0 / median).ln().max(0.0) / (sp.record_lb / median).ln()).min(1.0)
}
pub fn fight_params(sp: &Species, difficulty: f64, rod: f64, reel: f64, line: f64) -> FightParams {
    FightParams {
        h: round6(0.2 * (1.0 + rod)), fill: round6(0.0025 * (1.0 + reel)), drain: round6(0.0022 * (1.0 + 0.6 * difficulty) * (1.0 - line)),
        sc: round6(0.6 + 0.9 * difficulty), rs: round6(1.3 - 0.7 * difficulty), style: sp.fight, max_ticks: 7200,
    }
}
pub fn hook_window_for_difficulty(difficulty: u32) -> u32 { ((1500.0 - difficulty as f64 * 10.0).clamp(500.0, 1500.0)).round() as u32 }
pub fn hook_window_ms(sp: &Species) -> u32 { hook_window_for_difficulty(sp.difficulty) }
/// Species-roll weight; wake/frenzy adds the 0.75 bonus scaled by rarity.
pub fn species_weight(sp: &Species, luck: f64, wake: bool) -> f64 { let luck = sanitize(luck); sp.spawn_weight as f64 * (1.0 + (luck + if wake { 0.75 } else { 0.0 }) * sp.rarity as f64) }
/// Weighted species draw: smallest -ln(1-u)/w wins, one draw per species.
pub fn pick_species<'a, I>(species: I, luck: f64, frenzy: bool, draws: &mut impl FnMut() -> f64) -> Option<&'a Species> where I: IntoIterator<Item = &'a Species> {
    let (mut best, mut best_key) = (None, f64::INFINITY);
    for sp in species { let (w, u) = (species_weight(sp, luck, frenzy), sanitize(draws())); if w > 0.0 { let key = -(1.0 - u).ln() / w; if key < best_key { best_key = key; best = Some(sp); } } }
    best
}
/// Weight roll; returns (weight in hundredths of a lb, band).
pub fn roll_weight(sp: &Species, luck: f64, u: f64, a: f64, b: f64) -> (u32, u8) {
    let (luck, u, a, b) = (sanitize(luck), sanitize(u), sanitize(a), sanitize(b)); let (rec, tro) = (0.0005 * (1.0 + 2.0 * luck), 0.0105 * (1.0 + luck));
    let (mut w, band) = if u < rec { (sp.record_lb * (0.85 + 0.15 * a), BAND_RECORD) }
    else if u < tro { (sp.typical_hi + (sp.record_lb - sp.typical_hi) * 0.6 * a, BAND_TROPHY) }
    else {
        let mu = (sp.typical_lo.ln() + sp.typical_hi.ln()) / 2.0;
        let sg = (sp.typical_hi / sp.typical_lo).ln() / 2.5631;
        let g = (-2.0 * (1.0 - a).ln()).sqrt() * (2.0 * std::f64::consts::PI * b).cos();
        ((mu + sg * g).exp().min(sp.typical_hi * 1.35).max(0.2), BAND_NORMAL)
    };
    w = if w < 10.0 { (w * 100.0).round() / 100.0 } else { (w * 10.0).round() / 10.0 };
    ((w * 100.0).round() as u32, band)
}
pub fn fish_value_cents(sp: &Species, weight_hundredths: u32, market_eff: f64) -> u64 {
    sp.price.map_or(0, |p| (weight_hundredths as f64 / 100.0 * p * (1.0 + sanitize(market_eff)) * 100.0).round() as u64)
}
pub fn bounty_cents(sp: &Species, weight_hundredths: u32) -> u64 { if sp.price.is_none() { weight_hundredths as u64 } else { 0 } }
pub fn looks_inhuman(toggles: usize, ticks: u32) -> bool { toggles as f64 / (ticks as f64 / 60.0).max(1.0) > 15.0 }
/// Weighted band draw (ordinary/trophy/record).
pub fn roll_band(bands: &[Band], u: f64) -> usize {
    let (total, mut acc) = (bands.iter().map(|b| b.weight).sum::<f64>(), 0.0); let u = sanitize(u);
    for (i, b) in bands.iter().enumerate() { acc += b.weight / total; if u < acc { return i; } }
    bands.len().saturating_sub(1)
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct WakeRow { pub badge: Option<&'static str>, pub min_crowd: u32, pub max_crowd: u32, pub bounty_mult: f64, pub bite_delta_s: f64, pub promote_band: u8 }
/// Wake/Stampede crowd row. Band promotion is intentionally always disabled (0).
pub fn wake_row_for_crowd(crowd: u32) -> WakeRow {
    let rows = &titans_data().gameplay.wake_bonus;
    let r = rows.iter().find(|r| crowd >= r.min_crowd && crowd <= r.max_crowd).unwrap_or(&rows[0]);
    WakeRow { badge: r.badge.as_deref(), min_crowd: r.min_crowd, max_crowd: r.max_crowd, bounty_mult: r.bounty_mult, bite_delta_s: r.bite_delta_s, promote_band: 0 }
}
/// Titan weight in hundredths inside the rolled band's ordered sub-range.
pub fn roll_titan_weight(titan: &Titan, band: i32, u: f64) -> u32 {
    let (w_lo, w_hi) = (titan.weight_lb[0], titan.weight_lb[1].max(titan.weight_lb[0]));
    let lo = (w_lo * 100.0).round() as i64; let hi = ((w_hi * 100.0).round() as i64).max(lo); let span = hi - lo + 1;
    let (cut1, cut2) = (hi.min(lo + span / 3), hi.min(lo + (span * 2) / 3));
    let (start, end) = match band.clamp(0, 2) { 0 => (lo, cut1 - 1), 1 => (cut1, cut2 - 1), _ => (cut2, hi) };
    let end = end.max(start);
    (start + (sanitize(u).clamp(0.0, 0.999_999_999) * (end - start + 1) as f64).floor() as i64) as u32
}
/// Whole-dollar rounded Titan bounty (band and Wake multipliers applied).
pub fn titan_bounty_cents(titan: &Titan, band_mult: f64, wake_bounty_mult: f64) -> u64 { ((titan.base_bounty_cents as f64 * sanitize(band_mult) * sanitize(wake_bounty_mult)) / 100.0).round() as u64 * 100 }
#[derive(Clone, Debug, PartialEq)]
pub struct RankInfo { pub rank_index: usize, pub rank_name: &'static str, pub points: u32, pub next_rank: Option<(u32, &'static str)>, pub full_almanac: bool }
pub fn compute_rank(stamps_earned: u32, seen_count: u32) -> RankInfo {
    let g = &titans_data().gameplay; let points = stamps_earned.saturating_add(seen_count / 4);
    let mut idx = 0usize; for (i, r) in g.ranks.iter().enumerate() { if r.threshold <= points { idx = i; } }
    let (full_rank, full_almanac) = (g.full_almanac_rank as usize, stamps_earned >= g.full_almanac_stamps);
    if idx >= full_rank && !full_almanac { idx = full_rank.saturating_sub(1); }
    idx = idx.min(g.ranks.len().saturating_sub(1)); let r = &g.ranks[idx];
    RankInfo { rank_index: idx, rank_name: &r.name, points, next_rank: g.ranks.get(idx + 1).map(|n| (n.threshold, n.name.as_str())), full_almanac }
}
pub fn stamp_tier_index(landings: u32) -> i32 { let mut idx = -1i32; for (i, s) in titans_data().gameplay.stamps.iter().enumerate() { if landings >= s.landings { idx = i as i32; } } idx }
pub fn stamp_bonus_cents(tier_index: i32) -> u64 { usize::try_from(tier_index).ok().and_then(|i| titans_data().gameplay.stamps.get(i)).map(|s| s.bonus_cents).unwrap_or(0) }
pub fn stamp_name(tier_index: i32) -> Option<&'static str> { usize::try_from(tier_index).ok().and_then(|i| titans_data().gameplay.stamps.get(i)).map(|s| s.name.as_str()) }
/// Tick at which a bite lands after a delay in seconds.
pub fn bite_tick(tick: u32, delay_s: f64) -> u32 { tick.saturating_add(((sanitize(delay_s) * titans_data().gameplay.world.tick_hz as f64).ceil() as u32).max(1)) }
/// Fish bite delay in seconds (wake/structure factors, floor, first-cast cap).
pub fn fish_bite_delay(u: f64, bite_eff: f64, in_wake: bool, on_structure: bool, first_cast_done: bool) -> f64 {
    let c = &titans_data().gameplay.combat; let mut d = (c.fish_bite_min_s + sanitize(u) * (c.fish_bite_max_s - c.fish_bite_min_s)) * (1.0 - sanitize(bite_eff));
    if in_wake { d *= c.wake_bite_factor; } if on_structure { d *= c.structure_bite_factor; }
    d = d.max(1.5); if !first_cast_done { d = d.min(c.first_cast_bite_cap_s); } d
}
/// Titan bite delay in seconds (Wake delta, floor, first-cast cap).
pub fn titan_bite_delay(u: f64, bite_eff: f64, bite_delta_s: f64, first_cast_done: bool) -> f64 {
    let c = &titans_data().gameplay.combat; let raw = (c.titan_bite_min_s + sanitize(u) * (c.titan_bite_max_s - c.titan_bite_min_s)) * (1.0 - sanitize(bite_eff));
    let mut d = c.titan_bite_floor_s.max(raw - sanitize(bite_delta_s)); if !first_cast_done { d = d.min(c.first_cast_bite_cap_s); } d
}
pub fn roll_nibbles(rng: &mut SplitMix64, tick: u32, delay_s: f64, bite_tick: u32) -> Vec<u32> {
    let (n, hz) = (rng.below(3), titans_data().gameplay.world.tick_hz as f64); let mut out = Vec::new();
    for _ in 0..n { let tk = tick.saturating_add(((sanitize(delay_s) * (0.3 + 0.55 * rng.f64()) * hz).ceil() as u32).max(1)); if tk < bite_tick { out.push(tk); } }
    out.sort_unstable(); out
}
#[derive(Clone, Debug, PartialEq)]
pub struct FishCast { pub species_id: u8, pub weight_hundredths: u32, pub band: u8, pub difficulty: f64, pub window_ms: u32, pub bite_tick: u32, pub nibbles: Vec<u32> }
/// Deterministic fish cast timers and rolls (draw order matches fishing.js).
pub fn cast_fish(rng: &mut SplitMix64, tick: u32, first_cast_done: bool, zone: u8, luck: f64, bite_eff: f64, in_wake: bool, on_structure: bool) -> FishCast {
    let d = titans_data();
    let sp = pick_species(d.species.species.iter().filter(|s| s.zone == zone), luck, in_wake, &mut || rng.f64()).unwrap_or(&d.species.species[0]);
    let (weight_hundredths, band) = roll_weight(sp, luck, rng.f64(), rng.f64(), rng.f64()); let difficulty = fight_difficulty(sp, weight_hundredths);
    let delay = fish_bite_delay(rng.f64(), bite_eff, in_wake, on_structure, first_cast_done); let bt = bite_tick(tick, delay);
    FishCast { species_id: sp.id, weight_hundredths, band, difficulty, window_ms: hook_window_ms(sp), bite_tick: bt, nibbles: roll_nibbles(rng, tick, delay, bt) }
}
#[derive(Clone, Debug, PartialEq)]
pub struct TitanCast { pub bite_tick: u32, pub nibbles: Vec<u32> }
/// Deterministic Titan cast timers (draw order matches castTitan in fishing.js).
pub fn cast_titan_timers(rng: &mut SplitMix64, tick: u32, first_cast_done: bool, bite_eff: f64, wake: &WakeRow) -> TitanCast {
    let delay = titan_bite_delay(rng.f64(), bite_eff, wake.bite_delta_s, first_cast_done); let bt = bite_tick(tick, delay);
    TitanCast { bite_tick: bt, nibbles: roll_nibbles(rng, tick, delay, bt) }
}
#[derive(Clone, Debug, PartialEq)]
pub struct TagOutcome {
    pub rolled_band: usize, pub promote_band: u8, pub band: usize, pub band_name: &'static str, pub base_bounty_cents: u64,
    pub bounty_cents: u64, pub weight_hundredths: u32, pub best_weight_hundredths: u32, pub landings: u32, pub stamp_tier_index: i32,
    pub stamp_tier: Option<&'static str>, pub stamp_bonus_cents: u64, pub new_stamp: bool, pub stamps: [bool; 3], pub stamps_total: u32, pub rank: RankInfo, pub cash_cents: u64,
}
/// Pure C_TAG resolution: band roll, Wake bounty, weight, stamps and rank.
pub fn tag_titan(titan: &Titan, wake: &WakeRow, prior_landings: u32, prior_stamps_total: u32, mut stamps: [bool; 3], prior_best: u32, seen_count: u32, cash_cents: u64, rng: &mut SplitMix64) -> TagOutcome {
    let bands = &titans_data().gameplay.bands; let rolled_band = roll_band(bands, rng.f64()); let promote_band = wake.promote_band;
    let band = rolled_band.saturating_add(promote_band as usize).min(bands.len() - 1); let base_bounty_cents = titan.base_bounty_cents;
    let bounty_cents = titan_bounty_cents(titan, bands[band].mult, wake.bounty_mult); let weight_hundredths = roll_titan_weight(titan, band as i32, rng.f64());
    let landings = prior_landings.saturating_add(1); let stamp_tier_index = stamp_tier_index(landings); let (mut new_stamp, mut bonus) = (false, 0u64);
    if let Ok(tier) = usize::try_from(stamp_tier_index) {
        if let Some(slot) = stamps.get_mut(tier) { if !*slot { new_stamp = true; bonus = stamp_bonus_cents(stamp_tier_index); } }
        for slot in stamps.iter_mut().take(tier.saturating_add(1)) { *slot = true; }
    }
    let stamps_total = prior_stamps_total.saturating_add(u32::from(new_stamp));
    TagOutcome {
        rolled_band, promote_band, band, band_name: &bands[band].name, base_bounty_cents, bounty_cents, weight_hundredths,
        best_weight_hundredths: prior_best.max(weight_hundredths), landings, stamp_tier_index, stamp_tier: stamp_name(stamp_tier_index),
        stamp_bonus_cents: bonus, new_stamp, stamps, stamps_total, rank: compute_rank(stamps_total, seen_count), cash_cents: cash_cents.saturating_add(bounty_cents).saturating_add(bonus),
    }
}
