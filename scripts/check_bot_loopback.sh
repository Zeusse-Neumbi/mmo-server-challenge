#!/usr/bin/env bash
# One-command Tier-2 real tide-bot loopback validator (4-core host default:
# server on cores 0-1, bot on cores 2-3). Builds/uses target/$PROFILE, starts
# tide-server with HOTSPOT_SEED, waits for the UDP port, runs tide-bot, and
# prints a concise summary. Propagates tide-bot's exact exit code.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODE="check"; COUNT=""; COUNT_SET=0; SECS=""; SECS_SET=0
TERRAIN="data/archipelago_terrain.txt"; SEED="42"; PORT="7100"
PROFILE="fast"; SERVER_CORES="0-1"; BOT_CORES="2-3"
SKIP_BUILD=0; EXTRA_SERVER_ARGS=""
SERVER_PID=""; LOG_DIR=""

usage() {
  cat <<'EOF'
usage: bash scripts/check_bot_loopback.sh [options]

Tier-2 real tide-bot loopback validator (default: check, 200 bots, 60 s).

options:
  --mode check|hold        bot mode (default check)
  --count N                players (default 200 check, 6000 hold)
  --secs S                 judged seconds (default 60 check, 90 hold)
  --terrain PATH           terrain map (default data/archipelago_terrain.txt)
  --seed N                 server/bot seed (default 42)
  --port N                 first UDP/TCP port (default 7100)
  --profile fast|release   cargo build profile (default fast)
  --server-cores SPEC      taskset cores for server (default 0-1)
  --bot-cores SPEC         taskset cores for bot (default 2-3)
  --skip-build             reuse existing target/$PROFILE binaries
  --extra-server-args "..." extra arguments passed to tide-server
  -h, --help               show this help
EOF
}
die() { echo "check_bot_loopback: $*" >&2; exit 64; }
fail() { echo "check_bot_loopback: $*" >&2; exit 1; }
need() { [ "$#" -ge 2 ] || die "missing value for $1"; }
positive_int() {
  case "$1" in ''|*[!0-9]*) return 1 ;; esac
  [ "$((10#$1))" -gt 0 ]
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --mode) need "$@"; MODE=$2; shift 2 ;;
    --count) need "$@"; COUNT=$2; COUNT_SET=1; shift 2 ;;
    --secs) need "$@"; SECS=$2; SECS_SET=1; shift 2 ;;
    --terrain) need "$@"; TERRAIN=$2; shift 2 ;;
    --seed) need "$@"; SEED=$2; shift 2 ;;
    --port) need "$@"; PORT=$2; shift 2 ;;
    --profile) need "$@"; PROFILE=$2; shift 2 ;;
    --server-cores) need "$@"; SERVER_CORES=$2; shift 2 ;;
    --bot-cores) need "$@"; BOT_CORES=$2; shift 2 ;;
    --skip-build) SKIP_BUILD=1; shift ;;
    --extra-server-args) need "$@"; EXTRA_SERVER_ARGS=$2; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown argument: $1 (try --help)" ;;
  esac
done

case "$MODE" in
  check) DEF_COUNT=200; DEF_SECS=60 ;;
  hold) DEF_COUNT=6000; DEF_SECS=90 ;;
  *) die "--mode must be check|hold (got: $MODE)" ;;
esac
[ "$COUNT_SET" = 1 ] || COUNT=$DEF_COUNT
[ "$SECS_SET" = 1 ] || SECS=$DEF_SECS
case "$PROFILE" in fast|release) ;; *) die "--profile must be fast|release (got: $PROFILE)" ;; esac
positive_int "$PORT" || die "--port must be a positive integer (got: $PORT)"
positive_int "$COUNT" || die "--count must be a positive integer (got: $COUNT)"
positive_int "$SECS" || die "--secs must be a positive integer (got: $SECS)"
case "$SEED" in ''|*[!0-9]*) die "--seed must be a non-negative integer (got: $SEED)" ;; esac
[ "$((10#$PORT))" -le 65535 ] || die "--port must be <= 65535 (got: $PORT)"
PORT=$((10#$PORT)); COUNT=$((10#$COUNT)); SECS=$((10#$SECS)); SEED=$((10#$SEED))
if [ "$MODE" = check ] && { [ "$COUNT" -lt 200 ] || [ "$SECS" -lt 60 ]; }; then
  [ "$COUNT" -lt 200 ] && COUNT=200
  [ "$SECS" -lt 60 ] && SECS=60
  echo "check_bot_loopback: warning: check needs >=200 players and >=60 s for USE odds/hotspot checks; using count=$COUNT secs=$SECS" >&2
fi

cd "$ROOT" || fail "cannot cd to repo root: $ROOT"
[ -f "$TERRAIN" ] || fail "terrain not found: $TERRAIN"

SERVER_BIN="$ROOT/target/$PROFILE/tide-server"
BOT_BIN="$ROOT/target/$PROFILE/tide-bot"
if [ "$SKIP_BUILD" = 0 ]; then
  echo "check_bot_loopback: cargo build --profile $PROFILE -p tide-server -p tide-bot"
  (cd "$ROOT" && cargo build --profile "$PROFILE" -p tide-server -p tide-bot) || fail "cargo build failed"
fi
[ -x "$SERVER_BIN" ] || fail "missing executable server binary: $SERVER_BIN"
[ -x "$BOT_BIN" ] || fail "missing executable bot binary: $BOT_BIN"

HAS_TASKSET=0
if command -v taskset >/dev/null 2>&1; then
  HAS_TASKSET=1
else
  echo "check_bot_loopback: warning: taskset not available; server and bot will run unpinned" >&2
fi

LOG_DIR=$(mktemp -d "${TMPDIR:-/tmp}/tide-loopback.XXXXXX") || fail "mktemp failed"
SERVER_LOG="$LOG_DIR/server.log"
BOT_LOG="$LOG_DIR/bot.log"

cleanup() {
  local rc=$?
  trap - EXIT INT TERM
  if [ -n "$SERVER_PID" ] && kill -0 "$SERVER_PID" 2>/dev/null; then
    kill "$SERVER_PID" 2>/dev/null || true
    for _ in 1 2 3 4 5 6 7 8 9 10; do
      kill -0 "$SERVER_PID" 2>/dev/null || break
      sleep 0.1
    done
    if kill -0 "$SERVER_PID" 2>/dev/null; then kill -9 "$SERVER_PID" 2>/dev/null || true; fi
    wait "$SERVER_PID" 2>/dev/null || true
  fi
  if [ "$rc" -ne 0 ] && [ -n "$LOG_DIR" ] && [ -s "$SERVER_LOG" ]; then
    echo "--- server log tail (last 20 lines) ---" >&2
    tail -n 20 "$SERVER_LOG" >&2 || true
  fi
  [ -n "$LOG_DIR" ] && rm -rf "$LOG_DIR"
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

EXTRA_ARGS=()
if [ -n "$EXTRA_SERVER_ARGS" ]; then
  read -r -a EXTRA_ARGS <<< "$EXTRA_SERVER_ARGS"
fi

if [ "$HAS_TASKSET" = 1 ]; then
  HOTSPOT_SEED="$SEED" taskset -c "$SERVER_CORES" "$SERVER_BIN" \
    --port "$PORT" --terrain "$TERRAIN" --transport udp "${EXTRA_ARGS[@]}" \
    >"$SERVER_LOG" 2>&1 &
else
  HOTSPOT_SEED="$SEED" "$SERVER_BIN" \
    --port "$PORT" --terrain "$TERRAIN" --transport udp "${EXTRA_ARGS[@]}" \
    >"$SERVER_LOG" 2>&1 &
fi
SERVER_PID=$!

BOUND=0
if command -v ss >/dev/null 2>&1; then
  for _ in $(seq 1 20); do
    kill -0 "$SERVER_PID" 2>/dev/null || fail "tide-server exited before binding UDP port $PORT"
    if ss -uln 2>/dev/null | grep -q ":$PORT "; then BOUND=1; break; fi
    sleep 1
  done
else
  sleep 1
  kill -0 "$SERVER_PID" 2>/dev/null && BOUND=1
fi
[ "$BOUND" = 1 ] || fail "tide-server did not bind UDP port $PORT within 20s"

BOT_ARGS=(--port "$PORT" --seed "$SEED" --transport udp --terrain "$TERRAIN"
          --mode "$MODE" --count "$COUNT" --secs "$SECS")
echo "check_bot_loopback: mode=$MODE count=$COUNT secs=$SECS seed=$SEED port=$PORT profile=$PROFILE"
if [ "$HAS_TASKSET" = 1 ]; then
  taskset -c "$BOT_CORES" "$BOT_BIN" "${BOT_ARGS[@]}" 2>&1 | tee "$BOT_LOG"
else
  "$BOT_BIN" "${BOT_ARGS[@]}" 2>&1 | tee "$BOT_LOG"
fi
BOT_RC=${PIPESTATUS[0]}

RESULT="PASS"; [ "$BOT_RC" -eq 0 ] || RESULT="FAIL"
USE_LATE=$(grep -E 'USE answered (late|in 2 ticks)' "$BOT_LOG" | tail -n 1 | sed 's/^[[:space:]]*//' || true)
TICK=$(grep -E 'tick jitter|tick timing' "$BOT_LOG" | tail -n 1 | sed 's/^[[:space:]]*//' || true)
VIS=$(grep -E '[[:space:]](vis|visibility) ' "$BOT_LOG" | tail -n 1 | sed 's/^[[:space:]]*//' || true)
BPS=$(grep -E 'bytes/player/s|B/p/s' "$BOT_LOG" | tail -n 1 | sed 's/^[[:space:]]*//' || true)

echo
echo "==================== loopback summary ===================="
echo "result: $RESULT (exit $BOT_RC) | mode=$MODE count=$COUNT secs=$SECS profile=$PROFILE"
[ -n "$USE_LATE" ] && echo "USE answered late: $USE_LATE"
echo "tick jitter: ${TICK:-n/a}"
echo "visibility: ${VIS:-n/a}"
[ -n "$BPS" ] && echo "B/p/s: $BPS"
echo "=========================================================="
exit "$BOT_RC"
