//! Frozen `C_TITANS`/`S_TITANS` wire codec (docs/TITANS_PROTOCOL.md).

use crate::proto::{Put, Rd};

pub const TITANS_PROTO_VERSION: u8 = 1;
pub const SYNC_CHUNK_MAX_DATA: usize = 1200;
pub const MAX_SYNC_CHUNKS: usize = 32;
pub const MAX_SYNC_BYTES: usize = 32_768;
pub const MAX_TOGGLES: usize = 7200;
pub const MAX_CHAT_BYTES: usize = 120;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TitansDecodeErr { UnknownVersion, UnknownKind, Malformed }

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum TitansReject {
    BadState = 0, OutOfRange, NotWater, ZoneLocked, CoolerFull, NotAtTown, Empty, NoMoney, AlreadyOwned,
    NeedBoat, SoldOut, PendingBox, Locked, BadInput, Rate, NoSlip, NotReady,
}
const REJECTS: [TitansReject; 17] = [
    TitansReject::BadState, TitansReject::OutOfRange, TitansReject::NotWater, TitansReject::ZoneLocked,
    TitansReject::CoolerFull, TitansReject::NotAtTown, TitansReject::Empty, TitansReject::NoMoney,
    TitansReject::AlreadyOwned, TitansReject::NeedBoat, TitansReject::SoldOut, TitansReject::PendingBox,
    TitansReject::Locked, TitansReject::BadInput, TitansReject::Rate, TitansReject::NoSlip, TitansReject::NotReady,
];

impl TitansReject {
    pub fn code(self) -> u8 { self as u8 }
    fn from_code(c: u8) -> Res<Self> {
        REJECTS.get(c as usize).copied().ok_or(TitansDecodeErr::Malformed)
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum TitansCmd {
    Sync { call_sign: String }, Cast { x: f64, y: f64 }, ReelIn, Hook, FightEnd { toggles: Vec<u16> },
    Tag { period: u32 }, Sell, BuyLaunch { level: u8 }, OpenCrate { tier: u8 }, PickCrate { index: u8 },
    Chat { text: String }, TideGlance, TideSign { atoll: u8, stake: u16 }, TideTear, TideSettle { period: u32 }, Standings,
}

#[derive(Debug, Clone, PartialEq)] pub struct Phase { pub style: u8, pub threshold: f64 }
#[derive(Debug, Clone, PartialEq)] pub struct Card { pub index: u8, pub stat: u8, pub rarity: u8, pub boost: f64 }
#[derive(Debug, Clone, PartialEq)] pub struct GlanceSplit { pub atoll: u8, pub count: u32, pub percent: u8 }
#[derive(Debug, Clone, PartialEq, Eq)] pub struct StandingEntry { pub call_sign: String, pub rank_index: u8, pub stamps: u16, pub points: u32, pub best_titan_wh: u32 }

#[derive(Debug, Clone, PartialEq)]
pub enum TitansEvt {
    SyncChunk { sync_id: u32, chunk_idx: u16, chunk_count: u16, data: Vec<u8> },
    CastOk { kind: u8, x: f64, y: f64, zone: u8, titan_id: u8, wake_crowd: u16, wake_badge: String, bite_tick: u32 },
    ReelIn { reason: u8, titan_id: u8 },
    Nibble,
    Bite { window_ms: u32, deadline_tick: u32, is_titan: u8, titan_id: u8 },
    Missed { is_titan: u8, titan_id: u8 },
    Spooked { is_titan: u8, reason: u8, titan_id: u8, lockout_until_tick: u32 },
    FightStart { seed: u32, h: f64, fill: f64, drain: f64, sc: f64, rs: f64, style: u8, max_ticks: u16, is_titan: u8, titan_id: u8, species_id: u8, phases: Vec<Phase>, pause_on_phase_change: u8 },
    TagReady { titan_id: u8, period: u32, ticks: u16, phases_reached: u8 },
    Caught { species_id: u8, weight_hundredths: u32, band: u8, value_cents: u64, bounty_cents: u64, dex_reward_cents: u64, flags: u8, hold_count: u16, hold_cap: u16, cash_cents: u64 },
    Escaped { kind: u8, reason: u8, titan_id: u8, period: u32, ticks: u16 },
    TagResult { period: u32, titan_id: u8, band: u8, rolled_band: u8, promote_band: u8, wake_badge: String, wake_crowd: u16, wake_bounty_mult: f64, base_bounty_cents: u64, bounty_cents: u64, stamp_tier_index: u8, stamp_bonus_cents: u64, landings: u32, personal_best_hundredths: u32, weight_hundredths: u32, new_stamp: u8, rank_index: u8, points: u32, full_almanac: u8, stamps_total: u16, stamps_max: u16, cash_cents: u64 },
    Sell { count: u16, total_cents: u64, cash_cents: u64 },
    Bought { kind: u8, level: u8, price_cents: u64, cash_cents: u64, hold_cap: u16, launch_level: u8 },
    CrateReveal { tier: u8, price_cents: u64, cards: Vec<Card>, cash_cents: u64 },
    CrateKept { tier: u8, index: u8, stat: u8, rarity: u8, boost: f64, eff: [f64; 6], stats: [f64; 6] },
    TideGlance { period: u32, total_slips: u16, split: Vec<GlanceSplit>, as_of_tick: u32 },
    TideSigned { period: u32, atoll: u8, stake: u16, stake_tenths: u32, percent: u8, multiplier_cents: u32, multiplier: f64, returns_tenths: u32, balance_tenths: u64 },
    TideTorn { period: u32, refund_tenths: u32, balance_tenths: u64 },
    TideLocked { period: u32, had_slip: u8, atoll: u8, stake: u16 },
    TideResult { period: u32, had_slip: u8, outcome: u8, pick_atoll: u8, new_atoll: u8, stake: u16, stake_tenths: u32, return_tenths: u32, balance_tenths: u64, courtesy: u8, courtesy_tenths: u32, credit_tenths: u32 },
    Chat { from_id: u32, voice: String, text: String, tick: u32 },
    Reject { cmd_kind: u8, reason: TitansReject, message: String },
    StationDiscovered { atoll: u8, period: u32, bonus_cents: u64, cash_cents: u64 },
    TitanTaggedPeer { from_id: u32, call_sign: String, titan_id: u8, band: u8, weight_hundredths: u32, atoll: u8, period: u32 },
    Standings { entries: Vec<StandingEntry>, your_rank: u16, total_wardens: u16 },
}

type Res<T> = Result<T, TitansDecodeErr>;
fn bad<T>() -> Res<T> { Err(TitansDecodeErr::Malformed) }

trait Rx {
    fn r8(&mut self) -> Res<u8>; fn r16(&mut self) -> Res<u16>; fn r32(&mut self) -> Res<u32>;
    fn r64(&mut self) -> Res<u64>; fn rf(&mut self) -> Res<f64>; fn rs(&mut self) -> Res<String>;
}
impl Rx for Rd<'_> {
    fn r8(&mut self) -> Res<u8> { self.u8().ok_or(TitansDecodeErr::Malformed) }
    fn r16(&mut self) -> Res<u16> { self.u16().ok_or(TitansDecodeErr::Malformed) }
    fn r32(&mut self) -> Res<u32> { self.u32().ok_or(TitansDecodeErr::Malformed) }
    fn r64(&mut self) -> Res<u64> { self.u64().ok_or(TitansDecodeErr::Malformed) }
    fn rf(&mut self) -> Res<f64> { self.f64().filter(|v| v.is_finite()).ok_or(TitansDecodeErr::Malformed) }
    fn rs(&mut self) -> Res<String> { self.str().map(str::to_owned).ok_or(TitansDecodeErr::Malformed) }
}

fn callsign(s: String) -> Res<String> {
    let ok = s.len() <= 16 && s.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b' ' | b'_' | b'-' | b'.'));
    if ok { Ok(s) } else { bad() }
}
fn text(s: String, min: usize) -> Res<String> {
    if s.len() < min || s.len() > MAX_CHAT_BYTES || s.chars().any(char::is_control) { return bad(); }
    Ok(s)
}
fn toggles(r: &mut Rd) -> Res<Vec<u16>> {
    let n = r.r16()? as usize;
    if n > MAX_TOGGLES { return bad(); }
    if r.b.len().saturating_sub(r.p) < n * 2 { return bad(); }
    let mut v = Vec::with_capacity(n);
    for _ in 0..n { v.push(r.r16()?); }
    Ok(v)
}

pub fn encode_client(cmd: &TitansCmd) -> Vec<u8> {
    let mut b = Vec::new();
    b.u8(TITANS_PROTO_VERSION);
    match cmd {
        TitansCmd::Sync { call_sign } => { b.u8(0).str(call_sign); }
        TitansCmd::Cast { x, y } => { b.u8(1).f64(*x).f64(*y); }
        TitansCmd::ReelIn => { b.u8(2); }
        TitansCmd::Hook => { b.u8(3); }
        TitansCmd::FightEnd { toggles } => {
            b.u8(4).u16(toggles.len() as u16);
            for t in toggles { b.u16(*t); }
        }
        TitansCmd::Tag { period } => { b.u8(5).u32(*period); }
        TitansCmd::Sell => { b.u8(6); }
        TitansCmd::BuyLaunch { level } => { b.u8(7).u8(*level); }
        TitansCmd::OpenCrate { tier } => { b.u8(8).u8(*tier); }
        TitansCmd::PickCrate { index } => { b.u8(9).u8(*index); }
        TitansCmd::Chat { text } => { b.u8(10).str(text); }
        TitansCmd::TideGlance => { b.u8(11); }
        TitansCmd::TideSign { atoll, stake } => { b.u8(12).u8(*atoll).u16(*stake); }
        TitansCmd::TideTear => { b.u8(13); }
        TitansCmd::TideSettle { period } => { b.u8(14).u32(*period); }
        TitansCmd::Standings => { b.u8(15); }
    }
    b
}

pub fn decode_client(raw: &[u8]) -> Result<TitansCmd, TitansDecodeErr> {
    let mut r = Rd::new(raw);
    if r.r8()? != TITANS_PROTO_VERSION { return Err(TitansDecodeErr::UnknownVersion); }
    let cmd = match r.r8()? {
        0 => TitansCmd::Sync { call_sign: callsign(r.rs()?)? },
        1 => TitansCmd::Cast { x: r.rf()?, y: r.rf()? },
        2 => TitansCmd::ReelIn,
        3 => TitansCmd::Hook,
        4 => TitansCmd::FightEnd { toggles: toggles(&mut r)? },
        5 => TitansCmd::Tag { period: r.r32()? },
        6 => TitansCmd::Sell,
        7 => TitansCmd::BuyLaunch { level: r.r8()? },
        8 => TitansCmd::OpenCrate { tier: r.r8()? },
        9 => TitansCmd::PickCrate { index: r.r8()? },
        10 => TitansCmd::Chat { text: text(r.rs()?, 1)? },
        11 => TitansCmd::TideGlance,
        12 => TitansCmd::TideSign { atoll: r.r8()?, stake: r.r16()? },
        13 => TitansCmd::TideTear,
        14 => TitansCmd::TideSettle { period: r.r32()? },
        15 => TitansCmd::Standings,
        _ => return Err(TitansDecodeErr::UnknownKind),
    };
    if !r.done() { return bad(); }
    Ok(cmd)
}

pub fn encode_server(evt: &TitansEvt) -> Vec<u8> {
    let mut b = Vec::new();
    b.u8(TITANS_PROTO_VERSION);
    match evt {
        TitansEvt::SyncChunk { sync_id, chunk_idx, chunk_count, data } => {
            assert!(data.len() <= SYNC_CHUNK_MAX_DATA, "sync chunk exceeds SYNC_CHUNK_MAX_DATA");
            b.u8(0).u32(*sync_id).u16(*chunk_idx).u16(*chunk_count).u16(data.len() as u16);
            b.extend_from_slice(data);
        }
        TitansEvt::CastOk { kind, x, y, zone, titan_id, wake_crowd, wake_badge, bite_tick } => {
            b.u8(1).u8(*kind).f64(*x).f64(*y).u8(*zone).u8(*titan_id).u16(*wake_crowd).str(wake_badge).u32(*bite_tick);
        }
        TitansEvt::ReelIn { reason, titan_id } => { b.u8(2).u8(*reason).u8(*titan_id); }
        TitansEvt::Nibble => { b.u8(3); }
        TitansEvt::Bite { window_ms, deadline_tick, is_titan, titan_id } => { b.u8(4).u32(*window_ms).u32(*deadline_tick).u8(*is_titan).u8(*titan_id); }
        TitansEvt::Missed { is_titan, titan_id } => { b.u8(5).u8(*is_titan).u8(*titan_id); }
        TitansEvt::Spooked { is_titan, reason, titan_id, lockout_until_tick } => { b.u8(6).u8(*is_titan).u8(*reason).u8(*titan_id).u32(*lockout_until_tick); }
        TitansEvt::FightStart { seed, h, fill, drain, sc, rs, style, max_ticks, is_titan, titan_id, species_id, phases, pause_on_phase_change } => {
            b.u8(7).u32(*seed).f64(*h).f64(*fill).f64(*drain).f64(*sc).f64(*rs).u8(*style).u16(*max_ticks);
            b.u8(*is_titan).u8(*titan_id).u8(*species_id).u8(phases.len() as u8);
            for p in phases { b.u8(p.style).f64(p.threshold); }
            b.u8(*pause_on_phase_change);
        }
        TitansEvt::TagReady { titan_id, period, ticks, phases_reached } => { b.u8(8).u8(*titan_id).u32(*period).u16(*ticks).u8(*phases_reached); }
        TitansEvt::Caught { species_id, weight_hundredths, band, value_cents, bounty_cents, dex_reward_cents, flags, hold_count, hold_cap, cash_cents } => {
            b.u8(9).u8(*species_id).u32(*weight_hundredths).u8(*band).u64(*value_cents).u64(*bounty_cents).u64(*dex_reward_cents).u8(*flags).u16(*hold_count).u16(*hold_cap).u64(*cash_cents);
        }
        TitansEvt::Escaped { kind, reason, titan_id, period, ticks } => { b.u8(10).u8(*kind).u8(*reason).u8(*titan_id).u32(*period).u16(*ticks); }
        TitansEvt::TagResult { period, titan_id, band, rolled_band, promote_band, wake_badge, wake_crowd, wake_bounty_mult, base_bounty_cents, bounty_cents, stamp_tier_index, stamp_bonus_cents, landings, personal_best_hundredths, weight_hundredths, new_stamp, rank_index, points, full_almanac, stamps_total, stamps_max, cash_cents } => {
            b.u8(11).u32(*period).u8(*titan_id).u8(*band).u8(*rolled_band).u8(*promote_band).str(wake_badge).u16(*wake_crowd).f64(*wake_bounty_mult);
            b.u64(*base_bounty_cents).u64(*bounty_cents).u8(*stamp_tier_index).u64(*stamp_bonus_cents).u32(*landings).u32(*personal_best_hundredths).u32(*weight_hundredths);
            b.u8(*new_stamp).u8(*rank_index).u32(*points).u8(*full_almanac).u16(*stamps_total).u16(*stamps_max).u64(*cash_cents);
        }
        TitansEvt::Sell { count, total_cents, cash_cents } => { b.u8(12).u16(*count).u64(*total_cents).u64(*cash_cents); }
        TitansEvt::Bought { kind, level, price_cents, cash_cents, hold_cap, launch_level } => { b.u8(13).u8(*kind).u8(*level).u64(*price_cents).u64(*cash_cents).u16(*hold_cap).u8(*launch_level); }
        TitansEvt::CrateReveal { tier, price_cents, cards, cash_cents } => {
            b.u8(14).u8(*tier).u64(*price_cents).u8(cards.len() as u8);
            for c in cards { b.u8(c.index).u8(c.stat).u8(c.rarity).f64(c.boost); }
            b.u64(*cash_cents);
        }
        TitansEvt::CrateKept { tier, index, stat, rarity, boost, eff, stats } => {
            b.u8(15).u8(*tier).u8(*index).u8(*stat).u8(*rarity).f64(*boost);
            for v in eff { b.f64(*v); }
            for v in stats { b.f64(*v); }
        }
        TitansEvt::TideGlance { period, total_slips, split, as_of_tick } => {
            b.u8(16).u32(*period).u16(*total_slips).u8(split.len() as u8);
            for s in split { b.u8(s.atoll).u32(s.count).u8(s.percent); }
            b.u32(*as_of_tick);
        }
        TitansEvt::TideSigned { period, atoll, stake, stake_tenths, percent, multiplier_cents, multiplier, returns_tenths, balance_tenths } => {
            b.u8(17).u32(*period).u8(*atoll).u16(*stake).u32(*stake_tenths).u8(*percent).u32(*multiplier_cents).f64(*multiplier).u32(*returns_tenths).u64(*balance_tenths);
        }
        TitansEvt::TideTorn { period, refund_tenths, balance_tenths } => { b.u8(18).u32(*period).u32(*refund_tenths).u64(*balance_tenths); }
        TitansEvt::TideLocked { period, had_slip, atoll, stake } => { b.u8(19).u32(*period).u8(*had_slip).u8(*atoll).u16(*stake); }
        TitansEvt::TideResult { period, had_slip, outcome, pick_atoll, new_atoll, stake, stake_tenths, return_tenths, balance_tenths, courtesy, courtesy_tenths, credit_tenths } => {
            b.u8(20).u32(*period).u8(*had_slip).u8(*outcome).u8(*pick_atoll).u8(*new_atoll).u16(*stake).u32(*stake_tenths).u32(*return_tenths).u64(*balance_tenths).u8(*courtesy).u32(*courtesy_tenths).u32(*credit_tenths);
        }
        TitansEvt::Chat { from_id, voice, text, tick } => { b.u8(21).u32(*from_id).str(voice).str(text).u32(*tick); }
        TitansEvt::Reject { cmd_kind, reason, message } => { b.u8(22).u8(*cmd_kind).u8(reason.code()).str(message); }
        TitansEvt::StationDiscovered { atoll, period, bonus_cents, cash_cents } => { b.u8(23).u8(*atoll).u32(*period).u64(*bonus_cents).u64(*cash_cents); }
        TitansEvt::TitanTaggedPeer { from_id, call_sign, titan_id, band, weight_hundredths, atoll, period } => {
            b.u8(24).u32(*from_id).str(call_sign).u8(*titan_id).u8(*band).u32(*weight_hundredths).u8(*atoll).u32(*period);
        }
        TitansEvt::Standings { entries, your_rank, total_wardens } => {
            b.u8(25).u8(entries.len() as u8);
            for e in entries { b.str(&e.call_sign).u8(e.rank_index).u16(e.stamps).u32(e.points).u32(e.best_titan_wh); }
            b.u16(*your_rank).u16(*total_wardens);
        }
    }
    b
}

pub fn decode_server(raw: &[u8]) -> Result<TitansEvt, TitansDecodeErr> {
    let mut r = Rd::new(raw);
    if r.r8()? != TITANS_PROTO_VERSION { return Err(TitansDecodeErr::UnknownVersion); }
    let evt = match r.r8()? {
        0 => {
            let (sync_id, chunk_idx, chunk_count, n) = (r.r32()?, r.r16()?, r.r16()?, r.r16()? as usize);
            if n > SYNC_CHUNK_MAX_DATA || chunk_count == 0 || chunk_count as usize > MAX_SYNC_CHUNKS || chunk_idx >= chunk_count { return bad(); }
            let mut data = Vec::with_capacity(n);
            for _ in 0..n { data.push(r.r8()?); }
            TitansEvt::SyncChunk { sync_id, chunk_idx, chunk_count, data }
        }
        1 => TitansEvt::CastOk { kind: r.r8()?, x: r.rf()?, y: r.rf()?, zone: r.r8()?, titan_id: r.r8()?, wake_crowd: r.r16()?, wake_badge: text(r.rs()?, 0)?, bite_tick: r.r32()? },
        2 => TitansEvt::ReelIn { reason: r.r8()?, titan_id: r.r8()? },
        3 => TitansEvt::Nibble,
        4 => TitansEvt::Bite { window_ms: r.r32()?, deadline_tick: r.r32()?, is_titan: r.r8()?, titan_id: r.r8()? },
        5 => TitansEvt::Missed { is_titan: r.r8()?, titan_id: r.r8()? },
        6 => TitansEvt::Spooked { is_titan: r.r8()?, reason: r.r8()?, titan_id: r.r8()?, lockout_until_tick: r.r32()? },
        7 => {
            let (seed, h, fill, drain, sc, rs) = (r.r32()?, r.rf()?, r.rf()?, r.rf()?, r.rf()?, r.rf()?);
            let (style, max_ticks, is_titan, titan_id, species_id, n) = (r.r8()?, r.r16()?, r.r8()?, r.r8()?, r.r8()?, r.r8()? as usize);
            if n > 8 { return bad(); }
            let mut phases = Vec::with_capacity(n);
            for _ in 0..n { phases.push(Phase { style: r.r8()?, threshold: r.rf()? }); }
            TitansEvt::FightStart { seed, h, fill, drain, sc, rs, style, max_ticks, is_titan, titan_id, species_id, phases, pause_on_phase_change: r.r8()? }
        }
        8 => TitansEvt::TagReady { titan_id: r.r8()?, period: r.r32()?, ticks: r.r16()?, phases_reached: r.r8()? },
        9 => TitansEvt::Caught { species_id: r.r8()?, weight_hundredths: r.r32()?, band: r.r8()?, value_cents: r.r64()?, bounty_cents: r.r64()?, dex_reward_cents: r.r64()?, flags: r.r8()?, hold_count: r.r16()?, hold_cap: r.r16()?, cash_cents: r.r64()? },
        10 => TitansEvt::Escaped { kind: r.r8()?, reason: r.r8()?, titan_id: r.r8()?, period: r.r32()?, ticks: r.r16()? },
        11 => TitansEvt::TagResult { period: r.r32()?, titan_id: r.r8()?, band: r.r8()?, rolled_band: r.r8()?, promote_band: r.r8()?, wake_badge: text(r.rs()?, 0)?, wake_crowd: r.r16()?, wake_bounty_mult: r.rf()?, base_bounty_cents: r.r64()?, bounty_cents: r.r64()?, stamp_tier_index: r.r8()?, stamp_bonus_cents: r.r64()?, landings: r.r32()?, personal_best_hundredths: r.r32()?, weight_hundredths: r.r32()?, new_stamp: r.r8()?, rank_index: r.r8()?, points: r.r32()?, full_almanac: r.r8()?, stamps_total: r.r16()?, stamps_max: r.r16()?, cash_cents: r.r64()? },
        12 => TitansEvt::Sell { count: r.r16()?, total_cents: r.r64()?, cash_cents: r.r64()? },
        13 => TitansEvt::Bought { kind: r.r8()?, level: r.r8()?, price_cents: r.r64()?, cash_cents: r.r64()?, hold_cap: r.r16()?, launch_level: r.r8()? },
        14 => {
            let (tier, price_cents, n) = (r.r8()?, r.r64()?, r.r8()?);
            if n != 3 { return bad(); }
            let mut cards = Vec::with_capacity(3);
            for _ in 0..3 { cards.push(Card { index: r.r8()?, stat: r.r8()?, rarity: r.r8()?, boost: r.rf()? }); }
            TitansEvt::CrateReveal { tier, price_cents, cards, cash_cents: r.r64()? }
        }
        15 => {
            let (tier, index, stat, rarity, boost) = (r.r8()?, r.r8()?, r.r8()?, r.r8()?, r.rf()?);
            let mut eff = [0.0; 6];
            let mut stats = [0.0; 6];
            for v in &mut eff { *v = r.rf()?; }
            for v in &mut stats { *v = r.rf()?; }
            TitansEvt::CrateKept { tier, index, stat, rarity, boost, eff, stats }
        }
        16 => {
            let (period, total_slips, n) = (r.r32()?, r.r16()?, r.r8()? as usize);
            if n > 16 { return bad(); }
            let mut split = Vec::with_capacity(n);
            for _ in 0..n { split.push(GlanceSplit { atoll: r.r8()?, count: r.r32()?, percent: r.r8()? }); }
            TitansEvt::TideGlance { period, total_slips, split, as_of_tick: r.r32()? }
        }
        17 => TitansEvt::TideSigned { period: r.r32()?, atoll: r.r8()?, stake: r.r16()?, stake_tenths: r.r32()?, percent: r.r8()?, multiplier_cents: r.r32()?, multiplier: r.rf()?, returns_tenths: r.r32()?, balance_tenths: r.r64()? },
        18 => TitansEvt::TideTorn { period: r.r32()?, refund_tenths: r.r32()?, balance_tenths: r.r64()? },
        19 => TitansEvt::TideLocked { period: r.r32()?, had_slip: r.r8()?, atoll: r.r8()?, stake: r.r16()? },
        20 => TitansEvt::TideResult { period: r.r32()?, had_slip: r.r8()?, outcome: r.r8()?, pick_atoll: r.r8()?, new_atoll: r.r8()?, stake: r.r16()?, stake_tenths: r.r32()?, return_tenths: r.r32()?, balance_tenths: r.r64()?, courtesy: r.r8()?, courtesy_tenths: r.r32()?, credit_tenths: r.r32()? },
        21 => TitansEvt::Chat { from_id: r.r32()?, voice: text(r.rs()?, 0)?, text: text(r.rs()?, 1)?, tick: r.r32()? },
        22 => TitansEvt::Reject { cmd_kind: r.r8()?, reason: TitansReject::from_code(r.r8()?)?, message: text(r.rs()?, 0)? },
        23 => { let atoll = r.r8()?; if atoll >= 16 { return bad(); } TitansEvt::StationDiscovered { atoll, period: r.r32()?, bonus_cents: r.r64()?, cash_cents: r.r64()? } }
        24 => {
            let (from_id, call_sign, titan_id, band, weight_hundredths, atoll, period) = (r.r32()?, callsign(r.rs()?)?, r.r8()?, r.r8()?, r.r32()?, r.r8()?, r.r32()?);
            if titan_id >= 6 || band >= 3 || (atoll >= 16 && atoll != 0xFF) { return bad(); }
            TitansEvt::TitanTaggedPeer { from_id, call_sign, titan_id, band, weight_hundredths, atoll, period }
        }
        25 => {
            let n = r.r8()? as usize;
            if n > 5 { return bad(); }
            let mut entries = Vec::with_capacity(n);
            for _ in 0..n {
                let call_sign = callsign(r.rs()?)?; let rank_index = r.r8()?;
                if rank_index >= 8 { return bad(); }
                entries.push(StandingEntry { call_sign, rank_index, stamps: r.r16()?, points: r.r32()?, best_titan_wh: r.r32()? });
            }
            let (your_rank, total_wardens) = (r.r16()?, r.r16()?);
            if entries.len() > total_wardens as usize || (total_wardens == 0 && your_rank != 0) || (total_wardens > 0 && (your_rank == 0 || your_rank > total_wardens)) { return bad(); }
            TitansEvt::Standings { entries, your_rank, total_wardens }
        }
        _ => return Err(TitansDecodeErr::UnknownKind),
    };
    if !r.done() { return bad(); }
    Ok(evt)
}

pub fn split_sync_chunks(sync_id: u32, payload: &[u8]) -> Result<Vec<TitansEvt>, TitansDecodeErr> {
    if payload.len() > MAX_SYNC_BYTES { return Err(TitansDecodeErr::Malformed); }
    let count = ((payload.len().max(1) + SYNC_CHUNK_MAX_DATA - 1) / SYNC_CHUNK_MAX_DATA) as usize;
    if count > MAX_SYNC_CHUNKS { return Err(TitansDecodeErr::Malformed); }
    let mut out = Vec::with_capacity(count);
    for i in 0..count {
        let lo = i * SYNC_CHUNK_MAX_DATA;
        let hi = (lo + SYNC_CHUNK_MAX_DATA).min(payload.len());
        let data = if lo < payload.len() { payload[lo..hi].to_vec() } else { Vec::new() };
        out.push(TitansEvt::SyncChunk { sync_id, chunk_idx: i as u16, chunk_count: count as u16, data });
    }
    Ok(out)
}

#[derive(Debug, Default)]
pub struct SyncReassembler { sync_id: Option<u32>, chunk_count: u16, chunks: Vec<Option<Vec<u8>>>, received: usize, bytes: usize }
impl SyncReassembler {
    pub fn new() -> Self { Self::default() }
    pub fn push(&mut self, sync_id: u32, chunk_idx: u16, chunk_count: u16, data: &[u8]) -> Result<Option<Vec<u8>>, TitansDecodeErr> {
        if chunk_count == 0 || chunk_count as usize > MAX_SYNC_CHUNKS || chunk_idx >= chunk_count || data.len() > SYNC_CHUNK_MAX_DATA { return bad(); }
        match self.sync_id {
            None => { self.sync_id = Some(sync_id); self.chunk_count = chunk_count; self.chunks = vec![None; chunk_count as usize]; }
            Some(id) if id == sync_id => if self.chunk_count != chunk_count { return bad(); },
            Some(_) => return bad(),
        }
        if self.chunks[chunk_idx as usize].is_some() { return bad(); }
        if self.bytes + data.len() > MAX_SYNC_BYTES { return bad(); }
        self.chunks[chunk_idx as usize] = Some(data.to_vec());
        self.received += 1;
        self.bytes += data.len();
        if self.received < self.chunk_count as usize { return Ok(None); }
        let chunks = std::mem::take(&mut self.chunks);
        *self = Self::default();
        let mut out = Vec::new();
        for slot in chunks { out.extend_from_slice(&slot.ok_or(TitansDecodeErr::Malformed)?); }
        Ok(Some(out))
    }
}
