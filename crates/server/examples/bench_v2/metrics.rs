//! Schema v3 report for `bench_v2` pack mode (B2 first version).
//!
//! Percentiles, the modeled late/5 s-window pacing and RSS/rusage helpers are
//! shared verbatim with the historical `bench_fanout` metrics module (path
//! include, no copy) so both benches use identical definitions. This module
//! adds only the v3 envelope (identity/host/workload/phase/bytes/control).

use crate::cli::Config;
use tide::core::core;

#[allow(dead_code, clippy::too_many_arguments)]
#[path = "../bench_fanout/metrics.rs"]
mod legacy;

pub use legacy::{esc, fnum, model_late_windows, rss_mib, rusage, stats_ms, Window5s};

pub type Stat = (f64, f64, f64, f64);

pub struct Host {
    pub cpu: String,
    pub cores: usize,
    pub logical: usize,
    pub governor: String,
    pub freq_mhz: f64,
    pub load1: f64,
    pub temp_c: Option<f64>,
    pub kernel: String,
}

fn read(path: &str) -> Option<String> {
    std::fs::read_to_string(path).ok().map(|s| s.trim().to_string())
}

pub fn host() -> Host {
    let cpu = std::fs::read_to_string("/proc/cpuinfo").ok()
        .and_then(|t| t.lines().find(|l| l.starts_with("model name")).map(|l| l.split(':').nth(1).unwrap_or("").trim().to_string()))
        .unwrap_or_default();
    Host {
        cpu,
        cores: std::thread::available_parallelism().map(|n| n.get()).unwrap_or(0),
        logical: std::thread::available_parallelism().map(|n| n.get()).unwrap_or(0),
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
    pub sim: &'a [f64],
    pub grid: &'a [f64],
    pub fan: &'a [f64],
    pub tot: &'a [f64],
    pub scan: &'a [f64],
    pub pack: &'a [f64],
    pub payload: &'a [u64],
    pub wire: &'a [u64],
    pub dgrams: &'a [u64],
    pub neigh_avg: &'a [f64],
    pub neigh_max: u32,
    pub enters: u64,
    pub leaves: u64,
}

pub struct Report {
    pub profile: String,
    pub players: usize,
    pub ticks: usize,
    pub warmup: usize,
    pub workers: usize,
    pub seed: u64,
    pub scenario: String,
    pub terrain: String,
    pub git_sha: String,
    pub sim: Stat,
    pub grid: Stat,
    pub fan: Stat,
    pub tot: Stat,
    pub scan: Stat,
    pub pack: Stat,
    pub send: Stat,
    pub payload_avg: f64,
    pub payload_peak: f64,
    pub wire_avg: f64,
    pub wire_peak: f64,
    pub dgram_avg: f64,
    pub dgram_peak: f64,
    pub neigh_avg: f64,
    pub neigh_max: u32,
    pub enters_pt: f64,
    pub leaves_pt: f64,
    pub segs: u64,
    pub payload_bytes: u64,
    pub wire_bytes: u64,
    pub late_total: u64,
    pub windows: Vec<Window5s>,
    pub rss: f64,
    pub ru: (f64, f64, i64, i64, i64),
}

fn avg(v: &[f64]) -> f64 {
    if v.is_empty() { 0.0 } else { v.iter().sum::<f64>() / v.len() as f64 }
}

fn peak(v: &[f64]) -> f64 {
    v.iter().cloned().fold(0.0f64, f64::max)
}

fn median(v: &[f64]) -> f64 {
    stats_ms(v).0
}

impl Report {
    pub fn new(cfg: &Config, d: &Data<'_>) -> Self {
        let a = &cfg.args;
        let nd = a.players.max(1) as f64;
        let hz = core().world.tick_hz as f64;
        let per = |v: &[u64]| -> Vec<f64> { v.iter().map(|b| *b as f64 / nd * hz).collect() };
        let payload = per(d.payload);
        let wire = per(d.wire);
        let dgrams = per(d.dgrams);
        let tick_ms = if hz > 0.0 { 1000.0 / hz } else { 50.0 };
        let modeled = model_late_windows(d.tot, d.fan, &wire, tick_ms);
        Self {
            profile: cfg.profile.clone(),
            players: a.players,
            ticks: a.ticks,
            warmup: a.warmup,
            workers: a.workers,
            seed: a.seed,
            scenario: a.scenario.clone(),
            terrain: a.terrain.clone(),
            git_sha: git_sha(),
            sim: stats_ms(d.sim),
            grid: stats_ms(d.grid),
            fan: stats_ms(d.fan),
            tot: stats_ms(d.tot),
            scan: stats_ms(d.scan),
            pack: stats_ms(d.pack),
            send: (0.0, 0.0, 0.0, 0.0),
            payload_avg: avg(&payload),
            payload_peak: peak(&payload),
            wire_avg: avg(&wire),
            wire_peak: peak(&wire),
            dgram_avg: avg(&dgrams),
            dgram_peak: peak(&dgrams),
            neigh_avg: avg(d.neigh_avg),
            neigh_max: d.neigh_max,
            enters_pt: d.enters as f64 / a.ticks.max(1) as f64,
            leaves_pt: d.leaves as f64 / a.ticks.max(1) as f64,
            segs: d.dgrams.iter().sum(),
            payload_bytes: d.payload.iter().sum(),
            wire_bytes: d.wire.iter().sum(),
            late_total: modeled.late_total,
            windows: modeled.windows,
            rss: rss_mib(),
            ru: rusage(),
        }
    }

    pub fn json(&self, h: &Host) -> String {
        let w = &self.windows;
        let worked: Vec<&Window5s> = w.iter().filter(|x| x.ticks > 0).collect();
        let arr = |v: Vec<String>| v.join(",");
        let mm = |v: Vec<f64>| median(&v);
        let win_late = arr(w.iter().map(|x| x.late_ticks.to_string()).collect());
        let win_pf = arr(w.iter().map(|x| fnum(x.peak_fanout_ms)).collect());
        let win_mf = arr(w.iter().map(|x| fnum(x.mean_fanout_ms)).collect());
        let win_pb = arr(w.iter().map(|x| fnum(x.peak_bytes_per_player_s)).collect());
        let win_mb = arr(w.iter().map(|x| fnum(x.mean_bytes_per_player_s)).collect());
        let host = format!("{{\"cpu\":\"{}\",\"cores\":{},\"logical\":{},\"governor\":\"{}\",\"freq_mhz\":{},\"load1\":{},\"temp_c\":{},\"kernel\":\"{}\"}}",
            esc(&h.cpu), h.cores, h.logical, esc(&h.governor), fnum(h.freq_mhz), fnum(h.load1),
            h.temp_c.map(fnum).unwrap_or_else(|| "null".into()), esc(&h.kernel));
        format!(
            "{{\"schema\":3,\"bench\":\"bench_v2\",\"mode\":\"pack\",\"profile\":\"{}\",\"status\":\"ok\",\"valid\":true,\"invalid_reason\":null,\"gate_scope\":\"pack-local\",\"screening\":true,\"workload_version\":\"b2-legacy-workload-v1\",\"calibration\":\"screening\",\"host\":{},\"workers\":{},\"senders\":0,\"active_threads\":{},\"core_budget\":\"all\",\"topology_limited\":false,\"players\":{},\"ticks\":{},\"warmup\":{},\"scenario\":\"{}\",\"seed\":{},\"seeds\":[{}],\"periods\":1,\"terrain\":\"{}\",\"git_sha\":\"{}\",\"build_flags\":\"{}\",\
\"sim_ms_p50\":{},\"sim_ms_p95\":{},\"sim_ms_p99\":{},\"sim_ms_max\":{},\"grid_ms_p50\":{},\"grid_ms_p95\":{},\"grid_ms_p99\":{},\"grid_ms_max\":{},\"fanout_pack_ms_p50\":{},\"fanout_pack_ms_p95\":{},\"fanout_pack_ms_p99\":{},\"fanout_pack_ms_max\":{},\"fanout_full_ms_p50\":{},\"fanout_full_ms_p95\":{},\"fanout_full_ms_p99\":{},\"fanout_full_ms_max\":{},\"flush_worker_ms_p50\":0.000000,\"flush_worker_ms_p95\":0.000000,\"flush_worker_ms_p99\":0.000000,\"flush_worker_ms_max\":0.000000,\"total_tick_ms_p50\":{},\"total_tick_ms_p95\":{},\"total_tick_ms_p99\":{},\"total_tick_ms_max\":{},\
\"scan_worker_ms_p50\":{},\"scan_worker_ms_p95\":{},\"scan_worker_ms_p99\":{},\"scan_worker_ms_max\":{},\"pack_worker_ms_p50\":{},\"pack_worker_ms_p95\":{},\"pack_worker_ms_p99\":{},\"pack_worker_ms_max\":{},\"send_worker_ms_p50\":0.000000,\"send_worker_ms_p95\":0.000000,\"send_worker_ms_p99\":0.000000,\"send_worker_ms_max\":0.000000,\"phase_sample_every\":{},\
\"avg_payload_bytes_per_player_s\":{},\"peak_payload_bytes_per_player_s\":{},\"avg_wire_bytes_per_player_s\":{},\"peak_wire_bytes_per_player_s\":{},\"avg_dgrams_per_player_s\":{},\"peak_dgrams_per_player_s\":{},\"avg_neighbors\":{},\"max_neighbors\":{},\"enters_per_tick\":{},\"leaves_per_tick\":{},\
\"segments\":{},\"payload_bytes\":{},\"wire_bytes\":{},\"bytes_sent\":0,\"messages\":0,\"send_calls\":0,\"drops\":0,\"send_errors\":0,\"queue_high_water\":0,\"backpressure\":0,\"slow_kicks\":0,\"spins\":0,\
\"late_ticks_total\":{},\"window5s_count\":{},\"window5s_late_ticks_max\":{},\"window5s_peak_fanout_ms_max\":{},\"window5s_peak_fanout_ms_median\":{},\"window5s_mean_fanout_ms_median\":{},\"window5s_peak_bytes_per_player_s_max\":{},\"window5s_mean_bytes_per_player_s_median\":{},\"window5s_late_ticks\":[{}],\"window5s_peak_fanout_ms\":[{}],\"window5s_mean_fanout_ms\":[{}],\"window5s_peak_bytes_per_player_s\":[{}],\"window5s_mean_bytes_per_player_s\":[{}],\
\"rss_mib\":{},\"allocs_per_tick\":null,\"rusage_user_ms\":{},\"rusage_sys_ms\":{},\"rusage_minor_faults\":{},\"rusage_vol_ctx_sw\":{},\"rusage_invol_ctx_sw\":{}}}",
            esc(&self.profile), host, self.workers, self.workers, self.players, self.ticks, self.warmup,
            esc(&self.scenario), self.seed, self.seed, esc(&self.terrain), esc(&self.git_sha),
            esc(&std::env::var("RUSTFLAGS").unwrap_or_default()),
            fnum(self.sim.0), fnum(self.sim.1), fnum(self.sim.2), fnum(self.sim.3),
            fnum(self.grid.0), fnum(self.grid.1), fnum(self.grid.2), fnum(self.grid.3),
            fnum(self.fan.0), fnum(self.fan.1), fnum(self.fan.2), fnum(self.fan.3),
            fnum(self.fan.0), fnum(self.fan.1), fnum(self.fan.2), fnum(self.fan.3),
            fnum(self.tot.0), fnum(self.tot.1), fnum(self.tot.2), fnum(self.tot.3),
            fnum(self.scan.0), fnum(self.scan.1), fnum(self.scan.2), fnum(self.scan.3),
            fnum(self.pack.0), fnum(self.pack.1), fnum(self.pack.2), fnum(self.pack.3),
            crate::sink::SAMPLE_EVERY,
            fnum(self.payload_avg), fnum(self.payload_peak), fnum(self.wire_avg), fnum(self.wire_peak),
            fnum(self.dgram_avg), fnum(self.dgram_peak), fnum(self.neigh_avg), self.neigh_max,
            fnum(self.enters_pt), fnum(self.leaves_pt),
            self.segs, self.payload_bytes, self.wire_bytes,
            self.late_total, w.len(), w.iter().map(|x| x.late_ticks).max().unwrap_or(0),
            fnum(peak(&worked.iter().map(|x| x.peak_fanout_ms).collect::<Vec<_>>())),
            fnum(mm(worked.iter().map(|x| x.peak_fanout_ms).collect())),
            fnum(mm(worked.iter().map(|x| x.mean_fanout_ms).collect())),
            fnum(peak(&worked.iter().map(|x| x.peak_bytes_per_player_s).collect::<Vec<_>>())),
            fnum(mm(worked.iter().map(|x| x.mean_bytes_per_player_s).collect())),
            win_late, win_pf, win_mf, win_pb, win_mb,
            fnum(self.rss), fnum(self.ru.0), fnum(self.ru.1), self.ru.2, self.ru.3, self.ru.4
        )
    }

    pub fn human(&self, h: &Host) {
        println!("bench_v2 pack profile={} scenario={} players={} ticks={} warmup={} workers={} seed={} host={} cores={} governor={}",
            self.profile, self.scenario, self.players, self.ticks, self.warmup, self.workers, self.seed, h.cpu, h.cores, h.governor);
        println!("{:<22} {:>10} {:>10} {:>10} {:>10}", "metric", "p50", "p95", "p99", "max");
        for (name, s) in [("sim_ms", self.sim), ("grid_ms", self.grid), ("fanout_pack_ms", self.fan), ("total_tick_ms", self.tot), ("scan_worker_ms", self.scan), ("pack_worker_ms", self.pack), ("send_worker_ms", self.send)] {
            println!("{:<22} {:>10.3} {:>10.3} {:>10.3} {:>10.3}", name, s.0, s.1, s.2, s.3);
        }
        println!("payload bytes/player/s avg {:.1} peak {:.1}   wire avg {:.1} peak {:.1}", self.payload_avg, self.payload_peak, self.wire_avg, self.wire_peak);
        println!("dgrams/player/s avg {:.2} peak {:.2}   neighbors avg {:.2} max {}", self.dgram_avg, self.dgram_peak, self.neigh_avg, self.neigh_max);
        println!("enters/tick {:.2} leaves/tick {:.2}   segments {}   late_ticks_total {}   windows {}", self.enters_pt, self.leaves_pt, self.segs, self.late_total, self.windows.len());
        println!("rss_mib {:.1}   rusage user/sys ms {:.1}/{:.1}", self.rss, self.ru.0, self.ru.1);
        println!("mode=pack gate_scope=pack-local screening=true calibration=screening drops=0 send_errors=0");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schema_v3_fixture_has_required_keys() {
        let raw = ["bench_v2", "--profile", "smoke", "--ticks", "2", "--players", "10"];
        let cfg = crate::cli::parse_from(&raw.map(String::from));
        let v = vec![1.0, 2.0, 3.0];
        let b = vec![100u64, 200, 300];
        let d = Data { sim: &v, grid: &v, fan: &v, tot: &v, scan: &v, pack: &v, payload: &b, wire: &b, dgrams: &b, neigh_avg: &v, neigh_max: 3, enters: 4, leaves: 5 };
        let j = Report::new(&cfg, &d).json(&host());
        for k in ["\"schema\":3", "\"bench\":\"bench_v2\"", "\"mode\":\"pack\"", "\"gate_scope\":\"pack-local\"", "\"host\":{", "\"payload_bytes\"", "\"window5s_late_ticks\":[", "\"rusage_user_ms\""] {
            assert!(j.contains(k), "missing {k}");
        }
        assert_eq!(j.matches('{').count(), j.matches('}').count());
        assert!(j.contains("\"avg_neighbors\":2.000000"));
    }
}
