//! Schema v3 JSON + concise human output for `bench_v2` pack mode (B2).
//! Percentiles, modeled late/5 s windows and RSS/rusage are shared verbatim
//! with the historical `bench_fanout` metrics module (path include, no copy).

use std::collections::HashSet;

use crate::cli::Config;
use tide::core::core;

#[allow(dead_code, clippy::too_many_arguments)]
#[path = "../bench_fanout/metrics.rs"]
mod legacy;

pub use legacy::{esc, fnum, model_late_windows, rss_mib, rusage, stats_ms, Window5s};

pub struct Host {
    pub cpu: String, pub cores: usize, pub logical: usize, pub physical: usize, pub smt: bool,
    pub governor: String, pub freq_mhz: f64, pub freq_max_mhz: f64, pub load1: f64,
    pub temp_c: Option<f64>, pub kernel: String, pub arch: String,
}

fn read(path: &str) -> Option<String> { std::fs::read_to_string(path).ok().map(|s| s.trim().to_string()) }

fn khz_mhz(path: &str) -> f64 { read(path).and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0) / 1000.0 }

/// CPUs this process may run on, from `/proc/self/status` `Cpus_allowed_list`
/// (the same mask `sched_getaffinity` returns: cgroup cpusets and taskset/pinning
/// are honored). `None` when the field is unavailable, so callers fall back to
/// `available_parallelism`.
fn allowed_cpus() -> Option<HashSet<usize>> {
    let text = std::fs::read_to_string("/proc/self/status").ok()?;
    let list = text.lines().find_map(|l| l.strip_prefix("Cpus_allowed_list:"))?;
    parse_cpu_list(list)
}

/// Parse a `Cpus_allowed_list` value (`0-3`, `0,2-3,7`).
fn parse_cpu_list(list: &str) -> Option<HashSet<usize>> {
    let mut cpus = HashSet::new();
    for part in list.split(',') {
        let part = part.trim();
        if part.is_empty() { continue; }
        match part.split_once('-') {
            Some((lo, hi)) => {
                let (lo, hi) = (lo.parse::<usize>().ok()?, hi.parse::<usize>().ok()?);
                cpus.extend(lo..=hi);
            }
            None => { cpus.insert(part.parse::<usize>().ok()?); }
        }
    }
    (!cpus.is_empty()).then_some(cpus)
}

/// Unique (physical id, core id) pairs among the allowed processors; `None`
/// when affinity or the ids are unavailable (then logical cores are the estimate).
fn physical_cores() -> Option<usize> {
    let text = std::fs::read_to_string("/proc/cpuinfo").ok()?;
    physical_cores_from(&text, &allowed_cpus()?)
}

/// Pure parser: count only processors in the process CPU mask, so SMT siblings
/// outside a pinned/cgroup set are not counted and physical cannot exceed the
/// logical budget for that mask.
fn physical_cores_from(text: &str, allowed: &HashSet<usize>) -> Option<usize> {
    let mut ids = HashSet::new();
    let mut processor = None;
    let mut phys = String::new();
    for line in text.lines() {
        let Some((k, v)) = line.split_once(':') else { continue };
        match k.trim() {
            "processor" => { processor = v.trim().parse::<usize>().ok(); phys.clear(); }
            "physical id" => phys = v.trim().to_string(),
            "core id" if !phys.is_empty() && processor.is_some_and(|p| allowed.contains(&p)) => {
                ids.insert((phys.clone(), v.trim().to_string()));
            }
            _ => {}
        }
    }
    (!ids.is_empty()).then_some(ids.len())
}

/// Effective `(physical, smt)` from the quota-capped logical budget and the
/// affinity-masked physical count. `available_parallelism` honors cgroup
/// `cpu.max` while the CPU mask does not, so clamp: `physical <= logical`
/// always and `smt` describes the effective budget, not raw topology.
fn effective_topology(logical: usize, physical: Option<usize>) -> (usize, bool) {
    let physical = physical.unwrap_or(logical).min(logical);
    (physical, logical > physical)
}

pub fn host() -> Host {
    let cpu = std::fs::read_to_string("/proc/cpuinfo").ok()
        .and_then(|t| t.lines().find(|l| l.starts_with("model name")).map(|l| l.split(':').nth(1).unwrap_or("").trim().to_string()))
        .unwrap_or_default();
    let par = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(0);
    let (physical, smt) = effective_topology(par, physical_cores());
    Host {
        cpu, cores: par, logical: par, physical, smt,
        governor: read("/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor").unwrap_or_default(),
        freq_mhz: khz_mhz("/sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq"),
        freq_max_mhz: khz_mhz("/sys/devices/system/cpu/cpu0/cpufreq/scaling_max_freq"),
        load1: read("/proc/loadavg").and_then(|v| v.split_whitespace().next()?.parse().ok()).unwrap_or(0.0),
        temp_c: read("/sys/class/thermal/thermal_zone0/temp").and_then(|v| v.parse::<f64>().ok()).map(|v| v / 1000.0),
        kernel: read("/proc/sys/kernel/osrelease").unwrap_or_default(),
        arch: std::env::consts::ARCH.to_string(),
    }
}

/// Wall time expressed in core-milliseconds: `wall_ms * active_threads`.
pub fn normalized_wall_ms(wall_ms: f64, threads: usize) -> f64 {
    if threads == 0 { 0.0 } else { wall_ms * threads as f64 }
}

/// Parallel efficiency of the measured fanout scope:
/// `sum_phase_worker_ms / (fanout_wall_ms * active_compute_threads)`.
/// `*_worker_ms` are sampled-and-extrapolated worker sums (not wall), so the
/// value is an estimate and can exceed 1 under sampling noise; it is a
/// topology-aware secondary metric, never a replacement for wall time.
pub fn parallel_efficiency(work_ms: f64, wall_ms: f64, threads: usize) -> f64 {
    let denom = normalized_wall_ms(wall_ms, threads);
    if denom > 0.0 { work_ms / denom } else { 0.0 }
}

pub fn git_sha() -> String {
    std::process::Command::new("git").args(["rev-parse", "--short", "HEAD"]).output().ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .unwrap_or_default()
}

pub struct Data<'a> {
    pub sim: &'a [f64], pub grid: &'a [f64], pub fan: &'a [f64], pub tot: &'a [f64],
    pub scan: &'a [f64], pub pack: &'a [f64],
    pub payload: &'a [u64], pub wire: &'a [u64], pub dgrams: &'a [u64],
    pub neigh_avg: &'a [f64], pub neigh_max: u32, pub enters: u64, pub leaves: u64,
    pub full: Option<&'a Full<'a>>,
}

/// Full-send mode fields (B4): real kernel send path plus phase split.
pub struct Full<'a> {
    pub full: &'a [f64], pub fanout: &'a [f64], pub flush: &'a [f64], pub barrier: &'a [f64],
    pub session: &'a [f64], pub pack: &'a [f64], pub queue: &'a [f64], pub send: &'a [f64],
    pub calls: u64, pub messages: u64, pub segments: u64, pub attempted: u64, pub sent: u64,
    pub dropped: u64, pub errors: u64, pub tx_drops: u64, pub slow_kicks: u64, pub truncated: u64,
    pub neigh: u64, pub neigh_max: u32, pub viewers: u64, pub enters: u64, pub leaves: u64,
    pub ports: usize, pub sndbuf: (usize, usize), pub rcvbuf: (usize, usize),
    pub sink_rcvbuf: (usize, usize), pub sink_dgrams: u64, pub sink_bytes: u64,
    pub sink_missing: u64, pub sessions: usize, pub acked: u64,
    pub valid: bool, pub invalid_reason: Option<String>,
}

fn avg(v: &[f64]) -> f64 { if v.is_empty() { 0.0 } else { v.iter().sum::<f64>() / v.len() as f64 } }
fn peak(v: &[f64]) -> f64 { v.iter().cloned().fold(0.0f64, f64::max) }
fn median(v: Vec<f64>) -> f64 { stats_ms(&v).0 }
fn per(v: &[u64], nd: f64, hz: f64) -> Vec<f64> { v.iter().map(|b| *b as f64 / nd * hz).collect() }

pub fn emit(cfg: &Config, d: &Data<'_>, h: &Host) {
    let json = render(cfg, d, h);
    if let Some(p) = &cfg.out {
        std::fs::write(p, &json).unwrap_or_else(|e| { eprintln!("write {p}: {e}"); std::process::exit(1); });
    }
    if cfg.args.json {
        println!("{json}");
    } else {
        human(cfg, d, h);
        println!("json={}", cfg.out.as_deref().unwrap_or("stdout(--json)"));
    }
}

pub fn render(cfg: &Config, d: &Data<'_>, h: &Host) -> String {
    let a = &cfg.args;
    let topo = &cfg.topo;
    let work_worker_ms: f64 = d.scan.iter().chain(d.pack.iter()).sum::<f64>()
        + d.full.map(|f| f.send.iter().sum::<f64>()).unwrap_or(0.0);
    let fanout_wall_ms: f64 = d.fan.iter().sum();
    let norm_wall_ms = normalized_wall_ms(fanout_wall_ms, topo.active_threads);
    let efficiency = parallel_efficiency(work_worker_ms, fanout_wall_ms, topo.active_threads);
    let next_step = if topo.next_step.is_empty() { "null".to_string() } else { format!("\"{}\"", esc(&topo.next_step)) };
    let (nd, hz) = (a.players.max(1) as f64, core().world.tick_hz as f64);
    let (payload, wire, dgrams) = (per(d.payload, nd, hz), per(d.wire, nd, hz), per(d.dgrams, nd, hz));
    let tick_ms = if hz > 0.0 { 1000.0 / hz } else { 50.0 };
    let modeled = model_late_windows(d.tot, d.fan, &wire, tick_ms);
    let w = &modeled.windows;
    let worked: Vec<&Window5s> = w.iter().filter(|x| x.ticks > 0).collect();
    let (sim, grid, tot, scan) = (stats_ms(d.sim), stats_ms(d.grid), stats_ms(d.tot), stats_ms(d.scan));
    let zero = (0.0, 0.0, 0.0, 0.0);
    let (mode, gate, pack_s, full_s, flush_s, send_s, extra) = match d.full {
        None => ("pack", "pack-local", stats_ms(d.pack), stats_ms(d.fan), zero, zero, String::new()),
        Some(f) => ("inline-send", "full-send-local", stats_ms(f.pack), stats_ms(f.full), stats_ms(f.flush), stats_ms(f.send), full_extra(f)),
    };
    let arr = |v: Vec<String>| v.join(",");
    let host = format!("{{\"cpu\":\"{}\",\"cores\":{},\"logical\":{},\"physical\":{},\"smt\":{},\"governor\":\"{}\",\"freq_mhz\":{},\"freq_max_mhz\":{},\"load1\":{},\"temp_c\":{},\"kernel\":\"{}\",\"arch\":\"{}\"}}",
        esc(&h.cpu), h.cores, h.logical, h.physical, h.smt, esc(&h.governor), fnum(h.freq_mhz), fnum(h.freq_max_mhz),
        fnum(h.load1), h.temp_c.map(fnum).unwrap_or_else(|| "null".into()), esc(&h.kernel), esc(&h.arch));
    let (ru, rss) = (rusage(), rss_mib());
    let (sent, messages, calls, drops, errors, slow) = match d.full {
        None => (0, 0, 0, 0, 0, 0),
        Some(f) => (f.sent, f.messages, f.calls, f.dropped, f.errors, f.slow_kicks),
    };
    format!(
        "{{\"schema\":3,\"bench\":\"bench_v2\",\"mode\":\"{}\",\"profile\":\"{}\",\"status\":\"ok\",\"valid\":true,\"invalid_reason\":null,\"gate_scope\":\"{}\",\"screening\":true,\"workload_version\":\"b2-legacy-workload-v1\",\"calibration\":\"screening\",\"host\":{},\"workers\":{},\"senders\":{},\"rx_threads\":{},\"active_threads\":{},\"total_threads\":{},\"core_budget\":\"{}\",\"oversubscribed\":{},\"topology_limited\":{},\"next_step\":{},\"players\":{},\"ticks\":{},\"warmup\":{},\"scenario\":\"{}\",\"seed\":{},\"seeds\":[{}],\"periods\":1,\"terrain\":\"{}\",\"git_sha\":\"{}\",\"build_flags\":\"{}\",\
\"sim_ms_p50\":{},\"sim_ms_p95\":{},\"sim_ms_p99\":{},\"sim_ms_max\":{},\"grid_ms_p50\":{},\"grid_ms_p95\":{},\"grid_ms_p99\":{},\"grid_ms_max\":{},\"fanout_pack_ms_p50\":{},\"fanout_pack_ms_p95\":{},\"fanout_pack_ms_p99\":{},\"fanout_pack_ms_max\":{},\"fanout_full_ms_p50\":{},\"fanout_full_ms_p95\":{},\"fanout_full_ms_p99\":{},\"fanout_full_ms_max\":{},\"flush_worker_ms_p50\":{},\"flush_worker_ms_p95\":{},\"flush_worker_ms_p99\":{},\"flush_worker_ms_max\":{},\"total_tick_ms_p50\":{},\"total_tick_ms_p95\":{},\"total_tick_ms_p99\":{},\"total_tick_ms_max\":{},\
\"scan_worker_ms_p50\":{},\"scan_worker_ms_p95\":{},\"scan_worker_ms_p99\":{},\"scan_worker_ms_max\":{},\"pack_worker_ms_p50\":{},\"pack_worker_ms_p95\":{},\"pack_worker_ms_p99\":{},\"pack_worker_ms_max\":{},\"send_worker_ms_p50\":{},\"send_worker_ms_p95\":{},\"send_worker_ms_p99\":{},\"send_worker_ms_max\":{},\"phase_sample_every\":{},\
\"avg_payload_bytes_per_player_s\":{},\"peak_payload_bytes_per_player_s\":{},\"avg_wire_bytes_per_player_s\":{},\"peak_wire_bytes_per_player_s\":{},\"avg_dgrams_per_player_s\":{},\"peak_dgrams_per_player_s\":{},\"avg_neighbors\":{},\"max_neighbors\":{},\"enters_per_tick\":{},\"leaves_per_tick\":{},\
\"segments\":{},\"payload_bytes\":{},\"wire_bytes\":{},\"bytes_sent\":{},\"messages\":{},\"send_calls\":{},\"drops\":{},\"send_errors\":{},\"queue_high_water\":0,\"backpressure\":0,\"slow_kicks\":{},\"spins\":0,\
\"late_ticks_total\":{},\"window5s_count\":{},\"window5s_late_ticks_max\":{},\"window5s_peak_fanout_ms_max\":{},\"window5s_peak_fanout_ms_median\":{},\"window5s_mean_fanout_ms_median\":{},\"window5s_peak_bytes_per_player_s_max\":{},\"window5s_mean_bytes_per_player_s_median\":{},\"window5s_late_ticks\":[{}],\"window5s_peak_fanout_ms\":[{}],\"window5s_mean_fanout_ms\":[{}],\"window5s_peak_bytes_per_player_s\":[{}],\"window5s_mean_bytes_per_player_s\":[{}],\
\"work_worker_ms\":{},\"fanout_wall_ms\":{},\"normalized_wall_ms\":{},\"parallel_efficiency\":{},\"efficiency_formula\":\"sum_phase_worker_ms/(fanout_wall_ms*active_threads)\",\"rss_mib\":{},\"allocs_per_tick\":null,\"rusage_user_ms\":{},\"rusage_sys_ms\":{},\"rusage_minor_faults\":{},\"rusage_vol_ctx_sw\":{},\"rusage_invol_ctx_sw\":{}{}}}",
        mode, esc(&cfg.profile), gate, host, topo.workers, topo.senders, topo.rx_threads, topo.active_threads,
        topo.total_threads, esc(&topo.core_budget), topo.oversubscribed, topo.topology_limited, next_step, a.players, a.ticks, a.warmup, esc(&a.scenario), a.seed, a.seed,
        esc(&a.terrain), esc(&git_sha()), esc(&std::env::var("RUSTFLAGS").unwrap_or_default()),
        fnum(sim.0), fnum(sim.1), fnum(sim.2), fnum(sim.3), fnum(grid.0), fnum(grid.1), fnum(grid.2), fnum(grid.3),
        fnum(pack_s.0), fnum(pack_s.1), fnum(pack_s.2), fnum(pack_s.3), fnum(full_s.0), fnum(full_s.1), fnum(full_s.2), fnum(full_s.3),
        fnum(flush_s.0), fnum(flush_s.1), fnum(flush_s.2), fnum(flush_s.3),
        fnum(tot.0), fnum(tot.1), fnum(tot.2), fnum(tot.3),
        fnum(scan.0), fnum(scan.1), fnum(scan.2), fnum(scan.3), fnum(pack_s.0), fnum(pack_s.1), fnum(pack_s.2), fnum(pack_s.3),
        fnum(send_s.0), fnum(send_s.1), fnum(send_s.2), fnum(send_s.3),
        crate::sink::SAMPLE_EVERY,
        fnum(avg(&payload)), fnum(peak(&payload)), fnum(avg(&wire)), fnum(peak(&wire)), fnum(avg(&dgrams)), fnum(peak(&dgrams)),
        fnum(avg(d.neigh_avg)), d.neigh_max, fnum(d.enters as f64 / a.ticks.max(1) as f64), fnum(d.leaves as f64 / a.ticks.max(1) as f64),
        d.dgrams.iter().sum::<u64>(), d.payload.iter().sum::<u64>(), d.wire.iter().sum::<u64>(),
        sent, messages, calls, drops, errors, slow,
        modeled.late_total, w.len(), w.iter().map(|x| x.late_ticks).max().unwrap_or(0),
        fnum(peak(&worked.iter().map(|x| x.peak_fanout_ms).collect::<Vec<_>>())),
        fnum(median(worked.iter().map(|x| x.peak_fanout_ms).collect())),
        fnum(median(worked.iter().map(|x| x.mean_fanout_ms).collect())),
        fnum(peak(&worked.iter().map(|x| x.peak_bytes_per_player_s).collect::<Vec<_>>())),
        fnum(median(worked.iter().map(|x| x.mean_bytes_per_player_s).collect())),
        arr(w.iter().map(|x| x.late_ticks.to_string()).collect()), arr(w.iter().map(|x| fnum(x.peak_fanout_ms)).collect()),
        arr(w.iter().map(|x| fnum(x.mean_fanout_ms)).collect()), arr(w.iter().map(|x| fnum(x.peak_bytes_per_player_s)).collect()),
        arr(w.iter().map(|x| fnum(x.mean_bytes_per_player_s)).collect()),
        fnum(work_worker_ms), fnum(fanout_wall_ms), fnum(norm_wall_ms), fnum(efficiency),
        fnum(rss), fnum(ru.0), fnum(ru.1), ru.2, ru.3, ru.4, extra
    )
}

/// Mode-specific schema-v3 tail for full-send runs.
fn full_extra(f: &Full<'_>) -> String {
    let (b, se, q) = (stats_ms(f.barrier), stats_ms(f.session), stats_ms(f.queue));
    let mut e = String::new();
    let mut push = |k: &str, v: String| e.push_str(&format!(",\"{k}\":{v}"));
    push("barrier_ms_p50", fnum(b.0));
    push("barrier_ms_p95", fnum(b.1));
    push("barrier_ms_p99", fnum(b.2));
    push("barrier_ms_max", fnum(b.3));
    push("session_worker_ms_p50", fnum(se.0));
    push("queue_worker_ms_p50", fnum(q.0));
    push("fanout_phase_ms_p50", fnum(stats_ms(f.fanout).0));
    push("avg_neighbors_full", fnum(if f.viewers == 0 { 0.0 } else { f.neigh as f64 / f.viewers as f64 }));
    push("max_neighbors_full", f.neigh_max.to_string());
    push("enters_full", f.enters.to_string());
    push("leaves_full", f.leaves.to_string());
    push("bytes_attempted", f.attempted.to_string());
    push("tx_drops", f.tx_drops.to_string());
    push("pack_truncated", f.truncated.to_string());
    push("ports", f.ports.to_string());
    push("sock_sndbuf_min", f.sndbuf.0.to_string());
    push("sock_sndbuf_max", f.sndbuf.1.to_string());
    push("sock_rcvbuf_min", f.rcvbuf.0.to_string());
    push("sock_rcvbuf_max", f.rcvbuf.1.to_string());
    push("sink_rcvbuf", f.sink_rcvbuf.1.to_string());
    push("sink_recv_dgrams", f.sink_dgrams.to_string());
    push("sink_recv_bytes", f.sink_bytes.to_string());
    push("sink_missing_est", f.sink_missing.to_string());
    push("sessions", f.sessions.to_string());
    push("reliable_acked", f.acked.to_string());
    push("full_valid", f.valid.to_string());
    push("full_invalid_reason", f.invalid_reason.as_ref().map(|r| format!("\"{}\"", esc(r))).unwrap_or_else(|| "null".into()));
    e
}

fn human(cfg: &Config, d: &Data<'_>, h: &Host) {
    let a = &cfg.args;
    let topo = &cfg.topo;
    println!("bench_v2 {} profile={} scenario={} players={} ticks={} warmup={} workers={} senders={} active={} cores={} budget={} seed={}",
        a.mode, cfg.profile, a.scenario, a.players, a.ticks, a.warmup, topo.workers, topo.senders,
        topo.active_threads, topo.cores, topo.core_budget, a.seed);
    println!("host={} logical={} physical={} smt={} governor={} freq={:.0}/{:.0} MHz load1={:.2} temp={} kernel={}",
        h.cpu, h.logical, h.physical, h.smt, h.governor, h.freq_mhz, h.freq_max_mhz, h.load1,
        h.temp_c.map(|t| format!("{t:.1}C")).unwrap_or_else(|| "n/a".into()), h.kernel);
    println!("{:<22} {:>10} {:>10} {:>10} {:>10}", "metric", "p50", "p95", "p99", "max");
    let zero = (0.0, 0.0, 0.0, 0.0);
    let (pack_s, full_s, flush_s, send_s, barrier_s) = match d.full {
        None => (stats_ms(d.fan), stats_ms(d.fan), zero, zero, zero),
        Some(f) => (stats_ms(f.pack), stats_ms(f.full), stats_ms(f.flush), stats_ms(f.send), stats_ms(f.barrier)),
    };
    for (name, s) in [
        ("sim_ms", stats_ms(d.sim)), ("grid_ms", stats_ms(d.grid)), ("fanout_pack_ms", pack_s),
        ("fanout_full_ms", full_s), ("total_tick_ms", stats_ms(d.tot)), ("scan_worker_ms", stats_ms(d.scan)),
        ("pack_worker_ms", stats_ms(d.pack)), ("flush_worker_ms", flush_s), ("send_worker_ms", send_s),
        ("barrier_ms", barrier_s),
    ] {
        println!("{:<22} {:>10.3} {:>10.3} {:>10.3} {:>10.3}", name, s.0, s.1, s.2, s.3);
    }
    let (nd, hz) = (a.players.max(1) as f64, core().world.tick_hz as f64);
    let (payload, wire, dgrams) = (per(d.payload, nd, hz), per(d.wire, nd, hz), per(d.dgrams, nd, hz));
    let modeled = model_late_windows(d.tot, d.fan, &wire, 50.0);
    println!("payload B/player/s avg {:.1} peak {:.1}   wire avg {:.1} peak {:.1}", avg(&payload), peak(&payload), avg(&wire), peak(&wire));
    println!("dgrams/player/s avg {:.2} peak {:.2}   neighbors avg {:.2} max {}   enters/tick {:.2} leaves/tick {:.2}",
        avg(&dgrams), peak(&dgrams), avg(d.neigh_avg), d.neigh_max,
        d.enters as f64 / a.ticks.max(1) as f64, d.leaves as f64 / a.ticks.max(1) as f64);
    println!("segments {}   late_ticks_total {}   windows {}", d.dgrams.iter().sum::<u64>(), modeled.late_total, modeled.windows.len());
    if let Some(f) = d.full {
        println!("send_calls {} messages {} segments {} attempted/sent B {}/{} drops {} errors {} slow_kicks {}",
            f.calls, f.messages, f.segments, f.attempted, f.sent, f.dropped, f.errors, f.slow_kicks);
        println!("loopback ports {} sndbuf {:?} rcvbuf {:?} sink_rcvbuf {:?} sink recv dgrams {} B {} missing_est {}",
            f.ports, f.sndbuf, f.rcvbuf, f.sink_rcvbuf, f.sink_dgrams, f.sink_bytes, f.sink_missing);
        println!("sessions {} reliable_acked {} valid {} {}", f.sessions, f.acked, f.valid, f.invalid_reason.as_deref().unwrap_or(""));
    }
    let work_worker_ms: f64 = d.scan.iter().chain(d.pack.iter()).sum::<f64>()
        + d.full.map(|f| f.send.iter().sum::<f64>()).unwrap_or(0.0);
    let fanout_wall_ms: f64 = d.fan.iter().sum();
    println!("work_worker_ms {:.3} fanout_wall_ms {:.3} normalized_wall_ms {:.3} parallel_efficiency {:.3} (active threads {})",
        work_worker_ms, fanout_wall_ms, normalized_wall_ms(fanout_wall_ms, topo.active_threads),
        parallel_efficiency(work_worker_ms, fanout_wall_ms, topo.active_threads), topo.active_threads);
    let ru = rusage();
    println!("rss_mib {:.1}   rusage user/sys ms {:.1}/{:.1}", rss_mib(), ru.0, ru.1);
    let gate = if d.full.is_some() { "full-send-local" } else { "pack-local" };
    let drops = d.full.map(|f| f.dropped).unwrap_or(0);
    println!("mode={} gate_scope={} topology_limited={} oversubscribed={} core_budget={} screening=true calibration=screening drops={} send_errors={}",
        a.mode, gate, topo.topology_limited, topo.oversubscribed, topo.core_budget, drops, d.full.map(|f| f.errors).unwrap_or(0));
    if !topo.next_step.is_empty() { println!("next: {}", topo.next_step); }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schema_v3_fixture_has_required_keys() {
        let raw = ["bench_v2", "--profile", "smoke", "--ticks", "2", "--players", "10"].map(String::from);
        let cfg = crate::cli::parse_from(&raw);
        let (v, b) = (vec![1.0, 2.0, 3.0], vec![100u64, 200, 300]);
        let d = Data { sim: &v, grid: &v, fan: &v, tot: &v, scan: &v, pack: &v, payload: &b, wire: &b, dgrams: &b, neigh_avg: &v, neigh_max: 3, enters: 4, leaves: 5, full: None };
        let j = render(&cfg, &d, &host());
        for k in [
            "\"schema\":3", "\"bench\":\"bench_v2\"", "\"mode\":\"pack\"", "\"gate_scope\":\"pack-local\"",
            "\"host\":{", "\"physical\":", "\"smt\":", "\"arch\":\"", "\"freq_max_mhz\":",
            "\"senders\":0", "\"rx_threads\":0", "\"active_threads\":", "\"total_threads\":",
            "\"core_budget\":\"all\"", "\"oversubscribed\":false", "\"topology_limited\":",
            "\"next_step\":null", "\"work_worker_ms\":", "\"fanout_wall_ms\":", "\"normalized_wall_ms\":",
            "\"parallel_efficiency\":", "\"efficiency_formula\":",
            "\"payload_bytes\"", "\"window5s_late_ticks\":[", "\"rusage_user_ms\"",
        ] {
            assert!(j.contains(k), "missing {k}");
        }
        assert_eq!(j.matches('{').count(), j.matches('}').count());
        assert!(j.contains("\"avg_neighbors\":2.000000"));
    }

    #[test]
    fn matched_core_budget_is_rendered() {
        let raw = ["bench_v2", "--profile", "smoke", "--ticks", "2", "--players", "10", "--core-budget", "matched"].map(String::from);
        let cfg = crate::cli::parse_from(&raw);
        let (v, b) = (vec![1.0, 2.0, 3.0], vec![100u64, 200, 300]);
        let d = Data { sim: &v, grid: &v, fan: &v, tot: &v, scan: &v, pack: &v, payload: &b, wire: &b, dgrams: &b, neigh_avg: &v, neigh_max: 3, enters: 4, leaves: 5, full: None };
        let j = render(&cfg, &d, &host());
        assert!(j.contains("\"core_budget\":\"matched\""));
        assert!(j.contains(&format!("\"workers\":{}", cfg.topo.cores)));
        assert_eq!(cfg.topo.active_threads, cfg.topo.cores, "pack matched uses workers=cores");
    }

    #[test]
    fn reported_workers_match_the_resolved_run_budget() {
        let raw = ["bench_v2", "--profile", "smoke", "--ticks", "2", "--players", "10", "--workers", "2"].map(String::from);
        let cfg = crate::cli::parse_from(&raw);
        assert_eq!(cfg.topo.workers, 2, "rayon pool size comes from the same field");
        let (v, b) = (vec![1.0, 2.0, 3.0], vec![100u64, 200, 300]);
        let d = Data { sim: &v, grid: &v, fan: &v, tot: &v, scan: &v, pack: &v, payload: &b, wire: &b, dgrams: &b, neigh_avg: &v, neigh_max: 3, enters: 4, leaves: 5, full: None };
        let j = render(&cfg, &d, &host());
        assert!(j.contains("\"workers\":2"), "JSON reports the pool size that runs");
        assert!(j.contains(&format!("\"active_threads\":{}", cfg.topo.active_threads)));
    }

    #[test]
    fn efficiency_and_normalized_wall_fixtures() {
        assert!((normalized_wall_ms(12.5, 8) - 100.0).abs() < 1e-9);
        assert_eq!(normalized_wall_ms(12.5, 0), 0.0);
        assert!((parallel_efficiency(400.0, 200.0, 2) - 1.0).abs() < 1e-9);
        assert!((parallel_efficiency(400.0, 400.0, 4) - 0.25).abs() < 1e-9);
        assert_eq!(parallel_efficiency(10.0, 0.0, 4), 0.0);
        assert_eq!(parallel_efficiency(10.0, 10.0, 0), 0.0);
        // Sampled worker sums can exceed the wall*threads estimate: keep raw, no clamp.
        assert!(parallel_efficiency(900.0, 200.0, 4) > 1.0);
    }

    #[test]
    fn schema_v3_full_fixture_has_send_path_fields() {
        let raw = ["bench_v2", "--profile", "smoke", "--mode", "inline-send", "--ticks", "2", "--players", "10"].map(String::from);
        let cfg = crate::cli::parse_from(&raw);
        let (v, b) = (vec![1.0, 2.0, 3.0], vec![100u64, 200, 300]);
        let f = Full {
            full: &v, fanout: &v, flush: &v, barrier: &v, session: &v, pack: &v, queue: &v, send: &v,
            calls: 3, messages: 4, segments: 5, attempted: 6, sent: 7, dropped: 0, errors: 0,
            tx_drops: 0, slow_kicks: 0, truncated: 0, neigh: 8, neigh_max: 2, viewers: 2,
            enters: 1, leaves: 1, ports: 16, sndbuf: (1, 2), rcvbuf: (3, 4), sink_rcvbuf: (5, 6),
            sink_dgrams: 7, sink_bytes: 8, sink_missing: 0, sessions: 9, acked: 10,
            valid: true, invalid_reason: None,
        };
        let d = Data { sim: &v, grid: &v, fan: &v, tot: &v, scan: &v, pack: &v, payload: &b, wire: &b, dgrams: &b, neigh_avg: &v, neigh_max: 3, enters: 4, leaves: 5, full: Some(&f) };
        let j = render(&cfg, &d, &host());
        for k in [
            "\"mode\":\"inline-send\"", "\"gate_scope\":\"full-send-local\"", "\"send_calls\":3",
            "\"bytes_sent\":7", "\"sink_recv_dgrams\":7", "\"barrier_ms_p50\"", "\"topology_limited\":",
            "\"ports\":16", "\"reliable_acked\":10", "\"full_valid\":true",
        ] {
            assert!(j.contains(k), "missing {k}");
        }
        assert_eq!(j.matches('{').count(), j.matches('}').count());
    }

    #[test]
    fn physical_cores_respect_the_process_cpu_mask() {
        let smt = "processor : 0\nphysical id : 0\ncore id : 0\n\nprocessor : 1\nphysical id : 0\ncore id : 1\n\nprocessor : 2\nphysical id : 0\ncore id : 2\n\nprocessor : 3\nphysical id : 0\ncore id : 3\n\nprocessor : 4\nphysical id : 0\ncore id : 0\n\nprocessor : 5\nphysical id : 0\ncore id : 1\n\nprocessor : 6\nphysical id : 0\ncore id : 2\n\nprocessor : 7\nphysical id : 0\ncore id : 3\n";
        let all: HashSet<usize> = (0..8).collect();
        assert_eq!(physical_cores_from(smt, &all), Some(4), "8 logical / 4 physical SMT");
        assert_eq!(physical_cores_from(smt, &HashSet::from([0, 1])), Some(2), "pinned to 2 logical CPUs");
        assert_eq!(physical_cores_from(smt, &HashSet::from([0, 4])), Some(1), "SMT siblings share one core");
        assert_eq!(physical_cores_from(smt, &HashSet::new()), None, "empty mask falls back to logical");
        assert_eq!(physical_cores_from("processor : 0\nmodel name : x\n", &all), None, "no core ids");
    }

    #[test]
    fn effective_topology_never_reports_more_physical_than_logical() {
        assert_eq!(effective_topology(8, Some(4)), (4, true), "8 vCPU SMT host");
        assert_eq!(effective_topology(4, Some(4)), (4, false), "4c/4t host");
        assert_eq!(effective_topology(2, Some(8)), (2, false), "quota caps logical below physical");
        assert_eq!(effective_topology(3, Some(1)), (1, true), "pinned subset with SMT");
        assert_eq!(effective_topology(2, None), (2, false), "unknown physical falls back to logical");
        assert_eq!(effective_topology(0, Some(4)), (0, false), "no logical budget");
    }

    #[test]
    fn cpu_allowed_list_parsing() {
        assert_eq!(parse_cpu_list("0-3"), Some(HashSet::from([0, 1, 2, 3])));
        assert_eq!(parse_cpu_list("0,2-3,7"), Some(HashSet::from([0, 2, 3, 7])));
        assert_eq!(parse_cpu_list("4"), Some(HashSet::from([4])));
        assert_eq!(parse_cpu_list(""), None);
        assert_eq!(parse_cpu_list("0-x"), None);
    }
}
