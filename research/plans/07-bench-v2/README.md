# Bench v2 — hosted-fidelity, fast, gated benchmark plan

Date: 2026-12-17. Status: proposed (plan only; no benchmark code in this PR).
Owner: Openwater v4 workflow. Supersedes the **benchmark-gating assumptions**
of `research/plans/06-v4-scale/` while keeping v4 optimization leaves open.

## 0. Why this plan exists

The v4 local CPU benchmark (`bench_fanout` + `bench_tx`) was fast and caught
obvious regressions, but the 2026-12-16 audit found it is **not a miniature of
the hosted server**:

- Hosted game server: AWS `c6in.2xlarge` (8 vCPU Ice Lake class), Ubuntu 24.04
  with `ops/tune-linux.sh` + entry `setup.sh` tuning, native release build,
  `run.sh` uses **default `--workers = cores = 8`** and 16 UDP ports, production
  tick loop (`drain`, `sweep_pending`, `simulate`, `encode_and_grid`, real
  `World::fanout` + `send_tick` + inline Tx + `flush_workers`, real
  `sleep_until_abs` deadline loop and 2 epoll RX threads). The external
  `c6in.8xlarge` box runs real `tide-bot` traffic. Scoring is a ramp plus
  5-minute holds on bot-side latency, visibility and dropped/missed work.
- Local host: i7-1165G7 laptop, 4 cores, usually `powersave` governor, 4
  workers pinned to cores 0-3. `bench_fanout --mode pack` calls `World::simulate`,
  `encode_and_grid`, `build_view` and `Packer`, **but**:
  - it reimplements the fanout scheduler in `bench_fanout/main.rs` instead of
    calling production `World::fanout`; it uses whole `work_cells` while
    production splits into `work_units` of ≤64 viewers;
  - pack mode has **no session lock, no `send_tick`, no Tx queue, no
    `flush_workers` barrier and no kernel `sendmmsg`/GSO`**;
  - it runs ticks back-to-back and models late ticks/windows offline, with no
    real pacing, RX threads, OS/network jitter, or host-level contention;
  - it uses one synthetic seed (42), a 40/40/20-like role mix with simplified
    behaviour, no real input/ack/resend/session workload;
  - its absolute byte/player rates over-concentrate (~186k B/p/s peak-window
    local vs ~106k in the official 19k log, partly from synthetic Swarmers),
    and modeled late ticks are far lower than official (8 total / 5 per-window
    max locally vs 63 late/5 s and 213 total officially);
  - `bench_tx` duplicates the production send staging in
    `examples/bench_tx/send.rs` after #65; loopback is not ENA and there is no
    integrated full-tick timing;
  - `research/bench/run.sh` runs real server + bot but pins server to 2 cores
    and bot to 2 cores on the same 4-core laptop; it is a correctness/fair-play
    harness, not an official-scale timing benchmark.

Consequences already observed:

1. **Pack-mode gates are blind to TX changes.** E2.3's apparent p50 improvement
   came from buffer-pooling/RSS effects, not sender offload; E2.4 sender
   branches were judged slower on a 4-core pack loop that does not include the
   send/barrier work they target. These are **inconclusive** for the hosted
   8-vCPU full path, not proof of failure.
2. **Scheduler leaves can be no-ops in the bench.** Production changes in
   `game/fanout.rs` are not executed by `bench_fanout`'s copied loop; E3.2's
   local A/B was therefore measuring noise.
3. **Local late/bytes absolutes are not official forecasts.** The offline model
   excludes the ~8–10 ms send/barrier/RX/OS cost visible in official logs
   (local steady fanout p50 28.6 ms / peak 38.8 ms vs official steady 35–37 ms /
   peak mean 47.3 ms worst 53.8 ms), and the convergence model over-bunches
   traffic in absolute bytes.
4. **Local 4-core topology is not official 8-vCPU topology.** Thread-count,
   sender-thread, affinity and lock-contention decisions can change sign when
   moved from 4 cores to 8 vCPUs.

The local benchmark remains valuable as a **deterministic CPU microscope** for
shared hot-path functions and correctness, but v4 needs a new benchmark that is
production-faithful where it claims to gate, fast enough to use constantly, and
explicit about what each result can and cannot prove.

## 1. Goals and non-goals

### Goals

1. **Single source of truth for the server hot path**: the benchmark calls the
   same production tick/fanout/TX code as the server; no copied LPT/work-unit,
   packer, or send implementation.
2. **Integrated full-send mode**: measure real production inline fanout +
   `send_tick` + Tx + `flush_workers` + kernel `sendmmsg`/GSO to a loopback
   discard sink, so TX pipeline/sender candidates are measured on the work they
   actually remove.
3. **Production-exact pack mode**: cheap deterministic mode for shared-CPU
   changes (AOI/scan, grid/cells, Packer/serialization) using exact production
   work units and bytes.
4. **Fast UX**: one command with `smoke` <5 s, `quick` ≤60 s, default A/B
   ≤5 min, and explicit caps instead of hour-long benchmarks. Full/deep modes
   are opt-in and bounded.
5. **Representative workloads**: official seed set + random seeds, multiple
   hotspot periods, realistic action/input/session/ack/reliable mix, and
   production-aligned byte/phase/late accounting.
6. **Reliability**: host fingerprint, governor/temperature/load recording,
   topology/core-budget awareness, paired ABBA statistics with bootstrap
   confidence, and automatic INCONCLUSIVE handling on noisy hosts.
7. **Calibrated interpretation**: a comparator maps local bench windows against
   official server logs; local numbers remain relative deltas unless explicitly
   calibrated and labelled so.
8. **Explicit gate tiers**: hard local gate only for what the bench genuinely
   measures; topology/TX gates need full-send + matched budgets or official
   milestone confirmation; docs/issue templates update the v4 policy.

### Non-goals

- No gameplay/fair-play changes, no bot special-casing, no kernel bypass, no
  sysctl changes beyond local benchmarking preparation, no submission sync.
- Bench v2 is not a replacement for official benchmark runs or real-bot chase
  validation; it reduces wasted official trials and makes local decisions
  honest.
- Do not rewrite historical M0 evidence or pretend old pack-mode M0 equals the
  hosted full tick. Keep a legacy baseline reader for comparison only.

## 2. Comparison model: what v2 measures

| Bench v2 mode | Includes | Excludes | Allowed hard gates |
|---|---|---|---|
| `pack` | exact production `fanout_core` scheduler/work_units, `build_view`, production pack/serialization to buffers, byte/neighbor accounting, phase timers | kernel TX, session reliable lock/queue unless explicitly exercised, network/RX | shared CPU hot-path changes; deterministic invariants; large regressions |
| `inline-send` | pack + production `send_tick`/Session reliable handling + Tx queues + `flush_workers` barrier + real loopback UDP/GSO via production send staging | ENA hardware NIC specifics; external load-gen; full 300 s hold | TX pipeline/inline baseline and regression checks; relative full-path deltas |
| `sender-send` (adapter, when sender pipeline exists) | production pack + bounded queue + sender threads + `sendmmsg` batches to loopback sink, tested under matched and oversubscribed core budgets | ENA specifics; external load-gen; full hold | comparative TX pipeline evidence; promotion only with matched/target-like topology or official trial |
| `paced-full` | real production deadline loop (`sleep_until_abs`), wall-clock windows/late/rebase with full-send work | 5-minute real bot population unless opt-in | scheduling/jitter smoke + model-vs-real calibration; not a score forecast |
| `run.sh` loopback | real server + real `tide-bot` at small counts | scale (shared 4-core laptop) | conformance, fair-play, visibility/chase, regression invariants |

## 3. Profiles and UX budget (constant-use design)

Measured on the local 4-core laptop after native release build; hard caps are
enforced by the wrapper in B11. `quick` and `ab` must stay far below an hour.

| Command / profile | Work | Target wall | Hard cap | Purpose |
|---|---|---:|---:|---|
| `bench_v2 smoke` | 2k players × ~100 ticks, pack + full-send smoke | ≤3 s | 10 s | sanity after edits; CI-like local check |
| `bench_v2 quick` | 20k, peak-state or converge quick window, one seed, exact production path | 15–35 s | **60 s** | constant-use feedback; shared-CPU/regression signal |
| `bench_v2 ab` (default) | 3 ABBA blocks (6 paired runs), pre-registered primary/threshold; uses `quick` workload unless specified | 2–4 min | **5 min** | per-PR verdict with existing `cpu_ab` semantics |
| `bench_v2 standard` | 20k converge 700 ticks + full-send, official seed set selected subset, multi-window | 2–5 min | 15 min (opt-in) | milestone/evidence runs |
| `bench_v2 full` / `deep` | multi-seed, multi-period, paced, loopback cross-check | explicit opt-in | must refuse >15 min unless `--allow-long` | calibration/deep evidence only |

- Default `quick` must include the full production path (or clearly label
  `pack` vs `inline-send` in output); choose at B11 after measuring real costs.
  A fast peak-start synthetic scenario (`quick-converge`/`peak`) may be used for
  quick screening only when tagged `screening` and never mixed with official
  calibration/M0 metrics.
- `bench_v2.sh` prints incremental progress (tick phase/window, estimated
  remaining time), concise summary table, output JSON path, and a verdict/exit
  code. `--json` emits one machine-readable object on stdout's last line.
- Raw runs go to gitignored `research/runs-cpu/bench-v2/...`; durable JSON and
  CSV rows follow existing `research/cpu_results.csv` conventions.
- Build reuse: `SKIP_BUILD=1` or wrapper skips rebuild if binary/features are
  fresh; `cargo build --release` only once per code change; no hidden global
  contention between benchmark and other local processes (lock + preflight).

## 4. Architecture summary (details in `01-architecture.md`)

- **B0 extraction**: `World::fanout` refactors into a reusable `fanout_core`
  with the existing LPT/dense-cell `work_units` (≤64 viewers) and a sink/emit
  abstraction; production uses the exact same core with its UDP/TCP delivery
  sink. Bench pack and full-send call the same core, no parallel scheduler copy.
- **Bench binary**: `crates/server/examples/bench_v2/` (or documented equivalent
  example layout) with CLI, scenarios/workload, sinks, metrics, host profile,
  and schema v3 JSON. Existing `bench_fanout` remains only as historical M0
  reader/comparison until explicitly retired; it is never used for new gates.
- **Production TX sharing**: extract a single production send staging helper
  used by production `Tx` and the bench (`bench_tx` loses its duplicate
  `send.rs` after M0 freeze); full-send inline mode creates real UDP sessions
  and 16 loopback sinks via a `bench`-feature test/bench hook, calls production
  `send_tick`, Tx push, `flush_workers`, and `sendmmsg`/GSO, and counts real
  attempted/sent/dropped bytes/segments/syscalls.
- **Sender adapter**: benchmark supports a `sender-send` backend via a small
  backend interface; when the production sender pipeline is available, inline
  vs sender are compared on the same workload, sockets and **matched core
  budget** (`active_threads == cores`: e.g. inline 8 workers vs sender 6 workers
  + 2 senders, plus an explicit oversubscription diagnostic).
- **Paced mode**: production deadline/sleep timing is extracted/reused so a
  benchmark run can measure real wall-clock windows, late ticks and rebase
  instead of relying only on offline modeling.

## 5. Workload and calibration summary (details in `02-workload-and-calibration.md`)

- **Multi-seed / multi-period**: deterministic seed sets including official v3
  seed `684978865`, fixed regression seeds, and random official-like draws;
  `converge` single jump plus `hold` multi-period scenarios; per-seed median and
  worst-case reported; default quick uses an explicitly named screening seed but
  PR evidence uses the seed set.
- **Real bot behavior approximation**: converge roles 40/40/20 with Swarmers
  flow/BFS to hotspot center → personal target in 1.5r, Wanderers flow/waypoints
  (not straight-line only), Users generating periodic movement/use/cast/fish/
  chat-like events at documented rates; optional churn/tester fraction; profile
  defaults are documented and deterministic.
- **Timed input/session workload**: synthetic peers deliver per-tick commands/
  acks/resend work through the production session/command path or a documented
  production-equivalent hook, inside the timed tick; reliable frames are acked
  so `send_tick`/resend/slow-kick behavior is exercised like production.
- **Metric alignment**: report production-style `fanout_full` (pack + send +
  flush), `fanout_pack`, `sim`, `grid`, per-phase split, payload bytes (`buf.len`
  as `send_tick` returns, comparable to server `out MB/s`) and wire bytes
  including IP/UDP headers separately; 5 s elapsed windows and late ticks follow
  production ordering (#55) in both offline and paced modes.
- **Calibration comparator**: a documented tool parses official server 5 s log
  lines and bench v3 JSON with identical definitions and emits a comparison
  table (steady/peak fanout, bytes/player/s, ratios, late ticks, worst tick).
  It reports tolerance/deviation warnings; local absolute values never override
  official score evidence. Baseline report compares the new bench's local
  workload against the v3 19k official log; tune synthetic workload parameters
  only with documented pre-registered goals, never by editing old raw artifacts.

## 6. Gate policy (details in `04-execution-gates.md`)

### Hard gates that are legitimate locally

- **Shared hot-path CPU** (production functions executed by bench pack mode):
  AOI/`build_view`, cells/grid/types, SIMD/scalar kernels, Packer/serialization,
  `simulate` paths exercised by the workload, memory layout changes.
  Requirements: paired ABBA ≥3 blocks, pre-registered primary metric/threshold,
  CV/CI gate, consistent pair signs, deterministic bytes/neighbors/records
  unchanged, no allocation/RSS pathology, oracle 0 and conformance checks.
  Clear regressions (>5% worse or >2% p50 guard) may be rejected locally.
- **Correctness/invariants**: byte/datagram/neighbor identity, payload/wire
  equality, session ordering/resend, bounded queues/RSS, oracle 0, `tide-bot
  --mode check` 25/25 both terrains, map validation/chase evidence.
- **Local smoke/runtime caps**: profile wall caps, smoke functionality,
  schema/determinism, no hidden dependency on network.

### Gates that are NOT sufficient locally (require extra evidence)

- **TX pipeline, sender threads, batching/GSO, queue/backpressure, symmetry of
  worker/sender topology, affinity, locks/contention, `flush_workers` barrier**:
  measured only by full-send inline/sender with real sockets + matched/target
  topology. On the 4-core laptop, sender-vs-inline is `topology_limited`; hard
  promotion requires a target-like 8-vCPU run or official milestone validation.
- **Absolute score/local M0 thresholds as official predictions**: use relative
  paired deltas; compare absolute numbers only through the calibration report and
  never claim local µs/late counts equal official outcomes.
- **Late-tick absolute counts from offline mode**: use paced full-tick mode for
  real late/rebase checks; offline modeled late is a relative CPU-duration proxy.
- **Microarchitecture-specific micro-opts (AVX2/AVX-512/prefetch)**: local
  Ice Lake/Tiger Lake and governor differences; require cross-check on target
  CPU/perf counters or a clear margin; small local gains are provisional.
- **Gameplay/workload/fair-play sensitive changes**: need real-bot loopback/chase
  and conformance; flow-map proxy is screening only.
- **Network/NIC/ENA tuning**: needs official-like network environment; loopback
  validates syscalls/GSO correctness, not ENA offload behavior.

### Two-tier verdict

Every relevant PR after Bench v2 should record:
1. `bench_v2 pack` (or `quick`) hard gate for shared CPU/invariants;
2. the appropriate full-send/topology/target or official evidence when the
   change touches TX, threading, scheduler topology, maps, or network;
3. explicit `gate_scope` and `confidence` in evidence/PR. A failing local
   pack-mode check for a TX change is a signal to use full-send, not to claim
   the idea is rejected on official hardware.

## 7. Phase and leaf map (issue links)

All leaves are small, benchmark-first PRs: ≤500 changed code LOC (split if
larger), files ≤500 lines, no direct `main` commits, CodeRabbit major-blocking /
minor-deferrable policy, evidence + rollback recorded, raw runs gitignored.

| Phase | Leaf | Issue | Objective |
|---|---|---|---|
| P0 foundation | B1 Shared production tick/fanout core | #80 | one production fanout path with exact work units + emit sink; bench uses it |
| P0 foundation | B2 Fast `bench_v2` pack mode + schema v3 | #81 | production-exact pack bench, smoke/quick skeleton, deterministic parity to legacy |
| P0 foundation | B3 Shared production TX send staging helper | #82 | remove `bench_tx` duplicate `send.rs`; one staging implementation used by production/bench |
| P0 foundation | B4 Full-send inline benchmark mode | #83 | real 16-socket loopback UDP/GSO + production Tx/flush barrier inside timed tick |
| P1 topology | B5 Topology/core-budget model, host fingerprint & efficiency metrics | #84 | matched active-thread budgets, 4-vs-8-core flags, normalized work/efficiency |
| P1 topology | B6 Sender-mode adapter & matched-budget A/B | #85 | sender backend on same sockets/workload; local topology-limited vs target gate |
| P1 calibration | B7 Multi-seed, multi-period official-like scenarios | #86 | official seed set, hold/converge periods, deterministic per-seed envelopes |
| P1 calibration | B8 Realistic timed command/session/ack workload | #87 | production-like actions, inputs, reliable/acks in timed tick; realistic event mix |
| P1 calibration | B9 Server-log vs bench calibration comparator | #88 | common 5 s window analyzer + calibrated tolerance report; payload/wire split |
| P1 timing | B10 Paced real-wall tick mode & late validation | #89 | real sleep/deadline/rebase windows vs offline model |
| P2 UX/policy | B11 Fast UX wrapper, profiles, runtime caps, verdict & docs/gates | #90 | smoke/quick/ab/standard/full UX, runtime caps, schema verdict, METHOD/plan updates |

Dependency order: B1 → B2 → {B3 → B4 → B5 → B6}; B2 → B7 → B8; B2/B8 + B4
→ B9/B10; all + B11 final. P0 should land first; B1/B2/B3/B4/B5 are not
blocked by optimization PRs. B6 is conditional on an accepted production sender
pipeline or can be developed against the sender branch with an explicit
integration note; never merge benchmark harness changes that require unmerged
production default changes unless clearly opt-in.

## 8. Success criteria (epic exit gate)

- `bench_v2` uses production `World::fanout`/work_units and production send
  staging; no parallel scheduler/packer/staging copy remains in benchmark code
  (except documented legacy historical bench cleanup).
- Full-send inline mode exercises real loopback UDP/GSO/Tx/flush barrier and
  yields deterministic payload/wire bytes counts at 20k; flat no-send mode
  cross-checks payload/neighbor equivalence.
- Pack and full-send modes emit schema v3 with host/core-budget, phases,
  windows, late/rebase, send/syscall/backpressure fields and clear labels.
- Workload includes multi-seed/multi-period scenarios and realistic timed
  input/session actions; comparator reports local vs official log differences
  with explicit tolerances and refuses absolute-score claims.
- Measured on the local 4-core host: `smoke` ≤5 s, `quick` ≤60 s, default `ab`
  ≤5 min; no default command exceeds 15 min; raw/JSON/CSV evidence and docs
  updated.
- Gate-policy documentation (METHOD, v4 plan addendum, templates) makes clear
  which changes can be hard-gated locally, which need full-send/topology or
  official confirmation, and records this plan as the benchmark-v2 source of
  truth.
- Rollback: each leaf reverts independently; legacy `bench_fanout`/`bench_tx`
  evidence stays readable and historical M0 identical baseline remains
  reproducible on `37d1723`/M0 engine commit.

## 9. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Refactoring production fanout/TX breaks server behavior/performance | B1/B3 exact parity tests, oracle/conformance 25/25 both terrains, loopback ab-hold regression check, `--no-default` fallback if needed; revert leaf |
| Full-send + real sockets is slow/noisy on laptop | short quick profiles/caps, `smoke`/`quick` split, opt-in standard; timebox by ticks; detect oversubscription/noisy host gracefully |
| Local 4 cores still mislead thread/TX decisions | explicit topology/core-budget flags and `gate_scope=topology_limited`; hard TX/sender promotion only on 8-vCPU target-like or official milestone |
| Synthetic workload still over-bunches/drifts from official | real bot action/flow/input workload + multi-seed + server-log comparator; document tolerances; never use absolute local bytes as official score |
| Code LOC explosion in examples/server | B1-B11 budgets ≤500 code LOC each; split files/issues; feature-gated bench hooks; no giant scenario monolith |
| CodeRabbit/CI/review latency delays benchmark rollout | each leaf small and independently reviewable; docs plan first; no gate policy change until implementation PRs green |
| Existing v4 optimization branches depend on old pack gate | keep legacy `bench_fanout` as historical only; Bench v2 plan addendum states new policy; re-run E2/TX and E3.2 scheduler evidence after B4/B5/B6 |

## 10. What this plan changes for v4 right now

- **Do not treat pack-mode/E2.4 sender results from the old bench as final
  official-hardware verdicts.** Re-gate TX/sender ideas with full-send + matched
  core budget or official milestone after Bench v2 foundation lands.
- **Do not cite local M0 absolute numbers as official forecasts**; use relative
  CPU deltas and calibrated ratios, marking elapsed/late model limitations.
- **Stop adding optimization leaves that rely on duplicated bench paths** until
  B1/B2/B3 land.
- Existing evidence and M0 files remain historical; new benchmark evidence uses
  schema v3/`bench_v2` names and includes `gate_scope`/`calibration` metadata.
