# 05 — Existing Backlog Triage & Granular V5 Stage/Leaf Issue Plan

**Date:** 2026-12-25  
**Status:** Proposal for owner approval — **no GitHub issues closed/created, no PRs closed/merged, and no local branches deleted yet.**  
**Goal:** Give less capable / fast implementation agents (`opencode-go/deepseek-v4.1-flash`, `opencode-go/muse-ember-1.1`) crystal-clear, `<= 380` code-LOC leaf issues with exact files, contracts, differential tests, and verification commands so every leaf lands cleanly on the first try.

---

## Part A — Disposition of ALL Existing Open Items

### A.1 Open Epics (5)

| Issue | Title | Recommended Action | Reason |
|---:|---|---|---|
| `#23` | `[Epic 2] Bounded TX pipeline: decouple kernel send from fanout (target 20,000)` | **CLOSE (rejected)** | Async sender threads (`58b1f0e`) collapsed **19k → 10k** on AWS (`USE answered late 0.213%`). Every top-7 entry uses inline worker sends with exclusive socket ownership. Superseded by **Epic V5-1**. |
| `#24` | `[Epic 3] Hot-path CPU compression experiments (target 21,000)` | **CLOSE (superseded)** | E3.1/E3.2/E3.3 returned `NO-WIN` on Dec 22; L3 chat window (`#128`) already merged. Superseded by **Epic V5-1**. |
| `#25` | `[Epic 4] Peak-flattening terrain/game experiments (target 21-22k)` | **CLOSE (superseded)** | Walled/channel prototypes superseded by proven `16 × 4×4` open lattice (Subota #1, Ghost Town #4). Superseded by **Epic V5-2**. |
| `#26` | `[Epic 5] Validation, submission sync, official benchmark & rollback ladder` | **CLOSE (superseded)** | Dec 24 freeze date passed; replaced by **V5-0.4** (emergency rescue) and **V5-2.6** (final release & PGO). |
| `#79` | `[Epic 6] Bench v2: hosted-fidelity, fast, gated benchmark` | **DEFER / CLOSE (post-deadline)** | Pack + inline-send modes exist; B6 sender mode is obsolete. Sprint uses `scripts/check_bot_loopback.sh` (real `tide-bot` Tier-2 gate) + `bench_v2 --mode pack`. |

### A.2 Open Leaves (17)

| Issue | Title | Recommended Action | Reason |
|---:|---|---|---|
| `#38` | `[E2.5] Sender count / batch / queue-depth sweep` | **CLOSE (`wontfix`)** | Sender mode retired after `58b1f0e` 10k collapse. |
| `#39` | `[E2.6] Worker-count / affinity sweep` | **CLOSE (superseded)** | Replaced by `V5-2.5` (SMT-spread pinning + `PR_SET_THP_DISABLE`). |
| `#41` | `[E3.2] Experiment: LPT scheduling / work-unit layout overhead` | **CLOSE (superseded)** | Measured `NO-WIN` Dec 22; LPT ordering actually increases jitter vs. `V5-1.5` steady 16-chunk socket-exclusive schedule. |
| `#42` | `[E3.3] Experiment: SIMD expansion (AVX2/AVX-512F bit-exact)` | **CLOSE (superseded)** | Measured `NO-WIN` / regression Dec 22; Ice Lake 512-bit ZMM downclocks cores. Replaced by `V5-0.3` (AVX2 default). |
| `#43` | `[E3.4] Packer/span/direct-TxBlock copy micro-optimizations` | **CLOSE (superseded)** | Replaced by `V5-1.3` (`SEG=1395`, `MAX_SEGS=46`) + `V5-1.4` (zero-copy multi-`iovec`). |
| `#44` | `[E3.5] Experiment: grid metadata / history pass micro-optimization` | **CLOSE (superseded)** | L3 chat window already merged (`#128`); remainder replaced by `V5-1.7` (`3.125 u` X-buckets) + `V5-1.8` (`InfoRow`). |
| `#45` | `[E3.6] Cumulative M2 CPU candidate verification & promotion pack` | **CLOSE (superseded)** | Replaced by Stage 1 milestone verification (`scripts/check_bot_loopback.sh --mode hold`). |
| `#47` | `[E4.2] Map candidate generator & validator` | **CLOSE (superseded)** | Replaced by `V5-2.1` (`16 × 4×4` lattice generator/update). |
| `#48` | `[E4.3] Map Candidate A experiment` | **CLOSE (superseded)** | Replaced by `V5-2.1`. |
| `#49` | `[E4.4] Map Candidate B/C experiments` | **CLOSE (superseded)** | No time for multi-candidate sweeps before Dec 26; use proven `16 × 4×4`. |
| `#50` | `[E4.5] Client/game adaptation for accepted map` | **CLOSE (superseded)** | Replaced by `V5-2.2` (`web/terrain.js` 16 atolls). |
| `#51` | `[E5.1] Milestone 1 validation pack` | **CLOSE (superseded)** | Replaced by `V5-0.4` rescue & Stage 1 gate. |
| `#52` | `[E5.2] Milestone 1 sync, official benchmark, autopsy & keep/rollback` | **CLOSE (superseded)** | Replaced by `V5-0.4` (emergency rescue of PR #13 from 10k). |
| `#53` | `[E5.3] Milestone 2 validation, sync, official benchmark & final freeze (Dec 24)` | **CLOSE (superseded)** | Replaced by `V5-2.6` (final Stage 1+2 release). |
| `#75` | `[E2.4b] Bench real-sender integration & default promotion` | **CLOSE (`wontfix`)** | Sender mode retired. |
| `#85` | `[Bench v2.6] Sender-mode adapter and matched-budget A/B` | **CLOSE (`wontfix`)** | Sender mode retired (close paired PR #134 too). |
| `#96` | `[Bench v2.4c] bench_v2 inline-send loopback mode` | **DEFER (keep open, post-deadline)** | Not needed during sprint (`scripts/check_bot_loopback.sh` covers real UDP loopback); revisit after Dec 26. |

### A.3 CodeRabbit Minor Follow-Ups (2)

| Issue | Title | Recommended Action | Reason |
|---:|---|---|---|
| `#57` | CodeRabbit minor (PR #56): PR-size gate workflow independence | **KEEP OPEN** | Post-deadline hygiene; zero sprint impact. |
| `#59` | CodeRabbit minor follow-ups (PR #58): docs wording | **KEEP OPEN** | Post-deadline hygiene; zero sprint impact. |

### A.4 Open Fork PRs (2)

| PR | Branch | Diffstat | Recommended Action | Reason |
|---:|---|---|---|
| `#136` | `exp/kernel-tx-tuning` | `+255/-61` (8 files, CI-green) | **KEEP & REUSE as `V5-1.1`** | Already implements `crates/server/src/udp/sockopt.rs` (fixed `sk_txhash` + socket-level `UDP_SEGMENT`)! Saves ~2 hours immediately; rebase off updated `main` and strip sender-only edits when merging. |
| `#134` | `feat/benchv2-b6-sender` | sender bench | **CLOSE (do not merge)** | Obsolete once sender mode is retired. |

### A.5 Branches, Worktrees & Untracked Files

| Item | Ref / Path | Status / Action |
|---|---|---|
| Local `main` | `92faf25` | **DONE** — fast-forwarded from `d226914` to `origin/main` (`92faf25`). |
| 7 dead `/tmp/opencode/*` worktrees | `proto-b6-sender`, `proto-kernel-tx`, `proto-txq-depth`, `proto-txq-depth-pr`, `rebench/baseline`, `research-final`, `submission-sync` | **DONE** — removed via `git worktree prune`. |
| `chore/sprint-build-bench-pipeline` | `/home/nkz/orca/workspaces/mmo-server-challenge/pipeline-build-bench` | **ACTIVE** — OpenCode Worker 1 (`opencode-go/deepseek-v4.1-flash`, high). |
| `chore/sprint-sync-ci-pipeline` | `/home/nkz/orca/workspaces/mmo-server-challenge/pipeline-sync-ci` | **ACTIVE** — OpenCode Worker 2 (`opencode-go/muse-ember-1.1`, high). |
| `design/titans-tidebook` | `/home/nkz/.local/share/opencode/worktree/5f3dd6/design/titans-tidebook` (`473b172`) | **LEAVE UNTOUCHED** — standalone playable redesign worktree. |
| `exp/kernel-tx-tuning` | `2e5855d` (PR #136) | **KEEP** — reuse in `V5-1.1`. |
| `submission/openwater-zeusse-neumbi` | `58b1f0e` (upstream PR #13 HEAD, **10k!**) | **KEEP & RESCUE FIRST** — overwrite via `V5-0.4` (`--tx-mode inline` + `OPT-02` + `OPT-03`). |
| `feat/txq-depth-512` | `9d34807` (remote gone, merged `#135`) | **DELETE** after confirmation (`git branch -d feat/txq-depth-512`). |
| `research/final-campaign-20261223` | `9872f6f` (remote gone, merged `#133`) | **DELETE** after confirmation (`git branch -d research/final-campaign-20261223`). |
| `exp/txq-depth` | `288492a` (superseded by `#135`) | **DELETE** after confirmation (`git branch -D exp/txq-depth`). |
| `feat/benchv2-b6-sender` | `aea15dc` (PR #134) | **DELETE** after closing PR #134. |
| `research/TESTING_WORKFLOW_RESEARCH.md` | untracked | **KEEP DEFERRED** — revisit test-author/frozen-test split after Dec 26. |
| `research/competitive-roadmap-2026-12-25/` | untracked | **COMMIT** as a 0-code-LOC docs PR after user review. |

---

## Part B — Granular Stage-by-Stage V5 Issue Blueprint (4 Epics + 20 Leaves)

Model assignment convention:
- **`opencode-go/deepseek-v4.1-flash` (`--effort high`)**: mechanical refactors, SIMD switches, terrain/client updates, scripts, table lookups, straightforward unit tests.
- **`opencode-go/muse-ember-1.1` (`--effort high`)**: concurrency, lock-free arenas, zero-copy `iovec` framing, adaptive row-bucket AOI math, pacing, barriers.

Every leaf below stays **`<= 380` changed code LOC** (well below the 500-LOC gate) and every file stays **`<= 500` lines**.

---

### Epic V5-0 — `[Epic V5-0] Stage 0: Emergency PR #13 Rescue & Quick Wins (Target 20k–21.5k)`
- **Labels:** `epic`, `bug`, `benchmark`, `release`
- **Exit gate:** Upstream PR #13 HEAD replaced (no longer `58b1f0e`), `tide-bot --mode check` CONFORMANT, `check_bot_loopback.sh --mode hold` clean, benchmark requested right after `:24` UTC minute.

#### `V5-0.1` — `[V5-0.1] Revert submission run.sh to inline TX and report DROPPED_BLOCKS`
- **Labels:** `leaf`, `bug`, `release` | **Parent:** V5-0 | **Deps:** pipeline merged | **Agent:** `deepseek-v4.1-flash` (high) | **Est. LOC:** ~30
- **Files:** `submissions/openwater-zeusse-neumbi/run.sh`, `crates/server/src/udp/txmode.rs`
- **Contract:**
  1. Remove `TIDE_TX_BATCH=128 TIDE_TXQ_DEPTH=512` and `--tx-mode sender --senders 8` from `submissions/openwater-zeusse-neumbi/run.sh`; launch with `--tx-mode inline` explicitly.
  2. In `txmode.rs`, whenever `DROPPED_BLOCKS` is incremented on exhausted `ENQ_RETRIES`, also increment `stats.tx_drops` (if `stats` is in scope; otherwise expose a counter read into server log summary) so drops are never hidden as `udp-tx-drops 0`.
- **Test contract:** `cargo test --profile fast -p tide-server txmode` passes + assert `run.sh` contains `--tx-mode inline` and no `--senders`.
- **Verify:** `bash scripts/check_file_limits.sh && bash scripts/check_pr_size.sh origin/main HEAD && cargo test --profile fast -p tide-server --lib txmode`
- **Rollback:** Revert PR.

#### `V5-0.2` — `[V5-0.2] Fix rebase_ticks() default from 2 to 20 (1 s)`
- **Labels:** `leaf`, `bug`, `benchmark` | **Parent:** V5-0 | **Deps:** None | **Agent:** `deepseek-v4.1-flash` (high) | **Est. LOC:** ~40
- **Files:** `crates/server/src/game/types.rs` (`rebase_ticks()` at line ~55), `crates/server/src/game/pacing.rs`
- **Contract:**
  1. Change default `TIDE_REBASE_TICKS` from `2` to `20` (still env-overridable, clamped `1..=1000`).
  2. Fix the comment on `rebase_ticks()` (document that `tide-bot` measures jitter vs. its 30 s best offset, so a 2-tick rebase poisons `p50` to `~106 ms`).
- **Test contract:** Add `rebase_ticks_defaults_to_twenty` verifying `rebase_ticks() == 20` when env unset, and a `pacing` unit test confirming 2 consecutive 55 ms ticks do NOT trigger a rebase while 21 ticks DO.
- **Verify:** `bash scripts/check_file_limits.sh && bash scripts/check_pr_size.sh origin/main HEAD && cargo test --profile fast -p tide-server --lib pacing`
- **Rollback:** `TIDE_REBASE_TICKS=2` env flag or revert PR.

#### `V5-0.3` — `[V5-0.3] Default Ice Lake perimeter SIMD to AVX2 with TIDE_SIMD override`
- **Labels:** `leaf`, `benchmark`, `architecture` | **Parent:** V5-0 | **Deps:** None | **Agent:** `deepseek-v4.1-flash` (high) | **Est. LOC:** ~60
- **Files:** `crates/server/src/game/simd.rs` (`detect()`, `level()` at lines ~21–35)
- **Contract:**
  1. Add `TIDE_SIMD=avx2|avx512|scalar` env override (parsed once in `OnceLock`).
  2. When unset, return `1` (`avx2`) even if `avx512f` is present (avoiding Ice Lake 512-bit ZMM downclocking); fall back to `0` (`scalar`) if `avx2` absent. Preserve strictly non-FMA arithmetic.
- **Test contract:** Unit test asserting `masks_both` and `mask_prev` agree lane-for-lane between `avx2` and `scalar` on boundary (`dx²+dy² == r²`), FMA-sensitive, and NaN coordinates.
- **Verify:** `bash scripts/check_file_limits.sh && bash scripts/check_pr_size.sh origin/main HEAD && cargo test --profile fast -p tide-server --lib simd`
- **Rollback:** `TIDE_SIMD=avx512` env flag or revert PR.

#### `V5-0.4` — `[V5-0.4] Stage 0 submission sync, Tier-2 bot gate, and PR #13 emergency rescue`
- **Labels:** `leaf`, `validation`, `release` | **Parent:** V5-0 | **Deps:** V5-0.1, V5-0.2, V5-0.3 | **Agent:** `deepseek-v4.1-flash` (high) | **Est. LOC:** 0 root code LOC (mirror sync only)
- **Files:** `submissions/openwater-zeusse-neumbi/*` (via `scripts/sync_submission.sh`)
- **Contract:**
  1. Run `bash scripts/sync_submission.sh`, then `bash scripts/sync_submission.sh --verify`.
  2. Run `bash scripts/check_bot_loopback.sh --mode check --count 200 --secs 60 --profile release` (must print `CONFORMANT`).
  3. Run `bash scripts/check_bot_loopback.sh --mode hold --count 6000 --secs 90 --profile release` (confirm zero `USE answered late`, `vis = 100%`).
  4. Verify `bash scripts/sync_submission.sh --check-isolation origin/main` exits 0 on the submission branch before owner pushes PR #13 (comment after `:24` past the hour!).
- **Rollback:** Restore `37d1723` or `5fa7a37` on PR #13 (explicit lease).

---

### Epic V5-1 — `[Epic V5-1] Stage 1: AGI-Parity Rust Core Overhaul (Target 26k–27.5k)`
- **Labels:** `epic`, `architecture`, `benchmark`
- **Exit gate:** `cargo test --profile fast`, `check_bot_loopback.sh --mode check --count 200 --secs 60` CONFORMANT, `check_bot_loopback.sh --mode hold --count 7000 --secs 90` improved dramatically vs. Stage 0 baseline, `vis = 100.000%`, `USE late = 0`.

#### `V5-1.1` — `[V5-1.1] Rebase and integrate PR #136 (sockopt.rs: fixed sk_txhash, sock-level UDP_SEGMENT, 64 MiB sndbuf, IP_PMTUDISC_DO)`
- **Labels:** `leaf`, `architecture`, `benchmark` | **Parent:** V5-1 | **Deps:** V5-0.1 | **Agent:** `deepseek-v4.1-flash` (high) | **Est. LOC:** ~150 delta (PR #136 is `+255/-61`)
- **Files:** `crates/server/src/udp/sockopt.rs` (from PR #136), `crates/server/src/udp/session.rs`, `crates/server/src/udp/tx.rs`, `crates/server/src/udp/mod.rs`
- **Contract:**
  1. Rebase PR #136 (`exp/kernel-tx-tuning`) onto updated `main`.
  2. Ensure `sockopt.rs` exposes opt-in helpers: `SO_SNDBUFFORCE` (fallback `SO_SNDBUF`) = 32 MiB (kernel doubles to 64 MiB), `SO_RCVBUFFORCE`/`SO_RCVBUF` = 32 MiB, `IP_PMTUDISC_DO`, fixed `sk_txhash` (Linux `SO_TXHASH` or per-socket flow hash), and socket-level `setsockopt(SOL_UDP, UDP_SEGMENT, seg_len)`.
  3. Enable clean defaults behind env flags (`TIDE_SOCK_GSO=1`, `TIDE_TXHASH=1`, `TIDE_SNDBUF_MB=32`, `TIDE_PMTUDISC_DO=1`) with graceful fallback if the kernel rejects an option.
- **Test contract:** Unit tests verifying socket options succeed or fall back cleanly on loopback IPv4 UDP sockets without breaking non-Linux builds (`#[cfg(target_os = "linux")]`).
- **Verify:** `bash scripts/check_file_limits.sh && bash scripts/check_pr_size.sh origin/main HEAD && cargo test --profile fast -p tide-server --lib udp`
- **Rollback:** Env flags `=0` or revert PR.

#### `V5-1.2` — `[V5-1.2] Lock-free per-client reliable arena (remove s.st.lock() from fan-out)`
- **Labels:** `leaf`, `architecture`, `benchmark` | **Parent:** V5-1 | **Deps:** V5-0.1 | **Agent:** `muse-ember-1.1` (high) | **Est. LOC:** ~260
- **Files:** New `crates/server/src/udp/rel_arena.rs` (`<= 300` lines); update `crates/server/src/udp/session.rs`, `crates/server/src/udp/rx.rs`, `crates/server/src/udp/tx.rs`
- **Contract:**
  1. Implement `RelArena` owning a contiguous `arena: Vec<u8>` ring + `VecDeque<Meta { len: u32, sent: u32 }>` + `head`/`tail`/`open`/`next_seq`/`due` fields, touched **exclusively** by the fan-out path for that client (no `Mutex`!).
  2. Change RX-side ACK and inbound sequence tracking to `AtomicU32` (`peer_ack`, `recv_next` with `Release`/`Acquire` ordering).
  3. Fast-path skip in fan-out when `arena.due > tick` and no new frames queued; compact when `head >= 4096 && head * 2 >= tail`.
  4. Never exceed `REL_MAX` / `REL_FIT` per reliable message; preserve exact wrap-around `wrapping_sub` resend semantics (`RESEND_TICKS = 5`, or configurable).
- **Test contract:** `rel_arena::tests::lossy_delivery_preserves_order_and_exactly_once` — simulate 33% random packet drop + delayed ACKs across 500 frames and verify receiver reconstructs every frame once, in exact order, with zero leaks (`backlog() == 0` once all acked).
- **Verify:** `bash scripts/check_file_limits.sh && bash scripts/check_pr_size.sh origin/main HEAD && cargo test --profile fast -p tide-server --lib rel_arena && bash scripts/check_bot_loopback.sh --mode check --count 100 --secs 30 --profile fast`
- **Rollback:** Revert PR (or keep behind feature flag during migration).

#### `V5-1.3` — `[V5-1.3] Exact 1,395 B segment stride, MAX_SEGS=46, sockaddr_in fast path, and EAGAIN poll retry`
- **Labels:** `leaf`, `architecture`, `benchmark` | **Parent:** V5-1 | **Deps:** V5-1.1 | **Agent:** `deepseek-v4.1-flash` (high) | **Est. LOC:** ~140
- **Files:** `crates/server/src/udp/tx.rs`, `crates/server/src/udp/pack.rs`, `crates/common/src/udp/codec.rs` (only if `DGRAM_MAX` constant shared — check `tide-bot` compatibility first!)
- **Contract:**
  1. Introduce `STATE_SEG = 21 + 9 + 105 * 13 = 1395` bytes (zero padding on full `STATE` datagrams; **keep `tide-bot` accepting any `<= 1400` B datagram — never break wire protocol**).
  2. Raise `MAX_SEGS` from `40` to `46` (`46 * 1395 = 64,170 <= 65,507 B`).
  3. On IPv4 Linux path, stage `libc::sockaddr_in` (16 B) instead of zeroing `sockaddr_storage` (128 B); preserve IPv6 fallback.
  4. On `EAGAIN` / `ENOBUFS` in `sendmmsg`, call `libc::poll(&mut pfd, 1, 1)` up to **4 times** before breaking/dropping.
- **Test contract:** Verify `46 * 1395 <= 65507`, `STATE` header + 105 records = exact `1395` bytes, and loopback send test with `>= 50` segments splits cleanly into `46 + remainder` messages.
- **Verify:** `bash scripts/check_file_limits.sh && bash scripts/check_pr_size.sh origin/main HEAD && cargo test --profile fast -p tide-server --lib udp && bash scripts/check_bot_loopback.sh --mode check --count 100 --secs 30 --profile fast`
- **Rollback:** Revert PR.

#### `V5-1.4` — `[V5-1.4] Zero-copy multi-iovec STATE TX straight from grid.rec`
- **Labels:** `leaf`, `architecture`, `benchmark` | **Parent:** V5-1 | **Deps:** V5-1.2, V5-1.3 | **Agent:** `muse-ember-1.1` (high) | **Est. LOC:** ~320
- **Files:** New `crates/server/src/udp/tx_iovec.rs` (`<= 350` lines); minimal hook in `crates/server/src/udp/tx.rs` and `crates/server/src/game/fanout.rs`
- **Contract:**
  1. Accept `Picks { runs: Vec<(u32, u32)>, edge: Vec<u32> }` referencing contiguous indices into `ctx.grid.rec` (13 B packed records with `SLACK >= 16` trailing pad bytes).
  2. For every full `STATE` datagram (`105` records) coming from one contiguous run, write **only the 30-byte header** (`21 B DATA + 9 B STATE`) into worker `buf`, and emit two `iovec` entries: `iov[0] = 30 B hdr`, `iov[1] = 1,365 B slice straight into grid.rec`.
  3. Pack remaining edge records + `TICK_END` + due reliable frames into `buf` after headers; cap each `mmsghdr` at `MAX_SEGS = 46` segments (splitting multi-message trains in order, keeping `iovlen <= UIO_MAXIOV`).
  4. Flush on socket change or batch limit (`64` clients or `256 KiB`). Guarantee `grid.rec` stays immutable until `sendmmsg` returns!
- **Test contract:** `tx_iovec::tests::matches_pack_reference_byte_for_byte` — across 200 random clients (empty, single, partial, 105-exact, 500-record multi-message, with/without reliable frames), reassemble the emitted `iovec` chains and assert exact byte-for-byte equality with the legacy `pack.rs` output (modulo padding).
- **Verify:** `bash scripts/check_file_limits.sh && bash scripts/check_pr_size.sh origin/main HEAD && cargo test --profile fast -p tide-server --lib tx_iovec && bash scripts/check_bot_loopback.sh --mode check --count 200 --secs 60 --profile fast`
- **Rollback:** `TIDE_TX_IOVEC=0` fallback to `pack.rs` or revert PR.

#### `V5-1.5` — `[V5-1.5] Steady fixed 16-chunk socket-exclusive fan-out scheduler`
- **Labels:** `leaf`, `architecture`, `benchmark` | **Parent:** V5-1 | **Deps:** V5-1.2 | **Agent:** `deepseek-v4.1-flash` (high) | **Est. LOC:** ~180
- **Files:** `crates/server/src/game/fanout.rs` (lines ~36–160; extract helper if approaching 500 lines!)
- **Contract:**
  1. Add `TIDE_SPLIT=chunks|lpt` (default `chunks`) and `TIDE_CHUNKS=16` (default `16`, matching socket count).
  2. In `chunks` mode, build a **fixed** list of 16 per-socket viewer lists (each client stays on the exact same chunk index across ticks — no LPT `par_sort`!).
  3. Workers claim chunks via `AtomicUsize` cursor; each chunk flushes its own socket exclusively before moving to the next chunk, eliminating cross-CPU `sk_lock` contention without spawning sender threads.
- **Test contract:** Assert every alive viewer is visited **exactly once** per tick, no two chunks share the same socket when `chunks == nports`, and a viewer's relative order stays identical across ticks while alive.
- **Verify:** `bash scripts/check_file_limits.sh && bash scripts/check_pr_size.sh origin/main HEAD && cargo test --profile fast -p tide-server --lib fanout && bash scripts/check_bot_loopback.sh --mode hold --count 6000 --secs 60 --profile fast`
- **Rollback:** `TIDE_SPLIT=lpt` env flag or revert PR.

#### `V5-1.6` — `[V5-1.6] Paced UDP RX sweeps (TIDE_RX_PACE_MS=2, RX_BATCH=256)`
- **Labels:** `leaf`, `benchmark` | **Parent:** V5-1 | **Deps:** None | **Agent:** `deepseek-v4.1-flash` (high) | **Est. LOC:** ~70
- **Files:** `crates/server/src/udp/rx.rs` (lines ~1–80)
- **Contract:**
  1. Add `TIDE_RX_PACE_MS` (default `2`, `0` disables pacing). After draining ready sockets (bounded by `RX_BUDGET_BATCHES`), sleep the remainder of the `2 ms` cadence so RX coalesces `recvmmsg` batches and stops evicting fan-out L1/L2 caches.
  2. Make `RX_BATCH` configurable via `TIDE_RX_BATCH` (default `256`, clamped `64..=512`).
- **Test contract:** Unit test parsing/clamping `rx_pace_ms` and `rx_batch`; loopback check verifies `USE` input latency stays well within `<= 100 ms` and `0` late answers.
- **Verify:** `bash scripts/check_file_limits.sh && bash scripts/check_pr_size.sh origin/main HEAD && cargo test --profile fast -p tide-server --lib rx && bash scripts/check_bot_loopback.sh --mode check --count 200 --secs 30 --profile fast`
- **Rollback:** `TIDE_RX_PACE_MS=0` or revert PR.

#### `V5-1.7` — `[V5-1.7] Adaptive fine X-bucket row sorting (3.125 u crowded / 100 u sparse) + single-pass chord walk`
- **Labels:** `leaf`, `architecture`, `benchmark` | **Parent:** V5-1 | **Deps:** V5-0.3, V5-1.4 | **Agent:** `muse-ember-1.1` (high) | **Est. LOC:** ~340
- **Files:** New `crates/server/src/game/row_buckets.rs` (`<= 380` lines); wire into `crates/server/src/game/grid.rs`, `cells.rs`, `aoi.rs`
- **Contract:**
  1. Partition world into 400 Y-rows of `25 u`. For each row:
     - if `row_len >= 200`, bucket by **`3.125 u` X-width** (8 sub-buckets per 25 u cell);
     - else bucket by **`100 u` X-width** (4× fewer empty bucket checks).
  2. On each viewer survey, walk each intersecting row **once**: compute chord x-interval at nearest & farthest edge of the row; emit the wholly-interior bucket range as **one contiguous `Picks::run(a, b)`** (feeding `V5-1.4` zero-copy `iovec` directly!); run non-FMA AVX2 `masks_both` / `mask_prev` only on the narrow end slivers.
  3. Restrict enter/leave tests to the viewer's previous-survey crossing band (exact membership, zero hysteresis).
  4. Keep behind `TIDE_AOI=row_buckets|cells` (default `row_buckets`) for instant A/B comparison & rollback.
- **Test contract:** `row_buckets::tests::matches_reference_aoi_exact` — generate 2,000 random players + dense 400-player hotspot cluster across 8 ticks (including joins, leaves, exact circle boundaries, and moves >150 u), assert emitted visible set, `INFO` set, and `LEAVE` set match reference `build_view` **100% identically** for every viewer and tick.
- **Verify:** `bash scripts/check_file_limits.sh && bash scripts/check_pr_size.sh origin/main HEAD && cargo test --profile fast -p tide-server --lib row_buckets && bash scripts/check_bot_loopback.sh --mode check --count 200 --secs 60 --profile fast`
- **Rollback:** `TIDE_AOI=cells` or revert PR.

#### `V5-1.8` — `[V5-1.8] Pre-encoded 32-byte InfoRow table + software prefetch (+8 ahead)`
- **Labels:** `leaf`, `architecture`, `benchmark` | **Parent:** V5-1 | **Deps:** V5-1.2, V5-1.7 | **Agent:** `deepseek-v4.1-flash` (high) | **Est. LOC:** ~160
- **Files:** New `crates/server/src/game/info_table.rs` (`<= 200` lines); integrate in `grid.rs` and `tx_iovec.rs` / `rel_arena.rs`
- **Contract:**
  1. Store `#[repr(C, align(32))] struct InfoRow([u8; 32])` indexed in grid/table row order (`u16 len` at `[0..2]`, `S_INFO` frame bytes following; `len == 0` escapes to dynamic fallback when frame > 32 B).
  2. Emit batch of entering `INFO` IDs into `RelArena` with `_mm_prefetch::<_MM_HINT_T0>` **8 entries ahead**, copying 32 bytes unconditionally and advancing cursor by `len + 2`.
- **Test contract:** `info_table::tests::matches_wire_encoder_all_name_lengths` covering names of length `0..=40` (including the 32-byte cutoff and UTF-8 names).
- **Verify:** `bash scripts/check_file_limits.sh && bash scripts/check_pr_size.sh origin/main HEAD && cargo test --profile fast -p tide-server --lib info_table`
- **Rollback:** Revert PR.

---

### Epic V5-2 — `[Epic V5-2] Stage 2: #1 Contender Stack — Terrain, Pacing, OS & PGO (Target 28.5k–30.5k)`
- **Labels:** `epic`, `gameplay`, `architecture`, `benchmark`, `release`
- **Exit gate:** Stage 1 + Stage 2 pass `tide-bot --mode check` CONFORMANT (200 players × 120 s), Tier-2 hold shows lower `B/p/s` & flat `p99`, PR #13 updated & benchmark requested after `:24`.

#### `V5-2.1` — `[V5-2.1] 16-site 4×4 Archipelago terrain lattice ({500, 3500, 6500, 9500}²)`
- **Labels:** `leaf`, `gameplay`, `benchmark` | **Parent:** V5-2 | **Deps:** Stage 1 | **Agent:** `deepseek-v4.1-flash` (high) | **Est. LOC:** ~150 (excluding generated `terrain.txt` data)
- **Files:** `crates/common/src/archipelago.rs` (`SQUARE_CELLS = 4`, 16 origins `[18, 138, 258, 378]`, centres `{500, 3500, 6500, 9500}²`), `data/archipelago_terrain.txt`, `submissions/openwater-zeusse-neumbi/terrain.txt` (via map gen test/example).
- **Contract:**
  1. Keep 2 layers (`free 3`, `hotspot 2`), `0.00%` blocked, connected, `16 × 16 = 256` hotspot cells total.
  2. Update `atolls_for` / `ATOLLS` array length from 9 → 16 and update any unit tests asserting 9 atolls.
  3. Regenerate both `data/archipelago_terrain.txt` and `submissions/openwater-zeusse-neumbi/terrain.txt` byte-identically; verify `TerrainMap::validate()` passes.
- **Test contract:** Verify all 16 pad centres match `{500, 3500, 6500, 9500}²`, 256 hotspot cells, 0% blocked, connected, and over 50 random seeds × 100 jumps every jump is axis-aligned (2,900–3,000 u) after optional initial snap.
- **Verify:** `bash scripts/check_file_limits.sh && bash scripts/check_pr_size.sh origin/main HEAD && cargo test --profile fast -p tide && bash scripts/check_bot_loopback.sh --mode check --count 200 --secs 30 --profile fast --terrain data/archipelago_terrain.txt`
- **Rollback:** Restore previous 9-site `7×7` `terrain.txt` & `archipelago.rs`.

#### `V5-2.2` — `[V5-2.2] Update browser client renderer for 16 atolls (4×4 lattice)`
- **Labels:** `leaf`, `gameplay` | **Parent:** V5-2 | **Deps:** V5-2.1 | **Agent:** `deepseek-v4.1-flash` (high) | **Est. LOC:** ~120
- **Files:** `web/terrain.js` (and any minimap/label table referencing the 9 atolls)
- **Contract:** Mirror the 16 named `4×4` pads at `{500, 3500, 6500, 9500}²` so browser visuals match the server/bot `terrain.txt`.
- **Test contract:** `node --check web/*.js` + assert pad count == 16 and bounds match `data/archipelago_terrain.txt`.
- **Verify:** `bash scripts/check_file_limits.sh && bash scripts/check_pr_size.sh origin/main HEAD && for f in web/*.js; do node --check "$f"; done`
- **Rollback:** Revert with `V5-2.1`.

#### `V5-2.3` — `[V5-2.3] Halton low-discrepancy spawns with 600 u hotspot & 250 u corridor clearance`
- **Labels:** `leaf`, `gameplay`, `benchmark` | **Parent:** V5-2 | **Deps:** V5-2.1 | **Agent:** `deepseek-v4.1-flash` (high) | **Est. LOC:** ~120
- **Files:** New `crates/server/src/game/spawn.rs` (`<= 160` lines); update `crates/common/src/archipelago.rs` (`SPAWN_CLEARANCE = 600.0`) and `game/mod.rs`
- **Contract:**
  1. Generate candidate spawn points via deterministic 2D Halton `(base 2, base 3)` sequence (seeded/offset per world).
  2. Reject points on non-layer-0 cells, within `600 u` of the active hotspot, or within `250 u` of horizontal/vertical corridors connecting the 16 sites (fallback after 4,096 attempts to any legal layer-0 cell).
  3. Identical spawn path for bots and humans.
- **Test contract:** Over 5,000 generated spawns, assert 100% are legal layer-0 cells, 0% fall inside `600 u` of the active hotspot, and spatial distribution variance across 16 map quadrants is lower than PRNG baseline.
- **Verify:** `bash scripts/check_file_limits.sh && bash scripts/check_pr_size.sh origin/main HEAD && cargo test --profile fast -p tide-server --lib spawn`
- **Rollback:** `TIDE_SPAWN=uniform` env flag or revert PR.

#### `V5-2.4` — `[V5-2.4] Byte-paced TX smoothing (TIDE_PACE_MS=38) + immediate USE priority + wire hygiene audit`
- **Labels:** `leaf`, `architecture`, `benchmark` | **Parent:** V5-2 | **Deps:** V5-1.4, V5-1.5 | **Agent:** `muse-ember-1.1` (high) | **Est. LOC:** ~220
- **Files:** `crates/server/src/udp/tx_iovec.rs`, `crates/server/src/game/fanout.rs`, `crates/server/src/game/types.rs`
- **Contract:**
  1. Mirror Lantern Wars (`LW_PACE_MS=40`): estimate current tick bytes as `1.25 * last_tick_bytes`, flush socket batches in `32–64 KiB` steps spaced evenly across `TIDE_PACE_MS` (default `38`, `0` disables) using `Instant` wait — **skip pacing sleep immediately whenever running behind schedule**.
  2. Flush/prioritize pending `S_RESULT` (`USE` reply) frames on the next immediate chunk so `USE` latency stays flat even during 38 ms paced fan-out.
  3. Confirm `bobber_gate()` stays enabled and zero unsolicited non-core broadcasts leak to bots.
- **Test contract:** Verify pacing never exceeds budget when behind (0 sleeps when `elapsed > deadline`), and `check_bot_loopback.sh --mode hold` shows `USE late = 0` and tighter `p99` tick jitter.
- **Verify:** `bash scripts/check_file_limits.sh && bash scripts/check_pr_size.sh origin/main HEAD && cargo test --profile fast -p tide-server --lib udp && bash scripts/check_bot_loopback.sh --mode hold --count 7000 --secs 90 --profile fast`
- **Rollback:** `TIDE_PACE_MS=0` env flag or revert PR.

#### `V5-2.5` — `[V5-2.5] PR_SET_THP_DISABLE, SMT-spread worker pinning, and setup.sh netdev_budget A/B knob`
- **Labels:** `leaf`, `architecture`, `benchmark` | **Parent:** V5-2 | **Deps:** V5-1.5 | **Agent:** `deepseek-v4.1-flash` (high) | **Est. LOC:** ~120
- **Files:** `crates/server/src/main.rs` (or new `crates/server/src/sys_tune.rs`), `submissions/openwater-zeusse-neumbi/setup.sh`
- **Contract:**
  1. On Linux startup, call `libc::prctl(libc::PR_SET_THP_DISABLE, 1, 0, 0, 0)` (controlled by `TIDE_THP_OFF=1` default).
  2. Read `/sys/devices/system/cpu/cpu*/topology/thread_siblings_list` and build physical-core-first spread order (`0,1,2,3,4,5,6,7` on `c6in.2xlarge`). Pin workers via `sched_setaffinity` when `TIDE_PIN=1` (default `1` on Linux, graceful fallback if restricted).
  3. Log resolved topology line at startup (`siblings`, `pin_order`, `thp_disabled`).
  4. In `setup.sh`, add `net.core.netdev_budget` default `600` (matching AGI/Ghost) with comment noting `1200` comparison option.
- **Test contract:** Unit test parsing synthetic `thread_siblings_list` fixtures (`"0,4"`, `"1,5"`, `"2,6"`, `"3,7"` → `[0,1,2,3,4,5,6,7]`; non-SMT `"0"`, `"1"`, `"2"`, `"3"` → `[0,1,2,3]`).
- **Verify:** `bash scripts/check_file_limits.sh && bash scripts/check_pr_size.sh origin/main HEAD && cargo test --profile fast -p tide-server --lib sys_tune`
- **Rollback:** `TIDE_PIN=0 TIDE_THP_OFF=0` env flags or revert PR.

#### `V5-2.6` — `[V5-2.6] Checksum-keyed PGO build.sh (with fallback), panic=abort, Stage 1+2 sync & PR #13 submission`
- **Labels:** `leaf`, `validation`, `release` | **Parent:** V5-2 | **Deps:** V5-2.1..V5-2.5 | **Agent:** `deepseek-v4.1-flash` (high) | **Est. LOC:** ~120
- **Files:** `Cargo.toml` (`panic = "abort"` in `[profile.release]`), `submissions/openwater-zeusse-neumbi/build.sh`, `submissions/openwater-zeusse-neumbi/run.sh`, optional `submissions/openwater-zeusse-neumbi/pgo/tide-server.profdata`
- **Contract:**
  1. Keep plain `RUSTFLAGS="-C target-cpu=native" cargo build --release --locked -p tide-server` first so a working binary always exists.
  2. If `pgo/tide-server.profdata` exists, copy to checksum-named path (`cksum`) and build with `-C profile-use=<path>` into `target/pgo`, falling back cleanly to the plain build if PGO fails (mirroring Four Winds `build.sh`).
  3. Run `bash scripts/sync_submission.sh && bash scripts/sync_submission.sh --verify`.
  4. Verify `bash scripts/check_bot_loopback.sh --mode check --count 200 --secs 60 --profile release` CONFORMANT + `--mode hold --count 7500 --secs 90 --profile release` clean.
  5. Confirm `--check-isolation origin/main` passes before owner pushes PR #13 and requests `benchmark` after `:24`.
- **Rollback:** Remove `pgo/tide-server.profdata` (falls back to plain release) or restore Stage 0 proven-green SHA on PR #13.

---

### Epic V5-3 — `[Epic V5-3] Stage 3 [Optional Stretch]: Shared-Nothing 8-Worker TPC (Target 29.5k–31.5k)`
- **Labels:** `epic`, `architecture`, `benchmark`
- **Only start after Stage 2 PR #13 is green and pushed!**

#### `V5-3.1` — `[V5-3.1] Double-buffered board/bus & 200-round spin + futex barrier`
- **Labels:** `leaf`, `architecture` | **Parent:** V5-3 | **Deps:** Stage 2 | **Agent:** `muse-ember-1.1` (high) | **Est. LOC:** ~300
- **Files:** New `crates/server/src/game/tpc_barrier.rs` (`<= 340` lines)
- **Contract:** Double-buffered per-worker published 13 B row pages + 64 KiB event bus pages + 200-spin then Linux `FUTEX_WAIT`/`FUTEX_WAKE` barrier (2 s timeout marks stalled worker absent).
- **Test contract:** 8-thread stress test over 500 ticks verifying exact barrier synchronization, zero lost rows, zero torn reads across double buffers.
- **Verify:** `bash scripts/check_file_limits.sh && bash scripts/check_pr_size.sh origin/main HEAD && cargo test --profile fast -p tide-server --lib tpc_barrier`
- **Rollback:** Unused until `V5-3.2` wired; revert PR.

#### `V5-3.2` — `[V5-3.2] Shared-nothing 8-worker TPC loop (2 sockets/worker) + 64-viewer chunk tail stealing`
- **Labels:** `leaf`, `architecture`, `benchmark` | **Parent:** V5-3 | **Deps:** V5-3.1 | **Agent:** `muse-ember-1.1` (high) | **Est. LOC:** ~350
- **Files:** New `crates/server/src/game/tpc_loop.rs` (`<= 380` lines); opt-in flag `--engine tpc|rayon` in `main.rs`
- **Contract:** Each of 8 pinned workers owns sockets `s mod 8` end-to-end (`recvmmsg` → sim → `tpc_barrier` → rebuild → build/send via `tx_iovec` + `row_buckets`), with cross-worker 64-viewer tail chunk stealing. Subsumes `V5-1.6` (`rx-pace-ms`).
- **Test contract:** Full conformance `check_bot_loopback.sh --mode check --count 200 --secs 120 --extra-server-args "--engine tpc"` + hold comparison vs `--engine rayon`.
- **Verify:** `bash scripts/check_file_limits.sh && bash scripts/check_pr_size.sh origin/main HEAD && cargo test --profile fast -p tide-server`
- **Rollback:** `--engine rayon` default or revert PR.

---

## Part C — Execution Record & Created GitHub Issue Index (2026-12-25)

**Cleanup completed (Part A):**
- Closed PR #134 (`feat/benchv2-b6-sender`) and deleted its remote & local branch.
- Kept PR #136 (`exp/kernel-tx-tuning`) open with comment linking `V5-1.1` (#146).
- Closed 21 obsolete v4 issues (`#23`–`#26`, `#79`, `#38`–`#39`, `#41`–`#45`, `#47`–`#53`, `#75`, `#85`) as `not planned`.
- Kept `#57`, `#59`, `#96` open as post-deadline backlog.
- Deleted 4 stale local branches (`feat/txq-depth-512`, `research/final-campaign-20261223`, `exp/txq-depth`, `feat/benchv2-b6-sender`).
- Left `design/titans-tidebook` and `research/TESTING_WORKFLOW_RESEARCH.md` untouched.

**Created V5 Issues (4 Epics + 20 Granular Leaves = 24 total):**

| Key | Kind | Issue | Title | Recommended Agent |
|---|---|---:|---|---|
| `V5-0` | epic | [#138](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/138) | [Epic V5-0] Stage 0: Emergency PR #13 Rescue & Quick Wins (Target 20k–21.5k) | — |
| `V5-1` | epic | [#139](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/139) | [Epic V5-1] Stage 1: AGI-Parity Rust Core Overhaul (Target 26k–27.5k) | — |
| `V5-2` | epic | [#140](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/140) | [Epic V5-2] Stage 2: #1 Contender Stack — Terrain, Pacing, OS & PGO (Target 28.5k–30.5k) | — |
| `V5-3` | epic | [#141](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/141) | [Epic V5-3] Stage 3 [Optional Stretch]: Shared-Nothing 8-Worker TPC (Target 29.5k–31.5k) | — |
| `V5-0.1` | leaf | [#142](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/142) | [V5-0.1] Revert submission run.sh to inline TX and report DROPPED_BLOCKS | `opencode-go/deepseek-v4.1-flash` (`--effort high`) |
| `V5-0.2` | leaf | [#143](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/143) | [V5-0.2] Fix rebase_ticks() default from 2 to 20 (1 s) | `opencode-go/deepseek-v4.1-flash` (`--effort high`) |
| `V5-0.3` | leaf | [#144](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/144) | [V5-0.3] Default Ice Lake perimeter SIMD to AVX2 with TIDE_SIMD override | `opencode-go/deepseek-v4.1-flash` (`--effort high`) |
| `V5-0.4` | leaf | [#145](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/145) | [V5-0.4] Stage 0 submission sync, Tier-2 bot gate, and PR #13 emergency rescue | `opencode-go/deepseek-v4.1-flash` (`--effort high`) |
| `V5-1.1` | leaf | [#146](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/146) | [V5-1.1] Rebase and integrate PR #136 (sockopt.rs: sk_txhash, sock-level UDP_SEGMENT, 64 MiB sndbuf, IP_PMTUDISC_DO) | `opencode-go/deepseek-v4.1-flash` (`--effort high`) |
| `V5-1.2` | leaf | [#147](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/147) | [V5-1.2] Lock-free per-client reliable arena (remove s.st.lock() from fan-out) | `opencode-go/muse-ember-1.1` |
| `V5-1.3` | leaf | [#148](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/148) | [V5-1.3] Exact 1,395 B segment stride, MAX_SEGS=46, sockaddr_in fast path, and EAGAIN poll retry | `opencode-go/deepseek-v4.1-flash` (`--effort high`) |
| `V5-1.4` | leaf | [#149](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/149) | [V5-1.4] Zero-copy multi-iovec STATE TX straight from grid.rec | `opencode-go/muse-ember-1.1` |
| `V5-1.5` | leaf | [#150](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/150) | [V5-1.5] Steady fixed 16-chunk socket-exclusive fan-out scheduler | `opencode-go/deepseek-v4.1-flash` (`--effort high`) |
| `V5-1.6` | leaf | [#151](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/151) | [V5-1.6] Paced UDP RX sweeps (TIDE_RX_PACE_MS=2, RX_BATCH=256) | `opencode-go/deepseek-v4.1-flash` (`--effort high`) |
| `V5-1.7` | leaf | [#152](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/152) | [V5-1.7] Adaptive fine X-bucket row sorting (3.125 u crowded / 100 u sparse) + single-pass chord walk | `opencode-go/muse-ember-1.1` |
| `V5-1.8` | leaf | [#153](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/153) | [V5-1.8] Pre-encoded 32-byte InfoRow table + software prefetch (+8 ahead) | `opencode-go/deepseek-v4.1-flash` (`--effort high`) |
| `V5-2.1` | leaf | [#154](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/154) | [V5-2.1] 16-site 4×4 Archipelago terrain lattice ({500, 3500, 6500, 9500}²) | `opencode-go/deepseek-v4.1-flash` (`--effort high`) |
| `V5-2.2` | leaf | [#155](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/155) | [V5-2.2] Update browser client renderer for 16 atolls (4×4 lattice) | `opencode-go/deepseek-v4.1-flash` (`--effort high`) |
| `V5-2.3` | leaf | [#156](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/156) | [V5-2.3] Halton low-discrepancy spawns with 600 u hotspot & 250 u corridor clearance | `opencode-go/deepseek-v4.1-flash` (`--effort high`) |
| `V5-2.4` | leaf | [#157](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/157) | [V5-2.4] Byte-paced TX smoothing (TIDE_PACE_MS=38) + immediate USE priority + wire hygiene audit | `opencode-go/muse-ember-1.1` |
| `V5-2.5` | leaf | [#158](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/158) | [V5-2.5] PR_SET_THP_DISABLE, SMT-spread worker pinning, and setup.sh netdev_budget knob | `opencode-go/deepseek-v4.1-flash` (`--effort high`) |
| `V5-2.6` | leaf | [#159](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/159) | [V5-2.6] Checksum-keyed PGO build.sh (with fallback), panic=abort, Stage 1+2 sync & PR #13 submission | `opencode-go/deepseek-v4.1-flash` (`--effort high`) |
| `V5-3.1` | leaf | [#160](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/160) | [V5-3.1] Double-buffered board/bus & 200-round spin + futex barrier | `opencode-go/muse-ember-1.1` |
| `V5-3.2` | leaf | [#161](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/161) | [V5-3.2] Shared-nothing 8-worker TPC loop (2 sockets/worker) + 64-viewer chunk tail stealing | `opencode-go/muse-ember-1.1` |
