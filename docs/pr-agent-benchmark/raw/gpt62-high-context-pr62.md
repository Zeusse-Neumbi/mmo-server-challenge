## PR-Agent shadow review 🔍

Here are some key observations to aid the review process:

<table>
<tr><td>⏱️&nbsp;<strong>Estimated effort to review</strong>: 4 🔵🔵🔵🔵⚪</td></tr>
<tr><td>🧪&nbsp;<strong>PR contains tests</strong></td></tr>
<tr><td>🔒&nbsp;<strong>No security concerns identified</strong></td></tr>
<tr><td>⚡&nbsp;<strong>Recommended focus areas for review</strong><br><br>

<strong>Failed Runs (confidence: 10)</strong><br>Blocking: If a benchmark prints valid JSON and then exits nonzero, the Python scorer recovers that JSON from the log and can return `PASS`. A failed command must produce `INCONCLUSIVE` regardless of what it wrote. Stop scoring on a nonzero exit and include the failed run in the verdict.

<details><summary>Suggested fix</summary>

```text
if ! bash -c "$CMD" > "$OUT.log" 2>&1; then
  printf '{"verdict":"INCONCLUSIVE","exit_code":2,"errors":["benchmark command failed: block %s side %s run %s"]}\n' "$BLOCK" "$SIDE" "$IDX"
  exit 2
fi
```

</details>

<strong>Stale Results (confidence: 10)</strong><br>Blocking: Reusing `--out-dir` after a file-writing run and switching to commands that print JSON to stdout silently scores the old files. The reader prefers the existing `.json` over the fresh log, so a rerun can report `PASS` using measurements from a different binary. Use a fresh run directory or refuse to score an existing output path.

<details><summary>Suggested fix</summary>

```text
OUT="$OUTDIR/block${BLOCK}-${SIDE}${IDX}.json"
if [ -e "$OUT" ] || [ -L "$OUT" ]; then
  printf '{"verdict":"INCONCLUSIVE","exit_code":2,"errors":["output already exists: block %s side %s run %s; choose a fresh --out-dir"]}\n' "$BLOCK" "$SIDE" "$IDX"
  exit 2
fi
```

</details>

<strong>Skipped Gates (confidence: 10)</strong><br>Blocking: One candidate run with a missing `total_tick_ms_p50` disables the default guard and moves CV to the primary metric. A fanout improvement can therefore pass even when every reported candidate total tick is 6% slower. An incomplete traffic metric can likewise hide drift. Treat partially reported gate metrics as `INCONCLUSIVE`; keep allowing metrics that are absent from every run for benchmark formats that do not emit them.

<details><summary>Suggested fix</summary>

```text
complete = sorted(k for k in keys
                  if base and cand and all(num(r.get(k)) is not None for r in base + cand))
gated = set(cfg["drift_metrics"]) - set(cfg.get("allow_drift_metrics", []))
gated.update(k for k in (cfg.get("cv_metric"), cfg.get("guard_metric")) if k and k != "none")
if not cfg.get("cv_metric") or cfg.get("guard_metric") is None:
    gated.add("total_tick_ms_p50")
for k in sorted(gated - set(complete)):
    if any(k in r for r in base + cand):
        errors.append(f"gate metric {k!r} missing/non-numeric on one or more runs")
metrics = {}
```

</details>

<strong>Marginal Wins (confidence: 9)</strong><br>Blocking: The runner always accepts two improved signs out of three. With baseline ticks of `100, 100, 100` and candidate ticks of `94.99, 94.99, 100`, it returns `PASS` on a 5.01% median gain, although the v4 gate requires three improved signs for a marginal result. Make the stricter sign requirement configurable at pre-registration and enforce it for marginal results before emitting `PASS`.

<strong>Nonfinite Thresholds (confidence: 10)</strong><br>Blocking: `--min-improvement-pct nan` is accepted, and the comparison against `NaN` is always false. Three consistent 1% improvements can then return `PASS` instead of failing the primary gate; the verdict also contains a nonstandard JSON `NaN` value. Reject nonfinite thresholds as usage errors before scoring.

<details><summary>Suggested fix</summary>

```text
args = p.parse_args(argv)
for name in ("min_improvement_pct", "cv_max_pct", "guard_max_regression_pct", "drift_pct"):
    value = getattr(args, name)
    if value is not None and not math.isfinite(value):
        p.error(f"--{name.replace('_', '-')} must be finite")
```

</details>

<strong>Dry-Run Execution (confidence: 10)</strong><br>Minor: Adding `--dry-run` to an exec-mode command still launches every benchmark. The wrapper forwards the flag only after the commands finish, even though the CLI says dry-run runs nothing. Reject `--dry-run` in exec mode and direct users to `--dry-run-order`.

<details><summary>Suggested fix</summary>

```text
--dry-run) echo "cpu_ab.sh: --dry-run is file-mode only; use --dry-run-order for exec mode" >&2; exit 64 ;;
```

</details>

</td></tr>
</table>
