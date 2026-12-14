# Architecture — Openwater v3

System design for a ≥20,000-player hold on one AWS `c6in.2xlarge`
(8 vCPU, 16 GB, 12.5 Gbps ENA, Ubuntu 24.04, stock kernel networking).
Frozen contract: [`docs/CORE.md`](docs/CORE.md) · wire format: [`docs/PROTOCOL.md`](docs/PROTOCOL.md).

## System overview

```
                 ┌─────────────┐   UDP 7000-7015    ┌──────────────────┐
  tide-bot ─────▶│  RX threads │──────────────────▶│  game tick (20 Hz)│
  (bots)         │ epoll +     │  batched inputs     │  sim → grid → AOI │
                 │ recvmmsg ×2 │                     │  → pack (GSO)     │
  browser ──▶ tide-bridge ────▶│                   └────────┬─────────┘
  (WebSocket)    (WS↔UDP)      └──────────────────┘          │ 1 pack / datagram
                                          ▲                   ▼
                                   same binary/code    sendmmsg + UDP GSO
                                   path for bots+humans  (single copy)
```

One shared 10,000×10,000 world, no shards/instances visible to players. Work may be
split across threads/processes internally; players must never be able to tell.

## Frozen v1 core/protocol invariants (never break)

From upstream v1 (`docs/CORE.md`, `docs/PROTOCOL.md`, `data/core.json`):

- Movement: exact 5 units/tick in `f32`, terrain sliding rule, clamped to world.
- 20 ticks/s; tick counter starts at 0; `TICK_END` every tick for every player.
- AOI: everyone within 150 u, nobody beyond 155 u; ≤50 u every tick, 50–155 u at
  least every 4th tick.
- Hotspot: seeded point jumping 3,000 u every 60 s (bots crowd it — the load case).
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

## Target engine design (v3 pillars)

| Pillar | Design | Replaces (v2 debt) |
|---|---|---|
| AOI | True zero-set `prev4`: four previous-tick neighbour sets, zero hot-loop allocation | L3-thrashing `view.set` hash table |
| Grid | Dirty-cell counting sort → contiguous grid records; only dirty cells rebuilt | Slow serial grid rebuild |
| TX | Direct single-copy packing + UDP GSO; pack once per datagram, send batched | Per-recipient copies, peak-spike fan-out |
| RX | 2-thread `epoll`/`recvmmsg`, pinned, batched | `--senders 2`/`batch=8` regressions reverted |
| Game | Archipelago 9-reef map (`free 3 / hotspot 2`, 100% open L0), action-reply fishing | Mandatory-boat `openwest` hotspot crowding |

## Module layout (target: every file ≤ 500 lines)

Enforced by `scripts/check_file_limits.sh` + `.file-size-allowlist` (see
`CONTRIBUTING.md`). Legacy oversized files are allowlisted temporarily and split as
they are touched; new code must land ≤500 lines from day one.

| Area | Modules (target ≤500 lines each) |
|---|---|
| `crates/common` | `core` (movement/terrain step), `proto` (frames), `udp` (transport), `map`/`terrain`, `sim`, `rules`, `data`, `rng` |
| `crates/server` | `main` (wiring/threads), `game` (tick/sim/AOI), `net`/`udp` (RX/TX, GSO) — split `game.rs`/`udp.rs`/`bot shard.rs` first |
| `crates/bot` | `main`, `shard`, `nav`, `metrics` |
| `crates/bridge` | `main` (WS↔UDP proxy for core + `0xA0–0xFF`) |
| `web/` | `app.js` (split first), `fish.js`, `sim.js`, `terrain.js`, `style.css`, `index.html` |
| `research/` | `bench/*.sh|py` (≤500 each), `experiments/NNNN/README.md`, `plans/` |
| `scripts/` | `dev.sh`, `check_file_limits.sh` |

## Dual-branch isolation

| Branch | Contents | Rules |
|---|---|---|
| `origin/main` (this fork) | Engine, bot, bridge, web, `research/`, governance, CI | PR-only, protected; ≤500-line gate on every PR |
| `origin/submission/openwater-zeusse-neumbi` | Self-contained copy under `submissions/openwater-zeusse-neumbi/` (`install/build/run.sh`, `web/`, `terrain.txt`, sources) | Upstream PR #13 diff must touch **only** that folder relative to upstream `main`; no `research/`, no root `crates/`, no `target/` |

Promotion flow: experiment in `research/` → land on fork `main` → sync the
self-contained copy on the submission branch → open/update upstream PR #13 → official
AWS benchmark → audit artifacts back into `research/` (`results.csv`, `INDEX.md`,
`SESSION.md`). If the submission branch and fork `main` diverge in engine code, the
submissions copy is regenerated from `main`, never hand-patched in two places.

## References

- [`docs/CORE.md`](docs/CORE.md), [`docs/PROTOCOL.md`](docs/PROTOCOL.md), [`PRD.md`](PRD.md)
- [`docs/UPSTREAM_CHALLENGE.md`](docs/UPSTREAM_CHALLENGE.md) — upstream README verbatim
- [`research/plans/README.md`](research/plans/README.md) — five-step plan, exit gates
