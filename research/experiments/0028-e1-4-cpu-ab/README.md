# 0028 — E1.4 CPU A/B verdict runner (`cpu_ab.sh` / `cpu_verdict.py`)

**Status:** kept (tooling; benchmark N/A — no engine change is gated by this PR)
**Source:** own, leaf issue #32 (Epic 1, `research/plans/06-v4-scale/01-benchmark-fidelity.md` E1.4)
**Bottleneck:** bench fidelity/governance — CPU decisions were eyeballed medians;
master plan §4.2 gates (≥5% primary, ≤2% guard regression, ±3% traffic,
CV <3%/<5%, sign consistency) need a mechanical verdict.

## Hypothesis (pre-registered from issue #32 before running)

A metric-agnostic runner that (a) interleaves `A B B A` execution, (b) computes
medians/ranges/per-pair signs, (c) enforces the §4.2 CV/guard/drift gates, and
(d) emits a deterministic `PASS`/`NO-WIN`/`INCONCLUSIVE` JSON + exit code will
reproduce the expected verdict on every golden fixture (pass, no-win, CV-warn,
byte-drift, guard-regression, bench_tx-shaped primary, malformed JSON, ABBA
exec order) and on a file-mode dry-run against saved JSONs, with no engine
benchmark required because this leaf changes no engine behaviour.

## Independent variable

New `research/bench/cpu_ab.sh` (exec/interleave wrapper) +
`research/bench/cpu_verdict.py` (verdict logic, metric-agnostic: any numeric
key of `bench_fanout`'s 41-key JSON, `bench_tx` JSON, or future E1.2 keys).
Docs: `research/METHOD.md` CPU A/B runner section. No production code touched.

## Held constant

Pre-registered defaults (master plan §4.2): primary `total_tick_ms_p50`,
lower-better, ≥5% median improvement, ≥3 pairs, signs ≥⌈2n/3⌉, guard
`total_tick_ms_p50` regression ≤2%, drift ±3% on
`avg_bytes_per_player_s`/`avg_neighbors`, CV sample-stdev/mean per side
<3% (`performance`) / <5% (`powersave`). Fixtures are synthetic JSON in a
temp dir (also a tiny exec-mode run of `printf` commands); nothing is written
to `research/runs*`. Numbering note: 0028 was the next unused experiment dir
at branching time (0026=E0.1, 0027=E1.3 merged). Concurrent E1.1 (#29) landed
during review as exp 0029 (its SESSION entry notes PR #62 claims 0028) — no
collision; this branch was rebased onto `5f63708` with only INDEX/SESSION
append conflicts (both entries kept), code unchanged. E1.1's new
`converge_tail_*` keys need no runner change: they enter the generic
per-metric table like the `future_5s_peak_ms` fixture key.

## Commands

```bash
bash -n research/bench/cpu_ab.sh
python3 -m py_compile research/bench/cpu_verdict.py
shellcheck research/bench/cpu_ab.sh
bash research/bench/cpu_ab.sh --self-test
bash research/bench/cpu_ab.sh --dry-run-order --pairs 3
# File-mode dry-run (synthetic saved JSONs under /tmp/opencode/cpu-ab-demo):
bash research/bench/cpu_ab.sh --dry-run \
  --baseline '/tmp/opencode/cpu-ab-demo/a/*.json' \
  --candidate '/tmp/opencode/cpu-ab-demo/b/*.json' \
  --out /tmp/opencode/cpu-ab-demo/verdict.json
# Exec mode (real benches): see research/METHOD.md "CPU A/B verdict runner".
bash scripts/check_pr_size.sh && bash scripts/check_file_limits.sh
```

## Acceptance criteria (from issue #32, written before the runs)

1. Fixture tests green: pass, fail/no-win, CV-warn, byte-drift (plus
   guard-regression, bench_tx-primary, malformed, ABBA exec order).
2. `bash -n`, `py_compile`, shellcheck clean; dry-run on saved JSONs matches
   expected verdict and is deterministic (byte-identical repeat output).
3. Malformed/missing/empty data → `INCONCLUSIVE` (exit 2), never a crash.
4. Docs list exact commands + verdict semantics; PR ≤500 changed code LOC.

## Results

Self-test (13/13, exit 0):

```
self-test pass: verdict=PASS exit=0 expected=PASS/0 ok
self-test no-win: verdict=NO-WIN exit=1 expected=NO-WIN/1 ok
self-test cv-warn(inconclusive): verdict=INCONCLUSIVE exit=2 expected=INCONCLUSIVE/2 ok
self-test byte-drift: verdict=NO-WIN exit=1 expected=NO-WIN/1 ok
self-test guard-regression: verdict=NO-WIN exit=1 expected=NO-WIN/1 ok
self-test partial-cv: verdict=INCONCLUSIVE exit=2 expected=INCONCLUSIVE/2 ok
self-test partial-guard: verdict=INCONCLUSIVE exit=2 expected=INCONCLUSIVE/2 ok
self-test partial-drift: verdict=INCONCLUSIVE exit=2 expected=INCONCLUSIVE/2 ok
self-test zero-baseline-drift: verdict=NO-WIN exit=1 expected=NO-WIN/1 ok
self-test bench_tx-primary: verdict=PASS exit=0 expected=PASS/0 ok
self-test malformed: verdict=INCONCLUSIVE exit=2 expected=INCONCLUSIVE/2 ok
self-test exec-abba: order='A\nB\nB\nA\n' rc=0 ok
self-test exec-stale-outdir: rc=1 expected=1 ok
self-test: 13/13 passed
```

The partial-evidence, zero-baseline-drift and stale-outdir cases were added
in CodeRabbit round 1 (4 majors + 1 minor, all fixed): a CV/guard/drift
metric present on some runs but missing on others is now INCONCLUSIVE
(absent from every run still skips, preserving bench_tx support), drift
off a zero baseline counts as drift, and exec mode deletes each run's
`$CPU_AB_OUT` before executing so a reused `--out-dir` cannot resurrect
stale JSON over fresh stdout measurements.
CodeRabbit round 2 (architecture minors, fixed):
exec mode now isolates each invocation in `<out-dir>/<timestamp>-<pid>/`
so retries/concurrent runs cannot clobber preserved evidence, and a drift
metric absent from every run emits an explicit waiver warning in the
verdict instead of silently skipping a possibly-required check.

Cases: pass = A `[100,102,101]` vs B `[90,91,92]` ms (+unknown future key
`future_5s_peak_ms`, which appears in the metric table); no-win = B no
better; CV-warn = A `[100,150,100]` (CV ≈24.7% > 5%) → INCONCLUSIVE;
byte-drift = passing primary but bytes +10% → NO-WIN with drift WARN;
guard = fanout −12% but `total_tick_ms_p50` +6% (>2%) → NO-WIN;
bench_tx shape = primary `tick_ms_p50` with no `total_tick_ms_p50` key;
malformed = one broken candidate JSON → INCONCLUSIVE; exec = trivial
`printf` commands through `cpu_ab.sh --pairs 1` logging side letters.

File-mode dry-run on saved JSONs (A/B above, `--dry-run`): `PASS`, exit 0,
improvement 9.90099%, CV baseline 0.990099% / candidate 1.098901%
(limit 5%, powersave), per-pair deltas `-10.0 / -10.784314 / -8.910891%`,
all signs improved. Repeating the command produced byte-identical stdout
(`diff` clean; verdict JSON is `sort_keys` + rounded floats, no timestamps).
Exec-mode edge checks (manual, /tmp only): stdout-printed bench JSON is
recovered → `PASS` (4 pairs from `--pairs 2`); commands exiting 3 → those
runs appear in `errors`, verdict `INCONCLUSIVE` exit 2 (initially crashed
on the empty-side metrics table — fixed by gating the complete-metric set
on both sides non-empty, then re-verified); missing files → exit 2;
usage errors → exit 64. `--dry-run-order --pairs 3` prints
`A B B A A B B A A B B A` (3 blocks = 6 matched pairs).

Benchmarks: **N/A for this leaf** — it gates no engine change, so no
`bench_fanout`/`bench_tx` A/B runs were made and there are no
`research/cpu_results.csv` rows (per issue checklist, fixtures + dry-run
are the evidence; adding synthetic fixture rows to the CSV would corrupt
the durable record). `cargo test`/clippy/oracle/`tide-bot check`: N/A
(no Rust or server behaviour touched; `bash -n`, `py_compile`, shellcheck,
self-test, and the size/file-limit gates are the verification).

## Verdict

**kept** — all acceptance criteria met. Later leaves register their primary
metric/threshold in their experiment README and call `cpu_ab.sh` (file mode
against `cpu_bench.sh`/`bench_tx` outputs, or exec mode with the bench
command) instead of eyeballing medians; `ab_compare.py` remains the
loopback/bot comparator.

**Rollback:** revert this PR — removes `cpu_ab.sh`/`cpu_verdict.py` and the
METHOD.md section; no engine behaviour to restore.
Next: E1.5 golden M0 can score its reps through this runner (CV gate on
`total_tick_ms_p50` anchors); E1.2's new keys need no runner change.
