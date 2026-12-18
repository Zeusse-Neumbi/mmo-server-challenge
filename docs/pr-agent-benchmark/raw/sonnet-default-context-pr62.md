## PR-Agent shadow review 🔍

Here are some key observations to aid the review process:

<table>
<tr><td>⏱️&nbsp;<strong>Estimated effort to review</strong>: 3 🔵🔵🔵⚪⚪</td></tr>
<tr><td>🧪&nbsp;<strong>PR contains tests</strong></td></tr>
<tr><td>🔒&nbsp;<strong>No security concerns identified</strong></td></tr>
<tr><td>⚡&nbsp;<strong>Recommended focus areas for review</strong><br><br>

<strong>Stale/failed-run data can yield a false verdict (confidence: 7)</strong><br>In exec mode, `$OUT` is never removed before a run, and a non-zero command exit only prints a warning. Two failure paths follow. (1) With an explicit `--out-dir` that is reused (the documented `research/runs-cpu/<exp>-ab` pattern), a candidate command that now fails leaves the previous invocation's `$OUT` JSON in place. `cpu_verdict.py` reads that stale file as a valid run, so a broken candidate can be scored PASS from old data. (2) A command that writes partial JSON and then exits non-zero is still scored. The README claims failing commands give INCONCLUSIVE, but that only holds when `$OUT` is empty or missing. Remove stale outputs first and replace the output of a failed run with a marker that lacks the primary metric, which forces INCONCLUSIVE.

<details><summary>Suggested fix</summary>

```text
OUT="$OUTDIR/block${BLOCK}-${SIDE}${IDX}.json"
export CPU_AB_SIDE=$SIDE CPU_AB_INDEX=$IDX CPU_AB_BLOCK=$BLOCK CPU_AB_OUT=$OUT
echo "cpu_ab: block $BLOCK/$BLOCKS side $SIDE run $IDX -> $OUT"
rm -f "$OUT" "$OUT.log"
if ! bash -c "$CMD" > "$OUT.log" 2>&1; then
  echo "cpu_ab: WARNING command failed (side $SIDE run $IDX); marking run invalid" >&2
  printf '{"cpu_ab_command_failed":true}\n' > "$OUT"
fi
```

</details>

</td></tr>
</table>
