//! Pure, IO-free exact-integer Tidebook odds and settlement engine.
use crate::archipelago::ATOLLS;
use crate::titans::clock::{hotspot_atoll, hotspot_max_jump, hotspot_margin, lock_tick, reflect, tick_in_period, world_size, Hotspot};
use crate::titans::data::titans_data;
use std::collections::BTreeMap;
const UNSETTLED_MAX: usize = 8;
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    pub atoll: i32, pub hits: u32, pub p: f64,
    pub percent: u32, pub multiplier_cents: u64, pub multiplier: f64,
}
pub fn largest_remainder(weights: &[u32], total: u32) -> Vec<u32> {
    let sum: u64 = weights.iter().map(|&w| w as u64).sum();
    if sum == 0 || total == 0 { return vec![0; weights.len()]; }
    let exact: Vec<f64> = weights.iter().map(|&w| (w as f64 / sum as f64) * total as f64).collect();
    let mut out: Vec<u32> = exact.iter().map(|&e| e.floor() as u32).collect();
    let mut left = total as i64 - out.iter().map(|&v| v as i64).sum::<i64>();
    let mut order: Vec<(usize, f64)> = exact.iter().enumerate().map(|(i, &e)| (i, e - e.floor())).collect();
    order.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap().then(a.0.cmp(&b.0)));
    for &(i, _) in order.iter().take(left.max(0) as usize) {
        out[i] += 1;
        left -= 1;
        if left == 0 { break; }
    }
    out
}
pub fn payout_multiplier_cents(hits: u64, total: u64, min_payout: f64) -> u64 {
    let min_cents = (min_payout * 100.0).round() as u64;
    if hits == 0 || total == 0 { return min_cents; }
    (((95u128 * total as u128) / hits as u128) as u64).max(min_cents)
}
pub fn returns_tenths(stake: u64, multiplier_cents: u64) -> u64 {
    ((stake as u128 * multiplier_cents as u128) / 10) as u64
}
pub fn candidates(x: f64, y: f64) -> Vec<Candidate> {
    let cfg = &titans_data().gameplay.tidebook;
    let (rays, min_payout, hi, margin, jump) = (cfg.candidates_rays, cfg.min_payout, world_size() - hotspot_margin(), hotspot_margin(), hotspot_max_jump());
    let (mut hits, mut total) = (vec![0u32; 16], 0u32);
    for i in 0..rays {
        let a = (std::f64::consts::PI * 2.0) * ((i as f64 + 0.5) / rays as f64);
        let nx = reflect(x + a.cos() * jump, margin, hi);
        let ny = reflect(y + a.sin() * jump, margin, hi);
        let at = hotspot_atoll(nx, ny);
        if at >= 0 { hits[at as usize] += 1; total += 1; }
    }
    if total == 0 { return Vec::new(); }
    let percents = largest_remainder(&hits, 100);
    let mut out: Vec<Candidate> = hits.iter().enumerate().filter(|&(_, &h)| h > 0).map(|(at, &h)| {
        let mc = payout_multiplier_cents(h as u64, total as u64, min_payout);
        Candidate { atoll: at as i32, hits: h, p: h as f64 / total as f64, percent: percents[at], multiplier_cents: mc, multiplier: mc as f64 / 100.0 }
    }).collect();
    out.sort_by(|a, b| b.hits.cmp(&a.hits).then(a.atoll.cmp(&b.atoll)));
    out
}
#[derive(Clone, Debug, PartialEq)]
pub struct Slip {
    pub atoll: i32, pub atoll_name: &'static str, pub stake: u32, pub stake_tenths: u64,
    pub period: i64, pub percent: u32, pub multiplier_cents: u64, pub multiplier: f64,
    pub returns_tenths: u64, pub locked: bool,
}
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SignedEvent {
    pub period: i64, pub atoll: i32, pub atoll_name: &'static str, pub stake: u32,
    pub stake_tenths: u64, pub percent: u32, pub multiplier_cents: u64, pub multiplier: f64,
    pub returns_tenths: u64, pub balance_tenths: u64,
}
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TornEvent { pub period: i64, pub refund_tenths: u64, pub balance_tenths: u64 }
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LockedEvent {
    pub period: i64, pub had_slip: bool,
    #[serde(skip_serializing_if = "Option::is_none")] pub atoll: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")] pub atoll_name: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")] pub stake: Option<u32>,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Outcome { None, Void, Win, Lose }
impl Outcome {
    pub fn as_str(self) -> &'static str {
        match self { Outcome::None => "none", Outcome::Void => "void", Outcome::Win => "win", Outcome::Lose => "lose" }
    }
}
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettleResult {
    pub period: i64, pub had_slip: bool, pub outcome: Outcome,
    pub pick_atoll: Option<i32>, pub pick_atoll_name: Option<&'static str>,
    pub new_atoll: i32, pub new_atoll_name: Option<&'static str>,
    pub stake: u32, pub stake_tenths: u64, pub return_tenths: u64,
    pub balance_tenths: u64, pub courtesy: bool, pub courtesy_tenths: u64, pub credit_tenths: u64,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TideReject { Locked, BadInput, OutOfRange, NoMoney, NoSlip, NotReady }
#[derive(Clone, Debug)]
pub struct Tidebook {
    pub tick: i64, pub period: i64, pub balance_tenths: u64,
    pub slip: Option<Slip>, pub unsettled: BTreeMap<i64, Slip>,
    pub results: BTreeMap<i64, SettleResult>, pub hotspots: BTreeMap<i64, Hotspot>,
}
impl Tidebook {
    pub fn new() -> Self {
        Self {
            tick: 0, period: 0, balance_tenths: titans_data().gameplay.tidebook.allowance_tenths as u64,
            slip: None, unsettled: BTreeMap::new(), results: BTreeMap::new(), hotspots: BTreeMap::new(),
        }
    }
    pub fn set_hotspot(&mut self, period: i64, x: f64, y: f64) {
        self.hotspots.insert(period, Hotspot::at(x, y));
    }
    fn current_slip(&self) -> Option<&Slip> { self.slip.as_ref().filter(|s| s.period == self.period) }
    fn is_locked(&self) -> bool { tick_in_period(self.tick) >= lock_tick() }
    fn candidates_for(&self, period: i64) -> Vec<Candidate> {
        self.hotspots.get(&period).map(|h| candidates(h.x, h.y)).unwrap_or_default()
    }
    pub fn sign(&mut self, atoll: i32, stake: u32) -> Result<SignedEvent, TideReject> {
        if self.is_locked() { return Err(TideReject::Locked); }
        let max_stake = titans_data().gameplay.tidebook.max_stake;
        let cand = self.candidates_for(self.period).into_iter().find(|c| c.atoll == atoll).ok_or(TideReject::BadInput)?;
        if stake == 0 { return Err(TideReject::BadInput); }
        if stake > max_stake { return Err(TideReject::OutOfRange); }
        let existing = self.current_slip().cloned();
        let available = self.balance_tenths + existing.as_ref().map_or(0, |s| s.stake_tenths);
        let stake_tenths = stake as u64 * 10;
        if stake_tenths > available { return Err(TideReject::NoMoney); }
        if let Some(old) = existing { self.balance_tenths += old.stake_tenths; }
        self.balance_tenths -= stake_tenths;
        let atoll_name = ATOLLS[cand.atoll as usize].0;
        let slip_returns = returns_tenths(stake as u64, cand.multiplier_cents);
        self.slip = Some(Slip {
            atoll: cand.atoll, atoll_name, stake, stake_tenths, period: self.period, percent: cand.percent,
            multiplier_cents: cand.multiplier_cents, multiplier: cand.multiplier, returns_tenths: slip_returns, locked: false,
        });
        Ok(SignedEvent {
            period: self.period, atoll: cand.atoll, atoll_name, stake, stake_tenths, percent: cand.percent,
            multiplier_cents: cand.multiplier_cents, multiplier: cand.multiplier, returns_tenths: slip_returns,
            balance_tenths: self.balance_tenths,
        })
    }
    pub fn tear(&mut self) -> Result<TornEvent, TideReject> {
        if self.is_locked() { return Err(TideReject::Locked); }
        let slip = self.current_slip().cloned().ok_or(TideReject::NoSlip)?;
        self.balance_tenths += slip.stake_tenths;
        self.slip = None;
        Ok(TornEvent { period: self.period, refund_tenths: slip.stake_tenths, balance_tenths: self.balance_tenths })
    }
    pub fn lock(&mut self) -> LockedEvent {
        let slip = self.current_slip().cloned();
        if slip.is_some() {
            if let Some(s) = self.slip.as_mut() { s.locked = true; }
        }
        LockedEvent {
            period: self.period, had_slip: slip.is_some(), atoll: slip.as_ref().map(|s| s.atoll),
            atoll_name: slip.as_ref().map(|s| s.atoll_name), stake: slip.as_ref().map(|s| s.stake),
        }
    }
    pub fn on_turn(&mut self) -> bool {
        let old = self.slip.take().filter(|s| s.period == self.period - 1);
        let had_slip = old.is_some();
        if let Some(mut slip) = old {
            slip.locked = true;
            self.unsettled.insert(slip.period, slip);
        }
        while self.unsettled.len() > UNSETTLED_MAX {
            let oldest = *self.unsettled.keys().next().unwrap();
            if let Some(slip) = self.unsettled.remove(&oldest) { self.balance_tenths += slip.stake_tenths; }
        }
        had_slip
    }
    pub fn settle(&mut self, period: i64) -> Result<SettleResult, TideReject> {
        let cur = self.period;
        let mut target = period;
        if target == cur && cur > 0 && (self.unsettled.contains_key(&(cur - 1)) || self.results.contains_key(&(cur - 1))) {
            target = cur - 1;
        }
        if let Some(result) = self.results.get(&target) { return Ok(result.clone()); }
        if target >= cur { return Err(TideReject::NotReady); }
        let new_atoll = self.hotspots.get(&(target + 1)).map(|h| h.atoll_index)
            .or_else(|| self.hotspots.get(&cur).map(|h| h.atoll_index)).unwrap_or(-1);
        let held = self.unsettled.get(&target).cloned();
        let mut result = SettleResult {
            period: target, had_slip: held.is_some(), outcome: Outcome::None,
            pick_atoll: held.as_ref().map(|s| s.atoll), pick_atoll_name: held.as_ref().map(|s| s.atoll_name),
            new_atoll, new_atoll_name: ATOLLS.get(new_atoll as usize).map(|a| a.0),
            stake: held.as_ref().map_or(0, |s| s.stake), stake_tenths: held.as_ref().map_or(0, |s| s.stake_tenths),
            return_tenths: 0, balance_tenths: self.balance_tenths,
            courtesy: false, courtesy_tenths: 0, credit_tenths: 0,
        };
        if let Some(held) = held {
            let in_candidates = self.candidates_for(target).iter().any(|c| c.atoll == new_atoll);
            if !in_candidates {
                result.outcome = Outcome::Void;
                result.return_tenths = held.stake_tenths;
            } else if new_atoll == held.atoll {
                result.outcome = Outcome::Win;
                result.return_tenths = returns_tenths(held.stake as u64, held.multiplier_cents);
            } else {
                result.outcome = Outcome::Lose;
            }
            let cfg = &titans_data().gameplay.tidebook;
            self.balance_tenths += result.return_tenths;
            if self.balance_tenths < cfg.courtesy_below_tenths as u64 {
                result.courtesy = true;
                result.courtesy_tenths = cfg.courtesy_credit_tenths as u64;
                self.balance_tenths += result.courtesy_tenths;
            }
            result.credit_tenths = result.return_tenths + result.courtesy_tenths;
            result.balance_tenths = self.balance_tenths;
            self.unsettled.remove(&target);
        }
        self.results.insert(target, result.clone());
        Ok(result)
    }
}
