# Session checkpoint — read this first after compaction

## Goal
Win https://github.com/arjaythedev/mmo-server-challenge (deadline **Dec 26, 2026**):
max players held 5 min on AWS `c6in.2xlarge` (8 vCPU = 4 physical cores, 12.5 Gbps
baseline) by the repo's own benchmark (`tide-bot` check/ramp/hold). **We cannot rent
AWS boxes** — all iteration is local (`research/bench/run.sh`), official score only
via maintainer-added `benchmark` label on our PR.

## Official scoreboard (posted on upstream PRs, Dec 13)
Hell Casino #3 = **22,000** (NIC-bound, 62.8k B/p/s) · DOORBUSTER #8 = 20,000 ·
Ghost Town #6 = 18,000 · Arena #4 = 15,000 · Meadow #5 = 14,000 · ABYSS #9 = 14,000 ·
Snow #7 = 14k · Fish #11 = 10,000 · Tidepool = 13,000 (pre-terrain Nov 30).
Upstream now has automated benchmark pipeline: label a PR → `ops/bench/drive.sh`
fresh boxes, seed random, check→ramp→holds stepping down 1,000. Details: upstream
`.github/workflows/benchmark.yml`, `ops/bench/{drive,launch,pick}.yml|sh`.

## Our submission (DONE, awaiting benchmark label)
- **PR #13**: https://github.com/arjaythedev/mmo-server-challenge/pull/13
  branch `submission/openwater-zeusse-neumbi` on fork `Zeusse-Neumbi/mmo-server-challenge`,
  commit `3db025b`, based on upstream main `6df619e`. Only `submissions/openwater-zeusse-neumbi/` touched.
- **CI green** (both jobs, clean ubuntu:24.04 container, conformance passed).
- **Benchmark BLOCKED on maintainer**: `benchmark` label needs admin rights
  (403 confirmed). We commented requesting it (tagging @arjaythedev). Once labeled,
  score posts itself on PR #13 in 30–120 min. Nothing else to do from our side.
- Submission = optimized Tidepool fork ("Openwater"): temporal survey, keep-150,
  counting-sort grid, recvmmsg RX, uniform spawns, openwest terrain, native build,
  sysctl setup.sh. Local conformance 25/25 PASS.

## G2-13 M4 (0059, issue #241) — Titans fair-play audit, zero-added-Titans-extension-byte proof & neutrality gate: KEPT
Branch `feat/g2-13-m4-neutrality-gate` (base `1528b9c`, PR #256), no production
runtime change: added `crates/server/src/game/titans/fairplay_tests.rs` (394
lines; `mod fairplay_tests;`) proving bots-only emits 0 `S_TITANS` (`0xB1`)
frames/bytes and 0 extra extension bytes (`>= 0xA0`) vs `TIDE_GAMEPLAY=tidepool`
with byte-identical bot `events` and `bcast` buffers (including join tick) on
both `data/archipelago_terrain.txt` and open map; 0 `TitansPlayer` allocs and
all `player_bits == 0`. Pre-existing Tidepool baseline extension frames
`S_WALLET`/`S_WORLD`/`S_FEED` are unchanged; `CMsg::Chat`/`C_CHAT` (`0xA8`)
and `S_CHAT` (`0xA3`) are legacy Tidepool extension opcodes, not core opcodes.
Test caveats: bots-only spans ticks 1000/1200 but `simulate_titans()` early-
returns with 0 human players, so lock/TideLocked/turn pruning are exercised
by the 24-period mixed test; JOIN/LEAVE use direct add/remove helpers, not
`World::drain`. Mixed 24-period human+bot load (sync/cast/hook/fight/tag/chat/
sign/settle/sell/crate, mid-cast & mid-fight disconnects) keeps 0 `S_TITANS`
to bots and bounded `hotspot_history <= 12` / `results <= 18`.
ABBA `bench_fanout` 20k×700 steady pack seed 42 identical binary SHA
`88e3577b…`, powersave, order A B B A A B: p50 14.854655→14.977811 ms
(**+0.83%**), p99 18.654755→18.404714 (**−1.34%**), CV 0.21/0.90%, bytes &
neighbors exactly equal (0.000%), RSS −0.04%; `cpu_verdict` p50 JSON is NO-WIN
only on its win-hunt sign rule (1/3), p99-primary PASS, neutrality criteria all
pass. Count-allocs: 6 allocs/tick both modes (bytes ±3 B/tick noise). Fresh
~60 s soak: release server + 64 tide-bots + 8 WS human clients (wire.js via
bridge), RSS 8.41/8.43/8.43 MiB start/mid/end (+0.03 MiB), 0 panics, 29 casts /
10 fights / 38 disconnects (18 actual mid-cast, 1 actual mid-fight, 18 idle,
1 normal; `discMidCast<=castsOk` and `discMidFight<=fights` asserted).
Conformance `TIDE_GAMEPLAY=titans`: CONFORMANT 24/24 on both
`data/archipelago_terrain.txt` and `--terrain none` (locked-LAYER row omitted
because those maps have no locked-layer cells), plus 25/25 on
`data/tidepool_terrain.txt` including `locked LAYER rejected (17)`; jitter p95
1 ms / p99 2 ms. Evidence/csv rows:
`research/experiments/0059-titans-wiring-neutrality/README.md`.

## Bench v2 B11 (0057, issue #90) — fast UX wrapper/profiles/caps/verdict/docs: KEPT (replacement PR on main)

Branch `feat/benchv2-b11-ux-v2-rebased` off `origin/main` (`4f4cf8c`) after B7,
B8 v2, B9 v3 and B10 v2 merged; replaces closed PR #114. B6 (sender adapter)
remains conditional/blocked. New
`research/bench/bench_v2.sh` wraps the `bench_v2` example with
`smoke`/`quick`/`ab`/`standard`/`full`/`paced` profiles, hard caps
(5/60/300/600/3600/90 s) enforced by `timeout`, `--allow-long` for long runs
(`full` refuses without it), host-wide `flock` + preflight report, build
reuse/staleness (`SKIP_BUILD`, `--allow-stale`), stderr progress/ETA,
gitignored raw artifacts, JSON as the last stdout line and exit codes
0/1/2/64/130. `ab` maps schema-v3 JSON to `cpu_ab.sh`/`cpu_verdict.py`
(`total_tick_ms_p50`; drift `avg_payload_bytes_per_player_s,avg_neighbors`).
Measured: smoke 1.2 s, quick 8.1 s, paced 24.2 s cited from the B10
binary-direct run (not re-measured through `bench_v2.sh paced`; shipped 20k
default, 7.1 s at a 10k `--players` override), standard 45.3 s, default AB
122 s (INCONCLUSIVE on CV 6.2%>5%); cap/stale/lock refusals verified.
METHOD/v4 addendum/PR template now separate hard pack gates from full-send/
topology/official evidence and mark legacy pack conclusions historical.
Details:
`research/experiments/0057-benchv2-b11-ux/README.md`.

## Bench v2 B5 (0053, issue #84) — topology/core-budget + host fingerprint: KEPT (rebuilt on main)
Branch `feat/benchv2-b5-topology` rebased onto main after B1–B4c merged.
`bench_v2` now resolves `--core-budget all|matched|explicit` + `--senders` into a
`Topology` (workers/senders/rx/active/total, `oversubscribed`,
`topology_limited`), records an expanded host fingerprint (physical cores/SMT/
arch/freq-max), prints gate scope + next step in human output, supports
`--explain`, and emits `normalized_wall_ms`/`parallel_efficiency`
(`sum_phase_worker_ms/(fanout_wall_ms*active_threads)`). Matched formula:
inline workers=cores; sender workers=cores−senders (senders<cores is required). Local 4-core
inline/sender runs are `topology_limited=true`; 8-vCPU matched is not limited.
Quick pack 4.31–5.91 s, quick inline 8.01–8.94 s (cap 60 s), smoke ≤0.98 s
(cap 5 s); content/defaults unchanged; 500 code LOC; bench_v2 example 29 tests
(19 owned: 6 cli + 8 metrics + 4 topology + 1 main).
PR #119 targets main. Details:
`research/experiments/0053-benchv2-b5-topology/README.md`.

## Step 03A (0022, Dec 14) — Archipelago map + fair-play rules: KEPT (PR1 of 2 for #5)
Branch `feat/step-03a-archipelago-map-server`. New `crates/common/src/archipelago.rs`
(9 named atolls, zones/town/water helpers, `is_archipelago_map`: blocked0/layers2/
free3/hot2) + `gen_archipelago` example + `data/archipelago_terrain.txt` (**S=7**:
175u squares at origins [68,188,308], centres 1787.5/4787.5/7787.5; S=5 rejected,
p0 snap fallback 16.6% vs S=7 2.8%, p1..14 0% both, jumps exactly 3000u).
Server auto-detects mode → Tidepool map keeps stock rules/CI green. Archipelago:
`S_WORLD` never built, no `S_WALLET` on `on_use`, no `FEED_FRENZY` on jumps,
`active_casts` swap-remove (`game/casts.rs`), spawns ≥500u from atolls,
radial cast zones by boat level, shop within 140u of an atoll, flags vessel
0/1/2/3-anchored. Tests 34/34, file limits OK. Bench20k p50 ~31ms/allocs7
(synthetic pack ~280 neighbors; local gates missed, host caveat as 0020/21).
Real-bot: chase-hold periods 89.6/99.3/99.5%; ab-hold 6k arch 10,117 B/p/s
valid vs openwest 18,402 (−45%) and tidepool 27,670 (VOID bot-saturated,
indicative only); valid 3k pair arch 5,259 vs tidepool 13,875 (−62.1%).
Check CONFORMANT on both maps (archipelago 24 applicable rows, locked-LAYER N/A).
Details: `research/experiments/0022-step03a-archipelago-map/README.md`. PR2 = web client (Phase 3.3).

## Step 02 PR2 (0020, Dec 14) — zero-set prev4 + LPT direct packing: KEPT
Branch `feat/step-02b-zeroset-gso` (Issue #4 PR 2/3, Refs #4). Deletes all
per-viewer visibility sets (16 B/viewer AOI state): 8-tick hist ring +
`join_tick` + `dead_ring` tombstones + `chat_ring` introductions recompute
INFO/LEAVE exactly; O(N²) oracle (400 players×80 ticks, 5% churn) = 0
violations (caught 2 real chat bugs). Spatial-order LPT fan-out by cell,
INSIDE_BOTH/INSIDE_NOW/INSIDE_NEAR bulk spans (~65% of sent records),
single-copy Packer streaming + pooled reliable buffers. Local (powersave,
noisy ±40%): venue20k mixed total p50 70.4→~28.9ms, RSS 1508→333MiB,
allocs 8/tick; 18/25ms gate NOT met on this host (re-measure on c6in).
grid_ms regressed 0.77→~1.5 (hist+AABB upkeep). check 25/25 both terrains;
ab-hold openwest 6k×2 both PASS (tick p99 39–43ms vs 0019 82/126).
Details: `research/experiments/0020-step02b-zeroset-gso/README.md`.
PR3 (2.5 RX consolidation + 2.6 optional SIMD) closes #4.

## Experiments done (all in `research/`, data in `results.csv`, 29 runs)
Local box: 4 vCPU laptop, server 2 cores / bot 2 cores via taskset, seeds 42/12345.
Local numbers are A/B deltas only — NOT official-comparable.

| Exp | Change | Local result | Verdict |
|---|---|---|---|
| 0001 | stock Tidepool baseline | ramp 4,500 | control |
| 0002 | temporal survey 1-in-4 (`TIDE_SURVEY_EVERY`) | fanout −23% @5.5k; =8 fails visibility (boundary) | kept, default 4 |
| 0003 | keep radius 150 (`TIDE_KEEP_R`) | bytes −4% | kept, default 150 |
| 0004 | counting-sort grid | neutral @5.5k (grid 0.8 vs 0.5 ms) | kept* |
| 0005 | recvmmsg RX (32×2048B) | neutral local | kept* |
| 0006 | uniform spawns (`TIDE_SPAWN`) | bytes −15%; fixed illegal-fallback bug via `spawn_cells` | kept, default uniform |
| 0007 | terrain: tidepool vs openwest vs open vs venue | B/p/s @5.5k: 24.2k / 15.0k / 13.2k / 10.1k | openwest shipped; venue deferred (breaks boats) |
| 0008 | full stack ramp | **6,000** openwest / 6,250 venue vs 4,500 stock | submission v1 |

Env knobs in `crates/server/src/game.rs` (same in submission copy, defaults flipped
to tuned values in BOTH trees): `TIDE_SURVEY_EVERY` (def 4), `TIDE_KEEP_R` (def 150),
`TIDE_SPAWN` (def uniform; `beach` = stock). Sweep via env without rebuild.
Patch snapshot: `research/candidates/stack-v1.patch`. *kept on scaling/proven-pattern grounds.

## Official result v1 (PR #13, run 49145186926, Dec 13): **11,500**
- Ramp healthy to 12,500 (p95 30 ms); 13,000 = 2,001 ms cliff. Hold: 12,500 FAIL
  (p95 1,343 ms), 11,500 PASS (p95 38 / p99 69, vis 100%, 53,489 B/p/s bot-measured).
- Artifact server logs: mean fanout ~30 ms @12.5k but hotspot-jump minutes spike
  fanout 51–57 ms, out 1.4 GB/s (109–119k B/p/s), ~90 late ticks/5 s. ENA
  allowance_exceeded = 0 → **CPU peak cliff during transit minutes, not NIC**.
- Official bytes/player 53k vs local ~14k @5.5k: local bot (2 cores) understates
  hotspot convergence ~4×. Local A/B deltas remain valid; absolute local counts don't.
- Below Meadow 14k / Arena 15k with a similar stack: remaining body/packing/peak
  work (zero-set survey, senders) is the gap. Venue gate (≥20k) NOT met.

## Estimates (updated after v1 official = 11,500)
- v2 stack (flush-8, rebase/shed, bobber gate, senders config): target 13–16k.
- +zero-set survey: the peak-minute O(V) rebuild is the main remaining fanout cost.
- +venue terrain retheme: still the density lever (-33% local bytes) if v2 ≥17k.
- Ceiling math: Hell fit B(N)=14,322+2.20N B/p/s; payload cap 1.50 GB/s → 23.0k at their density.

## v2 (Dec 13 evening, exps 0009–0012+0015 done, pushed to PR #13 as `d01b7f5`)
- 0012 SIMD AVX2 prefilter: **rejected** (neutral-to-negative; default off, TIDE_SIMD=1 opt-in).
- 0009 flush pacing: **kept** — batch 8 default (fanout −13% vs 32), `--senders 2` in
  submission run.sh (−20% fanout @6k local). Ports stay 16 (ports=4 → 1.9% drops).
- 0010 shedding: **kept default-on** — rebase=2 ticks, shed minimap when behind (local neutral).
- 0011 bobber gate: **kept default-on** — bobbers only on cast/enter (local byte-neutral, lossless).
- 0015 zero-set survey: **kept default-on** — persistent (slot,id) hash set per viewer;
  near ticks skip stamp+retain rebuild. Local neutral pairs, conformance PASS,
  6,500 hold PASS, local ramp 7,000 (bot-generator-bound). Official effect unknown — the bet.
- All defaults flipped in BOTH trees; submission synced + fresh build + conformance PASS.
  PR comment posted requesting re-label. **GitHub CI both jobs PASS on `d01b7f5`.**
  Patch: `research/candidates/stack-v2.patch`.

## UPDATE 2026-12-14 (post-v2, read this first)
- **v2 official score: PENDING.** PR #13 @ `d01b7f5`, CI green, benchmark label NOT
  yet applied by maintainer (checked Dec 14; user nudged 05:29Z). Score posts on
  PR #13 automatically once labeled. v1 = 11,500 stands as proven result.
- **Exp 0017 cell-classification**: DONE Dec 14 — **rejected as default** (code kept
  behind `TIDE_CLASSIFY=1` in main tree only, NOT synced to submission). Conformance
  PASS; local fanout +3–5% (per-cell overhead ≥ distance saved). Details in
  `research/experiments/0017-cell-classification/README.md`.
- **Exp 0016 venue retheme**: DESIGN DONE Dec 14 (`research/experiments/0016-venue-retheme/README.md`,
  288 lines, no code written). Core-only "play a table" fork of v2 stack on exp-0007's
  venue map as-is (`free 3/hotspot 2`, nine 7×7 squares); strip fishing/boats/wallet/minimap/
  feed/bobbers/chat; keep core paths verbatim. Effort 14–20 h. GO if v2 ≥15k; CONDITIONAL
  13–14.5k if byte/fanout failure signature + start by Dec 19; NO-GO ≤12.5k. Expected:
  v2 15k→~20k, 17k→~22–23k at ⅔-strength transfer of the −33% density win.
- User instruction (Dec 14): **everything must be tracked on the filesystem**
  (lab docs), not only in chat context. Keep SESSION/INDEX/results.csv current
  after every experiment and push.

- **Exp 0018 harness baseline (Step 01 Task D)**: DONE Dec 14 — all 8 Step 01
  acceptance gates PASS (powersave, so CV gate <5%: venue-20k-mixed CV 0.59%,
  openwest-13k 3.33%). CPU: venue20k total p50 69.5ms/p99 ~84–100ms, grid p50
  1.21ms; openwest13k p50 35.5ms. `TIDE_ZEROSET` default=1; zeroset=0 is +3.25%
  p50 / +22% p99 slower but −29% RSS. Alloc baseline 147 allocs/tick (627KB/tick).
  Venue20k wire 12.67Gbps avg > 12.5 cap (NIC-impossible at synthetic geometry).
  Loopback: check 25/25 CONFORMANT; chase-hold min 92% (gate 50%); senders
  ABBA (n=2/side, openwest 6k×75s) = NO WIN for `--senders 2` (fanout −7.5% but
  bot tick_p95 median +206%, outlier s2-r1 133ms) — `--senders 0` anchored as
  local baseline. `cargo test --release` 18/18 PASS. Details:
  `research/experiments/0018-harness-baseline/README.md`, data in
  `research/cpu_results.csv` + `research/results_v2.csv`.

- **Exp 0019 Step 02a (Issue #4 PR1)**: DONE Dec 14 — `game.rs`/`udp.rs`
  God-files split into `game/{mod,types,grid,aoi,sim,fishing,tests}.rs` +
  `udp/{mod,pack,tx,rx,session}.rs` (all ≤425 L; allowlist now only
  `web/app.js`). Phase 2.1: inline TX (senders pool+RETURNED deleted,
  `--senders` no-op compat), `s.st` dropped before pack/send,
  thread-local `SendScratch` (send_batch zero-alloc), flush_batch 32,
  recvmmsg namelen reset, `view.set`+`TIDE_SIMD/CLASSIFY/ZEROSET` removed
  (bench `zeroset:0` key kept), `chat_speakers`/`FL_BOB` fixes. Phase 2.2:
  gen-tagged packed CellMeta dirty-cell counting (parallel by cell range,
  prefix over dirty only), contiguous grid-order `rec` + `slot_to_grid`.
  CPU venue20k mixed: grid 1.21→0.77ms (**<0.40 gate NOT met** on this
  powersave host — DRAM-latency floor after fanout evicts caches; phase
  profile in README), total p50 70.4 vs 69.5 baseline (stamp fanout +3%
  cancels grid win, as 0018 zeroset0 delta predicted), RSS −22%.
  Loopback: check 25/25 PASS; ab-openwest valid=True tick p95 34/40ms.
  `cargo test --release` 20/20. Details:
  `research/experiments/0019-step02a-quickwins-grid/README.md`.

- **Exp 0021 Step 02c (Issue #4 PR3)**: DONE Dec 14 — Phase 2.5: 16 RX
  threads -> 2 epoll threads (8 ports each, recvmmsg batch 128, drain to
  EAGAIN; verified thread list + --ports 1/3/16 HELLO probes), lazy
  CURRENT_TICK rate-limit windows (per-tick O(N) tick_flush scan deleted;
  unit-tested incl. kick), zero-dep FxHasher session map (no Cargo.lock
  change), clock_nanosleep(TIMER_ABSTIME) tick pacing. Phase 2.6: breakdown
  probes (search vs pack), non-FMA AVX2/AVX512 PARTIAL+LEAVE SIMD kept
  (bit-exact tests + oracle; non-native A/B -15% fanout p50, native -4%),
  near/INSIDE_NOW SIMD extensions reverted (net loss), Step-5 cell metadata
  (grid 1.5->1.13ms). venue20k mixed medians total 31.4/p99 45.2ms, 22k
  transit p99 med 45.8, allocs 5. check 25/25 x2 terrains; ab-openwest x3
  valid, tick p95/p99 med 31/41 (0018: 27/73; 0020: 32.5/41 - no strict win,
  inputs ~equal). 27/27 tests. Details:
  `research/experiments/0021-step02c-rx-pacing-simd/README.md`.

- **Exp 0027 E1.3 TX microbench (Issue #31)**: DONE Dec 16 — **kept**.
  Shipped name **`bench_tx`** (chosen over `bench_fanout --mode send-null`,
  which sends per-chunk `send_to`): production `Packer` +
  `udp::send_packed_batch` (new thin wrapper over the shared `send_batch`
  sendmmsg/GSO staging; `send_batch` also returns its call count, ignored
  by `flush_one`) to a bound loopback discard sink. Deterministic
  per-viewer record-count mixture (steady/mix/peak profiles), seed 42.
  Steady tick p50 (single sender thread, core 0, powersave): 64.6ms @19k
  CV 1.22%, 67.9ms @20k CV 0.46% (wall 7.5s <30s gate), 82.9ms @22k
  CV 0.93%; send ≈83% of pack+send @20k (pack 11.1 + send 56.6ms), 0 drops,
  bytes/segments identical across reps. Batch sweep @20k send/tick:
  b1 68.6 / b8 64.4 / b32 56.3 / b128 62.9 ms. Byte-identical loopback
  delivery unit test; check CONFORMANT both terrains; `cargo test --release`
  PASS; 397 code LOC. Raw JSON: `research/runs/0027-e1-3-tx/` (gitignored;
  guarded reps — concurrent-agent contention discarded otherwise).
  Details: `research/experiments/0027-e1-3-tx-microbench/README.md`.
  E2 gates must use `bench_tx` per-batch costs (single-thread totals are
  not production tick forecasts). Exp number 0027 (0026 reserved for E1.5).

## NEXT (in order, benchmark each locally with research/bench/run.sh first)
**STATUS: 0009–0012 + 0015 implemented and shipped in v2. Remaining queue below.**
1. ~~0012 SIMD~~ done — rejected. ~~Zero-set~~ done (0015, shipped in v2).
2. **Wait for v2 official score** (maintainer re-label on PR #13). Isolates the
   zero-set+senders effect at official density — the key unknown.
3. ~~Cell-classification~~ done (0017) — rejected as default, see above.
4. **Venue retheme (0016, designed)** — GO if v2 ≥15k per its §5 criteria; start by
   Dec 19 latest. Design: `research/experiments/0016-venue-retheme/README.md`.
5. Keep submission folder synced: after any kept change, copy `crates/server/src/*.rs`
   into `submissions/openwater-zeusse-neumbi/crates/server/src/`, rebuild, conformance
   check (200 bots/70 s), push branch update to PR #13, comment asking re-label.

## How to run things
```bash
cargo build --release -q -p tide-server -p tide-bot
bash research/bench/run.sh --exp 0012 --label simd-on --count 5500 --secs 45 --mode hold   # env knobs via TIDE_* prefix
bash research/bench/sweep.sh research/experiments/0002-temporal-survey/sweep.txt          # example sweep file
# conformance: ./target/release/tide-bot --port 7000 --seed 42 --terrain <map> --mode check --count 200 --secs 70
```
Bench notes: ramp-warmup holds are official-like (instant warmup breaks chase-rule
for uniform spawns); parser verdict for hold = (score==count); server stats parsed
from stderr `avg sim/grid/fanout` lines. Local ramp params: start500 step500 secs30.

## PR #13 status at compaction
- Open: https://github.com/arjaythedev/mmo-server-challenge/pull/13 (`3db025b`)
- CI: **both jobs PASS** (3m14s core tests, 3m32s submission conformance in clean container)
- Benchmark: **pending maintainer `benchmark` label** (admin-only, 403 confirmed;
  comment requesting it is posted). When labeled: 30–120 min, score auto-posts on PR.
- Local tree == PR branch content for server code (defaults flipped in both trees;
  verified identical game.rs/udp.rs before push). `stack-v1.patch` may lag the
  senders-sweep era — no code changed since, only bench runs.

## Git state (Dec 13)
- Main worktree (branch `main` @39fd6b0): modified `crates/server/src/{game,udp}.rs`,
  `.gitignore` (+research/runs/), untracked `research/`, `submissions/`. NOT committed.
- PR worktree was used and removed (`/tmp/opencode/sub-pr`); branch lives on fork.
- To update PR: new worktree from upstream/main, copy submission folder, commit, push, comment.

## Hard rules learned
- No bot special-casing (maintainer rejected DOORBUSTER v5 for C_SYNC-gated ext streams).
- Identical bot/human code path; extensions to bots too — keep ext volume tiny by design.
- Never `tc qdisc root fq` on ENA (flattens mq → 1,171 MB/s wall). setup.sh sysctl-only.
- No kernel bypass (AF_XDP/DPDK/raw/eBPF packet handling banned).
- Referee blind spots exist (zero-STATE pass, skipped-tick bypass...) — do NOT exploit; source is audited.


## Step 03B (Issue #5 PR2 digested, 2026-12-14)
- `web/app.js` 1,898L God-file eliminated: boot/loop in app.js (121L) +
  `web/client/{state,net,hud,shop,input,render_world,render_entities}.js`
  (167-384L each, all <=500L). `.file-size-allowlist` EMPTY (0 entries);
  `check_file_limits.sh` exits 0. sim.js/fish.js untouched, parity PASS.
- `web/terrain.js` mirrors `archipelago.rs` (9 named atolls, zones, f32
  stepTerrain); loads `/data/terrain.txt` then falls back to
  `/data/archipelago_terrain.txt`. Client consumes core `S_HOTSPOT` only
  (no S_WORLD), credits `S_RESULT` core reward locally (no S_WALLET on
  USE), `S_WALLET` resyncs authoritatively. Openwater rebrand done.
- Live E2E via tide-bridge + agent-browser: 0 console errors, join/MOVE/
  USE->S_RESULT/CAST->S_FISH verified in-browser. Step 03 closes with PR2.

## Step 04 (0024, validation, #6) — gates 4.1–4.7 executed
- 4.1 PASS: Gate-4.1 tests in root+submission (oracle 0 violations; malformed/
  short frames -> K_BYE disconnect; valid ext accepted; LAYER map-first;
  USE 20-tick cooldown); sim_parity 0; clippy exit 0.
- 4.2 PASS: 120s check CONFORMANT seeds 42/1337(retry)/987654321.
- 4.3 PASS: chase min 91.03% (seed42), 88.37% (seed567781045), valid/pass.
- 4.4 PARTIAL: RSS 570–676 MiB (<1.5GiB) + 7 allocs/tick PASS; local
  powersave tick (p50 ~42–54ms) misses plan target (host caveat as
  0019–0022); wire 12.59/14.99 Gbps synthetic exceeds plan targets
  regardless of host (byte-projection, not elapsed-time).
- 4.5 FAIL local: ab-hold 6k valid/vis1.0/chase~91% but bot tick p95
  246–1560ms (host saturation, load ~4–5); ramp attempt2 score 3000.
- 4.6 PARTIAL: browser E2E + 200 bots, 0 console/network errors, WASD/T+
  cooldown/Space/click/E-gate/chat verified; catch/auto-sell/shop purchase
  NOT exercised this run; fair-play grep clean, setup sysctl-only.
- 4.7 PASS: clean ubuntu:24.04 Docker install/build(31s)/run/check CONFORMANT.
- Submission synced under submissions/openwater-zeusse-neumbi/ (no target/).
  Full scorecard: research/experiments/0024-step04-validation/README.md.
- NOTE: CI "Submission conformance check" rejects any PR touching both
  submissions/ and outside files, so Step 04 lands as two sequential PRs
  (root/research first, then submission-only closing #6).

## Step 05C (2026-12-15) — Openwater v3 shipped to upstream PR #13: CI 2/2 GREEN
- **New v3 HEAD on upstream PR #13** (`arjaythedev/mmo-server-challenge#13`):
  `37d17231e40558098aede13c91034b99b0422a10` — "Openwater v3: true zero-set
  prev4 AOI, direct GSO packing, 2-thread RX, Archipelago 9-reef fishing MMO".
  Promoted via isolated worktree `/tmp/opencode/pr13-v3` from exact
  `origin/main` bytes; strict diff check `upstream/main...HEAD` = only
  `submissions/openwater-zeusse-neumbi/` (no outside files); no `target/`,
  no file >1M, `terrain.txt` == `data/terrain.txt`, all `*.sh` executable.
- **Fallback / prior SHA:** `d01b7f52cb7aedde211c2e1e862c7930f313a40d`
  (v2, official **11,000**). Highest-scoring green rollback target (§5.5):
  v1 `3db025b71808fa518f6c80d9773b5d6a14f892b3` (official **11,500**, CI green).
  Rollback ready: `git worktree add /tmp/opencode/pr13-revert origin/submission/openwater-zeusse-neumbi && cd /tmp/opencode/pr13-revert && git reset --hard 3db025b71808fa518f6c80d9773b5d6a14f892b3 && git push --force-with-lease origin HEAD:refs/heads/submission/openwater-zeusse-neumbi`
  (chained with `&&`: worktree-add does not chdir, and a failed add must
  stop the reset from running in a stale pre-existing worktree. Recovery
  after a failed push — full text in plan §5.5: address the worktree
  explicitly (`git -C /tmp/opencode/pr13-revert reset/push ...`, never a
  bare reset from another checkout); capture the expected remote tip SHA
  before the first attempt and use it in an explicit
  `--force-with-lease=...:<captured-sha>` on recovery (never bare
  `--force-with-lease`); on lease rejection fetch + inspect the remote tip
  and retry with an explicit lease naming the newly inspected SHA;
  to restart, `cd` back to the original checkout before `git worktree
  remove /tmp/opencode/pr13-revert`.)
- **Upstream CI 2/2 GREEN on `37d1723`:** `Core tests & Tidepool conformance`
  = SUCCESS, `Submission conformance check` = SUCCESS (run 49457983649).
  PR #13 OPEN, `MERGEABLE`, labels: none (benchmark label pending maintainer).
  Latest automated comment is the v2 official result (11,000); no public
  v3 comment was auto-posted — a ready-to-post §5.3 draft was returned to
  the user for approval instead.
- **Steps 01–05 summary:** 01 harness/baseline (0018, CV gates PASS) →
  02 engine rebuild, true zero-set prev4, dirty-cell grid, direct GSO,
  2-thread RX (0019–0021, oracle 0 violations) → 03 Archipelago 9-reef
  map + fishing game + modular web client (0022, Step 03B, 0 God-files) →
  04 validation gates 4.1–4.7 (0024: multi-seed CONFORMANT, chase min
  88–91%, Docker CI replica PASS; timing PARTIAL = local powersave host) →
  05 submission sync from `origin/main`, PR #13 v3 push (`37d1723`), CI 2/2.
  Official progression: v1 11,500 → v2 11,000 → v3 pending benchmark label.
  Deadline Dec 26, 2026; freeze code by Dec 24, autopsy on score post.

## 2026-12-16 — v3 official result **19,000** + v4 epic/leaf plan
- PR #13 `37d1723` official run `49636474991` (seed 684978865): **19,000**
  (ramp best 19,000; hold 19k PASS p50 12 / p95 25 / p99 47 ms, input 84/90,
  visibility 100%, 0 missed/dropped, hold-step 72,056 B/p/s, ENA all 0).
  19.5k ramp fail p95 63/p99 100; 20k fail p50 106/p95 122/p99 130.
- Root cause: every hotspot jump produces a ~30 s convergence spike (fanout
  35→47.3 ms avg / 53.8 worst, out 1.1→2.01 GB/s, 63 late ticks/5 s) that
  crosses the 50 ms budget; schedule rebase ~100 ms then poisons bot's 30 s
  rolling baseline (20k p50 106). Steady state is fine; ENA clean (not NIC).
- Local bench gap: `apply_jump` translates Swarmers in parallel instead of
  flow-to-center compression; role mix 45/25/20/5/5 vs 40/40/20; no phase/
  late-window/send-cost metrics.
- Scoreboard now: Hell 22k, DOORBUSTER 20k, **Openwater 19k (tied 3rd, ahead
  on p99 tie-break)**, ABYSS 19k, Ghost 19k, Snow 17k. Top-5 floor 19k.
  Best-proven/fallback = `37d1723` (19,000). v1 11.5k/v2 11k superseded.
- **v4 plan written:** `research/plans/06-v4-scale/` (master README + 6 epic
  docs + 27 leaf issues, all CPU-bench-first, PR ≤500 changed code LOC,
  CodeRabbit review/resolve before merge, evidence + rollback gates).
  Epic order: E0 governance → E1 bench fidelity (converge scenario, phases,
  TX microbench, golden M0) → E2 bounded TX pipeline (target 20k) →
  E3 hot-path CPU ∥ E4 peak-flattening map (21-22k) → E5 validation/sync/
  official benchmark/rollback. Freeze Dec 24; deadline Dec 26.
  GitHub issues created: epics #21 (E0) #22 (E1) #23 (E2) #24 (E3) #25 (E4)
  #26 (E5), leaves #27–#53 linked as sub-issues; start with E0 #21 then E1
  #22 (bench fidelity/golden M0) before any engine PR. Official v3 autopsy:
  `research/experiments/0025-v3-official-19k/`.

## 2026-12-16 — E0.1 PR size gate (#27, exp 0026): KEPT (tooling, bench N/A)
- `scripts/check_pr_size.sh`: add+del over code extensions (incl. `.html`) in
  `origin/main...HEAD` (args/env overridable for fixtures); excludes `Cargo.lock`,
  `*.md`, binaries, and byte-identical `submissions/openwater-zeusse-neumbi/` mirrors
  (blob hash at HEAD, else working-tree hash); renames/deletes handled. Limit 500.
- Fork CI: new `PR size gate (<= 500 code LOC)` job on `pull_request` only,
  `fetch-depth: 0`. PR template gains the ≤500-code-LOC checkbox.
- Fixtures (temp repos, not committed): 500 pass / 501 fail; +501 `sim_parity.mjs`
  and +501 `web/index.html` fail; identical mirror excluded, divergent counts+fails.
  Details: `research/experiments/0026-e0-1-pr-size-gate/README.md`. Rollback: revert PR.

## 2026-12-16 — E1.1 bench `converge` scenario (#29, exp 0029): KEPT (harness)
- `bench_fanout --scenario converge`: official 40/40/20 (Swarmer /
  Wanderer→Roamer / User→Camper, no Churner/Tester); at m_idx=0 hotspot
  +3,000u, Swarmers flow 5u/tick to centre, inside 200u pick uniform target
  in 300u (arrival-staggered), settle standing still (no jitter). Layer =
  destination spot_layer at jump (documented simplification, as legacy).
- Gate (20k, archipelago terrain, seed 42, warmup 40, powersave): 700 ticks
  ~24–33s/rep (<45s); peak/steady bytes **3.23×** (peak 207,620 vs settled
  tail-100 64,268 B/p/s; deterministic, CV 0%), fanout p99/tail-mean
  **2.74×** median paired ×3 on the CV-valid primary sets — thresholds
  1.6×/1.25× pass. New `converge_tail_*` JSON keys = last-100-tick means
  (same bytes normalisation as peak); 41-key base unchanged for all
  scenarios. Same-run700 tail sensitivity: 2.56×/2.42×.
- Preservation: steady/transit/mixed deterministic fields identical
  before/after (20k×200, all 19 fields); counts/RNG order untouched,
  unit-tested. CV: attempts 1–3 CV-invalid on the shared/boost host
  (settled p50 CV 9.24–14.64%; concurrent bench_tx agent observed); attempt
  4 back-to-back warm sets **pass both** (conv700 0.89%, settled 1.64%) and
  are primary — ratios pass in every attempt (fanout medians 1.82–2.74×).
  `cargo test --release` 58 pass (bench example tests run via
  `[[example]] test = true`); PR-size ≤500.
- Renumbered 0026→0027→0029 (#56 took 0026, #60 took 0027, PR #62 claims
  0028). Details: `research/experiments/0029-e1-1-converge/README.md`.
  Rollback: revert PR (harness only, default scenario still `mixed`).
  Next: E1.2 windows.
## 2026-12-16 — E1.4 CPU A/B verdict runner (#32, exp 0028): KEPT (tooling, bench N/A)
- `research/bench/cpu_ab.sh` + `cpu_verdict.py`: metric-agnostic ABBA runner
  (A B B A per block, exec or saved-JSON file mode), medians/ranges/per-pair
  signs, CV gate (<3% performance / <5% powersave), guard ≤2% regression,
  bytes/neighbors ±3% drift WARN→NO-WIN, pre-registered primary ≥5%
  (defaults per master plan §4.2, all configurable). Deterministic verdict
  JSON; exit PASS 0 / NO-WIN 1 / INCONCLUSIVE 2 / usage 64. Malformed or
  missing data is INCONCLUSIVE, never a crash (empty-side crash found in
  testing and fixed).
- Self-test 13/13 fixtures green (pass, no-win, CV-warn, byte-drift,
  guard-regression, partial CV/guard/drift, zero-baseline drift,
  bench_tx-shaped primary, malformed, exec ABBA + stale-outdir; the last
  five added fixing CodeRabbit round-1 majors/minor on PR #62);
  file-mode dry-run PASS (+9.90% median, CV ~1%) byte-identical on repeat.
  No cpu_results.csv rows: fixtures/dry-runs only, no engine change gated.
- Docs: METHOD.md "CPU A/B verdict runner" section; experiment README
  `experiments/0028-e1-4-cpu-ab/` (0028 = next unused at branching; E1.1
  #29 landed as 0029 during review — no collision; rebased onto 5f63708,
  INDEX/SESSION appends kept for both). Rollback: revert PR.

## 2026-12-16 — E1.3-fix engine manifest restore (#65, exp 0027 correction): KEPT (harness)
- Restored `crates/server/src/udp/{tx.rs,mod.rs}` to exact `37d1723` v3
  submission content; moved `send_packed_batch` staging to example-local
  `crates/server/examples/bench_tx/send.rs` (production `Packer` unchanged,
  staging replicated), loopback test moved with it, `bench_tx` example
  registered `test = true` so `cargo test --release` runs it.
- Manifest: 43/43 `crates/common/src/**` + `crates/server/src/**` files and
  `crates/common/Cargo.toml` byte-identical to `37d1723` mirror (combined
  SHA-256 `03e3a923…b7d`). Remaining diffs are pre-existing harness-only:
  server `Cargo.toml` `[[example]]` test registrations, root `Cargo.toml`
  `crates/bot` member. Details: exp 0027 README `Correction (#65)`.
- Rerun (20k, seed 42, batch 32, 100+10 ticks, core 0, powersave): steady
  tick p50 median 67.6 ms CV 0.16% (vs 67.9 #31), peak reps 1-3 84.9 ms CV
  4.71% (vs 85.7); segments/bytes/syscalls/dropped identical every rep.
  Raw: `research/runs/0027-e1-3-tx-fix65/` (gitignored). Rollback: revert PR.

## 2026-12-16 — E1.2 bench phase/late-window metrics (#30, exp 0030): KEPT (harness)
- `bench_fanout` schema v2 appended after the unchanged 41-key base
  (+ `converge_tail_*`): sampled scan/pack/send `*_worker_ms`
  p50/p95/p99/max (every 16th viewer, scaled by viewers/sampled;
  worker-summed CPU attribution, NOT wall; send = 0 placeholder in
  pack/cpu, real timing only in send-null), `late_ticks_total`, and
  elapsed-time 5 s windows (peak/mean fanout + wire bytes) as JSON
  arrays + CSV scalars for E1.5. Modeled with production ordering:
  pre-sleep `t_end` window closure before late classification
  (closing tick's peak stays, its late goes to next window; trailing
  flush iff ticks-or-late — deferred #55 implemented in code,
  `[100×40,99×40,60,40]→[0,1,1]`; plan docs untouched).
- Gate (20k converge, 700 ticks, warmup 40, seed 42, powersave,
  taskset 0-3): timer overhead **+0.35…+0.61% per ABBA pair** on
  `total_tick_ms_p50` (medians 30.748→30.905 ms, ≤1% ✓; CV A 0.54% /
  B 1.02%; wall pair-1 +8% is the known first-run boost anomaly,
  pairs 2–3 wall +0.3/+0.95% — disclosed in exp README). Golden reps
  CV 1.52%; scan≈86 + pack≈29 worker-ms p50 (÷4 ≈ fanout wall p50);
  7 windows, peak in windows 5–6; illustrative 5 s ratios 2.10× bytes
  / 2.33–3.24× fanout (E1.5-sufficient).
- `cpu_bench.sh` carries the 22 new scalars and migrates existing CSV
  headers in place (old rows backfilled `""`, values preserved).
  `cargo test --release` 66 pass (8 new metrics tests incl. all
  plan/#55 vectors); file limits OK (metrics.rs 490L); PR-size 360.
  Details: `research/experiments/0030-e1-2-window-metrics/README.md`.
  Rollback: revert PR. Next: E1.5 golden M0 can freeze 5 s anchors.

## 2026-12-16 — E1.5 golden M0 baseline (#33, exp 0031): KEPT — M0 FROZEN (evidence-only)
- Engine manifest verified BEFORE benchmarking: `crates/common/src/**` +
  `crates/server/src/**` 43/43 files and `crates/common/Cargo.toml`
  byte-identical to v3 `37d1723` submission mirror (combined SHA-256
  `03e3a923…b7d`); harness diffs (`[[example]]` test registrations, root
  `crates/bot` member) hashed/recorded separately in exp `meta.txt`/`meta.json`
  — harness metadata, not engine divergence. Renumbered: planned 0026 is
  E0.1's, so M0 is **0031**.
- M0 (20k converge 700t, warmup 40, seed 42, archipelago, cores 0–3, native,
  powersave; primary = warm back-to-back attempt 2): `total_tick_ms_p50`
  **29.97 ms CV 1.07%**, fanout p50 28.58 / p99 45.78, peak-5s fanout anchor
  **82.78 ms** (median of 67.52/88.33/82.78; peak-window-mean 39.02 ms),
  peak **207,620 B/p/s** deterministic, late median **7** (max/window 4),
  scan 83.37 / pack 28.36 worker-ms p50 (send 0 placeholder), RSS 630 MiB,
  allocs 9/tick (separate count-allocs sample). Closed-window ratios
  (trailing flush excluded, median-of-reps): **bytes 1.848×, fanout 2.840×**
  (gates 1.6/1.25 ✓; scalar-incl-trailing sensitivity 2.103×/3.000×).
  Per-rep peak-fanout CV is 13.55% (single-tick-max statistic, cf. exp 0030)
  — disclosed in the README; M0 freezes the median + the stable
  peak-window-mean anchor, later leaves gate on ABBA paired medians.
- Closure: 19k converge ratios 1.833×/2.497× (CV 2.11%); 22k transit CV 2.88%,
  22k steady primary CV 0.79% (attempt 3 after marginal 4.44%); 19k/20k
  steady+transit primaries CV 0.03–2.14%. All attempts retained (CSV exp 0031:
  39 fanout + 9 TX rows; first-run boost att1 CV 11.82% and late thermal-drift
  att3 disclosed, none silently discarded).
- TX: frozen baseline cited from #65 rows (identical `bench_tx` code;
  steady 67.6 ms CV 0.16%, peak 84.9 ms CV 4.71%); fresh 0031 reruns retained
  (steady send-bimodal CV 6.6% both attempts, peak CV 0.68%; segment/byte/
  syscall/dropped counts identical every rep).
- 0 code LOC. Details: `research/experiments/0031-v4-bench-baseline/README.md`
  (+`meta.txt`/`meta.json`). Rollback: revert PR (M0 unfrozen, E2+ blocked again).
  Next: E2 bounded TX pipeline gates against frozen M0 (≤0.85×M0).

## 2026-12-16 — E1.5 M0 CodeRabbit round-1 correction (PR #67, exp 0031): KEPT (corrected)
- Major fixed: peak anchors/ratios redefined on closed-window **mean**
  aggregates (plan rationale: single tick must not pass while 5 s average
  flat); fresh confirmation set (attempt 4, warmup-led, powersave, CVs:
  tot50 0.59%, peak-mean fanout 0.40%, peak-mean bytes 0.31%) is the
  corrected primary. Corrected M0: tot50 30.046 ms, peak-window mean
  fanout **38.8431 ms**, peak-window mean bytes **186,037 B/p/s**, late
  anchor **8 closed-window total / 5 per-window max**, ratios **1.656×
  bytes / 1.334× fanout**. Single-tick peak (86.31 ms, CV 23.6%) demoted
  to diagnostic. Attempt 2 (39.02 ms peak-mean, CV 1.50%) retained as
  sensitivity — mean anchors agree within 0.5%. Supersedes the frozen
  values in the entry above; raw artifacts unedited, attempt-4 CSV rows
  appended (exp 0031 now 42 fanout + 9 TX rows).
- Minors fixed: manifest framing text (no trailing NUL after final
  `crates/common/Cargo.toml` record; digest unchanged), `meta.json`
  peak-window-mean fields recomputed as max-closed-window-mean, TX
  `--profile` command as explicit loop, A/B-pair checklist explicit N/A
  waiver (evidence-only baseline; recorded in exp README + on #33),
  late anchor = closed-window sum, SESSION gate typo ≤0.85×M1→×M0.
  Details: exp 0031 README `Correction (CodeRabbit round 1)`.
  Rollback: revert PR. Next: E2 gates against corrected M0 (≤0.85×M0).

## 2026-12-16 — E2.2 bounded per-port TxBlock queue module (#35, exp 0033): KEPT (unwired)
- New std-only `crates/server/src/udp/txqueue.rs` (492L incl. 6 tests) +
  `#[allow(dead_code)] mod txqueue;` in `udp/mod.rs`; nothing wired,
  inline TX/defaults unchanged, zero new deps. Bounds: block ≤56,000 B
  (40×1400), ≤8 queued/port ⇒ ≤448,000 B queued/port (437.5 KiB, plan
  256–512 KiB window), ≤12 total blocks/port; 16 ports ≤7.17 MB queued /
  ≤10.75 MB pool capacity. `try_push` returns block on
  `Full`/`TooLarge`/`Invalid` (never alloc-grow); recycle clears
  addr/len/segs and restores capacity ≤ cap; per-port mutex, MPMC
  producers → single consumer, stats (depth/high-water/enqueued/
  dequeued/recycled/backpressure/oversized/invalid/pool-exhausted).
- Tests: `cargo test --release` 74 pass (68+6: FIFO/stats, full
  backpressure recovers block, oversized/invalid, pool cap + recycle
  reset, default bounds, 4-producer→1-consumer per-producer order);
  clippy clean on module; file limits OK; PR size 495 ≤500.
- Neutrality (preparatory exception, no win claimed): `bench_fanout`
  baseline (`2363ca6`) vs candidate (`a7a0fd2`) binaries **byte-identical**
  (SHA-256 `80d612b2…cb0`) ⇒ 0% unwired overhead ≤2%. 18 A/B rows
  (20k converge ×200, warmup 40, powersave, interleaved) in exp 0033 /
  `cpu_results.csv`: sets 2–3 medians +0.27%/−0.21%; CVs invalid under
  concurrent #34 `bench_tx` on the shared host (observed PIDs, waited +
  rechecked per protocol) — all attempts retained, disclosed. Oracle/
  tide-bot N/A: unwired + identical binary, no behaviour surface.
  Numbered 0033 (0032 expected by concurrent #34).
  Details: `research/experiments/0033-v4-txqueue/README.md`.
  Rollback: revert PR (behaviour-neutral). Next: E2.3 enqueue wiring
  (default off), E2.4 claims the gain vs M0.

## 2026-12-16 — E2.1 socket-level UDP_SEGMENT GSO (#34, exp 0032): REJECTED (evidence-only)
- Candidate built on `2363ca6`: new `udp/gso.rs` (`setsockopt(SOL_UDP,
  UDP_SEGMENT, 1400)` as 4-byte `int` — 2-byte is EINVAL, unlike the
  `u16` cmsg; `getsockopt` readback verified), per-socket registry +
  cmsg fallback (`TIDE_GSO=cmsg` rollback knob), `tx.rs` skips cmsg
  when active, `bench_tx --gso cmsg|socket|auto` (default cmsg).
  218 code LOC; `session.rs` 499/500 via helper extraction.
- Kernel probe (6.14): option accepted, v4/v6 segmentation identical
  to cmsg (`[1400,1400,200]`, boundaries exact). Candidate tests:
  lib 25 + bench_tx 4 pass incl. socket-GSO byte-identical delivery.
- CPU gate (20k steady, batch 32, seed 42, core 0, powersave,
  `cpu_ab.sh` 3 ABBA blocks = 6 pairs): `send_tick_ms_p50` median
  62.989 → 62.182 ms = **−1.28%** (all 6 pairs improved, −1.0…−2.0%),
  sys CPU −1.30%, guard tick −1.07%, syscalls identical (62,500),
  bytes/segments/dropped identical every rep. Runner INCONCLUSIVE on
  CV (18% vs 5%: pair 1 both sides in the host's ~92 ms slow-send
  regime vs ~62 ms elsewhere — known bimodality, exps 0027/0031);
  gate fails on magnitude (≪5%) regardless. Peak pilot ~−1%
  (pair 1 regime-switch invalid, disclosed).
- Verdict: **rejected** per pre-registered gate — real ~1% effect,
  below the 5% bar. Candidate code reverted on-branch; evidence-only
  PR (0 code LOC): exp 0032 README + INDEX/SESSION + 16 CSV rows
  (`bench_tx-gso32-*`). Final tree: `cargo test --release` 68 pass,
  file-limits OK, `crates/` identical to origin/main. Rollback:
  none needed (nothing merged); revive only by re-gating the
  described 218-LOC candidate in a staging-dominated design.

## 2026-12-16 — E2.3 sender-mode fanout enqueue, local drain stub (#36, exp 0034): KEPT (default inline)
- `--tx-mode inline|sender` (default inline) in `main.rs`, `bench_fanout` and
  `cpu_bench.sh` passthrough; new `udp/txmode.rs` (mode + bounded per-port queues
  + enqueue/backpressure counters); `udp/tx.rs` sender branch (pack exactly as
  inline, then enqueue; no kernel send on workers) + `drain_local` (game-thread
  stub, batched sendmmsg); `game/fanout.rs` skips the `flush_workers` broadcast
  barrier in sender mode. Reliable `sent_tick`/resend, `MAX_BACKLOG` slow-kick
  precheck, per-client/port FIFO unchanged; inline path/default untouched.
- Bounds: 32 queued x 56,000 B and 40 blocks/port; 16 ports <=27.3 MiB queued /
  <=34.2 MiB pool, lazily allocated; `Full` -> explicit dropped_blocks/bytes
  counter + recycle, never blocks or grows.
- Gate (preparatory neutrality, locked ABBA x3 = 6 pairs, 20k converge 700
  ticks/warmup 40, taskset 0-3, native release, seed 42, openwater terrain,
  powersave, CV 3.50/2.41% valid): total_tick p50 39.383 -> 36.551 ms
  (**-7.19%**, 5/6 pairs; runner PASS), p99 78.808 -> 77.428 (**-1.75%**; runner
  NO-WIN only on the win-hunting sign rule 3/6<4, median inside the <=2% gate),
  guard p50 pass; bytes/dgrams/neighbours EXACTLY identical (drift 0); RSS
  640 -> 59 MiB. No win claimed: the p50 delta is a stub artifact (one spare per
  worker vs per-slot buffers, `pack_worker_ms_p50` -31.8%); E2.4 claims the
  send-path win.
- Pilot (pre-fix, disclosed): +11.6% p50, RSS 1.63 GB — the buffer swap pinned
  one 56 KB block buffer per viewer slot; fixed with one spare/worker and a
  32-entry production spare cap.
- Tests: `cargo test --release` 80 pass (new: FIFO across ticks + explicit
  backpressure, packed-bytes identity via local drain, resend
  stamp/defer/re-stamp/ack, backlog kick, default-inline parsing); clippy clean
  on touched files; file limits OK; PR 500 code LOC.
- Conformance: inline tidepool **25/25**, inline openwater **24/24 applicable**
  (no locked layers there), sender-mode openwater **24/24** CONFORMANT;
  oracle 0 violations in `cargo test`.
- Rollback: inline is the default and sender is opt-in; revert the PR otherwise.

## 2026-12-17 — Bench v2 plan published (Epic #79, leaves #80–#90)
- New plan: `research/plans/07-bench-v2/README.md` + `01-architecture.md`,
  `02-workload-and-calibration.md`, `03-cli-ux-and-profiles.md`,
  `04-execution-gates.md`; GitHub Epic #79 with leaf issues #80–#90.
- Audit basis: old `bench_fanout` pack mode duplicates scheduler/work_units,
  omits session/`send_tick`/Tx/`flush_workers`/kernel send, models late ticks
  offline (8 vs official 63/5 s), single seed/synthetic over-concentration,
  local 4-core powersave vs official 8-vCPU+loadgen; `bench_tx` duplicates send
  staging; local loopback shares 2+2 cores. Result: only shared hot-path CPU/
  invariants are legitimate local hard gates; TX/sender/topology needs
  full-send + matched-budget/target-like or official evidence.
- New benchmark goals: production single source of truth (shared fanout/TX),
  pack + real full-send loopback UDP/GSO modes, schema v3, topology/core-budget
  metrics, multi-seed/multi-period + realistic timed input/session workload,
  server-log calibration comparator, paced real-wall late validation, and fast
  UX profiles (smoke ≤5 s, quick ≤60 s, default A/B ≤5 min, no default >15 min).
- No benchmark code in this plan PR; each leaf gated ≤500 code LOC/files ≤500,
  CodeRabbit/CI/evidence/rollback policy. Historical `bench_fanout`/`bench_tx`
  M0 evidence preserved; old pack-mode E2/E3.2 conclusions marked provisional
  pending Bench v2 re-gate.

## 2026-12-17 — Bench v2 B1: shared production fanout core (#80, exp 0045)
- `game/fanout.rs`: extracted pure LPT `build_work_units` (dense-first,
  ≤64-viewer units), a generic per-viewer `FanSink` seam with monomorphized
  `ProdSink` (exact production UDP `send_tick` and TCP outbox/slow-kick
  hand-off), and `fanout_with_sink` keeping the exact Rayon atomic-cursor
  schedule; `World::fanout` remains the production entry and still calls
  `flush_workers` for UDP. `bench`-gated hook + re-exports only (no bench mode;
  B2/B4 build pack/full-send sinks on it).
- Tests: work-unit 1/63/64/65/500 viewers (dense-first, gap-free, deterministic,
  all ≤64; equal-size tie case asserts coverage/size multisets since tie order is
  unspecified); deterministic fixture parity for real `ProdSink` UDP (packed
  datagrams, queued frames, stats, return total, events clear) and TCP outbox/
  slow-kick/segments/return/residual vs the sequential/old hand-off. `cargo test
  --release` all green (server lib 33), oracle 0 violations, clippy no new
  warnings, file limits OK, PR 497 code LOC.
- Correction (round-1 review): B1 tests now live in `game/fanout_tests.rs`
  (tests.rs 267, fanout_tests 270); the UDP parity test drives real `Peer::Udp`
  sessions through `ProdSink`, and the TCP test pre-seeds the backlog boundary.
- Conformance both terrains CONFORMANT (Tidepool 25/25 checks; Openwater 24/24
  applicable on its 2-layer terrain), 0 violations. Loopback `ab-hold`: 6000
  VOID (bot-saturated), 5000 validity-edge/VOID, 3000 ABBA n=8/side fanout
  −0.75% / peak −1.12% but CV 8–9% (invalid for a strict perf claim, disclosed;
  no systematic regression). Rollback: revert the PR.

## 2026-12-17 — Bench v2 B2: fast pack mode + schema v3 + smoke/quick (#81, exp 0047)
- New `crates/server/examples/bench_v2/` (main/cli/sink/metrics, all ≤500 lines)
  runs pack mode through the B1 production `fanout_with_sink` core (exact
  ≤64-viewer work units) with a sink over the production `Packer`; no scheduler
  or packer copy. Workload and percentile/window/RSS helpers are shared with the
  historical `bench_fanout` modules by path include (no copy), so parity is
  apples-to-apples. `smoke` (2k×100) and `quick` (20k×120 converge screening)
  profiles, schema-v3 JSON envelope with host/gate-scope/workload/phase/payload-
  vs-wire/control fields, concise human output.
- Exact legacy content parity at 2k×30 seed 42 on steady/transit/mixed/converge:
  wire bytes, dgrams, neighbors, enters/leaves bit-identical; payload matches
  `wire − 28·dgrams` within 1e-5 (legacy reports wire only).
- Runtime: smoke 0.26–0.29 s; quick 4.2–4.9 s (caps 5 s / 45–60 s). Content CV
  0.00% across reps; timing CV 24% quick / 4% smoke on this powersave host (bimodal; screening only).
- `cargo test --release --features bench` green (bench_v2 12 tests incl. schema
  fixture/CLI), clippy no new warnings, file limits OK. Conformance both terrains
  CONFORMANT (Tidepool 25/25, Openwater 24/24 applicable, 0 violations).
  No CSV rows (legacy header; B11 owns schema-v3 CSV mapping). Rollback: revert
  the leaf.

## 2026-12-21 — Bench v2 B2 review follow-up (#105, exp 0047)
- Honesty fixes in `bench_v2`: pack mode emits `fanout_full_ms_*`,
  `flush_worker_ms_*` and `send_worker_ms_*` as `null` (unmeasured; only
  full-send/B4 populates them). The downstream B9 comparator (separate stack
  leaf, not in this PR) must keep accepting null/missing as unmeasured.
- `valid` is completion/content validity; `timing_cv` (per-tick total) and
  `timing_valid` (`<=5%`) are separate. `build_flags` is the compile-time
  `RUSTFLAGS` (`option_env!`), not the runtime env.
- Production `Packer` truncation is no longer dropped: sink tracks
  `truncated`/`truncated_rel`, JSON exposes `pack_truncated`/
  `pack_truncated_rel` (and `drops` = sum), and any non-zero value sets
  `status:"invalid"`, `valid:false`, `invalid_reason:"pack_truncated:N"`.
- Scope completion: 1 s stderr progress cadence; `--out` documented as the
  per-rep raw JSON path (raw dirs gitignored); `--compare LEGACY_JSON` reads old
  `bench_fanout` JSON and prints PASS/DIFF per shared content field (verified
  all-PASS on a fresh steady run).
- `quick` is 20k×120 and explicitly labelled `screening_window:"transit"`:
  120 ticks after the jump is not settled convergence. A 700-tick convergence
  window measured 38.2 / 54.6 / 70.8 s (3 reps); the worst rep exceeds the 60 s
  quick cap, so it was not adopted.
- Timing correction: README/INDEX previously said smoke 0.13–0.14 s / quick
  3.28–5.57 s, SESSION said 0.26–0.29 s / 4.2–4.9 s. The raw JSONs are
  gitignored and no longer present, so the rep coverage cannot be verified;
  both were samples of the same 120-tick workload on a bimodal host. Fresh
  host-locked 3-rep runs: smoke 0.26–0.38 s, quick 7.10–8.78 s. Both supersede
  the old ranges; no old artifact was edited.
- `cargo test --release` and `--features bench` green (bench_v2 13 tests),
  clippy no new `bench_v2` warnings, file limits OK, PR 499 code LOC vs the B1
  base. Content CV 0.00%; timing CV 20–55% (`timing_valid=false`, disclosed).

## 2026-12-17 — Bench v2 B3 (0046, #82): share production TX send staging
- One send-staging implementation in `crates/server/src/udp/tx.rs`
  (`SendScratch`/`stage_addr`/`send_batch`, now counting `sendmmsg` calls).
  Production `Tx::flush_one`/`flush_workers` call `send_batch` directly;
  `bench_tx` reaches the same function through the `bench`-feature-gated
  `udp::send_packed_batch` wrapper (the example declares
  `required-features = ["bench"]`). Duplicate `examples/bench_tx/send.rs`
  deleted; its loopback byte-identity test moved to `bench_tx/main.rs` and
  now exercises the production implementation.
- Neutrality A/B, 20k steady ×3 interleaved, host-locked, powersave:
  counters byte-identical every run (62,500 syscalls, 6,162,891 segments,
  7,307,954,308 B attempted=sent, 0 dropped); tick p50 median −0.54%
  (CV 0.52/1.05%), send_tick p50 −0.48%, RSS 378.5 MiB. Absolute tick
  times (~108 ms) sit above historical M0 rows (~68–70 ms) on the current
  slower host; same-session ratio is the signal.
- `cargo test --release` all default suites pass; `cargo test --release
  --features bench` adds bench_tx 3 (incl. moved byte test), and CI now runs
  that bench-example test explicitly in ci.yml/fork-ci.yml. Clippy no new
  warnings in touched files, `tide-bot --mode check` CONFORMANT both
  terrains, file limits OK.
- Non-Linux compile path cross-checked for `x86_64-pc-windows-gnu` (lib, with
  and without `--features bench`): the `send_to` fallback and the gated bench
  wrapper compile; runtime non-Linux behavior is not exercised.
- Verdict: **kept** (exact refactor, no win claimed). Rollback: revert PR.

## 2026-12-17 — Bench v2 B4a: loopback/session/TX hooks (#94, exp 0050)
- Bench-only `udp/bench_support.rs`: installs loopback port sockets into the
  production `SOCKETS` table without RX threads, records actual
  `SO_SNDBUF`/`SO_RCVBUF` via `getsockopt` (clamped to 425,984 B on this host),
  builds synthetic production `Session`s and exposes ack/queue helpers. Tx
  gains bench-gated staging counters and session/pack/queue phase timers
  (pack includes reliable packing; queue excludes inline send).
  `SOCK_BUF`/`set_buffers` are shared with the bench hooks and
  `SessState::prune_acked` is the one ack-prune/recycle path. Default startup
  is unchanged (`udp::start` keeps best-effort `setsockopt`; bench-only
  helpers return `io::Result`).
- Reliable/ack fixtures green: lock/enqueue, suppression inside
  `RESEND_TICKS`, resend at `RESEND_TICKS`, shared ack prune/recycle
  (`spare_rel` cap 8) plus `recv_next` advance, no re-pack, no false
  slow-kick, exact loopback datagram count via `flush_workers`, 0 tx drops.
  The loopback fixture lives in `tests/bench_support.rs` (own process) because
  `install_ports` fills the global `SOCKETS`; the `on_datagram` fixture stays
  in the lib.
- `cargo test --release --features bench` 34 lib + 1 integration bench test
  (oracle 0) and default `cargo test --release` 33 green; clippy no new
  warnings in touched files; file limits OK; CI runs the bench feature tests;
  check CONFORMANT both terrains. Rollback: revert PR.

## 2026-12-17 — Bench v2 B4b: full-send metrics/schema fields (#95, exp 0051)
- `bench_v2/metrics.rs` gains the full-send reporting surface: `Full` field
  group and schema-v3 keys for phase attribution (scan/pack/queue/session/
  flush/send/barrier), `fanout_full_ms_*`, `flush_worker_ms_*`, `barrier_ms_*`,
  send calls/messages/segments/attempted/sent/dropped/errors, payload-vs-wire,
  socket/sink and validity diagnostics. One-line `full: None` placeholder in
  `main.rs` keeps pack mode unchanged (send fields 0, `gate_scope=pack-local`).
- Parsed pack/full field-mapping, invalid-reason, topology and mode fixtures
  green; bench_v2 18 tests pass (after rebasing onto main's pack tests); pack
  smoke 2k×30 content identical to the B2
  reference. Production untouched (example-only), so server conformance/oracle
  checks are N/A. Rollback: revert PR.

## 2026-12-17 — Bench v2 B4c: inline-send loopback mode (#96, exp 0052)
- `bench_v2 --mode inline-send` on top of B4a hooks and B4b fields: CLI
  mode/ports/profile caps (no silent pack fallback), 16 production loopback
  port sockets, drained discard sink, per-slot production `Session`s,
  `FullSendSink` through production `send_tick`/Tx inline queue, tick-end
  `flush_workers` barrier, phase/wall timing and real send/drop stats.
- Exact pack-vs-full parity on smoke 2k×30 and quick 20k×60 (payload
  5,981,119,200 B, 5,038,809 segments, neighbors/enters/leaves identical);
  quick full 6.15/6.52/8.03 s (cap 60 s, fanout CV 27.1%; host-locked sets
  range 1.76-36.5%, screening only), smoke 0.85 s (cap 5 s); 0 sender drops/
  errors/slow-kicks/truncation; `flush_worker_ms` p50 1.59 ms with
  `send_max_worker_ms` 1.50 ms → barrier join wait 0.06 ms; socket buffers
  clamped to 425,984 B. One drained sink per port still discards 20–21% at
  quick scale, so quick reports status=invalid (smoke 0 missing, valid);
  delivered ratio/surplus disclosed.
- cargo tests bench (lib 33 incl. fixture + oracle 0, bench_v2 20) and default
  green; the parity/determinism/phase test is split to follow-up #115
  (PR #116); clippy no new warnings; file limits OK; conformance inherited from
  B4a (production code identical). Stacked on B4a/B4b; PR held until
  predecessors merge. Rollback: revert PR (inline-send opt-in).
  (Corrects the pre-fix 8.21 s / CV 3.38% / smoke 0.19 s / flush 2.31 ms /
  bench_v2 14 entries; latest host-locked set quoted above.)

## 2026-12-17 — Bench v2 B7 (#86, exp 0054): seed sets + multi-period hold
- `bench_v2` seed sets are explicit and recorded (`seed_manifest`): official v3
  `684978865`, regression `42/567781045/1337/987654321`, reproducible `random`
  (`--random-root`), numeric tokens; `--seed` remains one deterministic run.
  quick/smoke default stays the named screening seed 42; standard defaults to
  official-v3. Multi-seed runs one isolated child process per seed and wraps the
  schema-v3 envelopes (same seed list for A/B pairing).
- New `hold`/`multi` scenario: `--periods P` (2..8) × `--period-ticks`
  (default 1200 = 60 s at 20 Hz) with a converge jump at each period start,
  `--converge-window` steady/converge split (default 300 clamped; 0 = none) and
  a per-period JSON breakdown (hold only; windows, fanout/payload means+peaks,
  phases, late). quick/smoke and >2 periods or >1 seed require `--allow-long`.
  `hold` owns the hotspot schedule (mirror sync skipped, `big_k` pinned), so
  the production 1200-tick schedule cannot add jumps inside a period.
- Runs (host locked, powersave): smoke 0.15 s; quick 20k×120 3.44 s (cap 45 s);
  hold-smoke 2×100 0.24 s; hold 500 players 2×1200 0.83 s and 2×2400 1.67 s;
  multi-seed smoke 0.29 s. Fixed-seed content bytes/neighbours identical across
  repeats, seed order and direct-vs-wrapper; legacy scenarios still run.
- 38 bench_v2 tests (28 owned + 10 shared) + all release tests green; clippy
  no bench_v2 warning; file limits OK; **499 changed code LOC vs origin/main**
  (≤500). Correction: earlier 428 LOC / 19 tests (B4c), 498/26 and 500/27
  (B5 branch) were stale or mixed-base and are superseded by 499/38 against
  `origin/main`. No engine change.
  Evidence: `research/experiments/0054-benchv2-b7-seeds/`. PR #110 (base `main`).

## 2026-12-17 — Bench v2 B8 (#87, exp 0055): realistic timed workload + reliable/ack
- New `bench_v2/workload.rs` with two selectable versions: legacy
  `b2-legacy-workload-v1` and realistic `b8-realistic-v1`. Realistic User
  clients emit MOVE/USE/CAST/HOOK/FIGHT_END/CHAT/town messages through the real
  production `handle` dispatch (bench-gated `bench_drain_msgs` hook) inside the
  timed tick; Swarmers flow to the hotspot over a BFS `tide::map::Field`, and
  Wanderers roam 32 shared waypoint `Field`s (repicking on arrival) instead of
  straight vectors. Rates live in one documented `Rates` table (bot-code
  sources where they exist, approximations otherwise).
- Full-send sessions run a deterministic delayed cumulative ack policy: each
  viewer acks `seq < next_seq` as sampled `age` ticks earlier (default 1..5 ≤
  RESEND_TICKS) via production-equivalent `ack_upto`, so late acks still prune
  after resends, and peak queued bytes are recorded. Schema v3 reports
  `reliable_depth_max`, `reliable_resends`, `reliable_queued_bytes_max`,
  ingress counts (including accepted/rejected), input p50 and an
  order-sensitive `workload_fingerprint`; `workload_version` is no longer
  hardcoded and the multi-seed aggregate carries the workload metadata.
  `--workload realistic|legacy` selects the path.
- `ingress_input_ms_p50` times only the production handler drain; generation is
  loadgen and is excluded from `total_tick_ms`, which folds the drain in once.
  `sim_ms` starts after the drain; `observe`/ack run after `t2` and are excluded
  from both fanout and total. Fishing phases follow server
  `F_CAST_OK`/`F_BITE`/`F_FIGHT`/outcome events instead of open-loop timers;
  Tester USE/LAYER probes are routed through the same production handler as
  User actions at documented `Rates`. Reliable stats are sampled before the
  ack so the post-send peak is recorded, while due resends are counted after
  the ack but before fanout's pack-cap/slow-kick filtering.
- Runs (host locked, powersave, load ~5): smoke pack 0.2 s; quick pack 9.3 s
  (cap 45–60 s) vs legacy 4.0 s; smoke inline 0.3 s (depth 5, resends 3,097);
  quick inline 12.2 s (cap 60 s) with depth 18, 21,162 queued B, 83,563 resend
  events, 0 slow-kicks/0 tx drops. Content is deterministic: smoke
  payload/segments/neighbours/fingerprint (`f42f171c80e5596e`) identical
  across repeats (realistic quick payload 19.21 GB vs legacy 13.78 GB, +39.4%).
  Inline quick is **screening-only**: its timing CV ≈13–17% is above the 5%
  powersave bar.
- cargo tests default and `--features bench` green (bench_v2 45, server lib 34
  with bench / 33 default, oracle 0); clippy no bench_v2 warning; file limits
  OK; **484 changed code LOC** vs main (≤500); CONFORMANT both terrains. No
  production rule change (hook is bench-only). Evidence:
  `research/experiments/0055-benchv2-b8-workload/`. Rebased on main 45fab63
  (B7 merged as #110); replacement PR for closed #111, base main.
## 2026-12-21 — Bench v2 B9 comparator v3 (#88, exp 0048): KEPT tooling, Closes #88 (B7/B8 merged)
- New `research/bench/compare_bench_log.py` (461 lines) + fixture runner
  `research/bench/compare_bench_log_selftest.py` (38 lines), 499 code LOC
  total: stdlib parser/comparator for official 5 s server lines and bench
  schema v3 JSON (seeds/periods, closed `window5s_*` arrays, multi-file/dir/
  glob, every JSON-object log line), normalized table/JSON with support flags
  (pack-only fanout unmatched, wire official-missing, modeled late, relative
  sim/grid/phases), and plan §4.3 tolerance checks.
- Round-3 fixes: a SKIP no longer yields overall PASS (`--allow-unmatched`
  pack-only is WARN/exit 2); `worst_fanout_ms` is comparable only from
  `total_tick_ms_max` on a full-send run (pack-only is unmatched, absent is
  missing, fanout-phase max is relative); `closed_count=0` is authoritative;
  zero-sum phase shares are guarded; sim/grid is relative only when present;
  JSON is written before the verdict is printed so process exit and report
  agree; self-test moved to the sibling runner.
- Round-1 v2 fixes: zero-match dirs/globs and empty bench files are input
  errors (fail closed, no tolerance PASS from silence); duplicate inputs are
  deduped; over-long tick numbers and wrong-typed closed-window metadata are
  handled without crashing or silently including a partial window; late
  `per_window_max` prefers the closed-window array; all-invalid runs report
  `worst` support; the runner cleans up in `finally` and can read back the JSON
  file; the test runner is imported lazily; the case matrix is compact JSON
  data (repo size gate counts code extensions only).
- Round-2 v2 fixes: removed the `spins` fallback (no fabricated
  `late_ticks_total=0`); `num` also rejects `OverflowError`; malformed
  JSON-object log lines are counted in `bad_lines` and become input errors;
  non-v3 `schema` warns; the self-test spec is validated (non-empty, known
  keys) instead of passing vacuously; B2-real assertions pin steady/phase
  numerics, `contains` tokens target values, the README wire caveat is
  corrected, latin-1 invalid-byte setup is documented, and the B2 smoke
  artifact is pretty-printed.
- Real B2 artifact: merged main `4c83733` `bench_v2` smoke (2000 players, 100
  ticks, pack, 4 cores) committed as
  `research/bench/testdata/bench/b2-real-smoke.json`; B7 (#86) was unmerged at
  review time, but B7/B8 are now merged on main, so this PR closes #88
  (full-send/real-bot fields still need a real artifact).
- Round-3 v3 fixes (this branch): server float tokens go through `num` (no
  `inf`), int counters are capped at u64 (no median overflow), and `json.loads`
  `ValueError` (>4300-digit ints) fails closed; phase shares use positive
  values only; payload uses the run avg/peak scalars (window bytes feed wire
  only) and late scalars are not used when a closed-window array exists but is
  empty; existing inputs dedup by canonical path; the runner
  fails one case on a missing JSON output. New fixtures pin a 400-digit fanout
  token, an over-long tick, a 5000-digit JSON int, bad closed-window metadata,
  mixed-sign phases, schema-v3 no-warning and canonical dedup.
- Pre-PR review fixes: arithmetic results are finite-checked (`med` rejects a
  non-finite median, `ratio`/offset guard overflow, `rnd` maps non-finite to
  null) with a two-huge-token fixture; the runner supports `not_contains`, so
  schema-v3 warning absence is pinned directly; README wire/payload wording
  corrected (wire 14010.2471 > payload 13313.3859 in the real B2 artifact).
- Self-test 50/50 (see README for the full list); baseline M0 29.1/38.84 ms
  window fanout vs official fixture 36.55/47.3 (−7.45/−8.46), ratios
  1.334/1.656 vs 1.294/1.827, peak payload 186k vs 105.8k B/p/s (+75.8%), late
  8 vs 75 (plan 213). Verdict: ratios calibrated, absolutes NOT official.
- No `research/cpu_results.csv` rows (no CPU benchmark). No Rust touched →
  cargo/clippy/oracle N/A. `check_file_limits` OK; `check_pr_size` 499 ≤500.
  Details: `research/experiments/0048-benchv2-b9-comparator/README.md`.

## 2026-12-17 — Bench v2 B10: paced real-wall mode + model-vs-real late (#89, exp 0056)
- Extracted the production absolute-deadline schedule into `game/pacing.rs`
  (`TickPacer`: `next += 50 ms`, late/rebase counters); the tick loop keeps the
  `clock_nanosleep` helpers and uses the pacer, so production behavior is
  unchanged. `bench_v2 --pace`/`--profile paced` runs full-send under the same
  pacer for 120 ticks (90 s wall guard) and records real tick wall, late/rebase
  and real-elapsed 5 s windows beside the offline `model_late_windows` model,
  with difference/offset fields (schema v3) and human output.
- Vectors unchanged (`[55,46]→2`, `[40,20,15,60]→1`, `[10,60]→1`,
  `[99×40,60]→[0,1]`, `[100×40,99×40,60,40]→[0,1,1]`), asserted both on the
  production pacer and against the bench model.
- Paced rep (20k×120, host locked, powersave): 24.2 s; real late 120 exactly
  equals model 120 (Δ 0), window late Δ `[0,0,0,0,0]`, peak fanout Δ 0.000 ms,
  elapsed offset +0.24 ms; 108 rebases flagged `pace_valid=false`. `--pace`
  smoke 1.5 s is the on-time path (0 late/rebase, tick p50 49.997 ms), flagged
  only for host noise (pre-run load1 8.95 > 4 cores). Conformance Tidepool
  25/25 + Openwater 24/24.
- All release tests green (`--features bench` too); file limits OK; **497
  changed code LOC** vs the B8 parent after rebase (≤500). Earlier 10k rows
  and their +8/+12/+20 ms offsets were teardown-inclusive and are superseded
  by the pre-teardown clock above. Evidence:
  `research/experiments/0056-benchv2-b10-paced/`. After B9 merged, #113 auto-closed
  and the replacement PR is rebased on `main` (`38c235e`): **482 code LOC**,
  bench_v2 52 tests, file limits OK.

## 2026-12-22 — E3.5 exact per-viewer chat window (exp 0058): PASS locally (pack gate; not merged)
- Branch `feat/e3-5-chat-window-v2` (`3b058bd`, base `d226914`). Survey
  `window_chat` is now exact per-viewer `chat_in_view_window` (same ring rows,
  window and AOI predicate as `chat_introduced`), so a false value proves no
  candidate can be introduced and the LEAVE/PARTIAL/prev fast paths stay exact;
  the conservative path is kept when true. Unit + differential scan tests pin
  the invariant; oracle 0 violations. Earlier E3.5 grid-metadata try was a dead
  end (no code); this was a new hypothesis.
- Screening (20k×120 quick pack, 3 alternating reps, not a gate): total
  41.51→22.49 ms, scan 135.53→61.46 ms, deterministic output identical.
- ABBA gate (20k×700 converge pack realistic, seed 42, Archipelago, taskset
  0-3, powersave, 3 blocks/6 pairs vs `d226914`): total 47.09→26.05 ms
  (**−44.69%**), scan 153.66→72.88 (−52.57%), fanout 45.30→24.27 (−46.42%),
  peak-window mean fanout 46.93→25.67 (−45.30%), max 144.98→79.70 (−45.03%),
  late ticks 367.5→38.5 (−89.52%), pack flat (−0.33%), bytes/neighbours exact,
  RSS 57.6 MiB flat, CV 1.76/3.95% PASS, guard PASS, verdict PASS (exit 0).
  First attempt was INCONCLUSIVE (candidate CV 11.48% > 5%, short warmups).
- Caveats: local 4-core powersave, pack mode only, **not proven on official
  8-vCPU AWS**; conformance CI required before merge. 139 code LOC. Evidence:
  `research/experiments/0058-e3-5-chat-window/`.

## 0041 — e4-1-terrain-nav (E4.1 #46): terrain-aware converge flow

- New `crates/server/examples/bench_fanout/nav.rs` (200 lines): one
  `tide::map::Field` BFS per converge hotspot jump, seeded on the hotspot
  circle over `TerrainMap::restricted()`; per Swarmer deterministic descent
  (layer switch when strictly shorter, else lowest-distance legal
  4-neighbour, ties toward the target), 8-cell straight-leg lookahead bounded
  by `line_clear`, and a direct `unit_dir` fallback when unreachable. Movement
  stays production `step_terrain` at 5 u/tick.
- `--converge-nav direct|flow` (default `direct`, so M0 stays reproducible);
  `direct` keeps the old branch and RNG draws exactly. `steady`/`transit`/
  `mixed` untouched.
- Gate (20k converge, 700 ticks, warmup 40, seed 42, archipelago, pack,
  native, cores 0-3, powersave, interleaved under the host-wide flock):
  p50 CV **0.46% direct / 0.35% flow**; closed-window median ratios (M0
  definition) direct **1.9068x bytes / 1.4542x fanout**, flow **1.5101x /
  1.4486x**; runtime ~24-30 s per rep (<45 s); flow p50 25.223 ms = **-30.0%**
  vs direct 36.014 ms (no regression). Flow spreads arrivals, so its peak
  bytes anchor ~90.3k vs direct ~189.2k B/p/s.
- Preservation: direct 20k converge deterministic fields identical to the
  pre-change binary; `steady`/`transit`/`mixed` deterministic fields identical
  old vs new (only timing keys differ).
- Tests/checks: workspace `cargo test --release` 84 pass (14 bench_fanout
  incl. 4 new nav tests); clippy clean on touched files; file limits OK;
  PR size **252** code LOC (base `origin/feat/e2-3-enqueue`).
- Verdict **kept**. Default stays `direct`; E4.2/E4.3 use `flow`. Raw:
  `research/runs-cpu/0041/`; CSV exp `0041`; README
  `research/experiments/0041-e4-1-terrain-nav/`.
