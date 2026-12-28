# Openwater v4 — Scale 19,000 → 20,000 → 21,000 → 22,000+ (Issue-Based Plan)

Date: 2026-12-16. Deadline: **2026-12-26**. Code freeze: **2026-12-24**.
Baseline: **v3 `37d1723` official = 19,000 players** (PR #13, run `49636474991`).
Fallback/best-proven snapshot: v3 `37d1723` (19,000); v1 `3db025b` (11,500); v2
`d01b7f5` (11,000, do not use — server died near 12k).

> **2026-12-17 benchmark addendum:** the local benchmark audit found that the
> old pack-mode `bench_fanout` omits production fanout work-units, session/TX,
> kernel send and `flush_workers`, and runs on 4 local cores vs hosted 8 vCPU.
> Its gate assumptions are superseded by `research/plans/07-bench-v2/` (Epic
> #79): only shared hot-path CPU and deterministic invariants are hard-gated
> locally; TX/sender/topology changes require full-send + matched budget or
> official evidence. Old pack-mode E2/E3.2 conclusions are **superseded for
> gating** (kept as historical evidence): re-gate them with Bench v2
> `inline-send` + matched core budget (still `topology_limited` on <8 cores) or
> an official milestone. Bench v2 is implemented through B11 (B6 sender mode
> remains conditional); exact commands, profiles, caps and the hard/full-send/topology/
> official tiers are in `research/METHOD.md` ("Bench v2 fast benchmark").

This plan replaces the ad-hoc experiment queue with **6 epics → 27 leaf issues**.
Each phase is an epic issue; each leaf is one small, benchmark-first PR. A leaf
whose diff would exceed **500 changed lines of code** is not a leaf: split the
issue/PR before implementation. Sole exception: a maintainer-approved one-time
design-package bootstrap PR introducing `design/` when the base lacks it, capped
at 25,000 design code LOC by `scripts/check_pr_size.sh` (see `CONTRIBUTING.md`).
Every PR is reviewed by **CodeRabbit** and every
actionable comment must be addressed and resolved before merge.

---

## 1. What the 19,000 official run proved (deep artifact autopsy)

Source: `research/experiments/0025-v3-official-19k/README.md` and run
`49636474991` artifacts (`ramp.json`, `hold19000.json`, `server-*.log`, ENA).

| Stage | Result | Numbers |
|---|---|---|
| Ramp 19,000 | PASS | p50 12 / p95 25 / p99 30 ms, input 84/90 ms, visibility 100%, 0 missed/dropped |
| Ramp 19,500 | FAIL | p50 12 / p95 **63** / p99 **100** ms — jitter only |
| Ramp 20,000 | FAIL | p50 **106** / p95 122 / p99 130 ms, missed 0.17%, drops 0 |
| Hold 19,000 | **PASS** | p50 12 / p95 **25** / p99 **47** ms, input 84/90, visibility 100.000% (100.9M checks), 0 missed/dropped |
| Hold-window traffic | — | 72,056 B/p/s (~10.95 Gbps avg), tie-break whole-run 52,671 B/p/s |
| ENA / drops | clean | all `*_allowance_exceeded = 0`, slow-kicks 0, udp-tx-drops 0 |

### 1.1 Current official leaderboard (posted runs, 2026-12-16)

| Rank | Entry | Score | Hold p95/p99 | Hold-step B/p/s | Notes |
|---|---|---:|---:|---:|---|
| 1 | Hell Casino #3 | 22,000 | 19 / 40 ms | 88,161 (~15.5 Gbps) | Nelua; ENA exceeded 3.9M; 23k hold fails p99 269 ms |
| 2 | DOORBUSTER #8 | 20,000 | 27 / 34 ms | 79,303 (~12.7 Gbps) | old commit `effe7f3`; v7.3 head unbenchmarked |
| 3* | **Openwater #13** | **19,000** | **25 / 47 ms** | 72,056 (~10.95 Gbps) | *first of the 19k ties on p99 tie-break |
| 3* | ABYSS #9 | 19,000 | 25 / 51 ms | 71,383 | fails 20k (p95 100/p99 150) |
| 3* | Ghost Town #6 | 19,000 | 20 / 88 ms | 78,358 | 20k hold collapses 892/1181 ms |
| 6 | Snow Man's Land #7 | 17,000 | 11 / 15 ms | 46,445 | regressed from 18k on new head |

Ladder: **20k = tie DOORBUSTER #2** (would lose 34 ms vs 47 ms p99 tie-break unless
p99 improves to <34 ms or score ≥21k); **21k = clear #2**; **22k = tie Hell #1**
(Hell p99 40 ms; needs lower p99 or 23k for sole #1). Top-5 floor is now 19k.

### 1.2 The real wall: the 30-second hotspot convergence spike

Server hold-19k log, full population only (5 s windows):

| Phase after hotspot jump | Fanout avg | Out | Late ticks |
|---|---:|---:|---:|
| Steady after crowd settles | 35–37 ms | ~1.1 GB/s (~58k B/p/s) | 0 |
| Transit/convergence (~phase 19→620) | rises 35 → 41 → **47.3 ms** | rises to **2.01 GB/s** (~105.8k B/p/s) | up to **63 / 5 s** |
| Peak window | 47.3 ms avg, 53.8 ms worst | 2.0 GB/s (~16 Gbps burst) | 63 |

The same peak appears at 19.5k (47.8 avg / 53.9 worst / 56 late) and 20k
(48.6 / 54.3 / 60 late). **Steady state is fine; the ~30 s spike crosses the
50 ms tick budget.** Once the tick loop falls behind enough, `rebase_ticks = 2`
shifts the server schedule ~100 ms. The bot measures jitter against the best
schedule in a rolling 600-tick (30 s) window, so one rebase makes ~100 ms
appear as the median jitter for the rest of the judged window (20k p50 106 ms).
At 19.5k only the tail crosses the 50/100 ms thresholds (p95 63/p99 100).

Comparisons:
- Our **steady/peak backend efficiency is already near DOORBUSTER 20k** (fanout
  ~35–37 ms steady vs 31–34 ms; peak 47.3 vs 45.7 ms), but our **late-tick tail
  is much worse** (213 vs 26 in 5-min hold), and our engine peaks at 19k while
  DOORBUSTER's holds 20k. ABYSS 19k fails 20k the same way. Ghost 19k collapses
  at 20k. Hell 22k is a different efficiency class: Nelua, 32u cells, ~1 user
  core + ~3.5 system cores, 22–28 Gbps bursts, bounded worker→sender queue.
- **Network is not the wall at 19k**: ENA counters are zero and bursts reach
  ~16 Gbps without allowance counters. AWS lists c6in.2xlarge at 12.5 Gbps
  baseline with burst up to 40 Gbps; Hell passes 22k at 15.5 Gbps with ENA
  exceeded counters. CPU/tick headroom during the convergence spike is binding.

### 1.3 Why local experiments missed this (must fix before optimizing)

- `bench_fanout/scenario.rs` `apply_jump` keeps each Swarmer's `home_offset`
  (`target = new_spot + home_offset`): the crowd **translates in parallel**.
  Real bots flow-field to the new hotspot center, **compress while converging**,
  then spread to personal spots within 1.5 radii. That produces the official
  phase-620 spike (fanout 35→47 ms, bytes 2×); the local bench stays flat ~31 ms.
- Bench role mix is 45% Swarmer / 25% Camper / 20% Roamer / 5% Churner /
  5% Tester; official bots are 40% Wanderer / 40% Swarmer / 20% User.
- Bench `fanout_pack_ms` excludes kernel `sendmmsg`/GSO cost and has no phase
  breakdown (scan vs pack vs send), no late-tick window model, and no per-5s
  peak metrics. Production logs also lack scan/pack/send split and RSS.
- Local host is `powersave`, `perf_event_paranoid=4`; host load caused 20–40%
  variance in 0024. Evidence needs CV-gated ABBA and quieter runs.

---

## 2. Hard rules (apply to every epic, leaf and PR)

1. **Frozen v1 contract** (`docs/CORE.md`, `docs/PROTOCOL.md`): exact 5 u/tick
   `f32` terrain movement, 20 Hz tick counter from 0, AOI enter 150 / never
   >155, near ≤50 every tick, far ≥ every 4th tick, USE cooldown/`REJECT 15`,
   LAYER order `16` then `17`, datagrams ≤1400 B, malformed core frames drop
   client.
2. **Fair play:** zero bot special-casing; identical code path for bots and
   humans; action-reply extensions only; normal kernel networking only (no
   AF_XDP/DPDK/raw sockets/packet eBPF/custom kernels/`tc fq` on ENA); `setup.sh`
   sysctl-only.
3. **CPU-bench-first gate:** every engine/gameplay leaf has a pre-registered,
   falsifiable claim and runs the **CPU bench before** opening/merging its code
   PR. Full protocol in §4. A leaf that does not pass its CPU-bench acceptance
   gate is **rejected and rolled back** (no merge of the behavior change) with
   the evidence recorded; if a merged change later regresses integration, it is
   reverted with a new PR.
4. **One variable per leaf:** one independent change; controls fixed (seeds
   hotspot 42 / bot 12345, same build flags, pinned CPU, same terrain, same
   scenario/players/ticks).
5. **Leaf = one PR ≤500 changed lines of code.** Exceeding 500 changed code
   lines means the issue is not a leaf: split it into smaller issues/PRs before
   implementation. Definition: sum of additions + deletions from
   `git diff --numstat origin/main...HEAD` over hand-written code files
   (`.rs`, `.js`, `.mjs`, `.html`, `.sh`, `.py`, `.css`, `.toml`, `.yml`, `.yaml`), excluding
   `Cargo.lock` and generated/mirror copies that are byte-identical to already
   reviewed root files. The existing ≤500 lines/file gate remains (now covering
   `.mjs` and `.html` too). **Bounded one-time design bootstrap exception:** when
   the base branch has no `design/` tree, a single maintainer-approved PR that
   first introduces the standalone `design/` package is excluded from this LOC
   total up to 25,000 design code LOC (`PR_SIZE_DESIGN_CAP`, enforced by
   `scripts/check_pr_size.sh` with fixture tests in
   `scripts/check_pr_size_selftest.sh`); once `design/` exists on the base branch,
   normal ≤500-LOC rules apply. See `CONTRIBUTING.md`.
6. **CodeRabbit before merge (major-blocking, minor-deferrable):** every PR
   keeps CodeRabbit enabled and waits for review. **Major/critical/blocking**
   findings are merge stoppers: fix them (or explicitly justify/waive in the
   PR) and have **zero unresolved major threads** before merge.
   **Minor/nitpick** findings are non-blocking after the per-PR round limit:
   record them in a follow-up GitHub issue labelled `coderabbit-minor` (linked
   from the PR and `research/CODE_REVIEW_FOLLOWUPS.md`) and proceed. **Max 3
   CodeRabbit review rounds per PR**; if a later round surfaces remaining
   minors, defer/record them; if a later round surfaces a new major, fix that
   major before merge. Fork CI (`Modularity & syntax`, `Rust tests`) and
   upstream submission CI (if touched) must be green. No direct `main` commits.
7. **Evidence on the filesystem:** every leaf records pre-registration,
   baseline/candidate raw run paths (git-ignored `research/runs*/`), durable CSV
   rows (`research/cpu_results.csv`, `research/results_v2.csv` where relevant),
   an experiment `README.md`, and updates `research/INDEX.md` + `SESSION.md`.
   Corrections are new runs/rows; never edit old raw artifacts.
8. **Rollback is explicit:** each leaf states its rollback (reject branch/no
   merge, revert PR, env flag default off, or restore previous map). Milestone
   official runs always keep the **current highest-scoring proven green SHA**
   at rollback time (initially `37d1723` = 19,000; superseded whenever M1/M2
   official improves and passes CI). A worse official score triggers rollback
   of upstream PR #13 to that best-proven SHA — never a hard-coded older SHA.
9. **Deadlines/budget:** code freeze **Dec 24**; deadline **Dec 26**. Plan for
   at most 2–3 more official runs (maintainer label turnaround + 30–60 min
   run). Never leave an unproven commit at PR #13 HEAD.

---

## 3. How leaves and epics are tracked

- Every epic has one **epic issue** (labels `epic`, plus area labels) listing its
  sub-issues, exit gate and rollback rule. Epics are tracked via GitHub
  sub-issues links and checklists.
- Every leaf has one **leaf issue** (labels `leaf`, plus area labels) containing:
  Objective, Scope/Files, Estimated code LOC (must be ≤500; split rule),
  Preconditions, CPU-bench-first protocol with exact acceptance thresholds,
  Completeness checklist, Evidence, Rollback, and `PR: TBD`.
- **Issue lifecycle:** `Open` → (prototype on branch; CPU bench + evidence) →
  `Keep` (open code PR ≤500 LOC, CodeRabbit + CI green, merge) or `Reject`
  (open docs/evidence-only PR, record verdict, close issue; no behavior merge)
  or `Rollback` (revert merged code PR with a small PR, record). A leaf is only
  closed when its evidence is merged or linked and its checklist is complete.
- **Epic exit:** all sub-issues closed with recorded verdicts and the epic's
  aggregate acceptance gate met. Proceeding to the next epic (or official run
  milestone) requires the epic gate + completeness checklist, not chat context.

Detailed per-epic docs (also the issue body source):
- [00-governance.md](00-governance.md) — Epic 0: delivery governance & PR sizing
- [01-benchmark-fidelity.md](01-benchmark-fidelity.md) — Epic 1: CPU bench fidelity, phases, send microbench, golden baseline
- [02-tx-pipeline.md](02-tx-pipeline.md) — Epic 2: bounded TX pipeline (target 20k)
- [03-hotpath-cpu.md](03-hotpath-cpu.md) — Epic 3: hot-path CPU compression (target 21k)
- [04-peak-flattening-map.md](04-peak-flattening-map.md) — Epic 4: peak-flattening terrain/game (21–22k)
- [05-validation-release.md](05-validation-release.md) — Epic 5: validation, sync, official benchmark & rollback ladder

Epic order: **E0 → E1 → E2 → (E3 ∥ E4 candidates) → E5 milestone 1/2**. Do not
start E2/E3/E4 code before E1's golden baseline is merged and accepted.

---

## 4. CPU-bench-first protocol (mandatory for every leaf)

### 4.1 Harness (fixed in Epic 1 before use)

- Harness A: `bench_fanout` on cores `0-3` via `research/bench/cpu_bench.sh`,
  native release build (`RUSTFLAGS="-C target-cpu=native"` unless NATIVE=0),
  scenarios: existing `steady` / `transit` / `mixed` (preserved for history) +
  new **`converge`** (official 40/40/20 role mix, Swarmer flow to hotspot center
  then spread to 1.5 r, 700 measured ticks covering full convergence + jump at
  m_idx=0) with per-phase timings (scan/pack/queue-send), production-faithful
  absolute-deadline late-tick windows grouped by modeled elapsed time, per-5 s
  peak fanout/bytes (plus separate steady-state sample), p50/p95/p99/max,
  allocs, RSS.
- Harness B (`bench_tx` / `--mode send-null`): real Packer + `sendmmsg`/GSO
  send path over loopback/discard using the converge packet mix — measures
  kernel send cost, syscalls, batch effects without bots.
- Standard command after E1 (exact names may be finalized in E1.4):
  `bash research/bench/cpu_bench.sh --exp NNNN --label <base|cand> --scenario converge --players 20000 --workers 4 --ticks 700 --warmup 40 --reps 3 --terrain submissions/openwater-zeusse-neumbi/terrain.txt --seed 42`
- Controls: same binary/flags, seeds, terrain, workers, host; runs strictly
  sequential; record governor, load, temp, commit, diff in `meta.txt`.
- ABBA×3 interleaved pairs baseline/candidate where practical; if pilot is
  marginal, run full 3 pairs. Report medians and per-pair signs; CV on
  `total_tick_ms_p50` must be <3% (performance) or <5% (powersave, documented).
- **Deadline model (production-faithful):** start `now=0, next=0,
  window_start=0`; for each measured tick duration `d`, in this exact order:
  `now += d; t_end = now; next += 50ms`; **then** the report/window check at the
  end of tick work — **after `now += d` and before sleep-to-deadline**:
  `if t_end - window_start >= 5 s { report window; late = 0; window_start = t_end }`
  (close on the **pre-sleep** tick-end time `t_end`, never on post-sleep `now`);
  **only after that** classify the current tick: `if now < next { now = next }`
  (production sleeps until the absolute deadline on an on-time tick) `else { late++;
  if now - next > 2*50ms { next = now } }` (rebase_ticks=2 in
  `crates/server/src/game/mod.rs`). Because the window closes **before** the
  current tick is classified, that tick's late increment (if late) lands in the
  **next** window; the advanced post-sleep clock is used only for deadline
  arithmetic. Tests must cover: `[55,46]` → **two** late
  ticks; `[40,20,15,60]` → **one** late tick (early sleep advances clock);
  `[10,60]` → **one** late tick; `[99×40 ms, 60 ms]` → first 5 s window
  reports **0** late ticks and the 60 ms tick's late event appears in the
  following window; and `[100×40 ms, 99×40 ms, 60 ms, 40 ms]` →
  window late counts **`[0, 1, 1]`** (the final `1` is the trailing flush:
  at the end of the measured run, flush/report the final partial window if any
  ticks were recorded **or any late event was counted** since the last close,
  rather than dropping it — a closing tick's late event can leave a
  late-event-only final window; the flushed partial window is reported
  separately and excluded from per-5 s peaks and M0/gate anchors).
  Record total late ticks and per-5 s windows grouped by **modeled
  elapsed time** (close a window at the first tick end where
  `t_end - window_start >= 5 s`, using pre-sleep `t_end` as above); fixed
  100-tick buckets may be kept only as separate diagnostics, never as M0/gate
  anchors.

### 4.2 Pre-registered CPU acceptance gate (defaults; each leaf may tighten)

**Exception for preparatory/infrastructure leaves** (explicitly marked in the
issue, e.g. E2.2 queue module, E2.3 enqueue plumbing): they have no primary
performance gain to declare and instead pass on a **neutrality gate** — ≤2%
p50/p99 regression when disabled/inline, correctness/ordering/bounds tests
green, memory bounded — and cannot be claimed as wins; a later primary leaf
must show the gain. Every other leaf (including all tuning/default changes and
E2.6/E3.x) uses the default gate below; tuning leaves may not lower the 5% bar.

A leaf passes its CPU gate only when **all** hold on valid, CV-passing runs:
1. Its declared primary metric improves in the predicted direction by **≥5%**
   (median of ≥3 pairs for full; pilot pair allowed for binary reject only),
   with sign consistent across ≥2/3 pairs (or 3/3 for marginal). Preparatory
   leaves use the neutrality exception above instead.
2. `total_tick_ms_p50` does not regress **>2%**.
3. Traffic/correctness invariants do not regress: `avg_bytes_per_player_s` /
   neighbors within ±3% unless the leaf explicitly targets bytes; visibility/
   oracle/malformed tests unchanged; `allocs_per_tick`/RSS within stated bounds.
4. Evidence is recorded in the experiment README, `cpu_results.csv`, `INDEX.md`,
   `SESSION.md`; verdict is explicit `kept` / `rejected` / `inconclusive`
   (CPU runner verdicts: `PASS` → kept; `NO-WIN`/`INCONCLUSIVE` → not merged,
   reject/rollback branch with evidence-only PR).
5. **Verdict drives action:** pass → proceed to PR (≤500 loc) with evidence;
   fail → reject/rollback, record evidence-only PR, close or split issue.

### 4.3 Cumulative milestone anchors

Define **M0** = v3 baseline peak 5 s-window fanout (and late-tick count) on the
E1 `converge` scenario at 20k (golden baseline E1.5). The observed official
19k→19.5k→20k cliff and DOORBUSTER 20k/21k points give targets:

| Milestone | Gate on converge bench (20k, medians) | Conformance gate | Expected official |
|---|---|---|---|
| **M1 (after E2)** | peak fanout / late ticks **≤0.85 × M0**; p50 ≤1.02× baseline; projected peak tick <47 ms | 25/25 check both terrains, oracle 0, loopback valid | **20,000** (tie #2) |
| **M2 (after E3+E4)** | cumulative peak **≤0.70 × M0** (stretch ≤0.65) with p50 no regression | M1 gates + multi-seed chase ≥65%, Docker, full E2E | **21,000–22,000** |

If M1 passes locally but official is ≤19,000, or M2 regresses: **rollback**
(restore PR #13 to best-proven SHA; revert/fix leaf PR behind flag).

**M0 frozen (E1.5, exp 0031):** engine manifest 43/43 byte-identical to
`37d1723` (combined SHA-256 `03e3a923…b7d`, harness diffs recorded separately);
20k converge primary set `total_tick_ms_p50` 30.05 ms (CV 0.59%, powersave),
peak-window **mean** fanout anchor 38.84 ms (CV 0.40%; single-tick peak
86.31 ms is diagnostic only), peak-window mean bytes 186,037 B/p/s
(CV 0.31%), late median 8 closed-window total / 5 per-window max (full-run
median also 8), mean-based closed-window ratios 1.656× bytes / 1.334×
fanout (trailing flush excluded; CodeRabbit round-1 correction, exp 0031).
Full evidence: `research/experiments/0031-v4-bench-baseline/README.md`
(+ `meta.txt`/`meta.json`). E2+ gates measure against these frozen values.

---

## 5. Epic & leaf index (GitHub issues; numbers filled after creation)

| Epic | Issue | Goal | Leaves | Exit gate |
|---|---|---|---|---|
| E0 Delivery governance | [#21](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/21) | Enforce ≤500 LOC PR gate + CodeRabbit/leaf workflow in CI/docs | [#27](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/27)–[#28](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/28) | Script/CI proves >500 fails, ≤500 passes; docs merged |
| E1 Benchmark fidelity | [#22](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/22) | Convergence scenario, phases, TX microbench, A/B verdict runner, golden M0 baseline | [#29](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/29)–[#33](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/33) | All E1 leaves accepted; CV gate; M0 recorded; official-like peak/steady ratio reproduced |
| E2 Bounded TX pipeline | [#23](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/23) | Decouple kernel send from fanout with bounded per-port pipeline | [#34](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/34)–[#39](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/39) | Converge peak ≤0.85×M0; p50 no regression; conformance green |
| E3 Hot-path CPU | [#24](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/24) | Cell/SIMD/pack/grid/scheduling experiments, each CPU-bench gated | [#40](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/40)–[#45](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/45) | Cumulative peak ≤0.70×M0; conformance/oracle green |
| E4 Peak-flattening map | [#25](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/25) | Valid terrain/corridor variants that desynchronize chaser convergence | [#46](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/46)–[#50](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/50) | Accepted map or explicit no-go; peak bytes/fanout −15% target; chase ≥65% multi-seed |
| E5 Validation & release | [#26](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/26) | Milestone validation, submission sync, official benchmark, autopsy, rollback ladder | [#51](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/51)–[#53](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/53) | Official ≥20k kept; final freeze/rollback verified |

Leaf issue map (all are GitHub sub-issues of their epic):

- **E0** #21: E0.1 #27, E0.2 #28
- **E1** #22: E1.1 #29, E1.2 #30, E1.3 #31, E1.4 #32, E1.5 #33
- **E2** #23: E2.1 #34, E2.2 #35, E2.3 #36, E2.4 #37, E2.5 #38, E2.6 #39
- **E3** #24: E3.1 #40, E3.2 #41, E3.3 #42, E3.4 #43, E3.5 #44, E3.6 #45
- **E4** #25: E4.1 #46, E4.2 #47, E4.3 #48, E4.4 #49, E4.5 #50
- **E5** #26: E5.1 #51, E5.2 #52, E5.3 #53

---

## 6. Schedule, budget and rollback ladder

| Window (2026) | Work | Gate/decision |
|---|---|---|
| Dec 16–17 | E0 + E1 (bench fidelity, golden M0); archive 19k evidence | E0/E1 exit gates; if local bench cannot reproduce official spike ratio, fix bench before any optimization |
| Dec 17–20 | E2 TX pipeline leaves (CPU bench → PRs → CodeRabbit) | E2 gate ≤0.85×M0; then E5.1/M1 validation + E5.2 official run (expect 20k) |
| Dec 19–22 | E3 hot-path candidates ∥ E4 map candidates (only after E1 baseline) | Each leaf CPU-gated; cumulative M2 gate |
| Dec 22–23 | E5.3 M2 validation, sync, official run, autopsy | Target 21–22k; record verdict |
| Dec 24 | **Code freeze**; ensure PR #13 HEAD = best-proven, CI 2/2 green, docs synced | No new commits after freeze unless emergency rollback |
| Dec 25–26 | Buffer/rollback only; verify score/PR/README | Submission ready before deadline |

**Rollback ladder (always preserve):**
1. Rejected/uncertain leaf: revert code PR (small PR) or keep behavior off by
   default; record experiment evidence; never force hidden defaults.
2. Milestone official run ≤ previous best (initial baseline 19,000) or fails
   differently/worse: restore upstream PR #13 branch to the **current
   highest-scoring proven green SHA at rollback time** (initially `37d1723`,
   19,000; after a kept M1 it is the M1 SHA, etc.) using the documented
   explicit-lease force-push procedure (plan 05 §5.5); verify CI and comment;
   update SESSION/INDEX.
3. Near deadline (after Dec 24): no speculative pushes; only rollback to the
   highest proven score. Never leave PR #13 HEAD unbenchmarked.

**Risk register (watch):**
- Bench fidelity gap → E1 gate before optimization; verify peak/steady ratios
  and phase split against official logs.
- v2-style regression (unbounded sender queue/OOM, global mutex) → E2 requires
  bounded blocks/queues + memory/backpressure tests + CPU bench; reject on
  latency/RSS regression.
- Local powersave noise → ABBA, CV gate, quiet host/perf where possible.
- Map chase-rule failure/legal edges → multi-seed `chase-hold` ≥65% and
  validator across 1,000 seeds before map PR.
- Official run variance (~1k) → target margin; freeze/rollback; keep best-proven.
- PR size creep → E0 gate blocks >500 code LOC; split leaf/PR before coding
  (sole exception: bounded one-time `design/` bootstrap per `CONTRIBUTING.md`).
- Fair-play audit failure → no bot special-casing, identical code path, normal
  kernel networking only; audit every PR.
