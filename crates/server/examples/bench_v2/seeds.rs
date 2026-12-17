//! Seed sets for `bench_v2` (B7, #86): `--seed` stays one deterministic run;
//! `--seeds`/`--seed-set` expands official-v3/regression/random/numeric tokens
//! (joined by `+` or `,`) into a recorded list (`seed_manifest`). Multi-seed
//! runs execute one isolated child process per seed and wrap the envelopes.

use std::fs;
use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};

use tide::rng::SplitMix64;

use crate::cli::Config;

/// Recorded official v3 hotspot seed (exp 0025/plan 02 §2.1).
pub const OFFICIAL_V3: u64 = 684_978_865;
/// Documented local regression seeds; the exact list is recorded in JSON/meta.
pub const REGRESSION: [u64; 4] = [42, 567_781_045, 1_337, 987_654_321];

pub struct Resolved { pub seeds: Vec<u64>, pub source: String, pub random_root: Option<u64> }

fn os_root() -> u64 {
    let mut b = [0u8; 8];
    if let Ok(mut f) = fs::File::open("/dev/urandom") { if f.read_exact(&mut b).is_ok() { return u64::from_le_bytes(b); } }
    let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos() as u64).unwrap_or(0);
    nanos ^ ((std::process::id() as u64) << 32) ^ 0x9E37_79B9_7F4A_7C15
}

fn push(s: u64, seeds: &mut Vec<u64>) { if !seeds.contains(&s) { seeds.push(s); } }

/// Expand a seed spec. `count`/`root` only affect `random`; a root makes it reproducible.
pub fn resolve(spec: &str, count: usize, root: Option<u64>) -> Result<Resolved, String> {
    let (mut seeds, mut source, mut random_root) = (Vec::new(), Vec::new(), None);
    for tok in spec.split(['+', ',']).map(str::trim).filter(|t| !t.is_empty()) {
        match tok {
            "official-v3" | "official" => { push(OFFICIAL_V3, &mut seeds); source.push("official-v3".to_string()); }
            "regression" => { for s in REGRESSION { push(s, &mut seeds); } source.push("regression".to_string()); }
            "random" => {
                let r = root.unwrap_or_else(os_root);
                random_root = Some(r);
                let mut rng = SplitMix64(r);
                let before = seeds.len();
                while seeds.len() < before + count { let s = rng.next_u64(); push(s, &mut seeds); }
                source.push("random".to_string());
            }
            other => match other.parse::<u64>() {
                Ok(s) => { push(s, &mut seeds); source.push(s.to_string()); }
                Err(_) => return Err(format!("bad --seeds token {other:?} (official-v3|regression|random|u64)")),
            },
        }
    }
    if seeds.is_empty() { return Err("--seeds resolved to no seeds".into()); }
    Ok(Resolved { seeds, source: source.join("+"), random_root })
}

fn tags(cfg: &Config, seed: u64) -> Vec<&'static str> {
    let mut t = Vec::new();
    if seed == OFFICIAL_V3 { t.push("official-v3"); }
    if REGRESSION.contains(&seed) { t.push("regression"); }
    if cfg.screening && seed == 42 { t.push("screening"); }
    if cfg.seed_source.contains("random") { t.push("random"); }
    if t.is_empty() { t.push("local"); }
    t
}

/// Recorded seed manifest, shared by single-run JSON and the multi-seed wrapper.
pub fn manifest_json(cfg: &Config) -> String {
    let entries = cfg.seeds.iter().map(|&s| {
        let t = tags(cfg, s).iter().map(|x| format!("\"{x}\"")).collect::<Vec<_>>().join(",");
        format!("{{\"seed\":{s},\"tags\":[{t}]}}")
    }).collect::<Vec<_>>().join(",");
    let regression = REGRESSION.iter().map(|s| s.to_string()).collect::<Vec<_>>().join(",");
    let root = cfg.random_root.map(|r| r.to_string()).unwrap_or_else(|| "null".into());
    format!("{{\"source\":\"{}\",\"screening\":{},\"count\":{},\"official_v3\":{},\"regression\":[{}],\"random_root\":{},\"entries\":[{}]}}",
        cfg.seed_source, cfg.screening, cfg.seeds.len(), OFFICIAL_V3, regression, root, entries)
}

fn child_args(raw: &[String], seed: u64, out: &Path) -> Vec<String> {
    // Strip seed-set/output flags so the child is a plain single run; force its own JSON file.
    let skip = ["--seeds", "--seed-set", "--seed-count", "--random-root", "--seed", "--out"];
    let (mut v, mut i) = (Vec::new(), 1);
    while i < raw.len() {
        if raw[i] == "--json" { i += 1; }
        else if skip.contains(&raw[i].as_str()) { i += 2; }
        else { v.push(raw[i].clone()); i += 1; }
    }
    v.extend(["--seed".into(), seed.to_string(), "--json".into(), "--out".into(), out.display().to_string()]);
    v
}

fn aggregate(cfg: &Config, runs: &[String]) -> String {
    let valid = runs.iter().all(|r| r.contains("\"valid\":true"));
    let seeds = cfg.seeds.iter().map(|s| s.to_string()).collect::<Vec<_>>().join(",");
    format!("{{\"schema\":3,\"bench\":\"bench_v2\",\"mode\":\"{}\",\"profile\":\"{}\",\"status\":\"ok\",\"valid\":{},\"screening\":{},\"seed\":{},\"seeds\":[{}],\"seed_manifest\":{},\"periods\":{},\"run_count\":{},\"runs\":[{}]}}",
        cfg.args.mode, cfg.profile, valid, cfg.screening, cfg.seeds[0], seeds, manifest_json(cfg), cfg.periods, runs.len(), runs.join(","))
}

fn fail(dir: &Path, msg: String) -> ! {
    let _ = fs::remove_dir_all(dir);
    eprintln!("bench_v2: {msg}");
    std::process::exit(1)
}

/// Multi-seed entry: one child process per seed, then a wrapper envelope.
/// Process isolation keeps runs order-independent (fresh world, RNG, allocator).
pub fn run_multi(cfg: &Config) {
    let dir = std::env::temp_dir().join(format!("bench_v2_seeds_{}", std::process::id()));
    if let Err(e) = fs::create_dir_all(&dir) { fail(&dir, format!("temp dir {}: {e}", dir.display())); }
    let exe = std::env::current_exe().unwrap_or_else(|e| fail(&dir, format!("current_exe: {e}")));
    let mut runs = Vec::new();
    for (i, &seed) in cfg.seeds.iter().enumerate() {
        let out = dir.join(format!("run-{i}.json"));
        match Command::new(&exe).args(child_args(&cfg.raw, seed, &out))
            .stdout(Stdio::null()).stderr(Stdio::inherit()).status() {
            Ok(s) if s.success() => {}
            _ => fail(&dir, format!("seed {seed} child run failed (no partial envelope)")),
        }
        match fs::read_to_string(&out) {
            Ok(s) => runs.push(s.trim().to_string()),
            Err(e) => fail(&dir, format!("read {}: {e}", out.display())),
        }
    }
    let wrapper = aggregate(cfg, &runs);
    if let Some(p) = &cfg.out {
        if let Err(e) = fs::write(p, &wrapper) { fail(&dir, format!("write {p}: {e}")); }
    }
    if cfg.args.json {
        println!("{wrapper}");
    } else {
        println!("bench_v2 multi-seed profile={} mode={} seeds={:?} periods={} runs={}", cfg.profile, cfg.args.mode, cfg.seeds, cfg.periods, runs.len());
        for (i, s) in cfg.seeds.iter().enumerate() { println!("  run {i} seed={s} ok"); }
        println!("json={}", cfg.out.as_deref().unwrap_or("stdout(--json)"));
    }
    let _ = fs::remove_dir_all(&dir);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn official_regression_random_and_dedupe_are_explicit() {
        let r = resolve("official-v3+regression", 3, None).unwrap();
        assert_eq!(r.seeds, vec![OFFICIAL_V3, 42, 567_781_045, 1_337, 987_654_321]);
        assert_eq!((r.source.as_str(), r.random_root), ("official-v3+regression", None));
        let a = resolve("random", 3, Some(7)).unwrap();
        let b = resolve("random", 3, Some(7)).unwrap();
        assert_eq!((a.seeds.clone(), a.random_root), (b.seeds, Some(7)));
        assert_eq!(a.seeds.len(), 3);
        assert_ne!(a.seeds, resolve("random", 3, Some(8)).unwrap().seeds);
    }

    #[test]
    fn token_order_is_set_independent_and_duplicates_collapse() {
        let a = resolve("42+official-v3+42", 3, None).unwrap();
        let b = resolve("official-v3,42", 3, None).unwrap();
        let (mut sa, mut sb) = (a.seeds.clone(), b.seeds.clone());
        sa.sort_unstable(); sb.sort_unstable();
        assert_eq!(sa, sb);
        assert_eq!(a.seeds.len(), 2);
        assert!(resolve("official-v3+nope", 3, None).is_err());
        assert!(resolve("", 3, None).is_err());
    }
}
