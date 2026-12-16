# 0029 — e1-1-converge (bench_fanout official-mix `converge` scenario)

**Status:** decided — **kept** (CV-valid primary sets, see Results)
**Source:** leaf issue #29 (E1.1), epic #22; plan
`research/plans/06-v4-scale/01-benchmark-fidelity.md` §E1.1 + master §4.
Numbering note: planned as 0026, but merged PR #56 took `0026-e0-1-pr-size-gate`
while this branch was in flight; PR #60 then took `0027-e1-3-tx-microbench`
(merged while this branch rebased) and open PR #62 claims 0028 — so this
experiment is **0029** (CSV `exp` column and raw-run dir renumbered to 0029
before merge; all rows are new in this PR).
**Bottleneck:** measurement fidelity — the local bench did not reproduce the
official ~30 s Swarmer-convergence spike (exp 0025 autopsy), so E2+ CPU gates
would have been anchored to a flat steady line.

## Hypothesis
> Adding `--scenario converge` (official 40/40/20 mix; at the first measured
> tick the hotspot jumps 3,000 u and Swarmers flow to the new centre, then
> spread to personal spots in 1.5 radii) makes the local 20k bench reproduce
> the official peak/steady ratios — bytes ≥1.6× and fanout ≥1.25× — within
> 700 measured ticks, while `steady`/`transit`/`mixed` outputs stay identical
> in every deterministic field.

## Independent variable
Candidate code commit `7d769bd` (base `4e2ec51`), rebased onto `2a55b82`
(#56) as `26d661c` with the bench files byte-identical (verified:
`git diff 7d769bd 26d661c -- crates/server/examples/bench_fanout/` empty),
then squashed onto `bb4ed95` (#60) as `89494ee` (identical runtime code;
only the exp-number comment changes, 0026→0027→0029 across renumberings).
Also on this branch:
`crates/server/Cargo.toml` `[[example]] test = true` for `bench_fanout`
(CodeRabbit round-1 minor: examples are not tested by default, so the two
new unit tests are now actually run by `cargo test` / CI). Neither changes
bench runtime semantics.
Code: `crates/server/examples/bench_fanout/{cli,scenario,main,metrics}.rs`,
`crates/server/Cargo.toml`, plus one `.gitignore` line; no engine
(`crates/server/src`, `crates/common`) or submission files touched.

Mix mapping for `converge` only (documented in `scenario.rs` module doc):

| Official role | Share | Bench internal type | Simplification vs real bot |
|---|---:|---|---|
| Swarmer | 40% | `Swarmer` | straight-line flow to centre (no flow field) |
| Wanderer | 40% | `Roamer` | random waypoint walking (no flow field) |
| User | 20% | `Camper` | stationary + periodic USE (no occasional walks) |

No Churners/Testers in `converge`. Kinematics (`apply_converge_jump` +
`think_step` phases 0→1→2): at `m_idx=0`, `HotspotPath::advance` +
`world.big.advance` (3,000 u, same advance as legacy jumps); Swarmers move
5 u/tick toward the new centre until within the hotspot radius (200 u —
arrival checked before `unit_dir`, so no zero-vector stall), then pick a
uniform personal target in 1.5 radii (300 u) via `disc_legal` on arrival
(picks staggered by arrival tick/slot order, not synchronised), move there,
and stand still on arrival (no settled jitter, matching the real Swarmer in
`crates/bot/src/shard/step.rs`). Layer simplification, shared with the legacy
`apply_jump`: destination `spot_layer` is assigned at the jump tick instead
of switching layers en route. `steady`/`transit`/`mixed` counts, block order
and RNG draw order are unchanged (unit-tested below).

Measurement for the gate (smallest addition to the existing 41-key JSON):
`converge` runs append three keys after the unchanged 41-key base —
`converge_tail_ticks`, `converge_tail_bytes_per_player_s`,
`converge_tail_fanout_pack_ms_mean`: means over the last up-to-100 measured
ticks, with bytes normalised identically to `peak_bytes_per_player_s`
(mean per-tick total bytes / players × tick_hz). No E1.2 5 s-window fields.
Key-name consumers (`research/bench/cpu_bench.sh`, `ab_compare.py`) ignore
the extra keys; the CSV schema is unchanged, so tail values live in each
run's `.json` (raw dir below), not in `cpu_results.csv`.

## Held constant
Per master plan §4: seed 42, terrain
`submissions/openwater-zeusse-neumbi/terrain.txt` (archipelago; byte-identical
to `data/archipelago_terrain.txt`), 20,000 players, 4 workers, `--mode pack`,
warmup 40, native release build via the harness, `taskset -c 0-3` via
`cpu_bench.sh`, sequential reps. Governor: `powersave` (per-row in CSV).
Warmup 40 + 700 ticks = 740 < 1,200-tick hotspot period; the long 1000-tick
settled sample ends at world tick 1,040, also before the next jump.

## Acceptance criteria (pre-registered in issue #29 / plan E1.1 before runs)
1. 20k × 700 measured ticks completes < 45 s wall on local 4 cores.
2. Peak/steady **bytes ≥ 1.6×**: numerator `peak_bytes_per_player_s`
   (700-tick runs); denominator = **separate settled-state sample** —
   `converge_tail_bytes_per_player_s` of 1000-tick converge runs (tail =
   ticks 900–1000; every Swarmer has had ≥620 ticks to reach the disc plus
   ≤~140 to reach its personal spot at 5 u/tick, on a terrain where layer 0
   is allowed everywhere). Sensitivity: same-run last-100 tail of the
   700-tick runs. Never raw totals, never whole-run `avg_bytes_per_player_s`.
3. Peak/steady **fanout ≥ 1.25×**: numerator `fanout_pack_ms_p99`
   (700-tick runs); denominator = `converge_tail_fanout_pack_ms_mean` over
   the same settled tail-100 ticks of the 1000-tick runs.
4. CV on `total_tick_ms_p50` < 3%, or < 5% on powersave, on the gate sets.
5. `steady`/`transit`/`mixed` deterministic JSON fields (bytes, datagrams,
   neighbors, enters/leaves) identical before/after at 20k × 200 ticks.
6. `cargo test --release`, `check_file_limits.sh`, PR-size gate green;
   clippy scoped report (below).

## Commands
```bash
bash research/bench/cpu_bench.sh --exp 0029 --label cand-converge \
  --scenario converge --players 20000 --workers 4 --ticks 700 --warmup 40 \
  --reps 3 --terrain submissions/openwater-zeusse-neumbi/terrain.txt --seed 42
bash research/bench/cpu_bench.sh --exp 0029 --label cand-settled \
  --scenario converge --players 20000 --workers 4 --ticks 1000 --warmup 40 \
  --reps 3 --terrain submissions/openwater-zeusse-neumbi/terrain.txt --seed 42
```
Attempts 1–2 were run with `--exp 0026` and attempts 3–4 with `--exp 0027`
(both renumbered to 0029 in the CSV, see header note). Configs identical.

Preservation check (before: base `4e2ec51` binary; after: candidate binary;
same config, 20k × 200 ticks, warmup 40, seed 42, archipelago terrain):
`bench_fanout --scenario {steady,transit,mixed} --mode pack --json` ×3.

## Patch
PR branch `feat/e1-1-converge` (code `89494ee` on `bb4ed95` (#60), evidence
commit on top; see sha note above). Raw runs
(gitignored): `research/runs-cpu/0029/` — `.log`/`.json` per rep, filename =
rep start time (used for wall intervals below). Durable rows:
`research/cpu_results.csv`, exp `0029`, labels `cand-converge` /
`cand-settled` (24 rows = 4 attempts × 2 configs × 3 reps; git_sha
`7d769bd655de` for attempts 1–2 measured tree, `7dd0670…` for attempts 3–4
after the Cargo.toml test-flag commit — runtime code identical).

## Results

### Primary gate runs (attempt 4; back-to-back sets on a warm host, both CV-valid)

`converge` 700 ticks (`cand-converge`, stamps 20261216-042632…042723):

| rep | total p50 ms | fanout p50 | fanout p99 | peak B/p/s | tail100 B/p/s | tail fan mean | avg neigh |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 32.09 | 30.57 | 72.42 | 207620 | 81181 | 28.52 | 413.4 |
| 2 | 31.91 | 30.38 | 65.47 | 207620 | 81181 | 27.09 | 413.4 |
| 3 | 31.54 | 29.87 | 63.30 | 207620 | 81181 | 27.80 | 413.4 |

Settled sample, `converge` 1000 ticks (`cand-settled`, 20261216-042748…042854;
tail = ticks 900–1000):

| rep | total p50 ms | fanout p50 | fanout p99 | peak B/p/s | tail100 B/p/s | tail fan mean | avg neigh |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 27.88 | 26.35 | 49.28 | 207620 | 64268 | 24.80 | 358.6 |
| 2 | 28.43 | 26.96 | 49.82 | 207620 | 64268 | 23.86 | 358.6 |
| 3 | 28.80 | 27.26 | 56.17 | 207620 | 64268 | 24.61 | 358.6 |

Ratios (paired by rep; medians identical to cross-median of numerators /
denominators here):

| Pair | bytes peak/steady | fanout p99 / steady tail mean |
|---:|---:|---:|
| 1 | 3.2305 | 2.920 |
| 2 | 3.2305 | 2.744 |
| 3 | 3.2305 | 2.572 |
| **median** | **3.2305 (≥1.6 ✓)** | **2.7443 (≥1.25 ✓)** |

Sensitivity (same-run 700-tick tail-100 denominators, not fully settled):
median bytes **2.5575×**, median fanout **2.4162×** — also passes both.

All attempts (bytes ratio is deterministic — identical in every rep):

| attempt | conv700 CV | settled1000 CV | bytes median | fanout median |
|---:|---:|---:|---:|---:|
| 1 | 6.15% ✗ | 14.64% ✗ | 3.2305 | 2.4026 |
| 2 | 2.38% ✓ | 9.24% ✗ | 3.2305 | 1.9793 |
| 3 | 13.05% ✗ | 10.64% ✗ | 3.2305 | 1.8156 |
| **4 (primary)** | **0.89% ✓** | **1.64% ✓** | **3.2305** | **2.7443** |

For context, official 19k steady was ~58k B/p/s and peak ~106k B/p/s
(ratio ~1.8); the bench settled tail (64,268 B/p/s) is close to official
steady, while the bench peak is higher than official — straight-to-centre
rays compress more than flow-field arrival spread over the disc
(max_neighbors 5414). The gate is a minimum-ratio fidelity check
(preliminary, single-tick); E1.5's 5 s windows are the stricter anchor.

Runtime (<45 s ✓): attempt-4 700-tick rep-start intervals 25 s / 26 s
(1 s is the harness inter-rep sleep, so rep walls ≈24–25 s); attempts 1–3
intervals 29/33 s, 26/25 s, 21/24 s. Whole-script walls (build + 3 reps):
101.86 s (attempt 1), 75.77 s (attempt 2), 70.08 s (attempt 3). A direct
timed pilot of the 700-tick config measured 33.12 s wall.

### CV / governor note
Governor `powersave` on all rows. Attempts 1–3 are **CV-invalid** and are
retained in the CSV for transparency: this 4-core host was shared with
concurrent leaf agents (a `bench_tx` process was observed during attempts
1–2 at load ~4–5), and attempt 3 shows the cold-start boost pattern
(rep1 `total_tick_ms_p50` ≈24.3 ms vs ≈31 ms for reps 2–3 on both configs).
Attempt 4 ran the two sets back-to-back on a warm host and passes the CV
gate on **both** sets (700-tick 0.89%, settled 1000-tick 1.64%; <3% and
hence <5% powersave). The verdict below rests on attempt 4; ratios pass
in every attempt regardless (bytes exact, fanout paired medians
1.82–2.74×). E1.5 golden M0 must still re-measure on a quiet host before
freezing M0 numbers.

### Preservation of existing scenarios
Before/after at 20k × 200 ticks: for `steady`, `transit` and `mixed` all
19 deterministic fields compared (players/workers/seed/ticks/warmup/
scenario/mode/zeroset, avg+peak bytes/dgrams, avg+peak Gbps, avg kpps,
avg/max neighbors, enters/leaves per tick) are **identical** (e.g. mixed
avg 78700.181050 B/p/s, peak 80781.912, enters 49943.71 in both; re-verified
after the rebase + comment renumber). Timing fields differ only by host
noise. Both JSONs keep exactly the 41 base keys for non-`converge` scenarios.

### Tests / checks
- `cargo test --release` (workspace, native, on final base `bb4ed95`):
  **pass — 58 tests**, including
  the 2 new bench unit tests (converge mix 40/20/40/0/0 + remainder, legacy
  mix 45/25/20/5/5; converge jumps only at `m_idx=0`), which now run under
  plain `cargo test` via `[[example]] test = true` (verified:
  `cargo test --release -p tide-server` runs `examples/bench_fanout` 2/2).
- `bash scripts/check_file_limits.sh`: **OK** (all bench files ≤500 lines;
  scenario.rs 474 lines is the largest).
- `bash scripts/check_pr_size.sh origin/main HEAD`: **≤500** (228 before the
  Cargo.toml flag; re-run on the final HEAD in the PR).
- Clippy: `cargo clippy --release -p tide-server --example bench_fanout -- -D warnings`
  fails on this toolchain (rust-1.100 clippy) in **pre-existing untouched lib
  code** on both trees (e.g. `is_none_or` suggestions in `tide`); scoped
  clippy without `-D` shows no new warning class in the changed bench lines
  (the one new function takes `&mut [Option<BotSim>]` to avoid adding a
  `ptr_arg` instance). Not introduced by this PR.
- Server-affecting? No (bench example + its test flag only): oracle /
  `tide-bot check` N/A — no engine, protocol or submission change
  (fair-play audit: no production code touched).

## Bottleneck addressed / mechanism
The legacy `apply_jump` translated every Swarmer in parallel
(`target = new_spot + home_offset`), so crowd density never compressed and
the bench stayed flat. `apply_converge_jump` (`scenario.rs`) draws no
personal targets at the jump; `think_step` phases 0→1→2 flow Swarmers to
the centre, spread them on arrival, and stand them still — the compression
+ enter/leave churn during phases 0–1 is what raises peak bytes/fanout.
New bottleneck afterwards: bench straight-line movement (no flow field) and
instant destination layer — documented simplifications; E1.2/E1.5 add
5 s-window peaks on top of this scenario.

## Verdict
**kept** — on the CV-valid primary sets (attempt 4: conv700 CV 0.89%,
settled CV 1.64%) all pre-registered thresholds pass: bytes 3.23× ≥1.6,
fanout 2.74× ≥1.25, 700×20k <45 s/rep, legacy scenarios
deterministic-identical. Attempts 1–3 (CV-invalid, shared/boost host) are
recorded above with passing ratios. Next: E1.2 (phase/5 s-window metrics)
can build on this scenario. Rollback: revert this PR (harness only, default
scenario still `mixed`, no engine/submission code touched).
