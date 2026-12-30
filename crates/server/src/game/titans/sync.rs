//! Chunked `SYNC` snapshot codec (docs/TITANS_PROTOCOL.md §4).
use crate::game::{row_buckets::{PER_CELL, WIDE}, types::{Grid, CELL, GRID, TICK_HZ}, World};
use tide::core::core; use tide::proto::{Put, Rd};
use tide::titans::clock::{hotspot_atoll, lock_tick, period_of, phase_at, tick_in_period, titan_id_for_period, Phase as ClockPhase};
use tide::titans::proto::{split_sync_chunks, TitansDecodeErr, TitansEvt, TitansReject, MAX_SYNC_BYTES};
use tide::titans::data::titans_data; use tide::titans::rules; use tide::titans::tidebook::{candidates, Outcome, SettleResult, Slip};
const SNAPSHOT_VERSION: u8 = 1;
#[derive(Clone, Debug, PartialEq)] pub(crate) struct Snapshot {
    pub tick: u32, pub period: u32, pub period_tick: u32, pub phase: u8, pub hotspot_x: f64, pub hotspot_y: f64, pub hotspot_atoll: u8,
    pub call_sign: String, pub x: f64, pub y: f64, pub launch_level: u8, pub zone: u8, pub docked: bool, pub cash_cents: u64, pub tide_marks: u32, pub dredge_ready_tick: u32, pub balance_tenths: u64, pub fleet_size: u32, pub wake_crowd: u16 }
fn put_slip(b: &mut Vec<u8>, s: &Slip) {
    b.u8(s.atoll as u8).str(s.atoll_name).u16(s.stake as u16).u32(s.stake_tenths as u32).u32(s.period as u32)
        .u8(s.percent as u8).u32(s.multiplier_cents as u32).f64(s.multiplier).u32(s.returns_tenths as u32).u8(s.locked as u8);
}
fn outcome_code(o: Outcome) -> u8 { match o { Outcome::None => 0, Outcome::Win => 1, Outcome::Lose => 2, Outcome::Void => 3 } }
fn put_result(b: &mut Vec<u8>, r: &SettleResult) {
    let pick = r.pick_atoll.map_or(0xFF, |a| a as u8); let new = if r.new_atoll < 0 { 0xFF } else { r.new_atoll as u8 };
    b.u32(r.period as u32).u8(r.had_slip as u8).u8(outcome_code(r.outcome)).u8(pick).str(r.pick_atoll_name.unwrap_or(""))
        .u8(new).str(r.new_atoll_name.unwrap_or("")).u16(r.stake as u16).u32(r.stake_tenths as u32).u32(r.return_tenths as u32)
        .u64(r.balance_tenths).u8(r.courtesy as u8).u32(r.courtesy_tenths as u32).u32(r.credit_tenths as u32); }
pub(super) fn docked_at(x: f64, y: f64) -> bool { tide::archipelago::nearest_atoll(x, y).1 <= titans_data().gameplay.world.dock_radius }
fn wake_crowd(grid: &Grid, alive: &[bool], xs: &[f32], ys: &[f32], hx: f64, hy: f64) -> u16 {
    let r = titans_data().gameplay.world.wake_crowd_radius; let (r2, mut n) = (r * r, 0u32);
    if grid.gen == 0 {
        for slot in 0..alive.len() { if !alive[slot] { continue; } let (dx, dy) = (xs[slot] as f64 - hx, ys[slot] as f64 - hy); if dx * dx + dy * dy <= r2 { n += 1; } }
    } else {
        let (reach, cx, cy) = ((r / CELL as f64).ceil() as i64, (hx / CELL as f64).floor() as i64, (hy / CELL as f64).floor() as i64);
        let (x0, x1) = ((cx - reach).clamp(0, GRID as i64 - 1) as usize, (cx + reach).clamp(0, GRID as i64 - 1) as usize);
        let (y0, y1) = ((cy - reach).clamp(0, GRID as i64 - 1) as usize, (cy + reach).clamp(0, GRID as i64 - 1) as usize);
        if !grid.dirty.is_empty() {
            for y in y0..=y1 { for x in x0..=x1 { let cell = &grid.cells[y * GRID + x]; if cell.gen != grid.gen { continue; } for k in cell.off..cell.off + cell.len { let (dx, dy) = (grid.px[k as usize] as f64 - hx, grid.py[k as usize] as f64 - hy); if dx * dx + dy * dy <= r2 { n += 1; } } } }
        } else {
            let rb = &grid.row_buckets;
            for gy in y0..=y1 {
                let row = rb.rows[gy]; if row.cells == 0 { continue; }
                let (a, b) = if row.crowded() { (x0 * PER_CELL, (x1 + 1) * PER_CELL) } else { (x0 / WIDE, x1 / WIDE + 1) };
                if row.base as usize + b >= rb.start.len() { continue; }
                let (lo, hi) = (rb.start[row.base as usize + a] as usize, rb.start[row.base as usize + b] as usize);
                if lo <= hi && hi <= grid.px.len() && hi <= grid.py.len() { for k in lo..hi { let (dx, dy) = (grid.px[k] as f64 - hx, grid.py[k] as f64 - hy); if dx * dx + dy * dy <= r2 { n += 1; } } }
            }
        }
    }
    n.min(u16::MAX as u32) as u16 }
pub(crate) fn encode_snapshot(w: &World, slot: usize) -> Vec<u8> {
    let d = titans_data(); let tw = w.titans.as_ref().expect("titans enabled");
    let tp = &tw.players[&slot]; let cp = w.players[slot].as_ref().expect("player");
    let tick = w.tick; let period = period_of(tick as i64); let period_tick = tick_in_period(tick as i64);
    let phase = match phase_at(tick as i64) { ClockPhase::Surfacing => 0, ClockPhase::Open => 1, ClockPhase::LastCall => 2, ClockPhase::Hush => 3 };
    let (hx, hy) = (tw.hotspot.x, tw.hotspot.y); let hs_atoll = hotspot_atoll(hx, hy).max(0) as u8;
    let (x, y) = (w.xs[slot] as f64, w.ys[slot] as f64); let dir = w.dirs[slot];
    let zone = tide::archipelago::zone_at(x, y); let docked = docked_at(x, y);
    let stamps_total = tp.titan_stamps.iter().flat_map(|s| s.iter()).filter(|&&b| b).count() as u32;
    let rank = rules::compute_rank(stamps_total, tp.seen.iter().filter(|&&b| b).count() as u32);
    let mut b = Vec::with_capacity(1024);
    b.u8(SNAPSHOT_VERSION).u32(tick).u32(period.max(0) as u32).u32(period_tick.max(0) as u32).u8(phase)
        .f64(hx).f64(hy).u8(hs_atoll).f64(d.gameplay.world.hotspot_radius)
        .u8(titan_id_for_period(period)).u16(tw.cached_wake_crowd.4).u32(w.online as u32);
    b.str(&tp.call_sign).f64(x).f64(y).f64(dir.0 as f64).f64(dir.1 as f64).u8(w.boat_lv[slot]).u8(zone).u8(docked as u8)
        .u64(cp.cents).u32(tp.tide_marks).u32(rank.points).u8(rank.rank_index as u8)
        .u16(stamps_total.min(u16::MAX as u32) as u16).u16(d.gameplay.full_almanac_stamps as u16).u8(rank.full_almanac as u8);
    for &v in &tp.stats { b.f64(v); } for &v in &tp.eff { b.f64(v); }
    b.u16(tp.hold.len() as u16); for f in &tp.hold { b.u8(f.species_id).u32(f.weight_hundredths).u8(f.band).u64(f.value_cents); }
    b.u16(16); for i in 0..16 { b.u8(tp.stations_visited[i] as u8).u32(tp.stations_visited_tide[i]); }
    b.u32(cp.last_use.map(|t| t.saturating_add(core().use_.cooldown_ticks)).unwrap_or(0)).u8(0);
    b.u16(tp.seen.len() as u16); for &v in &tp.seen { b.u8(v as u8); } b.u16(tp.personal_best.len() as u16); for &v in &tp.personal_best { b.u32(v); } b.u16(tp.species_counts.len() as u16); for &v in &tp.species_counts { b.u32(v); }
    b.u8(6); for i in 0..6 { b.u32(tp.titan_landings[i]).u32(tp.titan_best_wh[i]).u8(3); for j in 0..3 { b.u8(tp.titan_stamps[i][j] as u8); } b.u8(tp.titan_sighted[i] as u8); }
    b.u16(tp.sea_zone_rewards_paid.len() as u16); for &v in &tp.sea_zone_rewards_paid { b.u8(v as u8); } b.u32(tp.tagged_period.unwrap_or(u32::MAX)).u8((tp.tagged_period == Some(period.max(0) as u32)) as u8);
    match &tp.cast {
        Some(c) => b.u8(1).f64(c.x).f64(c.y).u8(c.kind).u8(c.zone).u8(c.phase).u8(c.species_id).u8(c.titan_id).u32(c.cast_tick).u32(c.bite_tick).u32(c.deadline_tick).u32(c.window_ms).u16(c.wake_crowd).str(&c.wake_badge).u8(c.wake_promote_band),
        None => b.u8(0),
    };
    match &tp.fight {
        Some(f) => {
            b.u8(1).u8(f.is_titan).u8(f.species_id).u8(f.titan_id).u8(f.ready as u8).u32(f.period).u8(f.atoll_index).u16(f.wake_crowd).str(&f.wake_badge).f64(f.wake_bounty_mult).u8(f.wake_promote_band).u8(f.phases.len() as u8);
            for p in &f.phases { b.u8(p.style).f64(p.threshold); } b.u8(f.pause_on_phase_change as u8); }
        None => { b.u8(0); }
    };
    let tb = &tp.tidebook; let locked = period_tick >= lock_tick();
    b.u64(tb.balance_tenths).u16(d.gameplay.tidebook.allowance_tenths as u16)
        .u8(d.gameplay.tidebook.max_stake as u8).u8((!locked) as u8).u8(locked as u8);
    let cand = &tw.cached_candidates.1; b.u8(cand.len() as u8);
    for c in cand { b.u8(c.atoll as u8).u32(c.hits).f64(c.p).u8(c.percent as u8).u32(c.multiplier_cents as u32).f64(c.multiplier); }
    match &tb.slip { Some(s) => { b.u8(1); put_slip(&mut b, s); } None => { b.u8(0); } };
    match tb.unsettled.iter().next_back() { Some((_, s)) => { b.u8(1); put_slip(&mut b, s); } None => { b.u8(0); } };
    match tb.results.iter().next_back() { Some((_, r)) => { b.u8(1); put_result(&mut b, r); } None => { b.u8(0); } };
    let s = &tp.tide_session;
    b.u32(s.staked_chits).u32(s.wins).u32(s.losses).u64(s.net_tenths as u64).u32(s.streak).u32(s.best_streak).u32(s.settled);
    match &s.best_call { Some(bc) => { b.u8(1).u8(bc.atoll).str(&bc.atoll_name).f64(bc.multiplier); } None => { b.u8(0); } };
    b.u16(s.landing_book.len() as u16); for &v in &s.landing_book { b.u32(v); }
    let cr = &tp.crates; b.u16(cr.bought.len() as u16); for i in 0..cr.bought.len() { b.u16(cr.bought[i]).u32(cr.since_epic[i]).u32(cr.since_legendary[i]); }
    match &cr.pending_pick {
        Some(p) => { b.u8(1).u8(p.tier).u64(p.price_cents).u8(p.cards.len() as u8); for c in &p.cards { b.u8(c.index).u8(c.stat).u8(c.rarity).f64(c.boost); } }
        None => { b.u8(0); }
    };
    b.u32(tp.chat_ready_tick);
    match &tp.last_chat { Some(c) => { b.u8(1).u32(c.from_id).str(&c.voice).str(&c.text).u32(c.tick); } None => { b.u8(0); } };
    b
}
type Res<T> = Result<T, TitansDecodeErr>;
fn mal<T>() -> Res<T> { Err(TitansDecodeErr::Malformed) }
trait Rx {
    fn r8(&mut self) -> Res<u8>; fn r16(&mut self) -> Res<u16>; fn r32(&mut self) -> Res<u32>;
    fn r64(&mut self) -> Res<u64>; fn rf(&mut self) -> Res<f64>; fn rs(&mut self, max: usize) -> Res<String>;
}
impl Rx for Rd<'_> {
    fn r8(&mut self) -> Res<u8> { self.u8().ok_or(TitansDecodeErr::Malformed) } fn r16(&mut self) -> Res<u16> { self.u16().ok_or(TitansDecodeErr::Malformed) }
    fn r32(&mut self) -> Res<u32> { self.u32().ok_or(TitansDecodeErr::Malformed) } fn r64(&mut self) -> Res<u64> { self.u64().ok_or(TitansDecodeErr::Malformed) }
    fn rf(&mut self) -> Res<f64> { self.f64().filter(|v| v.is_finite()).ok_or(TitansDecodeErr::Malformed) }
    fn rs(&mut self, max: usize) -> Res<String> { let s = self.str().ok_or(TitansDecodeErr::Malformed)?; if s.len() > max || s.chars().any(char::is_control) { return mal(); } Ok(s.to_owned()) }
}
fn read_slip(r: &mut Rd) -> Res<()> { r.r8()?; r.rs(120)?; r.r16()?; r.r32()?; r.r32()?; r.r8()?; r.r32()?; r.rf()?; r.r32()?; r.r8()?; Ok(()) }
fn read_result(r: &mut Rd) -> Res<()> { r.r32()?; r.r8()?; r.r8()?; r.r8()?; r.rs(120)?; r.r8()?; r.rs(120)?; r.r16()?; r.r32()?; r.r32()?; r.r64()?; r.r8()?; r.r32()?; r.r32()?; Ok(()) }
pub(crate) fn decode_snapshot(raw: &[u8]) -> Res<Snapshot> {
    if raw.len() > MAX_SYNC_BYTES { return mal(); }
    let mut r = Rd::new(raw);
    if r.r8()? != SNAPSHOT_VERSION { return Err(TitansDecodeErr::UnknownVersion); }
    let (tick, period, period_tick, phase) = (r.r32()?, r.r32()?, r.r32()?, r.r8()?);
    let (hotspot_x, hotspot_y, hotspot_atoll) = (r.rf()?, r.rf()?, r.r8()?); r.rf()?; r.r8()?; let wake_crowd = r.r16()?;
    let fleet_size = r.r32()?; let call_sign = r.rs(16)?;
    if !call_sign.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b' ' | b'_' | b'-' | b'.')) { return mal(); }
    let (x, y) = (r.rf()?, r.rf()?); r.rf()?; r.rf()?;
    let (launch_level, zone) = (r.r8()?, r.r8()?); let docked = r.r8()? != 0;
    let (cash_cents, tide_marks) = (r.r64()?, r.r32()?); r.r32()?; r.r8()?; r.r16()?; r.r16()?; r.r8()?;
    for _ in 0..12 { r.rf()?; }
    let hold_count = r.r16()? as usize; if hold_count > 30 { return mal(); }
    for _ in 0..hold_count { r.r8()?; r.r32()?; r.r8()?; r.r64()?; }
    let stations_len = r.r16()? as usize; if stations_len > 16 { return mal(); }
    for _ in 0..stations_len { r.r8()?; r.r32()?; }
    let dredge_ready_tick = r.r32()?; if r.r8()? != 0 { r.r32()?; }
    let seen_len = r.r16()? as usize; if seen_len > 255 { return mal(); } for _ in 0..seen_len { r.r8()?; }
    let pb_len = r.r16()? as usize; if pb_len > 255 { return mal(); } for _ in 0..pb_len { r.r32()?; }
    let sc_len = r.r16()? as usize; if sc_len > 255 { return mal(); } for _ in 0..sc_len { r.r32()?; }
    let titan_count = r.r8()? as usize; if titan_count > 16 { return mal(); }
    for _ in 0..titan_count {
        r.r32()?; r.r32()?; let slots = r.r8()? as usize; if slots > 8 { return mal(); }
        for _ in 0..slots { r.r8()?; } r.r8()?;
    }
    let zones_len = r.r16()? as usize; if zones_len > 16 { return mal(); } for _ in 0..zones_len { r.r8()?; }
    r.r32()?; r.r8()?;
    if r.r8()? != 0 { r.rf()?; r.rf()?; r.r8()?; r.r8()?; r.r8()?; r.r8()?; r.r8()?; r.r32()?; r.r32()?; r.r32()?; r.r32()?; r.r16()?; r.rs(120)?; r.r8()?; }
    if r.r8()? != 0 {
        r.r8()?; r.r8()?; r.r8()?; r.r8()?; r.r32()?; r.r8()?; r.r16()?; r.rs(120)?; r.rf()?; r.r8()?;
        let n = r.r8()? as usize; if n > 8 { return mal(); } for _ in 0..n { r.r8()?; r.rf()?; } r.r8()?;
    }
    let balance_tenths = r.r64()?; r.r16()?; r.r8()?; r.r8()?; r.r8()?;
    let cn = r.r8()? as usize; if cn > 16 { return mal(); }
    for _ in 0..cn { r.r8()?; r.r32()?; r.rf()?; r.r8()?; r.r32()?; r.rf()?; }
    if r.r8()? != 0 { read_slip(&mut r)?; } if r.r8()? != 0 { read_slip(&mut r)?; } if r.r8()? != 0 { read_result(&mut r)?; }
    r.r32()?; r.r32()?; r.r32()?; r.r64()?; r.r32()?; r.r32()?; r.r32()?;
    if r.r8()? != 0 { r.r8()?; r.rs(120)?; r.rf()?; }
    let lb = r.r16()? as usize; if lb > 16 { return mal(); } for _ in 0..lb { r.r32()?; }
    let crates_len = r.r16()? as usize; if crates_len > 8 { return mal(); } for _ in 0..crates_len { r.r16()?; r.r32()?; r.r32()?; }
    if r.r8()? != 0 { r.r8()?; r.r64()?; if r.r8()? != 3 { return mal(); } for _ in 0..3 { r.r8()?; r.r8()?; r.r8()?; r.rf()?; } }
    r.r32()?; if r.r8()? != 0 { r.r32()?; r.rs(120)?; r.rs(120)?; r.r32()?; }
    if !r.done() { return mal(); }
    Ok(Snapshot { tick, period, period_tick, phase, hotspot_x, hotspot_y, hotspot_atoll, call_sign, x, y, launch_level, zone, docked, cash_cents, tide_marks, dredge_ready_tick, balance_tenths, fleet_size, wake_crowd })
}
impl World {
    pub(super) fn cached_wake_crowd(&mut self, hx: f64, hy: f64) -> u16 {
        let key = (self.tick, self.grid.gen, hx.to_bits(), hy.to_bits());
        if let Some(tw) = self.titans.as_ref() {
            if (tw.cached_wake_crowd.0, tw.cached_wake_crowd.1, tw.cached_wake_crowd.2, tw.cached_wake_crowd.3) == key { return tw.cached_wake_crowd.4; }
        }
        let crowd = wake_crowd(&self.grid, &self.alive, &self.xs, &self.ys, hx, hy);
        if let Some(tw) = self.titans.as_mut() { tw.cached_wake_crowd = (key.0, key.1, key.2, key.3, crowd); }
        crowd
    }
    pub(crate) fn on_titans_sync(&mut self, slot: usize, call_sign: &str) {
        if self.titans.as_ref().and_then(|tw| tw.players.get(&slot)).is_some_and(|tp| self.tick < tp.sync_ready_tick) { return self.emit_titans(slot, &TitansEvt::Reject { cmd_kind: 0, reason: TitansReject::Rate, message: String::new() }); }
        self.ensure_titans_clock_current(); self.ensure_titans_player(slot);
        let now = self.tick; let tick = now as i64; let period = period_of(tick);
        let (x, y) = (self.xs[slot] as f64, self.ys[slot] as f64);
        let (atoll, dist) = tide::archipelago::nearest_atoll(x, y); let docked = dist <= titans_data().gameplay.world.dock_radius;
        let (hx, hy) = { let Some(tw) = self.titans.as_ref() else { return; }; (tw.hotspot.x, tw.hotspot.y) };
        self.cached_wake_crowd(hx, hy);
        let sync_id = {
            let Some(tw) = self.titans.as_mut() else { return; };
            let id = tw.alloc_sync_id();
            let key = period.max(0) as u32;
            if tw.cached_candidates.0 != key { tw.cached_candidates = (key, candidates(hx, hy)); }
            let tp = tw.players.get_mut(&slot).unwrap();
            if !call_sign.is_empty() { tp.call_sign = call_sign.to_string(); }
            tp.tidebook.tick = tick; tp.tidebook.period = period; tp.tidebook.set_hotspot(period, hx, hy); tp.tidebook.hotspots.retain(|&p, _| p <= period && p + 9 >= period);
            tp.sync_ready_tick = now.saturating_add(TICK_HZ);
            if docked && !tp.stations_visited[atoll] { tp.stations_visited[atoll] = true; tp.stations_visited_tide[atoll] = period.max(0) as u32; }
            id
        };
        let payload = encode_snapshot(self, slot);
        let Ok(chunks) = split_sync_chunks(sync_id, &payload) else { return self.emit_titans(slot, &TitansEvt::Reject { cmd_kind: 0, reason: TitansReject::BadState, message: String::new() }); };
        for ev in chunks { self.emit_titans(slot, &ev); }
    }
}
