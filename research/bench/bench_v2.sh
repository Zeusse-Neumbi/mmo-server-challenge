#!/usr/bin/env bash
# Bench v2 developer wrapper (B11, #90). Ergonomic layer over the Rust
# `bench_v2` example: constant-use profiles with hard runtime caps, host-wide
# benchmark lock, build reuse/staleness checks, progress/ETA, raw artifacts and
# the ABBA verdict path (cpu_ab.sh / cpu_verdict.py). See
# research/plans/07-bench-v2/03-cli-ux-and-profiles.md and research/METHOD.md.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
CARGO_PROFILE="${CARGO_PROFILE:-release}"
LOCK="${BENCH_LOCK:-/tmp/opencode/mmo-cpu-bench.lock}"
CMD=""; PROFILE=""; MODE="pack"; MODE_SET=0; CAP=""; CAP_SET=0
JSON=0; BRIEF=0; QUIET=0; PROGRESS=auto; EXPLAIN=0; DRY=0
ALLOW_LONG=0; ALLOW_STALE=0; NO_LOCK=0; WAIT_LOCK=0; SELF_TEST=0
EXP="${BENCH_EXP:-wrapper}"; OUT=""; TERRAIN=""; SEED=""; PLAYERS=""; TICKS=""
PAIRS=3; PAIRS_SET=0; PRIMARY="total_tick_ms_p50"; DIRECTION="lower"; MIN_IMPROV=5
DRIFT="avg_payload_bytes_per_player_s,avg_neighbors"
BASE_ARG=""; CAND_ARG=""; BASE_CMD=""; CAND_CMD=""; BASE_BIN=""; CAND_BIN=""
EXTRA=(); RAW=""; LOCKED=0
log() { [ "$QUIET" = 1 ] || printf '%s\n' "$*" >&2; }
die() { local c=$1; shift; printf 'bench_v2.sh: %s\n' "$*" >&2; exit "$c"; }
need() { [ $# -ge 2 ] || die 64 "missing value for $1"; }
case "$CARGO_PROFILE" in ''|*[!A-Za-z0-9_-]*) die 64 "CARGO_PROFILE must be a cargo profile name";; esac
BIN="$ROOT/target/$CARGO_PROFILE/examples/bench_v2"
cap_code() { case "$1" in 124|137) echo 2 ;; 130) echo 130 ;; *) echo "$1" ;; esac; }
cap_exit() { # rc cmd cap raw
  local code; code=$(cap_code "$1")
  [ "$code" = "$1" ] && [ "$1" != 130 ] && return "$1"
  if [ "$code" = 2 ]; then printf 'bench_v2.sh: %s runtime cap %ss exceeded (raw: %s)\n' "$2" "$3" "$4" >&2
  else printf 'bench_v2.sh: %s interrupted; partial artifacts kept in %s\n' "$2" "$4" >&2; fi
  [ "$JSON" = 1 ] && python3 -c 'import json,sys; print(json.dumps({"error":"cap_or_interrupt","exit":int(sys.argv[1]),"cap_s":sys.argv[2],"raw":sys.argv[3]}))' "$code" "$3" "$4"
  exit "$code"
}
usage() {
  cat <<'EOF'
usage: bash research/bench/bench_v2.sh <command> [options] [-- <bench_v2 args>]

commands (hard caps on the local 4-core host; --cap S overrides for tests):
  smoke     2k players, short mixed ticks; pack default          cap 5 s
  quick     27k players, short converge screening window         cap 120 s
  ab        ABBA paired verdict via cpu_ab.sh (3 blocks default)  cap 600 s
  standard  27k x 700 converge evidence rep                       cap 600 s
  full      multi-seed/multi-period opt-in (needs --allow-long)  cap 3600 s
  paced     real-wall paced full-send quick                      cap 150 s
  help      this text

options:
  --mode pack|inline-send|auto   auto = pack (screening) except paced
  --terrain PATH   --seed N   --players N   --ticks N
  --json           machine-readable JSON as the last stdout line (run/ab; other modes ignore it)
  --brief          five-line run summary (one-line ab verdict) instead of the human table
  --quiet          suppress wrapper banners/progress (bench output stays)
  --progress       force progress lines even when stderr is not a TTY
  --explain        show what the selected command includes/excludes, run nothing
  --list-metrics   print the cpu_results.csv columns, run nothing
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
  --pairs N        ABBA blocks (default 3; 2 pairs per block; exec mode)
  --primary K      primary metric (default total_tick_ms_p50)
  --direction lower|higher   --min-improvement-pct N   --drift-metrics LIST

env: SKIP_BUILD=1 reuses the binary; NATIVE=0 disables -C target-cpu=native; BENCH_LOCK, BENCH_EXP, CPU_AB_GOVERNOR are honoured.
exit: 0 PASS/ok, 1 NO-WIN/gate or bench error, 2 INCONCLUSIVE/cap/noisy host, 64 usage, 130 interrupted (partial raw artifacts are kept).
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
  chk() { if [ "$2" = "$3" ]; then printf 'self-test %-16s %s ok\n' "$1" "$2"; else printf 'self-test %-16s %s expected %s FAIL\n' "$1" "$2" "$3"; fail=1; fi; }
  local fake="$td/bench_v2"
  printf '#!/bin/sh\nfor a; do printf "%%s\\n" "$a"; done\n' > "$fake"; chmod +x "$fake"
  ( BIN="$fake" SKIP_BUILD=1 ALLOW_STALE=1 check_build ) >/dev/null 2>&1; chk allow-stale-existing $? 0; ( BIN="$td/missing" SKIP_BUILD=1 ALLOW_STALE=1 check_build ) >/dev/null 2>&1; chk allow-stale-missing $? 1
  ( cap_exit 137 x 1 "$td" ) >/dev/null 2>&1; chk cap-137 $? 2
  chk classify-exe "$(classify_arg "$fake")" exe; chk classify-run "$(classify_arg "$fx/base")" run
  chk classify-glob "$(classify_arg "$fx/base/*.json")" run; chk classify-cmd "$(classify_arg 'echo hi')" cmd
  JSON=0; ALLOW_LONG=0; PROFILE=""; MODE=pack; TERRAIN=t; SEED=7; PLAYERS=9; TICKS=3; EXTRA=(--foo bar); OUT=""
  chk forward-flags "$(exec_wargs)" "--profile quick --mode pack --terrain t --seed 7 --players 9 --ticks 3 --foo bar"
  side_cmd "$fake" "" "" ""; chk side-exe "$SIDE_CMD" "$fake --profile quick --mode pack --terrain t --seed 7 --players 9 --ticks 3 --foo bar --out \"\$CPU_AB_OUT\""
  side_cmd 'echo hi' "" "" ""; chk side-cmd "$SIDE_CMD" "echo hi"
  case "$(bench_cmd '/tmp/a$X')" in *'/tmp/a\$X '*) chk bench-quote yes yes ;; *) chk bench-quote no yes ;; esac
  BIN="$fake"; HOME="$td"; cp "$fake" "$td/ext"; mkdir -p "$td/a b"; cp "$fake" "$td/a b/bench_v2"
  BIN="$td/a b/bench_v2"; side_cmd "$BIN" "" "" ""; chk prov-spaced "$SIDE_BUILD" 1; BIN="$fake"
  side_cmd "$td/ext" "" "" ""; chk prov-external-exe "$SIDE_BUILD" 0; side_cmd "" "" "$td/ext"; chk prov-external-bin "$SIDE_BUILD" 0
  side_cmd "$BIN --x" "" "" ""; chk prov-bare "$SIDE_BUILD" 1; side_cmd "taskset -c 0-3 $BIN --x" "" "" ""; chk prov-taskset "$SIDE_BUILD" 1
  tilde='~'; side_cmd "$tilde/bench_v2 --x" "" "" ""; chk prov-home "$SIDE_BUILD" 1; PATH="$td:$PATH" side_cmd "bench_v2 --x" "" "" ""; chk prov-path "$SIDE_BUILD" 1
  TERRAIN='a b;touch '"$td"'/pwn'; EXTRA=(--x 'y z'); side_cmd "$fake" "" "" ""; CPU_AB_OUT=out bash -c "$SIDE_CMD" >"$td/args" 2>&1
  grep -qxF -- "$TERRAIN" "$td/args" && [ ! -e "$td/pwn" ]; chk quote-roundtrip $? 0
  local csv="$td/cpu.csv" j="$td/run.json"
  printf '%s\n' players,total_tick_ms_p50,avg_bytes_per_player_s,peak_bytes_per_player_s,avg_neighbors,scan_worker_ms_p50 > "$csv"
  printf '%s\n' '{"players":20000,"total_tick_ms_p50":10.5,"avg_payload_bytes_per_player_s":70000,"peak_payload_bytes_per_player_s":80000,"avg_neighbors":500,"rss_mib":99,"rusage_user_ms":3,"scan_worker_ms_p50":1}' > "$j"
  append_cpu_csv "$j" "$csv" selftest smoke >/dev/null 2>&1
  python3 -c 'import csv,sys;r=next(csv.DictReader(open(sys.argv[1])));assert r["players"]=="20000" and r["total_tick_ms_p50"]=="10.5" and r["avg_bytes_per_player_s"]=="70000" and r["peak_bytes_per_player_s"]=="80000" and r["avg_neighbors"]=="500" and r["scan_worker_ms_p50"]=="1"' "$csv"; chk csv-mapping $? 0
  printf '#!/bin/sh\nwhile [ $# -gt 1 ]; do [ "$1" = --out ] && { shift; echo "{\\"bench\\":\\"bench_v2\\",\\"gate_scope\\":\\"pack-local\\"}" > "$1"; }; shift; done\n' > "$fake"; chmod +x "$fake"
  ( ROOT="$td" BIN="$fake" EXP=brief NO_LOCK=1 BRIEF=1 QUIET=1 OUT='' CMD=quick PROFILE=quick MODE=pack CAP=5 SKIP_BUILD=1 ALLOW_STALE=1 cmd_run ) 2>/dev/null | grep -q 'gate=pack-local'; chk brief-gate $? 0
  rm -rf "$td"
  [ "$fail" = 0 ] && { echo "self-test: all schema-v3 fixtures passed"; return 0; }
  echo "self-test: FAILED"; return 1
}

while [ $# -gt 0 ]; do
  case "$1" in
    smoke|quick|ab|standard|full|paced|help) [ -z "$CMD" ] || die 64 "unexpected argument $1 (use -- to pass bench_v2 args)"; CMD=$1; shift ;;
    -h|--help) CMD=help; shift ;;
    --mode) need "$@"; MODE=$2; MODE_SET=1; shift 2 ;;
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
    --list-metrics) CMD=list-metrics; shift ;;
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
    --pairs|--blocks) need "$@"; PAIRS=$2; PAIRS_SET=1; shift 2 ;;
    --primary) need "$@"; PRIMARY=$2; shift 2 ;;
    --direction) need "$@"; DIRECTION=$2; shift 2 ;;
    --min-improvement-pct|--threshold) need "$@"; MIN_IMPROV=$2; shift 2 ;;
    --drift-metrics) need "$@"; DRIFT=$2; shift 2 ;;
    --) shift; EXTRA+=("$@"); break ;;
    --*) die 64 "unknown option $1 (use -- to pass bench_v2 args)" ;;
    *) die 64 "unexpected argument $1 (use -- to pass bench_v2 args)" ;;
  esac
done
case "$PAIRS" in (*[!0-9]*|'') die 64 "--pairs must be a positive integer";; esac; [ "$PAIRS" -ge 1 ] || die 64 "--pairs must be >= 1"; PAIRS=$((10#$PAIRS))
case "$DIRECTION" in lower|higher) ;; *) die 64 "--direction must be lower|higher";; esac; printf '%s' "$MIN_IMPROV" | grep -Eq '^[0-9]+(\.[0-9]+)?$' || die 64 "--min-improvement-pct must be numeric"
case "$EXP" in ''|.*|*/*|*[!A-Za-z0-9._-]*) die 64 "--exp must be a simple name ([A-Za-z0-9._-], no slash)";; esac
[ -z "$CMD" ] && [ "$EXPLAIN$DRY" != 00 ] && CMD=quick
[ -z "$CMD" ] && [ "$SELF_TEST" = 0 ] && CMD=help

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
  others=$(pgrep -af 'target/[^/]*/examples/bench_(v2|fanout|tx)' 2>/dev/null | grep -v "$$" || true)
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
    if [ "$ALLOW_STALE" = 1 ] && [ -x "$BIN" ]; then log "build: WARNING stale binary ($why); running with --allow-stale"; return 0; fi
    die 1 "stale/missing bench_v2 binary ($why); unset SKIP_BUILD or pass --allow-stale"
  fi
  log "build: cargo build --profile $CARGO_PROFILE -p tide-server --example bench_v2 --features bench ($why)"
  [ "${NATIVE:-1}" = 1 ] && export RUSTFLAGS="${RUSTFLAGS:-} -C target-cpu=native"
  ( cd "$ROOT" && cargo build --profile "$CARGO_PROFILE" -p tide-server --example bench_v2 --features bench ) \
    || die 1 "cargo build failed (not hidden: fix the build before benchmarking)"
  git -C "$ROOT" rev-parse HEAD > "$BIN.head" 2>/dev/null || true
}

if [ "$SELF_TEST" = 0 ]; then
case "$CMD" in
  help) usage; exit 0 ;;
  list-metrics) head -n 1 "$ROOT/research/cpu_results.csv" | tr ',' '\n'; exit 0 ;;
  ab) DEF_CAP=600; [ "$MODE" = inline-send ] && DEF_CAP=720 ;;
  smoke) PROFILE=${PROFILE:-smoke}; DEF_CAP=5 ;;
  quick) PROFILE=${PROFILE:-quick}; DEF_CAP=120 ;;
  paced) PROFILE=paced; [ "$MODE_SET" = 1 ] || MODE=inline-send; DEF_CAP=150 ;;
  standard) PROFILE=standard; DEF_CAP=600 ;;
  full)
    PROFILE=standard
    EXTRA+=(--seeds official-v3+42 --scenario hold --periods 2 --period-ticks 1200)
    [ "$ALLOW_LONG" = 0 ] && [ "$EXPLAIN$DRY" = 00 ] && die 64 "full is opt-in and can exceed 15 min: pass --allow-long (estimate ~4-8 min: 2 seeds x 2 periods)"
    DEF_CAP=3600 ;;
esac
[ "$CAP_SET" = 1 ] || CAP=$DEF_CAP
case "$MODE" in
  auto) [ "$CMD" = paced ] && MODE=inline-send || MODE=pack ;;
  pack|inline-send) ;;
  *) die 64 "--mode must be pack|inline-send|auto (got $MODE)" ;;
esac
case "$CAP" in (*[!0-9]*|'') die 64 "--cap must be a positive integer";; esac
[ "$CAP" -ge 1 ] || die 64 "--cap must be >= 1"; CAP=$((10#$CAP))
if [ "$CAP" -gt "$DEF_CAP" ] && [ "$ALLOW_LONG" = 0 ] && [ "$EXPLAIN$DRY" = 00 ]; then
  die 64 "cap ${CAP}s exceeds the ${CMD} profile cap ${DEF_CAP}s; pass --allow-long"
fi
fi

explain() {
  printf 'bench_v2.sh %s: profile=%s mode=%s cap=%ss\n' "$CMD" "$PROFILE" "$MODE" "$CAP"
  [ "$MODE" = inline-send ] && printf '  includes: production fanout core, send_tick/Tx inline, flush_workers barrier, loopback UDP/GSO\n  excludes: sender threads/queues, ENA/loadgen, official calibration\n  gate: full-send-local; topology_limited on <8 cores (not a hard threading gate)\n' || printf '  includes: production fanout core + production Packer, no sockets\n  excludes: send/Tx/flush, kernel path, official calibration\n  gate: pack-local hard gate for shared CPU/AOI/packing/invariants\n'
  printf '  screening: quick/smoke use seed 42 and short windows; never official calibration\n  raw: research/runs-cpu/bench-v2/%s/... (gitignored)   lock: %s\n' "$EXP" "$LOCK"
}

is_run_set() {
  local v=$1
  [ -e "$v" ] && { [ -d "$v" ] || [ ! -x "$v" ]; } && return 0
  case "$v" in *'*'*|*'?'*|*'['*) compgen -G "$v" >/dev/null 2>&1 && return 0 ;; esac
  return 1
}
classify_arg() { # run | exe | cmd | missing (executables are never JSON run sets)
  if [ -f "$1" ] && [ -x "$1" ]; then echo exe
  elif is_run_set "$1"; then echo run
  elif [ "$1" = "${1%%[[:space:]]*}" ] && ! command -v -- "$1" >/dev/null 2>&1; then echo missing
  else echo cmd; fi
}
cmd_uses_bin() { # 0 if any command token resolves to this worktree $BIN
  local w t b; b=$(realpath -m -- "$BIN")
  case "$1" in *"$BIN"*|*"$(printf '%q' "$BIN")"*) return 0 ;; esac
  for w in $1; do
    t=${w//[\"\']/}; t=${t/#\~/$HOME}; t=${t/#\$HOME/$HOME}; t=${t/#\$\{HOME\}/$HOME}; t=${t/\$BIN/$BIN}; t=$(command -v -- "$t" 2>/dev/null || printf %s "$t")
    [ "$(realpath -m -- "$t" 2>/dev/null)" = "$b" ] && return 0
  done
  return 1
}
side_cmd() { # value explicit-cmd explicit-bin default -> SIDE_CMD (+SIDE_BUILD provenance)
  SIDE_BUILD=0
  if [ -n "$2" ]; then SIDE_CMD=$2
  elif [ -n "$3" ]; then [ -f "$3" ] && [ -x "$3" ] || die 64 "ab: executable not found: $3"; SIDE_CMD=$(bench_cmd "$3")
  elif [ -z "$1" ]; then SIDE_CMD=$4; SIDE_BUILD=1
  else case "$(classify_arg "$1")" in
    exe) SIDE_CMD=$(bench_cmd "$1") ;;
    missing) die 64 "ab: no such run set/executable: $1" ;;
    *) SIDE_CMD=$1 ;; esac; fi
  [ "$SIDE_BUILD" = 0 ] && cmd_uses_bin "$SIDE_CMD" && SIDE_BUILD=1
}
resolve_sides() { # sets BCMD/CCMD and build provenance for both AB sides
  side_cmd "$BASE_ARG" "$BASE_CMD" "$BASE_BIN" "$(bench_cmd "$BIN")"; BCMD=$SIDE_CMD; BBUILD=$SIDE_BUILD
  side_cmd "$CAND_ARG" "$CAND_CMD" "$CAND_BIN" ""; CCMD=$SIDE_CMD; CBUILD=$SIDE_BUILD
  [ -n "$CCMD" ] || die 64 "ab needs --candidate (JSON set, executable or command) or --candidate-cmd/--candidate-bin"
}
workload_args() { # sets WL: quick workload + forwarded wrapper flags (single source)
  WL=(--profile "${PROFILE:-quick}" --mode "$MODE")
  [ -n "$TERRAIN" ] && WL+=(--terrain "$TERRAIN")
  [ -n "$SEED" ] && WL+=(--seed "$SEED")
  [ -n "$PLAYERS" ] && WL+=(--players "$PLAYERS")
  [ -n "$TICKS" ] && WL+=(--ticks "$TICKS")
  [ "$ALLOW_LONG" = 1 ] && WL+=(--allow-long)
  [ ${#EXTRA[@]} -gt 0 ] && WL+=("${EXTRA[@]}")
  [ "$JSON" = 1 ] && WL+=(--json)
}
exec_wargs() { workload_args; local s; s=$(printf '%q ' "${WL[@]}"); printf '%s' "${s% }"; }
bench_cmd() { printf '%q %s --out "$CPU_AB_OUT"' "$1" "$(exec_wargs)"; }

# Durable cpu_results.csv row (schema-v3 -> existing header; B11 mapping). cpu_bench.sh owns the schema.
CPU_ALIAS="avg_bytes_per_player_s=avg_payload_bytes_per_player_s,peak_bytes_per_player_s=peak_payload_bytes_per_player_s"
append_cpu_csv() { # run.json csv exp label
  [ -s "$2" ] || { log "csv: missing/empty $2 (cpu_bench.sh owns the header)"; return 1; }
  python3 - "$@" "$CPU_ALIAS" <<'PY'
import csv, datetime, json, sys
run, path, exp, label, alias = sys.argv[1:6]
d = json.load(open(run)); alias = dict(a.split("=", 1) for a in alias.split(",") if a)
with open(path, newline="") as fh: fields = next(csv.reader(fh))
meta = {"timestamp": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "exp": exp, "label": label, "rep": 1, "count_allocs": 0,
        "git_sha": str(d.get("git_sha", ""))[:12],
        "governor": (d.get("host") or {}).get("governor", "")}
row = {f: "" for f in fields}
row.update({k: v for k, v in meta.items() if k in row})
if "zeroset" in row: row["zeroset"] = 0
for f in fields:
    if f in meta: continue
    v = d.get(alias.get(f, f))
    if v is not None: row[f] = v
with open(path, "a", newline="") as fh:
    csv.DictWriter(fh, fieldnames=fields).writerow(row)
PY
}
run_state() { # ok | screening | aggregate | invalid
  python3 -B -c 'import json,sys; sys.path.insert(0,sys.argv[2]); from cpu_verdict import invalid_run; d=json.load(open(sys.argv[1])); print("aggregate" if d.get("runs") is not None else "invalid" if invalid_run(d) else "screening" if d.get("screening") else "ok")' "$1" "$HERE"
}

cmd_run() {
  new_raw "$CMD"
  local outjson="$RAW/run.json" args=()
  workload_args
  args=("${WL[@]}" --out "$outjson")
  { printf '%q ' "$BIN" "${args[@]}"; echo; } > "$RAW/cmd.txt"
  acquire_lock
  check_build
  preflight > "$RAW/meta.txt" 2>&1 || true
  [ "$QUIET" = 1 ] || cat "$RAW/meta.txt" >&2
  log "[$CMD] profile=$PROFILE mode=$MODE cap=${CAP}s raw=$RAW"
  local start pid rc el
  start=$(date +%s)
  timeout --signal=INT --kill-after=5 "$CAP" "$BIN" "${args[@]}" >"$RAW/stdout.log" 2>"$RAW/stderr.log" &
  pid=$!
  trap 'kill "$pid" 2>/dev/null' INT TERM
  while kill -0 "$pid" 2>/dev/null; do
    sleep 1
    if [ "$QUIET" != 1 ] && { [ "$PROGRESS" = 1 ] || [ -t 2 ]; }; then
      el=$(( $(date +%s) - start ))
      printf '\r[%s] elapsed %ss / cap %ss (eta <=%ss)' "$CMD" "$el" "$CAP" "$(( CAP > el ? CAP - el : 0 ))" >&2
    fi
  done
  wait "$pid"; rc=$?; trap - INT TERM; [ "$rc" = 143 ] && rc=130
  [ "$QUIET" != 1 ] && { [ "$PROGRESS" = 1 ] || [ -t 2 ]; } && printf '\n' >&2
  [ -s "$RAW/stderr.log" ] && cat "$RAW/stderr.log" >&2
  cap_exit "$rc" "$CMD" "$CAP" "$RAW"
  if [ "$JSON" = 1 ]; then
    local last; last=$(grep '^{' "$RAW/stdout.log" | tail -n 1 || true)
    if [ -n "$last" ]; then printf '%s\n' "$last"; else cat "$RAW/stdout.log" >&2; python3 -c 'import json,sys;print(json.dumps({"error":"no bench json","rc":int(sys.argv[1]),"raw":sys.argv[2]}))' "$rc" "$RAW"; [ "$rc" = 0 ] && rc=2; fi
  elif [ "$BRIEF" = 1 ]; then
    python3 - "$outjson" <<'PY' || printf 'brief: rc=%s no JSON artifact raw=%s\n' "$rc" "$RAW"
import json, sys
d = json.load(open(sys.argv[1])); rs = d.get("runs")
if rs is not None:
    print(f"{d.get('bench')} aggregate runs={len(rs)} seeds={d.get('seeds')} valid={d.get('valid')} full_valid={d.get('full_valid')}")
    for i, r in enumerate(rs, 1): print(f"run{i} players={r.get('players')} ticks={r.get('ticks')} total_tick_ms p50={r.get('total_tick_ms_p50')} p95={r.get('total_tick_ms_p95')} drops={r.get('drops')} send_errors={r.get('send_errors')} full_valid={r.get('full_valid')}")
else:
    print(f"{d.get('bench')} {d.get('profile')} mode={d.get('mode')} gate={d.get('gate_scope')} screening={d.get('screening')} valid={d.get('valid')}")
    print(f"players={d.get('players')} ticks={d.get('ticks')} seed={d.get('seed')} workers={d.get('workers')} primary=total_tick_ms_p50")
    print(f"total_tick_ms p50={d.get('total_tick_ms_p50')} p95={d.get('total_tick_ms_p95')} p99={d.get('total_tick_ms_p99')} max={d.get('total_tick_ms_max')}")
    print(f"drops={d.get('drops')} send_errors={d.get('send_errors')} full_valid={d.get('full_valid')} invalid_reason={d.get('invalid_reason')} pace_valid={d.get('pace_valid')} pace_invalid_reason={d.get('pace_invalid_reason')}")
print(f"json={sys.argv[1]} raw={sys.argv[1].rsplit('/', 1)[0]}")
PY
  else
    cat "$RAW/stdout.log"
  fi
  [ -z "$OUT" ] || cp "$outjson" "$OUT" 2>/dev/null || { [ -f "$outjson" ] && die 1 "out: copy failed: $OUT"; log "out: copy failed: $OUT"; }
  local state=invalid; [ -s "$outjson" ] && state=$(run_state "$outjson" 2>/dev/null || echo invalid)
  [ "$state" = invalid ] && [ "$rc" = 0 ] && rc=2
  if [ "$state" = ok ] && [ "$rc" = 0 ]; then
    append_cpu_csv "$outjson" "$ROOT/research/cpu_results.csv" "$EXP" "$CMD-$MODE" \
      || printf 'bench_v2.sh: csv append failed (raw JSON kept at %s)\n' "$outjson" >&2
  else log "csv: skipped ($state, rc=$rc)"; fi
  [ "$JSON" = 1 ] || [ "$BRIEF" = 1 ] || log "json=$outjson raw=$RAW next='bash research/bench/bench_v2.sh ab --candidate <json-dir>'"
  return "$rc"
}
cmd_ab() {
  log "ab: primary=$PRIMARY direction=$DIRECTION min-improvement=${MIN_IMPROV}% blocks=$PAIRS drift=$DRIFT"
  if [ "$DRY" = 1 ]; then
    resolve_sides
    log "ab: dry baseline=[$BCMD] candidate=[$CCMD] cap=${CAP}s pairs=$PAIRS"
    bash "$HERE/cpu_ab.sh" --pairs "$PAIRS" --dry-run-order || return $?
    log "ab: plan is A B B A per block; pair i = i-th A vs i-th B in run order"
    return 0
  fi
  new_raw ab
  local vargs=(--primary "$PRIMARY" --direction "$DIRECTION" --min-improvement-pct "$MIN_IMPROV"
               --drift-metrics "$DRIFT" --out "$RAW/verdict.json")
  local abargs rc abpid
  if [ -n "$BASE_ARG" ] && [ -n "$CAND_ARG" ] && is_run_set "$BASE_ARG" && is_run_set "$CAND_ARG"; then
    log "ab: file mode baseline=$BASE_ARG candidate=$CAND_ARG"
    if [ -n "$TERRAIN$SEED$PLAYERS$TICKS$BASE_CMD$CAND_CMD$BASE_BIN$CAND_BIN" ] || [ ${#EXTRA[@]} -gt 0 ] \
       || [ "$MODE_SET$PAIRS_SET$CAP_SET$NO_LOCK$WAIT_LOCK" != 00000 ]; then
      die 64 "ab file mode runs no benchmark: --mode/--terrain/--seed/--players/--ticks/--pairs/--cap/--no-lock/--wait/EXTRA/--*-cmd/--*-bin need exec mode"
    fi
    abargs=(--baseline "$BASE_ARG" --candidate "$CAND_ARG" "${vargs[@]}")
  else
    if { [ -n "$BASE_ARG" ] && is_run_set "$BASE_ARG"; } || { [ -n "$CAND_ARG" ] && is_run_set "$CAND_ARG"; }; then
      die 64 "ab: JSON run sets cannot mix with executables/commands (give both or neither)"
    fi
    resolve_sides
    acquire_lock
    [ "$BBUILD$CBUILD" != 00 ] && check_build
    log "ab: exec baseline=[$BCMD] candidate=[$CCMD]"
    abargs=(--pairs "$PAIRS" --out-dir "$RAW/ab-runs" --baseline-cmd "$BCMD" --candidate-cmd "$CCMD" "${vargs[@]}")
  fi
  if [ "$JSON" = 1 ] || [ "$BRIEF" = 1 ]; then timeout --signal=INT --kill-after=5 "$CAP" bash "$HERE/cpu_ab.sh" "${abargs[@]}" >"$RAW/ab.log" 2>&1 &
  else timeout --signal=INT --kill-after=5 "$CAP" bash "$HERE/cpu_ab.sh" "${abargs[@]}" & fi
  abpid=$!; trap 'kill "$abpid" 2>/dev/null' INT TERM; wait "$abpid"; rc=$?; trap - INT TERM; [ "$rc" = 143 ] && rc=130
  cap_exit "$rc" ab "$CAP" "$RAW"
  [ -n "$OUT" ] && [ -f "$RAW/verdict.json" ] && { cp "$RAW/verdict.json" "$OUT" 2>/dev/null || log "out: copy failed: $OUT"; }
  if [ "$JSON" = 1 ]; then
    if [ -f "$RAW/verdict.json" ]; then
      python3 -c 'import json,sys; print(json.dumps(json.load(open(sys.argv[1])),separators=(",",":")))' "$RAW/verdict.json"
    else
      tail -n 20 "$RAW/ab.log" >&2; python3 -c 'import json,sys; print(json.dumps({"error":"no verdict","raw":sys.argv[1]}))' "$RAW"
    fi
  elif [ "$BRIEF" = 1 ]; then if [ -f "$RAW/verdict.json" ]; then python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));c=d.get("cv") or {};print("ab verdict=%s exit=%s primary=%s improvement=%s%% cv_pass=%s json=%s"%(d.get("verdict"),d.get("exit_code"),d.get("primary_metric"),d.get("improvement_pct"),c.get("pass"),sys.argv[1]))' "$RAW/verdict.json"; else tail -n 20 "$RAW/ab.log" >&2; fi
  else
    if [ -f "$RAW/verdict.json" ]; then log "ab: verdict=$RAW/verdict.json raw=$RAW"; else log "ab: no verdict (rc=$rc) raw=$RAW"; fi
  fi
  return "$rc"
}
if [ "$SELF_TEST" = 1 ]; then self_test; exit $?; fi
if [ "$EXPLAIN" = 1 ]; then explain; exit 0; fi
if [ "$DRY" = 1 ] && [ "$CMD" != ab ]; then
  printf '%q %s --out <raw>/run.json\n' "$BIN" "$(exec_wargs)"
  printf 'cap=%ss raw=research/runs-cpu/bench-v2/%s/...\n' "$CAP" "$EXP"
  exit 0
fi
if [ "$(cat /sys/devices/system/cpu/cpu0/cpufreq/scaling_governor 2>/dev/null || true)" = powersave ]; then
  echo "bench_v2.sh: WARNING CPU governor is powersave; run research/bench/host_prep.sh --apply before timing evidence" >&2
fi
[ "$CMD" = ab ] && { cmd_ab; exit $?; }
cmd_run
