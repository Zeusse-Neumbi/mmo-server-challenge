#!/usr/bin/env bash
# Mirror root code into submissions/openwater-zeusse-neumbi/: only git-tracked files under
# crates/{common,server,bridge}, data/, web/, tools/ (crates/bot excluded: the submission
# Cargo.toml omits it, unlike the root one). PRESERVED files below are never overwritten.
set -uo pipefail

MIRROR_PATHS=(crates/common crates/server crates/bridge data web tools)
PRESERVED=(Cargo.toml Cargo.lock run.sh build.sh setup.sh install.sh README.md terrain.txt data/terrain.txt .gitignore)
SUBMISSION_DIR="submissions/openwater-zeusse-neumbi"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SCRIPT="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"
SRC="${SYNC_SRC:-$ROOT}"
DST="${SYNC_DST:-$SRC/$SUBMISSION_DIR}"; DST="${DST%/}"

usage() {
  cat <<'EOF'
Usage: bash scripts/sync_submission.sh [--dry-run | --verify | --check-isolation [BASE] | --self-test | --help]
  (default)  mirror tracked files into the submission copy; remove stale mirrored files
  --dry-run  report MISSING/DIFFER/EXTRA drift without writing (report only; --verify gates)
  --verify   exit 1 on any drift, then run scripts/check_file_limits.sh
  --check-isolation [BASE]  exit 0 only if every change vs BASE...HEAD is under submissions/openwater-zeusse-neumbi/ (default origin/main)
  --self-test  non-mutating tests in a temp dir (never touches this repo)
Env overrides: SYNC_SRC, SYNC_DST.
Preserved submission files: Cargo.toml Cargo.lock run.sh build.sh setup.sh install.sh README.md terrain.txt data/terrain.txt .gitignore
EOF
}
is_preserved() {
  local f="$1" p
  for p in "${PRESERVED[@]}"; do [ "$f" = "$p" ] && return 0; done
  return 1
}

declare -A SRC_SET=() DST_SET=()
build_src_set() {
  SRC_SET=()
  local p f
  for p in "${MIRROR_PATHS[@]}"; do
    while IFS= read -r f; do
      [ -n "$f" ] || continue
      case "$f" in */target/*|*/node_modules/*) continue ;; esac
      SRC_SET["$f"]=1
    done < <(git -C "$SRC" ls-files --full-name -- "$p")
  done
}
build_dst_set() {
  DST_SET=()
  local p f rel
  for p in "${MIRROR_PATHS[@]}"; do
    [ -d "$DST/$p" ] || continue
    while IFS= read -r f; do
      rel="${f#$DST/}"
      case "$rel" in */target/*|*/node_modules/*) continue ;; esac
      DST_SET["$rel"]=1
    done < <(find "$DST/$p" -type f | sort)
  done
}
sorted_keys() { local -n _ref="$1"; printf '%s\n' "${!_ref[@]}" | sort; } # $1 = SRC_SET|DST_SET

drift_report() { # prints MISSING/DIFFER/EXTRA; rc 1 if any drift
  build_src_set; build_dst_set
  local rel n_same=0 n_missing=0 n_differ=0 n_extra=0
  while IFS= read -r rel; do
    [ -n "$rel" ] || continue
    if [ -z "${DST_SET[$rel]:-}" ]; then echo "MISSING $rel"; n_missing=$((n_missing + 1))
    elif cmp -s -- "$SRC/$rel" "$DST/$rel"; then n_same=$((n_same + 1))
    else echo "DIFFER $rel"; n_differ=$((n_differ + 1)); fi
  done < <(sorted_keys SRC_SET)
  while IFS= read -r rel; do
    [ -n "$rel" ] || continue
    [ -n "${SRC_SET[$rel]:-}" ] && continue
    is_preserved "$rel" && continue
    echo "EXTRA $rel (destination only)"; n_extra=$((n_extra + 1))
  done < <(sorted_keys DST_SET)
  echo "sync_submission: mirrored tracked=${#SRC_SET[@]} identical=$n_same missing=$n_missing differ=$n_differ extra=$n_extra"
  [ $((n_missing + n_differ + n_extra)) -eq 0 ]
}
do_sync() {
  build_src_set; build_dst_set
  local rel p copied=0 removed=0
  while IFS= read -r rel; do
    [ -n "$rel" ] || continue
    if [ -f "$DST/$rel" ] && cmp -s -- "$SRC/$rel" "$DST/$rel"; then continue; fi
    mkdir -p -- "$(dirname -- "$DST/$rel")"
    cp -p -- "$SRC/$rel" "$DST/$rel" && copied=$((copied + 1))
  done < <(sorted_keys SRC_SET)
  while IFS= read -r rel; do
    [ -n "$rel" ] || continue
    [ -n "${SRC_SET[$rel]:-}" ] && continue
    is_preserved "$rel" && continue
    rm -f -- "$DST/$rel" && removed=$((removed + 1)) && echo "REMOVE stale $rel"
  done < <(sorted_keys DST_SET)
  for p in "${MIRROR_PATHS[@]}"; do
    [ -d "$DST/$p" ] && find "$DST/$p" -type d -empty -delete 2>/dev/null
  done
  echo "sync_submission: copied/updated=$copied removed_stale=$removed preserved=[${PRESERVED[*]}]"
}

verify_mode() {
  local fail=0
  drift_report || { echo "sync_submission --verify: FAILED (drift above)"; fail=1; }
  if [ -f "$SRC/scripts/check_file_limits.sh" ]; then bash "$SRC/scripts/check_file_limits.sh" || fail=1
  else echo "check_file_limits: skipped (no scripts/check_file_limits.sh under SYNC_SRC)"; fi
  [ "$fail" -eq 0 ] && echo "sync_submission --verify: OK"
  return $fail
}

check_isolation() {
  local base="$1" f fail=0 changed
  changed="$(git -C "$SRC" diff --name-only "$base...HEAD")" || {
    echo "sync_submission --check-isolation: cannot diff $base...HEAD" >&2; return 2; }
  if [ -z "$changed" ]; then echo "sync_submission --check-isolation: no changes vs $base"; return 0; fi
  while IFS= read -r f; do
    case "$f" in
      "$SUBMISSION_DIR"/*) ;;
      *) echo "DISALLOWED (outside $SUBMISSION_DIR/): $f"; fail=1 ;;
    esac
  done <<< "$changed"
  [ "$fail" -eq 0 ] && echo "sync_submission --check-isolation: OK (all changes under $SUBMISSION_DIR/)"
  return $fail
}

ST_FAIL=0
st_check() { # $1=label $2=0(pass)/nonzero(fail)
  if [ "$2" -eq 0 ]; then echo "self-test PASS: $1"; else echo "self-test FAIL: $1"; ST_FAIL=1; fi
}
self_test() {
  SELFTEST_TMP="$(mktemp -d)"; trap 'rm -rf "$SELFTEST_TMP"' EXIT
  local t="$SELFTEST_TMP" p ok spec; local src="$t/src" dst="$t/dst"
  mkdir -p "$src/crates/common" "$src/crates/server" "$src/crates/bridge" "$src/crates/bot" \
           "$src/data" "$src/web" "$src/tools" "$dst/crates/server" "$dst/crates/common/old" "$dst/data"
  for spec in "crates/common/lib.rs common-v1" "crates/server/main.rs server-v1" \
              "crates/bridge/lib.rs bridge-v1" "crates/bot/bot.rs bot-v1" \
              "data/game.json data-v1" "web/app.js web-v1" "tools/tool.sh tool-v1"; do
    printf '%s\n' "${spec#* }" > "$src/${spec%% *}"
  done
  git init -q "$src" && git -C "$src" add -A
  printf 'junk\n' > "$src/crates/common/junk.txt" # untracked after add: must not sync
  for p in "${PRESERVED[@]}"; do printf 'preserve %s\n' "$p" > "$dst/$p"; done
  printf 'server v0\n' > "$dst/crates/server/main.rs"
  printf 'stale\n' > "$dst/crates/server/stale.rs"
  printf 'stale\n' > "$dst/crates/common/old/stale.rs"
  SYNC_SRC="$src" SYNC_DST="$dst" bash "$SCRIPT" --dry-run >"$t/out" 2>&1; st_check "dry-run exits 0" $?
  printf 'server v0\n' | cmp -s - "$dst/crates/server/main.rs"; st_check "dry-run does not modify files" $?
  [ -f "$dst/crates/server/stale.rs" ]; st_check "dry-run keeps stale file" $?
  SYNC_SRC="$src" SYNC_DST="$dst" bash "$SCRIPT" >"$t/out" 2>&1; st_check "sync exits 0" $?
  cmp -s "$src/crates/server/main.rs" "$dst/crates/server/main.rs"; st_check "sync updates differing mirrored file" $?
  ok=0; for p in crates/common/lib.rs crates/bridge/lib.rs data/game.json web/app.js tools/tool.sh; do cmp -s "$src/$p" "$dst/$p" || ok=1; done; st_check "sync copies all mirrored paths" $ok
  [ ! -e "$dst/crates/server/stale.rs" ] && [ ! -e "$dst/crates/common/old" ]; st_check "sync removes stale mirrored files/dirs" $?
  ok=0; for p in "${PRESERVED[@]}"; do printf 'preserve %s\n' "$p" | cmp -s - "$dst/$p" || ok=1; done; st_check "sync preserves submission-owned files" $ok
  printf 'preserve data/terrain.txt\n' | cmp -s - "$dst/data/terrain.txt"; st_check "sync preserves data/terrain.txt inside mirrored data/" $?
  [ ! -e "$dst/crates/bot" ] && [ ! -e "$dst/crates/common/junk.txt" ]; st_check "sync skips crates/bot and untracked junk" $?
  SYNC_SRC="$src" SYNC_DST="$dst" bash "$SCRIPT" --verify >"$t/out" 2>&1; st_check "verify exits 0 when matched" $?
  ! grep -q 'EXTRA data/terrain.txt' "$t/out"; st_check "verify does not flag preserved data/terrain.txt as EXTRA" $?
  printf 'corrupt\n' >> "$dst/web/app.js"
  SYNC_SRC="$src" SYNC_DST="$dst" bash "$SCRIPT" --verify >"$t/out" 2>&1; [ $? -eq 1 ]; st_check "verify exits 1 when a mirrored file differs" $?
  if [ "$ST_FAIL" -eq 0 ]; then echo "sync_submission --self-test: OK"; else echo "sync_submission --self-test: FAILED"; fi
  return $ST_FAIL
}
MODE=sync; BASE=origin/main
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) MODE=dry ;;
    --verify) MODE=verify ;;
    --check-isolation) MODE=iso; if [ $# -ge 2 ] && [ "${2#-}" = "$2" ]; then BASE="$2"; shift; fi ;;
    --self-test) MODE=test ;;
    -h|--help) usage; exit 0 ;;
    *) echo "sync_submission: unknown argument: $1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done
git -C "$SRC" rev-parse --is-inside-work-tree >/dev/null 2>&1 || {
  echo "sync_submission: SYNC_SRC is not a git work tree: $SRC" >&2; exit 2; }
case "$MODE" in
  sync) do_sync ;;
  dry) drift_report; echo "sync_submission --dry-run: no files changed" ;;
  verify) verify_mode; exit $? ;;
  iso) check_isolation "$BASE"; exit $? ;;
  test) self_test; exit $? ;;
esac
