# Upstream Top-Submission Audit — MMO Server Challenge

**Repository audited:** `arjaythedev/mmo-server-challenge` (our fork origin: `Zeusse-Neumbi/mmo-server-challenge`)
**Snapshot date:** 2026-12-22
**Scope:** official leaderboard reconstruction, top 5 submissions (code + docs), architecture/methodology analysis, comparison with Openwater v3, adoptable ideas.
**Evidence rule:** every number below is either quoted from an upstream artifact (PR benchmark comment, README, source constant) or explicitly labelled *derived* / *claim* / *estimate*. Nothing is invented.

---

## Executive summary

- **The upstream "leaderboard" is not a page — it is the set of `github-actions[bot]` benchmark comments on PRs.** A score exists only after a maintainer adds the `benchmark` label. I reconstructed the board from all 25 PRs' comments (`gh api repos/.../issues/<n>/comments`) and cross-checked each score's commit against the PR's current head.
- **The current best is confirmed at 27,000 players**, held by **Subota** (`submissions/subota-aresrolls/`, PR #18, commit `ec70af4`, run 50740971990): 5-minute hold **pass**, tick p95 29 ms / p99 52 ms, visibility 99.99 %, 69,620 bytes/player/s. Ramp best was 28,000; the 28,000 hold failed on 0.62 % missed ticks.
- **Top five by best official hold:** Subota 27,000 (PR #18) · AGI is here, bro 23,000 (PR #20) · Hell Casino 22,000 (PR #3) · Snow Man's Land 22,000 (PR #7) · DOORBUSTER 20,000 (PR #8). Openwater is 19,000 (PR #13).
- **All five top entries share four traits:** a hotspot-confining terrain lattice, cell-sorted spatial index with run-copied `STATE` records, SIMD distance masks, and batched kernel I/O (`recvmmsg` + `sendmmsg` + UDP GSO). The 20k+ tier differs from the 19k tier mainly in **thread topology and send-path overlap**: 8 fan-out workers (pinned in some entries), async sender threads or work-stealing, and per-socket-balanced survey phases.
- **The highest-confidence adoptable ideas for Openwater** are: per-socket-balanced survey phasing; async sender threads / TX pipeline; cross-worker send work-stealing; tighter cell metadata (occupied AABB + moved bit); and refining the atoll lattice so hotspot jumps stay axis-aligned or bounce back to the same site. All are allowed by the frozen rules; none requires kernel bypass or bot special-casing.
- **Important caveat:** several submission READMEs are stale relative to their own benchmark comments (notably Snow Man's Land and Hell Casino). I treat the bot comment as authoritative for scores and the README as authoritative only for architecture/claims.

---

## 1. Method and evidence

Commands used (all read-only against upstream):

```bash
gh pr list --repo arjaythedev/mmo-server-challenge --state all --limit 100 \
  --json number,title,state,labels,author,headRefName
for n in $(seq 1 25); do
  gh api "repos/arjaythedev/mmo-server-challenge/issues/$n/comments?per_page=100" \
    > /tmp/opencode/pr-comments/pr-$n.json
done
gh pr view <n> --repo arjaythedev/mmo-server-challenge \
  --json number,title,headRefOid,isDraft,state,author
curl -sSL "https://codeload.github.com/arjaythedev/mmo-server-challenge/tar.gz/refs/pull/<n>/head"
```

Downloaded reference code lives in `/tmp/opencode/upstream-top/`:

| Folder | PR | Game | Language(s) |
|---|---:|---|---|
| `subota-aresrolls` | 18 | Subota | Goose (compiles to C) + C shim; JS client |
| `agi-is-here-bro-lionhearted1` | 20 | AGI is here, bro | Rust (Tidepool fork); JS/Phaser client |
| `hell-casino-spaceghost` | 3 | Hell Casino | Nelua server + C headers; Doom/Build client |
| `snow-mans-land-unorig-username` | 7 | Snow Man's Land | Rust; vanilla JS client |
| `doorbuster-miniminh` | 8 | DOORBUSTER | Rust; JS client |

Notes on interpretation:
- The bot comments are machine-generated from the official benchmark run on AWS `c6in.2xlarge` (server) and `c6in.8xlarge` (load generator), with a fresh `HOTSPOT_SEED`. They are the strongest evidence available.
- README performance tables are author claims unless they cite the official run. Local loopback numbers are not comparable to official runs.
- Aggregate Gbps values in this report are **derived arithmetic** (`players × bytes/player/s × 8`), not NIC counters, and are labelled as such.
- A score is attached to a **commit**, not a PR. A later head can be better or worse and may be unscored; I mark this explicitly.

---

## 2. How scoring works upstream

From `docs/CORE.md` (frozen v1) and the benchmark comments:

- Ramp +1,000 players/minute; on failure drop 500 and judge once. Then a 5-minute hold, stepping down 1,000 until one passes. **Score = highest count passing the 5-minute hold.**
- Pass marks per step: tick p95 < 50 ms, p99 < 100 ms; missed ticks + dropped connections < 0.5 % combined; ≥ 99 % of target players connected; ≥ 99.9 % of HELLOs welcomed within 2 s; exact-rule errors ≤ 0.2 %; visibility within 150/155; crowd-follow ≥ 50 % of chasers within 1.5 hotspot radii before each jump.
- Ties break by lower hold p99, then fewer bytes/player/s.
- `benchmark` label is required per commit; a new commit needs a new label. Infrastructure failures ("no score") are rerun.

---

## 3. Reconstructed official leaderboard (best official hold per PR)

Scores are the best 5-minute hold reported on that PR. "Head?" says whether the scored commit is the PR's current head at snapshot time.

| # | Game (PR) | Author | Lang | Scored commit | Head? | Score | Hold p95 / p99 | Visibility | B/player/s | Derived Gbps* |
|---:|---|---|---|---|:---:|---:|---:|---:|---:|---:|
| 1 | **Subota** (#18) | aresrolls | Goose/C | `ec70af4` | yes | **27,000** | 29 / 52 ms | 99.99 % | 69,620 | ~15.0 |
| 2 | **AGI is here, bro** (#20) | Lionhearted1 | Rust | `73ac0fd` | no | **23,000** | 30 / 36 ms | 100 % | 61,055 | ~11.2 |
| 3 | **Hell Casino** (#3) | Spaceghost | Nelua/C | `f71818a` | yes | **22,000** | 19 / 40 ms | 100 % | 63,783 | ~11.2 |
| 4 | **Snow Man's Land** (#7) | unorig-username | Rust | `f1d7b3b` | yes | **22,000** | 10 / 16 ms | 100 % | 56,773 | ~10.0 |
| 5 | **DOORBUSTER** (#8) | miniminh | Rust | `effe7f3` | no | **20,000** | 27 / 34 ms | 100 % | 56,221 | ~9.0 |
| 6 | Million-Pound Fish (#11) | Kashumir-Kaiser | Rust | `13a9bd7` | no | 19,000 | 30 / 38 ms | 100 % | 54,538 | ~8.3 |
| 7 | **Openwater** (#13) | Zeusse-Neumbi | Rust | `37d1723` | yes | 19,000 | 25 / 47 ms | 100 % | 52,671 | ~8.0 |
| 8 | Ghost Town (#6) | 0xlorenz | Rust | `62f95de` | yes | 19,000 | (see PR) | | | |
| 9 | ABYSS (#9) | TheFirstIstari | C | `002d47d` (best) / `03f5718` (latest scored 18,000) | no | 19,000 best | | | | |
| 10 | Xenofauna (#12) | caazzi | Go | `73f05a9` | no | 10,000 | | | | |

\* Derived, not measured: `players × bytes/player/s × 8`. Assumes the reported per-player average applies to the full hold.

Supporting detail for the top five:

- **Subota:** ramp best 28,000; 28,000 hold failed (0.62 % missed ticks); 27,000 passed. The benchmark note says the ENA hit AWS bandwidth/PPS allowances (`bw_out_allowance_exceeded: 194606265`, `pps_allowance_exceeded: 703894`).
- **AGI:** 24,000 hold failed p95 97 / p99 268 ms; 23,000 passed. Its current head `225d8f0` had an infrastructure-broken run with ramp best **24,500** and no hold, so the current head is **unscored**.
- **Hell Casino:** 23,000 hold failed p99 269 ms; 22,000 passed. ENA bandwidth allowance counter was non-zero (3,901,310).
- **Snow Man's Land:** the 22,000 hold passed with only 16 ms p99, the cleanest of the top five.
- **DOORBUSTER:** 21,000 hold failed p99 136 ms; 20,000 passed. Current head `a9122cd` is **unscored**.

---

## 4. Submission audits

### 4.1 Subota — 27,000 (PR #18, `submissions/subota-aresrolls/`)

**Language/stack.** Server in [Goose](https://github.com/aardappel/goose), a systems language that compiles to C, pinned by `install.sh` to commit `be0d98b28070d8b6538fd9ea295ee9ea14f0747d`; a C shim (`src/shim.c`, 54 KB) for sockets, clock, cross-thread board/bus/name directory, counters and SIMD distance kernels. Client is plain HTML/JS.

**Code paths.**
- `src/worker.goose` (20 KB) — worker lifecycle, tick phases, session/player handling, send batching.
- `src/vis.goose` (23 KB) — spatial index, near/survey selection, INFO/LEAVE.
- `src/transport.goose` (29 KB) — reliable lane, datagram trains, GSO message layout.
- `src/wire.goose` (17 KB) — frame encoding.
- `src/game.goose` + `src/game_rules.goose` + `src/rules.goose` (38 KB total) — game rules.
- `src/shim.c` (54 KB) — C side, including AVX2/AVX-512 kernels `shim_inside` / `shim_changed`.

**Architecture (from README and source).**
- **Threading:** up to 8 worker threads (default = hardware threads, capped at 8); 16 UDP sockets; socket *s* owned by worker *s mod workers*. A client stays on its port, so it stays on one worker. Workers share no Goose memory; player ids encode worker slot (low 16 bits) and generation (high 16).
- **Tick phases:** `recv → simulate → barrier → rebuild → build → send`, driven by an absolute-deadline sleep. Each worker rebuilds **its own full spatial index over all players** every tick (no locks, but duplicated O(N) grid work per worker).
- **Cross-worker data:** board (13-byte rows, double-buffered pages stamped with tick), bus (≤64 KiB events/worker/tick), directory (id→name), all in C with futex/spin barrier.
- **Memory:** Goose has no heap; fixed-size arrays, bounded arrays (`T[..N]`), grow-only arrays (`T[>..]`), packed `board::Row` bytes reused as wire rows. Sessions/outboxes/chunks recycle through free lists.
- **Visibility:** 32-unit cells, rows sorted by cell. Near radius 50 every tick; survey radius 150 every 4th tick staggered per viewer. `INFO`/`LEAVE` are emitted on entry/exit. Because a row is already the wire `STATE` layout, selected runs are copied as bytes.
- **SIMD:** AVX2 or AVX-512F+VL masked compares/compress on 8 rows; scalar Goose fallback; FMA disabled so vector and scalar produce identical records and INFO/LEAVE sets; `test_shim`/`test_vis` compare them.
- **Networking:** `recvmmsg` batches of 256; datagram trains of fixed 1,395-byte segments (21-byte header + STATE header + 105 records), up to 40 segments per GSO message, batched via `sendmmsg`; fallback to plain datagrams if the kernel refuses GSO.
- **Map:** `terrain.txt` has no walls; 16 survey plots (4×4 cells each) on a 4×4 lattice at x/y ∈ {500, 3,500, 6,500, 9,500}. Only plots allow the hotspot layer, so every hotspot jump is between neighbouring plots (≈3,000 units). Spawns are uniform except within 600 units of the hotspot.

**Measured vs claimed.**
- *Official (measured):* 27,000 pass; p95 29 / p99 52 ms; visibility 99.99 %; 69,620 B/player/s.
- *Author local measurements (claim, loopback VM):* the map's migration peaks fell from up to ~92 MB/s (open map) to 42–53 MB/s (16-site map) at 3,000 bots; mean 41.7→31.7 MB/s (seed 42). These are not official numbers.
- The README itself states local numbers "say what the game layer costs … not what the entry scores".

**Assessment.** Subota is the outlier in style: a custom language, per-worker duplicated grid rebuilds, and a very deliberate map-crowd-shaping design. Its 27k suggests the duplicated-index, lock-free design scales well with 8 workers. The 69.6 KB/player/s is the highest per-player egress among the top five, so it is not winning on bytes; it wins on holding the tick under load. The derived ~15.0 Gbps average egress exceeds the challenge README's "12.5 Gbps sustained NIC" figure; I cannot resolve that from public data (possible burst/credit behaviour, or inclusion of reliable retransmits/padding in the bot's byte count). It is a factual tension worth remembering, not evidence of a rule break.

### 4.2 AGI is here, bro — 23,000 (PR #20, `submissions/agi-is-here-bro-lionhearted1/`)

**Language/stack.** Rust, forked from Tidepool (`crates/common`, `crates/server`); client JS + Phaser 3.90, committed with a pinned checksum check in `build.sh`.

**Code paths.** Server ≈7,272 lines: `company.rs` 1,710, `udp.rs` 1,657, `game.rs` 1,215, `fan.rs` 1,046, `net.rs` 428, `hypepad.rs` 427, `main.rs` 237, `simd.rs` 185, `fanbench.rs` 367.

**Architecture (README + source).**
- **Threading:** one acceptor thread hands sockets to N IO threads (`net.rs`, mio epoll loops); the game thread fills per-connection output buffers once per tick; fan-out is split into 16 chunks across threads (`--split chunks --chunks 16`), so work balances without pinning. 2 RX threads sweep the 16 ports with a 2 ms pace (`--rx 2 --rx-pace-ms 2`). Optional `--senders` exist but are **not enabled** in `run.sh`.
- **Networking:** 16 sockets, `recvmmsg` batches, `sendmmsg` up to 64 clients per call, UDP GSO up to 46 segments (`--gso-segs 46 --batch 16`).
- **AOI/fan-out:** `--fan history` updates each player's view from a ring of recent positions with **no per-viewer sets**. Interior grid cells are copied as whole runs; only edge cells are tested per player, with AVX2 bitmask distance tests (8 at a time); enter/leave events come from changed bits. Far players every 4th tick, staggered by id.
- **Locality:** 25-unit grid cells with a 4×4 Z-order sub-cell key (`--zsort`); prefetch of the next viewers' state (`--prefetch`); direct packing into final GSO datagrams (`--tx-lean`); `--build-fast`; `--info-table`.
- **Map:** 25×25 cells; header `free 9` (layers 0 and 3 free), `hotspot 8` (layer 3). The Demo Day hotspot only lands on the 144 venue cells (a lattice), while everyone can walk layer 0. Layers 1/2 are car/aircraft rentals (per-player unlocks, game rules).

**Measured vs claimed.**
- *Official (measured):* 23,000 pass at `73ac0fd`; p95 30 / p99 36 ms; visibility 100 %; 61,055 B/player/s.
- *Current head:* `225d8f0` got an infrastructure-broken run (ramp best 24,500, no hold) — **unscored**.
- *README claim:* "Official benchmark (original submission): 23,000 … The new fan-out flags are pending an official rerun." This is consistent with the bot comment but does not prove which flags ran at 23k.
- *Local claim:* 12,500 passed on a Ryzen 9 4900H/WSL2, 13,000 passed one of two holds.

**Assessment.** AGI is the most "Tidepool-shaped" of the top entries: keep the reference transport, then shave fan-out cache misses with history-based visibility, Z-order, prefetch and chunked work split. Its 36 ms p99 at 23k is strong. The README's own note about a possible "skip a tick's send when late" idea is explicitly **not implemented** and was raised in upstream issue #21; it should not be adopted without a maintainer ruling.

### 4.3 Hell Casino — 22,000 (PR #3, `submissions/hell-casino-spaceghost/`)

**Language/stack.** Nelua (a Lua dialect that compiles to C) for the server, plus C headers for the hot loops; a large Doom/Build-engine browser client, poker/blackjack/arena game logic, and a WebRTC gateway for non-challenge deployment. Server core: `server.nelua` (1,869 lines), `aoi.h` (77), `visibility.nelua`, `capacity.h` (197), `linux.h`/`linux.c`, `terrain.h`.

**Architecture (README + source).**
- **Threading:** 16 UDP ports share the simulation. A worker owns a port's recipients while building snapshots. On Linux with ≥3 CPUs, a bounded queue lets sender threads deliver completed snapshots while the next are built; each port keeps transmit order. `FANOUT_WORKERS` and `FANOUT_SENDERS` can override affinity defaults; zero senders = inline delivery.
- **Networking:** `recvmmsg`, `sendmmsg`, UDP segmentation where the route supports it.
- **AOI:** exact positions in 32-unit cells, each `STATE` row encoded once per tick; one quarter of viewers surveyed per tick; 5 ticks of shared positions; 150-unit exit radius; contiguous rows copied; per-cell actual bounds; new arrivals get reliable names before first positions.
- **SIMD:** `aoi.h` uses SSE2 baseline plus an AVX2 `target("avx2")` clone with `target_clones("arch=x86-64-v3","default")`; `circle_mask` returns a 32-bit row mask, consumed with `ctz`; `visibility.band` classifies 50/150/155-unit bands by squared distance (2,500 / 22,500 / 24,025).
- **Observability:** `capacity.h` samples `tx_bytes`/`tx_packets`, ENA `bw_out_allowance_exceeded`/`pps_allowance_exceeded`, user/system CPU, peak RSS, tick-start lag, final-ready lag, queue wait and flush lag to stderr.
- **Map:** 625 salons on a 400×400 grid; the chip cart/hotspot visits nine exchanges on the continuous 10,000-unit map; boarding parties meet at desks within 3,500 units.

**Measured vs claimed.**
- *Official (measured):* 22,000 pass at `f71818a`; p95 19 / p99 40 ms; visibility 100 %; 63,783 B/player/s; 23,000 failed p99 269 ms; ENA bandwidth allowance 3,901,310.
- *README claim:* "On commit `979cfe7`, the official AWS benchmark held 22,000 players … with 23 ms p99 … zero drops." That is an **older commit**; the latest official run on the current head measured p99 40 ms. Treat the p99 23 ms as historical, not current.
- The README's "session table holds 65,536 identities" is a configured capacity, not a measured player count.

**Assessment.** Hell Casino is the most ambitious game and the least "minimal server" of the group. Its networking ideas are conventional and solid (per-port ownership, bounded sender queue, vectorized masks, capacity instrumentation). Its real differentiator for the score is likely the combination of a 32-unit grid, single row encoding, quarter-survey and sender overlap. The `capacity.h` diagnostic sampler is directly reusable and low-risk for Openwater.

### 4.4 Snow Man's Land — 22,000 (PR #7, `submissions/snow-mans-land-unorig-username/`)

**Language/stack.** Rust server (new `crates/server`, copied `crates/common`), vanilla ES-module/Canvas2D client with no build step.

**Code paths.** Server 8,536 lines: `tick.rs` 2,493, `vis_ref.rs` 671, `server.rs` 614, `net.rs` 553, `grid.rs` 451, `fuzz.rs` 489, `players.rs` 304, `packer.rs` 338, `reliable.rs` 238, `spawn.rs` 163, `vis.rs` 392, `wire.rs` 374. (`tick.rs` is a large file by the repo's own modularity standards.)

**Architecture (README + source).**
- **Threading:** 16 UDP sockets; 8 pinned workers by default; each worker ingests its own sockets/sessions and sends in chunks of 64, front first. A worker with no work left claims the next unclaimed chunks of other workers and sends them on the owner's socket, so a slow worker's tail goes to idle cores while each client keeps its order (`server.rs`, `send_phase`). Three tick phases with barriers: ingest (all workers), apply (worker 0 alone: joins, movement, game rules, grid), send (all workers).
- **Networking:** `recvmmsg` (up to 4,096 datagrams/socket/tick), `sendmmsg` with GSO grouped per client, DF set (`IP_PMTUDISC_DO`), fixed random `sk_txhash` per socket so GSO skbs skip flow dissection and feed one TX queue (`net.rs`).
- **AOI:** 50-unit cells with 4×4 Morton-ordered 12.5-unit subcells (`grid.rs`: `CELL = 50`, `GRID = 200`, `BUCKETS = GRID*GRID*4`). Stateless visibility: near every tick, far phased by id; INFO/LEAVE derived from the grid's short position history; **no per-viewer membership**. Members tested 64 at a time into bitmasks; records copied as runs of set bits. A differential fuzz against the frozen `vis_ref.rs` reports 68.5 million viewer-ticks with 0 differences.
- **Map:** nine 7×7-cell rooftop pads at x/y ∈ {2,000, 5,000, 8,000}, `free 3`, `hotspot 2`; hotspot only on pads. Jumps are axis-aligned to the next pad, and because of edge reflection about 3 in 10 jumps return to the same pad (no migration at all). The map blocks nothing and allows layer 0 everywhere.
- **Send-path details:** per-chunk claim is a single `fetch_add`; a late tick may hold its last chunks and flush them during the next apply phase (bounded budget, `SML_NO_HOLD=1` disables).

**Measured vs claimed.**
- *Official (measured):* 22,000 pass at `f1d7b3b`; p95 10 / p99 16 ms; visibility 100 %; 56,773 B/player/s.
- *README is stale:* it lists official scores up to 20,500 (Dec 16) and describes 22,000 as a "private replica of the official benchmark". The PR's own bot comment reports an **official** 22,000 on the current head. The architecture claims are still useful; the score table is not current.
- *README claim:* at 22–24k the limit is send-phase CPU, peaking at 50–56 ms of the 50 ms tick, ~2 million packets/s, with NIC allowance counters not moving at that time.

**Assessment.** Snow Man's Land has the best p99 of the top five (16 ms at 22k) and the cleanest description of a stateless visibility algorithm plus tail work-stealing. Its hotspot lattice (especially the bounce-back case) is a direct, rules-compliant traffic reduction.

### 4.5 DOORBUSTER — 20,000 (PR #8, `submissions/doorbuster-miniminh/`)

**Language/stack.** Rust, minimal deps (`libc`, `serde`, `serde_json`), `-C target-cpu=native` + fat LTO; JS client.

**Code paths.** `src/` 9,688 lines: `game.rs` 5,661, `udp.rs` 2,147, `grid.rs` 661, `core_spec.rs` 684, `proto.rs` 280, `pool.rs` 152, `main.rs` 103.

**Architecture (README + source).**
- **Threading:** 8 fan-out workers (custom `Pool`; CPU pinning is available via `--pin` but **off by default** in `main.rs`), **8 unpinned sender threads** owning disjoint UDP sockets, and **2 paced RX threads** on one 8-vCPU box. `TxPipeline` (sticky above 512 online) hands 256-client `TxBlock`s via a single-lock `swap_block`; `PIPE_DEPTH = 12` per port; Wave-0/Wave-1 group-disjoint LPT dispatch so all sender threads activate immediately.
- **Networking:** socket-level `UDP_SEGMENT = 1400` (avoids rebuilding per-message cmsg), `MAX_GSO_SEGS = 46`, `sendmmsg(128)`; RX `recvmmsg(512)` with a 2 ms idle pace; absolute monotonic 20 Hz clock (`clock_nanosleep(TIMER_ABSTIME)`).
- **AOI/grid:** 25-unit cells, 400×400. O(N) dirty-cell counting sort with parallel scatter; 22.4 KB row-occupancy bitmask (400 rows × 7 u64 = 448 bits/row) for L1-resident neighbour scanning; 32-byte `CellMeta` with start/end, tight occupied AABB, fresh-spawn list head, and `any_moved`; separate 16-byte `prev4_aabb` bounds for exact tick−4 culling; 5-tick position history; zero per-viewer sets. Survey 1 in 4 ticks, **balanced per socket** (`survey_phase`) so every port surveys exactly 25 % of its clients each tick; `nearby()` scans the 50-unit 5×5 neighbourhood on the other 3 ticks.
- **SIMD:** `dist_le_mask32` with AVX-512F (16-wide, Ice Lake), AVX2+FMA fallback, NEON on ARM64; scalar tail.
- **Map:** nine 5×5-cell atrium cores on a 3×3 grid spaced 3,000 units, hotspot confined to them; layers 2/3 are paid badge courtyards (game unlocks; bots stay on free layers).

**Measured vs claimed.**
- *Official (measured):* 20,000 pass at `effe7f3`; p95 27 / p99 34 ms; visibility 100 %; 56,221 B/player/s; 21,000 failed p99 136 ms.
- *Current head `a9122cd` is unscored.* Do not assume the current code still scores 20k.
- The README's "v7.3" architecture claims are author descriptions; the source confirms the main mechanisms (thread pool, `TxPipeline`, `UDP_SEGMENT`, bitmask grid, AVX-512 path).

**Assessment.** DOORBUSTER is the clearest example of **oversubscribing the box on purpose**: 8 fan-out + 8 senders + 2 RX on 8 vCPUs, with blocking syscalls and pacing keeping the critical path short. The per-cell `any_moved` and AABB metadata are cheap, high-value culling ideas. `game.rs` at 5,661 lines is a maintainability warning, not a performance idea.

---

## 5. Cross-cutting patterns

| Technique | Subota | AGI | Hell Casino | Snow Man's | DOORBUSTER | Openwater v3 |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| Hotspot-confining terrain lattice | 16 sites | 144 venue cells | 9 exchanges | 9 pads | 9 atriums | 9 atolls |
| Cell-sorted index, run-copied rows | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| SIMD distance masks (bit-identical) | AVX2/512 | AVX2 | SSE2/AVX2 | 64-wide masks | AVX-512/AVX2/NEON | (see repo) |
| Zero per-viewer sets / history-based | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ (`prev4`) |
| `recvmmsg` + `sendmmsg` + GSO | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Separate sender threads / TX pipeline | (inline, batched) | optional, off | optional | no | ✅ 8 | inline |
| Cross-worker send work-stealing | no | no | no | ✅ | no | no |
| Per-socket-balanced survey phase | per viewer | per id | per viewer | per id | ✅ per socket | (see repo) |
| Pinned workers | optional | no | affinity defaults | ✅ 8 | optional (`--pin`) | 2 RX |
| Z-order/Morton within cells | no | ✅ | no | ✅ | ✅ | (see repo) |
| Occupied per-cell AABB culling | no | (grid runs) | ✅ bounds | no | ✅ | (see repo) |
| ENA allowance instrumentation | shim report | no | ✅ `capacity.h` | no | no | no |

Observations:
- **There is no single magic trick.** Every top entry does the same core work; the differences are in how evenly work is spread and how much of the send path is overlapped with the tick.
- **The map is a legitimate performance lever.** All six confine the hotspot. The better maps choose sites so jumps are axis-aligned and sometimes return to the same site (Snow Man's documents ~3/10 bounce-backs). This cuts migration-peak traffic without changing the number of players.
- **The 19k→22k+ jump correlates with thread topology and send overlap, not with new AOI mathematics.** All six have comparable AOI designs.
- **Subota's 27k is not explained by bytes.** It has the highest per-player egress of the top five. It is explained by keeping the tick within budget at 8 workers, with a lock-free design and per-worker ownership.

---

## 6. Comparison with Openwater v3 (19,000)

Openwater's own evidence (README, `ARCHITECTURE.md`, upstream PR #13 comment):

| | Openwater v3 | Top-five median |
|---|---|---|
| Official best | 19,000 (`37d1723`) | 22,000–27,000 |
| Hold p95/p99 | 25 / 47 ms | 10–30 / 16–52 ms |
| Visibility | 100 % | 99.99–100 % |
| Bytes/player/s | 52,671 | 56,221–69,620 |
| Derived Gbps | ~8.0 | ~9.0–15.0 |
| Hotspot lattice | 9 atolls (3×3) | 9–16 sites / venue lattice |
| AOI | zero-set `prev4` | history/`prev4`, stateless |
| Grid | dirty-cell counting sort | counting sort / Morton / AABB |
| TX | direct single-copy GSO, inline | GSO + optional/async senders |
| RX | 2-thread `recvmmsg` | 2 RX (AGI, DOOR), per-worker (Subota, Snow) |
| Workers | (see repo) | 8 fan-out + 0–8 senders |

What the evidence supports:
- Openwater is already competitive on bytes/player and visibility; it is not losing because of wasteful wire traffic.
- Its p99 (47 ms) is at the high end of the top five but passes. The failure at 20k is therefore a capacity/tail issue, not a correctness issue.
- The top entries' advantage is most plausibly in **send-path overlap and even work distribution** (sender threads, work-stealing, per-socket survey balance) and in **map-driven migration-peak reduction**.

What is *not* evidenced:
- I did not benchmark Openwater against these entries on the same box, and no upstream A/B exists. Impact statements below are engineering judgment, not measurements.

---

## 7. Adoptable ideas

Impact/risk/effort are **estimates** based on the upstream evidence, not measured on Openwater. Fair-play is assessed against `docs/CORE.md`.

| Idea | Evidence | Expected impact | Risk | Effort | Fair-play? |
|---|---|---|---|---|---|
| **Per-socket-balanced survey phase** | DOORBUSTER `survey_phase` from a per-socket join counter; every port surveys exactly 25 % each tick | Medium: smooths per-port CPU spikes, lowers p99 tail | Low: same records, only phase assignment changes; verify with the visibility oracle | Low | Yes |
| **Async sender threads / TX pipeline** | DOORBUSTER 8 senders + `TxPipeline`; AGI `--senders`; Hell Casino bounded sender queue | High: takes `sendmmsg` off the tick critical path, directly targets p95/p99 cliffs | Medium: ordering per client, backpressure, buffer lifetime, shutdown | Medium–High | Yes (normal kernel networking) |
| **Cross-worker send work-stealing** | Snow Man's `send_phase` chunk claims via `fetch_add`; owner sockets preserved | Medium–High: a slow worker's tail moves to idle cores, improves worst-tick | Medium: cross-thread session access rules; needs the phase barrier contract | Medium | Yes |
| **Occupied-cell AABB + `any_moved` metadata** | DOORBUSTER `CellMeta` (32 B), `prev4_aabb`; Hell Casino cell bounds | Medium: skips whole cells without touching rows | Low: pure culling, but must prove no missed visibility | Medium | Yes |
| **Z-order/Morton ordering inside cells** | AGI 4×4 Z-order; Snow 4×4 Morton subcells; DOOR | Low–Medium: cache locality on copies | Low: ordering only | Low–Medium | Yes |
| **Axis-aligned/bounce-back atoll layout** | Snow Man's nine pads, ~3/10 same-pad jumps; Subota 16 sites | Medium: cuts migration-peak egress; raises hold headroom | Low: map must still pass validity + 50 % crowd-follow | Low | Yes (terrain is explicitly a crowd-density lever) |
| **Spawn clearance / spreading** | Subota 600 u from hotspot; Snow spawns away from ring/crowds | Low–Medium: fewer INFO bursts on join | Low: spawn choice is explicitly the game's | Low | Yes |
| **AVX2/AVX-512 masks with differential oracle** | Subota `test_shim`/`test_vis`; DOOR `dist_le_mask32`; Hell `aoi.h`; AGI `simd.rs` self-test | Medium: cheaper edge-cell tests | Medium: must be bit-identical (no FMA); keep scalar path | Medium | Yes |
| **Socket-level `UDP_SEGMENT` + static cmsg** | DOORBUSTER sets `UDP_SEGMENT` once per socket, pre-wires msghdr | Low–Medium: fewer per-batch cmsg rebuilds | Low: fallback if kernel refuses | Low | Yes |
| **Fixed `sk_txhash` per socket** | Snow Man's `net.rs` | Low–Medium: avoids TX flow dissection/lock contention | Low | Low | Yes |
| **ENA allowance + lag instrumentation** | Hell Casino `capacity.h` (bw/pps allowance, tick lag, flush lag, RSS) | Direct score impact low; diagnostic value high | Low: read-only counters, off tick threads | Low | Yes |
| **Absolute-deadline monotonic clock** | DOORBUSTER `clock_nanosleep(TIMER_ABSTIME)`; Subota shim | Low: removes clock-slip jitter | Low | Low | Yes |
| **Pinned workers** | Snow 8 pinned; Subota `SUBOTA_PIN`; Openwater pins RX | Low–Medium: less migration jitter | Low: measure under the official CPU split | Low | Yes |
| **Per-worker full index (Subota)** | Subota rebuild per worker, no locks | Uncertain: scales with workers but duplicates O(N) work and memory bandwidth | High: memory bandwidth could dominate at 27k+ | High | Yes |
| **Skip a late tick's send** | AGI README says not implemented; upstream issue #21 unanswered | Unknown | High: could violate mandatory TICK_END/coverage | Low to try, high to justify | **Unresolved** — do not adopt without a maintainer ruling |

Recommended sequencing for Openwater (judgment):
1. Low-risk, high-signal: per-socket survey balance, ENA/lag instrumentation, atoll-layout refinement, spawn clearance.
2. Medium-risk, high-impact: sender threads or TX pipeline, cross-worker send work-stealing, cell AABB metadata.
3. Only after measurement: per-worker index duplication, tick-shedding.

---

## 8. Uncertainties, stale claims and open questions

- **No aggregated leaderboard exists.** Any "current best" is a reconstruction from PR comments; a newer comment could appear at any time before the Dec 26, 2026 deadline.
- **Scores are per commit.** AGI's current head (`225d8f0`) and DOORBUSTER's current head (`a9122cd`) are unscored; their listed scores come from older commits.
- **README staleness:** Snow Man's Land lists 20,500 as its best official and calls 22,000 a private replica, while the bot comment reports an official 22,000 on its current head. Hell Casino's README quotes p99 23 ms from commit `979cfe7`, while the latest official run measured p99 40 ms. AGI's README says its new fan-out flags await a rerun.
- **Derived bandwidth:** the per-player byte figures imply 8–15 Gbps aggregate. Subota's ~15.0 Gbps exceeds the challenge README's "12.5 Gbps sustained NIC" wording. I cannot determine from public evidence whether this is burst credit, retransmits, GSO padding, or a different averaging window. Treat it as an open measurement question.
- **Why Subota reached 27k** is not fully explained by any single published mechanism. Its README documents the design, but there is no official A/B of its components. Claims that one feature caused the jump would be speculation.
- **Local numbers are not comparable.** Every README's loopback/WSL2/VM table measures a shared kernel and host, not the c6in. I cite them only as author claims.
- **Fair-play review is human.** The rules say no bot special-casing is enforced by auditing open-source code. I found no evidence of special-casing in the five entries (all describe the same code path for bots and humans), but this is a code-reading conclusion, not a formal audit.
- **The 50 % crowd-follow gate** is the reason map tricks cannot be too clever; all top entries claim it passes. I did not rerun it.

---

## 9. Sources

Primary artifacts (upstream):
- Challenge README: https://github.com/arjaythedev/mmo-server-challenge/blob/main/README.md
- Rules: https://github.com/arjaythedev/mmo-server-challenge/blob/main/docs/CORE.md
- PR #18 (Subota, 27k): https://github.com/arjaythedev/mmo-server-challenge/pull/18
  - Benchmark comment: https://github.com/arjaythedev/mmo-server-challenge/pull/18#issuecomment (run 50740971990)
- PR #20 (AGI, 23k): https://github.com/arjaythedev/mmo-server-challenge/pull/20 (run 50546250088)
- PR #3 (Hell Casino, 22k): https://github.com/arjaythedev/mmo-server-challenge/pull/3 (run 49416709064)
- PR #7 (Snow Man's Land, 22k): https://github.com/arjaythedev/mmo-server-challenge/pull/7 (run 50110531313)
- PR #8 (DOORBUSTER, 20k): https://github.com/arjaythedev/mmo-server-challenge/pull/8 (run 48659639496)
- PR #13 (Openwater, 19k): https://github.com/arjaythedev/mmo-server-challenge/pull/13 (run 49636474991)

Local reference code (downloaded, not committed):
```
/tmp/opencode/upstream-top/subota-aresrolls
/tmp/opencode/upstream-top/agi-is-here-bro-lionhearted1
/tmp/opencode/upstream-top/hell-casino-spaceghost
/tmp/opencode/upstream-top/snow-mans-land-unorig-username
/tmp/opencode/upstream-top/doorbuster-miniminh
```

Key files read:
- Subota: `README.md`, `src/worker.goose`, `src/vis.goose`, `src/transport.goose`, `src/shim.c`, `build.sh`, `install.sh`, `run.sh`, `terrain.txt`.
- AGI: `README.md`, `crates/server/src/{net,udp,fan,simd}.rs`, `run.sh`, `build.sh`.
- Hell Casino: `README.md`, `server.nelua`, `aoi.h`, `capacity.h`, `visibility.nelua`.
- Snow Man's Land: `README.md`, `crates/server/src/{server,net,vis,grid}.rs`, `run.sh`.
- DOORBUSTER: `README.md`, `src/{main,grid,udp,game}.rs`, `run.sh`, `setup.sh`.
- Openwater: `README.md`, `ARCHITECTURE.md`, `submissions/openwater-zeusse-neumbi/README.md`, `docs/CORE.md`.
