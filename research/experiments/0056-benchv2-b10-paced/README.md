# 0056 — Bench v2 B10: paced real-wall tick mode and modeled-vs-real late validation

**Status:** decided (paced mode + production pacer extraction kept; real-vs-model agreement exact, run flagged invalid for rebase on this noisy laptop; replacement PR after #113 auto-closed when B9 merged, rebased onto `main`)
**Source:** own idea — issue #89 (Bench v2 B10), `research/plans/07-bench-v2/`
**Bottleneck:** offline late/window model had never been checked against real wall-clock pacing

## Hypothesis

The E1.2 late/5 s-window model (`model_late_windows`, exp 0030) is a faithful
model of production tick pacing (`next += 50 ms`, absolute deadline sleep,
`late++`, rebase when >2 ticks behind). Running the full-send workload under the
real production pacer must reproduce the model's late counters and window
ordering, and the pacer extraction must leave production behavior bit-exact.

## Pre-registered gate (issue #89, before running)

1. Pacing vectors unchanged / production parity: `[55,46]` → 2 late,
   `[40,20,15,60]` → 1, `[10,60]` → 1, `[99×40,60]` → window order `[0,1]`,
   `[100×40,99×40,60,40]` → `[0,1,1]`.
2. A real paced smoke records actual real late/rebase counters and real 5 s
   windows, and compares them with the offline model.
3. Paced quick default ≤90 s wall cap; no default run over 15 min; explicit
   ticks/time; valid/invalid flags for missed deadlines / noisy host.
4. Schema-v3 paced fields + fixture test; human output clear.
5. `cargo test --release` and `--features bench`, clippy no new warnings,
   file limits, changed code LOC ≤500; oracle 0 + conformance 25/25 both
   terrains (production pacer touched).

## Design

- `crates/server/src/game/pacing.rs`: production `TickPacer` extracted from the
  `run` loop (`next += TICK`, `Pace::OnTime{deadline}` / `Pace::Late{rebased}`,
  late/rebase counters). The absolute `clock_nanosleep` helpers stay in
  `game/mod.rs` (now `pub` for the bench) and the production loop uses them
  unchanged.
- `bench_v2 --pace` / `--profile paced`: full-send inline workload paced with
  the same `TickPacer`; warmup is unpaced setup and pacing starts at the first
  measured tick (monotonic base sampled at the same instant, so no warmup phase
  offset). Records real per-tick wall, pre-sleep end, work, fanout and wire,
  real late/rebase, and real-elapsed 5 s windows. `paced.rs` compares them with
  `model_late_windows` on the recorded work durations.
- Defaults: `paced` profile = 20k players, 120 ticks, 10 warmup, converge
  (plan 03's paced-quick shape). Caps: 120 ticks / 90 s wall guard unless
  `--allow-long` (then 15 min guard). `--pace --profile smoke` is the low-load
  paced check that exercises the on-time sleep path.
- No RX epoll threads are added (the loopback discard-sink thread is the only
  auxiliary thread); this is documented in `--explain`.
- Paced mode does **not** mirror production load shedding
  (`shed_now = shed_next && shed_on()`): it enforces the wall deadline but never
  sheds a tick, so late/rebase rates are a host-stress upper bound, not a
  forecast of production shedding. `--explain` discloses this.
- Validity uses load1 sampled **before** the run (our own 4 workers + main +
  sink inflate the post-run value); both are recorded (`pace_load1_start` and
  the host block's `load1`).
- `pace_elapsed_offset_ms` stops its clock immediately after the paced loop,
  before sink teardown and final stats; earlier offsets in this note included
  teardown and are superseded.

## Commands (host lock held)

```bash
flock /tmp/opencode/mmo-cpu-bench.lock -c 'cd <worktree> && target/release/examples/bench_v2 --profile paced --json --out <raw>'
flock /tmp/opencode/mmo-cpu-bench.lock -c 'cd <worktree> && target/release/examples/bench_v2 --pace --profile smoke --json --out <raw>'
flock /tmp/opencode/mmo-cpu-bench.lock -c '<conformance: tide-server + tide-bot --mode check --count 200 --secs 120>'
cargo test --release && cargo test --release --features bench
bash scripts/check_file_limits.sh && bash scripts/check_pr_size.sh --base origin/feat/benchv2-b9-comparator-v3 --head HEAD
```

Host: 11th Gen Intel i7-1165G7, 4 cores/4 logical, **powersave**, kernel
6.14.0-37-generic, load1 ≈ 2.9 for the earlier runs; the final runs recorded 8.95 pre-run / 8.23 post-run. Local numbers are screening,
not official. Raw JSON/logs are gitignored under
`research/runs-cpu/bench-v2/0056-b10/`.

## Unit vectors (asserted by `game::pacing` + bench model parity tests)

| Work durations (ms) | Late | Window late ticks |
|---|---:|---|
| `[55,46]` | 2 | `[2]` |
| `[40,20,15,60]` | 1 | `[1]` |
| `[10,60]` | 1 | `[1]` |
| `[99×40,60]` | 1 | `[0,1]` |
| `[100×40,99×40,60,40]` | 2 | `[0,1,1]` |

`bench_v2`'s `real_pacer_matches_model_vectors` drives synthetic schedules
through the production `TickPacer` and asserts equal late totals, equal window
late arrays and equal window counts against `model_late_windows`.

## Model vs real (earlier 10k run; superseded by the B8-stacked 20k rerun below)

| Rep | Real late | Rebase | Model late | Δ late | Window late real / model | Peak fanout Δ max | Elapsed / scheduled | Offset |
|---|---:|---:|---:|---:|---|---:|---:|---:|
| 4 | 8 | 1 | 8 | 0 | `[8,0]` / `[8,0]` | 0.000 ms | 6174 / 6000 ms | +8.1 ms |
| 5 | 6 | 1 | 6 | 0 | `[4,2]` / `[4,2]` | 0.000 ms | 6125 / 6000 ms | +11.9 ms |
| `--pace` smoke | 0 | 0 | 0 | 0 | `[0]` / `[0]` | 0.000 ms | 1518 / 1500 ms | +18.2 ms |

Real tick p50 is 50.00 ms in every rep (deadline-held); late ticks are the
occasional fanout spikes. **Offset correction (review):** these offsets were
measured after sink teardown/stats. The clock now stops immediately after the
paced loop; corrected offsets are +0.10 ms (smoke) and +0.24 ms (20k paced),
so the +8.1/+11.9/+18.2/+20.4/+20.6 ms values above are teardown-inclusive and
superseded. Late CV across the two paced reps is ~20% (6 vs 8,
small-n screening noise). The `pace_valid=false` flag is expected and honest:
one rebase occurred because the 4-core laptop briefly could not hold the
deadline (never a silent pass). The model did not diverge even on the rebased
run (Δ late 0, Δ windows 0).

Runtime: these earlier 10k paced reps were **6.1 s** measured window; the final
default is 20k and the later rerun is **24.2 s** (still under the 90 s cap), with
`--pace` smoke at 1.5 s. The 10k rows above are kept as history, not as the
final profile. No default command sleeps for minutes.

## Checks

- `cargo test --release`: all green (lib 28 incl. oracle tests, server integration
  35, bench_fanout 10, others 2/2; `bench_tx`/`bench_v2` need the bench feature).
- `cargo test --release --features bench`: all green (lib 36, bench_v2 **52**
  = 36 on main + 16 B10, bench_tx 3, bench_fanout 10).
- Oracle: covered by the server oracle tests in the runs above, 0 violations.
- Conformance (`tide-bot --mode check --count 200 --secs 120`, `HOTSPOT_SEED=42`):
  Tidepool **CONFORMANT 25/25**; Openwater
  (`submissions/openwater-zeusse-neumbi/terrain.txt`) **CONFORMANT 24/24
  applicable** (locked-layer check N/A on a 2-layer map), 0 violations.
  Logs in the raw dir.
- Clippy: no new warnings in touched files (pre-existing warnings elsewhere in
  `tide`/`tide-server` unchanged).
- File limits OK (metrics.rs compacted to 500 lines; paced fixture test moved to
  `paced.rs`); changed code LOC **482** vs `origin/main` (`38c235e`) after the
  rebase (≤500).
- Fair-play audit: no gameplay, bot-special-casing or fair-play code touched;
  the diff is the pacing schedule extraction plus the benchmark example only.
- `research/cpu_results.csv`: **N/A** — this is a paced validation run, not a
  CPU A/B with schema-matched columns (no `pace_*` columns); raw JSON is kept
  under the gitignored runs dir.

## B8-stacked rerun (historical parent `origin/feat/benchv2-b8-workload` @ 818273e)

Rebased B10 onto B8. Conflicts were additive only in
`bench_v2/{cli,main,metrics}.rs`: B8's `workload`/`workload_version`/
`workload_preset` fields, `--workload`, ingress/session-ack fields, `input`
series and workload fixture rows are kept alongside B10's `paced`/`pace_cap_s`,
`--pace`, `paced` profile, `pace_*` fields and paced fixture. `workload.rs` and
the B8 production hooks are untouched by B10; `game/pacing.rs` is B10's only
production change. All B8 and B10 tests pass (bench_v2 33, lib 34/35).

| Run (realistic `b8-realistic-v1`, post-review) | Wall | Real late | Rebase | Model late | Δ late | Window late real/model | Peak fanout Δ | Offset |
|---|---:|---:|---:|---:|---:|---|---:|---:|
| paced 20k×120 | 24.2 s | 120 | 108 | 120 | 0 | `[18,28,27,27,20]` / `[18,28,27,27,20]` | 0.000 ms | +0.24 ms |
| `--pace` smoke 2k | 1.5 s | 0 | 0 | 0 | 0 | `[0]` / `[0]` | 0.000 ms | +0.10 ms |

The 20k realistic workload is saturated on this 4-core laptop, so the paced
profile is late on every tick and rebases; `pace_valid=false` is the intended
host-stress flag, and the model still matches exactly (Δ late 0, Δ windows 0,
peak fanout Δ 0). The smoke run is the low-load on-time path (tick p50
49.997 ms, p99 50.13 ms, 0 late/rebase) and is flagged only for host noise:
validity uses pre-run `load1 8.95 > 4` cores (post-run host load1 was 8.23).
A quick pack run keeps B8's content fingerprint `6b298316c25395d9` and emits
no pace fields (`paced:false`), confirming B8 behavior is preserved.
Conformance was rerun on the stacked tree: Tidepool 25/25 and Openwater 24/24
applicable, CONFORMANT. Changed code LOC was **497** vs the B8 parent at that rerun;
after the B9 restack the PR gate was **493** vs `origin/feat/benchv2-b9-comparator-v3`.
After B9 squash-merged, the replacement PR is rebased on `main` (`38c235e`): the
gate is **482** code LOC, `bench_v2` has 52 tests, and file limits pass.

Raw: `research/runs-cpu/bench-v2/0056-b10/b8-base/`.

## Verdict

**Kept** for the pacer extraction, paced mode, schema fields and model-vs-real
validation. The offline late/window model matches real pacing exactly on both
reps (Δ late 0, Δ window late 0, peak fanout Δ 0), production conformance is
unchanged, and the final 20k paced profile finishes in ~24 s on this laptop. `pace_valid=false` is the
intended host-quality flag for the observed rebase, not a model failure.

## Rollback

Revert this leaf PR: the production tick loop regains its inline pacing block
(helpers were never removed), and the `bench_v2` paced profile/fields disappear.
The offline `model_late_windows` in `bench_fanout` remains available and
unchanged.
