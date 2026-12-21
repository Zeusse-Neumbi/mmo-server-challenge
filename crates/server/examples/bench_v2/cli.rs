//! Flags, fast profiles and validation for `bench_v2`. `Args` keeps the exact
//! field set of the historical `bench_fanout` args so its scenario module can
//! be shared verbatim for parity; profile selection lives in `Config`.

pub struct Args {
    pub players: usize, pub workers: usize, pub terrain: String, pub seed: u64, pub ticks: usize,
    pub warmup: usize, pub scenario: String, pub mode: String, pub json: bool,
}

pub struct Config { pub args: Args, pub profile: String, pub out: Option<String>, pub compare: Option<String>, pub ports: usize }

fn bad(msg: &str) -> ! { eprintln!("bench_v2: {msg}"); std::process::exit(64) }

fn val(raw: &[String], i: usize) -> String {
    raw.get(i + 1).cloned().unwrap_or_else(|| bad(&format!("missing value for {}", raw[i])))
}

pub fn parse_args() -> Config {
    let raw: Vec<String> = std::env::args().collect();
    parse_from(&raw)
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
    let mut i = 1;
    while i < raw.len() {
        match raw[i].as_str() {
            "--players" => { players = val(raw, i).parse().unwrap_or_else(|_| bad("bad --players")); i += 2; }
            "--workers" => { args.workers = val(raw, i).parse().unwrap_or_else(|_| bad("bad --workers")); i += 2; }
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
            "--profile" => i += 2,
            "--help" | "-h" => {
                println!("usage: bench_v2 [--profile smoke|quick|standard|custom] [--players N] [--workers W] [--terrain PATH] [--seed U64] [--ticks T] [--warmup W] [--scenario steady|transit|mixed|converge] [--mode pack|inline-send] [--ports P] [--out PATH] [--compare LEGACY_JSON] [--json]");
                println!("pack mode calls the production fanout core + production Packer (no sockets); inline-send adds send_tick/Tx + flush_workers barrier over real loopback UDP/GSO (--ports, default 16) with a discard sink. Profiles are screening defaults, not official evidence. quick = 20k x 120 converge-mix transit window (jump at tick 0, not settled convergence); use --profile custom --ticks 700 for a convergence window; inline-send quick/smoke cap at 120/100 ticks unless --allow-long.");
                std::process::exit(0);
            }
            other => bad(&format!("unknown flag {other}")),
        }
    }
    args.players = players;
    args.ticks = ticks;
    args.warmup = warmup;
    if args.players == 0 || args.ticks == 0 || args.workers == 0 || ports == 0 || args.warmup.checked_add(args.ticks).is_none() { bad("--players/--ticks/--workers/--ports must be > 0 and warmup+ticks must not overflow"); }
    if args.warmup >= 1200 { bad("--warmup must be < 1200 (hotspot period boundary)"); }
    if !matches!(args.scenario.as_str(), "steady" | "transit" | "mixed" | "converge") { bad("--scenario must be steady|transit|mixed|converge"); }
    if !matches!(args.mode.as_str(), "pack" | "inline-send") { bad("--mode must be pack|inline-send (no silent fallback)"); }
    // Default-profile caps (03-cli-ux-and-profiles.md): never ship a default over them.
    if !allow_long && args.mode == "inline-send" && ((profile == "quick" && args.ticks > 120) || (profile == "smoke" && args.ticks > 100)) {
        bad("inline-send quick/smoke cap is 120/100 ticks (--allow-long to override)");
    }
    Config { args, profile, out, compare, ports }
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
}
