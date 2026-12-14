/// Every flag tide-bot takes. Anything else on the command line is an error,
/// so a typo can't silently fall back to a default and start the wrong run.
const FLAGS: &[&str] = &[
    "--host", "--port", "--ports", "--seed", "--threads", "--mode", "--start", "--step", "--step-secs", "--window", "--max",
    "--half", "--count", "--secs", "--churn", "--warmup", "--out", "--transport", "--bot-seed", "--terrain",
];

const USAGE: &str = "tide-bot: the challenge's load generator and referee (docs/CORE.md -> What the bots do)

  quick conformance check (200 bots, 120 s, prints PASS/FAIL per core check):
    tide-bot --port 7000 --seed <HOTSPOT_SEED> --mode check [--terrain <map file>]

  ramp (the official benchmark): add players step by step until a step fails
    tide-bot --port 7000 --seed <HOTSPOT_SEED> --mode ramp --start 1000 --step 1000 --step-secs 60 --out results/ramp.json

  hold: ramp up to --count, then judge --secs at that count
    tide-bot --port 7000 --seed <HOTSPOT_SEED> --mode hold --count 5000 --secs 300

flags (default):
  --host H          server address (127.0.0.1)
  --port N          first port; bots spread over N..N+ports-1 (7000; on macOS use 7100+, AirPlay owns 7000)
  --ports K         how many ports (16)
  --seed S          must equal the server's HOTSPOT_SEED (1)
  --transport T     udp or tcp (udp, as in official runs)
  --terrain FILE    your terrain map; none = open world (none)
  --mode M          check, ramp or hold (ramp)
  --count N         players for check/hold (200 for check, 1000 for hold)
  --secs S          judged seconds for check/hold (120 for check, 300 for hold); check needs >= 65
  --warmup W        hold: ramp or instant (instant for check, ramp for hold)
  --start N         ramp: first step (1000)
  --step N          ramp: players added per step (1000)
  --step-secs S     ramp: seconds per step (60)
  --window S        ramp: seconds judged at the end of each step (45)
  --max N           ramp: stop after this many players (no limit)
  --half N          ramp: after the first failing step, drop N players and judge once more; 0 = off (500)
  --churn F         share of players that leave and rejoin per minute (0.01)
  --threads N       load-generator threads (CPU cores)
  --bot-seed S      seed for the bots' own choices (random)
  --out FILE        write a JSON report (folders are created)

exit codes: 0 pass/conformant, 1 not conformant (check), 2 run invalid, 3 load generator stalled (void)";

pub(crate) fn arg<T: std::str::FromStr>(name: &str, def: T) -> T {
    let args: Vec<String> = std::env::args().collect();
    match args.iter().position(|a| a == name) {
        None => def,
        Some(i) => match args.get(i + 1) {
            Some(v) => v.parse().unwrap_or_else(|_| {
                eprintln!("tide-bot: can't read {name} {v:?} (tide-bot --help lists the flags)");
                std::process::exit(64);
            }),
            None => {
                eprintln!("tide-bot: {name} needs a value (tide-bot --help lists the flags)");
                std::process::exit(64);
            }
        },
    }
}

/// --help prints the usage; an unknown flag or a stray word is an error.
pub(crate) fn check_args() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.iter().any(|a| a == "--help" || a == "-h" || a == "help") {
        println!("{USAGE}");
        std::process::exit(0);
    }
    let mut i = 0;
    while i < args.len() {
        let a = &args[i];
        if !FLAGS.contains(&a.as_str()) {
            eprintln!("tide-bot: unknown argument {a:?} (tide-bot --help lists the flags)");
            std::process::exit(64);
        }
        i += 2;
    }
}
