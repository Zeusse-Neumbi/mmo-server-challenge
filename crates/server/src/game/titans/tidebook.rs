//! Server-side M2c Tidebook clock, locks, glances and settlement.
use super::BestCall;
use crate::game::types::World;
use tide::titans::clock::{lock_tick, period_of, tick_in_period, titan_id_for_period, Hotspot};
use tide::titans::proto::{GlanceSplit, TitansEvt, TitansReject};
use tide::titans::tidebook::{largest_remainder, Outcome, TideReject};
fn map_reject(r: TideReject) -> TitansReject {
    match r {
        TideReject::Locked => TitansReject::Locked, TideReject::BadInput => TitansReject::BadInput, TideReject::OutOfRange => TitansReject::OutOfRange,
        TideReject::NoMoney => TitansReject::NoMoney, TideReject::NoSlip => TitansReject::NoSlip, TideReject::NotReady => TitansReject::NotReady,
    }
}
fn outcome_code(o: Outcome) -> u8 { match o { Outcome::None => 0, Outcome::Win => 1, Outcome::Lose => 2, Outcome::Void => 3 } }
fn tide_reject(w: &mut World, slot: usize, cmd: u8, r: TideReject) { w.emit_titans(slot, &TitansEvt::Reject { cmd_kind: cmd, reason: map_reject(r), message: String::new() }); }
impl World {
    pub(super) fn advance_titans_clock(&mut self) {
        let tick = self.tick as i64; let cur_period = period_of(tick).max(0) as u32; let pt = tick_in_period(tick);
        let mut lock_evs: Vec<(usize, TitansEvt)> = Vec::new();
        {
            let Some(tw) = self.titans.as_mut() else { return; };
            if tw.last_period < cur_period {
                let old_last = tw.last_period; let start = cur_period.saturating_sub(10).max(old_last.saturating_add(1));
                if start > old_last.saturating_add(1) {
                    for tp in tw.players.values_mut() {
                        if tp.tidebook.period < cur_period as i64 { tp.tidebook.period = (tp.tidebook.period + 1).min(cur_period as i64); tp.tidebook.on_turn(); tp.tidebook.period = cur_period as i64; }
                    }
                }
                tw.hotspot.seek(start.saturating_sub(1) as u64);
                for p in start..=cur_period {
                    tw.hotspot.advance(); tw.hotspot_history.insert(p, Hotspot::at(tw.hotspot.x, tw.hotspot.y));
                    tw.hotspot_history.retain(|&q, _| q <= cur_period && q + 10 >= cur_period);
                    let tid = titan_id_for_period(p as i64) as usize;
                    for tp in tw.players.values_mut() {
                        if start == old_last.saturating_add(1) { tp.tidebook.period = p as i64; tp.tidebook.on_turn(); }
                        tp.titan_sighted[tid] = true;
                    }
                }
                tw.last_period = cur_period;
                for tp in tw.players.values_mut() { tp.tidebook.results.retain(|&p, _| p + 16 >= cur_period as i64); }
            }
            if tw.last_period == cur_period && pt >= lock_tick() && tw.last_locked_period != Some(cur_period) {
                tw.last_locked_period = Some(cur_period);
                for (&slot, tp) in tw.players.iter_mut() {
                    tp.tidebook.tick = tick; tp.tidebook.period = cur_period as i64; let ev = tp.tidebook.lock();
                    lock_evs.push((slot, TitansEvt::TideLocked { period: ev.period as u32, had_slip: ev.had_slip as u8, atoll: ev.atoll.map_or(0xFF, |a| a as u8), stake: ev.stake.map_or(0, |s| s as u16) }));
                }
            }
        }
        for (slot, ev) in &lock_evs { self.emit_titans(*slot, ev); }
    }
    pub(super) fn ensure_titans_clock_current(&mut self) {
        let cur = period_of(self.tick as i64).max(0) as u32; if self.titans.as_ref().is_some_and(|tw| tw.last_period < cur) { self.advance_titans_clock(); }
    }
    fn sync_tp_tidebook(&mut self, slot: usize, all: bool) -> u32 {
        let tick = self.tick; let cur = period_of(tick as i64).max(0) as u32;
        let mut hist: Vec<(i64, Hotspot)> = {
            let tw = self.titans.as_ref().unwrap();
            tw.hotspot_history.iter().filter(|&(&p, _)| p <= cur && (p == cur || (all && p + 9 >= cur))).map(|(&p, &h)| (p as i64, h)).collect()
        };
        { let tw = self.titans.as_ref().unwrap(); if !tw.hotspot_history.contains_key(&cur) { hist.push((cur as i64, Hotspot::at(tw.hotspot.x, tw.hotspot.y))); } }
        let tp = self.titans.as_mut().unwrap().players.get_mut(&slot).unwrap();
        tp.tidebook.tick = tick as i64; tp.tidebook.period = cur as i64; tp.tidebook.hotspots.retain(|&p, _| p <= cur as i64 && p + 9 >= cur as i64);
        for (p, h) in hist { tp.tidebook.hotspots.insert(p, h); }
        cur
    }
    pub(super) fn on_titans_tide_glance(&mut self, slot: usize) {
        self.ensure_titans_clock_current(); self.ensure_titans_player(slot); let cur = period_of(self.tick as i64).max(0) as u32;
        let (mut counts, mut total) = ([0u32; 16], 0u32);
        for tp in self.titans.as_ref().unwrap().players.values() {
            if let Some(s) = tp.tidebook.slip.as_ref().filter(|s| s.period == cur as i64) { if (0..16).contains(&s.atoll) { counts[s.atoll as usize] += 1; total += 1; } }
        }
        let percents = largest_remainder(&counts, 100);
        let mut split: Vec<GlanceSplit> = counts.iter().enumerate().filter(|(_, &c)| c > 0)
            .map(|(a, &c)| GlanceSplit { atoll: a as u8, count: c, percent: percents[a] as u8 }).collect();
        split.sort_by(|a, b| b.count.cmp(&a.count).then(a.atoll.cmp(&b.atoll)));
        self.emit_titans(slot, &TitansEvt::TideGlance { period: cur, total_slips: total.min(u16::MAX as u32) as u16, split, as_of_tick: self.tick });
    }
    pub(super) fn on_titans_tide_sign(&mut self, slot: usize, atoll: u8, stake: u16) {
        self.ensure_titans_clock_current(); self.ensure_titans_player(slot); self.sync_tp_tidebook(slot, false);
        let res = self.titans.as_mut().unwrap().players.get_mut(&slot).unwrap().tidebook.sign(atoll as i32, stake as u32);
        match res {
            Ok(ev) => self.emit_titans(slot, &TitansEvt::TideSigned { period: ev.period as u32, atoll: ev.atoll as u8, stake: ev.stake as u16, stake_tenths: ev.stake_tenths as u32,
                percent: ev.percent as u8, multiplier_cents: ev.multiplier_cents as u32, multiplier: ev.multiplier, returns_tenths: ev.returns_tenths as u32, balance_tenths: ev.balance_tenths }),
            Err(r) => tide_reject(self, slot, 12, r),
        }
    }
    pub(super) fn on_titans_tide_tear(&mut self, slot: usize) {
        self.ensure_titans_clock_current(); self.ensure_titans_player(slot); self.sync_tp_tidebook(slot, false);
        match self.titans.as_mut().unwrap().players.get_mut(&slot).unwrap().tidebook.tear() {
            Ok(ev) => self.emit_titans(slot, &TitansEvt::TideTorn { period: ev.period as u32, refund_tenths: ev.refund_tenths as u32, balance_tenths: ev.balance_tenths }),
            Err(r) => tide_reject(self, slot, 13, r),
        }
    }
    pub(super) fn on_titans_tide_settle(&mut self, slot: usize, period: u32) {
        self.ensure_titans_clock_current(); self.ensure_titans_player(slot); let cur = self.sync_tp_tidebook(slot, true) as i64;
        let res = {
            let tp = self.titans.as_mut().unwrap().players.get_mut(&slot).unwrap();
            let mut target = period as i64;
            if target == cur && cur > 0 && (tp.tidebook.unsettled.contains_key(&(cur - 1)) || tp.tidebook.results.contains_key(&(cur - 1))) { target = cur - 1; }
            let was_cached = tp.tidebook.results.contains_key(&target);
            let held = if was_cached { None } else { tp.tidebook.unsettled.get(&target).cloned() };
            match tp.tidebook.settle(period as i64) {
                Ok(r) => {
                    if !was_cached && r.had_slip {
                        if let Some(h) = held.as_ref() {
                            let s = &mut tp.tide_session; s.settled += 1; s.staked_chits += h.stake;
                            match r.outcome {
                                Outcome::Win => {
                                    s.wins += 1; s.streak += 1; if s.streak > s.best_streak { s.best_streak = s.streak; }
                                    if let Some(lb) = s.landing_book.get_mut(h.atoll as usize) { *lb += 1; }
                                    if s.best_call.as_ref().map_or(true, |b| h.multiplier > b.multiplier) { s.best_call = Some(BestCall { atoll: h.atoll as u8, atoll_name: h.atoll_name.to_string(), multiplier: h.multiplier }); }
                                }
                                Outcome::Lose => { s.losses += 1; s.streak = 0; }
                                _ => {}
                            }
                            s.net_tenths += r.credit_tenths as i64 - h.stake_tenths as i64;
                        }
                    }
                    Ok(r)
                }
                Err(e) => Err(e),
            }
        };
        { let tp = self.titans.as_mut().unwrap().players.get_mut(&slot).unwrap(); tp.tidebook.results.retain(|&p, _| p + 16 >= cur); }
        match res {
            Ok(r) => self.emit_titans(slot, &TitansEvt::TideResult { period: r.period as u32, had_slip: r.had_slip as u8, outcome: outcome_code(r.outcome),
                pick_atoll: r.pick_atoll.map_or(0xFF, |a| a as u8), new_atoll: if r.new_atoll < 0 { 0xFF } else { r.new_atoll as u8 }, stake: r.stake as u16,
                stake_tenths: r.stake_tenths as u32, return_tenths: r.return_tenths as u32, balance_tenths: r.balance_tenths, courtesy: r.courtesy as u8,
                courtesy_tenths: r.courtesy_tenths as u32, credit_tenths: r.credit_tenths as u32 }),
            Err(e) => tide_reject(self, slot, 14, e),
        }
    }
}
