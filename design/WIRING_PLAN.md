# Wiring Plan — Tides of Titans Gameplay ↔ Rust Server

**Status:** complete — Milestones **M0–M5** delivered and cut over. The canonical 16-site Tides of
Titans gameplay is wired to the authoritative Rust server and served at `/playable/` via
`tide-bridge --playable design/playable` by default in `scripts/dev.sh` (`GAMEPLAY=titans`).
The `tide-server` binary default stays `tidepool` when `TIDE_GAMEPLAY` is unset, and
`GAMEPLAY=tidepool ./scripts/dev.sh` is the single-flag rollback. `submissions/` and upstream
PR #13 are untouched pending a separate release decision.

**Goal:** a human in the browser plays the same Tides of Titans rules as a client of the real
Rust server, with the server authoritative for movement-adjacent game state, hooks, fights, tags,
economy, crate rolls and Tidebook settlement, while bots pay zero extension bytes and zero added
hot-path CPU.

---

## 1. Current state (M5 final)

| Layer | Today |
|---|---|
| Rust server (`crates/server`) | Frozen v1 core + V5.3 16-site Archipelago + **Tides of Titans** module (`crates/common/src/titans/`, `crates/server/src/game/titans/`, `0xB0`/`0xB1`). Opt-in via `TIDE_GAMEPLAY=titans`; the `tide-server` binary default stays `tidepool` when unset (zero-risk for upstream/CI/conformance). Legacy Tidepool `0xA1–0xA8` remains for rollback and `web/`. |
| Bridge (`crates/bridge`) | Generic WebSocket↔UDP frame stream plus static server; `--playable design/playable` serves `/playable/` and `/tokens.css` (with `/playable` → `/playable/` 308 redirect and `/playable/?…` query passthrough). |
| Browser `web/` | Live legacy server client speaking Tidepool extensions; still served at `/` (remembered rollback target). |
| `design/playable/` | Canonical Tides of Titans browser game: pure `js/engine/*` rules, `GameClient`, `LocalAdapter` (offline `?local=1`) and `WsAdapter` (`js/sim/{wire,adapter.ws}.js`) live over `/ws`, 16-atoll `data/titans/` data, unit tests + Chrome offline/live E2E. Default live mode through `./scripts/dev.sh`. |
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
- Keep all existing unit tests and E2E; add WsAdapter contract tests against a scripted mock
  server and live-server E2E coverage.

---

## 6. Phased delivery and exit gates

| Milestone | Deliverable | Exit gate | Rollback | Status |
|---|---|---|---|---|
| **M0 — Contract & data** | `data/titans/*.json` canonical copies + parity check; freeze `0xB0`/`0xB1` envelope + `docs/TITANS_PROTOCOL.md`; golden parity vectors from JS | Data drifts fail check; protocol encode/decode tests for every command/event; old `web/`/Tidepool tests unchanged | Docs/data only, revert | ✅ Complete |
| **M1 — Pure Rust rules** | `crates/common/src/titans/*`: geometry, fight, Tidebook, economy, timers, RNG | Unit/fuzz tests match JS golden vectors bit-for-bit (integer payouts exact); no IO in rules | Feature module unused; revert | ✅ Complete |
| **M2 — Server module** | `crates/server/src/game/titans*`: sparse state, command handlers, tick step, replies via RelArena; `TIDE_GAMEPLAY` flag | Rust unit/integration tests for all actions, timeouts, rejects, disconnect cleanup; `cargo test --release`; core conformance unchanged | Flag default `tidepool`; disable and revert | ✅ Complete |
| **M3 — WsAdapter** | `adapter.ws.js`, bridge serving playable slice, network fleet view, `C_TITANS` encode/decode, sync/resync | Existing unit tests + new adapter tests (210 total); browser E2E passes live server loop across 5 configs | Client flag forces `LocalAdapter` (`?local=1`) | ✅ Complete |
| **M4 — Fair-play & performance proof** | Loopback bots + human-like Tides clients; zero-extension-byte check; CPU-bench-first neutrality run; conformance `tide-bot --mode check` | Bot runs show 0 added extension bytes; tick p50/p99 within neutrality gate (≤2% regression, no alloc/RAM blow-up); check mode 24/24 (25/25 on Tidepool terrain) CONFORMANT; records under `research/` | Flag off returns V5.3 baseline | ✅ Complete — [0059 record](../research/experiments/0059-titans-wiring-neutrality/README.md) |
| **M5 — Cutover** | Default `GAMEPLAY=titans` in `scripts/dev.sh` (serves `/playable/` + legacy `/`); docs update; verified rollback drill; legacy Tidepool extensions kept | Local gates + live rollback drill below; `tide-server` binary default remains `tidepool` when `TIDE_GAMEPLAY` unset | Single flag `GAMEPLAY=tidepool ./scripts/dev.sh` / `TIDE_GAMEPLAY=tidepool` | ✅ Complete |

**M4 evidence ([0059](../research/experiments/0059-titans-wiring-neutrality/README.md), verdict
`kept`):** paired ABBA `bench_fanout` (20k × 700 steady pack) p50 **+0.83%**, p99 **−1.34%**
(both within the ≤2% neutrality gate; CV 0.21%/0.90%), traffic drift **0.000%**; fair-play tests
show **0 `S_TITANS` frames/bytes** and **0 extra extension bytes** vs Tidepool on bots-only with
0 `TitansPlayer` allocations; mixed human+bot soak RSS +0.03 MiB, 0 panics; `tide-bot --mode check`
**CONFORMANT**: 24/24 applicable rows on Archipelago, 25/25 on `data/tidepool_terrain.txt`.

**M5 live rollback drill (2026-12-31, ephemeral ports, 0 orphans left):**

1. **Default `titans`** (`PORT=7210 WEB_PORT=18110 BOTS=0 ./scripts/dev.sh`, `GAMEPLAY` unset):
   `GET /playable/` → **200** (contains `Openwater: Tides of Titans`), `GET /tokens.css` → **200**,
   `GET /` → **200** (legacy `web/` still served), `GET /playable?local=1` → **308** with
   `Location: /playable/?local=1`.
2. **Single-flag rollback** (`GAMEPLAY=tidepool HOTSPOT_SEED=42 PORT=7220 WEB_PORT=18120 BOTS=0 ./scripts/dev.sh`):
   `GET /` → **200**, `GET /data/core.json` → **200**, `GET /playable/` → **404**,
   `GET /tokens.css` → **404**; against the same rolled-back server
   `tide-bot --host 127.0.0.1 --port 7220 --ports 16 --seed 42 --terrain data/archipelago_terrain.txt --threads 2 --transport udp --mode check --count 200 --secs 60`
   → **CONFORMANT, 24/24 applicable rows PASS** (200/200 connected, tick jitter p95 1 / p99 2 ms,
   input p95 45 ms, visibility 100.000% over 19,464 checks, 0 `USE`/movement/hotspot errors).
3. **Client offline rollback:** `node --test design/playable/tests/ws-adapter.test.mjs` → 7/7 pass,
   including `resolveServerUrl` (`?local=1` forces `LocalAdapter`, `/playable/` selects same-origin
   `/ws`); all processes killed with 0 orphans.

**Final decision:** `scripts/dev.sh` defaults to `GAMEPLAY=titans` (bridge serves
`/playable/` + legacy `/`); the `tide-server` binary default stays `tidepool` when `TIDE_GAMEPLAY`
is unset (upstream/CI/conformance zero-risk); legacy Tidepool `0xA1–0xA8` handlers and `web/` stay
available for rollback; `submissions/` and upstream PR #13 remain untouched pending a separate
release decision. No phase touched `submissions/` or upstream PR #13.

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

## 8. Decisions locked at M5

1. **Canonical data location:** `data/titans/*.json` is canonical and server-included; the six
   playable JSON copies under `design/playable/data/` are kept byte-identical with a parity test.
2. **Legacy Tidepool retirement:** keep `TIDE_GAMEPLAY=tidepool` rollback and the old `0xA1–0xA8`
   handlers while `web/` uses them; `tide-server` binary default remains `tidepool` when
   `TIDE_GAMEPLAY` is unset, while `scripts/dev.sh` defaults to `GAMEPLAY=titans`.
3. **UI migration:** `design/playable/` is served at `/playable/` alongside legacy `/`; migrating
   production `web/` is deferred (requires preserving submission-branch sync and upstream
   fair-play checks).
4. **Snapshot payload:** chunked full-state `SYNC` on explicit human request (implemented);
   incremental deltas only if reconnect/sync cost later warrants it.
5. **Multiplayer Tidebook scope:** real-human aggregate pool glance only; never fabricate bot
   slips.
6. **Release boundary:** `submissions/` and upstream PR #13 remain untouched pending a separate
   release decision; `git diff origin/main -- submissions/` is empty.
