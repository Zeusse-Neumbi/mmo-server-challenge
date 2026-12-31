# Openwater

**A high-concurrency Rust MMO server & 16-site Archipelago fishing game for the [MMO Server Challenge](https://github.com/arjaythedev/mmo-server-challenge) — [Upstream PR #13](https://github.com/arjaythedev/mmo-server-challenge/pull/13).**

`Rust · Frozen v1 Core · 16-Site Archipelago · 20 Hz · Zero Bot Special-Casing`

![Live playable Openwater Archipelago client](docs/images/archipelago-live.png)

> **Legacy live playable 16-site Archipelago client (`web/`) — join screen captured from the running local server + bridge at 1280×800.**
> *Tides of Titans* is wired to the authoritative Rust server via `C_TITANS`/`S_TITANS` (`0xB0`/`0xB1`), `WsAdapter` and `tide-bridge --playable design/playable`. `./scripts/dev.sh` now launches the Titans server and serves the playable client at `/playable/` alongside legacy `/`; `GAMEPLAY=tidepool ./scripts/dev.sh` rolls back to the legacy Tidepool extension game, and `?local=1` runs the offline `LocalAdapter`. See [`design/playable/README.md`](design/playable/README.md) and [`design/WIRING_PLAN.md`](design/WIRING_PLAN.md). `submissions/` remains isolated (no changes). The preview images below are archived v0.1b 9-reef prototype captures.

Openwater is a 100% bot-identical, action-reply MMO: humans and load-generator bots take exactly the same code path, extensions are answered only to the initiating player, and the server moves and shows thousands of nearby players to each other at 20 Hz without missing a visibility check. The goal is not just a bigger number — it is a fast, playable, fair-play game that survives the official 5-minute hold.

> The upstream challenge README is preserved verbatim in [`docs/UPSTREAM_CHALLENGE.md`](docs/UPSTREAM_CHALLENGE.md). Frozen rules live in [`docs/CORE.md`](docs/CORE.md) and [`docs/PROTOCOL.md`](docs/PROTOCOL.md); system design in [`ARCHITECTURE.md`](ARCHITECTURE.md).

## What Openwater Is

### Playable Today (`web/` + `crates/`)

A 100% bot-identical, action-reply **16-site Archipelago Reef Fishing MMO**, playable in the browser today:

- **16-site 4×4 Archipelago** on a 10,000×10,000 ocean — sixteen floating Reef Markets, one shared world, no shards visible to players.
- **3,000u axis-aligned hotspot jumps** — the crowd source jumps every 60 s and bots crowd it; that convergence is the load case the engine is measured against.
- **Reef Markets within 140u of an atoll centre** — shop/sell range is anchored to atoll centres, so sailing to a market is a place, not a mode.
- **Boat progression:** Skiff → Bay Cruiser → Offshore Contender (loot boxes, upgrades, cooler management).
- **Crab trap (`T`)**, **auto-sell anchor (`E`)**, cast/reel, chat — all action-reply extensions answered only to the acting player.
- **Zero-CDN modular JS/CSS client** in `web/` — no CDN scripts, works from the local bridge.

### High-Concurrency Engine (`crates/server/`)

Built for **one AWS `c6in.2xlarge`** — 8 vCPU Ice Lake, 16 GB RAM, 12.5 Gbps ENA, stock Ubuntu 24.04 kernel networking. Normal kernel UDP only (`epoll`/`recvmmsg`/`sendmmsg`, UDP GSO); `setup.sh` is sysctl-only. No AF_XDP, DPDK, raw sockets, packet-building eBPF, custom kernels, or `tc fq` on ENA.

## Quick Start — Jump In (30 Seconds)

### Play in your browser (Tides of Titans, wired to the Rust server)

```bash
./scripts/dev.sh                         # default: TIDE_GAMEPLAY=titans
# open http://127.0.0.1:8090/playable/  (legacy web/ client also at http://127.0.0.1:8090/)
GAMEPLAY=tidepool ./scripts/dev.sh       # single-flag rollback to legacy Tidepool game
```

Local dev ports: server UDP 7100–7115, bridge `http://127.0.0.1:8090` (`scripts/dev.sh`). Official runs use UDP 7000–7015 with `HOTSPOT_SEED=42`. The `tide-server` binary default stays `tidepool` when `TIDE_GAMEPLAY` is unset.

| Key | Action |
|---|---|
| `WASD` | Sail |
| `Click` / `Space` | Cast / reel |
| `T` | Haul crab trap / Dredge |
| `E` | Anchor & auto-sell at a Reef Atoll / Dock |
| `Enter` | Chat (talk to anglers nearby) |
| `/cash` | Local-dev cheat for $10,000 (`DEV_CHEATS=1`, local only) |

### Play the Tides of Titans slice offline (`?local=1`)

```bash
cd design && python3 -m http.server 8123
# open http://127.0.0.1:8123/playable/?local=1  (phone portrait or desktop)

node --test design/playable/tests/*.test.mjs   # unit suite
node design/playable/tests/e2e_playtest.mjs    # offline real-Chrome E2E, 5 configs
node design/playable/tests/e2e_live_server.mjs # live-server real-Chrome E2E, 5 configs
```

The slice is a zero-dependency 16-site game (The Sixteen Reefs, 60 s tides, six Titans at the
Wake, 4,096-ray Tidebook, Quartermaster/Supply Crates, Captain's Log/Radio); live mode connects
via `WsAdapter` over `C_TITANS`/`S_TITANS` (`0xB0`/`0xB1`) to the authoritative Rust server,
while `?local=1` forces the offline `LocalAdapter`. See
[`design/playable/README.md`](design/playable/README.md) and
[`design/WIRING_PLAN.md`](design/WIRING_PLAN.md).

### Build & verify

```bash
cargo build --release
cargo test --release
bash scripts/check_bot_loopback.sh --mode check --count 200 --secs 60 --profile fast
```

### Run the 27k benchmarks

```bash
bash research/bench/bench_v2.sh quick   # quick smoke run; use `standard` for the full 27k `converge` evidence run
cargo run --release -p tide-server --features bench --example bench_fanout -- --scenario converge --mode pack --players 27000 --terrain data/archipelago_terrain.txt
```

## Benchmark Progression & V5.3 Proof

### Official AWS `c6in.2xlarge` scores (the only scores that count)

| Version | Map / venue | Official result | Evidence |
|---|---|---:|---|
| Stock Tidepool (upstream baseline) | `tidepool` | 13,000 pre-terrain reference | Upstream reference entry |
| Openwater v1 (upstream PR #13) | `openwest` | **11,500** | 5-min hold passed; ~53.5 KB/player/s avg |
| Openwater v2 | `openwest` | **11,000** | Official 5-min hold on `d01b7f5`; best-proven rollback = v1 `3db025b` (11,500) |
| Openwater v3 | Archipelago, 9-reef map | **19,000** | PR #13 run `49636474991` on `37d1723`; hold 19k pass p95 25 / p99 47 ms, vis 100%, ENA 0 |
| V5.0 Stage 0 | Archipelago | **19,000** | Run `51745367559` on `b4010cd`; hold 19k p95 28 / p99 94 ms, 51,723 B/p/s, ENA 0 |
| V5.2+ | 16-site Archipelago | **22,000** | Run `51920094023` on `110e3aa` (ramp 24,000); hold p50 6 / p95 13 / p99 18 ms, vis 100%, 0 drops; 23k missed on p99 118 ms only |
| **V5.3** | **16-site Archipelago** | **26,000** | Run `52093068050` on `9ff7f23` (seed `321857849`, fork `93dedd9`); ramp **28,000** (`41 / 82 ms`), 5-min hold **p95 10 / p99 14 ms**, **100.00%** vis, **67,576 B/p/s**; 27k/28k failed `1006/1005 ms` p95 |

V5.3 (`9ff7f23`) reached **26,000** official 5-minute hold (`10 / 14 ms` p95/p99, `100.00%` vis, `67,576 B/p/s`) and **28,000** ramp (`41 / 82 ms`) on one AWS `c6in.2xlarge` (up `+4,000` hold / `+4,000` ramp from V5.2+'s `22,000` / `24,000`). Local loopback numbers below are comparable only as same-session A/B deltas (shared kernel, no ENA/NIC effects).

### Verified local proof on `93dedd9` (V5.3)

> **Local proof only** — 4-core laptop, `powersave` governor, `RUSTFLAGS="-C target-cpu=native"`. These are **not official AWS scores**. On the final idle `pack` run, `powersave` boosted to `3.9–4.1 GHz` (`load1 0.45–0.58`, `51–53°C`); compare `work_worker_ms`, user CPU, and live `6k` hold ratios alongside raw `tot50`.

**27k `converge`, `pack` mode (default 120 ticks, 20 warmup):**

| Metric (p50) | `v5.2-green` (`6dd8b45`) | V5.2 (`19144fe`) | V5.3 (`93dedd9`) | Delta vs `19144fe` |
|---|---:|---:|---:|---:|
| `total_tick_ms_p50` | 29.296–30.99 ms | 21.733 ms | **10.020–10.345 ms** | **−53.2%** |
| `fanout_pack_ms_p50` | 26.78–28.40 ms | 19.023 ms | **8.721–9.069 ms** | **−53.2%** |
| `scan_worker_ms_p50` | 83.738–88.04 ms | 48.635 ms | **20.685–20.867 ms** | **−57.3%** |
| `grid_ms_p50` | 1.911–1.953 ms | 2.479 ms | **1.064–1.067 ms** | **−57.0%** |
| `sim_ms_p50` | 0.487 ms | 0.190 ms | **0.122–0.123 ms** | **−35.5%** |
| `work_worker_ms` | 13,280–13,991 | 9,601 | **5,050.9–5,077.2** | **−47.3%** |

Wire bytes: `12,894,572,989` vs `12,894,622,634` (`−49,645 B`, `−0.00038%` over `12.89 GB`).

**24k / 27k `inline-send` (4 cores, 1 port, 25 ticks, `0` server drops):**

| Workload | `tot50` (ms) | `grid` (ms) | `scan` (ms) | `pack` (ms) | `user` (s) | `sys` (s) | `RSS` (MiB) |
|---|---:|---:|---:|---:|---:|---:|---:|
| `24k steady` (`19144fe`) | 66.95–67.82 | 2.09–2.25 | 71.5–73.2 | 18.0–18.8 | 3.88–3.99 | 5.12–5.21 | — |
| `24k steady` (`93dedd9`) | **39.02–39.18** | **0.92–0.95** | **27.43–28.25** | **7.30–7.37** | **1.92** | **3.75–3.77** | 1,154.6–1,154.7 |
| `24k converge` (`19144fe`) | 54.88–56.38 | 2.26–2.36 | 40.8–42.3 | 12.7–12.8 | 2.77–2.85 | 4.78–4.82 | — |
| `24k converge` (`93dedd9`) | **33.91–50.32** | **0.98–1.14** | **15.37–23.84** | **5.78–8.35** | **1.51–2.01** | **3.30–4.72** | 931.8–932.1 |
| `27k converge` (`93dedd9`) | **53.82–57.11** | **1.25–1.29** | **24.44–25.75** | **9.30–9.70** | **2.38–2.46** | **5.60–5.83** | 1,164.6 |

*`RelArena` RSS note:* `bench_v2` spikes to `~932–1,165 MiB` when spawning all `24k–27k` players on tick 0 simultaneously; live `tide-server` measured **`21.3 MiB`** at `3,500p` and **`30.8 MiB`** at `6,000p`.

**Tier-2 `tide-bot` release loopback** (`taskset -c 0-1` server, `2-3` bot, 16 ports; local laptop, not AWS):

| Run | Verdict | Jitter (p50/p95/p99) | Input rtt | Visibility | Server / errors |
|---|---|---|---|---|---|
| `200p / 60s` (`93dedd9`) | **CONFORMANT** | **1 / 1 / 2 ms** | **45 / 45 ms** | 100.000% (38,063) | `0/1,859` wrong/late `USE`, `0` violations |
| `200p / 60s` (`9ff7f23` `./run.sh`) | **CONFORMANT** | **1 / 2 / 2 ms** | **45 / 46 ms** | 100.000% (26,843) | `0/1,746` wrong/late `USE`, `0` violations, `skipped 0` |
| `3,500p / 20s` instant (`93dedd9`, 2 reps) | **PASS** | **5–6 / 12 / 13–14 ms** | 59 / 65–66 ms | 100.000% | `grid 0.45–0.47 ms`, `skew 0.03–0.11 ms`, `late 0`, `VmHWM 21.3 MiB` |
| `6,000p / 60s` converged (`19144fe`) | PASS (6,000) | 19 / 48 / 63 ms | 85 / 97 ms | 100.000% (4.50M) | `late 78`, `fanout 36.66 ms`, `grid 1.14 ms`, `u 47.4%` |
| `6,000p / 60s` converged (`93dedd9`) | **PASS (6,000, 88% near)** | **12 / 23 / 27 ms** | **75 / 82 ms** | 100.000% (4.71M) | **`late 0`**, **`fanout 32.46 ms`**, **`grid 0.68 ms`**, **`u 29.7%`**, `0` drops/`use_late`, `skipped 0` |

## Under the Hood — V5.3 Engine Pillars

Full detail, invariants, env flags and the exact module map: [`ARCHITECTURE.md`](ARCHITECTURE.md).

| Pillar | What it does |
|---|---|
| **16-site 4×4 Archipelago + crowd-aware rotated Halton spawns** | Spawns sample rotated Halton candidates and pick uncrowded ones, so convergence load is real but not a single-cell pile-up artifact |
| **Adaptive Row-Chord AOI + grid-order `InfoRow`** | Single-pass `3.125u` (`>=200`/row) / `100u` buckets (`TIDE_AOI=chord`, rollback: `cells`), grid-order `Grid.info_rows` with +8-ahead prefetch, `PAD=16`/`REC_SLACK=5` padded tails |
| **Branchless AVX2 `put8` + flat `edge_k` gather** | Compile-time `BITS` LUT, non-FMA `only_avx2`/`both_avx2`, raw-pointer 16-byte `gather`, `prev4 = +INF` sentinel, and 4-ahead viewer prefetch (`TIDE_SIMD=avx2`, rollback: `scalar`) |
| **Whole-105-record zero-copy TX + direct `RelArena`** | `TIDE_TX_ZEROCOPY=1` (rollback: `0`), single contiguous flat buffer remainder, `FLUSH_MSGS=64`/`FLUSH_BUF=256 KiB`, `STATE_SEG=1395`/46-seg GSO, `rel_reserve` starvation guard, direct-to-`RelArena` framing with `WELCOME`-first `begin_tick` |
| **256 cached steady chunks + host tuning** | `TIDE_CHUNKS=256` (clamp `1..=512`, rollback: `32`), unpaced single-pass `exec_steady_chunk`, skipped redundant `flush_workers` barrier in steady-inline mode, 1-pass 250 ms RX sweep, `sys_tune` + `sys_log`; `panic = "abort"` is configured in the submission profile (`submissions/openwater-zeusse-neumbi/Cargo.toml` on branch `submission/openwater-zeusse-neumbi`, commit `9ff7f23`), not in the workspace root `Cargo.toml` `[profile.release]` |

```mermaid
flowchart LR
    RX["2-thread RX<br/>epoll + recvmmsg"] --> TICK["20 Hz tick"]
    TICK --> SIM["sim"]
    SIM --> GRID["adaptive grid<br/>3.125u / 100u"]
    GRID --> AOI["Row-Chord AOI<br/>grid-order InfoRow"]
    AOI --> SIMD["AVX2 put8 (+INF)<br/>flat edge_k gather"]
    SIMD --> TX["Direct RelArena<br/>Zero-Copy GSO"]
    TX --> PORTS["UDP TX<br/>16 ports"]
    WEB["browser via tide-bridge"] --> RX
    TX --> WEB
```

## Tides of Titans — Wired Playable Game & Server Layer

> **Wired to the authoritative Rust server (M0–M5 complete).** [`design/playable/`](design/playable/README.md) is the canonical *Tides of Titans* game: a zero-dependency browser slice on the **16-site 4×4 “Sixteen Reefs” Archipelago** with live 60 s tides, the fight bar/Jumper telegraph/Lampwick dim, exact-integer Tidebook settlement (4,096-ray geometry scan), 1/2/3 stamps and self-hosted fonts. It runs live behind `GameClient` ↔ `WsAdapter` over `0xB0`/`0xB1` (`C_TITANS`/`S_TITANS`), served by `tide-bridge --playable design/playable` at `/playable/`; `./scripts/dev.sh` defaults to `GAMEPLAY=titans`, `GAMEPLAY=tidepool ./scripts/dev.sh` rolls back to the legacy Tidepool game, and `?local=1` forces the offline `LocalAdapter`. Details: [`design/WIRING_PLAN.md`](design/WIRING_PLAN.md) and [`docs/TITANS_PROTOCOL.md`](docs/TITANS_PROTOCOL.md).
>
> Legacy `web/` remains served at `/` for rollback comparison (the capture at the top is `web/`). The preview captures below are **archived v0.1b design-prototype images (9-reef canon)**, kept for visual reference; playable deltas are listed in [`design/prototype/README.md`](design/prototype/README.md).
>
> The gameplay layer is deliberately **decoupled from the engine hot path** through a thin host seam (tick, hotspot, player position/layer, nearby-player counts, core `USE` balance, actor-only reliable frames). Bots never send extension messages; the M4 fair-play/ABBA record ([`research/experiments/0059-titans-wiring-neutrality`](research/experiments/0059-titans-wiring-neutrality/README.md)) shows **0 `S_TITANS` bytes / 0 extra extension bytes** on bots-only runs and neutral tick timing (p50 +0.83%, p99 −1.34%). `submissions/` remains isolated from this work.

### The Bureau of Titanology (1956) & *The Bell Under the Reefs*

A warm, wry 1956 field-bureau fiction: a drowned bell tolls once every sixty seconds; where its note breaks the surface is the **Wake**; the Bureau of Titanology officially denies the Bell, and nothing mechanical depends on believing it. You are a newly deputed **Tide Warden**. The minute is the monster: every 60 s the world changes.

**World — The Sixteen Reefs.** A 4×4 Archipelago of 16 named station atolls (Coral Keys through Abyssal Gate) on the 10,000×10,000 ocean; the wired playable client renders all 16 with their own crests and Bureau dossiers.

**Titans — every 60 s at the Wake.** A colossal creature surfaces at the shared hotspot (the Wake). Sail there, cast, hook it, and hold through **2–3 readable phases**. You **tag** it — never kill it — stamp it into your **Captain's Log**, and earn a Bureau bounty. Six rotating residents run on a fixed cycle:

- *The Commodore* · *Old Perigee* · *The Comma* · *The Harbourmaster* · *The Lampwick* · *The Ledger*

**Tidebook — the Keepers' Pool.** Before each tide jump, stake play-money **chits** on which atoll the tide will turn to next; settle at the Turn. Chits have **zero cash value**: 20-chit starting allowance, a courtesy chit when the balance falls below 1, 95% return on winnings, books **close at 0:50** and settle at the Turn. Odds are probability-first, derived from reef geometry (4,096-ray deterministic scan, exact integer cents/tenths), with calm, plain-language losses — no cash rails, no purchase, no cash-out.

**Quartermaster's Table & phone-first UX.** Browse the market anywhere, transact docked; launches, Supply Crates and gear skills; **23 sea-life species** for the Captain's Log. One-tap entry, a floating left thumbstick, and one contextual **88 px right-thumb verb**; sheets that never hide the tide clock. Budgeted for **60 fps with 1,000+ bots** in the world — a crowd you can read, not noise.

### Archived visual preview (v0.1b design prototype — 9-reef canon)

> These captures are from the archived `design/prototype/` v0.1b visual draft, not the current 16-reef `design/playable/` slice. The current slice is verified by `design/playable/tests/e2e_playtest.mjs` (screenshots to `/tmp/opencode/titans-e2e/`).

| Desktop HUD | Titan fight at the Wake |
|---|---|
| ![Tides of Titans desktop HUD preview](docs/images/titans-hud.png) | ![Tides of Titans boss fight preview](docs/images/titans-boss-fight.png) |

| Tidebook (prediction almanac) | Nautical chart |
|---|---|
| ![Tidebook preview](docs/images/titans-tidebook.png) | ![Nautical chart preview](docs/images/titans-chart.png) |

| Catch card | Quartermaster's Table |
|---|---|
| ![Catch card preview](docs/images/titans-catch-card.png) | ![Quartermaster's Table preview](docs/images/titans-quartermaster.png) |

| Phone-first HUD |
|---|
| ![Phone-first HUD preview](docs/images/titans-phone-hud.png) |

## Fair Play, Compliance & `TIDE_SKIP_LATE_TICKS` Disclosure

- **Frozen v1 core** (`data/core.json`, [`docs/CORE.md`](docs/CORE.md), [`docs/PROTOCOL.md`](docs/PROTOCOL.md)): exact 5 u/tick movement, 20 Hz tick, AOI 150/155 u, ≤50 u every tick, hotspot 3,000 u / 60 s, server-decided `USE` with 20-tick cooldown.
- **Zero bot special-casing**: identical binary, config and code path for bots and humans.
- **Action-reply extensions only**: replies go to the actor; no continuous unsolicited extension streams (~0 B/player/s budget).
- **Normal kernel networking only**: `epoll`, `recvmmsg`, `sendmmsg`, UDP GSO; `setup.sh` is sysctl-only.
- **Disclosure — `TIDE_SKIP_LATE_TICKS=0` (OFF by default, unset in `run.sh`) pending maintainer ruling on [`arjaythedev/mmo-server-challenge#21`](https://github.com/arjaythedev/mmo-server-challenge/issues/21).** The opt-in tick-skip path exists in the code (`93dedd9`, added in `19144fe`) but ships disabled; enabling it waits on that upstream ruling.

## Repository Layout & Contributing

| Path | What it is |
|---|---|
| `crates/` | Workspace: `common` (core rules/protocol/UDP), `server` (engine), `bot` (`tide-bot` load generator/referee), `bridge` (`tide-bridge` WebSocket↔UDP) |
| `web/` | Browser client — the live server-connected 16-site Archipelago client (zero-CDN modular JS/CSS) |
| `design/` | *Tides of Titans* design package: `playable/` canonical browser game (live `WsAdapter` + offline `LocalAdapter`) + tests/E2E + data/fonts, `prototype/` archived v0.1b 9-reef visual prototype, `screenshots/`, design docs, `WIRING_PLAN.md` |
| `docs/images/` | Screenshots: live server client capture + archived *Tides of Titans* v0.1b prototype previews |
| `docs/` | `CORE.md` / `PROTOCOL.md` (frozen v1 contract), `UPSTREAM_CHALLENGE.md` (original upstream README, verbatim) |
| `scripts/` | `dev.sh`, `sync_submission.sh`, `check_bot_loopback.sh`, and the gates below |
| `research/` | Lab archive: `INDEX.md`, `SESSION.md`, `results.csv`, `plans/`, `experiments/`, `bench/` |
| `submissions/` | Self-contained upstream PR #13 entry (lives on the submission branch; see `ARCHITECTURE.md`) |

**Gates:** every tracked `.rs`/`.js`/`.mjs`/`.py`/`.sh`/`.css`/`.html` file ≤ 500 lines (`bash scripts/check_file_limits.sh`, currently **0 allowlisted God-files**) and every PR ≤ 500 changed code LOC (`bash scripts/check_pr_size.sh`; sole exception: one-time maintainer-approved `design/` bootstrap ≤25,000 design code LOC per `CONTRIBUTING.md`). Protected `main`: PR-only, no force-push.

**Further reading:** [`ARCHITECTURE.md`](ARCHITECTURE.md) · [`CONTRIBUTING.md`](CONTRIBUTING.md) · [`design/playable/README.md`](design/playable/README.md) · [`design/WIRING_PLAN.md`](design/WIRING_PLAN.md) · [`PRD.md`](PRD.md) · [`docs/CORE.md`](docs/CORE.md) · [`docs/PROTOCOL.md`](docs/PROTOCOL.md) · [`docs/UPSTREAM_CHALLENGE.md`](docs/UPSTREAM_CHALLENGE.md) · [`research/plans/README.md`](research/plans/README.md)

## Credits & Acknowledgments

- **Arjay** (`@arjaythedev`) / Tidepool — the reference engine, the frozen v1 contract, the `tide-bot` referee, `tide-bridge`, and running the challenge.
- **PR #18 Subota** (`@aresrolls`) — Row-Chord L2-resident prefix-sum AOI architecture, the `prev4 = +INF` sentinel eliminating `prev4_id`/`gid` loads, `STATE_SEG=1395` GSO segment framing, the pre-encoded 32-byte `InfoRow` table, THP disable + physical-core pinning (`sys_tune`), `/proc` telemetry (`sys_log`), and public AWS ENA throughput analysis.
- **PR #20 AGI** (`@Lionhearted1`) — proving Rayon + 2 RX + single-thread sim scales cleanly to 27k–28k without TPC, loop-hoisted non-FMA AVX2 masks, 4-ahead viewer software prefetching, the `layer_all_open` fast movement path, and raising upstream [#21](https://github.com/arjaythedev/mmo-server-challenge/issues/21) for fair-play clarity.
- **PR #14 Stormfall** (`@WyattAu`) — benchmark discipline, variance/attribution methodology, and kernel/pacing diagnostics.
- **Early v1–v3 challenge peers** — **PR #8 DOORBUSTER**, **PR #6 Ghost Town**, **PR #5 Starfall Meadow**, and **PR #3 Hell Casino** (4-tick temporal-coherence AOI survey cadence and 150 u exit radius).

---

Openwater · Fork of the MMO Server Challenge · Submission: [upstream PR #13](https://github.com/arjaythedev/mmo-server-challenge/pull/13) · Deadline **December 26, 2026**
