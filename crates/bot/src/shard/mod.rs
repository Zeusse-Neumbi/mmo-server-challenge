//! One shard = one thread with its own mio loop and its own bots. Bots in a
//! shard share a clock and know each other's true positions and inputs, so
//! they cross-check what the server tells them about each other.
//!
//! The bots speak only the core contract (docs/CORE.md): HELLO, MOVE, USE,
//! LAYER in; WELCOME, STATE, LEAVE, INFO, RESULT, HOTSPOT, TICK_END, REJECT out.
//! Extension opcodes (0xA0..=0xFF) are ignored.
//!
//! Everything a server sends is treated as untrusted: out-of-range values are
//! protocol violations (counted, fail the run) and never crash the bot.
mod bot;
mod check;
mod engine;
mod handle;
mod helpers;
mod net;
mod step;
mod tick;

pub use engine::run;

use crate::metrics::M;
use crate::nav::Nav;
use mio::net::{TcpStream, UdpSocket};
use mio::Poll;
use std::collections::VecDeque;
use std::hash::{BuildHasherDefault, Hasher};
use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tide::core::HotspotPath;
use tide::rng::SplitMix64;
use tide::udp::ClientConn;

// Shared by the shard submodules (they glob-import this module).
pub(crate) use crate::metrics::C;
pub(crate) use crate::nav::Step;
pub(crate) use mio::{Events, Interest, Token};
pub(crate) use std::collections::HashMap;
pub(crate) use std::io::{ErrorKind, Read, Write};
pub(crate) use std::sync::atomic::Ordering;
pub(crate) use tide::core::{core, step_terrain, unit_dir};
pub(crate) use tide::map::{Field, TerrainMap, FAR, MAX_LAYERS};
pub(crate) use tide::proto::*;

// ------------------------------------------------------------ fast int map

#[derive(Default)]
pub struct IdHasher(u64);
impl Hasher for IdHasher {
    fn finish(&self) -> u64 {
        self.0
    }
    fn write(&mut self, b: &[u8]) {
        for &x in b {
            self.0 = (self.0 ^ x as u64).wrapping_mul(0x100_0000_01B3);
        }
    }
    fn write_u32(&mut self, i: u32) {
        self.0 = (i as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15);
    }
    fn write_u64(&mut self, i: u64) {
        self.0 = i.wrapping_mul(0x9E37_79B9_7F4A_7C15);
    }
}
type IdMap<K, V> = HashMap<K, V, BuildHasherDefault<IdHasher>>;

// ------------------------------------------------------------ config

pub struct ShardCfg {
    pub id: usize,
    pub addrs: Vec<SocketAddr>,
    pub seed: u64,
    pub bot_seed: u64,
    pub target: Arc<AtomicUsize>,
    pub out: Arc<Mutex<M>>,
    pub beat: Arc<AtomicU64>,
    pub stop: Arc<AtomicBool>,
    pub churn_per_min: f64,
    pub connect_per_sec: usize,
    pub udp: bool,
    /// the terrain map and the shared flow fields
    pub nav: Arc<Nav>,
    /// every player id currently held by a bot, across all shards (ids must be unique server-wide)
    pub ids: Arc<Mutex<std::collections::HashSet<u32>>>,
}

/// A bot's connection: a TCP stream, or a UDP socket plus the client side of
/// the UDP protocol (which turns datagrams back into an ordered frame stream).
enum Net {
    Tcp(TcpStream),
    Udp(UdpSocket, Box<ClientConn>),
}

const HIST: usize = 64;
/// How long to wait for an answer (RESULT, REJECT) before counting it missing.
const REPLY: Duration = Duration::from_secs(2);

#[derive(Clone, Copy, PartialEq)]
enum Role {
    /// walks between random points
    Wanderer,
    /// crowds the hotspot and runs when it moves
    Swarmer,
    /// mostly stands still and USEs
    User,
}

#[derive(Default, Clone, Copy)]
struct Seen {
    base: u32,
    mask: u64,
}

/// A LAYER we sent and are waiting on.
#[derive(Clone, Copy)]
struct LayerReq {
    layer: u8,
    /// last tick we (re)sent it
    tick: u32,
    at: Instant,
    /// deliberately illegal: must be rejected
    probe: bool,
    /// for a probe: the REJECT reason it must get (16 not allowed here, 17 locked)
    want: u8,
}

/// A USE we sent and are waiting on.
struct PendingUse {
    seq: u32,
    at: Instant,
    tick: u32,
    /// sent before the cooldown ran out: must be rejected
    probe: bool,
}

struct Bot {
    net: Net,
    connected: bool,
    rbuf: Vec<u8>,
    wbuf: Vec<u8>,
    wpos: usize,
    hello_at: Instant,
    welcomed: bool,
    welcomed_at: Instant,
    welcome_tick: u32,
    login_counted: bool,
    last_rx: Instant,
    id: u32,
    rng: SplitMix64,
    role: Role,
    // truth
    x: f32,
    y: f32,
    last_tick: u32,
    have_tick: bool,
    /// best-observed tick schedule, as a rotating window minimum (survives clock drift)
    est_cur: f64,
    est_prev: f64,
    est_rot: u32,
    hist: [(u32, f32, f32); HIST],
    seen: IdMap<u32, Seen>,
    hotspot_k: Option<u64>,
    // movement
    move_seq: u32,
    move_sent_tick: u32,
    prev_ack: u32,
    dir: (f32, f32),
    move_pend: VecDeque<(u32, Instant)>,
    target: Option<(f32, f32)>,
    pause_until: Instant,
    /// last tick our position changed (or we set off): for stuck detection
    moved_tick: u32,
    // terrain
    layer: u8,
    layer_pend: Option<LayerReq>,
    layer_seq: u32,
    layer_probe_at: Instant,
    /// a wanderer that first walks to a cell allowing a locked layer and asks for it
    lock_tester: bool,
    /// a lock tester standing on its cell: the next LAYER probe is the locked one
    lock_ready: bool,
    /// next point on the current flow-field leg
    goal: Option<(f32, f32)>,
    /// wanderer: waypoint index (usize::MAX = pick one), arrival slack in cells
    wp: usize,
    slack: u16,
    /// chaser: hotspot period being chased
    hot_k: u64,
    // USE
    use_seq: u32,
    use_pend: VecDeque<PendingUse>,
    /// USEs given up on after REPLY (already counted unanswered): a RESULT for one is late, not a protocol error
    use_expired: VecDeque<u32>,
    next_use: Instant,
    last_result: Option<Instant>,
    probe_at: Instant,
    balance: u64,
}

struct Shard {
    cfg: ShardCfg,
    t0: Instant,
    poll: Poll,
    bots: Vec<Option<Bot>>,
    free: Vec<usize>,
    by_id: IdMap<u32, usize>,
    m: M,
    rng: SplitMix64,
    path: HotspotPath,
    spots: Vec<(f32, f32)>,
    max_tick: u32,
    vis_cursor: u32,
    pchecks: Vec<(usize, u32, u32, u32, f32, f32)>, // observer slot, target id, tick, observer id, x, y
    rec_counter: u32,
    connect_queue: VecDeque<Instant>,
    last_pop: Instant,
    /// hotspot period whose crowd we last sampled
    chase_sampled: u64,
}
