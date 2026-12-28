# 02 — Openwater Diagnosis & `58b1f0e` Autopsy

This report documents (1) the forensic root-cause autopsy of why Openwater's latest PR #13 HEAD (`58b1f0e`) collapsed from **19,000 → 10,000**, (2) local repository branch drift that must be reconciled before making edits, and (3) a 18-dimension architectural comparison of Openwater's clean 19k baseline (`37d1723` / `5fa7a37`) against **#2 AGI (`65d0353`, 27k)** and **#1 Subota (`635f37e`, 28k)**.

---

## 1. Forensic Autopsy: `58b1f0e` Collapse (19,000 → 10,000)

- **Official run:** `51470645261` (2026-12-24 01:02Z, seed `378854173`, PR #13 HEAD `58b1f0e8510380dcd874f4e8ba95db944f123597`).
- **Launch command (`submissions/openwater-zeusse-neumbi/run.sh` on `origin/submission/openwater-zeusse-neumbi`):**
  ```bash
  exec env TIDE_TX_BATCH=128 TIDE_TXQ_DEPTH=512 ./target/release/tide-server \
    --port "${PORT:-7000}" --ports 16 --transport udp \
    --tx-mode sender --senders 8 --terrain "$PWD/terrain.txt"
  ```
- **Official `ena_after.txt`:** ALL counters `0` (`bw_in=0`, `bw_out=0`, `pps=0`, `conntrack=0`, `linklocal=0`).

### 1.1 Step-by-Step Failure Signature

| Step | Result | Tick p50 / p95 / p99 | Input p95 | Vis | B/p/s | Exact Failure |
|---|---|---:|---:|---:|---:|---|
| Ramp 1k–10k | PASS | 10k: `6 / 10 / 13 ms` | 59 ms | 100.000% | — | Clean |
| Ramp 11k | PASS | `6 / 11 / 14 ms` | 61 ms | 100.000% | 28,191 (whole) | Clean |
| **Ramp 12k** | **FAIL** | `7 / 13 / 15 ms` | 64 ms | 100.000% | — | **`USE answered late 191/78670` (0.243%)** |
| **Ramp 11.5k** | **FAIL** | `6 / 12 / 15 ms` | 63 ms | 100.000% | — | **`USE answered late 162/75513` (0.215%)** |
| **Hold 11k (300 s)** | **FAIL** | **`6 / 12 / 14 ms`** | **63 ms** | **100.000%** | 32,344 | **`USE answered late 1008/474137` (0.213%)** |
| **Hold 10k (300 s)** | **PASS** | `6 / 10 / 13 ms` | 60 ms | 100.000% | 29,743 | **Final score: 10,000** |

**Smoking gun in `server-hold11000.log`:**  
At 11,000 players, **server `fanout` is only `15.9–20.5 ms`** (worst `24.1 ms`), **`late 0`**, **`slow-kicks 0`**, and **`udp-tx-drops 0`**, yet **every single 30 s window** prints `FAIL so far: USE answered late` (`117 → 201 → 314 → 405 → 548 → 634 → 772 → 851 → 945 → 1008`, right above the `0.20%` exact-rule cap!). Even during steady state (`34–38 KB/p/s`), ~0.21% of `USE` replies arrive >2 ticks late!

### 1.2 The 5-Link Root-Cause Chain (`origin/main` `92faf25` / `58b1f0e`)

1. **Thread oversubscription (19 threads on 4 physical cores):**  
   `run.sh` spawns `--tx-mode sender --senders 8` with default `--workers 8`, plus **2** epoll RX threads (`crates/server/src/udp/rx.rs:3-6`) and 1 main loop = **19 active threads contending on 4 physical / 8 SMT vCPUs**.  
   *(Clarification: `crates/server/src/main.rs:70` misleadingly prints `io threads 16` because it logs `nports as usize` instead of the actual 2 RX threads.)*
2. **3 contended mutex locks per client per tick inside `txmode.rs::enqueue_move`:**  
   Each client handoff acquires `q.acquire()`, `q.try_push()`, and `q.queued_depth()` — **33,000 locks/tick at 11k** (60,000/tick at 20k) between the 8 Rayon fan-out workers and 8 sender threads.
3. **Global `Arc<Wake>` mutex contention:**  
   All 8 sender threads contend on a single global `Arc<Wake>` mutex (`sender/wake.rs`), calling `wake.generation()` twice per inner pass.
4. **Coarse wake threshold (`TIDE_TXQ_DEPTH / 4 = 512 / 4 = 128` blocks):**  
   Low-traffic ports sit below 128 queued blocks and stall until the end-of-tick `drain_or_wake`, adding artificial latency on top of sender wakeup jitter.
5. **Silent `DROPPED_BLOCKS` + `RESEND_TICKS = 5` (the exact `USE answered late` killer):**  
   When queue backpressure exhausts `ENQ_RETRIES = 64`, `txmode.rs` **silently discards the entire client tick — including reliable `S_RESULT` frames for `USE`!** Worse, it only increments `txmode::DROPPED_BLOCKS`, **not** `stats.tx_drops`, which is why `server-hold11000.log` falsely reports `udp-tx-drops 0`! Because `RESEND_TICKS = 5` (`session.rs` / `tx.rs:398`), the dropped `S_RESULT` is not resent until **250 ms later**, triggering `USE answered late` (>2 ticks = 100 ms) on ~0.213% of all `USE` actions!

> [!IMPORTANT]
> **Every top-7 competitor abandoned separate async sender threads.** Subota (#1), AGI (#2), Snow Man's Land (#3), Ghost Town (#4), FantasyPilotMike (#6), and Lantern Wars (#7) all send **inline from the worker that built the batch**, with exclusive per-socket ownership eliminating `sk_lock` contention without cross-thread queues or mutexes.

### 1.3 Local Repo Drift & Emergency Rollback State

| Branch / Ref | Commit | Status |
|---|---|---|
| Local `main` | `d226914` | **8 commits behind** `origin/main` (`92faf25`) |
| `origin/main` | `92faf25` | Contains `sender/wake.rs`, `txqueue/batch.rs`, `txmode.rs`, L3 chat window, `research/campaign/00..07` |
| `origin/submission/openwater-zeusse-neumbi` | **`58b1f0e`** | **PR #13 HEAD — currently scored 10,000!** |
| Historical clean `37d1723` | `37d1723` | Verified **19,000** (`49636474991`, `run.sh` has NO `--tx-mode sender`) |
| Historical clean `5fa7a37` | `5fa7a37` | Verified **19,000** (`51194736325`, includes L3 chat window, `tx mode inline`) |
| `design/titans-tidebook` | `473b172` | Separate worktree at `/home/nkz/.local/share/opencode/worktree/5f3dd6/design/titans-tidebook` (not merged) |

*Note: This research report does **not** modify any branch. When execution starts, fast-forward/reconcile `main` with `origin/main` and immediately switch `submissions/openwater-zeusse-neumbi/run.sh` back to `--tx-mode inline`.*

---

## 2. Clean Baseline Autopsy: Openwater `19k` vs. AGI `27k` vs. Subota `28k`

Even ignoring the `58b1f0e` bug, Openwater's clean inline builds (`37d1723` & `5fa7a37`) hit **`35.4 ms` steady / `47.9 ms` peak (`54.7 ms` worst) fanout at 19,000 players (~1.37 GB/s)**. Meanwhile, **#2 AGI** handles **27,000 players (~2.67 GB/s — 1.95× the byte throughput!)** in **`34.3–38.1 ms` steady / `46.0 ms` peak**.

### 2.1 18-Dimension Architectural Matrix

| # | Dimension | Openwater Clean (`37d1723` / `5fa7a37`, **19k**) | #2 AGI (`65d0353`, **27k** / 28k ramp) | #1 Subota (`635f37e`, **28k**) | Impact on Gap |
|---:|---|---|---|---|---|
| 1 | Language | Rust (Tidepool) | Rust (Tidepool fork) | Goose → C + `shim.c` | None (same native ceiling) |
| 2 | Thread topology | 2 RX + 8 Rayon (+main) = 11 threads | 2 RX (2 ms paced) + 8 Rayon (+main) = 11 threads | 8 shared-nothing workers | Medium-High (`OPT-07b`, `OPT-09`) |
| 3 | Send ownership | Inline, **shared across 16 sockets** (cross-CPU `sk_lock`) | Inline, **chunk-exclusive per socket** (`--split chunks --chunks 16`) | Strict `sock mod 8` per worker | **High** (`OPT-07a/b`) |
| 4 | Worker ordering | Dynamic LPT densest-cell-first (`build_work_units`) | Fixed `(part, sock)` order (`--steady`) | Fixed session order | **High jitter cut** (`OPT-07a`) |
| 5 | Barrier / sync | Rayon `par_sort` + `rayon::broadcast` flush | Rayon over fixed atomic chunk list | 200-round spin + futex barrier (`0.11–0.17 ms`) | Medium (`OPT-07b`) |
| 6 | Spatial index | Fixed `25×25 u` cells | `25 u` rows + **`3.125 u` fine X-buckets** (crowded ≥200) / `100 u` (sparse) | `32×32 u` cells | **High** (`OPT-06`) |
| 7 | Zero-copy `STATE` TX | **No** — `pack.rs` copies every record into scratch `Vec<u8>` | **Yes** — `iov[0]=30 B hdr`, `iov[1]=1,365 B` straight from `rec` | Copy via `train_rows` into flat slab | **Very High** (`OPT-04`) |
| 8 | Datagram stride | `1,400 B` (padded slack) | **`1,395 B`** (`21+9+105×13`, exact) | **`1,395 B`** (`21+9+105×13`, exact) | Medium-High (`OPT-04`) |
| 9 | GSO setup | Per-message `CMSG_SPACE(2)` `UDP_SEGMENT` cmsg | **Socket-level `setsockopt(SOL_UDP, UDP_SEGMENT, 1395)`** | Per-train `UDP_SEGMENT` (fallback supported) | High (`OPT-04`) |
| 10 | Max GSO segments | **`40`** (`56 KB`) | **`46`** (`64,170 B <= 65,507`) | `40` (shim cap `64`) | Medium (`OPT-04`) |
| 11 | `EAGAIN`/`ENOBUFS` | Immediately breaks out & drops batch (`tx.rs:297`) | `poll(POLLOUT, 1 ms)` retry up to 4× | Drops & logs counter | Medium (`OPT-04`) |
| 12 | Reliable resend lock | **Per-session `s.st.lock()`** (20k locks/tick) | **Lock-free `Client` `arena`** (RX only writes atomics) | Single-owner worker outbox (zero locks) | **High** (`OPT-05`) |
| 13 | `INFO` encoding | Dynamic encode / lookup | Pre-encoded 32 B `InfoRow` + `_mm_prefetch` (+8) | Pre-encoded 24 B `directory_card` + prefetch (+8) | Medium (`OPT-08`) |
| 14 | SIMD on Ice Lake | **512-bit AVX-512F (`level()==2`)** | **Pure AVX2** (avoids L1/L2 downclocking) | **256-bit AVX-512VL** (`__m256`+`__mmask8`, no ZMM!) | Medium (`OPT-03`) |
| 15 | Clock rebase policy | **`rebase_ticks = 2` (100 ms → `p50=106 ms` poison!)** | `20` ticks (1 s) | `shim_tick_wait` skip (Issue #21) | **High @ peak** (`OPT-02`) |
| 16 | RX pacing | Continuous epoll loop (evicts L1/L2) | **`--rx-pace-ms 2`** (coalesces batches) | Once per tick (`recv` phase `1.06 ms`) | Low-Medium (`OPT-09`) |
| 17 | Terrain geometry | **9 pads × `7×7` (`175×175 u`)**, 441 hot cells | **9 pads × `4×4` (`100×100 u`)**, 144 hot cells | **16 pads × `4×4` (`100×100 u`)**, 256 hot cells | **High** (`OPT-12`) |
| 18 | Build / OS tuning | `-C target-cpu=native`, 128 MiB `setup.sh` sysctl | `-C target-cpu=native`, 128 MiB `setup.sh` sysctl | `-O3`, `sndbuf 64 MiB` | Medium (`OPT-11`, `15`, `16`) |

### 2.2 Openwater's 9 Structural Bottlenecks (Exact Files & Symbols)

| # | File / Lines | Current Bottleneck | Failure / Cost Mechanism |
|---:|---|---|---|
| 1 | `crates/server/src/game/types.rs:55` & `game/pacing.rs:29-35` | `rebase_ticks()` defaults to **`2`** (100 ms). Comment claims *"rebase offset is absorbed"* by bot — **false!** | Two late ticks during a hotspot peak shift the tick schedule by ≥50 ms; `tide-bot` measures jitter vs. its 30 s best offset, turning a brief spike into **`p50 = 106 ms`** for the entire rest of the step (`5fa7a37` ramp 19.5k = `105 ms`, 20k = `106 ms`). |
| 2 | `crates/server/src/game/simd.rs:21-35, 89-111` | `detect()` returns `2` on `avx512f`, routing `masks_both` & `mask_prev` to **512-bit ZMM** ops. | Heavy AVX-512 instructions trigger Ice Lake L1/L2 license frequency downclocking, slowing kernel `sendmmsg`/softirq executing on the same core (~3% tax across the whole tick). |
| 3 | `crates/server/src/udp/tx.rs:153, 250-300` | `MAX_SEGS = 40`, `DGRAM_MAX = 1400`, per-message `CMSG_SPACE(2)` `UDP_SEGMENT` cmsg, single `iovec`, no `poll(POLLOUT)` retry. | Extra cmsg setup per `mmsghdr`, 15% more GSO messages on crowded viewers, 5 B/dgram slack waste, and hard drop on transient `WouldBlock`. |
| 4 | `crates/server/src/udp/pack.rs:23-260` | Copies every `STATE` record into per-client `Vec<u8>` at `1400`-byte stride. | Burns L1/L2 bandwidth & CPU copying 1.4–2.7 GB/s of identical 13-byte records that already live contiguously in `ctx.grid.rec`. |
| 5 | `crates/server/src/udp/session.rs` & `tx.rs:398` | `send_tick` acquires `s.st.lock()` on every client every tick (20,000+ locks/tick). | Contends directly with the 2 RX threads updating ACKs/inbound frames; stalls scale linearly with $N$. |
| 6 | `crates/server/src/game/fanout.rs:36-160` | Dynamic LPT `build_work_units` (`par_sort` densest-first), shared sockets across workers, `rayon::broadcast` flush barrier. | Moves clients around in send order across ticks (inflating bot-measured tick jitter) AND hits cross-CPU kernel `sk_lock` contention on the 16 UDP sockets. |
| 7 | `crates/server/src/game/grid.rs` & `cells.rs` | Fixed `25×25 u` cells (no fine X-buckets, no `InfoRow` table, no `_mm_prefetch`). | Circle chords cut 25 u edge cells, generating short runs and excessive per-entity distance tests instead of huge contiguous `iovec` spans. |
| 8 | `crates/server/src/udp/rx.rs:1-80` | Unpaced `epoll` loop across 16 sockets (2 threads, `RX_BATCH=128`). | Spins on every arriving move packet during fan-out, preempting workers and evicting hot cache lines. |
| 9 | `crates/common/src/archipelago.rs:13-25` | `SQUARE_CELLS = 7` (`175×175 u`), `ORIGINS = [68, 188, 308]` (9 sites), `SPAWN_CLEARANCE = 500.0`. | 3.06× larger pad area than `4×4` allows diagonal jumps up to ±175 u, funneling Manhattan BFS crowds into one corner and amplifying peak hotspot bytes/player/s. |
