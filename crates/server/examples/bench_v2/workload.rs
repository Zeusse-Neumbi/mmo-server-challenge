//! Bench v2 B8 (#87): versioned, deterministic realistic workload. `--workload legacy` keeps the pre-B8 path (`b2-legacy-workload-v1`); `realistic` (`b8-realistic-v1`) feeds User movement/USE/CAST/HOOK/FIGHT_END/CHAT/town messages through the real handler in the timed tick + a delayed cumulative ack policy. Fishing phases follow the server's own events. Rates come from `tide-bot` where it has a rule; the rest are documented approximations (table/sources in evidence 0055). No rule change, no bot special-casing (bench-gated hook).
use std::collections::VecDeque;
use std::f32::consts::TAU;
use tide::core::{core, unit_dir};
use tide::map::{Field, TerrainMap, FAR};
use tide::terrain;
use tide::proto::{for_each_frame, CMsg, F_BITE, F_CAUGHT, F_CAST_OK, F_ESCAPED, F_FIGHT, F_MISSED, F_SPOOKED, S_FISH, S_REJECT};
use tide::rng::SplitMix64;
use tide_server::game::World;
use tide_server::udp::{bench_support, Session};
use crate::scenario::{BotSim, Role};
pub const LEGACY_VERSION: &str = "b2-legacy-workload-v1";
pub const REALISTIC_VERSION: &str = "b8-realistic-v1";
pub const DEFAULT_PRESET: &str = "synthetic-v2-default";

/// Documented rates for one realistic User; tick units are 50 ms server ticks.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rates {
    pub move_chance: f64, pub move_min: f32, pub move_max: f32, pub pause_max: u32,
    pub use_ticks: (u32, u32), pub cast_ticks: (u32, u32), pub fight_ticks: (u32, u32),
    pub chat_ticks: (u32, u32), pub interact_ticks: (u32, u32),
    /// Per-viewer cumulative-ack lag in ticks (default <= RESEND_TICKS = 5).
    pub ack_age: (u32, u32),
}
impl Default for Rates {
    fn default() -> Self { Rates { move_chance: 0.005, move_min: 30.0, move_max: 150.0, pause_max: 100, use_ticks: (40, 80), cast_ticks: (100, 300), fight_ticks: (20, 60), chat_ticks: (200, 800), interact_ticks: (400, 1600), ack_age: (1, 5) } }
}
impl Rates {
    fn span(rng: &mut SplitMix64, (a, b): (u32, u32)) -> u32 { if b <= a { a } else { a + rng.below(b - a + 1) } }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum WRole { Swarmer, User, Tester, Other }

/// Cast state: 0 idle, 1 cast active/waiting bite, 2 bite -> hook, 3 hook sent, 4 fighting, 5 fight ended -> waiting outcome. Advanced from server events.
struct Plan {
    role: WRole, rng: SplitMix64, move_seq: u32, use_seq: u32, target: Option<(f32, f32)>, move_ticks: u32, pause: u32,
    next_use: u32, next_cast: u32, cast_phase: u8, cast_at: u32, next_chat: u32, next_interact: u32,
}

/// Deterministic workload bookkeeping reported in schema v3.
#[derive(Clone, Copy, Default, Debug, PartialEq, Eq)]
pub struct Stats {
    pub actions: u64, pub moves: u64, pub uses: u64, pub casts: u64, pub fishing: u64,
    pub chats: u64, pub interacts: u64, pub layers: u64, pub rejected: u64, pub cast_ok: u64, pub acked: u64, pub resends: u64, pub depth_max: u64,
    /// Peak queued reliable bytes (`out_bytes`) per viewer, vs MAX_BACKLOG.
    pub queued_max: u64,
    /// FNV-1a over the debug form of every generated message, in emission order.
    pub fingerprint: u64,
}
const FNV_OFFSET: u64 = 0xcbf2_9ce4_8422_2325;
const FNV_PRIME: u64 = 0x0000_0100_0000_01b3;

fn record(s: &mut Stats, m: &CMsg) {
    s.actions += 1;
    match m { CMsg::Move { .. } => s.moves += 1, CMsg::Use { .. } => s.uses += 1, CMsg::Cast { .. } => s.casts += 1, CMsg::Hook | CMsg::FightEnd { .. } => s.fishing += 1, CMsg::Chat { .. } => s.chats += 1, CMsg::Layer { .. } => s.layers += 1, CMsg::Sell | CMsg::BuyBoat { .. } | CMsg::OpenBox { .. } | CMsg::Pick { .. } => s.interacts += 1, _ => {} }
    for b in format!("{m:?}").bytes() { s.fingerprint = (s.fingerprint ^ b as u64).wrapping_mul(FNV_PRIME); }
}

pub struct Workload {
    pub rates: Rates,
    pub stats: Stats,
    plans: Vec<Option<Plan>>,
    map: TerrainMap,
    /// Hotspot BFS field, rebuilt by `prepare` outside the timed section.
    hot: Option<(u64, Field)>,
    /// Per-viewer ring of `next_seq` snapshots for the delayed cumulative ACK.
    lag: Vec<VecDeque<u32>>,
}
impl Workload {
    pub fn new(seed: u64, rates: Rates, bots: &[Option<BotSim>], map: TerrainMap) -> Self {
        let plans = bots.iter().enumerate().map(|(slot, b)| b.as_ref().map(|b| {
            let role = match b.role { Role::Swarmer => WRole::Swarmer, Role::Camper => WRole::User, Role::Tester => WRole::Tester, _ => WRole::Other };
            let mut p = Plan { role, rng: SplitMix64(seed ^ (slot as u64 + 1).wrapping_mul(0x9E37_79B9_7F4A_7C15)), move_seq: 0, use_seq: 0, target: None, move_ticks: 0, pause: 0, next_use: 0, next_cast: 0, cast_phase: 0, cast_at: 0, next_chat: 0, next_interact: 0 };
            p.next_use = 5 + p.rng.below(30); p.next_cast = 20 + p.rng.below(60); p.next_chat = 40 + p.rng.below(200); p.next_interact = 100 + p.rng.below(400); p
        })).collect();
        Workload { rates, stats: Stats { fingerprint: FNV_OFFSET, ..Default::default() }, plans, map, hot: None, lag: Vec::new() }
    }
    /// Clear measured counters at the warmup boundary (queue state is kept).
    pub fn reset_stats(&mut self) { self.stats = Stats { fingerprint: FNV_OFFSET, ..Default::default() }; }
    /// Rebuild the hotspot field when a jump changed it. Runs before the timed section so loadgen BFS cost never lands in the measured tick.
    pub fn prepare(&mut self, spot: (f32, f32), k: u64) {
        if self.hot.as_ref().is_none_or(|(hk, _)| *hk != k) { let r = core().hotspot.radius as f32; self.hot = Some((k, Field::build(&self.map, Field::circle_seeds(&self.map, spot.0, spot.1, r)))); }
    }
    /// One timed workload step; returns messages for the production handler drain.
    pub fn generate(&mut self, world: &mut World, bots: &[Option<BotSim>], tick: u32, spot: (f32, f32), k: u64) -> Vec<(u32, CMsg)> {
        self.flow(world, bots, spot, k);
        let mut msgs: Vec<(u32, CMsg)> = Vec::new();
        let rates = self.rates;
        for slot in 0..self.plans.len() {
            if !world.alive.get(slot).copied().unwrap_or(false) { continue; }
            let Some(conn) = world.bench_conn(slot) else { continue };
            let Some(p) = self.plans[slot].as_mut() else { continue };
            match p.role { WRole::User => user_step(world, p, slot, conn, tick, &rates, &mut msgs), WRole::Tester => tester_step(p, conn, tick, &mut msgs), _ => {} }
        }
        for (_, m) in &msgs { record(&mut self.stats, m); }
        msgs
    }
    /// Fold this tick's server events into the plans (untimed bookkeeping): fishing phases follow CAST_OK/BITE/FIGHT/outcome and rejects are counted.
    pub fn observe(&mut self, world: &World, tick: u32) {
        let rates = self.rates;
        for slot in 0..self.plans.len().min(world.views.len()) {
            if !world.alive.get(slot).copied().unwrap_or(false) { continue; }
            let Some(p) = self.plans[slot].as_mut() else { continue };
            if !matches!(p.role, WRole::User | WRole::Tester) { continue; }
            let mut rejected = 0u64;
            let mut cast_ok = 0u64;
            let _ = for_each_frame(&world.views[slot].events, |op, pl| {
                match op {
                    S_REJECT => rejected += 1,
                    S_FISH if !pl.is_empty() => match pl[0] {
                        F_CAST_OK => { p.cast_phase = 1; cast_ok += 1; }
                        F_BITE if p.cast_phase == 1 => p.cast_phase = 2,
                        F_FIGHT => { p.cast_phase = 4; p.cast_at = tick + Rates::span(&mut p.rng, rates.fight_ticks); }
                        F_CAUGHT | F_ESCAPED | F_SPOOKED | F_MISSED => { p.cast_phase = 0; p.next_cast = tick + Rates::span(&mut p.rng, rates.cast_ticks); }
                        _ => {}
                    },
                    _ => {}
                }
                true
            });
            self.stats.rejected += rejected;
            self.stats.cast_ok += cast_ok;
        }
    }
    /// Delayed cumulative ACK policy: each viewer acks `seq < next_seq` as it was `age` ticks ago (the RX `data.ack` contract), so late acks still drain the resend queue. Records peak depth, queued bytes and due resends.
    pub fn ack(&mut self, sessions: &[Session], viewers: usize, tick: u32) {
        let (lo, hi) = self.rates.ack_age; let span = hi.saturating_sub(lo) + 1;
        self.lag.resize_with(viewers, VecDeque::new);
        for (v, s) in sessions.iter().enumerate().take(viewers) {
            let age = (lo + v as u32 % span) as usize;
            // Sample the post-send peak before acking this tick: ack first would hide the backlog that fanout just queued.
            let (depth, bytes) = bench_support::out_len(s);
            let ring = &mut self.lag[v];
            ring.push_back(bench_support::next_seq(s));
            if ring.len() > age { self.stats.acked += bench_support::ack_upto(s, ring.pop_front().unwrap()) as u64; }
            self.stats.depth_max = self.stats.depth_max.max(depth as u64);
            self.stats.queued_max = self.stats.queued_max.max(bytes as u64);
            // Count due resends only after the ack: drained chunks are excluded (pack-cap/slow-kick filtering happens in fanout).
            self.stats.resends += bench_support::due_resends(s, tick) as u64;
        }
    }
    fn flow(&mut self, world: &mut World, bots: &[Option<BotSim>], spot: (f32, f32), k: u64) {
        self.prepare(spot, k);
        let Some((_, field)) = &self.hot else { return };
        for slot in 0..bots.len().min(world.alive.len()) {
            if !world.alive[slot] { continue; }
            let Some(b) = bots[slot].as_ref() else { continue };
            if b.role != Role::Swarmer || b.converge_phase != 0 { continue; }
            if let Some(d) = follow(field, &self.map, world.xs[slot], world.ys[slot], world.layers[slot]) { world.dirs[slot] = d; }
        }
    }
}

/// Greedy gradient step on a BFS field (same-layer edges only).
fn follow(f: &Field, map: &TerrainMap, x: f32, y: f32, layer: u8) -> Option<(f32, f32)> {
    let cell = TerrainMap::cell_of(x, y);
    let d = f.get(cell, layer);
    if d == FAR || d == 0 { return None; }
    let mut best = (d, None);
    for nb in map.neighbours(cell).into_iter().flatten() { let nd = f.get(nb, layer); if nd < best.0 { best = (nd, Some(nb)); } }
    let (cx, cy) = map.centre(best.1?);
    Some(unit_dir(cx - x, cy - y))
}

/// Nearest open shore water (zone 0, castable by every level) within cast range.
/// Scans the coastline so casts land on water in the player's zone instead of a fixed offset.
fn cast_point(x: f32, y: f32) -> Option<(f32, f32)> {
    let range = tide::data::game().world.cast_range as f32 - 1.0;
    let mut best: Option<(f32, (f32, f32))> = None;
    let mut dy = -range;
    while dy <= range {
        let cy = (y + dy).clamp(0.0, terrain::WORLD);
        let cx = terrain::coast_x(cy as f64) as f32 + 4.0;
        let d2 = (cx - x).powi(2) + (cy - y).powi(2);
        if d2 <= range * range && terrain::is_open_water(cx as f64, cy as f64)
            && terrain::zone_at(cx as f64, cy as f64) == 0 && best.is_none_or(|(bd, _)| d2 < bd) { best = Some((d2, (cx, cy))); }
        dy += 4.0;
    }
    best.map(|(_, p)| p)
}

#[allow(clippy::too_many_arguments)]
fn user_step(world: &World, p: &mut Plan, slot: usize, conn: u32, tick: u32, r: &Rates, out: &mut Vec<(u32, CMsg)>) {
    let (x, y) = (world.xs[slot], world.ys[slot]);
    if p.cast_phase != 0 { p.target = None; } // an active cast escapes on non-zero movement
    if p.pause > 0 { p.pause -= 1; }
    else if p.cast_phase == 0 && p.target.is_none() && p.rng.f64() < r.move_chance {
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
        if dx * dx + dy * dy < 25.0 || p.move_ticks > 200 { p.target = None; p.pause = p.rng.below(r.pause_max + 1); out.push((conn, CMsg::Move { seq: p.move_seq, dx: 0.0, dy: 0.0 })); }
    }
    if tick >= p.next_use { p.use_seq += 1; out.push((conn, CMsg::Use { seq: p.use_seq })); p.next_use = tick + Rates::span(&mut p.rng, r.use_ticks); }
    if p.cast_phase == 0 && tick >= p.next_cast {
        p.target = None; p.move_seq += 1;
        out.push((conn, CMsg::Move { seq: p.move_seq, dx: 0.0, dy: 0.0 }));
        match cast_point(x, y) {
            Some((cx, cy)) => { out.push((conn, CMsg::Cast { x: cx, y: cy })); p.next_cast = tick + Rates::span(&mut p.rng, r.cast_ticks); }
            None => p.next_cast = tick + 40, // no castable water in range: skip instead of emitting a doomed cast
        }
    } else if p.cast_phase == 2 { out.push((conn, CMsg::Hook)); p.cast_phase = 3; }
    else if p.cast_phase == 4 && tick >= p.cast_at {
        // Plausible reel toggles: two pulls inside the server's fight window.
        out.push((conn, CMsg::FightEnd { toggles: vec![1, 3] })); p.cast_phase = 5;
    }
    if tick >= p.next_chat { out.push((conn, CMsg::Chat { text: format!("gl {}", p.use_seq) })); p.next_chat = tick + Rates::span(&mut p.rng, r.chat_ticks); }
    if tick >= p.next_interact {
        let m = match p.use_seq % 4 { 0 => CMsg::Sell, 1 => CMsg::BuyBoat { level: 1 }, 2 => CMsg::OpenBox { tier: 0 }, _ => CMsg::Pick { index: 0 } };
        out.push((conn, m)); p.next_interact = tick + Rates::span(&mut p.rng, r.interact_ticks);
    }
}

/// Tester probes (USE + LAYER toggles) through the same production handler as Users; `next_chat` doubles as the layer timer (Testers do not chat).
fn tester_step(p: &mut Plan, conn: u32, tick: u32, out: &mut Vec<(u32, CMsg)>) {
    if tick >= p.next_use { p.use_seq += 1; out.push((conn, CMsg::Use { seq: p.use_seq })); p.next_use = tick + 80 + p.rng.below(80); }
    if tick >= p.next_chat { out.push((conn, CMsg::Layer { seq: p.use_seq, layer: (p.use_seq & 1) as u8 })); p.next_chat = tick + 120 + p.rng.below(240); }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scenario::add_bot;
    use tide_server::game::World;

    fn world_with_users(n: usize) -> (World, Vec<Option<BotSim>>) {
        let mut w = World::new_seeded(42, TerrainMap::open());
        let (mut bots, mut conn, mut rng) = (Vec::new(), 1_000_000, SplitMix64(7));
        // Shore water (Tidepool zone 0) so casts are accepted and the event-driven bite/fight phases actually run.
        let pos = (tide::terrain::coast_x(5000.0) as f32 + 40.0, 5000.0);
        for _ in 0..n { add_bot(&mut w, &mut bots, &mut conn, Role::Camper, pos, pos, (0.0, 0.0), 0, &mut rng, 0); }
        (w, bots)
    }

    #[test]
    fn preset_and_version_strings_are_stable() {
        assert_ne!(LEGACY_VERSION, REALISTIC_VERSION);
        assert!(Rates::default().ack_age.1 <= 5, "default ack lag stays inside RESEND_TICKS");
    }

    #[test]
    fn realistic_ingress_is_deterministic() {
        let run = || {
            let (mut w, bots) = world_with_users(40);
            let mut wl = Workload::new(42, Rates::default(), &bots, TerrainMap::open());
            for t in 0..200 { let msgs = wl.generate(&mut w, &bots, t, (5000.0, 5000.0), 0); w.bench_drain_msgs(msgs); w.simulate(); wl.observe(&w, t); for v in &mut w.views { v.events.clear(); } w.end_tick(); }
            wl.stats
        };
        let (a, b) = (run(), run()); assert_eq!(a, b, "same seed -> identical messages and fingerprint");
        assert!(a.actions > 0 && a.moves > 0 && a.uses > 0 && a.casts > 0 && a.fishing > 0, "workload actually emitted: {a:?}");
        assert!(a.cast_ok > 0 && a.cast_ok * 2 >= a.casts, "most shore casts are accepted: {a:?}");
    }

    #[test]
    fn cast_points_are_shore_water_in_range() {
        let range = tide::data::game().world.cast_range as f32;
        for (x, y) in [(5000.0, 5000.0), (tide::terrain::coast_x(3000.0) as f32 - 60.0, 3000.0), (100.0, 100.0)] {
            if let Some((cx, cy)) = cast_point(x, y) {
                assert!(terrain::is_open_water(cx as f64, cy as f64) && terrain::zone_at(cx as f64, cy as f64) == 0, "cast target is shore water");
                assert!(((cx - x).powi(2) + (cy - y).powi(2)).sqrt() <= range, "cast target is in range");
            }
        }
        assert!(cast_point(tide::terrain::coast_x(5000.0) as f32 + 10.0, 5000.0).is_some(), "shore point has castable water");
    }
}
