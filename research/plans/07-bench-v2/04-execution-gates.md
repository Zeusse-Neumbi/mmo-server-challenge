# Bench v2 execution gates — issue tree, leaf contracts and rollout

All leaves are benchmark/tooling-first PRs following the v4 governance:

- one leaf issue = one small PR; **≤500 changed code LOC** (`scripts/check_pr_size.sh`)
  and every file **≤500 lines** (`scripts/check_file_limits.sh`);
- branch off `origin/main`, no direct `main` commits, PR `Closes #<leaf>`;
- CodeRabbit keeps major/critical merge-stopping, minors deferred per v4 §2.6
  (max 3 review rounds);
- pre-register commands/thresholds in evidence before running; record raw dirs
  (gitignored), CV/governor/host notes, verdict and rollback;
- no production default/perf behavior changes except where explicitly stated
  (B1/B3 are exact refactors; B2/B4-B11 are benchmark/tooling/docs);
- raw historical evidence is never rewritten; corrections are new notes/rows.

Experiment numbers in evidence: use the next free number at implementation time
(the `0034+` space is partially reserved by open PRs/branches); never edit old
raw runs. Use `research/runs-cpu/bench-v2/` or existing gitignored convention.

## Dependency graph

```
B1 Shared fanout core
 ├─> B2 bench_v2 pack + schema v3 + smoke/quick skeleton
 │    ├─> B3 shared production TX send helper ─> B4 inline full-send
 │    │                                            ├─> B5 topology/core-budget
 │    │                                            │     └─> B6 sender adapter (conditional)
 │    │                                            ├─> B9 comparator (with B2/B7)
 │    │                                            └─> B10 paced full-tick mode
 │    ├─> B7 multi-seed/multi-period scenarios
 │    │    └─> B8 realistic timed input/session workload
 │    └─> B9 comparator (with B2/B7)
 └─> (all) -> B11 UX profiles/wrapper/verdict/docs/final gate policy
```

Suggested waves:

- **P0**: B1, B2, B3, B4, B5 (unblocks honest CPU and full-send gates).
- **P1**: B7, B8, B9, B10, B6 (topology/sender, calibration, paced real-late).
- **P2**: B11 (UX wrapper/profiles/caps/verdict/docs/templates/final checklist).

B6 may land later or wait for an accepted production sender pipeline; B2/B4/B5
must not block on B6. B7/B8/B9/B10 can proceed in parallel after their base
leaves, but measurements use the host lock and never run alongside each other
without explicit sequencing.

---

## Epic — Bench v2 hosted-fidelity fast benchmark

**Goal:** make the local benchmark trustworthy enough to gate shared hot-path
CPU/invariants, measure real production full-send/TX paths, model official-like
multi-seed workload/late behavior with explicit calibration, and deliver a
constant-use UX that never requires an hour-long default run.

**Exit gate:** every leaf below merged with evidence and tests green; bench v2
calls production fanout/work-units and production send staging; pack and
full-send modes emit schema v3 with host/topology/gate-scope metadata;
multi-seed/multi-period + realistic workload + comparator + paced mode are
documented/verified; smoke ≤5 s, quick ≤60 s, default AB ≤5 min, no default
run over 15 min; `research/METHOD.md`, v4 plan addendum/templates record the
new gate tiers; all historical `bench_fanout`/M0 evidence remains readable.

**Rollback:** each leaf independently revertable; epic rollback keeps legacy
`bench_fanout`/`bench_tx` and v4 M0 files as historical evidence.
**Benchmark:** benchmark-tooling plan; each leaf has its own runtime/correctness
performance gates below.

---

## B1 — Shared production tick/fanout core (issue #80)

- **Objective:** extract production fanout core/work units (`≤64` viewer units,
  densest-first LPT order) with an emit/sink seam used by production and bench;
  eliminate parallel scheduler copies as the gate path.
- **Files expected:** `crates/server/src/game/fanout.rs`,
  `crates/server/src/game/mod.rs` (or new `game/fanout_core.rs` split),
  `crates/server/src/lib.rs`/feature-gated bench hooks, tests. Keep all files
  ≤500 lines. Est. 250–400 code LOC.
- **Preconditions:** Bench v2 plan issue created; v4 governance current.
- **Gate:**
  - unit tests for work_units (cell lengths 1/63/64/65/500 viewer split,
    dense-first order, gap-free coverage, deterministic);
  - deterministic fixture byte/neighbor/event parity before/after refactor for
    UDP-style pack path and TCP dummy path; oracle 0 violations;
  - `cargo test --release`, `tide-bot --mode check` 25/25 both terrains,
    fair-play audit, loopback `ab-hold`/conformance at highest valid local
    count shows no systematic regression (pre/post binary/behavior; CV noted);
  - no behavior/default change; no submission mirror change; files/PR size OK.
- **Evidence:** experiment README with parity tests, work-unit cases,
  conformance/loopback outputs, pre/post regression note, rollback.
- **Rollback:** revert PR; production `fanout.rs` restores original loop.
- **If fail:** don't keep refactor; report blocker/split if >500 LOC.

## B2 — Fast `bench_v2` pack mode + schema v3 + smoke/quick skeleton (issue #81)

- **Objective:** add `crates/server/examples/bench_v2/` pack mode calling B1
  production core with production pack helper (no copied scheduler/packer);
  deterministic scenarios/converge compatibility; schema v3 JSON first version;
  `smoke`/`quick` base commands and fast progress/raw output; legacy comparison
  mode/reader for old evidence.
- **Files expected:** new `crates/server/examples/bench_v2/{main,cli,workload,
  sink,metrics}.rs` (split modules to stay ≤500), `crates/server/Cargo.toml`
  example registration, `research/bench/bench_v2.sh` skeleton or binary CLI,
  tests/fixtures, docs/evidence. Est. 350–480 code LOC (split into B2a/B2b if
  >500).
- **Gate:**
  - packed payload bytes/segments/datagrams/neighbors/enters/leaves match
    legacy `bench_fanout` on same scenario/seed/players for steady/transit/
    mixed/converge (exact content fields; note legacy wire header accounting
    documented separately);
  - production work units (`≤64`) are used; no scheduler/packer copy remains in
    `bench_v2` path;
  - `smoke` ≤5 s; quick pack profile (20k, short documented screening window)
    ≤45–60 s and deterministic content across repeated runs; JSON schema v3
    fixture tests; no sockets required in pack mode;
  - `cargo test --release`, clippy/file limits, syntax checks, `bench_v2` unit
    tests; raw dirs/CSV parser/meta, evidence README with timings/CV/host.
- **Evidence:** README with legacy parity table, smoke/quick timings, schema
  fixture, command help, rollback.
- **Rollback:** remove new example/wrapper; legacy bench remains untouched.
- **If fail:** fix/add—never lower deterministic parity; if slow, optimize
  workload/report or revise quick profile target (streaming single-pass) and
  reprint budget.

## B3 — Shared production TX send staging helper (issue #82)

- **Objective:** extract one production send staging (`sendmmsg`/GSO/cmsg/
  staging/IPv4/IPv6/WouldBlock counts) used by production `Tx`/`flush_workers`
  and `bench_tx`; delete example duplicate `send.rs`; bench hooks for loopback
  sockets under `bench` feature.
- **Files expected:** `crates/server/src/udp/{tx.rs or tx/staging.rs,mod.rs,
  session.rs if loopback hooks}`, `crates/server/examples/bench_tx/*`,
  `crates/server/Cargo.toml` feature/example config, tests. Est. 250–420 code
  LOC.
- **Preconditions:** B1 merged (B2 optional but recommended).
- **Gate:**
  - `bench_tx` outputs/bytes/segment/syscall counts identical to pre-change on
    fixed inputs; loopback delivered bytes match shared production Packer test
    segment-for-segment; IPv4/IPv6 staging tests; non-Linux compile path;
  - production tests/oracle/conformance 25/25 both terrains; no new hot-path
    allocation/regression (`bench_tx` pre/post within CV/noise, and server tests);
  - duplicate `send.rs` removed; source search/test confirms one staging impl;
  - `cargo test`, clippy/file limits/syntax, `bench_tx` smoke runtime <30 s,
    evidence README.
- **Evidence:** before/after bench_tx rows (raw dirs/CSV/CV), byte-identical
  segment proof, staging source location, rollback.
- **Rollback:** revert PR restores tx.rs and example copy; loopback helper
  gated by `bench` feature has no production effect.
- **If fail:** do not merge duplicated/behavior-changed staging; fix tests.

## B4 — Full-send inline benchmark mode (issue #83)

- **Objective:** add `--mode inline-send`: B2 workload + B1 production fanout
  core + real production `send_tick`/session reliable handling + Tx inline
  queue + `flush_workers` barrier + real loopback UDP/GSO over 16 sockets/sinks;
  measure full-tick wall/phases/sends/drops in timed tick.
- **Files expected:** `crates/server/examples/bench_v2/{sink,sender_bench,main,
  metrics}.rs` (split if >500), `crates/server/src/udp/{session.rs,tx.rs}`/
  bench-feature loopback session/socket hooks, tests, evidence. Est. 300–480
  code LOC (split B4a hooks/B4b mode if >500).
- **Preconditions:** B1, B2, B3 merged.
- **Gate:**
  - real loopback kernel send path exercised (non-zero `send_calls`, sent
    bytes/segments; payload bytes identical to pack mode on same seed/scenario;
    zero unintended drops/errors for quick workload; attempted==sent header/
    payload accounting checked);
  - deterministic session/packing content across repeats; production
    `send_tick` lock/reliable/ack path exercised with at least a small fixture;
    `flush_workers` barrier included in `fanout_full_ms` (test timings/phase
    split show it);
  - `smoke` full-send ≤5 s; quick/full-send short profile ≤60 s max; standard
    700-tick single rep measured (target ≤60 s, hard cap report) and host
    lock/preflight exercised; JSON schema v3 full fields/fixture tests;
  - cargo tests/oracle/conformance both terrains, fair-play, file/PR limits,
    clippy, `--features bench` build; non-bench default build unaffected.
- **Evidence:** parity pack-vs-full bytes, send/syscall/drop/gate data,
  runtime/CV/host, smoke/quick raw JSON/CSV, rollback.
- **Rollback:** keep inline-send mode opt-in/remove; production server still
  uses original path; feature hooks no-op without feature.
- **If fail:** do not claim full-send; fix session/socket harness or report
  split.

## B5 — Topology/core-budget model, host fingerprint & efficiency metrics (issue #84)

- **Objective:** make topology explicit in CLI/JSON: host fingerprint, workers/
  senders/RX/total threads, core budgets (`all|matched|explicit`), oversubscribed
  flags, normalized work/parallel efficiency; guidance labels `topology_limited`
  for 4-core local results.
- **Files expected:** `crates/server/examples/bench_v2/{cli,metrics}.rs`,
  `research/bench/bench_v2.sh` if wrapper reports, docs/METHOD snippets,
  tests/fixtures. Est. 180–320 code LOC.
- **Preconditions:** B2 (B4 or B5 can coordinate fields; prefer B4 merged for
  sender counts but can land before).
- **Gate:**
  - unit tests parse core-budget formulas (`cores`, `workers`, `senders`,
    matched formula workers=cores-senders (senders<cores), oversubscribed predicate,
    efficiency formula fixtures); JSON fixture checks fingerprint/fields;
  - CLI validates impossible budgets/flags; output shows topology and gate
    scope on local 4-core (`topology_limited=true` for sender/topology modes);
  - smoke/quick runtime unchanged within cap; no engine behavior change;
    cargo tests, file/PR limits, shell/python syntax if touched, evidence README.
- **Evidence:** fixtures output, budget examples (4-core/8-vCPU mocked/recorded),
  host fingerprint sample, rollback.
- **Rollback:** revert CLI/metrics additions; benchmark default modes unchanged.

## B6 — Sender-mode adapter & matched-budget A/B (issue #85, conditional)

- **Objective:** support `--mode sender-send` in `bench_v2` using the production
  sender backend (queue + sender threads + batching/recycling) through the same
  real loopback sockets/workload/session path as B4; compare inline vs sender at
  matched compute budget and explicit oversubscribed diagnostic; produce evidence
  for promotion decisions with topology/caveat labels.
- **Files expected:** `crates/server/examples/bench_v2/sender_bench.rs` + CLI/
  metrics wiring; small `feature = "bench"` production hooks as needed; tests;
  evidence README/CSV. Est. 250–400 code LOC. If the production sender pipeline
  is not yet merged/accepted, keep this leaf blocked or develop against its
  explicitly referenced branch and do not merge fake sender copies; split if
  >500 LOC.
- **Preconditions:** B4, B5 merged; accepted production sender pipeline (e.g.
  E2.4a/merged equivalent) available on main or explicitly targeted integration
  branch; no default promotion in this leaf.
- **Gate:**
  - same payload/wire bytes as inline on same seed/scenario; zero unexpected
    drops/errors for quick workload; queue high-water bounded/backpressure stats
    exposed; ordering/reliable/ack path tests pass;
  - matched budget (`workers+senders=cores`) and oversubscribed diagnostics both
    reported; local 4-core report marked `topology_limited` (not a hard
    promotion); quick inline/sender smoke/full-send runtime caps respected;
  - tests/oracle/conformance 25/25 both terrains, file/PR limits, evidence with
    inline vs sender metrics, CV/host, drops/queue/RSS, rollback note;
  - production default remains unchanged.
- **Evidence:** inline-vs-sender matched/oversubscribed table, `bench_tx`/loopback
  target-load note if applicable, gate scope labels, raw dirs/CSV, rollback.
- **Rollback:** remove sender mode adapter/feature hooks; inline full-send stays.
- **If fail:** keep inline benchmark; report sender not promoted; no default flip.

## B7 — Multi-seed, multi-period official-like scenarios (issue #86)

- **Objective:** add deterministic seed sets (official v3 seed `684978865`,
  documented regression seeds, random mode with recorded list), `hold`/multi
  hotspot period scenario support, per-period/per-seed reporting envelopes;
  default quick screening seed clearly labelled and PR/milestone seed-set rules.
- **Files expected:** `crates/server/examples/bench_v2/{workload,cli,metrics}.rs`
  + shared scenario helpers if split, tests, docs. Est. 250–400 code LOC.
- **Preconditions:** B2 merged.
- **Gate:**
  - unit tests for seed determinism/order independence, period boundaries
    (1200-tick hotspot jumps, multi-period windows), scenario validation, JSON
    seed/period fields;
  - fixed-seed content bytes/neighbors deterministic across repeated runs;
    multi-period smoke at small players quick and documented runtime cap at
    20k (if full deep run exceeds profile cap, it must be opt-in long);
  - pack-mode deterministic parity for converge/steady/transit/mixed unchanged
    where applicable; legacy scenarios not broken; cargo tests/file/PR/syntax,
    clippy, evidence README with spec commands/results/CV, rollback.
- **Evidence:** seed manifests, per-period smoke stats, runtime budget table,
  tests, rollback.
- **Rollback:** remove new scenarios/seed modes; default quick seed unchanged.

## B8 — Realistic timed command/session/ack workload (issue #87)

- **Objective:** make timed workload include realistic bot actions/movement and
  production input/session/reliable/ack activity inside the tick instead of
  untimed synthetic mutation only. Split into B8a/B8b if >500 LOC (e.g., world
  actions/flow vs production ingress/session/ack/reliable driver).
- **Files expected:** `crates/server/examples/bench_v2/{workload,sink}.rs`,
  production bench-feature ingress/session hooks as needed, tests/fixtures,
  docs. Est. 300–480 code LOC total; split if larger.
- **Preconditions:** B2 merged (B4 recommended for full session/send path; B7
  settings can be reused).
- **Gate:**
  - deterministic role movement/action semantics match documented rates;
    production command/input/drain handler or production-equivalent hook is
    called inside timed section; synthetic reliable frames/acks exercise
    `send_tick` resend/ack bookkeeping, no false slow-kick at default rates;
    events/bytes/neighbors change deterministically and are accounted in schema;
  - unit/integration tests for action events/drain/ack/resend ordering; fair
    play/no bot special-casing; oracle 0/conformance check 25/25 both terrains
    where engine hooks touch server; cargo/file/PR/syntax/clippy green;
  - quick/smoke runtime caps hold; workload version/meta in JSON; evidence
    README comparing bytes/event rates to pre-B8 and documenting sources/rollback.
- **Evidence:** workload spec/rates, deterministic output fixtures, session/
  reliable/ack tests, runtime/CV/host, oracle/check logs, rollback.
- **Rollback:** revert workload/hooks; keep prior synthetic workload available
  via version/flag while re-gating.

## B9 — Server-log vs bench calibration comparator (issue #88)

- **Objective:** add a shared analyzer `research/bench/compare_bench_log.py` (or
  documented equivalent) parsing official 5 s server log lines and bench schema
  v3 JSON with identical metric definitions; emit normalized comparison table/
  JSON (steady/peak fanout, payload/wire bytes, ratios, late ticks, phases,
  offsets, warnings); baseline calibration report vs official 19k log.
- **Files expected:** `research/bench/compare_bench_log.py` (+ tests/fixtures
  default `research/bench/testdata` or script self-tests; optional README),
  experiment evidence README, `research/INDEX.md`/`SESSION.md` updates. Est.
  180–350 code LOC; docs excluded. Keep file <=500 lines.
- **Preconditions:** B2 + B7 (full-send B4/B8 fields can be added incrementally;
  pack-only vs official comparisons must emit unsupported warning).
- **Gate:**
  - parser fixture tests: valid 5 s lines, malformed/missing fields, online=0,
    large ints/UTF, window parse; bench JSON schema fixture, pack-vs-full
    warning, seed/missing-field handling;
  - deterministic normalized output/exit codes; tolerance-check mode (if
    implemented) tested with pass/warn/fail fixtures; no external deps beyond
    stdlib/Python 3 existing conventions;
  - baseline calibration report against official v3 19k reference values
    (documented values/artifact path) with explicit local-vs-official offsets
    and tolerances; never claims local absolutes equal official score;
  - `python3 -m py_compile`/tests, file/PR limits; evidence README with fixture
    logs/commands, baseline report, rollback.
- **Evidence:** fixture outputs, calibration table/README, tests, rollback.
- **Rollback:** remove parser/tool; schema JSON remains valid.

## B10 — Paced real-wall tick mode & late validation (issue #89)

- **Objective:** run full-send workload under production-like absolute deadline
  pacing (`next += 50 ms`, `sleep_until_abs`, late/rebase) for bounded ticks;
  report real wall windows/late/rebase alongside offline modeled values and
  difference/offset; validate production pacing parity/vectors.
- **Files expected:** shared tick-pacer helper in production (`game/mod.rs` or
  new `game/pacing.rs`/bench hook) + `bench_v2` paced CLI/metrics/profile
  plumbing + tests, evidence README. Est. 250–420 code LOC; split if >500.
- **Preconditions:** B4 (full-send) + B7 (scenario/seed plumbing) merged; B5
  optional field integration.
- **Gate:**
  - pacing unit vectors `[55,46]→2 late`, `[40,20,15,60]→1`, `[10,60]→1`,
    `[99×40,60]` window order, `[100×40,99×40,60,40]→[0,1,1]` unchanged and
    production behavior parity; real paced smoke records real late/rebase and
    wall 5 s windows, compares to offline model;
  - paced quick default ≤90 s cap, ticks/time explicit; no default sleep/run
    over 15 min; valid/invalid flags for missed deadlines/noisy host; schema
    fields/fixture tests; cargo/oracle/conformance/check 25/25 if engine pacer
    touched; file/PR limits/clippy; evidence README with model-vs-real table,
    runtime, rollback.
- **Evidence:** model-vs-real late/window comparison, pacing unit test output,
  runtime/raw JSON/CSV, conformance logs if engine touched, rollback.
- **Rollback:** revert pacer helper/mode; production tick loop restores origin
  code; offline model remains available.

## B11 — Fast UX profiles, wrapper, runtime caps, verdict & gate-policy docs (issue #90)

- **Objective:** finalize developer workflow and governance: `bench_v2.sh`
  commands/profiles (`smoke`, `quick`, `ab`, `standard`, `full`, `paced`),
  auto/progress/ETA, build reuse/lock/preflight, runtime caps/`--allow-long`,
  schema v3 human/JSON output, `cpu_ab` schema-v3 metric mapping/ABBA wrapper,
  docs (`research/METHOD.md`, v4 plan addendum, issue/PR templates) recording
  hard vs topology/official gates and historical legacy status.
- **Files expected:** `research/bench/bench_v2.sh`,
  `research/bench/cpu_verdict.py`/`cpu_ab.sh` schema v3 mapping if needed,
  README/docs updates, fixtures/tests; evidence README. Est. 250–420 code LOC;
  docs excluded from PR code LOC.
- **Preconditions:** B2/B4/B5/B9 merged; all prior leaves' CLI/JSON stable
  enough (B6/B7/B8/B10 can be merged before or their fields included without
  changing B11 thresholds).
- **Gate:**
  - measured on local 4-core laptop: smoke ≤5 s, quick ≤60 s (with clear
    screening label), default AB ≤5 min (measure fixture/run), paced quick
    ≤90 s, no default run over 15 min or requiring `--allow-long`; runtime-cap
    enforcement tests fail/refuse long stale configs;
  - wrapper help, invalid flags, stale-binary warning/refusal, host lock
    refusal, progress to stderr, JSON last line schema valid, concise table,
    raw artifact path printing; fixtures for ABBA pass/no-win/inconclusive/CV/
    byte-drift using schema v3 and existing `cpu_ab` fixture tests updated;
  - docs/links valid: METHOD explains when local pack hard gate applies vs
    full-send/topology/official; v4 plan addendum marks legacy bench/M0 as
    historical and old E2/E3.2 pack conclusions as superseded/re-gate needed;
    templates updated if needed; shellcheck/`bash -n`/python compile/cargo
    tests/file/PR limits; evidence README with measured timings, commands,
    fixture logs, rollback.
- **Evidence:** measured profile runtime table, fixture/verdict outputs, doc
  diffs/links, raw dirs/CSV, rollback.
- **Rollback:** revert wrapper/docs/verdict updates; schema v3 binary remains
  usable via direct `--json`; historical files unaffected.

---

## Cross-leaf completion checklist (all leaves)

- [ ] Pre-registered hypothesis/commands/thresholds in experiment README (or
      explicit N/A rationale for docs-only/refactor leaf)
- [ ] Required tests/parity/fixture results recorded; raw dirs path-recorded +
      `research/cpu_results.csv` rows if actual CPU bench rows + CV/governor/
      host note (or explicit N/A justification)
- [ ] Declared gate met OR explicitly rejected with evidence and verdict
- [ ] `cargo test --release`, clippy/no-new-warnings note,
      `bash scripts/check_file_limits.sh`, touched syntax checks green
- [ ] Server-affecting leaves: oracle 0 + `tide-bot --mode check` 25/25 both
      terrains + fair-play audit; bench-only leaves explain N/A
- [ ] Evidence docs updated (experiment README, `research/INDEX.md`,
      `research/SESSION.md`, CSV/results files as applicable)
- [ ] PR diff ≤500 changed code LOC (CI gate green) OR issue split before PR
- [ ] PR `Closes #<leaf>`; CodeRabbit policy satisfied; Fork CI green
- [ ] Rollback stated; verdict (`kept`/`rejected`/`rolled back`) recorded and
      issue closed

## Epic-level final bench-v2 promotion gate

Before Bench v2 replaces legacy gates in v4 execution:

1. B1–B5 and B11 merged (B6/B7/B8/B9/B10 either merged or explicitly scheduled
   with blocking reason if date constrained; do not claim skipped features).
2. `bench_v2` smoke/quick/ab runtime caps verified; schema v3/fixture tests and
   `cpu_ab` integration green; docs/METHOD/plan addendum merged.
3. Full-send inline mode is exercised as the E2/TX gate path; topology labels
   prevent 4-core sender decisions from masquerading as 8-vCPU hard gates.
4. Historical M0/legacy evidence remains readable; no old raw artifacts edited;
   no production server behavior/default/perf regressions in refactor leaves.

**Epic rollback:** keep legacy `bench_fanout`/`bench_tx` and v4 M0 files; revert
individual leaf PRs as needed; no production changes are required to keep
running the server except B1/B3 exact-refactor reverts.
