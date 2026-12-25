# 04 — Compounding Model, External Systems Research & Path to #1

This report explains (1) the exact physics of the `c6in.2xlarge` ceiling, (2) **which optimizations compound multiplicatively vs. suffer Amdahl's Law diminishing returns**, (3) cumulative phased score projections from 10k → 30k+, (4) synthesized external systems research applied to Openwater, and (5) a concrete 24–36 hour execution playbook before the **2026-12-26** deadline.

---

## 1. Quantitative Capacity Physics on `c6in.2xlarge`

A submission passes a hold step at $N$ players **only if it stays beneath all three simultaneous walls** during the worst 60-second hotspot convergence peak:

### Wall 1: The 50 ms CPU Wall (4 Physical Cores / 8 SMT ≈ 5.0–5.5 Core-Equivalents)
$$T_{\text{tick}}(N) = T_{\text{rx}}(N) + T_{\text{sim+grid}}(N) + T_{\text{aoi+pack}}(N) + T_{\text{send}}(N) + T_{\text{sync/tail}}(N) \le 50\text{ ms}$$
Measured decompositions on `c6in.2xlarge` show how strongly **kernel `sendmmsg`/GSO dominates** at high $N$:
- **Subota @ 28,000** (`server-hold28000.log`): `recv 1.06 ms (2.8%)` + `sim 0.19 ms (0.5%)` + `barrier 0.14 ms (0.4%)` + `rebuild 1.55 ms (4.1%)` + `build 9.65 ms (25.3%)` + **`send 25.43 ms (66.9%)`** = **`38.0 ms` avg / `44.2 ms` worst**.
- **Hell Casino @ 22k → 23k** (`server-hold22000/23000.log`): `user_cores = 1.25 → 1.33` vs. **`system_cores = 4.24 → 4.85`** (**78.5% of all CPU is inside the kernel!**).
- **Snow Man's Land @ 23k**: `ingest 1.1 ms` + `apply 3.2 ms` + **`send 33.5 ms` (88% of tick time!)**.

### Wall 2: Superlinear $O(N^2)$ Hotspot Traffic & the `100,000 B/p/s` Rule
Because 40% of bots converge onto the same 300-unit hotspot disc, crowd density grows linearly with $N$, so each crowded bot sees linearly more neighbors:
$$\text{B/p/s}(N) \approx a + b \cdot N \implies \text{Total Bytes/s}(N) \approx a N + b N^2$$
Calibrated against official hold-step numbers:
- Openwater clean (`19k`): `72,056 B/p/s` (`3,792 B/p/s` per 1k players) → `1.37 GB/s` avg.
- AGI (`27k` pass / `28k` fail): `98,760 B/p/s` (`27k`, `2.67 GB/s`) → `103,614 B/p/s` (`28k`, `2.90 GB/s`).
- Subota (`28k` pass): `100,015 B/p/s` (`3,572 B/p/s` per 1k players, `2.80 GB/s` avg) — **5.8% leaner per 1k players** than Openwater's `7×7` map!

**Consequence for gain modeling:**  
Because $T_{\text{send}}$ scales with total bytes ($O(N^2)$ in the hotspot), **doubling CPU efficiency does NOT double player count** — it multiplies $N$ by roughly **$\sqrt{1.5\text{ to }1.8} \approx 1.25\text{ to }1.35\times$** in the hotspot-dominated regime (equivalently, a **10% tick-time cut ≈ +5.5–6.5% players**, while a **10% B/p/s cut ≈ +6.5–7.5% players**).

### Wall 3: AWS `c6in.2xlarge` ENA Bandwidth & PPS Allowance
- `c6in.2xlarge` provides **12.5 Gbps baseline** and bursts up to **40 Gbps** on ENA token buckets (`bw_out_allowance_exceeded`, `pps_allowance_exceeded` in `ethtool -S ens5`).
- At **27k** (`2.67 GB/s ≈ 21.3 Gbps` avg), AGI had **ALL ENA counters `0`**.
- At **28k** (`2.80 GB/s ≈ 22.4 Gbps` avg, plus convergence spikes >30 Gbps), Subota triggered **`bw_out_allowance_exceeded = 172.2M`** and **`pps_allowance_exceeded = 355.5k`**!
- **Implication:** Reaching **29k–30k** *cleanly* requires **both** lowering `B/p/s` (`OPT-12` 16-site `4×4` map + `OPT-13` Halton spawns + `OPT-04` exact 1,395 B stride) **and** flattening 1 ms bursts (`OPT-10` byte-pacing over `35–40 ms`, cutting peak microburst Gbps from ~30+ Gbps closer to ~23–25 Gbps).

---

## 2. Compounding Interaction Matrix

Why **naive addition** of `OPT-02..16` standalone expected gains (`~+16,550` → `35,550`) is wrong — and why the **real compounded stack lands at `28,500–30,500` (+9,500 to +11,500 over 19k)**:

| Interaction Type | Optimization Pair / Group | Exact Effect |
|---|---|---|
| **Super-additive (Multiplicative)** | `OPT-06` (`3.125 u` X-buckets) × `OPT-04` (zero-copy `iovec`) | Fine X-buckets turn fragmented 25 u cell spans into **long contiguous runs of hundreds of players**, directly raising the fraction of `STATE` datagrams eligible for zero-copy `iovec` from ~30–40% to **~65–80%**! |
| **Super-additive (Cross-wall)** | `OPT-12` (`4×4` 16-site map) × **entire CPU stack** (`OPT-03..08, 15`) | Lowering peak bytes/player/s cuts **user-space `build`, kernel `sendmmsg`, `100 KB/p/s` bot cap, AND ENA burst allowance** simultaneously. Every CPU gain goes further on a leaner map! |
| **Super-additive (Tail stack)** | `OPT-02` (`rebase_ticks=20`) × `OPT-10` (`LW_PACE_MS`) × `OPT-16` (`THP off`) | Together eliminate three independent p99 cliffs (schedule-shift poison, 1 ms burst queue spikes, `khugepaged` compaction pauses), letting steady utilization sit at ~90–94% of the 50 ms budget instead of ~75–80%! |
| **Super-additive (Clock + TX)** | `OPT-03` (AVX2 instead of AVX-512F) × TX-heavy regime | Because 67–78% of CPU time runs inside kernel `sendmmsg`/softirq on the same physical core, removing AVX-512 downclocking speeds up the **kernel send phase too**, not just the SIMD loop! |
| **Sub-additive (Amdahl's Law)** | `OPT-06` + `OPT-08` + `OPT-15` (all user-space CPU) | Cutting user-space AOI/pack from ~12 ms → ~6 ms frees 6 ms out of 45 ms (`13%`), leaving **kernel TX as 75–80% of the remaining tick**! This is the exact reason standalone gains shrink ~0.6× when stacked. |
| **Sub-additive (Overlap)** | `OPT-05` (lock-free `arena`) + `OPT-07a` (socket-exclusive chunks) | Both cut cross-core coherence stalls during fan-out; stacking captures ~80–85% of their combined standalone benefit. |
| **Mutually exclusive / Subsumed** | `OPT-07a` vs. `OPT-07b`; `OPT-07b` subsumes `OPT-09` | Choose **either** steady 16-chunk Rayon (`OPT-07a` + `OPT-09`) **or** shared-nothing 8-worker TPC (`OPT-07b`, which has no RX threads to pace). |
| **Superseding** | `OPT-01` replaces `58b1f0e` | Restores clean baseline before measuring anything else. |

---

## 3. Cumulative Phased Score Trajectory

```mermaid
flowchart LR
    H["HEAD 58b1f0e<br/>10,000 (measured)<br/>USE late 0.213%"] --> S0["Stage 0: OPT-01..03<br/>20,500 est.<br/>(19.5k-21.5k, 1-2h)"]
    S0 --> S1["Stage 1: +OPT-04..09<br/>26,800 est.<br/>(25.5k-27.8k, +6-10h)"]
    S1 --> S2["Stage 2: +OPT-10..16<br/>29,200 est.<br/>(28.0k-30.5k, +6-10h)"]
    S2 --> S3["Stage 3: OPT-07b TPC<br/>30,200 est.<br/>(29.0k-31.5k, +8-14h)"]
    S2 -.->|"Only if Issue #21<br/>approved"| P21["Tick-Skip Contingency<br/>+1.0k to +2.0k"]
```

| Stage | Bottleneck Mix (at Stage Peak) | Expected Peak `B/p/s` *(hold-step)* | Total Tick Budget Used *(est.)* | Projected Hold Score (Cons. / Exp. / Opt.) | Beats #1 (`28k`)? |
|---|---|---:|---:|---:|---|
| **Clean baseline (`37d`/`5fa7`)** | ~45% AOI/pack/locks, ~55% TX/cmsg/jitter | 72,268 @ 19k | 37.4 avg / 47.9 peak | **19,000** *(measured)* | No (−9k) |
| **Stage 0 (`b4010cd`, `OPT-01..03`)** | Same arch, no rebase poison (`p50` `106→13 ms` @ 20k); AVX2 slope `-2.9%` | 71,444 @ 19k *(114,247 pk)* | 38.4 avg / 49.8 peak | **19,000** *(measured)* | No (−9k) |
| **Stage 1 (`#139`, `+OPT-04..09`, AGI-parity)** | ~28% build/grid, **~72% kernel TX** (`7×7` pads still active) | ~94,000 @ 26k | ~35 avg / ~45 peak | 24,500 / **26,000** / 27,000 | Close (−1k to −2k) |
| **Stage 2 (`#140`, `+OPT-10..16`, `OPT-12/13` first)** | ~22% build/grid (PGO; `lto="fat"`/`CGU=1` already on), **~78% kernel TX** (smoothed!) | **~95,000–99,000 @ 28.8k** | ~37 avg / ~44–46 peak | 27,500 / **28,500–29,000** / 30,000 | **Yes (clean 0% missed, 0 ENA!)** |
| **Stage 3 (`#141`, `OPT-07b` TPC + tail steal)** | ~19% build, ~79% TX, ~2% sync/recv | ~98,000–102,000 @ 29.8k | ~38 avg / ~45 peak | 28,500 / **29,500–30,000** / 31,000 | **Yes (+1.5k–2k margin)** |

> [!NOTE]
> **Post-`b4010cd` (`51745367559`) hold19000 linear calibration:**  
> Fitting `fanout(ms)` against egress `GB/s` across all 62 hold windows yields **`22.45 ms + 10.96 ms/(GB/s)`** on `5fa7a37` (`51194736325`, `rustc 1.100.1`, seed `562176535`) vs. **`24.09 ms + 10.64 ms/(GB/s)`** on `b4010cd` (`51745367559`, `rustc 1.101.0`, seed `520651893`). Three takeaways validate the roadmap:
> 1. **>60% of steady fanout (`22.5–24.1 ms`) is fixed per-player/per-tick overhead** (`s.st.lock()`, LPT + shared-socket `sk_lock`, per-message cmsg, unpaced RX, `25×25` cells) — every item is targeted by Stage 1 (`#139`).
> 2. **Constant-bandwidth hotspot-rotation spike:** `t=26923` (`2,165.9 MB/s`, `45.55 ms`, `late 0`) jumped **`+4.29 ms` avg (`+6.55 ms` worst)** to `t=27021` (`2,170.6 MB/s`, `49.84 ms`, `late 81`) at virtually identical throughput — pure AOI/`INFO`/lock/LPT churn addressed directly by `#147`, `#150`, `#152`, and `#153`.
> 3. **Traffic peaks hit `114,247 B/p/s` on `7×7` pads** (seed `520651893`), confirming `OPT-12` (`4×4` 16-site map) and `OPT-13` (Halton spawns) should lead Stage 2 immediately after Stage 1. Also note `Cargo.toml` already enables `lto = "fat"` and `codegen-units = 1`, so `OPT-15` covers PGO + `panic = "abort"` only.

*Sanity check against Wall 2:* At 29,200 players on a **16-site `4×4` map** with Halton spawns (`OPT-12` + `OPT-13`), scaling Subota's measured `3,572 B/p/s per 1k` (adjusted −3% to −6% for Halton/hygiene vs. Subota's zero-ext map) gives **`~97k–101k B/p/s`**, sitting right at the `100 KB/p/s` hold-step edge! Pushing cleanly past **31k** without changing core visibility rules hits Wall 2 (`100 KB/p/s`) unless ambient/migration density is reduced further (e.g., optimal `4×4` spacing or `SPAWN_CLEARANCE`).

---

## 4. External Systems Research Synthesis (Internet Findings Applied)

Synthesized from Linux networking docs, AWS ENA engineering guidance, Intel Xeon Ice Lake documentation, and Rust compiler optimization benchmarks:

1. **AWS `c6in.2xlarge` ENA limits & offloads:**  
   - 12.5 Gbps baseline / 40 Gbps burst allowance; `ethtool -S ens5` exposes `bw_out_allowance_exceeded` and `pps_allowance_exceeded` — both already appear verbatim in upstream's `ena_after.txt`.
   - `MTU 9001` jumbo frames apply only if both ends agree; external UDP payloads stay capped at `1,395–1,400 B` for `tide-bot` compatibility, so **`UDP_SEGMENT` (GSO) up to 46 segments (`64,170 B`)** is the single largest kernel TX multiplier on ENA (batches skb traversal, route lookup, and netfilter hooks 46× per message).
   - Flattening 1 ms bursts (`OPT-10`) keeps token-bucket consumption inside ENA's instantaneous allowance (zero `bw_out_allowance_exceeded` even near 22–24 Gbps sustained!).

2. **`sendmmsg` + `UDP_SEGMENT` vs. `MSG_ZEROCOPY` vs. `io_uring` `IORING_OP_SEND_ZC`:**  
   - Industry crossover benchmarks show `MSG_ZEROCOPY` / `SEND_ZC` only break even when **payloads exceed ~16–32 KB per syscall message** and completion reclamation can be amortized across thousands of sockets. Below ~4–10 KB (typical single-viewer ticks in MMO fan-out where PilotMike measured ~60% of trains are small/`TICK_END`-only!), page-pinning, `skb_shared_info` refcounting, and `MSG_ERRQUEUE` reads **lose** to plain `sendmmsg` + `UDP_SEGMENT`!
   - Matches upstream evidence: Stormfall (`io_uring`) = 10k; Lantern Wars tested & disabled `LW_ZC=0`.

3. **Linux `sk_lock`, `SO_REUSEPORT`+BPF, XPS, `sk_txhash`, `SO_INCOMING_CPU`, `SO_BUSY_POLL`:**  
   - Multiple threads calling `sendmmsg` concurrently on the same UDP socket serialize on kernel socket locks (`sk_lock`) and bounce `sock` cache lines across physical cores. **Exclusive per-socket ownership (`OPT-07a/b`)** eliminates this cleanly without `SO_REUSEPORT` complexity.
   - Setting a fixed `sk_txhash` (Linux `setsockopt`/socket steering, used by Surge Arena `fa7bfef`) stabilizes ENA TX queue selection per socket alongside `dev_weight_tx_bias=2`.
   - `SO_BUSY_POLL` helps **ultra-low-latency sparse RPC** (`<50 µs` RTT), **not** saturated 20 Hz batch fan-out — on 4 physical cores it burns cycles needed for `sendmmsg`.

4. **Intel Xeon Platinum 8375C (Ice Lake) AVX-512 Frequency Scaling & SMT:**  
   - Unlike Skylake-X, Ice Lake has smaller frequency steps, **yet heavy 512-bit ZMM (`AVX-512F`) workloads still trigger license-level turbo downclocking** (affecting the *entire* core and its SMT sibling — including kernel `sendmmsg`/softirq!).
   - Both **pure 256-bit AVX2** (AGI) and **light 256-bit AVX-512VL** (`__m256` + `__mmask8`, Subota) stay out of the heavy 512-bit license tier. Because SMT siblings share execution ports and L1/L2, filling physical cores `0,1,2,3` before SMT siblings `4,5,6,7` (`OPT-16`) prevents uneven contention.

5. **Rust PGO, LLVM BOLT, Allocators & Barriers:**  
   - **PGO (`-C profile-use`):** Proven 3–8% CPU gain on hot branch-heavy Rust servers when trained on realistic 22k–26k traffic (Four Winds `build.sh` checksum trick avoids Cargo stale-cache bugs).
   - **LLVM BOLT:** Can add another 1–3% instruction-cache layout gain, **but** requires a separate LBR `perf record` pipeline and post-link rewrite — poor ROI under the 10-minute `build.sh` deadline right before Dec 26.
   - **`mimalloc` / `jemalloc`:** Good fallback, **zero benefit** once the tick hot path is zero-allocation (`Vec` pools + `arena` + `Tx3.buf`).
   - **Custom spin+futex barrier vs. Rayon:** Subota's 200-round spin + futex barrier costs **`0.11–0.17 ms`**, beating Rayon's work-stealing broadcast flush when workers are strictly balanced (`OPT-07b`).

---

## 5. Concrete 24–36 Hour Execution Playbook (Before 2026-12-26)

1. **Hour 0–1 (Emergency Checkpoint — Target 20k+):**
   - Fast-forward/reconcile local `main` (`d226914`) to `origin/main` (`92faf25`).
   - Apply `OPT-01` (revert `run.sh` to `--tx-mode inline`), `OPT-02` (`rebase_ticks=20`), `OPT-03` (AVX2 default in `simd.rs`).
   - Run `cargo test`, `bash scripts/check_file_limits.sh`, `tide-bot --mode check`.
   - Push to PR #13 **immediately after `:24` past the hour** (avoiding Issue #27 reaper) to replace the embarrassing `10,000` score with a safe **`20,000–21,500`** checkpoint!
2. **Hour 2–10 (Stage 1 — Target 26k–27.5k, AGI-parity):**
   - Implement in strict A/B order, testing bit-exact visibility & conformance after each: `OPT-05` (lock-free `arena`) → `OPT-04` (zero-copy `iovec` + `SEG=1395` + `MAX_SEGS=46` + sock `UDP_SEGMENT` + `poll` retry) → `OPT-07a` (steady 16-chunk socket-exclusive) → `OPT-09` (2 ms paced RX) → `OPT-06` (`3.125 u` / `100 u` fine X-buckets + chord walk) → `OPT-08` (`InfoRow` + `_mm_prefetch`).
   - Checkpoint PR #13 again right after `:24` — lock in **`26,000–27,500`**.
3. **Hour 11–20 (Stage 2 — Target 28.5k–30k+, Take #1!):**
   - Land `OPT-12` (`16 × 4×4` map at `{500,3500,6500,9500}²`) + `OPT-13` (Halton spawns, `600 u` clearance) + `OPT-14` (wire hygiene).
   - Land `OPT-11` (`SO_SNDBUF=64 MiB`, `IP_PMTUDISC_DO`, `sk_txhash`) + `OPT-16` (`PR_SET_THP_DISABLE`, SMT pinning) + `OPT-10` (byte-pacing `35–40 ms` + immediate `USE`).
   - Record **AWS-matched PGO profile** (or best Ice Lake profile) and enable `OPT-15` (fat LTO / `CGU=1` / checksum-keyed PGO with plain fallback).
   - Verify `tide-bot --mode check` CONFORMANT + local 5-min hold + `check_file_limits.sh`, then push PR #13 right after `:24`!
4. **Hour 21+ (Optional Stage 3 Stretch / Insurance):**
   - Only if Stage 2 needs another +1k–2k (e.g., if `Four Winds` #25 or `Ping of Doom` #24 jumps past 29k): attempt `OPT-07b` (shared-nothing 8-worker TPC + spin/futex + 64-chunk steal) on a **separate branch**, never jeopardizing the verified Stage 2 PR #13 HEAD.
   - Monitor upstream [Issue #21](https://github.com/arjaythedev/mmo-server-challenge/issues/21) for any maintainer ruling on tick-skipping.
