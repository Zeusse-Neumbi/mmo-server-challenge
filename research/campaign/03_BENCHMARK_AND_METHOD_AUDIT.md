# 03 — Benchmark and Method Audit

**Audience:** the Openwater performance campaign (server engineers, reviewers, and the
people deciding whether a leaf is promoted).
**Snapshot:** 2026-12-22 (local, Europe/Paris). Official leaderboard comments were read
through `gh` on the same day.
**Scope:** the science of our benchmarking, not the product code. It compares what the
official MMO Server Challenge measures with what this fork's local harness measures,
audits the December 22 re-benchmark data, and proposes a protocol that is cheap enough
to follow and strict enough to trust.

**Evidence labels used throughout**

- **[proven]** a number or fact read directly from a file, artifact, command output, or
  upstream comment cited next to it.
- **[derived]** arithmetic on proven values (the arithmetic is shown or is obvious).
- **[inferred]** a conclusion that fits the evidence but is not directly proven.
- **[recommendation]** a proposed policy, not a measurement.

No number below is invented. Where a figure exists in two places and they disagree, both
are shown.

---

## Executive summary

- **The official challenge and the local harness answer different questions.**
  Officially, a fresh `c6in.2xlarge` server is driven by a separate `c6in.8xlarge`
  load generator running the real `tide-bot`, and the score is the highest population
  that passes a 5-minute hold after a ramp (`docs/UPSTREAM_CHALLENGE.md:29`,
  `docs/CORE.md` → Scoring, `ops/bench/drive.sh`). Locally, `bench_v2` runs a synthetic
  population inside one process on a 4-core laptop and reports server-internal tick and
  phase durations. The official judge is bot-observed service quality; the local judge
  is server CPU cost.
- **The local harness is a good microscope and a bad telescope.** It is strong at
  shared hot-path CPU, deterministic invariants and exact production-code reuse; it
  cannot see ENA/NIC behaviour, 8-vCPU topology, external load-generator effects, or
  the official ramp/hold scoring. Our own plan says this (`research/plans/07-bench-v2/README.md`
  §0–§6); the data below confirms it.
- **The December 22 re-bench data is weaker than its verdicts suggest.**
  All 72 `bench_v2` runs in the seven completed verdict sets have
  `timing_valid=false` (per-tick CV 16–36%; the 12 `bench_fanout` E2.4c runs do
  not carry the field), yet `cpu_verdict.py` does not inspect it. The host was
  on `powersave`, at 2.3–2.8 GHz of a 4.7 GHz maximum, with `load1` 2.2–5.9 on 4 cores.
  The first three sets were measured against a baseline checkout at `18f2b8e`;
  the three E3.5 sets (r1, prev-AABB, r2) against `d226914`.
- **Artifact provenance is not trustworthy as written.** `bench_v2` records
  `git_sha` by running `git rev-parse --short HEAD` in the *runtime working directory*
  (`crates/server/examples/bench_v2/metrics/topology.rs:113-117`). In the campaign the
  process ran from the baseline checkout, so candidate runs report the baseline's SHA,
  not the candidate's. No binary hash, dirty flag, or patch hash is recorded.
- **Recent verdicts, stated honestly:**
  - E3.1 cells32, E3.2 scheduler, E3.3 SIMD: `NO-WIN`. There is no evidence of the
    pre-registered ≥5% win on this host. E3.3 additionally shows a consistent local
    regression (primary −2.98%, `total_tick_ms_p50` guard +5.45%, 0/6 pairs better).
  - E2.4c sender wake: the drop defect is genuinely fixed (14.6 M dropped blocks
    before; 0.021–0.060% of enqueued blocks now), RSS is bounded, but the promotion
    gate is not met. The run is CV-invalid (candidate 5.63% > 5%), the M0 peak-fanout
    target was missed (40.94 ms vs ≤33.02 ms), and the send-null pilot dropped 467,269
    blocks (~20% of 2.33 M enqueued). Pack mode is the wrong mode for a TX change.
  - E3.5 chat-window: the final r2 verdict is **`PASS`**
    (`e3-5-chat-window-verdict-r2.json`): `total_tick_ms_p50` 47.090 → 26.046 ms
    (**−44.69%**), scan guard 153.664 → 72.882 ms (**−52.57%**),
    `fanout_pack_ms_p50` 45.297 → 24.268 ms (−46.42%), 5 s mean fanout
    46.931 → 25.670 ms (−45.30%), late ticks 367.5 → 38.5 (−89.52%), pack worker
    p50 −0.33%, bytes/neighbours exact, RSS flat (−0.04%), 6/6 pairs improved,
    between-run CV 1.76%/3.95% (PASS) and guard PASS. The earlier r1 verdict was
    `INCONCLUSIVE` because candidate CV was 11.48% > 5% (same direction, 6/6
    pairs); that CV failure is retained as history, not erased. The win is local
    pack mode: full-send and official confirmation are still absent.
- **The biggest methodological risk is not a small effect size; it is promoting a
  number that the experiment never measured.** Pack-mode results have been used to
  argue about TX/sender/topology; a worker-summed phase metric has been used as a
  primary; and stale baselines have been compared across sets.
- **Top fixes (details in §10):** record real provenance; make `timing_valid=false`
  block a verdict (or recalibrate the threshold); use the mode that contains the work
  being changed; run a periodic baseline control; use multi-seed, multi-session,
  paired statistics with confidence intervals; and store raw data plus a one-page
  evidence file in the repository for every gated run.

---

## 1. Scope, sources and confidence

### 1.1 Sources read

| Source | Path / command | Used for |
|---|---|---|
| Upstream rules and submission docs | `docs/UPSTREAM_CHALLENGE.md`, `docs/CORE.md`, `PRD.md`, `README.md` | what is scored, box, bots, submission contract |
| Official driver | `ops/bench/drive.sh`, `ops/bench/launch.sh`, `ops/bench/report.py`, `.github/workflows/benchmark.yml`, `benchmark-label.yml`, `benchmark-reaper.yml` | exact ramp/hold/void/rerun procedure |
| Official scores | `gh pr view <n> --repo arjaythedev/mmo-server-challenge --json comments` for PRs 3,4,5,6,7,8,9,11,13,18,20 | current leaderboard, seeds, hold metrics |
| Our method docs | `research/METHOD.md`, `research/INDEX.md`, `research/SESSION.md`, `research/plans/06-v4-scale/01-benchmark-fidelity.md`, `research/plans/07-bench-v2/README.md` and `04-execution-gates.md` | stated policy and known limits |
| Local harness scripts | `research/bench/{bench_v2.sh,cpu_ab.sh,cpu_verdict.py,cpu_bench.sh,run.sh,host_prep.sh}` | what the tools actually do |
| Bench code | `crates/server/examples/bench_v2/**`, `crates/server/examples/bench_fanout/**`, `crates/server/examples/bench_tx/**` | metric definitions and provenance fields |
| Raw re-bench data | `/tmp/opencode/rebench/**` (verdict JSONs, run JSONs, gate logs, binaries) | the December 22 case studies |
| Experiment notes | `research/experiments/0035-e3-1-cells32/README.md` (in the re-bench checkout), `research/experiments/0043-e2-4c-sender-wake/README.md` (in the sender worktree) | pre-registration and authors' verdicts |
| Host | `lscpu`, `nproc`, `/sys/.../cpufreq/*`, `/proc/loadavg` | local machine facts |

### 1.2 The audit host at the time of writing

- Intel i7-1165G7, **4 CPUs, 1 thread per core** (SMT disabled in this environment),
  one socket, one NUMA node. **[proven]** (`lscpu`)
- Governor `powersave`; current frequency 2,399,975 kHz; min 400 MHz; **max 4,700 MHz**.
  Turbo is not disabled (`/sys/.../intel_pstate/no_turbo = 0`). **[proven]**
- `load1 = 5.44` on 4 CPUs while this audit ran. The benchmark runs recorded
  `load1` between 2.24 and 5.91. **[proven]** (`/proc/loadavg`; host blocks in the run JSONs)
- The host is shared with the agent, builds, editors and everything else. The benchmark
  `flock` only excludes other benchmarks; it does not quiesce the machine.

---

## 2. What the official challenge measures

### 2.1 The scoring procedure

From `docs/UPSTREAM_CHALLENGE.md:29`, `docs/CORE.md` → Scoring and
`ops/bench/drive.sh`:

1. **Hardware and environment.** Clean AWS `c6in.2xlarge` server (8 vCPU, 16 GB,
   12.5 Gbps sustained NIC), Ubuntu 24.04, everything in memory, normal kernel
   networking (`docs/UPSTREAM_CHALLENGE.md:30`). A separate `c6in.8xlarge` runs the
   load generator in the same placement group (`ops/bench/launch.sh`).
2. **Entry scripts.** `install.sh` (root), `build.sh` (normal user, 10-minute cap),
   optional `setup.sh` (root), then `run.sh` in the foreground with `HOTSPOT_SEED`
   and `PORT=7000`, binding ports 7000–7015 and answering HELLO within 30 s.
3. **Conformance first.** 200 bots for 120 s in `check` mode; a failure means no score.
4. **Ramp.** Start at 1,000, add 1,000 every 60 s, judge each step over its last 45 s.
   At the first failure, drop 500 and judge once more. **[proven]** (`drive.sh`)
5. **Hold.** From the ramp's best count, a *fresh server* ramps to that count and holds
   it for 300 s. If it fails, step down 1,000 and hold again. The score is the highest
   count that passes. **[proven]**
6. **Void and rerun.** A step that is void because the load generator fell behind is
   rerun; a repeat void gets more load-generator capacity. There is one rerun attempt per
   ramp and per hold in `drive.sh`. **[proven]**
7. **Ties.** Lower tick-jitter p99 during the hold, then fewer bytes per player
   (`docs/CORE.md` → Scoring).
8. **One official run per valid entry**, but an author may push an improvement and ask
   for another run before the deadline (`docs/UPSTREAM_CHALLENGE.md:37`, PR guidelines).

### 2.2 What the bots judge

`docs/CORE.md:146-168` and `docs/UPSTREAM_CHALLENGE.md:149-159`:

- tick arrival jitter p95 < 50 ms, p99 < 100 ms;
- input-to-response latency (MOVE/USE) p95 < 100 ms, p99 < 150 ms;
- visibility (near every tick, far at least every 4th tick, nobody beyond 155 units);
- exact movement against inputs and terrain; exact USE outcomes within 5σ;
- hotspot position; valid frames, datagrams ≤ 1,400 B;
- missed ticks, dropped players, rule-breaking checks.

These are **bot-observed** end-to-end quantities. They are not the server's internal
tick duration, and they include the network and the load generator.

### 2.3 Official evidence for Openwater

From the `github-actions` comments on upstream PR #13 (verified with `gh` on
2026-12-22):

| Commit | Seed | Official score | Notes |
|---|---:|---:|---|
| `3db025b` (v1) | 567781045 | **11,500** | ramp best 12,500 |
| `d01b7f5` (v2) | 346638289 | **11,000** | ramp best 12,000 |
| `37d1723` (v3) | 684978865 | **19,000** | ramp best 19,000; hold 19k passed p95 25 / p99 47 ms, visibility 100%, 52,671 B/player/s |

The v3 ramp failed at 20,000 (p95 122 ms, p99 130 ms) and 19,500 (p95 63 ms,
p99 100 ms), then the fresh 19,000 hold passed. **[proven]** (PR #13 comment)

Two cautions from this table:

- Local A/B improvements did not transfer monotonically: v2 was locally better than v1
  but scored 11,000 vs 11,500. With one official run per commit and a fresh random seed,
  that difference may be noise, but it is exactly the kind of noise the local harness
  does not model.
- The official bytes figure has two definitions in our own notes: the hold-step window
  is **72,056 B/player/s** (~10.95 Gbps at 19k), while the whole-run figure in the same
  PR comment is **52,671 B/player/s**. `research/INDEX.md:44` cites only 72,056.
  Both come from `research/experiments/0025-v3-official-19k/README.md:18`. This is a
  labelling problem, not a contradiction, but downstream documents should always say
  which one they mean.

### 2.4 The leaderboard is a set of PR comments, and it moves

There is no leaderboard page. Scores live in benchmark comments on PRs, and the latest
comment is not always the best or even a score. On 2026-12-22 the best valid comments I
verified were:

| PR | Entry | Best valid official score |
|---|---|---:|
| #18 | Subota | **27,000** (`ec70af4`) |
| #20 | AGI is here, bro | **23,000** (an earlier comment; the latest is an infrastructure failure) |
| #3 | Hell Casino | **22,000** (`f71818a`) |
| #7 | Snow Man's Land | **22,000** (`f1d7b3b`) |
| #8 | DOORBUSTER | **20,000** (`effe7f3`) |
| #6 / #13 | Ghost Town / **Openwater** | **19,000** each |
| #9 / #11 | ABYSS / Million-Pound Fish | latest comments are infrastructure failures; earlier scores exist |

**[proven]** (`gh pr view ... --json comments`, 2026-12-22)

`research/INDEX.md` (snapshot "checked 2026-12-16") still says Snow Man's Land = 17,000
and "top-5 floor = 19,000". The current top-5 floor is **20,000**, and Openwater at
19,000 is sixth. INDEX is a dated snapshot, not a live table.

---

## 3. What our local harness actually measures

### 3.1 Tool inventory

| Tool | Path | What it runs | What it includes | What it excludes |
|---|---|---|---|---|
| `bench_v2` pack | `crates/server/examples/bench_v2`, wrapper `research/bench/bench_v2.sh` | production `fanout_core`/work units, workload, `build_view`, Packer | sim, grid, scan, pack, byte/neighbour accounting, 5 s windows, modeled late | kernel send, session lock/queue, `flush_workers`, RX threads, real pacing, external bots, ENA |
| `bench_v2` inline-send | same | pack + real `send_tick` + Tx + `flush_workers` + 16 loopback UDP/GSO sockets | full tick path minus ENA/RX/external load | ENA hardware, real load generator, 8-vCPU topology, 5-minute hold |
| `bench_v2` paced | same | inline-send under the production absolute-deadline pacer | real wall windows/late/rebase | official population and network |
| `bench_fanout` | `crates/server/examples/bench_fanout` | legacy synthetic scenario, its own scheduler loop, Packer in pack mode | hot-path CPU of scan/pack, optional sender enqueue and send-null | production work units (historically), session/TX in pack, kernel send, flush barrier |
| `bench_tx` | `crates/server/examples/bench_tx` | production Packer + sendmmsg/GSO to a loopback discard sink | TX-only cost | fan-out, simulation, session, ENA |
| `cpu_bench.sh` | `research/bench/cpu_bench.sh` | repeats `bench_fanout`, appends rows to `research/cpu_results.csv` | durable CSV rows, CV within a multi-rep invocation | pairing/verdict |
| `cpu_ab.sh` + `cpu_verdict.py` | `research/bench/` | ABBA execution and verdict | medians, ranges, signs, CV, guard, drift | `timing_valid`, host load/frequency gating, confidence intervals |
| `run.sh` loopback | `research/bench/run.sh` | real server + real `tide-bot` (2 cores server, 2 cores bot by default) | bot-observed latency, visibility, chase, validity | scale (4-core laptop), official network |
| `host_prep.sh` | `research/bench/host_prep.sh` | check/apply/restore governor, sysctls, perf paranoid | environmental preparation | does not isolate cores or quiesce the host |

`bench_v2` is the production-faithful tool. `bench_fanout` and `bench_tx` are historical
evidence only under the current policy (`research/METHOD.md:215-223`).

### 3.2 Metric definitions

This matters because recent verdicts chose different primaries.

| Metric | Definition | Units / caveat |
|---|---|---|
| `total_tick_ms_p50` | Wall duration of one whole tick in the selected mode | ms; in pack it excludes send/session/flush |
| `fanout_pack_ms_p99` | Wall of the fan-out phase (scan + pack) | ms; a tail statistic |
| `scan_worker_ms_p50` | Sampled (1/16 viewers) and extrapolated **sum of worker time** in the scan phase | worker-ms, **not wall**; can exceed `total_tick_ms` (E3.1 baseline: 131.91 vs 40.19 ms) |
| `pack_worker_ms_*` | Same for packing | worker-ms, not wall |
| `window5s_mean_fanout_ms_median` | Median of the per-5 s mean fan-out wall | ms; summary of a summary |
| `avg_payload_bytes_per_player_s`, `avg_neighbors` | Deterministic workload content | Used as drift/invariant checks |
| `timing_cv` | CV of per-tick `total_tick_ms` within one run | Fraction; printed as percent |
| `timing_valid` | `timing_cv <= 0.05` | Boolean; **not consumed by `cpu_verdict.py`** |
| `fanout_full_ms_*` | Full-send fan-out | `null` in pack mode |
| `send_*`, `drops`, `slow_kicks`, queue fields | TX path | 0/unmeasured in pack |

**[proven]** from `crates/server/examples/bench_v2/metrics.rs` and `metrics/topology.rs`,
and from the raw JSONs quoted.

### 3.3 Side by side

| Dimension | Official | Local (bench_v2 pack default) | Local (inline-send / paced) | Local (run.sh loopback) |
|---|---|---|---|---|
| Server host | `c6in.2xlarge`, 8 vCPU, 16 GB, ENA 12.5 Gbps | i7-1165G7, 4 cores, no SMT, powersave | same | same |
| Load | separate `c6in.8xlarge`, real `tide-bot` | synthetic in-process `b8-realistic-v1` | synthetic | real `tide-bot`, small count |
| Population | ramp 1k→N, 5-min hold | fixed 20k, 700 ticks (35 s simulated) | fixed 20k, 120 ticks | 1.5k–6k, 60–180 s |
| Pacing | real 20 Hz deadline loop | back-to-back ticks | real pacer (`paced`) | real server loop |
| Network | real UDP over ENA | none | loopback 16 sockets | loopback |
| Judge | bot-observed jitter, latency, visibility, odds, drops | server-internal CPU | server-internal CPU + send counters | bot-observed metrics |
| Score | highest hold pass | relative A/B only | relative A/B only | relative A/B only |
| Topology | 8 vCPU, 8 workers, 16 ports, 2 RX threads | 4 workers, no senders/RX | 4 workers; `topology_limited=true` for sender/topology gates | 2 server + 2 bot cores |
| Seeds | fresh random per run | 42 by default; official-v3 seed available | same | 42 / 12345 by default |

### 3.4 What each mode can legitimately gate

**[proven]** from `research/plans/07-bench-v2/README.md` §6 and
`research/plans/07-bench-v2/04-execution-gates.md`:

- **Pack-local hard gate:** shared hot-path CPU (AOI/scan, cells/grid, Packer,
  `simulate`), deterministic invariants, large regressions.
- **Full-send local gate:** TX/session/queue/flush changes, provided the change is
  actually in the full path. On 4 cores it is `topology_limited` for
  sender/threading/topology decisions.
- **Official/target only:** ENA/NIC behaviour, 8-vCPU topology, absolute scores,
  anything that claims a place on the leaderboard.

Anything outside those rows is a hypothesis, not a gate result.

---

## 4. Strengths

| # | Strength | Evidence |
|---|---|---|
| S1 | The bench reuses production code instead of a copy: `fanout_core`, work units, Packer, send staging. | `research/plans/07-bench-v2/README.md` §4; experiments 0045/0046 |
| S2 | The workload is deterministic and fingerprinted; repeated runs produce identical bytes/neighbours. | `workload_fingerprint` in the run JSON; drift metrics exactly 0.0 in every rebench verdict |
| S3 | Gate scope and topology are explicit in the artifact (`gate_scope=pack-local`, `topology_limited`, `next_step`). | run JSON fields; plan B5 |
| S4 | ABBA ordering, host-wide `flock`, build-staleness checks and a caps/exit-code contract exist. | `research/bench/cpu_ab.sh`; `bench_v2.sh` |
| S5 | Verdicts are machine-readable and fail closed: PASS 0, NO-WIN 1, INCONCLUSIVE 2, usage 64. | `research/bench/cpu_verdict.py` |
| S6 | The method documents its own limits and forbids mixing legacy and v2 numbers. | `research/METHOD.md:215-223`, §Honesty rules |
| S7 | There is a real official result (19,000) and an autopsy of why 20k failed. | PR #13 comment; experiment 0025 |
| S8 | There is a calibration comparator that maps local windows to official server logs. | experiment 0048; `research/bench/compare_bench_log.py` |
| S9 | Host facts (governor, frequency, load, temperature, kernel) are recorded per bench run. | `metrics/topology.rs` host JSON; e.g. temp 66 C, load 2.82 in `runs-cpu/e3-5-chat-window/.../block1-A1.json` |
| S10 | The fast profiles keep feedback cheap (smoke ≤5 s, quick ≤60 s, A/B ≤5 min). | `bench_v2.sh` usage; plan §3 |

---

## 5. Weaknesses and biases

Severity is about the risk to a promotion decision, not the difficulty of the fix.

| # | Severity | Weakness | Evidence | Consequence |
|---|---|---|---|---|
| W1 | **Critical** | Artifact `git_sha` is the runtime cwd, not the build; no binary hash or dirty flag. | `metrics/topology.rs:113-117`; candidate and baseline JSONs in the same set report the same SHA | Cannot prove which commit produced an artifact; a verdict can be attributed to the wrong code |
| W2 | **Critical** | `timing_valid=false` is ignored by the verdict runner. | `cpu_verdict.py` `invalid_run()` checks `status/valid/full_valid/pace_valid`, not `timing_valid`; all 72 bench_v2 rebench runs have `timing_valid=false` (CV 16–36%; E2.4c runs do not carry the field) | The harness's own noise flag has no effect on promotion |
| W3 | **Critical** | Pack mode is used for TX/sender/topology questions. | E2.4c used `bench_fanout --mode pack`; pack has no kernel send/session/flush | The measured delta can be buffer/RSS artefacts, not the mechanism under test (our own plan §0 documents this exact failure) |
| W4 | Major | No full-send or paced run in the December 22 evidence. | All rebench JSONs have `mode=pack`, `fanout_full_ms_p50=null`, `send_*` null/0 | No local evidence about the real TX path despite TX work |
| W5 | Major | Host is noisy and uncontrolled. | powersave; 2.3–2.8 GHz of 4.7; load1 2.24–5.91 on 4 cores; shared with agent/builds; no core isolation | Effect sizes are contaminated by frequency and contention; CV failures are expected |
| W6 | Major | Baseline drifts and M0 is stale. | Baseline total p50 medians across sets: 40.19, 40.73, 42.08, 45.51, 44.96 ms (a 13.2% spread [derived]); M0 frozen on `37d1723`; first sets on `18f2b8e`, later on `d226914` | Cross-set comparisons and M0-relative gates mix host state, base commit and harness |
| W7 | Major | One seed, one session, six pairs, no confidence interval. | `run_rebench.sh` uses `--seed 42`; each verdict has `counts.pairs=6`; `cpu_verdict.py` reports medians/ranges, not CIs | Low power; the sign rule is not a 5% test (§7.1); result may not generalize to the official random seed |
| W8 | Major | Different primary metric per experiment, some of them non-wall or tail metrics. | E3.1 `scan_worker_ms_p50`, E3.2 `fanout_pack_ms_p99`, E3.3 `window5s_mean_fanout_ms_median`, E3.5 `total_tick_ms_p50` | Results are not comparable across leaves; worker-sum and p99 can move without user-visible wall change |
| W9 | **Critical** | Evidence lives in `/tmp` only; several recent experiments have no README or CSV rows. | `/tmp/opencode/rebench/*`; `research/cpu_results.csv` last row 2026-12-17; no 0035/0043/E3.2/E3.3/E3.5 experiment files in the repo worktree; `0035` README Results/Verdict still `TBD` | A reboot or cleanup destroys the only record; INDEX/SESSION cannot be audited |
| W10 | Moderate | Warmup is one short run per side, while the measured run is 700 ticks. | `run_rebench.sh` warm = quick 120 ticks; first A often differs from later A (E3.1 36.22 vs median 40.19; E3.5 40.40 vs 45.51; prev 41.22 vs 44.96) | First-run/frequency effects leak into pairs; CV inflated |
| W11 | Major | Local absolutes are not official forecasts, and no recent leaf has official confirmation. | Plan §0; experiment 0048: local peak payload 186k vs official 105.8k B/p/s (+75.8%); no official run for the Dec 22 leaves | Local wins can be irrelevant or harmful officially |
| W12 | Moderate | Summaries drift from primary sources and review docs are heavy. | INDEX says Snow Man's Land 17k, current 22k; INDEX says top-5 floor 19k, current 20k; 72,056 vs 52,671 B/p/s labelling; E2.4c README 215 lines, bench scripts near the 500-line cap (`bench_v2.sh` 456, `compare_bench_log.py` 461, `host_prep.sh` 429, `cpu_verdict.py` 425) | Numbers get memorized wrong; the process is expensive enough to be skipped (as it was for E3.2/E3.3/E3.5) |
| W13 | Moderate | `timing_cv` may conflate workload heterogeneity with noise. | Converge has a hotspot-jump spike by design; all 72 bench_v2 runs fail a 5% per-tick CV threshold | The flag has zero discriminative power as currently calibrated; it is either a host problem or a bad threshold, and nobody has decided which |
| W14 | Moderate | Incomplete run directories can enter glob-based verdicts. | During the interrupted chat-window rerun `runs-cpu/e3-5-chat-window-r2/.../block3-A5.json` was empty and there was no verdict; the resumed r2 set is now complete (12 runs, verdict `PASS`) | A careless glob yields unequal counts/errors; an interrupted run can look like data |
| W15 | Moderate | No multiple-comparison ledger; winner's curse. | The campaign tests many leaves; INDEX records only kept/rejected outcomes | The probability that one "kept" leaf is a false positive is larger than any single verdict suggests |
| W16 | Major | M0 anchors are memorized and not re-validated. | M0 from `37d1723`; `research/plans/06-v4-scale/README.md`; no periodic control run on current main | Gates may compare against a number that no longer describes the engine or host |

### 5.1 Environment: four cores is not just "fewer cores"

The official box is 8 vCPU on a c6in.2xlarge, which is four physical Ice Lake cores
with SMT (the docs only say 8 vCPU, 16 GB; the SMT point is **[inferred]** from the
instance class and the fact that the bots see 8). The audit host is four physical Tiger
Lake cores with SMT **disabled** in this environment. So local runs have the same number
of physical cores as the official box but half the hardware threads, a different
microarchitecture, a laptop thermal envelope, and a shared host. Running 8 workers
locally would oversubscribe 4 threads, not emulate the official topology.

The recorded facts are stark: `powersave`, 2.3–2.8 GHz observed against a 4.7 GHz
maximum, and `load1` frequently above the core count. `host_prep.sh --apply` can set
the performance governor, but the campaign did not do that, and it cannot remove other
tenants.

### 5.2 Warmup and first-run effects

Warmup runs are not verdict reps, which is correct. But one 120-tick warmup per side
does not bring a 700-tick converge run to steady state. The first measured A run is
often 8–11% away from the set median (values in W10). In the chat-window set the first
two candidate runs (29.90 and 33.29 ms) are far above the later four (25.56–26.20 ms):
that is the dominant cause of the 11.48% candidate CV. **[inferred]** from the run
values; the cause is not instrumented.

### 5.3 CV: two different variances

- `timing_cv` (per-run, per-tick) is 16–36% in every rebench run. **[proven]**
- The verdict's CV gate is the between-run CV of `total_tick_ms_p50` per side; it
  passes E3.1 (4.14/0.65%), E3.2 (2.07/2.55%), E3.3 (1.08/2.57%), E3.5 prev
  (4.22/3.04%) and E3.5 chat-window r2 (1.76/3.95%), and fails E2.4c
  (3.33/5.63%) and E3.5 chat-window r1 (4.80/11.48%). **[proven]** from the
  verdict JSONs. The chat-window r1→r2 change is the model: a CV failure should
  trigger a clean rerun, never a lowered threshold.

A run can therefore pass the verdict's CV gate while failing the benchmark's own
`timing_valid`. Both measures are legitimate but they answer different questions:
within-run stability vs between-run reproducibility. A promotion policy must state
which one is binding. Today it is implicitly the between-run one, and the within-run one
is silently discarded.

### 5.4 Pairing and the sign rule

`cpu_ab.sh` runs `A B B A` per block and `cpu_verdict.py` pairs the *i*-th A with the
*i*-th B in run order. In a block `A1 B1 B2 A2`, pair 1 is A1–B1 (A earlier) and pair 2
is A2–B2 (A later). The two pairs have opposite drift exposure; a monotonic host drift
therefore biases them in opposite directions. The median over six pairs partly cancels
this, but the per-pair signs do not. Symmetric pairing (A1–B2, A2–B1) or a block-level
statistic is cleaner. **[recommendation]**

The sign rule (`ceil(2n/3)`, so 4/6) is a heuristic, not a test. Under the null, the
number of improved pairs is Binomial(6, 0.5); P(≥4) = 22/64 ≈ 0.344 **[derived]**.
Requiring 4/6 therefore has a ~34% chance of being satisfied by a coin flip. Only 6/6
(≈1.6%) is close to a conventional one-sided 5% test. The median ≥5% threshold is a
separate filter, and there is no confidence interval.

### 5.5 Effect-size summaries

`improvement_pct` is computed from the two side medians, not from the paired deltas.
For E3.2 the reported improvement is +0.21%, while the median of the six pair deltas is
−2.10% (i.e. 2.10% better) **[derived]**. Neither reaches 5%, but the summary statistic
changes the story. Report both, plus the full pair table, plus a paired bootstrap CI.

### 5.6 Drift checks are invariant checks, not host checks

`avg_payload_bytes_per_player_s` and `avg_neighbors` are exactly identical in every
rebench pair (delta 0.0) because the workload is deterministic. That is a useful
correctness invariant, but it cannot detect that the host slowed down 13% between sets.
A host drift check needs a periodic control run of the frozen baseline, not a metric
that is constant by construction.

### 5.7 Golden M0 is stale in a subtle way

M0 was frozen on the engine at `37d1723`, which is also our best official SHA (19k).
That part is good: the anchor belongs to a real official result. But main has moved to
`d226914` (two commits: sender enqueue and sender threads). M0 is a legacy
`bench_fanout` number; `bench_v2` numbers must never be compared to it. The only recent
legacy check available (E2.4c inline) measured 30.354 ms total p50 and 39.30 ms peak
window mean vs M0's 30.046 and 38.84 (+1.0% and +1.2% **[derived]**), so the anchor is
not demonstrably broken, but it is also not systematically re-validated and that set is
CV-invalid. The honest status is "still the reference, currency unproven".

### 5.8 Memorized results

The INDEX/SESSION summaries are useful but have already drifted: Snow Man's Land was
17k in INDEX and is 22k upstream; the top-5 floor was 19k and is 20k; the 72,056 vs
52,671 B/p/s distinction was lost. `INDEX.md` is explicitly dated, but downstream docs
quote it as if live. Treat every summary number as a cache with a source link and a
date, and re-fetch the primary comment before using it in a decision.

---

## 6. December 22 re-bench case studies

### 6.0 Data inventory and provenance

Raw data: `/tmp/opencode/rebench/`. Seven completed verdict sets:

| Set | Binary pair | Base checkout recorded | Verdict | Pairs |
|---|---|---|---|---|
| E3.1 cells32 | `baseline-bench_v2` vs `e3-1-cells32-bench_v2` | `18f2b8e` | `NO-WIN` primary `scan_worker_ms_p50` | 6 |
| E3.2 scheduler | `baseline-bench_v2` vs `e3-2-scheduler-bench_v2` | `18f2b8e` | `NO-WIN` primary `fanout_pack_ms_p99` | 6 |
| E3.3 SIMD | `baseline-bench_v2` vs `e3-3-simd-bench_v2` | `18f2b8e` | `NO-WIN` primary `window5s_mean_fanout_ms_median` | 6 |
| E2.4c sender wake | `bench_fanout` inline vs sender | (bench_fanout; no v2 host block) | `INCONCLUSIVE` (CV) | 6 |
| E3.5 chat-window r1 | `baseline-d226914-bench_v2` vs `e3-5-chat-window-bench_v2` | `d226914` | `INCONCLUSIVE` (CV) | 6 |
| E3.5 prev-aabb (L1) | `baseline-d226914-bench_v2` vs `e3-5-prev-aabb-bench_v2` | `d226914` | `NO-WIN` primary `scan_worker_ms_p50` | 6 |
| E3.5 chat-window r2 | same as chat-window | `d226914` | **`PASS`** (CV 1.76/3.95%) | 6 |

The "base checkout recorded" column is exactly what the artifact says: `git_sha` is
the runtime cwd's HEAD. It is evidence about the checkout, not about the binary (W1).
All runs used `--profile standard --mode pack --workload realistic --seed 42
--players 20000 --ticks 700 --warmup 40 --scenario converge`, the same terrain
(`/tmp/opencode/rebench/baseline/data/archipelago_terrain.txt`) and `taskset -c 0-3`.
**[proven]** from the run JSONs.

### 6.1 E3.1 cells32 (32 u cells)

- Verdict: `NO-WIN`. Primary `scan_worker_ms_p50`: baseline 131.911 → candidate
  132.255 ms = **−0.26%** improvement (i.e. slightly worse); signs 2/6 (need 4);
  CV pass (4.14/0.65%); `total_tick_ms_p50` guard +1.10% (pass ≤2%); drift 0.
  **[proven]** (`e3-1-cells32-verdict.json`)
- Pair 1's baseline scan is 118.46 ms vs ~132 ms in every other baseline pair. It is a
  first-run outlier. The median is robust to it, but the CV and range are not.
- **Proven:** on this host, this workload and this build, 32 u cells do not deliver the
  pre-registered ≥5% scan win. **Not proven:** anything about the official box, other
  cell sizes, or other workloads. The pre-registered experiment (`0035` README) used
  `bench_fanout`; the rebench used `bench_v2` with a different workload, so it is not
  the same measurement even though the metric names match.

### 6.2 E3.2 scheduler

- Verdict: `NO-WIN`. Primary `fanout_pack_ms_p99`: 55.398 → 55.283 ms = **+0.21%**;
  signs 4/6 (meets the heuristic sign count); CV pass (2.07/2.55%); guard +0.20% pass;
  drift 0. **[proven]**
- The p99 pair deltas are `[-3.31, +0.05, +2.47, -0.90, -4.19, -15.91]`; the last pair
  is a baseline outlier (71.18 vs 59.85 ms) and drives both the range and one sign.
  The median pair delta is −2.10% (2.1% better) **[derived]**, not the +0.21% headline.
- **Proven:** no ≥5% p99 win. **Not proven:** that the scheduler change has no effect;
  with p99 noise and six pairs this is an underpowered null. A `NO-WIN` here should be
  reported as "not demonstrated", not "disproved".

### 6.3 E3.3 SIMD

- Verdict: `NO-WIN`. Primary `window5s_mean_fanout_ms_median`: 41.444 → 42.679 ms
  (2.98% worse); signs 0/6; `total_tick_ms_p50` guard 42.080 → 44.374 ms = **+5.45%**
  (fails the ≤2% guard); CV pass on the primary (1.08/2.57%). **[proven]**
- This is the strongest of the three "rejected" results: the direction is consistent
  (all six pairs worse on the primary; median pair delta +3.53% worse **[derived]**)
  and the total-tick guard also fails.
- **Proven:** a local regression on this Tiger Lake host. **Not proven:** that the
  change is bad on the official Ice Lake target; microarchitecture-specific SIMD must
  be re-checked there (plan §6). The correct action is to reject locally and not claim
  an official conclusion.

### 6.4 E2.4c sender wake

From `research/experiments/0043-e2-4c-sender-wake/README.md` and the `/tmp` artifacts:

- The defect that motivated the work was real: the earlier sender run dropped
  **14.6 M blocks**. After the fix, drops were **3,201–9,013 of ~15.01 M enqueued**
  (0.021–0.060%) in the pack gate; the send-null pilot dropped **467,269** of
  **2,336,069** enqueued (~20%) with pool exhaustion and backpressure.
  **[proven]** (README + `e2-4c-sendnull-sender.err`)
- RSS: sender 146.7 MiB vs inline 642.2 MiB. Bounded. **[proven]**
- The M0 peak-window mean fan-out target was ≤33.0166 ms; the sender measured
  **40.94 ms** (median) vs inline 39.30 ms. Late ticks 6 (target ≤6, not better).
  `total_tick_ms_p50` +1.72% (inside the 2% guard). CV candidate 5.63% > 5% →
  `INCONCLUSIVE`. **[proven]**
- Pack mode has no kernel send on workers, so it cannot demonstrate a TX win. The
  send-null pilot is closer to the real path, and there the sender's apparent speed
  (65.3 ms vs 128.7 ms) is bought by dropping ~20% of the work. **[proven]** from the
  counters; the interpretation is straightforward.
- **Proven:** the drop defect is fixed and memory is bounded. **Not proven:** any
  performance promotion. Default stays `inline`, which also means the official entry
  would not use the sender unless `run.sh` changes.

### 6.5 E3.5 chat-window

- **r2 (final): `PASS`** (`e3-5-chat-window-verdict-r2.json`). Primary
  `total_tick_ms_p50`: 47.090 → 26.046 ms = **−44.69%**; scan guard 153.664 →
  72.882 ms = **−52.57%**; `fanout_pack_ms_p50` 45.297 → 24.268 ms (−46.42%);
  5 s mean fanout 46.931 → 25.670 ms (−45.30%); late ticks 367.5 → 38.5
  (−89.52%); pack worker p50 −0.33%; byte/neighbour drift exactly 0; RSS
  −0.04%; signs **6/6**; between-run CV baseline 1.76%, candidate 3.95% (PASS);
  guard PASS. **[proven]**
- **r1: `INCONCLUSIVE` on CV, retained as history.** Primary 45.513 → 25.996 ms
  (−42.88%); signs 6/6; scan guard 147.913 → 72.005 ms (−51.3%); baseline CV
  4.80% but candidate **11.48%** > 5%. Pair deltas were −25.98, −26.62, −42.21,
  −43.86, −44.01, −43.99% (median −43.04% **[derived]**). The candidate values
  were 29.90, 33.29, 26.20, 25.79, 25.56, 25.67 ms; the first two drove the CV
  failure. **[proven]**
- The quick warmup already showed the effect (`l3-warmB` 23.39 ms vs `l3-warmA`
  41.69 ms), which is supporting but not a gate rep.
- The mechanism (the global chat flag disabled survey fast paths whenever anyone
  chatted anywhere; the patch makes the window per-viewer and exact) is plausible and
  the scan guard agrees. **[inferred]** mechanism, **[proven]** effect on this host.
- **Proven:** a large, consistent local pack-mode win that clears the harness's own
  CV and sign gates. **Not proven:** a full-send effect, an 8-vCPU/official effect,
  or a leaderboard improvement. Pack mode has no TX.

### 6.6 E3.5 prev-aabb (L1)

- Candidate `751ac1b` (tri-state `prev4` AABB); verdict `NO-WIN`
  (`e3-5-prev-aabb-verdict.json`). Primary `scan_worker_ms_p50`: 144.343 →
  145.029 ms = **+0.475%** (worse); `total_tick_ms_p50` guard −1.006%; signs
  **1/6** (need 4); between-run CV 4.22/3.04% (valid); drift 0. **[proven]**
- **Proven:** no scan win on this host. The median pair delta is +0.42% worse
  **[derived]**. This is the tested form of idea A2 in report 04, so A2 is
  downgraded out of the top ideas until a materially different implementation is
  measured.

### 6.7 What the set proves overall

| Claim | Status |
|---|---|
| The chat-window change is a large local pack-mode win | **Proven by the r2 gate PASS** (6/6 pairs, CV 1.76/3.95%); full-send and official effects not tested |
| The prev-AABB (L1) change wins scan CPU | Not supported: `NO-WIN`, scan +0.475%, 1/6 signs, CV valid |
| The 32 u cell change wins ≥5% scan CPU | Not supported |
| The scheduler change wins ≥5% p99 | Not supported (underpowered) |
| The SIMD change is neutral/positive locally | Contradicted: consistent local regression |
| The sender drop defect is fixed | Proven (drops 0.021–0.060% in pack; but ~20% in send-null) |
| The sender mode should become the default | Not supported |
| Any of these changes is a win on the official box | Not tested |

---

## 7. Statistical analysis

### 7.1 Six pairs and a 4/6 sign rule

With n=6 pairs, a two-sided sign test at 5% needs 6/6 (one-sided) or extreme counts.
The implemented rule only needs 4/6, which the null satisfies 34% of the time
(**[derived]**, Binomial(6,0.5)). The rule is a sanity filter, not evidence. Either
increase n (10–20 pairs) or use a paired test with a pre-registered alpha and report
the p-value/CI, or both.

### 7.2 ABBA order and pairing

ABBA is the right idea for drift, but the index pairing gives opposite drift exposure
to odd/even pairs (§5.4). Use symmetric pairing or block means, and report the pair
table so a reader can check.

### 7.3 Two CVs, one policy

State explicitly:

- within-run `timing_cv` (currently fails 100% of runs),
- between-run CV of the primary and of `total_tick_ms_p50` (currently the only one used).

If `timing_cv` cannot discriminate (because converge heterogeneity dominates), replace
it with a metric that can: e.g. CV of per-tick p50 across *repetitions*, or the
variation of a steady window after the spike. Do not leave a flag that is always false
and always ignored.

### 7.4 Effect sizes and confidence

Report for every primary and guard: all pair values, the pair deltas, the median paired
delta, a paired bootstrap 95% CI, and the raw side medians. A win should require the CI
to exclude zero **and** the point estimate to meet the pre-registered threshold. A
rejection should require the CI to exclude the threshold (otherwise it is
"inconclusive/underpowered").

### 7.5 Multiple comparisons

Many leaves are tested; only the winners are remembered. Keep a campaign ledger of
every pre-registered hypothesis and outcome, and treat a single PASS as provisional
until replicated. This is cheap bookkeeping that prevents the winner's curse.

### 7.6 Replication

One ABBA set in one session is one experiment. Require at least two independent
sessions (different times, ideally different days) with the same pre-registration
before a local promotion, and an official run before any score claim.

---

## 8. Recommended scientific protocol

These are proposals, not measurements. Defaults are chosen to be cheap enough to use
every day.

### 8.1 Environmental controls

1. Run with `performance` governor (or fix the frequency) and record governor,
   min/cur/max frequency, temperature and `load1` **per run**, not just at start.
   `host_prep.sh --apply` exists; use it, and restore afterwards.
2. Require an idle host before timing: e.g. `load1 < 0.5` and no other benchmark,
   compiler or agent workload. Abort with a clear `INCONCLUSIVE`, do not "try anyway".
3. Pin to cores that are isolated from the OS where possible (`isolcpus`/`nohz_full`
   or at least no other tenant), and keep the load generator/agent off those cores.
4. Prefer SMT-on, 8-vCPU, target-like hardware for topology claims. On this host,
   always label `topology_limited`.
5. Record the host fingerprint (CPU model, cores, SMT, kernel, governor, frequency
   range, temperature, load) in every artifact and verdict.
6. If the host cannot be made quiet, say so and treat the result as screening only.

### 8.2 Warmup

- Two discarded warmups per side at the **measured profile length** (not a short
  profile), interleaved.
- Then a run-order diagnostic: plot/print each run in order. If the first measured
  run is an outlier, the warmup is insufficient; do not silently keep it.
- Never use a warmup as a verdict rep.

### 8.3 Pairs, order and randomization

- Minimum 6 pairs for screening, **10–20 pairs** for promotion (or enough for the
  desired CI width).
- Keep ABBA blocks, but pair symmetrically (A1–B2, A2–B1) or use block means.
- Randomize the starting side between blocks if drift may be non-monotonic.
- Pre-register the stopping rule (fixed n, or sequential with alpha control). Do not
  stop when the result looks good.

### 8.4 CV, outliers and invalid runs

- A run with `timing_valid=false` is `INCONCLUSIVE` for promotion until the threshold
  is recalibrated with documented evidence.
- Treat `valid=false`, void, drops/errors, truncated packs, and pace-invalid runs as
  invalid, as the runner already does.
- Use robust dispersion (MAD/IQR) alongside CV; pre-register any outlier rule. Never
  delete a run: report it and, if excluded, show the exclusion rule and the result with
  and without it.
- If CV fails, do not lower the threshold. Fix the host/warmup or report
  INCONCLUSIVE.

### 8.5 Effect sizes and statistics

- Primary metric: a wall-clock metric that matches the claim (`total_tick_ms_p50` by
  default; a phase metric only when the mechanism is confined to that phase, with
  `total_tick_ms_p50` as guard).
- Guard: `total_tick_ms_p50` regression ≤2%.
- Drift/invariants: bytes, neighbours, records, queue bounds, RSS, drops, errors.
- Report: all pairs, median paired delta, bootstrap 95% CI, side medians/ranges,
  within-run and between-run CV, and the number of pairs.
- Win = CI excludes 0 **and** point estimate ≥ pre-registered threshold **and** guard
  passes **and** invariants pass. Reject = CI excludes the threshold. Otherwise
  inconclusive.

### 8.6 Replication and seeds

- Screening: one seed (42) is fine, labelled `screening`.
- Promotion: at least 3 seeds, including at least one random seed and the official-v3
  seed only as a regression, not as the only seed. Report per-seed and the worst case.
- Independent replication: two sessions. Official confirmation: one official run on
  the exact SHA.

### 8.7 Mode and full-path validation

- AOI/scan/cells/Packer/sim: pack is appropriate; still run one inline-send sanity
  check for end-to-end regressions.
- TX/session/queue/flush/sender/threading/topology: inline-send (and paced if timing)
  is required. Compare pack vs inline-send on the same change to localize where the
  effect comes from.
- On 4 cores, matched core budget means workers + senders = 4; label
  `topology_limited=true`. Do not promote sender/threading/topology on this host.
- Always run the entry-script path (`install.sh`, `build.sh`, `run.sh`, ports, env)
  at least once before an official request; a local bench binary is not a submission.

### 8.8 Official-target validation

- Official only: ENA/NIC, 8-vCPU topology, absolute score, leaderboard claims.
- Before asking for the label: CI green, conformance PASS on both terrains, the
  submission folder self-contained, `run.sh` actually enables any opt-in flag the
  optimization needs, and the highest proven SHA is recorded for rollback.
- After the run: record PR number, commit, seed, score, hold p95/p99, visibility,
  bytes/player/s, and the run URL in INDEX/SESSION. Never overwrite the old entry;
  append.

### 8.9 Benchmark reporting template

Use this for every gated experiment (one page):

```markdown
### Experiment NNNN — <slug> (<gate tier>)
Commit/tip: <sha>   Base: <sha>   Diff hash: <sha256 or patch path>
Binary: <path> sha256=<...>   Build: native=..., profile=release, flags=<...>
Host: <cpu> cores=<n> smt=<y/n> governor=<...> freq=<cur>/<max> MHz temp=<C> load1=<...>
Mode: pack|inline-send|paced   Workload: <version> fingerprint=<...>   Seed(s): <...>
Players/ticks/warmup: <...>   Pairs/order: <n> <ABBA plan>   Raw: <repo-relative path>

Hypothesis (pre-registered): <one sentence>
Primary: <metric> <direction> threshold <x%>   Guard: <metric> <= <y%>
Invariants: bytes/neighbours/records/queue/RSS/oracle <expected>

| pair | A | B | delta % | better? |
|---|---:|---:|---:|---|
...
A median <...>  B median <...>  median paired delta <...>  bootstrap 95% CI <...>
CV within-run <...>  CV between-run A/B <...>  timing_valid <...>
Verdict: PASS | NO-WIN | INCONCLUSIVE (runner exit <...>)
What this proves: <...>
What it does not prove: <...>
Rollback: <...>   Next: <...>
```

### 8.10 Raw-data storage and provenance

- Store raw runs in a repo-managed, gitignored location with a stable path, not
  `/tmp` (which may be wiped). If the repo must stay small, store a manifest
  (path, SHA-256, size, host, verdict) in the repo and keep the raw files in durable
  object storage.
- Embed **compile-time** provenance in the binary: commit, dirty flag, patch/diff
  hash, build flags, and the binary's own hash. Do not call `git` from the benchmark
  at run time for provenance.
- Every verdict file must name the exact A and B artifacts and their hashes.
- Commit a one-page experiment README and the CSV rows for every gated run. The
  current E3.2/E3.3/E3.5 evidence exists only as `/tmp` JSON and shell scripts; that is
  not durable evidence.

### 8.11 Regression gate ladder

| Tier | Applies to | Required evidence | May promote? |
|---|---|---|---|
| G0 Correctness | every change | tests, oracle 0, conformance 25/25 (and 24/24 applicable) both terrains | no (must pass) |
| G1 Invariants | every change | bytes/neighbours/records identical (or explained), queue bounds, RSS, drops/errors, no truncation | no (must pass) |
| G2 Shared CPU | AOI/scan/cells/Packer/sim | pack ABBA ≥10 pairs, pre-registered primary, ≥5%, guard ≤2%, CI, CV, multi-seed for promotion | local keep/reject |
| G3 Full path | TX/session/queue/flush/sender/threading/topology | inline-send (paced if timing), matched budget, pack-vs-full localization | only on target-like 8 vCPU; otherwise evidence |
| G4 Official | score/leaderboard/ENA/absolutes | official benchmark comment on the exact SHA | yes, official only |
| Rollback | every leaf | branch discard / revert / flag off / map restore, with the best proven SHA preserved | required |

### 8.12 Comparing fairly with upstream top entries

1. Use only official comments, and use the **best valid** comment, not the latest
   (PR #20's latest is an infrastructure failure after a 23,000 earlier; PR #18 has
   21,500 then 27,000). Record the commit and seed with each score.
2. Compare like with like: same `c6in.2xlarge` server + `c6in.8xlarge` load generator,
   same bot build, same entry scripts, fresh random seed. Do not compare a local
   20k pack number to an official 19k number.
3. Report the hold p95/p99, visibility, and bytes/player/s, because those are the
   official pass criteria and tie-breakers. A score without them is incomplete.
4. Recognize official variance: different commits and seeds on the same PR produced
   21,500 and 27,000. A one-step difference between entries (19k vs 20k) is not
   automatically a real difference.
5. Use the calibration comparator (`compare_bench_log.py`, experiment 0048) only for
   ratios and trends; it already showed local peak payload is +75.8% vs the official
   log. Never convert a local millisecond into an official player count.
6. For architecture lessons, compare mechanisms (thread topology, send overlap, cell
   metadata, terrain shape), not local milliseconds. The current top five are
   27k/23k/22k/22k/20k; Openwater is 19k (6th) as of 2026-12-22.
7. Keep the best proven SHA (`37d1723`, 19k) as the rollback anchor until a new
   official result supersedes it.

---

## 9. Per-feature checklist

Copy this into every leaf issue/PR. A box is checked only with a linked artifact.

### 9.1 Pre-registration

- [ ] One falsifiable hypothesis, one independent variable.
- [ ] Baseline and candidate commands, exact binary/source provenance, seed(s),
      players/ticks/warmup, terrain and mode written before running.
- [ ] Primary metric, direction, threshold, guard, invariants, pair count, stopping
      rule and expected effect size written before running.
- [ ] Gate tier declared (G2/G3/G4) and `topology_limited` expected value stated.

### 9.2 Correctness and conformance

- [ ] `cargo test --release` green; oracle 0 violations.
- [ ] `tide-bot --mode check` CONFORMANT on Tidepool and Openwater terrains
      (25/25 and 24/24 applicable), or an explicit reason why not.
- [ ] Protocol/odds/visibility/movement/USE checks unaffected or explicitly covered.
- [ ] Entry scripts (`install.sh`, `build.sh`, `run.sh`, ports, env) exercised when the
      submission packaging changes.

### 9.3 CPU gate

- [ ] Quiet host (load < 0.5), performance governor or fixed frequency, recorded
      per-run governor/freq/temp/load.
- [ ] Full-length warmups per side, then ≥6 pairs (≥10 for promotion), ABBA,
      symmetric pairing or block means.
- [ ] Primary on wall time (or phase with a total-wall guard), ≥5% median improvement,
      guard ≤2% regression, paired 95% CI.
- [ ] Between-run CV and within-run `timing_valid` both pass (or the result is
      INCONCLUSIVE).
- [ ] Multi-seed for promotion; single seed only for screening, labelled.

### 9.4 Memory and queue invariants

- [ ] Bytes/neighbours/records identical to baseline (or the difference explained and
      pre-registered).
- [ ] Queue depth/bytes bounds respected; drops, backpressure, pool exhaustion and
      slow kicks reported exactly.
- [ ] RSS bounded and reported; no unbounded allocation; alloc counts if relevant.
- [ ] No truncation, no send errors, no hidden retries.

### 9.5 Full-path check

- [ ] Pack is used only for shared hot-path work.
- [ ] TX/session/queue/flush/sender/threading/topology changes measured in
      inline-send (and paced when timing is the claim), with matched core budget.
- [ ] Pack vs full-send compared on the same change to localize the effect.
- [ ] 4-core result labelled `topology_limited`; no promotion from it.

### 9.6 Official confirmation

- [ ] CI green and PR within size/file gates.
- [ ] Submission self-contained; `run.sh` enables any opt-in flag the change needs.
- [ ] Official benchmark requested on the exact SHA; comment recorded (PR, commit,
      seed, score, hold p95/p99, visibility, bytes/player/s, URL).
- [ ] Result appended to INDEX/SESSION; old entries not rewritten.
- [ ] Absolute/leaderboard claims only after the official result.

### 9.7 Rollback

- [ ] Rollback stated before implementation (reject branch, revert PR, flag default
      off, restore map).
- [ ] The highest proven green SHA is preserved as the rollback anchor.
- [ ] If the gate fails: no behaviour merge; evidence-only PR with the README/CSV.

### 9.8 Evidence storage

- [ ] Raw artifacts in a durable repo-managed path (or object storage + manifest),
      not `/tmp` only.
- [ ] Binary hash, build flags, commit and dirty flag recorded at build time.
- [ ] Verdict JSON committed or linked; experiment README with Results/Verdict.
- [ ] CSV row(s) appended by a script, not hand-copied.
- [ ] INDEX/SESSION updated with an explicit verdict and mechanism.
- [ ] No empty/partial run file left in a glob path; mark or remove it.

---

## 10. Prioritized fixes

### P0 — before the next promotion decision

| ID | Fix | Why now | Acceptance |
|---|---|---|---|
| P0-1 | Embed real build provenance (commit, dirty, diff hash, flags, binary hash) and store raw evidence durably | W1/W9: today an artifact cannot prove what it measured, and `/tmp` is the only copy | A verdict can be reproduced from the repo/manifest alone |
| P0-2 | Make `timing_valid=false` block promotion (or recalibrate the threshold with documented data) | W2/W13: 100% of recent runs fail it and nobody notices | The policy is explicit in `cpu_verdict.py` and METHOD; no silent ignore |
| P0-3 | Mode-appropriate gates: pack for AOI/scan/Packer, inline-send for TX/sender/topology | W3/W4: E2.4c was a pack-mode TX experiment | A TX leaf without inline-send evidence cannot be promoted |
| P0-4 | Rebase and re-run any cited E3 result on one pinned baseline commit, rebuilding both sides in the same session | W6: E3.1–3.3 are on `18f2b8e`, E3.5 on `d226914` | One baseline SHA per evidence table; cross-set comparisons removed |
| P0-5 | Write the experiment README and CSV row before/at the run | W9: E3.2/E3.3/E3.5 have no pre-registration in the repo | Every verdict links to a committed README and rows |

### P1 — next two weeks

| ID | Fix | Why | Acceptance |
|---|---|---|---|
| P1-1 | Quiet-host policy: performance governor, fixed frequency, no competing work, isolated cores | W5 | Runs abort rather than proceed when load ≥ threshold |
| P1-2 | Full-length warmups ×2 per side and a run-order diagnostic | W10 | First-run outliers are detected, not averaged in |
| P1-3 | ≥10 pairs for promotion, symmetric ABBA pairing or block means, paired bootstrap CI | W7/§5.4/§7 | Verdict JSON contains CI and the pair table |
| P1-4 | Multi-seed promotion (≥3, one random) | W7 | Per-seed and worst-case reported |
| P1-5 | Periodic baseline control run and explicit M0 currency check | W6/W16 | Drift >5% raises a warning and blocks M0-relative claims |
| P1-6 | Two independent sessions before local promotion | §7.6 | Replication recorded |
| P1-7 | Fix the `git_sha` provenance field (compile-time, not runtime cwd) | W1 | Candidate and baseline artifacts are distinguishable |
| P1-8 | Calibration report (local vs official ratios) attached to every absolute claim | W11 | No absolute forecast without the comparator |

### P2 — process quality

| ID | Fix | Why |
|---|---|---|
| P2-1 | One-page reporting template (§8.9) and auto-generated verdict table | W12, makes evidence cheap |
| P2-2 | Scripted CSV append from verdict JSON | Removes transcription |
| P2-3 | Campaign ledger of all hypotheses and outcomes | W15 |
| P2-4 | Re-verify INDEX against primary PR comments on a schedule, with dates | W12/W16 |
| P2-5 | Clean up empty/incomplete run files and make glob loaders reject them explicitly | W14 |
| P2-6 | Split the 400+ line bench scripts before adding features | Size gate pressure (`bench_v2.sh` 456, `compare_bench_log.py` 461, `host_prep.sh` 429, `cpu_verdict.py` 425) |

---

## Appendix A — Raw-data inventory

`/tmp/opencode/rebench/` (snapshot used here):

- `e3-1-cells32-verdict.json`, `e3-2-scheduler-verdict.json`,
  `e3-3-simd-verdict.json`, `e2-4c-verdict.json`,
  `e3-5-chat-window-verdict.json`, `e3-5-chat-window-verdict-r2.json`,
  `e3-5-prev-aabb-verdict.json`.
- `runs-cpu/<set>/<timestamp>/block<k>-<side><n>.json` and `.json.log` (12 per
  completed set; the chat-window r2 set is complete at 12 runs).
- `e2-4c-gate.log`, `e2-4c-pilot-{inline,sender}.json`,
  `e2-4c-sendnull-{inline,sender}.json`, `e2-4c-sendnull-sender.err`.
- `e3-5-chat-window-gate.log`, `e3-5-chat-window-gate-r2.log`,
  `l3-warmA.json`, `l3-warmB.json`, `l3r-warmA.json`, `l3r-warmB.json`.
- `run_rebench.sh`, `run_chat_gate.sh`, `run_chat_gate2.sh`.
- `bins/` (seven binaries; distinct SHA-256s, no recorded build metadata).

Durable repo data (in `research-campaign` worktree): `research/cpu_results.csv`
(199 lines, last dated 2026-12-17), `research/results_v2.csv` (44 lines, last dated
2026-12-15), `research/INDEX.md`, `research/SESSION.md`. None of the December 22
verdicts is represented there.

## Appendix B — Recheck commands

```bash
# official scores and hold metrics
gh pr view 13 --repo arjaythedev/mmo-server-challenge --json comments \
  --jq '.comments[] | select(.body|startswith("## Official benchmark")) | .body'

# host state
lscpu; cat /proc/loadavg
for f in /sys/devices/system/cpu/cpu0/cpufreq/{scaling_governor,scaling_cur_freq,cpuinfo_max_freq}; do echo "$f: $(cat $f)"; done

# verdict fields
python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print({k:d.get(k) for k in ("verdict","primary_metric","improvement_pct","cv","guard","counts")})' \
  /tmp/opencode/rebench/e3-5-chat-window-verdict-r2.json

# per-run timing validity
python3 - <<'PY'
import glob, json
for p in sorted(glob.glob('/tmp/opencode/rebench/runs-cpu/*/*/*.json')):
    try: d = json.load(open(p))
    except Exception: continue
    print(p, d.get('timing_cv'), d.get('timing_valid'), d.get('host', {}).get('load1'))
PY
```
