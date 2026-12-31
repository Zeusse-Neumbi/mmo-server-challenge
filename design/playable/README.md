# Openwater: Tides of Titans — playable client

A real-time, playable browser implementation of **Tides of Titans**, wired to the authoritative
Rust server over `C_TITANS`/`S_TITANS` (`0xB0`/`0xB1`) via `WsAdapter` (`js/sim/adapter.ws.js`)
and `tide-bridge --playable design/playable`. `LocalAdapter` (`?local=1`) remains for offline
development and tests. The slice uses the locked design package in `design/`; server-side rules
live in `crates/common/src/titans/` + `crates/server/src/game/titans/`, data canonical in
`data/titans/`, spec in [`docs/TITANS_PROTOCOL.md`](../../docs/TITANS_PROTOCOL.md), and the wiring
plan/rollback record in [`../WIRING_PLAN.md`](../WIRING_PLAN.md).

## Play it

**Default live mode (wired to the Rust server + bridge):**

```bash
./scripts/dev.sh
# open http://127.0.0.1:8090/playable/       (legacy web/ also at http://127.0.0.1:8090/)
# rollback to legacy Tidepool: GAMEPLAY=tidepool ./scripts/dev.sh
```

`./scripts/dev.sh` defaults to `GAMEPLAY=titans` (server + `tide-bridge --playable design/playable`
+ optional bots); `/playable/` connects to same-origin `/ws`, or `?server=ws://host:port/ws`
selects an explicit bridge.

**Offline fallback (`?local=1`):**

```bash
cd design
python3 -m http.server 8123
# open http://127.0.0.1:8123/playable/?local=1
```

Phone portrait is the primary layout. Desktop gets a keyboard + mouse HUD; touch gets a floating
thumbstick and one contextual verb button. No build step, no npm dependencies; offline `?local=1`
mode makes no network calls.

**Controls**

| Verb | Keyboard / mouse | Touch |
|---|---|---|
| Sail | WASD / arrows, or right-click to drop a pin | left floating stick; tap water beyond 80 m to pin |
| Cast | click water within 80 m, or `Space` along your heading | tap water within 80 m, or the big verb button |
| Hook / Reel in | `Space` / click (tap Hook on Bite, hold to reel, release to drop) | verb button or any free water: tap Hook, hold to reel |
| Tag a Titan | `Space` on Tag | `Tag` button |
| Dredge | `T` | Dredge chip |
| Dock / trade | `E` in range (within 140 m), or verb `Dock & sell` / `Dock` | verb button |
| Chart | `M` or mini-map chip | mini-map chip |
| Captain's Log | `L` | Log |
| Tidebook | `B` or ticket chip | Tidebook / ticket chip |
| Radio / chat | `R`, `Enter` sends | Radio tab; Send lifts above the keyboard |
| Settings & Help | `?` / gear | top-right buttons |
| Hear surroundings | `I` | ear button (when shown), or Settings & Help |
| Tide Forecast | `V` or the dial | tap the dial |

Onboarding is six event-driven hints (Cast → Catch → Read the tide → Titan → Tidebook → Dock),
stored per device. **Skip tips** is always one tap away; `Settings & Help → Replay tips` starts them again.

## What is playable

- **The Sixteen Reefs:** a 4×4 archipelago of 16 station atolls (Coral Keys through Abyssal
  Gate), each with its own crest, station dossier, local copy and chart medallion. Every atoll
  is visitable, dockable, chartable and selectable as a course or Tidebook candidate.
- **One live 60-second tide** at 20 Hz: Surfacing → Open water → Last call → The Hush → Turn.
- **Real sailing, casting, bites, hooks, hold-to-reel fights, catches, hold limits and selling.**
- **All six Titans** rotating on the fixed cycle, at the Wake: hook window, 2–3 phases, The Comma's
  one-second pause, The Lampwick's dimming, 40-second freeze at 100% until Tag, bounties, Wake /
  Stampede crowd bonus, stamps and rank.
- **Tidebook:** geometry candidates (4,096-ray scan), probability-first slips, play-money tenth-chit
  ledger, 0:50 lock, escrow, tear-up refund, Turn settlement, courtesy chit below one chit, session
  record and Landing Book.
- **Quartermaster's Table:** Sell all, three launches, three Supply Crates (three reveal cards,
  choose one to keep, soft pity, gating, escalating prices), six field-upgrade skills.
- **Captain's Log:** six Titans with field notes, 23 species across three zones, Tidebook record,
  sixteen station dossiers. **Radio & chat**, **Settings & Help**, **Catch Ribbon / Catch Card**,
  **Tag celebration**, **Supply Crate** pick, **Leave watch** → fresh-watch card.
- **1,000 deterministic Wardens** sail the Sixteen Reefs and gather at the Wake. They never cast,
  bet, chat, dock or buy.
- **Polish pass:** pre-rendered illustrated atolls and six distinct Titan silhouettes, layered sea and
  wakes, captioned sound cues, drag-to-dismiss sheets, 2×2 corner controls, safe-area fight spacing,
  320 px compact HUD, live Tidebook/Radio clocks and full-screen narrow rules.

## Architecture — gameplay outside the engine, behind one seam

```
UI (DOM/CSS)  +  Canvas renderer
        │  commands C_*        ▲  events S_* / view snapshot
        ▼                      │
   GameClient (input, prediction, autopilot, fight bar)
        │
   Transport adapter interface
        ├── WsAdapter (default live /playable/ → tide-bridge /ws → Rust server, 0xB0/0xB1)
        └── LocalAdapter (offline ?local=1 / tests, 20 Hz local simulation)
        │
   js/engine/*   pure shared rules (FightSim, TitanFight, rules ports, HotspotPath, odds)
```

`js/sim/wire.js` encodes/decodes the `0xB0`/`0xB1` frames and reassembles chunked `SYNC`;
`js/sim/adapter.ws.js` implements the live adapter over the bridge WebSocket and selects
`LocalAdapter` when `?local=1` (or no server URL resolves in `resolveServerUrl`).

- `js/engine/` is deterministic, pure and browser-safe: `FightSim` is a bit-identical port of
  `web/sim.js` / `crates/common/src/sim.rs`; rules are ported from `crates/common/src/rules.rs`;
  hotspot geometry from `core.rs` + `archipelago.rs`.
- `js/sim/adapter.local.js` owns all game truth and exposes the command/event contract documented
  at the top of that file (`C_HELLO`, `C_MOVE`, `C_CAST`, `C_HOOK`, `C_FIGHT_END`, `C_TAG`,
  `C_TIDE_SIGN`, `C_TIDE_SETTLE`, … / `S_*` actor-only replies). It has no timers and no wall clock:
  time only moves through `advance(ms)`.
- The UI never imports `js/sim/*`; it only calls `GameClient` and reads `client.view`.
  `WsAdapter` implements the same `send` / `subscribe` / `getView` interface over the WebSocket
  bridge, while `LocalAdapter` keeps the offline dev/test path.
- Fights use the real engine seam: the client predicts at 60 Hz, records press toggles, and sends
  `C_FIGHT_END`; the adapter replays the same deterministic sim before `S_CAUGHT` / `S_TAG_READY`.
- Data comes from `data/*.json` (species, atolls, Titans, crates, feed, tunables), derived from
  `data/game_data.json`, `data/core.json`, `design/STORY_BIBLE.md`, `design/GAME_DESIGN.md` and the
  23 fish SVG modules copied from `web/fish/` into `art/fish/` (unchanged except a provenance header).

## Offline `?local=1` truth (deliberate, not hidden)

- One watch, in memory: refreshing starts a fresh watch with only the call sign, preferences and
  orientation bits kept in `localStorage` (`oott.v1.*`). No accounts, no saved cash/hold/chits.
- Offline `?local=1` has no network and no real multiplayer. The 1,000 Wardens are deterministic
  local bots for crowd feel and the Wake bonus; they never place Tidebook slips. The Tidebook
  pool glance therefore shows only slips signed in this watch (never fabricated bets).
- Offline mode has no reconnect simulation; S13 appears for **Leave watch**, with *Start a fresh
  watch* or *Keep this watch*. Live mode reconnects through `WsAdapter` (`reconnect-ws` E2E).
- Sound is synthesised live with WebAudio and starts only after a gesture. Captions mirror cues;
  haptics use `navigator.vibrate` where available.
- No generated concept art; all visuals are procedural canvas/CSS/SVG in the Bureau of Titanology
  palette.

## Dev flags & debug

- `?local=1` — force the offline `LocalAdapter` (no WebSocket).
- `?server=<ws-url>` — connect `WsAdapter` to an explicit bridge URL (default: same-origin `/ws`
  under `/playable/`).
- `?seed=<number|string>` — override the watch seed (default is `gameplay.demoSeed`).
- `?debug=1` — exposes `window.__oott = { app, client, adapter, view, advance(ticks), renderer() }`.
  `advance(n)` steps the local sim n × 50 ms ticks without waiting.
- `?paused=1` — do not start the rAF loop automatically (the debug helpers drive it).

Default demo seed: **45** (`data/gameplay.json` `demoSeed`), which spawns at the Coral Keys and puts
the first Wake at Tidebreaker — one atoll south, about 30 seconds away at core speed. `?seed=`
overrides it for repeat watches (`?debug=1&seed=45&paused=1` is the deterministic E2E URL; seed 1 is
a different Wake path).

## Tests

```bash
# Unit suite — 210 tests: engine ports, hotspot, fight parity, adapter contract (including
# WsAdapter/wire codec/resolveServerUrl), view,
# UI render/events, first-session E2E, responsive/a11y/touch regressions, UI hygiene.
node --test design/playable/tests/*.test.mjs

# Real-browser E2E verification gate (Node 24+, google-chrome or CHROME_BIN; no npm deps).
node design/playable/tests/e2e_playtest.mjs
```

The E2E script serves `design/` on an ephemeral `127.0.0.1` port and drives headless Chrome over
CDP through the full human loop — Join → fish fight → Set course → multi-phase Titan fight + Tag →
Tidebook slip/Set course/settlement → Dock & Sell → Supply Crate → Captain's Log → Radio — plus
the Lampwick phase-2 arena dim. It runs all five viewport/handedness configs (`1440×900`,
`390×844`, `320×568`, `844×390`, and left-handed `390×844`), checks phone touch stick, pinch zoom
and chart pan, and asserts 0 console errors, 0 failed network/font requests (Fraunces, Public Sans
and IBM Plex Mono loaded), and 0 overlapping visible HUD boxes. Screenshots are written to
`/tmp/opencode/titans-e2e/<config>/` (override with `E2E_OUT`).

### Live-server real-browser E2E

```bash
# Prerequisites (one-time build of the real server, bridge and load generator):
cargo build --release -p tide-server -p tide-bot -p tide-bridge

# Run the live E2E gate (Node 24+, google-chrome or CHROME_BIN; no npm deps):
node design/playable/tests/e2e_live_server.mjs
```

`e2e_live_server.mjs` boots real `target/release/tide-server` with `TIDE_GAMEPLAY=titans`,
`HOTSPOT_SEED=16`, `DEV_CHEATS=0` and `--terrain data/archipelago_terrain.txt` on four ephemeral UDP
ports (`P..P+3`), real `tide-bridge` serving `design/playable` at `/playable/` (and `/ws`) on an
ephemeral TCP port, and real `tide-bot` with `--count 16 --bot-seed 1167329 --secs 900` (all 16 deterministic
swarmer roles, so live fleet vessels crowd the Wake and their `S_STATE` movement is observable). It
drives headless Chrome over CDP against `/playable/?debug=1` (NO `?local=1`, no
mocked adapter, no `window.__oott.advance()`), asserting the live `WsAdapter` URL
`ws://127.0.0.1:<W>/ws`, `S_SYNC_CHUNK` snapshot reassembly / `S_JOINED` hydration and server ticks
advancing. All child processes (`tide-bot`, `tide-bridge`, `tide-server`, Chrome) and the temporary
Chrome profile under `/tmp/opencode/titans-live-e2e-chrome-*` are cleaned up in `finally` and on
`SIGINT`/`SIGTERM` with a `SIGKILL` fallback, including spawn failures (e.g. a bad `CHROME_BIN`).
Screenshots are written to `/tmp/opencode/titans-live-e2e/<config>/`; override the browser with
`CHROME_BIN` and the output directory with `E2E_OUT`.

> The server spawns players at randomized open-water Halton positions (`SPAWN_CLEARANCE` 600 u from
> every atoll). Because period 0 must be completed before the 50 s Hush window, the desktop harness
> restarts fresh server+bot processes until the join spawn is 440–1400 u from the period-0 hotspot
> atoll (Emerald Reef, atoll 5), and retries if the first fish roll is a release-only species (no
> hold fish). This is real-server behaviour, not a mock.

- **`desktop-1440x900`** — full live loop: join + live ticks, live `tide-bot` fleet snapshot
  (`fleetSize >= 17`) plus a real nearby bot-movement check in AOI (matching bot IDs sampled ~0.8–1.2 s
  apart move > 0.5 u), server-authoritative keyboard movement, Set course to the reef edge + fish
  cast/bite/hook/fight/catch into hold (`zone === 0` Reef Shallows), Set course to the Wake +
  multi-phase Titan fight + Tag (`S_TAG_RESULT` bounty and stamp with exact cash delta), Tidebook
  sign → Hush lock (tick 1000) → Tide turn (tick 1200) settlement (`S_TIDE_RESULT`, balance/session
  stats), dock + sell + Supply Crate pick, async Radio chat (`S_CHAT` echo, draft cleared, sheet
  closes cleanly), `tide-bridge` restart reconnect drill (`reconnect-ws`), and fresh watch
  (`session-fresh`).
- **`phone-390x844`** — live join/ticks/URL, `fleetSize >= 2` snapshot, touch-stick
  server-authoritative player movement, Radio chat echo (does not require a nearby bot in AOI).
- **`narrow-320x568`** — live join/ticks/URL, `fleetSize >= 2` snapshot, touch-stick movement, Radio
  chat echo (320 px HUD; no nearby-bot AOI requirement).
- **`landscape-844x390`** — live join/ticks/URL, `fleetSize >= 2` snapshot, touch-stick movement,
  Radio chat echo (short HUD; no nearby-bot AOI requirement).
- **`left-handed-390x844`** — live join/ticks/URL, `fleetSize >= 2` snapshot, left-handed setting
  toggle (`data-hand="left"`), touch-stick movement, Radio chat echo (no nearby-bot AOI requirement).

Across all five configs the script asserts **0** `console.error`/`pageerror`/uncaught exceptions
(ignoring only the bounded browser WS connect/close error for the exact
`ws://127.0.0.1:<W>/ws` URL during the desktop reconnect drill), **0** failed network/font requests
(no HTTP status `>= 400`, no `loadingFailed`; Fraunces, Public Sans and IBM Plex Mono loaded via
`document.fonts`), **0** overlapping HUD boxes (same geometry check as `e2e_playtest.mjs`), and
**0** external URLs (every request host is `127.0.0.1` or `localhost`, or a
`data:`/`blob:`/`about:` URL).

Static checks: every tracked `.js`/`.mjs`/`.css`/`.html` file is ≤ 500 lines
(`bash scripts/check_file_limits.sh`); Fork CI runs this unit suite as the
`Design playable tests` job; no external URLs at runtime. Server wiring, cutover
and rollback are complete and recorded in [`../WIRING_PLAN.md`](../WIRING_PLAN.md).
