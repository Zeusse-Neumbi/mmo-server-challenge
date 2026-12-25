# 01 — Live Leaderboard & Competitor Teardown

**Scraped:** 2026-12-25 (~03:50 CET) from [`arjaythedev/mmo-server-challenge`](https://github.com/arjaythedev/mmo-server-challenge), competitor PR branches, original forks/standalone repos, and official AWS benchmark artifacts (`events.txt`, `ena_after.txt`, `hold*.json`, `server-hold*.log`).  
**Data labeling:** Every score, SHA, run ID, percentile, byte rate, and ENA counter in Sections 1–4 is **measured from official GitHub Actions artifacts** unless explicitly tagged *(local claim)* or *(repo inspection)*.

---

## 1. Complete Live Leaderboard (All 23 Non-Dry-Run Open PRs)

Sorted by **best verified official 5-minute hold score** (tie-broken by ramp score and lower whole-run B/p/s). Note HEAD vs. scored SHA divergences.

| Rank | PR | Entry (Author / Lang) | Best Hold | Ramp | Scored SHA (vs HEAD) | Run ID / Date (UTC) | Hold p50/p95/p99 | Hold Vis | Missed % | Whole / Hold B/p/s | ENA Exceeded (`after`) | Failure Above Hold |
|---:|---:|---|---:|---:|---|---|---:|---:|---:|---:|---|---|
| **1** | #18 | **Subota** (`aresrolls` / Goose + `shim.c`) | **28,000** | 28,000 | `635f37e` (== HEAD) | `51365642154` (2026-12-23T16:24Z) | 4 / 27 / 57 ms | 99.99% | **0.39%** | 71,386 / **100,015** | `bw_out`: **172,239,322**; `pps`: **355,506** | 28.5k ramp: missed 1.01% (39/63 ms); 29k ramp: missed 1.12% (39/64 ms) |
| **2** | #20 | **AGI is here, bro** (`Lionhearted1` / Rust, Tidepool fork) | **27,000** | **28,000** | `65d0353` (HEAD `1645bc7` phone UI) | `51572925132` (2026-12-24T12:54Z) | 3 / **12** / 80 ms | **100.00%** | **0.00%** | 71,223 / **98,760** | **ALL 0** | 28k hold: p95 62 / p99 235 ms (0 missed, 103,614 B/p/s); 28.5k/29k ramp: p95 391/242 ms |
| **3** | #7 | **Snow Man's Land** (`unorig-username` / Rust) | **23,000** | **26,000** | `7695c2c` (== HEAD) | `51461069255` (2026-12-24T01:44Z) | 3 / 16 / 52 ms | 100.00% | **0.24%** | 61,343 / 82,568 | **ALL 0** | 24k/25k/26k holds: missed 0.55% / 0.98% / 2.26% |
| **4** | #6 | **Ghost Town** (`0xlorenz` / Valk 0.12) | **23,000** | 23,000 | `af1f10b` (== HEAD) | `51317914160` (2026-12-23T12:11Z) | 4 / 26 / 60 ms | 100.00% | **0.42%** | 62,309 / 86,809 | **ALL 0** | 23.5k ramp: missed 1.33% (43/66 ms); 24k ramp: missed 0.89% (45/64 ms) |
| **5** | #3 | **Hell Casino** *(DRAFT)* (`Spaceghost` / Nelua+C) | **22,000** | 23,000 | best `979cfe7` (latest `f71818a` == HEAD) | `48734340191` (2026-12-11T08:38Z) | 6 / 17 / 23 ms *(latest: 19/40)* | 100.00% | **0.00%** | 62,775 / 83,717 *(latest: 63,783)* | `bw_out`: **612,576** | 23k hold: p99 120 ms *(latest: p95 51 / p99 269 ms)* |
| **6** | #22 | **FantasyPilotMike** (`pilotMike` / .NET 11 `ChristmasKrampus`) | **22,000** | 23,000 | `40f5c12` (== HEAD) | `51691994646` (2026-12-25T01:38Z) | 3 / 19 / 55 ms | 100.00% | **0.45%** | **51,190** / **72,357** | **ALL 0** | 23k hold: missed 1.42% (`skipped 94`); 23.5k ramp: missed 3.56% |
| **7** | #28 | **Lantern Wars** (`RafieAmandio` / Rust) | **21,000** | 22,000 | `9b75921` (== HEAD) | `51552897560` (2026-12-24T10:35Z) | 3 / **12 / 19 ms** | 100.00% | **0.00%** | 57,162 / 79,239 | **ALL 0** | 22k hold: p99 219 ms, input p95 216 / p99 425 ms |
| **8** | #8 | **DOORBUSTER** (`miniminh` / Rust, `needs-review`) | **20,000** | 21,000 | `effe7f3` (HEAD `a9122cd` unscored) | `48659639496` (2026-12-10T23:32Z) | 10 / 27 / 34 ms | 100.00% | **0.00%** | 56,221 / 79,303 | `bw_out`: 3 | 21k hold: p99 136 ms; v5 `f2e34a9` rejected (bot special-casing) |
| **9** | #11 | **Million-Pound Fish** *(DRAFT)* (`Kashumir-Kaiser` / Rust) | **19,000** *(latest 18k)* | 20,000 | best `13a9bd7` (latest `1c80182`, HEAD `abf199e`) | `50740969586` (2026-12-21T07:31Z) | — / 30 / 38 ms *(latest: 32/46)* | 100.00% | 0.00% | 54,538 / — *(latest: 52,233)* | — | 20k hold: p99 134 ms *(latest 19k: 111/239 ms)* |
| **10** | #13 | **Openwater** (`Zeusse-Neumbi` / Rust) | **19,000** *(latest **10k**)* | 19,000 *(latest 11k)* | best `37d1723` (`5fa7a37` also 19k; **HEAD `58b1f0e` = 10k**) | `49636474991` / `51194736325` / **`51470645261`** | 12 / 25 / 47 ms *(5fa7: 26/54; 58b1: 10/13 @10k)* | 100.00% | 0.00% | 52,671 / 72,056 *(5fa7: 52,155 / 72,268)* | **ALL 0** | `37d`/`5fa7`: 19.5k/20k jitter (`p50 106 ms`); **`58b1f0e`: `USE answered late` @11k/11.5k/12k** |
| **11** | #9 | **ABYSS** (`TheFirstIstari` / C11) | **19,000** | 19,000 | best `002d47d` (latest `3e2e68a` == HEAD, score 0) | `49381752969` (2026-12-14T21:03Z) | — / 25 / 51 ms | 100.00% | 0.00% | 51,764 / — | — | 19.5k/20k jitter (139/204, 100/150 ms); latest killed by reaper bug |
| **12** | #4 | **Starfall Arena** *(DRAFT)* (`Kamkmgamer`) | **15,000** | 16,000 | `df5a3f9` (== HEAD) | `47864390172` (2026-12-07T17:21Z) | — / 33 / 83 ms | 100.00% | — | 45,937 / — | — | 16k hold: p95 1026 / p99 1160 ms, missed 0.64% |
| **13** | #5 | **Starfall Meadow** (`stohirov`) | **14,000** | 16,000 | `6849562` (== HEAD) | `47864397248` (2026-12-07T17:39Z) | — / 15 / 21 ms | 100.00% | — | 49,034 / — | — | 15k hold: p99 377 ms; 16k hold: 1007/1508 ms |
| **14** | #23 | **Ley Wars** (`batipton`) | **14,000** | 14k *(latest 15k)* | best `7eadfcf` (latest `3014d08` == HEAD) | `50960779457` (2026-12-22T03:52Z) | — / 28 / 38 ms *(latest: 12/53)* | 100.00% | — | 44,156 *(latest: 46,461)* | — | 14.5k/15k jitter (latest 15k: 271/737 ms) |
| **15** | #14 | **Stormfall** (`WyattAu` / `tidepool-uring`) | **10,000** | 12,000 | best `cb3effb` (latest `6a5b09e` == HEAD, score 0) | `50474777566` (2026-12-19T11:19Z) | — / 28 / 33 ms | 99.99% | — | 46,868 / — | — | 11k hold: 91/629 ms; 12k hold: 2001/2001 ms; latest reaper |
| **16** | #12 | **Xenofauna** (`caazzi` / Go) | **10,000** | 12,000 | best `f407340` (latest `7eacd61` == HEAD, score 0) | `49804678844` (2026-12-16T14:19Z) | — / 25 / 97 ms | 100.00% | — | 29,225 / — | — | 11k hold: 478/765 ms; 12k hold: 1596/1902 ms; latest reaper |
| — | #15 | **Sonar** (`bambieven`, `needs-review`) | UNSCORED | — | `f2b4c02` | — | — | — | — | — | — | NIC ring sizing pass |
| — | #16 | **Big Heist** (`AmmarkoV`, C11, `needs-review`) | UNSCORED | — | `e9a0717` | — | — | — | — | — | — | `recvmmsg`/`sendmmsg`+GSO, 3D client |
| — | #17 | **Surge Arena** (`MrLuis`, Pascal/LLVM, `needs-review`) | UNSCORED | — | `e895a20` | — | — | — | — | — | — | `sk_txhash`, 32 MB sndbuf, affinity pin, optional late-tick skip |
| — | #24 | **Ping of Doom** (`amritk`, Nish/LLVM, `needs-review`) | UNSCORED | — | `d142b5c` | — | *(local: 23k p99 15 ms)* | — | — | — | — | **Sleeper threat** (see §3.9) |
| — | #25 | **Four Winds** (`AnasImloul`, Rust+TS, `needs-review`) | UNSCORED | — | `4d1e4a0` | — | *(PGO trained @ 24k)* | — | — | — | — | **Sleeper threat** (see §3.9) |
| — | #26 | **The Nether's Farm** (`ZeLarpMaster`, Elixir, `needs-review`) | UNSCORED | — | `2190c9f` | — | — | — | — | — | — | Elixir server |
| — | #29 | **Firefly Hollow** (`emuthomi`, Vyto+C, `needs-review`) | UNSCORED | — | `78dce17` | — | — | — | — | — | — | Vyto→C99 + C UDP shim |

*Additional note: Openwater also has an earlier clean 19k run `5fa7a37` (`51194736325`, 2026-12-23, seed `562176535`, L3 chat window included).*

---

## 2. Upstream Governance & Meta Intelligence

### 2.1 Issue #21 — The Tick-Skipping Controversy (`missed <= 0.5%` Budget)
`Lionhearted1` opened [Issue #21](https://github.com/arjaythedev/mmo-server-challenge/issues/21) asking whether intentionally skipping a tick's send under transient peak overload (staying under the judge's `0.5%` missed-tick ceiling) is permitted. **As of 2026-12-25, the maintainer has not replied.**

| Entry | Score | Missed % | Explicit Skip Mechanism in Source | `use_late` |
|---|---:|---:|---|---:|
| **#1 Subota** (#18) | 28,000 | **0.39%** (`654,804 / 167,408,179`) | `shim_tick_wait` jumps `latest_tick` to `elapsed_ticks` and counts `ticks_skipped` | 61 |
| **#3 Snow Man's Land** (#7) | 23,000 | **0.24%** (`325,880 / 137,721,067`) | `SML_CLOCK=50` (default) resumes tick clock at wall time after 50 ms behind | 52 |
| **#4 Ghost Town** (#6) | 23,000 | **0.42%** (`574,955 / 137,462,626`) | Drops overdue ticks at peak (`bar=0.6 ms`, `max=62.0 ms`) | 1 |
| **#6 FantasyPilotMike** (#22) | 22,000 | **0.45%** (`595,931 / 131,439,379`) | `catchup 1` — server log explicitly prints `skipped 29` at 22k (`skipped 94` at 23k) | 15 |
| **#2 AGI is here, bro** (#20) | **27,000** | **0.00%** | **Disabled.** Separate branch `agi-is-here-bro-catchup` (`41b00b0`) adds `--catchup`, held back pending Issue #21 | **0** |
| **#5 Hell Casino** (#3) | 22,000 | **0.00%** | None | **0** |
| **#7 Lantern Wars** (#28) | 21,000 | **0.00%** | `LW_SKIP=0` in official run | **0** |
| **#10 Openwater** (#13) | 19,000 *(clean)* | **0.00%** | None | **0** |

**Strategic takeaway:** Four of the top six entries currently lean on the `0.5%` missed-tick window for **~+1,000 to +2,500 players** of surge buffering during hotspot convergence windows. However, **AGI proves 27,000 (28k ramp) is achievable with 0.00% missed ticks and 0 ENA drops.** Openwater should target **28,500–30,000+ cleanly** first, and treat tick-skipping strictly as a gated contingency if the maintainer explicitly greenlights Issue #21.

### 2.2 Issue #27 — Benchmark Reaper Bug (`:23` Past Every Hour)
`Lionhearted1` discovered that upstream's `benchmark-reaper.yml` invokes `date -u -d '6 hours 30 minutes ago'`, which GNU `date` mis-parses as **+5.5 hours in the future**, causing the hourly `:23` cron job to kill in-flight benchmark runs (explaining the `0` scores on latest runs of ABYSS `3e2e68a`, Stormfall `6a5b09e`, and Xenofauna `7eacd61`). **Operational rule:** trigger PR #13 reruns right after `:24` past the hour.

### 2.3 Compliance Boundary — DOORBUSTER (#8) Rejection
On 2026-12-12, `arjaythedev` rejected DOORBUSTER v5 (`f2e34a9`) for violating **No special-casing bots** (`docs/CORE.md`) in its Vortex Arena code. Keep 100% identical bot and human code paths on every frame, terrain rule, and timer.

---

## 3. Deep Technical Teardowns (Source + Fork Branches + Official Logs)

### 3.1 #1 Subota (PR #18 — `aresrolls/mmo-server-challenge@subota`, `635f37e`) — **28,000**
- **Stack:** Goose (compiled to C via `gcc -O3`) + `src/shim.c` (1,391 lines: sockets, clock, futex barrier, double-buffered board/bus, directory, SIMD). Zero heap / `malloc` in hot paths; fixed `T[N]` and bounded `T[..N]` arrays.
- **Fork branches inspected:** `subota` (`635f37e`), `names-once` (`4797c97`, experimental per-viewer name deduplication — not merged into `subota`), `notes` (`587362d`, design notes).
- **Threading:** **8 shared-nothing worker threads** owning sockets `s mod 8` end-to-end (`recvmmsg` batch 256 in README / `SYSCALL_BATCH=64` in shim → sim → 200-round spin + futex barrier → rebuild private 32 u grid → build → `sendmmsg` GSO). Zero Rayon, zero cross-thread `sk_lock`.
- **SIMD insight:** `shim_inside` and `shim_changed` check CPU flags at startup. On Ice Lake they use **256-bit AVX-512VL** (`__m256` + `__mmask8` mask compares/compress — **never 512-bit ZMM registers!**), avoiding the AVX-512 heavy frequency cliff while keeping non-FMA bit-exactness.
- **Data structures:**
  - `board::Row` is 13 packed bytes (identical to `STATE` wire record) — contiguous interior runs copy verbatim.
  - **`directory_card` (`0b951b3`):** 24-byte pre-encoded `INFO` frame per player (`DIRECTORY_CARD_BYTES = 24`, `DIRECTORY_AHEAD = 8` prefetch), fetched in one batched call.
  - **`SEG = 1,395 B`** (21 B header + 9 B `STATE` header + 105 × 13 B records, zero padding), trains up to 40 GSO segments per `sendmmsg`.
  - `SOCKET_BUFFER_BYTES = 32 << 20` (kernel doubles `setsockopt` to **64 MiB** — verified in log: `sndbuf 67108864 rcvbuf 67108864`).
- **Official 28k per-worker timing breakdown (`server-hold28000.log`, tick 38623, ~3,500 players/worker):**
  ```
  recv:     1.05–1.08 ms  ( 2.8%)
  simulate: 0.18–0.20 ms  ( 0.5%)
  barrier:  0.11–0.17 ms  ( 0.4%)
  rebuild:  1.53–1.58 ms  ( 4.1%)
  build:    9.39–9.91 ms  (25.3%)
  send:    24.97–25.90 ms (66.9%)
  busy avg: 37.35–38.73 ms | worst: 41.75–44.20 ms
  sys: u728 s1659 i894 si663 st0 (softnet p655616)
  ```
- **Limits hit at 28k:** ENA `bw_out_allowance_exceeded = 172,239,322`, `pps_allowance_exceeded = 355,506`; hold-step **`100,015 B/p/s`**; `vis = 99.99%` (`0.999925`); `missed = 0.39%`. Subota's **send phase alone is 67% of tick time**, and kernel `s + si` is **2.3× user time**!
- **Map & spawns:** **16 sites** (`4×4` cells = `100×100 u`) at `{500, 3500, 6500, 9500}²`, `0.00%` blocked, `256` hot cells. Spawns exclude `600 u` around current hotspot (~1.1% rejected).

### 3.2 #2 AGI is here, bro (PR #20 — `Lionhearted1/mmo-server-challenge@agi-is-here-bro`, `65d0353`) — **27,000 Hold / 28,000 Ramp**
- **Why this matters most for Openwater:** It is a **Rust fork of the exact same Tidepool codebase** (`2 RX + 8 Rayon workers`, **no separate sender threads**), achieving **`0.00%` missed, `100.00%` vis, `0` `use_late`, and `0` ENA drops** at 27,000!
- **Fork branches inspected:** `agi-is-here-bro` (HEAD `1645bc7`, phone UI on top of scored `65d0353`), `agi-is-here-bro-catchup` (`41b00b0`, `--catchup` held back pending Issue #21), `render` (`4065003`).
- **Exact production flags (`run.sh`):**  
  `--fan v3 --rx 2 --simd --gso-segs 46 --batch 16 --rx-pace-ms 2 --split chunks --chunks 16 --prefetch --zsort --tx-lean --build-fast --info-table`
- **6 architectural breakthroughs in `fan3.rs` / `tx3.rs` / `simd3.rs`:**
  1. **Zero-copy `iovec` scatter-gather straight from the shared `rec` table (`tx3.rs`):** For every full `SEG = 1,395 B` `STATE` datagram whose 105 records sit contiguously in `table.rec`, the worker writes **only the 30-byte header** (`21 B DATA + 9 B STATE`) into `self.buf`, then emits `iov[0] = 30 B header`, `iov[1] = 1,365 B slice in rec`. Zero user-space memcpy for the majority of all `STATE` bytes!
  2. **Socket-level `UDP_SEGMENT = 1395` + `MAX_SEGS = 46` (`46 × 1395 = 64,170 <= 65,507 B`):** Eliminates per-message `CMSG_SPACE(2)` cmsg setup and reduces GSO syscalls by ~15% vs. Openwater's `MAX_SEGS = 40`. On `EAGAIN`/`ENOBUFS`, retries via `poll(POLLOUT, 1 ms)` up to 4× instead of immediately dropping.
  3. **Fine X-bucket row sorting (`3.125 u` in crowded rows `>= 200`, `100 u` in sparse rows):** Cuts each circle chord into **one giant contiguous run** of hundreds of players with zero per-entity distance tests and zero memcpy via `iovec`. Only tiny 3–6 u slivers at chord ends run AVX2 `only`/`both`.
  4. **Pure AVX2 instead of 512-bit AVX-512F (`simd3.rs`):** Explicitly measured on `c6in.2xlarge`: 512-bit AVX-512 downclocks L1/L2 and slows sibling/kernel `sendmmsg` softirq by ~3%.
  5. **Lock-free per-client reliable `arena` (`tx3.rs::Client`):** Moves reliable resend buffer (`arena: Vec<u8>` ring) exclusively onto the fan-out path. RX threads touch only `AtomicU32` `peer_ack` and `recv_next`. **Zero mutex locks during fan-out!** Plus pre-encoded 32-byte `InfoRow` table (`--info-table`) with software prefetch **8 rows ahead** (`pf(rows.as_ptr().wrapping_add(k))`).
  6. **Steady 16-chunk socket-exclusive schedule (`--split chunks --chunks 16`) + `--rx-pace-ms 2`:** Fixed `(part, sock)` work list ensures each client is sent at the same offset every tick (halving/cutting median jitter from 17–18 ms → 6–7 ms locally; **official 27k p50 = 3 ms / p95 = 12 ms!**) AND guarantees exclusive socket ownership per worker during flush (eliminating cross-CPU `sk_lock` contention without separate sender threads). Paced 2 ms RX sleep coalesces `recvmmsg` batches and stops RX from evicting fan-out L1/L2 lines.
- **Official 27k server telemetry (`server-hold27000.log`):** Steady `sim 0.47–0.55 ms | grid 0.72–0.73 ms | fanout 34.25–38.07 ms | out 2,205–2,770 MB/s`; convergence peak `total 45.7–47.3 ms | fan 44.4–46.0 ms` (workers max/mean/min `45.9/45.0/41.4 ms`).
- **Map:** **9 sites** (`4×4` cells = `100×100 u`) at `{1500, 4500, 7500}²`, 4 layers (`free 9`, `hotspot 8`), `144` hot cells, `0.00%` blocked.
- **Lean game traffic:** `$SCAM` ticker costs only `27 B/player/s`, staggered.
- **Why it failed 28k hold:** `tick p95 62 ms / p99 235 ms`, `103,614 B/p/s` (note `missed = 0.00%`, `vis = 100%`, `use_late = 0`). It is literally at the **46–48 ms CPU + 100 KB/p/s line**.

### 3.3 #3 Snow Man's Land (PR #7 — `unorig-username`, `7695c2c`) — **23,000 Hold / 26,000 Ramp**
- **Stack:** Rust, **8 shared-nothing pinned workers**, stateless visibility, `SML_CLOCK=50` (resumes clock after 50 ms lag).
- **Notable techniques from recent commits (`7695c2c..6a87fff`):**
  - `SML_THP_OFF=1`: disables Transparent Huge Pages at startup (`prctl` / `MADV_NOHUGEPAGE`) to prevent `khugepaged` compaction stalls on tail ticks.
  - `SML_SPATIAL`: optional Morton-order session iteration inside each worker.
  - `SML_PGO=1`: opt-in PGO with a shared build-deadline guard under 600 s (noted ~1.4% on aarch64; gated on ≥5% `view+pack` win on `c6in`).
  - Cross-worker tail work-stealing in chunks of 64.
- **Official 23k log:** `ingest 1.09–1.18 ms | apply 3.17–3.24 ms | send 32.40–34.50 ms (max 42.85 ms) | tx 1,720–2,233 MB/s (1.56–1.93 Mpps)`. **Send is 88% of tick time!**
- **Why it stopped at 23k hold (despite 26k ramp!):** Its map uses **9 large `7×7` (`175×175 u`) islands** (`441` hot cells at `{2012, 5012, 8012}²`), causing heavy hotspot convergence bytes (`82.6 KB/p/s` at 23k; `93.6 KB/p/s` at 26k).

### 3.4 #4 Ghost Town (PR #6 — `0xlorenz`, `af1f10b`) — **23,000**
- **Stack:** Valk `0.12.0` native static binary (`--release --cpu native`).
- **Architecture:** Shared-nothing 8 workers across `PORT..PORT+15`, direct `recvmmsg`/`sendmmsg`, cache-resident **64 KB flat TX slab**, **1,395 B UDP GSO trains**, 32 u spatial grid with O(1) interior runs + 8-wide SIMD edge filters, `setup.sh` identical to AGI (`128 MiB` buffers, `netdev_budget=600`).
- **Map:** **16 sites** (`4×4` cells = `100×100 u`) at `{500, 3500, 6500, 9500}²`, `blocked=306 (0.19%)`, `256` hot cells.
- **Official 23k log:** `rx=0.5–0.6 ms sim=0.2 ms bar=0.0–0.6 ms vis=1.3–1.4 ms fan=31.0–42.9 ms max=62.0 ms`, `missed=0.42%`. Notice `vis` is only **1.4 ms** while `fan` (send) is **31–43 ms**!

### 3.5 #5 Hell Casino (PR #3, DRAFT — `Spaceghost`, `979cfe7` / `f71818a`) — **22,000**
- **Stack:** Nelua + C (`linux.c`, `-O3`, `-ffp-contract=off`).
- **Key lesson from capacity telemetry:** Proves the **kernel TX wall** on `c6in.2xlarge`:
  - At **22k peak:** `tx_Gbps = 20.703 (sample peak 23.930)`, `tx_kpps = 2,111.0`, **`user_cores = 1.25` vs `system_cores = 4.24`** (`5.49` total core-eq!).
  - At **23k peak:** `tx_Gbps = 26.134 (sample peak 27.938)`, `tx_kpps = 2,596.5`, **`user_cores = 1.33` vs `system_cores = 4.85`** (`6.18` total core-eq — hits wall, `p99 120 ms`!).
  - Also pioneered the **Z-order sub-cell sort**, **venue lattice**, and **46-segment GSO** credited by AGI.

### 3.6 #6 FantasyPilotMike (PR #22 — `pilotMike`, `40f5c12`) — **22,000**
- **Stack:** .NET 11 (`ChristmasKrampus`, Server GC, 8 pinned workers).
- **Notable findings from `PROGRESS.md` & `docs/threading-models.md`:**
  - **Lowest traffic in the top 7:** whole-run **`51,190 B/p/s`**, hold-step **`72,357 B/p/s`** at 22k — proving high scores are possible well below 100 KB/p/s!
  - **Explicit topology-aware pinning:** logs `siblings cpu0:[0,4] cpu1:[1,5]...` and sets `spread 0,1,2,3,4,5,6,7` (verified on real AWS host).
  - Abandoned Akka.NET after realizing `c6in.2xlarge` has **4 physical cores / 8 SMT threads** (~5 core-equivalents), not 8 real cores.
  - Uses `catchup 1` (`skipped 29` at 22k → `missed 0.45%`; `skipped 94` at 23k → `missed 1.42%`).

### 3.7 #7 Lantern Wars (PR #28 — `RafieAmandio`, `9b75921`) — **21,000** *(Best Jitter in Top 10!)*
- **Stack:** Rust, 8 workers (`net-0..7`).
- **Official 21k jitter:** **`p50 3 ms / p95 12 ms / p99 19 ms`** — **0.00% missed, 0 ENA drops**, beating every other top-10 entry on p99!
- **Key technique (`server/src/net.rs:716-736`):**
  - **Byte-paced send smoothing (`LW_PACE_MS=40`):** estimates this tick's bytes as `1.25 × last_tick_bytes` (RFC 9002 §7.7), flushes socket-by-socket in `PACE_CHUNK` steps (32 KiB) spread evenly over 40 ms via `wait_until`, interleaving `self.sweep()` every 128 viewers to keep inbound `USE` responsive!
  - **Immediate `USE` reply** on arrival rather than waiting behind end-of-tick stalls.
- **Confirmed negative experiments (in flags header):** `LW_ZC=0` (`MSG_ZEROCOPY`), `LW_REUSEPORT=0`, `LW_BUSYPOLL=0`, `LW_SKIP=0` — all tested and left **off**.
- **Failure signature at 22k:** `burst 24.45 Gbps/1ms`, `tick p99 219 ms`, `input p95 216 ms`, `softirq 16%`, `net-0..7` at 69–74% CPU; spike logs show `send 21.3–34.7 ms`, `view 8.2–17.1 ms`, `enc 2.4–4.2 ms`.

### 3.8 #8 DOORBUSTER (PR #8), #9 Million-Pound Fish (PR #11), #11 ABYSS (PR #9)
- **DOORBUSTER (`miniminh`, Rust, 20k):** Pioneered socket-level `UDP_SEGMENT` GSO, contiguous `prev4` SIMD AOI (non-FMA after fixing divergence in `v7.1`), `prev4_aabb` transit skip, staggered `S_HOTSPOT`, pinned 8 workers (`grid 1.12–1.17 ms`, `fanout 30.8–34.3 ms` @ 20k). HEAD `a9122cd` unscored; `f2e34a9` rejected for bot special-casing.
- **Million-Pound Fish (`Kashumir-Kaiser`, Rust, 19k best / 18k latest):** Uses PGO (`65f5bf2`) and async sender experiments; latest `1c80182` regressed slightly to 18k.
- **ABYSS (`TheFirstIstari`, C11, 19k best):** `MADV_NOHUGEPAGE` on arena (`32cb142` — stops THP collapse tail stalls on shared cloud hosts), small `BATCH=16` to reduce microbursts (`57ad540`), topology pinning (`03f5718`). Latest `3e2e68a` (9×9 dock pads, depth-16 TxPipeline) killed by the Issue #27 reaper bug.

### 3.9 Unscored Sleeper Threats & Cautionary Failure
- **Four Winds (PR #25, `AnasImloul/four-winds@main`, `4d1e4a0` — WATCH):** Rust + TypeScript. Ships an **AWS `c6in.2xlarge`-trained LLVM PGO profile** (`pgo/mmo-server.profdata`, trained 5 min at 24,000 bots, checksum-copied in `build.sh` so Cargo detects profile updates!), cached immutable `Info([u8; 8 + NAME_MAX])` wire frame (`pack.rs:46-59`), 1,395 B segments, and **8 perimeter shrines with Halton low-discrepancy spawns excluding shrines and connecting corridors**.
- **Ping of Doom (PR #24, `amritk`, `d142b5c` — WATCH):** Written in Nish 0.75.0 (TypeScript-syntax AOT compiler to LLVM). Multi-process preforked workers (`SharedRegion` POSIX shm, 200-spin + futex barrier), 50 u grid per parity phase, 46-seg GSO trains in 11 MB slab, batch flush every 64 msgs. *(Local claim: 23k ramp, p99 15 ms on 8 server + 24 bot loopback CPUs, no NIC limit.)*
- **Surge Arena (PR #17, `MrLuis`, `e895a20`):** Pascal/LLVM (`p3`). Sets **fixed `sk_txhash` per UDP socket** (`fa7bfef`), 32 MB `SO_SNDBUF`, worker affinity pinning, optional `P3MMO_SKIP_LATE_MS` (off by default).
- **Stormfall (PR #14, `WyattAu`, `tidepool-uring` — Cautionary Tale):** Scored only **10,000** (`12k` ramp) using `io_uring`, reinforcing that `io_uring` UDP TX does not beat inline `sendmmsg` + `UDP_SEGMENT` on `c6in.2xlarge` (detailed in [04-COMPOUNDING-MODEL-AND-PATH-TO-FIRST.md](04-COMPOUNDING-MODEL-AND-PATH-TO-FIRST.md)).

---

## 4. Terrain Geometry & Traffic Density Matrix (Top 10)

| Entry (Score) | Site Count & Layout | Pad Size (Cells / Units) | Hot Cells | Blocked % | Hold-Step B/p/s | Whole-Run B/p/s | B/p/s per 10k Players *(hold)* |
|---|---|---|---:|---:|---:|---:|---:|
| **Subota** (28k) | 16 sites, `{500, 3500, 6500, 9500}²` | `4×4` (`100×100 u`) | 256 | 0.00% | **100,015** | 71,386 | 35,720 |
| **AGI** (27k) | 9 sites, `{1500, 4500, 7500}²` | `4×4` (`100×100 u`) | 144 | 0.00% | **98,760** | 71,223 | 36,578 |
| **Snow Man's Land** (23k) | 9 sites, `{2012, 5012, 8012}²` | **`7×7` (`175×175 u`)** | 441 | 0.00% | 82,568 | 61,343 | 35,899 |
| **Ghost Town** (23k) | 16 sites, `{500, 3500, 6500, 9500}²` | `4×4` (`100×100 u`) | 256 | 0.19% | 86,809 | 62,309 | 37,743 |
| **Hell Casino** (22k) | Venue lattice *(inspected via AGI credit)* | — | — | — | 83,717 | 62,775 | 38,053 |
| **FantasyPilotMike** (22k) | Legal spawn `140,875` cells | — | — | — | **72,357** | **51,190** | **32,890** |
| **Lantern Wars** (21k) | — | — | — | — | 79,239 | 57,162 | 37,733 |
| **DOORBUSTER** (20k) | 4 layers (`free 3`, `hotspot 2`) | — | — | 0.00% | 79,303 | 56,221 | 39,652 |
| **Openwater** (19k clean) | 9 sites, `ORIGINS = [68, 188, 308]` (`{1787.5, 4787.5, 7787.5}²`) | **`7×7` (`175×175 u`)** | 441 | 0.00% | 72,056 | 52,671 | **37,924** |

**Key geometric insight (Subota README, verified over 41 seeds × 300 jumps):**  
Because `tide-bot` follows a 4-neighbor Manhattan BFS flow field toward the hotspot, a jump between **axis-aligned** `4×4` (`100×100 u`) pads spaced 3,000 u apart keeps travelling crowds in **parallel lanes** (fewer players mutually visible during transit). Openwater's **`7×7` (`175×175 u`) pads** have **3.06× larger area** (`49` vs `16` cells), allowing off-axis jumps up to ±175 u that funnel chasers diagonally into one corner point! Switching to **16 sites of `4×4` at `{500, 3500, 6500, 9500}²`** puts every jump axis-aligned at 2,900–3,000 u (`35,720 B/p/s` per 10k in Subota vs Openwater's `37,924` — **−5.8% hold-step bytes/player/s**, and even sharper during migration peaks).
