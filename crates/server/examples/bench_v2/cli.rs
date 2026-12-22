//! Flags, fast profiles, topology/core-budget resolution and validation for
//! `bench_v2`. `Args` keeps the exact field set of the historical `bench_fanout`
//! args so its scenario module can be shared verbatim for parity; the resolved
//! worker/sender budget lives in `Topology` (see `Config`).

pub struct Args {
    pub players: usize,
    /// Historical parity field for the shared `bench_fanout` scenario `Args`
    /// shape; bench_v2's resolved thread budget is `Topology::workers`.
    #[allow(dead_code)]
    pub workers: usize,
    pub terrain: String, pub seed: u64, pub ticks: usize,
    pub warmup: usize, pub scenario: String, pub mode: String, pub json: bool,
}

/// Resolved thread/core budget for this run (B5). `active_threads` is the
/// compute budget (`workers + senders`); auxiliary I/O threads are reported in
/// `total_threads` but do not consume the compute budget.
#[derive(Clone, Debug, PartialEq)]
pub struct Topology {
    pub cores: usize,
    pub workers: usize,
    pub senders: usize,
    pub rx_threads: usize,
    pub active_threads: usize,
    pub total_threads: usize,
    pub core_budget: String,
    pub oversubscribed: bool,
    pub topology_limited: bool,
    pub next_step: String,
}

pub struct Config { pub args: Args, pub profile: String, pub out: Option<String>, pub compare: Option<String>, pub ports: usize, pub topo: Topology }

fn bad(msg: &str) -> ! { eprintln!("bench_v2: {msg}"); std::process::exit(64) }

fn val(raw: &[String], i: usize) -> String {
    raw.get(i + 1).cloned().unwrap_or_else(|| bad(&format!("missing value for {}", raw[i])))
}

pub fn parse_args() -> Config {
    let raw: Vec<String> = std::env::args().collect();
    parse_from(&raw)
}

/// Resolve `--workers`/`--senders`/`--core-budget` into a `Topology`
/// (`03-cli-ux-and-profiles.md` §6): `all` keeps the local default
/// `workers = min(cores, 4)`; `matched` derives `workers = cores` (or
/// `cores - senders`, rejecting `senders >= cores`) and rejects `--workers`;
/// `explicit` keeps the flags and labels `workers + senders > cores` as
/// oversubscribed. Senders exist only with a sender backend (inline records 0);
/// `rx_threads` is 0 until a paced mode (B10) reports real RX threads.
pub fn resolve_topology(cores: usize, mode: &str, budget: &str, workers: Option<usize>, senders: Option<usize>, sink_threads: usize) -> Result<Topology, String> {
    if cores == 0 { return Err("no available cores reported by the host".into()); }
    if !matches!(budget, "all" | "matched" | "explicit") {
        return Err(format!("--core-budget must be all|matched|explicit (got {budget})"));
    }
    let inline = mode == "inline-send";
    let sender_mode = mode == "sender-send"; // modeled budget only; runnable sender mode is B6
    let senders = if sender_mode { senders.unwrap_or(2) } else { 0 };
    let workers = match budget {
        "matched" => {
            if workers.is_some() {
                return Err("--core-budget matched derives --workers; use --core-budget explicit to sweep".into());
            }
            if sender_mode {
                if senders >= cores {
                    return Err(format!("--core-budget matched needs senders < cores ({senders} >= {cores})"));
                }
                cores - senders
            } else {
                cores
            }
        }
        _ => workers.unwrap_or(cores.min(4)),
    };
    if workers == 0 { return Err("--workers must be > 0".into()); }
    let active_threads = workers.checked_add(senders).ok_or("workers + senders overflow")?;
    let oversubscribed = active_threads > cores;
    let topology_sensitive = inline || sender_mode;
    let topology_limited = oversubscribed || (topology_sensitive && (cores < 8 || active_threads < 8));
    let rx_threads = 0;
    let aux_io_threads = if topology_sensitive { sink_threads } else { 0 }; // drained discard sinks
    let total_threads = active_threads.checked_add(rx_threads).and_then(|n| n.checked_add(1))
        .and_then(|n| n.checked_add(aux_io_threads)).ok_or("thread count overflow")?;
    let mut next_step = String::new();
    if topology_sensitive && (cores < 8 || active_threads < 8) {
        next_step.push_str(if cores < 8 { "local host has <8 cores: topology-limited, rerun on target-like 8-vCPU or official milestone for a hard gate" } else { "compute budget <8 threads: topology-limited, raise --workers or use --core-budget matched" });
    }
    if oversubscribed {
        if !next_step.is_empty() { next_step.push_str("; "); }
        next_step.push_str("oversubscribed: reduce --workers/--senders or use --core-budget matched");
    }
    Ok(Topology {
        cores, workers, senders, rx_threads, active_threads, total_threads,
        core_budget: budget.to_string(), oversubscribed, topology_limited, next_step,
    })
}

fn explain(profile: &str, a: &Args, topo: &Topology) {
    println!("bench_v2 explain: mode={} profile={} core_budget={}", a.mode, profile, topo.core_budget);
    if a.mode == "inline-send" {
        println!("  includes: B1 production fanout core, production send_tick/Tx inline queue, flush_workers barrier,");
        println!("            real loopback UDP/GSO over --ports sockets, drained discard sink; gate_scope=full-send-local");
        println!("  excludes: sender threads/queues (B6), real ENA/loadgen, official calibration; not a hard threading gate");
    } else {
        println!("  includes: B1 production fanout core + production Packer (no sockets); gate_scope=pack-local");
        println!("  excludes: send/Tx/flush/barrier, kernel path, official calibration; best for shared CPU/AOI/packing");
    }
    println!("  topology: cores={} workers={} senders={} rx={} active={} total={} oversubscribed={} topology_limited={}",
        topo.cores, topo.workers, topo.senders, topo.rx_threads, topo.active_threads, topo.total_threads,
        topo.oversubscribed, topo.topology_limited);
    if !topo.next_step.is_empty() { println!("  next: {}", topo.next_step); }
    println!("  next: json=--json ; host lock: flock /tmp/opencode/mmo-cpu-bench.lock -c '<cmd>'");
}

pub fn parse_from(raw: &[String]) -> Config {
    // Profile and mode first: explicit flags below override the defaults.
    let mut profile = String::from("quick");
    let mut mode_sel = String::from("pack");
    for (i, a) in raw.iter().enumerate() {
        if a == "--profile" { profile = val(raw, i); }
        if a == "--mode" { mode_sel = val(raw, i); }
    }
    let inline = mode_sel == "inline-send";
    let (mut players, mut ticks, mut warmup, scenario) = match profile.as_str() {
        "smoke" => (2_000, if inline { 30 } else { 100 }, 10, "mixed"),
        // 120 ticks after the converge jump is a transit window, not settled convergence (needs ~600+); labelled as such. A 700-tick run exceeds the 60 s quick cap on the 4-core host.
        "quick" => (20_000, if inline { 60 } else { 120 }, 20, "converge"),
        // Full-path evidence rep (B4 gate): one 700-tick converge rep.
        "standard" => (20_000, 700, 40, "converge"),
        "custom" => (20_000, 200, 20, "mixed"),
        other => bad(&format!("--profile must be smoke|quick|standard|custom (got {other})")),
    };
    let cores = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4);
    let mut args = Args {
        players, workers: cores.min(4), terrain: "data/tidepool_terrain.txt".into(), seed: 42,
        ticks, warmup, scenario: scenario.into(), mode: "pack".into(), json: false,
    };
    let (mut ports, mut allow_long) = (16usize, false);
    let mut out = None;
    let mut compare = None;
    let mut workers = None;
    let mut senders = None;
    let mut budget = String::from("all");
    let mut explain_run = false;
    let mut i = 1;
    while i < raw.len() {
        match raw[i].as_str() {
            "--players" => { players = val(raw, i).parse().unwrap_or_else(|_| bad("bad --players")); i += 2; }
            "--workers" => { workers = Some(val(raw, i).parse().unwrap_or_else(|_| bad("bad --workers"))); i += 2; }
            "--senders" => { senders = Some(val(raw, i).parse().unwrap_or_else(|_| bad("bad --senders"))); i += 2; }
            "--core-budget" => { budget = val(raw, i); i += 2; }
            "--terrain" => { args.terrain = val(raw, i); i += 2; }
            "--seed" => { args.seed = val(raw, i).parse().unwrap_or_else(|_| bad("bad --seed")); i += 2; }
            "--ticks" => { ticks = val(raw, i).parse().unwrap_or_else(|_| bad("bad --ticks")); i += 2; }
            "--warmup" => { warmup = val(raw, i).parse().unwrap_or_else(|_| bad("bad --warmup")); i += 2; }
            "--scenario" => { args.scenario = val(raw, i); i += 2; }
            "--mode" => { args.mode = val(raw, i); i += 2; }
            "--ports" => { ports = val(raw, i).parse().unwrap_or_else(|_| bad("bad --ports")); i += 2; }
            "--out" => { out = Some(val(raw, i)); i += 2; }
            "--compare" => { compare = Some(val(raw, i)); i += 2; }
            "--json" => { args.json = true; i += 1; }
            "--allow-long" => { allow_long = true; i += 1; }
            "--explain" => { explain_run = true; i += 1; }
            "--profile" => i += 2,
            "--help" | "-h" => {
                println!("usage: bench_v2 [--profile smoke|quick|standard|custom] [--players N] [--workers W] [--senders N] [--core-budget all|matched|explicit] [--terrain PATH] [--seed U64] [--ticks T] [--warmup W] [--scenario steady|transit|mixed|converge] [--mode pack|inline-send] [--ports P] [--allow-long] [--explain] [--out PATH] [--compare LEGACY_JSON] [--json]");
                println!("pack mode calls the production fanout core + production Packer (no sockets); inline-send adds send_tick/Tx + flush_workers barrier over real loopback UDP/GSO (--ports, default 16) with a discard sink. Profiles are screening defaults, not official evidence. quick = 20k x 120 converge-mix transit window (jump at tick 0, not settled convergence); use --profile custom --ticks 700 for a convergence window; inline-send quick/smoke cap at 120/100 ticks unless --allow-long.");
                println!("topology    --core-budget all keeps defaults; matched sets inline/pack workers=cores and");
                println!("            sender workers=cores-senders (requires senders<cores); explicit keeps flags and labels oversubscription.");
                println!("            --senders is recorded for a future sender backend (0/inline today); --explain shows include/exclude + gate scope.");
                std::process::exit(0);
            }
            other => bad(&format!("unknown flag {other}")),
        }
    }
    args.players = players;
    args.ticks = ticks;
    args.warmup = warmup;
    if args.players == 0 || args.ticks == 0 || ports == 0 || args.warmup.checked_add(args.ticks).is_none() { bad("--players/--ticks/--ports must be > 0 and warmup+ticks must not overflow"); }
    if args.warmup >= 1200 { bad("--warmup must be < 1200 (hotspot period boundary)"); }
    if !matches!(args.scenario.as_str(), "steady" | "transit" | "mixed" | "converge") { bad("--scenario must be steady|transit|mixed|converge"); }
    if !matches!(args.mode.as_str(), "pack" | "inline-send") { bad("--mode must be pack|inline-send (no silent fallback)"); }
    let topo = resolve_topology(cores, &args.mode, &budget, workers, senders, ports).unwrap_or_else(|e| bad(&e));
    if senders.unwrap_or(0) > 0 && topo.senders == 0 {
        eprintln!("bench_v2: note: --senders {} has no effect in {} (no sender threads); recorded senders=0",
            senders.unwrap_or(0), args.mode);
    }
    args.workers = topo.workers; // mirror for the shared scenario shape; run/report read Topology
    if explain_run { explain(&profile, &args, &topo); std::process::exit(0); }
    // Default-profile caps (03-cli-ux-and-profiles.md): never ship a default over them.
    if !allow_long && args.mode == "inline-send" && ((profile == "quick" && args.ticks > 120) || (profile == "smoke" && args.ticks > 100)) {
        bad("inline-send quick/smoke cap is 120/100 ticks (--allow-long to override)");
    }
    Config { args, profile, out, compare, ports, topo }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn argv(s: &[&str]) -> Vec<String> {
        std::iter::once("bench_v2".to_string()).chain(s.iter().map(|x| x.to_string())).collect()
    }

    #[test]
    fn profiles_set_defaults_and_flags_override() {
        let c = parse_from(&argv(&["--profile", "smoke"]));
        assert_eq!((c.args.players, c.args.ticks, c.args.warmup, c.args.scenario.as_str()), (2_000, 100, 10, "mixed"));
        let c = parse_from(&argv(&["--profile", "quick", "--ticks", "7", "--players", "11"]));
        assert_eq!((c.args.players, c.args.ticks, c.args.warmup, c.args.scenario.as_str()), (11, 7, 20, "converge"));
        let c = parse_from(&argv(&["--json", "--out", "/tmp/x.json", "--compare", "/tmp/y.json"]));
        assert!(c.args.json && c.out.as_deref() == Some("/tmp/x.json") && c.compare.as_deref() == Some("/tmp/y.json"));
    }

    #[test]
    fn inline_send_profile_defaults_and_caps() {
        let c = parse_from(&argv(&["--profile", "smoke", "--mode", "inline-send"]));
        assert_eq!((c.args.ticks, c.args.mode.as_str(), c.ports), (30, "inline-send", 16));
        let c = parse_from(&argv(&["--mode", "inline-send"]));
        assert_eq!(c.args.ticks, 60, "quick inline-send default");
        let c = parse_from(&argv(&["--profile", "quick", "--mode", "inline-send", "--ticks", "120"]));
        assert_eq!(c.args.ticks, 120, "cap itself is allowed");
        let c = parse_from(&argv(&["--profile", "quick", "--mode", "inline-send", "--ticks", "121", "--allow-long"]));
        assert_eq!(c.args.ticks, 121, "--allow-long overrides");
    }

    #[test]
    fn matched_budget_formulas() {
        let c = resolve_topology(4, "inline-send", "matched", None, None, 16).unwrap();
        assert_eq!((c.workers, c.senders, c.rx_threads, c.active_threads, c.oversubscribed, c.topology_limited, c.total_threads), (4, 0, 0, 4, false, true, 21), "4-core inline is topology-limited, not oversubscribed");
        let c = resolve_topology(8, "inline-send", "matched", None, None, 16).unwrap();
        assert_eq!((c.workers, c.senders, c.rx_threads, c.active_threads, c.oversubscribed, c.topology_limited, c.total_threads), (8, 0, 0, 8, false, false, 25), "8-vCPU inline matched is a target-like topology");
        let c = resolve_topology(8, "sender-send", "matched", None, Some(2), 16).unwrap();
        assert_eq!((c.workers, c.senders, c.rx_threads, c.active_threads, c.oversubscribed, c.topology_limited, c.total_threads), (6, 2, 0, 8, false, false, 25), "8-vCPU matched sender fits the budget");
        let c = resolve_topology(4, "sender-send", "matched", None, Some(2), 16).unwrap();
        assert_eq!((c.workers, c.senders, c.rx_threads, c.active_threads, c.topology_limited, c.total_threads), (2, 2, 0, 4, true, 21), "4-core sender mode is topology-limited");
        assert!(resolve_topology(4, "sender-send", "matched", None, Some(9), 16).is_err(),
            "matched cannot reconcile more senders than cores; use explicit for oversubscription");
    }

    #[test]
    fn explicit_budget_oversubscription_predicate() {
        let c = resolve_topology(4, "inline-send", "explicit", Some(6), None, 16).unwrap();
        assert!(c.oversubscribed && c.topology_limited);
        assert!(c.next_step.contains("oversubscribed"));
        let c = resolve_topology(4, "inline-send", "explicit", Some(2), None, 16).unwrap();
        assert!(!c.oversubscribed && c.topology_limited);
        let c = resolve_topology(4, "pack", "explicit", Some(4), None, 16).unwrap();
        assert_eq!((c.oversubscribed, c.topology_limited, c.total_threads), (false, false, 5), "pack mode is not topology-sensitive at 4 cores");
        let c = resolve_topology(8, "pack", "explicit", Some(4), None, 16).unwrap();
        assert!(!c.oversubscribed && !c.topology_limited);
        let c = resolve_topology(16, "inline-send", "explicit", Some(4), None, 16).unwrap();
        assert!(!c.oversubscribed && c.topology_limited, "fewer than 8 compute threads is topology-limited");
    }

    #[test]
    fn impossible_budgets_are_rejected() {
        assert!(resolve_topology(4, "inline-send", "bogus", None, None, 16).is_err());
        assert!(resolve_topology(4, "inline-send", "matched", Some(2), None, 16).is_err(), "matched derives workers");
        assert!(resolve_topology(4, "sender-send", "matched", None, Some(4), 16).is_err(), "matched needs senders < cores");
        assert!(resolve_topology(4, "pack", "explicit", Some(0), None, 16).is_err());
        assert!(resolve_topology(0, "pack", "all", None, None, 16).is_err());
    }

    #[test]
    fn cli_records_topology_and_ignores_senders_without_backend() {
        let c = parse_from(&argv(&["--core-budget", "matched", "--senders", "2"]));
        assert_eq!(c.topo.core_budget, "matched");
        assert_eq!(c.topo.senders, 0, "inline has no sender threads");
        assert_eq!(c.topo.workers, c.topo.cores);
        let c = parse_from(&argv(&["--workers", "2"]));
        assert_eq!(c.topo.workers, 2);
        assert_eq!(c.topo.active_threads, c.topo.workers + c.topo.senders, "one resolved budget");
    }
}
