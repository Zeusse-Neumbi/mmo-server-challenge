# Openwater: Tides of Titans — Design Package

**Status:** the standalone implementation lives in [`playable/`](playable/README.md)
and is merged to `main` (Epic #205, merge `87036e0`; formerly the
`design/titans-tidebook` branch).

- **Canonical implemented game:** `playable/` — a standalone, zero-dependency,
  real-time browser game on the **16-site 4×4 “Sixteen Reefs”** Archipelago with
  a **4,096-ray** Tidebook scan, exact integer settlement, **1 / 2 / 3** Titan
  stamps (18 total), **$30/$40/$45/$50/$55/$100** base Titan bounties and
  self-hosted fonts (`design/playable/fonts/`). Its data files in
  `design/playable/data/` are the canonical gameplay data.
- **Server wiring:** the playable slice currently runs behind a local
  deterministic adapter (`LocalAdapter`). The plan to connect it to the Rust
  server and WebSocket bridge is [`WIRING_PLAN.md`](WIRING_PLAN.md).
- **Historical v0.1 material:** `prototype/`, `screenshots/` and the first-pass
  documents (`GAME_DESIGN.md`, `UX_ARCHITECTURE.md`, `UX_MOBILE.md`,
  `DESIGN_SYSTEM.md`, `STORY_BIBLE.md`, `COPY_DECK.md`, `REVIEW.md`,
  `ALIGNMENT_AUDIT.md`, `DECISIONS.md`, `BRIEF.md`) are the original 9-reef
  visual/UX draft. They remain useful for art direction, flows and copy voice,
  but their 9-atoll counts, 2,048-ray scan, 1/3/6 stamps and older bounties are
  **superseded by `playable/`**; see [`prototype/README.md`](prototype/README.md)
  for the canon delta list.

> **Playable slice:** [`playable/`](playable/README.md) runs a local deterministic
> simulation behind the `GameClient` ↔ `LocalAdapter` seam and shares no code or
> runtime with the Rust engine/server/bridge. Serve `design/` statically and open
> `/playable/` (see its README for controls, tests and dev flags).

---

## What we are making, in one screen

**Openwater: Tides of Titans** — a warm, wry 1956 field-bureau MMO on sixteen
shared atolls (the 4×4 “Sixteen Reefs”). Every **60 seconds** the tide turns: a
**Titan** surfaces at the shared **Wake** and the **Tidebook** — the Keepers'
Pool play-money almanac — settles its slips on where the tide would turn next.

- **Titans:** cast into the Wake, hook the Titan, hold through 2–3 readable
  fight phases, **tag** it (never kill), stamp it into the Captain's Log, and
  earn a Bureau bounty. Six named residents rotate on a fixed period cycle.
- **Tidebook:** 2–4 candidate atolls per tide, probability-first odds computed
  from reef geometry, one slip, a 20-chit allowance (play money, no cash value),
  closes at t = 50 s, settles at the Turn.
- **The rest:** cast → bite → hook → hold-to-reel → sell at the Quartermaster's
  Table → launches, Supply Crates and six gear skills → 23 sea-life entries.
- **Phone-first:** one-tap entry, floating left thumbstick, one contextual
  right-thumb verb, sheets/pages that never hide the tide clock, safe areas,
  48 px HUD targets (88 px primary), 60 fps budget with 1,000 bots.
- **Zero engine cost by design:** gameplay lives outside the engine; official
  bot runs add no extension bytes, no per-tick game calls and no hot-path work.

**Minute-one promise:** tap *Start your watch* → cast where you float → land
a first catch → the Turn bell rings and the radio calls a Titan at the Wake.
**First-session promise (inside ~3 minutes):** sail to the Wake, tag the Titan
and stamp it into the Captain's Log, sign a Tidebook slip **before the books
close at 0:50**, watch it settle at the Turn, then dock and sell at the
Quartermaster's Table.

---

## Read in this order

| Order | File | What it answers |
|---:|---|---|
| 0 | [`playable/README.md`](playable/README.md) | **Canonical implementation:** how to run/play the 16-site standalone browser game, controls, local-demo truth, test/E2E commands. Data: `playable/data/*.json`. |
| 0b | [`WIRING_PLAN.md`](WIRING_PLAN.md) | Proposed protocol/server/client plan for wiring the playable slice to the Rust server and `tide-bridge`. |
| 1 | [`STORY_BIBLE.md`](STORY_BIBLE.md) | The world, the Bell Under the Reefs, the original nine station dossiers, six Titan dossiers, voices, radio lines, tone, glossary and copy. (Playable adds seven stations in `data/atolls.json`.) |
| 2 | [`GAME_DESIGN.md`](GAME_DESIGN.md) | Original v0.1 rules/numbers (updated where marked to the playable canon: 16 sites, 4,096 rays, 1/2/3 stamps, updated bounties), period timeline (Hush/Turn), Titans, Tidebook, economy, progression, edge cases, scope and cuts. |
| 3 | [`UX_ARCHITECTURE.md`](UX_ARCHITECTURE.md) | S0–S15 screen map, navigation/overlay model, complete flows (F1–F11), state/edge matrices, phone/desktop ASCII wireframes (v0.1 draft; 16-site copy lives in `playable/`). |
| 4 | [`UX_MOBILE.md`](UX_MOBILE.md) | Phone/desktop ergonomics: controls, gestures, safe areas, layout geometry, performance budgets, accessibility gates, sound/haptic table, QA matrix. |
| 5 | [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md) | "Bureau of Titanology" visual language built from Open Design's `kami` + `emil-design-eng`: tokens, type, components, motion, sound, do/don't; font wiring notes updated for `playable/fonts/`. |
| 6 | [`COPY_DECK.md`](COPY_DECK.md) | Build-ready UI strings for every screen/state, aria labels, captions, error copy, QA checklist, open copy questions (v0.1 9-reef draft; playable runtime strings/data are canonical). |
| 7 | [`prototype/index.html`](prototype/index.html) + [README](prototype/README.md) | **Archived** clickable v0.1b visual prototype (9-reef canon): phone/desktop frames, S0–S15, Guided watch, URL params for any state. Captures: [`screenshots/`](screenshots/README.md) (archived). |
| 8 | [`REVIEW.md`](REVIEW.md) | Historical independent design critique and v0.1b prototype review. |
| 9 | [`ALIGNMENT_AUDIT.md`](ALIGNMENT_AUDIT.md) | Historical verification pass for the v0.1b prototype (0 blockers, 0 majors at that time). |
| — | [`DECISIONS.md`](DECISIONS.md) | Historical decision log with rationale (v0.1 draft). |
| — | [`BRIEF.md`](BRIEF.md) | Historical design brief, hard constraints, pillars, deliverable list. |

Supporting research is in [`research/`](research/):
`competitive-analysis.md` (18 challenge entries + differentiation),
`ux-mobile-patterns.md` (250+ rule/source notes), `narrative-references.md`
(world/lore seeds), `open-design-selection.md` (catalogue scoring + palette),
`current-product-audit.md` (the existing client's screen inventory + top 12
issues).

### Opening the playable slice (canonical)

```bash
cd design && python3 -m http.server 8123
# then open http://127.0.0.1:8123/playable/
# unit tests: node --test design/playable/tests/*.test.mjs
# E2E gate:   node design/playable/tests/e2e_playtest.mjs
```

### Opening the archived prototype (visual reference only)

```bash
cd design && python3 -m http.server 8123
# then open http://127.0.0.1:8123/prototype/index.html
```

Normal mode shows the presentation shell. For a clean screen/state capture:
`prototype/index.html?view=phone&screen=S10&state=placed&bare=1`
(`view=phone|desktop`, `screen=S0..S15`, `state=` as listed in
[`prototype/README.md`](prototype/README.md)). Curated screenshots and their
exact URLs are indexed in [`screenshots/README.md`](screenshots/README.md).
The prototype is historical and does not represent the current 16-reef playable
gameplay/data.

Open Design binding: `.open-design.json` at the repo root of this worktree
(`kami` design system + `emil-design-eng` skill, mode `prototype`).

---

## What changed from the current Openwater client (why this is better)

The audit found the current game is a pleasant sandbox with no minute, no
voice and a broken phone layout. This draft fixes those directly:

| Current problem | Draft answer |
|---|---|
| No tide clock, forecast or moment; hotspot announced only after it moves | Fixed **Tide Dial** top-centre at 1 Hz, phase-aware copy, **Titan Tide** three-ahead forecast, turn/Hush cues derived client-side from tick |
| Silent, flat 60 s cycle | **Titan + Tidebook both resolve at the Turn**: a fight tag and a slip settlement on the same beat |
| Zoo of terms (Big Frenzy, Reef Market, town, Fishdex, cooler, loot boxes, crab trap) | One canon: Tide Dial, Wake, Hush, Captain's Log, Quartermaster's Table, launches, Supply Crates, Dredge, chits |
| Desktop overload; phone clips panels, hides chat/chart, has no trap/anchor controls | Full-bleed canvas + fixed HUD; phone gets thumbstick, 88 px contextual verb, full-height pages/bottom sheets, mini-chart chip, radio page; desktop gets a closed-by-default 420 px paper rail |
| Modal per fish with 600 ms lockout | Common catches = non-blocking **Catch Ribbon**; Catch Card only for new/personal-best/trophy/record/legendary, 150 ms guard |
| Shop dead most of the session; away buttons fail with toasts | Quartermaster **browse anywhere, transact docked**; one-tap Dock; disabled reasons inline |
| No onboarding, no sound/haptics, no name persistence | One-tap join, auto call sign "Warden 27" (optional edit), 6-step action-based orientation ladder, sound/haptic/caption settings persisted locally |
| No identity or story | **Bureau of Titanology, 1956, the Sixteen Reefs, the Bell Under the Reefs**; sixteen station dossiers, named Titans, radio dispatcher voice, optional mysteries that never gate play |
| Gambling-adjacent risk | Tidebook uses **chits** (play money, no cash value, 20 starting, courtesy chit when balance is below one chit, 95% return, no purchase/cash-out); plain probability-first rules; calm losses |

The full competitive read (Subota 27k, AGI 23k, Hell Casino 22k, Snow Man's
Land 22k, DOORBUSTER 20k vs Openwater 19k) and why a 60-second coupled
Titan + prediction market is an unclaimed lane is in
[`research/competitive-analysis.md`](research/competitive-analysis.md).

---

## Core decisions (full log in [`DECISIONS.md`](DECISIONS.md))

- **D2 Core myth:** *The Bell Under the Reefs* — a drowned bell tolls once
  every sixty seconds; where its note breaks the surface is the Wake; titans
  rise to see who called. The Bureau officially denies the Bell; nothing
  mechanical depends on believing it.
- **D3 Titans:** The Commodore, Old Perigee, The Comma, The Harbourmaster, The
  Lampwick, The Ledger (6-period cycle; 2 phases, The Ledger 3). Tag, log,
  release; no health bars, no killing, no combat gore.
- **D4 Tidebook:** separate **chits** ledger; fixed geometry odds (4,096-ray
  deterministic scan, 95% return, exact integer cents/tenths); one slip; closes
  at t = 50 s; crowd pool is a social glance only (no liquidity dependency, no
  fake bot bets).
- **D5 Entry:** one tap, no name wall, no tutorial deck; orientation appears
  only at the moment of the relevant verb and never blocks input.
- **D6 Visual system:** Open Design bound `kami` + `emil-design-eng` →
  "Bureau of Titanology": warm paper almanac by day, warm ink-black instrument
  panel by dusk; Fraunces / Public Sans / IBM Plex Mono; no glass, neon,
  gradients, purple, emoji or pill-soup.
- **D12 Engine safety:** every Titan/Tidebook visual is client-derived from
  tick/hotspot/action replies; no per-viewer extension fan-out, no per-tick
  scans, no join snapshot unless the client explicitly asks for it.

---

## What is deliberately not here

- **Server-side wiring:** the canonical playable slice runs locally behind
  `LocalAdapter`; the Rust server / WebSocket-bridge wiring is planned in
  [`WIRING_PLAN.md`](WIRING_PLAN.md). No server, protocol or submission code
  lives in `design/` beyond the standalone browser slice.
- Generated concept art (the image service was unavailable during the v0.1
  draft); visuals are delivered as procedural HTML/CSS/canvas and SVG in the
  playable slice and archived prototype.
- Permanent accounts, saved progress, trading, PvP, parties or extra economies.
  Sessions are in-memory by challenge rule; the design turns that into a feature
  of the fiction (a "watch").

---

## Decisions locked in this draft (override any freely)

The independent review found six blocker-level contradictions in the first
pass. A reconciliation pass locked them across all docs and the prototype; the
current draft uses these calls. They are still cheap to change before build.

1. **Title:** `Openwater: Tides of Titans` (title) / `TIDES OF TITANS`
   wordmark with `OPENWATER PRESENTS` brand line.
2. **S1 promise:** *"One shared sea. A Titan every 60 seconds. Cast, tag it,
   call the next tide."* (names the three verbs and the clock).
3. **First-session, not first-minute promise:** minute one = Start → cast →
   first catch → Turn bell and Wake/Titan call. First session (≤3 min) = tag →
   stamp → Tidebook slip signed before 0:50 → settles at Turn → dock/sell.
   Onboarding adapts to live tide phase; no slip can be signed in the Hush.
4. **Edge copy is warm but plain:** S0 "No answer from Station One." /
   "Check your connection and try again." / `Try again`; S13 "This watch has
   ended." / "Sessions live in memory, so this watch cannot be rejoined." /
   `Start a fresh watch`; S8 empty "Your hold is empty. The Quartermaster is
   not offended."
5. **Canon in player copy:** the Wake (not "hotspot"), "fishable/clear water"
   (not "open water", which is a phase), metres `m`, tide `Tide 4,104`,
   phase pills Surfacing → Open water → Last call → The Hush.
6. **Primary action:** in station range primary = `Dock & sell` (hold
   non-empty) or `Dock`; tap-water still casts. `Set course` is the only travel
   verb (auto-sail at fixed core speed, cancels on input/new pin/arrival/sheet).
   Waiting line primary = `Reel in`.
7. **Tidebook ledger (playable canon):** start 20 chits; balances/returns held
   in tenths (display ≤1 decimal); whole-chit stakes 1–min(25, floor(balance));
   signing debits/escrows stake; exact integer
   `multiplierCents = max(101, floor((95 * total) / hits))` and
   `returnsTenths = floor(stake * multiplierCents / 10)`; cancel refunds;
   courtesy +1.0 chit credited at settlement whenever balance is below one chit
   (`balance_tenths < 10`); 50 s lock; 95% returned; calm neutral loss; no cash
   rails, no fake bot liquidity.
8. **S1/S12 scope:** S1 compact toggles Sound, Captions, Haptics (omit if
   unsupported); S12 is one scrollable sheet: Sound & feel; Controls &
   reading (Left-handed, Reel Hold/Toggle, Stick Floating/Fixed, Text S/M/L,
   High contrast, Quality, Reduced visuals); Help; About.
9. **Tunables kept deliberately (playable canon):** Offshore Cruiser **$750**
   (was $1,250); Bay Survey Launch $100; Supply Crates stay on day one (Tackle
   Tin ← Station Skiff, Surveyor's Crate ← Bay Survey Launch, Deep-Sea Case ←
   Offshore Cruiser); Titan base bounties **$30/$40/$45/$50/$55/$100**
   (whole-dollar tagged payouts); stamp thresholds **1 / 2 / 3** paying
   $25/$50/$100; rank 7 requires Full Almanac.
10. **Crowd identity in V1:** zero-wire client-derived station pennants,
    launch/cosmetic variety and rank chevrons ship in V1; Station-of-the-Tide
    board and File-dispatch export are V1.1.

**Implementation status:** the standalone playable slice landed in `playable/`
and merged to `main` (Epic #205). Server wiring is the next phase
([`WIRING_PLAN.md`](WIRING_PLAN.md)). The Offshore Cruiser price stays tunable
at $750; Supply Crates, the S1 toggles and the S12 set are implemented in
`playable/` (items 8–10 above). Historical review items remain recorded in
[`REVIEW.md`](REVIEW.md), [`ALIGNMENT_AUDIT.md`](ALIGNMENT_AUDIT.md) and
[`DECISIONS.md`](DECISIONS.md) under "Post-review locks".

---

## Scope and cuts (from `GAME_DESIGN.md §10`)

**V1:** full cast/fight/catch/hold/sell/launch/crate/gear loop; 6 Titans;
Tidebook open→sign→lock→settle with chits; Captain's Log four tabs; Radio/chat;
onboarding ladder; settings; phone/desktop surfaces.

**Cut order if implementation bites:** Stations dossiers → Titan roster 6→3
(Commodore, Old Perigee, The Ledger) → Supply Crates 3→1 → Launches 3→2 →
forecast extras → Sea Life stats.

**Non-goals:** accounts, saved progress, trading, PvP, parties, new maps,
terrain or movement changes, real-money anything.

---

*Draft generated Dec 22, 2026; playable slice implemented Dec 27, 2026 and
merged to `main` at `87036e0`. Next: [`WIRING_PLAN.md`](WIRING_PLAN.md) — wire
the playable game to the Rust server.*
