//! Pure, IO-free deterministic 60 Hz fight and multi-phase Titan replay engine.
//! Ported bit-for-bit from `design/playable/js/engine/fight.js` and
//! `design/playable/js/sim/fishing.js`.

use crate::data::{NUM_STATS, STAT_LINE, STAT_REEL, STAT_ROD};
use crate::rules::{round_to, stat_effs};
use crate::sim::{FightParams, Outcome, BULLDOG, DARTER, JUMPER, RUNNER, STEADY};
use crate::titans::data::{titans_data, Titan};
pub const TITAN_PAUSE_TICKS: u16 = 60;
pub const TITAN_MAX_TICKS: u16 = 2400;
pub const FISH_MAX_TICKS: u16 = 7200;
pub const TITAN_COMMA_ID: u8 = 2;
pub type FishOutcome = Outcome;
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TitanOutcome { TagReady, Escaped }
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TitanPhase { pub style: u8, pub threshold: f64 }
#[derive(Clone, Debug, Default)]
pub struct TitanFightOpts {
    pub phases: Vec<TitanPhase>, pub pause_on_phase_change: bool, pub timeout_ticks: Option<u16>,
}
impl TitanFightOpts {
    pub fn new(phases: Vec<TitanPhase>, pause_on_phase_change: bool, timeout_ticks: u16) -> Self {
        Self { phases, pause_on_phase_change, timeout_ticks: Some(timeout_ticks) }
    }
}
/// Resolve a canonical style name to 0..4 (unknown -> steady).
pub fn style_index(name: &str) -> u8 {
    match name {
        "steady" => STEADY, "darter" => DARTER, "bulldog" => BULLDOG,
        "runner" => RUNNER, "jumper" => JUMPER, _ => STEADY,
    }
}
/// Stepped simulation matching FightSim in fight.js, with style/timer mutable
/// for Titan phase transitions. Reuses `crate::sim` params/outcomes/style ids;
/// a separate core is required because `crate::sim::FightSim` keeps `p` and
/// `timer` private and sim.rs is outside this leaf's scope.
#[derive(Clone, Debug)]
pub struct FightSim {
    s: f64, p: FightParams, bv: f64, spd: f64, timer: f64, top: f64,
    pub bar: f64, pub fish: f64, pub tgt: f64, pub prog: f64, pub t: u32, pub inside: bool,
}
impl FightSim {
    pub fn new(seed: u32, p: FightParams) -> Self {
        Self { s: seed as f64, p, bv: 0.0, spd: 0.0, timer: 0.0, top: 1.0 - p.h,
               bar: 0.5 - p.h / 2.0, fish: 0.5, tgt: 0.5, prog: 0.3, t: 0, inside: false }
    }
    #[inline]
    fn rnd(&mut self) -> f64 {
        self.s = (self.s * 1664525.0 + 1013904223.0) % 4294967296.0;
        self.s / 4294967296.0
    }
    fn retarget(&mut self) {
        let (u1, u2, rs, sc) = (self.rnd(), self.rnd(), self.p.rs, self.p.sc);
        let (tgt, timer, spd) = match self.p.style {
            STEADY => (0.2 + u1 * 0.6, ((90.0 + u2 * 60.0) * rs).floor(), 0.015 * sc),
            DARTER => ((self.fish + (u1 - 0.5) * 0.5).clamp(0.05, 0.95), ((14.0 + u2 * 22.0) * rs).floor(), 0.09 * sc),
            BULLDOG => (u1 * u1 * 0.7, ((40.0 + u2 * 50.0) * rs).floor(), 0.035 * sc),
            RUNNER => (if self.fish < 0.5 { 0.75 + u1 * 0.2 } else { 0.05 + u1 * 0.2 },
                       ((80.0 + u2 * 90.0) * rs).floor(), 0.012 * sc),
            _ => {
                let u3 = self.rnd();
                if u1 < 0.3 {
                    (0.85 + u2 * 0.13, ((25.0 + u3 * 20.0) * rs).floor(), 0.12 * sc)
                } else {
                    (0.15 + u2 * 0.35, ((50.0 + u3 * 60.0) * rs).floor(), 0.02 * sc)
                }
            }
        };
        self.tgt = tgt;
        self.timer = timer;
        self.spd = spd;
    }
    #[inline]
    pub fn step(&mut self, pressed: bool) -> Option<Outcome> {
        self.bv += if pressed { 0.0011 } else { -0.0011 };
        self.bv *= 0.93;
        self.bar += self.bv;
        if self.bar < 0.0 { self.bar = 0.0; self.bv = 0.0; }
        if self.bar > self.top { self.bar = self.top; self.bv = 0.0; }
        self.timer -= 1.0;
        if self.timer <= 0.0 { self.retarget(); }
        self.fish += (self.tgt - self.fish) * self.spd;
        self.inside = self.fish >= self.bar && self.fish <= self.bar + self.p.h;
        if self.inside { self.prog += self.p.fill; } else if self.t >= 60 { self.prog -= self.p.drain; }
        self.t += 1;
        if self.prog >= 1.0 { return Some(Outcome::Landed); }
        if self.prog <= 0.0 { return Some(Outcome::Escaped); }
        if self.t >= self.p.max_ticks as u32 { return Some(Outcome::Escaped); }
        None
    }
    pub fn h(&self) -> f64 { self.p.h }
    pub fn style(&self) -> u8 { self.p.style }
}
/// Replay a fish fight on the canonical `crate::sim` engine.
pub fn replay(seed: u32, p: FightParams, toggles: &[u16]) -> (Outcome, u32) {
    crate::sim::replay(seed, p, toggles)
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FishReplay { pub outcome: Outcome, pub ticks: u32, pub progress: f64 }
/// Replay a fish fight with final progress, matching `replayFight` non-titan.
pub fn replay_fight(seed: u32, p: FightParams, toggles: &[u16]) -> FishReplay {
    let (mut sim, mut pressed, mut ti) = (FightSim::new(seed, p), false, 0);
    for t in 0..p.max_ticks as u32 {
        while ti < toggles.len() && toggles[ti] as u32 <= t { pressed = !pressed; ti += 1; }
        if let Some(outcome) = sim.step(pressed) { return FishReplay { outcome, ticks: t + 1, progress: sim.prog }; }
    }
    FishReplay { outcome: Outcome::Escaped, ticks: p.max_ticks as u32, progress: sim.prog }
}
#[derive(Clone, Debug)]
pub struct TitanFight {
    pub phases: Vec<TitanPhase>, pub pause_on_phase_change: bool, pub timeout_ticks: u16,
    pub pause_ticks_left: u16, pub paused_ticks_total: u32, pub ticks: u32,
    pub outcome: Option<TitanOutcome>, pub sim: FightSim, pub phase_index: usize,
}
impl TitanFight {
    pub fn new(seed: u32, params: FightParams, opts: TitanFightOpts) -> Self {
        let normalize = |style: u8| if style <= JUMPER { style } else { STEADY };
        let raw = if opts.phases.is_empty() { vec![TitanPhase { style: normalize(params.style), threshold: 0.0 }] }
                  else { opts.phases };
        let phases: Vec<TitanPhase> = raw.into_iter().enumerate().map(|(i, p)|
            TitanPhase { style: normalize(p.style), threshold: if i == 0 { 0.0 } else { p.threshold } }).collect();
        let timeout_ticks = opts.timeout_ticks.unwrap_or(params.max_ticks);
        let sim_params = FightParams { style: phases[0].style, max_ticks: timeout_ticks, ..params };
        Self {
            phases, pause_on_phase_change: opts.pause_on_phase_change, timeout_ticks,
            pause_ticks_left: 0, paused_ticks_total: 0, ticks: 0, outcome: None,
            sim: FightSim::new(seed, sim_params), phase_index: 0,
        }
    }
    fn finish(&mut self, outcome: TitanOutcome) -> Option<TitanOutcome> {
        self.outcome = Some(outcome);
        Some(outcome)
    }
    fn timeout(&mut self) -> Option<TitanOutcome> {
        if self.sim.prog >= 1.0 { self.sim.prog = 1.0; self.finish(TitanOutcome::TagReady) }
        else { self.finish(TitanOutcome::Escaped) }
    }
    pub fn step(&mut self, pressed: bool) -> Option<TitanOutcome> {
        if let Some(outcome) = self.outcome { return Some(outcome); }
        self.ticks += 1;
        if self.pause_ticks_left > 0 {
            self.pause_ticks_left -= 1;
            if self.ticks >= self.timeout_ticks as u32 { return self.timeout(); }
            return None;
        }
        let r = self.sim.step(pressed);
        if r == Some(Outcome::Escaped) && self.sim.prog <= 0.0 { return self.finish(TitanOutcome::Escaped); }
        let mut changed = false;
        while self.phase_index + 1 < self.phases.len() && self.sim.prog >= self.phases[self.phase_index + 1].threshold {
            self.phase_index += 1;
            self.sim.p.style = self.phases[self.phase_index].style;
            self.sim.timer = 0.0;
            changed = true;
        }
        if changed && self.pause_on_phase_change {
            self.pause_ticks_left += TITAN_PAUSE_TICKS;
            self.paused_ticks_total += TITAN_PAUSE_TICKS as u32;
        }
        if r == Some(Outcome::Landed) || self.sim.prog >= 1.0 {
            self.sim.prog = 1.0; return self.finish(TitanOutcome::TagReady);
        }
        if self.ticks >= self.timeout_ticks as u32 { return self.timeout(); }
        None
    }
    pub fn style(&self) -> u8 { self.sim.style() }
    pub fn progress(&self) -> f64 { self.sim.prog }
    pub fn phases_reached(&self) -> usize { self.phase_index + 1 }
    pub fn paused(&self) -> bool { self.pause_ticks_left > 0 }
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TitanReplay {
    pub outcome: TitanOutcome, pub ticks: u32, pub phase_index: usize, pub phases_reached: usize,
    pub style: u8, pub progress: f64, pub paused_ticks: u32,
}
impl TitanReplay {
    fn from(sim: &TitanFight, outcome: TitanOutcome, ticks: u32) -> Self {
        Self { outcome, ticks, phase_index: sim.phase_index, phases_reached: sim.phases_reached(),
               style: sim.style(), progress: sim.progress(), paused_ticks: sim.paused_ticks_total }
    }
}
pub fn replay_titan(seed: u32, params: FightParams, opts: TitanFightOpts, toggles: &[u16]) -> TitanReplay {
    let (mut sim, mut pressed, mut ti) = (TitanFight::new(seed, params, opts), false, 0);
    let max = sim.timeout_ticks as u32;
    for t in 0..max {
        while ti < toggles.len() && toggles[ti] as u32 <= t { pressed = !pressed; ti += 1; }
        if let Some(outcome) = sim.step(pressed) { return TitanReplay::from(&sim, outcome, t + 1); }
    }
    TitanReplay::from(&sim, TitanOutcome::Escaped, max)
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ToggleErr { TooMany, OutOfRange, NotStrictlyIncreasing }
/// Sorted strictly ascending integer toggle ticks within `[0, max_ticks)`.
pub fn validate_toggles(toggles: &[u16], max_ticks: u16) -> Result<(), ToggleErr> {
    if toggles.len() > max_ticks as usize { return Err(ToggleErr::TooMany); }
    let mut prev = None;
    for &t in toggles {
        if t >= max_ticks { return Err(ToggleErr::OutOfRange); }
        if prev.is_some_and(|p| t <= p) { return Err(ToggleErr::NotStrictlyIncreasing); }
        prev = Some(t);
    }
    Ok(())
}
#[derive(Clone, Debug, PartialEq)]
pub struct TitanFightPlan {
    pub params: FightParams, pub phases: Vec<TitanPhase>, pub pause_on_phase_change: bool,
}
impl TitanFightPlan {
    pub fn opts(&self) -> TitanFightOpts {
        TitanFightOpts::new(self.phases.clone(), self.pause_on_phase_change, self.params.max_ticks)
    }
}
/// Phases for a Titan: first threshold forced to 0, percent thresholds scaled.
pub fn titan_phases(titan: &Titan) -> Vec<TitanPhase> {
    titan.styles.iter().enumerate().map(|(i, name)| {
        let mut th = 0.0;
        if i > 0 {
            th = titan.thresholds.get(i - 1).copied().unwrap_or(if i == 1 { 55.0 } else { 80.0 });
            if th > 1.0 { th /= 100.0; }
        }
        TitanPhase { style: style_index(name), threshold: th }
    }).collect()
}
/// Titan fight params from canonical data, with gear ROD/REEL/LINE statEffs.
pub fn titan_fight_params(titan: &Titan, eff: &[f64; NUM_STATS]) -> TitanFightPlan {
    let d = titans_data();
    let cfg = &d.gameplay.titan_fight;
    let base = cfg.per_titan.get(&titan.id).unwrap_or(&cfg.base);
    let (rod, reel, line) = (eff[STAT_ROD], eff[STAT_REEL], eff[STAT_LINE]);
    let phases = titan_phases(titan);
    let timeout_ticks = (d.gameplay.combat.titan_timeout_s * d.gameplay.world.fight_hz as f64).round() as u16;
    TitanFightPlan {
        params: FightParams {
            h: round_to(base.h * (1.0 + rod), 6), fill: round_to(base.fill * (1.0 + reel), 6),
            drain: round_to(base.drain * (1.0 - line), 6), sc: round_to(base.sc, 6),
            rs: round_to(base.rs, 6), max_ticks: timeout_ticks,
            style: phases.first().map(|p| p.style).unwrap_or(STEADY),
        },
        phases, pause_on_phase_change: titan.id == TITAN_COMMA_ID,
    }
}
/// Convenience wrapper: compute statEffs from raw gear totals first.
pub fn titan_fight_params_from_totals(titan: &Titan, totals: &[f64; NUM_STATS]) -> TitanFightPlan {
    titan_fight_params(titan, &stat_effs(totals))
}
