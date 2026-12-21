//! Schema v3 JSON + concise human output for `bench_v2` pack mode (B2).
//! Percentiles, modeled late/5 s windows and RSS/rusage are shared verbatim
//! with the historical `bench_fanout` metrics module (path include, no copy).

use crate::cli::Config;
use tide::core::core;

#[allow(dead_code, clippy::too_many_arguments)]
#[path = "../bench_fanout/metrics.rs"]
mod legacy;

pub use legacy::{esc, fnum, model_late_windows, rss_mib, rusage, stats_ms, Window5s};

pub struct Host {
    pub cpu: String, pub cores: usize, pub logical: usize, pub governor: String,
    pub freq_mhz: f64, pub load1: f64, pub temp_c: Option<f64>, pub kernel: String,
}

fn read(path: &str) -> Option<String> { std::fs::read_to_string(path).ok().map(|s| s.trim().to_string()) }

pub fn host() -> Host {
    let cpu = std::fs::read_to_string("/proc/cpuinfo").ok()
        .and_then(|t| t.lines().find(|l| l.starts_with("model name")).map(|l| l.split(':').nth(1).unwrap_or("").trim().to_string()))
        .unwrap_or_default();
    let par = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(0);
    Host {
        cpu, cores: par, logical: par,
        governor: read("/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor").unwrap_or_default(),
        freq_mhz: read("/sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq").and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0) / 1000.0,
        load1: read("/proc/loadavg").and_then(|v| v.split_whitespace().next()?.parse().ok()).unwrap_or(0.0),
        temp_c: read("/sys/class/thermal/thermal_zone0/temp").and_then(|v| v.parse::<f64>().ok()).map(|v| v / 1000.0),
        kernel: read("/proc/sys/kernel/osrelease").unwrap_or_default(),
    }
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
    pub truncated: u64, pub truncated_rel: u64,
    pub full: Option<&'a Full<'a>>,
}

/// Full-send mode fields (B4): real kernel send path plus phase split.
pub struct Full<'a> {
    pub full: &'a [f64], pub fanout: &'a [f64], pub flush: &'a [f64], pub barrier: &'a [f64], pub send_max: &'a [f64],
    pub session: &'a [f64], pub pack: &'a [f64], pub queue: &'a [f64], pub send: &'a [f64],
    pub calls: u64, pub messages: u64, pub segments: u64, pub attempted: u64, pub sent: u64,
    pub dropped: u64, pub errors: u64, pub tx_drops: u64, pub slow_kicks: u64, pub truncated: u64,
    pub neigh: u64, pub neigh_max: u32, pub viewers: u64, pub enters: u64, pub leaves: u64,
    pub ports: usize, pub sndbuf: (usize, usize), pub rcvbuf: (usize, usize), pub sink_rcvbuf: (usize, usize), pub sink_dgrams: u64, pub sink_bytes: u64,
    pub sink_missing: u64, pub delivered: f64, pub sessions: usize, pub acked: u64,
    pub valid: bool, pub invalid_reason: Option<String>,
}

fn avg(v: &[f64]) -> f64 { if v.is_empty() { 0.0 } else { v.iter().sum::<f64>() / v.len() as f64 } }
fn peak(v: &[f64]) -> f64 { v.iter().cloned().fold(0.0f64, f64::max) }
fn median(v: Vec<f64>) -> f64 { stats_ms(&v).0 }
fn per(v: &[u64], nd: f64, hz: f64) -> Vec<f64> { v.iter().map(|b| *b as f64 / nd * hz).collect() }
fn cv(v: &[f64]) -> f64 { let m = avg(v); if m == 0.0 { 0.0 } else { (v.iter().map(|x| (x - m).powi(2)).sum::<f64>() / v.len() as f64).sqrt() / m } }
fn build_flags() -> String { option_env!("RUSTFLAGS").unwrap_or("unset").to_string() }

/// Effective compute threads for this run: the worker budget capped by the
/// host's available cores. `matched` runs set workers == cores; screening
/// profiles default to `min(cores, 4)` and are topology-limited on big hosts.
fn effective_threads(workers: usize, h: &Host) -> usize { workers.min(h.cores.max(1)) }

/// Sender/topology paths are limited when fewer than 8 effective threads are
/// active, the host itself has fewer than 8 cores, or workers oversubscribe.
fn topology_limited(full: bool, workers: usize, h: &Host) -> bool {
    full && (effective_threads(workers, h) < 8 || h.cores < 8 || workers > h.cores)
}

type Suite = (f64, f64, f64, f64);

/// Four percentile cells, or JSON nulls when a phase is not measured.
fn cells(s: Option<Suite>) -> [String; 4] {
    s.map(|s| [fnum(s.0), fnum(s.1), fnum(s.2), fnum(s.3)]).unwrap_or_else(|| std::array::from_fn(|_| "null".into()))
}

/// Phase sources shared by JSON and human output: the fanout diagnostic and
/// the pack phase (pack mode: fanout+pack wall vs packer; full mode: fanout
/// before flush vs `send_tick` pack phase).
fn phase_sources(full: Option<&Full<'_>>, d: &Data<'_>) -> (Suite, Suite) {
    match full {
        None => (stats_ms(d.fan), stats_ms(d.pack)),
        Some(f) => (stats_ms(f.fanout), stats_ms(f.pack)),
    }
}

/// Gate, worker budget, topology classification and screening label shared by
/// JSON and human output. `topology_limited` uses effective threads, not just
/// the requested worker count.
fn gate_info<'a>(full: bool, workers: usize, scenario: &'a str, ticks: usize, h: &Host) -> (&'static str, usize, bool, &'a str) {
    let screening = if scenario == "converge" && ticks < 600 { "transit" } else { scenario };
    (if full { "full-send-local" } else { "pack-local" }, workers, topology_limited(full, workers, h), screening)
}

pub fn emit(cfg: &Config, d: &Data<'_>, h: &Host) {
    let json = render(cfg, d, h);
    if let Some(p) = &cfg.out { if cfg.compare.as_deref() == Some(p.as_str()) { eprintln!("--out and --compare must differ"); std::process::exit(64); } std::fs::write(p, &json).unwrap_or_else(|e| { eprintln!("write {p}: {e}"); std::process::exit(1); }); }
    if cfg.args.json {
        println!("{json}");
    } else {
        human(cfg, d, h);
        println!("json={}", cfg.out.as_deref().unwrap_or("stdout(--json)"));
    }
    let bad = if d.truncated + d.truncated_rel > 0 { 0 } else if let Some(p) = &cfg.compare { compare_legacy(p, cfg, d) } else { 0 };
    let code = exit_code(d.truncated + d.truncated_rel, bad, d.full.is_some_and(|f| !f.valid));
    if code != 0 { std::process::exit(code); }
}

pub fn render(cfg: &Config, d: &Data<'_>, h: &Host) -> String {
    let a = &cfg.args;
    let trunc = d.truncated + d.truncated_rel;
    // Run validity combines pack truncation with full-send validity.
    let mut reasons = Vec::new();
    if trunc > 0 { reasons.push(format!("pack_truncated:{trunc}")); }
    if let Some(f) = d.full.filter(|f| !f.valid) {
        reasons.push(f.invalid_reason.clone().unwrap_or_else(|| "full_send_invalid".into()));
    }
    let (status, valid, reason) = if reasons.is_empty() {
        ("ok", true, "null".to_string())
    } else {
        ("invalid", false, format!("\"{}\"", esc(&reasons.join("; "))))
    };
    let tcv = cv(d.tot);
    let (nd, hz) = (a.players.max(1) as f64, core().world.tick_hz as f64);
    let (payload, wire, dgrams) = (per(d.payload, nd, hz), per(d.wire, nd, hz), per(d.dgrams, nd, hz));
    let tick_ms = if hz > 0.0 { 1000.0 / hz } else { 50.0 };
    let modeled = model_late_windows(d.tot, d.fan, &wire, tick_ms);
    let w = &modeled.windows;
    let worked: Vec<&Window5s> = w.iter().filter(|x| x.ticks > 0).collect();
    let (sim, grid, tot, scan) = (stats_ms(d.sim), stats_ms(d.grid), stats_ms(d.tot), stats_ms(d.scan));
    let (fanout_pack, pack_worker) = phase_sources(d.full, d);
    let (full_s, flush_s, send_s) = (d.full.map(|f| stats_ms(f.full)), d.full.map(|f| stats_ms(f.flush)), d.full.map(|f| stats_ms(f.send)));
    let ([ff0, ff1, ff2, ff3], [fl0, fl1, fl2, fl3], [sd0, sd1, sd2, sd3]) = (cells(full_s), cells(flush_s), cells(send_s));
    let mode = a.mode.as_str();
    let (gate, active_threads, topo_limited, screening_window) = gate_info(d.full.is_some(), a.workers, &a.scenario, a.ticks, h);
    // Pack mode has no send queue: 0 is a real value there. In full-send the
    // queue exists but is not instrumented yet, so report null, not a fake 0.
    let queue_counter = if d.full.is_some() { "null" } else { "0" };
    let arr = |v: Vec<String>| v.join(",");
    let host = format!("{{\"cpu\":\"{}\",\"cores\":{},\"logical\":{},\"governor\":\"{}\",\"freq_mhz\":{},\"load1\":{},\"temp_c\":{},\"kernel\":\"{}\"}}",
        esc(&h.cpu), h.cores, h.logical, esc(&h.governor), fnum(h.freq_mhz), fnum(h.load1),
        h.temp_c.map(fnum).unwrap_or_else(|| "null".into()), esc(&h.kernel));
    let (ru, rss) = (rusage(), rss_mib());
    let (sent, messages, calls, dropped, errors, slow) = match d.full {
        None => (0, 0, 0, 0, 0, 0),
        Some(f) => (f.sent, f.messages, f.calls, f.dropped, f.errors, f.slow_kicks),
    };
    let drops = trunc + dropped;
    let extra = d.full.map(full_extra).unwrap_or_default();
    format!(
        "{{\"schema\":3,\"bench\":\"bench_v2\",\"mode\":\"{}\",\"profile\":\"{}\",\"status\":\"{}\",\"valid\":{},\"invalid_reason\":{},\"gate_scope\":\"{}\",\"screening\":true,\"screening_window\":\"{}\",\"workload_version\":\"b2-legacy-workload-v1\",\"calibration\":\"screening\",\"host\":{},\"workers\":{},\"senders\":0,\"active_threads\":{},\"core_budget\":\"all\",\"topology_limited\":{},\"players\":{},\"ticks\":{},\"warmup\":{},\"scenario\":\"{}\",\"seed\":{},\"seeds\":[{}],\"periods\":{},\"terrain\":\"{}\",\"git_sha\":\"{}\",\"build_flags\":\"{}\",\
\"sim_ms_p50\":{},\"sim_ms_p95\":{},\"sim_ms_p99\":{},\"sim_ms_max\":{},\"grid_ms_p50\":{},\"grid_ms_p95\":{},\"grid_ms_p99\":{},\"grid_ms_max\":{},\"fanout_pack_ms_p50\":{},\"fanout_pack_ms_p95\":{},\"fanout_pack_ms_p99\":{},\"fanout_pack_ms_max\":{},\"fanout_full_ms_p50\":{},\"fanout_full_ms_p95\":{},\"fanout_full_ms_p99\":{},\"fanout_full_ms_max\":{},\"timing_cv\":{},\"timing_valid\":{},\"flush_worker_ms_p50\":{},\"flush_worker_ms_p95\":{},\"flush_worker_ms_p99\":{},\"flush_worker_ms_max\":{},\"total_tick_ms_p50\":{},\"total_tick_ms_p95\":{},\"total_tick_ms_p99\":{},\"total_tick_ms_max\":{},\
\"scan_worker_ms_p50\":{},\"scan_worker_ms_p95\":{},\"scan_worker_ms_p99\":{},\"scan_worker_ms_max\":{},\"pack_worker_ms_p50\":{},\"pack_worker_ms_p95\":{},\"pack_worker_ms_p99\":{},\"pack_worker_ms_max\":{},\"send_worker_ms_p50\":{},\"send_worker_ms_p95\":{},\"send_worker_ms_p99\":{},\"send_worker_ms_max\":{},\"phase_sample_every\":{},\
\"avg_payload_bytes_per_player_s\":{},\"peak_payload_bytes_per_player_s\":{},\"avg_wire_bytes_per_player_s\":{},\"peak_wire_bytes_per_player_s\":{},\"avg_dgrams_per_player_s\":{},\"peak_dgrams_per_player_s\":{},\"avg_neighbors\":{},\"max_neighbors\":{},\"enters_per_tick\":{},\"leaves_per_tick\":{},\
\"segments\":{},\"payload_bytes\":{},\"wire_bytes\":{},\"bytes_sent\":{},\"messages\":{},\"send_calls\":{},\"drops\":{},\"pack_truncated\":{},\"pack_truncated_rel\":{},\"send_errors\":{},\"queue_high_water\":{},\"backpressure\":{},\"slow_kicks\":{},\"spins\":{},\
\"late_ticks_total\":{},\"window5s_count\":{},\"window5s_late_ticks_max\":{},\"window5s_peak_fanout_ms_max\":{},\"window5s_peak_fanout_ms_median\":{},\"window5s_mean_fanout_ms_median\":{},\"window5s_peak_bytes_per_player_s_max\":{},\"window5s_mean_bytes_per_player_s_median\":{},\"window5s_late_ticks\":[{}],\"window5s_peak_fanout_ms\":[{}],\"window5s_mean_fanout_ms\":[{}],\"window5s_peak_bytes_per_player_s\":[{}],\"window5s_mean_bytes_per_player_s\":[{}],\
\"rss_mib\":{},\"allocs_per_tick\":null,\"rusage_user_ms\":{},\"rusage_sys_ms\":{},\"rusage_minor_faults\":{},\"rusage_vol_ctx_sw\":{},\"rusage_invol_ctx_sw\":{}{}}}",
        esc(mode), esc(&cfg.profile), status, valid, reason, gate, esc(screening_window), host, a.workers, active_threads, topo_limited, a.players, a.ticks, a.warmup, esc(&a.scenario), a.seed, a.seed, (a.warmup + a.ticks).div_ceil(1200).max(1),
        esc(&a.terrain), esc(&git_sha()), esc(&build_flags()),
        fnum(sim.0), fnum(sim.1), fnum(sim.2), fnum(sim.3), fnum(grid.0), fnum(grid.1), fnum(grid.2), fnum(grid.3),
        fnum(fanout_pack.0), fnum(fanout_pack.1), fnum(fanout_pack.2), fnum(fanout_pack.3), ff0, ff1, ff2, ff3, fnum(tcv), tcv <= 0.05,
        fl0, fl1, fl2, fl3,
        fnum(tot.0), fnum(tot.1), fnum(tot.2), fnum(tot.3),
        fnum(scan.0), fnum(scan.1), fnum(scan.2), fnum(scan.3), fnum(pack_worker.0), fnum(pack_worker.1), fnum(pack_worker.2), fnum(pack_worker.3),
        sd0, sd1, sd2, sd3,
        crate::sink::SAMPLE_EVERY,
        fnum(avg(&payload)), fnum(peak(&payload)), fnum(avg(&wire)), fnum(peak(&wire)), fnum(avg(&dgrams)), fnum(peak(&dgrams)),
        fnum(avg(d.neigh_avg)), d.neigh_max, fnum(d.enters as f64 / a.ticks.max(1) as f64), fnum(d.leaves as f64 / a.ticks.max(1) as f64),
        d.dgrams.iter().sum::<u64>(), d.payload.iter().sum::<u64>(), d.wire.iter().sum::<u64>(),
        sent, messages, calls, drops, d.truncated, d.truncated_rel, errors, queue_counter, queue_counter, slow, queue_counter,
        modeled.late_total, w.len(), w.iter().map(|x| x.late_ticks).max().unwrap_or(0),
        fnum(peak(&worked.iter().map(|x| x.peak_fanout_ms).collect::<Vec<_>>())),
        fnum(median(worked.iter().map(|x| x.peak_fanout_ms).collect())),
        fnum(median(worked.iter().map(|x| x.mean_fanout_ms).collect())),
        fnum(peak(&worked.iter().map(|x| x.peak_bytes_per_player_s).collect::<Vec<_>>())),
        fnum(median(worked.iter().map(|x| x.mean_bytes_per_player_s).collect())),
        arr(w.iter().map(|x| x.late_ticks.to_string()).collect()), arr(w.iter().map(|x| fnum(x.peak_fanout_ms)).collect()),
        arr(w.iter().map(|x| fnum(x.mean_fanout_ms)).collect()), arr(w.iter().map(|x| fnum(x.peak_bytes_per_player_s)).collect()),
        arr(w.iter().map(|x| fnum(x.mean_bytes_per_player_s)).collect()),
        fnum(rss), fnum(ru.0), fnum(ru.1), ru.2, ru.3, ru.4, extra
    )
}

/// Mode-specific schema-v3 tail for full-send runs. Validity is propagated to
/// the top-level `status`/`valid`/`invalid_reason`, not duplicated here.
fn full_extra(f: &Full<'_>) -> String {
    let mut e = String::new();
    let mut push = |k: &str, v: String| e.push_str(&format!(",\"{k}\":{v}"));
    for (name, s) in [
        ("barrier_ms", stats_ms(f.barrier)), ("send_max_worker_ms", stats_ms(f.send_max)),
        ("session_worker_ms", stats_ms(f.session)),
        ("queue_worker_ms", stats_ms(f.queue)),
    ] {
        push(&format!("{name}_p50"), fnum(s.0));
        push(&format!("{name}_p95"), fnum(s.1));
        push(&format!("{name}_p99"), fnum(s.2));
        push(&format!("{name}_max"), fnum(s.3));
    }
    push("avg_neighbors_full", fnum(if f.viewers == 0 { 0.0 } else { f.neigh as f64 / f.viewers as f64 }));
    push("max_neighbors_full", f.neigh_max.to_string());
    push("enters_full", f.enters.to_string());
    push("leaves_full", f.leaves.to_string());
    push("bytes_attempted", f.attempted.to_string());
    push("segments_sent", f.segments.to_string());
    push("tx_drops", f.tx_drops.to_string());
    push("pack_truncated_full", f.truncated.to_string());
    push("ports", f.ports.to_string());
    push("sock_sndbuf_min", f.sndbuf.0.to_string());
    push("sock_sndbuf_max", f.sndbuf.1.to_string());
    push("sock_rcvbuf_min", f.rcvbuf.0.to_string());
    push("sock_rcvbuf_max", f.rcvbuf.1.to_string());
    push("sink_rcvbuf_min", f.sink_rcvbuf.0.to_string());
    push("sink_rcvbuf_max", f.sink_rcvbuf.1.to_string());
    push("sink_recv_dgrams", f.sink_dgrams.to_string());
    push("sink_recv_bytes", f.sink_bytes.to_string());
    push("sink_missing_est", f.sink_missing.to_string()); push("sink_surplus_est", f.sink_dgrams.saturating_sub(f.segments).to_string()); push("sink_delivered_ratio", fnum(f.delivered));
    push("sessions", f.sessions.to_string());
    push("reliable_acked", f.acked.to_string());
    e
}

fn human(cfg: &Config, d: &Data<'_>, h: &Host) {
    let a = &cfg.args;
    println!("bench_v2 {} profile={} scenario={} players={} ticks={} warmup={} workers={} seed={} host={} cores={} governor={}",
        a.mode, cfg.profile, a.scenario, a.players, a.ticks, a.warmup, a.workers, a.seed, h.cpu, h.cores, h.governor);
    println!("{:<22} {:>10} {:>10} {:>10} {:>10}", "metric", "p50", "p95", "p99", "max");
    let (fanout_pack, pack_worker) = phase_sources(d.full, d);
    let mut rows = vec![
        ("sim_ms", stats_ms(d.sim)), ("grid_ms", stats_ms(d.grid)), ("fanout_pack_ms", fanout_pack),
        ("total_tick_ms", stats_ms(d.tot)), ("scan_worker_ms", stats_ms(d.scan)), ("pack_worker_ms", pack_worker),
    ];
    if let Some(f) = d.full {
        rows.push(("fanout_full_ms", stats_ms(f.full)));
        rows.push(("flush_worker_ms", stats_ms(f.flush)));
        rows.push(("send_worker_ms", stats_ms(f.send)));
        rows.push(("barrier_ms", stats_ms(f.barrier))); rows.push(("send_max_worker_ms", stats_ms(f.send_max)));
    }
    for (name, s) in rows {
        println!("{:<22} {:>10.3} {:>10.3} {:>10.3} {:>10.3}", name, s.0, s.1, s.2, s.3);
    }
    let (nd, hz) = (a.players.max(1) as f64, core().world.tick_hz as f64);
    let (payload, wire, dgrams) = (per(d.payload, nd, hz), per(d.wire, nd, hz), per(d.dgrams, nd, hz));
    println!("payload B/player/s avg {:.1} peak {:.1}   wire avg {:.1} peak {:.1}", avg(&payload), peak(&payload), avg(&wire), peak(&wire));
    println!("dgrams/player/s avg {:.2} peak {:.2}   neighbors avg {:.2} max {}   enters/tick {:.2} leaves/tick {:.2}",
        avg(&dgrams), peak(&dgrams), avg(d.neigh_avg), d.neigh_max,
        d.enters as f64 / a.ticks.max(1) as f64, d.leaves as f64 / a.ticks.max(1) as f64);
    println!("segments {}   segments_sent {}   (late/window stats in JSON)",
        d.dgrams.iter().sum::<u64>(), d.full.map(|f| f.segments.to_string()).unwrap_or_else(|| "n/a".into()));
    if let Some(f) = d.full {
        println!("send_calls {} messages {} segments_sent {} attempted/sent B {}/{} drops {} errors {} slow_kicks {}",
            f.calls, f.messages, f.segments, f.attempted, f.sent, f.dropped, f.errors, f.slow_kicks);
        println!("loopback ports {} sndbuf {:?} rcvbuf {:?} sink_rcvbuf {:?} sink recv dgrams {} B {} missing_est {} surplus_est {} delivered {:.5}\nsessions {} reliable_acked {} valid {} {}",
            f.ports, f.sndbuf, f.rcvbuf, f.sink_rcvbuf, f.sink_dgrams, f.sink_bytes, f.sink_missing,
            f.sink_dgrams.saturating_sub(f.segments), f.delivered, f.sessions, f.acked, f.valid, f.invalid_reason.as_deref().unwrap_or(""));
    }
    let ru = rusage();
    println!("rss_mib {:.1}   rusage user/sys ms {:.1}/{:.1}", rss_mib(), ru.0, ru.1);
    let (gate, _, topo, screening_window) = gate_info(d.full.is_some(), a.workers, &a.scenario, a.ticks, h);
    let full_label = if d.full.is_some() { "measured" } else { "unmeasured" };
    println!("mode={} gate_scope={} topology_limited={} screening=true screening_window={} calibration=screening fanout_full={} drops={} pack_truncated_rel={} timing_cv={:.1}% timing_valid={} send_errors={}",
        a.mode, gate, topo, screening_window, full_label, d.truncated + d.truncated_rel + d.full.map(|f| f.dropped).unwrap_or(0), d.truncated_rel, cv(d.tot) * 100.0, cv(d.tot) <= 0.05, d.full.map(|f| f.errors).unwrap_or(0));
}

/// Read one numeric field from a legacy `bench_fanout` JSON line.
fn legacy_num(s: &str, k: &str) -> Option<f64> { let t = s.split_once(&format!("\"{k}\":"))?.1; t[..t.find([',', '}']).unwrap_or(t.len())].trim().parse().ok() }

/// Compare this run's content fields against a legacy `bench_fanout` JSON (schema v1/v2):
/// exact for wire/dgrams/neighbors/enters/leaves, derived payload within 1e-5.
fn exit_code(trunc: u64, bad: usize, full_invalid: bool) -> i32 { if trunc > 0 || full_invalid { 2 } else if bad > 0 { 1 } else { 0 } }
pub fn compare_legacy(path: &str, cfg: &Config, d: &Data<'_>) -> usize {
    let s = std::fs::read_to_string(path).unwrap_or_else(|e| { eprintln!("compare {path}: {e}"); std::process::exit(1) });
    let (n, hz) = (cfg.args.players.max(1) as f64, core().world.tick_hz as f64);
    let (wire, dg, pay) = (per(d.wire, n, hz), per(d.dgrams, n, hz), per(d.payload, n, hz));
    let rows = [("avg_bytes_per_player_s", avg(&wire)), ("peak_bytes_per_player_s", peak(&wire)), ("avg_dgrams_per_player_s", avg(&dg)), ("peak_dgrams_per_player_s", peak(&dg)), ("avg_neighbors", avg(d.neigh_avg)), ("max_neighbors", d.neigh_max as f64), ("enters_per_tick", d.enters as f64 / cfg.args.ticks.max(1) as f64), ("leaves_per_tick", d.leaves as f64 / cfg.args.ticks.max(1) as f64)];
    let mut bad = 0usize;
    for (k, v) in rows { let msg = match legacy_num(&s, k) { Some(l) if (l - v).abs() <= 1e-5 => format!("PASS {l:.6}"), Some(l) => format!("DIFF legacy {l:.6} vs v2 {v:.6}"), None => "MISSING legacy".into() }; eprintln!("compare {k}: {msg}"); bad += usize::from(!msg.starts_with("PASS")); }
    if let (Some(lw), Some(ld)) = (legacy_num(&s, "avg_bytes_per_player_s"), legacy_num(&s, "avg_dgrams_per_player_s")) {
        let (lp, vp) = (lw - 28.0 * ld, avg(&pay)); eprintln!("compare payload(derived): {} legacy {lp:.6} vs v2 {vp:.6}", if (lp - vp).abs() <= 1e-5 { "PASS" } else { "DIFF" }); bad += usize::from((lp - vp).abs() > 1e-5);
    }
    bad
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cfg(extra: &[&str]) -> Config {
        let raw: Vec<String> = ["bench_v2", "--profile", "smoke", "--ticks", "2", "--players", "10"]
            .iter().chain(extra).map(|s| s.to_string()).collect();
        crate::cli::parse_from(&raw)
    }

    fn full_cfg() -> Config {
        let mut c = cfg(&[]);
        c.args.mode = "inline-send".into();
        c
    }

    fn test_host(cores: usize) -> Host {
        Host { cpu: "test".into(), cores, logical: cores, governor: String::new(), freq_mhz: 0.0, load1: 0.0, temp_c: None, kernel: String::new() }
    }

    fn json(cfg: &Config, d: &Data<'_>, h: &Host) -> serde_json::Value {
        serde_json::from_str(&render(cfg, d, h)).unwrap_or_else(|e| panic!("schema v3 output is not valid JSON: {e}"))
    }

    fn num(j: &serde_json::Value, key: &str) -> f64 {
        j.get(key).and_then(|v| v.as_f64()).unwrap_or_else(|| panic!("missing numeric {key} in {j}"))
    }

    fn pack_json(cfg: &Config, h: &Host) -> serde_json::Value {
        let (sim, grid, tot, scan) = (vec![1.0], vec![2.0], vec![3.0], vec![4.0]);
        let (fan, pack, neigh) = (vec![10.0, 20.0, 30.0], vec![1.0, 2.0, 3.0], vec![1.0, 2.0, 3.0]);
        let b = vec![100u64, 200, 300];
        let d = Data {
            sim: &sim, grid: &grid, fan: &fan, tot: &tot, scan: &scan, pack: &pack,
            payload: &b, wire: &b, dgrams: &b, neigh_avg: &neigh, neigh_max: 3, enters: 4, leaves: 5,
            truncated: 0, truncated_rel: 0, full: None,
        };
        json(cfg, &d, h)
    }

    /// Distinct single-sample series per phase so a swapped field changes a
    /// different asserted value instead of hiding behind one shared vector.
    fn full_json(cfg: &Config, h: &Host, valid: bool, reason: Option<&str>) -> serde_json::Value {
        let (full, fanout, flush, barrier) = (vec![100.0], vec![200.0], vec![300.0], vec![400.0]);
        let (session, pack, queue, send, send_max) = (vec![500.0], vec![600.0], vec![700.0], vec![800.0], vec![900.0]);
        // Distinct top-level series too, so Data/Full field swaps are visible.
        let (sim, grid, tot, scan) = (vec![10.0], vec![20.0], vec![30.0], vec![40.0]);
        let (fan, pack_data, neigh) = (vec![50.0], vec![60.0], vec![70.0]);
        let b = vec![100u64, 200, 300];
        let f = Full {
            full: &full, fanout: &fanout, flush: &flush, barrier: &barrier, send_max: &send_max,
            session: &session, pack: &pack, queue: &queue, send: &send,
            calls: 3, messages: 4, segments: 5, attempted: 6, sent: 7, dropped: 0, errors: 0,
            tx_drops: 0, slow_kicks: 0, truncated: 0, neigh: 8, neigh_max: 2, viewers: 2,
            enters: 1, leaves: 1, ports: 16, sndbuf: (1, 2), rcvbuf: (3, 4), sink_rcvbuf: (5, 6),
            sink_dgrams: 7, sink_bytes: 8, sink_missing: 0, delivered: 0.5, sessions: 9, acked: 10,
            valid, invalid_reason: reason.map(str::to_string),
        };
        let d = Data {
            sim: &sim, grid: &grid, fan: &fan, tot: &tot, scan: &scan, pack: &pack_data,
            payload: &b, wire: &b, dgrams: &b, neigh_avg: &neigh, neigh_max: 3, enters: 4, leaves: 5,
            truncated: 0, truncated_rel: 0, full: Some(&f),
        };
        json(cfg, &d, h)
    }

    #[test]
    fn schema_v3_fixture_has_required_keys() {
        let raw = ["bench_v2", "--profile", "smoke", "--ticks", "2", "--players", "10"].map(String::from);
        let cfg = crate::cli::parse_from(&raw);
        let (v, b) = (vec![1.0, 2.0, 3.0], vec![100u64, 200, 300]);
        let d = Data { sim: &v, grid: &v, fan: &v, tot: &v, scan: &v, pack: &v, payload: &b, wire: &b, dgrams: &b, neigh_avg: &v, neigh_max: 3, enters: 4, leaves: 5, truncated: 0, truncated_rel: 0, full: None };
        let j = render(&cfg, &d, &host());
        for k in ["\"schema\":3", "\"bench\":\"bench_v2\"", "\"mode\":\"pack\"", "\"gate_scope\":\"pack-local\"", "\"host\":{", "\"payload_bytes\"", "\"window5s_late_ticks\":[", "\"rusage_user_ms\"", "\"fanout_full_ms_p50\":null", "\"flush_worker_ms_p50\":null", "\"send_worker_ms_p50\":null", "\"timing_cv\":", "\"timing_valid\":false"] {
            assert!(j.contains(k), "missing {k}");
        }
        assert_eq!(j.matches('{').count(), j.matches('}').count());
        assert!(j.contains("\"avg_neighbors\":2.000000"));
        assert_eq!(legacy_num("{\"a\":1.5}", "a"), Some(1.5));
    }

    #[test]
    fn truncation_marks_run_invalid() {
        let raw = ["bench_v2", "--profile", "smoke", "--ticks", "2", "--players", "10"].map(String::from);
        let cfg = crate::cli::parse_from(&raw);
        let (v, b) = (vec![1.0, 2.0], vec![10u64, 20]);
        let d = Data { sim: &v, grid: &v, fan: &v, tot: &v, scan: &v, pack: &v, payload: &b, wire: &b, dgrams: &b, neigh_avg: &v, neigh_max: 1, enters: 1, leaves: 1, truncated: 2, truncated_rel: 3, full: None };
        let j = render(&cfg, &d, &host());
        assert!(j.contains("\"status\":\"invalid\"") && j.contains("\"valid\":false") && j.contains("\"pack_truncated\":2") && j.contains("\"pack_truncated_rel\":3") && j.contains("\"drops\":5")); assert_eq!((exit_code(0, 0, false), exit_code(0, 1, false), exit_code(1, 0, false), exit_code(0, 0, true)), (0, 1, 2, 2));
    }

    #[test]
    fn pack_fixture_keeps_fanout_pack_and_pack_worker_distinct() {
        let j = pack_json(&cfg(&[]), &test_host(8));
        assert_eq!(j["schema"].as_u64(), Some(3));
        assert_eq!(j["bench"], "bench_v2");
        assert_eq!(j["mode"], "pack");
        assert_eq!(j["gate_scope"], "pack-local");
        assert_eq!(j["status"], "ok");
        assert_eq!(j["valid"].as_bool(), Some(true));
        assert_eq!(j["invalid_reason"], serde_json::Value::Null);
        assert_eq!(j["topology_limited"].as_bool(), Some(false));
        // Base semantics: fanout_pack_ms is the fanout wall, pack_worker_ms the pack phase.
        assert_eq!(num(&j, "fanout_pack_ms_p50"), 20.0);
        assert_eq!(j["fanout_full_ms_p50"], serde_json::Value::Null);
        assert_eq!(j["flush_worker_ms_p50"], serde_json::Value::Null);
        assert_eq!(j["send_worker_ms_p50"], serde_json::Value::Null);
        assert_eq!(num(&j, "pack_worker_ms_p50"), 2.0);
        for k in ["send_calls", "messages", "bytes_sent", "send_errors", "slow_kicks"] {
            assert_eq!(num(&j, k), 0.0, "{k} must be zero in pack mode");
        }
        assert!(j.get("segments_sent").is_none(), "segments_sent is full-send only");
        assert_eq!(num(&j, "segments"), 600.0);
        assert_eq!(num(&j, "avg_neighbors"), 2.0);
        // Pack mode has no send queue, so 0 stays the literal (unchanged) value.
        assert_eq!(num(&j, "queue_high_water"), 0.0);
        assert_eq!(num(&j, "backpressure"), 0.0);
        assert_eq!(num(&j, "spins"), 0.0);
    }

    #[test]
    fn full_fixture_maps_each_phase_field_to_its_own_series() {
        let j = full_json(&full_cfg(), &test_host(8), true, None);
        assert_eq!(j["mode"], "inline-send");
        assert_eq!(j["gate_scope"], "full-send-local");
        assert_eq!(j["status"], "ok");
        assert_eq!(j["valid"].as_bool(), Some(true));
        assert_eq!(j["invalid_reason"], serde_json::Value::Null);
        for (name, want) in [("sim_ms", 10.0), ("grid_ms", 20.0), ("total_tick_ms", 30.0), ("scan_worker_ms", 40.0)] {
            assert_eq!(num(&j, &format!("{name}_p50")), want, "{name}_p50");
        }
        assert_eq!(num(&j, "avg_neighbors"), 70.0);
        assert_eq!(j["queue_high_water"], serde_json::Value::Null);
        assert_eq!(j["backpressure"], serde_json::Value::Null);
        assert_eq!(j["spins"], serde_json::Value::Null);
        for (name, want) in [
            ("fanout_pack_ms", 200.0), ("pack_worker_ms", 600.0), ("fanout_full_ms", 100.0),
            ("flush_worker_ms", 300.0), ("send_worker_ms", 800.0), ("barrier_ms", 400.0), ("send_max_worker_ms", 900.0),
            ("session_worker_ms", 500.0), ("queue_worker_ms", 700.0),
        ] {
            for q in ["p50", "p95", "p99", "max"] {
                assert_eq!(num(&j, &format!("{name}_{q}")), want, "{name}_{q}");
            }
        }
        for (name, want) in [("barrier_ms", 400.0), ("session_worker_ms", 500.0), ("queue_worker_ms", 700.0)] {
            for q in ["p50", "p95", "p99", "max"] {
                assert_eq!(num(&j, &format!("{name}_{q}")), want, "{name}_{q}");
            }
        }
        assert_eq!(num(&j, "send_calls"), 3.0);
        assert_eq!(num(&j, "messages"), 4.0);
        assert_eq!(num(&j, "segments_sent"), 5.0);
        // Datagram accounting stays separate from sent segments.
        assert_eq!(num(&j, "segments"), 600.0);
        assert_eq!(num(&j, "bytes_sent"), 7.0);
        assert_eq!(num(&j, "bytes_attempted"), 6.0);
        assert_eq!(num(&j, "pack_truncated"), 0.0);
        assert_eq!(num(&j, "pack_truncated_full"), 0.0);
        assert_eq!(num(&j, "sock_sndbuf_min"), 1.0);
        assert_eq!(num(&j, "sock_sndbuf_max"), 2.0);
        assert_eq!(num(&j, "sock_rcvbuf_min"), 3.0);
        assert_eq!(num(&j, "sock_rcvbuf_max"), 4.0);
        assert_eq!(num(&j, "sink_rcvbuf_min"), 5.0);
        assert_eq!(num(&j, "sink_rcvbuf_max"), 6.0);
        assert_eq!(num(&j, "sink_recv_dgrams"), 7.0);
        assert_eq!(num(&j, "sink_recv_bytes"), 8.0);
        assert_eq!(num(&j, "sessions"), 9.0);
        assert_eq!(num(&j, "reliable_acked"), 10.0);
        assert!(j.get("full_valid").is_none(), "validity lives at the top level");
        assert!(j.get("full_invalid_reason").is_none(), "reason lives at the top level");
    }

    #[test]
    fn full_invalid_reason_reaches_top_level_status() {
        let reason = "sender dropped 2 segments; tx_drops 1 \"quoted\" \\ path";
        let j = full_json(&full_cfg(), &test_host(8), false, Some(reason));
        assert_eq!(j["status"], "invalid");
        assert_eq!(j["valid"].as_bool(), Some(false));
        assert_eq!(j["invalid_reason"], reason);
    }

    #[test]
    fn topology_limited_uses_effective_threads() {
        let mut c = full_cfg();
        for (workers, cores, want) in [(4usize, 4usize, true), (8, 8, false), (4, 16, true), (16, 8, true)] {
            c.args.workers = workers;
            let j = full_json(&c, &test_host(cores), true, None);
            assert_eq!(j["topology_limited"].as_bool(), Some(want), "workers={workers} cores={cores}");
            assert_eq!(j["active_threads"].as_u64(), Some(workers as u64));
        }
        // Pack mode has no sender/topology path: unchanged false even on 4 cores.
        c.args.workers = 4;
        assert_eq!(pack_json(&c, &test_host(4))["topology_limited"].as_bool(), Some(false));
    }

    #[test]
    fn receiver_window_rejects_surplus_and_loss() { assert!(crate::receiver_ok(100, 100, crate::SINK_LOSS_MAX) && crate::receiver_ok(10_000, 9_999, crate::SINK_LOSS_MAX) && !crate::receiver_ok(100, 98, crate::SINK_LOSS_MAX) && !crate::receiver_ok(100, 101, crate::SINK_LOSS_MAX)); }

    #[test]
    fn mode_comes_from_args_not_full_presence() {
        let mut c = full_cfg();
        c.args.mode = "pack".into(); // deliberately inconsistent with the full data
        assert_eq!(full_json(&c, &test_host(8), true, None)["mode"], "pack");
        assert_eq!(pack_json(&cfg(&[]), &test_host(8))["mode"], "pack");
    }
}
