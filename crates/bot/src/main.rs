//! The load-test bot. Bots play the core contract every entry speaks
//! (docs/CORE.md): they walk, crowd the hotspot and USE, and cross-check
//! everything the server tells them.
//!
//!   tide-bot --host 127.0.0.1 --port 7000 --ports 16 --seed 1 --threads 4 \
//!            --mode ramp --start 1000 --step 1000 --step-secs 60 --window 45 [--max 100000] [--half 500]
//!   tide-bot ... --mode hold --count 5000 --secs 300 [--warmup ramp|instant]
//!   tide-bot ... --mode check [--count 200 --secs 120]   (quick conformance checklist)
//!   UDP is the default (official runs are UDP); --transport tcp talks to a server started with --transport tcp
//!   add --terrain <map file> when the game has a terrain map (docs/CORE.md -> Terrain);
//!   official runs pass the entry's own map file to both the server and the bots
//!
//! A hold first ramps up to `--count` at the ramp's pace (`--start`, `--step`,
//! `--step-secs`; steps aren't judged), then judges `--secs` at that count. So
//! the confirmation sees the same crowd the ramp did: players who joined early
//! have spread out, and the Big Frenzy is where it would be in the ramp.
//! `--warmup instant` connects everyone at once instead, which bunches the
//! whole population on the beach and is much harsher than the ramp.
//!
//! `--seed` must equal the server's HOTSPOT_SEED. Prints one line per step and
//! writes a JSON report with --out. Exit code: 0 valid run, 2 run invalid
//! (odds or protocol), 3 load generator stalled (void).

mod check;
mod cli;
mod judge;
mod metrics;
mod nav;
mod shard;

use check::checklist;
use cli::{arg, check_args};
use judge::{evaluate, label, odds_report, print_line, ratio, Limits, Verdict};
use metrics::{C, M};
use std::net::{SocketAddr, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

fn main() {
    check_args();
    std::panic::set_hook(Box::new(|info| {
        eprintln!("tide-bot crashed: {info}. RUN INVALID");
        std::process::exit(2);
    }));
    let host: String = arg("--host", "127.0.0.1".to_string());
    let port: u16 = arg("--port", 7000);
    let nports: u16 = arg("--ports", 16);
    let seed: u64 = arg("--seed", 1);
    let threads: usize = arg("--threads", std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4));
    let mode: String = arg("--mode", "ramp".to_string());
    // check = a short instant-warmup hold that prints a pass/fail checklist
    let check = mode == "check";
    let mode = if check { "hold".to_string() } else { mode };
    let start: usize = arg("--start", 1000);
    let step: usize = arg("--step", 1000);
    let step_secs: u64 = arg("--step-secs", 60);
    let window: u64 = arg("--window", 45);
    let max: usize = arg("--max", 1_000_000);
    // after the first failing step, drop this many players and judge once more (0 = off)
    let half: usize = arg("--half", 500);
    let count: usize = arg("--count", if check { 200 } else { 1000 });
    let secs: u64 = arg("--secs", if check { 120 } else { 300 });
    let churn: f64 = arg("--churn", 0.01);
    let warmup: String = arg("--warmup", if check { "instant" } else { "ramp" }.to_string());
    let instant = mode == "hold" && warmup == "instant";
    let out: String = arg("--out", String::new());
    let udp = arg("--transport", "udp".to_string()) == "udp";
    let bot_seed: u64 = arg("--bot-seed", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos() as u64);
    let terrain: String = arg("--terrain", String::new());

    // The terrain map: the bots check it against the core map rules before
    // anything else, since a map decides where crowds can stand.
    let map = if terrain.is_empty() || terrain == "none" {
        Ok(tide::map::TerrainMap::open())
    } else {
        tide::map::TerrainMap::load(&terrain).map_err(|e| vec![e])
    };
    let (map, map_note) = match map.and_then(|m| m.validate().map(|s| (m, s))) {
        Ok((m, s)) => {
            let what = if terrain.is_empty() || terrain == "none" { "no map: open world".to_string() } else { terrain.clone() };
            let locked = if m.free & ((1u8 << s.layers) - 1) != (1u8 << s.layers) - 1 { format!(", free layers {:X}, hotspot layers {:X}", m.free, m.hot) } else { String::new() };
            let note = format!("{what} ({} layer{}{locked}, {:.1}% blocked, connected)", s.layers, if s.layers == 1 { "" } else { "s" }, 100.0 * s.blocked_share());
            (m, note)
        }
        Err(errs) => {
            eprintln!("terrain map invalid: {}", errs.join("; "));
            if check {
                eprintln!();
                eprintln!("CONFORMANCE CHECK");
                eprintln!("  {:<8} {:<26} {}", "FAIL", "terrain map valid", errs.join("; "));
                eprintln!("NOT CONFORMANT: the terrain map breaks the core map rules (docs/CORE.md -> Terrain).");
                std::process::exit(1);
            }
            eprintln!("RUN INVALID: the terrain map breaks the core map rules");
            std::process::exit(2);
        }
    };
    eprintln!("terrain: {map_note}");
    let nav = nav::Nav::new(map, seed, bot_seed);

    let mut addrs: Vec<SocketAddr> = Vec::new();
    for p in port..port + nports {
        if let Ok(mut it) = format!("{host}:{p}").to_socket_addrs() {
            if let Some(a) = it.next() {
                addrs.push(a);
            }
        }
    }
    assert!(!addrs.is_empty(), "no server address");

    let stop = Arc::new(AtomicBool::new(false));
    let ids = Arc::new(Mutex::new(std::collections::HashSet::new()));
    let mut targets = Vec::new();
    let mut outs = Vec::new();
    let mut beats = Vec::new();
    let mut joins = Vec::new();
    let per_shard_rate = |n: usize| (n / threads / (step_secs as usize / 2).max(1)).max(25);
    let rate = if instant { (count / threads / 20).max(25) } else { per_shard_rate(step.max(start)) };
    for i in 0..threads {
        let target = Arc::new(AtomicUsize::new(0));
        let out = Arc::new(Mutex::new(M::default()));
        let beat = Arc::new(AtomicU64::new(0));
        targets.push(target.clone());
        outs.push(out.clone());
        beats.push(beat.clone());
        let cfg = shard::ShardCfg {
            id: i,
            addrs: addrs.clone(),
            seed,
            bot_seed,
            target,
            out,
            beat,
            stop: stop.clone(),
            churn_per_min: churn,
            connect_per_sec: rate,
            udp,
            nav: nav.clone(),
            ids: ids.clone(),
        };
        joins.push(std::thread::Builder::new().name(format!("shard-{i}")).spawn(move || shard::run(cfg)).unwrap());
    }
    // watchdog: a stalled shard would silently stop contributing numbers
    {
        let beats = beats.clone();
        std::thread::spawn(move || {
            let mut last: Vec<(u64, Instant)> = beats.iter().map(|b| (b.load(Ordering::Relaxed), Instant::now())).collect();
            loop {
                std::thread::sleep(Duration::from_secs(1));
                for (i, b) in beats.iter().enumerate() {
                    let v = b.load(Ordering::Relaxed);
                    if v != last[i].0 {
                        last[i] = (v, Instant::now());
                    } else if last[i].1.elapsed() > Duration::from_secs(5) {
                        eprintln!("load generator shard {i} stalled: RUN VOID");
                        std::process::exit(3);
                    }
                }
            }
        });
    }
    let set_total = |n: usize| {
        for (i, t) in targets.iter().enumerate() {
            let share = n / threads + if i < n % threads { 1 } else { 0 };
            t.store(share, Ordering::Relaxed);
        }
    };
    let snapshot = || {
        let mut m = M::default();
        for o in &outs {
            m.merge(&o.lock().unwrap());
        }
        m
    };

    eprintln!("tide-bot: {threads} shards -> {host}:{port}..{} | mode {} | seed {seed}", port + nports - 1, if check { "check" } else { mode.as_str() });
    let mut steps_json = Vec::new();
    let mut best_pass: usize = 0;
    let mut void = false;
    let mut hold_window: Option<(M, f64)> = None;
    let t_start = Instant::now();

    if mode == "hold" {
        if !instant {
            // warm up exactly like the ramp, without judging the steps
            let mut n = start.min(count);
            loop {
                set_total(n);
                eprintln!("  warmup: {n} players");
                if n >= count {
                    break;
                }
                std::thread::sleep(Duration::from_secs(step_secs));
                n = (n + step).min(count);
            }
        }
        set_total(count);
        let t_join = Instant::now();
        let mut next_note = Duration::from_secs(10);
        loop {
            std::thread::sleep(Duration::from_secs(1));
            let m = snapshot();
            if m.welcomed as usize >= count * 99 / 100 {
                break;
            }
            let waited = t_join.elapsed();
            if waited >= next_note {
                next_note += Duration::from_secs(10);
                eprintln!(
                    "  waiting for players: {} of {count} welcomed after {}s ({} protocol violations so far)",
                    m.welcomed,
                    waited.as_secs(),
                    m.get(C::proto_violations)
                );
            }
            if check && m.welcomed == 0 && waited > Duration::from_secs(30) {
                eprintln!();
                eprintln!("CONFORMANCE CHECK");
                eprintln!("  {:<8} {:<26} no bot got a WELCOME within 30 s", "FAIL", "join");
                eprintln!(
                    "NOT CONFORMANT: nothing answered HELLO on {transport} {host}:{port}..{}. Is the server running with HOTSPOT_SEED and PORT={port}, on {transport}, and answering HELLO with WELCOME? (any protocol violations are printed above)",
                    port + nports - 1,
                    transport = if udp { "UDP" } else { "TCP" }
                );
                std::process::exit(1);
            }
            // a check always goes on to judge after 60 s (the population check then reports who never joined)
            if (check && waited > Duration::from_secs(60)) || t_start.elapsed() > Duration::from_secs(600 + (count / step.max(1)) as u64 * step_secs) {
                eprintln!("  only {} of {count} players welcomed; judging anyway", m.welcomed);
                break;
            }
        }
        std::thread::sleep(Duration::from_secs(10));
        let a = snapshot();
        let t_a = Instant::now();
        let mut next_print = Instant::now() + Duration::from_secs(30);
        let end = Instant::now() + Duration::from_secs(secs);
        // per hotspot period: how much of the chasing crowd reached it (sampled 1 s before the jump)
        let mut chase_seen = (a.get(C::chase_n), a.get(C::chase_in), a.get(C::chase_near));
        let mut chase_prev = chase_seen;
        while Instant::now() < end {
            std::thread::sleep(Duration::from_secs(1));
            let now_m = snapshot();
            let cur = (now_m.get(C::chase_n), now_m.get(C::chase_in), now_m.get(C::chase_near));
            if cur != chase_seen && cur == chase_prev {
                let (n, i, near) = (cur.0 - chase_seen.0, cur.1 - chase_seen.1, cur.2 - chase_seen.2);
                eprintln!(
                    "  hotspot period: {i} of {n} chasers inside the radius ({:.0}%), {near} within 1.5 radii where they aim ({:.0}%)",
                    100.0 * ratio(i, n),
                    100.0 * ratio(near, n)
                );
                chase_seen = cur;
            }
            chase_prev = cur;
            if Instant::now() >= next_print {
                next_print += Duration::from_secs(30);
                let w = snapshot().minus(&a);
                let (v, fails, _) = evaluate(&w, count, t_a.elapsed().as_secs_f64());
                eprintln!("  .. {} so far: {}", label(&v), fails.join("; "));
            }
        }
        let w = snapshot().minus(&a);
        let (mut v, mut fails, json) = evaluate(&w, count, t_a.elapsed().as_secs_f64());
        // the crowd has to form: terrain may not keep the chasers from following the
        // hotspot (docs/CORE.md -> Terrain, rule 6). Not in a check, where bots are new.
        let (cn, cnear) = (w.get(C::chase_n), w.get(C::chase_near));
        if !check && cn > 0 && ratio(cnear, cn) < Limits::CHASE_NEAR {
            fails.push(format!("only {:.0}% of chasers reached the hotspot (need {:.0}%)", 100.0 * ratio(cnear, cn), 100.0 * Limits::CHASE_NEAR));
            if v != Verdict::Void {
                v = Verdict::Fail;
            }
        }
        print_line(count, &w, &v, &fails);
        steps_json.push(json);
        hold_window = Some((w, t_a.elapsed().as_secs_f64()));
        match v {
            Verdict::Pass => best_pass = count,
            Verdict::Void => void = true,
            Verdict::Fail => {}
        }
    } else {
        let mut n = start;
        while n <= max {
            set_total(n);
            let step_start = Instant::now();
            std::thread::sleep(Duration::from_secs(step_secs.saturating_sub(window)));
            let a = snapshot();
            let t_a = Instant::now();
            std::thread::sleep(Duration::from_secs(step_secs).saturating_sub(step_start.elapsed()));
            let w = snapshot().minus(&a);
            let (v, fails, json) = evaluate(&w, n, t_a.elapsed().as_secs_f64());
            print_line(n, &w, &v, &fails);
            steps_json.push(json);
            match v {
                Verdict::Pass => best_pass = n,
                Verdict::Fail => {
                    // half step: a server between two steps gets credit for it
                    if half > 0 && half < step && best_pass + step == n {
                        let m = n - step + half;
                        set_total(m);
                        let step_start = Instant::now();
                        std::thread::sleep(Duration::from_secs(step_secs.saturating_sub(window)));
                        let a = snapshot();
                        let t_a = Instant::now();
                        std::thread::sleep(Duration::from_secs(step_secs).saturating_sub(step_start.elapsed()));
                        let w = snapshot().minus(&a);
                        let (v, fails, json) = evaluate(&w, m, t_a.elapsed().as_secs_f64());
                        print_line(m, &w, &v, &fails);
                        steps_json.push(json);
                        match v {
                            Verdict::Pass => best_pass = m,
                            Verdict::Void => void = true,
                            Verdict::Fail => {}
                        }
                    }
                    break;
                }
                Verdict::Void => {
                    void = true;
                    break;
                }
            }
            n += step;
        }
    }
    let total = snapshot();
    let (odds_ok, conclusive, odds_notes) = odds_report(&total);
    eprintln!(
        "odds over the whole run: {} {}",
        if !odds_ok { "FAIL" } else if conclusive { "PASS" } else { "INCONCLUSIVE" },
        odds_notes.join("; ")
    );
    let valid = odds_ok && (conclusive || mode != "hold");
    if check {
        let conformant = match &hold_window {
            Some((w, secs)) => checklist(w, count, *secs, odds_ok, conclusive, &odds_notes, &map_note, nav.lock.is_some().then(|| (total.get(C::lock_probes), total.get(C::lock_fail)))),
            None => false,
        };
        stop.store(true, Ordering::Relaxed);
        if void {
            eprintln!("(the load generator itself fell behind: close other programs and rerun)");
        }
        std::process::exit(if conformant { 0 } else { 1 });
    }
    if void {
        eprintln!("the load generator was overloaded during the last step: add load-generator capacity and rerun that step");
    }
    let score = if valid { best_pass } else { 0 };
    if !valid {
        eprintln!("RUN INVALID: {}", if !odds_ok { "odds test failed" } else { "not enough samples for the odds test" });
    }
    let bpps = if total.get(C::tick_slots) > 0 { total.get(C::bytes_in) as f64 / (total.get(C::tick_slots) as f64 / 20.0) } else { 0.0 };
    eprintln!("SCORE (highest passing step): {score} players | tie-break: {bpps:.0} bytes/player/s");
    if !out.is_empty() {
        let json = format!(
            "{{\"mode\":{mode:?},\"score\":{score},\"valid\":{valid},\"void\":{void},\"bytes_per_player_s\":{bpps:.0},\"odds_pass\":{odds_ok},\"odds_conclusive\":{conclusive},\"odds_notes\":[{}],\"steps\":[{}]}}",
            odds_notes.iter().map(|f| format!("{f:?}")).collect::<Vec<_>>().join(","),
            steps_json.join(",")
        );
        if let Some(dir) = std::path::Path::new(&out).parent().filter(|d| !d.as_os_str().is_empty()) {
            let _ = std::fs::create_dir_all(dir);
        }
        match std::fs::write(&out, json) {
            Ok(()) => eprintln!("report written to {out}"),
            Err(e) => eprintln!("could not write the report to {out}: {e}"),
        }
    }
    stop.store(true, Ordering::Relaxed);
    for j in joins {
        let _ = j.join();
    }
    if !valid {
        std::process::exit(2);
    }
}
