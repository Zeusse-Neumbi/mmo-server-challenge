#!/usr/bin/env bash
# Modularity gate: every git-tracked .rs/.js/.mjs/.py/.sh/.css/.html file must be <= 500 lines.
# Legacy oversized files may be listed in .file-size-allowlist (one path per line,
# '#' comments allowed). The gate FAILS if an allowlisted file is deleted or has
# shrunk to <= 500 lines -- remove its entry in that PR so the allowlist only ever
# shrinks as refactors land.
set -uo pipefail

cd "$(dirname "$0")/.." || exit 1
LIMIT=500
ALLOWLIST=".file-size-allowlist"
fail=0

declare -A allowed=()
if [ -f "$ALLOWLIST" ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%%#*}"
    line="${line#"${line%%[![:space:]]*}"}"
    line="${line%"${line##*[![:space:]]}"}"
    [ -z "$line" ] && continue
    allowed["$line"]=1
  done < "$ALLOWLIST"
fi

scan() {
  local file="$file_path"
  case "$file" in
    target/*|*/target/*|node_modules/*|*/node_modules/*) return ;;
  esac
  local lines
  lines=$(wc -l < "$file" 2>/dev/null | tr -d ' ')
  [ -z "$lines" ] && lines=0
  if [ -n "${allowed[$file]:-}" ]; then
    if [ "$lines" -le "$LIMIT" ]; then
      echo "STALE ALLOWLIST: $file is now $lines lines (<= $LIMIT) -- remove it from $ALLOWLIST"
      seen["$file"]=1
      fail=1
    else
      seen["$file"]=1
    fi
  elif [ "$lines" -gt "$LIMIT" ]; then
    echo "OVERSIZED: $file has $lines lines (> $LIMIT) -- split it or (legacy only) allowlist it"
    fail=1
  fi
}

declare -A seen=()
while IFS= read -r file_path; do
  [ -z "$file_path" ] && continue
  file_path="$file_path" scan
done <<EOF
$(git ls-files -- '*.rs' '*.js' '*.mjs' '*.py' '*.sh' '*.css' '*.html' 2>/dev/null)
EOF

for path in "${!allowed[@]}"; do
  if [ -z "${seen[$path]:-}" ]; then
    echo "STALE ALLOWLIST: $path not found among tracked files -- remove it from $ALLOWLIST"
    fail=1
  fi
done

if [ "$fail" -ne 0 ]; then
  echo "check_file_limits: FAILED (limit $LIMIT lines/file)"
  exit 1
fi
echo "check_file_limits: OK (all tracked source files <= $LIMIT lines, or explicitly allowlisted)"
