//! Deterministic synthetic fan-out benchmark (Step 01, plan section 1.2).
//!
//! Drives the exact production hot path (`World::simulate`,
//! `World::encode_and_grid`, parallel `game::build_view`, and
//! `udp::Packer` into `DGRAM_MAX` GSO segments) at official crowd density.
//! No sockets except in `--mode send-null`.
//!
//! Modules: `cli` (flags), `scenario` (bots/kinematics), `metrics`
//! (stats, wire accounting, output). This file is the entry point,
//! counting-allocator wrapper, tick loop, and worker orchestration.

mod cli;
mod metrics;
mod scenario;

use rayon::prelude::*;
use std::cell::RefCell;
use std::sync::Arc;
use std::time::Instant;
use tide::core::HotspotPath;
use tide::map::TerrainMap;
use tide::rng::SplitMix64;
use tide::udp::{split_frames, DGRAM_MAX};
use tide_server::game::{build_view, FanCtx, Tl, World};
use tide_server::udp::{chunk_broadcast, Packer};

use cli::parse_args;
use metrics::{build_report, count_frames, cpu_wire};
use scenario::{apply_jump, churn_step, seed_population, should_jump, think_step};

// ------------------------------------------------------------ counting allocator

#[cfg(feature = "count-allocs")]
mod counting {
    use std::alloc::{GlobalAlloc, Layout, System};
    use std::sync::atomic::{AtomicU64, Ordering};

    pub static ALLOCS: AtomicU64 = AtomicU64::new(0);
    pub static BYTES: AtomicU64 = AtomicU64::new(0);

    pub struct CountingAlloc;
    unsafe impl GlobalAlloc for CountingAlloc {
        #[inline]
        unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
            ALLOCS.fetch_add(1, Ordering::Relaxed);
            BYTES.fetch_add(layout.size() as u64, Ordering::Relaxed);
            unsafe { System.alloc(layout) }
        }
        #[inline]
        unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
            unsafe { System.dealloc(ptr, layout) }
        }
    }
    #[global_allocator]
    static GLOBAL: CountingAlloc = CountingAlloc;

    pub fn reset() {
        ALLOCS.store(0, Ordering::Relaxed);
        BYTES.store(0, Ordering::Relaxed);
    }
    pub fn snapshot() -> (u64, u64) {
        (ALLOCS.load(Ordering::Relaxed), BYTES.load(Ordering::Relaxed))
    }
}

thread_local! {
    static BENCH_TL: RefCell<Tl> = RefCell::new(Tl::default());
}

// ------------------------------------------------------------ main

fn main() {
    let args = parse_args();

    rayon::ThreadPoolBuilder::new()
        .num_threads(args.workers)
        .thread_name(|i| format!("bench-{i}"))
        .build_global()
        .expect("rayon pool");

    let map: TerrainMap = if args.terrain == "none" {
        TerrainMap::open()
    } else {
        match TerrainMap::load(&args.terrain) {
            Ok(m) => m,
            Err(e) => {
                eprintln!("terrain: {e}");
                std::process::exit(1);
            }
        }
    };
    let bench_map = map.clone();
    let legal_cells: Vec<u32> = bench_map.cells.iter().enumerate().filter(|(_, c)| **c & 1 == 1).map(|(i, _)| i as u32).collect();

    // Deterministic: seed every world RNG stream from --seed (production
    // World::new keeps its wall-clock mixing).
    let mut world = World::new_seeded(args.seed, map);
    world.udp = true;

    let mut rng = SplitMix64(args.seed ^ 0xB3_4D_C0DE_1234_5678);
    let mut path = HotspotPath::new(args.seed, &bench_map);
    let (mut bots, mut churn_slots, mut spots, mut conn) =
        seed_population(&args, &mut world, &bench_map, &legal_cells, &mut rng, &path);

    let null_sock = if args.mode == "send-null" {
        Some(std::net::UdpSocket::bind("127.0.0.1:0").expect("null socket"))
    } else {
        None
    };
    let discard: std::net::SocketAddr = "127.0.0.1:9".parse().unwrap();

    let mut seqs: Vec<u32> = vec![1; world.alive.len()];
    let mut pack_bufs: Vec<Vec<u8>> = vec![Vec::new(); world.alive.len()];

    let mut sim_ms: Vec<f64> = Vec::new();
    let mut grid_ms: Vec<f64> = Vec::new();
    let mut fan_ms: Vec<f64> = Vec::new();
    let mut tot_ms: Vec<f64> = Vec::new();
    let mut tick_wire: Vec<u64> = Vec::new();
    let mut tick_dgrams: Vec<u64> = Vec::new();
    let mut tick_neigh_avg: Vec<f64> = Vec::new();
    let mut max_neigh: u32 = 0;
    let mut enters_tot: u64 = 0;
    let mut leaves_tot: u64 = 0;
    #[allow(unused_mut)]
    let (mut alloc_tot, mut alloc_bytes_tot) = (0u64, 0u64);
    let mut churn_cursor: usize = 0;

    let total_iters = args.warmup + args.ticks;
    for iter in 0..total_iters {
        let warm = iter < args.warmup;
        let m_idx = if warm { None } else { Some(iter - args.warmup) };
        let tick_no = world.tick;

        // Keep the bench mirror in sync with the world's hotspot schedule:
        // simulate() advances world.big on its own period boundary (also
        // during warmup), which the mirror must follow even in `steady`.
        while path.k < world.big_k {
            path.advance(&bench_map);
            spots.push((path.x as f32, path.y as f32));
        }
        // Scenario hotspot jumps (bench mirror path + world's active hotspot).
        let jump = should_jump(&args.scenario, m_idx, args.ticks);
        if jump {
            apply_jump(&mut world, &mut bots, &bench_map, &mut rng, &mut path, &mut spots);
        }
        let cur_spot = spots[path.k as usize];

        // ---- bot think: churn + directions/actions, untimed server work ----
        churn_step(&mut world, &mut bots, &mut churn_slots, &mut churn_cursor, &bench_map, &legal_cells, &mut rng, &mut conn, tick_no);
        // Ensure per-slot bench vectors cover any reused/grown slot.
        if seqs.len() < world.alive.len() {
            seqs.resize(world.alive.len(), 1);
            pack_bufs.resize_with(world.alive.len(), Vec::new);
        }
        think_step(&mut world, &mut bots, &bench_map, &legal_cells, &mut rng, cur_spot, jump, tick_no);

        // ---- timed server tick ----
        #[cfg(feature = "count-allocs")]
        counting::reset();
        let t0 = Instant::now();
        world.simulate();
        let t1 = Instant::now();
        world.encode_and_grid();
        let t2 = Instant::now();

        let bcast_arc = Arc::new(std::mem::take(&mut world.bcast));
        let bchunks = if args.mode == "cpu" { Vec::new() } else { chunk_broadcast(&bcast_arc) };
        let ctx = FanCtx {
            tick: tick_no,
            alive: &world.alive,
            ids: &world.ids,
            xs: &world.xs,
            ys: &world.ys,
            states: &world.states,
            layers: &world.layers,
            move_seq: &world.move_seq,
            names: &world.names,
            chat_idx: &world.chat_idx,
            chats: &world.chats,
            recs: &world.recs,
            bob: &world.bob,
            grid: &world.grid,
            bcast: &bcast_arc,
            udp: true,
        };
        world
            .views
            .par_iter_mut()
            .enumerate()
            .with_min_len(64)
            .for_each(|(v, view)| {
                if !ctx.alive[v] {
                    return;
                }
                BENCH_TL.with(|tl| build_view(v, view, &ctx, &mut tl.borrow_mut()));
            });

        let mut wire: u64 = 0;
        let mut dgrams: u64 = 0;
        let mut enters: u64 = 0;
        let mut leaves: u64 = 0;
        let mut neigh_sum: u64 = 0;
        let mut neigh_n: u64 = 0;
        let mut neigh_max_tick: u32 = 0;

        if args.mode == "cpu" {
            for slot in 0..world.views.len() {
                if !world.alive[slot] {
                    continue;
                }
                let view = &mut world.views[slot];
                let (e, l) = count_frames(&view.out);
                enters += e;
                leaves += l;
                let nv = view.vis.len() as u32;
                neigh_sum += nv as u64;
                neigh_n += 1;
                neigh_max_tick = neigh_max_tick.max(nv);
                let (w, dg) = cpu_wire(&view.events, &view.out, &view.unrel, bcast_arc.len());
                wire += w;
                dgrams += dg;
                view.events.clear();
                view.out.clear();
                view.unrel.clear();
            }
        } else {
            // Pack in parallel (production send_tick runs inside the
            // parallel viewer closure): per-slot seq/buffer state is
            // disjoint via zip, totals are reduced after the workers join.
            if seqs.len() < world.views.len() {
                seqs.resize(world.views.len(), 1);
                pack_bufs.resize_with(world.views.len(), Vec::new);
            }
            let alive_snap = &world.alive;
            let ids_snap = &world.ids;
            // Reduce in parallel: no per-player results container may be
            // allocated inside the measured (count-allocs) window.
            let (w_tot, dg_tot, e_tot, l_tot, ns_tot, nn_tot, nm_tot) = world
                .views
                .par_iter_mut()
                .zip(seqs.par_iter_mut())
                .zip(pack_bufs.par_iter_mut())
                .enumerate()
                .with_min_len(64)
                .map(|(slot, ((view, seq_slot), buf_slot))| {
                    if !alive_snap[slot] {
                        return (0, 0, 0, 0, 0, 0, 0);
                    }
                    let (e, l) = count_frames(&view.out);
                    let nv = view.vis.len() as u32;
                    // Reliable-queue copies, mirroring send_tick's
                    // Body::Own(c.to_vec()): the alloc baseline must
                    // include these per-frame copies (the queue/ack
                    // machinery itself has no syscall-free bench sink).
                    let mut ev_owned: Vec<Vec<u8>> = Vec::new();
                    split_frames(&view.events, |c| ev_owned.push(c.to_vec()));
                    let mut out_owned: Vec<Vec<u8>> = Vec::new();
                    split_frames(&view.out, |c| out_owned.push(c.to_vec()));
                    let mut seq = *seq_slot;
                    let id = ids_snap[slot];
                    let mut buf = std::mem::take(buf_slot);
                    buf.clear();
                    let mut pk = Packer::new(buf, (id, 1, tick_no, seq));
                    for c in &ev_owned { pk.rel(seq, c); seq += 1; }
                    for chunk in &bchunks { pk.rel(seq, chunk); seq += 1; }
                    for c in &out_owned { pk.rel(seq, c); seq += 1; }
                    pk.unrel(&view.unrel);
                    let (buf, segs) = pk.finish();
                    let w = buf.len() as u64 + (segs as u64) * 28; // +28 IPv4/UDP header per datagram
                    *seq_slot = seq;
                    if let Some(sock) = &null_sock {
                        for chunk in buf.chunks(DGRAM_MAX) {
                            let _ = sock.send_to(chunk, discard);
                        }
                    }
                    *buf_slot = buf;
                    view.events.clear();
                    view.out.clear();
                    view.unrel.clear();
                    (w, segs as u64, e, l, nv as u64, 1, nv)
                })
                .reduce(
                    || (0, 0, 0, 0, 0, 0, 0),
                    |a, b| (a.0 + b.0, a.1 + b.1, a.2 + b.2, a.3 + b.3, a.4 + b.4, a.5 + b.5, a.6.max(b.6)),
                );
            wire += w_tot;
            dgrams += dg_tot;
            enters += e_tot;
            leaves += l_tot;
            neigh_sum += ns_tot;
            neigh_n += nn_tot;
            neigh_max_tick = neigh_max_tick.max(nm_tot);
        }
        world.end_tick();
        let t3 = Instant::now();

        #[cfg(feature = "count-allocs")]
        {
            let (a, b) = counting::snapshot();
            if !warm {
                alloc_tot += a;
                alloc_bytes_tot += b;
            }
        }
        #[cfg(not(feature = "count-allocs"))]
        { let _ = (&alloc_tot, &alloc_bytes_tot); }

        if !warm {
            sim_ms.push((t1 - t0).as_secs_f64() * 1000.0);
            grid_ms.push((t2 - t1).as_secs_f64() * 1000.0);
            fan_ms.push((t3 - t2).as_secs_f64() * 1000.0);
            tot_ms.push((t3 - t0).as_secs_f64() * 1000.0);
            tick_wire.push(wire);
            tick_dgrams.push(dgrams);
            tick_neigh_avg.push(if neigh_n > 0 { neigh_sum as f64 / neigh_n as f64 } else { 0.0 });
            max_neigh = max_neigh.max(neigh_max_tick);
            enters_tot += enters;
            leaves_tot += leaves;
        }
    }

    // ------------------------------------------------------------ metrics
    #[cfg(feature = "count-allocs")]
    let ticks_f = args.ticks.max(1) as f64;
    #[cfg(feature = "count-allocs")]
    let (allocs_pt, alloc_bytes_pt): (Option<u64>, Option<u64>) = (
        Some((alloc_tot as f64 / ticks_f).round() as u64),
        Some((alloc_bytes_tot as f64 / ticks_f).round() as u64),
    );
    #[cfg(not(feature = "count-allocs"))]
    let (allocs_pt, alloc_bytes_pt): (Option<u64>, Option<u64>) = (None, None);

    let report = build_report(
        &args, &sim_ms, &grid_ms, &fan_ms, &tot_ms,
        &tick_wire, &tick_dgrams, &tick_neigh_avg, max_neigh,
        enters_tot, leaves_tot, allocs_pt, alloc_bytes_pt,
    );
    if args.json {
        report.print_json(&args);
    } else {
        report.print_human(&args);
    }
}
