# Openwater: Tides of Titans — playable slice

A standalone, real-time, playable draft of **Tides of Titans** that runs entirely in the browser.
It uses the locked design package in `design/` but shares **no code and no runtime** with the Rust
engine, server, bridge or `web/` client. The only file outside `design/playable/` it touches is
the shared `design/tokens.css` font-import wiring.

## Play it

```bash
cd design
python3 -m http.server 8123
# open http://127.0.0.1:8123/playable/
```

Phone portrait is the primary layout. Desktop gets a keyboard + mouse HUD; touch gets a floating
thumbstick and one contextual verb button. No build step, no dependencies, no network calls.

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
        │
   LocalAdapter (authoritative local simulation, pure rules, 20 Hz + 60 Hz fight replay)
        │
   js/engine/*   pure shared rules (FightSim, TitanFight, rules ports, HotspotPath, odds)
```

- `js/engine/` is deterministic, pure and browser-safe: `FightSim` is a bit-identical port of
  `web/sim.js` / `crates/common/src/sim.rs`; rules are ported from `crates/common/src/rules.rs`;
  hotspot geometry from `core.rs` + `archipelago.rs`.
- `js/sim/adapter.local.js` owns all game truth and exposes the command/event contract documented
  at the top of that file (`C_HELLO`, `C_MOVE`, `C_CAST`, `C_HOOK`, `C_FIGHT_END`, `C_TAG`,
  `C_TIDE_SIGN`, `C_TIDE_SETTLE`, … / `S_*` actor-only replies). It has no timers and no wall clock:
  time only moves through `advance(ms)`.
- The UI never imports `js/sim/*`; it only calls `GameClient` and reads `client.view`. The future
  engine adapter implements the same `send` / `subscribe` / `getView` interface over the WebSocket
  bridge, so the client-side prediction + replay contract is already exercised locally.
- Fights use the real engine seam: the client predicts at 60 Hz, records press toggles, and sends
  `C_FIGHT_END`; the adapter replays the same deterministic sim before `S_CAUGHT` / `S_TAG_READY`.
- Data comes from `data/*.json` (species, atolls, Titans, crates, feed, tunables), derived from
  `data/game_data.json`, `data/core.json`, `design/STORY_BIBLE.md`, `design/GAME_DESIGN.md` and the
  23 fish SVG modules copied from `web/fish/` into `art/fish/` (unchanged except a provenance header).

## Local-demo truth (deliberate, not hidden)

- One watch, in memory: refreshing starts a fresh watch with only the call sign, preferences and
  orientation bits kept in `localStorage` (`oott.v1.*`). No accounts, no saved cash/hold/chits.
- No network, no real multiplayer. The 1,000 Wardens are deterministic local bots for crowd feel and
  the Wake bonus; they never place Tidebook slips. The Tidebook pool glance therefore shows only
  slips signed in this watch (never fabricated bets).
- No reconnect simulation; S13 appears for **Leave watch**, with *Start a fresh watch* or *Keep this
  watch*. The reconnect flow belongs to the engine adapter.
- Sound is synthesised live with WebAudio and starts only after a gesture. Captions mirror cues;
  haptics use `navigator.vibrate` where available.
- No generated concept art; all visuals are procedural canvas/CSS/SVG in the Bureau of Titanology
  palette.

## Dev flags & debug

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
# Unit suite — 190 tests: engine ports, hotspot, fight parity, adapter contract, view,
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

Static checks: every tracked `.js`/`.mjs`/`.css`/`.html` file is ≤ 500 lines
(`bash scripts/check_file_limits.sh`); Fork CI runs this unit suite as the
`Design playable tests` job; no external URLs at runtime. Server wiring for
this slice is planned in [`../WIRING_PLAN.md`](../WIRING_PLAN.md).
