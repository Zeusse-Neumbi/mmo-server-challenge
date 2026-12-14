#!/usr/bin/env python3
"""Parse one run dir (bot.json + bot.log + server.log + meta.txt).

usage:
  parse.py RUNDIR [results.csv]              legacy v1 append (back-compat)
  parse.py RUNDIR --csv-v2 results_v2.csv    extended v2 append
  parse.py RUNDIR [--csv-v2 PATH] --dry-run  print summary, write nothing

Existing research/results.csv (v1 header) is never rewritten: this script
refuses to append to a CSV whose header does not match the schema selected
for the append. New/extended columns go to the v2 file; summary.json always
carries the full extended field set.
"""
import csv
import json
import re
import statistics
import sys
from pathlib import Path

V1_FIELDS = ["date", "exp", "label", "count", "secs", "mode", "valid", "score",
             "verdict", "tick_p95", "tick_p99", "input_p95", "visibility",
             "bytes_per_player_s", "server_sim_ms", "server_grid_ms",
             "server_fanout_ms", "server_worst_ms", "server_out_mbs",
             "slow_kicks", "tx_drops", "git_sha", "params"]
# v2 = v1 prefix (identical column order/meaning) + hardened columns appended.
V2_FIELDS = V1_FIELDS + [
    "input_p99", "missed_pct", "dropped_pct", "chase_near_pct",
    "chase_near_pct_min", "chase_near_pct_list", "chase_inside_pct_min",
    "bot_slow_loop_pct", "bot_void", "server_late_ticks",
    "server_peak_fanout_ms", "server_peak_out_mbs", "governor", "preset",
]
SLOW_LOOP_VOID_PCT = 0.5  # hardened gate: >=0.5% slow loop iterations => VOID

# server stats lines: "... avg sim Xms grid Yms fanout Zms | worst Wms | late L | out M MB/s (B B/player/s) | ... slow-kicks S udp-tx-drops D"
PAT = re.compile(r"avg sim ([\d.]+)ms grid ([\d.]+)ms fanout ([\d.]+)ms \| worst ([\d.]+)ms \| late (\d+) \| out ([\d.]+) MB/s \((\d+) B/player/s\).*slow-kicks (\d+) udp-tx-drops (\d+)")
# bot.log per-hotspot-period lines (one per period, sampled 1s before each jump)
CHASE_PAT = re.compile(
    r"hotspot period: (\d+) of (\d+) chasers inside the radius \(([\d.]+)%\), "
    r"(\d+) within 1\.5 radii .*?\(([\d.]+)%\)")


def _read_meta(rundir):
    meta = {}
    p = rundir / "meta.txt"
    if p.exists():
        for line in p.read_text(errors="replace").splitlines():
            if "=" in line:
                k, v = line.split("=", 1)
                meta[k.strip()] = v.strip()
    return meta


def _governor(meta):
    for k in ("scaling_governor", "governor"):
        if meta.get(k):
            return meta[k]
    try:
        return Path("/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor").read_text().strip()
    except Exception:
        return ""


def parse_run(rundir):
    """Return the full summary dict for a run dir (no writes)."""
    rundir = Path(rundir)
    meta = _read_meta(rundir)
    bot = {}
    try:
        bot = json.loads((rundir / "bot.json").read_text())
    except Exception:
        pass
    steps = bot.get("steps") or []
    step = steps[-1] if steps else {}
    counters = step.get("counters") or {}

    def ratio_pct(num, den):
        return round(100.0 * num / den, 4) if den else ""

    # --- bot-derived hardened fields -------------------------------------
    # missed/drops in step JSON are fractions; fall back to raw counters.
    if isinstance(step.get("missed"), (int, float)):
        missed_pct = round(100.0 * step["missed"], 4)
    else:
        slots = counters.get("tick_slots") or 0
        missed_pct = ratio_pct(counters.get("missed_ticks", 0), slots) \
            if slots else ""
    if isinstance(step.get("drops"), (int, float)):
        dropped_pct = round(100.0 * step["drops"], 4)
    else:
        den = counters.get("connects", 0)
        dropped_pct = ratio_pct(
            counters.get("drops", 0) + counters.get("connect_fail", 0), den) \
            if den else ""

    bot_slow = ratio_pct(counters.get("loop_slow", 0), counters.get("loop_iters", 0))
    bot_slow_loop_pct = bot_slow if bot_slow != "" else ""
    bot_void = bool(bot.get("void")) or (
        isinstance(bot_slow_loop_pct, float) and bot_slow_loop_pct >= SLOW_LOOP_VOID_PCT)
    raw_valid = bot.get("valid")
    # Hardened validity: a bot-saturated run is NEVER a valid server result.
    valid = bool(raw_valid) and not bot_void if raw_valid is not None else None
    if bot_void and isinstance(bot_slow_loop_pct, float) \
            and bot_slow_loop_pct >= SLOW_LOOP_VOID_PCT:
        void_reason = "VOID (bot-saturated)"
    elif bot.get("void"):
        void_reason = "VOID (bot-reported)"
    else:
        void_reason = ""

    # chase: aggregate counters + per-period bot.log lines (near = within 1.5 radii)
    chase_n = counters.get("chase_n", 0)
    chase_agg = ratio_pct(counters.get("chase_near", 0), chase_n) if chase_n else ""
    chase_inside_agg = ratio_pct(counters.get("chase_in", 0), chase_n) if chase_n else ""
    inside_list, near_list = [], []
    blog = rundir / "bot.log"
    if blog.exists():
        for line in blog.read_text(errors="replace").splitlines():
            m = CHASE_PAT.search(line)
            if m:
                # Recompute from exact counts: the logged percentages are
                # rounded to integers, which would let 149/300 (49.67%)
                # pass a >=50% gate as "50%".
                total = float(m.group(2))
                inside_list.append(100.0 * float(m.group(1)) / total if total else float(m.group(3)))
                near_list.append(100.0 * float(m.group(4)) / total if total else float(m.group(5)))
    chase_near_pct_min = min(near_list) if near_list else ""
    chase_inside_pct_min = min(inside_list) if inside_list else ""
    # Headline chase_near_pct = worst (minimum) period when periods are sampled.
    chase_near_pct = chase_near_pct_min if near_list else chase_agg

    # --- server.log fields -------------------------------------------------
    rows = []
    slog = rundir / "server.log"
    if slog.exists():
        for l in slog.read_text(errors="replace").splitlines():
            if "avg sim" in l:
                m = PAT.search(l)
                if m:
                    rows.append(m)

    def med(i, cast=float):
        vals = [cast(r.group(i)) for r in rows[-5:]]  # last 5 samples = steady state
        return round(statistics.median(vals), 2) if vals else ""

    def last(i, cast=float):
        return cast(rows[-1].group(i)) if rows else ""

    def peak(i, cast=float):
        vals = [cast(r.group(i)) for r in rows]
        return round(max(vals), 2) if vals else ""

    try:
        count = int(meta.get("count", 0) or 0)
    except ValueError:
        count = 0
    verdict = ("pass" if bot.get("score") == count and meta.get("mode") == "hold"
               else step.get("verdict", ""))
    if bot_void:
        verdict = "void"

    return {
        "exp": meta.get("exp", ""), "label": meta.get("label", ""),
        "count": count, "secs": meta.get("secs", ""),
        "mode": meta.get("mode", ""), "valid": valid, "bot_valid": raw_valid,
        "bot_void": bot_void, "void_reason": void_reason,
        "score": bot.get("score"), "verdict": verdict,
        "step_verdict": step.get("verdict", ""),
        "tick_p95": step.get("tick_p95"), "tick_p99": step.get("tick_p99"),
        "input_p95": step.get("input_p95"), "input_p99": step.get("input_p99"),
        "missed_pct": missed_pct, "dropped_pct": dropped_pct,
        "visibility": step.get("visibility"),
        "chase_near_pct": chase_near_pct,
        "chase_near_pct_min": chase_near_pct_min,
        "chase_near_pct_list": near_list,
        "chase_near_pct_agg": chase_agg,
        "chase_inside_pct_min": chase_inside_pct_min,
        "chase_inside_pct_list": inside_list,
        "chase_inside_pct_agg": chase_inside_agg,
        "bot_slow_loop_pct": bot_slow_loop_pct,
        "bytes_per_player_s": bot.get("bytes_per_player_s") or step.get("bytes_per_player_s"),
        "failures": step.get("failures", []),
        "server_sim_ms": med(1), "server_grid_ms": med(2), "server_fanout_ms": med(3),
        "server_worst_ms": med(4), "server_out_mbs": med(6), "server_bpp": last(7),
        "slow_kicks": last(8), "tx_drops": last(9),
        "server_late_ticks": last(5, int),
        "server_late_ticks_max": peak(5, int),
        "server_peak_fanout_ms": peak(3),
        "server_peak_out_mbs": peak(6),
        "governor": _governor(meta),
        "preset": meta.get("preset", ""),
        "params": meta.get("params", ""), "git_sha": meta.get("git_sha", ""),
    }


def render_md(s):
    md = [f"# {s['exp']} {s['label']} — {s['count']} players x {s['secs']}s ({s['mode']})", "",
          f"- verdict: **{s['verdict']}** (valid={s['valid']}"
          + (f", {s['void_reason']}" if s["void_reason"] else "")
          + f", score={s['score']})",
          f"- tick p95/p99: {s['tick_p95']} / {s['tick_p99']} ms · input p95/p99: {s['input_p95']} / {s['input_p99']} ms · visibility: {s['visibility']}",
          f"- missed {s['missed_pct']}% · dropped {s['dropped_pct']}% · bot slow-loop {s['bot_slow_loop_pct']}% (void >= {SLOW_LOOP_VOID_PCT}%)",
          f"- chasers near (min period {s['chase_near_pct_min']}%, list {s['chase_near_pct_list']}, agg {s['chase_near_pct_agg']}%) · inside min {s['chase_inside_pct_min']}%",
          f"- bytes/player/s: {s['bytes_per_player_s']}",
          f"- server phases (median, last 5 samples): sim {s['server_sim_ms']} ms · grid {s['server_grid_ms']} ms · fanout {s['server_fanout_ms']} ms (peak {s['server_peak_fanout_ms']} ms) · worst {s['server_worst_ms']} ms",
          f"- server out: {s['server_out_mbs']} MB/s (peak {s['server_peak_out_mbs']}) ({s['server_bpp']} B/player/s) · late {s['server_late_ticks']} · slow-kicks {s['slow_kicks']} · tx-drops {s['tx_drops']}",
          f"- governor: {s['governor'] or '-'} · params: `{s['params']}` · git {str(s['git_sha'])[:12]}"]
    if s["failures"]:
        md.append(f"- failures: {'; '.join(s['failures'])}")
    return md


def _csv_value(v):
    if isinstance(v, list):
        return ";".join(str(x) for x in v)
    return "" if v is None else v


def append_csv(summary, meta_date, csv_path, fields):
    """Append one row; refuse (exit 2) if existing header != expected schema."""
    csv_path = Path(csv_path)
    row = {f: _csv_value(summary.get(f, "")) for f in fields}
    row["date"] = meta_date
    row["git_sha"] = str(summary["git_sha"])[:12]
    new = not csv_path.exists() or csv_path.stat().st_size == 0
    if not new:
        with open(csv_path, newline="") as fh:
            header = next(csv.reader(fh), [])
        if header != fields:
            print(f"parse.py: REFUSING to append to {csv_path}: existing header "
                  f"{header} != expected {'v2' if fields is V2_FIELDS else 'v1'} "
                  f"schema {fields}. Use --csv-v2 research/results_v2.csv for "
                  f"hardened rows; historical results.csv rows stay untouched.",
                  file=sys.stderr)
            sys.exit(2)
    csv_path.parent.mkdir(parents=True, exist_ok=True)
    with open(csv_path, "a", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=fields)
        if new:
            w.writeheader()
        w.writerow(row)


def main(argv):
    dry = "--dry-run" in argv
    args = [a for a in argv if a != "--dry-run"]
    csv_path, is_v2 = None, False
    if "--csv-v2" in args:
        i = args.index("--csv-v2")
        csv_path, is_v2 = Path(args[i + 1]), True
        del args[i:i + 2]
    elif len(args) >= 2:
        csv_path = Path(args[1])
        is_v2 = csv_path.name == "results_v2.csv"
    if len(args) < 1:
        print(__doc__, file=sys.stderr)
        return 64
    rundir = Path(args[0])
    meta = _read_meta(rundir)
    summary = parse_run(rundir)
    md = render_md(summary)
    if dry:
        print(json.dumps(summary, indent=1))
        print("\n".join(md))
        print("parse.py: --dry-run (no files written)", file=sys.stderr)
        return 0
    (rundir / "summary.json").write_text(json.dumps(summary, indent=1))
    (rundir / "summary.md").write_text("\n".join(md) + "\n")
    if csv_path is not None:
        append_csv(summary, meta.get("date", ""), csv_path,
                   V2_FIELDS if is_v2 else V1_FIELDS)
    print("\n".join(md))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
