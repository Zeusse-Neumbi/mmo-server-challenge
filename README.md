# Openwater

**A high-concurrency Rust MMO server & 16-site Archipelago fishing game for the [MMO Server Challenge](https://github.com/arjaythedev/mmo-server-challenge) — [Upstream PR #13](https://github.com/arjaythedev/mmo-server-challenge/pull/13).**

`Rust · Frozen v1 Core · 16-Site Archipelago · 20 Hz · Zero Bot Special-Casing`

![Live playable Openwater Archipelago client](docs/images/archipelago-live.png)

> **Live playable 16-site Archipelago client (`web/`) — join screen captured from the running local server + bridge at 1280×800.**
> The *Tides of Titans* screens below are a separate, upcoming UI/gameplay preview (see [What's Coming Next](#whats-coming-next-openwater-tides-of-titans)). They are not the live `web/` client.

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

### Play in your browser (Archipelago client)

```bash
./scripts/dev.sh        # then open http://127.0.0.1:8090
```

Local dev ports: server UDP 7100–7115, bridge `http://127.0.0.1:8090` (`scripts/dev.sh`). Official runs use UDP 7000–7015 with `HOTSPOT_SEED=42`.

| Key | Action |
|---|---|
| `WASD` | Sail |
| `Click` / `Space` | Cast / reel |
| `T` | Haul crab trap |
| `E` | Anchor & auto-sell at a Reef Atoll |
| `Enter` | Chat (talk to anglers nearby) |
| `/cash` | Local-dev cheat for $10,000 (`DEV_CHEATS=1`, local only) |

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

## Benchmark Progression & V5.2+ Proof

### Official AWS `c6in.2xlarge` scores (the only scores that count)

| Version | Map / venue | Official result | Evidence |
|---|---|---:|---|
| Stock Tidepool (upstream baseline) | `tidepool` | 13,000 pre-terrain reference | Upstream reference entry |
| Openwater v1 (upstream PR #13) | `openwest` | **11,500** | 5-min hold passed; ~53.5 KB/player/s avg |
| Openwater v2 | `openwest` | **11,000** | Official 5-min hold on `d01b7f5`; best-proven rollback = v1 `3db025b` (11,500) |
| Openwater v3 | Archipelago, 9-reef map | **19,000** | PR #13 run `49636474991` on `37d1723`; hold 19k pass p95 25 / p99 47 ms, vis 100%, ENA 0 |
| V5.0 Stage 0 | Archipelago | **19,000** | Run `51745367559` on `b4010cd`; hold 19k p95 28 / p99 94 ms, 51,723 B/p/s, ENA 0 |
| **V5.2+** | **16-site Archipelago** | **Pending official run** | Submission commit `110e3aa` on PR #13 (fork `19144fe`, synced and CI pending/running) — pending official AWS run |

Official 20,000 on one `c6in.2xlarge` is not yet claimed. Local loopback numbers below are comparable only as same-session A/B deltas (shared kernel, no ENA/NIC effects).

### Verified local A/B proof on `19144fe`

> **Local proof only** — 4-core laptop, `powersave` governor, `bench_fanout`/loopback. These are **not official AWS scores**; they show same-host, same-seed deltas against the named baselines.

**27k `converge`, `pack` mode — ABBA vs `v5.2-green` (`6dd8b45`, 6/6 pairs, `0.00%` wire drift, `12,894,622,634` exact bytes):**

| Metric (p50) | Before | After | Delta |
|---|---:|---:|---:|
| `total_tick_ms_p50` | 29.296 ms | 21.733 ms | **−25.82%** |
| `fanout_pack_ms_p50` | 26.782 ms | 19.023 ms | **−28.97%** |
| `scan_worker_ms_p50` | 83.738 ms | 48.635 ms | **−41.92%** |
| `sim_ms_p50` | 0.487 ms | 0.190 ms | **−60.98%** |

**27k `converge`, `inline-send` mode (4 pairs, `0.00%` wire drift):**

| Metric (p50) | Before | After | Delta |
|---|---:|---:|---:|
| `pack_worker_ms_p50` | 28.268 ms | 24.294 ms | **−14.06%** |
| `scan_worker_ms_p50` | 133.796 ms | 78.231 ms | **−41.53%** |
| `total_tick_ms_p50` | 139.155 ms | 127.030 ms | **−8.71%** |

**20k `steady` evolution (same-binary comparisons where noted):**

| Stage | Tick p50 | Wire | Note |
|---|---:|---:|---|
| Stage 1 (9-site) | 49.42 ms | 118,960 B/p/s | Pre-16-site baseline |
| Stage 2 (16-site) | 20.03 ms | 79,771 B/p/s | 16-site Archipelago |
| V5.2+ Row-Chord | **19.74 ms** | **79,622 B/p/s** | vs `cells` 27.92 ms on same binary (**−29.3%**) |

**Tier-2 `tide-bot` release loopback** (`taskset -c 0-1` server, `2-3` bot; local laptop, not AWS):

| Run | Verdict | Jitter (p50/p95/p99) | Input rtt | Visibility | Errors |
|---|---|---|---|---|---|
| 200 players / 60 s | **CONFORMANT** | 1 / 2 / 3 ms | 45 / 49 ms | 100.000% | 0 wrong/late `USE` |
| 6,000 players / 60 s | **PASS (6,000)** | 19 / 48 / 63 ms | 85 / 97 ms | 100.000% | 0 missed/drops, 0 `use_late`/`udp-tx-drops`, skipped 0 |

## Under the Hood — V5.2+ Engine Pillars

Full detail, invariants, env flags and the exact module map: [`ARCHITECTURE.md`](ARCHITECTURE.md).

| Pillar | What it does |
|---|---|
| **16-site 4×4 Archipelago + crowd-aware rotated Halton spawns** | Spawns sample rotated Halton candidates and pick uncrowded ones, so convergence load is real but not a single-cell pile-up artifact |
| **L2-resident Row-Chord AOI** | `TIDE_AOI=chord` (rollback: `cells`); contiguous row-bucket slices replace hash-set neighbour churn |
| **Loop-hoisted non-FMA AVX2** | `prev4 = +INF` sentinel + 4-ahead viewer prefetch; distance test hoisted out of the inner loop, no FMA contraction surprises |
| **Multi-span zero-copy `Seg::Ext`** | `STATE_SEG=1395`, 46-seg GSO, lock-free `RelArena`, 32-byte `InfoRow` — pack once per datagram, single copy |
| **Cached round-robin steady chunks** | `TIDE_CHUNKS=256` (rollback: `TIDE_CHUNKS=32`), 1-pass 250 ms RX sweep, plus `sys_tune` + `sys_log`; `panic = "abort"` is configured in the submission profile (`submissions/openwater-zeusse-neumbi/Cargo.toml` on branch `submission/openwater-zeusse-neumbi`, commit `110e3aa`), not in the workspace root `Cargo.toml` `[profile.release]` |

```mermaid
flowchart LR
    RX["2-thread RX<br/>epoll + recvmmsg"] --> TICK["20 Hz tick"]
    TICK --> SIM["sim"]
    SIM --> GRID["grid"]
    GRID --> AOI["Row-Chord AOI"]
    AOI --> SIMD["Hoisted AVX2<br/>prev4 = +INF"]
    SIMD --> TX["InfoRow / Seg::Ext<br/>GSO pack"]
    TX --> PORTS["UDP TX<br/>16 ports"]
    WEB["browser via tide-bridge"] --> RX
    TX --> WEB
```

## What's Coming Next: *Openwater: Tides of Titans*

> **Upcoming gameplay preview — not the live client.** The screens in this section are a design/prototype preview of the next vertical slice. The prototype visuals were authored on the earlier **9-reef canon** and are being **adapted onto the 16-site Archipelago map** as the next vertical slice. Design/prototype is complete in an isolated branch; it is **not yet the playable `web/` client** shown at the top of this page.
>
> The gameplay layer is deliberately **decoupled from the engine hot path** through a thin host seam (tick, hotspot, player position/layer, nearby-player counts, core `USE` balance, actor-only reliable frames). Bots never send extension messages, so official bot runs pay **zero wire bytes and zero per-tick CPU** for gameplay systems.

### The Bureau of Titanology (1956) & *The Bell Under the Reefs*

A warm, wry 1956 field-bureau fiction: a drowned bell tolls once every sixty seconds; where its note breaks the surface is the **Wake**; the Bureau of Titanology officially denies the Bell, and nothing mechanical depends on believing it. You are a newly deputed **Tide Warden**. The minute is the monster: every 60 s the world changes.

**Titans — every 60 s at the Wake.** A colossal creature surfaces at the shared hotspot (the Wake). Sail there, cast, hook it, and hold through **2–3 readable phases**. You **tag** it — never kill it — stamp it into your **Captain's Log**, and earn a Bureau bounty. Six rotating residents run on a fixed cycle:

- *The Commodore* · *Old Perigee* · *The Comma* · *The Harbourmaster* · *The Lampwick* · *The Ledger*

**Tidebook — the Keepers' Pool.** Before each tide jump, stake play-money **chits** on which atoll the tide will turn to next; settle at the Turn. Chits have **zero cash value**: 20-chit starting allowance, a courtesy chit when the balance falls below 1, 95% return on winnings, books **close at 0:50** and settle at the Turn. Odds are probability-first, derived from reef geometry (2,048-ray deterministic scan), with calm, plain-language losses — no cash rails, no purchase, no cash-out.

**Quartermaster's Table & phone-first UX.** Browse the market anywhere, transact docked; launches, Supply Crates and gear skills; **23 sea-life species** for the Captain's Log. One-tap entry, a floating left thumbstick, and one contextual **88 px right-thumb verb**; sheets that never hide the tide clock. Budgeted for **60 fps with 1,000+ bots** in the world — a crowd you can read, not noise.

### Visual preview (upcoming *Tides of Titans* UI — 9-reef prototype, adapting to 16 sites)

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
- **Disclosure — `TIDE_SKIP_LATE_TICKS=0` (OFF by default, unset in `run.sh`) pending maintainer ruling on [`arjaythedev/mmo-server-challenge#21`](https://github.com/arjaythedev/mmo-server-challenge/issues/21).** The opt-in tick-skip path exists in the code (`19144fe`) but ships disabled; enabling it waits on that upstream ruling.

## Repository Layout & Contributing

| Path | What it is |
|---|---|
| `crates/` | Workspace: `common` (core rules/protocol/UDP), `server` (engine), `bot` (`tide-bot` load generator/referee), `bridge` (`tide-bridge` WebSocket↔UDP) |
| `web/` | Browser client — the live playable 16-site Archipelago client (zero-CDN modular JS/CSS) |
| `docs/images/` | Screenshots: live client capture + upcoming *Tides of Titans* preview |
| `docs/` | `CORE.md` / `PROTOCOL.md` (frozen v1 contract), `UPSTREAM_CHALLENGE.md` (original upstream README, verbatim) |
| `scripts/` | `dev.sh`, `sync_submission.sh`, `check_bot_loopback.sh`, and the gates below |
| `research/` | Lab archive: `INDEX.md`, `SESSION.md`, `results.csv`, `plans/`, `experiments/`, `bench/` |
| `submissions/` | Self-contained upstream PR #13 entry (lives on the submission branch; see `ARCHITECTURE.md`) |

**Gates:** every tracked `.rs`/`.js`/`.py`/`.sh`/`.css` file ≤ 500 lines (`bash scripts/check_file_limits.sh`, currently **0 allowlisted God-files**) and every PR ≤ 500 changed code LOC (`bash scripts/check_pr_size.sh`). Protected `main`: PR-only, no force-push.

**Further reading:** [`ARCHITECTURE.md`](ARCHITECTURE.md) · [`CONTRIBUTING.md`](CONTRIBUTING.md) · [`PRD.md`](PRD.md) · [`docs/CORE.md`](docs/CORE.md) · [`docs/PROTOCOL.md`](docs/PROTOCOL.md) · [`docs/UPSTREAM_CHALLENGE.md`](docs/UPSTREAM_CHALLENGE.md) · [`research/plans/README.md`](research/plans/README.md)

## Credits & Acknowledgments

- **Arjay** (`@arjaythedev`) / Tidepool — the reference engine, the frozen v1 contract, the `tide-bot` referee, `tide-bridge`, and running the challenge.
- **PR #18 Subota** (`@aresrolls`) — Row-Chord L2-resident prefix-sum AOI architecture, the `prev4 = +INF` sentinel eliminating `prev4_id`/`gid` loads, `STATE_SEG=1395` GSO segment framing, the pre-encoded 32-byte `InfoRow` table, THP disable + physical-core pinning (`sys_tune`), `/proc` telemetry (`sys_log`), and public AWS ENA throughput analysis.
- **PR #20 AGI** (`@Lionhearted1`) — proving Rayon + 2 RX + single-thread sim scales cleanly to 27k–28k without TPC, loop-hoisted non-FMA AVX2 masks, 4-ahead viewer software prefetching, the `layer_all_open` fast movement path, and raising upstream [#21](https://github.com/arjaythedev/mmo-server-challenge/issues/21) for fair-play clarity.
- **PR #14 Stormfall** (`@WyattAu`) — benchmark discipline, variance/attribution methodology, and kernel/pacing diagnostics.
- **Early v1–v3 challenge peers** — **PR #8 DOORBUSTER**, **PR #6 Ghost Town**, **PR #5 Starfall Meadow**, and **PR #3 Hell Casino** (4-tick temporal-coherence AOI survey cadence and 150 u exit radius).

---

Openwater · Fork of the MMO Server Challenge · Submission: [upstream PR #13](https://github.com/arjaythedev/mmo-server-challenge/pull/13) · Deadline **December 26, 2026**
