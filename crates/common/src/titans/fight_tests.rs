use super::fight::*;
use crate::data::{NUM_STATS, STAT_LINE, STAT_REEL, STAT_ROD};
use crate::rules::round_to;
use crate::rng::SplitMix64;
use crate::sim::{FightParams, Outcome};
use crate::titans::data::titans_data;
use serde::Deserialize;
const GOLDEN: &str = include_str!("../../../../data/titans/golden_vectors.json");
/// serde_json's default float parser can be 1 ulp off; quote float tokens and
/// parse them with std's correctly-rounded parser for bit-exact checkpoints.
#[derive(Clone, Copy, Debug)]
struct F(f64);
impl<'de> Deserialize<'de> for F {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct V;
        impl<'de> serde::de::Visitor<'de> for V {
            type Value = F;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { f.write_str("number") }
            fn visit_u64<E>(self, v: u64) -> Result<F, E> { Ok(F(v as f64)) }
            fn visit_i64<E>(self, v: i64) -> Result<F, E> { Ok(F(v as f64)) }
            fn visit_f64<E>(self, v: f64) -> Result<F, E> { Ok(F(v)) }
            fn visit_str<E: serde::de::Error>(self, v: &str) -> Result<F, E> {
                v.parse::<f64>().map(F).map_err(E::custom)
            }
        }
        d.deserialize_any(V)
    }
}
fn quote_floats(src: &str) -> String {
    let (b, mut out, mut i, mut in_str) = (src.as_bytes(), String::new(), 0, false);
    while i < b.len() {
        let c = b[i] as char;
        if in_str {
            out.push(c);
            if c == '\\' { i += 1; if i < b.len() { out.push(b[i] as char); } }
            else if c == '"' { in_str = false; }
            i += 1;
        } else if c == '"' { in_str = true; out.push(c); i += 1; }
        else if c == '-' || c.is_ascii_digit() {
            let start = i;
            while i < b.len() && (b[i].is_ascii_digit() || matches!(b[i] as char, '.' | 'e' | 'E' | '+' | '-')) { i += 1; }
            let tok = &src[start..i];
            if tok.bytes().any(|x| matches!(x, b'.' | b'e' | b'E')) { out.push('"'); out.push_str(tok); out.push('"'); }
            else { out.push_str(tok); }
        } else { out.push(c); i += 1; }
    }
    out
}
fn golden() -> Golden { serde_json::from_str(&quote_floats(GOLDEN)).unwrap() }
#[derive(Deserialize)]
struct Golden { fight: FightVectors }
#[derive(Deserialize)]
struct FightVectors { fish: Vec<FishVector>, titan: Vec<TitanVector> }
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ParamsJson { h: F, fill: F, drain: F, sc: F, rs: F, style: u8, max_ticks: u16 }
impl ParamsJson {
    fn to_params(&self) -> FightParams {
        FightParams { h: self.h.0, fill: self.fill.0, drain: self.drain.0, sc: self.sc.0, rs: self.rs.0,
                      style: self.style, max_ticks: self.max_ticks }
    }
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FishVector {
    label: String, seed: u32, params: ParamsJson, toggles: Vec<u16>, outcome: String,
    ticks: u32, checkpoints: Vec<FishCp>,
}
#[derive(Deserialize)] struct FishCp { t: u32, bar: F, fish: F, tgt: F, prog: F, inside: bool }
#[derive(Deserialize)] struct PhaseJson { style: u8, threshold: F }
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OptsJson { phases: Vec<PhaseJson>, pause_on_phase_change: bool, timeout_ticks: u16 }
impl OptsJson {
    fn to_opts(&self) -> TitanFightOpts {
        let phases = self.phases.iter().map(|p| TitanPhase { style: p.style, threshold: p.threshold.0 }).collect();
        TitanFightOpts::new(phases, self.pause_on_phase_change, self.timeout_ticks)
    }
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TitanVector {
    label: String, titan_id: u8, seed: u32, params: ParamsJson, opts: OptsJson, toggles: Vec<u16>,
    outcome: String, ticks: u32, phase_index: usize, phases_reached: usize, style: u8, progress: F,
    paused_ticks: u32, checkpoints: Vec<TitanCp>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TitanCp { t: u32, phase: usize, style: u8, paused: bool, paused_ticks: u32, prog: F, bar: F, fish: F }
fn fish_outcome(s: &str) -> Outcome {
    match s { "landed" => Outcome::Landed, "escaped" => Outcome::Escaped, _ => panic!("{s}") }
}
fn titan_outcome(s: &str) -> TitanOutcome {
    match s { "tag_ready" => TitanOutcome::TagReady, "escaped" => TitanOutcome::Escaped, _ => panic!("{s}") }
}
#[test]
fn fish_golden_vectors_match_bit_for_bit() {
    let golden = golden();
    assert_eq!(golden.fight.fish.len(), 12);
    for v in &golden.fight.fish {
        let p = v.params.to_params();
        assert_eq!(validate_toggles(&v.toggles, p.max_ticks), Ok(()), "{}", v.label);
        let (canon_o, canon_t) = replay(v.seed, p, &v.toggles);
        assert_eq!((canon_o, canon_t), (fish_outcome(&v.outcome), v.ticks), "{}", v.label);
        let (mut sim, mut pressed, mut ti) = (FightSim::new(v.seed, p), false, 0);
        let mut cps = v.checkpoints.iter().peekable();
        let mut done = None;
        for t in 0..p.max_ticks as u32 {
            while ti < v.toggles.len() && v.toggles[ti] as u32 <= t { pressed = !pressed; ti += 1; }
            let r = sim.step(pressed);
            let tick = t + 1;
            if let Some(cp) = cps.peek() {
                if cp.t == tick {
                    assert_eq!(cp.bar.0, sim.bar, "{} t={tick}", v.label);
                    assert_eq!(cp.fish.0, sim.fish, "{} t={tick}", v.label);
                    assert_eq!(cp.tgt.0, sim.tgt, "{} t={tick}", v.label);
                    assert_eq!(cp.prog.0, sim.prog, "{} t={tick}", v.label);
                    assert_eq!(cp.inside, sim.inside, "{} t={tick}", v.label);
                    cps.next();
                }
            }
            if let Some(o) = r { done = Some((o, tick)); break; }
        }
        assert_eq!(done, Some((fish_outcome(&v.outcome), v.ticks)), "{}", v.label);
        assert!(cps.peek().is_none(), "{} missed checkpoints", v.label);
        let detailed = replay_fight(v.seed, p, &v.toggles);
        assert_eq!((detailed.outcome, detailed.ticks), (canon_o, canon_t), "{}", v.label);
    }
}
#[test]
fn titan_golden_vectors_match_bit_for_bit() {
    let golden = golden();
    assert_eq!(golden.fight.titan.len(), 5);
    for v in &golden.fight.titan {
        let (p, opts) = (v.params.to_params(), v.opts.to_opts());
        let rep = replay_titan(v.seed, p, opts.clone(), &v.toggles);
        let want = titan_outcome(&v.outcome);
        assert_eq!(
            (rep.outcome, rep.ticks, rep.phase_index, rep.phases_reached, rep.style, rep.progress, rep.paused_ticks),
            (want, v.ticks, v.phase_index, v.phases_reached, v.style, v.progress.0, v.paused_ticks),
            "{}", v.label
        );
        let (mut sim, mut pressed, mut ti) = (TitanFight::new(v.seed, p, opts), false, 0);
        let mut cps = v.checkpoints.iter().peekable();
        let mut last_phase: Option<usize> = None;
        let mut done = None;
        for t in 0..sim.timeout_ticks as u32 {
            while ti < v.toggles.len() && v.toggles[ti] as u32 <= t { pressed = !pressed; ti += 1; }
            let r = sim.step(pressed);
            let tick = t + 1;
            let phase_changed = last_phase != Some(sim.phase_index);
            if tick == 1 || phase_changed || tick % 480 == 0 || tick == v.ticks {
                if let Some(cp) = cps.peek() {
                    assert_eq!(cp.t, tick, "{}", v.label);
                    assert_eq!(cp.phase, sim.phase_index, "{} t={tick}", v.label);
                    assert_eq!(cp.style, sim.style(), "{} t={tick}", v.label);
                    assert_eq!(cp.paused, sim.paused(), "{} t={tick}", v.label);
                    assert_eq!(cp.paused_ticks, sim.paused_ticks_total, "{} t={tick}", v.label);
                    assert_eq!(cp.prog.0, sim.progress(), "{} t={tick}", v.label);
                    assert_eq!(cp.bar.0, sim.sim.bar, "{} t={tick}", v.label);
                    assert_eq!(cp.fish.0, sim.sim.fish, "{} t={tick}", v.label);
                    cps.next();
                    last_phase = Some(sim.phase_index);
                }
            }
            if let Some(o) = r { done = Some((o, tick)); break; }
        }
        assert_eq!(done, Some((want, v.ticks)), "{}", v.label);
        assert!(cps.peek().is_none(), "{} missed checkpoints", v.label);
        assert_eq!(sim.step(true), Some(want), "{} terminal step", v.label);
    }
}
#[test]
fn titan_fight_params_wire_data_and_gear_stat_effs() {
    let golden = golden();
    let data = titans_data();
    for v in &golden.fight.titan {
        let titan = &data.titans[v.titan_id as usize];
        let plan = titan_fight_params(titan, &[0.0; NUM_STATS]);
        assert_eq!(plan.params, v.params.to_params(), "{}", v.label);
        assert_eq!(plan.phases, v.opts.phases.iter().map(|p| TitanPhase { style: p.style, threshold: p.threshold.0 }).collect::<Vec<_>>());
        assert_eq!(plan.pause_on_phase_change, v.opts.pause_on_phase_change, "{}", v.label);
        assert_eq!(plan.params.max_ticks, v.opts.timeout_ticks);
        assert_eq!(plan.opts().timeout_ticks, Some(v.opts.timeout_ticks));
    }
    assert_eq!((TITAN_PAUSE_TICKS, TITAN_MAX_TICKS, FISH_MAX_TICKS, TITAN_COMMA_ID), (60, 2400, 7200, 2));
    assert!(data.titans.iter().all(|t| titan_fight_params(t, &[0.0; NUM_STATS]).pause_on_phase_change == (t.id == TITAN_COMMA_ID)));
    let ledger = titan_phases(&data.titans[5]);
    assert_eq!(ledger.iter().map(|p| p.style).collect::<Vec<_>>(), vec![0, 2, 3]);
    assert_eq!(ledger.iter().map(|p| p.threshold).collect::<Vec<_>>(), vec![0.0, 0.55, 0.8]);
    let comma = &data.titans[2];
    let totals = [1.0, 1.0, 1.0, 0.0, 0.0, 0.0];
    let eff = crate::rules::stat_effs(&totals);
    let from_totals = titan_fight_params_from_totals(comma, &totals);
    assert_eq!(from_totals, titan_fight_params(comma, &eff));
    let base = &data.gameplay.titan_fight.per_titan[&comma.id];
    assert_eq!(from_totals.params.h, round_to(base.h * (1.0 + eff[STAT_ROD]), 6));
    assert_eq!(from_totals.params.fill, round_to(base.fill * (1.0 + eff[STAT_REEL]), 6));
    assert_eq!(from_totals.params.drain, round_to(base.drain * (1.0 - eff[STAT_LINE]), 6));
    assert!(from_totals.params.h > base.h && from_totals.params.fill > base.fill);
    assert!(from_totals.params.drain < base.drain);
}
#[test]
fn validate_toggles_rejects_malformed_and_fuzz() {
    assert_eq!(validate_toggles(&[], 2400), Ok(()));
    assert_eq!(validate_toggles(&[0, 5, 2399], 2400), Ok(()));
    assert_eq!(validate_toggles(&[5, 5], 2400), Err(ToggleErr::NotStrictlyIncreasing));
    assert_eq!(validate_toggles(&[6, 5], 2400), Err(ToggleErr::NotStrictlyIncreasing));
    assert_eq!(validate_toggles(&[2400], 2400), Err(ToggleErr::OutOfRange));
    assert_eq!(validate_toggles(&[1], 1), Err(ToggleErr::OutOfRange));
    assert_eq!(validate_toggles(&vec![0; 2401], 2400), Err(ToggleErr::TooMany));
    let huge: Vec<u16> = (0..7201).collect();
    assert_eq!(validate_toggles(&huge, 7200), Err(ToggleErr::TooMany));
    let mut rng = SplitMix64(0x233);
    let (mut accepted, mut rejected) = (0, 0);
    for _ in 0..500 {
        let max = [0u16, 1, 60, 2400, 7200][rng.below(5) as usize];
        let len = rng.below(24) as usize;
        let mut v: Vec<u16> = (0..len).map(|_| rng.below(max as u32 + 2) as u16).collect();
        if rng.below(2) == 0 { v.sort_unstable(); }
        let valid = v.len() <= max as usize && v.iter().all(|&t| t < max)
            && v.windows(2).all(|w| w[0] < w[1]);
        assert_eq!(validate_toggles(&v, max).is_ok(), valid, "{v:?} max={max}");
        if valid { accepted += 1; } else { rejected += 1; }
    }
    assert!(accepted > 0 && rejected > 0);
    for _ in 0..100 {
        let max = [60u16, 2400, 7200][rng.below(3) as usize];
        let (mut v, mut t) = (Vec::new(), 0u64);
        loop {
            t += 1 + rng.below(10) as u64;
            if t >= max as u64 { break; }
            v.push(t as u16);
        }
        assert_eq!(validate_toggles(&v, max), Ok(()), "{v:?}");
    }
}
