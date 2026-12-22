# 0040 — E3.2: dense-cell work-unit scheduling (CPU-bench gated)

**Status:** decided — **rejected** (no CV-valid set met the 5% gate; evidence-only PR,
0 code LOC; the dense-unit prototype was built, tested and benchmarked, then reverted).
**Source:** own, leaf issue #41 (Epic 3, `research/plans/06-v4-scale/03-hotpath-cpu.md` E3.2),
on top of #36 E2.3 (PR #71, `origin/feat/e2-3-enqueue`).
**Bottleneck:** B1 fan-out scan CPU / B6 work-unit tail — the per-tick LPT order and the
fixed viewer bound determine how evenly Rayon workers drain the hotspot.
**Numbering note:** 0034–0039 are claimed concurrently by other worktrees; this leaf takes
**0040**. If a concurrent branch also claims 0040, the later merge renumbers its rows/README
(coordinate, never edit old artifacts).

## Hypothesis (pre-registered before the official runs)

> Splitting **dense hotspot cells** into finer work units (32 viewers for cells with
> `len >= 128`, ordinary cells stay at 64) reduces the fan-out tail
> (`fanout_pack_ms_p99`) by >=5% on the official converge 20k workload without a
> `total_tick_ms_p50` regression >2%, because the atomic-cursor dispatch then has more,
> smaller claims to balance the long dense-cell work across workers instead of leaving one
> worker to finish a coarse unit last.

Mechanism: a fixed 64-viewer bound gives a cell of e.g. 600 viewers ~10 units, each still
carrying dense-cell scan cost (many neighbours per viewer). Finer units only inside dense
cells add claims where the imbalance actually is, while sparse cells keep the cheaper
coarse units (the pilot shows that applying 32 viewers to *all* cells regresses p50).

## Independent variable

One variable: the work-unit viewer bound as a function of cell occupancy.

- Baseline (A): uniform `UNIT_VIEWERS = 64` for every cell (current branch behavior).
- Candidate (B): `unit_viewers(len) = 32 if len >= 128 else 64`
  (`crates/server/src/game/fanout.rs`; `push_units` keeps ascending slot order and exact
  gap-free coverage, so cell order and determinism are unchanged).

No runtime toggle in the candidate: the constants are compile-time, so A/B compares two
binaries (baseline export vs candidate worktree), exactly as exp 0035 did for E3.1.

## Held constant

Master plan §4: same scenario/players/ticks/warmup, seed 42, same terrain
(`submissions/openwater-zeusse-neumbi/terrain.txt`, SHA-256 `18c4a044…e79d1ac`), 4 workers,
native release (`RUSTFLAGS="-C target-cpu=native"`), `taskset -c 0-3`, sequential ABBA runs on
one host, governor `powersave` (recorded; CV limit <5%). Every bench invocation runs under the
host-wide lock `flock /tmp/opencode/mmo-cpu-bench.lock` (shared 4-core host); `pgrep` is
checked before each set. Raw dirs are git-ignored `research/runs-cpu/0040-*`.

## Commands (pre-registered for the official set)

```bash
# Baseline tree = origin/feat/e2-3-enqueue (2a33a42) export, read-only copy:
rm -rf /tmp/opencode/e32-baseline && mkdir -p /tmp/opencode/e32-baseline
git archive origin/feat/e2-3-enqueue | tar -x -C /tmp/opencode/e32-baseline

# Builds (under the host bench lock so no benchmark runs concurrently):
flock /tmp/opencode/mmo-cpu-bench.lock -c \
  'cd /tmp/opencode/e32-baseline && RUSTFLAGS="-C target-cpu=native" cargo build --release -p tide-server --example bench_fanout'
flock /tmp/opencode/mmo-cpu-bench.lock -c \
  'cd <this worktree> && RUSTFLAGS="-C target-cpu=native" cargo build --release -p tide-server --example bench_fanout'

# Warmup pilots (one per side, not reps), then ABBA x3 blocks = 6 matched pairs.
# converge 20k, 700 ticks, warmup 40 (M0 protocol):
flock /tmp/opencode/mmo-cpu-bench.lock bash research/bench/cpu_ab.sh --pairs 3 \
  --out-dir research/runs-cpu/0040-dense32-ab \
  --baseline-cmd 'taskset -c 0-3 /tmp/opencode/e32-baseline/target/release/examples/bench_fanout --players 20000 --workers 4 --terrain submissions/openwater-zeusse-neumbi/terrain.txt --seed 42 --ticks 700 --warmup 40 --scenario converge --mode pack --json > "$CPU_AB_OUT"' \
  --candidate-cmd 'taskset -c 0-3 ./target/release/examples/bench_fanout --players 20000 --workers 4 --terrain submissions/openwater-zeusse-neumbi/terrain.txt --seed 42 --ticks 700 --warmup 40 --scenario converge --mode pack --json > "$CPU_AB_OUT"' \
  --primary fanout_pack_ms_p99 --direction lower --min-improvement-pct 5 \
  --guard-metric total_tick_ms_p50 --guard-max-regression-pct 2 \
  --cv-metric total_tick_ms_p50 --governor powersave \
  --drift-metrics avg_bytes_per_player_s,avg_neighbors --drift-pct 3 \
  --out research/runs-cpu/0040-verdict-p99.json
# Same 12 saved JSONs, phase-reduction alternative (file mode):
bash research/bench/cpu_ab.sh --baseline <A JSONs> --candidate <B JSONs> \
  --primary fanout_pack_ms_p50 --direction lower --min-improvement-pct 5 \
  --guard-metric total_tick_ms_p50 --guard-max-regression-pct 2 \
  --cv-metric total_tick_ms_p50 --governor powersave \
  --drift-metrics avg_bytes_per_player_s,avg_neighbors --drift-pct 3 \
  --out research/runs-cpu/0040-verdict-p50.json

# Correctness / size / conformance on the candidate tree:
RUSTFLAGS="-C target-cpu=native" cargo test --release
cargo clippy --release -p tide-server --example bench_fanout -- -D warnings   # touched code; note pre-existing lints
bash scripts/check_file_limits.sh
bash scripts/check_pr_size.sh origin/main HEAD
# tide-server + tide-bot --mode check on both terrains (tidepool + openwater/archipelago)
```

CSV rows are derived from the saved ABBA JSONs with the `research/cpu_results.csv` header
(`exp=0040`, `label=e3-2-base` / `e3-2-dense32`, `rep` per side, `git_sha` per side,
`governor=powersave`), so no extra benchmark runs are needed beyond the ABBA set.

## Acceptance criteria (from issue #41, written before the official runs)

1. **CPU gate:** on CV-passing ABBA runs (>=3 blocks = 6 pairs), the primary
   `fanout_pack_ms_p99` (lower-better) improves **>=5%** median with sign consistent in
   >=4/6 pairs, **or** the declared phase reduction `fanout_pack_ms_p50` improves **>=5%**
   with sign consistent and `total_tick_ms_p50` no regression >2%; **and**
   `total_tick_ms_p50` guard regresses <=2%; **and** bytes/neighbors drift <=±3%.
2. **CV gate:** per-side CV <5% (powersave) on `total_tick_ms_p50`.
3. **Correctness:** `cargo test --release` green including the O(N²) zero-set oracle
   (0 violations); new `push_units` tests cover the unit boundaries and exact coverage.
4. **Server-affecting checks:** `tide-bot --mode check` 25/25 CONFORMANT on both terrains
   (tidepool + archipelago/openwater); fair-play audit (no bot special-casing, no kernel
   bypass; scheduling only).
5. **Verdict drives action:** PASS -> keep the implementation (code PR, evidence linked).
   FAIL -> no behavior merge: restore uniform 64, evidence-only PR (0 code LOC) with
   README/CSV/INDEX/SESSION, close #41 `rejected`.

## Pilot screening (disclosed, not gate evidence)

A temporary pilot binary exposed env knobs (`FANOUT_UNIT`, `FANOUT_SCHED`,
`FANOUT_DENSE_UNIT/MIN`) so variants could be screened in one binary; the knobs were removed
before the official set. All pilot raw JSONs and verdicts are retained under
`research/runs-cpu/0040-pilot-*`. Pilots are single sets with 2-4 pairs; CV-invalid ones are
listed as invalid, never as wins.

| Pilot (A -> B) | Blocks / pairs | Runner | CV A/B (tot50) | `fanout_pack_ms_p50` | `fanout_pack_ms_p99` | `total_tick_ms_p50` |
|---|---|---:|---|---:|---:|---:|
| unit 64 -> 32 (all cells) | 1 / 2 | INCONCLUSIVE (CV) | 12.34% / 3.32% ✗ | +6.87% | -8.11% | +6.67% |
| LPT sort -> occupancy buckets | 1 / 2 | INCONCLUSIVE (CV) | 6.77% / 1.56% ✗ | +5.84% | +8.93% | +5.07% |
| LPT sort -> no sort (cell order) | 1 / 2 | INCONCLUSIVE (CV) | 9.90% / 11.45% ✗ | +1.52% | +2.70% | +1.80% |
| dense unit 64 -> 32 (`len>=128`) | 2 / 4 | **PASS** | 4.55% / 0.68% ✓ | +1.07% | **-10.32%** | +0.86% |

Reading: removing the LPT sort or bucketing it does not help (the sort is cheap and the
bucket scan loses more than it saves); 32-viewer units everywhere trade p50 for p99; the
dense-only variant keeps p50 and still moves p99, so it is the variant carried to the
official gate. The dense pilot's absolute times (fanout p50 ~65 ms) were inflated by
concurrent host load, so only its paired deltas are informative.

## Results

Official ABBA command as pre-registered (baseline `/tmp/opencode/e32-baseline` binary SHA-256
`44365ec1…`, candidate worktree binary SHA-256 `8d2cb0e5…`, governor `powersave`). The shared
4-core laptop is heavily loaded by concurrent agents; every attempt is retained.

| Attempt | Raw dir | Blocks | Runner | CV A/B (tot50, <5%) | `fanout_pack_ms_p50` | `fanout_pack_ms_p99` (primary) | `total_tick_ms_p50` (guard) |
|---|---|---:|---|---|---:|---:|---:|
| 1 (warmups) | `research/runs-cpu/0040-dense32-ab` | 3 | INCONCLUSIVE | 21.35% / 14.58% ✗ | +11.39% | −0.10% | +11.27% ✗ |
| 2 (3×1 block, cooldowns) | `research/runs-cpu/0040-dense32-ab2*` | 3 | INCONCLUSIVE | 49.98% / 10.05% ✗ | −2.10% | −0.79% | −3.00% |
| 3 (no warmups) | `research/runs-cpu/0040-dense32-ab3` | 3 | INCONCLUSIVE | 18.98% / 6.46% ✗ | −0.29% | +13.27% | −0.08% |
| 4 (2 warmups/side) | `research/runs-cpu/0040-dense32-ab4` | 3 | INCONCLUSIVE | 5.73% / 6.90% ✗ | −2.44% | **−9.01%** (5/6 signs) | −2.84% |
| 5 (2 warmups/side) | `research/runs-cpu/0040-dense32-ab5` | 6 | INCONCLUSIVE | 8.97% / 5.26% ✗ | +0.62% | −0.97% (5/12 signs) | +0.68% |

Warmup runs (not reps): `research/runs-cpu/0040-warmup*`. No attempt passed the CV gate, so none
is gate evidence (the per-attempt medians are shown only to disclose what was measured).
Attempt 1 drifted monotonically upward (37 → 50 ms, thermal / external load); attempt 2 had one
86 ms baseline outlier (CV 63.9% in its block 2) and a hot third block; attempt 3's first
baseline run (29.0 ms) was the known first-run boost (no warmup pilot), inflating baseline CV
to 19.0%; attempts 4–5 were run with two warmup runs per side (thermal soak) and still missed
CV (5.73/6.90% and 8.97/5.26% vs the 5% powersave limit). Attempt 2's block 1 alone was
CV-valid (4.92% / 1.35%) and showed `fanout_pack_ms_p50` −3.49%, `fanout_pack_ms_p99` +1.03%.

The pre-registered phase-reduction alternative was also scored on the same saved JSONs for the
two climatologically best attempts (`research/runs-cpu/0040-verdict-p50-attempt{4,5}.json`):
attempt 4 `fanout_pack_ms_p50` −2.44% (5/6 signs), attempt 5 +0.62% (5/12) — both below 5% and
both CV-invalid. 72 CSV rows (`exp=0040`, labels `e3-2-base`/`e3-2-dense32`, side CV in
`cv_total_tick_ms_p50_pct`) were derived from the saved ABBA JSONs with the existing header.

## Verdict

**rejected** — no CV-valid official set met the pre-registered gate. Across five retained
attempts the primary `fanout_pack_ms_p99` moved −0.1%, −0.8%, +13.3%, −9.0%, −1.0% (the one
promising −9.0% set had 5/6 improved pairs but CV 5.73/6.90% ✗), and `fanout_pack_ms_p50`
moved +11.4%, −2.1%, −0.3%, −2.4%, +0.6%. The single CV-valid pilot (4 pairs, host inflated)
was not reproduced. There is no consistent, CV-valid ≥5% win to merge, so the prototype is
discarded: `UNIT_VIEWERS = 64` for every cell again (one line-variable behavior unchanged),
and this branch carries only evidence. Revive only by re-gating the described dense-unit
candidate on a quiet host.

## Correctness & checks (prototype tree, before revert)

- `cargo test --release`: **82 pass** (28 tide + 2 tide-bot + 2 tide-bridge + 37 tide-server
  incl. the O(N²) zero-set oracle → 0 violations and the 2 new `push_units` tests + 10
  `bench_fanout` + 3 `bench_tx`).
- `tide-bot --mode check`: tidepool **25/25 PASS**, openwater/archipelago **24/24 applicable
  PASS** (the map has no locked layers, so the locked-LAYER row is N/A) — both CONFORMANT,
  server `slow-kicks 0 udp-tx-drops 0`.
- Clippy on `tide-server --lib`: no warning in `fanout.rs` (24 pre-existing warnings elsewhere
  unchanged).
- `check_file_limits.sh`: OK. `check_pr_size.sh origin/main HEAD` on the stacked branch reports
  #71's 498 LOC until #71 merges; the E3.2 change itself is **81 changed code LOC**
  (`+72/−9` in `fanout.rs`), and the final evidence-only tree is **0 code LOC** vs
  `origin/feat/e2-3-enqueue`.
- Fair play: scheduling only (work-unit bounds), no bot special-casing, no protocol or
  networking change, frozen v1 core untouched.

## Rollback

Applied on this branch: the prototype commit is reverted; `fanout.rs` returns to uniform
64-viewer units. `origin/feat/e2-3-enqueue`/`origin/main` are untouched. No data migration.
