# Bench v2 workload fidelity, multi-seed and server-log calibration

## 1. Why the old synthetic workload is not enough

The v4 E1.1 `converge` scenario fixed the most visible gap (parallel jump
translation → flow-to-centre + spread; 40/40/20 mix), and its closed 5 s-window
ratios matched the official spike shape roughly well:

| Anchor | Local frozen M0 (`bench_fanout`, exp 0031) | Official v3 hold 19k log (exp 0025) |
|---|---:|---:|
| steady fanout | p50 28.6 ms | 35–37 ms avg |
| peak fanout | 5 s closed-window mean **38.84 ms** | **47.3 ms** avg, **53.8 ms** worst |
| peak/steady fanout ratio | **1.334×** | ~1.31–1.35× |
| peak/steady bytes ratio | **1.656×** | ~1.8× (1.1→2.01 GB/s) |
| peak payload bytes/player/s | **186,037** | ~105,800 (2.01 GB/s / 19k) |
| late ticks | modeled **8** total / **5** max per 5 s window | **63 / 5 s** worst, **213** across 5 spike windows |
| workload | seed 42, one 3,000 u jump, 40/40/20 synthetic roles, 700 ticks | random `HOTSPOT_SEED` (v3 = `684978865`), real `tide-bot` on c6in.8xlarge, 300 s hold, ramp + real actions/sessions |

What remains unfaithful:

1. **Too synchronized / over-concentrated.** All local Swarmers are seeded in a
   1.5r disc at the old spot and travel to the next spot with similar distance;
   the synthetic peak-window bytes/player is ~1.75× official. The peak shape
   ratio is close, but absolute traffic/neighbour density is not an official
   forecast.
2. **Simplified roles and no real action/input workload.** `scenario.rs`
   documents: Wanderers walk straight random waypoints (not flow-field paths),
   Users are stationary + periodic USE (no cast/fish/chat/walk), Swarmers use
   straight-to-centre + layer teleport (not real flow navigation), converge has
   no Churner/Tester. Real `World::drain`/`sweep_pending` and command handling
   are absent from the timed tick; no synthetic reliable frames/acks/resends
   match production sessions.
3. **Single seed, single jump.** Official `HOTSPOT_SEED` is random each run;
   local evidence uses seed 42 only. A candidate can improve one hotpot path
   and regress another.
4. **Back-to-back ticks + offline late model.** No production deadline sleep or
   OS/RX/network scheduling; modeled late is 8 vs 63/5 s official. Local late is
   a relative CPU-duration proxy, not a calibrated lateness prediction.
5. **Phase/byte definitions differ from server log.** Server `fanout` includes
   `send_tick`/Tx/`flush_workers`; local `fanout_pack_ms` is pack only. Local
   `wire` adds 28 B/datagram IP+UDP header per segment, whereas server `out`
   reports `buf.len()` payload bytes returned by `send_tick`.

## 2. Multi-seed and multi-period scenario design (B7)

### 2.1 Seed model

- `--seed` remains for single-run determinism.
- `--seeds` / profile seed set supports:
  - `official-v3`: `684978865` (recorded official v3 seed);
  - `regression`: fixed documented local seeds (start `42`, `567781045`,
    `1337`, `987654321` — reuse explicit documented values; exact list stored in
    bench metadata and evidence);
  - `random`: draw `N` official-like seeds from `SplitMix64` / OS RNG and record
    seed list in JSON/meta; never compare A/B across different random sets
    (paired same seeds).
- Default `quick`: one explicitly named screening seed (e.g. `42`), clearly
  marked `screening`; PR evidence/milestones use at least the official seed +
  fixed regression seeds (`>=3` seeds total unless issue specifies).
- Every report includes seed manifest; comparator and `cpu_ab` pair base/cand
  by identical seed list.
- B7 gate: deterministic identical results for fixed seeds across repeated
  runs; seed order-independent when running separate processes; output records
  seed; runtime envelope respected.

### 2.2 Scenarios and periods

Add scenario definitions in `workload.rs`:

- `converge` (existing semantics): one 3,000 u jump at first measured tick,
  Swarmers converge then pick personal 1.5r targets; 700 ticks default standard
  (or documented short profile).
- `hold` / `multi`: simulate `--periods P` hotspot periods (minimum 2 periods;
  1,200 ticks/period, 20 Hz = 60 s virtual each; configurable cap) with
  periodic jumps and steady + converge windows; report per-period and aggregate
  peak/steady windows, phases and late/rebase counts. For `quick`, do not run
  multi-period by default.
- `steady`/`transit`/`mixed` retained where useful for regression comparisons
  with legacy fields/scenarios.
- `quick-converge` / `peak-state` (screening only, B11): a documented cheap
  peak-start scenario placing Swarmers directly in the target 1.5r disc at
  tick 0 to measure a representative high-neighbour CPU burst in ~100–200
  ticks; always tagged `screening` and forbidden as M0/calibration/official
  forecast. Useful for constant-use `quick` CPU feedback.

Profile-to-scenario rules:

| Profile | Scenario | Seeds | Periods | Purpose |
|---|---|---|---|---|
| smoke | converge truncated ~100 ticks | fixed 42 | 1 | fast sanity |
| quick | quick-converge peak-state OR converge quick window | 42 (marked screening) | 1 | constant feedback |
| standard | converge 700 ticks | official + regression subset | 1 | evidence A/B |
| full/deep | hold/multi + converge | >=3 seeds incl. official | >=2 periods | calibration/validation |
| paced | converge/hold short ticks with real sleep | 1+ | configurable | real-late validation |

`hold` default full-config is opt-in and subject to runtime caps (see
`03-cli-ux-and-profiles.md`); `quick`/`standard` must stay fast.

## 3. Realistic bot/action/session/input workload (B8)

Goal: close the largest workload gaps without launching 20k real bot processes
on the same laptop. Workload behavior is deterministic, documented and
versioned (`workload_version` in JSON); production server/bot rules remain
unchanged and fair-play intact.

### 3.1 Bot roles and movement

- **Swarmers (40%)**: route toward the active hotspot centre using production
  map navigation/flow behavior (reuse `tide::map::Field`/bot logic rather than
  straight-line only where feasible; B4.1 flow proxy may be used as baseline
  with a mismatch note); enter hotspot radius, pick personal target in 1.5r,
  settle. Preserve 5 u/tick production movement semantics.
- **Wanderers (40%)**: flow-field/waypoint roaming around map (not just straight
  vectors); realistic spread and layer transitions.
- **Users (20%)**: periodic movement + actions: `USE`, `CAST`, fishing
  hook/catch lifecycle, chat-like events, shop/interaction events at documented
  per-player rates derived from `tide-bot` code/protocol where possible. Events
  should enter the real game view event/state machinery so packed bytes/events
  reflect real User activity, not only static state snapshots.
- Optional `--churn` and `--tester` fractions add joins/leaves/layer/probe
  actions (converge default remains official 40/40/20).

### 3.2 Timed input/session/reliable workload

- Add a bench input driver that feeds deterministic synthetic client packets or
  calls the production command/drain handler **inside the timed section** (not
  as untimed `think_step` mutation) so `drain`/`sweep_pending`/session map/
  rate-limit/ack/resend work is represented.
- Synthetic sessions mirror production lifecycle enough for hot path:
  - per-viewer `Session` in `SessState` with periodic client messages/moves/
    casts/chat/acks; reliable server frames queued through `send_tick` so
    `out_bytes`, seq, resend ticks and ack pruning behave like production;
  - define deterministic list sizes/rates; ack behavior drains reliable frames
    so slow-kick doesn't trigger falsely; expose `reliable_depth`,
    `resends`, `slow_kicks` in reports.
  - If full packet encoding/decoding through UDP RX path is too large for one
    leaf, split a B8a “command/world actions + timed drain hook” and B8b
    “session/reliable/ack packet mix”; each must stay ≤500 code LOC. Prefer
    exercising the production parser/apply handler for the synthetic packets
    (bench-only ingress queue) over private-method hacks.
- Keep real-bot `run.sh` checks as the ground truth for conformance/fair-play;
  bench synthetic workload is not exempt from production visibility/oracle
  tests.

### 3.3 Profile presets

- Define documented workload presets (`synthetic-v2-default`, `official-like`)
  with all rates in one place and JSON metadata. Starting rates should be
  derived from bot code/official observation, then tuned only through the B9
  calibration procedure (below) without changing historical workloads silently:
  bump `workload_version`, keep old versions runnable, record mapping.

## 4. Metrics alignment with official logs (B9)

### 4.1 Definitions

| Metric | Local bench v2 | Official server log |
|---|---|---|
| `fanout_full_ms` | full `World::fanout` wall incl. `send_tick`/Tx/`flush_workers` | `fanout` in 5 s report line (`prof.fan` includes `fanout` whole call) |
| `fanout_pack_ms` | pack-only separate diagnostic (scan+pack without kernel flush) | N/A; use only for CPU attribution |
| payload bytes/player/s | `buf.len()` returned by production `send_tick` per tick/player×hz | server report `out MB/s` / `B/player/s` (`prof.bytes` = sum `buf.len`) |
| wire bytes/player/s | payload + 28 B per datagram header (or measured UDP bytes) | derived/iptables if needed; keep separate from server log `B/player/s` |
| 5 s windows | elapsed-time windows with pre-sleep `t_end` close before late classification (#55), trailing flush excluded from anchors | server `last_report.elapsed() >= 5 s` report lines; use wall windows in log |
| late ticks | real (paced mode) or offline modeled; report both | `late` field in 5 s line |
| phases | `sim`/`grid`/`fanout_pack`/`fanout_full`/scan/pack/queue/send `*_worker_ms` labels | server `avg sim`, `avg grid`, `avg fanout` ms; note server fanout includes flush/send |
| visibility/missed/dropped | bench reports bytes/drops/send errors; real-bot loopback/chase reports visibility | official bot/server logs |

### 4.2 Comparator tool

Add `research/bench/compare_bench_log.py` (name can be finalized in B9; keep
single-file <=500 lines or split) that:

- parses bench v2 schema v3 JSON (single run or directory/multiple seeds) and
  parses official server 5 s log lines (format from `game/mod.rs`:
  `tick ... | online ... | avg sim ... ms grid ... ms fanout ... ms | worst ...
  ms | late ... | out ... MB/s (... B/player/s) | conns ...`);
- emits a normalized comparison table/JSON:
  - steady and peak-window fanout, payload bytes/player/s, sim/grid;
  - peak/steady ratios (bytes, fanout), window definitions documented;
  - late ticks per 5 s window distribution;
  - phase shares (scan/pack vs grid/sim) and absolute offset local vs official;
  - explicit flags for unsupported comparisons (e.g., pack-mode local vs
    full-send official `fanout`), missing fields, different workload versions;
- fixture tests with synthetic server log lines (including parse edge cases:
  no online, missing fields, malformed lines, elapsed windows) and bench JSON
  schema fixtures; deterministic output; exit status policy (report-only vs
  `--check-tolerance` if used by B9 gate).
- Durable baseline evidence: create experiment README comparing new bench
  quick/standard (pack + full-send where available) vs the official 19k log
  reference values/artifact path; record local workload version, seed(s), host
  and deviations. Never edit historical raw logs; corrections are new rows.

### 4.3 Calibration targets and tolerance policy

The comparator is a diagnostic/guardraft, not a claim that local equals official:

- **Pre-registered calibration targets** for `official-like` workload
  (documented in evidence before tuning):
  - closed-window peak/steady fanout ratio within tolerance of official
    ~1.3 (e.g., 1.15–1.50 initially, tighten only with evidence);
  - closed-window peak/steady payload byte ratio within tolerance of official
    ~1.8 (e.g., 1.5–2.1);
  - phase share scan/pack relation to be documented and monitored (local scan
    dominance should remain realistic);
  - absolute local vs official fanout/late may differ by topology/omitted OS
    costs; report a calibration offset table instead of forcing equality.
- Any tuning to match official ratios must be a pre-registered experiment with
  before/after evidence and new `workload_version`; never tune by deleting
  invalid runs or editing old artifacts.
- `gate_scope` labels in schema v3 indicate whether a result is
  `local-cpu`, `full-send-local`, `topology-matched`, or
  `official-calibrated`; numbers without matching scope cannot be compared 1:1.

## 5. Paced real vs modeled late validation (B10)

- B10 (detailed in architecture) compares modeled late/window numbers against a
  short real-paced full-send run (same ticks/workload) and records:
  - modeled late/window arrays vs real late/wall window arrays;
  - median/range differences and any systematic offset;
  - documentation that offline late is acceptable for relative CPU gate but
    not absolute official forecast; paced mode required when latency/deadline/
    barrier/scheduling is the target.
- Initial acceptance doesn't force local late count to equal official 63/5 s
  (hardware/loadgen differ); it forces the method to be honest and its
  real-vs-model discrepancy measured and reported. If a benchmark gate uses
  late ticks, it must state whether modeled or real-paced and why.

## 6. Multi-seed calibration checks

- B7/B9 require A/B comparisons over the seed set to report per-seed paired
  deltas, median across seeds, worst-seed regression, and sign consistency.
- `cpu_ab` extension/gate: no PASS if candidate improves only on seed 42 but
  regresses worst seed beyond pre-registered guard; threshold policy documented
  in B11/METHOD. Quick screening may use one seed, but PR evidence for hard
  gates uses the designated seed set unless issue explicitly justifies a
  single-seed screening exception.
- Official run evidence remains the only authoritative score source; local
  seed sweeps select what to propose officially.
