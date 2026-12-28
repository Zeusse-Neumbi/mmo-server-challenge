# 00 — Executive Summary: Openwater Path to #1

**Snapshot date:** 2026-12-25 (~03:50 CET)  
**Target competition:** [`arjaythedev/mmo-server-challenge`](https://github.com/arjaythedev/mmo-server-challenge) (PR #13, deadline **2026-12-26**)  
**Official benchmark host:** AWS `c6in.2xlarge` (8 vCPU = 4 physical Intel Xeon Platinum 8375C @ 2.90 GHz cores, Ice Lake, SMT siblings `0,4 / 1,5 / 2,6 / 3,7`, Linux `7.0.0-1021-aws`, `ens5` 8 txq / 8 rxq, MTU 9001, 12.5 Gbps baseline / 40 Gbps burst ENA) vs. `c6in.8xlarge` (32 `tide-bot` shards on ports `7000..7015`).

> [!NOTE]
> **STAGE 0 RESCUE VERIFIED (`b4010cd`, official run `51745367559`, 2026-12-25 08:04Z):**  
> Upstream PR #13 (`origin/submission/openwater-zeusse-neumbi`) recovered from the broken `58b1f0e` (`10,000`) to **`19,000` players** (`0.00%` missed, `0` ENA drops, `100.00%` vis, `51,723 B/p/s` tie-break / `71,444 B/p/s` hold-step, `p50/p95/p99 = 12/28/94 ms`). `rebase_ticks=20` fixed the `p50=106 ms` schedule-shift poison (`106 → 13 ms` at 20k; `105 → 12 ms` at 19.5k), while 19.5k/20k genuinely saturates >50 ms for ~50–57 consecutive convergence ticks (`late 100–107`). Roadmap expectations below are calibrated to this measurement.

---

## 1. Headline Conclusion

**Yes — Openwater can realistically challenge and beat #1 (28,000) in pure, compliant Rust with zero tick-skipping and zero ENA drops, targeting 28,500–30,000+ players.**

The single strongest proof point on the live leaderboard is **#2 AGI is here, bro (PR #20, `Lionhearted1`)**: it is literally a **Rust Tidepool fork** (`io threads 2 | fan-out threads 8`, inline worker sends, no separate sender threads) running on the exact same `c6in.2xlarge` hardware and frozen v1 core rules.

- **#1 Subota (PR #18)** holds **28,000**, but only by skipping ticks (`missed = 0.39%`, `use_late = 61`) and saturating the ENA NIC (`bw_out_allowance_exceeded = 172,239,322`, `pps_allowance_exceeded = 355,506`, hold-step `100,015 B/p/s`, vis `99.99%`).
- **#2 AGI (PR #20)** holds **27,000** (and passed **28,000 ramp!**) with **`0.00%` missed ticks**, **`100.00%` visibility**, **`0` `use_late`**, and **ALL ENA counters `0`** (`98,760 B/p/s` hold-step).
- **Openwater best clean (`37d1723` / `5fa7a37`)** holds **19,000** (`35.4 ms` steady / `47.9 ms` peak fanout at 1.37 GB/s), whereas AGI runs **27,000** in virtually identical tick time (`34.3–38.1 ms` steady / `46.0 ms` peak fanout at **2.67 GB/s** — **1.95× throughput per tick**).

That **+8,000 to +9,000 player gap** is not a Rust limit or a NIC limit. It comes from 6 concrete, well-understood engineering gaps in Openwater's current data path, SIMD choice, scheduling, clock rebase threshold, and terrain geometry — all verified directly from upstream source code and official AWS benchmark logs.

---

## 2. Live Top-10 Leaderboard Snapshot (2026-12-25)

| Rank | Entry (PR) | Author / Lang | Best Hold (Ramp) | Hold p95 / p99 | Missed % | Hold-Step / Whole B/p/s | ENA Exceeded | Primary Secret |
|---:|---|---|---:|---:|---:|---:|---|---|
| **1** | **Subota** (#18) | `aresrolls` / Goose+C | **28,000** (28k) | 27 / 57 ms | **0.39%** | 100,015 / 71,386 | `bw_out` **172.2M**, `pps` **355.5k** | 8 shared-nothing workers, 16-site 4×4 map, 1,395 B GSO, 256-bit AVX-512VL, `directory_card`, tick skip |
| **2** | **AGI is here, bro** (#20) | `Lionhearted1` / **Rust (Tidepool fork)** | **27,000** (**28k**) | **12** / 80 ms | **0.00%** | 98,760 / 71,223 | **0** | 3.125 u X-buckets, zero-copy `iovec` + sock `UDP_SEGMENT` 1,395 B × 46, AVX2, lock-free `arena`, steady 16 chunks, `rx-pace-ms 2`, `InfoRow` |
| **3** | **Snow Man's Land** (#7) | `unorig-username` / Rust | **23,000** (**26k**) | 16 / 52 ms | **0.24%** | 82,568 / 61,343 | **0** | Shared-nothing 8 pinned workers, 64-player chunk work-stealing, `SML_THP_OFF=1`, `SML_CLOCK=50` |
| **4** | **Ghost Town** (#6) | `0xlorenz` / Valk 0.12 | **23,000** (23k) | 26 / 60 ms | **0.42%** | 86,809 / 62,309 | **0** | Shared-nothing 8 workers, 64 KB flat TX slab, 1,395 B GSO, 16-site 4×4 map |
| **5** | **Hell Casino** (#3, DRAFT) | `Spaceghost` / Nelua+C | **22,000** (23k) | 17 / 23 ms | **0.00%** | 83,717 / 62,775 | `bw_out` 612.6k | Z-order sub-cell sort, venue lattice, 46-seg GSO; proves kernel TX ceiling (`4.85` sys cores @ 23k) |
| **6** | **FantasyPilotMike** (#22) | `pilotMike` / .NET 11 | **22,000** (23k) | 19 / 55 ms | **0.45%** | **72,357** / **51,190** | **0** | Lowest B/p/s in top 7, topology-aware SMT pinning, `catchup 1` (`skipped 29`) |
| **7** | **Lantern Wars** (#28) | `RafieAmandio` / Rust | **21,000** (22k) | **12 / 19 ms** | **0.00%** | 79,239 / 57,162 | **0** | Best jitter in top 10 (`LW_PACE_MS=40` byte-pacing), immediate `USE` reply |
| **8** | **DOORBUSTER** (#8, `needs-review`) | `miniminh` / Rust | **20,000** (21k) | 27 / 34 ms | **0.00%** | 79,303 / 56,221 | `bw_out` 3 | Socket-level `UDP_SEGMENT`, pinned workers (v5 rejected for bot special-casing) |
| **9** | **Million-Pound Fish** (#11, DRAFT) | `Kashumir-Kaiser` / Rust | **19,000** (20k) | 30 / 38 ms | **0.00%** | — / 54,538 | — | Latest `1c80182` scored 18k; uses PGO |
| **10*** | **Openwater** (#13) | `Zeusse-Neumbi` / Rust | **19,000** (`b4010cd` 19k) | 28 / 94 ms (`b4010cd`) | **0.00%** | 71,444 / 51,723 | **0** | Stage 0 rescued `58b1f0e` (10k → 19k); `rebase_ticks=20` fixed `p50` poison (`106 → 13 ms` @ 20k) |

*Ranking reflects best verified hold score (and latest `b4010cd` Stage 0 HEAD is back to **19,000**). Also watch unscored sleepers **`Four Winds` (PR #25, AWS-trained PGO + Halton spawns + cached `Info`)** and **`Ping of Doom` (PR #24, Nish/LLVM, 23k p99 15 ms local)**.*

---

## 3. Master Compounding Roadmap (Stages 0 → 3)

Estimates below are **modeled ranges** calibrated against official `c6in.2xlarge` logs (not naive sums of standalone gains — see [04-COMPOUNDING-MODEL-AND-PATH-TO-FIRST.md](04-COMPOUNDING-MODEL-AND-PATH-TO-FIRST.md) for the Amdahl's Law and $O(N^2)$ hotspot scaling derivation).

| Stage | Bundle | Cumulative Effort | Conservative | Expected | Optimistic | Missed / ENA Target | Fair-Play Status |
|---|---|---:|---:|---:|---:|---|---|
| **Previous HEAD** | `58b1f0e` (`--tx-mode sender --senders 8`) | — | 10,000 | **10,000** *(measured)* | 10,000 | `USE` late 0.213% | Superseded |
| **Stage 0 (`b4010cd`)** | `OPT-01` revert sender → inline + `OPT-02` `rebase_ticks=20` + `OPT-03` AVX2 (no 512-bit ZMM) | Done | 19,000 | **19,000** *(measured)* | 19,000 | 0.00% / 0 | 100% clean (`p50` `106→13 ms` @ 20k; AVX2 masked by ±2–4% host/`rustc 1.101.0` variance) |
| **Stage 1 (`#139`)** | AGI-parity Rust core: `+ OPT-04` (zero-copy `iovec`, `SEG=1395`, `MAX_SEGS=46`, sock `UDP_SEGMENT`, `EAGAIN` `poll`) + `OPT-05` (lock-free `arena`) + `OPT-06` (3.125 u / 100 u X-buckets) + `OPT-07a` (steady 16-chunk sock-exclusive) + `OPT-08` (`InfoRow` + prefetch) + `OPT-09` (2 ms paced RX) | +6–10 hrs | 24,500 | **26,000** | 27,000 | 0.00% / 0 | 100% clean *(still on `7×7` pads until Stage 2 `OPT-12`)* |
| **Stage 2 (`#140`)** | **#1 Contender Stack (prioritize `OPT-12` 4×4 16-site map & `OPT-13` Halton first):** `+ OPT-10` (byte-pacing `35–40 ms` + immediate `USE`) + `OPT-11` (`SO_SNDBUF=64 MiB`, `IP_PMTUDISC_DO`, `sk_txhash`) + `OPT-12` (`4×4` pads, 16-site `{500,3500,6500,9500}²` map) + `OPT-13` (Halton spawns) + `OPT-14` (wire hygiene) + `OPT-15` (AWS-trained PGO + `panic="abort"`; `lto="fat"` & `CGU=1` already enabled) + `OPT-16` (`PR_SET_THP_DISABLE` + SMT pinning) | +6–10 hrs | 27,500 | **28,500–29,000** | 30,000 | 0.00% / 0 | 100% clean |
| **Stage 3 (`#141`, Stretch)** | `OPT-07b` (replace Rayon + RX threads with 8 shared-nothing TPC workers + spin/futex barrier + 64-chunk tail stealing; subsumes `OPT-09`) | +8–14 hrs | 28,500 | **29,500–30,000** | 31,000 | 0.00% / 0 | 100% clean |
| **Policy Contingency** | Tick-skipping under overload (only **if** maintainer approves open [Issue #21](https://github.com/arjaythedev/mmo-server-challenge/issues/21)) | +1–2 hrs | +1,000 | **+1,500** | +2,000 | ≤0.45% | **Unruled / High Risk** |

---

## 4. Top 5 Highest-Leverage Actions Right Now

1. **Undo `58b1f0e` (`OPT-01`) + fix `rebase_ticks=20` (`OPT-02`) + disable 512-bit AVX-512F (`OPT-03`)** — **1–2 hrs**, immediately recovers **+10,000 to +11,500** over HEAD (`10k → 20k–21.5k`).
2. **Eliminate user-space copies & per-message cmsg (`OPT-04`) + lock-free reliable arena (`OPT-05`)** — cuts both user-space memcpy and 20,000 mutex locks/tick (`s.st.lock()`), yielding **+2,500 to +3,500** compounded.
3. **Adopt 3.125 u / 100 u X-bucket row sorting (`OPT-06`) + steady 16-chunk socket-exclusive schedule (`OPT-07a`) + `InfoRow` + prefetch (`OPT-08`)** — creates huge contiguous zero-copy `iovec` runs and removes cross-CPU `sk_lock` contention without sender threads (**+2,800 to +4,000** compounded on top).
4. **Tighten map geometry from `7×7` (9 sites) to `4×4` (16 sites at `{500,3500,6500,9500}²`) (`OPT-12`) + Halton spawns (`OPT-13`)** — directly lowers peak $O(N^2)$ hotspot bytes/player/s across **every** bottleneck (user CPU, kernel TX, `100 KB/p/s` bot cap, and ENA).
5. **Smooth microbursts & stabilize tail (`OPT-10` byte-pacing + `OPT-15` AWS-trained PGO + `OPT-16` THP off + SMT pinning)** — keeps p99 below 100 ms right up to the **29k–30k** physical ceiling.

**Operational note (Issue #27):** Upstream's `benchmark-reaper.yml` cron currently runs at `:23` past the hour with a GNU `date -u -d '6 hours 30 minutes ago'` bug that kills live benchmark runs. Schedule official PR reruns immediately after `:24` past the hour so they finish before the next reaper firing.

---

## 5. Report Suite Navigation

| File | Scope |
|---|---|
| [00-EXECUTIVE-SUMMARY.md](00-EXECUTIVE-SUMMARY.md) | This file — urgent `58b1f0e` alert, top-10 snapshot, master roadmap, immediate action order. |
| [01-LIVE-LEADERBOARD-AND-COMPETITOR-TEARDOWN.md](01-LIVE-LEADERBOARD-AND-COMPETITOR-TEARDOWN.md) | Complete 23-PR live leaderboard, Issue #21 / #27 / DOORBUSTER governance notes, deep code & artifact teardowns of top 11 + sleepers (`Four Winds`, `Ping of Doom`, `Surge Arena`) + terrain geometry matrix. |
| [02-OPENWATER-DIAGNOSIS-AND-58B1F0E-AUTOPSY.md](02-OPENWATER-DIAGNOSIS-AND-58B1F0E-AUTOPSY.md) | Forensic autopsy of `58b1f0e` (`51470645261`) 19k→10k collapse, repo branch drift, 18-dimension matrix vs. AGI & Subota, and file-by-file inventory of Openwater's 9 structural bottlenecks. |
| [03-OPTIMIZATION-CATALOG-AND-GAIN-ESTIMATES.md](03-OPTIMIZATION-CATALOG-AND-GAIN-ESTIMATES.md) | Detailed catalog of `OPT-01`..`OPT-16` with target files/symbols, implementation blueprints, standalone conservative/expected/optimistic player-gain estimates, ROI ranking, rejected anti-patterns, and Issue #21 tick-skipping analysis. |
| [04-COMPOUNDING-MODEL-AND-PATH-TO-FIRST.md](04-COMPOUNDING-MODEL-AND-PATH-TO-FIRST.md) | Quantitative capacity physics (`c6in.2xlarge` CPU, $O(N^2)$ traffic, `100 KB/p/s`, ENA), compounding interaction matrix, phased stacks diagram, external systems research synthesis (`io_uring`, `MSG_ZEROCOPY`, `sk_txhash`, Ice Lake AVX-512, PGO/BOLT, allocators), and 24–36 hour playbook. |
