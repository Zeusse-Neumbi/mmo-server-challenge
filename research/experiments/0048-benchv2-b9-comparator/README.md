# 0048 — Bench v2 B9: server-log vs bench calibration comparator

**Status:** kept (tooling; benchmark N/A — this leaf runs no engine benchmark)
**Source:** own, leaf issue [#88](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/88)
(Bench v2 B9, Epic #79); plan `research/plans/07-bench-v2/README.md` §5,
`02-workload-and-calibration.md` §4, `03-cli-ux-and-profiles.md` §5.2,
`04-execution-gates.md` B9.
**Bottleneck:** bench fidelity/governance — local and official numbers were
compared by eye across different definitions (pack vs full fanout, payload vs
wire, offline modeled vs real late). B9 needs one analyzer with explicit
support flags and pre-registered tolerances before any workload tuning.

## Hypothesis (pre-registered from issue #88 / plan §4.3 before running)

A single stdlib-only analyzer that parses official 5 s server report lines and
bench schema v3 JSON with the same window definitions will (a) reproduce every
documented edge case in fixture-driven self-tests (valid/malformed/missing
fields, online=0, large ints, multiple files, pack-vs-full warning, seeds,
missing fields, malformed JSON, multi-file directory), (b) emit deterministic
normalized output with explicit `comparable`/`unmatched`/`official-missing`/
`modeled-vs-real`/`relative` support flags, and (c) score the pre-registered
ratio ranges (fanout 1.15–1.50 target 1.30, bytes 1.50–2.10 target 1.80) as
pass/warn/fail. It must never claim local absolutes equal official numbers.

## Independent variable

New `research/bench/compare_bench_log.py` (468 lines) and its fixture runner
`research/bench/compare_bench_log_selftest.py` (30 lines), plus JSON and
server-log fixtures under `research/bench/testdata/` (498 code LOC total). No
production or engine code touched. Server fixtures use `.txt` because the
repository root `.gitignore` ignores `*.log`; the tool accepts any explicit file
path, and only directory expansion filters on `*.log`. The tool accepts:

- server logs (`*.log` files/dirs/globs) with the production report line
  `tick N | online N | avg sim …ms grid …ms fanout …ms | worst …ms | late N |
  out … MB/s (N B/player/s) | conns +N -N slow-kicks N udp-tx-drops N`
  (`crates/server/src/game/mod.rs:425`). Non-report lines are ignored and
  counted; missing fields are counted per field; `online=0` windows are kept
  but excluded from population anchors; Python ints keep u64/large values.
- bench v3 JSON objects/files/dirs/globs (multiple seeds/periods), with
  aliases for plan-documented names (`fanout_full_ms_*`, `fanout_pack_ms_*`,
  `sim_ms_*`, `grid_ms_*`, payload/wire bytes, `window5s_*`, `late_ticks_total`,
  `seeds`/`seed`, `periods`). Every JSON-object line of a log file is accepted
  (non-object lines are ignored). Missing fields become warnings, not crashes.

## Held constant

Official reference definitions: window = one 5 s report line; steady = median
of population windows; peak = max window; payload bytes = server `buf.len`
(`B/player/s`), wire bytes kept separate (server log has none); ratios =
peak/steady of the same statistic. Local bench values are medians across runs
(per-run ratios first, then median, matching M0 exp 0031). Tolerance ranges are
the plan §4.3 pre-registered values, with a 10% relative warn band outside each
range. No governor/CV applies: this leaf makes no timing measurements.

## Commands

```bash
python3 -m py_compile research/bench/compare_bench_log.py research/bench/compare_bench_log_selftest.py
python3 research/bench/compare_bench_log.py --self-test          # 33/33 (runner in compare_bench_log_selftest.py)
# Baseline calibration (pack-only M0 fixture vs official-shaped log fixture):
python3 research/bench/compare_bench_log.py \
  --server-log research/bench/testdata/server/hold19k-sample.txt \
  --bench-json research/bench/testdata/calibration/m0-pack.json \
  --check-tolerance --allow-unmatched --json /tmp/opencode/b9-baseline.json
bash scripts/check_file_limits.sh
bash scripts/check_pr_size.sh --base origin/main --head HEAD
```

## Acceptance criteria (from issue #88, written before the runs)

1. Fixture tests: valid/malformed/missing log lines, online=0, large ints,
   multiple files; bench v3 fixtures for pack/full warnings, seeds/periods,
   window arrays, missing fields, malformed JSON, directory input; tolerance
   pass/warn/fail.
2. Deterministic output and documented exit codes (report 0, tolerance
   PASS 0 / FAIL 1 / WARN 2, no data 2, usage 64).
3. Pack-only local fanout explicitly flagged as not comparable to production
   server `fanout`; `--allow-unmatched` downgrades it to a reported skip.
4. Baseline calibration report vs official v3 19k with offsets, tolerances and
   the pack-vs-official caveat; never claims absolute equality.
5. Stdlib/Python 3 only; `py_compile`, file limits, PR size ≤500 code LOC.

## Results

Self-test (`python3 research/bench/compare_bench_log.py --self-test`, exit 0,
fixtures in `research/bench/testdata/selftest.json`):

```
self-test server-calibration-sample: ok
self-test server-edge-malformed-missing-online0-large: ok
self-test bench-pack-unmatched: ok
self-test bench-pack-no-mode-unmatched: ok
self-test bench-full-supported-seeds: ok
self-test bench-missing-fields: ok
self-test bench-window-arrays: ok
self-test bench-window-partial-median-closed-only: ok
self-test bench-b2-schema-pack: ok
self-test bench-b2-real-schema-pack: ok
self-test bench-closed-count-zero: ok
self-test bench-dir-isolated-malformed: ok
self-test bench-log-line-json: ok
self-test bench-no-runs: ok
self-test bench-per-tick-only-non-comparable: ok
self-test bench-wrong-types: ok
self-test bench-all-invalid-inconclusive: ok
self-test tolerance-no-official-windows-inconclusive: ok
self-test server-unreadable-file: ok
self-test server-multifile: ok
self-test server-dir-expansion: ok
self-test server-glob-expansion: ok
self-test server-utf8-invalid-bytes: ok
self-test tolerance-pass: ok
self-test tolerance-warn-pack-unmatched: ok
self-test tolerance-input-error-warn: ok
self-test tolerance-warn-pack-allowed: ok
self-test tolerance-warn-band: ok
self-test baseline-m0-pack-warn: ok
self-test tolerance-fail: ok
self-test usage-error: ok
self-test json-file-output: ok
self-test deterministic: ok
self-test: 33/33 passed
```

Fixture mechanics (pack-only M0 fixture vs the official-shaped 6-window log
fixture; the log fixture mirrors exp 0025 values but is **synthetic**, not the
official raw log):

```
== official server log == windows=6 population=6 online0=0 ignored=0 malformed=0
fanout ms steady=36.55 peak=47.3 worst=53.8 | payload B/p/s steady=57947.5 peak=105844 | late total=75 max/window=63
== bench v3 == runs=1 used=1 modes=['pack'] gate_scope=['local-cpu'] seeds=['42'] periods=[] governors=[] workers=[]
steady={'fanout_ms': {'n': 1, 'median': 29.1, 'min': 29.1, 'max': 29.1}, 'payload_bytes_per_player_s': {'n': 1, 'median': 112341.0, 'min': 112341.0, 'max': 112341.0}, 'wire_bytes_per_player_s': None, 'sim_ms': None, 'grid_ms': None} peak={'fanout_ms': {'n': 1, 'median': 38.84, 'min': 38.84, 'max': 38.84}, 'payload_bytes_per_player_s': {'n': 1, 'median': 186037.0, 'min': 186037.0, 'max': 186037.0}} ratios={'fanout': {'n': 1, 'median': 1.334708, 'min': 1.334708, 'max': 1.334708}, 'bytes': {'n': 1, 'median': 1.656003, 'min': 1.656003, 'max': 1.656003}} late={'total': {'n': 1, 'median': 8.0, 'min': 8.0, 'max': 8.0}, 'per_window_max': {'n': 1, 'median': 5.0, 'min': 5.0, 'max': 5.0}}
WARN: pack-only: local fanout_pack_ms excludes send_tick/Tx/flush_workers; official `fanout` includes send/flush
== comparison (local vs official) ==
metric                                      local     official     offset   offset%  support
bytes_ratio                                  1.66         1.83      -0.17     -9.34  comparable
fanout_peak_ms                              38.84        47.30      -8.46    -17.89  unmatched
fanout_ratio                                 1.33         1.29       0.04      3.14  unmatched
fanout_steady_ms                            29.10        36.55      -7.45    -20.38  unmatched
grid_ms                                         -         0.51          -         -  missing
late_per_window_max                          5.00        63.00     -58.00    -92.06  modeled-vs-real
late_total                                   8.00        75.00     -67.00    -89.33  modeled-vs-real
payload_peak_bytes_per_player_s         186037.00    105844.00   80193.00     75.77  comparable
payload_steady_bytes_per_player_s       112341.00     57947.50   54393.50     93.87  comparable
sim_ms                                          -         1.32          -         -  missing
wire_bytes_per_player_s                         -            -          -         -  missing
worst_fanout_ms                                 -        53.80          -         -  relative
== tolerance (plan 02 SS4.3) ==
fanout_ratio     value=1.334708 target=1.3 range=[1.15, 1.5] SKIP (unmatched allowed (--allow-unmatched))
bytes_ratio      value=1.656003 target=1.8 range=[1.5, 2.1] PASS
VERDICT: WARN (exit 2)
```

Without `--allow-unmatched` the same inputs give `fanout_ratio … WARN
(unsupported comparison: pack-only …)`. With `--allow-unmatched` the check is
SKIPped but a SKIP still blocks overall PASS, so both give
`VERDICT: WARN (exit 2)`. The full-send fixture (`bench/full.json`) gives
`fanout_ratio 1.285714 PASS`, `bytes_ratio 1.766667 PASS`, `VERDICT: PASS
(exit 0)`, `wire_bytes_per_player_s` support `official-missing`, and a
`worst_fanout_ms` row marked `relative` (fanout-phase max vs official whole-tick
worst; real B2 artifacts carry `total_tick_ms_max` and are comparable).

### B2 schema v3 compatibility (merged, `origin/main` @ 4c83733)

The merged B2 emitter (`crates/server/examples/bench_v2/metrics.rs`) was built
and run for this branch:
`cargo run --release --features bench --example bench_v2 -- --profile smoke --json --out ...`
(2000 players, 100 ticks, pack mode, 4 cores). Its real output is committed as
`research/bench/testdata/bench/b2-real-smoke.json` and covered by the
`bench-real-b2-smoke` self-test. The emitted envelope is `schema`, `bench`, `mode`,
`profile`, `status`, `valid`, `invalid_reason`, `gate_scope`, `screening`,
`workload_version`, `calibration`, `host{cpu,cores,logical,governor,freq_mhz,
load1,temp_c,kernel}`, workers/senders/active_threads/core_budget/
topology_limited, workload (players/ticks/warmup/scenario/seed/seeds/periods/
terrain/git_sha/build_flags), phase percentiles (`sim/grid/fanout_pack/
fanout_full/flush/total` + `scan/pack/send_worker_ms`),
`avg/peak_payload_bytes_per_player_s`, `avg/peak_wire_bytes_per_player_s`,
dgrams/neighbors/enters/leaves, segments/payload/wire totals,
send/drop/backpressure fields, late/window scalars + arrays, RSS, allocs (null
in B2) and rusage.

Differences from the plan assumptions handled by the comparator:

- **Pack mode emits `fanout_full_ms_*` as null and `fanout_pack_ms_*` for the
  pack phases.** Support classification keys off `mode`/`gate_scope`
  (`pack-local`), so a pack run is `unmatched`; a pack metric or window array is
  never treated as full-send.
- Actual payload names are `avg_payload_bytes_per_player_s` /
  `peak_payload_bytes_per_player_s` (aliased); wire is reported steady-only
  (`avg_wire_bytes_per_player_s`) because the official log has no wire metric.
- `window5s_*` arrays may lack `window5s_closed_count`/`window5s_partial_last`;
  `closed_count` (including 0) is authoritative, otherwise when
  `window5s_count` matches the array length the trailing flush window is
  excluded per the exp 0031 convention. Steady/peak use only closed windows; the
  emitter `window5s_mean_*_median` scalars are ignored because they can include
  the trailing partial window.
- `host.governor` and `workers` are summarized; `core_budget` and host `cores`
  are parsed into each run record but are not part of the aggregate summary.
  `periods` may be a scalar (B2 emits `1`).

Fixtures: `b2-pack.json` is a synthetic shape mirror (`bench-b2-schema-pack`),
and `b2-real-smoke.json` is the real merged-emitter artifact
(`bench-real-b2-smoke`). B7 (#86) is still unmerged, so full-send fields and the
real-bot workload cannot yet be verified end-to-end.

### Baseline calibration: local M0 vs official v3 19k

Anchors below are the executable fixture values produced by the baseline command
(local `m0-pack.json`, official-shaped `hold19k-sample.txt` mirroring exp **0025**
19k / `HOTSPOT_SEED 684978865` / c6in.2xlarge). Plan-documented values
(`02-workload-and-calibration.md` §1, M0 exp **0031**) are shown in parentheses
for reference only and are not mixed into the offsets; every offset is
`local − official` from the same fixture pair. Numbering note: the task brief
mentioned "M0/exp 0041", but on `origin` at branch-off exp 0041 is
`0041-e4-1-terrain-nav` (a different experiment); M0 is exp 0031 in the plan.

| Anchor | Local M0 fixture | Official fixture | Offset | Offset % |
|---|---:|---:|---:|---:|
| steady fanout (ms, window median) | 29.1 | 36.55 (plan 35–37) | −7.45 | −20.4% |
| peak 5 s-window mean fanout (ms) | 38.84 | 47.3 | −8.46 | −17.9% |
| peak/steady fanout ratio | 1.334 | 1.294 (plan 1.33) | +0.040 | +3.1% |
| peak/steady payload bytes ratio | 1.656 | 1.827 (plan 1.8) | −0.171 | −9.3% |
| peak payload (B/player/s) | 186,037 | 105,844 | +80,193 | +75.8% |
| steady payload (B/player/s) | 112,341 | 57,947.5 | +54,393.5 | +93.9% |
| late ticks total | 8 | 75 (plan 213) | −67 | — |
| late ticks max / 5 s window | 5 | 63 | −58 | — |
| worst tick fanout (ms) | N/A (no M0 worst anchor; 86.31 single-tick diagnostic only) | 53.8 | not compared | — |

Interpretation: **ratios are close** (fanout within the pre-registered range;
bytes ratio 8% low but inside 1.5–2.1), while **absolute payload is strongly
over-concentrated** (~1.75–1.9× official) and **modeled late is far below**
official. This is exactly the plan's "local is not an official forecast"
finding: the comparator must be used for ratio/shape calibration, not absolute
score prediction.

### Tolerance policy (pre-registered, plan §4.3)

| Check | Target | Range | M0 value | State |
|---|---:|---|---:|---|
| peak/steady fanout ratio | 1.30 | 1.15–1.50 | 1.334 | PASS (numeric); SKIP/WARN because pack-only vs official fanout |
| peak/steady payload bytes ratio | 1.80 | 1.50–2.10 | 1.656 | PASS |
| Absolute fanout / bytes / late offsets | not forced | report only | table above | informational |

Exit policy: report mode 0 unless there is no data or an explicit input is
unreadable/malformed → 2, usage → 64. `--check-tolerance` returns 0 only when
every check PASSes with both local and official values, 1 FAIL, and 2 for
WARN/SKIP/INCONCLUSIVE or an input error; the printed/JSON verdict always matches
the exit code. Inputs are never modified (`--json OUT` is the only write).

### Unsupported / caveat flags

- **Pack-only fanout:** local `fanout_pack_ms` excludes `send_tick`/Tx/
  `flush_workers`; the official `fanout` includes them. Absolute fanout and the
  fanout ratio are `unmatched` (allowed only with `--allow-unmatched`).
- **Wire bytes:** the official 5 s line has payload `B/player/s` only; wire
  (IP+UDP headers) is `official-missing` and must come from iptables/derived
  evidence.
- **Late ticks:** offline modeled late vs official real late is
  `modeled-vs-real`; absolute counts are not comparable (plan §5/B10).
- **Phase offsets:** `sim`/`grid` share names but not tick population/topology;
  `relative` only.
- **Phase shares:** `scan/pack/send/flush/sim/grid *_worker_ms` p50 values are
  normalized to shares of their sum and emitted as `phase_shares`; they are
  local-only (`relative`) because the official 5 s line has no phase breakdown.
- **Workload:** synthetic v2 workload vs real `tide-bot`; `gate_scope` is
  `local-cpu`, never `official-calibrated`.

## Bottleneck addressed / mechanism

Before B9, calibration lived in prose tables in the plan, with no executable
definition of steady/peak, no support flags, and no tolerance scoring. The
comparator now owns those definitions, keeps payload and wire separate,
refuses to compare pack-only fanout as production fanout, and reports offsets
instead of forcing equality. Next bottleneck: the workload itself (B7/B8) must
be tuned with pre-registered experiments against these ratios.

## Benchmarks / CSV

**N/A for this leaf** — no engine benchmark was run, so there are no
`research/cpu_results.csv` rows (adding synthetic fixture rows would corrupt the
durable record; same policy as exp 0028). Raw dirs: none. Governor/CV/host:
not applicable (deterministic parser fixtures only; fixture invocation ran on
the local i7-1165G7/powersave laptop, but no timing is claimed).
`cargo test --release`/clippy/oracle/`tide-bot check`: N/A (no Rust, server or
production behavior touched). Verification is `py_compile`, the 33-case
self-test, file limits and PR size.

## Verdict

**kept as tooling evidence, #88 not closed** — the tool records the M0-vs-official
baseline honestly: ratios roughly match, absolutes do not, pack-only fanout is
explicitly unsupported, and tolerance scoring is deterministic. It is not yet
the B9 gate: B7 (#86) is still unmerged, so full-send fields and the real-bot
workload are unverified end-to-end, and the official log fixture is synthetic
rather than the real 19k artifact. B2 (#81) is merged on main and was
re-verified against a real `bench_v2` smoke artifact (`b2-real-smoke.json`).
Keep #88 open until B7 lands and the official artifact is compared; do not cite
tolerance PASS downstream before then.

**Rollback:** revert this PR — removes `compare_bench_log.py`, its fixtures and
this evidence; bench schema v3 JSON stays valid and no engine/production
behavior changes.
