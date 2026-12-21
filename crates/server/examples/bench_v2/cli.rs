//! Flags, fast profiles and validation for `bench_v2`. `Args` keeps the exact
//! field set of the historical `bench_fanout` args so its scenario module can
//! be shared verbatim for parity; profile selection lives in `Config`.

pub struct Args {
    pub players: usize, pub workers: usize, pub terrain: String, pub seed: u64, pub ticks: usize,
    pub warmup: usize, pub scenario: String, pub mode: String, pub json: bool,
}

pub struct Config { pub args: Args, pub profile: String, pub out: Option<String>, pub compare: Option<String> }

fn bad(msg: &str) -> ! { eprintln!("bench_v2: {msg}"); std::process::exit(64) }

fn val(raw: &[String], i: usize) -> String {
    raw.get(i + 1).cloned().unwrap_or_else(|| bad(&format!("missing value for {}", raw[i])))
}

pub fn parse_args() -> Config {
    let raw: Vec<String> = std::env::args().collect();
    parse_from(&raw)
}

pub fn parse_from(raw: &[String]) -> Config {
    // Profile first: explicit flags below override the profile defaults.
    let mut profile = String::from("quick");
    for (i, a) in raw.iter().enumerate() { if a == "--profile" { profile = val(raw, i); } }
    let (mut players, mut ticks, mut warmup, scenario) = match profile.as_str() {
        "smoke" => (2_000, 100, 10, "mixed"),
        // 120 ticks after the converge jump is a transit window, not settled convergence (needs ~600+); labelled as such. A 700-tick run exceeds the 60 s quick cap on the 4-core host.
        "quick" => (20_000, 120, 20, "converge"),
        "custom" => (20_000, 200, 20, "mixed"),
        other => bad(&format!("--profile must be smoke|quick|custom (got {other})")),
    };
    let cores = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4);
    let mut args = Args {
        players, workers: cores.min(4), terrain: "data/tidepool_terrain.txt".into(), seed: 42,
        ticks, warmup, scenario: scenario.into(), mode: "pack".into(), json: false,
    };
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
            "--out" => { out = Some(val(raw, i)); i += 2; }
            "--compare" => { compare = Some(val(raw, i)); i += 2; }
            "--json" => { args.json = true; i += 1; }
            "--profile" => i += 2,
            "--help" | "-h" => {
                println!("usage: bench_v2 [--profile smoke|quick|custom] [--players N] [--workers W] [--terrain PATH] [--seed U64] [--ticks T] [--warmup W] [--scenario steady|transit|mixed|converge] [--mode pack] [--out PATH] [--compare LEGACY_JSON] [--json]");
                println!("pack mode calls the production fanout core + production Packer (no sockets). Profiles are screening defaults, not official evidence. quick = 20k x 120 converge-mix transit window (jump at tick 0, not settled convergence); use --profile custom --ticks 700 for a convergence window.");
                std::process::exit(0);
            }
            other => bad(&format!("unknown flag {other}")),
        }
    }
    args.players = players;
    args.ticks = ticks;
    args.warmup = warmup;
    if args.players == 0 || args.ticks == 0 || args.workers == 0 || args.warmup.checked_add(args.ticks).is_none() { bad("--players/--ticks/--workers must be > 0 and warmup+ticks must not overflow"); }
    if args.warmup >= 1200 { bad("--warmup must be < 1200 (hotspot period boundary)"); }
    if !matches!(args.scenario.as_str(), "steady" | "transit" | "mixed" | "converge") { bad("--scenario must be steady|transit|mixed|converge"); }
    if args.mode != "pack" { bad("B2 supports --mode pack only (inline-send is B4)"); }
    Config { args, profile, out, compare }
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
}
