# 0047 — Bench v2 B2: fast pack mode, schema v3, smoke/quick skeleton

**Status:** decided (pack bench + schema v3 skeleton kept; timings are screening, not a perf verdict)
**Source:** own idea — issue #81, `research/plans/07-bench-v2/` (README, `01-architecture.md` §4, `03-cli-ux-and-profiles.md`, `04-execution-gates.md` B2)
**Bottleneck:** B1 fan-out (shared hot-path CPU/AOI/packing) + missing production-exact, fast benchmark UX

## Hypothesis

A pack-mode benchmark that calls the B1 production fanout core (exact ≤64-viewer
work units) with a sink built on the production `Packer` reproduces the historical
`bench_fanout` content exactly (payload/wire bytes, datagrams, neighbors,
enters/leaves) on the same seed/players/scenario, while running `smoke` in ≪5 s
and a 20k `quick` screening window in ≪60 s and emitting a deterministic
schema-v3 JSON envelope. Pack mode measures only the pack path: fields that
belong to `send_tick`/Tx/`flush_workers` are reported as unmeasured, never as
pack numbers.

## Pre-registered gate (issue #81 / B2 contract, before runs)

1. **Content parity:** on seed 42, 2,000 players, 30 ticks, warmup 5, workers 4,
   Tidepool terrain, for `steady|transit|mixed|converge`, these historical JSON
   fields are *exactly equal*: `avg_bytes_per_player_s` (legacy wire) ↔
   `avg_wire_bytes_per_player_s`, `peak_bytes_per_player_s` ↔
   `peak_wire_bytes_per_player_s`, `avg/peak_dgrams_per_player_s`,
   `avg_neighbors`, `max_neighbors`, `enters_per_tick`, `leaves_per_tick`.
   Derived legacy payload `wire − 28·dgrams` ↔ `avg_payload_bytes_per_player_s`
   within float rounding (≤1e-5; the header term is the documented difference:
   legacy reports only wire, v3 reports payload and wire separately).
2. **Runtime caps:** `smoke` (2k×100) ≤5 s; `quick` (20k×120 screening, transit
   window after the converge jump) ≤60 s, target ≤45 s.
3. **Determinism:** content fields identical across repeated runs (0% CV).
4. **Tests/limits:** `cargo test --release --features bench`, clippy no new
   warnings, files ≤500 lines, PR ≤500 code LOC vs the B1 base branch.

## Implementation

`crates/server/examples/bench_v2/` (all files ≤500 lines):

- `main.rs` — CLI dispatch, deterministic world/workload loop (the workload
  orchestration is shared with legacy), timed tick `simulate` → `encode_and_grid`
  → `World::bench_fanout_with_sink`, per-tick metric capture, and a 1 s stderr
  progress cadence (`[profile] done/total ticks elapsed`).
- `cli.rs` — legacy-compatible `Args` (so the historical scenario module is
  reused verbatim) + fast profiles `smoke|quick|custom` (`quick` is 20k×120, a
  transit window: the converge jump needs ~600+ ticks to settle), validation,
  help, `--out` per-rep JSON and `--compare LEGACY_JSON`.
- `sink` (`sink.rs`) — `PackSink`: production `Packer` API (reliable frames,
  grid-order STATE spans via `StateOut`, bobbers, TICK_END) into a reusable
  buffer; counts payload/wire/segments/neighbors/enters/leaves, sampled
  scan/pack worker-ms, and the packer's refused reliable/unreliable units.
- `metrics.rs` — schema v3 JSON + concise human output. Percentiles, late/5 s
  window modeling and RSS/rusage are reused from the historical metrics module
  by path include (no copy); the v3 envelope is new. Pack mode emits
  `fanout_full_ms_*` as `null` (unmeasured, not pack), separates `timing_cv` /
  `timing_valid` from completion `valid`, and can compare a run against a
  legacy `bench_fanout` JSON (`--compare`).
- `crates/server/src/game/fanout.rs` — `#[cfg(feature = "bench")]` scan-timing
  hook on `FanSink` (default no-op; 19 added lines in this PR's diff). Normal
  builds compile it out; no production behavior change.

No scheduler, work-unit or packer logic is copied. `Packer` is the production
packer; the work units come from `build_work_units`.

## Legacy content parity

Commands (host `flock` held, `taskset -c 0-3`; each rep written under the
gitignored `research/runs-cpu/bench-v2/0047-b2-pack/parity/`):

```bash
flock /tmp/opencode/mmo-cpu-bench.lock bash -c '
taskset -c 0-3 ./target/release/examples/bench_fanout --players 2000 --workers 4 --seed 42 --ticks 30 --warmup 5 --scenario <sc> --mode pack --json > research/runs-cpu/bench-v2/0047-b2-pack/parity/legacy-<sc>.json
taskset -c 0-3 ./target/release/examples/bench_v2 --profile custom --players 2000 --workers 4 --seed 42 --ticks 30 --warmup 5 --scenario <sc> --mode pack --json --out research/runs-cpu/bench-v2/0047-b2-pack/parity/v2-<sc>.json --compare research/runs-cpu/bench-v2/0047-b2-pack/parity/legacy-<sc>.json'
```

| scenario | result | avg wire B/p/s | peak wire B/p/s | avg dgrams/p/s | peak dgrams/p/s | neighbors avg / max | enters / leaves per tick |
|---|---|---:|---:|---:|---:|---:|---:|
| steady | **PASS** | 13264.4 | 13434.8 | 24.644 | 24.77 | 42.264 / 393 | 1586.0 / 1585.13 |
| transit | **PASS** | 13826.6 | 35694.8 | 24.763 | 33.05 | 42.535 / 385 | 474.43 / 352.13 |
| mixed | **PASS** | 14636.5 | 35593.2 | 25.108 | 33.00 | 42.386 / 392 | 906.27 / 827.87 |
| converge | **PASS** | 11677.7 | 33091.5 | 23.759 | 30.66 | 34.778 / 357 | 488.0 / 226.77 |

All eight compared fields are bit-identical in every scenario. Derived payload
`wire − 28·dgrams` equals `avg_payload_bytes_per_player_s` to ≤1e-5 (float
rounding): steady 12574.350333 = 12574.350333; transit 13133.264324 vs
13133.264333; mixed 13933.499657 vs 13933.499667; converge 11012.470676 vs
11012.470667. Legacy's single byte number is wire (payload + 28 B IPv4/UDP per
datagram); v3 reports both.

## Smoke / quick timings

Host: i7-1165G7, 4 cores / 4 logical, `powersave`, load ≈2.5 (other agents'
builds were running), kernel 6.14.0-37-generic. Pinned `taskset -c 0-3`, host
`flock` held, no other bench/tx process. Raw JSON/stderr:
`research/runs-cpu/bench-v2/0047-b2-pack/final/` (gitignored).

| profile | workload | wall (reps) | total_tick_ms_p50 median [range] | timing CV | content CV |
|---|---|---|---:|---:|---:|
| `smoke` | mixed, 2k×100, warmup 10 | 0.26–0.38 s (3) | 2.01 ms [1.85–2.79] | 32–55% | **0.00%** |
| `quick` | converge-mix transit, 20k×120, warmup 20 | 7.10–8.78 s (3) | 51.71 ms [46.37–53.52] | 20–32% | **0.00%** |

Both caps pass (smoke ≪5 s, quick ≤8.78 s ≪60 s), but timing CV is well above
5% on this shared `powersave` host, so `timing_valid=false` while `valid=true`
(the run completed and content is deterministic). Timings are **screening only**,
not a performance verdict. The median, not the best rep, is quoted. Content
fields (wire/payload/dgrams/neighbors/enters/leaves) have 0% CV across reps.

**Correction (2026-12-21).** Earlier docs disagreed: this README and INDEX
quoted smoke 0.13–0.14 s and quick 3.28–5.57 s (6 reps); SESSION quoted smoke
0.26–0.29 s and quick 4.2–4.9 s. The raw JSONs behind those runs are gitignored
and are no longer present in this checkout, so which reps each range covered
cannot be verified; they are two samples of the same 120-tick workload taken at
different times on a bimodal, load-dependent host. The fresh 3-rep runs above
supersede both ranges. No old artifact was edited.

`quick` is intentionally labelled `screening_window:"transit"`: 120 ticks after
the jump is not settled convergence. A 700-tick convergence window was measured
in 3 reps at 38.2 / 54.6 / 70.8 s (median 54.6 s); the worst rep exceeds the 60 s
quick cap on this host, so `quick` stays at 120 ticks. Use
`--profile custom --ticks 700 --scenario converge` when a convergence window is
needed and the cap can be relaxed.

## Schema v3

`schema:3`, `bench:"bench_v2"`, `mode`, `profile`, `status`, `valid`,
`invalid_reason`, `gate_scope`, `screening`, `screening_window` (`transit` for a
converge run under 600 ticks, otherwise the scenario), `workload_version`,
`calibration`, `host{cpu,cores,logical,governor,freq_mhz,load1,temp_c,kernel}`,
workers/senders/active_threads/core_budget/topology_limited, workload fields,
phase percentiles (`sim/grid/fanout_pack/fanout_full/flush/total` +
`scan/pack/send_worker_ms`), payload vs wire B/p/s, dgrams, neighbors,
enters/leaves, segments/payload/wire totals, send/drop/backpressure fields, late/
window fields, RSS, allocs (null: counting allocator not wired in B2), rusage.
Fixture test: `metrics::tests::schema_v3_fixture_has_required_keys`.

Honesty fields:

- **`fanout_full_ms_*`, `flush_worker_ms_*` and `send_worker_ms_*` are `null`
  in pack mode**: pack mode has no `send_tick`, Tx queue or `flush_workers`, so
  there is no full-send number. Only full-send/B4 populates them. The
  downstream B9 comparator (a separate stack leaf, not part of this PR) must
  treat `null`/missing as unmeasured and never coerce them to 0; its pack path
  does so in its own branch. Downstream parsers should do the same.
- **`valid` means the run completed with well-formed content** (`status:"ok"`,
  `invalid_reason:null`), not that timings are stable. `timing_cv` is the
  within-run coefficient of variation of per-tick total time and `timing_valid`
  is `timing_cv <= 5%`; both are reported separately so a noisy host cannot
  silently claim a valid timing gate.
- **Packer truncation is counted, not hidden.** `pack_truncated` (unreliable
  content refused past the 255-segment cap) and `pack_truncated_rel` (reliable
  frames refused) come from the production `Packer`; `drops` is their sum in
  pack mode. The bench does not resend refused reliable frames (production
  would defer them), so they are counted as lost. Any non-zero value sets
  `valid:false`, `status:"invalid"` and `invalid_reason:"pack_truncated:N"`,
  and the process exits 2. Fixture test:
  `metrics::tests::truncation_marks_run_invalid`.
- `periods` is derived from `(warmup+ticks)` over the 1200-tick hotspot period;
  multi-period workload generation is B8.
- `--compare` exits 1 on any DIFF/MISSING field; `--out` and `--compare` must be
  different paths (exit 64 otherwise), so a run can never overwrite its own
  legacy baseline.
- `build_flags` is the **compile-time** `RUSTFLAGS` (`option_env!`), or `unset`;
  it is not read from the runtime environment.

## Artifacts, progress and legacy comparison

- **Progress:** stderr gets `[profile] done/total ticks elapsed` at most once a
  second (never stdout, so `--json` stays machine-readable).
- **Per-rep artifacts:** `--out PATH` writes the full schema-v3 JSON (it already
  carries host, git SHA, build flags and counters). Keep reps under the
  gitignored `research/runs-cpu/bench-v2/0047-b2-pack/<label>/<rep>.json`;
  stderr progress can be redirected next to them. There is no separate
  `--out-dir`; the wrapper/B11 owns directory layout and CSV rows.
- **Legacy comparison:** `--compare LEGACY_JSON` reads a historical
  `bench_fanout` JSON and prints PASS/DIFF/MISSING per shared content field on
  stderr (wire, peak wire, dgrams, neighbors, enters/leaves, and derived payload
  `wire − 28·dgrams` within 1e-5). Verified against a fresh legacy steady run:
  all nine comparisons PASS (same values as the parity table above).

## Tests / checks

- `cargo test --release` and `cargo test --release -p tide-server --features
  bench`: green; bench_v2 example 13 tests (schema fixture, CLI
  profile/override, truncation-invalid fixture, included scenario and
  window-model tests), bench_fanout 10, bench_tx 3, server lib tests incl.
  oracle tests.
- `cargo clippy --release -p tide-server --features bench --examples`: no new
  warning from `bench_v2` files or the new fanout hook (only pre-existing
  tide/tide-server warnings).
- `bash scripts/check_file_limits.sh`: OK.
- Shell/Python syntax: N/A (none touched).
- PR size: 499 changed code LOC vs `origin/main` after the B1 squash-merge
  (`scripts/check_pr_size.sh origin/main HEAD`, docs excluded), under the 500
  limit.
- Server-affecting: the only production-file change is the `cfg(feature =
  "bench")` timing hook; the normal server build is unchanged. This follow-up
  changed only the `bench_v2` example (no production code), so the retained
  conformance logs from the original run still apply; conformance was not
  re-run. Original result (pinned 0-1 server / 2-3 bot, host lock):
  - Tidepool `data/tidepool_terrain.txt`: **CONFORMANT**, 25/25 checks, 0
    violations, tick jitter p95 3 ms / p99 11 ms.
  - Openwater `submissions/openwater-zeusse-neumbi/terrain.txt`:
    **CONFORMANT**, 24/24 applicable (2-layer terrain: locked-layer check is
    N/A), 0 violations, tick jitter p95 3 ms / p99 6 ms.
  - Logs: `research/runs/0047/check-{tidepool,openwater}-{server,bot}.log`.
  - Fair-play audit: no gameplay, protocol, rules or submission files changed;
    the bot conformance run covers core behavior and terrain legality.
- `research/cpu_results.csv`: no rows added. Its header is the legacy
  `bench_fanout` schema-v2 column set; the schema-v3 fields do not map 1:1, and
  B11 owns the parser/CSV migration. Raw v3 JSON is retained under
  `research/runs-cpu/bench-v2/0047-b2-pack/`.

## Verdict

**kept.** Production-exact pack mode with exact legacy content parity on all
four scenarios, deterministic schema-v3 content, smoke/quick under their caps,
tests/clippy/file limits green. Timing CV on this host is too high for a perf
claim and is disclosed (`timing_valid=false`, `valid=true`); pack-only fields
are `null`/unmeasured, packer truncation would invalidate the run, and `quick`
is labelled a transit window. This leaf adds no production behavior change.
Rollback: revert the leaf PR (delete the example/evidence; legacy
`bench_fanout`/`bench_tx` and M0 files remain untouched and readable).
