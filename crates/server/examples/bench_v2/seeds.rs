//! Seed sets for `bench_v2` (B7, #86): `--seeds` expands official-v3/regression/
//! random/numeric tokens into a recorded `seed_manifest`; multi-seed runs one
//! isolated child process per seed and wrap the envelopes.
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use tide::rng::SplitMix64;
use crate::cli::Config;
/// Recorded official v3 hotspot seed (exp 0025/plan 02 §2.1).
pub const OFFICIAL_V3: u64 = 684_978_865;
pub const REGRESSION: [u64; 4] = [42, 567_781_045, 1_337, 987_654_321];
pub struct Resolved { pub seeds: Vec<u64>, pub source: String, pub random_root: Option<u64> }
fn os_root() -> u64 {
    let mut b = [0u8; 8];
    if let Ok(mut f) = fs::File::open("/dev/urandom") { if f.read_exact(&mut b).is_ok() { return u64::from_le_bytes(b); } }
    let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos() as u64).unwrap_or(0);
    nanos ^ ((std::process::id() as u64) << 32) ^ 0x9E37_79B9_7F4A_7C15
}
fn push(s: u64, seeds: &mut Vec<u64>) { if !seeds.contains(&s) { seeds.push(s); } }
pub fn resolve(spec: &str, count: usize, root: Option<u64>) -> Result<Resolved, String> {
    let (mut seeds, mut source, mut random_root, mut rng) = (Vec::new(), Vec::new(), None, None);
    for tok in spec.split(['+', ',']).map(str::trim).filter(|t| !t.is_empty()) {
        match tok {
            "official-v3" | "official" => { push(OFFICIAL_V3, &mut seeds); source.push("official-v3".to_string()); }
            "regression" => { for s in REGRESSION { push(s, &mut seeds); } source.push("regression".to_string()); }
            "random" => {
                // One stream for the whole spec: a repeated `random` token must
                // continue it, not restart SplitMix64 (which would spin forever
                // once every draw is a duplicate).
                let r = *random_root.get_or_insert_with(|| root.unwrap_or_else(os_root));
                let rng = rng.get_or_insert(SplitMix64(r));
                let mut drawn = 0;
                while drawn < count {
                    let s = rng.next_u64();
                    if !seeds.contains(&s) { seeds.push(s); drawn += 1; }
                }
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

/// Raw scalar at a top-level key; exact keys (`"valid"` != `"full_valid"`).
fn field<'a>(json: &'a str, key: &str) -> Option<&'a str> {
    let pat = format!("\"{key}\":");
    let rest = json.get(json.find(&pat)? + pat.len()..)?.trim_start();
    if !rest.starts_with('"') { return Some(rest.split([',', '}']).next()?.trim()); }
    let (mut esc, mut end) = (false, None);
    for (i, c) in rest[1..].char_indices() {
        match c { '\\' if !esc => esc = true, '"' if !esc => { end = Some(i + 2); break; } _ => esc = false }
    }
    end.map(|e| &rest[..e])
}
/// Child envelopes are embedded verbatim; validity/totals are read, not assumed.
fn aggregate(cfg: &Config, runs: &[String]) -> String {
    let pace_valid = runs.iter().all(|r| !r.contains("\"paced\":true") || r.contains("\"pace_valid\":true"));
    let valid = runs.iter().all(|r| field(r, "valid") == Some("true") && field(r, "full_valid") != Some("false")) && pace_valid;
    let sum = |k| runs.iter().map(|r| field(r, k).and_then(|v| v.parse().ok()).unwrap_or(0)).sum::<u64>();
    let seeds = cfg.seeds.iter().map(|s| s.to_string()).collect::<Vec<_>>().join(",");
    let fps = runs.iter().filter_map(|r| r.split("\"workload_fingerprint\":\"").nth(1)?.split('"').next()).collect::<Vec<_>>();
    let fp = if !fps.is_empty() && fps.windows(2).all(|w| w[0] == w[1]) { format!("\"{}\"", fps[0]) } else { "null".into() };
    format!("{{\"schema\":3,\"bench\":\"bench_v2\",\"mode\":\"{}\",\"profile\":\"{}\",\"status\":\"{}\",\"valid\":{},\"pace_valid\":{},\"screening\":{},\"workload_version\":\"{}\",\"workload_preset\":\"{}\",\"workload_fingerprint\":{},\"seed\":{},\"seeds\":[{}],\"seed_manifest\":{},\"periods\":{},\"run_count\":{},\"drops\":{},\"send_errors\":{},\"runs\":[{}]}}",
        cfg.args.mode, cfg.profile, if valid { "ok" } else { "invalid" }, valid, pace_valid, cfg.screening, cfg.workload_version(), cfg.workload_preset(), fp, cfg.seeds[0], seeds, manifest_json(cfg), cfg.periods, runs.len(), sum("drops"), sum("send_errors"), runs.join(","))
}

fn die(msg: String) -> ! { eprintln!("bench_v2: {msg}"); std::process::exit(1) }
fn fail(dir: &Path, msg: String) -> ! { let _ = fs::remove_dir_all(dir); die(msg) }
/// Private (0700) random temp dir, created atomically (no predictable path).
fn temp_dir() -> std::io::Result<PathBuf> {
    let dir = std::env::temp_dir().join(format!("bench_v2_seeds_{}_{:016x}", std::process::id(), os_root()));
    let mut b = fs::DirBuilder::new();
    #[cfg(unix)] { use std::os::unix::fs::DirBuilderExt; b.mode(0o700); }
    b.create(&dir)?;
    Ok(dir)
}

/// One child process per seed (fresh world/RNG/allocator), then the wrapper.
pub fn run_multi(cfg: &Config) {
    let dir = temp_dir().unwrap_or_else(|e| die(format!("temp dir: {e}")));
    let exe = std::env::current_exe().unwrap_or_else(|e| fail(&dir, format!("current_exe: {e}")));
    let mut runs = Vec::new();
    for (i, &seed) in cfg.seeds.iter().enumerate() {
        let out = dir.join(format!("run-{i}.json"));
        match Command::new(&exe).args(child_args(&cfg.raw, seed, &out)).stdout(Stdio::null()).stderr(Stdio::inherit()).status() {
            Ok(s) if s.success() => {}
            _ => fail(&dir, format!("seed {seed} child run failed (no partial envelope)")),
        }
        match fs::read_to_string(&out) {
            Ok(s) => runs.push(s.trim().to_string()),
            Err(e) => fail(&dir, format!("read {}: {e}", out.display())),
        }
    }
    let wrapper = aggregate(cfg, &runs);
    if let Some(p) = &cfg.out { if let Err(e) = fs::write(p, &wrapper) { fail(&dir, format!("write {p}: {e}")); } }
    if !cfg.args.json {
        println!("bench_v2 multi-seed profile={} mode={} seeds={:?} periods={} runs={}", cfg.profile, cfg.args.mode, cfg.seeds, cfg.periods, runs.len());
        for (i, &s) in cfg.seeds.iter().enumerate() { println!("  run {i} seed={s} valid={}", field(&runs[i], "valid") == Some("true") && field(&runs[i], "full_valid") != Some("false") && (field(&runs[i], "paced") != Some("true") || field(&runs[i], "pace_valid") == Some("true"))); }
        println!("json={}", cfg.out.as_deref().unwrap_or("stdout"));
    }
    if cfg.args.json || cfg.out.is_none() { println!("{wrapper}"); } // never claim an unwritten destination
    let _ = fs::remove_dir_all(&dir);
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn seed_tokens_resolve_deterministically_and_dedupe() {
        let r = resolve("official-v3+regression", 3, None).unwrap();
        assert_eq!(r.seeds, vec![OFFICIAL_V3, 42, 567_781_045, 1_337, 987_654_321]);
        assert_eq!((r.source.as_str(), r.random_root), ("official-v3+regression", None));
        let a = resolve("random+random", 2, Some(7)).unwrap();
        assert_eq!((a.seeds.len(), a.random_root), (4, Some(7)), "repeated random continues one stream");
        assert_eq!(a.seeds, resolve("random", 4, Some(7)).unwrap().seeds);
        assert_ne!(a.seeds, resolve("random", 4, Some(8)).unwrap().seeds);
        assert_eq!(resolve("42+official-v3+42", 3, None).unwrap().seeds, vec![42, OFFICIAL_V3], "duplicates collapse");
        assert!(resolve("official-v3+nope", 3, None).is_err() && resolve("", 3, None).is_err());
    }
    #[test]
    fn wrapper_reads_child_fields_and_creates_private_temp_dirs() {
        let j = r#"{"valid":true,"host":{"valid":false},"full_valid":false,"drops":2,"tx_drops":5,"send_errors":1,"reason":"x,\"valid\":false","invalid_reason":null}"#;
        assert_eq!((field(j, "valid"), field(j, "full_valid"), field(j, "drops")), (Some("true"), Some("false"), Some("2")));
        assert_eq!((field(j, "tx_drops"), field(j, "reason")), (Some("5"), Some(r#""x,\"valid\":false""#)));
        let raw = ["bench_v2", "--seeds", "42,43"].map(String::from);
        let cfg = crate::cli::parse_from(&raw);
        let child = |valid: bool| format!("{{\"valid\":{valid},\"status\":\"ok\",\"full_valid\":{valid},\"drops\":2,\"send_errors\":1,\"invalid_reason\":null}}");
        let w = aggregate(&cfg, &[child(true), child(false)]);
        assert!(w.contains("\"valid\":false") && w.contains("\"status\":\"invalid\"") && w.contains("\"drops\":4") && w.contains("\"send_errors\":2") && w.contains("\"full_valid\":false"));
        let (a, b) = (temp_dir().unwrap(), temp_dir().unwrap());
        assert_ne!(a, b);
        #[cfg(unix)] { use std::os::unix::fs::PermissionsExt; assert_eq!(fs::metadata(&a).unwrap().permissions().mode() & 0o777, 0o700); }
        for d in [a, b] { fs::remove_dir_all(d).unwrap(); }
    }

    #[test]
    fn aggregate_carries_workload_metadata() {
        let cfg = crate::cli::parse_from(&["bench_v2", "--profile", "smoke", "--ticks", "2"].map(String::from));
        let run = "{\"valid\":true,\"workload_fingerprint\":\"0000000000000007\"}".to_string();
        let w = aggregate(&cfg, &[run.clone(), run]);
        assert!(w.contains(&format!("\"workload_version\":\"{}\"", cfg.workload_version())));
        assert!(w.contains("\"workload_preset\":\"synthetic-v2-default\""));
        assert!(w.contains("\"workload_fingerprint\":\"0000000000000007\""));
        assert!(aggregate(&cfg, &["{}".to_string()]).contains("\"workload_fingerprint\":null"));
    }

    #[test]
    fn wrapper_propagates_paced_child_validity() {
        let w = aggregate(&crate::cli::parse_from(&["bench_v2", "--seeds", "42,43"].map(String::from)), &[r#"{"valid":true,"paced":true,"pace_valid":false}"#.to_string(), r#"{"valid":true,"paced":true,"pace_valid":true}"#.to_string()]);
        assert!(w.contains("\"valid\":false") && w.contains("\"pace_valid\":false"), "{w}");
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
