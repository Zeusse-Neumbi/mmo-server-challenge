//! Shared types for the game world: constants, env knobs, player state,
//! the spatial grid, and the per-viewer fan-out scratch type.
//!
//! Split from the former monolithic `game.rs` (Step 02, Issue #4 PR1).

use crate::net::Peer;
use std::cell::RefCell;
use std::collections::HashMap;
use std::time::Duration;
use std::sync::Arc;
use tide::data::NUM_STATS;
use tide::map::TerrainMap;
use tide::proto::*;
use tide::rng::SplitMix64;
use tide::sim::FightParams;
use tide::terrain::WORLD;
use tide::core::HotspotPath;


pub const TICK_HZ: u32 = 20;
pub const TICK: Duration = Duration::from_millis(50);
pub(super) const AOI: f32 = 150.0;
pub(super) const AOI_KEEP: f32 = 155.0;

/// Research experiments (research/INDEX.md): runtime-tunable knobs, swept via env.
/// TIDE_SURVEY_EVERY: full AOI survey every N ticks per viewer (1 = stock behavior).
/// TIDE_KEEP_R: radius at which a seen player leaves view (150 or 155; stock 155).
/// TIDE_SPAWN: "uniform" = whole-map layer-0 spawns (stock "beach" = coastline strip).
pub(super) fn survey_every() -> u32 {
    static V: std::sync::OnceLock<u32> = std::sync::OnceLock::new();
    *V.get_or_init(|| std::env::var("TIDE_SURVEY_EVERY").ok().and_then(|s| s.parse().ok()).unwrap_or(4).clamp(1, 8))
}
pub(super) fn keep_r() -> f32 {
    static V: std::sync::OnceLock<f32> = std::sync::OnceLock::new();
    *V.get_or_init(|| std::env::var("TIDE_KEEP_R").ok().and_then(|s| s.parse().ok()).unwrap_or(AOI).clamp(AOI, AOI_KEEP))
}
pub(super) fn spawn_uniform() -> bool {
    static V: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *V.get_or_init(|| std::env::var("TIDE_SPAWN").map(|s| s != "beach").unwrap_or(true))
}
/// Exp 0010: rebase the tick schedule when this many ticks behind (stock 20
/// = 1 s, matches the original hopelessly-behind reset). Lower = drop the
/// catch-up backlog instead of bursting stale ticks. Default 2 (measured
/// neutral locally; insurance against official-box tail spirals). Bot tick
/// latency is relative to a best-observed schedule, so a rebase offset is
/// absorbed rather than poisoning p95.
pub(super) fn rebase_ticks() -> u32 {
    static V: std::sync::OnceLock<u32> = std::sync::OnceLock::new();
    *V.get_or_init(|| std::env::var("TIDE_REBASE_TICKS").ok().and_then(|s| s.parse().ok()).unwrap_or(2).clamp(1, 1000))
}
/// Exp 0010: when behind, shed cosmetic work (minimap density rebuild).
/// Default on; TIDE_SHED=0 disables.
pub(super) fn shed_on() -> bool {
    static V: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *V.get_or_init(|| std::env::var("TIDE_SHED").map(|s| s != "0").unwrap_or(true))
}
/// Exp 0011: send bobber entries only on cast (state change) / enter, not on
/// every send. The client keeps the last offset per player, so this is
/// lossless for humans and bots alike. Default on; TIDE_BOBBER_GATE=0
/// restores the stock every-send rule.
pub(super) fn bobber_gate() -> bool {
    static V: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *V.get_or_init(|| std::env::var("TIDE_BOBBER_GATE").map(|s| s != "0").unwrap_or(true))
}
pub(super) const NEAR: f32 = 50.0;
pub(super) const FAR_EVERY: u32 = 4;
pub(super) const CELL: f32 = 25.0;
pub(super) const GRID: usize = (WORLD / CELL) as usize; // 400
// Each row of cells is scanned only across the width of the AOI_KEEP circle
// at that row's nearest edge, so the scanned area hugs the circle.
pub(super) const STOCK_CELL: f64 = 100.0;
pub(super) const STOCK_GRID: usize = 100;
pub(super) const DENSITY: usize = 32;
pub(super) const NONE: u32 = u32::MAX;

#[derive(Clone)]
#[allow(dead_code)]
pub(crate) struct Cast {
    pub(crate) bx: f32,
    pub(crate) by: f32,
    pub(crate) zone: u8,
    pub(crate) species: u16,
    pub(crate) wh: u32,
    pub(crate) band: u8,
    pub(crate) difficulty: f64,
    pub(crate) frenzy: bool,
    pub(crate) stock_cell: usize,
    pub(crate) window_ms: u32,
    pub(crate) phase: u8, // ACT_WAITING / ACT_BITING / ACT_FIGHTING
    pub(crate) nibbles: [u32; 2],
    pub(crate) nib_count: u8,
    pub(crate) nib_sent: u8,
    pub(crate) bite_tick: u32,
    pub(crate) hook_until: u32,
    pub(crate) deadline: u32,
    pub(crate) seed: u32,
    pub(crate) params: Option<FightParams>,
    pub(crate) fight_start: u32,
}

pub(crate) struct Player {
    pub(crate) conn: u32,
    pub(crate) shared: Peer,
    pub(crate) cents: u64,
    /// core USE's own ledger: the sum of every USE reward (never spent; docs/CORE.md -> USE)
    pub(crate) use_total: u64,
    pub(crate) boat_level: u8,
    pub(crate) stats: [f64; NUM_STATS],
    pub(crate) eff: [f64; NUM_STATS],
    pub(crate) boxes_bought: [u32; 3],
    pub(crate) since_epic: [u32; 3],
    pub(crate) since_leg: [u32; 3],
    pub(crate) pending_box: Option<(u8, [(u8, u8, f64); 3])>,
    pub(crate) cooler: Vec<(u16, u32, u64)>,
    pub(crate) dex_mask: u32,
    pub(crate) best_wh: Vec<u32>,
    pub(crate) dir: (f32, f32),
    pub(crate) cast: Option<Cast>,
    pub(crate) chat_ready: u32,
    /// tick of the last accepted USE (core action)
    pub(crate) last_use: Option<u32>,
}

#[derive(Default)]
pub struct View {
    pub vis: Vec<(u32, u32)>, // (slot, id) visible last tick
    pub vis_new: Vec<(u32, u32)>,
    pub out: Vec<u8>,
    pub unrel: Vec<u8>,  // UDP only: STATE + TICK_END, sent unreliably
    pub events: Vec<u8>, // self events produced during the sim phase
}

pub struct Grid {
    /// Phase 2.2 dirty-cell counting sort: only cells in `dirty` (occupied
    /// last tick) are touched; `cell_off` is a dirty-only prefix sum, so
    /// there is no 160k-cell zero/prefix pass per tick.
    pub cells: Vec<CellMeta>, // per-cell metadata (len GRID*GRID), one cache line cluster
    pub slot_cell: Vec<u32>,  // per slot: its cell this tick
    pub dirty: Vec<u32>,      // cells with count > 0 this tick, ascending
    pub gen: u32,              // current encode generation (wrapping)
    pub items: Vec<u32>,      // slot per grid-order index k
    // Payloads in contiguous grid order, indexed directly by k: a cell scan
    // reads memory sequentially (L1-prefetchable) instead of gathering
    // `world.recs[slot]` randomly.
    pub px: Vec<f32>,
    pub py: Vec<f32>,
    pub gid: Vec<u32>, // player id
    pub fl: Vec<u8>,   // FL_* flags for this tick
    pub rec: Vec<[u8; STATE_RECORD]>, // packed STATE record per k
    pub slot_to_grid: Vec<u32>,       // per slot: its grid-order index k
    /// (slot, x, y) of players who chatted this tick; empty in bot runs.
    /// (slot, x, y, cell), sorted ascending by cell each tick.
    pub chat_speakers: Vec<(usize, f32, f32, u32)>,
    /// Alive players with a bobber in the water this tick.
    pub active_bobbers: usize,
}

/// LEAVE ids per frame over UDP (one frame must fit a datagram).
pub(super) const LEAVE_UDP_IDS: usize = 300;

pub(super) const FL_CHANGED: u8 = 1; // state byte changed: send to every viewer this tick
pub(super) const FL_BOB: u8 = 2; // bobber in the water (bob[q] != (0,0) this tick)
pub(super) const FL_DUE: u8 = 4; // this player's 5 Hz far-ring turn

/// Per-cell counting-sort metadata packed in one struct so count /
/// prefix / scatter / scan touch a single cache line per cell instead
/// of three separate arrays (Phase 2.2 measured: 11k dirty cells).
#[derive(Clone, Copy, Default)]
pub struct CellMeta {
    pub len: u32,    // players in cell (valid iff gen == Grid::gen)
    pub off: u32,    // start index into payload arrays (valid for dirty cells)
    pub cursor: u32, // scatter scratch: off, then advances to off+len
    pub gen: u32,    // encode generation that last counted this cell
}

impl CellMeta {
    #[inline]
    pub fn count(&self, gen: u32) -> u32 {
        if self.gen == gen { self.len } else { 0 }
    }
}

impl Grid {
    pub(crate) fn new() -> Self {
        let cells = GRID * GRID;
        Grid {
            cells: vec![CellMeta::default(); cells],
            slot_cell: Vec::new(),
            dirty: Vec::new(),
            gen: 0,
            items: Vec::new(),
            px: Vec::new(),
            py: Vec::new(),
            gid: Vec::new(),
            fl: Vec::new(),
            rec: Vec::new(),
            slot_to_grid: Vec::new(),
            chat_speakers: Vec::new(),
            active_bobbers: 0,
        }
    }
}

#[inline]
pub(super) fn cell_xy(x: f32, y: f32) -> (usize, usize) {
    // Reciprocal multiplication instead of division (hot: every player
    // per tick in encode_and_grid, every viewer scan in build_view).
    // Multiplication by a positive constant is monotonic in IEEE
    //754, and every caller uses this one function, so assignment and
    // scan ranges stay consistent at cell boundaries.
    let inv = 1.0 / CELL;
    let cx = ((x * inv) as usize).min(GRID - 1);
    let cy = ((y * inv) as usize).min(GRID - 1);
    (cx, cy)
}

pub(crate) struct ZoneFrenzy {
    pub(crate) active: Option<(f32, f32, u32)>,
    pub(crate) next_start: u32,
}

pub struct World {
    pub tick: u32,
    pub(crate) rng: SplitMix64,
    // hot arrays, indexed by slot
    pub alive: Vec<bool>,
    pub ids: Vec<u32>,
    pub xs: Vec<f32>,
    pub ys: Vec<f32>,
    pub states: Vec<u8>,
    pub(crate) prev_states: Vec<u8>,
    pub bob: Vec<(i8, i8)>,
    pub(crate) next_event: Vec<u32>,
    pub move_seq: Vec<u32>,
    pub names: Vec<String>,
    pub(crate) boat_lv: Vec<u8>,
    /// core terrain layer (Tidepool: 0 on foot, 1 in a boat)
    pub layers: Vec<u8>,
    pub dirs: Vec<(f32, f32)>, // movement direction (hot copy of Player::dir)
    pub chat_idx: Vec<u32>,
    pub(crate) changed: Vec<bool>,
    // cold
    pub(crate) players: Vec<Option<Player>>,
    pub views: Vec<View>,
    pub free: Vec<usize>,
    pub next_id: u32,
    pub(crate) conn_slot: HashMap<u32, usize>,
    pub(crate) pending: HashMap<u32, (Peer, u32)>,
    // world
    /// core terrain: which layers may stand in each cell (data/tidepool_terrain.txt)
    pub map: TerrainMap,
    /// cells allowing layer 0 (for guaranteed-legal uniform spawns, exp 0006)
    pub spawn_cells: Vec<u32>,
    pub grid: Grid,
    pub(crate) stock: Vec<f32>,
    pub big: HotspotPath, // the core hotspot; Tidepool's Big Frenzy
    pub big_k: u64,
    pub(crate) zone_frenzy: [ZoneFrenzy; 2],
    pub(crate) server_best: Vec<u32>,
    pub chats: Vec<String>,
    pub bcast: Vec<u8>,
    pub(crate) world_dirty: bool,
    pub(crate) last_world: Vec<u8>,
    pub(crate) online: usize,
    /// clients speak UDP (STATE/TICK_END go out unreliably)
    pub udp: bool,
    /// Exp 0010: set by the tick loop when the previous tick finished late;
    /// simulate() skips cosmetic work (minimap rebuild) while set.
    pub(crate) shed_now: bool,
}

thread_local! {
    pub(super) static TL: RefCell<Tl> = RefCell::new(Tl::default());
}

#[derive(Default)]
pub struct Tl {
    // per slot: (generation << 32) | player id, so one read tells whether
    // this exact player was visible last tick (a reused slot can't match)
    pub stamp: Vec<u64>,
    pub gen: u32,
    /// Grid-order indices k into `grid.rec` (contiguous STATE copies).
    pub sends: Vec<u32>,
    pub enters: Vec<u32>,
    pub chat_from: Vec<u32>,
    pub bobs: Vec<(u32, (i8, i8))>,
}

/// Bobber entries per S_BOBBERS frame (keeps a frame inside one datagram).
pub(super) const BOBBERS_MAX: usize = 200;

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
    pub bob: &'a [(i8, i8)],
    pub grid: &'a Grid,
    pub bcast: &'a Arc<Vec<u8>>,
    pub udp: bool,
}
