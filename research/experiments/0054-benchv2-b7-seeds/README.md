# 0054 — Bench v2 B7: multi-seed sets, multi-period hold, seed/period envelopes

**Status:** decided (seed sets, `hold` periods and per-period envelope kept; PR #110, base `main`)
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
flock /tmp/opencode/mmo-cpu-bench.lock -c 'cd <worktree> && ./target/release/examples/bench_v2 --profile smoke --players 500 --scenario hold --periods 2 --period-ticks 1200 --allow-long --json'
flock /tmp/opencode/mmo-cpu-bench.lock -c 'cd <worktree> && ./target/release/examples/bench_v2 --profile smoke --players 500 --scenario hold --periods 2 --period-ticks 2400 --allow-long --json'
flock /tmp/opencode/mmo-cpu-bench.lock -c 'cd <worktree> && ./target/release/examples/bench_v2 --profile smoke --seeds 42,43 --json'
flock /tmp/opencode/mmo-cpu-bench.lock -c 'cd <worktree> && ./target/release/examples/bench_v2 --profile smoke --seeds 43,42 --json'
flock /tmp/opencode/mmo-cpu-bench.lock -c 'cd <worktree> && ./target/release/examples/bench_v2 --profile smoke --players 200 --seeds 42,43'
cargo test --release && cargo test --release --features bench
bash scripts/check_file_limits.sh && bash scripts/check_pr_size.sh --base origin/main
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
| hold smoke 500 players, 2×1200 | **0.83 s** | opt-in | production period; period rows `[0,1200)`, `[1200,2400)` |
| hold smoke 500 players, 2×2400 | **1.67 s** | opt-in | longer than production period; rows `[0,2400)`, `[2400,4800)` |
| multi-seed smoke 2 seeds | **0.29 s** | 5 s | one child process per seed |

`hold` owns the hotspot schedule: `main.rs` skips the bench-mirror sync and pins
`world.big_k` to the production tick count before `simulate`, so the production
1200-tick schedule cannot add a jump at or inside a period boundary. The 1200
and 2400 runtime smokes above are the boundary check (previously only 100 was
exercised, which hid the double jump). Explaining the trade-off: pinning
`big_k` suppresses the world's own frenzy feed during `hold`; the period jump
moves the hotspot and converges the bots directly, which is the scenario's
intent.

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
This is an extrapolation, not a measurement: quick/smoke refuse hold without
`--allow-long`, and any run with >2 periods or >1 seed needs it too;
`--allow-long` prints the exact seed × tick × player work envelope.
Periods are capped at 8 and period length at 12,000 ticks.

`--profile standard` deliberately defaults to the single `official-v3` seed
rather than the plan's official+regression evidence set: it keeps a bare
standard run inside the default 3-seed cap and fast enough to be useful, and
multi-seed evidence is opt-in via `--seeds official-v3+regression --allow-long`.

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
  `random`, numeric) over one SplitMix64 stream per spec (repeated `random`
  tokens continue the stream instead of restarting it), recorded manifest, and
  a child-per-seed wrapper that embeds child envelopes verbatim, propagates
  validity/drops/errors, always emits the envelope when no `--out` was given,
  and uses a private 0700 random temp dir;
- `bench_v2/cli.rs`: `--seeds`/`--seed-set`, `--seed-count`, `--random-root`,
  `--periods`, `--period-ticks`, `--converge-window` (default 300 clamped to the
  period; 0 = none), `hold`/`multi` scenario, profile caps, help, validation;
- `bench_v2/main.rs`: hold jumps every period with converge kinematics while
  owning the hotspot schedule (production auto-advance suppressed), per-period
  metadata, multi-seed dispatch;
- `bench_v2/metrics.rs`: `seed_manifest`, `seeds`, `periods`, `period_ticks`,
  `converge_window_ticks`, `period_breakdown[]` (hold only; steady/converge
  windows, fanout/payload means and peaks, phases, late), and one
  `calibration` label shared by JSON and human output;
- shared `bench_fanout/scenario.rs`: `hold` uses the official 40/40/20 mix
  (legacy scenarios unchanged).

## Tests / gates

- `cargo test --release --features bench`: all green. `bench_v2` example
  **38 tests** (28 owned + 10 shared: 8 legacy metrics and 2 scenario tests;
  new: repeated random token, provenance tags, child-arg stripping, wrapper
  aggregation + private temp dir, hold boundaries at 1200/2400, aliases/bounds/
  hold caps, negative CLI combinations, parsed JSON fixtures) and `bench_fanout`
  10 tests.
- `cargo test --release`: all green.
- `cargo clippy --release --features bench --example bench_v2`: no bench_v2
  warning (pre-existing crate warnings unchanged).
- `scripts/check_file_limits.sh`: OK (all files ≤500 lines).
- `scripts/check_pr_size.sh --base origin/main`:
  **499 changed code LOC** (≤500) against `origin/main` after restack;
  B5 topology/host/efficiency fields and tests are preserved alongside B7
  seed/period fields in the same schema-v3 envelope.
- **Correction:** earlier revisions of this page, `INDEX.md` and `SESSION.md`
  quoted 428 code LOC / 19 tests (against B4c), then 498/26 and 500/27 (against
  the B5 branch). All were stale or mixed-base; the authoritative counts are
  **499 code LOC / 38 bench_v2 tests (28 owned + 10 shared) against origin/main**
  on this HEAD. The shared legacy metrics count is **8** (not 7).
- No production/engine behavior change (benchmark examples only): oracle /
  `tide-bot` conformance is N/A; legacy bench scenarios were run and remain
  readable.
- `research/cpu_results.csv`: **N/A** — these are bench_v2 schema-v3 JSON runs,
  not schema-matched legacy CPU bench rows; no CSV row is written.

## Verdict

Kept after the review fixes (hold schedule ownership, single random stream,
converge-window clamp, hold-only breakdown, propagated multi-seed validity and
private temp dir). Seed sets are explicit and recorded, multi-period runs expose
per-period steady/converge windows, fixed seeds are byte/neighbour deterministic
and order-independent, and quick/smoke stay fast. Rollback: revert this leaf
(remove the new seed/period flags and modules); the default quick seed 42 and
legacy `bench_fanout`/`bench_v2` scenarios are unchanged. Next: B9 comparator
consumes the seed/period envelope.
