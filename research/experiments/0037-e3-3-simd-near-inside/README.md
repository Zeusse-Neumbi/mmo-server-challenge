# 0037 — E3.3 SIMD expansion (AVX2/AVX-512F, bit-exact) for NEAR / INSIDE_NOW loops

**Status:** decided — **rejected** (evidence-only PR, 0 code LOC; the
candidate implementation was built, tested and benchmarked, then reverted).
Two full ABBA attempts were run and both are retained below.
**Source:** leaf issue #42 (v4 E3.3), epic #24; plan
`research/plans/06-v4-scale/03-hotpath-cpu.md` §E3.3 + master §2/§4.
**Numbering note:** 0034–0036 are expected by concurrent E3 leaves (#36/#40/#44
on their own branches, not on this branch's `origin/main` base `8a22f3c`), so
this experiment is **0037** everywhere (CSV `exp`, raw dirs, this README).

**Bottleneck:** B1 fan-out scan CPU. Scan (`build_view`) is ~83 worker-ms p50 vs
~28 pack at the frozen M0 (exp 0031): the dominant phase. Existing SIMD
(`game/simd.rs`) covers only the `PARTIAL_PERIMETER` and `LEAVE_ONLY` cell
scans; the `NEAR` perimeter loop and the `INSIDE_NOW` prev4 loops are scalar.
Exp 0012's per-candidate AVX2 prefilter was neutral-to-negative on the old
bench (row segments were already circle-clipped, so the distance test was not
the cost) — this leaf re-tests on the corrected `converge` bench and must not
assume the old result.

## Hypothesis (pre-registered in issue #42 / plan §E3.3 before runs)

> Explicit masked non-FMA AVX2 (8-wide) / AVX-512F (16-wide) kernels for (a) the
> `cell_near` squared-distance filter and (b) the `INSIDE_NOW` prev4
> (`prev4_id == gid && dx*dx+dy*dy <= AOI2`) masks, with runtime CPU-feature
> dispatch and a bit-identical scalar fallback, cut the peak-window fanout on
> the corrected 20k `converge` bench by **≥5%** with **no p50 regression**.
> The kernels use only sub/mul/add/cmp (never FMA), so lane results are
> IEEE-754 bit-identical to the scalar expressions, including exact-boundary
> (`== r2` → in), NaN (→ out), zero and large-coordinate cases.

## Independent variable

One variable: scalar vs SIMD for the two loop families, in one binary with
runtime dispatch (`is_x86_feature_detected!`, cached in `OnceLock`; level 2 =
AVX-512F, 1 = AVX2, 0 = scalar). Baseline binary = `origin/main` `8a22f3c`
(no new kernels); candidate = this branch. Host CPU (i7-1165G7) reports
`avx2 avx512f avx512dq avx512vl avx512bw fma`.

Scope: `crates/server/src/game/{simd.rs,cells.rs}` (+ unit tests). No change to
`in_disc`, no FMA, no change to emitted INFO/STATE/LEAVE/CHAT sets or order.

## Held constant

Master plan §4: same binary flags (native release,
`RUSTFLAGS="-C target-cpu=native"`), seed 42, archipelago terrain
`submissions/openwater-zeusse-neumbi/terrain.txt`, 20,000 players, 4 workers,
`--mode pack`, `converge` scenario, 700 measured ticks, warmup 40, pinned
`taskset -c 0-3`, sequential interleaved ABBA runs via
`research/bench/cpu_ab.sh`, governor `powersave` (recorded; CV gate <5%).

## Commands (pre-registered)

```bash
RUSTFLAGS="-C target-cpu=native" cargo build --release -p tide-server --example bench_fanout
# baseline binary saved from 8a22f3c before any edit:
#   /tmp/opencode/e33/base/bench_fanout  SHA-256 3af91ba7…4b068
# candidate binary: target/release/examples/bench_fanout

# ABBA A/B, 3 blocks = 6 matched pairs, all under the host-wide bench flock:
flock /tmp/opencode/mmo-cpu-bench.lock -c 'cd <worktree> && \
  bash research/bench/cpu_ab.sh --pairs 3 --out-dir research/runs-cpu/0037-ab \
    --baseline-cmd  "taskset -c 0-3 /tmp/opencode/e33/base/bench_fanout --players 20000 --workers 4 --terrain submissions/openwater-zeusse-neumbi/terrain.txt --seed 42 --ticks 700 --warmup 40 --scenario converge --mode pack --json > \"\$CPU_AB_OUT\"" \
    --candidate-cmd "taskset -c 0-3 ./target/release/examples/bench_fanout --players 20000 --workers 4 --terrain submissions/openwater-zeusse-neumbi/terrain.txt --seed 42 --ticks 700 --warmup 40 --scenario converge --mode pack --json > \"\$CPU_AB_OUT\"" \
    --primary window5s_mean_fanout_ms_median --direction lower --min-improvement-pct 5 \
    --guard-metric total_tick_ms_p50 --guard-max-regression-pct 2 \
    --cv-metric window5s_mean_fanout_ms_median --governor powersave \
    --drift-metrics avg_bytes_per_player_s,avg_neighbors \
    --out research/runs-cpu/0037-ab/verdict-peak.json'

# Secondary report only (same 12 runs; no cherry-picking):
#   cpu_ab.sh --dry-run (file mode) over the saved JSONs with
#   --primary fanout_pack_ms_p99 --direction lower --min-improvement-pct 5 \
#   --cv-metric total_tick_ms_p50 --governor powersave \
#   --out research/runs-cpu/0037-ab/verdict-p99.json
```

Raw runs (gitignored): `research/runs-cpu/0037-ab/<timestamp>-<pid>/` (12 JSONs
= 6 A + 6 B, plus verdict JSONs). Durable rows: `research/cpu_results.csv`
exp `0037`, labels `e33-a-20000-converge` / `e33-b-20000-converge` (6 reps per
side, `git_sha` per side), appended with the `cpu_bench.sh` schema from the
paired A/B JSONs.

## Acceptance criteria (pre-registered; exact issue/plan threshold)

1. **Primary:** `window5s_mean_fanout_ms_median` (the frozen M0 peak-window
   mean fanout anchor, exp 0031) improves **≥5%**, sign improved in ≥4/6
   pairs, `cpu_ab.sh` verdict **PASS**. *Gate statistic:* `cpu_verdict.py`
   compares the **median of each side** (6 A runs vs 6 B runs) and reports the
   relative change between those two medians; the per-pair signs are counted
   separately and are not the gate statistic.
   *Interpretation note:* the issue says "peak p99/fanout ≥5%". M0 deliberately
   demotes single-tick/p99-like maxima to diagnostics (CV 23% on this host,
   exp 0031), so the pre-registered primary is the stable M0 peak-window mean
   anchor; `fanout_pack_ms_p99` is reported as a secondary with the same 5% bar
   (its verdict is not used to cherry-pick a keep).
2. **Guard:** `total_tick_ms_p50` regression **≤2%**.
3. **CV:** <5% per side on the primary anchor and on `total_tick_ms_p50`
   (powersave). Traffic invariants: `avg_bytes_per_player_s` and
   `avg_neighbors` drift ≤3% (expected exactly 0 — the change must not alter
   visible output).
4. **Correctness:** non-FMA kernels bit-identical to scalar on random +
   adversarial fixtures (exact boundary, 1 ulp in/out, NaN, ±inf, −0.0,
   subnormal, huge coordinates, id equal/mismatch); `cargo test --release`
   green incl. the O(N²) visibility oracle with **0 violations**; existing
   tests unchanged and passing; scalar fallback tested; portable
   non-x86/non-AVX build path compiles.
5. **Server-affecting:** oracle 0 violations + `tide-bot --mode check`
   **25/25 CONFORMANT on both terrains** (tidepool + archipelago/openwater) +
   fair-play audit (identical code path for bots/humans, no bot special-casing).
6. **Verdict drives action:** PASS → keep implementation (runtime dispatch,
   scalar fallback) in a ≤500-code-LOC PR. FAIL → evidence-only PR (0 code
   LOC), close #42 `rejected`, keep the scalar default; no behavior merge.

**Rollback:** reject branch/revert PR; `simd` stays runtime-detected with the
scalar fallback (no default changes).

## Implementation (candidate, reverted after the gate)

`game/simd.rs` gained `mask_now` (distance-only `(n, now_mask)`, AVX2 8-wide /
AVX-512F 16-wide, non-FMA sub/mul/mul/add/cmp) with a scalar fallback
`mask_now_scalar`; `game/cells.rs` used it in `cell_near` (perimeter filter) and
used the existing `mask_prev` in both `INSIDE_NOW` prev4 loops (bulk-span INFO
test and the survey in-now branch). Every vector lane's per-entity body is the
unchanged scalar code, driven by mask bits, so emitted sets/order are
identical by construction. 169+/2− lines in `simd.rs`, 101+/30− in `cells.rs`
(349-line patch tracked at
`research/experiments/0037-e3-3-simd-near-inside/candidate-simd.patch`,
SHA-256 `4adbcf41…c085f`; applies to `origin/main` `8a22f3c`); both files stay
≤500 lines (452 / 370).

New unit tests (passed on this AVX-512 host, `RUSTFLAGS="-C target-cpu=native"
cargo test --release -p tide-server --lib simd`: 4 pass):
`mask_now_bit_identical_random_and_adversarial` and
`mask_prev_bit_identical_random_and_adversarial` check every 8/16-wide chunk
and short scalar tail against the scalar expression over adversarial lanes
(exact boundary `==r2` → in, ±1 ulp either side, NaN, ±inf, −0.0, subnormal,
1e30 huge, diagonal in/out, id equal/mismatch/wrapping), plus the pre-existing
`masks_bit_identical_to_scalar` / `intrinsics_bit_identical_to_scalar`. The
full O(N²) visibility oracle (`zero_set_visibility_oracle`) passed on the
candidate tree (31 lib tests) and on the final tree. Candidate `bench_fanout`
SHA-256 `3dba3fe6…d8f8` vs baseline `3af91ba7…b068`.

## Results

Both attempts: 20k `converge` ×700 ticks, warmup 40, 4 workers, seed 42,
archipelago terrain, `taskset -c 0-3`, powersave, 3 ABBA blocks (6 pairs) via
`cpu_ab.sh`, every command under
`flock /tmp/opencode/mmo-cpu-bench.lock`; `pgrep` showed no other bench process
before each set. A = baseline `8a22f3c`, B = SIMD candidate.

| Attempt | Raw dir (`research/runs-cpu/0037-ab/…`) | Anchor A → B (median) | Δ anchor | p99 Δ | tot50 guard A → B | Δ guard | Sign (need ≥4/6) |
|---|---|---:|---:|---:|---|---:|---:|
| 1 | `20261216-130406-982394` | 35.510 → 38.363 ms | **+8.03%** | +7.20% | 38.655 → 41.089 ms | **+6.30%** | 1/6 |
| 2 | `20261216-131310-989767` | 35.807 → 38.578 ms | **+7.74%** | +7.02% | 38.481 → 41.061 ms | **+6.70%** | 2/6 |

Positive Δ = candidate **slower** (lower is better). The Δ column is the
change between side medians (the gate statistic). For transparency, the median
of the six per-pair deltas is +10.90% (attempt 1) and +4.14% (attempt 2) — same
direction, but not the gate statistic. Verdict JSONs regenerated
deterministically from the retained runs in file mode:
`verdict-peak-<attempt>.json`, `verdict-p99-<attempt>.json` (all four:
`INCONCLUSIVE`, primary Δ +7.0…+8.0%).

Phase split (`scan_worker_ms_p50`, worker-summed, sampled): attempt 1 A median
93.3 → B 102.3 ms (+9.7%); attempt 2 A ~91.9 → B ~102.4 (+11.4%). Pack is
unchanged. `avg_bytes_per_player_s` (115,064.58) and `avg_neighbors` (413.35)
are identical in all 24 runs (drift 0%) — the kernels changed no output, as
designed.

## CV / governor note (all attempts retained)

Governor **powersave** on every invocation. Anchor CVs per side: attempt 1
A 4.03% / B 6.13%; attempt 2 A 11.04% / B 3.85%; `total_tick_ms_p50` CVs
inform the p99 verdicts (A 2.79% / B 5.57%; A 5.77% / B 5.39%). Both attempts
are therefore formally CV-invalid on at least one side (runner `INCONCLUSIVE`,
exit 2) on this shared powersave laptop. Per `research/METHOD.md` the formal
gate result is therefore **inconclusive and calls for a rerun**, not a measured
loss or win. The candidate is still **rejected for merge** (not kept) and stays
reverted, because there is no evidence of improvement and the observed
direction is consistently worse: (a) the pre-registered threshold is ≥5%
*improvement* and both attempts show a +7.7…8.0% **regression** on the stable
anchor and +7.0…7.2% on p99; (b) the `total_tick_ms_p50` guard regression
(+6.3/+6.7% vs a 2% limit) also points the wrong way, though it inherits the CV
caveat; (c) sign consistency is 1/6 and 2/6, never the required 4/6; (d) the
pair deltas are adjacent-run matched, so host drift affects both sides of a
pair. Reviving requires a valid rerun on a quieter host; these attempts are
retained and no run was discarded.

## Bottleneck addressed / mechanism

Intended B1 (scan). The measured mechanism is the opposite: with AVX-512F
available the dispatch runs the 16-wide kernels, but in these loops most lanes
are inside NEAR/AOI, so masks rarely skip work while every chunk pays vector
setup + mask extraction, and Tiger Lake AVX-512 downclocking adds cost. This
matches the earlier evidence (exp 0012 per-candidate prefilter neutral-negative;
exp 0021 kept the perimeter SIMD but reverted the extended SIMD, native −4%).
The mechanism is local (powersave laptop) and must not be assumed on the
official box; the gate result is the same as the prior attempts.

## Verdict

**rejected for merge** (not kept): the formal runner verdict is
`INCONCLUSIVE` because the CV gate failed, so per `research/METHOD.md` the
performance conclusion is inconclusive and would need a rerun; the observed
direction is slower in both attempts, so there is no basis to keep the
candidate. Candidate code reverted on-branch: `game/simd.rs` and
`game/cells.rs` are byte-identical to `origin/main` `8a22f3c`; the only merged
changes are this README (+ tracked patch), INDEX/SESSION notes and the 24
retained `cpu_results.csv` rows (exp `0037`, labels
`e33-a-20000-converge` / `e33-b-20000-converge`, `git_sha 8a22f3cbb8b2` for
both sides since the candidate was uncommitted; durable candidate identity =
binary SHA-256 above + `candidate-simd.patch`). 0 code LOC.

**Rollback:** already applied on this branch (code reverted). `simd` stays
runtime-detected with the scalar fallback and no default changed. To revive:
reapply `candidate-simd.patch` and re-gate on a quieter host / with AVX2-only
dispatch.
