use crate::metrics::{C, M};

/// Pass/fail thresholds. Mirrored in docs/CORE.md and PRD §6.
pub(crate) struct Limits;
impl Limits {
    pub(crate) const TICK_P95: f64 = 50.0;
    pub(crate) const TICK_P99: f64 = 100.0;
    /// missed ticks + dropped connections, combined
    pub(crate) const MISSED_PLUS_DROPS: f64 = 0.005;
    pub(crate) const VIS: f64 = 0.999;
    pub(crate) const OVER: f64 = 0.0001;
    /// rule checks: tolerate only tiny bot-side races
    pub(crate) const EXACT: f64 = 0.002;
    pub(crate) const LOGIN_TIMEOUTS: f64 = 0.001;
    pub(crate) const UNEXPECTED_REJECTS: f64 = 0.01;
    pub(crate) const POPULATION: f64 = 0.99;
    pub(crate) const TICK_COVERAGE: f64 = 0.85;
    pub(crate) const LOOP_SLOW: f64 = 0.01;
    /// wall-clock input -> effect
    pub(crate) const INPUT_P95: f64 = 100.0;
    pub(crate) const INPUT_P99: f64 = 150.0;
    /// at least this many USE answers per player-minute (bots USE far more)
    pub(crate) const USES_PER_BOT_MIN: f64 = 1.0;
    /// in a hold, at least this share of chasers within 1.5 radii of the hotspot 1 s before each jump
    pub(crate) const CHASE_NEAR: f64 = 0.5;
    /// Traffic budget per player per second. Above it, an overloaded load
    /// generator is the server's doing, so the step fails instead of voiding.
    pub(crate) const BUDGET_BYTES: f64 = 100_000.0;
    pub(crate) const BUDGET_DGRAMS: f64 = 100.0;
}

pub(crate) fn ratio(a: u64, b: u64) -> f64 {
    if b == 0 {
        0.0
    } else {
        a as f64 / b as f64
    }
}

#[derive(PartialEq)]
pub(crate) enum Verdict {
    Pass,
    Fail,
    /// the load generator itself was overloaded: the step says nothing about the server
    Void,
}

/// Evaluate a window. Returns (verdict, list of failures, json).
pub(crate) fn evaluate(w: &M, players: usize, window_secs: f64) -> (Verdict, Vec<String>, String) {
    let mut fails = Vec::new();
    let g = |c: C| w.get(c);
    let slots = g(C::tick_slots);
    let p50 = w.tick_lat.pct(0.50);
    let p95 = w.tick_lat.pct(0.95);
    let p99 = w.tick_lat.pct(0.99);
    if w.tick_lat.count() == 0 {
        fails.push("no ticks received".into());
    }
    if p95 >= Limits::TICK_P95 {
        fails.push(format!("tick p95 {p95:.0}ms"));
    }
    if p99 >= Limits::TICK_P99 {
        fails.push(format!("tick p99 {p99:.0}ms"));
    }
    let in95 = w.input_lat.pct(0.95);
    let in99 = w.input_lat.pct(0.99);
    if w.input_lat.count() >= 200 {
        if in95 >= Limits::INPUT_P95 {
            fails.push(format!("input latency p95 {in95:.0}ms"));
        }
        if in99 >= Limits::INPUT_P99 {
            fails.push(format!("input latency p99 {in99:.0}ms"));
        }
    }
    // ticks a connected bot should have received but didn't (silent connections count)
    let missed = ratio(g(C::missed_ticks).max(slots.saturating_sub(g(C::ticks))), slots.max(1));
    let drops = ratio(g(C::drops) + g(C::connect_fail), g(C::connects).max(w.welcomed));
    if missed + drops >= Limits::MISSED_PLUS_DROPS {
        fails.push(format!("missed ticks {:.2}% + dropped connections {:.2}%", missed * 100.0, drops * 100.0));
    }
    if (w.welcomed as f64) < Limits::POPULATION * players as f64 {
        fails.push(format!("only {} of {players} players connected", w.welcomed));
    }
    if (slots as f64) < Limits::TICK_COVERAGE * players as f64 * 20.0 * window_secs {
        fails.push(format!("tick coverage {slots} slots"));
    }
    if g(C::proto_violations) > 0 {
        fails.push(format!("protocol violations {}", g(C::proto_violations)));
    }
    let vis_n = g(C::vis_near) + g(C::vis_far);
    let vis = 1.0 - ratio(g(C::vis_near_fail) + g(C::vis_far_fail), vis_n);
    if vis < Limits::VIS {
        fails.push(format!(
            "visibility {:.3}% (near fail {}/{}, far fail {}/{})",
            vis * 100.0,
            g(C::vis_near_fail),
            g(C::vis_near),
            g(C::vis_far_fail),
            g(C::vis_far)
        ));
    }
    let over = ratio(g(C::over_fail), g(C::over_checks));
    if over > Limits::OVER {
        fails.push(format!("over-sharing {:.3}%", over * 100.0));
    }
    let exact: &[(&str, C, C)] = &[
        ("positions", C::pos_fail, C::pos_checks),
        ("movement", C::move_fail, C::move_checks),
        ("move acks", C::move_ack_fail, C::move_acks),
        ("hotspot position", C::hotspot_fail, C::hotspot_checks),
        ("hotspot announcements", C::hotspot_missing, C::hotspot_due),
        ("USE balance", C::ledger_fail, C::uses),
        ("USE answered late", C::use_late, C::uses),
        ("USE unanswered", C::use_noreply, C::uses),
        ("too-early USE accepted", C::probe_fail, C::probes),
        ("layer switches", C::layer_fail, C::layer_checks),
        ("terrain", C::terrain_fail, C::terrain_checks),
        ("illegal LAYER accepted", C::layer_probe_fail, C::layer_probes),
        ("wrong LAYER reject reason", C::layer_reason_fail, C::layer_probes),
        ("locked LAYER accepted", C::lock_fail, C::lock_probes),
    ];
    for (name, f, n) in exact {
        let r = ratio(g(*f), g(*n).max(1));
        if r > Limits::EXACT && g(*f) > 1 {
            fails.push(format!("{name} {}/{}", g(*f), g(*n)));
        }
    }
    let rej = ratio(g(C::unexpected_rejects), g(C::uses) + g(C::move_acks) / 20);
    if rej > Limits::UNEXPECTED_REJECTS && g(C::unexpected_rejects) > 2 {
        fails.push(format!("legal actions rejected {:.2}%", rej * 100.0));
    }
    // the action has to actually work
    let bot_minutes = slots as f64 / 1200.0;
    if bot_minutes > 10.0 && (g(C::uses) as f64) < Limits::USES_PER_BOT_MIN * bot_minutes {
        fails.push(format!("only {:.2} USE answers per player-minute", g(C::uses) as f64 / bot_minutes));
    }
    let lt = ratio(g(C::login_timeouts), g(C::connects));
    if lt > Limits::LOGIN_TIMEOUTS && g(C::login_timeouts) > 1 {
        fails.push(format!("login timeouts {:.2}%", lt * 100.0));
    }
    let bpps = if slots > 0 { g(C::bytes_in) as f64 / (slots as f64 / 20.0) } else { 0.0 };
    let slow = ratio(g(C::loop_slow), g(C::loop_iters));
    let dpps = if slots > 0 { g(C::dgrams_in) as f64 / (slots as f64 / 20.0) } else { 0.0 };
    let over_budget = bpps > Limits::BUDGET_BYTES || dpps > Limits::BUDGET_DGRAMS;
    if over_budget && slow > Limits::LOOP_SLOW {
        fails.push(format!("over traffic budget: {:.0} KB and {dpps:.0} datagrams per player-second", bpps / 1000.0));
    }
    let verdict = if slow > Limits::LOOP_SLOW && !over_budget {
        fails.insert(0, format!("VOID: load generator overloaded ({:.1}% slow loop iterations)", slow * 100.0));
        Verdict::Void
    } else if fails.is_empty() {
        Verdict::Pass
    } else {
        Verdict::Fail
    };
    let json = format!(
        "{{\"players\":{players},\"verdict\":\"{}\",\"tick_p50\":{p50},\"tick_p95\":{p95},\"tick_p99\":{p99},\"input_p95\":{in95},\"input_p99\":{in99},\"missed\":{missed},\"drops\":{drops},\"visibility\":{vis},\"bytes_per_player_s\":{bpps:.0},\"counters\":{{{}}},\"failures\":[{}]}}",
        match verdict {
            Verdict::Pass => "pass",
            Verdict::Fail => "fail",
            Verdict::Void => "void",
        },
        crate::metrics::COUNTER_NAMES.iter().enumerate().map(|(i, n)| format!("\"{n}\":{}", w.c[i])).collect::<Vec<_>>().join(","),
        fails.iter().map(|f| format!("{f:?}")).collect::<Vec<_>>().join(",")
    );
    (verdict, fails, json)
}

/// Run-wide odds test: USE outcomes within 5 sigma of data/core.json.
/// Returns (ok, conclusive, notes).
pub(crate) fn odds_report(t: &M) -> (bool, bool, Vec<String>) {
    let c = tide::core::core();
    let mut fails = Vec::new();
    let n: u64 = t.outcomes.iter().sum();
    if n < 1000 {
        return (true, false, vec![format!("USE odds untested ({n} samples)")]);
    }
    let total = c.total_weight() as f64;
    for (i, o) in c.use_.outcomes.iter().enumerate() {
        let p = o.weight as f64 / total;
        let e = n as f64 * p;
        let seen = t.outcomes[i] as f64;
        let z = (seen - e) / (e * (1.0 - p)).sqrt().max(1.0);
        if z.abs() > 5.0 {
            fails.push(format!("USE outcome {} seen {seen} expected {e:.0}", o.name));
        }
    }
    (fails.is_empty(), true, fails)
}

pub(crate) fn label(v: &Verdict) -> &'static str {
    match v {
        Verdict::Pass => "PASS",
        Verdict::Fail => "FAIL",
        Verdict::Void => "VOID",
    }
}

pub(crate) fn print_line(n: usize, w: &M, v: &Verdict, fails: &[String]) {
    let vis_n = w.get(C::vis_near) + w.get(C::vis_far);
    let vis_f = w.get(C::vis_near_fail) + w.get(C::vis_far_fail);
    eprintln!(
        "{:>7} players | {} | tick jitter p50 {:.0} p95 {:.0} p99 {:.0} ms | input p95 {:.0} ms | vis {:.3}% ({} checks) | moves {} uses {} | chasers at the hotspot {:.0}% | {}",
        n,
        label(v),
        w.tick_lat.pct(0.5),
        w.tick_lat.pct(0.95),
        w.tick_lat.pct(0.99),
        w.input_lat.pct(0.95),
        if vis_n == 0 { 100.0 } else { 100.0 * (1.0 - vis_f as f64 / vis_n as f64) },
        vis_n,
        w.get(C::move_checks),
        w.get(C::uses),
        100.0 * ratio(w.get(C::chase_in), w.get(C::chase_n)),
        fails.join("; ")
    );
}
