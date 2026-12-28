#!/usr/bin/env bash
# PR-size gate: changed code LOC (additions+deletions) in base...head must be <= LIMIT.
# Code: .rs .js .mjs .html .sh .py .css .toml .yml .yaml (Cargo.lock/*.md excluded).
# One-time standalone design bootstrap: when BASE has no design/ tree, diffs whose
# endpoints are both under design/ are excluded up to PR_SIZE_DESIGN_CAP design code
# LOC (default 25000). Once design/ exists on BASE, design/ changes count normally;
# moves into/out of design/ always count at the non-design endpoint.
# Mirror copies under submissions/openwater-zeusse-neumbi/ are excluded only when
# byte-identical (blob hash at HEAD) to the root path; a missing counterpart counts.
# Usage: check_pr_size.sh [--base REF] [--head REF] [--limit N]
#        check_pr_size.sh [BASE HEAD]   (positional, for fixtures/CI)
# Env overrides: PR_SIZE_BASE, PR_SIZE_HEAD, PR_SIZE_LIMIT, PR_SIZE_DESIGN_CAP.
# Defaults: origin/main, HEAD, 500, 25000.
set -uo pipefail

BASE="${PR_SIZE_BASE:-origin/main}"
HEAD_REF="${PR_SIZE_HEAD:-HEAD}"
LIMIT="${PR_SIZE_LIMIT:-500}"
DESIGN_CAP="${PR_SIZE_DESIGN_CAP:-25000}"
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
case "$DESIGN_CAP" in (*[!0-9]*|'') echo "check_pr_size: invalid design cap: $DESIGN_CAP" >&2; exit 2 ;; esac

ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 2
for ref in "$BASE" "$HEAD_REF"; do
  git rev-parse --verify -q "${ref}^{commit}" >/dev/null 2>&1 || {
    echo "check_pr_size: cannot resolve ref: $ref (fetch full history, e.g. fetch-depth: 0)" >&2; exit 2; }
done

is_code() { case "$1" in *.rs|*.js|*.mjs|*.html|*.sh|*.py|*.css|*.toml|*.yml|*.yaml) return 0 ;; *) return 1 ;; esac; }
is_design_asset() { case "$1" in design/*) return 0 ;; *) return 1 ;; esac; }

identical() { # $1=mirror path $2=root path; 0 iff byte-identical
  local m_obj r_obj
  m_obj="$(git rev-parse -q --verify "${HEAD_REF}:$1" 2>/dev/null | head -1)"
  r_obj="$(git rev-parse -q --verify "${HEAD_REF}:$2" 2>/dev/null | head -1)"
  # HEAD blobs are authoritative: equal -> identical; unequal or either missing -> counts.
  if [ -n "$m_obj" ] && [ -n "$r_obj" ]; then [ "$m_obj" = "$r_obj" ]; return $?; fi
  return 1
}

total=0
design_total=0
design_files=0
design_import=0
if ! git cat-file -e "${BASE}:design" 2>/dev/null; then design_import=1; fi
echo "check_pr_size: diff $BASE...$HEAD_REF (limit $LIMIT changed code LOC)"
# --text: extension (not PR-supplied .gitattributes) decides text-vs-binary.
DIFF="$(git -c core.quotePath=false diff --numstat -M --text "$BASE...$HEAD_REF")" || {
  echo "check_pr_size: git diff $BASE...$HEAD_REF failed (no merge base?)" >&2; exit 2; }
while IFS=$'\t' read -r add del path || [ -n "$add" ]; do
  [ -z "${path:-}" ] && continue
  old_path=""
  case "$path" in
    *' => '*)
      # Rename forms: "old => new" or "dir/{old => new}.ext" -> keep both endpoints.
      case "$path" in
        *'{'*'}'*)
          lb='{'; rb='}'
          pre="${path%%$lb*}"; rest="${path#*$lb}"; suf="${rest#*$rb}"
          inner="${rest%%$rb*}"
          old_path="${pre}${inner%% => *}${suf}"; path="${pre}${inner##* => }${suf}" ;;
        *) old_path="${path%% => *}"; path="${path##* => }" ;;
      esac ;;
  esac
  case "$path" in *Cargo.lock) continue ;; esac
  is_code "$path" || continue
  if [ "$add" = "-" ] || [ "$del" = "-" ]; then
    # Binary-attributed code: count +/- lines inside hunks of the --text patch.
    # Literal pathspecs (filenames may start ':'); renames need both endpoints.
    if [ -n "$old_path" ] && [ "$old_path" != "$path" ]; then
      patch="$(git diff -M --text "$BASE...$HEAD_REF" -- ":(literal)$old_path" ":(literal)$path")"
    else
      patch="$(git diff -M --text "$BASE...$HEAD_REF" -- ":(literal)$path")"
    fi
    read -r add del <<EOF2
$(printf '%s\n' "$patch" | awk '/^@@ /{h=1;next} /^diff --git /{h=0} h && /^\+/{a++} h && /^-/{d++} END{print a+0, d+0}')
EOF2
  fi
  if [ "$design_import" = 1 ] && is_design_asset "$path" && { [ -z "$old_path" ] || is_design_asset "$old_path"; }; then
    n=$((add + del)); design_total=$((design_total + n)); design_files=$((design_files + 1))
    echo "  excluded design bootstrap asset: $path (+$add/-$del)"
    continue
  fi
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

cap_failed=0
if [ "$design_files" -gt 0 ]; then
  echo "check_pr_size: excluded one-time design bootstrap code LOC = $design_total across $design_files files (cap $DESIGN_CAP)"
  if [ "$design_total" -gt "$DESIGN_CAP" ]; then
    echo "check_pr_size: FAILED design bootstrap cap exceeded ($design_total > $DESIGN_CAP)" >&2
    cap_failed=1
  fi
fi
echo "check_pr_size: total changed code LOC = $total (limit $LIMIT)"
if [ "$total" -gt "$LIMIT" ]; then
  echo "check_pr_size: FAILED ($total > $LIMIT) -- split this PR into smaller leaf issues/PRs"
  exit 1
fi
if [ "$cap_failed" -ne 0 ]; then exit 1; fi
echo "check_pr_size: OK ($total <= $LIMIT)"
