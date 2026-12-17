//! Real-wall paced tick records and modeled-vs-real late/window comparison
//! (Bench v2 B10). Real values come from the production `TickPacer`; the model
//! replays the same recorded work durations through the E1.2 `model_late_windows`.

use crate::metrics::{esc, fnum, model_late_windows, stats_ms, LateWindows};

#[derive(Clone, Copy, Debug, Default)]
pub struct PacedTick {
    /// Pre-sleep tick end since the first measured tick (model `t_end`).
    pub end_ms: f64, pub tick_ms: f64, pub work_ms: f64,
    pub fan_ms: f64, pub wire: u64, pub late: bool, pub rebased: bool,
}

/// Measured tick series handed to the metrics renderer.
#[derive(Clone, Copy, Debug, Default)]
pub struct PacedRun<'a> { pub ticks: &'a [PacedTick], pub elapsed_ms: f64, pub stopped: Option<&'static str> }

/// One real-elapsed 5 s window, same aggregation semantics as `Window5s`.
#[derive(Clone, Debug, Default)]
pub struct RealWindow {
    pub ticks: usize, pub late_ticks: u64, pub peak_fanout_ms: f64, pub peak_bytes_per_player_s: f64,
}

/// Real pacing outcome plus its offline model difference.
#[derive(Clone, Debug, Default)]
pub struct Summary {
    pub windows: Vec<RealWindow>, pub late: u64, pub rebases: u64, pub late_ratio: f64,
    pub modeled: LateWindows, pub late_delta: i64, pub window_late_delta: Vec<i64>,
    pub peak_fanout_delta_max: f64,
    pub elapsed_ms: f64, pub scheduled_ms: f64, pub elapsed_offset_ms: f64,
    pub tick_ms: Vec<f64>, pub valid: bool, pub invalid_reason: Option<String>,
    pub stopped: Option<&'static str>,
}

fn bps(t: &PacedTick, players: usize, hz: f64) -> f64 { t.wire as f64 / players.max(1) as f64 * hz }

/// Aggregate into real-elapsed 5 s windows. As in `model_late_windows`, the
/// closing tick's peak/mean stay in the closing window while its late
/// increment lands in the next one (production's report-before-classify order).
pub fn real_windows(ticks: &[PacedTick], players: usize, hz: f64) -> Vec<RealWindow> {
    let mut out = Vec::new();
    let mut cur = RealWindow::default();
    let mut window_start = 0.0;
    for t in ticks {
        cur.ticks += 1;
        cur.peak_fanout_ms = cur.peak_fanout_ms.max(t.fan_ms);
        cur.peak_bytes_per_player_s = cur.peak_bytes_per_player_s.max(bps(t, players, hz));
        if t.end_ms - window_start >= 5000.0 {
            out.push(std::mem::take(&mut cur));
            window_start = t.end_ms;
        }
        if t.late { cur.late_ticks += 1; }
    }
    if cur.ticks > 0 || cur.late_ticks > 0 { out.push(cur); }
    out
}

/// Compare real paced ticks with the offline model and flag untrustworthy runs
/// (rebases, mostly-late, noisy host).
pub fn summarize(
    ticks: &[PacedTick], players: usize, hz: f64, elapsed_ms: f64,
    stopped: Option<&'static str>, load1: f64, cores: usize,
) -> Summary {
    let work: Vec<f64> = ticks.iter().map(|t| t.work_ms).collect();
    let fan: Vec<f64> = ticks.iter().map(|t| t.fan_ms).collect();
    let rate: Vec<f64> = ticks.iter().map(|t| bps(t, players, hz)).collect();
    let modeled = model_late_windows(&work, &fan, &rate, 1000.0 / hz);
    let windows = real_windows(ticks, players, hz);
    let late = ticks.iter().filter(|t| t.late).count() as u64;
    let rebases = ticks.iter().filter(|t| t.rebased).count() as u64;
    let late_ratio = late as f64 / ticks.len().max(1) as f64;
    let window_late_delta = windows.iter().zip(&modeled.windows)
        .map(|(r, m)| r.late_ticks as i64 - m.late_ticks as i64).collect();
    let peak_fanout_delta_max = windows.iter().zip(&modeled.windows)
        .map(|(r, m)| (r.peak_fanout_ms - m.peak_fanout_ms).abs()).fold(0.0, f64::max);
    let mut reasons = Vec::new();
    if ticks.is_empty() { reasons.push("no paced ticks recorded".to_string()); }
    if rebases > 0 { reasons.push(format!("rebased {rebases} tick(s): host could not hold the deadline")); }
    if late_ratio > 0.5 { reasons.push(format!("late on {late}/{} ticks (>50%)", ticks.len())); }
    if load1 > cores as f64 { reasons.push(format!("noisy host: load1 {load1:.2} > cores {cores}")); }
    let valid = reasons.is_empty();
    Summary {
        windows, late, rebases, late_ratio, late_delta: late as i64 - modeled.late_total as i64,
        window_late_delta, peak_fanout_delta_max,
        elapsed_ms, scheduled_ms: ticks.len() as f64 * (1000.0 / hz),
        elapsed_offset_ms: elapsed_ms - modeled.final_now_ms,
        modeled, tick_ms: ticks.iter().map(|t| t.tick_ms).collect(), valid,
        invalid_reason: (!valid).then(|| reasons.join("; ")), stopped,
    }
}

fn join<T: ToString>(v: impl Iterator<Item = T>) -> String {
    v.map(|x| x.to_string()).collect::<Vec<_>>().join(",")
}

/// Schema-v3 paced field tail (all fields prefixed `pace_`).
pub fn json_fields(s: &Summary) -> String {
    let st = stats_ms(&s.tick_ms);
    format!(
        ",\"pace_mode\":\"real-wall\",\"pace_late_ticks\":{},\"pace_rebase_ticks\":{},\"pace_late_ratio\":{},\
\"pace_modeled_late_ticks\":{},\"pace_late_delta\":{},\"pace_window_late_delta\":[{}],\
\"pace_peak_fanout_ms_delta_max\":{},\
\"pace_elapsed_ms\":{},\"pace_scheduled_ms\":{},\"pace_elapsed_offset_ms\":{},\
\"pace_tick_ms_p50\":{},\"pace_tick_ms_p95\":{},\"pace_tick_ms_p99\":{},\"pace_tick_ms_max\":{},\
\"pace_window5s_count\":{},\"pace_window5s_late_ticks\":[{}],\"pace_window5s_peak_fanout_ms\":[{}],\
\"pace_window5s_peak_bytes_per_player_s\":[{}],\"pace_model_window5s_late_ticks\":[{}],\
\"pace_valid\":{},\"pace_invalid_reason\":{},\"pace_stop\":{}",
        s.late, s.rebases, fnum(s.late_ratio), s.modeled.late_total, s.late_delta,
        join(s.window_late_delta.iter()),
        fnum(s.peak_fanout_delta_max),
        fnum(s.elapsed_ms), fnum(s.scheduled_ms), fnum(s.elapsed_offset_ms),
        fnum(st.0), fnum(st.1), fnum(st.2), fnum(st.3),
        s.windows.len(), join(s.windows.iter().map(|w| w.late_ticks)),
        join(s.windows.iter().map(|w| fnum(w.peak_fanout_ms))),
        join(s.windows.iter().map(|w| fnum(w.peak_bytes_per_player_s))),
        join(s.modeled.windows.iter().map(|w| w.late_ticks)),
        s.valid,
        s.invalid_reason.as_ref().map(|r| format!("\"{}\"", esc(r))).unwrap_or_else(|| "null".into()),
        s.stopped.map(|r| format!("\"{}\"", esc(r))).unwrap_or_else(|| "null".into()),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};
    use tide_server::game::pacing::{Pace, TickPacer};

    /// Synthetic schedules through the production pacer must match the model
    /// for every E1.2/#55 vector.
    fn paced_from(work: &[u64]) -> Vec<PacedTick> {
        let start = Instant::now();
        let mut p = TickPacer::new(start, Duration::from_millis(50), 2);
        let mut now = start;
        work.iter().map(|&w| {
            now += Duration::from_millis(w);
            let end = now;
            let late = match p.advance(now) {
                Pace::OnTime { deadline } => { now = deadline; false }
                Pace::Late { .. } => true,
            };
            PacedTick { end_ms: (end - start).as_secs_f64() * 1000.0, work_ms: w as f64,
                fan_ms: 1.0, wire: 100, late, ..PacedTick::default() }
        }).collect()
    }

    #[test]
    fn real_pacer_matches_model_vectors() {
        let mut v55 = vec![40u64; 100];
        v55.extend(vec![40u64; 99]);
        v55.extend([60, 40]);
        let mut v99 = vec![40u64; 99];
        v99.push(60);
        for work in [vec![55, 46], vec![40, 20, 15, 60], vec![10, 60], v99, v55] {
            let s = summarize(&paced_from(&work), 10, 20.0, 0.0, None, 0.0, 4);
            assert_eq!(s.late, s.modeled.late_total, "late total for {work:?}");
            assert!(s.window_late_delta.iter().all(|d| *d == 0), "window late for {work:?}");
            assert_eq!(s.windows.len(), s.modeled.windows.len(), "window count for {work:?}");
        }
    }

    #[test]
    fn validity_flags_rebase_late_and_noisy_host() {
        let ticks: Vec<PacedTick> = (0..10).map(|i| PacedTick {
            work_ms: 60.0, late: true, rebased: i == 3, ..PacedTick::default()
        }).collect();
        let s = summarize(&ticks, 10, 20.0, 500.0, Some("cap"), 99.0, 4);
        assert!(!s.valid);
        let r = s.invalid_reason.clone().unwrap();
        assert!(r.contains("rebased 1") && r.contains("late on") && r.contains("noisy host"), "{r}");
        assert!(json_fields(&s).contains("\"pace_stop\":\"cap\""));
    }
}
