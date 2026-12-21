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
}

fn avg(v: &[f64]) -> f64 { if v.is_empty() { 0.0 } else { v.iter().sum::<f64>() / v.len() as f64 } }
fn peak(v: &[f64]) -> f64 { v.iter().cloned().fold(0.0f64, f64::max) }
fn median(v: Vec<f64>) -> f64 { stats_ms(&v).0 }
fn per(v: &[u64], nd: f64, hz: f64) -> Vec<f64> { v.iter().map(|b| *b as f64 / nd * hz).collect() }
fn cv(v: &[f64]) -> f64 { let m = avg(v); if m == 0.0 { 0.0 } else { (v.iter().map(|x| (x - m).powi(2)).sum::<f64>() / v.len() as f64).sqrt() / m } }
fn build_flags() -> String { option_env!("RUSTFLAGS").unwrap_or("unset").to_string() }

pub fn emit(cfg: &Config, d: &Data<'_>, h: &Host) {
    let json = render(cfg, d, h);
    if let Some(p) = &cfg.out { if cfg.compare.as_deref() == Some(p.as_str()) { eprintln!("--out and --compare must differ"); std::process::exit(64); } std::fs::write(p, &json).unwrap_or_else(|e| { eprintln!("write {p}: {e}"); std::process::exit(1); }); }
    if cfg.args.json {
        println!("{json}");
    } else {
        human(cfg, d, h);
        println!("json={}", cfg.out.as_deref().unwrap_or("stdout(--json)"));
    }
    let bad = if d.truncated + d.truncated_rel > 0 { 0 } else if let Some(p) = &cfg.compare { compare_legacy(p, cfg, d) } else { 0 }; let code = exit_code(d.truncated + d.truncated_rel, bad); if code != 0 { std::process::exit(code); }
}

pub fn render(cfg: &Config, d: &Data<'_>, h: &Host) -> String {
    let a = &cfg.args;
    let trunc = d.truncated + d.truncated_rel;
    let (status, valid, reason) = if trunc == 0 { ("ok", true, "null".to_string()) } else { ("invalid", false, format!("\"pack_truncated:{trunc}\"")) };
    let tcv = cv(d.tot);
    let (nd, hz) = (a.players.max(1) as f64, core().world.tick_hz as f64);
    let (payload, wire, dgrams) = (per(d.payload, nd, hz), per(d.wire, nd, hz), per(d.dgrams, nd, hz));
    let tick_ms = if hz > 0.0 { 1000.0 / hz } else { 50.0 };
    let modeled = model_late_windows(d.tot, d.fan, &wire, tick_ms);
    let w = &modeled.windows;
    let worked: Vec<&Window5s> = w.iter().filter(|x| x.ticks > 0).collect();
    let (sim, grid, fan, tot, scan, pack) = (stats_ms(d.sim), stats_ms(d.grid), stats_ms(d.fan), stats_ms(d.tot), stats_ms(d.scan), stats_ms(d.pack));
    let arr = |v: Vec<String>| v.join(",");
    let host = format!("{{\"cpu\":\"{}\",\"cores\":{},\"logical\":{},\"governor\":\"{}\",\"freq_mhz\":{},\"load1\":{},\"temp_c\":{},\"kernel\":\"{}\"}}",
        esc(&h.cpu), h.cores, h.logical, esc(&h.governor), fnum(h.freq_mhz), fnum(h.load1),
        h.temp_c.map(fnum).unwrap_or_else(|| "null".into()), esc(&h.kernel));
    let (ru, rss) = (rusage(), rss_mib());
    format!(
        "{{\"schema\":3,\"bench\":\"bench_v2\",\"mode\":\"pack\",\"profile\":\"{}\",\"status\":\"{}\",\"valid\":{},\"invalid_reason\":{},\"gate_scope\":\"pack-local\",\"screening\":true,\"screening_window\":\"{}\",\"workload_version\":\"b2-legacy-workload-v1\",\"calibration\":\"screening\",\"host\":{},\"workers\":{},\"senders\":0,\"active_threads\":{},\"core_budget\":\"all\",\"topology_limited\":false,\"players\":{},\"ticks\":{},\"warmup\":{},\"scenario\":\"{}\",\"seed\":{},\"seeds\":[{}],\"periods\":{},\"terrain\":\"{}\",\"git_sha\":\"{}\",\"build_flags\":\"{}\",\
\"sim_ms_p50\":{},\"sim_ms_p95\":{},\"sim_ms_p99\":{},\"sim_ms_max\":{},\"grid_ms_p50\":{},\"grid_ms_p95\":{},\"grid_ms_p99\":{},\"grid_ms_max\":{},\"fanout_pack_ms_p50\":{},\"fanout_pack_ms_p95\":{},\"fanout_pack_ms_p99\":{},\"fanout_pack_ms_max\":{},\"fanout_full_ms_p50\":{},\"fanout_full_ms_p95\":{},\"fanout_full_ms_p99\":{},\"fanout_full_ms_max\":{},\"timing_cv\":{},\"timing_valid\":{},\"flush_worker_ms_p50\":null,\"flush_worker_ms_p95\":null,\"flush_worker_ms_p99\":null,\"flush_worker_ms_max\":null,\"total_tick_ms_p50\":{},\"total_tick_ms_p95\":{},\"total_tick_ms_p99\":{},\"total_tick_ms_max\":{},\
\"scan_worker_ms_p50\":{},\"scan_worker_ms_p95\":{},\"scan_worker_ms_p99\":{},\"scan_worker_ms_max\":{},\"pack_worker_ms_p50\":{},\"pack_worker_ms_p95\":{},\"pack_worker_ms_p99\":{},\"pack_worker_ms_max\":{},\"send_worker_ms_p50\":null,\"send_worker_ms_p95\":null,\"send_worker_ms_p99\":null,\"send_worker_ms_max\":null,\"phase_sample_every\":{},\
\"avg_payload_bytes_per_player_s\":{},\"peak_payload_bytes_per_player_s\":{},\"avg_wire_bytes_per_player_s\":{},\"peak_wire_bytes_per_player_s\":{},\"avg_dgrams_per_player_s\":{},\"peak_dgrams_per_player_s\":{},\"avg_neighbors\":{},\"max_neighbors\":{},\"enters_per_tick\":{},\"leaves_per_tick\":{},\
\"segments\":{},\"payload_bytes\":{},\"wire_bytes\":{},\"bytes_sent\":0,\"messages\":0,\"send_calls\":0,\"drops\":{},\"pack_truncated\":{},\"pack_truncated_rel\":{},\"send_errors\":0,\"queue_high_water\":0,\"backpressure\":0,\"slow_kicks\":0,\"spins\":0,\
\"late_ticks_total\":{},\"window5s_count\":{},\"window5s_late_ticks_max\":{},\"window5s_peak_fanout_ms_max\":{},\"window5s_peak_fanout_ms_median\":{},\"window5s_mean_fanout_ms_median\":{},\"window5s_peak_bytes_per_player_s_max\":{},\"window5s_mean_bytes_per_player_s_median\":{},\"window5s_late_ticks\":[{}],\"window5s_peak_fanout_ms\":[{}],\"window5s_mean_fanout_ms\":[{}],\"window5s_peak_bytes_per_player_s\":[{}],\"window5s_mean_bytes_per_player_s\":[{}],\
\"rss_mib\":{},\"allocs_per_tick\":null,\"rusage_user_ms\":{},\"rusage_sys_ms\":{},\"rusage_minor_faults\":{},\"rusage_vol_ctx_sw\":{},\"rusage_invol_ctx_sw\":{}}}",
        esc(&cfg.profile), status, valid, reason, if a.scenario == "converge" && a.ticks < 600 { "transit" } else { a.scenario.as_str() }, host, a.workers, a.workers, a.players, a.ticks, a.warmup, esc(&a.scenario), a.seed, a.seed, (a.warmup + a.ticks).div_ceil(1200).max(1),
        esc(&a.terrain), esc(&git_sha()), esc(&build_flags()),
        fnum(sim.0), fnum(sim.1), fnum(sim.2), fnum(sim.3), fnum(grid.0), fnum(grid.1), fnum(grid.2), fnum(grid.3),
        fnum(fan.0), fnum(fan.1), fnum(fan.2), fnum(fan.3), "null", "null", "null", "null", fnum(tcv), tcv <= 0.05,
        fnum(tot.0), fnum(tot.1), fnum(tot.2), fnum(tot.3),
        fnum(scan.0), fnum(scan.1), fnum(scan.2), fnum(scan.3), fnum(pack.0), fnum(pack.1), fnum(pack.2), fnum(pack.3),
        crate::sink::SAMPLE_EVERY,
        fnum(avg(&payload)), fnum(peak(&payload)), fnum(avg(&wire)), fnum(peak(&wire)), fnum(avg(&dgrams)), fnum(peak(&dgrams)),
        fnum(avg(d.neigh_avg)), d.neigh_max, fnum(d.enters as f64 / a.ticks.max(1) as f64), fnum(d.leaves as f64 / a.ticks.max(1) as f64),
        d.dgrams.iter().sum::<u64>(), d.payload.iter().sum::<u64>(), d.wire.iter().sum::<u64>(), trunc, d.truncated, d.truncated_rel,
        modeled.late_total, w.len(), w.iter().map(|x| x.late_ticks).max().unwrap_or(0),
        fnum(peak(&worked.iter().map(|x| x.peak_fanout_ms).collect::<Vec<_>>())),
        fnum(median(worked.iter().map(|x| x.peak_fanout_ms).collect())),
        fnum(median(worked.iter().map(|x| x.mean_fanout_ms).collect())),
        fnum(peak(&worked.iter().map(|x| x.peak_bytes_per_player_s).collect::<Vec<_>>())),
        fnum(median(worked.iter().map(|x| x.mean_bytes_per_player_s).collect())),
        arr(w.iter().map(|x| x.late_ticks.to_string()).collect()), arr(w.iter().map(|x| fnum(x.peak_fanout_ms)).collect()),
        arr(w.iter().map(|x| fnum(x.mean_fanout_ms)).collect()), arr(w.iter().map(|x| fnum(x.peak_bytes_per_player_s)).collect()),
        arr(w.iter().map(|x| fnum(x.mean_bytes_per_player_s)).collect()),
        fnum(rss), fnum(ru.0), fnum(ru.1), ru.2, ru.3, ru.4
    )
}

fn human(cfg: &Config, d: &Data<'_>, h: &Host) {
    let a = &cfg.args;
    println!("bench_v2 pack profile={} scenario={} players={} ticks={} warmup={} workers={} seed={} host={} cores={} governor={}",
        cfg.profile, a.scenario, a.players, a.ticks, a.warmup, a.workers, a.seed, h.cpu, h.cores, h.governor);
    println!("{:<22} {:>10} {:>10} {:>10} {:>10}", "metric", "p50", "p95", "p99", "max");
    for (name, s) in [("sim_ms", stats_ms(d.sim)), ("grid_ms", stats_ms(d.grid)), ("fanout_pack_ms", stats_ms(d.fan)), ("total_tick_ms", stats_ms(d.tot)), ("scan_worker_ms", stats_ms(d.scan)), ("pack_worker_ms", stats_ms(d.pack))] {
        println!("{:<22} {:>10.3} {:>10.3} {:>10.3} {:>10.3}", name, s.0, s.1, s.2, s.3);
    }
    let (nd, hz) = (a.players.max(1) as f64, core().world.tick_hz as f64);
    let (payload, wire, dgrams) = (per(d.payload, nd, hz), per(d.wire, nd, hz), per(d.dgrams, nd, hz));
    println!("payload B/player/s avg {:.1} peak {:.1}   wire avg {:.1} peak {:.1}", avg(&payload), peak(&payload), avg(&wire), peak(&wire));
    println!("dgrams/player/s avg {:.2} peak {:.2}   neighbors avg {:.2} max {}   enters/tick {:.2} leaves/tick {:.2}",
        avg(&dgrams), peak(&dgrams), avg(d.neigh_avg), d.neigh_max,
        d.enters as f64 / a.ticks.max(1) as f64, d.leaves as f64 / a.ticks.max(1) as f64);
    println!("segments {}   (late/window stats in JSON)", d.dgrams.iter().sum::<u64>());
    let ru = rusage();
    println!("rss_mib {:.1}   rusage user/sys ms {:.1}/{:.1}", rss_mib(), ru.0, ru.1);
    println!("mode=pack gate_scope=pack-local screening=true screening_window={} calibration=screening fanout_full=unmeasured drops={} pack_truncated_rel={} timing_cv={:.1}% timing_valid={} send_errors=0", if a.scenario == "converge" && a.ticks < 600 { "transit" } else { a.scenario.as_str() }, d.truncated + d.truncated_rel, d.truncated_rel, cv(d.tot) * 100.0, cv(d.tot) <= 0.05);
}

/// Read one numeric field from a legacy `bench_fanout` JSON line.
fn legacy_num(s: &str, k: &str) -> Option<f64> { let t = s.split_once(&format!("\"{k}\":"))?.1; t[..t.find([',', '}']).unwrap_or(t.len())].trim().parse().ok() }

/// Compare this run's content fields against a legacy `bench_fanout` JSON (schema v1/v2):
/// exact for wire/dgrams/neighbors/enters/leaves, derived payload within 1e-5.
fn exit_code(trunc: u64, bad: usize) -> i32 { if trunc > 0 { 2 } else if bad > 0 { 1 } else { 0 } }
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

    #[test]
    fn schema_v3_fixture_has_required_keys() {
        let raw = ["bench_v2", "--profile", "smoke", "--ticks", "2", "--players", "10"].map(String::from);
        let cfg = crate::cli::parse_from(&raw);
        let (v, b) = (vec![1.0, 2.0, 3.0], vec![100u64, 200, 300]);
        let d = Data { sim: &v, grid: &v, fan: &v, tot: &v, scan: &v, pack: &v, payload: &b, wire: &b, dgrams: &b, neigh_avg: &v, neigh_max: 3, enters: 4, leaves: 5, truncated: 0, truncated_rel: 0 };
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
        let d = Data { sim: &v, grid: &v, fan: &v, tot: &v, scan: &v, pack: &v, payload: &b, wire: &b, dgrams: &b, neigh_avg: &v, neigh_max: 1, enters: 1, leaves: 1, truncated: 2, truncated_rel: 3 };
        let j = render(&cfg, &d, &host());
        assert!(j.contains("\"status\":\"invalid\"") && j.contains("\"valid\":false") && j.contains("\"pack_truncated\":2") && j.contains("\"pack_truncated_rel\":3") && j.contains("\"drops\":5")); assert_eq!((exit_code(0, 0), exit_code(0, 1), exit_code(1, 0)), (0, 1, 2));
    }
}
