# Design Brief — Openwater: Tides of Titans

**Status:** first-draft brief, Dec 2026 (historical v0.1 design brief).

> The standalone playable build has since landed in
> [`playable/`](playable/README.md) (merged to `main` in Epic #205), with server
> wiring planned in [`WIRING_PLAN.md`](WIRING_PLAN.md). Values from the v0.1
> 9-reef draft are superseded by `playable/` where they differ.

## What we are designing

**Openwater: Tides of Titans** — a browser MMO fishing expedition on one shared
archipelago, with two headline game systems layered over the existing casting loop:

- **Titans** — every 60-second tide period, a colossal creature surfaces at the
  shared hotspot. Players sail there, hook it, fight it in phases, tag it, and
  stamp it into their Captain's Log.
- **Tidebook** — the same 60-second cycle powers a public almanac and prediction
  market: before each tide jump, players stake play-money on which atoll the tide
  will turn to next, then watch the result settle when the hotspot moves.

This is a design and experience project, not an implementation project. The draft
must be concrete enough for a build agent to implement without inventing product
decisions.

## Hard constraints (do not design against these)

1. **Engine stays untouched for v4.** No changes that slow, alter, or risk the
   core: exact 5 u/tick movement, 20 Hz tick, AOI 150/155, near 50 u, hotspot
   jump path, UDP core protocol, conformance rules, fair-play rules.
2. **Gameplay lives outside the engine.** All game rules, state, timers, wire
   protocol (extension opcodes), story, UI and UX are owned by a separate
   gameplay layer wired through a thin host seam. Design only assumes these
   host primitives: tick, hotspot (x, y, radius), player position/layer, count
   of players near a point, core USE balance, actor-only reliable frames,
   nearby-viewer frames, and the free existing flags bits.
3. **Bot-identical, action-reply extension traffic.** Bots never send extension
   messages. A human client requests state explicitly; every other frame is an
   answer or a sparse, human-triggered event. Shared world visuals derive from
   seed/tick/hotspot so they cost zero bytes.
4. **No accounts.** Sessions are in-memory; refresh loses profile. Design with
   short sessions and a strong first minute.
5. **Top-5 fun round context.** The game is hosted with ~1,000 background bots
   that move and `USE` but never cast, bet, chat, shop, or read extensions. The
   game must feel alive and fun for a human among bots, and with a handful of
   other humans.
6. **Deadline reality.** Design must be shippable in vertical slices: core
   cast → titan → Tidebook → collection → market. Prototype screens should make
   scope cuts obvious.

## Experience pillars

1. **The minute is the monster.** Every 60 s the world changes: a titan rises,
   forecast updates, Tidebook closes and settles. The tide dial is the heartbeat.
2. **One-button courage, two-thumb sailing.** Depth comes from timing, route,
   risk and collection — never from hard-to-reach inputs. Perfect on a phone,
   excellent with mouse and keyboard.
3. **A crowd you can read.** 1,000 other players should look like a living
   fleet, not noise. Status, trophy tier, activity and atoll identity show in
   the world at zero extra network cost.
4. **Everything is an almanac.** The interface feels like a field bureau's
   working desk: chart paper, stamps, brass, ledger entries, radio dispatches.
   Every action leaves a mark in the Logbook.
5. **Warm, wry, slightly strange.** Pulp maritime adventure, not grimdark and
   not childish. Cozy-danger; you tag titans, you do not slaughter them.

## Creative seed (develop, challenge and sharpen this)

- **World:** the Nine Reefs, an isolated chain of nine named atolls (existing
  names: Coral Keys, Pelican Shoal, Siren Atoll, Tidebreaker, Emerald Reef,
  Gale Harbor, Sunken Spire, Marlin Cay, Kraken Reach). A shoestring post-war
  outfit, the **Bureau of Titanology**, keeps nine tide stations and needs
  newly deputed **Tide Wardens**.
- **Why now:** the tide has started turning on a strict one-minute beat, and
  ancient titans surface exactly where the old charts cannot predict. The
  Bureau's answer is partly science, partly a betting pool (the Tidebook)
  started by lighthouse keepers.
- **Tone:** a 1950s field bureau meets a coastal radio almanac: stamped
  forms, dry humor, brass instruments, salt-weathered affection for the sea,
  one or two genuinely eerie mysteries left unanswered.
- **Player:** a Tide Warden with a launch, a rod, a camera-free logbook and a
  reputation to make before the season ends.
- **Currency & terms (working):** cash = `$` (familiar); Captain's Log =
  collection book; Tide Dial = 60-second clock; Tidebook = both the almanac
  and the prediction slip; Quartermaster's Table = market/shop.
- **All atoll and titan proper nouns need to feel like a real place** — not
  generic fantasy. Existing atoll names stay.

## Required deliverables for this first draft

| File | What it must answer |
|---|---|
| `design/BRIEF.md` | This brief (living document). |
| `design/STORY_BIBLE.md` | Premise, world, institutions, atoll gazetteer, titan lore, characters/voices, tone rules, sample copy, open mysteries, naming rules. |
| `design/GAME_DESIGN.md` | Systems, verbs, numbers, progression, economy, Titans, Tidebook, status/social design, session script, edge cases, content scope/cuts. |
| `design/UX_ARCHITECTURE.md` | Screen map, information architecture, shared components, state machine, navigation, desktop vs phone layouts, all main flows, every empty/error/edge state. |
| `design/UX_MOBILE.md` | Phone-first ergonomics: viewports, touch targets, gestures, thumb zones, safe areas, bottom sheets, responsive behavior, performance and accessibility budgets. |
| `design/DESIGN_SYSTEM.md` | Visual identity, tokens, type, color, iconography, motion, sound, component specs, copy tone; produced with Open Design system/craft references. |
| `design/prototype/index.html` (+ assets) | Clickable, self-contained design prototype of the desktop and phone experience: all key screens and flows, no network/engine. |
| `design/research/*` | Research notes with sources: competitive analysis, UX/mobile patterns, narrative references, Open Design selection, current-product audit. |
| `design/REVIEW.md` | Design critique, gap list, open questions and next steps. |

## Non-goals for this draft

- No engine seam implementation, no gameplay crate code, no server work.
- No art pipeline production files (concept mockups and procedural CSS/canvas
  visuals in the prototype are enough for now).
- No new languages, accounts, persistence, or economy systems beyond the brief.

## Primary review question

> Could a new player on a phone, dropped into a world with 1,000 mostly silent
> bots, understand the whole game in 20 seconds, feel something in the first
> minute, and still want the next tide an hour later?
