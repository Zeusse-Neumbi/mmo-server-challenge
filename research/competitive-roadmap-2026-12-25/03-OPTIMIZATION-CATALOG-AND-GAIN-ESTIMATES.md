# 03 — Optimization Catalog & Player-Gain Estimates

This file catalogs **16 actionable, fair-play-compliant optimizations (`OPT-01` through `OPT-16`)** mapped directly to Openwater's Rust source files and symbols, plus rejected anti-patterns and an explicit policy analysis of tick-skipping (Issue #21).

---

## 1. Estimation Methodology & Calibration Rules

Every player-gain figure below is a **modeled estimate** (distinct from measured official scores) derived from three anchored `c6in.2xlarge` data points:

1. **Openwater clean baseline (`37d1723` / `5fa7a37`, 19k):** steady fanout `35.4 ms`, convergence peak `47.9 ms` (`54.7 ms` worst), hold-step `72,056–72,268 B/p/s` (~1.37 GB/s avg, ~2.1 GB/s peak).
2. **AGI (`65d0353`, 27k):** steady fanout `34.3–38.1 ms`, convergence peak `44.4–46.0 ms`, hold-step `98,760 B/p/s` (~2.67 GB/s avg).
3. **Subota (`635f37e`, 28k):** `recv 1.06 ms | sim 0.19 ms | barrier 0.14 ms | rebuild 1.55 ms | build 9.65 ms | send 25.43 ms` (`busy 38.0 ms avg / 44.2 ms worst`), hold-step `100,015 B/p/s`.

**Marginal sensitivity formulas at $N \in [19\text{k}, 28\text{k}]$** (derived from `04-COMPOUNDING-MODEL-AND-PATH-TO-FIRST.md`):
- Because hotspot crowd bytes scale roughly as **$O(N^2)$** (`B/p/s ≈ a + b·N`, specifically ~`37.9k` B/p/s per 10k players at hold-step, steeper during convergence peaks), a **10% reduction in total tick time** buys **~+5.5% to +6.5% players** (~**+1,100 to +1,500 players** around 20k–25k).
- A **10% reduction in peak bytes/player/s** buys **~+6.5% to +7.5% players** (~**+1,400 to +2,000 players**) because it cuts **user-space build, kernel TX, bot `100 KB/p/s` cap, and ENA load simultaneously**.
- **Important:** Standalone gains below are measured **from the clean 19k baseline** (except `OPT-01`, which recovers `58b1f0e` from 10k → 19k). Do **not** add them linearly — see [04-COMPOUNDING-MODEL-AND-PATH-TO-FIRST.md](04-COMPOUNDING-MODEL-AND-PATH-TO-FIRST.md) for the compounded totals.

---

## 2. Actionable Optimization Catalog (`OPT-01` – `OPT-16`)

### Tier 0 — Emergency Recovery & Free Wins

#### `OPT-01`: Revert `--tx-mode sender --senders 8` → `--tx-mode inline`
- **Target:** `submissions/openwater-zeusse-neumbi/run.sh` (PR #13 HEAD `58b1f0e`).
- **Blueprint:** Remove `TIDE_TX_BATCH=128 TIDE_TXQ_DEPTH=512` and `--tx-mode sender --senders 8`; revert to `--tx-mode inline` (keep `crates/server/src/udp/txmode.rs` bugfixes inactive or also route `DROPPED_BLOCKS` into `stats.tx_drops` for observability).
- **Standalone gain:** **+9,000 / +9,000 / +9,000** *(recovery from broken 10,000 HEAD back to measured 19,000 clean baseline `37d1723`/`5fa7a37`)*.
- **Effort / Risk:** 10 min / Minimal (proven twice on AWS).
- **Fair-play:** 100% compliant.

#### `OPT-02`: Fix `rebase_ticks` from `2` → `20` (1 s)
- **Target:** `crates/server/src/game/types.rs:55` (`rebase_ticks()`), `crates/server/src/game/pacing.rs:29-35`.
- **Blueprint:** Change default `TIDE_REBASE_TICKS` from `2` (100 ms) to `20` (1,000 ms), matching stock Tidepool and AGI. Remove the erroneous comment claiming `tide-bot` absorbs rebase offsets.
- **Mechanism:** Eliminates the catastrophic `p50 = 106 ms` schedule-shift poison observed on `37d1723` (20k) and `5fa7a37` (19.5k = `105 ms`, 20k = `106 ms`) when a 2-tick convergence spike briefly crosses 50 ms.
- **Standalone gain:** **+500 / +1,000 / +1,500** *(converts transient 1–3 late-tick spikes from instant `p50=106 ms` failures back into passes inside `p95 ≤ 50 / p99 ≤ 100 ms`)*.
- **Post-`b4010cd` calibration (`51745367559`):** Confirmed `p50` dropped `106 → 13 ms` at 20k and `105 → 12 ms` at 19.5k with `missed = 0.00%`, eliminating schedule-shift poison. However, it cannot unlock genuinely saturated >50-tick convergence peaks (`late 100–107` of 900 judged ticks at 19.5k/20k) standalone — peak tick time must drop below 50 ms first (Stage 1).
- **Effort / Risk:** 15 min / Low.
- **Fair-play:** 100% compliant (keeps `missed = 0.00%`).

#### `OPT-03`: Switch Ice Lake Perimeter SIMD from 512-bit AVX-512F → AVX2 (or 256-bit AVX-512VL)
- **Target:** `crates/server/src/game/simd.rs:21-35, 89-111` (`detect()`, `masks_both()`, `mask_prev()`).
- **Blueprint:** Default `detect()` to `1` (`avx2`, 8 lanes, YMM registers) instead of `2` (`avx512f`, 16 lanes, ZMM registers) on Ice Lake (optionally expose `TIDE_SIMD=avx2|avx512|scalar` for A/B). Stretch option: mirror Subota's `inside_avx512` using **256-bit `__m256` + `__mmask8`** (AVX-512VL/DQ, zero ZMM registers) to get mask compress without heavy frequency downclocking. Keep strictly non-FMA (`sub/mul/mul/add/cmp`).
- **Mechanism:** Prevents Ice Lake Xeon 8375C L1/L2 frequency downclocking during fan-out, preserving full turbo clock for kernel `sendmmsg`/softirq on the same physical core (~3% measured by `Lionhearted1` on `c6in.2xlarge`).
- **Standalone gain:** **0 / +300 / +600** *(recalibrated post-`b4010cd` from `+500 / +700 / +1,000`)*.
- **Post-`b4010cd` calibration (`51745367559`):** Linear hold decomposition shows traffic slope improved **`-2.9%`** (`10.96 → 10.64 ms/(GB/s)`), consistent with removing Ice Lake downclocking, but the `+1.64 ms` fixed intercept shift (plus untouched `sim` +70–95% at 1–3k and `grid` +15–22%) indicates ±2–4% AWS host / `rustc 1.101.0` variance masked AVX2's standalone player-count gain. Keep AVX2 default as a clean low-risk win.
- **Effort / Risk:** 30 min / Low (verify bit-exact unit tests in `simd.rs`).
- **Fair-play:** 100% compliant.

---

### Tier 1 — Core Architecture (Closing the 19k → 27k Rust Tidepool Gap)

#### `OPT-04`: Zero-Copy `iovec` TX + `SEG=1,395 B` + `MAX_SEGS=46` + Socket-Level `UDP_SEGMENT` + `EAGAIN` `poll` Retry
- **Target:** `crates/server/src/udp/tx.rs:153, 250-300`, `crates/server/src/udp/pack.rs:23-260`, `crates/server/src/udp/session.rs` (socket init).
- **Blueprint:** (Mirroring AGI `tx3.rs`):
  1. Set exact segment size **`SEG = 21 + 9 + 105 × 13 = 1,395 B`** (zero slack padding vs. 1,400 B).
  2. Call `setsockopt(fd, SOL_UDP, UDP_SEGMENT, &(SEG as u16))` **once per socket** at startup (handle fallback if unsupported, and disable only on short unsegmented trailing messages via `cmsg` or separate non-GSO socket/call if needed — note AGI sends multi-`iovec` trains with fixed `SEG` socket option and short last msg separately).
  3. Raise **`MAX_SEGS` from `40` → `46`** (`46 × 1,395 = 64,170 ≤ 65,507 B` — 15% fewer GSO messages/syscalls).
  4. For any full `STATE` datagram whose 105 records form a contiguous run in `ctx.grid.rec`, write **only the 30-byte header** (`21 B DATA + 9 B STATE`) into thread-local `buf`, then push `iov[0] = 30 B hdr`, `iov[1] = 1,365 B slice straight into grid.rec` into `sendmmsg`! Avoid copying ~60–80% of all `STATE` bytes in user space.
  5. On `EAGAIN`/`ENOBUFS`, retry up to 4× with `poll(POLLOUT, 1 ms)` instead of dropping immediately.
  6. Use `sockaddr_in` directly (4× smaller copy/zero than `sockaddr_storage` for IPv4, keeping IPv6 fallback path).
- **Standalone gain:** **+1,800 / +2,400 / +3,000** *(eliminates ~1.5–2.0 GB/s of user-space memcpy, removes per-`mmsghdr` cmsg setup, cuts GSO syscalls by 15%, saves 5 B/dgram)*.
- **Effort / Risk:** 3–4 hrs / Medium (test byte-exact packet framing + GSO boundary + partial-loss resend).
- **Fair-play:** 100% compliant (standard Linux UDP socket API).

#### `OPT-05`: Lock-Free Per-Client Reliable `arena` (Eliminate `s.st.lock()`)
- **Target:** `crates/server/src/udp/session.rs`, `crates/server/src/udp/tx.rs:398`, `crates/server/src/udp/rx.rs`.
- **Blueprint:** Move the reliable outbound resend queue (`Client` struct + contiguous `arena: Vec<u8>` ring + `VecDeque<Meta>`) exclusively under the fan-out path's single-writer ownership (indexed by chunk/client slot, no `Mutex`). RX threads update **only `AtomicU32`** fields (`peer_ack`, `recv_next`). Fast-path skip when `cl.due > tick` (most clients most ticks touch zero arena bytes).
- **Mechanism:** Removes **20,000–28,000 mutex locks/tick** and eliminates cross-core cache-line bouncing between RX threads and fan-out workers.
- **Standalone gain:** **+800 / +1,100 / +1,500** *(cuts lock overhead + L1/L2 coherence stalls in `send_tick`)*.
- **Effort / Risk:** 2–3 hrs / Medium (must preserve exact reliable ordering & ack wrap-around).
- **Fair-play:** 100% compliant.

#### `OPT-06`: Fine X-Bucket Row Sorting (`3.125 u` Crowded / `100 u` Sparse) + Single-Pass Chord Walk
- **Target:** `crates/server/src/game/grid.rs`, `crates/server/src/game/cells.rs`, `crates/server/src/game/aoi.rs`.
- **Blueprint:** Replace fixed `25×25 u` cells with row-major sorting at `25 u` Y-rows and **adaptive X-buckets**:
  - Crowded rows (`>= 200` players): **`3.125 u` X-buckets** (8 per 25 u cell).
  - Sparse rows (`< 200` players): **`100 u` X-buckets** (4× fewer empty bucket checks).
  - For each viewer survey, walk each intersecting row **once**: compute chord bounds; emit the entire interior span `b..c` as **one contiguous run** (zero distance checks, directly feeding `OPT-04` zero-copy `iovec`!); run non-FMA AVX2 `only`/`both` only on the ~3–6 u end slivers. Restrict enter/leave tests to the viewer's previous-survey crossing band.
- **Standalone gain:** **+1,500 / +2,100 / +2,800** *(cuts `build`/AOI CPU heavily and maximizes `OPT-04` zero-copy run length — see multiplicative synergy in `04`)*.
- **Effort / Risk:** 3–5 hrs / Medium (verify 100.000% visibility via `tide-bot --mode check` + diff vs. reference AOI across random seeds).
- **Fair-play:** 100% compliant (exact mathematical circle membership, zero hysteresis hacks).

#### `OPT-07a`: Steady Fixed 16-Chunk Socket-Exclusive Worker Schedule *(Recommended for Stage 1)*
- **Target:** `crates/server/src/game/fanout.rs:36-160` (`build_work_units`, `fanout_with_sink`).
- **Blueprint:** Replace dynamic densest-cell-first LPT `par_sort` with a **fixed `(part, sock)` work list** (`--split chunks --chunks 16`, or 1 chunk per socket × `N` sub-chunks partitioned statically so **one worker owns one socket exclusively** per tick flush). Workers pull tasks from the fixed array via an `AtomicUsize` cursor or static assignment.
- **Mechanism:** Two massive wins in one small change:
  1. **Eliminates cross-CPU kernel `sk_lock` contention** on the 16 UDP sockets (no separate sender threads needed!).
  2. **Stabilizes send timestamp per client across ticks** — `tide-bot` measures jitter relative to each client's best offset in a 30 s window, so AGI dropped laptop median jitter from `17–18 ms → 6–7 ms` and official 27k `p50` is **`3 ms` / `p95 12 ms`**!
- **Standalone gain:** **+1,500 / +2,000 / +2,600** *(huge `p95/p99` jitter cut + kernel `sk_lock` elimination)*.
- **Effort / Risk:** 1–2 hrs / Low-Medium (verify load balance across sockets; 16 sockets map cleanly to 8 workers = 2 sockets/worker).
- **Fair-play:** 100% compliant.

#### `OPT-07b`: Full Shared-Nothing 8-Worker Thread-Per-Core (TPC) + Spin/Futex Barrier + 64-Chunk Tail Stealing *(Stage 3 Stretch)*
- **Target:** `crates/server/src/main.rs`, `game/mod.rs`, `game/fanout.rs`, `udp/rx.rs`.
- **Blueprint:** Eliminate the 2 separate RX threads and Rayon pool altogether. Spawn 8 pinned worker threads, each owning 2 UDP sockets end-to-end (`recvmmsg` → apply own inputs/sim → publish packed 13 B rows to double-buffered board → 200-round spin + futex barrier → rebuild grid → build/send own clients, with Snow Man's Land-style **64-player chunk tail work-stealing** on the hotspot straggler!). Subsumes `OPT-07a` and `OPT-09`.
- **Standalone gain:** **+2,000 / +2,500 / +3,200** *(over clean 19k baseline; ~**+600 to +1,100 incremental** over `OPT-07a + OPT-09`)*.
- **Effort / Risk:** 8–14 hrs / High (largest refactor; riskier before Dec 26 deadline unless Stage 2 lands cleanly first).
- **Fair-play:** 100% compliant.

#### `OPT-08`: Pre-Encoded 32-Byte `InfoRow` Table + Explicit `_mm_prefetch` (+8 Ahead)
- **Target:** `crates/server/src/game/grid.rs`, `crates/server/src/udp/tx.rs` (`INFO` emit).
- **Blueprint:** At join time (mirroring AGI `InfoRow` / Subota `directory_card` / Four Winds `Info`), pre-encode each player's full wire `INFO` frame (`[u16 len, S_INFO, u32 id, u8 name_len, name...]`) into a flat 32-byte aligned array indexed by table row (`len == 0` escapes to fallback for long names). During fan-out, issue `_mm_prefetch::<_MM_HINT_T0>` **8 entries ahead** and copy each row with a single fixed 32-byte memcpy (advancing cursor by `len`). Also prefetch next client struct & `acks_ptr`.
- **Standalone gain:** **+400 / +650 / +900** *(cuts pointer-chasing L3/DRAM stalls on entering crowds during hotspot migration spikes)*.
- **Effort / Risk:** 1.5 hrs / Low.
- **Fair-play:** 100% compliant.

---

### Tier 2 — Jitter, Pacing & Kernel TX Tuning

#### `OPT-09`: Paced RX (`2 ms` Sleep Between Sweeps) *(Skip if using `OPT-07b`)*
- **Target:** `crates/server/src/udp/rx.rs:1-80`.
- **Blueprint:** Add a configurable `2 ms` sleep/pacing cadence between `epoll`+`recvmmsg` sweeps on the 2 RX threads (matching AGI `--rx-pace-ms 2`; bump `RX_BATCH` from `128 → 256` if queues fill).
- **Mechanism:** Coalesces inbound `MOVE`/`USE` packets into larger batches and keeps RX threads off the physical cores during heavy fan-out, stopping L1/L2 eviction and SMT contention. (2 ms is negligible vs. the 50 ms tick window and 100 ms `USE` cap.)
- **Standalone gain:** **+300 / +500 / +700**.
- **Effort / Risk:** 30 min / Low.
- **Fair-play:** 100% compliant.

#### `OPT-10`: Byte-Paced Send Smoothing (`35–40 ms`) + Immediate `USE` Reply
- **Target:** `crates/server/src/udp/tx.rs`, `crates/server/src/game/fanout.rs`, `crates/server/src/udp/rx.rs`.
- **Blueprint:** Mirror **Lantern Wars (`LW_PACE_MS=40`, official 21k p95/p99 `12 / 19 ms`!)**: estimate tick TX bytes as `1.25 × last_tick_bytes` (RFC 9002 §7.7) and pace socket flushes in ~32–64 KiB chunks evenly across `35–40 ms` using `wait_until` (skip wait immediately if running behind). Answer `USE` (`S_RESULT`) immediately on arrival or priority-flush reliable frames on the next chunk instead of waiting behind the full 40 ms fan-out tail.
- **Mechanism:** Flattens 1 ms egress microbursts (e.g., Lantern Wars `24.45 Gbps/1 ms`) by ~2.5–3×, reducing ENA token-bucket shaping and `fq_codel` queueing latency spikes directly on p99!
- **Standalone gain:** **+400 / +800 / +1,200** *(primary win is cutting p99 spike tails by ~15–30 ms near 27k–30k, unlocking the next hold step)*.
- **Effort / Risk:** 2 hrs / Medium (must ensure pacing budget leaves headroom so late ticks never snowball, and check `USE` ordering vs. `TICK_END` in `tide-bot --mode check`).
- **Fair-play:** 100% compliant.

#### `OPT-11`: Socket TX Tuning (`SO_SNDBUF=64 MiB`, `IP_PMTUDISC_DO`, Fixed `sk_txhash`, `setup.sh` Check)
- **Target:** `crates/server/src/udp/session.rs`, `submissions/openwater-zeusse-neumbi/setup.sh`.
- **Blueprint:** Request `SO_SNDBUFFORCE` (fallback `SO_SNDBUF`) = 32 MiB (kernel doubles to 64 MiB, matching Subota's `67108864`) and `SO_RCVBUF` = 32 MiB; set `IP_PMTUDISC_DO` to prevent unexpected IP fragmentation checks on GSO frames; verify `SO_TXTIME`/fixed `sk_txhash` (Surge Arena `fa7bfef`) so packets from a socket stay pinned to one ENA TX queue/core. Note Openwater's `setup.sh` already sets `rmem_max/wmem_max=134217728`, `dev_weight=128`, `dev_weight_tx_bias=2`, `udp_mem=524288 1048576 2097152` — **A/B `netdev_budget=600` (AGI/Ghost) vs `1200` (Openwater)**, because overly large NAPI budgets can delay TX completion vs. RX polling.
- **Standalone gain:** **+200 / +350 / +600**.
- **Effort / Risk:** 45 min / Low.
- **Fair-play:** 100% compliant (`setup.sh` stays strictly sysctl-only; `setsockopt` is standard).

---

### Tier 3 — Terrain Geometry & Wire-Byte Shaping *(Multiplies Every Other Layer!)*

#### `OPT-12`: Tighten Archipelago Pads from `7×7` (9 Sites) → `4×4` (16 Sites at `{500, 3500, 6500, 9500}²`)
- **Target:** `crates/common/src/archipelago.rs:13-25`, `submissions/openwater-zeusse-neumbi/terrain.txt`, `data/archipelago_terrain.txt`, client renderer (`web/` if pad coordinates are rendered).
- **Blueprint:** Change `SQUARE_CELLS = 7` → **`4`** (`100×100 u` pads) and move from 9 sites (`ORIGINS = [68, 188, 308]`) to **16 sites** (`4×4` lattice at `{500, 3500, 6500, 9500}²`, cell origins `18, 138, 258, 378`), matching **Subota (#1)** and **Ghost Town (#4)**. Keep `0.00%` blocked, connected, 2-layer map (`free 3`, `hotspot 2`). Regenerate `terrain.txt` and verify `map.validate()` + `tide-bot --mode check`.
- **Mechanism:** Every 3,000 u hotspot jump becomes strictly axis-aligned (no diagonal corner-funneling from 175×175 u pads!). Cuts **both** migration-peak crowd overlap (which drives the 48–50 ms spike windows!) **and** hold-step B/p/s (~6% in steady hold, ~10–15% in migration peaks).
- **Standalone gain:** **+1,000 / +1,600 / +2,500** *(largest single traffic-side lever — simultaneously relieves user CPU, kernel TX, `100 KB/p/s` bot cap, and ENA!)*.
- **Effort / Risk:** 1–2 hrs / Low (update shared constants + regenerate map + visual spot check in browser client).
- **Fair-play:** 100% compliant (Subota #1 and Ghost Town #4 both ship this exact `16 × 4×4` geometry).

#### `OPT-13`: Low-Discrepancy Halton Spawns + Hotspot/Corridor Exclusion (`600 u`)
- **Target:** `crates/server/src/game/` spawn routine (`spawn_uniform()`), `crates/common/src/archipelago.rs:25` (`SPAWN_CLEARANCE`).
- **Blueprint:** Raise `SPAWN_CLEARANCE` from `500.0` → **`600.0`** around the active hotspot (matching Subota: 300 u crowd disc + 150 u AOI + 150 u walk buffer). Optionally adopt **Four Winds' Halton low-discrepancy sequence** excluding active venue + connecting corridors (250 u) so idle/non-chasing players spread evenly with minimal pairwise clumping.
- **Standalone gain:** **+300 / +500 / +800** *(lowers ambient background bytes for the 60% non-chasing players and eliminates unlucky spawn clusters)*.
- **Effort / Risk:** 1 hr / Low.
- **Fair-play:** 100% compliant (same spawn logic for bots and humans).

#### `OPT-14`: Wire-Byte & Extension Hygiene Audit
- **Target:** `crates/server/src/game/types.rs` (`bobber_gate()`), `crates/server/src/game/mod.rs` (broadcasts / chat / extensions).
- **Blueprint:** Audit every periodic non-core message sent to bots (keep `bobber_gate()` on, ensure zero unnecessary unsolicited `PROFILE`/leaderboard broadcasts — note AGI sends only `27 B/player/s` for `$SCAM`, Subota sends **nothing periodically**). Also evaluate skipping `STATE` padding on single-datagram ticks (already compact, verify `pack.rs` / `tx3.rs` emits exact byte length when `segs == 1`).
- **Standalone gain:** **+100 / +200 / +300**.
- **Effort / Risk:** 30–60 min / Low.
- **Fair-play:** 100% compliant.

---

### Tier 4 — Compiler, Memory & OS Runtime

#### `OPT-15`: AWS-Trained PGO + Fat LTO + `codegen-units = 1` + `panic = "abort"`
- **Target:** `Cargo.toml` (`[profile.release]`), `submissions/openwater-zeusse-neumbi/build.sh`, `pgo/tide-server.profdata`.
- **Blueprint:** Mirror **Four Winds (`AnasImloul/four-winds/build.sh`)**:
  1. Set `lto = "fat"`, `codegen-units = 1`, `panic = "abort"` in `[profile.release]` (verify compile time fits comfortably under the 600 s `build.sh` limit).
  2. Record an LLVM `.profdata` profile on a `c6in.2xlarge` (or matching Ice Lake host) running 22k–26k bots for 5 minutes (exact same Rust toolchain version pinned in `install.sh`).
  3. Commit the checksum-copied profile trick in `build.sh` (`P="$PWD/target/pgo-$(cksum <pgo/tide-server.profdata | cut -d' ' -f1).profdata"`) so Cargo invalidates properly when updated, falling back to plain release build if PGO fails.
  4. *Note on LLVM BOLT:* Post-link BOLT requires `perf`/LBR profiles and adds risk/time inside the 600 s build cap; skip unless PGO finishes with >3 min spare and local Ice Lake LBR profiling is available.
- **Standalone gain:** **+300 / +500 / +800** *(recalibrated post-`b4010cd` from `+500 / +800 / +1,200`: `Cargo.toml` already ships `lto = "fat"` and `codegen-units = 1`, so remaining net gain is AWS-trained PGO + `panic = "abort"` only, mostly on user-space AOI/pack/branch layout since send is 65–70% kernel)*.
- **Effort / Risk:** 2 hrs / Low-Medium (must pin Rust version; fallback prevents build failure).
- **Fair-play:** 100% compliant (standard compiler optimization; Four Winds already ships this pattern).

#### `OPT-16`: Disable THP (`PR_SET_THP_DISABLE`) + SMT-Aware CPU Pinning + Zero-Alloc Audit
- **Target:** `crates/server/src/main.rs` (startup), worker spawn (`rayon::ThreadPoolBuilder::start_handler`), `Cargo.toml` allocator check.
- **Blueprint:**
  1. Call `libc::prctl(libc::PR_SET_THP_DISABLE, 1, 0, 0, 0)` at process startup (mirroring Snow Man's Land `SML_THP_OFF=1` and ABYSS `MADV_NOHUGEPAGE`), preventing `khugepaged` 5–20 ms compaction stalls on `c6in.2xlarge` (`thp madvise`).
  2. Pin the 8 workers in **physical-first order** by reading `/sys/devices/system/cpu/cpu*/topology/thread_siblings_list` (`0,1,2,3` then SMT siblings `4,5,6,7`, matching PilotMike `spread` and ABYSS `03f5718`) — never pin two sibling-heavy pairs before filling all 4 physical cores, and test `pin=1` vs `pin=0` (Subota left `pin=0` default).
  3. Verify zero heap allocations per tick on the hot path (optional `mimalloc`/`jemalloc` A/B only matters if allocations remain; zero-alloc beats any allocator!).
- **Standalone gain:** **+300 / +500 / +800** *(eliminates rare tail compaction pauses & stabilizes L1/L2 locality)*.
- **Effort / Risk:** 1 hr / Low.
- **Fair-play:** 100% compliant.

---

## 3. ROI Ranking Table (Sorted by Expected Players Gained per Hour)

| Priority | ID | Optimization | Effort (hrs) | Expected Standalone Gain | Est. Players / Hr | Stage |
|---:|---|---|---:|---:|---:|---|
| 1 | `OPT-01` | Revert `--tx-mode sender` → `inline` | 0.2 | +9,000 *(recovery)* | 45,000 | 0 |
| 2 | `OPT-02` | `rebase_ticks` `2` → `20` | 0.25 | +1,000 | 4,000 | 0 |
| 3 | `OPT-03` | AVX2 (disable 512-bit ZMM on Ice Lake) | 0.5 | +700 | 1,400 | 0 |
| 4 | `OPT-07a` | Steady 16-chunk socket-exclusive schedule | 1.5 | +2,000 | 1,333 | 1 |
| 5 | `OPT-12` | `4×4` pads, 16-site `{500,3500,6500,9500}²` map | 1.5 | +1,600 | 1,067 | 2 |
| 6 | `OPT-09` | 2 ms paced RX | 0.5 | +500 | 1,000 | 1 |
| 7 | `OPT-04` | Zero-copy `iovec` + `SEG=1395` + `MAX_SEGS=46` + sock `UDP_SEGMENT` | 3.5 | +2,400 | 686 | 1 |
| 8 | `OPT-06` | `3.125 u` / `100 u` fine X-buckets + chord walk | 4.0 | +2,100 | 525 | 1 |
| 9 | `OPT-13` | Halton spawns + `600 u` hotspot exclusion | 1.0 | +500 | 500 | 2 |
| 10 | `OPT-16` | `PR_SET_THP_DISABLE` + SMT-aware pinning | 1.0 | +500 | 500 | 2 |
| 11 | `OPT-11` | `SO_SNDBUF=64 MiB` + `IP_PMTUDISC_DO` + `sk_txhash` | 0.75 | +350 | 467 | 2 |
| 12 | `OPT-05` | Lock-free per-client reliable `arena` | 2.5 | +1,100 | 440 | 1 |
| 13 | `OPT-08` | Pre-encoded 32 B `InfoRow` + `_mm_prefetch` (+8) | 1.5 | +650 | 433 | 1 |
| 14 | `OPT-10` | Byte-paced send (`35–40 ms`) + immediate `USE` | 2.0 | +800 | 400 | 2 |
| 15 | `OPT-15` | AWS-trained PGO + fat LTO / `CGU=1` | 2.0 | +800 | 400 | 2 |
| 16 | `OPT-14` | Wire-byte & extension hygiene audit | 0.75 | +200 | 267 | 2 |
| 17 | `OPT-07b` | Full 8-worker TPC + spin/futex + tail steal | 11.0 | +2,500 | 227 | 3 (Stretch) |

---

## 4. Rejected Anti-Patterns & High-Risk Policy Options

### 4.1 Do NOT Implement (Verified Negative Results)

| Technique | Evidence Against |
|---|---|
| Separate async sender threads (`--tx-mode sender`) | Openwater `58b1f0e` crashed **19k → 10k**; all top-7 entries use inline worker sends with exclusive socket ownership. |
| `io_uring` UDP TX (`IORING_OP_SENDMSG` / `SEND_ZC`) | Stormfall (PR #14, `tidepool-uring`) scored only **10,000**; page-pinning/completion-ring overhead loses to `sendmmsg`+`UDP_SEGMENT` at 1–64 KB UDP payloads. |
| `MSG_ZEROCOPY` / `SO_ZEROCOPY` | Lantern Wars tested and left `LW_ZC=0`; kernel pin + `MSG_ERRQUEUE` reclaim costs more than copy below ~16–32 KB per message (`SO_EE_CODE_ZEROCOPY_COPIED`). |
| `SO_BUSY_POLL` | Lantern Wars left `LW_BUSYPOLL=0`; wastes SMT core cycles better spent in `sendmmsg` when 8 threads saturate 4 physical cores. |
| `SO_REUSEPORT` across workers | Lantern Wars left `LW_REUSEPORT=0`; challenge bots pick ports `7000..7015` evenly across 16 distinct sockets, making per-port ownership simpler and cleaner. |
| `tc fq` qdisc / AF_XDP / DPDK / eBPF packet builder | **Disallowed by rules:** `setup.sh` is sysctl-only; preserve ENA's default `mq` / `fq_codel`. |
| FMA SIMD (`_mm256_fmadd_ps`) | Breaks IEEE-754 bit-exactness vs. scalar `dx*dx + dy*dy <= r2` (caused DOORBUSTER v7.1 divergence bug and fails `tide-bot` exact visibility checks). |

### 4.2 High-Risk Policy Contingency: Tick-Skipping Under Overload (Issue #21)
- **What it is:** Dropping/skipping a tick's send when running >50 ms behind wall time (Subota `shim_tick_wait`, Snow Man's Land `SML_CLOCK=50`, PilotMike `TICK_CATCHUP=1`), keeping `missed <= 0.50%`.
- **Modeled gain:** **+1,000 to +2,000 players** (absorbs 1–3 worst convergence ticks per 60 s cycle).
- **Why NOT to ship by default:** [Issue #21](https://github.com/arjaythedev/mmo-server-challenge/issues/21) remains unanswered as of 2026-12-25. A retroactive ruling against intentional tick-skipping could disqualify or penalize entries using it, while **#2 AGI already proves 27k–28k+ is reachable at `0.00%` missed ticks**. Only enable behind a clean env flag if the maintainer explicitly approves Issue #21.
