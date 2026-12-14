//! The world. One game thread owns all state and runs a 20 Hz tick:
//!   1. drain network events and apply player actions
//!   2. move players, run fishing timers, frenzies, stock regrowth
//!   3. encode every player's 15-byte STATE record once
//!   4. rebuild the spatial grid (counting sort, no allocation)
//!   5. fan out in parallel (rayon): each viewer scans the 9x9 cells around it
//!   6. hand each viewer's bytes to its IO thread and wake the IO threads
//!
//! Hot per-player fields live in flat arrays (struct of arrays) so the
//! fan-out scan only touches the memory it needs.

use crate::net::{IoHandle, NetEv, NetStats, Peer};
use rayon::prelude::*;
use std::cell::RefCell;
use std::collections::HashMap;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tide::data::{game, NUM_STATS, STAT_BITE, STAT_LINE, STAT_LUCK, STAT_MARKET, STAT_REEL, STAT_ROD};
use tide::proto::*;
use tide::core::{core, step_terrain, HotspotPath};
use tide::map::TerrainMap;
use tide::rng::SplitMix64;
use tide::rules;
use tide::sim::{replay, FightParams, Outcome};
use tide::terrain::{self, WORLD};

pub const TICK_HZ: u32 = 20;
pub const TICK: Duration = Duration::from_millis(50);
const AOI: f32 = 150.0;
const AOI_KEEP: f32 = 155.0;

/// Research experiments (research/INDEX.md): runtime-tunable knobs, swept via env.
/// TIDE_SURVEY_EVERY: full AOI survey every N ticks per viewer (1 = stock behavior).
/// TIDE_KEEP_R: radius at which a seen player leaves view (150 or 155; stock 155).
/// TIDE_SPAWN: "uniform" = whole-map layer-0 spawns (stock "beach" = coastline strip).
fn survey_every() -> u32 {
    static V: std::sync::OnceLock<u32> = std::sync::OnceLock::new();
    *V.get_or_init(|| std::env::var("TIDE_SURVEY_EVERY").ok().and_then(|s| s.parse().ok()).unwrap_or(4).clamp(1, 8))
}
fn keep_r() -> f32 {
    static V: std::sync::OnceLock<f32> = std::sync::OnceLock::new();
    *V.get_or_init(|| std::env::var("TIDE_KEEP_R").ok().and_then(|s| s.parse().ok()).unwrap_or(AOI).clamp(AOI, AOI_KEEP))
}
fn spawn_uniform() -> bool {
    static V: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *V.get_or_init(|| std::env::var("TIDE_SPAWN").map(|s| s != "beach").unwrap_or(true))
}
/// Exp 0012: AVX2 distance prefilter in the fan-out scan (runtime-detected).
/// Measured neutral-to-negative locally (see experiments/0012 README):
/// opt-in only, TIDE_SIMD=1 enables; default/unset = scalar path.
/// Exp 0010: rebase the tick schedule when this many ticks behind (stock 20
/// = 1 s, matches the original hopelessly-behind reset). Lower = drop the
/// catch-up backlog instead of bursting stale ticks. Default 2 (measured
/// neutral locally; insurance against official-box tail spirals). Bot tick
/// latency is relative to a best-observed schedule, so a rebase offset is
/// absorbed rather than poisoning p95.
fn rebase_ticks() -> u32 {
    static V: std::sync::OnceLock<u32> = std::sync::OnceLock::new();
    *V.get_or_init(|| std::env::var("TIDE_REBASE_TICKS").ok().and_then(|s| s.parse().ok()).unwrap_or(2).clamp(1, 1000))
}
/// Exp 0010: when behind, shed cosmetic work (minimap density rebuild).
/// Default on; TIDE_SHED=0 disables.
fn shed_on() -> bool {
    static V: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *V.get_or_init(|| std::env::var("TIDE_SHED").map(|s| s != "0").unwrap_or(true))
}
/// Exp 0011: send bobber entries only on cast (state change) / enter, not on
/// every send. The client keeps the last offset per player, so this is
/// lossless for humans and bots alike. Default on; TIDE_BOBBER_GATE=0
/// restores the stock every-send rule.
fn bobber_gate() -> bool {
    static V: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *V.get_or_init(|| std::env::var("TIDE_BOBBER_GATE").map(|s| s != "0").unwrap_or(true))
}
/// Exp 0017: per-cell classification — cells fully inside the AOI/NEAR discs
/// skip per-candidate distance tests (conservative closed-cell bounds).
fn classify_on() -> bool {
    static V: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *V.get_or_init(|| std::env::var("TIDE_CLASSIFY").map(|s| s == "1").unwrap_or(false))
}
/// Exp 0015: persistent visible-set survey (see experiments/0015 README).
/// Locally neutral at pilot density, conformance-verified, and it removes the
/// per-tick O(V) stamp+retain rebuild that dominates peak fan-out at official
/// density. Default on; TIDE_ZEROSET=0 restores exp-0002 behavior.
fn zeroset_on() -> bool {
    static V: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *V.get_or_init(|| std::env::var("TIDE_ZEROSET").map(|s| s != "0").unwrap_or(true))
}
fn simd_on() -> bool {
    static V: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *V.get_or_init(|| {
        if !std::env::var("TIDE_SIMD").map(|s| s == "1").unwrap_or(false) {
            return false;
        }
        #[cfg(target_arch = "x86_64")]
        {
            std::arch::is_x86_feature_detected!("avx2")
        }
        #[cfg(not(target_arch = "x86_64"))]
        {
            false
        }
    })
}
const NEAR: f32 = 50.0;
const FAR_EVERY: u32 = 4;
const CELL: f32 = 25.0;
const GRID: usize = (WORLD / CELL) as usize; // 400
// Each row of cells is scanned only across the width of the AOI_KEEP circle
// at that row's nearest edge, so the scanned area hugs the circle.
const STOCK_CELL: f64 = 100.0;
const STOCK_GRID: usize = 100;
const DENSITY: usize = 32;
const NONE: u32 = u32::MAX;

#[derive(Clone)]
#[allow(dead_code)]
struct Cast {
    bx: f32,
    by: f32,
    zone: u8,
    species: u16,
    wh: u32,
    band: u8,
    difficulty: f64,
    frenzy: bool,
    stock_cell: usize,
    window_ms: u32,
    phase: u8, // ACT_WAITING / ACT_BITING / ACT_FIGHTING
    nibbles: [u32; 2],
    nib_count: u8,
    nib_sent: u8,
    bite_tick: u32,
    hook_until: u32,
    deadline: u32,
    seed: u32,
    params: Option<FightParams>,
    fight_start: u32,
}

struct Player {
    conn: u32,
    shared: Peer,
    cents: u64,
    /// core USE's own ledger: the sum of every USE reward (never spent; docs/CORE.md -> USE)
    use_total: u64,
    boat_level: u8,
    stats: [f64; NUM_STATS],
    eff: [f64; NUM_STATS],
    boxes_bought: [u32; 3],
    since_epic: [u32; 3],
    since_leg: [u32; 3],
    pending_box: Option<(u8, [(u8, u8, f64); 3])>,
    cooler: Vec<(u16, u32, u64)>,
    dex_mask: u32,
    best_wh: Vec<u32>,
    dir: (f32, f32),
    cast: Option<Cast>,
    chat_ready: u32,
    /// tick of the last accepted USE (core action)
    last_use: Option<u32>,
}

#[derive(Default)]
pub struct View {
    pub vis: Vec<(u32, u32)>, // (slot, id) visible last tick
    pub vis_new: Vec<(u32, u32)>,
    /// Exp 0015 zero-set: open-addressing set of packed (slot<<32|id) for
    /// `vis`, rebuilt on full-survey ticks; near ticks probe/insert it
    /// instead of stamping + rebuilding the whole visible list.
    pub set: Vec<u64>,
    pub out: Vec<u8>,
    pub unrel: Vec<u8>,  // UDP only: STATE + TICK_END, sent unreliably
    pub events: Vec<u8>, // self events produced during the sim phase
}

pub struct Grid {
    pub start: Vec<u32>, // GRID*GRID + 1
    pub items: Vec<u32>,
    pub keys: Vec<u64>,
    // positions stored alongside `items`, so a cell scan reads memory in order
    pub px: Vec<f32>,
    pub py: Vec<f32>,
    pub gid: Vec<u32>, // player id
    pub fl: Vec<u8>,   // FL_* flags for this tick
}

/// LEAVE ids per frame over UDP (one frame must fit a datagram).
const LEAVE_UDP_IDS: usize = 300;

const FL_CHANGED: u8 = 1; // state byte changed: send to every viewer this tick
const FL_CHAT: u8 = 2; // said something this tick
const FL_DUE: u8 = 4; // this player's 5 Hz far-ring turn

impl Grid {
    fn new() -> Self {
        Grid { start: vec![0; GRID * GRID + 1], items: Vec::new(), keys: Vec::new(), px: Vec::new(), py: Vec::new(), gid: Vec::new(), fl: Vec::new() }
    }
}

#[inline]
fn cell_xy(x: f32, y: f32) -> (usize, usize) {
    let cx = ((x / CELL) as usize).min(GRID - 1);
    let cy = ((y / CELL) as usize).min(GRID - 1);
    (cx, cy)
}

struct ZoneFrenzy {
    active: Option<(f32, f32, u32)>,
    next_start: u32,
}

pub struct World {
    pub tick: u32,
    rng: SplitMix64,
    // hot arrays, indexed by slot
    pub alive: Vec<bool>,
    pub ids: Vec<u32>,
    pub xs: Vec<f32>,
    pub ys: Vec<f32>,
    pub states: Vec<u8>,
    prev_states: Vec<u8>,
    pub bob: Vec<(i8, i8)>,
    next_event: Vec<u32>,
    pub move_seq: Vec<u32>,
    pub names: Vec<String>,
    boat_lv: Vec<u8>,
    /// core terrain layer (Tidepool: 0 on foot, 1 in a boat)
    pub layers: Vec<u8>,
    pub dirs: Vec<(f32, f32)>, // movement direction (hot copy of Player::dir)
    pub chat_idx: Vec<u32>,
    pub recs: Vec<[u8; STATE_RECORD]>,
    changed: Vec<bool>,
    // cold
    players: Vec<Option<Player>>,
    pub views: Vec<View>,
    pub free: Vec<usize>,
    pub next_id: u32,
    conn_slot: HashMap<u32, usize>,
    pending: HashMap<u32, (Peer, u32)>,
    // world
    /// core terrain: which layers may stand in each cell (data/tidepool_terrain.txt)
    pub map: TerrainMap,
    /// cells allowing layer 0 (for guaranteed-legal uniform spawns, exp 0006)
    pub spawn_cells: Vec<u32>,
    pub grid: Grid,
    stock: Vec<f32>,
    pub big: HotspotPath, // the core hotspot; Tidepool's Big Frenzy
    pub big_k: u64,
    zone_frenzy: [ZoneFrenzy; 2],
    server_best: Vec<u32>,
    pub chats: Vec<String>,
    pub bcast: Vec<u8>,
    world_dirty: bool,
    last_world: Vec<u8>,
    online: usize,
    /// clients speak UDP (STATE/TICK_END go out unreliably)
    pub udp: bool,
    /// Exp 0010: set by the tick loop when the previous tick finished late;
    /// simulate() skips cosmetic work (minimap rebuild) while set.
    shed_now: bool,
}

thread_local! {
    static TL: RefCell<Tl> = RefCell::new(Tl::default());
}

#[derive(Default)]
pub struct Tl {
    // per slot: (generation << 32) | player id, so one read tells whether
    // this exact player was visible last tick (a reused slot can't match)
    pub stamp: Vec<u64>,
    pub gen: u32,
    pub sends: Vec<u32>,
    pub enters: Vec<u32>,
    pub chat_from: Vec<u32>,
    pub bobs: Vec<(u32, (i8, i8))>,
}

/// Bobber entries per S_BOBBERS frame (keeps a frame inside one datagram).
const BOBBERS_MAX: usize = 200;

/// Read-only view of the world for the parallel fan-out.
pub struct FanCtx<'a> {
    pub tick: u32,
    pub alive: &'a [bool],
    pub ids: &'a [u32],
    pub xs: &'a [f32],
    pub ys: &'a [f32],
    pub states: &'a [u8],
    pub layers: &'a [u8],
    pub move_seq: &'a [u32],
    pub names: &'a [String],
    pub chat_idx: &'a [u32],
    pub chats: &'a [String],
    pub recs: &'a [[u8; STATE_RECORD]],
    pub bob: &'a [(i8, i8)],
    pub grid: &'a Grid,
    pub bcast: &'a Arc<Vec<u8>>,
    pub udp: bool,
}

impl World {
    pub fn new(frenzy_seed: u64, map: TerrainMap) -> Self {
        Self::with_rng_mix(frenzy_seed, map, now_nanos())
    }

    /// Deterministic constructor for benchmarks: same seed mixing as `new`
    /// but without wall-clock entropy, so identical arguments produce
    /// identical RNG streams (spawn draws, zone-frenzy schedules).
    pub fn new_seeded(frenzy_seed: u64, map: TerrainMap) -> Self {
        Self::with_rng_mix(frenzy_seed, map, 0)
    }

    fn with_rng_mix(frenzy_seed: u64, map: TerrainMap, mix: u64) -> Self {
        let big = HotspotPath::new(frenzy_seed, &map);
        let g = game();
        let mut rng = SplitMix64(frenzy_seed ^ 0xA5A5_5A5A_DEAD_BEEF ^ mix);
        let zf = |rng: &mut SplitMix64| ZoneFrenzy { active: None, next_start: 600 + rng.below(1200) };
        let zone_frenzy = [zf(&mut rng), zf(&mut rng)];
        World {
            tick: 0,
            rng,
            alive: Vec::new(),
            ids: Vec::new(),
            xs: Vec::new(),
            ys: Vec::new(),
            states: Vec::new(),
            prev_states: Vec::new(),
            bob: Vec::new(),
            next_event: Vec::new(),
            move_seq: Vec::new(),
            names: Vec::new(),
            boat_lv: Vec::new(),
            layers: Vec::new(),
            dirs: Vec::new(),
            chat_idx: Vec::new(),
            recs: Vec::new(),
            changed: Vec::new(),
            players: Vec::new(),
            views: Vec::new(),
            free: Vec::new(),
            next_id: 1,
            conn_slot: HashMap::new(),
            pending: HashMap::new(),
            spawn_cells: map.cells.iter().enumerate().filter(|(_, c)| *c & 1 == 1).map(|(i, _)| i as u32).collect(),
            map,
            grid: Grid::new(),
            stock: vec![1.0; STOCK_GRID * STOCK_GRID],
            big,
            big_k: 0,
            zone_frenzy,
            server_best: vec![0; g.species.len()],
            chats: Vec::new(),
            bcast: Vec::new(),
            world_dirty: true,
            last_world: Vec::new(),
            online: 0,
            udp: false,
            shed_now: false,
        }
    }

    // ------------------------------------------------------------ players

    pub fn add_player(&mut self, conn: u32, shared: Peer, name: &str) {
        let slot = self.free.pop().unwrap_or_else(|| {
            self.alive.push(false);
            self.ids.push(0);
            self.xs.push(0.0);
            self.ys.push(0.0);
            self.states.push(0);
            self.prev_states.push(0);
            self.bob.push((0, 0));
            self.next_event.push(NONE);
            self.move_seq.push(0);
            self.names.push(String::new());
            self.boat_lv.push(0);
            self.layers.push(0);
            self.dirs.push((0.0, 0.0));
            self.chat_idx.push(NONE);
            self.recs.push([0; STATE_RECORD]);
            self.changed.push(false);
            self.players.push(None);
            self.views.push(View::default());
            self.alive.len() - 1
        });
        let id = self.next_id;
        self.next_id += 1;
        let name = clean_name(name, id);
        // spawn somewhere random on the beach, on a cell that allows layer 0
        // (the core rule: everyone starts on foot)
        let (mut x, mut y) = (0.0, 0.0);
        if spawn_uniform() && !self.spawn_cells.is_empty() {
            // exp 0006: uniform over cells that allow layer 0 (guaranteed legal)
            let cell = self.spawn_cells[self.rng.below(self.spawn_cells.len() as u32) as usize];
            let (cx, cy) = ((cell % GRID as u32) as f64, (cell / GRID as u32) as f64);
            x = (cx + self.rng.f64()) * 25.0;
            y = (cy + self.rng.f64()) * 25.0;
            // f64->f32 rounding can push a coordinate into the next cell,
            // which may forbid layer 0; fall back to the cell centre.
            if !self.map.allowed_at(x as f32, y as f32, terrain::LAYER_FOOT) {
                x = (cx + 0.5) * 25.0;
                y = (cy + 0.5) * 25.0;
            }
        } else {
            for _ in 0..64 {
                y = 200.0 + self.rng.f64() * 9600.0;
                x = terrain::coast_x(y) - 10.0 - self.rng.f64() * 60.0;
                if self.map.allowed_at(x as f32, y as f32, terrain::LAYER_FOOT) {
                    break;
                }
                if self.map.allowed_at(x as f32 - 25.0, y as f32, terrain::LAYER_FOOT) {
                    x -= 25.0; // a cell inland
                    break;
                }
            }
        }
        self.alive[slot] = true;
        self.ids[slot] = id;
        self.xs[slot] = x as f32;
        self.ys[slot] = y as f32;
        self.states[slot] = pack_state(terrain::VESSEL_FOOT, ACT_IDLE);
        self.prev_states[slot] = self.states[slot];
        self.bob[slot] = (0, 0);
        self.next_event[slot] = NONE;
        self.move_seq[slot] = 0;
        self.names[slot] = name;
        self.boat_lv[slot] = 0;
        self.layers[slot] = terrain::LAYER_FOOT;
        self.dirs[slot] = (0.0, 0.0);
        self.chat_idx[slot] = NONE;
        let v = &mut self.views[slot];
        v.vis.clear();
        v.set.clear();
        v.out.clear();
        v.events.clear();
        self.players[slot] = Some(Player {
            conn,
            shared,
            cents: 0,
            use_total: 0,
            boat_level: 0,
            stats: [0.0; NUM_STATS],
            eff: [0.0; NUM_STATS],
            boxes_bought: [0; 3],
            since_epic: [0; 3],
            since_leg: [0; 3],
            pending_box: None,
            cooler: Vec::new(),
            dex_mask: 0,
            best_wh: vec![0; game().species.len()],
            dir: (0.0, 0.0),
            cast: None,
            chat_ready: 0,
            last_use: None,
        });
        self.conn_slot.insert(conn, slot);
        self.online += 1;
        let ev = &mut self.views[slot].events;
        let a = begin(ev, S_WELCOME);
        ev.u32(id).u32(self.tick).f32(x as f32).f32(y as f32).str(&self.names[slot]);
        end(ev, a);
        let (hx, hy) = (self.big.x as f32, self.big.y as f32);
        let ev = &mut self.views[slot].events;
        let a = begin(ev, S_HOTSPOT);
        ev.u32(self.tick).f32(hx).f32(hy).f32(core().hotspot.radius as f32);
        end(ev, a);
        self.send_wallet(slot, W_UPDATE, |_| {});
        // a new player needs the minimap right away: just them, not everyone
        let lw = std::mem::take(&mut self.last_world);
        self.views[slot].events.extend_from_slice(&lw);
        self.last_world = lw;
    }

    pub fn remove_player(&mut self, slot: usize) {
        if let Some(p) = self.players[slot].take() {
            self.conn_slot.remove(&p.conn);
        }
        self.alive[slot] = false;
        self.ids[slot] = 0;
        self.next_event[slot] = NONE;
        self.chat_idx[slot] = NONE;
        let v = &mut self.views[slot];
        v.vis.clear();
        v.set.clear();
        v.out.clear();
        v.events.clear();
        self.free.push(slot);
        self.online -= 1;
    }

    fn reject(&mut self, slot: usize, op: u8, reason: u8) {
        let ev = &mut self.views[slot].events;
        let a = begin(ev, S_REJECT);
        ev.u8(op).u8(reason);
        end(ev, a);
    }

    fn fish_event(&mut self, slot: usize, f: impl FnOnce(&mut Vec<u8>)) {
        let ev = &mut self.views[slot].events;
        let a = begin(ev, S_FISH);
        f(ev);
        end(ev, a);
    }

    fn send_wallet(&mut self, slot: usize, kind: u8, extra: impl FnOnce(&mut Vec<u8>)) {
        let p = self.players[slot].as_ref().unwrap();
        let g = game();
        let vessel = state_vessel(self.states[slot]);
        let ev = &mut self.views[slot].events;
        let a = begin(ev, S_WALLET);
        ev.u64(p.cents)
            .u8(p.cooler.len() as u8)
            .u8(g.boats[p.boat_level as usize].cooler)
            .u8(p.boat_level)
            .u8(vessel);
        for i in 0..3 {
            ev.u16(p.boxes_bought[i] as u16);
        }
        for i in 0..3 {
            ev.u8(p.since_epic[i].min(255) as u8);
        }
        for i in 0..3 {
            ev.u8(p.since_leg[i].min(255) as u8);
        }
        for i in 0..NUM_STATS {
            ev.f64(p.stats[i]);
        }
        ev.u32(p.dex_mask);
        match &p.pending_box {
            Some((tier, cards)) => {
                ev.u8(1).u8(*tier);
                for (s, r, b) in cards {
                    ev.u8(*s).u8(*r).f64(*b);
                }
            }
            None => {
                ev.u8(0);
            }
        }
        ev.u8(kind);
        extra(ev);
        end(ev, a);
    }

    fn feed(&mut self, typ: u8, slot: usize, species: u16, wh: u32, band: u8, extra: u8) {
        let b = &mut self.bcast;
        let a = begin(b, S_FEED);
        let (id, name) = if slot == usize::MAX { (0, "") } else { (self.ids[slot], self.names[slot].as_str()) };
        b.u8(typ).u32(id).str(name).u16(species).u32(wh).u8(band).u8(extra);
        end(b, a);
    }

    fn set_activity(&mut self, slot: usize, act: u8) {
        let v = state_vessel(self.states[slot]);
        self.states[slot] = pack_state(v, act);
    }

    /// The fish got away. Species and weight band are always revealed (the
    /// client may hide them); the bot uses them to check the odds.
    fn escape(&mut self, slot: usize, reason: u8) {
        // Only reveal once the bite has happened: revealing a pre-bite roll
        // would let a client re-roll for free by casting and moving away.
        let (sp, band) = match self.players[slot].as_ref().and_then(|p| p.cast.as_ref()) {
            Some(c) if c.phase >= ACT_BITING => (c.species, c.band),
            Some(_) => (0xFFFF, 0xFF),
            None => return,
        };
        self.clear_cast(slot);
        self.fish_event(slot, |e| {
            e.u8(F_ESCAPED).u8(reason).u16(sp).u8(band);
        });
    }

    fn clear_cast(&mut self, slot: usize) {
        if let Some(p) = self.players[slot].as_mut() {
            p.cast = None;
        }
        self.next_event[slot] = NONE;
        self.bob[slot] = (0, 0);
        self.set_activity(slot, ACT_IDLE);
    }

    // ------------------------------------------------------------ input

    pub fn drain(&mut self, ios: &[Arc<IoHandle>], scratch: &mut Vec<NetEv>) {
        for io in ios {
            std::mem::swap(&mut *io.inbox.lock().unwrap(), scratch);
            for ev in scratch.drain(..) {
                match ev {
                    NetEv::Open { conn, shared } => {
                        self.pending.insert(conn, (shared, self.tick));
                    }
                    NetEv::Close { conn } => {
                        self.pending.remove(&conn);
                        if let Some(&slot) = self.conn_slot.get(&conn) {
                            self.remove_player(slot);
                        }
                    }
                    NetEv::Msg { conn, msg } => {
                        if let Some(&slot) = self.conn_slot.get(&conn) {
                            self.handle(slot, msg);
                        } else if let CMsg::Hello { name } = msg {
                            if let Some((shared, _)) = self.pending.remove(&conn) {
                                self.add_player(conn, shared, &name);
                            }
                        } else if let Some((shared, _)) = self.pending.remove(&conn) {
                            // anything before HELLO is a protocol error
                            shared.kill();
                        }
                    }
                }
            }
        }
    }

    /// Connections that never say HELLO get dropped after 5 s.
    fn sweep_pending(&mut self) {
        if self.tick % TICK_HZ != 0 {
            return;
        }
        let tick = self.tick;
        self.pending.retain(|_, (shared, since)| {
            let keep = tick - *since < 5 * TICK_HZ;
            if !keep {
                shared.kill();
            }
            keep
        });
    }

    fn handle(&mut self, slot: usize, msg: CMsg) {
        match msg {
            CMsg::Hello { .. } => self.reject(slot, C_HELLO, R_BAD_STATE),
            CMsg::Move { seq, dx, dy } => self.on_move(slot, seq, dx, dy),
            CMsg::Use { seq } => self.on_use(slot, seq),
            CMsg::Layer { layer, .. } => self.on_layer(slot, layer),
            CMsg::Cast { x, y } => self.on_cast(slot, x, y),
            CMsg::Hook => self.on_hook(slot),
            CMsg::FightEnd { toggles } => self.on_fight_end(slot, &toggles),
            CMsg::Sell => self.on_sell(slot),
            CMsg::BuyBoat { level } => self.on_buy_boat(slot, level),
            CMsg::OpenBox { tier } => self.on_open_box(slot, tier),
            CMsg::Pick { index } => self.on_pick(slot, index),
            CMsg::Chat { text } => self.on_chat(slot, text),
            CMsg::Ext => {}
        }
    }

    /// Core USE: roll an outcome from the published table, credit the reward.
    /// In Tidepool it's checking a crab trap: the reward goes into your cash,
    /// and RESULT reports USE's own running total, which spending never touches.
    pub fn on_use(&mut self, slot: usize, seq: u32) {
        let c = core();
        let tick = self.tick;
        let p = self.players[slot].as_mut().unwrap();
        if p.last_use.is_some_and(|t| tick.wrapping_sub(t) < c.use_.cooldown_ticks) {
            return self.reject(slot, C_USE, R_TOO_SOON);
        }
        p.last_use = Some(tick);
        let i = c.roll(self.rng.f64());
        p.cents += c.use_.outcomes[i].reward;
        p.use_total += c.use_.outcomes[i].reward;
        let total = p.use_total;
        let ev = &mut self.views[slot].events;
        let a = begin(ev, S_RESULT);
        ev.u32(seq).u16(i as u16).u64(total);
        end(ev, a);
        self.send_wallet(slot, W_UPDATE, |_| {});
    }

    /// Core LAYER: switch to a layer the current cell allows (else REJECT 16)
    /// and that this player has unlocked (else REJECT 17). Applied as it is
    /// drained, so before this tick's movement. In Tidepool the layers are
    /// boats: everyone has the free skiff (shore water); buying the bay boat
    /// unlocks layer 2 (out to offshore water), the offshore boat layer 3 (all
    /// water). Boats launch from docks, the only cells that allow foot and boat
    /// both. Coming ashore at a dock sells your catch.
    pub fn on_layer(&mut self, slot: usize, layer: u8) {
        if !self.map.allowed_at(self.xs[slot], self.ys[slot], layer) {
            return self.reject(slot, C_LAYER, R_LAYER);
        }
        if !self.map.is_free(layer) && layer > terrain::boat_layer(self.boat_lv[slot]) {
            return self.reject(slot, C_LAYER, R_LAYER_LOCKED);
        }
        let old = self.layers[slot];
        if layer == old {
            return;
        }
        self.layers[slot] = layer;
        if self.players[slot].as_ref().unwrap().cast.is_some() {
            self.escape(slot, ESC_MOVED);
        }
        self.update_vessel(slot);
        if old != terrain::LAYER_FOOT && layer == terrain::LAYER_FOOT {
            if let Some((n, total)) = self.sell_all(slot) {
                return self.send_wallet(slot, W_SOLD, |e| {
                    e.u16(n).u64(total);
                });
            }
        }
        self.send_wallet(slot, W_UPDATE, |_| {});
    }

    /// Tidepool's vessel bits (drawing): the boat of the layer you're on.
    fn update_vessel(&mut self, slot: usize) {
        let vessel = terrain::vessel_of_layer(self.layers[slot]);
        let act = state_act(self.states[slot]);
        self.states[slot] = pack_state(vessel, act);
    }

    /// Deepest fishing zone you may cast into: your boat's level while
    /// you're in it (the skiff is level 0: shore water), shore water on foot.
    fn fishing_level(&self, slot: usize) -> u8 {
        if self.layers[slot] != terrain::LAYER_FOOT {
            self.layers[slot] - terrain::LAYER_SKIFF
        } else {
            0
        }
    }

    fn on_move(&mut self, slot: usize, seq: u32, dx: f32, dy: f32) {
        let dir = tide::core::unit_dir(dx, dy);
        self.move_seq[slot] = seq;
        self.dirs[slot] = dir;
        let p = self.players[slot].as_mut().unwrap();
        p.dir = dir;
        if dir != (0.0, 0.0) && p.cast.is_some() {
            self.escape(slot, ESC_MOVED);
        }
    }

    fn on_cast(&mut self, slot: usize, x: f32, y: f32) {
        let g = game();
        let tick = self.tick;
        let (px, py) = (self.xs[slot], self.ys[slot]);
        let level = self.fishing_level(slot);
        let p = self.players[slot].as_ref().unwrap();
        let err = if p.cast.is_some() || p.dir != (0.0, 0.0) {
            Some(R_BAD_STATE)
        } else if p.cooler.len() >= g.boats[p.boat_level as usize].cooler as usize {
            Some(R_COOLER_FULL)
        } else if ((x - px).powi(2) + (y - py).powi(2)).sqrt() > g.world.cast_range as f32 {
            Some(R_OUT_OF_RANGE)
        } else if !terrain::in_bounds(x as f64, y as f64) || !terrain::is_open_water(x as f64, y as f64) {
            Some(R_NOT_WATER)
        } else if terrain::zone_at(x as f64, y as f64) > level {
            Some(R_ZONE_LOCKED)
        } else {
            None
        };
        if let Some(r) = err {
            return self.reject(slot, C_CAST, r);
        }
        let zone = terrain::zone_at(x as f64, y as f64);
        let frenzy = self.in_frenzy(zone, x, y);
        let luck = p.eff[STAT_LUCK];
        let bite_eff = p.eff[STAT_BITE];

        // species: Efraimidis-Spirakis weighted pick
        let mut best = (f64::INFINITY, 0u16);
        for s in g.species_in_zone(zone) {
            let w = rules::species_weight(s, luck, frenzy);
            let k = -(1.0 - self.rng.f64()).ln() / w;
            if k < best.0 {
                best = (k, s.id);
            }
        }
        let sp = &g.species[best.1 as usize];
        let (u, a, b) = (self.rng.f64(), self.rng.f64(), self.rng.f64());
        let (wh, band) = rules::roll_weight(sp, luck, u, a, b);
        let difficulty = rules::fight_difficulty(sp, wh as f64 / 100.0);
        let cell = stock_cell(x, y);
        let structure = rules::on_structure(x as f64, y as f64);
        let delay = rules::bite_delay_s(self.rng.f64(), bite_eff, self.stock[cell] as f64, frenzy, structure);
        let bite_tick = tick + (delay * TICK_HZ as f64).ceil() as u32;
        let n_nib = self.rng.below(3) as u8;
        let mut nib = [NONE; 2];
        for i in 0..n_nib as usize {
            let t = delay * (0.3 + 0.55 * self.rng.f64());
            nib[i] = tick + (t * TICK_HZ as f64).ceil().max(1.0) as u32;
        }
        if nib[1] < nib[0] {
            nib.swap(0, 1);
        }
        let window_ms = rules::hook_window_ms(sp);
        let cast = Cast {
            bx: x,
            by: y,
            zone,
            species: sp.id,
            wh,
            band,
            difficulty,
            frenzy,
            stock_cell: cell,
            window_ms,
            phase: ACT_WAITING,
            nibbles: nib,
            nib_count: n_nib,
            nib_sent: 0,
            bite_tick,
            hook_until: 0,
            deadline: 0,
            seed: 0,
            params: None,
            fight_start: 0,
        };
        self.next_event[slot] = if n_nib > 0 { nib[0].min(bite_tick) } else { bite_tick };
        self.players[slot].as_mut().unwrap().cast = Some(cast);
        self.bob[slot] = (
            (x - px).round().clamp(-127.0, 127.0) as i8,
            (y - py).round().clamp(-127.0, 127.0) as i8,
        );
        self.set_activity(slot, ACT_WAITING);
        self.fish_event(slot, |e| {
            e.u8(F_CAST_OK).f32(x).f32(y).u8(zone).u8(frenzy as u8);
        });
    }

    fn in_frenzy(&self, zone: u8, x: f32, y: f32) -> bool {
        let g = game();
        if zone == 0 {
            let r = g.world.big_frenzy_radius as f32;
            let (fx, fy) = (self.big.x as f32, self.big.y as f32);
            return (x - fx).powi(2) + (y - fy).powi(2) <= r * r;
        }
        if let Some((fx, fy, _)) = self.zone_frenzy[zone as usize - 1].active {
            let r = g.world.zone_frenzy_radius as f32;
            return (x - fx).powi(2) + (y - fy).powi(2) <= r * r;
        }
        false
    }

    fn on_hook(&mut self, slot: usize) {
        let tick = self.tick;
        let Some(c) = self.players[slot].as_ref().unwrap().cast.clone() else {
            return self.reject(slot, C_HOOK, R_BAD_STATE);
        };
        match c.phase {
            ACT_WAITING => {
                self.clear_cast(slot);
                self.fish_event(slot, |e| {
                    e.u8(F_SPOOKED);
                });
            }
            ACT_BITING if tick <= c.hook_until => {
                let g = game();
                let sp = &g.species[c.species as usize];
                let p = self.players[slot].as_mut().unwrap();
                let params = rules::fight_params(sp, c.difficulty, p.eff[STAT_ROD], p.eff[STAT_REEL], p.eff[STAT_LINE]);
                let seed = (self.rng.next_u64() >> 32) as u32;
                let cast = p.cast.as_mut().unwrap();
                cast.phase = ACT_FIGHTING;
                cast.seed = seed;
                cast.params = Some(params);
                cast.fight_start = tick;
                self.next_event[slot] = tick + rules::FIGHT_TIMEOUT_S * TICK_HZ;
                self.set_activity(slot, ACT_FIGHTING);
                self.fish_event(slot, |e| {
                    e.u8(F_FIGHT)
                        .u32(seed)
                        .u8(params.style)
                        .f64(params.h)
                        .f64(params.fill)
                        .f64(params.drain)
                        .f64(params.sc)
                        .f64(params.rs)
                        .u16(params.max_ticks);
                });
            }
            ACT_BITING => {
                self.clear_cast(slot);
                self.fish_event(slot, |e| {
                    e.u8(F_MISSED);
                });
            }
            _ => self.reject(slot, C_HOOK, R_BAD_STATE),
        }
    }

    fn on_fight_end(&mut self, slot: usize, toggles: &[u16]) {
        let g = game();
        let tick = self.tick;
        let Some(c) = self.players[slot].as_ref().unwrap().cast.clone() else {
            return self.reject(slot, C_FIGHT_END, R_BAD_STATE);
        };
        if c.phase != ACT_FIGHTING {
            return self.reject(slot, C_FIGHT_END, R_BAD_STATE);
        }
        let params = c.params.unwrap();
        if toggles.windows(2).any(|w| w[1] <= w[0]) || toggles.last().is_some_and(|&t| t >= params.max_ticks) {
            return self.reject(slot, C_FIGHT_END, R_BAD_INPUT);
        }
        let (outcome, ticks) = replay(c.seed, params, toggles);
        let elapsed = (tick - c.fight_start) as f64 / TICK_HZ as f64;
        if let Err(reason) = rules::fight_time_ok(ticks, elapsed) {
            return self.escape(slot, reason);
        }
        if outcome == Outcome::Escaped {
            return self.escape(slot, ESC_LOST);
        }
        self.clear_cast(slot);
        let _ = g;
        let flagged = rules::looks_inhuman(toggles.len(), ticks);
        self.record_catch(slot, &c, flagged);
    }

    fn record_catch(&mut self, slot: usize, c: &Cast, flagged: bool) {
        let g = game();
        let sp = &g.species[c.species as usize];
        let p = self.players[slot].as_mut().unwrap();
        let value = rules::fish_value_cents(sp, c.wh, p.eff[STAT_MARKET]);
        let bounty = rules::bounty_cents(sp, c.wh);
        let bit = 1u32 << sp.id;
        let first = p.dex_mask & bit == 0;
        p.dex_mask |= bit;
        let pb = c.wh > p.best_wh[sp.id as usize];
        if pb {
            p.best_wh[sp.id as usize] = c.wh;
        }
        if sp.price.is_some() {
            p.cooler.push((sp.id, c.wh, value));
        } else {
            p.cents += bounty;
        }
        let mut dex_reward = 0u64;
        if first && g.species_in_zone(sp.zone).all(|s| p.dex_mask & (1 << s.id) != 0) {
            dex_reward = g.zones[sp.zone as usize].dex_reward * 100;
            p.cents += dex_reward;
        }
        let st = &mut self.stock[c.stock_cell];
        *st = (*st - rules::STOCK_PER_CATCH as f32).max(rules::STOCK_MIN as f32);

        let mut flags = 0u8;
        if first {
            flags |= CF_FIRST;
        }
        if c.frenzy {
            flags |= CF_FRENZY;
        }
        if sp.price.is_none() {
            flags |= CF_RELEASE;
        }
        if flagged {
            flags |= CF_FLAGGED;
        }
        if pb {
            flags |= CF_PERSONAL_BEST;
        }
        let (species, wh, band) = (sp.id, c.wh, c.band);
        self.fish_event(slot, |e| {
            e.u8(F_CAUGHT).u16(species).u32(wh).u8(band).u64(value).u64(bounty).u64(dex_reward).u8(flags);
        });
        self.send_wallet(slot, W_UPDATE, |_| {});
        if !flagged {
            if band != rules::BAND_NORMAL || sp.rarity >= 2 {
                self.feed(FEED_CATCH, slot, species, wh, band, 0);
            }
            if wh > self.server_best[species as usize] {
                let had = self.server_best[species as usize] > 0;
                self.server_best[species as usize] = wh;
                if had && band != rules::BAND_NORMAL {
                    self.feed(FEED_SERVER_BEST, slot, species, wh, band, 0);
                }
            }
            if dex_reward > 0 {
                self.feed(FEED_DEX, slot, 0, 0, 0, sp.zone);
            }
        }
    }

    /// Town actions need you on foot next to a fish house (not shouting from your boat).
    fn at_town(&self, slot: usize) -> bool {
        state_vessel(self.states[slot]) == terrain::VESSEL_FOOT
            && terrain::near_building(self.xs[slot] as f64, self.ys[slot] as f64, game().world.interact_radius).is_some()
    }

    fn sell_all(&mut self, slot: usize) -> Option<(u16, u64)> {
        let p = self.players[slot].as_mut().unwrap();
        if p.cooler.is_empty() {
            return None;
        }
        let total: u64 = p.cooler.iter().map(|f| f.2).sum();
        let n = p.cooler.len() as u16;
        p.cooler.clear();
        p.cents += total;
        Some((n, total))
    }

    fn on_sell(&mut self, slot: usize) {
        if !self.at_town(slot) {
            return self.reject(slot, C_SELL, R_NOT_AT_TOWN);
        }
        match self.sell_all(slot) {
            None => self.reject(slot, C_SELL, R_EMPTY),
            Some((n, total)) => self.send_wallet(slot, W_SOLD, |e| {
                e.u16(n).u64(total);
            }),
        }
    }

    fn on_buy_boat(&mut self, slot: usize, level: u8) {
        let g = game();
        let at_town = self.at_town(slot);
        let p = self.players[slot].as_ref().unwrap();
        let err = if level as usize >= g.boats.len() || level == 0 {
            Some(R_BAD_INPUT)
        } else if !at_town {
            Some(R_NOT_AT_TOWN)
        } else if level <= p.boat_level {
            Some(R_ALREADY_OWNED)
        } else if level != p.boat_level + 1 {
            Some(R_NEED_BOAT)
        } else if p.cents < g.boats[level as usize].price * 100 {
            Some(R_NO_MONEY)
        } else {
            None
        };
        if let Some(r) = err {
            return self.reject(slot, C_BUY_BOAT, r);
        }
        let p = self.players[slot].as_mut().unwrap();
        p.cents -= g.boats[level as usize].price * 100;
        p.boat_level = level;
        self.boat_lv[slot] = level;
        self.update_vessel(slot);
        self.send_wallet(slot, W_BOAT, |e| {
            e.u8(level);
        });
        self.feed(FEED_BOAT, slot, 0, 0, 0, level);
    }

    fn on_open_box(&mut self, slot: usize, tier: u8) {
        let g = game();
        if tier as usize >= g.boxes.len() {
            return self.reject(slot, C_OPEN_BOX, R_BAD_INPUT);
        }
        let b = &g.boxes[tier as usize];
        let at_town = self.at_town(slot);
        let p = self.players[slot].as_ref().unwrap();
        let t = tier as usize;
        let price = rules::box_price_cents(b, p.boxes_bought[t]);
        let err = if !at_town {
            Some(R_NOT_AT_TOWN)
        } else if p.pending_box.is_some() {
            Some(R_PENDING_BOX)
        } else if p.boat_level < b.boat_level {
            Some(R_NEED_BOAT)
        } else if b.max_bought.is_some_and(|m| p.boxes_bought[t] >= m) {
            Some(R_SOLD_OUT)
        } else if p.cents < price {
            Some(R_NO_MONEY)
        } else {
            None
        };
        if let Some(r) = err {
            return self.reject(slot, C_OPEN_BOX, r);
        }
        let odds = rules::box_odds(b, p.since_epic[t], p.since_leg[t]);
        let first_box = p.boxes_bought[t] == 0;
        let (se, sl) = (p.since_epic[t], p.since_leg[t]);
        let mut tiers = [0u8; 3];
        for k in 0..3 {
            tiers[k] = rules::tier_from_u(&odds, self.rng.f64());
        }
        let best = *tiers.iter().max().unwrap();
        // pity timers
        if best < 2 && se + 1 >= b.epic_pity {
            tiers[0] = 2;
        }
        if let Some(lp) = b.legendary_pity {
            if best < 3 && sl + 1 >= lp {
                tiers[0] = 3;
            }
        }
        // the first box of each tier always has at least a Rare
        if first_box && best < 1 && tiers[0] == 0 {
            tiers[0] = 1;
        }
        let k = self.rng.below(3) as usize;
        tiers.swap(0, k);
        let best = *tiers.iter().max().unwrap();
        // three different stats on offer
        let mut stats: [u8; NUM_STATS] = [0, 1, 2, 3, 4, 5];
        for i in 0..3 {
            let j = i + self.rng.below((NUM_STATS - i) as u32) as usize;
            stats.swap(i, j);
        }
        let mut cards = [(0u8, 0u8, 0f64); 3];
        for i in 0..3 {
            cards[i] = (stats[i], tiers[i], rules::boost_amount(tiers[i], self.rng.f64()));
        }
        let p = self.players[slot].as_mut().unwrap();
        p.cents -= price;
        p.boxes_bought[t] += 1;
        p.since_epic[t] = if best >= 2 { 0 } else { p.since_epic[t] + 1 };
        p.since_leg[t] = if best >= 3 { 0 } else { p.since_leg[t] + 1 };
        p.pending_box = Some((tier, cards));
        self.send_wallet(slot, W_BOX, |e| {
            e.u8(tier).u64(price);
        });
        if best == 3 {
            self.feed(FEED_LEGENDARY_BOX, slot, 0, 0, 0, tier);
        }
    }

    fn on_pick(&mut self, slot: usize, index: u8) {
        let p = self.players[slot].as_mut().unwrap();
        let Some((_, cards)) = p.pending_box else {
            return self.reject(slot, C_PICK, R_BAD_STATE);
        };
        if index > 2 {
            return self.reject(slot, C_PICK, R_BAD_INPUT);
        }
        let (stat, _, boost) = cards[index as usize];
        p.stats[stat as usize] += boost;
        p.eff = rules::stat_effs(&p.stats);
        p.pending_box = None;
        self.send_wallet(slot, W_PICKED, |e| {
            e.u8(stat).f64(boost);
        });
    }

    fn on_chat(&mut self, slot: usize, text: String) {
        let g = game();
        let t = text.trim();
        if t.is_empty() || t.len() > g.world.chat_max_bytes || t.chars().any(|c| c.is_control()) {
            return self.reject(slot, C_CHAT, R_BAD_INPUT);
        }
        // Local testing only: with DEV_CHEATS=1, typing "/cash" in chat adds $10,000 (never broadcast).
        if t == "/cash" && dev_cheats() {
            self.players[slot].as_mut().unwrap().cents += 1_000_000;
            return self.send_wallet(slot, W_UPDATE, |_| {});
        }
        let p = self.players[slot].as_mut().unwrap();
        if self.tick < p.chat_ready || self.chat_idx[slot] != NONE {
            return self.reject(slot, C_CHAT, R_RATE);
        }
        p.chat_ready = self.tick + g.world.chat_cooldown_ticks;
        self.chat_idx[slot] = self.chats.len() as u32;
        self.chats.push(t.to_string());
    }

    // ------------------------------------------------------------ simulation

    pub fn simulate(&mut self) {
        let g = game();
        let tick = self.tick;
        // movement
        for slot in 0..self.alive.len() {
            if !self.alive[slot] {
                continue;
            }
            // hot arrays only: most players are standing still
            let (dx, dy) = self.dirs[slot];
            if dx == 0.0 && dy == 0.0 {
                continue;
            }
            // Core movement: 5 units a tick, except into a cell the map
            // doesn't allow on your layer (Tidepool: water on foot, land in
            // a boat), where you slide along the edge or stop.
            let (nx, ny) = step_terrain(&self.map, self.xs[slot], self.ys[slot], dx, dy, self.layers[slot]);
            self.xs[slot] = nx;
            self.ys[slot] = ny;
        }

        // fishing timers
        for slot in 0..self.alive.len() {
            if self.next_event[slot] > tick || !self.alive[slot] {
                continue;
            }
            let Some(c) = self.players[slot].as_mut().unwrap().cast.as_mut() else {
                self.next_event[slot] = NONE;
                continue;
            };
            match c.phase {
                ACT_WAITING => {
                    if c.nib_sent < c.nib_count && c.nibbles[c.nib_sent as usize] <= tick && c.nibbles[c.nib_sent as usize] < c.bite_tick {
                        c.nib_sent += 1;
                        let next = if c.nib_sent < c.nib_count { c.nibbles[c.nib_sent as usize].min(c.bite_tick) } else { c.bite_tick };
                        self.next_event[slot] = next.max(tick + 1);
                        self.fish_event(slot, |e| {
                            e.u8(F_NIBBLE);
                        });
                    } else if c.bite_tick <= tick {
                        c.phase = ACT_BITING;
                        let w = c.window_ms;
                        c.hook_until = tick + (w + rules::HOOK_GRACE_MS).div_ceil(50);
                        c.deadline = tick + (w + rules::BITE_TIMEOUT_EXTRA_MS).div_ceil(50);
                        self.next_event[slot] = c.deadline + 1;
                        self.set_activity(slot, ACT_BITING);
                        self.fish_event(slot, |e| {
                            e.u8(F_BITE).u16(w as u16);
                        });
                    } else {
                        // a nibble scheduled at/after the bite: skip it
                        c.nib_sent = c.nib_count;
                        self.next_event[slot] = c.bite_tick;
                    }
                }
                ACT_BITING => self.escape(slot, ESC_SPAT),
                _ => self.escape(slot, ESC_TIMEOUT),
            }
        }

        // frenzies
        let k = (tick / core().hotspot.every_ticks) as u64;
        if k != self.big_k {
            self.big.seek(k, &self.map);
            self.big_k = k;
            self.world_dirty = true;
            let b = &mut self.bcast;
            let a = begin(b, S_HOTSPOT);
            b.u32(tick).f32(self.big.x as f32).f32(self.big.y as f32).f32(core().hotspot.radius as f32);
            end(b, a);
            self.feed(FEED_FRENZY, usize::MAX, 0, 0, 0, 0);
        }
        for z in 0..2 {
            let zf = &mut self.zone_frenzy[z];
            if let Some((_, _, end)) = zf.active {
                if tick >= end {
                    zf.active = None;
                    zf.next_start = tick + 3000 + self.rng.below(2400);
                    self.world_dirty = true;
                }
            } else if tick >= zf.next_start {
                let y = 300.0 + self.rng.f64() * 9400.0;
                let (x0, x1) = if z == 0 { (terrain::coast_x(y) + 520.0, 4480.0) } else { (4520.0, 9700.0) };
                let x = x0 + self.rng.f64() * (x1 - x0);
                self.zone_frenzy[z].active = Some((x as f32, y as f32, tick + g.world.zone_frenzy_ticks));
                self.world_dirty = true;
                self.feed(FEED_FRENZY, usize::MAX, 0, 0, 0, z as u8 + 1);
            }
        }

        // stock regrowth, once a second
        if tick % TICK_HZ == 0 {
            for s in self.stock.iter_mut() {
                if *s < 1.0 {
                    *s = (*s + rules::STOCK_REGROW_PER_S as f32).min(1.0);
                }
            }
        }

        // minimap (exp 0010: shed when behind; world_dirty stays set and the
        // rebuild happens fresh on the next un-shed tick)
        if !self.shed_now && (self.world_dirty || tick % g.world.density_every_ticks == 0) {
            self.world_dirty = false;
            let mut dens = [0u8; DENSITY * DENSITY];
            let cs = WORLD / DENSITY as f32;
            for slot in 0..self.alive.len() {
                if self.alive[slot] {
                    let cx = ((self.xs[slot] / cs) as usize).min(DENSITY - 1);
                    let cy = ((self.ys[slot] / cs) as usize).min(DENSITY - 1);
                    let d = &mut dens[cy * DENSITY + cx];
                    *d = d.saturating_add(1);
                }
            }
            let b = &mut self.bcast;
            let a = begin(b, S_WORLD);
            b.u32(tick);
            let mut fr: Vec<(u8, f32, f32, f32, u32)> = Vec::new();
            let bk = self.big_k as u32;
            fr.push((0, self.big.x as f32, self.big.y as f32, g.world.big_frenzy_radius as f32, (bk + 1) * g.world.big_frenzy_every_ticks));
            for z in 0..2 {
                if let Some((x, y, e)) = self.zone_frenzy[z].active {
                    fr.push((z as u8 + 1, x, y, g.world.zone_frenzy_radius as f32, e));
                }
            }
            b.u8(fr.len() as u8);
            for (z, x, y, r, e) in fr {
                b.u8(z).f32(x).f32(y).f32(r).u32(e);
            }
            b.extend_from_slice(&dens);
            end(b, a);
            self.last_world.clear();
            self.last_world.extend_from_slice(&b[a..]);
        }
    }

    // ------------------------------------------------------------ fan-out

    pub fn encode_and_grid(&mut self) {
        let n = self.alive.len();
        let (recs, changed) = (&mut self.recs, &mut self.changed);
        let (ids, xs, ys, states, prev, alive) =
            (&self.ids, &self.xs, &self.ys, &self.states, &mut self.prev_states, &self.alive);
        recs.par_iter_mut().zip(changed.par_iter_mut()).zip(prev.par_iter_mut()).enumerate().for_each(
            |(i, ((r, ch), pv))| {
                if !alive[i] {
                    return;
                }
                r[0..4].copy_from_slice(&ids[i].to_le_bytes());
                r[4..8].copy_from_slice(&xs[i].to_le_bytes());
                r[8..12].copy_from_slice(&ys[i].to_le_bytes());
                r[12] = states[i];
                *ch = states[i] != *pv;
                *pv = states[i];
            },
        );
        // Bucket players into cells by counting sort (exp 0004): count, prefix-sum
        // into cell starts, scatter. Serial O(N + 160k cells); the payload arrays
        // below are still filled in parallel from `items`.
        let gr = &mut self.grid;
        let (xs, ys, alive) = (&self.xs, &self.ys, &self.alive);
        let cells = GRID * GRID;
        for s in gr.start.iter_mut() {
            *s = 0;
        }
        let mut nalive = 0usize;
        for i in 0..n {
            if alive[i] {
                nalive += 1;
                let (cx, cy) = cell_xy(xs[i], ys[i]);
                gr.start[cy * GRID + cx + 1] += 1;
            }
        }
        for c in 0..cells {
            gr.start[c + 1] += gr.start[c];
        }
        if gr.keys.len() < cells {
            gr.keys.resize(cells, 0);
        }
        for c in 0..cells {
            gr.keys[c] = gr.start[c] as u64;
        }
        gr.items.clear();
        gr.items.resize(nalive, 0);
        for i in 0..n {
            if alive[i] {
                let (cx, cy) = cell_xy(xs[i], ys[i]);
                let cell = cy * GRID + cx;
                let at = &mut gr.keys[cell];
                gr.items[*at as usize] = i as u32;
                *at += 1;
            }
        }
        gr.px.clear();
        gr.px.par_extend(gr.items.par_iter().map(|&q| xs[q as usize]));
        gr.py.clear();
        gr.py.par_extend(gr.items.par_iter().map(|&q| ys[q as usize]));
        let (ids, changed, chat_idx, tick) = (&self.ids, &self.changed, &self.chat_idx, self.tick);
        gr.gid.clear();
        gr.gid.par_extend(gr.items.par_iter().map(|&q| ids[q as usize]));
        gr.fl.clear();
        gr.fl.par_extend(gr.items.par_iter().map(|&q| {
            let q = q as usize;
            let mut f = 0;
            if changed[q] {
                f |= FL_CHANGED;
            }
            if chat_idx[q] != NONE {
                f |= FL_CHAT;
            }
            if tick.wrapping_add(ids[q]) % FAR_EVERY == 0 {
                f |= FL_DUE;
            }
            f
        }));
        // `start` already holds cell offsets from the counting-sort prefix sum.
    }

    fn fanout(&mut self, stats: &NetStats) -> u64 {
        // the tick's broadcast bytes, shared by every connection without copying
        let bcast = Arc::new(std::mem::take(&mut self.bcast));
        let bchunks = if self.udp { crate::udp::chunk_broadcast(&bcast) } else { Vec::new() };
        let ctx = FanCtx {
            tick: self.tick,
            alive: &self.alive,
            ids: &self.ids,
            xs: &self.xs,
            ys: &self.ys,
            states: &self.states,
            layers: &self.layers,
            move_seq: &self.move_seq,
            names: &self.names,
            chat_idx: &self.chat_idx,
            chats: &self.chats,
            recs: &self.recs,
            bob: &self.bob,
            grid: &self.grid,
            bcast: &bcast,
            udp: self.udp,
        };
        let players = &self.players;
        let bytes = self.views
            .par_iter_mut()
            .enumerate()
            .with_min_len(64)
            .map(|(v, view)| {
                if !ctx.alive[v] {
                    return 0u64;
                }
                TL.with(|tl| build_view(v, view, &ctx, &mut tl.borrow_mut()));
                let p = players[v].as_ref().unwrap();
                let sh = match &p.shared {
                    Peer::Udp(s) => {
                        let n = crate::udp::send_tick(s, &view.events, &bchunks, &view.out, &view.unrel, ctx.tick, stats);
                        view.events.clear();
                        view.out.clear();
                        view.unrel.clear();
                        return n;
                    }
                    Peer::Tcp(sh) => sh,
                };
                // hand the bytes to the IO thread, in order: own events, the
                // shared broadcast, then this client's view
                let mut o = sh.out.lock().unwrap();
                if o.bytes > crate::net::MAX_BACKLOG {
                    // the IO thread can't drain this client: drop it
                    sh.kill.store(true, Ordering::Relaxed);
                }
                let mut n = view.out.len() as u64;
                if !view.events.is_empty() {
                    n += view.events.len() as u64;
                    let fresh = o.take_spare();
                    o.push_own(std::mem::replace(&mut view.events, fresh));
                }
                if !ctx.bcast.is_empty() {
                    n += ctx.bcast.len() as u64;
                    o.push_shared(ctx.bcast);
                }
                let fresh = o.take_spare();
                o.push_own(std::mem::replace(&mut view.out, fresh));
                n
            })
            .sum::<u64>();
        if self.udp {
            crate::udp::flush_workers(stats);
        }
        bytes
    }

    pub fn end_tick(&mut self) {
        for i in 0..self.chat_idx.len() {
            self.chat_idx[i] = NONE;
        }
        self.chats.clear();
        self.bcast.clear();
        self.tick += 1;
    }
}

/// Zero-set helpers (exp 0015). Keys pack (slot, id) so a reused slot with a
/// new id never matches a stale entry — same protection as the stamp path.
#[inline(always)]
fn set_hash(packed: u64, mask: usize) -> usize {
    (packed.wrapping_mul(0x9E37_79B9_7F4A_7C15) >> 32) as usize & mask
}
fn set_contains(set: &[u64], packed: u64) -> bool {
    if set.is_empty() {
        return false;
    }
    let mask = set.len() - 1;
    let mut i = set_hash(packed, mask);
    loop {
        let v = set[i];
        if v == packed {
            return true;
        }
        if v == u64::MAX {
            return false;
        }
        i = (i + 1) & mask;
    }
}
fn set_insert_raw(set: &mut [u64], packed: u64) {
    let mask = set.len() - 1;
    let mut i = set_hash(packed, mask);
    while set[i] != u64::MAX && set[i] != packed {
        i = (i + 1) & mask;
    }
    set[i] = packed;
}
fn set_rebuild(view: &mut View) {
    let need = (view.vis.len() * 2 + 16).next_power_of_two();
    view.set.clear();
    view.set.resize(need, u64::MAX);
    for &(slot, id) in &view.vis {
        set_insert_raw(&mut view.set, ((slot as u64) << 32) | id as u64);
    }
}
/// Insert after the entry was appended to `vis` (a rebuild triggered here
/// already contains it; the probe then just finds it).
fn set_insert(view: &mut View, packed: u64) {
    if view.set.is_empty() || (view.vis.len() + 1) * 2 > view.set.len() {
        set_rebuild(view);
        if set_contains(&view.set, packed) {
            return;
        }
    }
    set_insert_raw(&mut view.set, packed);
}

/// Near-ring scan for the zero-set path (exp 0015): persistent `vis`/`set`,
/// no stamps, no retain rebuild. Seen near players always send (d2<=NEAR^2
/// by construction of the scan radius); misses are enters.
#[allow(clippy::too_many_arguments)]
fn scan_row_zero_near(
    items: &[u32],
    px: &[f32],
    py: &[f32],
    gid: &[u32],
    fl: &[u8],
    bob: &[(i8, i8)],
    vx: f32,
    vy: f32,
    v: usize,
    view: &mut View,
    tl: &mut Tl,
) {
    let near2 = NEAR * NEAR;
    for k in 0..items.len() {
        let dx = px[k] - vx;
        let dy = py[k] - vy;
        if dx * dx + dy * dy > near2 {
            continue;
        }
        let q = items[k] as usize;
        if q == v {
            continue;
        }
        let id = gid[k];
        let packed = ((q as u64) << 32) | id as u64;
        let f = fl[k];
        if set_contains(&view.set, packed) {
            tl.sends.push(q as u32);
            let b = bob[q];
            if b != (0, 0) && (!bobber_gate() || f & FL_CHANGED != 0) {
                tl.bobs.push((id, b));
            }
        } else {
            tl.enters.push(q as u32);
            tl.sends.push(q as u32);
            let b = bob[q];
            if b != (0, 0) {
                tl.bobs.push((id, b));
            }
            view.vis.push((q as u32, id));
            set_insert(view, packed);
        }
        if f & FL_CHAT != 0 {
            tl.chat_from.push(q as u32);
        }
    }
}

/// Classified stamp-path body (exp 0017): the whole cell is guaranteed
/// inside AOI (and inside the scan radius), so the unseen-AOI test always
/// passes and no distance is computed. `in_near` = cell fully inside NEAR.
#[allow(clippy::too_many_arguments)]
#[inline(always)]
fn scan_candidate_full(
    items: &[u32],
    gid: &[u32],
    fl: &[u8],
    bob: &[(i8, i8)],
    k: usize,
    in_near: bool,
    v: usize,
    was: u64,
    kept: u64,
    full: bool,
    every: u32,
    tl: &mut Tl,
    vis_new: &mut Vec<(u32, u32)>,
) {
    let q = items[k] as usize;
    if q == v {
        return;
    }
    let id = gid[k];
    let seen = tl.stamp[q] == was | id as u64;
    tl.stamp[q] = kept | id as u64;
    vis_new.push((q as u32, id));
    let f = fl[k];
    let send_now = if !seen {
        tl.enters.push(q as u32);
        true
    } else {
        in_near || f & (FL_CHANGED | FL_DUE) != 0 || (full && every > 1)
    };
    if send_now {
        tl.sends.push(q as u32);
        let b = bob[q];
        if b != (0, 0) && (!bobber_gate() || !seen || f & FL_CHANGED != 0 || (full && every > 1)) {
            tl.bobs.push((id, b));
        }
    }
    if f & FL_CHAT != 0 {
        tl.chat_from.push(q as u32);
    }
}

#[allow(clippy::too_many_arguments)]
fn scan_row_full(
    items: &[u32],
    gid: &[u32],
    fl: &[u8],
    bob: &[(i8, i8)],
    in_near: bool,
    v: usize,
    was: u64,
    kept: u64,
    full: bool,
    every: u32,
    tl: &mut Tl,
    vis_new: &mut Vec<(u32, u32)>,
) {
    for k in 0..items.len() {
        scan_candidate_full(items, gid, fl, bob, k, in_near, v, was, kept, full, every, tl, vis_new);
    }
}

/// Classified zero-set near body (exp 0017): cell fully inside NEAR — every
/// candidate is in range, no distance computed.
#[allow(clippy::too_many_arguments)]
fn scan_row_zero_near_full(
    items: &[u32],
    gid: &[u32],
    fl: &[u8],
    bob: &[(i8, i8)],
    v: usize,
    view: &mut View,
    tl: &mut Tl,
) {
    for k in 0..items.len() {
        let q = items[k] as usize;
        if q == v {
            continue;
        }
        let id = gid[k];
        let packed = ((q as u64) << 32) | id as u64;
        let f = fl[k];
        if set_contains(&view.set, packed) {
            tl.sends.push(q as u32);
            let b = bob[q];
            if b != (0, 0) && (!bobber_gate() || f & FL_CHANGED != 0) {
                tl.bobs.push((id, b));
            }
        } else {
            tl.enters.push(q as u32);
            tl.sends.push(q as u32);
            let b = bob[q];
            if b != (0, 0) {
                tl.bobs.push((id, b));
            }
            view.vis.push((q as u32, id));
            set_insert(view, packed);
        }
        if f & FL_CHAT != 0 {
            tl.chat_from.push(q as u32);
        }
    }
}

/// One in-range candidate (d2 already tested against r_now^2 by the caller).
/// The scalar and SIMD scan paths share this body unchanged (exp 0012).
#[allow(clippy::too_many_arguments)]
#[inline(always)]
fn scan_candidate(
    items: &[u32],
    gid: &[u32],
    fl: &[u8],
    bob: &[(i8, i8)],
    k: usize,
    d2: f32,
    v: usize,
    was: u64,
    kept: u64,
    full: bool,
    every: u32,
    tl: &mut Tl,
    vis_new: &mut Vec<(u32, u32)>,
) {
    let q = items[k] as usize;
    if q == v {
        return;
    }
    let id = gid[k];
    let seen = tl.stamp[q] == was | id as u64;
    if !seen && d2 > AOI * AOI {
        return;
    }
    tl.stamp[q] = kept | id as u64;
    vis_new.push((q as u32, id));
    let f = fl[k];
    let send_now = if !seen {
        tl.enters.push(q as u32);
        true
    } else {
        d2 <= NEAR * NEAR || f & (FL_CHANGED | FL_DUE) != 0 || (full && every > 1)
    };
    if send_now {
        tl.sends.push(q as u32);
        // Exp 0011: with the gate on, bobbers ride only enters and state
        // changes (cast/bite); ungated keeps the original every-send rule.
        let b = bob[q];
        if b != (0, 0) && (!bobber_gate() || !seen || f & FL_CHANGED != 0 || (full && every > 1)) {
            tl.bobs.push((id, b));
        }
    }
    if f & FL_CHAT != 0 && d2 <= AOI * AOI {
        tl.chat_from.push(q as u32);
    }
}

#[allow(clippy::too_many_arguments)]
fn scan_row_scalar(
    items: &[u32],
    px: &[f32],
    py: &[f32],
    gid: &[u32],
    fl: &[u8],
    bob: &[(i8, i8)],
    vx: f32,
    vy: f32,
    r2: f32,
    v: usize,
    was: u64,
    kept: u64,
    full: bool,
    every: u32,
    tl: &mut Tl,
    vis_new: &mut Vec<(u32, u32)>,
) {
    for k in 0..items.len() {
        let dx = px[k] - vx;
        let dy = py[k] - vy;
        let d2 = dx * dx + dy * dy;
        if d2 > r2 {
            continue;
        }
        scan_candidate(items, gid, fl, bob, k, d2, v, was, kept, full, every, tl, vis_new);
    }
}

/// AVX2 prefilter (exp 0012): 8 distances per iteration, non-FMA mul+add so
/// every d2 is bit-identical to the scalar path; zero-mask chunks are skipped
/// whole, set bits run the shared scalar body with the vector-computed d2.
#[cfg(target_arch = "x86_64")]
#[allow(clippy::too_many_arguments)]
#[target_feature(enable = "avx2")]
unsafe fn scan_row_avx2(
    items: &[u32],
    px: &[f32],
    py: &[f32],
    gid: &[u32],
    fl: &[u8],
    bob: &[(i8, i8)],
    vx: f32,
    vy: f32,
    r2: f32,
    v: usize,
    was: u64,
    kept: u64,
    full: bool,
    every: u32,
    tl: &mut Tl,
    vis_new: &mut Vec<(u32, u32)>,
) {
    use std::arch::x86_64::*;
    let vxv = _mm256_set1_ps(vx);
    let vyv = _mm256_set1_ps(vy);
    let r2v = _mm256_set1_ps(r2);
    let n = items.len();
    let mut k = 0usize;
    while k + 8 <= n {
        let dx = _mm256_sub_ps(_mm256_loadu_ps(px.as_ptr().add(k)), vxv);
        let dy = _mm256_sub_ps(_mm256_loadu_ps(py.as_ptr().add(k)), vyv);
        let d2v = _mm256_add_ps(_mm256_mul_ps(dx, dx), _mm256_mul_ps(dy, dy));
        let mask = _mm256_movemask_ps(_mm256_cmp_ps(d2v, r2v, _CMP_LE_OQ)) as u32;
        if mask != 0 {
            let mut d2buf = [0f32; 8];
            _mm256_storeu_ps(d2buf.as_mut_ptr(), d2v);
            let mut m = mask;
            while m != 0 {
                let bit = m.trailing_zeros() as usize;
                scan_candidate(items, gid, fl, bob, k + bit, d2buf[bit], v, was, kept, full, every, tl, vis_new);
                m &= m - 1;
            }
        }
        k += 8;
    }
    while k < n {
        let dx = px[k] - vx;
        let dy = py[k] - vy;
        let d2 = dx * dx + dy * dy;
        if d2 <= r2 {
            scan_candidate(items, gid, fl, bob, k, d2, v, was, kept, full, every, tl, vis_new);
        }
        k += 1;
    }
}

pub fn build_view(v: usize, view: &mut View, c: &FanCtx, tl: &mut Tl) {
    let n = c.alive.len();
    if tl.stamp.len() < n {
        tl.stamp.resize(n, 0);
    }
    tl.gen = tl.gen.wrapping_add(2);
    if tl.gen < 2 {
        tl.stamp.iter_mut().for_each(|s| *s = 0);
        tl.gen = 2;
    }
    let was = (tl.gen as u64) << 32;
    let kept = ((tl.gen + 1) as u64) << 32;
    tl.sends.clear();
    tl.enters.clear();
    tl.chat_from.clear();
    tl.bobs.clear();
    view.vis_new.clear();

    let (vx, vy) = (c.xs[v], c.ys[v]);
    let tick = c.tick;
    // Temporal-coherence survey (exp 0002): full ring every `survey_every()` ticks
    // (staggered by viewer slot), near ring only on the ticks between.
    let every = survey_every();
    let full = view.vis.is_empty() || every == 1 || tick.wrapping_add(v as u32) % every == 0;
    let kol = keep_r();
    let r_now = if full { kol } else { NEAR };
    // Exp 0015: on near ticks the persistent set replaces stamp+retain.
    let zero_near = zeroset_on() && !full;
    if !zero_near {
        for &(idx, id) in &view.vis {
            tl.stamp[idx as usize] = was | id as u64;
        }
    }
    let (_, y0) = cell_xy(0.0, (vy - r_now).max(0.0));
    let (_, y1) = cell_xy(0.0, (vy + r_now).max(0.0));
    let g = c.grid;
    for gy in y0..=y1 {
        // nearest vertical distance from the viewer to this row of cells
        let (top, bot) = (gy as f32 * CELL, (gy + 1) as f32 * CELL);
        let dy = if vy < top { top - vy } else if vy > bot { vy - bot } else { 0.0 };
        if dy > r_now {
            continue;
        }
        let w = (r_now * r_now - dy * dy).sqrt() + 0.01;
        let (x0, _) = cell_xy((vx - w).max(0.0), 0.0);
        let (x1, _) = cell_xy((vx + w).max(0.0), 0.0);
        let row = gy * GRID;
        let r2now = r_now * r_now;
        // Per-cell scan (exp 0017): classification needs cell granularity;
        // with it off this is the same candidate work as one segment scan.
        for cx in x0..=x1 {
            let a = g.start[row + cx] as usize;
            let b = g.start[row + cx + 1] as usize;
            let (items, px, py, gid, fl) = (&g.items[a..b], &g.px[a..b], &g.py[a..b], &g.gid[a..b], &g.fl[a..b]);
            if classify_on() {
                let xlo = cx as f32 * CELL;
                let xhi = xlo + CELL;
                let ndx = if vx < xlo { xlo - vx } else if vx > xhi { vx - xhi } else { 0.0 };
                if ndx * ndx + dy * dy > r2now {
                    continue; // cell entirely outside the scan disc
                }
                // farthest-corner distance^2 over the closed cell bounds
                // (conservative: a player at any in-cell position is nearer)
                let fdx = (vx - xlo).abs().max((vx - xhi).abs());
                let fdy = (vy - top).abs().max((vy - bot).abs());
                let far2 = fdx * fdx + fdy * fdy;
                if zero_near {
                    if far2 <= NEAR * NEAR {
                        scan_row_zero_near_full(items, gid, fl, c.bob, v, view, tl);
                    } else {
                        scan_row_zero_near(items, px, py, gid, fl, c.bob, vx, vy, v, view, tl);
                    }
                    continue;
                }
                // Cells crossing the NEAR boundary must use per-candidate
                // distances (a player inside NEAR would otherwise miss the
                // every-tick near update), unless this survey sends every
                // candidate anyway.
                if far2 <= AOI * AOI && far2 <= r2now && (far2 <= NEAR * NEAR || (full && every > 1)) {
                    scan_row_full(items, gid, fl, c.bob, far2 <= NEAR * NEAR, v, was, kept, full, every, tl, &mut view.vis_new);
                    continue;
                }
                // partial cell: distance scans below
            } else if zero_near {
                scan_row_zero_near(items, px, py, gid, fl, c.bob, vx, vy, v, view, tl);
                continue;
            }
            // everything here is read in order from the grid, except one
            // stamp per player in range (exp 0012: AVX2 prefilter, scalar body;
            // exp 0015: zero-set near ticks probe the persistent set instead)
            #[cfg(target_arch = "x86_64")]
            if simd_on() {
                unsafe {
                    scan_row_avx2(items, px, py, gid, fl, c.bob, vx, vy, r2now, v, was, kept, full, every, tl, &mut view.vis_new)
                }
            } else {
                scan_row_scalar(items, px, py, gid, fl, c.bob, vx, vy, r2now, v, was, kept, full, every, tl, &mut view.vis_new);
            }
            #[cfg(not(target_arch = "x86_64"))]
            scan_row_scalar(items, px, py, gid, fl, c.bob, vx, vy, r2now, v, was, kept, full, every, tl, &mut view.vis_new);
        }
    }
    if !full {
        // Chat must reach every viewer within AOI on the tick it is sent
        // (end_tick clears it), independent of the reduced near-tick survey
        // radius. Collect FL_CHAT speakers across the full AOI disc;
        // position/enter/send decisions above are unchanged.
        // The pass below re-collects every FL_CHAT speaker in the AOI disc
        // (each grid slot once), so reset the near-scan list instead of
        // dedup-searching it per speaker.
        tl.chat_from.clear();
        let (_, cy0) = cell_xy(0.0, (vy - AOI).max(0.0));
        let (_, cy1) = cell_xy(0.0, (vy + AOI).max(0.0));
        for gy in cy0..=cy1 {
            let (top, bot) = (gy as f32 * CELL, (gy + 1) as f32 * CELL);
            let dy = if vy < top { top - vy } else if vy > bot { vy - bot } else { 0.0 };
            if dy > AOI {
                continue;
            }
            let w = (AOI * AOI - dy * dy).sqrt() + 0.01;
            let (cx0, _) = cell_xy((vx - w).max(0.0), 0.0);
            let (cx1, _) = cell_xy((vx + w).max(0.0), 0.0);
            let row = gy * GRID;
            for cx in cx0..=cx1 {
                let a = g.start[row + cx] as usize;
                let b = g.start[row + cx + 1] as usize;
                for k in a..b {
                    if g.fl[k] & FL_CHAT == 0 {
                        continue;
                    }
                    let dx = g.px[k] - vx;
                    let dy2 = g.py[k] - vy;
                    if dx * dx + dy2 * dy2 > AOI * AOI {
                        continue;
                    }
                    let q = g.items[k] as usize;
                    if q == v {
                        continue;
                    }
                    tl.chat_from.push(q as u32);
                    // A speaker first encountered via chat (outside the
                    // near scan) still needs enter/INFO handling and
                    // visibility membership before its S_CHAT is emitted.
                    let packed = ((q as u64) << 32) | g.gid[k] as u64;
                    if zero_near {
                        if !set_contains(&view.set, packed) {
                            tl.enters.push(q as u32);
                            tl.sends.push(q as u32);
                            view.vis.push((q as u32, g.gid[k]));
                            set_insert(view, packed);
                        }
                    } else if tl.stamp[q] != was | g.gid[k] as u64 && tl.stamp[q] != kept | g.gid[k] as u64 {
                        tl.enters.push(q as u32);
                        tl.sends.push(q as u32);
                        view.vis_new.push((q as u32, g.gid[k]));
                        tl.stamp[q] = kept | g.gid[k] as u64;
                    }
                }
            }
        }
    }
    if c.chat_idx[v] != NONE {
        tl.chat_from.push(v as u32);
    }

    let out = &mut view.out;
    for &q in &tl.enters {
        let q = q as usize;
        let a = begin(out, S_INFO);
        out.u32(c.ids[q]).str(&c.names[q]);
        end(out, a);
    }
    {
        // over UDP each STATE frame must fit in a datagram
        // (over UDP the packer splits STATE frames to fit datagrams)
        let (st, per) = if c.udp { (&mut view.unrel, STATE_MAX_RECORDS) } else { (&mut *out, STATE_MAX_RECORDS) };
        for chunk in tl.sends.chunks(per) {
            let a = begin(st, S_STATE);
            st.u32(tick).u16(chunk.len() as u16);
            for &q in chunk {
                st.extend_from_slice(&c.recs[q as usize]);
            }
            end(st, a);
        }
        // Tidepool extension: bobbers collected during the scan (exp 0011)
        for chunk in tl.bobs.chunks(BOBBERS_MAX) {
            let a = begin(st, S_BOBBERS);
            st.u32(tick).u16(chunk.len() as u16);
            for &(id, (bx, by)) in chunk {
                st.u32(id).i8(bx).i8(by);
            }
            end(st, a);
        }
    }
    // leaves: anything visible last tick that isn't kept. On near-only ticks the
    // far ring was not scanned, so far entries are retained until the next survey
    // (leaves may lag up to `every` ticks, within the contract's 4-tick allowance).
    let mut leaves_at = usize::MAX;
    if !full && !zero_near {
        for &(idx, id) in &view.vis {
            if tl.stamp[idx as usize] != kept | id as u64 {
                view.vis_new.push((idx, id));
            }
        }
    }
    let mut nleave = 0usize;
    for &(idx, id) in if full { &view.vis[..] } else { &[][..] } {
        let i = idx as usize;
        let still = tl.stamp[i] == kept | id as u64;
        if !still {
            if leaves_at == usize::MAX || nleave == if c.udp { LEAVE_UDP_IDS } else { LEAVE_MAX_IDS } {
                if leaves_at != usize::MAX {
                    patch_count(out, leaves_at, nleave);
                    end(out, leaves_at);
                }
                leaves_at = begin(out, S_LEAVE);
                out.u32(tick).u16(0);
                nleave = 0;
            }
            out.u32(id);
            nleave += 1;
        }
    }
    if leaves_at != usize::MAX {
        patch_count(out, leaves_at, nleave);
        end(out, leaves_at);
    }
    for &q in &tl.chat_from {
        let q = q as usize;
        let a = begin(out, S_CHAT);
        out.u32(c.ids[q]).str(&c.chats[c.chat_idx[q] as usize]);
        end(out, a);
    }
    let te = if c.udp { &mut view.unrel } else { &mut *out };
    let a = begin(te, S_TICK_END);
    te.u32(tick).u32(c.move_seq[v]).f32(vx).f32(vy).u8(c.states[v]).u8(c.layers[v]);
    end(te, a);
    if zero_near {
        // vis/set already persistent and current; vis_new stays empty.
    } else {
        std::mem::swap(&mut view.vis, &mut view.vis_new);
        if zeroset_on() {
            set_rebuild(view);
        }
    }
}

/// LEAVE count sits after the u16 len, u8 op and u32 tick.
fn patch_count(out: &mut [u8], at: usize, n: usize) {
    out[at + 7..at + 9].copy_from_slice(&(n as u16).to_le_bytes());
}

fn stock_cell(x: f32, y: f32) -> usize {
    let cx = ((x as f64 / STOCK_CELL) as usize).min(STOCK_GRID - 1);
    let cy = ((y as f64 / STOCK_CELL) as usize).min(STOCK_GRID - 1);
    cy * STOCK_GRID + cx
}

fn dev_cheats() -> bool {
    static ON: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *ON.get_or_init(|| std::env::var("DEV_CHEATS").map(|v| v == "1").unwrap_or(false))
}

fn clean_name(name: &str, id: u32) -> String {
    let max = game().world.name_max_bytes;
    let n: String = name
        .trim()
        .chars()
        .filter(|c| c.is_alphanumeric() || matches!(c, ' ' | '_' | '-' | '.'))
        .collect();
    let n = n.trim();
    if n.is_empty() || n.len() > max {
        format!("angler{id}")
    } else {
        n.to_string()
    }
}

fn now_nanos() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos() as u64).unwrap_or(0)
}

// ------------------------------------------------------------ tick loop

#[derive(Default)]
struct Prof {
    ticks: u64,
    sim: Duration,
    grid: Duration,
    fan: Duration,
    worst: Duration,
    late: u64,
    bytes: u64,
}

pub fn run(mut w: World, ios: Vec<Arc<IoHandle>>, stats: Arc<NetStats>) {
    let mut scratch = Vec::new();
    let start = Instant::now();
    let mut next = start;
    let mut prof = Prof::default();
    let mut last_report = Instant::now();
    let mut shed_next = false;
    loop {
        let t0 = Instant::now();
        w.drain(&ios, &mut scratch);
        w.sweep_pending();
        w.shed_now = shed_next && shed_on();
        w.simulate();
        let t1 = Instant::now();
        w.encode_and_grid();
        let t2 = Instant::now();
        let bytes = w.fanout(&stats);
        for io in &ios {
            io.tick_flush();
        }
        w.end_tick();
        let t3 = Instant::now();

        prof.ticks += 1;
        prof.sim += t1 - t0;
        prof.grid += t2 - t1;
        prof.fan += t3 - t2;
        prof.worst = prof.worst.max(t3 - t0);
        prof.bytes += bytes;

        if last_report.elapsed() >= Duration::from_secs(5) {
            let n = prof.ticks.max(1) as u32;
            let secs = last_report.elapsed().as_secs_f64();
            eprintln!(
                "tick {} | online {} | avg sim {:.2}ms grid {:.2}ms fanout {:.2}ms | worst {:.2}ms | late {} | out {:.1} MB/s ({} B/player/s) | conns +{} -{} slow-kicks {} udp-tx-drops {}",
                w.tick,
                w.online,
                (prof.sim / n).as_secs_f64() * 1e3,
                (prof.grid / n).as_secs_f64() * 1e3,
                (prof.fan / n).as_secs_f64() * 1e3,
                prof.worst.as_secs_f64() * 1e3,
                prof.late,
                prof.bytes as f64 / secs / 1e6,
                if w.online > 0 { (prof.bytes as f64 / secs / w.online as f64) as u64 } else { 0 },
                stats.accepted.load(Ordering::Relaxed),
                stats.closed.load(Ordering::Relaxed),
                stats.slow_kicks.load(Ordering::Relaxed),
                stats.tx_drops.load(Ordering::Relaxed),
            );
            prof = Prof::default();
            last_report = Instant::now();
        }

        next += TICK;
        let now = Instant::now();
        if next > now {
            std::thread::sleep(next - now);
            shed_next = false;
        } else {
            prof.late += 1;
            shed_next = true;
            // Exp 0010: rebase once this many ticks behind instead of bursting
            // stale catch-up ticks into the network (stock: 20 ticks = 1 s).
            if now - next > TICK * rebase_ticks() {
                next = now;
            }
        }
    }
}
