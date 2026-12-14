#!/usr/bin/env bash
# Parameter sweep: each line of the sweep file is "label|ENV=val ENV=val|extra run.sh args".
# usage: sweep.sh <sweep-file>   (run.sh args like --count/--secs may be appended after --)
set -uo pipefail
FILE=$1; shift
while IFS='|' read -r label envs rest; do
  [ -z "$label" ] && continue
  case "$label" in \#*) continue;; esac
  echo "=== $label ($envs)"
  env $envs bash research/bench/run.sh --label "$label" $rest "$@" || echo "RUN FAILED: $label"
done < "$FILE"
