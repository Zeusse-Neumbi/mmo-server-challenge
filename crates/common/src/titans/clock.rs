//! Pure, IO-free Titans turn/phase clock and 16-atoll hotspot path.
use crate::archipelago::{CELL_U, ORIGINS, SQUARE_CELLS};
use crate::rng::SplitMix64;
use crate::titans::data::titans_data;
pub const TICK_HZ: i64 = 20;
pub const PERIOD_TICKS: i64 = 1200;
pub const SURFACING_END_TICK: i64 = 40;
pub const OPEN_END_TICK: i64 = 900;
pub const HOTSPOT_TRIES: usize = 1000;
pub fn hotspot_margin() -> f64 { titans_data().gameplay.world.hotspot_margin }
pub fn hotspot_max_jump() -> f64 { titans_data().gameplay.world.hotspot_max_jump }
pub fn world_size() -> f64 { titans_data().gameplay.world.size }
pub fn lock_tick() -> i64 { titans_data().gameplay.tidebook.lock_tick as i64 }
pub fn wake_close_tick() -> i64 { titans_data().gameplay.world.wake_close_tick as i64 }
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Phase { Surfacing, Open, LastCall, Hush }
impl Phase {
    pub fn as_str(self) -> &'static str {
        match self { Phase::Surfacing => "surfacing", Phase::Open => "open", Phase::LastCall => "lastcall", Phase::Hush => "hush" }
    }
}
pub fn period_of(tick: i64) -> i64 { tick.div_euclid(PERIOD_TICKS) }
pub fn tick_in_period(tick: i64) -> i64 { tick.rem_euclid(PERIOD_TICKS) }
pub fn phase_at_tick_in_period(period_tick: i64) -> Phase {
    if period_tick < SURFACING_END_TICK { Phase::Surfacing }
    else if period_tick < OPEN_END_TICK { Phase::Open }
    else if period_tick < lock_tick() { Phase::LastCall }
    else { Phase::Hush }
}
pub fn phase_at(tick: i64) -> Phase { phase_at_tick_in_period(tick_in_period(tick)) }
pub fn seconds_to_turn(tick: i64) -> i64 { (PERIOD_TICKS - tick_in_period(tick) + TICK_HZ - 1) / TICK_HZ }
pub fn titan_id_for_period(period: i64) -> u8 { period.rem_euclid(6) as u8 }
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hotspot { pub x: f64, pub y: f64, pub atoll_index: i32 }
impl Hotspot {
    pub fn at(x: f64, y: f64) -> Self { Self { x, y, atoll_index: hotspot_atoll(x, y) } }
}
pub fn is_hot_cell(c: i64, r: i64) -> bool {
    let axis = |v: i64| ORIGINS.iter().any(|&o| { let o = o as i64; v >= o && v < o + SQUARE_CELLS as i64 });
    axis(c) && axis(r)
}
pub fn hotspot_atoll(x: f64, y: f64) -> i32 {
    let (c, r) = ((x / CELL_U).floor() as i64, (y / CELL_U).floor() as i64);
    let (mut col, mut row) = (-1i64, -1i64);
    for (i, &o) in ORIGINS.iter().enumerate() {
        let o = o as i64;
        if c >= o && c < o + SQUARE_CELLS as i64 { col = i as i64; }
        if r >= o && r < o + SQUARE_CELLS as i64 { row = i as i64; }
    }
    if row < 0 || col < 0 { -1 } else { (row * ORIGINS.len() as i64 + col) as i32 }
}
pub fn hot_at(x: f64, y: f64) -> bool { hotspot_atoll(x, y) >= 0 }
pub fn reflect(v: f64, lo: f64, hi: f64) -> f64 {
    let (span, period) = (hi - lo, 2.0 * (hi - lo));
    let mut t = ((v - lo) % period + period) % period;
    if t > span { t = period - t; }
    lo + t
}
pub fn snap_hotspot(x: f64, y: f64) -> (f64, f64) {
    let (cell, grid) = (CELL_U, (world_size() / CELL_U) as i64);
    let clamp = |v: f64| ((v / cell).floor() as i64).clamp(0, grid - 1);
    let (c0, r0) = (clamp(x), clamp(y));
    if is_hot_cell(c0, r0) { return (x, y); }
    let (mut best_d, mut best_i) = (f64::INFINITY, -1i64);
    for ring in 1..grid {
        if best_i >= 0 && (ring as f64 - 0.5) * cell > best_d { break; }
        for r in (r0 - ring).max(0)..=(r0 + ring).min(grid - 1) {
            let on_row = (r - r0).abs() == ring;
            for c in (c0 - ring).max(0)..=(c0 + ring).min(grid - 1) {
                if !on_row && (c - c0).abs() != ring || !is_hot_cell(c, r) { continue; }
                let (cx, cy) = ((c as f64 + 0.5) * cell, (r as f64 + 0.5) * cell);
                let d = ((cx - x) * (cx - x) + (cy - y) * (cy - y)).sqrt();
                let i = r * grid + c;
                if d < best_d || (d == best_d && (best_i < 0 || i < best_i)) { best_d = d; best_i = i; }
            }
        }
    }
    if best_i < 0 { (x, y) } else { (((best_i % grid) as f64 + 0.5) * cell, ((best_i / grid) as f64 + 0.5) * cell) }
}
pub fn atoll_centre(atoll_index: usize) -> Option<(f64, f64)> {
    let (n, half) = (ORIGINS.len(), SQUARE_CELLS as f64 / 2.0);
    (atoll_index < n * n).then(|| ((ORIGINS[atoll_index % n] as f64 + half) * CELL_U, (ORIGINS[atoll_index / n] as f64 + half) * CELL_U))
}
#[derive(Clone, Debug)]
pub struct TitansHotspotPath { rng: SplitMix64, pub k: u64, pub x: f64, pub y: f64 }
impl TitansHotspotPath {
    pub fn new(seed: u64) -> Self {
        let mut p = Self { rng: SplitMix64(seed), k: 0, x: 0.0, y: 0.0 };
        let (margin, span) = (hotspot_margin(), world_size() - 2.0 * hotspot_margin());
        for _ in 0..HOTSPOT_TRIES {
            let (u, v) = (p.rng.f64(), p.rng.f64());
            p.x = margin + span * u;
            p.y = margin + span * v;
            if hotspot_atoll(p.x, p.y) >= 0 { return p; }
        }
        (p.x, p.y) = snap_hotspot(p.x, p.y);
        p
    }
    pub fn advance(&mut self) {
        let (hi, lo, jump, x0, y0) = (world_size() - hotspot_margin(), hotspot_margin(), hotspot_max_jump(), self.x, self.y);
        self.k += 1;
        for _ in 0..HOTSPOT_TRIES {
            let angle = (std::f64::consts::PI * 2.0) * self.rng.f64();
            let nx = reflect(x0 + angle.cos() * jump, lo, hi);
            let ny = reflect(y0 + angle.sin() * jump, lo, hi);
            (self.x, self.y) = (nx, ny);
            if hotspot_atoll(nx, ny) >= 0 { return; }
        }
        (self.x, self.y) = snap_hotspot(self.x, self.y);
    }
    pub fn seek(&mut self, k: u64) {
        while self.k < k { self.advance(); }
    }
}
