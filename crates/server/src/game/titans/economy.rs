//! Server-side M2c Quartermaster, supply crates and nearby radio chat.
use super::sync::docked_at;
use super::{ChatRecord, CrateState as SrvCrates, HoldFish, PendingPick as SrvPending, StandingsCache};
use crate::game::types::{World, TICK_HZ};
use tide::titans::data::titans_data;
use tide::titans::economy::{self, RejectReason};
use tide::titans::proto::{Card as WireCard, StandingEntry, TitansEvt, TitansReject};
use tide::titans::rules;
fn map_reject(r: RejectReason) -> TitansReject {
    match r {
        RejectReason::BadInput => TitansReject::BadInput, RejectReason::BadState => TitansReject::BadState, RejectReason::Locked => TitansReject::Locked,
        RejectReason::NotAtTown => TitansReject::NotAtTown, RejectReason::PendingBox => TitansReject::PendingBox, RejectReason::NeedBoat => TitansReject::NeedBoat,
        RejectReason::SoldOut => TitansReject::SoldOut, RejectReason::NoMoney => TitansReject::NoMoney, RejectReason::Empty => TitansReject::Empty, RejectReason::AlreadyOwned => TitansReject::AlreadyOwned,
    }
}
fn econ_player(w: &World, slot: usize) -> economy::PlayerState {
    let p = w.players[slot].as_ref().expect("player"); let tp = &w.titans.as_ref().expect("titans").players[&slot];
    economy::PlayerState { cash_cents: p.cents, launch_level: p.boat_level, stats: tp.stats, eff: tp.eff, hold: tp.hold.iter().map(|f: &HoldFish| f.value_cents).collect() }
}
fn econ_card(c: &WireCard) -> economy::Card {
    let d = titans_data(); let s = &d.crates.stats[c.stat as usize]; let r = &d.species.rarities[c.rarity as usize];
    economy::Card { index: c.index, stat: c.stat, stat_key: &s.key, stat_name: &s.name, rarity: c.rarity, rarity_name: &r.name, boost: c.boost }
}
fn econ_crates(cr: &SrvCrates) -> economy::CrateState {
    let mut out = economy::CrateState::default();
    for i in 0..3 { out.bought[i] = cr.bought.get(i).copied().unwrap_or(0) as u32; out.since_epic[i] = cr.since_epic.get(i).copied().unwrap_or(0); out.since_legendary[i] = cr.since_legendary.get(i).copied().unwrap_or(0); }
    if let Some(p) = &cr.pending_pick { if let [a, b, c] = p.cards.as_slice() { out.pending_pick = Some(economy::PendingPick { tier: p.tier, price_cents: p.price_cents, cards: [econ_card(a), econ_card(b), econ_card(c)] }); } }
    out
}
fn write_crates(dst: &mut SrvCrates, src: &economy::CrateState) {
    for i in 0..dst.bought.len().min(3) { dst.bought[i] = src.bought[i].min(u16::MAX as u32) as u16; dst.since_epic[i] = src.since_epic[i]; dst.since_legendary[i] = src.since_legendary[i]; }
    dst.pending_pick = src.pending_pick.as_ref().map(|p: &economy::PendingPick| SrvPending { tier: p.tier, price_cents: p.price_cents, cards: p.cards.iter().map(|c| WireCard { index: c.index, stat: c.stat, rarity: c.rarity, boost: c.boost }).collect() });
}
fn reject(w: &mut World, slot: usize, cmd: u8, r: RejectReason) { w.emit_titans(slot, &TitansEvt::Reject { cmd_kind: cmd, reason: map_reject(r), message: String::new() }); }
impl World {
    fn titans_docked(&self, slot: usize) -> bool { docked_at(self.xs[slot] as f64, self.ys[slot] as f64) }
    pub(super) fn on_titans_sell(&mut self, slot: usize) {
        self.ensure_titans_player(slot); let docked = self.titans_docked(slot); let mut ps = econ_player(self, slot);
        match economy::sell_hold(&mut ps, docked) {
            Ok(res) => {
                self.players[slot].as_mut().unwrap().cents = res.cash_cents; self.titans.as_mut().unwrap().players.get_mut(&slot).unwrap().hold.clear();
                self.emit_titans(slot, &TitansEvt::Sell { count: res.count.min(u16::MAX as usize) as u16, total_cents: res.total_cents, cash_cents: res.cash_cents });
            }
            Err(r) => reject(self, slot, 6, r.reason),
        }
    }
    pub(super) fn on_titans_buy_launch(&mut self, slot: usize, level: u8) {
        self.ensure_titans_player(slot); let docked = self.titans_docked(slot); let mut ps = econ_player(self, slot);
        match economy::buy_launch(&mut ps, docked, level as i64) {
            Ok(res) => {
                { let p = self.players[slot].as_mut().unwrap(); p.cents = res.cash_cents; p.boat_level = res.launch_level; }
                self.boat_lv[slot] = res.launch_level; self.update_vessel(slot);
                self.emit_titans(slot, &TitansEvt::Bought { kind: 0, level: res.level, price_cents: res.price_cents, cash_cents: res.cash_cents, hold_cap: res.hold_cap.min(u16::MAX as u32) as u16, launch_level: res.launch_level });
            }
            Err(r) => reject(self, slot, 7, r.reason),
        }
    }
    pub(super) fn on_titans_open_crate(&mut self, slot: usize, tier: u8) {
        self.ensure_titans_player(slot); let docked = self.titans_docked(slot); let mut ps = econ_player(self, slot);
        let mut cr = econ_crates(&self.titans.as_ref().unwrap().players[&slot].crates);
        match economy::open_crate(&mut ps, &mut cr, &mut self.rng, self.tick, docked, tier as i64) {
            Ok(rev) => {
                self.players[slot].as_mut().unwrap().cents = rev.cash_cents; write_crates(&mut self.titans.as_mut().unwrap().players.get_mut(&slot).unwrap().crates, &cr);
                let cards = rev.cards.iter().map(|c| WireCard { index: c.index, stat: c.stat, rarity: c.rarity, boost: c.boost }).collect();
                self.emit_titans(slot, &TitansEvt::CrateReveal { tier: rev.tier, price_cents: rev.price_cents, cards, cash_cents: rev.cash_cents });
            }
            Err(r) => reject(self, slot, 8, r.reason),
        }
    }
    pub(super) fn on_titans_pick_crate(&mut self, slot: usize, index: u8) {
        self.ensure_titans_player(slot); let mut ps = econ_player(self, slot);
        let mut cr = econ_crates(&self.titans.as_ref().unwrap().players[&slot].crates);
        match economy::pick_crate(&mut ps, &mut cr, index as i64) {
            Ok(k) => {
                { let tp = self.titans.as_mut().unwrap().players.get_mut(&slot).unwrap(); tp.stats = k.stats; tp.eff = k.eff; tp.crates.pending_pick = None; }
                self.emit_titans(slot, &TitansEvt::CrateKept { tier: k.tier, index: k.index, stat: k.stat, rarity: k.rarity, boost: k.boost, eff: k.eff, stats: k.stats });
            }
            Err(r) => reject(self, slot, 9, r.reason),
        }
    }
    pub(super) fn on_titans_chat(&mut self, slot: usize, raw: &str) {
        self.ensure_titans_player(slot); let text = raw.trim();
        if text.is_empty() || text.len() > 120 || text.chars().any(char::is_control) {
            return self.emit_titans(slot, &TitansEvt::Reject { cmd_kind: 10, reason: TitansReject::BadInput, message: String::new() });
        }
        let tick = self.tick;
        if tick < self.titans.as_ref().unwrap().players[&slot].chat_ready_tick {
            return self.emit_titans(slot, &TitansEvt::Reject { cmd_kind: 10, reason: TitansReject::Rate, message: String::new() });
        }
        let (voice, text) = {
            let tp = self.titans.as_mut().unwrap().players.get_mut(&slot).unwrap(); tp.chat_ready_tick = tick.saturating_add(40);
            let text = text.to_string(); tp.last_chat = Some(ChatRecord { from_id: 0, voice: tp.call_sign.clone(), text: text.clone(), tick }); (tp.call_sign.clone(), text)
        };
        let speaker_id = self.ids[slot]; self.emit_titans(slot, &TitansEvt::Chat { from_id: 0, voice: voice.clone(), text: text.clone(), tick });
        let (sx, sy) = (self.xs[slot] as f64, self.ys[slot] as f64);
        let near: Vec<usize> = self.titans.as_ref().unwrap().players.keys().copied().filter(|&s| {
            s != slot && self.alive.get(s).copied().unwrap_or(false) && { let (dx, dy) = (self.xs[s] as f64 - sx, self.ys[s] as f64 - sy); dx * dx + dy * dy <= 150.0 * 150.0 }
        }).collect();
        for s in near { self.emit_titans(s, &TitansEvt::Chat { from_id: speaker_id, voice: voice.clone(), text: text.clone(), tick }); }
    }
    pub(super) fn on_titans_standings(&mut self, slot: usize) {
        if !self.alive.get(slot).copied().unwrap_or(false) { return; }
        self.ensure_titans_player(slot);
        let tick = self.tick;
        if tick < self.titans.as_ref().unwrap().players[&slot].standings_ready_tick {
            return self.titans_reject(slot, 15, TitansReject::Rate);
        }
        let (entries, your_rank, total_wardens) = {
            let tw = self.titans.as_mut().unwrap();
            tw.players.get_mut(&slot).unwrap().standings_ready_tick = tick.saturating_add(TICK_HZ);
            let hit = !tw.standings_dirty && tw.cached_standings.as_ref().is_some_and(|c| c.player_len == tw.players.len() && c.ranks.contains_key(&slot));
            if !hit {
                let mut rows: Vec<(u32, u32, u32, u8, usize)> = Vec::new();
                for (&s, tp) in tw.players.iter() {
                    if !self.alive.get(s).copied().unwrap_or(false) { continue; }
                    let stamps = tp.titan_stamps.iter().flat_map(|r| r.iter()).filter(|&&b| b).count() as u32;
                    let seen = tp.seen.iter().filter(|&&b| b).count() as u32;
                    let rank = rules::compute_rank(stamps, seen);
                    rows.push((stamps, rank.points, tp.titan_best_wh.iter().copied().max().unwrap_or(0), rank.rank_index as u8, s));
                }
                rows.sort_by(|a, b| b.0.cmp(&a.0).then(b.1.cmp(&a.1)).then(b.2.cmp(&a.2)).then(tw.players[&a.4].call_sign.cmp(&tw.players[&b.4].call_sign)).then(a.4.cmp(&b.4)));
                let top = rows.iter().take(5).map(|r| StandingEntry { call_sign: tw.players[&r.4].call_sign.clone(), rank_index: r.3, stamps: r.0.min(u16::MAX as u32) as u16, points: r.1, best_titan_wh: r.2 }).collect();
                let ranks = rows.iter().enumerate().map(|(i, r)| (r.4, (i + 1).min(u16::MAX as usize) as u16)).collect();
                tw.cached_standings = Some(StandingsCache { top, ranks, total: rows.len().min(u16::MAX as usize) as u16, player_len: tw.players.len() });
                tw.standings_dirty = false;
            }
            let c = tw.cached_standings.as_ref().unwrap();
            (c.top.clone(), c.ranks.get(&slot).copied().unwrap_or(0), c.total)
        };
        self.emit_titans(slot, &TitansEvt::Standings { entries, your_rank, total_wardens });
    }
}
