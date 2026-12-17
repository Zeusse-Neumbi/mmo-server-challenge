# 0047 — Bench v2 B2: fast pack mode, schema v3, smoke/quick skeleton

**Status:** decided (pack bench + schema v3 skeleton kept; timings are screening, not a perf verdict)
**Source:** own idea — issue #81, `research/plans/07-bench-v2/` (README, `01-architecture.md` §4, `03-cli-ux-and-profiles.md`, `04-execution-gates.md` B2)
**Bottleneck:** B1 fan-out (shared hot-path CPU/AOI/packing) + missing production-exact, fast benchmark UX

## Hypothesis

A pack-mode benchmark that calls the B1 production fanout core (exact ≤64-viewer
work units) with a sink built on the production `Packer` reproduces the historical
`bench_fanout` content exactly (payload/wire bytes, datagrams, neighbors,
enters/leaves) on the same seed/players/scenario, while running `smoke` in ≪5 s
and a 20k `quick` converge screening window in ≪60 s and emitting a deterministic
schema-v3 JSON envelope.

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
2. **Runtime caps:** `smoke` (2k×100) ≤5 s; `quick` (20k×120 converge screening)
   ≤60 s, target ≤45 s.
3. **Determinism:** content fields identical across repeated runs (0% CV).
4. **Tests/limits:** `cargo test --release --features bench`, clippy no new
   warnings, files ≤500 lines, PR ≤500 code LOC vs the B1 base branch.

## Implementation

`crates/server/examples/bench_v2/` (all files ≤500 lines):

- `main.rs` — CLI dispatch, deterministic world/workload loop (the workload
  orchestration is shared with legacy), timed tick `simulate` → `encode_and_grid`
  → `World::bench_fanout_with_sink`, per-tick metric capture.
- `cli.rs` — legacy-compatible `Args` (so the historical scenario module is
  reused verbatim) + fast profiles `smoke|quick|custom`, validation, help.
- `sink.rs` — `PackSink`: production `Packer` API (reliable frames, grid-order
  STATE spans via `StateOut`, bobbers, TICK_END) into a reusable buffer; counts
  payload/wire/segments/neighbors/enters/leaves and sampled scan/pack worker-ms.
- `metrics.rs` — schema v3 JSON + concise human output. Percentiles, late/5 s
  window modeling and RSS/rusage are reused from the historical metrics module
  by path include (no copy); the v3 envelope is new.
- `crates/server/src/game/fanout.rs` — 8-line `#[cfg(feature = "bench")]`
  scan-timing hook on `FanSink` (default no-op). Normal builds compile it out;
  no production behavior change.

No scheduler, work-unit or packer logic is copied. `Packer` is the production
packer; the work units come from `build_work_units`.

## Legacy content parity

Commands (host lock held, `taskset -c 0-3`; raw JSON under
`research/runs-cpu/bench-v2/0047-b2-pack/parity/`):

```bash
./target/release/examples/bench_fanout --players 2000 --workers 4 --seed 42 --ticks 30 --warmup 5 --scenario <sc> --mode pack --json
./target/release/examples/bench_v2 --profile custom --players 2000 --workers 4 --seed 42 --ticks 30 --warmup 5 --scenario <sc> --mode pack --json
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

Host: i7-1165G7, 4 cores / 4 logical, `powersave`, load ≈1.6, kernel
6.14.0-37-generic, ~1.58 GHz. Pinned `taskset -c 0-3`, host `flock` held, no
other bench/tx process. Raw: `research/runs-cpu/bench-v2/0047-b2-pack/`.

| profile | workload | wall (reps) | total_tick_ms_p50 median [range] | CV | content CV |
|---|---|---|---:|---:|---:|
| `smoke` | mixed, 2k×100, warmup 10 | 0.13–0.14 s (3) | 0.98 ms [0.93–1.04] | 4.3% | **0.00%** |
| `quick` | converge screening, 20k×120, warmup 20 | 3.28–5.57 s (6) | 22.79 ms [21.27–35.67] | **23.8%** | **0.00%** |

Both caps pass by a wide margin (smoke ≪5 s, quick ≤5.57 s ≪45–60 s). The
`quick` timings are bimodal (~21–23 ms vs ~33–36 ms per tick, two frequency/
power regimes on this shared `powersave` laptop), so the CV is 24% (≫5%): the
timings are **screening only**, not a performance verdict. All reps are
retained in the raw directory; the median, not the best rep, is quoted.
Content fields (wire/payload/dgrams/neighbors/enters/leaves) have 0% CV across
every rep, as required.

## Schema v3

`schema:3`, `bench:"bench_v2"`, `mode`, `profile`, `status`, `valid`,
`invalid_reason`, `gate_scope`, `screening`, `workload_version`, `calibration`,
`host{cpu,cores,logical,governor,freq_mhz,load1,temp_c,kernel}`, workers/senders/
active_threads/core_budget/topology_limited, workload fields, phase percentiles
(`sim/grid/fanout_pack/fanout_full/flush/total` + `scan/pack/send_worker_ms`),
payload vs wire B/p/s, dgrams, neighbors, enters/leaves, segments/payload/wire
totals, send/drop/backpressure fields (0 in pack), late/window fields, RSS,
allocs (null: counting allocator not wired in B2), rusage. Fixture test:
`metrics::tests::schema_v3_fixture_has_required_keys`.

## Tests / checks

- `cargo test --release -p tide-server --features bench`: green; bench_v2
  example 12 tests (schema fixture, CLI profile/override, included scenario and
  window-model tests), bench_fanout 10, bench_tx 3, server lib tests incl.
  oracle tests.
- `cargo clippy --release -p tide-server --features bench --examples`: no new
  warning from `bench_v2` files or the new fanout hook (only pre-existing
  tide/tide-server warnings).
- `bash scripts/check_file_limits.sh`: OK.
- Shell/Python syntax: N/A (none touched).
- Server-affecting: the only production-file change is the `cfg(feature =
  "bench")` timing hook; the normal server build is unchanged. Conformance was
  still run on both terrains with the normal release binaries (pinned 0-1
  server / 2-3 bot, host lock):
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
four scenarios, deterministic schema-v3 content, smoke/quick far under their
caps, tests/clippy/file limits/conformance green. Timing CV on this host is too
high for a perf claim and is disclosed; this leaf adds no production behavior
change. Rollback: revert the leaf PR (delete the example/evidence; legacy
`bench_fanout`/`bench_tx` and M0 files remain untouched and readable).
