#!/usr/bin/env bash
# Single controlled run: build (optional) -> server on first-half cores, tide-bot on
# second-half cores -> artifacts in research/runs/<exp>/<ts>-<label>/ + one CSV row.
#
# usage: run.sh --exp 0001 --label baseline [--count 1500] [--secs 60] [--mode hold]
#               [--server-args "--workers 2"] [--terrain FILE|none]
#               [--preset check|ab-hold|chase-hold|ramp] [--reps N]
#               [--server-bin PATH | --server-cmd CMD] [--csv PATH]
# env params: TIDE_SURVEY_EVERY, TIDE_KEEP_R, TIDE_SPAWN, TIDE_SIMD, TIDE_REBASE_TICKS,
#             TIDE_SHED, TIDE_FLUSH_BATCH, EXTRA_BOT_ARGS, SKIP_BUILD=1,
#             NATIVE=1 (build with -C target-cpu=native), HOST_PREP_SOFT=1
#             (run research/bench/host_prep.sh --check --soft first if present),
#             RESULTS_CSV (default research/results_v2.csv; v1 results.csv is
#             only appended to when explicitly requested via --csv/RESULTS_CSV)
set -uo pipefail
cd "$(dirname "$0")/../.."
CMD_LINE="$*"
EXP=""; LABEL="run"; COUNT=1500; SECS=60; MODE=hold; SARGS=""; TERRAIN="data/tidepool_terrain.txt"
RSTART=500; RSTEP=500; RSECS=30; RWINDOW=20; RHALF=250; RMAX=8000
PRESET=""; REPS=1; SERVER_BIN=""; SERVER_CMD=""; RESULTS_CSV="${RESULTS_CSV:-research/results_v2.csv}"
apply_preset() {
  PRESET=$1
  case "$1" in
    check)      MODE=check; COUNT=200; SECS=120; WARMUP=instant;;
    ab-hold)    MODE=hold; COUNT=6000; SECS=75; SEED=42; BOT_SEED=${BOT_SEED:-12345}
                WARMUP=ramp; RSTART=500; RSTEP=500; export WARMUP_SECS=${WARMUP_SECS:-10}
                case " $SARGS " in *" --workers "*) ;; *) SARGS="${SARGS:+$SARGS }--workers 2";; esac;;
    chase-hold) MODE=hold; COUNT=3000; SECS=180; WARMUP=ramp;;
    ramp)       MODE=ramp; RSTART=1000; RSTEP=1000; RSECS=30; RWINDOW=20; RHALF=500; RMAX=10000;;
    *) echo "unknown preset $1 (check|ab-hold|chase-hold|ramp)" >&2; exit 64;;
  esac
}
while [ $# -gt 0 ]; do case "$1" in
  --exp) EXP=$2; shift 2;; --label) LABEL=$2; shift 2;;
  --count) COUNT=$2; shift 2;; --secs) SECS=$2; shift 2;;
  --mode) MODE=$2; shift 2;; --server-args) SARGS=$2; shift 2;;
  --terrain) TERRAIN=$2; shift 2;;
  --preset) apply_preset "$2"; shift 2;;
  --reps) REPS=$2; shift 2;;
  --server-bin) SERVER_BIN=$2; shift 2;;
  --server-cmd) SERVER_CMD=$2; shift 2;;
  --csv) RESULTS_CSV=$2; shift 2;;
  --start) RSTART=$2; shift 2;; --step) RSTEP=$2; shift 2;;
  --step-secs) RSECS=$2; shift 2;; --window) RWINDOW=$2; shift 2;;
  --half) RHALF=$2; shift 2;; --max) RMAX=$2; shift 2;;
  *) echo "unknown arg $1" >&2; exit 64;;
esac; done
[ -n "$EXP" ] || { echo "--exp required" >&2; exit 64; }
NCPU=$(nproc); HALF=$((NCPU/2))
if [ "$PRESET" = ab-hold ] && [ "$NCPU" -ge 4 ]; then
  SRV_CORES="0-1"; BOT_CORES="2-3"   # server pinned 0-1 (--workers 2), bot pinned 2-3
else
  SRV_CORES="0-$((HALF-1))"; BOT_CORES="$HALF-$((NCPU-1))"
fi
SEED=${SEED:-42}; BOT_SEED=${BOT_SEED:-12345}
BUILD_RUSTFLAGS="${RUSTFLAGS:-}"
if [ "${NATIVE:-}" = 1 ]; then BUILD_RUSTFLAGS="${BUILD_RUSTFLAGS:+$BUILD_RUSTFLAGS }-C target-cpu=native"; fi
[ -n "$SERVER_BIN" ] || SERVER_BIN="./target/release/tide-server"
if [ -n "$SERVER_CMD" ]; then SERVER_BIN="$SERVER_CMD"; fi

# Optional soft host pre-flight (never fatal); record outcome in meta.txt.
HOST_PREP_RESULT="skipped (HOST_PREP_SOFT!=1)"
if [ "${HOST_PREP_SOFT:-}" = 1 ]; then
  if [ -f research/bench/host_prep.sh ]; then
    echo "== host_prep --check --soft =="
    if bash research/bench/host_prep.sh --check --soft; then HOST_PREP_RESULT="ok"; else HOST_PREP_RESULT="soft-fail (continued)"; fi
  else
    HOST_PREP_RESULT="skipped (research/bench/host_prep.sh absent)"
    echo "host_prep.sh absent; skipping soft pre-flight" >&2
  fi
fi

governor_of() { cat "/sys/devices/system/cpu/cpu$1/cpufreq/scaling_governor" 2>/dev/null || echo ""; }
GOVERNORS=$(for c in $(seq 0 $((NCPU-1))); do governor_of "$c"; done | paste -sd, -)
GOVERNOR=$(governor_of 0)
CPU_TEMP_C=$(for z in /sys/class/thermal/thermal_zone*/temp; do [ -r "$z" ] && cat "$z"; done 2>/dev/null | sort -n | tail -1)
[ -n "$CPU_TEMP_C" ] && CPU_TEMP_C=$(awk -v t="$CPU_TEMP_C" 'BEGIN{printf "%.1f", t/1000}')
LOADAVG_1M=$(awk '{print $1}' /proc/loadavg 2>/dev/null || echo "")
TIDE_ENVS="TIDE_SURVEY_EVERY=${TIDE_SURVEY_EVERY:-} TIDE_KEEP_R=${TIDE_KEEP_R:-} TIDE_SPAWN=${TIDE_SPAWN:-} TIDE_SIMD=${TIDE_SIMD:-} TIDE_REBASE_TICKS=${TIDE_REBASE_TICKS:-} TIDE_SHED=${TIDE_SHED:-} TIDE_FLUSH_BATCH=${TIDE_FLUSH_BATCH:-} TIDE_BOBBER_GATE=${TIDE_BOBBER_GATE:-} TIDE_ZEROSET=${TIDE_ZEROSET:-} TIDE_CLASSIFY=${TIDE_CLASSIFY:-}"

run_once() {
  local REP=$1
  local RLABEL=$LABEL; [ "$REPS" -gt 1 ] && RLABEL="${LABEL}-rep${REP}"
  local TS RUN
  TS=$(date +%Y%m%d-%H%M%S); sleep 1  # keep rep run dirs distinct at 1s resolution
  RUN="research/runs/$EXP/$TS-$RLABEL"; mkdir -p "$RUN"
  local PARAMS="$TIDE_ENVS SERVER_ARGS=$SARGS TERRAIN=$TERRAIN WARMUP=${WARMUP:-ramp} RAMP=start$RSTART/step$RSTEP/secs$RSECS/win$RWINDOW/half$RHALF/max$RMAX PRESET=$PRESET"
  {
    echo "date=$(date -u +%FT%TZ)"; echo "exp=$EXP"; echo "label=$RLABEL"; echo "count=$COUNT"; echo "secs=$SECS"; echo "mode=$MODE"
    echo "preset=$PRESET"; echo "rep=$REP/$REPS"; echo "cmd_line=$CMD_LINE"
    echo "git_sha=$(git rev-parse HEAD)"; echo "git_dirty=$(git status --porcelain | wc -l)"; echo "git_branch=$(git rev-parse --abbrev-ref HEAD)"
    echo "cpu=$(lscpu | sed -n 's/Model name: *//p' | head -1)"; echo "nproc=$NCPU"; echo "kernel=$(uname -r)"
    echo "scaling_governor=$GOVERNOR"; echo "governors=$GOVERNORS"; echo "cpu_temp_c=${CPU_TEMP_C:-}"
    echo "loadavg_1m=$LOADAVG_1M"
    echo "rustflags=$BUILD_RUSTFLAGS"; echo "native=${NATIVE:-0}"
    echo "server_bin=$SERVER_BIN"; echo "server_cmd=$SERVER_CMD"; echo "srv_cores=$SRV_CORES"; echo "bot_cores=$BOT_CORES"
    echo "host_prep=$HOST_PREP_RESULT"
    echo "tide_envs=$TIDE_ENVS"
    echo "seed=$SEED"; echo "bot_seed=$BOT_SEED"; echo "params=$PARAMS"
  } > "$RUN/meta.txt"
  if [ "${SKIP_BUILD:-}" != 1 ]; then
    if [ -n "$SERVER_CMD" ] || [ "$SERVER_BIN" != "./target/release/tide-server" ]; then
      echo "using explicit server bin/cmd; building tide-bot only"
      RUSTFLAGS="$BUILD_RUSTFLAGS" cargo build --release -q -p tide-bot || return 1
    else
      RUSTFLAGS="$BUILD_RUSTFLAGS" cargo build --release -q -p tide-server -p tide-bot || return 1
    fi
  elif [ "${NATIVE:-}" = 1 ]; then
    echo "warning: NATIVE=1 with SKIP_BUILD=1; existing binary flags unknown" >&2
  fi
  local TARGS=(); [ "$TERRAIN" != none ] && TARGS=(--terrain "$TERRAIN")
  local FULL_SARGS="--terrain $TERRAIN $SARGS"
  pkill -x tide-server 2>/dev/null; sleep 1
  local SRV_ENVS="HOTSPOT_SEED=$SEED ${TIDE_SURVEY_EVERY:+TIDE_SURVEY_EVERY=$TIDE_SURVEY_EVERY} \
    ${TIDE_KEEP_R:+TIDE_KEEP_R=$TIDE_KEEP_R} ${TIDE_SPAWN:+TIDE_SPAWN=$TIDE_SPAWN} \
    ${TIDE_SIMD:+TIDE_SIMD=$TIDE_SIMD} ${TIDE_REBASE_TICKS:+TIDE_REBASE_TICKS=$TIDE_REBASE_TICKS} \
    ${TIDE_SHED:+TIDE_SHED=$TIDE_SHED} ${TIDE_FLUSH_BATCH:+TIDE_FLUSH_BATCH=$TIDE_FLUSH_BATCH} \
    ${TIDE_BOBBER_GATE:+TIDE_BOBBER_GATE=$TIDE_BOBBER_GATE} ${TIDE_ZEROSET:+TIDE_ZEROSET=$TIDE_ZEROSET} \
    ${TIDE_CLASSIFY:+TIDE_CLASSIFY=$TIDE_CLASSIFY}"
  # shellcheck disable=SC2086
  if [ -n "$SERVER_CMD" ]; then
    taskset -c "$SRV_CORES" env $SRV_ENVS bash -c "$SERVER_CMD" > "$RUN/server.log" 2>&1 &
  else
    taskset -c "$SRV_CORES" env $SRV_ENVS \
      "$SERVER_BIN" --port 7000 --transport udp $FULL_SARGS > "$RUN/server.log" 2>&1 &
  fi
  local SRV=$!
  for i in $(seq 1 30); do ss -uln 2>/dev/null | grep -q ':7000 ' && break; sleep 1; done
  local MODEARGS=(--mode $MODE)
  if [ "$MODE" = check ]; then
    MODEARGS=(--mode check --count $COUNT --secs $SECS)
  elif [ "$MODE" = ramp ]; then
    MODEARGS+=(--start $RSTART --step $RSTEP --step-secs $RSECS --window $RWINDOW --half $RHALF --max $RMAX)
  else
    MODEARGS+=(--warmup ${WARMUP:-ramp} --start $RSTART --step $RSTEP --step-secs ${WARMUP_SECS:-10} --count $COUNT --secs $SECS)
  fi
  # shellcheck disable=SC2086
  taskset -c "$BOT_CORES" ./target/release/tide-bot --port 7000 --seed $SEED --bot-seed $BOT_SEED \
    --transport udp --threads $HALF "${MODEARGS[@]}" \
    "${TARGS[@]}" ${EXTRA_BOT_ARGS:-} --out "$RUN/bot.json" > "$RUN/bot.log" 2>&1
  local BOT_RC=$?
  echo "bot_rc=$BOT_RC" >> "$RUN/meta.txt"
  kill $SRV 2>/dev/null; wait $SRV 2>/dev/null
  if [ "$(basename "$RESULTS_CSV")" = "results.csv" ]; then
    python3 research/bench/parse.py "$RUN" "$RESULTS_CSV" || return 1
  else
    python3 research/bench/parse.py "$RUN" --csv-v2 "$RESULTS_CSV" || return 1
  fi
  # Record hardened validity back into meta; saturated runs are VOID, never wins.
  local SLOW VALID VOIDREASON
  SLOW=$(python3 -c "import json;d=json.load(open('$RUN/summary.json'));print(d.get('bot_slow_loop_pct',''))" 2>/dev/null || echo "")
  VALID=$(python3 -c "import json;d=json.load(open('$RUN/summary.json'));print(d.get('valid'))" 2>/dev/null || echo "")
  VOIDREASON=$(python3 -c "import json;d=json.load(open('$RUN/summary.json'));print(d.get('void_reason',''))" 2>/dev/null || echo "")
  { echo "bot_slow_loop_pct=$SLOW"; echo "valid=$VALID"; echo "void_reason=$VOIDREASON"; } >> "$RUN/meta.txt"
  if [ -n "$VOIDREASON" ]; then echo "INVALID RUN: $VOIDREASON (bot_slow_loop_pct=$SLOW%) - never cite as a server win" >&2; fi
  case "$PRESET" in
    check)
      if [ "$BOT_RC" != 0 ] || ! grep -q "CONFORMANT" "$RUN/bot.log" || grep -q "NOT CONFORMANT" "$RUN/bot.log"; then
        echo "GATE FAIL: preset check not CONFORMANT (bot_rc=$BOT_RC); see $RUN/bot.log" >&2; return 1
      fi
      echo "GATE PASS: preset check CONFORMANT ($RUN)";;
    chase-hold)
      local CHASEMIN
      CHASEMIN=$(python3 -c "import json;d=json.load(open('$RUN/summary.json'));v=d.get('chase_near_pct_min','');print(v if v!='' else d.get('chase_near_pct_agg',''))" 2>/dev/null || echo "")
      echo "chase_near_pct_min=$CHASEMIN (gate >=50% in every period)"
      if [ -z "$CHASEMIN" ] || awk -v v="$CHASEMIN" 'BEGIN{exit !(v<50)}'; then
        echo "GATE FAIL: chasers near ${CHASEMIN:-<none>}%% < 50% in some period; see $RUN/bot.log" >&2; return 1
      fi
      echo "GATE PASS: chase-hold chasers near >=50% in every period ($RUN)";;
  esac
  # Artifacts are saved above; a failed bot/load-generator must not
  # surface as a successful run to the caller.
  if [ "$BOT_RC" != 0 ]; then
    echo "FAIL: bot exited rc=$BOT_RC (artifacts saved in $RUN)" >&2
    return 1
  fi
  return 0
}

OVERALL_RC=0
for rep in $(seq 1 "$REPS"); do
  run_once "$rep" || OVERALL_RC=1
done
exit $OVERALL_RC
