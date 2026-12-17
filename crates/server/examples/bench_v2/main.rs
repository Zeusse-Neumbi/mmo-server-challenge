//! `bench_v2` (Bench v2 B2/B4, #81/#83): the B1 shared production fanout core
//! (exact ≤64-viewer work units) with either a pack-only sink over the
//! production `Packer` (`--mode pack`) or the production `send_tick`/Tx inline
//! queue plus `flush_workers` barrier over real loopback UDP/GSO sockets
//! (`--mode inline-send`). No copied scheduler or packer. The deterministic
//! workload is shared verbatim with the historical `bench_fanout`.

mod cli;
mod metrics;
mod paced;
mod seeds;
mod sender_bench;
mod sink;
mod workload;

#[allow(clippy::too_many_arguments, clippy::type_complexity, clippy::ptr_arg)]
#[path = "../bench_fanout/scenario.rs"]
mod scenario;

use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, Instant};

use tide::core::HotspotPath;
use tide::map::TerrainMap;
use tide::rng::SplitMix64;
use tide_server::game::pacing::{Pace, TickPacer};
#[cfg(target_os = "linux")]
use tide_server::game::{deadline_timespec, mono_timespec, sleep_until_abs};
use tide_server::game::World;
use tide_server::net::NetStats;
use tide_server::udp::{bench_send, bench_support, flush_workers};

use cli::parse_args;
use metrics::{host, Data, Full};
use scenario::{apply_converge_jump, apply_jump, churn_step, seed_population, should_jump, think_step};
use sink::{FullSendSink, FullStats, PackSink};
use workload::{Rates, Workload};

fn ms(d: std::time::Duration) -> f64 { d.as_secs_f64() * 1000.0 }

/// One measured full-send tick.
struct FullTick {
    full: f64, fanout: f64, flush: f64, barrier: f64,
    session: f64, pack: f64, queue: f64, send: f64, scan: f64,
    calls: u64, messages: u64, segments: u64, attempted: u64, sent: u64, dropped: u64, errors: u64,
    tx_drops: u64, slow_kicks: u64, truncated: u64,
    queued: u64, neigh: u64, neigh_max: u32, viewers: u64, enters: u64, leaves: u64,
}

fn main() {
    let cfg = parse_args();
    if cfg.seeds.len() > 1 {
        seeds::run_multi(&cfg);
        return;
    }
    let a = &cfg.args;
    let full = a.mode == "inline-send";
    rayon::ThreadPoolBuilder::new().num_threads(a.workers).thread_name(|i| format!("bench-{i}")).build_global().expect("rayon pool");

    let map: TerrainMap = if a.terrain == "none" { TerrainMap::open() } else {
        TerrainMap::load(&a.terrain).unwrap_or_else(|e| { eprintln!("terrain: {e}"); std::process::exit(1) })
    };
    let bench_map = map.clone();
    let legal_cells: Vec<u32> = bench_map.cells.iter().enumerate().filter(|(_, c)| **c & 1 == 1).map(|(i, _)| i as u32).collect();
    let mut world = World::new_seeded(a.seed, map);
    world.udp = true;
    let mut rng = SplitMix64(a.seed ^ 0xB34D_C0DE_1234_5678);
    let mut path = HotspotPath::new(a.seed, &bench_map);
    let (mut bots, mut churn_slots, mut spots, mut conn) = seed_population(a, &mut world, &bench_map, &legal_cells, &mut rng, &path);
    let legacy = cfg.workload == "legacy";
    let rates = if legacy { Rates::default() } else { Rates::preset(cfg.workload_preset()).unwrap_or_default() };
    let mut wl = Workload::new(a.seed, rates, &bots, bench_map.clone());
    let mut seqs: Vec<AtomicU32> = (0..world.alive.len()).map(|_| AtomicU32::new(1)).collect();
    let mut churn_cursor = 0usize;

    // Full-send backend: production port sockets (no RX threads), one discard
    // sink drained by a helper thread, and a production Session per viewer
    // slot. Slots are reused by churn, so `players + churn headroom` covers
    // every slot `fanout` can hand us.
    let net = NetStats::default();
    let mut ports = None;
    let mut discard = None;
    let mut sessions = Vec::new();
    if full {
        ports = Some(sender_bench::Ports::install(cfg.ports).unwrap_or_else(|e| { eprintln!("loopback ports: {e}"); std::process::exit(1) }));
        discard = Some(sender_bench::DiscardSink::bind(32 << 20).unwrap_or_else(|e| { eprintln!("discard sink: {e}"); std::process::exit(1) }));
        let addr = discard.as_ref().unwrap().addr();
        let n = world.alive.len() + a.players / 5 + 64;
        sessions = (0..n).map(|v| bench_support::new_session(v as u32 + 1, addr, v % cfg.ports)).collect();
    }

    let (mut sim_ms, mut grid_ms, mut fan_ms, mut tot_ms) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    let (mut scan_worker_ms, mut pack_worker_ms) = (Vec::new(), Vec::new());
    let (mut tick_payload, mut tick_wire, mut tick_dgrams, mut tick_neigh_avg) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    let mut input_series: Vec<f64> = Vec::new();
    let (mut max_neigh, mut enters, mut leaves) = (0u32, 0u64, 0u64);
    // Full-send series and totals.
    let (mut f_full, mut f_fanout, mut f_flush, mut f_barrier) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    let (mut f_session, mut f_pack, mut f_queue, mut f_send) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    let (mut t_calls, mut t_messages, mut t_segments, mut t_attempted, mut t_sent, mut t_dropped) = (0u64, 0u64, 0u64, 0u64, 0u64, 0u64);
    let (mut t_tx_drops, mut t_slow, mut t_trunc, mut t_acked, mut t_errors) = (0u64, 0u64, 0u64, 0u64, 0u64);
    let (mut t_neigh, mut t_viewers, mut t_enters, mut t_leaves) = (0u64, 0u64, 0u64, 0u64);
    let mut t_neigh_max = 0u32;

    // Real-wall pacing (B10): production absolute-deadline schedule starts at
    // the first measured tick; warmup stays an unpaced setup phase.
    let pace_start = Instant::now();
    #[cfg(target_os = "linux")]
    let mut pace_mono0: Option<libc::timespec> = None;
    let mut pacer: Option<TickPacer> = None;
    let pace_cap = Duration::from_secs(cfg.pace_cap_s);
    let mut paced_ticks: Vec<paced::PacedTick> = Vec::new();
    let mut paced_origin: Option<Instant> = None;
    let mut pace_stopped: Option<&'static str> = None;

    for iter in 0..a.warmup + a.ticks {
        let iter_start = Instant::now();
        let warm = iter < a.warmup;
        // Start pacing at the first measured tick, sampling the monotonic base
        // at the same instant so absolute deadlines never inherit warmup drift.
        if cfg.paced && !warm && pacer.is_none() {
            paced_origin = Some(iter_start);
            pacer = Some(TickPacer::production(iter_start));
            #[cfg(target_os = "linux")]
            { pace_mono0 = Some(mono_timespec()); }
        }
        let m_idx = if warm { None } else { Some(iter - a.warmup) };
        let tick_no = world.tick;
        if iter == a.warmup {
            wl.reset_stats();
        }
        // Keep the bench mirror on the world's hotspot schedule (simulate also
        // advances it during warmup), then apply the scenario's jumps.
        while path.k < world.big_k { path.advance(&bench_map); spots.push((path.x as f32, path.y as f32)); }
        let jump = if a.scenario == "hold" {
            m_idx.is_some_and(|mi| mi % cfg.period_ticks == 0)
        } else {
            should_jump(&a.scenario, m_idx, a.ticks)
        };
        let converge = matches!(a.scenario.as_str(), "converge" | "hold");
        if jump && converge {
            apply_converge_jump(&mut world, &mut bots, &bench_map, &mut path, &mut spots);
        } else if jump {
            apply_jump(&mut world, &mut bots, &bench_map, &mut rng, &mut path, &mut spots);
        }
        let cur_spot = spots[path.k as usize];
        churn_step(&mut world, &mut bots, &mut churn_slots, &mut churn_cursor, &bench_map, &legal_cells, &mut rng, &mut conn, tick_no);
        if seqs.len() < world.alive.len() { seqs.resize_with(world.alive.len(), || AtomicU32::new(1)); }
        think_step(&mut world, &mut bots, &bench_map, &legal_cells, &mut rng, cur_spot, jump, converge, tick_no, legacy);

        // Timed server tick: input/actions + simulate + grid/encode + fanout.
        let t0 = Instant::now();
        let i0 = Instant::now();
        if !legacy {
            wl.tick(&mut world, &bots, tick_no, cur_spot, path.k);
        }
        let input_ms = ms(i0.elapsed());
        world.simulate();
        let t1 = Instant::now();
        world.encode_and_grid();
        let t2 = Instant::now();
        if full && !legacy {
            wl.ack(&sessions, world.alive.len(), tick_no);
        }
        let mut pack_tick = None;
        let mut full_tick: Option<FullTick> = None;
        let fan_end;
        if full {
            let b0 = bench_send();
            let (d0, k0, tr0) = (
                net.tx_drops.load(Ordering::Relaxed),
                net.slow_kicks.load(Ordering::Relaxed),
                net.pack_truncated.load(Ordering::Relaxed),
            );
            let sk = FullSendSink { sessions: &sessions, net: &net, st: FullStats::default() };
            let tf0 = Instant::now();
            world.bench_fanout_with_sink(&sk);
            let tf1 = Instant::now();
            let bf = bench_send();
            flush_workers(&net);
            let tf2 = Instant::now();
            let b1 = bench_send();
            let acked: u64 = if legacy {
                sessions.iter().map(|s| bench_support::ack_all(s) as u64).sum()
            } else {
                0
            };
            fan_end = tf2;
            if !warm {
                let d = |x: u64, y: u64| y.saturating_sub(x);
                let flush_ms = ms(tf2 - tf1);
                let flush_send_ms = d(bf.send_ns, b1.send_ns) as f64 / 1e6;
                let nv = sk.st.viewers.load(Ordering::Relaxed);
                let scan_ms = {
                    let ns = sk.st.scan_ns.load(Ordering::Relaxed);
                    let n = sk.st.scan_n.load(Ordering::Relaxed);
                    ns as f64 / 1e6 * nv.max(1) as f64 / n.max(1) as f64
                };
                let f = FullTick {
                    full: ms(tf2 - tf0), fanout: ms(tf1 - tf0), flush: flush_ms,
                    barrier: (flush_ms - flush_send_ms).max(0.0), scan: scan_ms,
                    session: d(b0.session_ns, b1.session_ns) as f64 / 1e6,
                    pack: d(b0.pack_ns, b1.pack_ns) as f64 / 1e6,
                    queue: d(b0.queue_ns, b1.queue_ns) as f64 / 1e6,
                    send: d(b0.send_ns, b1.send_ns) as f64 / 1e6,
                    calls: d(b0.calls, b1.calls), messages: d(b0.messages, b1.messages),
                    segments: d(b0.segments, b1.segments), attempted: d(b0.attempted, b1.attempted),
                    sent: d(b0.sent, b1.sent), dropped: d(b0.dropped, b1.dropped),
                    errors: d(b0.errors, b1.errors),
                    tx_drops: d(d0, net.tx_drops.load(Ordering::Relaxed)),
                    slow_kicks: d(k0, net.slow_kicks.load(Ordering::Relaxed)),
                    truncated: d(tr0, net.pack_truncated.load(Ordering::Relaxed)),
                    queued: sk.st.queued.load(Ordering::Relaxed),
                    neigh: sk.st.neigh.load(Ordering::Relaxed), neigh_max: sk.st.neigh_max.load(Ordering::Relaxed),
                    viewers: sk.st.viewers.load(Ordering::Relaxed),
                    enters: sk.st.enters.load(Ordering::Relaxed), leaves: sk.st.leaves.load(Ordering::Relaxed),
                };
                t_acked += acked;
                full_tick = Some(f);
            }
        } else {
            let sk = PackSink::new(&seqs);
            world.bench_fanout_with_sink(&sk);
            fan_end = Instant::now();
            if !warm {
                pack_tick = Some((
                    ms(fan_end - t2), sk.st.payload.load(Ordering::Relaxed), sk.st.wire.load(Ordering::Relaxed),
                    sk.st.segs.load(Ordering::Relaxed), sk.st.neigh.load(Ordering::Relaxed), sk.st.neigh_max.load(Ordering::Relaxed),
                    sk.st.viewers.load(Ordering::Relaxed), sk.st.enters.load(Ordering::Relaxed), sk.st.leaves.load(Ordering::Relaxed),
                    sk.st.scan_ns.load(Ordering::Relaxed), sk.st.scan_n.load(Ordering::Relaxed),
                    sk.st.pack_ns.load(Ordering::Relaxed), sk.st.pack_n.load(Ordering::Relaxed),
                ));
            }
        }
        world.end_tick();
        let cur_fan = full_tick.as_ref().map(|f| f.full).unwrap_or(0.0);
        let cur_wire = full_tick.as_ref().map(|f| f.queued + 28 * f.segments).unwrap_or(0);

        if !warm {
            input_series.push(if legacy { 0.0 } else { input_ms });
            sim_ms.push(ms(t1 - t0));
            grid_ms.push(ms(t2 - t1));
            tot_ms.push(ms(fan_end - t0));
            let viewers = |n: u64| n.max(1) as f64;
            if let Some(p) = pack_tick {
                let (fan, payload, wire, segs, neigh, nmax, nv, en, lv, scan_ns, scan_n, pack_ns, pack_n) = p;
                let phase_ms = |ns: u64, n: u64| ns as f64 / 1e6 * viewers(nv) / n.max(1) as f64;
                fan_ms.push(fan);
                scan_worker_ms.push(phase_ms(scan_ns, scan_n));
                pack_worker_ms.push(phase_ms(pack_ns, pack_n));
                tick_payload.push(payload);
                tick_wire.push(wire);
                tick_dgrams.push(segs);
                tick_neigh_avg.push(neigh as f64 / viewers(nv));
                max_neigh = max_neigh.max(nmax);
                enters += en;
                leaves += lv;
            }
            if let Some(f) = full_tick {
                f_full.push(f.full); f_fanout.push(f.fanout); f_flush.push(f.flush); f_barrier.push(f.barrier);
                f_session.push(f.session); f_pack.push(f.pack); f_queue.push(f.queue); f_send.push(f.send);
                t_calls += f.calls; t_messages += f.messages; t_segments += f.segments;
                t_attempted += f.attempted; t_sent += f.sent; t_dropped += f.dropped; t_errors += f.errors;
                t_tx_drops += f.tx_drops; t_slow += f.slow_kicks; t_trunc += f.truncated;
                t_neigh += f.neigh; t_viewers += f.viewers; t_enters += f.enters; t_leaves += f.leaves;
                t_neigh_max = t_neigh_max.max(f.neigh_max);
                // Content series shared with pack mode for parity comparison.
                fan_ms.push(f.full);
                scan_worker_ms.push(f.scan);
                pack_worker_ms.push(f.pack);
                tick_payload.push(f.queued);
                tick_wire.push(f.queued + 28 * f.segments);
                tick_dgrams.push(f.segments);
                tick_neigh_avg.push(f.neigh as f64 / viewers(f.viewers));
                max_neigh = max_neigh.max(f.neigh_max);
                enters += f.enters;
                leaves += f.leaves;
            }
        }

        if !warm && cfg.paced {
            let origin = paced_origin.unwrap();
            let p = pacer.as_mut().unwrap();
            let work_end = Instant::now();
            let (late, rebased) = match p.advance(work_end) {
                Pace::OnTime { deadline } => {
                    #[cfg(target_os = "linux")]
                    sleep_until_abs(&deadline_timespec(pace_mono0.unwrap(), origin, deadline));
                    #[cfg(not(target_os = "linux"))]
                    std::thread::sleep(deadline.saturating_duration_since(Instant::now()));
                    (false, false)
                }
                Pace::Late { rebased } => (true, rebased),
            };
            paced_ticks.push(paced::PacedTick {
                end_ms: ms(work_end - origin), tick_ms: ms(Instant::now() - iter_start),
                work_ms: ms(work_end - iter_start), fan_ms: cur_fan, wire: cur_wire, late, rebased,
            });
            if pace_start.elapsed() > pace_cap {
                pace_stopped = Some("cap");
                break;
            }
        }
    }

    let full_data = if full {
        let (sink_dgrams, sink_bytes) = discard.as_mut().unwrap().finish();
        let fin = bench_send();
        let p = ports.as_ref().unwrap();
        let sink_rcvbuf = discard.as_ref().unwrap().recv_buf();
        let sink_missing = fin.segments.saturating_sub(sink_dgrams);
        let mut invalid = Vec::new();
        if t_dropped > 0 { invalid.push(format!("sender dropped {} segments", t_dropped)); }
        if t_tx_drops > 0 { invalid.push(format!("tx_drops {}", t_tx_drops)); }
        if t_slow > 0 { invalid.push(format!("slow_kicks {}", t_slow)); }
        if t_trunc > 0 { invalid.push(format!("pack_truncated {}", t_trunc)); }
        if t_errors > 0 { invalid.push(format!("send errors {}", t_errors)); }
        let valid = invalid.is_empty();
        Some(Full {
            full: &f_full, fanout: &f_fanout, flush: &f_flush, barrier: &f_barrier,
            session: &f_session, pack: &f_pack, queue: &f_queue, send: &f_send,
            calls: t_calls, messages: t_messages, segments: t_segments, attempted: t_attempted,
            sent: t_sent, dropped: t_dropped, errors: t_errors, tx_drops: t_tx_drops, slow_kicks: t_slow,
            truncated: t_trunc, neigh: t_neigh, neigh_max: t_neigh_max, viewers: t_viewers,
            enters: t_enters, leaves: t_leaves, ports: cfg.ports,
            sndbuf: p.sndbuf(), rcvbuf: p.rcvbuf(), sink_rcvbuf, sink_dgrams, sink_bytes,
            sink_missing, sessions: sessions.len(), acked: if legacy { t_acked } else { wl.stats.acked },
            reliable_depth: wl.stats.depth_max, reliable_resends: wl.stats.resends,
            valid, invalid_reason: if valid { None } else { Some(invalid.join("; ")) },
        })
    } else { None };

    let paced_run = pacer.is_some().then(|| paced::PacedRun {
        ticks: &paced_ticks,
        elapsed_ms: paced_origin.map(|o| ms(o.elapsed())).unwrap_or(0.0),
        stopped: pace_stopped,
    });
    let data = Data {
        sim: &sim_ms, grid: &grid_ms, fan: &fan_ms, tot: &tot_ms, scan: &scan_worker_ms, pack: &pack_worker_ms,
        payload: &tick_payload, wire: &tick_wire, dgrams: &tick_dgrams, neigh_avg: &tick_neigh_avg,
        neigh_max: max_neigh, enters, leaves, full: full_data.as_ref(), paced: paced_run.as_ref(),
        periods: cfg.periods, period_ticks: cfg.period_ticks, converge_window: cfg.converge_window,
        input: &input_series, workload: &wl.stats,
    };
    metrics::emit(&cfg, &data, &host());
}
