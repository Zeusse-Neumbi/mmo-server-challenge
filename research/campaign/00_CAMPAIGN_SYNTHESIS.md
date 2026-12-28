# 00 — Campaign Synthesis

**Date:** 2026-12-22
**Branch:** `research/performance-campaign`
**Inputs:** reports [01](01_UPSTREAM_TOP_PR_AUDIT.md), [02](02_EXTERNAL_PERFORMANCE_STANDARDS.md),
[03](03_BENCHMARK_AND_METHOD_AUDIT.md), [04](04_IMPLEMENTATION_IDEAS.md),
[05](05_BRANCH_AND_FEATURE_INVENTORY.md), plus the verdict files under
`/tmp/opencode/rebench/` and the upstream PR comments.

This is the master synthesis of the campaign. It states what is proven, what is
not, what was rejected, and what to do next. It does not replace the five
reports; it links them.

**Evidence rule.** Every number below is copied from a verdict file, a report
section or an upstream PR comment. Labels follow report 03: **[proven]** from a
file/artifact/comment, **[derived]** arithmetic on proven values, **[inferred]**
a conclusion that fits the evidence but is not directly proven,
**[recommendation]** a policy proposal. Nothing is invented.

---

## 1. Executive summary

- **One recent change clears the local gate: L3 chat-window (`3b058bd`).** The r2
  verdict is `PASS`: `total_tick_ms_p50` 47.090 → 26.046 ms (−44.69%), scan
  guard 153.664 → 72.882 ms (−52.57%), 6/6 pairs, between-run CV 1.76%/3.95%,
  guard PASS. The earlier r1 was `INCONCLUSIVE` on candidate CV 11.48%; that
  failure is retained as history. This is a local pack-mode result, not an
  official score. (`e3-5-chat-window-verdict-r2.json`, 03 §6.5.)
- **The other tested AOI probe, L1 prev-AABB (`751ac1b`), is `NO-WIN`.** Scan
  +0.475%, total guard −1.006%, 1/6 signs, CV valid. It is the tested form of
  idea A2, so A2 leaves the top-idea list. (`e3-5-prev-aabb-verdict.json`, 03 §6.6,
  04 §2.)
- **E3.1 cells32, E3.2 scheduler and E3.3 SIMD are all `NO-WIN` on this host.**
  E3.2 is underpowered rather than disproved; E3.3 is a consistent local
  regression (0/6 pairs, total-tick guard +5.45%). (03 §6.1–6.3.)
- **E2.4c fixed a real sender defect but did not win a performance promotion.**
  Drops fell from 14.6 M blocks to 0.021–0.060% of enqueued blocks and RSS is
  bounded. The pack gate was `INCONCLUSIVE` (CV 5.63%) with total +1.72%; the
  send-null pilot dropped ~20% of blocks. PR #127 is merged (`081423c`,
  2026-12-22 21:41Z), issue #78 is closed, and sender mode stays opt-in. (03 §6.4,
  05 §1–2.)
- **The official leaderboard is led by Subota at 27,000 (PR #18).** A 28,000 hold
  failed on 0.62% missed ticks. Openwater is at 19,000 (PR #13, `37d1723`). The
  top five are 27k/23k/22k/22k/20k; the top-five floor is 20,000. (01 §3.)
- **The local harness is a good microscope and a bad telescope.** It measures
  shared hot-path CPU well on a 4-core powersave laptop. It cannot see the
  official 8-vCPU AWS topology, ENA, external load generation, or the official
  ramp/hold score. Local absolutes are not official forecasts. (03 §3–5, 02 §0.)
- **The remaining headroom is not one magic trick.** The top entries share the
  same core design; the 20k+ tier differs mainly in send-path overlap, thread
  topology and map-driven peak shaping. Our best local lever now is AOI scan
  work (L3 proves it), then full-path sender evidence and map peak flattening.
  (01 §5–7, 04 §2–5.)

---

## 2. Official leaderboard snapshot

Reconstructed from `github-actions[bot]` benchmark comments on upstream PRs
(01 §3). There is no leaderboard page; scores are per commit and the latest
comment is not always the best.

| Entry | PR | Best official hold | Hold p95 / p99 | Visibility | Bytes/player/s |
|---|---:|---:|---:|---:|---:|
| **Subota** | #18 | **27,000** | 29 / 52 ms | 99.99% | 69,620 |
| AGI is here, bro | #20 | 23,000 | 30 / 36 ms | 100% | 61,055 |
| Hell Casino | #3 | 22,000 | 19 / 40 ms | 100% | 63,783 |
| Snow Man's Land | #7 | 22,000 | 10 / 16 ms | 100% | 56,773 |
| DOORBUSTER | #8 | 20,000 | 27 / 34 ms | 100% | 56,221 |
| **Openwater** | **#13** | **19,000** | 25 / 47 ms | 100% | 52,671 |

- Subota's ramp best was 28,000; the 28,000 hold failed on 0.62% missed ticks,
  and 27,000 passed. The ENA allowance counters were non-zero at 27k (01 §3).
- AGI's current head and DOORBUSTER's current head are **unscored**; their listed
  scores are from older commits. Do not assume the current code still scores the
  same.
- Openwater's 19,000 at `37d1723` remains the rollback anchor. It is in the
  19,000 tier below the 20,000 top-five floor. Reports 01 and 03 order the 19k
  ties slightly differently; without complete tie-break data, treat it as the
  19k tier rather than a precise rank.
- **Shared top traits (01 §5):** a hotspot-confining terrain lattice; a
  cell-sorted spatial index with run-copied STATE rows; SIMD distance masks; and
  batched kernel I/O (`recvmmsg` + `sendmmsg` + UDP GSO). The 20k+ tier adds
  send-path overlap (sender threads / TX pipeline), 8 fan-out workers, and
  better per-socket survey balance or send work-stealing.

---

## 3. What the local evidence proves

All local runs are `bench_v2` pack mode on the 4-core laptop unless stated.
Pack mode exercises shared hot-path CPU but has no kernel send, session, flush
barrier, RX threads or ENA.

| Experiment | Primary and guard | Signs / CV | Verdict |
|---|---|---|---|
| **L3 chat-window r2** (`3b058bd`) | `total_tick_ms_p50` 47.090 → 26.046 ms (−44.69%); scan guard 153.664 → 72.882 (−52.57%); fanout p50 45.297 → 24.268 (−46.42%); 5 s mean fanout 46.931 → 25.670 (−45.30%); late ticks 367.5 → 38.5 (−89.52%); pack worker p50 −0.33%; bytes/neighbours exact; RSS −0.04% | 6/6; CV 1.76/3.95% | **PASS** |
| **L3 chat-window r1** | `total_tick_ms_p50` 45.513 → 25.996 ms (−42.88%); scan guard −51.3% | 6/6; CV 4.80/11.48% | **INCONCLUSIVE** (CV), retained |
| **L1 prev-AABB** (`751ac1b`) | `scan_worker_ms_p50` 144.343 → 145.029 (+0.475%); total guard −1.006% | 1/6; CV 4.22/3.04% | **NO-WIN** |
| E3.1 cells32 | `scan_worker_ms_p50` 131.911 → 132.255 (−0.26% improvement, slightly worse); total guard +1.10% | 2/6; CV 4.14/0.65% | **NO-WIN** |
| E3.2 scheduler | `fanout_pack_ms_p99` 55.398 → 55.283 (+0.21%); guard +0.20% | 4/6; CV 2.07/2.55% | **NO-WIN** (underpowered) |
| E3.3 SIMD | `window5s_mean_fanout_ms_median` 41.444 → 42.679 (2.98% worse); total guard **+5.45%** (fails 2%) | 0/6; CV 1.08/2.57% | **NO-WIN** (local regression) |
| E3.5 grid/history | `grid_ms_p50` 1.060 / total 30.046 = 3.55% share | — | **REJECTED** at the 10% prerequisite gate |
| E2.1 socket GSO | `send_tick_ms_p50` −1.28% | — | **REJECTED** (≪5%) |
| E2.4c sender wake | pack total 30.35 → 30.88 (+1.72%); send-null fanout 127.3 → 63.7 ms but ~20% of blocks dropped | CV 5.63% | **INCONCLUSIVE**; drop fix proven |

What this proves:

- The chat-window mechanism is a large, reproducible local pack-mode win after
  a clean rerun. It is the only recent AOI change that passes the harness's own
  sign, CV and guard gates.
- The prev-AABB design, as implemented, does not reduce scan time on this host.
- Cell size 32, the dense LPT scheduler and the SIMD extension do not show a
  ≥5% win locally. E3.2's null is weak evidence (six pairs, p99 noise); E3.3's
  regression is the most consistent of the three.
- The sender wake fix removed a real drop defect and bounded memory. It did not
  demonstrate a CPU win, and pack mode cannot decide a TX question.

---

## 4. What it does not prove: limits

- **Four cores on powersave is not the official box.** The local host is an
  Intel i7-1165G7 with 4 CPUs, 1 thread per core, `powersave`, 2.3–2.8 GHz
  observed against a 4.7 GHz maximum, `load1` 2.24–5.91, shared with agents and
  builds. The official server is a `c6in.2xlarge`: 8 vCPU (4 physical cores with
  SMT, [inferred] from the instance class), 16 GB, ENA, driven by a separate
  `c6in.8xlarge` load generator. Different microarchitecture, thermal envelope,
  thread count and isolation. (03 §1.2, §5.1, 02 §0.)
- **Pack mode is not the full path.** It has no kernel send, TX queue, sender
  threads, session lock, `flush_workers`, RX threads, real pacing or external
  bots. A pack win is a shared-hot-path win, not a TX or official win. (03 §3.3,
  04 §1.4.)
- **One seed, one session, six pairs.** `--seed 42`, `counts.pairs=6`, no
  confidence interval. The 4/6 sign rule is satisfied by a coin flip ~34% of
  the time. The official run uses a fresh random seed. (03 §5.4, §7.1.)
- **Two CVs, one policy.** Per-run `timing_valid` is false in all 72 bench_v2
  rebench runs (per-tick CV 16–36%), but the verdict only uses between-run CV,
  and `cpu_verdict.py` ignores `timing_valid`. L3 r2 passes the latter; neither
  policy has been formally decided. (03 §5.3, W2, W13.)
- **Artifact provenance is weak.** `bench_v2` records `git_sha` from the runtime
  working directory, not the build; there is no dirty flag, patch hash or binary
  hash. A verdict can be attributed to the wrong commit. (03 W1.)
- **Evidence lives in `/tmp`.** The December 22 verdicts are not in the repo
  CSV/INDEX. A reboot can destroy them. (03 W9.)
- **Local absolutes are not official forecasts.** The calibration comparator
  showed local peak payload +75.8% versus the official log. Never convert a
  local millisecond into a player count. (03 W11, 02 §3.)
- **One official run is one sample.** Official variance is real: the same PR
  produced 21,500 and 27,000 on different commits/seeds. A one-step difference
  (19k vs 20k) is not automatically a real difference. (03 §8.12, 02 §6.3.)

---

## 5. Benchmark strengths and weaknesses

**Strengths** (03 §4, condensed):

- Reuses production code (`fanout_core`, work units, Packer, send staging).
- Deterministic, fingerprinted workload; byte/neighbour drift is exactly 0.
- Gate scope and topology are explicit in the artifact (`gate_scope`,
  `topology_limited`, `next_step`).
- ABBA ordering, host-wide `flock`, build-staleness checks, fail-closed exit
  codes (PASS 0 / NO-WIN 1 / INCONCLUSIVE 2 / usage 64).
- Host facts (governor, frequency, load, temperature) are recorded per run.
- Fast profiles keep feedback cheap; the method documents its own limits and
  forbids mixing legacy and v2 numbers.
- There is a real official result (19k) and an autopsy of the 20k failure
  (experiment 0025, PR #13).

**Weaknesses** (03 §5, condensed; severity is about promotion risk):

| Severity | Weakness | Consequence |
|---|---|---|
| Critical | Runtime-cwd `git_sha`, no binary hash/dirty flag | Cannot prove which code produced an artifact |
| Critical | `timing_valid` ignored by the verdict runner | The harness's own noise flag has no effect |
| Critical | Pack mode used for TX/sender/topology questions | The measured delta may not be the mechanism under test |
| Critical | Evidence only in `/tmp` | A reboot destroys the record |
| Major | No full-send or paced run in the December evidence | No local evidence about the real TX path |
| Major | Noisy shared host, powersave | Effect sizes are contaminated; CV failures expected |
| Major | Baseline drifts; M0 stale | Cross-set comparisons mix host, commit and harness |
| Major | One seed/session, six pairs, no CI | Low power; results may not generalize |
| Major | Different primary metric per experiment | Leaves are not comparable |
| Major | Local absolutes ≠ official | Local wins can be irrelevant officially |
| Moderate | Warmup is one short run per side | First-run effects leak into pairs |
| Moderate | `timing_cv` may conflate workload shape with noise | The flag has no discriminative power today |
| Moderate | Incomplete run directories can enter globs | An interrupted run can look like data |
| Moderate | No multiple-comparison ledger | Winner's curse |
| Moderate | Summaries drift from primary sources | Numbers get memorized wrong |

---

## 6. Protocol rules for the next campaign

These are **[recommendation]**s, distilled from 03 §8 and 02 §6. They are the
rules the campaign should follow until replaced by a documented decision.

1. **Real build provenance.** Record commit, dirty flag, patch/diff hash, build
   flags and binary SHA-256 at build time. Never derive provenance from the
   runtime working directory. Every verdict names the exact A and B artifacts
   and hashes.
2. **Durable evidence in the repository, not `/tmp`.** For every gated run
   commit the verdict JSON, a one-page README (hypothesis, command, results,
   verdict, what it proves and does not prove) and the CSV row. If raw runs are
   too large, commit a manifest (path, SHA-256, size, host, verdict) and keep the
   raw files in durable storage.
3. **CV and `timing_valid` strictness.** Decide and document which CV binds.
   `timing_valid=false` blocks promotion until the threshold is recalibrated
   with evidence. Never lower a threshold to pass. A CV failure triggers a clean
   rerun or a quieter host; r1→r2 is the model, and both results are reported.
4. **Warmups and paired ABBA.** Two discarded full-length warmups per side,
   interleaved. Minimum 6 pairs for screening, 10–20 for promotion. Keep ABBA
   blocks but pair symmetrically (A1–B2, A2–B1) or use block means. Pre-register
   the stopping rule. Report every pair, the median paired delta and a bootstrap
   CI.
5. **Full-path and official validation.** Pack is only for shared hot-path work
   (AOI/scan/cells/Packer/sim). TX/session/queue/flush/sender/threading/topology
   require inline-send (and paced when timing is the claim), with a matched core
   budget and `topology_limited=true` on 4 cores. Any score, leaderboard, ENA or
   absolute claim requires an official run on the exact SHA.
6. **Avoid overclaiming.** Say "not demonstrated" rather than "disproved" for an
   underpowered null. State "proven" and "not proven" explicitly. Do not present
   a pack result as a TX result, a local millisecond as a player count, or one
   official sample as ground truth. Report r1 failures next to r2 passes.
7. **Pre-register before running.** One falsifiable hypothesis, one independent
   variable, primary metric with direction and threshold, guard, invariants,
   pair count, stopping rule and expected effect size.
8. **Multi-seed and two sessions for promotion.** At least 3 seeds (one random)
   and two independent sessions. One seed is screening only.
9. **A/A control and a campaign ledger.** Estimate the false-positive rate per
   metric; record every hypothesis and outcome so the winner's curse is visible.
10. **Host control.** Performance governor or fixed frequency, quiet host
    (`load1` below a pre-registered threshold), recorded governor/frequency/
    temperature/load per run, and no competing agent/build work. If the host
    cannot be quiet, label the result screening only.
11. **Report both summaries.** Side medians and the median paired delta, plus
    the pair table and CI. The E3.2 headline (+0.21%) and its median pair delta
    (−2.10%) tell different stories.
12. **Mode discipline.** Never mix legacy `bench_fanout` and `bench_v2` numbers,
    and never compare a local 20k pack number to an official 19k score.

---

## 7. Idea and evidence ledger

Status is one of **proven**, **unproven** or **rejected**, with the scope in
parentheses. Impact/risk are estimates from reports 01–04 unless a measurement
is cited.

### 7.1 AOI / scan hot path

| Idea | Status | Evidence | Expected impact | Risk | Next action |
|---|---|---|---|---|---|
| **L3 per-viewer exact chat window** (`3b058bd`) | **proven** (local pack gate); unproven officially | r2 PASS: total −44.69%, scan −52.57%, 6/6, CV 1.76/3.95%, guard PASS (`e3-5-chat-window-verdict-r2.json`) | Large: removed the dominant survey-path penalty | Medium: CV-sensitive, pack-only; no TX evidence | Land as a focused PR with oracle/equivalence tests, inline-send sanity, durable evidence, then an official run |
| **A1 chat-speaker single-range scan** | **unproven** | Arithmetic: ~520k `partition_point` calls/tick; mechanism exact-equivalence plausible (04 §A1) | 1–10% of the post-gating tick (share unknown) | Low: no semantic change; equivalence test required | Implement with brute-force equivalence test; pack A/B with `total_tick_ms_p50` primary |
| **Current-position cell AABB + moved bit** (DOORBUSTER-style) | **unproven** | 01 §4.5, §7; not the same as the tested prev-AABB | Medium: skip whole cells / stale rows | Low–medium: must prove no missed visibility | Add I1 counters first, then a pack A/B with the oracle |
| **A2/L1 per-cell `prev4` AABB tri-state** (`751ac1b`) | **rejected** | L1 NO-WIN: scan +0.475%, total −1.006%, 1/6, CV valid (`e3-5-prev-aabb-verdict.json`) | None demonstrated | n/a | Record evidence, abandon the branch; do not re-promote without a new hypothesis |
| **A3 occupancy bitset** | **unproven** | 04 §A3; 20 KB bitset vs 2.56 MB `CellMeta` | 0–5% of the tick | Low: debug assert bit == count>0 | Pack A/B; keep only if positive |
| **I1 bench-only sub-phase counters** | **unproven** (information) | 04 §I1; A1/A8/A9 have no measured share | None directly; decides where to optimize | Low: bench-feature only, sampled | Implement first; overhead gate ≤1% |
| **A6 phase-aware LPT cost** | **unproven** | 04 §A6; E3.2 is a warning about LPT variants | 2–5% p99 if imbalance is real | Medium: counting pass may cost more than it saves | Only after I1 shows tail imbalance |
| **A8 dead-ring prefilter/index** | **unproven** | 04 §A8; O(dead × survey viewers) | Unknown (dead-ring share unmeasured) | Medium: changes LEAVE timing; oracle guards | Measure with I1 first |
| **A5 hot-field layout** | **unproven** | 04 §A5 | Unknown, possibly 0 | Medium: SIMD lane-order bugs | Only with bit-exact SIMD tests |
| **A7 mask-run span emission** | **unproven** | 04 §A7 | <1% | Low–medium | Low priority |
| **A4 hoist grid invariant check** | **unproven** | 04 §A4 | ~0.5% | Low: keep an equivalent check | Cheap cleanup PR |
| **P2 keep-radius hysteresis 155** | **unproven** | 04 §P2; oracle invariant 5 currently re-validates at 150 | 1–2% bytes, partly offset by scan | Medium–high: needs an explicit oracle-semantics change | Do not do without a documented contract decision |

### 7.2 TX / RX / topology

| Idea | Status | Evidence | Expected impact | Risk | Next action |
|---|---|---|---|---|---|
| **E2.4c sender wake + bounded queue** | **proven** (drop defect fixed); **unproven** (performance) | Drops 14.6 M → 0.021–0.060% of ~15.01 M enqueued; RSS 146.7 vs 642.2 MiB; pack total +1.72%, CV 5.63% INCONCLUSIVE; send-null fanout 127.3 → 63.7 ms but 467,269/2,336,069 blocks (~20%) dropped | No promotion shown | Medium: send-null drop is a stub/queue-sizing property, not proof production drops 20% | Keep opt-in; PR #127 merged (`081423c`), #78 closed; #75 tracks default promotion |
| **U1 real sender-thread bench + queue/batch sweep** (B6, #85) | **unproven** | 04 §U1; bench_v2 has no runnable sender mode | Potentially 5–12 ms off the official peak (plan 02 estimate) | Medium–high: ordering, backpressure, buffer lifetime | Build the bench before any sender promotion |
| **U3 zero/low-code TX micro-sweeps** (ports, flush batch, `MAX_SEGS`) | **unproven** | 04 §U3; exp 0027 found batch 32 best locally; ports never swept | A few % of the full-send tick | Low: configuration only | Run inline-send sweeps with 3 pairs each |
| **U2 drop-oldest backpressure** | **unproven** | 04 §U2; needs U1 | Same throughput, fresher STATE | Medium: reliable frames delayed up to `RESEND_TICKS` | Only after U1 |
| **U4 RX thread/port scaling + session lookup** | **unproven** | 04 §U4; pack bench has `rx_threads=0` | Unknown; only if RX is the bottleneck | Medium: more threads compete on 8 vCPU | Needs real bot traffic or an RX microbench |
| **Per-socket-balanced survey phase** (DOORBUSTER) | **unproven** | 01 §7; every port surveys exactly 25% each tick | Medium: smooths per-port spikes, lowers p99 | Low: same records, phase only; oracle verifies | Pack A/B after L3 lands |
| **Cross-worker send work-stealing** (Snow Man's Land) | **unproven** | 01 §7; owner sockets preserved, chunk claim via `fetch_add` | Medium–high on the worst tick | Medium: cross-thread session rules, barrier contract | After B6/U1 |
| **Z-order/Morton ordering within cells** | **unproven** | 01 §7; AGI and Snow use it | Low–medium: cache locality | Low: ordering only | Low-priority pack A/B |
| **ENA allowance + lag instrumentation** (Hell Casino `capacity.h`) | **unproven** (diagnostic) | 01 §7; official runs already show allowance counters at 27k/22k | None directly; high diagnostic value | Low: read-only, off tick threads | Adopt into the official-run checklist |
| **Pinned workers / M1 budget sweep** | **unproven** | 04 §M1; needs an 8-vCPU host; production defaults workers=8 vs bench 4 | 5–10% from a better worker/RX/sender split if any | Low if `topology_limited` is recorded | Run on target-like hardware only |

### 7.3 Map / world / other

| Idea | Status | Evidence | Expected impact | Risk | Next action |
|---|---|---|---|---|---|
| **S1 peak-flattening map candidates** | **unproven** | 04 §S1; the official 19k run is steady-healthy but peaks at convergence; 20k fails there | Target ≥15% peak reduction; realistically 0 if the crowd still arrives in one wave | Medium–high: chase rule, client rendering, bench flow-field fidelity | Integrate E4.1/E4.2 first, then pack A/B and `chase-hold` |
| **E4.1 flow-field converge navigation** | **unproven** (in progress) | 05 §3: exp 0041 kept, CPU gate PASS on the branch; no PR; issue #46 | Better map-experiment fidelity | Low–medium | Open/merge the PR; it is the prerequisite for E4.2 |
| **E4.2 map candidate generator/validator** | **unproven** (kept, held) | 05 §3: exp 0038 kept, 4 valid candidates; held until E4.1; #47 | Enables S1 | Low | Merge after E4.1 |
| **E4.3 map pilot** | **rejected** | 05 §3: exp 0044, no candidate carried forward; #48 | None | n/a | Store evidence, close as pilot |
| **E4.4 map variants** | **rejected** | 05 §3: exp 0045, no candidate, best −2.4%; #49; ID collides with Bench B1 0045 | None | n/a | Store renumbered evidence, close |
| **Timer slack + bounded spin** (`PR_SET_TIMERSLACK`, hybrid sleep) | **unproven** | 02 §4.2; 50 µs default slack applies even to `TIMER_ABSTIME` | Tail jitter reduction; small | Low: tiny code, measure p99 | Cheap paced A/B |
| **P1 broadcast chunk reuse** | **unproven** | 04 §P1 | <1% | Low | Low priority |
| **E3.1 cells32** | **rejected** | NO-WIN: scan −0.26% improvement, 2/6, CV pass (03 §6.1) | None | n/a | Merge evidence PR #72 or store, then close |
| **E3.2 dense LPT scheduler** | **rejected** | NO-WIN: p99 +0.21%, 4/6, CV pass; underpowered (03 §6.2) | None demonstrated | n/a | Store 0040, close #41 |
| **E3.3 SIMD NEAR/INSIDE_NOW** | **rejected** | NO-WIN: 2.98% worse, 0/6, total guard +5.45% (03 §6.3) | Negative locally | n/a | Merge evidence PR #73 or store, then reject |
| **E3.5 grid/history metadata** | **rejected** | 3.55% share < 10% prerequisite gate (04 §1.3) | None | n/a | Merge evidence PR #70 or store, then close |
| **E2.1 socket-level `UDP_SEGMENT` GSO** | **rejected** | `send_tick_ms_p50` −1.28% ≪5% (04 §1.3) | None | n/a | Already reverted; do not redo |

---

## 8. Prioritized roadmap

### P0 — land L3 safely and get official validation

1. **Land L3 chat-window (`3b058bd`) as a focused PR** (3 files, +137 lines per
   05; well under the 500-line limit).
   - Keep the existing `chat_speaker_delivered_on_near_tick` test.
   - Add a fast-path equivalence test against brute-force `bbox && in_disc` over
     randomized speaker lists and viewer positions.
   - Run the oracle (`zero_set_visibility_oracle`, six invariants).
   - Run one inline-send sanity pass even though the change is AOI: pack has no
     TX, and the protocol asks for an end-to-end regression check.
   - Commit the r2 verdict, a one-page README and the CSV row under the repo.
   - Record real build provenance for the binary used.
2. **Request an official benchmark on the exact L3 SHA** after CI and
   conformance are green. Record PR number, commit, seed, score, hold p95/p99,
   visibility, bytes/player/s and URL. Keep `37d1723` (19,000) as the rollback
   anchor until a new official result supersedes it.
3. Do not claim a leaderboard improvement before that official comment.

### P1 — cheap scan probes, full-path sender evidence, map peak flattening

1. **Cheap scan probes (one variable per PR):**
   - **I1** sub-phase counters (chat, dead, prev tests, SIMD vs scalar),
     overhead-gated at ≤1%.
   - **A1** single-range chat-speaker scan with the equivalence test.
   - **Current-position AABB + moved bit** for cell metadata (distinct from the
     rejected prev4-AABB design).
   - Then **A3** occupancy bitset if the A/B is positive.
   - Do not re-run A2; it is `NO-WIN`.
2. **Sender full-send / sweep / drop policy:**
   - Build **B6/U1**: a runnable production SenderPool in bench_v2 plus a
     `TIDE_TXQ_DEPTH` / `TIDE_TX_BATCH` / senders sweep.
   - Run **U3** zero-code inline-send sweeps (ports, flush batch, `MAX_SEGS`)
     meanwhile.
   - Only then evaluate **U2** drop-oldest.
   - Remember: the E2.4c pack gate showed **no win** (+1.72%, CV 5.63%), and the
     send-null pilot's ~20% drops are a stub/queue-sizing property, not proof
     about production sender threads. PR #127 is merged but sender mode is
     opt-in.
3. **Map peak flattening via E4:** integrate **E4.1** (flow-field converge
   navigation; CPU gate PASS on its branch) and **E4.2** (map candidates), then
   run **S1** peak-flattening A/Bs with `window5s_peak_fanout_ms_max` or
   `peak_bytes_per_player_s` primary, a steady-bytes/neighbours guard, and
   `chase-hold` on seeds 42/567781045/1337. E4.3 and E4.4 produced no candidate
   and are closed as pilots.

### P2 — other top-PR adoptions and process

- **Per-socket-balanced survey phase** (low risk, same records).
- **Cross-worker send work-stealing** after the sender bench exists.
- **Z-order/Morton ordering** inside cells.
- **ENA allowance/lag instrumentation** in the official-run checklist.
- **Pinned workers and the M1 budget sweep** on an 8-vCPU host.
- **Timer slack / bounded spin** paced A/B.
- **A/A controls, bootstrap CIs, multi-seed promotion, two-session replication,
  and a campaign ledger** of every hypothesis.
- **Move evidence out of `/tmp`** and clean up empty/incomplete run files.

---

## 9. Planned-feature closedown

| Leaf | Current state | Evidence | Action |
|---|---|---|---|
| **E2.4c sender wake** | **PR #127 merged** (`081423c`, 2026-12-22 21:41Z); issue #78 closed | Drop defect fixed; pack +1.72% CV 5.63% INCONCLUSIVE; send-null ~20% drops; no promotion | Keep sender opt-in; #75 tracks default promotion; build B6 before promoting |
| **L3 chat-window** | Gate **PASS** (r2), no PR yet | `e3-5-chat-window-verdict-r2.json`; r1 CV failure retained | Land, then official validation (P0) |
| **L1 prev-AABB** | **NO-WIN** | `e3-5-prev-aabb-verdict.json` | Record, abandon branch, close #44 unless a new design is proposed |
| **E3.1 cells32** | **Rejected** | NO-WIN; PR #72 open (evidence) | Merge evidence PR or store, then close #40/#72 |
| **E3.2 scheduler** | **Rejected** | NO-WIN (underpowered); no PR, #41 open | Store 0040, close #41 |
| **E3.3 SIMD** | **Rejected** | NO-WIN local regression; PR #73 open | Merge evidence PR or store, then close #42/#73 |
| **E3.5 grid/history** | **Rejected at prerequisite gate** | 3.55% < 10%; PR #70 open | Merge evidence PR or store, then close #44/#70 |
| **E4.1 terrain bench** | **In progress** | exp 0041 kept, CPU gate PASS on branch; no PR; #46 open | Open/merge the PR |
| **E4.2 map candidates** | **Kept, held** | exp 0038 kept; 4 valid candidates; #47 | Merge after E4.1 |
| **E4.3 map pilot** | **Rejected / no carry** | exp 0044; #48 | Store evidence, close |
| **E4.4 map variants** | **Rejected / no carry** | exp 0045 (renumber; collides with Bench B1 0045); best −2.4%; #49 | Store, close |
| **E2.5 sender sweep** | **Pending** | #38, no branch | Plan after B6 |
| **E2.6 worker/affinity sweep** | **Pending** | #39, no branch | Needs 8-vCPU host |
| **E3.4** | **Pending** | #43 | Not started |
| **E3.6** | **Pending** | #45 | Not started |
| **E4.5** | **Pending** | #50 | Not started |
| **B6 sender bench** | **Pending** | #85 | Prerequisite for sender promotion |
| **E2.4b default promotion** | **Open** | #75; code PR #126 merged | Decide after B6 |

---

## 10. Branch cleanup and evidence preservation

The user wants branches removed once implementation and benchmarking are done,
but evidence must be preserved first (05 §0).

**Policy**

1. **Evidence before deletion.** For every branch with a result, commit the
   verdict JSON, a one-page README and the CSV row (or a manifest plus durable
   raw storage) to the repository. A branch is not "done" until that exists.
2. **Never delete the rollback anchor.** `submission/openwater-zeusse-neumbi`
   at `37d1723` (official 19,000) is preserved. Keep `design/titans-tidebook`
   unless the user says otherwise.
3. **Review dirty worktrees first.** `b2-pack`, `b3-tx-staging`, `b4-fullsend`,
   `b5-topology`, `b7-seeds`, `b8-workload`, `b9-comparator`, `b11-fix` need a
   `git diff` before any deletion.
4. **Delete only after the evidence step:** merged branches whose content is on
   main; superseded v1 branches; duplicate backups (`backup/e2-3-*`,
   `backup/b4b-pre-rebase`); stale `b11-fix`; superseded B8/B9/B10/B11 v1
   worktrees.
5. **Rebench prototypes** (`rebench/e3-1-cells32`, `e3-2-scheduler`,
   `e3-3-simd`, E3.5 branches) stay until their results are recorded. L3 is a
   PASS that must be landed; L1 is a NO-WIN that must be recorded.
6. **Renumber collisions** when storing experiment IDs (E4.4's 0045 vs Bench B1's
   0045).
7. **Do not delete `/tmp/opencode/rebench` raw data** until the durable copy is
   verified.
8. **Keep a campaign ledger** of every hypothesis and outcome so rejected work
   is not silently retried and a single PASS is not over-trusted.

---

## 11. Top five next actions

1. **Open the L3 chat-window PR** with the oracle, the brute-force equivalence
   test, the r2 verdict/README/CSV committed, and real build provenance.
2. **Run one inline-send sanity pass on L3, then request the official benchmark
   on the exact SHA**; record the comment and keep `37d1723` as rollback.
3. **Implement I1 counters, then A1 single-range chat lookup and the
   current-position AABB/moved-bit probe** as separate small PRs. Do not redo
   A2.
4. **Build B6/U1 (real sender bench) and run U3 zero-code sweeps**; treat sender
   performance as unproven until then, because the E2.4c pack gate showed no win
   and the send-null ~20% drops are a stub artifact.
5. **Integrate E4.1 + E4.2 and run the S1 peak-flattening map A/B with
   `chase-hold`**; close E4.3/E4.4 as no-carry pilots and store their evidence.

---

## 12. Sources

- Reports 01–05 in this directory.
- Verdicts: `/tmp/opencode/rebench/e3-5-chat-window-verdict-r2.json`,
  `e3-5-chat-window-verdict.json`, `e3-5-prev-aabb-verdict.json`,
  `e3-1-cells32-verdict.json`, `e3-2-scheduler-verdict.json`,
  `e3-3-simd-verdict.json`, `e2-4c-verdict.json`.
- Upstream PR comments (verified 2026-12-22): PR #18 (Subota 27k), #20 (AGI),
  #3 (Hell Casino), #7 (Snow Man's Land), #8 (DOORBUSTER), #13 (Openwater 19k).
- Local repo facts: `origin/main` `c3afd59` (#126) in the checkout; PR #127
  merged as `081423c` per `gh`; issue #78 closed.
