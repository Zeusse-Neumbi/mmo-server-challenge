#!/usr/bin/env bash
# Harness A: deterministic synthetic CPU benchmark over bench_fanout.
#   cpu_bench.sh --exp 0018 --label v2 --players 20000 --workers 4 \
#     --terrain research/experiments/0007-venue-terrain/venue_terrain.txt \
#     --scenario mixed --mode pack [--ticks 200] [--reps 3] [--perf] [--count-allocs]
#   cpu_bench.sh --exp 0018 --label v2 --matrix [--perf] [--scenario mixed] [--reps 3]
# Matrix: openwest@13k, venue@20k, venue@22k. Appends one row per rep to
# research/cpu_results.csv and prints CV% across reps for total_tick_ms_p50.
# env: NATIVE=0 disables -C target-cpu=native; RUSTFLAGS_EXTRA="..." appended;
#      SKIP_BUILD=1 reuses the existing bench_fanout binary.
set -uo pipefail
cd "$(dirname "$0")/../.."
EXP=""; LABEL="${LABEL:-cpu}"; PLAYERS=20000; WORKERS=4
TERRAIN="research/experiments/0007-venue-terrain/venue_terrain.txt"
SCENARIO="mixed"; MODE="pack"; TICKS=200; WARMUP=40; SEED=42; REPS=3; TX_MODE="inline"
COUNT_ALLOCS=0; PERF=0; MATRIX=0
while [ $# -gt 0 ]; do case "$1" in
  --exp) EXP=$2; shift 2;; --label) LABEL=$2; shift 2;;
  --players) PLAYERS=$2; shift 2;; --workers) WORKERS=$2; shift 2;;
  --terrain) TERRAIN=$2; shift 2;; --scenario) SCENARIO=$2; shift 2;;
  --mode) MODE=$2; shift 2;; --ticks) TICKS=$2; shift 2;;
  --tx-mode) TX_MODE=$2; shift 2;;
  --warmup) WARMUP=$2; shift 2;; --seed) SEED=$2; shift 2;;
  --reps) REPS=$2; shift 2;;
  --count-allocs) COUNT_ALLOCS=1; shift;;
  --perf) PERF=1; shift;;
  --matrix) MATRIX=1; shift;;
  *) echo "unknown arg $1" >&2; exit 64;;
esac; done
[ -n "$EXP" ] || { echo "--exp required" >&2; exit 64; }
BIN="./target/release/examples/bench_fanout"
BUILD_RUSTFLAGS="${RUSTFLAGS:-}"
if [ "${NATIVE:-1}" != 0 ]; then BUILD_RUSTFLAGS="${BUILD_RUSTFLAGS:+$BUILD_RUSTFLAGS }-C target-cpu=native"; fi
BUILD_RUSTFLAGS="${BUILD_RUSTFLAGS:+$BUILD_RUSTFLAGS }${RUSTFLAGS_EXTRA:-}"
FEAT=(); [ "$COUNT_ALLOCS" = 1 ] && FEAT=(--features count-allocs)
if [ "${SKIP_BUILD:-}" != 1 ]; then
  RUSTFLAGS="$BUILD_RUSTFLAGS" cargo build --release -q -p tide-server --example bench_fanout "${FEAT[@]}" || exit 1
fi
[ -x "$BIN" ] || { echo "bench_fanout binary missing at $BIN (build it first)" >&2; exit 1; }
GIT_SHA=$(git rev-parse HEAD 2>/dev/null || echo "")
GOVERNOR=$(cat /sys/devices/system/cpu/cpu0/cpufreq/scaling_governor 2>/dev/null || echo "")
TIMESTAMP=$(date -u +%FT%TZ)
OUTDIR="research/runs-cpu/$EXP"; mkdir -p "$OUTDIR"
CSV="research/cpu_results.csv"
JSON_KEYS="players workers terrain seed ticks warmup scenario mode zeroset sim_ms_p50 sim_ms_p95 sim_ms_p99 grid_ms_p50 grid_ms_p95 grid_ms_p99 fanout_pack_ms_p50 fanout_pack_ms_p95 fanout_pack_ms_p99 total_tick_ms_p50 total_tick_ms_p95 total_tick_ms_p99 total_tick_ms_max avg_bytes_per_player_s peak_bytes_per_player_s avg_dgrams_per_player_s peak_dgrams_per_player_s avg_wire_gbps peak_wire_gbps avg_wire_kpps avg_neighbors max_neighbors enters_per_tick leaves_per_tick rss_mib allocs_per_tick alloc_bytes_per_tick rusage_user_ms rusage_sys_ms rusage_minor_faults rusage_vol_ctx_sw rusage_invol_ctx_sw schema scan_worker_ms_p50 scan_worker_ms_p95 scan_worker_ms_p99 scan_worker_ms_max pack_worker_ms_p50 pack_worker_ms_p95 pack_worker_ms_p99 pack_worker_ms_max send_worker_ms_p50 send_worker_ms_p95 send_worker_ms_p99 send_worker_ms_max phase_sample_every late_ticks_total window5s_count window5s_late_ticks_max window5s_peak_fanout_ms_max window5s_peak_fanout_ms_median window5s_mean_fanout_ms_median window5s_peak_bytes_per_player_s_max window5s_mean_bytes_per_player_s_median"
HEADER="timestamp,exp,label,git_sha,governor,rep,count_allocs,$(echo $JSON_KEYS | tr ' ' ','),perf_ipc,perf_llc_miss_rate,cv_total_tick_ms_p50_pct"
[ -f "$CSV" ] && [ -s "$CSV" ] || echo "$HEADER" > "$CSV"

PERF_OK=0; PERF_NOTE="not requested"
if [ "$PERF" = 1 ]; then
  PARANOID=$(cat /proc/sys/kernel/perf_event_paranoid 2>/dev/null || echo 99)
  if command -v perf >/dev/null 2>&1 && [ "$PARANOID" -le 1 ]; then
    PERF_OK=1; PERF_NOTE="perf stat (paranoid=$PARANOID)"
  else
    PERF_NOTE="perf skipped: paranoid=$PARANOID (>1) or perf missing; using wall-clock+rusage only"
  fi
  echo "perf: $PERF_NOTE"
fi
PERF_EVENTS="cycles,instructions,cache-references,cache-misses,LLC-loads,LLC-load-misses,branches,branch-misses,context-switches,cpu-migrations"

extract_json() { # file -> last line that parses as JSON with players key (to stdout)
  python3 - "$1" <<'PY'
import json, sys
found = None
for line in open(sys.argv[1], errors="replace"):
    line = line.strip()
    if line.startswith("{"):
        try:
            d = json.loads(line)
            if "players" in d: found = d
        except Exception: pass
sys.exit(0 if found is None else print(json.dumps(found)) or 0)
PY
}

run_cell() { # players terrain celllabel
  local C_PLAYERS=$1 C_TERRAIN=$2 C_LABEL=$3
  local REP_JSONS=() CV=""
  local rep=1
  while [ $rep -le "$REPS" ]; do
    local STAMP FBASE LOGF PERFF IPC="" LLC="" RC=5 TRIES=0
    STAMP=$(date +%Y%m%d-%H%M%S); sleep 1
    FBASE="$OUTDIR/$STAMP-$C_LABEL-rep$rep"; LOGF="$FBASE.log"; PERFF="$FBASE.perf.txt"
    local ARGS=(--players "$C_PLAYERS" --workers "$WORKERS" --terrain "$C_TERRAIN" \
      --seed "$SEED" --ticks "$TICKS" --warmup "$WARMUP" --scenario "$SCENARIO" --mode "$MODE" --tx-mode "$TX_MODE")
    # Frozen contract: --json flag; fall back to --json PATH if the flag form fails.
    while [ $TRIES -lt 2 ] && [ -z "$(extract_json "$LOGF" 2>/dev/null)" ]; do
      TRIES=$((TRIES+1)); : > "$LOGF"
      local JSONARG=(--json); [ $TRIES -eq 2 ] && JSONARG=(--json "$FBASE.json")
      if [ "$PERF_OK" = 1 ]; then
        perf stat -e "$PERF_EVENTS" -o "$PERFF" -- taskset -c 0-3 "$BIN" "${ARGS[@]}" "${JSONARG[@]}" > "$LOGF" 2>"$FBASE.perf.err"; RC=$?
      else
        taskset -c 0-3 "$BIN" "${ARGS[@]}" "${JSONARG[@]}" > "$LOGF" 2>&1; RC=$?
      fi
      [ -f "$FBASE.json" ] && cat "$FBASE.json" >> "$LOGF"
      [ $RC = 0 ] && break
    done
    local JSONLINE; JSONLINE=$(extract_json "$LOGF")
    if [ -z "$JSONLINE" ]; then echo "cpu_bench: no JSON from bench_fanout (rc=$RC); see $LOGF" >&2; tail -5 "$LOGF" >&2; return 1; fi
    echo "$JSONLINE" > "$FBASE.json"; REP_JSONS+=("$FBASE.json")
    if [ "$PERF_OK" = 1 ] && [ -f "$PERFF" ]; then
      read -r IPC LLC < <(python3 - "$PERFF" <<'PY'
import re, sys
vals = {}
for line in open(sys.argv[1], errors="replace"):
    m = re.match(r"\s*([\d,]+)\s+([\w\-]+)", line)
    if m:
        try: vals[m.group(2)] = int(m.group(1).replace(",", ""))
        except ValueError: pass
ipc = vals["instructions"] / vals["cycles"] if vals.get("cycles") else ""
llc = 100.0 * vals["LLC-load-misses"] / vals["LLC-loads"] if vals.get("LLC-loads") else ""
print(f"{ipc:.4f}" if ipc != "" else "", f"{llc:.2f}" if llc != "" else "")
PY
)
    fi
    python3 - "$FBASE.json" "$CSV" "$TIMESTAMP" "$EXP" "$LABEL" "$GIT_SHA" "$GOVERNOR" "$rep" "$COUNT_ALLOCS" "$IPC" "$LLC" <<'PY'
import csv, json, sys
d = json.load(open(sys.argv[1]))
csv_path, ts, exp, label, sha, gov, rep, ca, ipc, llc = sys.argv[2:12]
keys = ("players workers terrain seed ticks warmup scenario mode zeroset sim_ms_p50 sim_ms_p95 sim_ms_p99 "
        "grid_ms_p50 grid_ms_p95 grid_ms_p99 fanout_pack_ms_p50 fanout_pack_ms_p95 fanout_pack_ms_p99 "
        "total_tick_ms_p50 total_tick_ms_p95 total_tick_ms_p99 total_tick_ms_max avg_bytes_per_player_s "
        "peak_bytes_per_player_s avg_dgrams_per_player_s peak_dgrams_per_player_s avg_wire_gbps "
        "peak_wire_gbps avg_wire_kpps avg_neighbors max_neighbors enters_per_tick leaves_per_tick rss_mib "
        "allocs_per_tick alloc_bytes_per_tick rusage_user_ms rusage_sys_ms rusage_minor_faults "
        "rusage_vol_ctx_sw rusage_invol_ctx_sw schema scan_worker_ms_p50 scan_worker_ms_p95 "
        "scan_worker_ms_p99 scan_worker_ms_max pack_worker_ms_p50 pack_worker_ms_p95 pack_worker_ms_p99 "
        "pack_worker_ms_max send_worker_ms_p50 send_worker_ms_p95 send_worker_ms_p99 send_worker_ms_max "
        "phase_sample_every late_ticks_total window5s_count window5s_late_ticks_max "
        "window5s_peak_fanout_ms_max window5s_peak_fanout_ms_median window5s_mean_fanout_ms_median "
        "window5s_peak_bytes_per_player_s_max window5s_mean_bytes_per_player_s_median").split()
# window5s_* arrays stay in the raw JSON only; CSV carries their scalars.
row = {"timestamp": ts, "exp": exp, "label": label, "git_sha": sha[:12], "governor": gov,
       "rep": rep, "count_allocs": ca, "perf_ipc": ipc, "perf_llc_miss_rate": llc,
       "cv_total_tick_ms_p50_pct": ""}
row.update({k: ("" if d.get(k) is None else d.get(k)) for k in keys})
with open(csv_path, newline="") as fh:
    fields = next(csv.reader(fh), [])
desired = ("timestamp exp label git_sha governor rep count_allocs " + " ".join(keys)
           + " perf_ipc perf_llc_miss_rate cv_total_tick_ms_p50_pct").split()
if fields and fields != desired:
    # Safe existing-header migration (schema v2): insert new columns at
    # their desired positions, backfill old rows with "", keep any
    # unknown legacy columns appended at the end.
    merged = desired + [f for f in fields if f not in desired]
    with open(csv_path, newline="") as fh:
        old_rows = list(csv.DictReader(fh))
    with open(csv_path, "w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=merged)
        w.writeheader()
        for r in old_rows:
            w.writerow({f: r.get(f, "") for f in merged})
    fields = merged
elif not fields:
    fields = desired
row = {f: row.get(f, "") for f in fields}
with open(csv_path, "a", newline="") as fh:
    csv.DictWriter(fh, fieldnames=fields).writerow(row)
PY
    [ $? -eq 0 ] || { echo "cpu_bench: CSV append failed for $C_LABEL rep$rep" >&2; return 1; }
    echo "cpu_bench $C_LABEL rep$rep/$REPS: total_tick_ms_p50=$(echo "$JSONLINE" | python3 -c 'import json,sys;print(json.load(sys.stdin).get("total_tick_ms_p50"))') ipc=${IPC:-n/a} llc_miss%=${LLC:-n/a}"
    rep=$((rep+1))
  done
  if [ ${#REP_JSONS[@]} -gt 1 ]; then
    CV=$(python3 - "${REP_JSONS[@]}" <<'PY'
import json, statistics, sys
xs = [json.load(open(p))["total_tick_ms_p50"] for p in sys.argv[1:]]
m = statistics.mean(xs)
print(f"{100.0 * statistics.stdev(xs) / m:.2f}" if m else "")
PY
)
    echo "cpu_bench $C_LABEL: CV% on total_tick_ms_p50 across ${#REP_JSONS[@]} reps = ${CV}% (target <3%)"
    # Backfill CV into this cell's just-appended rows so the CSV is self-describing.
    python3 - "$CSV" "$TIMESTAMP" "$EXP" "$LABEL" "$CV" "$C_PLAYERS" <<'PY'
import csv, sys
path, ts, exp, label, cv, players = sys.argv[1:7]
rows = list(csv.DictReader(open(path, newline="")))
for r in rows:
    if r.get("timestamp") == ts and r.get("exp") == exp and r.get("label") == label and r.get("players") == players:
        r["cv_total_tick_ms_p50_pct"] = cv
with open(path, "w", newline="") as fh:
    w = csv.DictWriter(fh, fieldnames=list(rows[0].keys())); w.writeheader(); w.writerows(rows)
PY
    [ $? -eq 0 ] || { echo "cpu_bench: CV backfill failed for $C_LABEL" >&2; return 1; }
  fi
}

MATRIX_RC=0
if [ "$MATRIX" = 1 ]; then
  run_cell 13000 "research/experiments/0007-venue-terrain/openwest_terrain.txt" "openwest-13k-$SCENARIO" || MATRIX_RC=1
  run_cell 20000 "research/experiments/0007-venue-terrain/venue_terrain.txt" "venue-20k-$SCENARIO" || MATRIX_RC=1
  run_cell 22000 "research/experiments/0007-venue-terrain/venue_terrain.txt" "venue-22k-$SCENARIO" || MATRIX_RC=1
else
  run_cell "$PLAYERS" "$TERRAIN" "$LABEL-$PLAYERS-$SCENARIO" || MATRIX_RC=1
fi
exit "$MATRIX_RC"
