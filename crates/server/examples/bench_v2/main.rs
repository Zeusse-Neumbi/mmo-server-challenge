//! `bench_v2` pack mode (Bench v2 B2, issue #81).
//!
//! Calls the shared production fanout core from B1 (`World::
//! bench_fanout_with_sink`, exact ≤64-viewer work units) with a pack-only sink
//! built on the production `Packer`. No sockets, no copied scheduler or packer.
//! The deterministic workload/scenario module is shared verbatim with the
//! historical `bench_fanout` so content-parity evidence compares the same
//! population and kinematics through the two fanout loops.

mod cli;
mod metrics;
mod sink;

#[allow(clippy::too_many_arguments, clippy::type_complexity, clippy::ptr_arg)]
#[path = "../bench_fanout/scenario.rs"]
mod scenario;

use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Instant;

use tide::core::HotspotPath;
use tide::map::TerrainMap;
use tide::rng::SplitMix64;
use tide_server::game::World;

use cli::parse_args;
use metrics::{host, Data, Report};
use scenario::{apply_converge_jump, apply_jump, churn_step, seed_population, should_jump, think_step};
use sink::PackSink;

fn ms(d: std::time::Duration) -> f64 {
    d.as_secs_f64() * 1000.0
}

fn main() {
    let cfg = parse_args();
    let a = &cfg.args;
    rayon::ThreadPoolBuilder::new()
        .num_threads(a.workers)
        .thread_name(|i| format!("bench-{i}"))
        .build_global()
        .expect("rayon pool");

    let map: TerrainMap = if a.terrain == "none" {
        TerrainMap::open()
    } else {
        match TerrainMap::load(&a.terrain) {
            Ok(m) => m,
            Err(e) => {
                eprintln!("terrain: {e}");
                std::process::exit(1);
            }
        }
    };
    let bench_map = map.clone();
    let legal_cells: Vec<u32> = bench_map.cells.iter().enumerate().filter(|(_, c)| **c & 1 == 1).map(|(i, _)| i as u32).collect();

    let mut world = World::new_seeded(a.seed, map);
    world.udp = true;
    let mut rng = SplitMix64(a.seed ^ 0xB34D_C0DE_1234_5678);
    let mut path = HotspotPath::new(a.seed, &bench_map);
    let (mut bots, mut churn_slots, mut spots, mut conn) =
        seed_population(a, &mut world, &bench_map, &legal_cells, &mut rng, &path);
    let mut seqs: Vec<AtomicU32> = (0..world.alive.len()).map(|_| AtomicU32::new(1)).collect();
    let mut churn_cursor = 0usize;

    let mut sim_ms: Vec<f64> = Vec::new();
    let mut grid_ms: Vec<f64> = Vec::new();
    let mut fan_ms: Vec<f64> = Vec::new();
    let mut tot_ms: Vec<f64> = Vec::new();
    let mut scan_worker_ms: Vec<f64> = Vec::new();
    let mut pack_worker_ms: Vec<f64> = Vec::new();
    let mut tick_payload: Vec<u64> = Vec::new();
    let mut tick_wire: Vec<u64> = Vec::new();
    let mut tick_dgrams: Vec<u64> = Vec::new();
    let mut tick_neigh_avg: Vec<f64> = Vec::new();
    let (mut max_neigh, mut enters, mut leaves) = (0u32, 0u64, 0u64);

    for iter in 0..a.warmup + a.ticks {
        let warm = iter < a.warmup;
        let m_idx = if warm { None } else { Some(iter - a.warmup) };
        let tick_no = world.tick;

        // Keep the bench mirror on the world's hotspot schedule (simulate also
        // advances it during warmup), then apply the scenario's jumps.
        while path.k < world.big_k {
            path.advance(&bench_map);
            spots.push((path.x as f32, path.y as f32));
        }
        let jump = should_jump(&a.scenario, m_idx, a.ticks);
        if jump && a.scenario == "converge" {
            apply_converge_jump(&mut world, &mut bots, &bench_map, &mut path, &mut spots);
        } else if jump {
            apply_jump(&mut world, &mut bots, &bench_map, &mut rng, &mut path, &mut spots);
        }
        let cur_spot = spots[path.k as usize];

        churn_step(&mut world, &mut bots, &mut churn_slots, &mut churn_cursor, &bench_map, &legal_cells, &mut rng, &mut conn, tick_no);
        if seqs.len() < world.alive.len() {
            seqs.resize_with(world.alive.len(), || AtomicU32::new(1));
        }
        think_step(&mut world, &mut bots, &bench_map, &legal_cells, &mut rng, cur_spot, jump, a.scenario == "converge", tick_no);

        // Timed server tick: simulate + grid/encode + production fanout core.
        let t0 = Instant::now();
        world.simulate();
        let t1 = Instant::now();
        world.encode_and_grid();
        let t2 = Instant::now();
        let sk = PackSink::new(&seqs);
        world.bench_fanout_with_sink(&sk);
        let t3 = Instant::now();
        world.end_tick();

        if !warm {
            let st = &sk.st;
            let viewers = st.viewers.load(Ordering::Relaxed).max(1) as f64;
            let phase_ms = |ns: u64, n: u64| ns as f64 / 1e6 * viewers / n.max(1) as f64;
            sim_ms.push(ms(t1 - t0));
            grid_ms.push(ms(t2 - t1));
            fan_ms.push(ms(t3 - t2));
            tot_ms.push(ms(t3 - t0));
            scan_worker_ms.push(phase_ms(st.scan_ns.load(Ordering::Relaxed), st.scan_n.load(Ordering::Relaxed)));
            pack_worker_ms.push(phase_ms(st.pack_ns.load(Ordering::Relaxed), st.pack_n.load(Ordering::Relaxed)));
            tick_payload.push(st.payload.load(Ordering::Relaxed));
            tick_wire.push(st.wire.load(Ordering::Relaxed));
            tick_dgrams.push(st.segs.load(Ordering::Relaxed));
            tick_neigh_avg.push(st.neigh.load(Ordering::Relaxed) as f64 / viewers);
            max_neigh = max_neigh.max(st.neigh_max.load(Ordering::Relaxed));
            enters += st.enters.load(Ordering::Relaxed);
            leaves += st.leaves.load(Ordering::Relaxed);
        }
    }

    let report = Report::new(&cfg, &Data {
        sim: &sim_ms,
        grid: &grid_ms,
        fan: &fan_ms,
        tot: &tot_ms,
        scan: &scan_worker_ms,
        pack: &pack_worker_ms,
        payload: &tick_payload,
        wire: &tick_wire,
        dgrams: &tick_dgrams,
        neigh_avg: &tick_neigh_avg,
        neigh_max: max_neigh,
        enters,
        leaves,
    });
    let h = host();
    let json = report.json(&h);
    if let Some(p) = &cfg.out {
        std::fs::write(p, &json).unwrap_or_else(|e| {
            eprintln!("write {p}: {e}");
            std::process::exit(1);
        });
    }
    if a.json {
        println!("{json}");
    } else {
        report.human(&h);
        println!("json={}", cfg.out.as_deref().unwrap_or("stdout(--json)"));
    }
}
