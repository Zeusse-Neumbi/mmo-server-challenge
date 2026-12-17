# 0054 — Bench v2 B7: multi-seed sets, multi-period hold, seed/period envelopes

**Status:** decided (seed sets, `hold` periods and per-period envelope kept; PR held until stacked predecessors merge)
**Source:** own idea — issue #86 (Bench v2 B7), `research/plans/07-bench-v2/`
**Bottleneck:** workload representativeness (single seed / single jump) + reporting envelope

## Hypothesis

`bench_v2` can run explicit, recorded seed sets (official v3 `684978865`,
documented regression seeds, reproducible `random`) and a multi-period `hold`
scenario with per-period steady/converge windows, while keeping the default
quick run one clearly labelled screening seed (42), keeping legacy
`steady/transit/mixed/converge` content unchanged, and staying inside the
smoke/quick runtime caps. Fixed seeds must reproduce identical content bytes
and neighbours across repeats and across seed order.

## Pre-registered gate (issue #86)

1. Unit tests: seed resolution determinism/order independence, period
   boundaries and steady windows, scenario/CLI validation, JSON seed/period
   fields.
2. Fixed-seed content (`payload_bytes`, `wire_bytes`, `segments`, neighbours,
   enters/leaves) identical across repeated runs and independent of seed order
   in multi-seed runs; no silent seed substitution (manifest records the list).
3. Multi-period smoke at small players is fast; a 20k multi-period run is
   opt-in (`--allow-long`) and reports its work envelope.
4. Legacy scenarios still run; `converge` keeps its single-jump semantics.
5. `cargo test --release`, `cargo test --release --features bench`, clippy
   no new warnings, file limits, changed code LOC ≤500.

## Commands (host lock held)

```bash
flock /tmp/opencode/mmo-cpu-bench.lock -c 'cd <worktree> && ./target/release/examples/bench_v2 --profile smoke --json'
flock /tmp/opencode/mmo-cpu-bench.lock -c 'cd <worktree> && ./target/release/examples/bench_v2 --profile quick --json'
flock /tmp/opencode/mmo-cpu-bench.lock -c 'cd <worktree> && ./target/release/examples/bench_v2 --profile smoke --scenario hold --periods 2 --period-ticks 100 --converge-window 10 --allow-long --json'
flock /tmp/opencode/mmo-cpu-bench.lock -c 'cd <worktree> && ./target/release/examples/bench_v2 --profile smoke --seeds 42,43 --json'
flock /tmp/opencode/mmo-cpu-bench.lock -c 'cd <worktree> && ./target/release/examples/bench_v2 --profile smoke --seeds 43,42 --json'
cargo test --release && cargo test --release --features bench
bash scripts/check_file_limits.sh && bash scripts/check_pr_size.sh --base origin/feat/benchv2-b5-topology
```

Host: 11th Gen Intel i7-1165G7, 4 cores/4 logical, **powersave**, kernel
6.14.0-37-generic. Local numbers are screening, not official. Raw JSON is
gitignored under `research/runs-cpu/bench-v2/0054-b7/` (not committed).

## Seed manifest

Recorded in every schema-v3 JSON as `seed_manifest` (and `seeds`):

| Set | Seeds |
|---|---|
| `official-v3` | `684978865` |
| `regression` | `42`, `567781045`, `1337`, `987654321` |
| `random` example (`--random-root 7 --seed-count 3`) | `7191089600892374487`, `309689372594955804`, `16616101746815609346` (root recorded) |
| quick/smoke default | `42`, tagged `screening` |

`--seed` remains one run. `--seeds`/`--seed-set` accepts tokens joined by `+`
or `,`; duplicates collapse. `standard` defaults to `official-v3`; `quick` and
`smoke` default to the named screening seed. A random list without
`--random-root` draws an OS root and records it, so the list is reproducible
after the fact; A/B runs must reuse the same list.

## Results

| Run | Wall | Cap | Notes |
|---|---:|---:|---|
| smoke pack 2k×100 | **0.15 s** | 5 s | default quick-path sanity |
| quick pack 20k×120 | **3.44–5.59 s** | 20 s aim / 45 s hard | seed 42, `screening=true`; fanout p50 19.47 ms, peak B/p/s 151,900, avg neighbours 415 |
| hold smoke 2k, 2×100 ticks | **0.24 s** | opt-in (`--allow-long`) | 2 periods, converge window 10 |
| multi-seed smoke 2 seeds | **0.29 s** | 5 s | one child process per seed |

Multi-period smoke (`--periods 2 --period-ticks 100 --converge-window 10`),
per-period envelope from JSON:

| Period | Ticks | Steady window | Fanout mean/peak ms | Payload mean B/p/s | Late |
|---|---:|---|---:|---:|---:|
| 0 | 0–100 | 10–100 | 0.90 / 1.65 | 12,087 | 0 |
| 1 | 100–200 | 110–200 | 0.91 / 1.99 | 25,383 | 0 |

Runtime budget: a 20k run at the production period length is
`20k × 2 × 1200 = 48M` tick-players. At the measured quick rate
(3.44 s / 2.4M ≈ 1.4 µs per tick-player) that extrapolates to ≈70 s for two
periods (pack, one seed; inline-send is slower), and ≈3.5 min for 3 seeds.
This is an extrapolation, not a measurement: profiles refuse it unless
`--allow-long`, which prints the exact seed × tick × player work envelope.
Periods are capped at 8 and period length at 12,000 ticks.

## Determinism

- Same seed repeated (smoke, seed 42): content fields **identical**
  (`payload_bytes 133133859`, `wire_bytes 140102471`, `segments 248879`,
  `max_neighbors 454`, `avg_neighbors 43.011`, enters/leaves identical).
- `--seeds 42,43` vs `--seeds 43,42`: per-seed content **identical**.
- Direct `--seed 42` vs the seed-42 envelope inside the multi-seed wrapper:
  **identical**.
- Multi-seed runs use isolated child processes (fresh world, RNG, allocator),
  so results do not depend on run order.

## Implementation

- `bench_v2/seeds.rs` (new): spec resolution (`official-v3`, `regression`,
  `random`, numeric), recorded manifest, child-per-seed multi-run wrapper;
- `bench_v2/cli.rs`: `--seeds`/`--seed-set`, `--seed-count`, `--random-root`,
  `--periods`, `--period-ticks`, `--converge-window`, `hold`/`multi` scenario,
  profile caps, help, validation;
- `bench_v2/main.rs`: hold jumps every period with converge kinematics,
  per-period metadata, multi-seed dispatch;
- `bench_v2/metrics.rs`: `seed_manifest`, `seeds`, `periods`, `period_ticks`,
  `converge_window_ticks`, `period_breakdown[]` (steady/converge windows,
  fanout/payload means and peaks, phases, late);
- shared `bench_fanout/scenario.rs`: `hold` uses the official 40/40/20 mix
  (legacy scenarios unchanged).

## Tests / gates

- `cargo test --release --features bench`: all green (bench_v2 19 tests, incl.
  seed determinism/order, period boundary/window, schema fixtures); legacy
  scenario tests green.
- `cargo test --release`: all green.
- `cargo clippy --release --features bench --example bench_v2`: no bench_v2
  warning (pre-existing crate warnings unchanged).
- `scripts/check_file_limits.sh`: OK (largest new file 164 lines).
- `scripts/check_pr_size.sh --base origin/feat/benchv2-b5-topology`:
  **437 changed code LOC** (≤500), stacked on B5 topology (`2f9ce58`);
  B5 topology/host/efficiency fields and tests are preserved alongside B7
  seed/period fields in the same schema-v3 envelope.
- No production/engine behavior change (benchmark examples only): oracle /
  `tide-bot` conformance is N/A; legacy bench scenarios were run and remain
  readable.
- `research/cpu_results.csv`: **N/A** — these are bench_v2 schema-v3 JSON runs,
  not schema-matched legacy CPU bench rows; no CSV row is written.

## Verdict

Kept. Seed sets are explicit and recorded, multi-period runs expose per-period
steady/converge windows, fixed seeds are byte/neighbour deterministic and
order-independent, and quick/smoke stay fast. Rollback: revert this leaf
(remove the new seed/period flags and modules); the default quick seed 42 and
legacy `bench_fanout`/`bench_v2` scenarios are unchanged. Next: B9 comparator
consumes the seed/period envelope.
