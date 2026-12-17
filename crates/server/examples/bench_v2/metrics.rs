//! Schema v3 JSON + concise human output for `bench_v2` pack mode (B2).
//! Percentiles, modeled late/5 s windows and RSS/rusage are shared verbatim
//! with the historical `bench_fanout` metrics module (path include, no copy).

use crate::cli::Config;
use tide::core::core;

#[allow(dead_code, clippy::too_many_arguments)]
#[path = "../bench_fanout/metrics.rs"]
mod legacy;

pub use legacy::{esc, fnum, model_late_windows, rss_mib, rusage, stats_ms, LateWindows, Window5s};

use crate::paced::{self, PacedRun};

pub struct Host {
    pub cpu: String, pub cores: usize, pub logical: usize, pub physical: usize, pub smt: bool,
    pub governor: String, pub freq_mhz: f64, pub freq_max_mhz: f64, pub load1: f64,
    pub temp_c: Option<f64>, pub kernel: String, pub arch: String,
}

fn read(path: &str) -> Option<String> { std::fs::read_to_string(path).ok().map(|s| s.trim().to_string()) }

fn khz_mhz(path: &str) -> f64 { read(path).and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0) / 1000.0 }

/// Unique (physical id, core id) pairs in `/proc/cpuinfo`; `None` when the
/// platform does not expose them (then logical cores are the best estimate).
fn physical_cores() -> Option<usize> {
    let text = std::fs::read_to_string("/proc/cpuinfo").ok()?;
    let mut ids = std::collections::HashSet::new();
    let mut phys = String::new();
    for line in text.lines() {
        let Some((k, v)) = line.split_once(':') else { continue };
        match k.trim() {
            "physical id" => phys = v.trim().to_string(),
            "core id" if !phys.is_empty() => { ids.insert((phys.clone(), v.trim().to_string())); }
            _ => {}
        }
    }
    (!ids.is_empty()).then_some(ids.len())
}

pub fn host() -> Host {
    let cpu = std::fs::read_to_string("/proc/cpuinfo").ok()
        .and_then(|t| t.lines().find(|l| l.starts_with("model name")).map(|l| l.split(':').nth(1).unwrap_or("").trim().to_string()))
        .unwrap_or_default();
    let par = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(0);
    let physical = physical_cores().unwrap_or(par);
    Host {
        cpu, cores: par, logical: par, physical, smt: par > physical,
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
    /// Real-wall paced tick series (B10); `None` for unpaced runs.
    pub paced: Option<&'a PacedRun<'a>>,
    pub periods: usize, pub period_ticks: usize, pub converge_window: usize,
    pub input: &'a [f64], pub workload: &'a crate::workload::Stats,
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
    pub reliable_depth: u64, pub reliable_resends: u64,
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
    let paced_summary = d.paced.map(|p| paced::summarize(p.ticks, a.players, hz, p.elapsed_ms, p.stopped, h.load1, h.cores));
    let pace_extra = paced_summary.as_ref().map(paced::json_fields).unwrap_or_default();
    let w = &modeled.windows;
    let worked: Vec<&Window5s> = w.iter().filter(|x| x.ticks > 0).collect();
    let (sim, grid, tot, scan) = (stats_ms(d.sim), stats_ms(d.grid), stats_ms(d.tot), stats_ms(d.scan));
    let zero = (0.0, 0.0, 0.0, 0.0);
    let (mode, gate, pack_s, full_s, flush_s, send_s, extra) = match d.full {
        None => ("pack", "pack-local", stats_ms(d.pack), stats_ms(d.fan), zero, zero, String::new()),
        Some(f) => ("inline-send", "full-send-local", stats_ms(f.pack), stats_ms(f.full), stats_ms(f.flush), stats_ms(f.send), full_extra(f)),
    };
    let arr = |v: Vec<String>| v.join(",");
    let seed_list = cfg.seeds.iter().map(|s| s.to_string()).collect::<Vec<_>>().join(",");
    let period_rows = period_rows(d, w, &payload);
    let period_json = period_rows.iter().map(|r| r.0.as_str()).collect::<Vec<_>>().join(",");
    let period_extra = format!(
        ",\"seed_manifest\":{},\"period_ticks\":{},\"converge_window_ticks\":{},\"period_breakdown\":[{}]",
        crate::seeds::manifest_json(cfg), cfg.period_ticks, cfg.converge_window, period_json
    );
    let wl = d.workload;
    let wl_extra = format!(
        ",\"ingress_actions\":{},\"ingress_moves\":{},\"ingress_uses\":{},\"ingress_casts\":{},\"ingress_fishing\":{},\"ingress_chats\":{},\"ingress_interacts\":{},\"ingress_input_ms_p50\":{},\"workload_fingerprint\":\"{:016x}\"",
        wl.actions, wl.moves, wl.uses, wl.casts, wl.fishing, wl.chats, wl.interacts, stats_ms(d.input).0, wl.fingerprint
    );
    let host = format!("{{\"cpu\":\"{}\",\"cores\":{},\"logical\":{},\"physical\":{},\"smt\":{},\"governor\":\"{}\",\"freq_mhz\":{},\"freq_max_mhz\":{},\"load1\":{},\"temp_c\":{},\"kernel\":\"{}\",\"arch\":\"{}\"}}",
        esc(&h.cpu), h.cores, h.logical, h.physical, h.smt, esc(&h.governor), fnum(h.freq_mhz), fnum(h.freq_max_mhz),
        fnum(h.load1), h.temp_c.map(fnum).unwrap_or_else(|| "null".into()), esc(&h.kernel), esc(&h.arch));
    let (ru, rss) = (rusage(), rss_mib());
    let (sent, messages, calls, drops, errors, slow) = match d.full {
        None => (0, 0, 0, 0, 0, 0),
        Some(f) => (f.sent, f.messages, f.calls, f.dropped, f.errors, f.slow_kicks),
    };
    format!(
        "{{\"schema\":3,\"bench\":\"bench_v2\",\"mode\":\"{}\",\"paced\":{},\"profile\":\"{}\",\"status\":\"ok\",\"valid\":true,\"invalid_reason\":null,\"gate_scope\":\"{}\",\"screening\":{},\"workload_version\":\"{}\",\"workload_preset\":\"{}\",\"calibration\":\"screening\",\"host\":{},\"workers\":{},\"senders\":{},\"rx_threads\":{},\"active_threads\":{},\"total_threads\":{},\"core_budget\":\"{}\",\"oversubscribed\":{},\"topology_limited\":{},\"next_step\":{},\"players\":{},\"ticks\":{},\"warmup\":{},\"scenario\":\"{}\",\"seed\":{},\"seeds\":[{}],\"periods\":{},\"terrain\":\"{}\",\"git_sha\":\"{}\",\"build_flags\":\"{}\",\

\"sim_ms_p50\":{},\"sim_ms_p95\":{},\"sim_ms_p99\":{},\"sim_ms_max\":{},\"grid_ms_p50\":{},\"grid_ms_p95\":{},\"grid_ms_p99\":{},\"grid_ms_max\":{},\"fanout_pack_ms_p50\":{},\"fanout_pack_ms_p95\":{},\"fanout_pack_ms_p99\":{},\"fanout_pack_ms_max\":{},\"fanout_full_ms_p50\":{},\"fanout_full_ms_p95\":{},\"fanout_full_ms_p99\":{},\"fanout_full_ms_max\":{},\"flush_worker_ms_p50\":{},\"flush_worker_ms_p95\":{},\"flush_worker_ms_p99\":{},\"flush_worker_ms_max\":{},\"total_tick_ms_p50\":{},\"total_tick_ms_p95\":{},\"total_tick_ms_p99\":{},\"total_tick_ms_max\":{},\
\"scan_worker_ms_p50\":{},\"scan_worker_ms_p95\":{},\"scan_worker_ms_p99\":{},\"scan_worker_ms_max\":{},\"pack_worker_ms_p50\":{},\"pack_worker_ms_p95\":{},\"pack_worker_ms_p99\":{},\"pack_worker_ms_max\":{},\"send_worker_ms_p50\":{},\"send_worker_ms_p95\":{},\"send_worker_ms_p99\":{},\"send_worker_ms_max\":{},\"phase_sample_every\":{},\
\"avg_payload_bytes_per_player_s\":{},\"peak_payload_bytes_per_player_s\":{},\"avg_wire_bytes_per_player_s\":{},\"peak_wire_bytes_per_player_s\":{},\"avg_dgrams_per_player_s\":{},\"peak_dgrams_per_player_s\":{},\"avg_neighbors\":{},\"max_neighbors\":{},\"enters_per_tick\":{},\"leaves_per_tick\":{},\
\"segments\":{},\"payload_bytes\":{},\"wire_bytes\":{},\"bytes_sent\":{},\"messages\":{},\"send_calls\":{},\"drops\":{},\"send_errors\":{},\"queue_high_water\":0,\"backpressure\":0,\"slow_kicks\":{},\"spins\":0,\
\"late_ticks_total\":{},\"window5s_count\":{},\"window5s_late_ticks_max\":{},\"window5s_peak_fanout_ms_max\":{},\"window5s_peak_fanout_ms_median\":{},\"window5s_mean_fanout_ms_median\":{},\"window5s_peak_bytes_per_player_s_max\":{},\"window5s_mean_bytes_per_player_s_median\":{},\"window5s_late_ticks\":[{}],\"window5s_peak_fanout_ms\":[{}],\"window5s_mean_fanout_ms\":[{}],\"window5s_peak_bytes_per_player_s\":[{}],\"window5s_mean_bytes_per_player_s\":[{}],\
\"work_worker_ms\":{},\"fanout_wall_ms\":{},\"normalized_wall_ms\":{},\"parallel_efficiency\":{},\"efficiency_formula\":\"sum_phase_worker_ms/(fanout_wall_ms*active_threads)\",\"rss_mib\":{},\"allocs_per_tick\":null,\"rusage_user_ms\":{},\"rusage_sys_ms\":{},\"rusage_minor_faults\":{},\"rusage_vol_ctx_sw\":{},\"rusage_invol_ctx_sw\":{}{}{}{}{}}}",
        mode, paced_summary.is_some(), esc(&cfg.profile), gate, cfg.screening, cfg.workload_version(), esc(cfg.workload_preset()), host,
        topo.workers, topo.senders, topo.rx_threads, topo.active_threads, topo.total_threads,
        esc(&topo.core_budget), topo.oversubscribed, topo.topology_limited, next_step,
        a.players, a.ticks, a.warmup, esc(&a.scenario), a.seed, seed_list, cfg.periods,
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
        fnum(rss), fnum(ru.0), fnum(ru.1), ru.2, ru.3, ru.4, pace_extra, period_extra, extra, wl_extra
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
    push("reliable_depth", f.reliable_depth.to_string());
    push("reliable_resends", f.reliable_resends.to_string());
    push("full_valid", f.valid.to_string());
    push("full_invalid_reason", f.invalid_reason.as_ref().map(|r| format!("\"{}\"", esc(r))).unwrap_or_else(|| "null".into()));
    e
}

fn slice_mean(v: &[f64], a: usize, b: usize) -> f64 {
    if b <= a || v.len() < b { 0.0 } else { v[a..b].iter().sum::<f64>() / (b - a) as f64 }
}

fn slice_peak(v: &[f64], a: usize, b: usize) -> f64 {
    if b <= a || v.len() < b { 0.0 } else { v[a..b].iter().cloned().fold(0.0f64, f64::max) }
}

/// Per-period envelope (B7). Period `p` covers measured ticks
/// `[p*period_ticks, (p+1)*period_ticks)`; its converge window is the first
/// `converge_window` ticks after the period-start jump and the steady window
/// is the remainder. Late ticks are assigned from the modeled 5 s windows by
/// their tick span (a window crossing a boundary counts to its start period).
fn period_rows(d: &Data<'_>, windows: &[Window5s], bps: &[f64]) -> Vec<(String, String)> {
    let pt = d.period_ticks.max(1);
    let cw = d.converge_window.min(pt);
    let n = d.fan.len();
    let mut late = vec![0u64; d.periods.max(1)];
    let mut cursor = 0usize;
    for w in windows {
        let p = cursor / pt;
        if p < late.len() {
            late[p] += w.late_ticks;
        }
        cursor += w.ticks;
    }
    let mut rows = Vec::new();
    for p in 0..d.periods {
        let s = p * pt;
        if s >= n {
            break;
        }
        let e = ((p + 1) * pt).min(n);
        let ss = (s + cw).min(e);
        let late_p = late.get(p).copied().unwrap_or(0);
        let json = format!(
            "{{\"index\":{},\"start_tick\":{},\"end_tick\":{},\"jump_tick\":{},\"converge_window\":[{},{}],\"steady_window\":[{},{}],\"ticks\":{},\"fanout_ms_mean\":{},\"fanout_ms_peak\":{},\"steady_fanout_ms_mean\":{},\"steady_fanout_ms_peak\":{},\"total_ms_mean\":{},\"steady_total_ms_mean\":{},\"payload_bytes_per_player_s_mean\":{},\"steady_payload_bytes_per_player_s_mean\":{},\"late_ticks\":{},\"sim_ms_mean\":{},\"grid_ms_mean\":{},\"scan_worker_ms_mean\":{},\"pack_worker_ms_mean\":{}}}",
            p, s, e, s, s, (s + cw).min(e), ss, e, e - s,
            fnum(slice_mean(d.fan, s, e)), fnum(slice_peak(d.fan, s, e)),
            fnum(slice_mean(d.fan, ss, e)), fnum(slice_peak(d.fan, ss, e)),
            fnum(slice_mean(d.tot, s, e)), fnum(slice_mean(d.tot, ss, e)),
            fnum(slice_mean(bps, s, e)), fnum(slice_mean(bps, ss, e)),
            late_p,
            fnum(slice_mean(d.sim, s, e)), fnum(slice_mean(d.grid, s, e)),
            fnum(slice_mean(d.scan, s, e)), fnum(slice_mean(d.pack, s, e)),
        );
        let human = format!(
            "period {} ticks [{},{}) steady [{},{}) fanout mean {:.2} peak {:.2} payload mean {:.0} B/p/s late {}",
            p, s, e, ss, e,
            slice_mean(d.fan, s, e), slice_peak(d.fan, s, e), slice_mean(bps, s, e), late_p,
        );
        rows.push((json, human));
    }
    rows
}

fn human(cfg: &Config, d: &Data<'_>, h: &Host) {
    let a = &cfg.args;
    let topo = &cfg.topo;
    println!("bench_v2 {} profile={} scenario={} players={} ticks={} warmup={} workers={} senders={} active={} cores={} budget={} seed={} seeds={:?} periods={}",
        a.mode, cfg.profile, a.scenario, a.players, a.ticks, a.warmup, topo.workers, topo.senders,
        topo.active_threads, topo.cores, topo.core_budget, a.seed, cfg.seeds, cfg.periods);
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
    let paced_summary = d.paced.map(|p| paced::summarize(p.ticks, a.players, hz, p.elapsed_ms, p.stopped, h.load1, h.cores));
    for (_, line) in period_rows(d, &modeled.windows, &payload) {
        println!("{line}");
    }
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
        println!("sessions {} reliable_acked {} depth {} resends {} valid {} {}", f.sessions, f.acked, f.reliable_depth, f.reliable_resends, f.valid, f.invalid_reason.as_deref().unwrap_or(""));
    }
    let wl = d.workload;
    println!("workload {} preset={} ingress actions {} (move {} use {} cast {} fish {} chat {} interact {}) input p50 {:.3} ms fingerprint {:016x}",
        cfg.workload_version(), cfg.workload_preset(), wl.actions, wl.moves, wl.uses, wl.casts, wl.fishing,
        wl.chats, wl.interacts, stats_ms(d.input).0, wl.fingerprint);
    if let Some(p) = &paced_summary {
        let st = stats_ms(&p.tick_ms);
        let late: Vec<String> = p.windows.iter().map(|w| w.late_ticks.to_string()).collect();
        let peak: Vec<String> = p.windows.iter().map(|w| format!("{:.2}", w.peak_fanout_ms)).collect();
        println!("pace real tick_ms p50 {:.2} p95 {:.2} p99 {:.2} max {:.2}   elapsed {:.0} ms (scheduled {:.0}, model offset {:+.1})",
            st.0, st.1, st.2, st.3, p.elapsed_ms, p.scheduled_ms, p.elapsed_offset_ms);
        println!("pace late {} ({:.0}%) rebase {}   model late {}   delta {:+}   peak fanout |delta|max {:.3}",
            p.late, p.late_ratio * 100.0, p.rebases, p.modeled.late_total, p.late_delta, p.peak_fanout_delta_max);
        println!("pace real window5s late [{}] peak fanout [{}]   valid {} {}",
            late.join(", "), peak.join(", "), p.valid, p.invalid_reason.as_deref().unwrap_or(""));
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
        let d = Data { sim: &v, grid: &v, fan: &v, tot: &v, scan: &v, pack: &v, payload: &b, wire: &b, dgrams: &b, neigh_avg: &v, neigh_max: 3, enters: 4, leaves: 5, full: None, paced: None, periods: 1, period_ticks: 2, converge_window: 2, input: &v, workload: &crate::workload::Stats::default() };
        let j = render(&cfg, &d, &host());
        for k in [
            "\"schema\":3", "\"bench\":\"bench_v2\"", "\"mode\":\"pack\"", "\"gate_scope\":\"pack-local\"",
            "\"host\":{", "\"physical\":", "\"smt\":", "\"arch\":\"", "\"freq_max_mhz\":",
            "\"senders\":0", "\"rx_threads\":0", "\"active_threads\":", "\"total_threads\":",
            "\"core_budget\":\"all\"", "\"oversubscribed\":false", "\"topology_limited\":",
            "\"next_step\":null", "\"work_worker_ms\":", "\"fanout_wall_ms\":", "\"normalized_wall_ms\":",
            "\"parallel_efficiency\":", "\"efficiency_formula\":",
            "\"payload_bytes\"", "\"window5s_late_ticks\":[", "\"rusage_user_ms\"",
            "\"seeds\":[42]", "\"periods\":1", "\"seed_manifest\":{", "\"period_breakdown\":[",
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
        let d = Data { sim: &v, grid: &v, fan: &v, tot: &v, scan: &v, pack: &v, payload: &b, wire: &b, dgrams: &b, neigh_avg: &v, neigh_max: 3, enters: 4, leaves: 5, full: None, paced: None, periods: 1, period_ticks: 2, converge_window: 2, input: &v, workload: &crate::workload::Stats::default() };
        let j = render(&cfg, &d, &host());
        assert!(j.contains("\"core_budget\":\"matched\""));
        assert!(j.contains(&format!("\"workers\":{}", cfg.topo.cores)));
        assert_eq!(cfg.topo.active_threads, cfg.topo.cores, "pack matched uses workers=cores");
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
            reliable_depth: 2, reliable_resends: 1,
            valid: true, invalid_reason: None,
        };
        let d = Data { sim: &v, grid: &v, fan: &v, tot: &v, scan: &v, pack: &v, payload: &b, wire: &b, dgrams: &b, neigh_avg: &v, neigh_max: 3, enters: 4, leaves: 5, full: Some(&f), paced: None, periods: 1, period_ticks: 2, converge_window: 2, input: &v, workload: &crate::workload::Stats::default() };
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
    fn schema_v3_paced_fixture_has_real_vs_model_fields() {
        use crate::paced::PacedTick;
        let cfg = crate::cli::parse_from(&["bench_v2", "--profile", "paced"].map(String::from));
        let (v, b) = (vec![1.0, 2.0, 3.0], vec![100u64, 200, 300]);
        let ticks: Vec<PacedTick> = (0..3).map(|i| PacedTick {
            end_ms: (i + 1) as f64 * 50.0, tick_ms: 50.0, work_ms: 40.0,
            fan_ms: 1.0, wire: 100, late: i == 2, rebased: false,
        }).collect();
        let pr = PacedRun { ticks: &ticks, elapsed_ms: 150.0, stopped: None };
        let d = Data { sim: &v, grid: &v, fan: &v, tot: &v, scan: &v, pack: &v, payload: &b, wire: &b,
            dgrams: &b, neigh_avg: &v, neigh_max: 3, enters: 4, leaves: 5, full: None, paced: Some(&pr),
            periods: 1, period_ticks: 3, converge_window: 2, input: &v, workload: &crate::workload::Stats::default() };
        let j = render(&cfg, &d, &host());
        for k in ["\"paced\":true", "\"pace_mode\":\"real-wall\"", "\"pace_late_ticks\":1",
            "\"pace_modeled_late_ticks\":", "\"pace_window5s_late_ticks\":[", "\"pace_valid\":", "\"pace_tick_ms_p50\":"] {
            assert!(j.contains(k), "missing {k}");
        }
        assert_eq!(j.matches('{').count(), j.matches('}').count());
    }

    #[test]
    fn multi_period_breakdown_has_boundaries_and_steady_windows() {
        let raw = ["bench_v2", "--scenario", "hold", "--periods", "2", "--period-ticks", "100",
            "--converge-window", "10", "--allow-long"].map(String::from);
        let cfg = crate::cli::parse_from(&raw);
        let v = vec![1.0f64; 200];
        let b = vec![100u64; 200];
        let d = Data {
            sim: &v, grid: &v, fan: &v, tot: &v, scan: &v, pack: &v,
            payload: &b, wire: &b, dgrams: &b, neigh_avg: &v, neigh_max: 3,
            enters: 4, leaves: 5, full: None, paced: None,
            periods: 2, period_ticks: 100, converge_window: 10,
            input: &v, workload: &crate::workload::Stats::default(),
        };
        let bps: Vec<f64> = b.iter().map(|x| *x as f64).collect();
        let rows = period_rows(&d, &[], &bps);
        assert_eq!(rows.len(), 2);
        assert!(rows[0].0.contains("\"index\":0") && rows[0].0.contains("\"steady_window\":[10,100]"), "{}", rows[0].0);
        assert!(rows[1].0.contains("\"start_tick\":100") && rows[1].0.contains("\"steady_window\":[110,200]"), "{}", rows[1].0);
        let j = render(&cfg, &d, &host());
        assert!(j.contains("\"periods\":2"));
        assert!(j.contains("\"converge_window_ticks\":10"));
    }
}
