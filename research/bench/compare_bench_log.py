#!/usr/bin/env python3
"""Compare official server 5 s log windows with bench_v2 schema v3 JSON.

usage: compare_bench_log.py --server-log FILE... [--bench-json PATH...] [--json [OUT]]
         [--check-tolerance] [--allow-unmatched] | --self-test
Server logs: `tick N |` lines; diagnostics ignored; missing fields warn, never fatal;
online=0 kept but excluded from population; large ints kept. Bench JSON: v3
objects/files/dirs/globs with plan aliases; absent fields warn. Pack-only fanout is
NOT production `fanout` (send/Tx/flush): unmatched unless --allow-unmatched.
--check-tolerance: plan 02 SS4.3 ranges (fanout 1.15-1.50 target 1.30, bytes
1.50-2.10 target 1.80), 10% warn band. Exit: 0 OK/PASS; 1 FAIL; 2 WARN/no data; 64 usage.
"""
import argparse, glob, json, math, re, statistics, sys
from pathlib import Path
# ------------------------------------------------------------------ server log
REPORT_START = re.compile(r"^\s*tick\s+(\d+)\b")
SEG = {
    "online": re.compile(r"\bonline\s+(\d+)"),
    "sim": re.compile(r"\bavg sim\s+([\d.]+)\s*ms"),
    "grid": re.compile(r"\bgrid\s+([\d.]+)\s*ms"),
    "fanout": re.compile(r"\bfanout\s+([\d.]+)\s*ms"),
    "worst": re.compile(r"\bworst\s+([\d.]+)\s*ms"),
    "late": re.compile(r"\blate\s+(\d+)"),
    "out_mbs": re.compile(r"\bout\s+([\d.]+)\s*MB/s"), "bytes_pps": re.compile(r"\((\d+)\s*B/player/s\)"),
    "conns_in": re.compile(r"\bconns\s+\+(\d+)"), "conns_out": re.compile(r"\bconns\s+\+\d+\s+-(\d+)"),
    "slow_kicks": re.compile(r"\bslow-kicks\s+(\d+)"), "tx_drops": re.compile(r"\budp-tx-drops\s+(\d+)"),
}
INT_KEYS = {"online", "late", "bytes_pps", "conns_in", "conns_out", "slow_kicks", "tx_drops"}; U64_MAX = 2 ** 64 - 1

def num(v):
    if v is None or isinstance(v, bool): return None
    try: x = float(v)
    except (TypeError, ValueError, OverflowError): return None
    return x if math.isfinite(x) else None

def as_text(v): return v if isinstance(v, str) else ("" if v is None or isinstance(v, (dict, list, tuple, set)) else str(v))
def rnd(v):
    if isinstance(v, float): return round(v, 6) if math.isfinite(v) else None
    if isinstance(v, dict): return {k: rnd(x) for k, x in sorted(v.items())}
    return [rnd(x) for x in v] if isinstance(v, list) else v

def med(xs):
    xs = [x for x in xs if x is not None]
    try: m = statistics.median(xs) if xs else None
    except OverflowError: return None
    return m if m is None or not isinstance(m, float) or math.isfinite(m) else None
def ratio(a, b):
    a, b = num(a), num(b); r = a / b if a is not None and b not in (None, 0) else None; return round(r, 6) if r is not None and math.isfinite(r) else None
def stat(xs):
    xs = [x for x in xs if x is not None]
    return None if not xs else {"n": len(xs), "median": med(xs), "min": min(xs), "max": max(xs)}

def parse_server_line(line):
    """None = not a report line; dict with malformed=True = bad report line."""
    m = REPORT_START.match(line)
    if not m:
        return None
    try: w = {"tick": int(m.group(1)), "missing": []}
    except ValueError: return {"tick": None, "missing": [], "malformed": True}
    for k, rx in SEG.items():
        g = rx.search(line); tok = g.group(1) if g else None
        try: tok = (int(tok) if k in INT_KEYS else num(tok)) if tok is not None else None
        except ValueError: tok = None
        if isinstance(tok, int) and tok > U64_MAX: tok = None  # counters are u64; reject corrupt magnitudes
        w[k] = tok
        if tok is None: w["missing"].append(k)
    if all(w[k] is None for k in ("fanout", "sim", "grid")):
        w["malformed"] = True
    return w

def expand(paths, pattern):
    out = []
    for p in paths or []:
        if Path(p).is_dir():
            hits = sorted(str(x) for x in Path(p).glob(pattern))
        elif any(c in p for c in "*?["):
            hits = sorted(glob.glob(p))
        else:
            out.append(p); continue
        out.extend(hits or [p])  # zero-match dir/glob stays an input error, not silence
    return list({(str(Path(p).resolve()) if Path(p).exists() else p): p for p in out}.values())

def parse_server_logs(paths):
    windows, files = [], {}
    for p in expand(paths, "*.log"):
        c = {"lines": 0, "windows": 0, "ignored": 0, "malformed": 0}
        try:
            text = Path(p).read_text(errors="replace")
        except OSError as e:
            files[p] = {"error": str(e)}
            continue
        for line in text.splitlines():
            c["lines"] += 1
            w = parse_server_line(line)
            if w is None:
                c["ignored"] += 1
            elif w.get("malformed"):
                c["malformed"] += 1
            else:
                w["source"] = p
                windows.append(w)
                c["windows"] += 1
        files[p] = c
    return windows, files

def summarise_server(windows):
    pop = [w for w in windows if w.get("online") and w["online"] > 0]

    def vals(k):
        return [w[k] for w in pop if w.get(k) is not None]

    fan, by, worst = vals("fanout"), vals("bytes_pps"), vals("worst")
    late = [int(w["late"]) for w in pop if w.get("late") is not None]
    s = {"windows": len(windows), "population_windows": len(pop),
         "online_zero_windows": sum(1 for w in windows if w.get("online") == 0),
         "missing_online_windows": sum(1 for w in windows if w.get("online") is None),
         "missing_fields": {k: sum(1 for w in windows if w.get(k) is None) for k in SEG},
         "steady_fanout_ms": med(fan), "peak_fanout_ms": max(fan) if fan else None,
         "steady_bytes_per_player_s": med(by), "peak_bytes_per_player_s": max(by) if by else None,
         "sim_ms": stat(vals("sim")), "grid_ms": stat(vals("grid")),
         "worst_ms": max(worst) if worst else None, "out_mbs": stat(vals("out_mbs")),
         "late": {"total": sum(late) if late else None, "max": max(late) if late else None,
                  "median": med(late), "per_window": late}}
    s["ratios"] = {"fanout": ratio(s["peak_fanout_ms"], s["steady_fanout_ms"]),
                   "bytes": ratio(s["peak_bytes_per_player_s"], s["steady_bytes_per_player_s"])}
    return s
# ------------------------------------------------------------------ bench JSON
FULL, PACK, SIM, GRID = "fanout_full_ms", "fanout_pack_ms", "sim_ms", "grid_ms"
PAY_AVG = ("avg_bytes_per_player_s", "avg_payload_bytes_per_player_s")
PAY_PEAK = ("peak_bytes_per_player_s", "peak_payload_bytes_per_player_s")
WIRE = "avg_wire_bytes_per_player_s"
WORST = ("total_tick_ms_max", "fanout_full_ms_max", "fanout_pack_ms_max", "worst_fanout_ms")
PHASES = (("scan", "scan_worker_ms"), ("pack", "pack_worker_ms"), ("send", "send_worker_ms"), ("flush", "flush_worker_ms"), ("sim", "sim_ms"), ("grid", "grid_ms"))

def pick(doc, names, suffixes=("",)):
    for n in ((names,) if isinstance(names, str) else names):
        for s in suffixes:
            v = num(doc.get(n + s))
            if v is not None:
                return v, n + s
    return None, None

def win_vals(doc, key):
    arr = doc.get(key)
    if not isinstance(arr, list):
        return None
    vals = [num(v) for v in arr]  # keep positions: closed-count slices the raw windows
    n = doc.get("window5s_closed_count")
    if n is not None:
        if not isinstance(n, int) or isinstance(n, bool): return None  # fail closed on bad metadata
        vals = vals[:max(n, 0)]  # authoritative: 0 means no closed windows
    else:
        partial = doc.get("window5s_partial_last")
        if partial is not None and not isinstance(partial, bool): return None
        if partial is True or (partial is None and len(vals) > 1 and doc.get("window5s_count") == len(vals)):
            vals = vals[:-1]  # exp 0031: last element is the trailing flush window
    vals = [v for v in vals if v is not None]
    return vals or None

def load_bench_runs(paths):
    runs, files = [], {}
    for p in expand(paths, "*.json"):
        try:
            raw = Path(p).read_text(errors="replace")
        except OSError as e:
            files[p] = {"error": str(e)}
            continue
        docs, bad = [], 0
        try:
            d = json.loads(raw)
            docs = d if isinstance(d, list) else [d]
        except ValueError:  # JSONDecodeError plus >4300-digit int decoder limit: fail closed
            for line in raw.splitlines():
                line = line.strip()
                if line.startswith("{"):
                    try:
                        d = json.loads(line)
                        if isinstance(d, dict):
                            docs.append(d)
                    except ValueError:
                        bad += 1
        runs.extend({"source": p, "doc": d} for d in docs if isinstance(d, dict))
        n = sum(1 for d in docs if isinstance(d, dict))
        files[p] = {"runs": n, "bad_lines": bad, **({"error": "invalid JSON or no runs"} if bad or not n else {})}
    return runs, files

def S(state, reason=""): return {"state": state, "reason": reason}

def bench_record(run):
    d, src = run["doc"], run["source"]
    seeds, periods = d.get("seeds"), d.get("periods")
    host = d.get("host") if isinstance(d.get("host"), dict) else {}
    rec = {"source": src, "schema": d.get("schema"), "mode": as_text(d.get("mode")),
           "profile": as_text(d.get("profile")), "gate_scope": as_text(d.get("gate_scope")),
           "calibration": as_text(d.get("calibration")), "valid": d.get("valid"),
           "invalid_reason": as_text(d.get("invalid_reason")), "players": num(d.get("players")),
           "workload_version": d.get("workload_version"), "warnings": [],
           "host": {k: as_text(host.get(k)) for k in ("cpu", "cores", "governor")}, "workers": num(d.get("workers")),
           "core_budget": d.get("core_budget"),
           "seeds": seeds if isinstance(seeds, list) else ([d["seed"]] if d.get("seed") is not None else []),
           "periods": periods if isinstance(periods, list) else ([periods] if periods is not None else [])}
    if rec["valid"] is not None and not isinstance(rec["valid"], bool):
        rec.update(valid=None, warnings=rec["warnings"] + ["valid is not a boolean; ignored"])
    if rec["schema"] != 3:
        rec["warnings"].append(f"schema {rec['schema']} is not v3; fields may be misread")
    wf, wb, wl = (win_vals(d, k) for k in ("window5s_mean_fanout_ms", "window5s_mean_bytes_per_player_s",
                                         "window5s_late_ticks"))
    full, pack = pick(d, FULL, ("_p50", ""))[0], pick(d, PACK, ("_p50", ""))[0]
    is_pack = "pack" in as_text(d.get("mode")).lower() or d.get("gate_scope") == "pack-local"
    if is_pack:
        full = None  # B2 pack still prints fanout_full_ms_* (== pack); not a send measurement
    # steady/peak are 5 s-window averages only; per-tick p50/p99/max mix definitions.
    steady = med(wf) if wf else None
    peak = max(wf) if wf else None
    pay, ppk, wire = pick(d, PAY_AVG)[0], pick(d, PAY_PEAK)[0], pick(d, WIRE)[0]
    pay = med(wb) if wb else (None if isinstance(d.get("window5s_mean_bytes_per_player_s"), list) else pay)
    ppk = max(wb) if wb else (None if isinstance(d.get("window5s_mean_bytes_per_player_s"), list) else ppk)
    worst, worst_src = pick(d, WORST)
    sim, grid = pick(d, SIM, ("_p50", ""))[0], pick(d, GRID, ("_p50", ""))[0]
    ph = {k: pick(d, (n,), ("_p50",))[0] for k, n in PHASES}
    tot = sum(v for v in ph.values() if v and v > 0)  # shares are meaningless with mixed-sign phases
    shares = {k: round(v / tot, 6) for k, v in ph.items() if v and v > 0 and tot}
    lt = num(d.get("late_ticks_total"))
    lm = max(wl) if wl else (None if isinstance(d.get("window5s_late_ticks"), list) else num(d.get("window5s_late_ticks_max")))
    sup = {}
    pack_only = is_pack or (full is None and pack is not None)
    if pack_only and (steady is not None or pack is not None):
        sup["fanout"] = S("unmatched", "pack-only: local fanout_pack_ms excludes send_tick/Tx/"
                          "flush_workers; official `fanout` includes send/flush")
        rec["warnings"].append(sup["fanout"]["reason"])
    elif full is not None and steady is not None and peak is not None:
        sup["fanout"] = S("comparable")
    elif full is not None or steady is not None:
        sup["fanout"] = S("non-comparable", "no window5s fanout array or no fanout_full_ms; per-tick values are not 5 s window averages")
        rec["warnings"].append(sup["fanout"]["reason"])
    else:
        sup["fanout"] = S("missing", "no fanout metric found")
    sup["payload_bytes"] = S("comparable") if pay is not None else S("missing", "no payload bytes/player/s field")
    sup["wire_bytes"] = (S("official-missing", "official 5 s log reports payload `B/player/s`, not wire bytes; wire needs iptables/derived evidence (plan 02 SS4.1)") if wire is not None else S("missing", "no wire bytes field"))
    paced = "paced" in str(d.get("mode", "")).lower() or d.get("paced") is True
    sup["late"] = (S("paced-relative", "real paced late vs official real late; host/topology differ") if paced else
                   S("modeled-vs-real", "offline modeled late vs official real late; relative proxy only (plan 02 SS5)")) \
        if lt is not None else S("missing", "no late ticks field")
    sup["sim_grid"] = S("relative", "same phase names, different tick population/production path; offset is diagnostic") if sim is not None or grid is not None else S("missing", "no sim/grid metrics")
    sup["phases"] = (S("relative", "local phase shares of measured phases; official 5 s log has no phase breakdown") if shares else S("missing", "no phase worker metrics"))
    sup["worst"] = (S("missing", "no worst/total tick metric") if worst is None else
                    S("unmatched", "pack-only: total tick excludes production send/Tx/flush") if worst_src == "total_tick_ms_max" and pack_only else
                    S("comparable", "whole-tick max") if worst_src == "total_tick_ms_max" else
                    S("relative", "local worst is fanout-phase max; official worst is whole-tick (sim+grid+fanout)"))
    if rec["valid"] is False:
        rec["warnings"].append("invalid run: " + (rec["invalid_reason"] or "valid=false"))
    if not rec["seeds"]:
        rec["warnings"].append("no seed/seeds field; seed manifest unavailable")
    if not rec["mode"]:
        rec["warnings"].append("no mode field; pack-vs-full support inferred from present metrics")
    rec.update({
        "steady": {"fanout_ms": steady, "payload_bytes_per_player_s": pay, "wire_bytes_per_player_s": wire, "sim_ms": sim, "grid_ms": grid},
        "peak": {"fanout_ms": peak, "fanout_source": "window5s_mean_fanout_ms" if wf else None, "payload_bytes_per_player_s": ppk},
        "worst_fanout_ms": worst,
        "late": {"total": lt, "per_window_max": lm, "per_window": wl, "window_total": sum(wl) if wl else None},
        "ratios": {"fanout": ratio(peak, steady), "bytes": ratio(ppk, pay)},
        "phase_shares": shares, "support": sup})
    return rec

SUPPORT_ORDER = ("unmatched", "official-missing", "modeled-vs-real", "paced-relative", "relative", "non-comparable", "missing", "comparable")

def summarise_bench(records):
    used = [r for r in records if r.get("valid") is not False]  # invalid runs never feed aggregates

    def am(*path): return stat([_get(r, path) for r in used])

    sup = {}
    for k in sorted({k for r in used for k in r["support"]}):
        states = [r["support"][k]["state"] for r in used if k in r["support"]]
        reasons = sorted({r["support"][k].get("reason", "") for r in used if k in r["support"] and r["support"][k].get("reason")})
        sup[k] = {"state": next((s for s in SUPPORT_ORDER if s in states), "missing"), "reason": "; ".join(reasons)}
    if not used:
        sup.update({k: S("non-comparable", "no valid bench runs (all valid=false)") for k in ("fanout", "payload_bytes", "wire_bytes", "late", "sim_grid", "phases", "worst") if k not in sup})
    return {"runs": len(records), "runs_used": len(used),
            "invalid_runs": [r["source"] for r in records if r.get("valid") is False],
            "modes": sorted({r["mode"] for r in used if r["mode"]}), "gate_scopes": sorted({r["gate_scope"] for r in used if r["gate_scope"]}),
            "workload_versions": sorted({str(r["workload_version"]) for r in used if r["workload_version"] is not None}),
            "governors": sorted({r["host"].get("governor") for r in used if r["host"].get("governor")}),
            "workers": sorted({r["workers"] for r in used if r["workers"] is not None}),
            "seeds": sorted({str(s) for r in used for s in r["seeds"]}), "periods": sorted({str(p) for r in used for p in r["periods"]}),
            "players": am("players"),
            "steady": {k: am("steady", k) for k in ("fanout_ms", "payload_bytes_per_player_s", "wire_bytes_per_player_s", "sim_ms", "grid_ms")},
            "peak": {k: am("peak", k) for k in ("fanout_ms", "payload_bytes_per_player_s")},
            "worst_fanout_ms": am("worst_fanout_ms"), "late": {k: am("late", k) for k in ("total", "per_window_max")},
            "ratios": {k: am("ratios", k) for k in ("fanout", "bytes")},
            "phase_shares": {k: am("phase_shares", k) for k in sorted({k for r in used for k in r["phase_shares"]})},
            "support": sup, "warnings": sorted({w for r in records for w in r["warnings"]})}
# ---------------------------------------------------------------- comparison
COMPARE_ROWS = (
    ("fanout_steady_ms", ("steady", "fanout_ms"), ("steady_fanout_ms",), "fanout"),
    ("fanout_peak_ms", ("peak", "fanout_ms"), ("peak_fanout_ms",), "fanout"),
    ("fanout_ratio", ("ratios", "fanout"), ("ratios", "fanout"), "fanout"),
    ("payload_steady_bytes_per_player_s", ("steady", "payload_bytes_per_player_s"), ("steady_bytes_per_player_s",), "payload_bytes"),
    ("payload_peak_bytes_per_player_s", ("peak", "payload_bytes_per_player_s"), ("peak_bytes_per_player_s",), "payload_bytes"),
    ("bytes_ratio", ("ratios", "bytes"), ("ratios", "bytes"), "payload_bytes"),
    ("sim_ms", ("steady", "sim_ms"), ("sim_ms",), "sim_grid"),
    ("grid_ms", ("steady", "grid_ms"), ("grid_ms",), "sim_grid"),
    ("worst_fanout_ms", ("worst_fanout_ms",), ("worst_ms",), "worst"),
    ("late_total", ("late", "total"), ("late", "total"), "late"),
    ("late_per_window_max", ("late", "per_window_max"), ("late", "max"), "late"),
    ("wire_bytes_per_player_s", ("steady", "wire_bytes_per_player_s"), None, "wire_bytes"),
)

def _get(d, path):
    for k in path: d = (d or {}).get(k)
    return d

def build_comparison(ss, bs):
    comp = {}
    for name, bpath, spath, supk in COMPARE_ROWS:
        bv = _get(bs, bpath)
        bv = bv["median"] if isinstance(bv, dict) else bv
        sv = _get(ss, spath) if spath else None
        sv = sv["median"] if isinstance(sv, dict) else sv
        sup = bs["support"].get(supk, {})
        r = {"local": rnd(bv), "official": rnd(sv), "support": sup.get("state"), "reason": sup.get("reason", "")}
        off = float(bv) - float(sv) if num(bv) is not None and num(sv) not in (None, 0) else None
        if off is not None and math.isfinite(off):
            r["offset"] = round(off, 6); pct = 100.0 * off / float(sv); r["offset_pct"] = round(pct, 4) if math.isfinite(pct) else None
        comp[name] = r
    return comp

# ------------------------------------------------------------------ tolerance
TOLERANCES = {"fanout_ratio": {"metric": "fanout_ratio", "target": 1.30, "low": 1.15, "high": 1.50},
              "bytes_ratio": {"metric": "bytes_ratio", "target": 1.80, "low": 1.50, "high": 2.10}}
WARN_MARGIN = 0.10

def tolerance_checks(comp, allow_unmatched, input_errors=False):
    checks = []
    for name, t in TOLERANCES.items():
        row = comp.get(t["metric"]) or {}
        v, sup = row.get("local"), row.get("support")
        if sup == "non-comparable":
            state, note = "warn", "non-comparable: " + row.get("reason", "")
        elif v is None:
            state, note = "warn", "missing local ratio"
        elif row.get("official") is None:
            state, note = "warn", "missing official value"
        elif sup == "unmatched" and not allow_unmatched:
            state, note = "warn", "unsupported comparison: " + row.get("reason", "")
        elif sup == "unmatched":
            state, note = "skip", "unmatched allowed (--allow-unmatched)"
        elif sup not in (None, "comparable", "relative"):
            state, note = "warn", "unsupported: " + row.get("reason", "")
        elif t["low"] <= v <= t["high"]:
            state, note = "pass", ""
        elif t["low"] * (1 - WARN_MARGIN) <= v <= t["high"] * (1 + WARN_MARGIN):
            state, note = "warn", "outside range but within 10% outer band"
        else:
            state, note = "fail", "outside range + 10% warn band"
        checks.append({"name": name, "value": v, "target": t["target"], "range": [t["low"], t["high"]], "state": state, "note": note})
    states = [c["state"] for c in checks]
    verdict, code = (("FAIL", 1) if "fail" in states else ("WARN", 2) if "warn" in states or "skip" in states
                     else ("PASS", 0) if "pass" in states else ("SKIP", 2))
    if all(c["value"] is None for c in checks) or all((comp.get(t["metric"]) or {}).get("official") is None for t in TOLERANCES.values()):
        verdict, code = "INCONCLUSIVE", 2
    elif input_errors and code == 0:
        verdict, code = "WARN", 2
    return {"checks": checks, "verdict": verdict, "exit_code": code}

# --------------------------------------------------------------------- render
def render_table(rep):
    s, b, c, out = rep.get("server"), rep.get("bench"), rep.get("comparison"), []

    def fmt(v): return "-" if v is None else (f"{v:.2f}" if isinstance(v, (int, float)) else str(v))

    if s:
        out += [f"== official server log == windows={s['windows']} population={s['population_windows']} "
                f"online0={s['online_zero_windows']} ignored={rep['server_files_ignored']} malformed={rep['server_files_malformed']}",
                f"fanout ms steady={s['steady_fanout_ms']} peak={s['peak_fanout_ms']} worst={s['worst_ms']} | "
                f"payload B/p/s steady={s['steady_bytes_per_player_s']} peak={s['peak_bytes_per_player_s']} | late total={s['late']['total']} max/window={s['late']['max']}"]
    if b:
        out.append(f"== bench v3 == runs={b['runs']} used={b['runs_used']} modes={b['modes']} gate_scope={b['gate_scopes']} "
                   f"seeds={b['seeds']} periods={b['periods']} governors={b['governors']} workers={b['workers']}")
        out.append(f"steady={b['steady']} peak={b['peak']} ratios={b['ratios']} late={b['late']}")
        if b["phase_shares"]:
            out.append(f"phase shares={b['phase_shares']}")
        out += [f"WARN: {w}" for w in b["warnings"]]
    if c:
        out += ["== comparison (local vs official) ==", f"{'metric':36} {'local':>12} {'official':>12} {'offset':>10} {'offset%':>9}  support"]
        out += [f"{k:36} {fmt(r.get('local')):>12} {fmt(r.get('official')):>12} "
                f"{fmt(r.get('offset')):>10} {fmt(r.get('offset_pct')):>9}  {r.get('support')}"
                for k, r in sorted(c.items())]
    t = rep.get("tolerance")
    if t:
        out.append("== tolerance (plan 02 SS4.3) ==")
        out += [f"{ch['name']:16} value={ch['value']} target={ch['target']} range={ch['range']} "
                f"{ch['state'].upper()}" + (f" ({ch['note']})" if ch["note"] else "")
                for ch in t["checks"]]
        out.append(f"VERDICT: {t['verdict']} (exit {t['exit_code']})")
    out += [f"WARN: {w}" for w in rep.get("warnings", [])]
    return "\n".join(out)

# ----------------------------------------------------------------------- main
class Parser(argparse.ArgumentParser):
    def error(self, message):
        self.print_usage(sys.stderr)
        sys.stderr.write(f"{self.prog}: error: {message}\n")
        sys.exit(64)

def main(argv):
    p = Parser(description="Compare server 5 s log windows with bench_v2 schema v3 JSON.")
    for flag, kw in (("--server-log", {"nargs": "+"}), ("--bench-json", {"nargs": "+"}), ("--json", {"nargs": "?", "const": "-"}),
                     ("--check-tolerance", {"action": "store_true"}), ("--allow-unmatched", {"action": "store_true"}), ("--self-test", {"action": "store_true"})):
        p.add_argument(flag, **kw)
    a = p.parse_args(argv)
    if a.self_test:
        from compare_bench_log_selftest import self_test
        return self_test(main, Path(__file__).with_name("testdata"))
    if not a.server_log and not a.bench_json:
        p.error("need --server-log and/or --bench-json (or --self-test)")
    warnings, ss, bs = [], None, None
    rep = {"tool": "compare_bench_log", "schema": 1, "warnings": warnings,
           "inputs": {"server_logs": a.server_log or [], "bench_json": a.bench_json or []}}
    if a.server_log:
        windows, files = parse_server_logs(a.server_log)
        ss = summarise_server(windows)
        rep.update({"server": ss, "server_files": files,
                    "server_files_ignored": sum(f.get("ignored", 0) for f in files.values()),
                    "server_files_malformed": sum(f.get("malformed", 0) for f in files.values())})
        if not windows:
            warnings.append("no server 5 s report windows parsed")
    if a.bench_json:
        runs, files = load_bench_runs(a.bench_json)
        recs = [bench_record(r) for r in runs]
        bs = summarise_bench(recs) if recs else None
        rep.update({"bench": bs, "bench_files": files})
        if not recs:
            warnings.append("no bench JSON runs parsed")
    input_errors = [f"cannot use {p}: {c['error']}" for files in (rep.get("server_files", {}), rep.get("bench_files", {}))
                    for p, c in files.items() if c.get("error")]
    warnings.extend(input_errors)
    if ss and bs:
        rep["comparison"] = build_comparison(ss, bs)
        if a.allow_unmatched:
            for r in rep["comparison"].values():
                if r["support"] == "unmatched":
                    r["allowed"] = True
    if a.check_tolerance:
        rep["tolerance"] = tolerance_checks(rep.get("comparison", {}), a.allow_unmatched, bool(input_errors))
    text = json.dumps(rnd(rep), indent=2, sort_keys=True) if a.json is not None else None
    if a.json not in (None, "-"):
        try:
            Path(a.json).parent.mkdir(parents=True, exist_ok=True)
            Path(a.json).write_text(text + "\n")
        except OSError as e:
            sys.stderr.write(f"WARN: cannot write {a.json}: {e}\n")
            return 2
    print(render_table(rep))
    if a.json == "-": print(text)
    if a.check_tolerance:
        return rep["tolerance"]["exit_code"]
    no_data = (a.server_log and not ss.get("windows")) or (a.bench_json and not bs)
    return 2 if input_errors or no_data else 0

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
