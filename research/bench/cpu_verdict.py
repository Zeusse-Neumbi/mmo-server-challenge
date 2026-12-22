#!/usr/bin/env python3
"""Machine-readable CPU A/B verdict (E1.4): medians, per-pair signs, CV gate.
Reads baseline (A) vs candidate (B) bench JSON (bench_fanout 41-key, bench_tx,
or any future keys), paired by index; metric-agnostic (primary/direction/
threshold/CV/guard/drift all configurable). Verdicts (plan SS4.2): PASS (0)
kept; NO-WIN (1) a gate failed on valid runs; INCONCLUSIVE (2) measurement
invalid (malformed/missing data, too few pairs, CV fail). Usage exits 64.
  cpu_verdict.py --baseline A.json... --candidate B.json... [--primary K --direction lower|higher]
    [--min-improvement-pct 5 --min-pairs 3 --governor performance|powersave --cv-max-pct N --cv-metric K]
    [--guard-metric K|none --guard-max-regression-pct 2 --drift-metrics a,b --drift-pct 3 --out verdict.json]
  cpu_verdict.py --self-test [--dry-run]
"""
import argparse, glob, json, math, os, statistics, subprocess, sys, tempfile
from pathlib import Path
def num(v):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if math.isfinite(x) else None
def rnd(x):
    if isinstance(x, float):
        return round(x, 6)
    if isinstance(x, dict):
        return {k: rnd(v) for k, v in sorted(x.items())}
    return [rnd(v) for v in x] if isinstance(x, list) else x
def expand(paths):
    out = []
    for p in paths or []:
        pp = Path(p)
        if pp.is_dir():
            out.extend(sorted(str(x) for x in pp.glob("*.json")))
        elif any(c in p for c in "*?["):
            out.extend(sorted(glob.glob(p)))
        else:
            out.append(p)
    return out
def load_one(path, errors):
    """Load whole-file JSON, else the last JSON-object line (bench --json
    logs); a sibling `$path.log` is tried when `$path` is missing/empty."""
    try:
        text = Path(path).read_text(errors="replace")
    except OSError:
        text = ""
    if not text.strip():
        log = Path(str(path) + ".log")
        if log.exists():
            return load_one(str(log), errors)
        errors.append(f"missing/empty run file: {path}")
        return None
    try:
        d = json.loads(text)
        if isinstance(d, dict):
            return d
        errors.append(f"JSON is not an object: {path}")
        return None
    except json.JSONDecodeError:
        found = None
        for line in text.splitlines():
            line = line.strip()
            if line.startswith("{"):
                try:
                    d = json.loads(line)
                    if isinstance(d, dict):
                        found = d
                except json.JSONDecodeError:
                    pass  # keep scanning: bench logs may contain non-JSON brace lines
        if found is None:
            errors.append(f"malformed JSON (no JSON object): {path}")
        return found
def load_runs(paths, errors):
    runs, sources = [], []
    for p in expand(paths):
        sources.append(p)
        d = load_one(p, errors)
        if d is not None:
            runs.append(d)
    return runs, sources
def invalid_run(r):
    """Unusable evidence if status/valid/invalid_reason, legacy full_valid*, or pace_valid says so."""
    why = [f"status={r['status']}"] if r.get("status") not in (None, "ok") else []
    why += [f"{k}=false" for k in ("valid", "full_valid", "pace_valid") if r.get(k) is False]
    why += [f"{k}={r[k]}" for k in ("invalid_reason", "full_invalid_reason", "pace_invalid_reason") if r.get(k) not in (None, "")]
    why += [f"{k}={num(r.get(k)):g}" for k in ("drops", "send_errors", "tx_drops", "dropped_segments", "pack_truncated", "pack_truncated_rel", "slow_kicks") if num(r.get(k)) and num(r.get(k)) > 0]
    return why
def split_invalid(side, runs, errors):
    bad = {}
    for i, r in enumerate(runs):
        why = invalid_run(r)
        if why: bad[i] = why; errors.append(f"invalid {side} run {i + 1}: {', '.join(why)}")
    return bad
def stats(vals):
    xs = [x for x in vals if x is not None]
    return None if not xs else {"n": len(xs), "median": statistics.median(xs), "min": min(xs), "max": max(xs)}
def cv_pct(vals):
    xs = [x for x in vals if x is not None]
    m = statistics.mean(xs) if len(xs) >= 2 else 0
    return None if len(xs) < 2 or m == 0 else 100.0 * statistics.stdev(xs) / m
def delta_pct(base, cand):
    return None if not base or not cand or base["median"] == 0 else 100.0 * (cand["median"] - base["median"]) / base["median"]
def detect_governor(cfg):
    if cfg.get("governor"):
        return cfg["governor"], "flag/env"
    env = os.environ.get("CPU_AB_GOVERNOR", "").strip()
    if env in ("performance", "powersave"):
        return env, "env CPU_AB_GOVERNOR"
    try:
        g = Path("/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor").read_text().strip()
    except OSError:
        g = ""
    return ("performance", "sysfs") if "performance" in g else ("powersave", "default powersave (sysfs governor not performance)")
def evaluate(base_paths, cand_paths, cfg):
    errors, warnings = [], []
    base_all, src_a = load_runs(base_paths, errors)
    cand_all, src_b = load_runs(cand_paths, errors)
    bad_a = split_invalid("baseline", base_all, errors)
    bad_b = split_invalid("candidate", cand_all, errors)
    pair_idx = [i for i in range(min(len(base_all), len(cand_all))) if i not in bad_a and i not in bad_b]
    invalid_runs = [{"side": s, "run": i + 1, "reasons": w} for s, bad in (("baseline", bad_a), ("candidate", bad_b)) for i, w in bad.items()]
    base, cand = [base_all[i] for i in pair_idx], [cand_all[i] for i in pair_idx]
    if not base or not cand:
        errors.append("no baseline/candidate runs loaded")
    if len(base_all) != len(cand_all):
        errors.append(f"baseline/candidate run counts differ ({len(base_all)} vs {len(cand_all)}); pairing ambiguous")
    primary, direction = cfg["primary"], cfg["direction"]
    pairs = list(zip(base, cand))
    if len(pairs) < cfg["min_pairs"] and not errors:
        errors.append(f"only {len(pairs)} pair(s), need >= {cfg['min_pairs']}")
    # Per-metric table over keys numeric in every loaded run (future keys included).
    keys = set()
    for r in base + cand:
        keys |= {k for k, v in r.items() if num(v) is not None}
    complete = sorted(k for k in keys
                      if base and cand and all(num(r.get(k)) is not None for r in base + cand))
    def present(k):  # numeric in >=1 run: distinguishes absent schema from partial evidence
        return any(num(r.get(k)) is not None for r in base + cand)
    metrics = {}
    for k in complete:
        a = stats([num(r.get(k)) for r in base]); b = stats([num(r.get(k)) for r in cand])
        metrics[k] = {"baseline_median": a["median"], "candidate_median": b["median"],
                      "baseline_min": a["min"], "baseline_max": a["max"], "candidate_min": b["min"],
                      "candidate_max": b["max"], "delta_pct": delta_pct(a, b)}
    # Primary improvement + per-pair signs.
    def imp(a, b, d=direction):
        if a is None or b is None or a == 0:
            return None
        return 100.0 * (a - b) / a if d == "lower" else 100.0 * (b - a) / a
    pair_rows, n_improved = [], 0
    for i, (ra, rb) in zip(pair_idx, pairs):
        av, bv = num(ra.get(primary)), num(rb.get(primary))
        d = (100.0 * (bv - av) / av) if (av not in (None, 0) and bv is not None) else None
        ok = bool(av is not None and bv is not None and ((bv < av) if direction == "lower" else (bv > av)))
        n_improved += ok
        pair_rows.append({"pair": i + 1, "baseline": av, "candidate": bv, "delta_pct": d, "improved": ok})
    pa = metrics.get(primary, {}).get("baseline_median")
    pb = metrics.get(primary, {}).get("candidate_median")
    if primary not in metrics:
        errors.append(f"primary metric {primary!r} missing/non-numeric/non-finite/incomplete on a side")
    improvement = imp(pa, pb)
    if improvement is None and primary in metrics:
        errors.append(f"primary median baseline is zero/undefined; improvement undefined")
    sign_required = -(-2 * len(pairs) // 3) if pairs else 0  # ceil(2n/3)
    # CV gate: explicit cv-metric, else total_tick_ms_p50 if present at all, else primary.
    # Partial CV evidence (missing on a run) is INCONCLUSIVE, never silently dropped.
    cv_metric = cfg.get("cv_metric") or ("total_tick_ms_p50" if present("total_tick_ms_p50") else primary)
    if cv_metric not in complete:
        errors.append(f"CV metric {cv_metric!r} missing/incomplete on a run")
    governor, gov_src = detect_governor(cfg)
    cv_max = cfg.get("cv_max_pct")
    if cv_max is None:
        cv_max = 3.0 if governor == "performance" else 5.0
    cv_a = cv_pct([num(r.get(cv_metric)) for r in base])
    cv_b = cv_pct([num(r.get(cv_metric)) for r in cand])
    cv_pass = cv_a is not None and cv_b is not None and cv_a < cv_max and cv_b < cv_max
    if not cv_pass:
        warnings.append(f"CV gate FAIL on {cv_metric}: baseline={cv_a} candidate={cv_b} limit={cv_max}% ({governor}, {gov_src})")
    # Guard metric: regression > limit -> NO-WIN (default auto, see --guard-metric).
    guard_cfg = cfg.get("guard_metric")
    if guard_cfg is None:  # absent everywhere -> no guard; present-but-partial -> error below
        guard_metric = "total_tick_ms_p50" if present("total_tick_ms_p50") else None
        guard_explicit = guard_metric is not None and guard_metric not in complete
    elif guard_cfg == "none":
        guard_metric, guard_explicit = None, True
    else:
        guard_metric, guard_explicit = guard_cfg, True
    guard_dir = cfg.get("guard_direction") or (direction if guard_metric == primary and not cfg.get("guard_direction_explicit") else "lower")
    guard = None
    guard_fail = False
    if guard_metric:
        if guard_metric not in complete:
            if guard_explicit:
                errors.append(f"guard metric {guard_metric!r} missing/non-numeric/incomplete")
        else:
            ga = metrics[guard_metric]["baseline_median"]; gb = metrics[guard_metric]["candidate_median"]
            reg = imp(ga, gb, guard_dir)  # improvement in guard direction; regress = -reg
            if reg is None:
                errors.append(f"guard metric {guard_metric!r} baseline median zero; regression undefined")
            else:
                guard_fail = reg < -cfg["guard_max_regression_pct"]
                guard = {"metric": guard_metric, "direction": guard_dir, "baseline_median": ga,
                         "candidate_median": gb, "delta_pct": metrics[guard_metric]["delta_pct"],
                         "regression_pct": -reg, "max_regression_pct": cfg["guard_max_regression_pct"],
                         "pass": not guard_fail}
                if guard_fail:
                    warnings.append(f"guard {guard_metric} regressed {-reg:.4f}% > {cfg['guard_max_regression_pct']}%")
    # Drift gate: |median delta| > drift-pct on listed metrics -> WARN + NO-WIN,
    # unless the metric is exempted (leaf explicitly targets it).
    drift = []
    drift_fail = False
    for k in cfg["drift_metrics"]:
        if k in cfg.get("allow_drift_metrics", []):
            drift.append({"metric": k, "exempt": True})
            continue
        if k not in metrics:
            if present(k):  # partial evidence is INCONCLUSIVE; absent schema is skipped
                errors.append(f"drift metric {k!r} present but incomplete on a run")
                drift.append({"metric": k, "error": "present but incomplete"})
            else:
                drift.append({"metric": k, "skipped": "absent in all runs"})
                warnings.append(f"drift metric {k!r} absent in all runs; check skipped (waive explicitly in the experiment README if this leaf requires it)")
            continue
        bm, cm = metrics[k]["baseline_median"], metrics[k]["candidate_median"]
        d = metrics[k]["delta_pct"]
        if bm == 0:  # % undefined: equal zeros unchanged, any move off zero is drift
            d, warn = (0.0, False) if cm == 0 else (None, True)
        else:
            warn = d is not None and abs(d) > cfg["drift_pct"]
        drift_fail = drift_fail or warn
        drift.append({"metric": k, "baseline_median": bm, "candidate_median": cm,
                      "delta_pct": d, "limit_pct": cfg["drift_pct"], "warn": warn})
        if warn:
            warnings.append(f"drift WARN {k}: delta_pct={d} exceeds +/-{cfg['drift_pct']}% (traffic must match unless targeted)")
    # Verdict precedence: invalid measurement > hard gate failures > primary gate.
    if errors or not cv_pass:
        verdict, code = "INCONCLUSIVE", 2
        if errors:
            warnings.append("INCONCLUSIVE: " + "; ".join(errors))
    elif guard_fail or drift_fail:
        verdict, code = "NO-WIN", 1
    elif improvement is None or improvement < cfg["min_improvement_pct"] or n_improved < sign_required:
        verdict, code = "NO-WIN", 1
        warnings.append(f"primary gate: improvement={improvement}% (need >={cfg['min_improvement_pct']}%), "
                        f"signs {n_improved}/{len(pairs)} (need >={sign_required})")
    else:
        verdict, code = "PASS", 0
    out = {"verdict": verdict, "exit_code": code, "primary_metric": primary, "direction": direction,
           "min_improvement_pct": cfg["min_improvement_pct"], "improvement_pct": improvement,
           "baseline_median": pa, "candidate_median": pb, "pairs": pair_rows,
           "sign_improved": n_improved, "sign_required": sign_required, "guard": guard,
           "cv": {"metric": cv_metric, "baseline_cv_pct": cv_a, "candidate_cv_pct": cv_b,
                  "max_pct": cv_max, "governor": governor, "governor_source": gov_src, "pass": cv_pass},
           "drift": drift, "metrics": metrics, "skipped_metrics": sorted(keys - set(complete)),
           "counts": {"baseline": len(base), "candidate": len(cand), "pairs": len(pairs)},
           "invalid_runs": invalid_runs,
           "sources": {"baseline": src_a, "candidate": src_b}, "warnings": warnings,
           "errors": errors, "config": {k: cfg[k] for k in sorted(cfg)}}
    return rnd(out), code

class Parser(argparse.ArgumentParser):
    def error(self, message):
        self.print_usage(sys.stderr)
        sys.stderr.write(f"{self.prog}: error: {message}\n")
        sys.exit(64)
def default_cfg(args):
    return {"primary": args.primary, "direction": args.direction, "min_improvement_pct": args.min_improvement_pct,
            "min_pairs": args.min_pairs, "governor": args.governor, "cv_max_pct": args.cv_max_pct,
            "cv_metric": args.cv_metric, "guard_metric": args.guard_metric, "guard_direction": args.guard_direction,
            "guard_direction_explicit": args.guard_direction is not None,
            "guard_max_regression_pct": args.guard_max_regression_pct,
            "drift_metrics": [s for s in args.drift_metrics.split(",") if s],
            "allow_drift_metrics": [s for s in (args.allow_drift_metrics or "").split(",") if s], "drift_pct": args.drift_pct}
def main(argv):
    p = Parser(description="CPU A/B verdict runner (see module docstring)")
    p.add_argument("--baseline", nargs="+")
    p.add_argument("--candidate", nargs="+")
    p.add_argument("--primary", default="total_tick_ms_p50")
    p.add_argument("--direction", choices=["lower", "higher"], default="lower")
    p.add_argument("--min-improvement-pct", type=float, default=5.0)
    p.add_argument("--min-pairs", type=int, default=3)
    p.add_argument("--governor", choices=["performance", "powersave"], default=None, help="default: $CPU_AB_GOVERNOR, else sysfs, else powersave (CV 5%%; performance 3%%)")
    p.add_argument("--cv-max-pct", type=float, default=None)
    p.add_argument("--cv-metric", default=None)
    p.add_argument("--guard-metric", default=None, help="default: total_tick_ms_p50 if present else none; 'none' disables")
    p.add_argument("--guard-direction", choices=["lower", "higher"], default=None)
    p.add_argument("--guard-max-regression-pct", type=float, default=2.0)
    p.add_argument("--drift-metrics", default="avg_bytes_per_player_s,avg_neighbors")
    p.add_argument("--allow-drift-metrics", default="", help="comma list exempt from drift gate (leaf explicitly targets them)")
    p.add_argument("--drift-pct", type=float, default=3.0)
    p.add_argument("--out")
    p.add_argument("--dry-run", action="store_true", help="same as file mode: reads saved JSON, runs nothing")
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args(argv)
    if args.self_test:
        return self_test()
    if not args.baseline or not args.candidate:
        p.error("--baseline and --candidate run files/dirs/globs are required (or --self-test)")
    verdict, code = evaluate(args.baseline, args.candidate, default_cfg(args))
    text = json.dumps(verdict, indent=2, sort_keys=True)
    print(text)
    if args.out:
        Path(args.out).parent.mkdir(parents=True, exist_ok=True)
        Path(args.out).write_text(text + "\n")
    return code
def _run_case(td, name, base, cand, cfg):
    def wr(side, rows):
        paths = []
        for i, row in enumerate(rows, 1):
            f = Path(td) / f"{name}-{side}{i}.json"; f.write_text(json.dumps(row) + "\n"); paths.append(str(f))
        return paths
    return evaluate(wr("a", base), wr("b", cand), cfg)
def _fixture(primary, vals, bytes_v=70000.0, neigh=500.0):
    rows = []
    for v in vals:
        r = {"players": 20000, "total_tick_ms_p50": v, primary: v, "avg_bytes_per_player_s": bytes_v,
             "avg_neighbors": neigh, "rss_mib": 100.0, "future_5s_peak_ms": v * 1.5}
        if primary == "tick_ms_p50":  # bench_tx-shaped rows have no total_tick key
            r.pop("total_tick_ms_p50")
        rows.append(r)
    return rows
def self_test():
    cfg = {"primary": "total_tick_ms_p50", "direction": "lower", "min_improvement_pct": 5.0,
           "min_pairs": 3, "governor": "powersave", "cv_max_pct": None, "cv_metric": None,
           "guard_metric": None, "guard_direction": None, "guard_direction_explicit": False,
           "guard_max_regression_pct": 2.0,
           "drift_metrics": ["avg_bytes_per_player_s", "avg_neighbors"],
           "allow_drift_metrics": [], "drift_pct": 3.0}
    checks = []
    def check(name, got, want, code, want_code):
        ok = got == want and code == want_code
        checks.append(ok)
        print(f"self-test {name}: verdict={got} exit={code} expected={want}/{want_code} {'ok' if ok else 'FAIL'}")
    with tempfile.TemporaryDirectory(prefix="cpu-ab-test-") as td:
        v, c = _run_case(td, "pass", _fixture("total_tick_ms_p50", [100, 102, 101]),
                         _fixture("total_tick_ms_p50", [90, 91, 92]), cfg)
        check("pass", v["verdict"], "PASS", c, 0)
        assert "future_5s_peak_ms" in v["metrics"], "future keys must appear in metric table"
        v, c = _run_case(td, "nowin", _fixture("total_tick_ms_p50", [100, 102, 101]),
                         _fixture("total_tick_ms_p50", [102, 103, 99]), cfg)
        check("no-win", v["verdict"], "NO-WIN", c, 1)
        v, c = _run_case(td, "cv", _fixture("total_tick_ms_p50", [100, 150, 100]),
                         _fixture("total_tick_ms_p50", [85, 86, 87]), cfg)
        check("cv-warn(inconclusive)", v["verdict"], "INCONCLUSIVE", c, 2)
        v, c = _run_case(td, "drift", _fixture("total_tick_ms_p50", [100, 102, 101]),
                         _fixture("total_tick_ms_p50", [90, 91, 92], bytes_v=77000.0), cfg)
        check("byte-drift", v["verdict"], "NO-WIN", c, 1)
        # Guard: primary (fanout) wins 12% but total_tick regresses 6% (>2%) -> NO-WIN.
        def grow(tot, fan):
            return {"total_tick_ms_p50": tot, "fanout_pack_ms_p50": fan,
                    "avg_bytes_per_player_s": 70000.0, "avg_neighbors": 500.0}
        gcfg = dict(cfg, primary="fanout_pack_ms_p50")
        v, c = _run_case(td, "guard", [grow(100, 50), grow(101, 51), grow(99, 49)],
                         [grow(106, 44), grow(107, 45), grow(105, 44)], gcfg)
        check("guard-regression", v["verdict"], "NO-WIN", c, 1)
        # Partial evidence -> INCONCLUSIVE: CV metric, default guard, drift metric.
        pa = _fixture("total_tick_ms_p50", [100, 101, 100]); pb = _fixture("total_tick_ms_p50", [90, 91, 90])
        for r in pa + pb: r["custom_cv"] = 10.0
        del pb[2]["custom_cv"]
        v, c = _run_case(td, "pcv", pa, pb, dict(cfg, cv_metric="custom_cv"))
        check("partial-cv", v["verdict"], "INCONCLUSIVE", c, 2)
        ga2 = [grow(100, 100), grow(100, 101), grow(99, 100)]; gb2 = [grow(106, 90), grow(106, 91), grow(105, 90)]
        del ga2[2]["total_tick_ms_p50"]; del gb2[2]["total_tick_ms_p50"]
        v, c = _run_case(td, "pguard", ga2, gb2, gcfg)
        check("partial-guard", v["verdict"], "INCONCLUSIVE", c, 2)
        pb2 = _fixture("total_tick_ms_p50", [90, 91, 90]); del pb2[2]["avg_bytes_per_player_s"]
        v, c = _run_case(td, "pdrift", _fixture("total_tick_ms_p50", [100, 101, 100]), pb2, cfg)
        check("partial-drift", v["verdict"], "INCONCLUSIVE", c, 2)
        # Zero-baseline drift: neighbors 0 -> 500 is drift (NO-WIN); bytes equal still fine.
        v, c = _run_case(td, "zdrift", _fixture("total_tick_ms_p50", [100, 101, 100], neigh=0.0),
                         _fixture("total_tick_ms_p50", [90, 91, 90]), cfg)
        check("zero-baseline-drift", v["verdict"], "NO-WIN", c, 1)
        # bench_tx-shaped primary (no total_tick_ms_p50 key anywhere).
        tx = dict(cfg, primary="tick_ms_p50", guard_metric="none", cv_metric="tick_ms_p50")
        v, c = _run_case(td, "tx", _fixture("tick_ms_p50", [50, 51, 50]),
                         _fixture("tick_ms_p50", [44, 45, 44]), tx)
        check("bench_tx-primary", v["verdict"], "PASS", c, 0)
        # Malformed candidate file -> INCONCLUSIVE, not a crash.
        bad = Path(td) / "bad.json"; bad.write_text("{not json\n")
        good = _fixture("total_tick_ms_p50", [100, 102, 101])
        gp = []
        for i, r in enumerate(good, 1):
            f = Path(td) / f"mal-a{i}.json"; f.write_text(json.dumps(r)); gp.append(str(f))
        v, c = evaluate(gp, gp[:2] + [str(bad)], cfg)
        check("malformed", v["verdict"], "INCONCLUSIVE", c, 2)
        # Run validity is guarded independently of the hardcoded top-level `valid`.
        def with_field(rows, key, val):
            rows = [dict(r) for r in rows]; rows[1][key] = val; return rows
        for name, key, val in (("full-invalid", "full_valid", False), ("drops", "drops", 2), ("status", "status", "error"),
                               ("invalid-reason", "invalid_reason", "tx_drops"), ("pace-valid", "pace_valid", False),
                               ("pace-reason", "pace_invalid_reason", "late"), ("slow-kicks", "slow_kicks", 3),
                               ("valid", "valid", False), ("full-invalid-reason", "full_invalid_reason", "x"),
                               ("send-errors", "send_errors", 1), ("tx-drops", "tx_drops", 1),
                               ("pack-truncated", "pack_truncated", 1), ("pack-truncated-rel", "pack_truncated_rel", 1), ("dropped-segments", "dropped_segments", 1)):
            v, c = _run_case(td, name, _fixture("total_tick_ms_p50", [100, 102, 101]), with_field(_fixture("total_tick_ms_p50", [90, 91, 92]), key, val), cfg); check(name, v["verdict"], "INCONCLUSIVE", c, 2)
        # ABBA exec order via cpu_ab.sh with trivial printf commands.
        order = Path(td) / "order.log"; order.write_text("")
        outdir = Path(td) / "runs"
        sh = str(Path(__file__).with_name("cpu_ab.sh"))
        env = dict(os.environ, CPU_AB_ORDER_LOG=str(order))
        def wcmd(side, val):  # writes $CPU_AB_OUT (first run) ...
            return (f'printf "%s\\n" {side}0 >> "$CPU_AB_ORDER_LOG"; '
                    f'printf \'{{"total_tick_ms_p50":{val},"avg_bytes_per_player_s":70000,"avg_neighbors":500}}\\n\' > "$CPU_AB_OUT"')
        def pcmd(val):  # ... or prints JSON to stdout only (stale-outdir rerun)
            return f'printf \'{{"total_tick_ms_p50":{val},"avg_bytes_per_player_s":70000,"avg_neighbors":500}}\\n\''
        J100, J110 = pcmd(100), pcmd(110)
        r = subprocess.run(["bash", sh, "--baseline-cmd", wcmd("A", 100), "--candidate-cmd", wcmd("B", 90),
                            "--pairs", "1", "--min-pairs", "2", "--governor", "powersave",
                            "--out-dir", str(outdir), "--out", str(Path(td) / "v.json")],
                           capture_output=True, text=True, env=env)
        seq = order.read_text().replace("0", "")
        ok = r.returncode == 0 and seq == "A\nB\nB\nA\n"
        checks.append(ok)
        print(f"self-test exec-abba: order={seq!r} rc={r.returncode} {'ok' if ok else 'FAIL: '+r.stdout[-500:]+r.stderr[-500:]}")
        # Reused --out-dir: stale JSON must not mask fresh stdout (B=110 -> NO-WIN/1).
        r = subprocess.run(["bash", sh, "--baseline-cmd", J100, "--candidate-cmd", J110,
                            "--pairs", "1", "--min-pairs", "2", "--governor", "powersave",
                            "--out-dir", str(outdir), "--out", str(Path(td) / "v2.json")],
                           capture_output=True, text=True, env=env)
        ok = r.returncode == 1
        checks.append(ok)
        print(f"self-test exec-stale-outdir: rc={r.returncode} expected=1 {'ok' if ok else 'FAIL: '+r.stdout[-300:]}")
    print(f"self-test: {sum(checks)}/{len(checks)} passed")
    return 0 if all(checks) else 1

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
