#!/usr/bin/env bash
# Fixture tests for scripts/check_pr_size.sh (including one-time design bootstrap).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
GATE="$ROOT/scripts/check_pr_size.sh"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/pr-size-selftest.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
cd "$TMP"

git init -q
git config user.email test@example.com
git config user.name test
write_lines() { # file count text
  mkdir -p "$(dirname "$1")"
  for _ in $(seq 1 "$2"); do printf '%s\n' "$3"; done > "$1"
}
reset_base() { git reset -q --hard BASE; git clean -fdq; }
OUT=""
RC=0
run_gate() {
  set +e
  OUT=$(PR_SIZE_DESIGN_CAP="${DESIGN_CAP:-25000}" bash "$GATE" "$@" 2>&1)
  RC=$?
  set -e
}
expect_pass() { # label needle
  if [ "$RC" -ne 0 ]; then echo "FAIL $1: expected pass (rc=$RC)"; echo "$OUT"; exit 1; fi
  grep -qF -- "$2" <<<"$OUT" || { echo "FAIL $1: missing '$2'"; echo "$OUT"; exit 1; }
}
expect_fail() { # label needle
  if [ "$RC" -eq 0 ]; then echo "FAIL $1: expected fail"; echo "$OUT"; exit 1; fi
  grep -qF -- "$2" <<<"$OUT" || { echo "FAIL $1: missing '$2'"; echo "$OUT"; exit 1; }
}
expect_no() { # label text
  ! grep -qF -- "$2" <<<"$OUT" || { echo "FAIL $1: unexpected '$2'"; echo "$OUT"; exit 1; }
}

write_lines web/foo.js 25 "const a=1;"
echo base > README.md
git add -A && git commit -qm base
git tag BASE
BASE=$(git rev-parse HEAD)

# 1) One-time design bootstrap is excluded when BASE has no design/ tree.
write_lines design/playable/js/a.js 600 "const a=1;"
git add -A && git commit -qm design
run_gate "$BASE" HEAD
expect_pass "design-bootstrap-excluded" "excluded one-time design bootstrap code LOC = 600 across 1 files (cap 25000)"
expect_pass "design-bootstrap-total" "total changed code LOC = 0"
reset_base

# 2) Bootstrap cap fails when design code LOC exceeds PR_SIZE_DESIGN_CAP.
write_lines design/a.js 10 "const a=1;"
git add -A && git commit -qm design-cap
DESIGN_CAP=5 run_gate "$BASE" HEAD
expect_fail "design-bootstrap-cap" "FAILED design bootstrap cap exceeded (10 > 5)"
reset_base

# 3) Normal web code >500 fails and <=500 passes.
write_lines web/big.js 501 "const a=1;"
git add -A && git commit -qm web-big
run_gate "$BASE" HEAD
expect_fail "web-big" "total changed code LOC = 501"
reset_base
write_lines web/small.js 20 "const a=1;"
git add -A && git commit -qm web-small
run_gate "$BASE" HEAD
expect_pass "web-small" "total changed code LOC = 20"
reset_base

# 4) Moving a web file into design/ counts at the non-design endpoint (no waiver).
mkdir -p design
git mv web/foo.js design/foo.js
printf '%s\n' "const extra=2;" >> design/foo.js
git add -A && git commit -qm web-to-design
run_gate "$BASE" HEAD
expect_pass "web-to-design-count" "total changed code LOC = 1"
expect_no "web-to-design-not-excluded" "excluded one-time design bootstrap"
reset_base

# 5) Once BASE contains design/, design/ changes are counted by the normal gate.
write_lines design/a.js 1 "const seed=1;"
git add -A && git commit -qm design-base
DBASE=$(git rev-parse HEAD)
write_lines design/big.js 501 "const a=1;"
git add -A && git commit -qm design-after-import
run_gate "$DBASE" HEAD
expect_fail "design-after-import" "total changed code LOC = 501"
expect_no "design-after-import-not-excluded" "excluded one-time design bootstrap"

echo "check_pr_size_selftest: OK"
