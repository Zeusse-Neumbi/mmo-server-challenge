use crate::judge::{ratio, Limits};
use crate::metrics::{C, M};

/// The conformance checklist: every core check, its sample count, and pass /
/// fail. A check that never ran counts as a failure, so a silent server can't
/// pass. Returns true when everything passed.
pub(crate) fn checklist(w: &M, players: usize, secs: f64, odds_ok: bool, odds_conclusive: bool, odds_notes: &[String], map_note: &str, locks: Option<(u64, u64)>) -> bool {
    let g = |c: C| w.get(c);
    let slots = g(C::tick_slots);
    let mut rows: Vec<(Option<bool>, String, String)> = Vec::new();
    let mut row = |ok: Option<bool>, name: &str, detail: String| rows.push((ok, name.to_string(), detail));
    let need = |n: u64, ok: bool| if n == 0 { None } else { Some(ok) };
    // the map was checked at startup (an invalid one never gets this far)
    row(Some(true), "terrain map valid", map_note.to_string());
    // rate-style checks (same limits as a scored run)
    row(Some(w.welcomed as f64 >= Limits::POPULATION * players as f64), "players connected", format!("{} of {players} (need 99%)", w.welcomed));
    let (p95, p99) = (w.tick_lat.pct(0.95), w.tick_lat.pct(0.99));
    row(need(w.tick_lat.count() as u64, p95 < Limits::TICK_P95 && p99 < Limits::TICK_P99), "tick timing", format!("jitter p95 {p95:.0} ms, p99 {p99:.0} ms (limits {:.0} / {:.0})", Limits::TICK_P95, Limits::TICK_P99));
    let cov = slots as f64 / (players as f64 * 20.0 * secs).max(1.0);
    row(need(slots, cov >= Limits::TICK_COVERAGE), "20 ticks a second", format!("{:.0}% of expected tick slots", cov * 100.0));
    let missed = ratio(g(C::missed_ticks).max(slots.saturating_sub(g(C::ticks))), slots.max(1));
    let drops = ratio(g(C::drops) + g(C::connect_fail), g(C::connects).max(w.welcomed));
    row(need(slots, missed + drops < Limits::MISSED_PLUS_DROPS), "missed ticks + drops", format!("{:.2}% + {:.2}%", missed * 100.0, drops * 100.0));
    let (i95, i99) = (w.input_lat.pct(0.95), w.input_lat.pct(0.99));
    row(need(w.input_lat.count() as u64, i95 < Limits::INPUT_P95 && i99 < Limits::INPUT_P99), "input latency", format!("p95 {i95:.0} ms, p99 {i99:.0} ms ({} samples)", w.input_lat.count()));
    let vis_n = g(C::vis_near) + g(C::vis_far);
    let vis_f = g(C::vis_near_fail) + g(C::vis_far_fail);
    row(need(vis_n, 1.0 - ratio(vis_f, vis_n) >= Limits::VIS), "visibility", format!("near {}/{} missed, far {}/{} missed", g(C::vis_near_fail), g(C::vis_near), g(C::vis_far_fail), g(C::vis_far)));
    row(need(g(C::over_checks), ratio(g(C::over_fail), g(C::over_checks)) <= Limits::OVER), "nobody beyond 155 units", format!("{} of {} records too far", g(C::over_fail), g(C::over_checks)));
    // exact checks
    let exact: &[(&str, C, C)] = &[
        ("positions exact", C::pos_fail, C::pos_checks),
        ("movement exact", C::move_fail, C::move_checks),
        ("move acks", C::move_ack_fail, C::move_acks),
        ("hotspot position", C::hotspot_fail, C::hotspot_checks),
        ("hotspot announced", C::hotspot_missing, C::hotspot_due),
        ("USE balances exact", C::ledger_fail, C::uses),
        ("USE answered in 2 ticks", C::use_late, C::uses),
        ("USE answered within 2 s", C::use_noreply, C::uses),
        ("too-early USE rejected", C::probe_fail, C::probes),
        ("layer switches exact", C::layer_fail, C::layer_checks),
        ("terrain respected", C::terrain_fail, C::terrain_checks),
        ("illegal LAYER rejected", C::layer_probe_fail, C::layer_probes),
        ("LAYER reject reasons", C::layer_reason_fail, C::layer_probes),
    ];
    for (name, f, n) in exact {
        let ok = ratio(g(*f), g(*n).max(1)) <= Limits::EXACT || g(*f) <= 1;
        row(need(g(*n), ok), name, format!("{} wrong of {}", g(*f), g(*n)));
    }
    // a map that locks layers: bots walk to cells that allow a locked layer and ask
    // for it. Counted over the whole run: testers often get there before the window.
    if let Some((n, f)) = locks {
        let detail = if n == 0 { "no bot reached a cell that allows a locked layer".to_string() } else { format!("{f} accepted or wrong reason of {n} (want REJECT 17)") };
        row(need(n, f == 0), "locked LAYER rejected (17)", detail);
    }
    let rej = ratio(g(C::unexpected_rejects), g(C::uses) + g(C::move_acks) / 20);
    row(Some(rej <= Limits::UNEXPECTED_REJECTS || g(C::unexpected_rejects) <= 2), "legal actions accepted", format!("{} wrongly rejected", g(C::unexpected_rejects)));
    row(Some(g(C::proto_violations) == 0), "valid frames and datagrams", format!("{} violations", g(C::proto_violations)));
    let odds = if !odds_conclusive { None } else { Some(odds_ok) };
    row(odds, "USE odds within 5 sigma", if odds_notes.is_empty() { "matches data/core.json".into() } else { odds_notes.join("; ") });

    eprintln!();
    eprintln!("CONFORMANCE CHECK: {players} players for {secs:.0} s");
    let mut bad = 0;
    for (ok, name, detail) in &rows {
        let mark = match ok {
            Some(true) => "PASS",
            Some(false) => "FAIL",
            None => "NOT RUN",
        };
        if *ok != Some(true) {
            bad += 1;
        }
        eprintln!("  {mark:<8} {name:<26} {detail}");
    }
    if bad == 0 {
        eprintln!("CONFORMANT: every core check passed. Next step: a ramp on the official box.");
    } else {
        eprintln!("NOT CONFORMANT: {bad} check(s) failed or never ran (NOT RUN means the server never gave the bots a chance to check it).");
    }
    bad == 0
}
