#!/usr/bin/env python3
"""Compare baseline vs candidate run sets (median & range), hardened win rule.

usage:
  ab_compare.py BASE_DIR... CAND_DIR... --split N     # first N are baseline
  ab_compare.py --a DIR... --b DIR...
  ab_compare.py --baseline DIR... --candidate DIR...
  ab_compare.py --csv results_v2.csv --a-label LBL --b-label LBL2
  ab_compare.py --csv research/cpu_results.csv --a-label LBL --b-label LBL2

Inputs may be run dirs (summary.json, or parsed live from bot/server logs),
summary.json files, bench_fanout JSON files, or CSV rows matched by label.

WIN RULE (hardened, see research/METHOD.md): candidate wins ONLY if every
run on both sides is valid AND median bot tick_p95, tick_p99, input_p95 and
input_p99 are all strictly better (lower) for the candidate, with no
confounding WARN (bytes/player/s drift >3% or governor change).
server_fanout_ms alone is NEVER a win.
"""
import csv
import glob
import json
import statistics
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import parse as bench_parse  # noqa: E402  (research/bench/parse.py)

METRICS = ["tick_p95", "tick_p99", "input_p95", "input_p99",
           "bytes_per_player_s", "server_fanout_ms", "server_peak_fanout_ms"]
PRIMARY = ["tick_p95", "tick_p99", "input_p95", "input_p99"]


def _num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def _valid(v):
    return v is True or (isinstance(v, str) and v.strip().lower() in ("true", "1", "yes"))


def load_one(path):
    """Load one run dir / summary.json / bench_fanout JSON into a flat dict."""
    p = Path(path)
    if p.is_dir():
        # Prefer a live parse of bot.json/bot.log/server.log: pre-hardening
        # summary.json files lack input_p99/governor/chase fields.
        if (p / "bot.json").exists():
            return bench_parse.parse_run(p)
        sj = p / "summary.json"
        if sj.exists():
            return json.loads(sj.read_text())
        return bench_parse.parse_run(p)
    if p.is_file():
        d = json.loads(p.read_text())
        if "total_tick_ms_p50" in d or "fanout_pack_ms_p99" in d:  # bench_fanout JSON
            return {
                "label": p.stem, "valid": True, "governor": d.get("governor", ""),
                "tick_p95": d.get("total_tick_ms_p95"), "tick_p99": d.get("total_tick_ms_p99"),
                "input_p95": "", "input_p99": "",
                "bytes_per_player_s": d.get("avg_bytes_per_player_s"),
                "server_fanout_ms": d.get("fanout_pack_ms_p50"),
                # No fanout-maximum field exists; total_tick_ms_max is
                # the whole tick (t3-t0), not fanout (t3-t2) - keep blank.
                "server_peak_fanout_ms": "",
                "cpu_total_tick_ms_p99": d.get("total_tick_ms_p99"),
                "cpu_allocs_per_tick": d.get("allocs_per_tick"),
            }
        return d  # summary.json passed directly
    raise FileNotFoundError(path)


def _normalize_cpu_row(r):
    """Map cpu_results.csv fields onto the compare() metric names.

    CPU rows have no bot latencies or `valid` flag; they are reported
    descriptively here and never fed to the bot-latency WIN rule fields
    except through the mapped server/wire metrics (input_* stay blank).
    """
    if "total_tick_ms_p50" not in r:
        return r
    r = dict(r)
    r.setdefault("tick_p95", r.get("total_tick_ms_p95", ""))
    r.setdefault("tick_p99", r.get("total_tick_ms_p99", ""))
    if not r.get("tick_p95"):
        r["tick_p95"] = r.get("total_tick_ms_p95", "")
    if not r.get("tick_p99"):
        r["tick_p99"] = r.get("total_tick_ms_p99", "")
    if not r.get("bytes_per_player_s"):
        r["bytes_per_player_s"] = r.get("avg_bytes_per_player_s", "")
    if not r.get("server_fanout_ms"):
        r["server_fanout_ms"] = r.get("fanout_pack_ms_p50", "")
    # server_peak_fanout_ms intentionally left blank for CPU rows:
    # total_tick_ms_max measures the whole tick, not the fanout phase.
    if not r.get("valid"):
        r["valid"] = "true"  # a recorded CPU row is a completed measurement
    return r


def load_csv_rows(csv_path, label_a, label_b):
    rows = [_normalize_cpu_row(r) for r in csv.DictReader(open(csv_path, newline=""))]
    out = []
    for r in rows:
        if r.get("label") in (label_a, label_b):
            out.append(r)
    return ([r for r in out if r.get("label") == label_a],
            [r for r in out if r.get("label") == label_b])


def stats(vals):
    xs = [x for x in (_num(v) for v in vals) if x is not None]
    if not xs:
        return None
    return {"n": len(xs), "median": statistics.median(xs),
            "min": min(xs), "max": max(xs)}


def fmt(s):
    return "-" if s is None else f"{s['median']:.2f} [{s['min']:.2f}..{s['max']:.2f}] n={s['n']}"


def delta_pct(a, b):  # candidate vs baseline, negative = candidate lower/better
    if a is None or b is None or a["median"] == 0:
        return None
    return 100.0 * (b["median"] - a["median"]) / a["median"]


def compare(base, cand, name_a="baseline", name_b="candidate"):
    warns = []
    med = {}
    for m in METRICS:
        med[m] = (stats([r.get(m) for r in base]), stats([r.get(m) for r in cand]))
    print(f"== {name_a} (n={len(base)}) vs {name_b} (n={len(cand)}) ==")
    print(f"{'metric':24} {name_a:>34} {name_b:>34} {'delta%':>9}")
    for m in METRICS:
        a, b = med[m]
        d = delta_pct(a, b)
        print(f"{m:24} {fmt(a):>34} {fmt(b):>34} "
              f"{('-' if d is None else f'{d:+.2f}') :>9}")

    def valid_all(rows):
        return all(_valid(r.get("valid")) and str(r.get("verdict", "")) != "void"
                   for r in rows) if rows else False

    all_valid = valid_all(base) and valid_all(cand)
    if not all_valid:
        bad = [r.get("label", "?") for r in base + cand if not _valid(r.get("valid"))]
        warns.append(f"invalid/void run(s) present {bad} - comparison cannot be a win")
    # Every repetition must carry finite values for all primary metrics;
    # a metric silently dropping a rep compares different n per metric.
    def _complete(rows):
        import math
        return all((_num(r.get(m)) is not None and math.isfinite(_num(r.get(m))))
                   for r in rows for m in PRIMARY)
    if base and cand and not (_complete(base) and _complete(cand)):
        warns.append("incomplete primary metrics on some run(s) - comparison cannot be a win")
    # Traffic must be usable on both sides; missing/zero bytes skip the
    # drift check silently in delta_pct, so gate explicitly.
    _ba, _bb = med["bytes_per_player_s"]
    import math as _math
    if (not _ba or not _bb or _ba["median"] == 0 or _bb["median"] == 0
            or not _math.isfinite(_ba["median"]) or not _math.isfinite(_bb["median"])):
        warns.append("bytes_per_player_s missing/zero/non-finite on a side - traffic match unverifiable, cannot be a win")
    # Confounder warnings (loud).
    dbytes = delta_pct(*med["bytes_per_player_s"]) if med["bytes_per_player_s"][0] else None
    if dbytes is not None and abs(dbytes) > 3.0:
        warns.append(f"bytes_per_player_s differs by {dbytes:+.2f}% (>3%) - "
                     "likely terrain/seed/traffic change, comparison confounded")
    govs = {str(r.get("governor", "")) for r in base + cand if r.get("governor")}
    if len(govs) > 1:
        warns.append(f"governor differs across runs: {sorted(govs)} - clock drift confound")
    for w in warns:
        print(f"WARN: {w}")

    if any("total_tick_ms_p50" in r for r in base + cand):
        print("NOTE: CPU rows (cpu_results.csv) - tick_* are total-tick "
              "times; the bot-latency WIN rule does not apply (input_* blank), "
              "so this comparison is descriptive only.")
    better = {}
    for m in PRIMARY:
        a, b = med[m]
        better[m] = bool(a and b and b["median"] < a["median"])
    if all_valid and not warns and all(better.values()):
        print("VERDICT: WIN - candidate valid and better on bot tick_p95/p99 "
              "& input_p95/p99 with matching bytes/governor")
        return True
    reasons = []
    if not all_valid:
        reasons.append("not all runs valid")
    if warns:
        reasons.append("confounder WARN(s) above")
    worse = [m for m, ok in better.items() if not ok]
    if worse:
        reasons.append(f"candidate not better on: {', '.join(worse)}")
    print("VERDICT: NO WIN - " + "; ".join(reasons) +
          " (server_fanout_ms alone is never a win)")
    return False


def expand(paths):
    out = []
    for p in paths:
        hits = sorted(glob.glob(p)) if any(c in p for c in "*?[") else [p]
        out.extend(hits or [p])
    return out


def main(argv):
    a_paths, b_paths, csv_path, label_a, label_b, strict = [], [], None, None, None, False
    positional, i = [], 0
    while i < len(argv):
        tok = argv[i]
        if tok in ("--a", "--baseline"):
            j = i + 1
            while j < len(argv) and not argv[j].startswith("--"):
                a_paths.append(argv[j]); j += 1
            i = j
        elif tok in ("--b", "--candidate"):
            j = i + 1
            while j < len(argv) and not argv[j].startswith("--"):
                b_paths.append(argv[j]); j += 1
            i = j
        elif tok == "--csv" and i + 1 < len(argv):
            csv_path, i = argv[i + 1], i + 2
        elif tok == "--a-label" and i + 1 < len(argv):
            label_a, i = argv[i + 1], i + 2
        elif tok == "--b-label" and i + 1 < len(argv):
            label_b, i = argv[i + 1], i + 2
        elif tok == "--split" and i + 1 < len(argv):
            positional.append(f"__split__{argv[i + 1]}"); i += 2
        elif tok == "--strict":
            strict, i = True, i + 1
        elif tok.startswith("--"):
            print(f"ab_compare.py: unknown arg {tok}", file=sys.stderr); return 64
        else:
            positional.append(tok); i += 1

    split = None
    rest = []
    for p in positional:
        if p.startswith("__split__"):
            split = int(p[len("__split__"):])
        else:
            rest.append(p)
    if csv_path:
        if not label_a or not label_b:
            print("ab_compare.py: --csv requires --a-label and --b-label", file=sys.stderr)
            return 64
        base, cand = load_csv_rows(csv_path, label_a, label_b)
        if not base or not cand:
            print(f"ab_compare.py: no rows for labels {label_a!r}/{label_b!r} in {csv_path}",
                  file=sys.stderr)
            return 64
        win = compare(base, cand, label_a, label_b)
    else:
        if split is not None:
            allp = expand(rest)
            a_paths, b_paths = allp[:split], allp[split:]
        else:
            a_paths, b_paths = expand(a_paths or rest[:1]), expand(b_paths or rest[1:])
        if not a_paths or not b_paths:
            print("usage: ab_compare.py --a DIR... --b DIR... | "
                  "ab_compare.py BASE... CAND... --split N | "
                  "ab_compare.py --csv FILE --a-label L --b-label L", file=sys.stderr)
            return 64
        base = [load_one(p) for p in a_paths]
        cand = [load_one(p) for p in b_paths]
        win = compare(base, cand, "baseline", "candidate")
    return 1 if (strict and not win) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
