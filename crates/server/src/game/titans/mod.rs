//! Sparse Tides of Titans state attached to `World` (docs/TITANS_PROTOCOL.md).
mod economy;
mod fishing;
#[allow(dead_code)]
mod sync;
mod tidebook;
#[cfg(test)]
mod econ_tests;
#[cfg(test)]
mod fairplay_tests;
#[cfg(test)]
mod fishing_tests;
#[cfg(test)]
mod tests;
use super::World;
use std::collections::{BTreeMap, HashMap};
use tide::proto::*;
use tide::sim::FightParams;
use tide::titans::clock::{period_of, tick_in_period, titan_id_for_period, wake_close_tick, Hotspot, TitansHotspotPath};
use tide::titans::data::titans_data;
use tide::titans::proto::*;
use tide::titans::rules;
use tide::titans::tidebook::{Candidate, Tidebook};
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct HoldFish { pub species_id: u8, pub weight_hundredths: u32, pub band: u8, pub value_cents: u64 }
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct TitansCast { pub x: f64, pub y: f64, pub kind: u8, pub zone: u8, pub phase: u8, pub species_id: u8, pub titan_id: u8, pub cast_tick: u32, pub bite_tick: u32, pub deadline_tick: u32, pub window_ms: u32, pub wake_crowd: u16, pub wake_badge: String, pub wake_promote_band: u8,
    pub nibbles: Vec<u32>, pub nib_idx: usize, pub period: u32, pub weight_hundredths: u32, pub band: u8, pub difficulty: f64, pub atoll_index: u8, pub wake_bounty_mult: f64 }
#[derive(Clone, Debug)]
pub(crate) struct TitansFight { pub is_titan: u8, pub species_id: u8, pub titan_id: u8, pub ready: bool, pub period: u32, pub atoll_index: u8, pub wake_crowd: u16, pub wake_badge: String, pub wake_bounty_mult: f64, pub wake_promote_band: u8, pub phases: Vec<Phase>, pub pause_on_phase_change: bool,
    pub seed: u32, pub params: FightParams, pub deadline_tick: u32, pub weight_hundredths: u32, pub band: u8 }
impl Default for TitansFight { fn default() -> Self { Self { is_titan: 0, species_id: 0xFF, titan_id: 0xFF, ready: false, period: 0, atoll_index: 0xFF, wake_crowd: 0, wake_badge: String::new(), wake_bounty_mult: 0.0, wake_promote_band: 0, phases: Vec::new(), pause_on_phase_change: false, seed: 0, params: FightParams { h: 0.0, fill: 0.0, drain: 0.0, sc: 0.0, rs: 0.0, style: 0, max_ticks: 0 }, deadline_tick: 0, weight_hundredths: 0, band: 0 } } }
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct BestCall { pub atoll: u8, pub atoll_name: String, pub multiplier: f64 }
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct TideSession { pub staked_chits: u32, pub wins: u32, pub losses: u32, pub net_tenths: i64, pub streak: u32, pub best_streak: u32, pub settled: u32, pub best_call: Option<BestCall>, pub landing_book: Vec<u32> }
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct PendingPick { pub tier: u8, pub price_cents: u64, pub cards: Vec<Card> }
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct CrateState { pub bought: Vec<u16>, pub since_epic: Vec<u32>, pub since_legendary: Vec<u32>, pub pending_pick: Option<PendingPick> }
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct ChatRecord { pub from_id: u32, pub voice: String, pub text: String, pub tick: u32 }
#[allow(dead_code)]
pub(crate) struct TitansPlayer {
    pub call_sign: String, pub tide_marks: u32, pub stats: [f64; 6], pub eff: [f64; 6], pub hold: Vec<HoldFish>,
    pub stations_visited: [bool; 16], pub stations_visited_tide: [u32; 16], pub seen: Vec<bool>, pub personal_best: Vec<u32>,
    pub species_counts: Vec<u32>, pub titan_landings: [u32; 6], pub titan_best_wh: [u32; 6], pub titan_stamps: [[bool; 3]; 6],
    pub titan_sighted: [bool; 6], pub sea_zone_rewards_paid: Vec<bool>, pub tagged_period: Option<u32>,
    pub first_cast_done: bool, pub titan_lockout_until: u32, pub cast: Option<TitansCast>, pub fight: Option<TitansFight>,
    pub tidebook: Tidebook, pub tide_session: TideSession, pub crates: CrateState, pub chat_ready_tick: u32, pub standings_ready_tick: u32, pub sync_ready_tick: u32, pub last_chat: Option<ChatRecord>,
    pub tag_cache: BTreeMap<u32, TitansEvt>,
}
impl TitansPlayer {
    pub(crate) fn new(call_sign: String) -> Self {
        let d = titans_data();
        let n = d.species.species.len();
        let mut titan_sighted = [false; 6]; titan_sighted[0] = true;
        let mut tide_session = TideSession::default(); tide_session.landing_book = vec![0; d.atolls.len()];
        let c = d.crates.crates.len();
        Self {
            call_sign, tide_marks: 0, stats: [0.0; 6], eff: rules::stat_effs(&[0.0; 6]), hold: Vec::new(),
            stations_visited: [false; 16], stations_visited_tide: [u32::MAX; 16], seen: vec![false; n],
            personal_best: vec![0; n], species_counts: vec![0; n], titan_landings: [0; 6], titan_best_wh: [0; 6],
            titan_stamps: [[false; 3]; 6], titan_sighted, sea_zone_rewards_paid: vec![false; d.species.zones.len()],
            tagged_period: None, first_cast_done: false, titan_lockout_until: 0, cast: None, fight: None,
            tidebook: Tidebook::new(), tide_session,
            crates: CrateState { bought: vec![0; c], since_epic: vec![0; c], since_legendary: vec![0; c], pending_pick: None },
            chat_ready_tick: 0, standings_ready_tick: 0, sync_ready_tick: 0, last_chat: None,
            tag_cache: BTreeMap::new(),
        }
    }
}
pub(crate) struct StandingsCache { pub top: Vec<StandingEntry>, pub ranks: HashMap<usize, u16>, pub total: u16, pub player_len: usize }
pub(crate) struct TitansWorld {
    pub players: HashMap<usize, TitansPlayer>, pub player_bits: Vec<u64>,
    pub hotspot: TitansHotspotPath, pub hotspot_history: BTreeMap<u32, Hotspot>, pub last_period: u32, pub last_locked_period: Option<u32>,
    pub next_sync_id: u32, pub cached_candidates: (u32, Vec<Candidate>), pub cached_wake_crowd: (u32, u32, u64, u64, u16),
    pub cached_standings: Option<StandingsCache>, pub standings_dirty: bool,
}
impl TitansWorld {
    pub(crate) fn new(seed: u64) -> Self {
        let hotspot = TitansHotspotPath::new(seed); let mut hotspot_history = BTreeMap::new(); hotspot_history.insert(0, Hotspot::at(hotspot.x, hotspot.y));
        Self { players: HashMap::new(), player_bits: Vec::new(), hotspot, hotspot_history, last_period: 0, last_locked_period: None, next_sync_id: 1, cached_candidates: (u32::MAX, Vec::new()), cached_wake_crowd: (u32::MAX, u32::MAX, 0, 0, 0), cached_standings: None, standings_dirty: true }
    }
    #[inline] pub(crate) fn has_player(&self, slot: usize) -> bool { self.player_bits.get(slot >> 6).is_some_and(|&w| (w >> (slot & 63)) & 1 != 0) }
    pub(crate) fn set_player_bit(&mut self, slot: usize) {
        let i = slot >> 6; if i >= self.player_bits.len() { self.player_bits.resize(i + 1, 0); } self.player_bits[i] |= 1u64 << (slot & 63);
    }
    pub(crate) fn clear_player_bit(&mut self, slot: usize) {
        if let Some(w) = self.player_bits.get_mut(slot >> 6) { *w &= !(1u64 << (slot & 63)); }
    }
    fn alloc_sync_id(&mut self) -> u32 { let id = self.next_sync_id; self.next_sync_id = self.next_sync_id.wrapping_add(1); if self.next_sync_id == 0 { self.next_sync_id = 1; } id }
}
pub(crate) fn default_call_sign(name: &str) -> String {
    let s: String = name.bytes().filter(|b| b.is_ascii_alphanumeric() || matches!(b, b' ' | b'_' | b'-' | b'.'))
        .take(16).map(char::from).collect();
    if s.is_empty() { titans_data().gameplay.callsign.default_callsign.chars().take(16).collect() } else { s }
}
#[allow(dead_code)]
pub(crate) fn cmd_kind(cmd: &TitansCmd) -> u8 {
    match cmd {
        TitansCmd::Sync { .. } => 0, TitansCmd::Cast { .. } => 1, TitansCmd::ReelIn => 2, TitansCmd::Hook => 3,
        TitansCmd::FightEnd { .. } => 4, TitansCmd::Tag { .. } => 5, TitansCmd::Sell => 6, TitansCmd::BuyLaunch { .. } => 7,
        TitansCmd::OpenCrate { .. } => 8, TitansCmd::PickCrate { .. } => 9, TitansCmd::Chat { .. } => 10,
        TitansCmd::TideGlance => 11, TitansCmd::TideSign { .. } => 12, TitansCmd::TideTear => 13, TitansCmd::TideSettle { .. } => 14, TitansCmd::Standings => 15,
    }
}
impl World {
    #[cfg(test)] pub(crate) fn enable_titans(&mut self, frenzy_seed: u64) { self.titans = Some(TitansWorld::new(frenzy_seed)); }
    pub(super) fn ensure_titans_player(&mut self, slot: usize) {
        self.ensure_titans_clock_current();
        let cur = period_of(self.tick as i64).max(0); let tick = self.tick as i64;
        let Some(tw) = self.titans.as_mut() else { return; };
        if !tw.players.contains_key(&slot) {
            let mut tp = TitansPlayer::new(default_call_sign(&self.names[slot]));
            tp.tidebook.tick = tick; tp.tidebook.period = cur; tp.titan_sighted[titan_id_for_period(cur) as usize] = true;
            tw.players.insert(slot, tp);
            tw.standings_dirty = true;
        }
        tw.set_player_bit(slot);
    }
    pub(crate) fn simulate_titans(&mut self) {
        if self.titans.as_ref().is_none_or(|tw| tw.players.is_empty()) { return; }
        self.advance_titans_clock();
        let tick = self.tick;
        let Some(mut tw) = self.titans.take() else { return; };
        let wake_closed = tick_in_period(tick as i64) >= wake_close_tick();
        let dock_radius = titans_data().gameplay.world.dock_radius;
        let discovery_cents = titans_data().gameplay.world.atoll_discovery_cents;
        let period = period_of(tick as i64).max(0) as u32;
        for (&slot, tp) in tw.players.iter_mut() {
            if !self.alive.get(slot).copied().unwrap_or(false) { continue; }
            if self.dirs[slot] != (0.0, 0.0) {
                let (atoll, dist) = tide::archipelago::nearest_atoll(self.xs[slot] as f64, self.ys[slot] as f64);
                if dist <= dock_radius && !tp.stations_visited[atoll] {
                    tp.stations_visited[atoll] = true; tp.stations_visited_tide[atoll] = period;
                    let cash = self.players[slot].as_mut().map(|core| { core.cents = core.cents.saturating_add(discovery_cents); core.cents }).unwrap_or(discovery_cents);
                    self.emit_titans(slot, &TitansEvt::StationDiscovered { atoll: atoll as u8, period, bonus_cents: discovery_cents, cash_cents: cash });
                }
            }
            if tp.cast.is_some() || tp.fight.is_some() { self.step_titans_player(slot, tp, tick, wake_closed); }
        }
        self.titans = Some(tw);
    }
    pub(crate) fn emit_titans(&mut self, slot: usize, evt: &TitansEvt) {
        let a = begin(&mut self.views[slot].events, S_TITANS);
        self.views[slot].events.extend_from_slice(&encode_server(evt));
        end(&mut self.views[slot].events, a);
    }
    pub(super) fn titans_reject(&mut self, slot: usize, cmd: u8, reason: TitansReject) {
        self.emit_titans(slot, &TitansEvt::Reject { cmd_kind: cmd, reason, message: String::new() });
    }
    pub(crate) fn on_titans(&mut self, slot: usize, raw: &[u8]) {
        if self.titans.is_none() { return; }
        let cmd = match decode_client(raw) {
            Ok(c) => c,
            Err(TitansDecodeErr::UnknownVersion | TitansDecodeErr::UnknownKind) => return,
            Err(TitansDecodeErr::Malformed) => return self.emit_titans(slot, &TitansEvt::Reject {
                cmd_kind: 0xFF, reason: TitansReject::BadInput, message: String::new(),
            }),
        };
        match cmd {
            TitansCmd::Sync { call_sign } => self.on_titans_sync(slot, &call_sign),
            TitansCmd::Cast { x, y } => self.on_titans_cast(slot, x, y),
            TitansCmd::ReelIn => self.on_titans_reel_in(slot),
            TitansCmd::Hook => self.on_titans_hook(slot),
            TitansCmd::FightEnd { toggles } => self.on_titans_fight_end(slot, &toggles),
            TitansCmd::Tag { period } => self.on_titans_tag(slot, period),
            TitansCmd::Sell => self.on_titans_sell(slot),
            TitansCmd::BuyLaunch { level } => self.on_titans_buy_launch(slot, level),
            TitansCmd::OpenCrate { tier } => self.on_titans_open_crate(slot, tier),
            TitansCmd::PickCrate { index } => self.on_titans_pick_crate(slot, index),
            TitansCmd::Chat { text } => self.on_titans_chat(slot, &text),
            TitansCmd::TideGlance => self.on_titans_tide_glance(slot),
            TitansCmd::TideSign { atoll, stake } => self.on_titans_tide_sign(slot, atoll, stake),
            TitansCmd::TideTear => self.on_titans_tide_tear(slot),
            TitansCmd::TideSettle { period } => self.on_titans_tide_settle(slot, period),
            TitansCmd::Standings => self.on_titans_standings(slot),
        }
    }
    pub(crate) fn cancel_titans_action(&mut self, slot: usize) {
        let (mut cast, mut fight) = (None, None);
        let Some(tw) = self.titans.as_mut() else { return; };
        if let Some(tp) = tw.players.get_mut(&slot) { cast = tp.cast.take(); fight = tp.fight.take(); }
        if cast.is_some() || fight.is_some() { self.set_activity(slot, ACT_IDLE); }
        if let Some(c) = cast {
            self.emit_titans(slot, &TitansEvt::ReelIn { reason: 0, titan_id: if c.kind == 1 { c.titan_id } else { 0xFF } });
        }
        if let Some(f) = fight {
            self.emit_titans(slot, &TitansEvt::Escaped {
                kind: f.is_titan, reason: 0, titan_id: if f.is_titan == 1 { f.titan_id } else { 0xFF }, period: f.period, ticks: 0,
            });
        }
    }
}
