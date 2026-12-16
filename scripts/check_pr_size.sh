#!/usr/bin/env bash
# PR-size gate: changed code LOC (additions+deletions) in base...head must be <= LIMIT.
# Code: .rs .js .mjs .html .sh .py .css .toml .yml .yaml (Cargo.lock/*.md excluded).
# Mirror copies under submissions/openwater-zeusse-neumbi/ are excluded only when
# byte-identical (blob hash at HEAD, else working-tree files) to the root path.
# Usage: check_pr_size.sh [--base REF] [--head REF] [--limit N]
#        check_pr_size.sh [BASE HEAD]   (positional, for fixtures/CI)
# Env overrides: PR_SIZE_BASE, PR_SIZE_HEAD, PR_SIZE_LIMIT. Defaults: origin/main, HEAD, 500.
set -uo pipefail

BASE="${PR_SIZE_BASE:-origin/main}"
HEAD_REF="${PR_SIZE_HEAD:-HEAD}"
LIMIT="${PR_SIZE_LIMIT:-500}"
while [ $# -gt 0 ]; do
  case "$1" in
    --base) BASE="${2:?--base needs a value}"; shift 2 ;;
    --head) HEAD_REF="${2:?--head needs a value}"; shift 2 ;;
    --limit) LIMIT="${2:?--limit needs a value}"; shift 2 ;;
    -h|--help) echo "Usage: $0 [--base REF] [--head REF] [--limit N] | [BASE HEAD]"; exit 0 ;;
    --*) echo "check_pr_size: unknown option: $1" >&2; exit 2 ;;
    *) if [ "${BASE_SET:-}" = 1 ]; then HEAD_REF="$1"; else BASE="$1"; BASE_SET=1; fi; shift ;;
  esac
done
case "$LIMIT" in (*[!0-9]*|'') echo "check_pr_size: invalid limit: $LIMIT" >&2; exit 2 ;; esac

ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 2
for ref in "$BASE" "$HEAD_REF"; do
  git rev-parse --verify -q "${ref}^{commit}" >/dev/null 2>&1 || {
    echo "check_pr_size: cannot resolve ref: $ref (fetch full history, e.g. fetch-depth: 0)" >&2; exit 2; }
done

is_code() { case "$1" in *.rs|*.js|*.mjs|*.html|*.sh|*.py|*.css|*.toml|*.yml|*.yaml) return 0 ;; *) return 1 ;; esac; }

identical() { # $1=mirror path $2=root path; 0 iff byte-identical
  local m_obj r_obj
  m_obj="$(git rev-parse -q --verify "${HEAD_REF}:$1" 2>/dev/null | head -1)"
  r_obj="$(git rev-parse -q --verify "${HEAD_REF}:$2" 2>/dev/null | head -1)"
  # Both blobs present at HEAD: their equality is authoritative (no WT override).
  if [ -n "$m_obj" ] && [ -n "$r_obj" ]; then [ "$m_obj" = "$r_obj" ]; return $?; fi
  # Fallback (e.g. uncommitted HEAD in local testing): compare working-tree files.
  if [ -f "$1" ] && [ -f "$2" ]; then
    if command -v sha256sum >/dev/null 2>&1; then
      [ "$(sha256sum "$1" | cut -d' ' -f1)" = "$(sha256sum "$2" | cut -d' ' -f1)" ]; return $?
    fi
    cmp -s "$1" "$2"; return $?
  fi
  return 1
}

total=0
echo "check_pr_size: diff $BASE...$HEAD_REF (limit $LIMIT changed code LOC)"
DIFF="$(git -c core.quotePath=false diff --numstat -M "$BASE...$HEAD_REF")" || {
  echo "check_pr_size: git diff $BASE...$HEAD_REF failed (no merge base?)" >&2; exit 2; }
while IFS=$'\t' read -r add del path || [ -n "$add" ]; do
  [ -z "${path:-}" ] && continue
  case "$path" in
    *' => '*)
      # Rename forms: "old => new" or "dir/{old => new}.ext" -> take the new path.
      case "$path" in
        *'{'*'}'*)
          lb='{'; rb='}'
          pre="${path%%$lb*}"; rest="${path#*$lb}"; suf="${rest#*$rb}"
          inner="${rest%%$rb*}"; path="${pre}${inner##* => }${suf}" ;;
        *) path="${path##* => }" ;;
      esac ;;
  esac
  [ "$add" = "-" ] && [ "$del" = "-" ] && continue # binary: no countable lines
  case "$path" in *Cargo.lock) continue ;; esac
  is_code "$path" || continue
  case "$path" in
    submissions/openwater-zeusse-neumbi/*)
      root_path="${path#submissions/openwater-zeusse-neumbi/}"
      if identical "$path" "$root_path"; then
        echo "  excluded mirror (identical): $path (+$add/-$del)"; continue
      fi ;;
  esac
  n=$((add + del)); total=$((total + n))
  echo "  +$add/-$del ($n) $path"
done <<EOF
$DIFF
EOF

echo "check_pr_size: total changed code LOC = $total (limit $LIMIT)"
if [ "$total" -gt "$LIMIT" ]; then
  echo "check_pr_size: FAILED ($total > $LIMIT) -- split this PR into smaller leaf issues/PRs"
  exit 1
fi
echo "check_pr_size: OK ($total <= $LIMIT)"
