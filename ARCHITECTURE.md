# Architecture — Openwater V5.3

System design for a 26,000-player official 5-minute hold (28,000 ramp) on one AWS `c6in.2xlarge`
(8 vCPU Ice Lake, 16 GB, 12.5 Gbps ENA, stock Ubuntu 24.04 kernel networking).
Frozen contract: [`docs/CORE.md`](docs/CORE.md) · wire format: [`docs/PROTOCOL.md`](docs/PROTOCOL.md) ·
player-facing overview & benchmarks: [`README.md`](README.md).

![Live playable Openwater Archipelago client (join screen)](docs/images/archipelago-live.png)

> The capture above is the **legacy 16-site Archipelago client** (`web/`), still served at `/`.
> *Tides of Titans* is wired to the authoritative Rust server (M0–M5 complete) and served at
> `/playable/` by `tide-bridge --playable design/playable` via `WsAdapter`, `C_TITANS`/`S_TITANS`
> (`0xB0`/`0xB1`), and the Rust rules module in `crates/common/src/titans/` +
> `crates/server/src/game/titans/`. `scripts/dev.sh` defaults to `GAMEPLAY=titans`; the
> `tide-server` binary default stays `tidepool` when `TIDE_GAMEPLAY` is unset. See
> [Tides of Titans gameplay layer](#tides-of-titans-gameplay-layer) and
> [`design/WIRING_PLAN.md`](design/WIRING_PLAN.md).

## System overview

```
                    ┌──────────────┐   batched inputs    ┌─────────────────────────────┐
  tide-bot ────────▶│  RX threads  │────────────────────▶│  game tick (20 Hz)               │
  (bots)            │  epoll +     │  1-pass 250 ms sweep │  sim → adaptive grid (3.125/100) │
  browser ──▶ tide- │  recvmmsg ×2 │                      │  → Row-Chord AOI → AVX2 put8     │
  bridge (WS↔UDP)   └──────────────┘                      │  → Direct RelArena / ZC GSO      │
                    same binary/code path                 └──────────────┬───────────────────┘
                    for bots + humans                                    │ single-copy pack
                    ┌──────────────┐                                     ▼
                    │  sys_tune    │                        sendmmsg + UDP GSO → UDP 7000-7015
                    │  sys_log     │                        (16 ports, 46-seg blocks)
                    └──────────────┘
```

One shared 10,000×10,000 world with the 16-site 4×4 Archipelago, no shards/instances
visible to players. Work may be split across threads internally (RX threads, cached
round-robin steady chunks, scan/pack workers); players must never be able to tell.
`sys_tune` applies host tuning at startup and `sys_log` provides the structured,
low-overhead logging path — neither is on the per-player hot path.

## Frozen v1 core/protocol invariants (never break)

From upstream v1 (`docs/CORE.md`, `docs/PROTOCOL.md`, `data/core.json`):

- Movement: exact 5 units/tick in `f32`, terrain sliding rule, clamped to world.
- 20 ticks/s; tick counter starts at 0; `TICK_END` every tick for every player.
- AOI: everyone within 150 u, nobody beyond 155 u; ≤50 u every tick, 50–155 u at
  least every 4th tick.
- Hotspot: seeded point jumping 3,000 u every 60 s, axis-aligned on the Archipelago
  (bots crowd it — the load case).
- `USE`: server-decided, 20-tick cooldown (`REJECT 15`); odds from `data/core.json`.
- `LAYER`: map check (`REJECT 16`) before lock check (`REJECT 17`); layer < 4.
- Datagrams ≤ 1,400 bytes; malformed core frame ⇒ drop that client.
- Extension opcodes `0xA0–0xFF` are game-specific: bots ignore them, but whatever a
  human receives, a bot in the same situation must receive through the same path.

## Fair-play & networking invariants

- **Zero bot special-casing**: identical binary, config and code path for bots/humans.
- **Action-reply extensions only** (`CAST`/`HOOK`/`FIGHT_END`/`SELL`/`BUY_BOAT`/
  `OPEN_BOX`/`PICK`/`CHAT`): replies go to the actor; no continuous unsolicited
  extension streams (~0 B/player/s budget).
- **Normal kernel networking only**: `epoll`, `recvmmsg`, `sendmmsg`, UDP GSO allowed;
  no AF_XDP, DPDK, raw sockets, packet-building eBPF, custom kernels, `tc fq` on ENA.
  `setup.sh` is sysctl-only.
- **`TIDE_SKIP_LATE_TICKS=0` (OFF by default, unset in `run.sh`) pending maintainer
  ruling on [`arjaythedev/mmo-server-challenge#21`](https://github.com/arjaythedev/mmo-server-challenge/issues/21).**
  The opt-in late-tick skip path (`19144fe`) ships disabled; it must not be enabled in
  official runs until that ruling lands.

## V5.3 engine pillars & runtime flags

| Pillar | Design | Runtime flag(s) / rollback |
|---|---|---|
| 16-site spawns | 4×4 Archipelago (10,000×10,000, 3,000u jumps); crowd-aware rotated Halton spawns pick uncrowded candidates | `TIDE_SPAWN=halton` (rollback: `uniform`) |
| Adaptive Row-Chord AOI | Single-pass `3.125u` (`>=200`/row) / `100u` buckets, grid-order `Grid.info_rows` with +8-ahead prefetch, `PAD=16`/`REC_SLACK=5` padded tails (`game/grid_chord.rs`, `game/row_buckets.rs`, `game/cells.rs`) | `TIDE_AOI=chord` (rollback: `cells`) |
| AVX2 `put8` + edge gather | Compile-time `BITS` LUT, non-FMA `only_avx2`/`both_avx2`, flat `edge_k` sliver records with raw-pointer 16-byte `gather`, `prev4 = +INF` sentinel, 4-ahead viewer prefetch (`game/simd.rs`, `udp/pack.rs`) | `TIDE_SIMD=avx2` (rollback: `scalar`) |
| Zero-copy TX & direct `RelArena` | Whole-105-record zero-copy STATE + single contiguous flat buffer remainder, `FLUSH_MSGS=64`/`FLUSH_BUF=256 KiB`, `STATE_SEG=1395`/46-seg GSO, `rel_reserve` starvation guard, direct-to-`RelArena` framing with `WELCOME`-first `begin_tick` (`udp/tx_iovec.rs`, `udp/rel_arena.rs`) | `TIDE_TX_ZEROCOPY=1` (rollback: `0`), `TIDE_TX_IOVEC=1` (rollback: `0`) |
| Steady work split | 256 cached round-robin steady chunks, unpaced single-pass `exec_steady_chunk`, skipped redundant `flush_workers` barrier in steady-inline mode; 1-pass 250 ms RX sweep; `sys_tune` + `sys_log`; `panic = "abort"` is configured in the submission profile (`submissions/openwater-zeusse-neumbi/Cargo.toml` on branch `submission/openwater-zeusse-neumbi`, commit `9ff7f23`), not in the workspace root `Cargo.toml` `[profile.release]` | `TIDE_CHUNKS=256` (clamped `1..=512`, rollback: `32`), `TIDE_SPLIT=chunks` (rollback: `lpt`), `TIDE_REBASE_TICKS=20` |
| Pacing / RX | Tick pacing and batched RX pacing, pinned threads, THP off | `TIDE_PACE_MS=0`, `TIDE_RX_PACE_MS=2`, `TIDE_RX_BATCH=256`, `TIDE_PIN=1`, `TIDE_THP_OFF=1`, `TIDE_SYS_LOG=1` |
| Late-tick skip (opt-in, OFF) | Skip stale ticks under overload — **disabled pending upstream #21** | `TIDE_SKIP_LATE_TICKS=0` (default OFF) |

Every optimisation above has a same-binary rollback path (except unconditional direct `RelArena` framing, covered by differential/conformance tests); byte-for-byte wire parity is verified in unit/differential test suites (`Packer`/`ClientConn` and `cells`/`chord`), while `bench_v2` tracks counter-level metrics (`−49,645 B` / `−0.00038%` wire delta over `12.89 GB` in the recorded 27k `converge` `pack` run — see `README.md`).

## Module layout (current, every file ≤ 500 lines)

Enforced by `scripts/check_file_limits.sh` + `.file-size-allowlist` (see
`CONTRIBUTING.md`). **0 allowlisted God-files**: `.file-size-allowlist` has no
entries (comment only) and the gate exits 0. Line counts below are the actual
`wc -l` counts at `93dedd9`.

| Area | Modules (`wc -l` at `93dedd9`) |
|---|---|
| `crates/common/src/` | `archipelago.rs` 343 · `core.rs` 299 · `data.rs` 162 · `lib.rs` 16 · `proto.rs` 428 · `rng.rs` 61 · `rules.rs` 228 · `sim.rs` 238 · `terrain.rs` 319 |
| `crates/common/src/titans/` | Pure IO-free Tides of Titans rules: `clock.rs` · `data.rs` · `economy.rs` · `fight.rs` · `mod.rs` · `proto.rs` (`0xB0`/`0xB1` codec) · `rules.rs` · `tidebook.rs` (+ golden/unit tests) |
| `crates/server/src/game/titans/` | Sparse server-side Titans state and handlers: `mod.rs` (tick/step, `simulate_titans`, command dispatch) · `economy.rs` · `fishing.rs` · `tidebook.rs` · `sync.rs` (+ action/conformance/fair-play tests) |
| `crates/common/src/map/` | `field.rs` 95 · `mod.rs` 168 · `parse.rs` 120 · `tests.rs` 90 · `validate.rs` 153 |
| `crates/common/src/proto/` | `gate41_tests.rs` 85 |
| `crates/common/src/udp/` | `client.rs` 317 · `client_tests.rs` 143 · `codec.rs` 123 · `mod.rs` 49 |
| `crates/server/src/` | `lib.rs` 11 · `main.rs` 130 · `net.rs` 450 · `sys_log.rs` 183 · `sys_tune.rs` 216 |
| `crates/server/src/game/` | `aoi.rs` 368 · `casts.rs` 30 · `cells.rs` 279 · `fanout.rs` 500 · `fanout_tests.rs` 500 · `fishing.rs` 442 · `gate41_tests.rs` 127 · `grid.rs` 421 · `grid_chord.rs` 89 · `history.rs` 174 · `info_table.rs` 159 · `mod.rs` 500 · `oracle_tests.rs` 359 · `pacing.rs` 348 · `row_buckets.rs` 445 · `ser.rs` 120 · `sim.rs` 463 · `simd.rs` 346 · `simd_tests.rs` 86 · `spawn.rs` 269 · `tests.rs` 472 · `types.rs` 447 |
| `crates/server/src/udp/` | `bench_support.rs` 128 · `gate41_tests.rs` 120 · `mod.rs` 75 · `pack.rs` 359 · `rel_arena.rs` 145 · `rx.rs` 396 · `session.rs` 472 · `sockopt.rs` 289 · `tx.rs` 498 · `tx_iovec.rs` 500 · `txmode.rs` 494 · `txqueue.rs` 494 |
| `crates/server/src/udp/tx/` | `sender.rs` 462 · `tests.rs` 85 |
| `crates/server/src/udp/tx/sender/` | `wake.rs` 118 |
| `crates/server/src/udp/txqueue/` | `batch.rs` 52 |
| `crates/bridge/src/` | `main.rs` 221 (WS↔UDP proxy for core + `0xA0–0xFF`, serves `web/`; `--playable design/playable` serves `/playable/` + `/tokens.css` with `/playable` → `/playable/` 308 redirect) |
| `web/` | `app.js`, `fish.js`, `sim.js`, `terrain.js`, `style.css`, `index.html` (+ `client/`, `fish/` subdirs) — zero-CDN modular client |
| `research/` | `bench/*.sh|py` (each ≤500), `experiments/NNNN/README.md`, `plans/` |
| `design/` | *Tides of Titans* design package: `playable/` canonical browser game (data, fonts, tests, E2E), with `design/playable/js/sim/wire.js` (`0xB0`/`0xB1` binary wire codec + sync reassembly) and `design/playable/js/sim/adapter.ws.js` (`WsAdapter` over `/ws`, `?local=1` forces `LocalAdapter`); `prototype/` archived v0.1b 9-reef prototype, design docs and `WIRING_PLAN.md` |
| `docs/TITANS_PROTOCOL.md` · `data/titans/` | Frozen `0xB0`/`0xB1` (`C_TITANS`/`S_TITANS`) envelope/command/event spec · canonical server-included Titans JSON (`gameplay`, `species`, `atolls`, `titans`, `crates`, `feed`, golden vectors) byte-synced to `design/playable/data/` |
| `scripts/` | `dev.sh`, `sync_submission.sh`, `check_file_limits.sh`, `check_pr_size.sh`, `check_pr_size_selftest.sh`, `check_bot_loopback.sh` |

`crates/bot/` (`tide-bot`) is the load generator/referee; it is deliberately not
counted in the table above because the ≤500-line gate covers every tracked source
file repo-wide regardless (see `CONTRIBUTING.md`).

## Dual-branch isolation & submission sync

| Branch | Contents | Rules |
|---|---|---|
| `origin/main` (this fork) | Engine, bot, bridge, web, `research/`, governance, CI | PR-only, protected; ≤500-line gate (incl. `.mjs`/`.html`) and ≤500 code-LOC PR gate on every PR; sole exception is the bounded one-time `design/` bootstrap in `CONTRIBUTING.md` |
| `origin/submission/openwater-zeusse-neumbi` | Self-contained copy under `submissions/openwater-zeusse-neumbi/` (`install/build/run.sh`, `web/`, `terrain.txt`, sources) | Upstream PR #13 diff must touch **only** that folder relative to upstream `main`; no `research/`, no root `crates/`, no `target/` |

Promotion flow: experiment in `research/` → land on fork `main` → sync the
self-contained copy on the submission branch → open/update upstream PR #13 → official
AWS benchmark → audit artifacts back into `research/` (`results.csv`, `INDEX.md`,
`SESSION.md`). If the submission branch and fork `main` diverge in engine code, the
submissions copy is regenerated from `main`, never hand-patched in two places.

Sync tooling (`scripts/sync_submission.sh`):

| Flag | Effect |
|---|---|
| `--dry-run` | Report MISSING/DIFFER/EXTRA drift without writing (report only; `--verify` gates) |
| `--verify` | Exit 1 on any drift, then run `scripts/check_file_limits.sh` |
| `--check-isolation [BASE]` | Exit 0 only if every change vs `BASE...HEAD` (default `origin/main`) is under `submissions/openwater-zeusse-neumbi/` |

## Tides of Titans gameplay layer

The *Tides of Titans* gameplay lives in [`design/playable/`](design/playable/README.md):
a zero-dependency browser game with pure deterministic rules (`js/engine/*`), a `LocalAdapter`
offline simulation and a `WsAdapter` live client behind the `GameClient` seam (`js/sim/*`,
`js/ui/*`). It covers the 16-site 4×4 Sixteen Reefs, 60 s tides, six Titans at the Wake, the
4,096-ray exact-integer Tidebook, Quartermaster/Supply Crates, Captain's Log/Radio and
phone/desktop presentation, with unit tests and real-Chrome offline + live-server CDP E2E gates.
The `design/prototype/` tree is the archived v0.1b 9-reef visual prototype and does not represent
current gameplay/data.

Live mode wires the browser to the authoritative Rust server over `C_TITANS`/`S_TITANS`
(`0xB0`/`0xB1`, spec in [`docs/TITANS_PROTOCOL.md`](docs/TITANS_PROTOCOL.md)):
`design/playable/js/sim/wire.js` encodes/decodes the binary envelope and reassembles chunked
`SYNC`; `design/playable/js/sim/adapter.ws.js` (`WsAdapter`) drives `/ws` through `tide-bridge`
and falls back to `LocalAdapter` only under explicit `?local=1`/tests. Server rules are the pure
IO-free `crates/common/src/titans/` module (canonical `data/titans/` JSON), with sparse per-player
state and action-only replies from `crates/server/src/game/titans/`.

The gameplay layer stays **outside the engine hot path** behind a thin host seam (current tick,
hotspot, player position/layer, nearby-player count, core `USE` balance, actor-only reliable
frames, nearby-viewer frames, free extension flag bits). Consequences:

- **Zero bot wire cost**: bots never send extension messages; M4 evidence
  ([`research/experiments/0059-titans-wiring-neutrality`](research/experiments/0059-titans-wiring-neutrality/README.md))
  shows 0 `S_TITANS` frames/bytes and 0 extra extension bytes vs Tidepool on bots-only runs, with
  neutral ABBA tick timing (p50 +0.83%, p99 −1.34%, 0.000% wire drift).
- **Zero hot-path CPU cost**: no per-tick gameplay work, per-viewer extension fan-out, or join
  snapshots unless a human client explicitly asks (action-reply).
- **Frozen-core safety**: movement, tick, AOI, hotspot-jump and conformance rules are untouched.
- **Cutover & rollback**: `scripts/dev.sh` defaults to `GAMEPLAY=titans` (serves `/playable/` and
  legacy `/`); `GAMEPLAY=tidepool ./scripts/dev.sh` restores the legacy Tidepool extension game;
  the `tide-server` binary default stays `tidepool` when `TIDE_GAMEPLAY` is unset. Full protocol
  map, milestones, live rollback drill and decisions are in
  [`design/WIRING_PLAN.md`](design/WIRING_PLAN.md). The archived prototype's 9-reef images in
  `README.md` are historical only; the canonical slice is 16-reef.

## References

- [`README.md`](README.md) — playable game, quick start, benchmark proof, Tides of Titans slice
- [`design/playable/README.md`](design/playable/README.md) — canonical Tides of Titans playable client (live + offline)
- [`design/WIRING_PLAN.md`](design/WIRING_PLAN.md) — server/gameplay wiring plan
- [`docs/CORE.md`](docs/CORE.md), [`docs/PROTOCOL.md`](docs/PROTOCOL.md), [`PRD.md`](PRD.md)
- [`docs/UPSTREAM_CHALLENGE.md`](docs/UPSTREAM_CHALLENGE.md) — upstream README verbatim
- [`research/plans/README.md`](research/plans/README.md) — five-step plan, exit gates
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — Issue → Branch → PR workflow, gates
