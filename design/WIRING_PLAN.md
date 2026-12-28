# Wiring Plan — Tides of Titans Gameplay ↔ Rust Server

**Status:** proposed (not implemented). Epic G1 delivered the **standalone** playable slice in
[`design/playable/`](playable/README.md) behind `GameClient` ↔ `LocalAdapter`; the Rust server still
runs the earlier Tidepool extension game. This plan wires the canonical 16-site Tides of Titans
gameplay to the authoritative server without regressing the V5.3 engine or fair-play contract.

**Goal:** a human in the browser plays the same Tides of Titans rules as a client of the real
Rust server, with the server authoritative for movement-adjacent game state, hooks, fights, tags,
economy, crate rolls and Tidebook settlement, while bots pay zero extension bytes and zero added
hot-path CPU.

---

## 1. Current state

| Layer | Today |
|---|---|
| Rust server (`crates/server`) | Frozen v1 core + V5.3 16-site Archipelago + built-in **Tidepool** extension game (`0xA1–0xA8` client→server, `0xA1–0xA6` server→client). `CMsg::Ext` ignores other extension opcodes. |
| Bridge (`crates/bridge`) | Generic WebSocket↔UDP frame stream plus static server; no game logic. |
| Browser `web/` | Live server client speaking old Tidepool extensions. |
| `design/playable/` | Standalone Tides of Titans browser game: pure `js/engine/*` rules, `LocalAdapter` 20 Hz sim, `GameClient` facade, 16-atoll data, 190 unit tests and Chrome CDP E2E. Not connected to the server. |
| `design/prototype/` | Archived v0.1b 9-reef visual prototype; not a gameplay source of truth. |

**Constraints that must not be broken**

- Frozen v1 core (`docs/CORE.md`, `docs/PROTOCOL.md`): movement, 20 Hz tick, AOI, hotspot jump,
  server-decided `USE`, malformed core frame drops.
- **Fair play:** one binary/code path for bots and humans; **action-reply extension messages only**;
  no continuous unsolicited extension stream (≈0 extra B/player/s on bot runs); normal kernel UDP
  only; no bot special-casing.
- **Performance:** V5.3 26k official hold / 28k ramp and local 27k benchmark behaviour must not
  regress. Gameplay is opt-in per player action and sparse; bots never trigger it.
- **PR discipline:** small leaf PRs ≤500 code LOC, every file ≤500 lines, docs/evidence under
  `research/` for benchmark-affecting changes.

---

## 2. Target architecture

```
Browser (design/playable UI)
        │  GameClient (C_* / S_* in-memory contract, unchanged UI)
        ▼
  WsAdapter (new, JS)  ──WebSocket──▶  tide-bridge  ──UDP──▶  Rust server
        │                                                        │
        │  room for fallback local dev                           ├─ core v1 (movement/tick/AOI/hotspot/USE)
        ▼                                                        ├─ Titans rule module (pure, deterministic)
  LocalAdapter (dev/tests only)                                  ├─ sparse Titans session state (human action only)
                                                                 └─ RelArena replies → actor only
```

- **UI stays unchanged:** `design/playable/js/ui/**` continues to talk only to `GameClient`.
- **Two adapters, one contract:** keep `LocalAdapter` for offline/dev/tests; add `WsAdapter`
  implementing the same `send` / `subscribe` / `getView` / `getRenderState` interface.
- **Server owns truth:** all Tides state transitions are validated by Rust; the client keeps
  deterministic local prediction only where it already does today (movement polish, FightSim replay,
  render interpolation) and reconciles against server replies.

---

## 3. Protocol contract

### 3.1 Keep core and legacy opcodes untouched

Core opcodes stay exactly as defined in `docs/CORE.md` / `docs/PROTOCOL.md`. Existing Tidepool
opcodes `0xA1–0xA8` stay reserved for the legacy `web/` client and rollback; Tides of Titans does
**not** repurpose them.

### 3.2 New Tides envelope inside the extension range

Reserve two extension opcodes inside the permitted `0xA0–0xFF` range:

- `C_TITANS = 0xB0` (client → server, reliable): `u8 version, u8 kind, payload`
- `S_TITANS = 0xB1` (server → client, reliable): `u8 version, u8 kind, payload`

`version = 1`. Unknown `version`/`kind` is rejected (or ignored for forward compatibility) without
dropping the connection; malformed core frames keep the existing drop rule. All `C_TITANS` frames
travel on the existing reliable lane (`REL_MAX`), and server replies use `views[slot].events` so
they go through `RelArena` and never touch the fan-out scan path.

### 3.3 Mapping from the local adapter contract

Core-owned messages keep their core frames; `WsAdapter` translates:

| Local adapter concept | Wire path | Notes |
|---|---|---|
| `C_HELLO` / `C_SYNC` / `C_RESUME` | Core `HELLO` (once) + `C_TITANS SYNC` | Full view snapshot only on explicit human request; no join broadcast. |
| `C_MOVE` | Core `MOVE` (`0x02`) | Server observes accepted move to cancel a line/fight; f32 `unit_dir` parity already enforced in `design/playable`. |
| `C_USE` (Dredge) | Core `USE` → `S_RESULT` | Same core outcomes/cooldown; client maps to `S_USE_RESULT`. |
| `C_CAST`, `C_REEL_IN`, `C_HOOK`, `C_FIGHT_END` | `C_TITANS` kinds | Actor-only replies; server replays fight toggles. |
| `C_TAG`, `C_SELL`, `C_BUY_LAUNCH`, `C_OPEN_CRATE`, `C_PICK_CRATE` | `C_TITANS` kinds | Dock/cost/state validation on server. |
| `C_CHAT` | `C_TITANS` kind | Preserve 120 UTF-8 byte cap, 2 s cooldown, nearby delivery policy; no global spam. |
| `C_TIDE_GLANCE`, `C_TIDE_SIGN`, `C_TIDE_TEAR`, `C_TIDE_SETTLE` | `C_TITANS` kinds | Actor-only replies; pool glance is aggregate of **real human slips only** (no fake bot liquidity). |
| `S_TURN`, `S_PHASE`, feed lines | Derived client-side from core tick + `HOTSPOT` + static data | No new per-tick frames; keeps bots at 0 extra bytes. |
| Action replies (`S_CAST_OK`, `S_BITE`, `S_CAUGHT`, `S_TAG_RESULT`, `S_TIDE_*`, `S_REJECT`, …) | `S_TITANS` kinds | Encoded from server state; parameters sent at full precision so client replay matches server. |
| Shared nearby visuals | Existing core `STATE`/`TICK_END`/`BOBBERS` (or client-derived core state) | Do not add per-tick extension fan-out for ambient bots/players. |

Snapshot (`SYNC`) is chunked if larger than one reliable frame; sequence/offset fields allow
reassembly. Server rejects `FIGHT_END`/`TAG`/stake commands that are out of state or out of range
using existing reject reason style plus Tides-specific reasons.

---

## 4. Server integration

### 4.1 Data — one canonical source

Move the six playable JSON files to a canonical root location, e.g. `data/titans/` (`gameplay`,
`species`, `atolls`, `titans`, `crates`, `feed`), compiled into the Rust binary the same way
`data/game_data.json` is (`include_str!`), and keep
`design/playable/data/*.json` byte-identical to it. Add a check (unit test or existing sync
pattern) that fails if the copies diverge. Static names/IDs/weights stay data-driven, not
hard-coded Rust constants.

### 4.2 Pure rules module

Add a deterministic, IO-free Rust module (likely `crates/common/src/titans/` + server adapter):

- hotspot/turn phase constants and Titan schedule (`period % 6`);
- exact integer Tidebook odds: 4,096-ray deterministic scan, `floor((95 * total) / hits)`,
  `returnsTenths = floor(stake * multiplierCents / 10)`, courtesy chit, pending-slip map;
- fish/Titan bite timers, 40 s timeout escape/freeze, FightSim replay validation;
- gear `statEff` caps, Wake/Stampede crowd bonus (no band promotion), weight bands, rank/stamps;
- economy: launches, crates/pity/gating, hold/sell, whole-dollar bounty rounding;
- seeded RNG using the same `SplitMix64` streams as `design/playable/js/engine`, with server-owned
  seeds (never trust a client seed or future hotspot).

Port rule parity with committed golden vectors generated from the JS engine (`design/playable`)
for geometry, fight replay, ray hits, multipliers, timers and payouts.

### 4.3 Sparse session gameplay attached to `World`

- Add `titans: Option<TitansWorld>` to `World`; enable with `TIDE_GAMEPLAY=titans` (default
  `tidepool` during rollout). Legacy `web/` and core loopback benchmarks remain untouched when off.
- Per-player `TitansPlayer` state (cash/hold/chits/stats/log/cast/fight/tidebook) is allocated
  lazily on the first `C_TITANS` message; keep an active-slot list so tick work is proportional to
  active players/lines/fights/slips, not total players.
- On each tick (`World::simulate_titans` before encode/fan-out): advance phases/turns, line timers,
  fight deadlines, Tidebook lock/settlement; append queued replies to `views[slot].events` only.
  No gameplay work or extension bytes when no human has Tides state active.
- Hook core actions minimally: accepted `MOVE` cancels a line/fight (matching current local
  behavior), `USE` remains the core Dredge reply, and disconnect removes that slot's Tides state.
- Runtime/RAM: use sparse maps/small structs; avoid per-tick allocation in hot loops; benchmark
  memory with 27k bots plus a handful of human-like Tides clients.
- **Map/boat reconciliation:** reuse `crates/common/src/archipelago.rs` 16-site geometry and
  `data/archipelago_terrain.txt`; unify playable launch/zone names with server `boat_level`/terrain
  layers so core collision/layer rules stay authoritative. Playable's flat-ocean f32 movement must
  remain bit-compatible with `core::step_terrain` on the Archipelago map.
- **Crowd bonus:** count all core players (human or bot) within 250 u at the cast tick, using the
  existing spatial index; presumably no per-player scan on bad ticks.
- **Security/validation:** validate coordinates/range, stationary/state gates, bite/fight windows,
  fight tick monotonicity and time bounds, stake/chit/atoll/candidate/lock constraints, crate
  gating, chat bytes/rate and call-sign rules; reject fail-closed with existing reject codes.
  Never expose future hotspot/Tidebook draw or server RNG state.
- **State lifetime:** matches the challenge's in-memory session model; refresh/reconnect starts a
  fresh watch and syncs only what the client asks for. No accounts, persistence or trading.

---

## 5. Client integration

- Add `design/playable/js/sim/adapter.ws.js` implementing the `LocalAdapter` interface over the
  bridge WebSocket. Core frames update authoritative position/tick/entities; `S_TITANS` frames
  emit the same `S_*` events the UI already consumes; local `GameClient` prediction/fight replay
  reconciles against server `SYNC`/replies.
- Replace local fake Warden fleet in network mode with core server entities (`STATE`/`INFO`/
  `LEAVE`/`TICK_END`); keep local bots only for offline `LocalAdapter` mode.
- Adapter selection stays explicit: `LocalAdapter` default for static `?local=1` / tests;
  `WsAdapter` for served `/playable/` when a bridge URL is configured (`?server=` or same-origin
  `/ws`). Update `scripts/dev.sh` or add a playable dev mode that serves `design/` + bridge.
- Keep all existing 190 unit tests and E2E; add WsAdapter contract tests against a scripted mock
  server and live-server E2E coverage.

---

## 6. Phased delivery and exit gates

| Milestone | Deliverable | Exit gate | Rollback |
|---|---|---|---|
| **M0 — Contract & data** | `data/titans/*.json` canonical copies + parity check; freeze `0xB0`/`0xB1` envelope + `docs/TITANS_PROTOCOL.md`; golden parity vectors from JS | Data drifts fail check; protocol encode/decode tests for every command/event; old `web/`/Tidepool tests unchanged | Docs/data only, revert |
| **M1 — Pure Rust rules** | `crates/common/src/titans/*`: geometry, fight, Tidebook, economy, timers, RNG | Unit/fuzz tests match JS golden vectors bit-for-bit (integer payouts exact); no IO in rules | Feature module unused; revert |
| **M2 — Server module** | `crates/server/src/game/titans*`: sparse state, command handlers, tick step, replies via RelArena; `TIDE_GAMEPLAY` flag | Rust unit/integration tests for all actions, timeouts, rejects, disconnect cleanup; `cargo test --release`; core conformance unchanged | Flag default `tidepool`; disable and revert |
| **M3 — WsAdapter** | `adapter.ws.js`, bridge serving playable slice, network fleet view, `C_TITANS` encode/decode, sync/resync | Existing 190 unit tests + new adapter tests; browser E2E passes live server loop across 5 configs | Client flag forces `LocalAdapter` |
| **M4 — Fair-play & performance proof** | Loopback bots + human-like Tides clients; zero-extension-byte check; CPU-bench-first neutrality run; conformance `tide-bot --mode check` | Bot runs show 0 added extension bytes; tick p50/p99 within neutrality gate (≤2% regression, no alloc/RAM blow-up); check mode 25/25 CONFORMANT; records under `research/` | Flag off returns V5.3 baseline |
| **M5 — Cutover** | Default `TIDE_GAMEPLAY=titans` for playable deployment; docs/run scripts; optional retirement of legacy Tidepool extensions | Official/local benchmarks green; rollback `TIDE_GAMEPLAY=tidepool` documented and tested | Single env flag to legacy |

No phase touches `submissions/` or upstream PR #13 until a separate sync/release decision.

---

## 7. Verification checklist

- **Parity:** Rust vs JS golden vectors for hotspot/periods, 4,096-ray odds, fight replay,
  payout tenths, bounties/bands, crate odds, timers; property/fuzz tests for malformed payloads.
- **Protocol:** round-trip encode/decode, frame-size limits, reliable ordering, version mismatch,
  `SYNC` chunking, reject codes.
- **Server behavior:** fresh join → fish fight → Set course → Titan fight/tag → Tidebook
  sign/settle → dock/sell → crate → chat; disconnect mid-fight; two humans sharing Wake/Tidebook;
  bots-only regression.
- **Client:** unit suite (`node --test design/playable/tests/*.test.mjs`), WsAdapter mock tests,
  live-server E2E across `1440×900`, `390×844`, `320×568`, `844×390`, left-handed; 0 console/
  network errors; 0 HUD overlaps; no external URLs.
- **Engine:** `cargo test --release`, loopback `check_bot_loopback.sh --mode check`,
  `tide-bot --mode check` 25/25, benchmark neutrality ABBA record in `research/`.
- **Fair play:** grep/assert no tick extension bytes to bots; no bot special-casing; all
  human-triggered rules same path; no client-trusted RNG/outcome.

---

## 8. Open decisions to lock before M1

1. **Canonical data location:** `data/titans/*.json` (server-included, byte-synced to
   `design/playable/data/`) vs generating Rust from `design/playable/data/`; recommend
   `data/titans/`.
2. **Legacy Tidepool retirement:** keep `TIDE_GAMEPLAY=tidepool` rollback indefinitely or deprecate
   after one official green cycle; do not delete old `0xA1–0xA8` handlers while `web/` uses them.
3. **UI migration:** keep `design/playable/` served at `/playable/` first; later decide whether it
   becomes the production `web/` client (requires preserving submission-branch sync and upstream
   fair-play checks).
4. **Snapshot payload:** full state on `SYNC` (largest reliable frames, chunked) vs ordered
   `STATE_FULL` + incremental deltas; start with chunked full snapshot for simplicity, optimize only
   if reconnect/sync cost matters.
5. **Multiplayer Tidebook scope:** ship real-human aggregate pool glance in M4 if trivial; never
   fabricate bot slips (challenge fairness rule).
