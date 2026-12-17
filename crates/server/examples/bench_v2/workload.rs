//! Bench v2 B8 (#87): versioned, deterministic realistic workload.
//! `--workload legacy` keeps the pre-B8 path (`b2-legacy-workload-v1`);
//! `realistic` (`b8-realistic-v1`) feeds User movement/USE/CAST/HOOK/FIGHT_END/
//! CHAT/town messages through the real handler in the timed tick + ack policy.
//! Rates come from `tide-bot` where it has a rule (User movement 0.002 per
//! 20 ms think, 30..150 u targets, 0..5 s pauses; USE 1.5..3 s after a RESULT;
//! Swarmer 1.5r personal target, 6 u settle); the rest are documented
//! approximations (full table/sources in evidence 0055); no production rule changes and no bot special-casing (bench-gated hook).

use std::f32::consts::TAU;

use tide::core::{core, unit_dir};
use tide::map::{Field, TerrainMap, FAR};
use tide::proto::CMsg;
use tide::rng::SplitMix64;
use tide_server::game::World;
use tide_server::udp::{bench_support, Session};

use crate::scenario::{BotSim, Role};
pub const LEGACY_VERSION: &str = "b2-legacy-workload-v1";
pub const REALISTIC_VERSION: &str = "b8-realistic-v1";
pub const DEFAULT_PRESET: &str = "synthetic-v2-default";
/// Documented rates for one realistic User. Tick units are 50 ms server ticks.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rates {
    pub move_chance: f64,
    pub move_min: f32,
    pub move_max: f32,
    pub pause_max: u32,
    pub use_ticks: (u32, u32),
    pub cast_ticks: (u32, u32),
    pub bite_ticks: (u32, u32),
    pub fight_ticks: (u32, u32),
    pub chat_ticks: (u32, u32),
    pub interact_ticks: (u32, u32),
    /// Per-viewer ack age range. Ages above the production resend window (>5)
    /// deliberately exercise the RESEND branch; the queue stays tiny.
    pub ack_age: (u32, u32),
}

impl Default for Rates {
    fn default() -> Self {
        Rates {
            move_chance: 0.005,
            move_min: 30.0,
            move_max: 150.0,
            pause_max: 100,
            use_ticks: (40, 80),
            cast_ticks: (100, 300),
            bite_ticks: (30, 100),
            fight_ticks: (20, 60),
            chat_ticks: (200, 800),
            interact_ticks: (400, 1600),
            ack_age: (1, 8),
        }
    }
}

impl Rates {
    pub fn preset(name: &str) -> Result<Self, String> {
        match name {
            DEFAULT_PRESET => Ok(Rates::default()),
            other => Err(format!("unknown workload preset {other} (have {DEFAULT_PRESET})")),
        }
    }

    fn span(rng: &mut SplitMix64, (a, b): (u32, u32)) -> u32 {
        if b <= a { a } else { a + rng.below(b - a + 1) }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum WRole { Swarmer, Wanderer, User, Other }

struct Plan {
    role: WRole,
    rng: SplitMix64,
    move_seq: u32,
    use_seq: u32,
    target: Option<(f32, f32)>,
    move_ticks: u32,
    pause: u32,
    next_use: u32,
    next_cast: u32,
    cast_phase: u8,
    cast_at: u32,
    next_chat: u32,
    next_interact: u32,
}

/// Deterministic workload bookkeeping reported in schema v3.
#[derive(Clone, Copy, Default, Debug, PartialEq, Eq)]
pub struct Stats {
    pub actions: u64,
    pub moves: u64,
    pub uses: u64,
    pub casts: u64,
    pub fishing: u64,
    pub chats: u64,
    pub interacts: u64,
    pub acked: u64,
    pub resends: u64,
    pub depth_max: u64,
    /// FNV-1a over the debug form of every generated message, in emission order.
    pub fingerprint: u64,
}

const FNV_OFFSET: u64 = 0xcbf2_9ce4_8422_2325;
const FNV_PRIME: u64 = 0x0000_0100_0000_01b3;

fn record(s: &mut Stats, m: &CMsg) {
    s.actions += 1;
    match m {
        CMsg::Move { .. } => s.moves += 1,
        CMsg::Use { .. } => s.uses += 1,
        CMsg::Cast { .. } => s.casts += 1,
        CMsg::Hook | CMsg::FightEnd { .. } => s.fishing += 1,
        CMsg::Chat { .. } => s.chats += 1,
        CMsg::Sell | CMsg::BuyBoat { .. } | CMsg::OpenBox { .. } | CMsg::Pick { .. } => s.interacts += 1,
        _ => {}
    }
    for b in format!("{m:?}").bytes() {
        s.fingerprint = (s.fingerprint ^ b as u64).wrapping_mul(FNV_PRIME);
    }
}

pub struct Workload {
    pub rates: Rates,
    pub stats: Stats,
    plans: Vec<Option<Plan>>,
    map: TerrainMap,
    /// Hotspot BFS field, rebuilt when the hotspot period changes.
    hot: Option<(u64, Field)>,
}

impl Workload {
    pub fn new(seed: u64, rates: Rates, bots: &[Option<BotSim>], map: TerrainMap) -> Self {
        let plans = bots.iter().enumerate().map(|(slot, b)| b.as_ref().map(|b| {
            let role = match b.role {
                Role::Swarmer => WRole::Swarmer,
                Role::Roamer => WRole::Wanderer,
                Role::Camper => WRole::User,
                _ => WRole::Other,
            };
            let rng = SplitMix64(seed ^ (slot as u64 + 1).wrapping_mul(0x9E37_79B9_7F4A_7C15));
            let mut p = Plan {
                role, rng, move_seq: 0, use_seq: 0, target: None, move_ticks: 0, pause: 0,
                next_use: 0, next_cast: 0, cast_phase: 0, cast_at: 0, next_chat: 0, next_interact: 0,
            };
            p.next_use = 5 + p.rng.below(30);
            p.next_cast = 20 + p.rng.below(60);
            p.next_chat = 40 + p.rng.below(200);
            p.next_interact = 100 + p.rng.below(400);
            p
        })).collect();
        Workload {
            rates, stats: Stats { fingerprint: FNV_OFFSET, ..Default::default() },
            plans, map, hot: None,
        }
    }

    /// Clear measured counters at the warmup boundary (queue state is kept).
    pub fn reset_stats(&mut self) {
        self.stats = Stats { fingerprint: FNV_OFFSET, ..Default::default() };
    }

    /// One timed workload step; returns messages fed.
    pub fn tick(&mut self, world: &mut World, bots: &[Option<BotSim>], tick: u32, spot: (f32, f32), k: u64) -> u64 {
        self.flow(world, bots, spot, k);
        let mut msgs: Vec<(u32, CMsg)> = Vec::new();
        let rates = self.rates;
        for slot in 0..self.plans.len() {
            if !world.alive.get(slot).copied().unwrap_or(false) {
                continue;
            }
            let Some(conn) = world.bench_conn(slot) else { continue };
            let Some(p) = self.plans[slot].as_mut() else { continue };
            if p.role == WRole::User {
                user_step(world, p, slot, conn, tick, &rates, &mut msgs);
            }
        }
        for (_, m) in &msgs {
            record(&mut self.stats, m);
        }
        let n = msgs.len() as u64;
        if !msgs.is_empty() {
            world.bench_drain_msgs(msgs);
        }
        n
    }

    /// Deterministic ack policy: ages >5 cross the RESEND window; records depth/resends.
    pub fn ack(&mut self, sessions: &[Session], viewers: usize, tick: u32) {
        let (lo, hi) = self.rates.ack_age;
        let span = hi.saturating_sub(lo) + 1;
        for (v, s) in sessions.iter().enumerate().take(viewers) {
            let age = lo + (v as u32 % span);
            self.stats.acked += bench_support::ack_older(s, tick, age) as u64;
            let (depth, _, due) = bench_support::reliable_stats(s, tick);
            self.stats.depth_max = self.stats.depth_max.max(depth as u64);
            self.stats.resends += due as u64;
        }
    }

    fn flow(&mut self, world: &mut World, bots: &[Option<BotSim>], spot: (f32, f32), k: u64) {
        if self.hot.as_ref().is_none_or(|(hk, _)| *hk != k) {
            let r = core().hotspot.radius as f32;
            let seeds = Field::circle_seeds(&self.map, spot.0, spot.1, r);
            self.hot = Some((k, Field::build(&self.map, seeds)));
        }
        let Some((_, field)) = &self.hot else { return };
        for slot in 0..bots.len().min(world.alive.len()) {
            if !world.alive[slot] {
                continue;
            }
            let Some(b) = bots[slot].as_ref() else { continue };
            if b.role != Role::Swarmer || b.converge_phase != 0 {
                continue;
            }
            let layer = world.layers[slot];
            if let Some(d) = follow(field, &self.map, world.xs[slot], world.ys[slot], layer) {
                world.dirs[slot] = d;
            }
        }
    }
}

/// Greedy gradient step on a BFS field (same-layer edges only).
fn follow(f: &Field, map: &TerrainMap, x: f32, y: f32, layer: u8) -> Option<(f32, f32)> {
    let cell = TerrainMap::cell_of(x, y);
    let d = f.get(cell, layer);
    if d == FAR || d == 0 {
        return None;
    }
    let mut best = (d, None);
    for nb in map.neighbours(cell).into_iter().flatten() {
        let nd = f.get(nb, layer);
        if nd < best.0 {
            best = (nd, Some(nb));
        }
    }
    let nb = best.1?;
    let (cx, cy) = map.centre(nb);
    Some(unit_dir(cx - x, cy - y))
}

#[allow(clippy::too_many_arguments)]
fn user_step(world: &World, p: &mut Plan, slot: usize, conn: u32, tick: u32, r: &Rates, out: &mut Vec<(u32, CMsg)>) {
    let (x, y) = (world.xs[slot], world.ys[slot]);
    if p.pause > 0 {
        p.pause -= 1;
    } else if p.target.is_none() && p.rng.f64() < r.move_chance {
        let ang = p.rng.f64() as f32 * TAU;
        let d = r.move_min + p.rng.f64() as f32 * (r.move_max - r.move_min);
        p.target = Some(((x + ang.cos() * d).clamp(50.0, 9950.0), (y + ang.sin() * d).clamp(50.0, 9950.0)));
        p.move_ticks = 0;
    }
    if let Some((tx, ty)) = p.target {
        let (dx, dy) = (tx - x, ty - y);
        p.move_seq += 1;
        out.push((conn, CMsg::Move { seq: p.move_seq, dx, dy }));
        p.move_ticks += 1;
        if dx * dx + dy * dy < 25.0 || p.move_ticks > 200 {
            p.target = None;
            p.pause = p.rng.below(r.pause_max + 1);
            out.push((conn, CMsg::Move { seq: p.move_seq, dx: 0.0, dy: 0.0 }));
        }
    }
    if tick >= p.next_use {
        p.use_seq += 1;
        out.push((conn, CMsg::Use { seq: p.use_seq }));
        p.next_use = tick + Rates::span(&mut p.rng, r.use_ticks);
    }
    if p.cast_phase == 0 && tick >= p.next_cast {
        p.target = None;
        p.move_seq += 1;
        out.push((conn, CMsg::Move { seq: p.move_seq, dx: 0.0, dy: 0.0 }));
        out.push((conn, CMsg::Cast { x: x + 40.0, y }));
        p.cast_phase = 1;
        p.cast_at = tick;
    } else if p.cast_phase == 1 && tick >= p.cast_at + Rates::span(&mut p.rng, r.bite_ticks) {
        out.push((conn, CMsg::Hook));
        p.cast_phase = 2;
        p.cast_at = tick;
    } else if p.cast_phase == 2 && tick >= p.cast_at + Rates::span(&mut p.rng, r.fight_ticks) {
        out.push((conn, CMsg::FightEnd { toggles: Vec::new() }));
        p.cast_phase = 0;
        p.next_cast = tick + Rates::span(&mut p.rng, r.cast_ticks);
    }
    if tick >= p.next_chat {
        out.push((conn, CMsg::Chat { text: format!("gl {}", p.use_seq) }));
        p.next_chat = tick + Rates::span(&mut p.rng, r.chat_ticks);
    }
    if tick >= p.next_interact {
        let m = match p.use_seq % 4 {
            0 => CMsg::Sell,
            1 => CMsg::BuyBoat { level: 1 },
            2 => CMsg::OpenBox { tier: 0 },
            _ => CMsg::Pick { index: 0 },
        };
        out.push((conn, m));
        p.next_interact = tick + Rates::span(&mut p.rng, r.interact_ticks);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scenario::add_bot;
    use tide_server::game::World;

    fn world_with_users(n: usize) -> (World, Vec<Option<BotSim>>) {
        let map = TerrainMap::open();
        let mut w = World::new_seeded(42, map);
        let mut bots = Vec::new();
        let mut conn = 1_000_000;
        let mut rng = SplitMix64(7);
        for _ in 0..n {
            add_bot(&mut w, &mut bots, &mut conn, Role::Camper, (100.0, 100.0), (100.0, 100.0), (0.0, 0.0), 0, &mut rng, 0);
        }
        (w, bots)
    }

    #[test]
    fn preset_and_version_strings_are_stable() {
        assert_eq!(Rates::preset(DEFAULT_PRESET).unwrap(), Rates::default());
        assert!(Rates::preset("nope").is_err());
        assert_ne!(LEGACY_VERSION, REALISTIC_VERSION);
    }

    #[test]
    fn realistic_ingress_is_deterministic() {
        let run = || {
            let (mut w, bots) = world_with_users(40);
            let mut wl = Workload::new(42, Rates::default(), &bots, TerrainMap::open());
            for t in 0..80 {
                wl.tick(&mut w, &bots, t, (5000.0, 5000.0), 0);
                w.end_tick();
            }
            wl.stats
        };
        let a = run();
        let b = run();
        assert_eq!(a, b, "same seed -> identical messages and fingerprint");
        assert!(a.actions > 0 && a.moves > 0 && a.uses > 0, "workload actually emitted: {a:?}");
    }
}
