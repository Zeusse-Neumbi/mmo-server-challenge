#!/usr/bin/env bash
# CPU A/B verdict runner (E1.4): ABBA-interleaved baseline/candidate CPU
# bench runs -> deterministic PASS / NO-WIN / INCONCLUSIVE verdict JSON.
# Verdict logic lives in cpu_verdict.py (metric-agnostic: bench_fanout,
# bench_tx, and future JSON keys all work); this script adds execution.
#
# File mode (dry-run against saved JSONs; runs nothing):
#   cpu_ab.sh --baseline A.json... --candidate B.json... [--out verdict.json]
#             [--primary KEY --direction lower|higher --min-improvement-pct 5]
#             [--governor performance|powersave] [--cv-max-pct N]
#             [--guard-metric KEY|none] [--drift-metrics a,b] [--dry-run]
#   Baseline/candidate args may be files, dirs (*.json inside), or globs;
#   pairing is by index (pass files in run order). Nearest example:
#   cpu_ab.sh --baseline research/runs-cpu/0280-a/*.json \
#             --candidate research/runs-cpu/0280-b/*.json --out verdict.json
# Exec mode (interleaves A B B A per block; each block = 2 matched pairs):
#   cpu_ab.sh --baseline-cmd CMD --candidate-cmd CMD [--pairs 3]
#             [--out-dir DIR] [--order-log FILE] [verdict flags as above]
#             [--dry-run-order]     # print A B B A... plan, execute nothing
#   CMD runs via `bash -c` with env CPU_AB_SIDE (A|B), CPU_AB_INDEX
#   (per-side 1..), CPU_AB_BLOCK, CPU_AB_OUT (JSON path to write; or print
#   the bench JSON line to stdout and it is recovered from the log).
#   Example (real bench_fanout, runs beside cpu_bench.sh rows):
#     cpu_ab.sh --pairs 3 --out-dir research/runs-cpu/0280-ab \
#       --baseline-cmd 'taskset -c 0-3 ./target/release/examples/bench_fanout --players 20000 --workers 4 --terrain <same> --seed 42 --ticks 700 --warmup 40 --scenario converge --mode pack --json > "$CPU_AB_OUT"' \
#       --candidate-cmd '<same command on the candidate binary>'
# Self-test (fixtures in a temp dir; nothing written to research/runs):
#   cpu_ab.sh --self-test
# Exit codes: PASS 0, NO-WIN 1, INCONCLUSIVE 2, usage 64.
# env: CPU_AB_GOVERNOR=performance|powersave (CV limit 3%|5%, see METHOD.md).
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PY="$HERE/cpu_verdict.py"

# No exec/self-test flags: pure file mode, delegate verbatim.
case " $* " in
  *" --baseline-cmd "*|*" --candidate-cmd "*|*" --pairs "*|*" --order-log "*|*" --out-dir "*|*" --dry-run-order "*|*" --self-test "*)
    ;;
  *) exec python3 "$PY" "$@" ;;
esac

BASE_CMD=""; CAND_CMD=""; BLOCKS=3; OUTDIR=""; ORDER_LOG=""; DRY_ORDER=0
PASS_ARGS=()
usage() { echo "usage: cpu_ab.sh --self-test | --baseline-cmd CMD --candidate-cmd CMD [--pairs N] [--dry-run-order] [verdict flags] | --baseline FILES... --candidate FILES... [verdict flags]" >&2; exit 64; }
while [ $# -gt 0 ]; do case "$1" in
  --self-test) exec python3 "$PY" --self-test ;;
  --baseline-cmd) BASE_CMD=${2:?--baseline-cmd needs a value}; shift 2 ;;
  --candidate-cmd) CAND_CMD=${2:?--candidate-cmd needs a value}; shift 2 ;;
  --pairs|--blocks) BLOCKS=${2:?--pairs needs a value}; shift 2 ;;
  --out-dir) OUTDIR=${2:?--out-dir needs a value}; shift 2 ;;
  --order-log) ORDER_LOG=${2:?--order-log needs a value}; shift 2 ;;
  --dry-run-order) DRY_ORDER=1; shift ;;
  --primary|--direction|--min-improvement-pct|--min-pairs|--governor|--cv-max-pct|--cv-metric|--guard-metric|--guard-direction|--guard-max-regression-pct|--drift-metrics|--allow-drift-metrics|--drift-pct|--out|--baseline|--candidate)
    [ $# -ge 2 ] || usage; PASS_ARGS+=("$1" "$2"); shift 2 ;;
  --dry-run) PASS_ARGS+=(--dry-run); shift ;;
  *) echo "cpu_ab.sh: unknown arg $1" >&2; usage ;;
esac; done
case "$BLOCKS" in (*[!0-9]*|'') echo "cpu_ab.sh: --pairs must be a positive integer" >&2; exit 64 ;; esac
[ "$BLOCKS" -ge 1 ] || { echo "cpu_ab.sh: --pairs must be >= 1" >&2; exit 64; }

seq_plan() { # BLOCKS -> "A B B A A B B A ..."
  local n=0 s; while [ $n -lt "$BLOCKS" ]; do for s in A B B A; do printf '%s ' "$s"; done; n=$((n + 1)); done
}
if [ "$DRY_ORDER" = 1 ]; then
  echo "cpu_ab.sh dry-run order (--pairs $BLOCKS blocks, $((BLOCKS * 2)) matched pairs): $(seq_plan)"
  exit 0
fi
if [ -z "$BASE_CMD" ] || [ -z "$CAND_CMD" ]; then usage; fi
[ -n "$OUTDIR" ] || OUTDIR="research/runs-cpu/cpu-ab-$(date +%Y%m%d-%H%M%S)"
OUTDIR="$OUTDIR/$(date +%Y%m%d-%H%M%S)-$$"; mkdir -p "$OUTDIR"  # isolated per invocation: retries/concurrent runs cannot clobber evidence
echo "cpu_ab: run dir $OUTDIR"
export CPU_AB_ORDER_LOG="${ORDER_LOG:-${CPU_AB_ORDER_LOG:-/dev/null}}"

A_FILES=(); B_FILES=(); IDX_A=0; IDX_B=0
for BLOCK in $(seq 1 "$BLOCKS"); do
  for SIDE in A B B A; do
    if [ "$SIDE" = A ]; then IDX_A=$((IDX_A + 1)); IDX=$IDX_A; CMD=$BASE_CMD
    else IDX_B=$((IDX_B + 1)); IDX=$IDX_B; CMD=$CAND_CMD; fi
    OUT="$OUTDIR/block${BLOCK}-${SIDE}${IDX}.json"
    export CPU_AB_SIDE=$SIDE CPU_AB_INDEX=$IDX CPU_AB_BLOCK=$BLOCK CPU_AB_OUT=$OUT
    rm -f "$OUT"  # a reused --out-dir must never resurrect stale JSON over fresh stdout
    echo "cpu_ab: block $BLOCK/$BLOCKS side $SIDE run $IDX -> $OUT"
    if ! bash -c "$CMD" > "$OUT.log" 2>&1; then
      echo "cpu_ab: WARNING command failed (side $SIDE run $IDX); verdict will be INCONCLUSIVE unless JSON recovered from log" >&2
    fi
    if [ "$SIDE" = A ]; then A_FILES+=("$OUT"); else B_FILES+=("$OUT"); fi
  done
done

python3 "$PY" --baseline "${A_FILES[@]}" --candidate "${B_FILES[@]}" "${PASS_ARGS[@]}"
exit $?
