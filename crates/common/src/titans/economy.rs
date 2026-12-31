//! Pure, IO-free Tides of Titans economy: launches, crates, pity and card picks.
use crate::rng::SplitMix64;
use crate::titans::data::{titans_data, Crate};
use crate::titans::rules::{round3, sanitize, stat_effs, NUM_STATS};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RejectReason { BadInput, BadState, Locked, NotAtTown, PendingBox, NeedBoat, SoldOut, NoMoney, Empty, AlreadyOwned }
impl RejectReason {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::BadInput => "BAD_INPUT", Self::BadState => "BAD_STATE", Self::Locked => "LOCKED", Self::NotAtTown => "NOT_AT_TOWN",
            Self::PendingBox => "PENDING_BOX", Self::NeedBoat => "NEED_BOAT", Self::SoldOut => "SOLD_OUT", Self::NoMoney => "NO_MONEY",
            Self::Empty => "EMPTY", Self::AlreadyOwned => "ALREADY_OWNED",
        }
    }
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Reject { pub reason: RejectReason, pub message: String }
fn rej(reason: RejectReason, message: &str) -> Reject { Reject { reason, message: message.to_string() } }
#[derive(Clone, Debug, PartialEq)]
pub struct PlayerState { pub cash_cents: u64, pub launch_level: u8, pub stats: [f64; NUM_STATS], pub eff: [f64; NUM_STATS], pub hold: Vec<u64> }
impl Default for PlayerState {
    fn default() -> Self { let stats = [0.0; NUM_STATS]; Self { cash_cents: 0, launch_level: 0, stats, eff: stat_effs(&stats), hold: Vec::new() } }
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Card {
    pub index: u8, pub stat: u8, pub stat_key: &'static str, pub stat_name: &'static str,
    pub rarity: u8, pub rarity_name: &'static str, pub boost: f64,
}
#[derive(Clone, Debug, PartialEq)]
pub struct PendingPick { pub tier: u8, pub price_cents: u64, pub cards: [Card; 3] }
#[derive(Clone, Debug, PartialEq)]
pub struct CrateState { pub bought: [u32; 3], pub since_epic: [u32; 3], pub since_legendary: [u32; 3], pub pending_pick: Option<PendingPick> }
impl Default for CrateState {
    fn default() -> Self { Self { bought: [0; 3], since_epic: [0; 3], since_legendary: [0; 3], pending_pick: None } }
}
/// Box price in cents: base * (1 + 0.12 n)^1.5.
pub fn box_price_cents(c: &Crate, bought: u32) -> u64 {
    let x = 1.0 + 0.12 * bought as f64; (c.base_price_cents as f64 * x * x.sqrt()).round() as u64
}
/// Odds [common, rare, epic, legendary] with soft/hard pity.
pub fn box_odds(c: &Crate, since_epic: u32, since_legendary: u32) -> [f64; 4] {
    let (mut e, mut l) = (c.p_epic, c.p_legendary);
    if let Some(soft) = c.epic_soft { if since_epic >= soft { e += since_epic.saturating_sub(soft).saturating_add(1) as f64 * (0.34 - c.p_epic).max(0.0) / (c.epic_pity as i64 - soft as i64).max(1) as f64; } }
    if c.p_legendary > 0.0 {
        if let (Some(soft), Some(pity)) = (c.legendary_soft, c.legendary_pity) {
            if since_legendary >= soft { l += since_legendary.saturating_sub(soft).saturating_add(1) as f64 * (0.34 - c.p_legendary).max(0.0) / (pity as i64 - soft as i64).max(1) as f64; }
        }
    }
    l = l.min(1.0); e = e.min(1.0 - l);
    let r = c.p_rare.min(1.0 - l - e);
    [(1.0 - l - e - r).max(0.0), r, e, l]
}
pub fn tier_from_u(odds: &[f64; 4], u: f64) -> u8 {
    if u.is_nan() { return 0; } if u < odds[3] { 3 } else if u < odds[3] + odds[2] { 2 } else if u < odds[3] + odds[2] + odds[1] { 1 } else { 0 }
}
pub fn boost_amount(rarity: u8, u: f64) -> f64 {
    let r = &titans_data().species.rarities[rarity as usize]; round3(r.boost_lo + sanitize(u) * (r.boost_hi - r.boost_lo))
}
pub fn hold_cap(launch_level: u8) -> u32 {
    let ls = &titans_data().crates.launches; ls.get(launch_level as usize).unwrap_or(&ls[0]).hold
}
/// Launch zone gating: zone must be within the owned launch's zoneMax.
pub fn zone_allowed(launch_level: u8, zone: u8) -> bool {
    let ls = &titans_data().crates.launches; zone <= ls.get(launch_level as usize).unwrap_or(&ls[0]).zone_max
}
/// Castable zone after clamping open water to the owned launch's zoneMax.
pub fn effective_zone(launch_level: u8, water_zone: u8) -> u8 {
    let ls = &titans_data().crates.launches; water_zone.min(ls.get(launch_level as usize).unwrap_or(&ls[0]).zone_max)
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SellResult { pub count: usize, pub total_cents: u64, pub cash_cents: u64 }
/// Sell the whole hold (docked only).
pub fn sell_hold(p: &mut PlayerState, docked: bool) -> Result<SellResult, Reject> {
    if !docked { return Err(rej(RejectReason::NotAtTown, "Dock at a station to sell.")); }
    if p.hold.is_empty() { return Err(rej(RejectReason::Empty, "Your hold is empty.")); }
    let (count, total_cents) = (p.hold.len(), p.hold.iter().fold(0u64, |a, &v| a.saturating_add(v)));
    p.hold.clear(); p.cash_cents = p.cash_cents.saturating_add(total_cents);
    Ok(SellResult { count, total_cents, cash_cents: p.cash_cents })
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BuyLaunchResult { pub level: u8, pub name: &'static str, pub price_cents: u64, pub cash_cents: u64, pub hold_cap: u32, pub launch_level: u8 }
/// Buy the next launch only (docked, cash up front).
pub fn buy_launch(p: &mut PlayerState, docked: bool, level: i64) -> Result<BuyLaunchResult, Reject> {
    let ls = &titans_data().crates.launches;
    if level < 0 || level as usize >= ls.len() { return Err(rej(RejectReason::BadInput, "Unknown launch.")); }
    let level = level as u8;
    if !docked { return Err(rej(RejectReason::NotAtTown, "Dock at a station to buy a launch.")); }
    if level <= p.launch_level { return Err(rej(RejectReason::AlreadyOwned, "You already own that launch.")); }
    if level != p.launch_level.saturating_add(1) { return Err(rej(RejectReason::NeedBoat, "Buy the next launch up first.")); }
    let l = &ls[level as usize];
    if p.cash_cents < l.price_cents { return Err(rej(RejectReason::NoMoney, "Not enough cash for that launch.")); }
    p.cash_cents -= l.price_cents; p.launch_level = level;
    Ok(BuyLaunchResult { level, name: &l.name, price_cents: l.price_cents, cash_cents: p.cash_cents, hold_cap: l.hold, launch_level: p.launch_level })
}
#[derive(Clone, Debug, PartialEq)]
pub struct CrateReveal { pub tier: u8, pub price_cents: u64, pub cards: [Card; 3], pub cash_cents: u64 }
/// Open a supply crate: gating, odds/pity, deterministic card reveal, pending pick.
pub fn open_crate(p: &mut PlayerState, cr: &mut CrateState, rng: &mut SplitMix64, tick: u32, docked: bool, tier: i64) -> Result<CrateReveal, Reject> {
    let d = titans_data();
    let Some(c) = (if tier >= 0 { d.crates.crates.iter().find(|c| c.tier as i64 == tier) } else { None }) else {
        return Err(rej(RejectReason::BadInput, "Unknown supply crate."));
    };
    if tick % d.gameplay.world.period_ticks >= d.gameplay.world.phase_ticks.open_end { return Err(rej(RejectReason::Locked, "Crates pause while the tide turns.")); }
    if !docked { return Err(rej(RejectReason::NotAtTown, "Dock at a station to open a crate.")); }
    if cr.pending_pick.is_some() { return Err(rej(RejectReason::PendingBox, "Choose one card from the open crate first.")); }
    if p.launch_level < c.launch_level {
        let name = d.crates.launches.get(c.launch_level as usize).map(|l| l.name.as_str()).unwrap_or("a bigger launch");
        return Err(rej(RejectReason::NeedBoat, &format!("Needs {name}.")));
    }
    let i = d.crates.crates.iter().position(|x| x.tier == c.tier).unwrap();
    let bought = cr.bought[i];
    if c.max_bought.is_some_and(|max| bought >= max) { return Err(rej(RejectReason::SoldOut, "That crate is sold out for this watch.")); }
    let price_cents = box_price_cents(c, bought);
    if p.cash_cents < price_cents { return Err(rej(RejectReason::NoMoney, "Not enough cash for that crate.")); }
    let odds = box_odds(c, cr.since_epic[i], cr.since_legendary[i]);
    let mut tiers = [tier_from_u(&odds, rng.f64()), tier_from_u(&odds, rng.f64()), tier_from_u(&odds, rng.f64())];
    let rolled_best = tiers.iter().copied().max().unwrap_or(0);
    if rolled_best < 2 && cr.since_epic[i].saturating_add(1) >= c.epic_pity { tiers[0] = 2; }
    if c.legendary_pity.is_some_and(|pity| rolled_best < 3 && cr.since_legendary[i].saturating_add(1) >= pity) { tiers[0] = 3; }
    if bought == 0 && rolled_best < 1 && tiers[0] == 0 { tiers[0] = 1; }
    tiers.swap(0, rng.below(3) as usize);
    let best = tiers.iter().copied().max().unwrap_or(0);
    let mut stat_order = [0u8, 1, 2, 3, 4, 5];
    for k in 0..3 { stat_order.swap(k, k + rng.below((6 - k) as u32) as usize); }
    let mut cards = [Card { index: 0, stat: 0, stat_key: "", stat_name: "", rarity: 0, rarity_name: "", boost: 0.0 }; 3];
    for k in 0..3 {
        let (rarity, stat) = (tiers[k], stat_order[k]);
        let (sd, rd) = (&d.crates.stats[stat as usize], &d.species.rarities[rarity as usize]);
        cards[k] = Card { index: k as u8, stat, stat_key: &sd.key, stat_name: &sd.name, rarity, rarity_name: &rd.name, boost: boost_amount(rarity, rng.f64()) };
    }
    p.cash_cents -= price_cents; cr.bought[i] = bought.saturating_add(1);
    cr.since_epic[i] = if best >= 2 { 0 } else { cr.since_epic[i].saturating_add(1) };
    cr.since_legendary[i] = if best >= 3 { 0 } else { cr.since_legendary[i].saturating_add(1) };
    cr.pending_pick = Some(PendingPick { tier: c.tier, price_cents, cards });
    Ok(CrateReveal { tier: c.tier, price_cents, cards, cash_cents: p.cash_cents })
}
#[derive(Clone, Debug, PartialEq)]
pub struct CrateKept {
    pub tier: u8, pub index: u8, pub stat: u8, pub stat_key: &'static str, pub stat_name: &'static str,
    pub rarity: u8, pub rarity_name: &'static str, pub boost: f64, pub eff: [f64; NUM_STATS], pub stats: [f64; NUM_STATS],
}
/// Pick one revealed card, apply its stat boost and recompute effective stats.
pub fn pick_crate(p: &mut PlayerState, cr: &mut CrateState, index: i64) -> Result<CrateKept, Reject> {
    let Some(pick) = cr.pending_pick.take() else { return Err(rej(RejectReason::BadState, "No supply crate is open.")); };
    if !(0..3).contains(&index) { cr.pending_pick = Some(pick); return Err(rej(RejectReason::BadInput, "Pick card 0, 1 or 2.")); }
    let card = pick.cards[index as usize];
    p.stats[card.stat as usize] += card.boost; p.eff = stat_effs(&p.stats);
    Ok(CrateKept { tier: pick.tier, index: card.index, stat: card.stat, stat_key: card.stat_key, stat_name: card.stat_name, rarity: card.rarity, rarity_name: card.rarity_name, boost: card.boost, eff: p.eff, stats: p.stats })
}
