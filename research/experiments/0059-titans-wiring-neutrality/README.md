# 0059 — G2-13 M4 (PR #256): Titans wiring fair-play audit, zero-added-Titans-extension-byte proof & V5.3 ABBA neutrality gate

**Status:** decided — neutrality gate **kept** (no production runtime change;
fair-play tests + evidence only)
**Source:** own issue #241 (`[G2-13]` M4) — wire the Tides of Titans extension
behind `TIDE_GAMEPLAY=titans` without regressing the V5.3 engine or fair-play
contract (`design/WIRING_PLAN.md` §6 M4).
**Bottleneck:** B1–B4 possible regression / extension leakage on bots-only and
mixed human+bot workloads (hot-path CPU and allocation pressure, not TX).

## Hypothesis
> Enabling `TIDE_GAMEPLAY=titans` with core-only bots emits 0 `S_TITANS`
> (`0xB1`) frames/bytes and 0 extra extension bytes (`>= 0xA0`) vs
> `TIDE_GAMEPLAY=tidepool` (byte-identical bot `events` and `bcast` buffers;
> pre-existing Tidepool baseline extension frames `S_WALLET`/`S_WORLD`/`S_FEED`
> unchanged), allocates 0 `TitansPlayer` structs, stays bounded in RSS/allocs
> under mixed human+bot load, stays `CONFORMANT` on both terrains, and holds
> `<= 2%` p50/p99 tick regression vs `TIDE_GAMEPLAY=tidepool` in paired ABBA
> `bench_fanout` runs.

## Independent variable
`TIDE_GAMEPLAY=tidepool` (control A) vs `TIDE_GAMEPLAY=titans` (treatment B) on
the identical release `bench_fanout` binary (same SHA-256). The flag is read by
`World::new_seeded` (`crates/server/src/game/mod.rs:74`); no production code is
changed between A and B. Production runtime code is untouched by this
experiment.

## Held constant
Host: 4 vCPU local box, CPU governor `powersave` (all runs recorded `powersave`);
`RUSTFLAGS="-C target-cpu=native"`; binary SHA-256
`88e3577ba87114f4b6746a583eaf149cb09f8be2b18dc7706f8e0923077973b3`
(ABBA build, no `count-allocs`), `0610a033dd801038a455f1d9534474804ae71d53d63f6566ae2b9b2f7c9677ad`
(`--features count-allocs` sample build); pinned `taskset -c 0-3`;
`players=20000`, `workers=4`,
`terrain=submissions/openwater-zeusse-neumbi/terrain.txt`, `seed=42`,
`ticks=700`, `warmup=40`, `scenario=steady`, `mode=pack`, `tx-mode=inline`,
`--json`; host-wide `flock /tmp/opencode/mmo-cpu-bench.lock`. Conformance:
`HOTSPOT_SEED=42`, `data/archipelago_terrain.txt` and `--terrain none`.
Raw per-rep JSON/logs under `research/runs-cpu/0059/` (gitignored).

## Acceptance criteria (pre-registered before running)
1. **ABBA neutrality:** at least 3 interleaved ABBA pairs (`A B B A A B`),
   `total_tick_ms_p50` and `total_tick_ms_p99` median regression `<= 2%` vs A;
   `cpu_verdict.py` CV valid (`< 3%` performance, `< 5%` powersave);
   `avg_bytes_per_player_s` and `avg_neighbors` delta exactly `0.000%`.
2. **Alloc neutrality:** `count-allocs` sample on the identical workload shows
   matching `allocs_per_tick` / `alloc_bytes_per_tick` for A and B (0
   `TitansPlayer` allocations on bots-only).
3. **Fair-play audit (Rust tests):** bots-only emits 0 `S_TITANS` (`0xB1`)
   frames/bytes and 0 extra extension bytes (`>= 0xA0`) vs
   `TIDE_GAMEPLAY=tidepool` (byte-identical bot `events` and `bcast` on both
   terrains; pre-existing Tidepool baseline extension frames
   `S_WALLET`/`S_WORLD`/`S_FEED` unchanged); 0 `TitansPlayer` allocations and
   all `player_bits == 0`; mixed human+bot load never leaks `S_TITANS` to
   core-only bots; disconnects reclaim state; history/results stay strictly
   bounded (`hotspot_history.len() <= 12`, `tidebook.results.len() <= 18`).
4. **Mixed loopback soak:** release `tide-server` (`TIDE_GAMEPLAY=titans`) +
   64 real `tide-bot` clients + concurrent human-like WS Titans clients
   (sync/cast/fight/chat/disconnect) for ~60–90 s: RSS growth bounded, no
   crash/panic, all children cleaned up.
5. **Conformance:** `TIDE_GAMEPLAY=titans` loopback check PASS on
   `data/archipelago_terrain.txt` (all applicable rows) and
   `--terrain none` (all `CONFORMANT` rows), with tick jitter recorded.
6. **Gates:** file limits, PR size `<= 500` code LOC, release tests, bench
   tests, `node --test design/playable/tests/*.test.mjs`, empty
   `git diff origin/main -- submissions/`, 0 orphan processes.

## Patch
No production code change; only fair-play tests
(`crates/server/src/game/titans/fairplay_tests.rs`, new 394 lines) and the test
module declaration (`crates/server/src/game/titans/mod.rs`). Base commit:
`1528b9c`.

## Results

### 1. Paired ABBA CPU neutrality gate (`bench_fanout`, 20k × 700, steady, pack)

Order was exactly **A B B A A B** (interleaved, `flock`-locked, pinned
`taskset -c 0-3`). Each run used `research/bench/cpu_bench.sh --exp 0059
--label 0059-<side> --players 20000 --workers 4 --terrain
submissions/openwater-zeusse-neumbi/terrain.txt --seed 42 --ticks 700 --warmup
40 --scenario steady --mode pack --reps 1` with `SKIP_BUILD=1` and
`TIDE_GAMEPLAY=<side>`.

| Rep | Order | Side | Run (UTC) | `sim_ms_p50` | `grid_ms_p50` | `fanout_pack_ms_p50` | `total_tick_ms_p50` | `total_tick_ms_p95` | `total_tick_ms_p99` | `avg_bytes_per_player_s` | `avg_neighbors` | `rss_mib` | `allocs_per_tick` |
|---:|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | A1 | tidepool | 2026-12-31T05:22:20Z | 0.089093 | 0.880500 | 13.890011 | 14.854655 | 16.135921 | 18.415332 | 79914.608059 | 279.386965 | 1336.523438 | null |
| 2 | B1 | titans | 2026-12-31T05:23:19Z | 0.092439 | 0.868543 | 14.121168 | 15.087178 | 16.382216 | 18.505867 | 79914.608059 | 279.386965 | 1335.042969 | null |
| 3 | B2 | titans | 2026-12-31T05:23:39Z | 0.088959 | 0.863987 | 14.000035 | 14.977811 | 16.216230 | 18.404714 | 79914.608059 | 279.386965 | 1335.882812 | null |
| 4 | A2 | tidepool | 2026-12-31T05:23:52Z | 0.088473 | 0.871860 | 13.935933 | 14.893111 | 17.170877 | 19.322534 | 79914.608059 | 279.386965 | 1334.371094 | null |
| 5 | A3 | tidepool | 2026-12-31T05:24:06Z | 0.088460 | 0.863713 | 13.895124 | 14.832297 | 16.643865 | 18.654755 | 79914.608059 | 279.386965 | 1336.425781 | null |
| 6 | B3 | titans | 2026-12-31T05:24:20Z | 0.088694 | 0.859613 | 13.848830 | 14.818533 | 15.855195 | 16.507365 | 79914.608059 | 279.386965 | 1336.503906 | null |

Medians and deltas (B vs A):

| Metric | A median | B median | Delta | CV A | CV B |
|---|---:|---:|---:|---:|---:|
| `sim_ms_p50` | 0.088473 | 0.088959 | +0.5493% | 0.408% | 2.321% |
| `grid_ms_p50` | 0.871860 | 0.863987 | −0.9030% | 0.963% | 0.517% |
| `fanout_pack_ms_p50` | 13.895124 | 14.000035 | +0.7550% | 0.181% | 0.975% |
| `total_tick_ms_p50` | 14.854655 | 14.977811 | **+0.8291%** | **0.207%** | **0.903%** |
| `total_tick_ms_p95` | 16.643865 | 16.216230 | −2.5693% | 3.108% | 1.668% |
| `total_tick_ms_p99` | 18.654755 | 18.404714 | **−1.3404%** | 2.501% | 6.322% |
| `avg_bytes_per_player_s` | 79914.608059 | 79914.608059 | **+0.0000%** | 0.000% | 0.000% |
| `avg_neighbors` | 279.386965 | 279.386965 | **+0.0000%** | 0.000% | 0.000% |
| `rss_mib` | 1336.425781 | 1335.882812 | −0.0406% | 0.091% | 0.055% |

Both p50 and p99 median regressions are within the `<= 2%` neutrality gate
(p50 +0.83%, p99 −1.34%). `cpu_verdict`'s CV metric is `total_tick_ms_p50`:
0.21% A / 0.90% B, both `< 5%` (powersave). p99 per-rep CV is 2.50% / 6.32%
(rep-to-rep tail noise; medians and all traffic fields are deterministic), so
the p99 claim is the median regression gate, not per-rep sign consistency.
Traffic (`avg_bytes_per_player_s`, `avg_neighbors`, peak/enters/leaves) was
identical every rep (0.000% drift).

Per-pair p50 and p99 deltas (pair i = i-th A vs i-th B in run order):

| Pair | A p50 | B p50 | Δ p50 | A p99 | B p99 | Δ p99 |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | 14.854655 | 15.087178 | +1.5653% | 18.415332 | 18.505867 | +0.4916% |
| 2 | 14.893111 | 14.977811 | +0.5687% | 19.322534 | 18.404714 | −4.7500% |
| 3 | 14.832297 | 14.818533 | −0.0928% | 18.654755 | 16.507365 | −11.5112% |

`cpu_verdict.py` exact invocation/output (p50 primary, p99 guard, neutrality
threshold −2% so a neutral/improved result passes; CV/guard/drift unchanged):

```bash
A=(research/runs-cpu/0059/20261231-062220-0059-tidepool-20000-steady-rep1.json \
   research/runs-cpu/0059/20261231-062352-0059-tidepool-20000-steady-rep1.json \
   research/runs-cpu/0059/20261231-062406-0059-tidepool-20000-steady-rep1.json)
B=(research/runs-cpu/0059/20261231-062319-0059-titans-20000-steady-rep1.json \
   research/runs-cpu/0059/20261231-062339-0059-titans-20000-steady-rep1.json \
   research/runs-cpu/0059/20261231-062420-0059-titans-20000-steady-rep1.json)
python3 research/bench/cpu_verdict.py --baseline "${A[@]}" --candidate "${B[@]}" \
  --primary total_tick_ms_p50 --direction lower --min-improvement-pct -2 --min-pairs 3 \
  --governor powersave --guard-metric total_tick_ms_p99 --guard-max-regression-pct 2 \
  --drift-metrics avg_bytes_per_player_s,avg_neighbors --drift-pct 3
```

Exact p50-primary output fields: `verdict="NO-WIN"`, `exit_code=1`,
`improvement_pct=-0.829073`, `sign_improved=1`, `sign_required=2`,
`warning="primary gate: improvement=-0.8290734453274182% (need >=-2.0%), signs
1/3 (need >=2)"`; `cv={"metric":"total_tick_ms_p50","baseline_cv_pct":0.206999,
"candidate_cv_pct":0.902957,"max_pct":5.0,"governor":"powersave","pass":true}`;
`guard={"metric":"total_tick_ms_p99","baseline_median":18.654755,
"candidate_median":18.404714,"delta_pct":-1.340361,"regression_pct":-1.340361,
"max_regression_pct":2.0,"pass":true}`;
`drift=[avg_bytes_per_player_s delta_pct 0.0 warn false,
avg_neighbors delta_pct 0.0 warn false]`; `errors=[]`. The runner's `NO-WIN` is
only its win-hunting sign gate (1/3 B runs faster than paired A); this leaf is
a neutrality gate, not a win claim — the pre-registered neutrality criteria all
pass.

Exact p99-primary run (`--primary total_tick_ms_p99`, guard `total_tick_ms_p50`,
same CV/drift flags): `verdict="PASS"`, `exit_code=0`,
`improvement_pct=1.340361`, `sign_improved=2`, `sign_required=2`,
`cv.pass=true`, `guard={"metric":"total_tick_ms_p50","baseline_median":14.854655,
"candidate_median":14.977811,"delta_pct":0.829073,"regression_pct":0.829073,
"max_regression_pct":2.0,"pass":true}`, `drift` 0.0%, `warnings=[]`,
`errors=[]`. First/only attempt was CV-valid; no attempt was discarded or
cherry-picked.

### 2. Allocator sample (`--features count-allocs`, identical 20k × 700 workload)

Same flags/seed/terrain/ticks, two pairs (sample order A B then B A):

| Run | Side | `allocs_per_tick` | `alloc_bytes_per_tick` | `total_tick_ms_p50` | `avg_bytes_per_player_s` | `avg_neighbors` |
|---|---|---:|---:|---:|---:|---:|
| `0059-tidepool-allocs` | tidepool | 6 | 57425 | 15.147680 | 79914.608059 | 279.386965 |
| `0059-titans-allocs` | titans | 6 | 57422 | 15.148284 | 79914.608059 | 279.386965 |
| `0059-titans-allocs2` | titans | 6 | 57425 | 15.258105 | 79914.608059 | 279.386965 |
| `0059-tidepool-allocs2` | tidepool | 6 | 57428 | 15.167377 | 79914.608059 | 279.386965 |

`allocs_per_tick` is exactly 6 on every sample; `alloc_bytes_per_tick` differs
by ±3 B/tick (57425 vs 57422, then 57425 vs 57428 — 0.005%, sign flips between
pairs, i.e. allocator/measurement noise, not a mode-attributable allocation).
Zero `TitansPlayer` allocations on bots-only is additionally proven directly by
the fair-play tests below.

### 3. Fair-play & mixed-load Rust tests

New `crates/server/src/game/titans/fairplay_tests.rs` (394 lines) with two
release tests, both green:

- `bots_only_zero_added_titans_bytes_and_allocs_both_terrains`: builds
  **both** `World::new_seeded_mode(1, map, GameplayMode::Tidepool)` control and
  `World::new_seeded_mode(1, map, GameplayMode::Titans)` treatment side-by-side
  on both `data/archipelago_terrain.txt` and `TerrainMap::open()`, and runs
  1201 ticks spanning lock tick 1000 and turn 1200 with 24 core-only bots
  executing core opcodes `MOVE`/`USE`/`LAYER` plus JOIN (twice) and LEAVE.
  `CMsg::Chat` (`C_CHAT = 0xA8`) is **not** a core opcode; it and `S_CHAT`
  (`0xA3`) are legacy Tidepool extension opcodes and are not sent by these
  bots. Every tick **including the join tick** (no clearing after
  `add_player`) the test asserts `views[slot].events` **and** `w.bcast` are
  **byte-for-byte identical** between Tidepool and Titans on every bot slot,
  with exact framing decode showing 0 `S_TITANS` (`0xB1`) frames/bytes and
  0 extra extension bytes (`>= 0xA0`) vs Tidepool; pre-existing Tidepool
  baseline extension frames `S_WALLET` (`0xA2`)/`S_WORLD` (`0xA5`)/`S_FEED`
  (`0xA4`) are unchanged in both worlds. It also asserts
  `titans.players.is_empty()` and all `player_bits == 0` every tick. There is
  no vacuous `views[s].out` check: these tests inspect pre-fanout `events` +
  `bcast`, while ABBA `bench_fanout` proves `0.000%` post-fanout wire-byte
  drift. `simulate_titans()` early-returns with 0 human players, so
  `advance_titans_clock()`/`TideLocked`/turn pruning are exercised by the
  24-period mixed test rather than this bots-only test. JOIN/LEAVE use direct
  `add_player`/`remove_player` test helpers rather than `World::drain`
  (`NetEv::Close` / `CMsg::Hello`).
- `mixed_load_bots_stay_clean_and_disconnects_reclaim_state`: 16 core-only
  bots 10–24u from the main human (all within 150u of nearby Titan chat) run
  for 24 Tide periods (0..=23) concurrently with human `SYNC`, nearby `CHAT`,
  Tidebook `SIGN`/`SETTLE`, full Titan `CAST`→`BITE`→`HOOK`→`FIGHT_END`→`TAG`,
  mid-cast disconnects, mid-fight disconnects, dock `SELL`, and
  `OPEN_CRATE`/`PICK_CRATE`. Bots always receive 0 `S_TITANS` bytes and never
  own player bit/state; disconnects clear player state and `player_bits`;
  `hotspot_history.len() <= 12` and per-player `tidebook.results.len() <= 18`
  hold every period and at the end; after all humans leave `players.is_empty()`.
  Ticks in this action-focused test are set to the action timestamps rather
  than walked monotonically through every intermediate tick, so `TideLocked`
  and turn pruning are exercised across 24 period boundaries but not as a
  contiguous 28,800-tick replay.

### 4. Mixed loopback soak (real `tide-server` + 64 `tide-bot` + WS humans)

Exact commands (all children killed in a `trap EXIT`):

```bash
TIDE_GAMEPLAY=titans HOTSPOT_SEED=16 DEV_CHEATS=0 taskset -c 0-1 \
  ./target/release/tide-server --bind 127.0.0.1 --port 7710 --ports 4 \
  --terrain data/archipelago_terrain.txt
TIDE_SERVER=127.0.0.1:7710 taskset -c 2-3 ./target/release/tide-bridge \
  --listen 127.0.0.1:8710 --transport udp --playable design/playable --web web --data data
taskset -c 2-3 ./target/release/tide-bot --host 127.0.0.1 --port 7710 --ports 4 \
  --seed 16 --terrain data/archipelago_terrain.txt --threads 2 --transport udp \
  --mode hold --warmup instant --count 64 --bot-seed 12345 --secs 120
WIRE_URL="file://$PWD/design/playable/js/sim/wire.js" node /tmp/opencode/human_titans_soak.mjs \
  "ws://127.0.0.1:8710/ws" 56000 8
```

Fresh ~60 s soak (node client duration 56 s; samples 6 s post-warmup / +25 s /
+25 s). `VmRSS` from `/proc/<server-pid>/status`:

- start: `8608 kB` = **8.41 MiB**
- mid: `8632 kB` = **8.43 MiB**
- end: `8636 kB` = **8.43 MiB**
- growth end−start: **+28 kB = +0.03 MiB** (bounded; `server_alive=1`,
  `panics=0` across server/bridge/bot logs, no fatal/error lines).

8 node WS human clients using `design/playable/js/sim/wire.js` over
`tide-bridge` produced: 45 connection cycles, 45 `HELLO`/`SYNC`, 29 accepted
casts (all fish casts; no boat in this client), 10 bites, 10 hooks, 10 fights,
9 `FIGHT_END`, 9 escapes, 186 chat events, 42 `TIDE_SIGNED`, 0 `TIDE_RESULT`
(the 60 s run ended before the first turn at tick 1200), 0 crates, 9,920
frames, and 38 disconnects — **18 mid-cast (`discMidCast`, only when
`inCast === true` at close), 1 mid-fight (`discMidFight`, only when
`inFight === true` at close), 18 idle/timeout (`discIdle`), 1 completed-cycle
normal close (`discNormal`)**. Client assertions `discMidCast <= castsOk`
(18 <= 29) and `discMidFight <= fights` (1 <= 10) both passed
(`assertionFail=false`). 7 client-side WS error callbacks occurred during
mid-flight closes (server log clean). The earlier round-1 soak mislabeled
mode/timeout closes as mid-action; that script was fixed and this is the
fresh canonical run.

### 5. Conformance (`TIDE_GAMEPLAY=titans`, 200 bots × 60 s, seed 42)

- `TIDE_GAMEPLAY=titans bash scripts/check_bot_loopback.sh --mode check`
  (fast profile, `data/archipelago_terrain.txt`): exit 0, **CONFORMANT**,
  **24/24 applicable rows PASS**, 200/200 connected, tick jitter p95 **1 ms** /
  p99 **2 ms**, input p95 45 ms, visibility 100.000%, chasers at hotspot 23%.
- Release `tide-server` + `tide-bot --mode check --count 200 --secs 60` on
  `data/archipelago_terrain.txt`: exit 0, **CONFORMANT**, **24/24 rows PASS**,
  200/200 connected, tick jitter p95 **1 ms** / p99 **2 ms**, input p95 45 ms,
  visibility 100.000%, chasers 23%.
- Release `tide-server` + `tide-bot --mode check --count 200 --secs 60` on
  `--terrain none`: exit 0, **CONFORMANT**, **24/24 rows PASS** (199/200
  connected, meets 99% gate), tick jitter p95 **1 ms** / p99 **2 ms**, input
  p95 45 ms, visibility 100.000%, chasers 34%.
- Release `tide-server` + `tide-bot --mode check --count 200 --secs 60` on
  `data/tidepool_terrain.txt`: exit 0, **CONFORMANT**, **25/25 rows PASS**
  (200/200 connected), including `locked LAYER rejected (17)` — 0 accepted or
  wrong reason of 95 probes (want REJECT 17); tick jitter p95 **1 ms** /
  p99 **2 ms**, input p95 45 ms, visibility 100.000%.

Why archipelago/open show **24/24** instead of 25/25: `data/archipelago_terrain.txt`
has only layers 0/1 free (`free 3`, cell masks `1`/`3`) and `--terrain none` has
1 layer, so no cell allows a locked layer; `Nav::lock == None`
(`crates/bot/src/nav.rs:60-64`) and `checklist(..., locks=None)` omit the 25th
row `locked LAYER rejected (17)`. All 24 emitted applicable rows PASS;
`data/tidepool_terrain.txt` has 4 layers with locked-layer cells and emits all
**25/25** rows, all PASS.

### 6. CSV & gates

`research/cpu_results.csv` received 10 new `exp=0059` rows (6 ABBA rows with
CV backfilled 0.21/0.90, 4 count-allocs rows); a `python3 csv.reader` check
confirmed the header and **every row has exactly 73 columns**. Round-2 gates
were re-run before pushing: file limits OK, `check_pr_size.sh origin/main HEAD`
= **396 changed code LOC (≤500)**, release tests, bench example/lib bench
tests, node playable tests, empty `submissions/` diff, and no orphan
`tide-server`/`tide-bridge`/`tide-bot` processes.

## Bottleneck addressed / mechanism
`World::with_rng_mix_mode` only inserts `TitansWorld` when
`TIDE_GAMEPLAY=titans` (`crates/server/src/game/mod.rs:131`);
`simulate_titans` early-returns while `players.is_empty()`
(`crates/server/src/game/titans/mod.rs:119`), and only `ensure_titans_player`
allocates a `TitansPlayer`/sets a player bit, called exclusively from
`C_TITANS` handlers (`mod.rs:108-116`, `on_titans` `mod.rs:139-162`). Core-only
bots never send `C_TITANS`, so they cause zero state/allocation and `emit_titans`
never targets them. On mixed load, `on_titans_chat` iterates
`titans.players` rather than all alive slots (`titans/economy.rs:80-99`), so
core bots within 150u still receive 0 `S_TITANS` bytes. `remove_player` removes
the map entry and clears the bit (`game/mod.rs:276`); clock
pruning retains `q+10>=cur` hotspots and `p+16>=cur` results
(`titans/tidebook.rs:31,39,124`), giving the tested `<=12`/`<=18` bounds.
ABBA neutrality is expected because bots-only `TitansWorld` is `Some` but its
players map stays empty; the extra per-tick `is_none_or(players.is_empty())`
branch is inside noise (+0.83% p50, −1.34% p99, 0% traffic, −0.04% RSS).
Next bottleneck: human Titans clients active on the real server path are not
represented in the synthetic 20k `bench_fanout` bots-only workload; official
8-vCPU confirmation remains for the M5/official benchmark phase.

## Verdict
**kept** — neutrality gate passed: p50 +0.83% and p99 −1.34% (both `<= 2%`
regression), CV 0.21%/0.90% (`< 5%` powersave), traffic/neighbor drift exactly
0.000%, allocs/tick exact 6/6 (bytes within ±3 B/tick noise), 0 `S_TITANS`
(`0xB1`) frames/bytes and 0 extra extension bytes (`>= 0xA0`) vs Tidepool
(byte-identical bot `events`+`bcast` on both terrains; baseline Tidepool
`S_WALLET`/`S_WORLD`/`S_FEED` unchanged) with 0 `TitansPlayer` allocations in
both Rust tests, bounded mixed soak RSS (8.41→8.43 MiB, +0.03 MiB, 0 panics;
18 actual mid-cast / 1 actual mid-fight disconnects among 38 closes, assertions
pass), CONFORMANT 24/24 on archipelago and open, and **25/25** CONFORMANT on
Tidepool terrain including the locked-layer check. The p50 `cpu_verdict.py`
JSON says `NO-WIN` only because of its win-hunting per-pair sign rule (1/3
faster), not a gate failure; the p99-primary run is PASS and the pre-registered
neutrality criteria all pass. No runtime code changed; rollback is simply
dropping the test file/module line. Next experiment this unblocks: M5 cutover
(`TIDE_GAMEPLAY=titans` default) with official 8-vCPU benchmark confirmation.
