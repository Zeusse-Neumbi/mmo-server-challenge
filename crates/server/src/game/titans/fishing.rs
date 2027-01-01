//! Server fishing actions for Tides of Titans: cast, reel, hook, fight end, tag and tick timers.
use super::{HoldFish, TitansCast, TitansFight, TitansPlayer, World};
use tide::proto::{begin, end, ACT_BITING, ACT_FIGHTING, ACT_IDLE, ACT_TITAN_FIGHT, ACT_WAITING, S_TITANS};
use tide::sim::Outcome;
use tide::titans::clock::{hotspot_atoll, period_of, tick_in_period, titan_id_for_period, wake_close_tick};
use tide::titans::data::{titans_data, Titan};
use tide::titans::proto::{Phase, TitansEvt, TitansReject};
use tide::titans::{economy, fight, rules};
use tide::archipelago;
fn push_evt(ev: &mut Vec<u8>, e: &TitansEvt) { let a = begin(ev, S_TITANS); ev.extend_from_slice(&tide::titans::proto::encode_server(e)); end(ev, a); }
fn lockout_ticks() -> u32 { (titans_data().gameplay.combat.flee_lockout_s * 20.0).round() as u32 }
fn titan_of(id: u8) -> &'static Titan { &titans_data().titans[id as usize] }
fn on_structure(x: f64, y: f64) -> bool { titans_data().species.structures.iter().any(|s| { let (dx, dy) = (x - s.x, y - s.y); dx * dx + dy * dy <= s.r * s.r }) }
fn timeout_evt(f: &TitansFight) -> TitansEvt { TitansEvt::Escaped { kind: f.is_titan, reason: 0, titan_id: if f.is_titan == 1 { f.titan_id } else { 0xFF }, period: f.period, ticks: f.params.max_ticks } }
fn expire_bite(tp: &mut TitansPlayer, ev: &mut Vec<u8>, tick: u32, c: &TitansCast) {
    tp.cast = None; let titan = c.kind == 1; let tid = if titan { c.titan_id } else { 0xFF };
    let lock = if titan { tick.saturating_add(lockout_ticks()) } else { 0 }; if titan { tp.titan_lockout_until = lock; }
    push_evt(ev, &TitansEvt::Missed { is_titan: c.kind, titan_id: tid });
    if titan { push_evt(ev, &TitansEvt::Spooked { is_titan: 1, reason: 1, titan_id: tid, lockout_until_tick: lock }); }
}
impl World {
    fn hush_titan_cancel(&mut self, slot: usize, c: &TitansCast) -> bool {
        if c.kind != 1 || tick_in_period(self.tick as i64) < wake_close_tick() { return false; }
        if let Some(tp) = self.titans.as_mut().and_then(|tw| tw.players.get_mut(&slot)) { tp.cast = None; }
        self.set_activity(slot, ACT_IDLE);
        self.emit_titans(slot, &TitansEvt::ReelIn { reason: 1, titan_id: c.titan_id });
        true
    }
    pub(super) fn on_titans_cast(&mut self, slot: usize, x: f64, y: f64) {
        if !x.is_finite() || !y.is_finite() { return self.titans_reject(slot, 1, TitansReject::BadInput); }
        self.ensure_titans_player(slot);
        let tick = self.tick; let period_i = period_of(tick as i64); let period = period_i.max(0) as u32;
        let (px, py) = (self.xs[slot] as f64, self.ys[slot] as f64);
        let d = titans_data(); let w = &d.gameplay.world;
        let tp = self.titans.as_ref().unwrap().players.get(&slot).unwrap();
        let (has_action, tagged, hold_len, lockout, first, eff) = (tp.cast.is_some() || tp.fight.is_some(), tp.tagged_period == Some(period), tp.hold.len(), tp.titan_lockout_until, tp.first_cast_done, tp.eff);
        if has_action { return self.titans_reject(slot, 1, TitansReject::BadState); }
        if self.dirs[slot] != (0.0, 0.0) { return self.titans_reject(slot, 1, TitansReject::BadState); }
        if ((x - px).powi(2) + (y - py).powi(2)).sqrt() > w.cast_range { return self.titans_reject(slot, 1, TitansReject::OutOfRange); }
        let in_bounds = x >= 0.0 && y >= 0.0 && x <= w.size && y <= w.size;
        if !in_bounds || !archipelago::is_open_water(x, y) { return self.titans_reject(slot, 1, TitansReject::NotWater); }
        let zone = economy::effective_zone(self.boat_lv[slot], archipelago::zone_at(x, y));
        self.ensure_titans_clock_current(); let (hx, hy) = { let tw = self.titans.as_ref().unwrap(); (tw.hotspot.x, tw.hotspot.y) };
        let d_hot = ((x - hx).powi(2) + (y - hy).powi(2)).sqrt();
        let eligible = !d.titans.is_empty() && d_hot <= w.wake_cast_radius && tick_in_period(tick as i64) < wake_close_tick() && !tagged && tick >= lockout;
        if hold_len >= economy::hold_cap(self.boat_lv[slot]) as usize && !eligible { return self.titans_reject(slot, 1, TitansReject::CoolerFull); }
        let (cast, ev) = if eligible {
            let crowd = self.cached_wake_crowd(hx, hy); let row = rules::wake_row_for_crowd(crowd as u32);
            let tc = rules::cast_titan_timers(&mut self.rng, tick, first, eff[rules::STAT_BITE], &row);
            let tid = titan_id_for_period(period_i); let badge = row.badge.unwrap_or("").to_string();
            let c = TitansCast { x, y, kind: 1, zone, phase: 0, species_id: 0xFF, titan_id: tid, cast_tick: tick, bite_tick: tc.bite_tick, deadline_tick: 0, window_ms: d.titans[tid as usize].bite_window_ms, wake_crowd: crowd, wake_badge: badge.clone(), wake_promote_band: row.promote_band, nibbles: tc.nibbles, nib_idx: 0, period, weight_hundredths: 0, band: 0, difficulty: 0.0, atoll_index: hotspot_atoll(hx, hy).max(0) as u8, wake_bounty_mult: row.bounty_mult };
            let ev = TitansEvt::CastOk { kind: 1, x, y, zone, titan_id: tid, wake_crowd: crowd, wake_badge: badge, bite_tick: c.bite_tick };
            (c, ev)
        } else {
            let fc = rules::cast_fish(&mut self.rng, tick, first, zone, eff[rules::STAT_LUCK], eff[rules::STAT_BITE], d_hot <= w.wake_cast_radius, on_structure(x, y));
            let c = TitansCast { x, y, kind: 0, zone, phase: 0, species_id: fc.species_id, titan_id: 0xFF, cast_tick: tick, bite_tick: fc.bite_tick, deadline_tick: 0, window_ms: fc.window_ms, wake_crowd: 0, wake_badge: String::new(), wake_promote_band: 0, nibbles: fc.nibbles, nib_idx: 0, period, weight_hundredths: fc.weight_hundredths, band: fc.band, difficulty: fc.difficulty, atoll_index: 0xFF, wake_bounty_mult: 1.0 };
            let ev = TitansEvt::CastOk { kind: 0, x, y, zone, titan_id: 0xFF, wake_crowd: 0, wake_badge: String::new(), bite_tick: c.bite_tick };
            (c, ev)
        };
        { let tp = self.titans.as_mut().unwrap().players.get_mut(&slot).unwrap(); tp.first_cast_done = true; tp.cast = Some(cast); }
        self.set_activity(slot, ACT_WAITING);
        self.emit_titans(slot, &ev);
    }
    pub(super) fn on_titans_reel_in(&mut self, slot: usize) {
        let Some(c) = self.titans.as_ref().and_then(|tw| tw.players.get(&slot)).and_then(|tp| tp.cast.clone()) else {
            return self.titans_reject(slot, 2, TitansReject::BadState);
        };
        if self.hush_titan_cancel(slot, &c) { return; }
        self.titans.as_mut().unwrap().players.get_mut(&slot).unwrap().cast = None;
        self.set_activity(slot, ACT_IDLE);
        self.emit_titans(slot, &TitansEvt::ReelIn { reason: 0, titan_id: if c.kind == 1 { c.titan_id } else { 0xFF } });
    }
    pub(super) fn on_titans_hook(&mut self, slot: usize) {
        let Some(c) = self.titans.as_ref().and_then(|tw| tw.players.get(&slot)).and_then(|tp| tp.cast.clone()) else {
            return self.titans_reject(slot, 3, TitansReject::BadState);
        };
        if self.hush_titan_cancel(slot, &c) { return; }
        let tick = self.tick; let d = titans_data();
        if c.phase == 0 {
            let titan = c.kind == 1; let lock = if titan { tick.saturating_add(lockout_ticks()) } else { 0 };
            if let Some(tp) = self.titans.as_mut().and_then(|tw| tw.players.get_mut(&slot)) { tp.cast = None; if titan { tp.titan_lockout_until = lock; } }
            self.set_activity(slot, ACT_IDLE);
            return self.emit_titans(slot, &TitansEvt::Spooked { is_titan: c.kind, reason: 0, titan_id: if titan { c.titan_id } else { 0xFF }, lockout_until_tick: lock });
        }
        if tick > c.deadline_tick {
            { let (titans, views) = (&mut self.titans, &mut self.views);
              if let Some(tp) = titans.as_mut().and_then(|tw| tw.players.get_mut(&slot)) { expire_bite(tp, &mut views[slot].events, tick, &c); } }
            self.set_activity(slot, ACT_IDLE);
            return;
        }
        let seed = (self.rng.next_u64() >> 32) as u32;
        let eff = self.titans.as_ref().unwrap().players[&slot].eff;
        let (f, ev) = if c.kind == 0 {
            let sp = &d.species.species[c.species_id as usize];
            let mut params = rules::fight_params(sp, c.difficulty, eff[rules::STAT_ROD], eff[rules::STAT_REEL], eff[rules::STAT_LINE]);
            params.max_ticks = fight::FISH_MAX_TICKS;
            let ev = TitansEvt::FightStart { seed, h: params.h, fill: params.fill, drain: params.drain, sc: params.sc, rs: params.rs, style: params.style, max_ticks: params.max_ticks, is_titan: 0, titan_id: 0xFF, species_id: c.species_id, phases: Vec::new(), pause_on_phase_change: 0 };
            let f = TitansFight { is_titan: 0, species_id: c.species_id, titan_id: 0xFF, period: c.period, weight_hundredths: c.weight_hundredths, band: c.band, seed, params, deadline_tick: tick.saturating_add(2440), wake_bounty_mult: 1.0, ..Default::default() };
            (f, ev)
        } else {
            let plan = fight::titan_fight_params(titan_of(c.titan_id), &eff);
            let mut params = plan.params; params.max_ticks = fight::TITAN_MAX_TICKS;
            let phases: Vec<Phase> = plan.phases.iter().map(|p| Phase { style: p.style, threshold: p.threshold }).collect();
            let ev = TitansEvt::FightStart { seed, h: params.h, fill: params.fill, drain: params.drain, sc: params.sc, rs: params.rs, style: params.style, max_ticks: params.max_ticks, is_titan: 1, titan_id: c.titan_id, species_id: 0xFF, phases: phases.clone(), pause_on_phase_change: plan.pause_on_phase_change as u8 };
            let deadline = tick.saturating_add((d.gameplay.combat.titan_timeout_s * 20.0).round() as u32);
            let f = TitansFight { is_titan: 1, species_id: 0xFF, titan_id: c.titan_id, period: c.period, atoll_index: c.atoll_index, wake_crowd: c.wake_crowd, wake_badge: c.wake_badge.clone(), wake_bounty_mult: c.wake_bounty_mult, wake_promote_band: c.wake_promote_band, phases, pause_on_phase_change: plan.pause_on_phase_change, seed, params, deadline_tick: deadline, ..Default::default() };
            (f, ev)
        };
        if let Some(tp) = self.titans.as_mut().and_then(|tw| tw.players.get_mut(&slot)) { tp.cast = None; tp.fight = Some(f); }
        self.set_activity(slot, if c.kind == 1 { ACT_TITAN_FIGHT } else { ACT_FIGHTING });
        self.emit_titans(slot, &ev);
    }
    pub(super) fn on_titans_fight_end(&mut self, slot: usize, toggles: &[u16]) {
        let Some(f) = self.titans.as_ref().and_then(|tw| tw.players.get(&slot)).and_then(|tp| tp.fight.clone()) else {
            return self.titans_reject(slot, 4, TitansReject::BadState);
        };
        if f.ready { return self.titans_reject(slot, 4, TitansReject::BadState); }
        if fight::validate_toggles(toggles, f.params.max_ticks).is_err() { return self.titans_reject(slot, 4, TitansReject::BadInput); }
        if self.tick > f.deadline_tick { if let Some(tp) = self.titans.as_mut().and_then(|tw| tw.players.get_mut(&slot)) { tp.fight = None; } self.set_activity(slot, ACT_IDLE); return self.emit_titans(slot, &timeout_evt(&f)); }
        if f.is_titan == 1 {
            let opts = fight::TitanFightOpts::new(f.phases.iter().map(|p| fight::TitanPhase { style: p.style, threshold: p.threshold }).collect(), f.pause_on_phase_change, f.params.max_ticks);
            let rep = fight::replay_titan(f.seed, f.params, opts, toggles);
            if rep.outcome == fight::TitanOutcome::TagReady {
                if let Some(fr) = self.titans.as_mut().and_then(|tw| tw.players.get_mut(&slot)).and_then(|tp| tp.fight.as_mut()) { fr.ready = true; }
                return self.emit_titans(slot, &TitansEvt::TagReady { titan_id: f.titan_id, period: f.period, ticks: rep.ticks as u16, phases_reached: rep.phases_reached.min(255) as u8 });
            }
            if let Some(tp) = self.titans.as_mut().and_then(|tw| tw.players.get_mut(&slot)) { tp.fight = None; }
            self.set_activity(slot, ACT_IDLE);
            return self.emit_titans(slot, &TitansEvt::Escaped { kind: 1, reason: 0, titan_id: f.titan_id, period: f.period, ticks: rep.ticks as u16 });
        }
        let rep = fight::replay_fight(f.seed, f.params, toggles);
        if rep.outcome != Outcome::Landed {
            if let Some(tp) = self.titans.as_mut().and_then(|tw| tw.players.get_mut(&slot)) { tp.fight = None; }
            self.set_activity(slot, ACT_IDLE);
            return self.emit_titans(slot, &TitansEvt::Escaped { kind: 0, reason: 0, titan_id: 0xFF, period: f.period, ticks: rep.ticks as u16 });
        }
        let d = titans_data(); let sp = &d.species.species[f.species_id as usize]; let w = f.weight_hundredths;
        let mut flags = if rules::looks_inhuman(toggles.len(), rep.ticks) { 32 } else { 0 };
        let (value, bounty, dex, hold_count, hold_cap, cash) = {
            let World { players, titans, boat_lv, .. } = &mut *self;
            let core = players[slot].as_mut().unwrap(); let tp = titans.as_mut().unwrap().players.get_mut(&slot).unwrap();
            let id = f.species_id as usize; let first = !tp.seen[id]; let pb = w > tp.personal_best[id];
            tp.seen[id] = true; if pb { tp.personal_best[id] = w; }
            tp.species_counts[id] = tp.species_counts[id].saturating_add(1);
            let release = sp.price.is_none();
            let value = rules::fish_value_cents(sp, w, tp.eff[rules::STAT_MARKET]);
            let bounty = rules::bounty_cents(sp, w);
            if release { core.cents = core.cents.saturating_add(bounty); } else { tp.hold.push(HoldFish { species_id: f.species_id, weight_hundredths: w, band: f.band, value_cents: value }); }
            let mut dex = 0u64; let zone = sp.zone as usize;
            if !tp.sea_zone_rewards_paid[zone] && d.species.species.iter().filter(|s| s.zone == sp.zone).all(|s| tp.seen[s.id as usize]) { tp.sea_zone_rewards_paid[zone] = true; dex = d.species.zones[zone].reward_cents; core.cents = core.cents.saturating_add(dex); }
            if first { flags |= 1; } if pb { flags |= 2; } if release { flags |= 4; } if f.band == 1 { flags |= 8; } if f.band == 2 { flags |= 16; }
            let hold_count = tp.hold.len().min(u16::MAX as usize) as u16; tp.fight = None;
            if first { titans.as_mut().unwrap().standings_dirty = true; }
            (value, bounty, dex, hold_count, economy::hold_cap(boat_lv[slot]) as u16, core.cents)
        };
        self.set_activity(slot, ACT_IDLE);
        self.emit_titans(slot, &TitansEvt::Caught { species_id: f.species_id, weight_hundredths: w, band: f.band, value_cents: value, bounty_cents: bounty, dex_reward_cents: dex, flags, hold_count, hold_cap, cash_cents: cash });
    }
    pub(super) fn on_titans_tag(&mut self, slot: usize, period: u32) {
        let (fight, cached) = {
            let Some(tp) = self.titans.as_ref().and_then(|tw| tw.players.get(&slot)) else { return self.titans_reject(slot, 5, TitansReject::NotReady); };
            let f = tp.fight.clone();
            let cached = if f.as_ref().is_some_and(|x| x.is_titan == 1 && x.ready) {
                let p = f.as_ref().unwrap().period; tp.tag_cache.get(&p).cloned()
            } else {
                let key = if period != u32::MAX { Some(period) } else if f.is_none() { tp.tagged_period } else { None };
                key.and_then(|k| tp.tag_cache.get(&k).cloned())
            };
            (f, cached)
        };
        if let Some(ev) = cached {
            let mut cleared = false;
            if let Some(tp) = self.titans.as_mut().and_then(|tw| tw.players.get_mut(&slot)) { if tp.fight.as_ref().is_some_and(|x| x.is_titan == 1 && x.ready) { tp.fight = None; cleared = true; } }
            if cleared { self.set_activity(slot, ACT_IDLE); }
            return self.emit_titans(slot, &ev);
        }
        let Some(f) = fight.filter(|x| x.is_titan == 1 && x.ready) else { return self.titans_reject(slot, 5, TitansReject::NotReady); };
        if self.titans.as_ref().unwrap().players.get(&slot).is_some_and(|tp| tp.tagged_period == Some(f.period)) { return self.titans_reject(slot, 5, TitansReject::BadState); }
        let d = titans_data(); let titan = titan_of(f.titan_id);
        let mut wake = rules::wake_row_for_crowd(f.wake_crowd as u32);
        wake.bounty_mult = f.wake_bounty_mult; wake.promote_band = f.wake_promote_band;
        let (ev, call_sign, band, weight_hundredths) = {
            let World { players, titans, rng, .. } = &mut *self;
            let core = players[slot].as_mut().unwrap(); let tp = titans.as_mut().unwrap().players.get_mut(&slot).unwrap();
            let tid = f.titan_id as usize;
            let prior_stamps = tp.titan_stamps.iter().flat_map(|s| s.iter()).filter(|&&b| b).count() as u32;
            let seen_count = tp.seen.iter().filter(|&&b| b).count() as u32;
            let out = rules::tag_titan(titan, &wake, tp.titan_landings[tid], prior_stamps, tp.titan_stamps[tid], tp.titan_best_wh[tid], seen_count, core.cents, rng);
            tp.titan_landings[tid] = out.landings; tp.titan_best_wh[tid] = out.best_weight_hundredths; tp.titan_stamps[tid] = out.stamps;
            core.cents = out.cash_cents; tp.tagged_period = Some(f.period); tp.fight = None;
            let ev = TitansEvt::TagResult { period: f.period, titan_id: f.titan_id, band: out.band as u8, rolled_band: out.rolled_band as u8, promote_band: out.promote_band, wake_badge: f.wake_badge.clone(), wake_crowd: f.wake_crowd, wake_bounty_mult: f.wake_bounty_mult, base_bounty_cents: out.base_bounty_cents, bounty_cents: out.bounty_cents, stamp_tier_index: if out.stamp_tier_index < 0 { 0xFF } else { out.stamp_tier_index as u8 }, stamp_bonus_cents: out.stamp_bonus_cents, landings: out.landings, personal_best_hundredths: out.best_weight_hundredths, weight_hundredths: out.weight_hundredths, new_stamp: out.new_stamp as u8, rank_index: out.rank.rank_index as u8, points: out.rank.points, full_almanac: out.rank.full_almanac as u8, stamps_total: out.stamps_total as u16, stamps_max: d.gameplay.full_almanac_stamps as u16, cash_cents: out.cash_cents };
            tp.tag_cache.insert(f.period, ev.clone());
            while tp.tag_cache.len() > 8 { let oldest = *tp.tag_cache.keys().next().unwrap(); tp.tag_cache.remove(&oldest); }
            (ev, tp.call_sign.clone(), out.band as u8, out.weight_hundredths)
        };
        self.titans.as_mut().unwrap().standings_dirty = true;
        self.set_activity(slot, ACT_IDLE);
        self.emit_titans(slot, &ev);
        let peer_evt = TitansEvt::TitanTaggedPeer { from_id: self.ids[slot], call_sign, titan_id: f.titan_id, band, weight_hundredths, atoll: f.atoll_index, period: f.period };
        let (sx, sy) = (self.xs[slot] as f64, self.ys[slot] as f64);
        let all = self.titans.as_ref().unwrap().players.len() <= 128;
        let targets: Vec<usize> = self.titans.as_ref().unwrap().players.keys().copied().filter(|&s| {
            s != slot && self.alive.get(s).copied().unwrap_or(false) && (all || { let (dx, dy) = (self.xs[s] as f64 - sx, self.ys[s] as f64 - sy); dx * dx + dy * dy <= 2500.0 * 2500.0 })
        }).collect();
        for target in targets { self.emit_titans(target, &peer_evt); }
    }
    pub(super) fn step_titans_player(&mut self, slot: usize, tp: &mut TitansPlayer, tick: u32, wake_closed: bool) {
        if wake_closed {
            if let Some(c) = tp.cast.as_ref().filter(|c| c.kind == 1) { let tid = c.titan_id; tp.cast = None; push_evt(&mut self.views[slot].events, &TitansEvt::ReelIn { reason: 1, titan_id: tid }); self.set_activity(slot, ACT_IDLE); }
        }
        if let Some(c) = tp.cast.as_mut() {
            if c.phase == 0 {
                while c.nib_idx < c.nibbles.len() && c.nibbles[c.nib_idx] <= tick {
                    c.nib_idx += 1; push_evt(&mut self.views[slot].events, &TitansEvt::Nibble);
                }
                if tick >= c.bite_tick {
                    c.phase = 1; c.deadline_tick = tick.saturating_add(c.window_ms.div_ceil(50).max(1));
                    push_evt(&mut self.views[slot].events, &TitansEvt::Bite { window_ms: c.window_ms, deadline_tick: c.deadline_tick, is_titan: c.kind, titan_id: if c.kind == 1 { c.titan_id } else { 0xFF } });
                    self.set_activity(slot, ACT_BITING);
                }
            } else if tick > c.deadline_tick {
                let c = c.clone(); expire_bite(tp, &mut self.views[slot].events, tick, &c); self.set_activity(slot, ACT_IDLE);
            }
            return;
        }
        if let Some(f) = tp.fight.as_ref() { if !f.ready && tick > f.deadline_tick { let ev = timeout_evt(f); tp.fight = None; push_evt(&mut self.views[slot].events, &ev); self.set_activity(slot, ACT_IDLE); } }
    }
}
