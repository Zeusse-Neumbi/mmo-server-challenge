#!/usr/bin/env bash
# Bench v2 developer wrapper (B11, #90). Ergonomic layer over the Rust
# `bench_v2` example: constant-use profiles with hard runtime caps, host-wide
# benchmark lock, build reuse/staleness checks, progress/ETA, raw artifacts and
# the ABBA verdict path (cpu_ab.sh / cpu_verdict.py). See
# research/plans/07-bench-v2/03-cli-ux-and-profiles.md and research/METHOD.md.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
BIN="$ROOT/target/release/examples/bench_v2"
LOCK="${BENCH_LOCK:-/tmp/opencode/mmo-cpu-bench.lock}"

CMD=""; PROFILE=""; MODE="pack"; CAP=""; CAP_SET=0
JSON=0; BRIEF=0; QUIET=0; PROGRESS=auto; EXPLAIN=0; DRY=0
ALLOW_LONG=0; ALLOW_STALE=0; NO_LOCK=0; WAIT_LOCK=0; SELF_TEST=0
EXP="${BENCH_EXP:-wrapper}"; OUT=""; TERRAIN=""; SEED=""; PLAYERS=""; TICKS=""
PAIRS=3; PRIMARY="total_tick_ms_p50"; DIRECTION="lower"; MIN_IMPROV=5
DRIFT="avg_payload_bytes_per_player_s,avg_neighbors"
BASE_ARG=""; CAND_ARG=""; BASE_CMD=""; CAND_CMD=""; BASE_BIN=""; CAND_BIN=""
EXTRA=(); RAW=""; LOCKED=0

log() { [ "$QUIET" = 1 ] || printf '%s\n' "$*" >&2; }
die() { local c=$1; shift; printf 'bench_v2.sh: %s\n' "$*" >&2; exit "$c"; }
need() { [ $# -ge 2 ] || die 64 "missing value for $1"; }

usage() {
  cat <<'EOF'
usage: bash research/bench/bench_v2.sh <command> [options] [-- <bench_v2 args>]

commands (hard caps on the local 4-core host; --cap S overrides for tests):
  smoke     2k players, short mixed ticks; pack default          cap 5 s
  quick     20k players, short converge screening window         cap 60 s
  ab        ABBA paired verdict via cpu_ab.sh (3 blocks default)  cap 300 s
  standard  20k x 700 converge evidence rep                       cap 600 s
  full      multi-seed/multi-period opt-in (needs --allow-long)   cap 900 s
  paced     real-wall paced full-send quick                      cap 90 s
  help      this text

options:
  --mode pack|inline-send|auto   auto = pack (screening) except paced
  --terrain PATH   --seed N   --players N   --ticks N
  --json           emit one machine-readable JSON object as the last stdout line
  --brief          five-line summary instead of the human table
  --quiet          suppress wrapper banners/progress (bench output stays)
  --progress       force progress lines even when stderr is not a TTY
  --explain        show what the selected command includes/excludes, run nothing
  --dry-run-order  print the resolved bench command or ABBA plan, run nothing
  --allow-long     lift the 15 min ceiling (full requires this)
  --allow-stale    run an old binary when SKIP_BUILD=1 and sources changed
  --cap S          override the profile cap (never above the profile cap
                   without --allow-long)
  --exp NAME       raw artifact subdirectory (default $BENCH_EXP or wrapper)
  --out PATH       copy the final JSON artifact to PATH
  --no-lock        skip the host-wide flock (not for timing evidence)
  --wait           wait for the benchmark lock instead of refusing
  --lock PATH      lock file (default $BENCH_LOCK or /tmp/opencode/mmo-cpu-bench.lock)
  --self-test      run schema-v3 verdict fixtures (pass/no-win/CV/byte-drift/INCONCLUSIVE)

ab options:
  --baseline V     JSON file/dir/glob, executable or command (default: this binary)
  --candidate V    JSON file/dir/glob, executable or command (required unless --candidate-cmd)
  --baseline-cmd C --candidate-cmd C   explicit commands (exec mode; $CPU_AB_OUT/ stdout)
  --baseline-bin P --candidate-bin P   executable paths (quick workload appended)
  --pairs N        ABBA blocks (default 3; 2 pairs per block)
  --primary K      primary metric (default total_tick_ms_p50)
  --direction lower|higher   --min-improvement-pct N   --drift-metrics LIST

env: SKIP_BUILD=1 reuses the binary; NATIVE=0 disables -C target-cpu=native;
     BENCH_LOCK, BENCH_EXP, CPU_AB_GOVERNOR are honoured.
exit: 0 PASS/ok, 1 NO-WIN/gate or bench error, 2 INCONCLUSIVE/cap/noisy host,
      64 usage, 130 interrupted (partial raw artifacts are kept).
EOF
}

# Schema-v3 verdict fixtures: base vs pass/no-win/CV/byte-drift/INCONCLUSIVE.
self_test() {
  local fx="$HERE/testdata/bench-v2" td fail=0 name want rc
  td=$(mktemp -d) || die 1 "mktemp failed"
  run_case() {
    name=$1 want=$2; shift 2
    python3 "$HERE/cpu_verdict.py" --governor powersave --primary total_tick_ms_p50 \
      --direction lower --min-improvement-pct 5 \
      --drift-metrics avg_payload_bytes_per_player_s,avg_neighbors "$@" \
      >"$td/$name.json" 2>"$td/$name.err"
    rc=$?
    if [ "$rc" = "$want" ]; then
      printf 'self-test %-12s exit %s ok\n' "$name" "$rc"
    else
      printf 'self-test %-12s exit %s expected %s FAIL\n' "$name" "$rc" "$want"; fail=1
      sed -n '1,5p' "$td/$name.err"
    fi
  }
  run_case pass 0 --baseline "$fx/base/*.json" --candidate "$fx/pass/*.json"
  run_case no-win 1 --baseline "$fx/base/*.json" --candidate "$fx/no-win/*.json"
  run_case cv 2 --baseline "$fx/cv-base/*.json" --candidate "$fx/cv/*.json"
  run_case byte-drift 1 --baseline "$fx/base/*.json" --candidate "$fx/drift/*.json"
  run_case inconclusive 2 --baseline "$fx/base/*.json" --candidate "$fx/inconclusive/*.json"
  rm -rf "$td"
  [ "$fail" = 0 ] && { echo "self-test: all schema-v3 fixtures passed"; return 0; }
  echo "self-test: FAILED"; return 1
}

while [ $# -gt 0 ]; do
  case "$1" in
    smoke|quick|ab|standard|full|paced|help) [ -z "$CMD" ] && CMD=$1 || EXTRA+=("$1"); shift ;;
    -h|--help) CMD=help; shift ;;
    --mode) need "$@"; MODE=$2; shift 2 ;;
    --terrain) need "$@"; TERRAIN=$2; shift 2 ;;
    --seed) need "$@"; SEED=$2; shift 2 ;;
    --players) need "$@"; PLAYERS=$2; shift 2 ;;
    --ticks) need "$@"; TICKS=$2; shift 2 ;;
    --json) JSON=1; shift ;;
    --brief) BRIEF=1; shift ;;
    --quiet) QUIET=1; shift ;;
    --progress) PROGRESS=1; shift ;;
    --explain) EXPLAIN=1; shift ;;
    --dry-run-order) DRY=1; shift ;;
    --allow-long) ALLOW_LONG=1; shift ;;
    --allow-stale) ALLOW_STALE=1; shift ;;
    --no-lock) NO_LOCK=1; shift ;;
    --wait) WAIT_LOCK=1; shift ;;
    --lock) need "$@"; LOCK=$2; shift 2 ;;
    --cap) need "$@"; CAP=$2; CAP_SET=1; shift 2 ;;
    --exp) need "$@"; EXP=$2; shift 2 ;;
    --out) need "$@"; OUT=$2; shift 2 ;;
    --self-test) SELF_TEST=1; shift ;;
    --baseline) need "$@"; BASE_ARG=$2; shift 2 ;;
    --candidate) need "$@"; CAND_ARG=$2; shift 2 ;;
    --baseline-cmd) need "$@"; BASE_CMD=$2; shift 2 ;;
    --candidate-cmd) need "$@"; CAND_CMD=$2; shift 2 ;;
    --baseline-bin) need "$@"; BASE_BIN=$2; shift 2 ;;
    --candidate-bin) need "$@"; CAND_BIN=$2; shift 2 ;;
    --pairs|--blocks) need "$@"; PAIRS=$2; shift 2 ;;
    --primary) need "$@"; PRIMARY=$2; shift 2 ;;
    --direction) need "$@"; DIRECTION=$2; shift 2 ;;
    --min-improvement-pct|--threshold) need "$@"; MIN_IMPROV=$2; shift 2 ;;
    --drift-metrics) need "$@"; DRIFT=$2; shift 2 ;;
    --) shift; EXTRA+=("$@"); break ;;
    *) [ -z "$CMD" ] && die 64 "unknown command $1 (try --help)"; EXTRA+=("$1"); shift ;;
  esac
done
[ -z "$CMD" ] && CMD=help
if [ "$SELF_TEST" = 1 ]; then self_test; exit $?; fi

new_raw() {
  RAW="$ROOT/research/runs-cpu/bench-v2/$EXP/$(date +%Y%m%d-%H%M%S)-${1}-$$"
  mkdir -p "$RAW" || die 1 "cannot create raw dir $RAW"
}

acquire_lock() {
  [ "$NO_LOCK" = 1 ] && { log "lock: skipped (--no-lock)"; return 0; }
  [ "$LOCKED" = 1 ] && return 0
  mkdir -p "$(dirname "$LOCK")" 2>/dev/null || true
  exec 9>"$LOCK" || die 1 "cannot open lock $LOCK"
  if ! flock -n 9; then
    if [ "$WAIT_LOCK" = 1 ]; then log "lock: waiting for $LOCK"; flock 9 || die 2 "lock failed"
    else die 2 "another benchmark holds $LOCK (pass --wait, or --no-lock only for non-timing runs)"; fi
  fi
  LOCKED=1; log "lock: held $LOCK"
}

preflight() {
  local gov load others
  gov=$(cat /sys/devices/system/cpu/cpu0/cpufreq/scaling_governor 2>/dev/null || echo unknown)
  load=$(cut -d' ' -f1-3 /proc/loadavg 2>/dev/null || echo unknown)
  echo "host: $(nproc 2>/dev/null || echo ?) cores governor=$gov load=$load kernel=$(uname -r)"
  others=$(pgrep -af 'target/release/examples/bench_(v2|fanout|tx)' 2>/dev/null | grep -v "$$" || true)
  [ -n "$others" ] && echo "WARNING: competing benchmark process(es): $others" || echo "competitors: none"
  echo "binary: $BIN"
}

check_build() {
  local need_build=0 why="" head newer
  if [ ! -x "$BIN" ]; then
    need_build=1; why="missing binary"
  else
    head=$(git -C "$ROOT" rev-parse HEAD 2>/dev/null || echo none)
    [ "$(cat "$BIN.head" 2>/dev/null)" != "$head" ] && { need_build=1; why="git HEAD changed"; }
    newer=$(find "$ROOT/crates/server/examples/bench_v2" "$ROOT/crates/server/examples/bench_fanout" \
      "$ROOT/crates/server/src" "$ROOT/crates/common/src" "$ROOT/crates/server/Cargo.toml" \
      "$ROOT/Cargo.toml" "$ROOT/Cargo.lock" -type f -newer "$BIN" -print -quit 2>/dev/null || true)
    [ -n "$newer" ] && { need_build=1; why="source newer: ${newer#"$ROOT"/}"; }
  fi
  [ "$need_build" = 0 ] && return 0
  if [ "${SKIP_BUILD:-0}" = 1 ]; then
    if [ "$ALLOW_STALE" = 1 ]; then log "build: WARNING stale binary ($why); running with --allow-stale"; return 0; fi
    die 1 "stale/missing bench_v2 binary ($why); unset SKIP_BUILD or pass --allow-stale"
  fi
  log "build: cargo build --release -p tide-server --example bench_v2 --features bench ($why)"
  [ "${NATIVE:-1}" = 1 ] && export RUSTFLAGS="${RUSTFLAGS:-} -C target-cpu=native"
  ( cd "$ROOT" && cargo build --release -p tide-server --example bench_v2 --features bench ) \
    || die 1 "cargo build failed (not hidden: fix the build before benchmarking)"
  git -C "$ROOT" rev-parse HEAD > "$BIN.head" 2>/dev/null || true
}

case "$CMD" in
  help) usage; exit 0 ;;
  ab) DEF_CAP=300; [ "$MODE" = inline-send ] && DEF_CAP=360 ;;
  smoke) PROFILE=${PROFILE:-smoke}; DEF_CAP=5 ;;
  quick) PROFILE=${PROFILE:-quick}; DEF_CAP=60 ;;
  paced) PROFILE=paced; MODE=inline-send; DEF_CAP=90 ;;
  standard) PROFILE=standard; DEF_CAP=600 ;;
  full)
    PROFILE=standard; DEF_CAP=900
    EXTRA+=(--seeds official-v3+42 --scenario hold --periods 2 --period-ticks 1200)
    [ "$ALLOW_LONG" = 0 ] && die 64 "full is opt-in and can exceed 15 min: pass --allow-long (estimate ~4-8 min: 2 seeds x 2 periods)"
    DEF_CAP=3600 ;;
esac
[ "$CAP_SET" = 1 ] || CAP=$DEF_CAP
case "$MODE" in
  auto) [ "$CMD" = paced ] && MODE=inline-send || MODE=pack ;;
  pack|inline-send) ;;
  *) die 64 "--mode must be pack|inline-send|auto (got $MODE)" ;;
esac
case "$CAP" in (*[!0-9]*|'') die 64 "--cap must be a positive integer";; esac
[ "$CAP" -ge 1 ] || die 64 "--cap must be >= 1"
if [ "$CAP" -gt "$DEF_CAP" ] && [ "$ALLOW_LONG" = 0 ]; then
  die 64 "cap ${CAP}s exceeds the ${CMD} profile cap ${DEF_CAP}s; pass --allow-long"
fi

explain() {
  printf 'bench_v2.sh %s: profile=%s mode=%s cap=%ss\n' "$CMD" "$PROFILE" "$MODE" "$CAP"
  if [ "$MODE" = inline-send ]; then
    printf '  includes: production fanout core, send_tick/Tx inline, flush_workers barrier, loopback UDP/GSO\n'
    printf '  excludes: sender threads/queues, ENA/loadgen, official calibration\n'
    printf '  gate: full-send-local; topology_limited on <8 cores (not a hard threading gate)\n'
  else
    printf '  includes: production fanout core + production Packer, no sockets\n'
    printf '  excludes: send/Tx/flush, kernel path, official calibration\n'
    printf '  gate: pack-local hard gate for shared CPU/AOI/packing/invariants\n'
  fi
  printf '  screening: quick/smoke use seed 42 and short windows; never official calibration\n'
  printf '  raw: research/runs-cpu/bench-v2/%s/... (gitignored)   lock: %s\n' "$EXP" "$LOCK"
}

is_run_set() {
  local v=$1
  [ -e "$v" ] && return 0
  case "$v" in *'*'*|*'?'*|*'['*) compgen -G "$v" >/dev/null 2>&1 && return 0 ;; esac
  return 1
}

cmd_run() {
  check_build
  new_raw "$CMD"
  local args=(--profile "$PROFILE" --mode "$MODE")
  [ -n "$TERRAIN" ] && args+=(--terrain "$TERRAIN")
  [ -n "$SEED" ] && args+=(--seed "$SEED")
  [ -n "$PLAYERS" ] && args+=(--players "$PLAYERS")
  [ -n "$TICKS" ] && args+=(--ticks "$TICKS")
  [ "$ALLOW_LONG" = 1 ] && args+=(--allow-long)
  args+=("${EXTRA[@]}")
  local outjson="$RAW/run.json"
  args+=(--out "$outjson")
  [ "$JSON" = 1 ] && args+=(--json)
  printf '%s\n' "$BIN ${args[*]}" > "$RAW/cmd.txt"
  preflight > "$RAW/meta.txt" 2>&1 || true
  acquire_lock
  [ "$QUIET" = 1 ] || preflight >&2
  log "[$CMD] profile=$PROFILE mode=$MODE cap=${CAP}s raw=$RAW"
  local start pid rc el
  start=$(date +%s)
  timeout --signal=INT --kill-after=5 "$CAP" "$BIN" "${args[@]}" >"$RAW/stdout.log" 2>"$RAW/stderr.log" &
  pid=$!
  while kill -0 "$pid" 2>/dev/null; do
    sleep 1
    if [ "$QUIET" != 1 ] && { [ "$PROGRESS" = 1 ] || [ -t 2 ]; }; then
      el=$(( $(date +%s) - start ))
      printf '\r[%s] elapsed %ss / cap %ss (eta <=%ss)' "$CMD" "$el" "$CAP" "$(( CAP > el ? CAP - el : 0 ))" >&2
    fi
  done
  wait "$pid"; rc=$?
  [ "$QUIET" != 1 ] && { [ "$PROGRESS" = 1 ] || [ -t 2 ]; } && printf '\n' >&2
  [ -s "$RAW/stderr.log" ] && cat "$RAW/stderr.log" >&2
  case "$rc" in
    124) printf 'bench_v2.sh: %s runtime cap %ss exceeded (raw: %s)\n' "$CMD" "$CAP" "$RAW" >&2; exit 2 ;;
    130) printf 'bench_v2.sh: %s interrupted; partial artifacts kept in %s\n' "$CMD" "$RAW" >&2; exit 130 ;;
  esac
  if [ "$JSON" = 1 ]; then
    local last; last=$(grep '^{' "$RAW/stdout.log" | tail -n 1 || true)
    if [ -n "$last" ]; then printf '%s\n' "$last"; else cat "$RAW/stdout.log"; fi
  elif [ "$BRIEF" = 1 ]; then
    printf '%s profile=%s mode=%s rc=%s json=%s raw=%s\n' "$CMD" "$PROFILE" "$MODE" "$rc" "$outjson" "$RAW"
  else
    cat "$RAW/stdout.log"
  fi
  [ -n "$OUT" ] && cp "$outjson" "$OUT" 2>/dev/null || true
  if [ "$JSON" != 1 ] && [ "$BRIEF" != 1 ]; then
    log "json=$outjson raw=$RAW next='bash research/bench/bench_v2.sh ab --candidate <json-dir>'"
  fi
  return "$rc"
}

cmd_ab() {
  log "ab: primary=$PRIMARY direction=$DIRECTION min-improvement=${MIN_IMPROV}% blocks=$PAIRS drift=$DRIFT"
  if [ "$DRY" = 1 ]; then
    bash "$HERE/cpu_ab.sh" --pairs "$PAIRS" --dry-run-order
    log "ab: plan is A B B A per block; pair i = i-th A vs i-th B in run order"
    return 0
  fi
  new_raw ab
  acquire_lock
  local vargs=(--primary "$PRIMARY" --direction "$DIRECTION" --min-improvement-pct "$MIN_IMPROV"
               --drift-metrics "$DRIFT" --out "$RAW/verdict.json")
  local rc bcmd ccmd
  if [ -n "$BASE_ARG" ] && [ -n "$CAND_ARG" ] && is_run_set "$BASE_ARG" && is_run_set "$CAND_ARG"; then
    log "ab: file mode baseline=$BASE_ARG candidate=$CAND_ARG"
    if [ "$JSON" = 1 ]; then
      timeout --signal=INT --kill-after=5 "$CAP" bash "$HERE/cpu_ab.sh" \
        --baseline "$BASE_ARG" --candidate "$CAND_ARG" "${vargs[@]}" >"$RAW/ab.log" 2>&1; rc=$?
    else
      timeout --signal=INT --kill-after=5 "$CAP" bash "$HERE/cpu_ab.sh" \
        --baseline "$BASE_ARG" --candidate "$CAND_ARG" "${vargs[@]}"; rc=$?
    fi
  else
    bcmd=$BASE_CMD; ccmd=$CAND_CMD
    if [ -z "$bcmd" ]; then
      local bb=${BASE_BIN:-$BIN}
      if [ -n "$BASE_ARG" ] && [ -x "$BASE_ARG" ]; then bb=$BASE_ARG; fi
      bcmd="\"$bb\" --profile quick --mode $MODE --json"
    fi
    if [ -z "$ccmd" ]; then
      local cb=${CAND_BIN:-$CAND_ARG}
      [ -n "$cb" ] || die 64 "ab needs --candidate (JSON set or command) or --candidate-cmd/--candidate-bin"
      if [ -x "$cb" ]; then ccmd="\"$cb\" --profile quick --mode $MODE --json"; else ccmd=$cb; fi
    fi
    log "ab: exec baseline=[$bcmd] candidate=[$ccmd]"
    if [ "$JSON" = 1 ]; then
      timeout --signal=INT --kill-after=5 "$CAP" bash "$HERE/cpu_ab.sh" --pairs "$PAIRS" \
        --out-dir "$RAW/ab-runs" --baseline-cmd "$bcmd" --candidate-cmd "$ccmd" \
        "${vargs[@]}" >"$RAW/ab.log" 2>&1; rc=$?
    else
      timeout --signal=INT --kill-after=5 "$CAP" bash "$HERE/cpu_ab.sh" --pairs "$PAIRS" \
        --out-dir "$RAW/ab-runs" --baseline-cmd "$bcmd" --candidate-cmd "$ccmd" "${vargs[@]}"; rc=$?
    fi
  fi
  case "$rc" in
    124) die 2 "ab exceeded the ${CAP}s runtime cap (raw: $RAW)" ;;
    130) die 130 "ab interrupted; partial artifacts kept in $RAW" ;;
  esac
  [ -n "$OUT" ] && [ -f "$RAW/verdict.json" ] && cp "$RAW/verdict.json" "$OUT" 2>/dev/null || true
  if [ "$JSON" = 1 ]; then
    if [ -f "$RAW/verdict.json" ]; then
      python3 -c 'import json,sys; print(json.dumps(json.load(open(sys.argv[1])),separators=(",",":")))' "$RAW/verdict.json"
    else
      tail -n 20 "$RAW/ab.log" >&2
    fi
  else
    log "ab: verdict=$RAW/verdict.json raw=$RAW"
  fi
  return "$rc"
}

if [ "$EXPLAIN" = 1 ]; then explain; exit 0; fi
if [ "$DRY" = 1 ] && [ "$CMD" != ab ]; then
  printf '%s --profile %s --mode %s' "$BIN" "$PROFILE" "$MODE"
  [ -n "$TERRAIN" ] && printf ' --terrain %s' "$TERRAIN"
  [ "$ALLOW_LONG" = 1 ] && printf ' --allow-long'
  printf ' %s --out <raw>/run.json' "${EXTRA[*]:-}"
  printf '\ncap=%ss raw=research/runs-cpu/bench-v2/%s/...\n' "$CAP" "$EXP"
  exit 0
fi
[ "$CMD" = ab ] && { cmd_ab; exit $?; }
cmd_run
