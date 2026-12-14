# Step 01 — Benchmark & Profiling Harness Plan

## Objective

Make local measurement on this laptop (**Intel i7-1165G7, 4 physical cores / 4 threads, 15 GiB RAM, AVX-512F + AVX2, Linux**) **reproducible (< 3% run-to-run variance)**, **faithful to official AWS `c6in.2xlarge` crowd density (20,000 players)**, and **immune to the measurement traps** that misled v1/v2 (`powersave` frequency drift, warmup phase drift, unmeasured async TX hiding latency, and loopback density understatement).

**No gameplay or production server optimization happens in Step 01.** Step 01 builds the instruments and records the clean baseline for every change in Steps 02–03.

---

## Hardware Gap Analysis (Local Laptop vs Official AWS `c6in.2xlarge`)

Every agent running benchmarks must understand which signals transfer directly and which do not:

| Dimension | Local Laptop | Official AWS `c6in.2xlarge` | Transferability |
|---|---|---|---|
| CPU microarch | Tiger Lake (11th Gen, 4C/4T, 12 MB L3, AVX-512F + AVX2) | Ice Lake Xeon (4 physical cores / 8 vCPU HT, ~16–24 MB L3 slice, AVX-512F + AVX2) | **High** for CPU-bound work per physical core; same ISA & similar IPC |
| Core split during live test | 2 cores server / 2 cores bot (shared kernel!) | 8 vCPU dedicated server / 32 vCPU separate `c6in.8xlarge` bot | **Low** for absolute player count; **High** for synthetic CPU-only benchmark on all 4 physical cores |
| Network | Kernel loopback (`lo`, ~infinite BW, no ENA shaping) | 8-queue ENA NIC, **12.5 Gbps sustained** (~1.50 GB/s wire cap), PPS & microburst allowances | **Bytes/player/s & datagrams/player/s** transfer directly (same protocol & bot logic); **ENA microburst/PPS limits** cannot be measured locally |
| Current host traps | `scaling_governor=powersave` (400–4700 MHz!), `perf_event_paranoid=4` | Fixed Xeon boost clock, `ops/tune-linux.sh` applied | Must be fixed in Phase 1.1 before any A/B |

**Key implication:** You need **two complementary harnesses**:
1. **Harness A — Deterministic 20k-Player Synthetic CPU + `perf` Benchmark** (zero bot/loopback interference, exact official crowd density `N = 20,000`, runs in < 10 s, measures `sim`, `grid`, `fanout`, `pack`, `bytes/p/s`, `dgrams/p/s`, and hardware `LLC-load-misses` / `cycles` / `instructions` / `branch-misses`).
2. **Harness B — Hardened End-to-End Loopback `tide-bot` Harness** (real UDP sockets, real `sendmmsg`/`recvmmsg`, real conformance + chase-rule referee, fixed phase alignment, measuring **bot-observed `tick_p95`/`tick_p99`/`input_p95`/`input_p99`** as primary metrics).

---

## Phase 1.1 — Host Preparation & Measurement Hygiene Script

Create `research/bench/host_prep.sh` (idempotent, read-only check mode `--check` plus optional `--apply` requiring `sudo` if the user wants to enable `perf` and `performance` governor).

### What `host_prep.sh --check` must inspect and print
1. CPU governor per core (`/sys/devices/system/cpu/cpu*/cpufreq/scaling_governor`): warn loudly if `powersave` (causes ±15% clock jitter between runs).
2. Intel turbo / frequency status (`/sys/devices/system/cpu/intel_pstate/no_turbo`, current MHz from `/proc/cpuinfo`).
3. Thermal state (`/sys/class/thermal/thermal_zone*/temp`): warn if package temp > 75°C before a run.
4. `perf` access (`cat /proc/sys/kernel/perf_event_paranoid`): currently `4` (blocked for non-root); needs `<= 1` for hardware PMU counters (`cycles`, `instructions`, `LLC-load-misses`, `branch-misses`).
5. Socket buffer / FD limits (`ulimit -n`, `net.core.rmem_max`, `net.core.wmem_max`, `net.ipv4.udp_mem`) compared against `ops/tune-linux.sh` + `setup.sh`.
6. Background CPU load (`uptime` 1-min load average): warn if > 0.5 before starting an A/B run.

### What `host_prep.sh --apply` (optional, run with `sudo`) sets
- `for g in /sys/devices/system/cpu/cpu*/cpufreq/scaling_governor; do echo performance > "$g"; done`
- `sysctl -w kernel.perf_event_paranoid=1` (non-persistent across reboot; restores automatically on reboot)
- `sysctl -w net.core.rmem_max=134217728 net.core.wmem_max=134217728 net.core.netdev_max_backlog=250000`
- Provide `host_prep.sh --restore` to switch governor back to `powersave` and `perf_event_paranoid=4`.

### Fallback if `sudo` is unavailable
- Harness A still runs using wall-clock + `getrusage` (`ru_utime`, `ru_stime`, `ru_minflt`, `ru_nvcsw`, `ru_nivcsw`) + 3× ABBA interleaved repetitions + warm-up ticks (so CPU turbo ramps up before timing starts). Document `governor` and `perf_available` in every run's `meta.txt`.

---

## Phase 1.2 — Deterministic 20k-Player Synthetic Benchmark (`crates/server/examples/bench_fanout.rs`)

### Why this is the #1 unlock
At 12,500–22,000 official players, **95%+ of server CPU** is spent in:
1. `simulate()` (movement + hotspot)
2. `encode_and_grid()` (STATE record encoding + spatial grid build)
3. `build_view()` (AOI scan + enter/leave diff + STATE/INFO/LEAVE generation)
4. `Packer` / `send_tick()` (reliable queue + UDP `DGRAM_MAX` GSO packing — everything up to the `sendmmsg` syscall)

Locally, `tide-bot` can only sustain ~6,000 bots on 2 cores, where hotspot neighbor counts (`V`) are ~3–4× smaller than official 20k runs. A synthetic driver inside `crates/server` removes the bot process and loopback entirely and runs **exact 20,000-player official geometry** across all 4 physical cores in ~3–8 seconds.

### Code exposure required in `crates/server`
Keep changes minimal and zero-overhead in release builds:
- Add `crates/server/src/lib.rs` (re-exporting `pub mod game; pub mod net; pub mod udp;`) OR expose a small `#[cfg(feature = "bench")]` / `pub` entry point on `game::World` so `examples/bench_fanout.rs` exercises the **exact production `World` functions** (`simulate`, `encode_and_grid`, `build_view`, and `udp::pack_tick` / `Packer`), never a duplicated copy!
- Make `crates/server/src/main.rs` continue to compile identically as the `tide-server` binary (verify `cargo build --release -p tide-server` still produces `./target/release/tide-server` with zero extra runtime cost).

### Exact synthetic workload scenarios (must match `crates/bot/src/shard.rs` behavior!)
Parameterize via CLI flags:
- `--players N` (default `20000`; also test `13000`, `16000`, `22000`)
- `--workers W` (default `4`, matching 4 physical cores on `c6in.2xlarge`; also support `2` and `8`)
- `--terrain FILE|none` (must load exact same `TerrainMap` as server/bot: `data/tidepool_terrain.txt`, `submissions/openwater-zeusse-neumbi/terrain.txt`, `none`, `venue_terrain.txt`)
- `--seed U64` (default `42`, for `HotspotPath`)
- `--ticks T` (default `200` measured ticks after `40` warmup ticks)
- `--scenario {steady|transit|mixed}`:
  - **`steady`**: 40% Swarmers settled uniformly inside `1.5 × hotspot.radius` (300u disc) around period-0 hotspot (standing on legal free-layer cells, slow jitter); 40% Wanderers moving 5 u/tick toward random waypoints; 20% Users standing still on legal spawn cells + triggering `on_use()` every ~2 s; 1%/min join/leave churn (`~0.17` connects + disconnects per tick, exercising slot reuse & `INFO`/`LEAVE`!).
  - **`transit`** (the **exact peak-minute killer** from v1's official logs!): starts with all 40% Swarmers settled around period-`k` hotspot, then triggers the 3,000-unit jump to period-`k+1` at tick 0 of the measurement window so all `0.4 * N = 8,000` Swarmers sprint at 5 u/tick across the map toward the new hotspot (generating peak enters/leaves + peak crowd crossings!).
  - **`mixed`**: runs 120 ticks steady + hotspot jump + 120 ticks transit (240 measured ticks = 12 simulated seconds across the worst boundary).
- `--mode {cpu|pack|send-null}`:
  - `cpu`: runs `simulate()` + `encode_and_grid()` + parallel `build_view()` (no UDP socket).
  - `pack` (default): runs `simulate()` + `encode_and_grid()` + parallel `build_view()` + full UDP `Packer` (into `DGRAM_MAX=1400` GSO segments, computing exact wire bytes & datagram counts per player, without calling `sendmmsg`).
  - `send-null`: same as `pack` plus exercises `send_batch()` structure build (or sends to a single local discard socket / `sendmmsg` into `127.0.0.1` blackhole if measuring syscall cost separately — optional flag).

### Exact metrics `bench_fanout` must print (both human-readable summary AND `--json OUT.json`)
Per tick, record exact durations in microseconds (`Instant::now()`):
- `sim_ms`: p50, p95, p99, max
- `grid_ms`: p50, p95, p99, max
- `fanout_pack_ms`: p50, p95, p99, max (broken down into `scan_ms` vs `pack_ms` if zero-overhead per-worker accumulators are enabled, or total `fanout+pack`)
- `total_tick_ms`: p50, p95, p99, max, and `ticks_over_50ms` count
- **Wire traffic (exact official NIC projection!):**
  - `avg_bytes_per_player_s` and `peak_bytes_per_player_s` (using actual packed UDP datagram lengths including 21-byte `DATA_HDR` + 28-byte IP/UDP header overhead!)
  - `avg_wire_gbps` and `peak_wire_gbps` (projected against `c6in.2xlarge`'s **12.5 Gbps sustained** limit → immediately flags if a map/player count is NIC-impossible!)
  - `avg_dgrams_per_player_s` and `peak_pps` (flagged against the bot's 100 dgrams/p/s and 100 KB/p/s rules and ENA PPS budget!)
  - `avg_visible_neighbors` (overall and swarmer-only `V_swarm`)
  - `enters_per_tick`, `leaves_per_tick`, `state_records_per_tick`
- **Memory & allocator health:**
  - Peak RSS (`VmHWM` from `/proc/self/status`) in MB
  - `View` / per-player working-set bytes estimate
  - Optional: global counting allocator wrapper behind `--features count-allocs` (prints `allocs_per_tick` and `bytes_alloc_per_tick` during the measured window — **target in Step 02: ~0 heap allocs/tick in steady state!**).

### Wrapper script: `research/bench/cpu_bench.sh`
Runs `bench_fanout` pinned to all 4 physical cores (`taskset -c 0-3`), wrapped in `perf stat -e cycles,instructions,LLC-loads,LLC-load-misses,L1-dcache-load-misses,branch-misses,context-switches` when `perf` is permitted, across a standard matrix:
1. `N=13000` (`openwest` steady + transit) — calibrates directly against our v1 official run!
2. `N=20000` (`venue` steady + transit) — our Top-5 target!
3. `N=22000` (`venue` steady + transit) — Hell Casino #1 target!

Appends one machine-readable row per run to `research/cpu_results.csv`.

---

## Phase 1.3 — Hardened End-to-End Loopback Harness (`research/bench/run.sh` & `parse.py`)

Fix the specific flaws observed in v1/v2's loopback harness so full-stack runs are trustworthy:

### 1. Eliminate the `server_fanout_ms` vanity-metric trap (`parse.py`)
- Add `input_p99`, `missed_pct`, `dropped_pct`, `chase_near_pct`, `bot_slow_loop_pct`, `server_late_ticks`, `server_peak_fanout_ms` (max over hold window, not just last-5 median!), `server_peak_out_mbs`, and `governor` to `summary.json` and `results.csv` (keeping backward-compatible column order or writing `results_v2.csv` cleanly without corrupting historical `results.csv`).
- **Rule change in `METHOD.md`:** A change is **ONLY** counted as a loopback win if **bot-observed `tick_p95`, `tick_p99`, AND `input_p95`** improve (or hold steady at higher player count) with matching `bytes_per_player_s` (±3%). `server_fanout_ms` alone can NEVER justify keeping an async-offload change.

### 2. Fix warmup phase drift & hold duration (`research/bench/run.sh`)
- Add `--preset` modes to `run.sh`:
  - `--preset check`: runs exact CI conformance (`tide-bot --mode check --count 200 --secs 120 --seed 42 --bot-seed 12345`), exits non-zero if not `CONFORMANT`.
  - `--preset ab-hold`: runs **3 interleaved ABBA pairs** (`A, B, B, A` — or configurable `--reps 3`) at fixed count (default `5500` or `6000`), **`--secs 75`** (covers a full 60 s hotspot period + jump, eliminating the 45 s window-phase artifact!), fixed `--warmup ramp --start 500 --step 500 --step-secs 10`. Prints median delta + per-pair sign consistency!
  - `--preset chase-hold`: runs `--mode hold --count 3000 --secs 180` (3 full hotspot periods, ramp warmup) and explicitly parses and gates `chasers near >= 50%` on every sampled period! (Catches map rule 6 failures before AWS.)
  - `--preset ramp`: standardized local ramp (`--start 1000 --step 1000 --step-secs 30 --window 20 --half 500 --max 10000`) for ceiling checks.
- Always record `bot_void` and `slow_loop_pct` from `bot.json` and fail/flag any run where `slow_loop_pct >= 0.5%` (half the 1.0% void threshold, so bot-bound runs are never mistaken for server wins).
- Pin server workers explicitly (`--workers 2` when server has `taskset -c 0-1`) — verify `tide-server` doesn't spawn 4 rayon workers on 2 taskset cores (`available_parallelism()` already respects cpuset on Linux, but verify in `server.log`!).
- Record `RUSTFLAGS` (note: local `run.sh` should optionally support `NATIVE=1` with `-C target-cpu=native` to match `build.sh` on AWS, especially once testing AVX2/AVX-512F!).

### 3. Add an `ab_compare.py` script (`research/bench/ab_compare.py`)
Given two run labels (or two `bench_fanout` JSONs), prints a clean side-by-side table with:
- Median & min/max across repetitions,
- % delta on `total_tick_ms (p50/p99)`, `grid_ms`, `fanout_pack_ms`, `bytes/p/s`, `allocs/tick`, `LLC-load-misses`, and bot `tick_p95/p99` & `input_p95/p99`,
- Automatic **WARN** if `bytes_per_player_s` drifted > 3% between A and B (confounded comparison) or if CPU governor was `powersave`.

---

## Phase 1.4 — Establish Clean Baselines Before Touching Engine Code

Run both harnesses on the **current v2 code** (`crates/server`) AND **stock Tidepool** (`git show HEAD:crates/server/src/game.rs` / `udp.rs`, or via env toggles) to anchor every number:

1. **Synthetic 20k CPU baseline (`cpu_bench.sh`)**:
   - Current v2 (`zeroset=1, batch=8`) at `N=13000` (`openwest`, steady + transit) and `N=20000` (`venue`, steady + transit)
   - Current v2 with `TIDE_ZEROSET=0` at `N=20000` (`venue`, steady + transit) — immediately proves or refutes the L3-thrashing hypothesis on `view.set`!
   - `--features count-allocs` run on both — measures exact `allocs_per_tick` (exposes `send_batch` 5× `Vec` allocs and `RelOut` `c.to_vec()` allocs!).
2. **Loopback baseline (`run.sh --preset ab-hold`)**:
   - Compare `--senders 0` vs `--senders 2` at `N=6000 × 75 s` (3 reps) on bot `tick_p95/p99` and `input_p95/p99`.
   - Record all results in `research/experiments/0018-harness-baseline/README.md`, `research/cpu_results.csv`, and `research/results.csv`.

---

## Acceptance Gates for Step 01

Step 01 is **DONE** only when ALL of the following hold:
- [ ] `research/bench/host_prep.sh --check` runs cleanly and reports CPU governor, temp, `perf` status, and socket limits.
- [ ] `cargo run --release -p tide-server --example bench_fanout -- --players 20000 --workers 4 --terrain research/experiments/0007-venue-terrain/venue_terrain.txt --scenario mixed --ticks 200` runs to completion in < 30 s and emits valid JSON + summary table.
- [ ] 3 consecutive runs of `bench_fanout` (same binary, same seed) show **< 3% coefficient of variation** on `total_tick_ms` p50 (under `performance` governor; or < 5% if `powersave` cannot be changed).
- [ ] `--features count-allocs` accurately reports per-tick heap allocations during the measured window.
- [ ] `research/bench/run.sh --preset check` passes 25/25 `CONFORMANT`.
- [ ] `research/bench/run.sh --preset chase-hold` reports per-period `chasers near %` and gates ≥ 50%.
- [ ] Baseline numbers for v2 (`zeroset=1` vs `zeroset=0`, `openwest` @ 13k vs `venue` @ 20k, `--senders 0` vs `--senders 2`) are recorded in `research/experiments/0018-harness-baseline/README.md` and CSVs.
- [ ] `cargo test --release` passes with zero regressions.
