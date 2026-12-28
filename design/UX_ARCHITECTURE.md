# Openwater: Tides of Titans — UX Architecture

**Status:** v0.1 draft (historical 9-reef canon; canonical implemented UX is in
[`playable/`](playable/README.md), with 16 stations and the deltas listed in
[`prototype/README.md`](prototype/README.md)). Interaction, navigation, screen
and state specification; visual tokens live in `DESIGN_SYSTEM.md`, touch
ergonomics budgets in `UX_MOBILE.md`, rules and numbers in `GAME_DESIGN.md`.
**Canonical nouns:** Tide Dial, The Hush, Wake, Captain's Log, Tidebook, chits, Dredge, Tide Marks, Quartermaster's Table, launches, Supply Crates, hold. **Canonical screen IDs:** S0–S15 as listed in §3.

---

## 1. Experience principles and UI laws

| # | Principle | UI laws / heuristics applied | What it means in the interface |
|---|---|---|---|
| P1 | **The tide is the frame.** | Visibility of system status; aesthetic and minimalist design; consistency. | Tide Dial fixed top-centre, 1 Hz, tabular numerals, no layout shift; the same phase vocabulary everywhere; time repeated in every sheet. |
| P2 | **One next verb, always reachable.** | Fitts's law; Hick's law; recognition over recall; user control. | One contextual primary action (Cast → Hook → Reel (hold) → Tag / Dock etc.), ≥ 64–76 px, lower-right; floating left stick never moves; secondary controls ≥ 48 px; keyboard mirrors every verb. |
| P3 | **The playfield is the interface; the HUD is a margin.** | Aesthetic-minimalist design; proximity; chunking. | Persistent HUD ≤ 20% of a 390×844 viewport at fixed homes with a clear centre ≥ 56vw × 30svh; depth lives in chart, sheets and Log; radio strip is 1–2 lines; no always-open side panel. |
| P4 | **A bureau ledger, not a casino floor.** | Error prevention; match with the real world; user control and freedom. | Chits always labelled play money; probability first; 0-default stepper; review → stamped receipt → lock → calm result; no auto-stake, re-stake, cash-out or loss shaming. |
| P5 | **Receipts, not interruptions.** | Feedback; error recovery; consistency and standards. | Common catches use a non-blocking Catch Ribbon; dialogs only for decisions that must be resolved now; no 600 ms lockouts; 150 ms guard only on special Catch Card; focus and return handled. |
| P6 | **The book looks good half-empty.** | Recognition over recall; progressive disclosure; flexibility and efficiency. | Undiscovered entries stay visible as silhouettes + hints; counts, sort/filter and three-part empty states (status, why/how, action); help lives in context and behind `?`. |
| P7 | **Tell the truth about a fragile watch.** | Help users recognize, diagnose and recover from errors; error prevention. | Honest in-memory copy at join and session end; 3 s reconnect before reset; never imply saved progress; only call sign, settings and tips persist locally. |

---

## 2. Information architecture and navigation model

```text
BOOT / RE-ENTRY
  S0 Loading ──ready──▶ S1 Join (one tap, auto call-sign) ──Start your watch──▶ S2
  S0 error/offline ──Try again──▶ S0
  S13 Session lost ──Start a fresh watch──▶ S0 ──▶ S2  (call sign + preferences kept; progress reset)

S2 WORLD / HUD  [persistent: Tide Dial · cash/rank/hold · ticket chip · mini-chart chip · primary verb · Dredge · nav]
 ├─ dial tap ─────────────▶ S5 Tide Forecast (dial expanded)
 ├─ mini-chart chip ──────▶ S4 Chart (full overlay)
 ├─ nav Log ──────────────▶ S9 Captain's Log  [Titans | Sea Life | Tidebook | Stations]
 ├─ nav Tidebook / chip ──▶ S10 Tidebook slip sheet
 ├─ nav Table / Dock ─────▶ S8 Quartermaster's Table  [Sell | Launches | Crates | Gear]
 │                              └─ committed crate purchase ─▶ S15 Supply Crate (choose one to keep) ─Keep─▶ S8/Crates
 ├─ nav Radio / strip ────▶ S11 Radio & chat page
 ├─ Help / gear ──────────▶ S12 Settings & Help ──Replay tips──▶ S3 (closes S12)
 ├─ contextual tips ──────▶ S3 Orientation & hints (non-modal)
 ├─ valid Titan cast/hook ▶ S6 Titan Encounter overlay (non-modal; fight suppresses nav)
 │                              └─ Tag completed ─▶ S14 Tag celebration ──Open Log──▶ S9
 ├─ fish landed ──────────▶ S7 Catch Result (common = Ribbon inline; special = Catch Card dialog)
 └─ socket drop / ended ──▶ S13 Session/connection states (preempts; recovery restores prior layer)

Rule: an open L3 surface is replaced — never covered — by another L3 surface. No sheet stacks on a sheet.
```

### Navigation & overlay model

- **L1 persistent HUD (S2):** world canvas plus fixed chrome. Tide Dial top-centre; call sign/rank/cash/hold top-left; Help + Settings top-right; ticket chip directly under the dial; 56 px mini-chart chip below the left cluster on phone (196×224 minimap card bottom-left on desktop); low-left radio strip (1–2 lines); phone bottom bar has four destinations (`Log`, `Tidebook`, `Table`, `Radio`); desktop top-right adds `Chart`, `Log`, `Table`, `Radio`, `?`, gear. Desktop right rail starts closed; the world is never permanently squeezed.
- **L2 contextual, non-modal:** S3 hints, S6 encounter, S7 Catch Ribbon, S14 tag flourish, turn-result ribbon, Dredge cooldown. No scrim, no focus trap; pointer events pass through except on their own buttons. Hints queue one at a time. S6 temporarily replaces the action cluster and suppresses bottom nav/Dredge during a live fight.
- **L3 context surfaces, exclusive, user-invoked:** S4 Chart, S5 Forecast, S8 Quartermaster, S9 Captain's Log, S10 Tidebook, S11 Radio, S12 Settings & Help. Phone: S4 full-screen; S8/S9/S11/S12 full-height sheets/pages; S10 medium-to-expanded bottom sheet; S5 top popover. Desktop: S4 centred ~960×720 overlay; S5 340 px popover under the dial; S8/S9/S10/S11/S12 420 px right rail. Opening one closes/replaces any current one; world input is suppressed and the playfield dims slightly.
- **L4 blocking dialogs:** S7 special Catch Card, S15 Supply Crate pick, S13 session/connection, S0 load error. Focus trapped and background inert. S7 appears only over S2. S15 replaces S8 and returns to S8 → Crates. S13 masks any layer and restores it on recovery. S15 is shown only after a committed crate purchase or a pending pick restored with a live session.
- **Modal policy:** blocking is reserved for decisions that must be resolved now: inspect a special catch, keep one field upgrade, recover/end a session, retry a failed load. Everything else is ribbon, inline, sheet or toast. Sheets never auto-open on a timer or phase change.
- **Overlay stack rules:** maximum one L3 or L4 visible. Cross-navigation replaces: S14 `Open Captain's Log` closes S14 then opens S9; S9 cross-link to a tide slip closes S9 then opens S10; S8 `Set course` closes S8 and auto-sails to the pinned station. No nested confirmations or pickers. S13 is the only layer permitted to mask another; it restores the prior layer on reconnect.
- **Focus and return:** opening an L3/L4 moves focus to its heading (`tabindex=-1`) or first decision, traps Tab, closes on Esc/Close, then returns focus to the invoking control; if that control no longer exists (e.g., HUD primary changed), focus falls back to the primary action, then the HUD landmark. Live updates never steal focus or re-render focused inputs. Text inputs never autofocus on open.
- **URL, Back and browser history:** not used. One in-memory watch, no routes, deep links or history entries. Visible Close/Back controls are the only in-product back affordance. Browser Back/refresh leaves the page and starts a fresh watch at S0; S1 and S13 say so. Hardware/browser Back may close the topmost L3 surface only as a progressive enhancement; nothing depends on it.

---

## 3. Screen inventory

| ID | Name | Surface (phone / desktop) | Entry points | Exit routes | Primary content | Key states |
|---|---|---|---|---|---|---|
| S0 | Loading | Full viewport / same | Boot, S13 fresh watch, reload | Ready → S1 (fresh join) or S2; Try again | Wordmark, progress line, error card | Loading, slow load, offline/error |
| S1 | Join (one-tap) | Centred card / left card over ocean | S0 ready | Start your watch → S2; Help → S12 | Promise, inline call-sign, compact Sound/Captions/Haptics toggles, memory note | Default, editing, invalid/empty, joining, error |
| S2 | World/HUD | Full-bleed + overlay HUD / same with top nav | S1 join, surface close, S13 recovery | Any S3–S15 entry | Ocean, fleet, Tide Dial, ticket chip, mini-chart chip, primary verb, Dredge, nav, radio strip | Line states, dock range, hold full, Hush, tagged |
| S3 | Orientation & hints | Anchored non-modal hint / same | Automatic per F1, S12 replay | Completes on event, Skip tips | One-line hint + arrow/gesture glyph | Steps 1–6, queued, Hush/mid-tide/already-tagged, done |
| S4 | Chart | Full-screen overlay / ~960×720 centred dialog | Mini-chart chip/card | Close, Esc, backdrop, Set course | North-up Nine Reefs chart, Wake pin, player, atolls, legend, course | Open, Hush dim, turn jump, load error |
| S5 | Tide Forecast (dial expanded) | Top popover / 340 px popover under dial | Tide Dial tap/click/Enter | Dial, outside, Esc, Close | Phase/countdown, next 3 titans, Wake atoll, crowd bonus | All phases, tagged, Hush, turn |
| S6 | Titan Encounter overlay | Non-modal contextual overlay / same | Valid Wake cast (S2) | Tag → S14; Reel in/escape → S2; fight crosses Turn | Crowd badge, phase ribbon, tension dial, progress, primary hold | Cast, waiting/Reel in, bite, hook, fight, phases, pause, lockout, escape |
| S7 | Catch Result (ribbon / special card) | Ribbon or centred card / same | Fish landed, ribbon tap/click | Ribbon 2.2 s; button, Esc/Space (150 ms), backdrop | Species, weight, value, hold count, special badges, facts | Common ribbon, special card, deferred closing, release-only |
| S8 | Quartermaster | Full-height bottom sheet / 420 px right rail | Table nav, `Dock & sell` / `Dock` | Close, Esc, backdrop, Set course → S2, Open crate → S15 | Location chip, Sell/Launches/Crates/Gear, pinned action | Away, docked, empty, pending, locked, cap, error |
| S9 | Captain's Log | Full-height page sheet / 420 px right rail | Log nav, S14 `Open Captain's Log` | Close, Esc, replace route | Rank/stamps/Tide Marks/clock header; four tabs; sort/filter; entries | Undiscovered, New, filter-empty, zone complete, Full Almanac |
| S10 | Tidebook slip sheet | Bottom sheet (medium→expanded) / 420 px rail | Tidebook tab, ticket chip, S9 link | Close, Esc, backdrop; replace to S9 | Countdown, balance, candidate cards, pool glance, stepper, review/receipt, footer | Idle, zero chits, draft/review, receipt, locked, settle |
| S11 | Radio & chat page | Full-height page sheet / 420 px rail | Radio strip, Radio nav | Close, Esc, backdrop | Feed history/filters, nearby count, chat composer | Bureau/Wardens, empty, sending, cooldown, rejected |
| S12 | Settings & Help | Full-height page sheet / 420 px rail | Help `?`, gear, S1 `How to play` | Close, Esc, Replay tips → S3 | One scrollable sheet: Sound & feel · Controls & reading · Help · About | Defaults, changed, unsupported haptics, OS motion, touch-not-detected |
| S13 | Session/connection states | Forced modal overlay / same | Socket drop, session end, failed resume | Auto-recover → prior layer; fresh watch → S0 | Reconnecting countdown, honest session-end card | Reconnecting, recovered, lost, offline |
| S14 | Tag celebration | Non-modal overlay / same | Tag completes, stamp awarded, Full Almanac | Auto-collapse, Keep fishing, Open Log → S9 | Tagged stamp, bounty, stamp bonus, rank progress | Normal, stamp upgrade, Full Almanac, reduced motion |
| S15 | Supply Crate pick overlay | Full-screen modal card stack / 720 px modal | Committed crate purchase, pending pick on reconnect | Must `Keep` one → S8/Crates | Crate name, paid line, three upgrade cards, Keep CTA | Loading, reveal, selected, submitting, error, reduced motion |

---

## 4. Screen-by-screen specification

### S0 · Loading
- **Purpose & layout —** Boot shell while terrain, core, gameplay data and preferences load. Centred 360 px column over a quiet chart-paper/ocean backdrop: wordmark `Openwater presents / Tides of Titans`, one progress line, one thin progress bar. No menu, lore crawl or spinner-only void.
- **Content & actions —** Rotating factual stage lines ("Charting the Nine Reefs…", "Tuning the tide desk…") appear by 300 ms. No input during loading. Success auto-enters S1 on a first visit, or S2 with a fresh watch when reached from S13 "Start a fresh watch". Loading timeline: stage text by 300 ms; slow line at 4 s; error card + `Try again` at 8 s.
- **States & edge cases —** Loading; slow (4 s adds "Still charting — the tide desk is slow today."); offline/data error at 8 s ("No answer from Station One." / "Check your connection and try again." / `Try again`). `Try again` returns to loading. Never lets S1 appear before data is ready. Pauses work while the tab is hidden.
- **Accessibility, adaptation & copy —** Real text progress (`role="progressbar"` with value text, polite announcement only on stage change, not per frame); error focuses `Try again`; 4.5:1 contrast; reduced motion = static bar. Same centred column on phone and desktop. No promise of saved progress.

### S1 · Join (one-tap)
- **Purpose & layout —** One-tap entry, no name wall and no tutorial deck. Phone: card anchored in the lower-middle third over the live ocean; desktop: 380 px card on the left third over the dimmed ocean. Title, promise "One shared sea. A Titan every 60 seconds. Cast, tag it, call the next tide." (headline + subline may split the two sentences), inline call-sign row, single primary `Start your watch`, compact toggles for **Sound, Captions, Haptics** (Haptics omitted when unsupported; all default On), `How to play` link, and the memory note.
- **Content & actions —** Call-sign is pre-assigned and shown as editable text, e.g. `Warden 27` (server-suggested; saved preference pre-fills on a later visit). Allowed set ASCII `[A-Za-z0-9 _.-]`, 1–16 characters; helper "Letters, numbers, spaces, `_ - .` · 16 characters". Pencil/`Edit` makes it an inline field; an empty submit shows "Call sign can't be empty. Use Warden 27 or type one." and keeps the field open; invalid shows inline error and keeps the suggestion. `Start your watch` joins with the shown call-sign immediately; pending label `Starting watch…`. `How to play` opens S12 at the Help section. No name field is required, focused or popped up on load.
- **States & edge cases —** Default, editing, invalid/over-16-characters, empty error, joining/pending, join error (inline `role="alert"` "Couldn't start your watch. Try again in a moment." + button re-enabled), offline. Inline edit is optional and never blocks the primary. The three compact toggles are preferences only; audio unlocks on the join tap.
- **Accessibility, adaptation & copy —** Button ≥ 64 px high; inputs ≥ 16 px; no autofocus; helper and error wired with `aria-describedby`/`role="alert"`; pencil control ≥ 48 px with accessible name; compact toggles are ≥ 48 px hit toggles with `aria-pressed`. Phone keyboard must not cover the CTA (scroll card above visual viewport). Copy: "Sessions live in memory — refreshing starts a fresh watch."; promise: "One shared sea. A Titan every 60 seconds. Cast, tag it, call the next tide."; button exactly "Start your watch".

### S2 · World/HUD
- **Purpose & layout —** Full-bleed world plus a thin, fixed HUD. **Phone 390×844:** top safe area; top row (68 px) = call sign/rank/cash + hold pill left, Tide Dial centre, Help + Settings buttons right; ticket chip (28 px) directly under dial; 56 px mini-chart chip under the left cluster; low-left radio strip; floating left thumbstick (appears where thumb lands, 112 px base, knob tracks); 76 px primary action lower-right with 48 px Dredge chip beside it; bottom bar (56 px + safe area) with `Log · Tidebook · Table · Radio`. **Desktop 1440×900:** 64 px top bar with left status cluster, centred dial + ticket chip, right `Chart · Log · Table · Radio · ? · gear`; 196×224 minimap card bottom-left; radio strip bottom-left above it; 72 px primary + Dredge bottom-right with key hints; right rail closed.
- **Content & actions —** Tide Dial ring + `0:42` + phase label, 1 Hz, fixed-width numerals, no layout shift; tap/click opens S5. Phase pills: `Surfacing` → `Open water` → `Last call` → `The Hush`; at the Turn the new `Surfacing` pill shows with the headline "The tide turns". Ticket chip priority: open window, signed → "Siren Atoll · 10 chits · 0:18"; else balance below 1 chit → "1 courtesy chit at turn"; else t < 50 → "Tidebook · closes 0:32"; else signed at close → "Slip locked · 0:07", unsigned → "Books closed · 0:07". Opens S10. Mini-chart chip opens S4. Primary verb by state: `Cast`, `Reel in` (waiting for a bite), `Hook!`, `Reel (hold)`, `Tag`, `Dock & sell`, `Dock`, `Set course`. In station range the primary is `Dock & sell` (hold non-empty) or `Dock` (empty), opening S8 docked; direct tap-water still casts when idle. `Set course` is the one travel verb for water and station pins: it auto-sails at fixed core speed and cancels on stick input, a new pin, arrival or sheet open (never changes speed). Cast uses the previewed point (desktop hover reticle / touch short preview ring, 80 m range); tapping/clicking water is a shortcut to the same cast. `Dredge` shows the core USE cooldown and yields a Dredge find + Tide Mark (the core USE award); `T` mirrors it. Dredge/hold/casting rules: moving cancels a cast ("Stop to cast") and cancels a waiting line; while the line waits for a bite the primary is `Reel in`; invalid aim clamps to the 80 m ring with reason chip; hold-full blocks ordinary Cast and replaces the primary with `Set course` (or `Dock & sell` in range) and chip "Hold full — dock at [Station] to sell", but a valid Wake cast is still allowed. Radio strip opens S11.
- **States & edge cases —** Idle/sailing, stopped and cast-ready, line waiting (primary `Reel in`), bite, fighting, dockable (≤ 140 m), hold full, in Wake, tagged this tide ("It already wears your tag" marker above own launch), Hush, Turn, locked zone ("Needs Bay Survey Launch" + link that closes world → opens S8/Launches after purchase route), disconnected. Sheets close back to S2 with focus restored. No anchor state; leaving a station is simply sailing.
- **Accessibility, adaptation & copy —** All values are DOM text with tabular numerals; canvas has an accessible name and a visually hidden situation summary (zone, bearing/distance to Wake/station, line state). ≥ 48 px targets, ≥ 12 px gaps, safe-area insets, 16 px+ labels on request; HUD text on ≥ 85% opaque panels; colour + icon/shape + text. Reduced motion stops pulsing; dial still updates numerically. Copy uses hold, Wake, launches, Supply Crate, Dredge, Quartermaster's Table; never "anchor", "cooler", "Big Frenzy", "loot box" or "shop".

### S3 · Orientation & hints
- **Purpose & layout —** Non-modal coach layer, one hint at a time, anchored near the control it describes (primary button, dial, ticket chip, Dock/Table). One short sentence + one arrow/gesture glyph; small `Skip tips` link; never a scrim, modal, timer or deck. Hidden while an L3 surface or S6 fight overlay is active (fight tips live inside S6).
- **Content & actions —** Ladder: (1) "Tap the water to cast." / desktop "Click the water or press Space to cast." → completes on cast. (2) On bite: "Bite! Tap now."; in fight: "Hold to keep the fish in your bar." → completes on first landed fish. (3) Dial highlight + "The tide turns in 0:37. A Titan is up at [Atoll] — follow the gold wake." → completes on entering Wake or first Turn (then re-points to the new Wake). (4) In Wake: "Cast in the Wake!", then one line per bite/hook/fight stage → completes on first tag. (5) Ticket chip pulses in the first open window before 0:50 after a tag or first Turn (never during the Hush; a player who joined in Last call/Hush gets it in the next open window): "The Pool gives every Warden 20 chits. Pick where the tide turns next." → completes on signing or closing S10. (6) Hold non-empty or in station range: "Dock to sell your hold and refit." → completes on opening S8 and selling. Steps done early auto-complete prerequisites; after step 6 or `Skip tips`, the ladder ends and lives behind `?`.
- **States & edge cases —** Join in Hush: dial-highlight card "The Hush — the tide turns in 0:07. Watch the dial."; cast hint resumes after the Turn (regular fishing still works); step 5 waits for the next open window before 0:50. Join in Last call: normal cast hint, no Tidebook prompt this turn. Already tagged before step 4: step 4 is skipped/completed, no "Cast in the Wake!" prompt, ordinary casts there; Log badge announces the tag. Hold-full adds the Dock prompt early. Hints queue; a newer event waits; nothing repeats after the local orientation bit is set.
- **Accessibility, adaptation & copy —** Hint text is announced once via the polite live region when it changes, never steals focus, never blocks pointer/keyboard; `Skip tips` is a real ≥ 48 px button. Phone copy uses Tap, desktop uses click/Space. `prefers-reduced-motion` and Reduce motion remove bounce/pulse. Copy uses live values for `[Atoll]` and seconds; tighten to one sentence; no lore lectures.

### S4 · Chart
- **Purpose & layout —** Full-overlay north-up chart of the Nine Reefs. Phone: full-screen overlay, header with `Close` and in-header tide chip, map fills body, legend/atoll list in a collapsible bottom tray. Desktop: centred ~960×720 dialog with dim backdrop and map + right legend column. Never available as a tiny hidden map — the persistent S2 chip remains the always-there glance.
- **Content & actions —** Nine atolls labelled, three zone bands, player arrow, Wake/Titan pin with glyph and label, nearest station, compass ring, scale, legend. Pinch/wheel zoom plus `−`/`+` buttons; keyboard pan/zoom and Tab through atoll markers. Tap an atoll or marker → inline chip (name, distance/bearing, station status, "Set course"). `Set course` closes S4, pins that waypoint and auto-sails at fixed core speed (cancels on stick input, new pin, arrival or sheet open); `Close`/Esc/backdrop returns to the chip. Wake pin is distinct in colour + shape + label.
- **States & edge cases —** Normal; Hush (Wake pin and label dim to "Titan diving — tide turns in 0:07"); Turn (pin jumps to new hotspot, no animation required); tagged state does not remove the Wake; chart-data error inside overlay ("Chart didn't load." + `Retry`) while the rest of the game continues; offline handled by S13; landscape reflow keeps Close and zoom reachable.
- **Accessibility, adaptation & copy —** DOM summary list and hidden description: "You are at [zone]; Wake at [Atoll], [distance] [bearing]; nearest station [Station] [distance]." Markers use unique glyph + colour + text; controls ≥ 48 px; text ≥ 12 px (map labels can scale with text-size setting via DOM labels). Reduced motion removes pulsing rings. Copy: "Archipelago Chart", "Wake", "Set course" (auto-sails at fixed core speed; cancels on stick input, new pin, arrival or sheet open).

### S5 · Tide Forecast (dial expanded)
- **Purpose & layout —** Expanded dial popover. Phone: full-width popover just below the fixed dial, up to ~55% height, scroll if text size is large; desktop: 340 px card under the dial. Dial stays visible above it; Close button and outside tap/Esc dismiss.
- **Content & actions —** Phase name + live countdown; rule line "Titan hooks close at 0:50; The Hush begins."; current Wake atoll; next three titans with cycle glyph, name and turn-in countdown (e.g., "Next: Old Perigee in 0:42", then The Comma, The Harbourmaster); crowd badge when in range ("34 Wardens at the Wake · Wake bonus +15%", or "Stampede +30%" for 50+); tag state ("Tagged this tide — ordinary fishing at the Wake") when relevant. Read-only; no actions besides closing. The three-titan forecast teaches the cycle order.
- **States & edge cases —** Updates 1 Hz across Surfacing/Open water/Last call/Hush/Turn; at Hush calls out "The Hush — tide turns in 0:0N", next titan highlighted; Turn swaps to new current titan and forecast without closing. No server call needed for the forecast; if sync is stale, mirror S2 until the next `C_SYNC`/`C_RESUME` reply.
- **Accessibility, adaptation & copy —** Focus moves to heading/Close on open and returns to the dial on close; arrow/Enter/Space opens; list is real text, not an image; countdown changes are not live-announced each second. Reduced motion removes ring pulses. Copy: `Next: [Titan] in 0:42`; `Wake bonus +15%`; `Books close in 5`; "The Hush".

### S6 · Titan Encounter overlay
- **Purpose & layout —** Non-modal contextual layer over S2 from a valid Titan cast through Tag or escape. Under the fixed dial: a reserved crowd badge slot + phase ribbon (Titan name, numbered pips + distinct shapes, phase style, 2 phases; The Ledger has 3). Around the lower-right primary/player: line-tension dial (safe-band ring + text `Slack` / `Taut` / `Snapping!`), progress bar with fish icon, and hold target. Bottom nav, mini-chart chip and Dredge are hidden/`inert` for the live fight; dial, ticket chip, wallet and hold stay visible but inert (no sheets can open); the primary grows to 84 px. Desktop puts the same gauge beside the primary with `Space` / click-hold hints; a compact readout sits right-centre, keeping the playfield centre clear.
- **Content & actions —** Valid Wake cast: stationary, target within 200 m of the Wake, `t < 50`, not yet tagged this tide, valid cast (hold-full still allows it; Titans use no hold slot). Nibbles then shrinking bite ring + rising tone + optional haptic; while waiting for the bite the primary is `Reel in` (tap/Space) and movement cancels the cast cleanly. At bite primary `Hook!`. Tap/click/Space hooks inside 600–1,000 ms (varies by titan). Fight: `Reel (hold)` raises the bar/tension, release lowers it; primary needs an unmistakable pressed ring/fill within 100 ms; pointer capture/cancel releases cleanly ("Hold released"). `Snapping!` = fish outside the bar: line progress drains faster, never an instant fail. Progress 100% turns primary into `Tag` and freezes the 40 s timeout; tapping it sends `C_TAG` and lands the Titan only after the server reply (see §11 GD contract). Phase change calls the Titan's name, distinct sound/haptic + shockwave ring (static banner under reduced motion). The Comma holds its fish icon still for exactly 1 s with "…" then darts. The Lampwick dims the arena in phase 2 while keeping HUD contrast floors. Crowd badge is fixed from cast time: 10–49 "Wake +15%" (bite −0.2 s), 50+ "Stampede +30%" (bite −0.4 s, promotes band one step; band rolled by server from per-titan odds). `Tag` reply triggers S14, stamp, bounty, rank and status-5; no hold slot is used.
- **States & edge cases —** Waiting bite (`Reel in` primary; movement cancels); bite/hook window; too late = spook: "It sounds — the Wake goes still for a breath", 3 s no-hook lockout on this Titan (primary disabled with 3 s countdown), then re-cast allowed. Fight; phase change; tag-ready; escape via progress 0 or 40 s timeout: "It slipped the line — it's still up", no reward, no tag consumed, re-cast allowed before 0:50. Hush at 0:50 stops new hooks; a pending bite cancels calmly ("The Titan dived before it bit."); a fight already hooked continues across Hush and Turn under the old Titan's rules and old crowd count, ribbon labelled "Still on the line · [Titan]". Casting at the Wake in Hush is ordinary fishing (toast "The Wake has gone quiet — regular fishing only."). Already-tagged casts are ordinary fishing. Disconnect → S13; `C_RESUME` restores server state.
- **Accessibility, adaptation & copy —** Live announcements only for hook, phase change, spook/escape, tag-ready; never per-frame gauge values. Bite uses the assertive `#sr-alert` ("Bite! Hook now."); everything else here uses polite `#sr-status`. Gauge uses text + shape + colour; `role="meter"`/`aria-valuetext` updates only on state-band changes (`Slack`/`Taut`/`Snapping!`). Haptics optional; sound always paired with text/shape. Settings offers Hold or Toggle reel and left-handed mirror; keyboard Space mirrors hold, Esc cannot open a sheet mid-fight. Reduced motion: no shake, no arena dim beyond contrast-safe tint, static "…" beat. Copy: "Hold to raise; release to drop."; "It sounds — the Wake goes still for a breath."; "It slipped the line — it's still up."; `THE COMMODORE · PHASE 1 OF 2`.

### S7 · Catch Result (ribbon / special card)
- **Purpose & layout —** Two forms, one component family. **Catch Ribbon** (common catch): non-blocking horizontal strip above the action area, 2.2 s, no scrim; phone ~350×52 px, desktop bottom-centre ~420×48 px. **Catch Card** (special catch): centred dialog, phone ~90% width (max 360 px) scrollable, desktop 440–480 px; header carries the shared sheet clock (`Tide 4,104 · 0:42 · books open`); tier-tinted plate, fish art, rarity/band tags, species name, large weight, value line, facts, chips, primary `Back to fishing`. Full card can also be expanded by tapping/clicking the Ribbon.
- **Content & actions —** Common = common/rare, not new, not personal best, not trophy/record: Ribbon shows species, weight, value, hold count (`hold 7/15`), and an expand chevron. Special = new species, personal best, trophy/record class, or legendary: Catch Card dialog auto-opens (outside closing window). Value line: "In hold: $X" or release-only "Release only: no legal commercial sale. Released for a $X conservation bounty." and no hold slot; zone-completion reward line when this catch completes a zone; chips: "New in your Captain's Log", "Personal best", "Frenzy catch" is retired — use "Wake catch" if relevant. Primary/dismiss: button, backdrop, Esc/Space all enabled after a 150 ms guard; no 600 ms lockout. Closing returns focus to primary action/canvas. Ribbon auto-dismisses at 2.2 s unless tapped; it never intercepts stick, reel or Cast input.
- **States & edge cases —** Common Ribbon; special Card; ribbon expanded to Card; special catch cards defer whenever they would block — live Titan fight or Last call/Hush — to a persistent "Special catch · [Species] [weight] · Catch Card after the bell" ribbon (no dialog opens in the closing window; first tap after the Turn bell opens the Card, Log badge shows New meanwhile); hold becomes full after landing (Card/Ribbon adds "Hold full — dock at [Station] to sell"; after dismissal the HUD primary is `Set course` or `Dock & sell`); reduced motion = appear without slide; disconnect leaves the dialog under S13 and it resumes only if the session survives.
- **Accessibility, adaptation & copy —** Ribbon is not focusable itself and is announced through the polite `#sr-status` live region; its expand target is a real ≥ 48 px button. Special dialog is `role="dialog" aria-modal="true"` labelled by species/title, moves focus in, traps Tab, closes per 150 ms guard and restores focus. Never colour-only: tier = badge + pattern + word; `✓ New`, `★ Personal best`. No autoplay sound as sole cue. Copy: "Back to fishing"; "hold 7/15"; "New in your Captain's Log"; never "Fishdex" or "cooler".

### S8 · Quartermaster
- **Purpose & layout —** Catalogue + transaction surface. Phone: full-height bottom sheet with grabber, location chip, sticky 4-tab bar (`Sell | Launches | Crates | Gear`), scrollable body, pinned footer primary above the safe area. Desktop: 420 px right rail under the persistent top bar with the same header/tabs/footer. Title `Quartermaster's Table`; location chip + shared sheet clock always visible in the header. World input pauses; closing restores focus to invoking control. Browsable from anywhere; transactions require docked (≤ 140 m).
- **Content & actions —** **Sell:** hold grouped by species (qty, line value), total; docked = primary `Sell all · $X` (one tap, pending state, receipt inline; no extra confirmation modal); docked empty = "Your hold is empty. The Quartermaster is not offended."; away = hold list + "Nearest [Station] · 420 m · Set course" which closes S8 and auto-sails to the station (cancels on stick input, new pin, arrival or sheet open). **Launches:** Station Skiff (owned; hold 6), Bay Survey Launch $100 (hold 15; unlocks Mid-Sea Channels), Offshore Cruiser $750* (hold 30; unlocks Abyssal Deep; *tunable). Cards show hold capacity and zone access only — never speed. Buttons: full launch name + price, `Buy Bay Survey Launch · $100` / `Buy Offshore Cruiser · $750` (pending `Buying…`); owned badge; disabled reasons inline (away, short cash, buy previous launch first). Purchase replaces card with owned state + inline receipt. **Crates:** Tackle Tin $10 (20 max; ← Station Skiff), Surveyor's Crate $50 (30 max; ← Bay Survey Launch), Deep-Sea Case $300 (unlimited; ← Offshore Cruiser); launch-gated. Each card shows tier odds bar, plain live odds from crate data and "Guaranteed Epic in N crates" (never "pity"); sample percentages are placeholders. Docked + eligible + funds: `Open · $[price]` → pending → commit → S15; cap reached = "Sold out this watch"; away/unaffordable/locked/disabled reasons inline. **Gear:** read-only six skills (Reel Speed, Line Strength, Rod Control, Market Sense, Lure Luck, Bite Speed): effective %, bar toward cap, plain description (Reel Speed "catches come in faster"; Line Strength "the fish slips less while you fight"; Rod Control "taller catch bar"; Market Sense "fish sell for more at the Quartermaster"; Lure Luck "rarer and bigger fish"; Bite Speed "shorter waits between casts"), and "Field upgrades come from Supply Crates" button that jumps to Crates.
- **States & edge cases —** Away (browse only: every transaction disabled with visible reason "Dock at [Station] to trade"; location chip shows nearest station + distance); docked with fish; docked empty; pending purchase; inline error (re-enable, no fake success); all launches owned / sold out; closing window (Last call/Hush): `Open · $` disabled "Crates pause while the tide turns" — an S15 pick already open stays; S13 preempts; return from S15 lands on Crates with updated cash/odds/guarantee. HUD primary in range is `Dock & sell` when hold non-empty (opens S8 docked on Sell, `Sell all` focused) or `Dock` when empty (opens S8 docked; empty Sell shows "Your hold is empty. The Quartermaster is not offended.").
- **Accessibility, adaptation & copy —** Tabs use `tablist`/`tab` semantics with arrow keys, 48 px; disabled buttons are real `disabled` + `aria-describedby` reason, never dim-only; purchase receipts announced politely; focus returns to card/button after S15; price text whole dollars; no hover-only facts. Copy exact: "Docked at [Station]" / "Away · nearest [Station] · 420 m"; "Sell all · $X"; "Open · $10"; "Choose one to keep" is reserved for S15; never "loot box", "pity", "shop", "boats" or speed promises.

### S9 · Captain's Log
- **Purpose & layout —** The almanac. Phone: full-height page sheet; fixed header (Back/Close, title, rank + chevron, total stamps, Tide Marks, compact tide countdown), 4-tab bar (`Titans | Sea Life | Tidebook | Stations`), sticky sort/filter row, scrolling content. Desktop: 420 px right rail with identical header/tabs. Header and tabs stay fixed; only the entry area scrolls. Tab badges mark unseen additions; opening a tab or entry clears its New badge.
- **Content & actions —** Shared toolbar per tab: result count "Showing n of m" + `Clear`; sort/filter persists for the session and keeps scroll/focus. **Titans:** 6 entries; each big numbered silhouette, name only after first sighting (current Titan or any tide surfaced during this watch) or first landing, style pips, 3 stamp slots (`Sighted 1` +$25, `Documented 3` +$50, `Certified 6` +$100), personal best, 3 field-note lines unlocked per stamp, bounty table ($40/$50/$55/$65/$75/$150). Undiscovered: silhouette + "Unrecorded" + cycle hint "Surfaces on tide 1 of 6"; stamps show requirements. Sort `Tide order | Stamps | Recent`; filter `All | Stamped | Unrecorded`. **Sea Life:** 23 species grouped in 3 zones; zone progress + completion rewards $50/$400/$2500; rows show art/silhouette, rarity, size range, price, personal best, count; unseen = silhouette + "Not yet recorded" + zone/how-to hint until first catch; zone complete stamp. Filter zone chips with counts + `Unseen` toggle; sort `Zone | Rarity | Recent | Best`. **Tidebook:** wins/losses, net chits, best call, current/best streak, "Staked N chits this session"; 9-atoll Landing Book rows ("Called right 2×", "Yet to call"); one-card explainer and pool-split note; empty "Your first slip is on the Bureau" (no shaming). Sort `Atoll order | Most called`; filter `All | Called right | Yet to call`. **Stations:** 9 atolls with crest, name, call sign, 2-line dossier, `Visited` / `Not yet visited`, flavour-only perk line; unvisited dossiers show one tantalizing line + "Visit to open the dossier". Filter `All | Visited | Not yet visited`; sort `Chart order | Nearest`. Cross-link buttons replace S9 with the target (e.g., Tidebook tab → S10); no stacking.
- **States & edge cases —** First-use/empty per tab; undiscovered vs sighted vs stamped; New badges; filter with zero results = "No entries match these filters." + `Clear filters`; zone complete; all 18 titan stamps = Full Almanac banner + celebration (S14); mid-session partial data; sync/loading skeleton within tab; error card with Retry; no infinite scroll (all groups reachable, collapsed groups stay labelled).
- **Accessibility, adaptation & copy —** Tabs are keyboard-operable; selected state uses fill + weight + line, not hue alone; sort/filter are labelled `<select>`/chips with counts; every empty state has status + why/how + direct action; entries expand in place without re-rendering the list or losing focus/scroll; offscreen lists/tabs use `content-visibility: auto` with intrinsic size; stamps use icon + word + payment. Copy: `Captain's Log`, `Tide Marks`, `Unrecorded`, `Not yet recorded`, "Your first slip is on the Bureau."; never "Fishdex".

### S10 · Tidebook slip sheet
- **Purpose & layout —** Play-money prediction ledger. Phone: bottom sheet with ≥ 48 px grabber; opens at mid (62svh, max 560px), expands to full (88svh, max 860px); header fixed (title `Tidebook`, in-sheet countdown `● 0:18 to close`, chits balance — 20 at watch start — `Play money` tag), body scrolls, primary pinned above safe area. Desktop: 420 px right rail with same fixed header/footer. S10 keeps its own `● 0:18 to close` header clock (same 1 Hz clock as the dial, never a separate timer); every other sheet shares one header clock. Footer always carries the play-money rule and session line.
- **Content & actions —** Opens with one pool-glance request (`C_TIDE_GLANCE`); candidates are probability-first cards (2–4): atoll name, whole `%` (sum 100), proportional bar, secondary "Pays 1.90×" (includes stake). One card selects; nothing selected by default. Pool glance: "Wardens' split: 62% Siren · 38% Tidebreaker" + "as of 0:18" + caption "Crowd picks only — the reef's geometry sets the odds." No stakes yet = "No chits on the Pool yet."; glance failure = "Pool split unavailable" (never blocks a slip). Balance and returns are held in tenths and displayed up to one decimal when needed. Stepper default **0**: `− [ 0 ] +` (whole-chit stakes 1–min(25, floor(balance))), quick-set chips `1`, `5`, `Max` = min(25, floor(balance)), and `Clear` when > 0; lowering is as easy as raising; no auto-fill. `Review slip` disabled at 0 with inline reason "Choose an atoll and a stake of at least 1 chit." (or "Choose a stake of at least 1 chit." when an atoll is already selected). Review shows atoll, %, stake, pays, potential return (`floor(stake_chits × 10 × multiplier)` tenths, shown up to one decimal), close time and the one-line rule "The tide turns to the atoll where the Wake surfaces. Odds come from the reef's geometry, not the crowd."; primary `Sign slip · 10 chits`; secondary `Back`; close apart/neutral. Sign debits the stake into escrow → pending → **stamped receipt** ("Slip stamped" + atoll, stake, pays, return, close countdown) with `Change slip` and `Tear up slip`. Change refunds the escrowed stake and reopens the editor prefilled with the prior pick and stake (the slip is cleared until re-signed); Tear up refunds the stake immediately and clears the ticket. Closing the sheet with an unsigned draft keeps it locally only until the Turn; it is discarded at the Turn and is not a slip until signed.
- **States & edge cases —** Idle/open; balance below 1 chit ("Not enough chits for a slip. One courtesy chit arrives at the turn."; stake disabled; chip "1 courtesy chit at turn"); joined/mid-session at Hush ("Books are closed for this tide. Next slips open in 0:06."); Draft; Review; signing pending; receipt; editing; torn up; **Books closed** at t = 50.0 (sheet freezes in place, candidates dim + lock icon, receipt becomes `Locked`, "Books closed. The tide turns in 0:07."; late tap shows inline "Books closed — next slips open after the turn."); Turn settlement win / lose / void ("Tide called off — stakes refunded") / no slip; the slip-holding client sends idempotent `C_TIDE_SETTLE` on the first tick of the new period `k` and renders the actor-only `S_TIDE_RESULT` (no broadcast/polling). Win at Turn shows the exact calm card and updated balance; lose uses neutral icon/word, no red flash, no re-stake CTA; at settlement after applying the outcome, if `balance_tenths < 10` (too little for the 1-chit minimum) the Pool adds +10 tenths in the same result ("Courtesy chit +1.0 · Balance {balance}"). `Next tide` opens a fresh editor at stake 0 with a new `C_TIDE_GLANCE`; the result persists in place until `Next tide` or Close; pool glance loading/unavailable. Submit error keeps review state and re-enables (`Couldn't stamp that slip. Try again.`).
- **Accessibility, adaptation & copy —** Sheet labelled by its heading; focus trap; Esc/Close dismisses at any non-pending time (including the locked read-only state) and returns focus to chip/tab; candidate cards are a radio group with % in accessible name, not bar-only; stepper buttons ≥ 48 px labelled "Decrease stake"/"Increase stake"; polite `#sr-status` announces stamped, books closed, settlement and courtesy — never each 1 Hz tick; win/lose use icon + word + colour; reduced motion removes pulses. Copy: `Play money · no cash value · no purchases · no cash-out`; exact footer "Chits are play money with no cash value. The Pool returns 95%; the other 5% keeps the lamps lit."; "Staked 12 chits this session."; "The sea keeps this one."; never "bet", "win back", "cash out", "boost".

### S11 · Radio & chat page
- **Purpose & layout —** Full radio history + local chat. Phone: full-height page sheet (header with Close, title `Radio`, shared header clock, one "N nearby" count; filter chips `All | Bureau | Wardens`; scrolling feed; pinned composer above the keyboard/safe area). Desktop: 420 px right rail. HUD strip stays low-left: 1–2 latest Bureau/system lines, never chat input. Feed append-only, newest at bottom; if the player scrolls up, auto-follow pauses and a `Jump to latest` chip appears.
- **Content & actions —** Bureau dispatches from tick/period/hotspot (turn bell, "five seconds", tagged-atoll bulletin, "A Warden has tagged a Titan at Siren Atoll"), system lines, self events, nearby status-derived lines, and player chat from nearby/visible Wardens. Chat composer: single-line text area/input, visible label, `Send`, byte counter `0/120 bytes`; enforces 120 bytes (not characters; truncates/refuses extra bytes with helper), 2 s cooldown ring on Send, sends on Enter/Space-button. Sent lines appear as world bubbles for 6 s and in feed; rejected send keeps the text and shows inline reason. One nearby count only (header). No global firehose, trading, parties or DMs.
- **States & edge cases —** Empty history ("The radio is quiet. Bureau dispatches arrive on the tide."); Bureau-only filter hides chat; Wardens filter shows chat + tagged lines; sending/pending; 2 s cooldown; over-limit/Unicode-byte message; rejected or offline (composer disabled with inline reason, draft kept); scrolled-up new-items chip; initial load skeleton; telemetry unavailable copy is not used — all dispatches are deterministic text.
- **Accessibility, adaptation & copy —** Header Close and filters ≥ 48 px; feed is a labelled `role="log"` scoped to the open page, with no focus theft on incoming messages; critical events still announce only through the polite `#sr-status` region (no duplicate chat toasts); composer input ≥ 16 px, labelled, no autofocus, kept above keyboard via `resizes-content` + `visualViewport` lift; cooldown announced textually; bubbles are not sole carriers (everything is in feed). HUD strip is a real ≥ 48 px button; reduced motion makes lines appear without ticker motion. Copy: "Reef radio" may appear as flavour but navigation says `Radio`; "Bureau dispatch"; never "Enter to talk" on touch.

### S12 · Settings & Help
- **Purpose & layout —** One scrollable sheet, no tabs: phone full-height; desktop 420 px right rail. Header `Settings & Help` + Close (+ shared header clock when opened over a live watch). Sections in order: **Sound & feel** (Sound effects, Ambient, Captions, Haptics with "Not available on this device" when unsupported, Reduce motion, Reduced visuals); **Controls & reading** (Left-handed, Reel Hold/Toggle, Stick Floating/Fixed, Text size S/M/L, High contrast, Quality Auto/High/Mid/Low; On-screen controls only when touch is not auto-detected); **Help** (How to play accordion, Replay tips); **About** (call sign, credits, leave watch). Changes apply immediately and persist locally.
- **Content & actions —** All binary settings are **On/Off toggles, never sliders**. Sound effects and Ambient default On and unlock on first gesture; Captions default On before first sound; Haptics is a toggle, default On where supported, shown disabled with "Not available on this device" when unsupported (never hidden); Reduce motion initialises from OS `prefers-reduced-motion` and overrides; Reduced visuals defaults on when motion is reduced. Left-handed mirrors stick to lower-right and primary/Dredge cluster to lower-left; Reel is Hold/Toggle without changing judgement; Stick is Floating/Fixed; Text size S/M/L enlarges DOM text and sheet layouts; High contrast strengthens panels/focus rings; Quality Auto/High/Mid/Low overrides the governor until reload; On-screen controls appears only when touch is not auto-detected. `How to play` expands the accordion rules (Sail, Cast/Hook/Reel, Dredge, Wake/Titans, Tidebook + chits, Quartermaster/launches/crates, sessions). `Replay tips` closes S12, resets orientation bits and starts S3 from step 1 (disabled with "Available once your watch starts" when S12 is opened from S1). About shows call sign, credits inline panel and the leave-watch confirmation; no external links needed. `Done`/Close returns.
- **States & edge cases —** Defaults; changed; OS reduce-motion at load; unsupported haptics; touch auto-detected (On-screen controls omitted) vs not; offline (local controls still work); large-text reflow; settings opened from S1 before joining; replay tips while in a fight is not possible (S12 inactive during live S6); persistence only call sign/settings/tips. Unexposed `controlSize` is not stored or shown.
- **Accessibility, adaptation & copy —** Native labelled controls, 48 px rows, toggles with text state (not colour-only), no placeholder-only labels; focus trap/return; text-size and contrast preview live; no motion-only confirmation; Help text is real DOM text, not timed. Copy plain: "Reduce motion", "Reduced visuals", "Left-handed", "Text size", "High contrast", "Quality", "On-screen controls", "Sound effects", "Ambient", "Captions", "Haptics", "Reel: Hold / Toggle", "Stick: Floating / Fixed". Never bury How to play; never use a timed tutorial.

### S13 · Session/connection states
- **Purpose & layout —** Forced state layer over everything (world frozen/dimmed, audio suspended except optional soft hush). Phone centred card ~340 px; desktop centred dialog 420 px. Header status glyph, heading, body, progress while reconnecting, actions only when terminal. Not dismissible. On drop the client sends `C_RESUME`; a pending settlement renders the actor-only `S_TIDE_RESULT` from idempotent `C_TIDE_SETTLE`.
- **Content & actions —** On socket drop: `Reconnecting… 3 s` countdown/progress, automatic attempts for 3 s; ignore inputs. Success: overlay clears, "Back on the air." toast, exact prior layer restored (sheet, pending S15 from server wallet, active fight if still valid; unsigned draft discarded if the tide turned; `C_RESUME` returns authoritative state). Failure or server-ended session: heading "This watch has ended."; body "Sessions live in memory, so this watch cannot be rejoined."; two-column/inline truth: **Kept:** call sign, settings, orientation tips; **Lost:** cash, hold, launches, all Captain's Log entries/stamps/Sea Life discoveries and rank, Tide Marks, Tidebook record and balance, current slip. Primary `Start a fresh watch` → S0 → S2 with kept call sign/preferences (no S1 wall, no re-orientation); secondary `How sessions work` expands inline. Refresh/Back never reaches this card — it starts at S0/S1; S1 already warns.
- **States & edge cases —** Reconnecting; recovered (auto-dismiss); session lost/ended; offline; pending crate pick restored only while session lives; if drop occurs mid-S6 fight, resume restores server outcome or returns to S2 with honest toast; no Reload button and no false "progress saved" copy; S13 may preempt S15 or a sheet and must restore it on success.
- **Accessibility, adaptation & copy —** `role="alertdialog"` with labelled heading/body; focus moves to heading/primary, trapped; background inert; live region announces reconnection start and terminal failure once, not every countdown second; buttons ≥ 48 px, ≥ 64 px primary. Same card both form factors. Copy exact: "Reconnecting… 3 s"; "This watch has ended." / "Sessions live in memory, so this watch cannot be rejoined."; "Sessions live in memory — refreshing starts a fresh watch."; "Start a fresh watch".

### S14 · Tag celebration
- **Purpose & layout —** Non-modal reward overlay anchored under the dial/top-centre; phone compact card ≤ 320 px, desktop 360 px. No scrim, no focus trap, no input block. 1.6 s flourish: brass `Tagged` stamp imprint + thunk, bounty line, stamp/rank progress. Then collapses to a non-blocking receipt chip near the Log nav for 4 s ("Tagged [Titan] · +$X · Open Log"); Log badge persists.
- **Content & actions —** Shown only after the `C_TAG` reply. Shows Titan name, `Tagged`, bounty paid (server band roll from per-titan odds × Wake bonus, rounded to whole dollars, returned in the reply), any stamp award and bonus ("Sighted stamp logged · +$25", "Documented +$50", "Certified +$100"), rank movement if any; `Open Captain's Log` closes S14 and opens S9 on Titans; `Keep fishing` or any world input dismisses. No hold slot used; Titan is released. Full Almanac (all 18 stamps) uses the S14 shell as an extended, dismissible banner ("Full Almanac — every stamp in the book") with no timer-only content, reaches rank 7 (Keeper of the Almanac) only with the point threshold, and leaves a permanent session crest in S9.
- **States & edge cases —** Normal tag; stamp upgrade; Full Almanac; cross-Turn fight still celebrates the old Titan on completion; reduced motion = static receipt card (no stamp bounce/confetti) with same text; if the player opens another surface mid-flourish, S14 closes immediately and S9 badge still marks new; never fires for escape/spook.
- **Accessibility, adaptation & copy —** Polite live announcement with full result ("Tagged The Commodore. Bounty $46. Sighted stamp logged. +$25 stamp bonus."); never steals focus; no information only in motion/sound; all text readable at text-size L; `Open Captain's Log` ≥ 48 px. Copy: "Tagged", "Stamp logged", "Full Almanac", "Keep fishing". Do not say "killed", "captured" or "sold".

### S15 · Supply Crate pick overlay
- **Purpose & layout —** Mandatory one-of-three field-upgrade pick. Blocking modal over dimmed world; S8 is hidden/replaced (return state Crates tab saved). Desktop: 720 px wide dialog, three cards in a row; phone: full-height sheet-like modal with stacked full-width cards and pinned `Keep` button. Title is the crate name (e.g. `Tackle Tin`) or `Open Supply Crate`; header line "Paid $10 · Choose one to keep"; shared header clock (non-interactive). No Close, backdrop or Esc dismissal.
- **Content & actions —** Instruction "Choose one to keep". Three face-down cards flip/reveal in sequence (staggered; ≤ 1.1 s total); each revealed card is a button showing tier badge, skill, boost `%`, plain description and tier pattern ("Rare · Reel Speed +3% · catches come in faster"). Tap a card to select (check + raised border + word `Selected`), then pinned primary becomes `Keep [Skill] +x%` (disabled until a card is selected). Submitting disables cards, calls server, on success closes S15 → S8/Crates with updated cash, odds/guarantee and an inline receipt + toast "Kept [Skill] +x%". Escape/backdrop do nothing; no time pressure. An S15 already open continues across t = 45–60; no new S15 starts in that window.
- **States & edge cases —** Loading ("Checking your crate…"); revealing; ready; selected; submitting; pick error keeps all cards/selection and re-enables (`Couldn't confirm your pick. Try again.`); pending pick restored after brief reconnect via S13; session lost = S13 terminal and pick gone; reduced motion = all three cards visible immediately (no flips); text-size L = cards stack/scroll with pinned Keep. Exactly one card must be kept; server-authoritative.
- **Accessibility, adaptation & copy —** `role="dialog" aria-modal="true" aria-labelledby`; focus moves to heading; after reveal, Tab enters the three card buttons and Keep; accessible card name includes tier + skill + boost + plain description; do not move focus during reveal; live region "Three upgrades revealed. Choose one to keep." once; selected card also has check/shape, not colour only; phone cards ≥ 64 px tall; desktop 3 columns; 48 px+ actions. Copy: `Supply Crate`, `Open Supply Crate`, `Field upgrade`, `Choose one to keep`, `Guaranteed Epic in N crates`, `Keep [Skill] +x%`; never "loot box", "pity" or casino words.

---

## 5. End-to-end flows

### F1 · First-run adaptive (joins mid-tide, Hush, already-tagged)

| Step | When it appears | Hint / action | Completes when |
|---|---|---|---|
| 0 | S0 ready → S1 | Auto call-sign `Warden 27` (inline edit optional) → `Start your watch`; no name wall, no tutorial deck | Join accepted → S2 at the live tick |
| 1 Cast | Join at t < 50 (normal) | Anchored near primary: "Tap the water to cast." / "Click the water or press Space to cast." | Any accepted cast |
| 2 Catch | Bite / fight | "Bite! Tap now." → "Hold to keep the fish in your bar." | First landed fish (Ribbon or Card, never a tutorial modal) |
| 3 Read the tide | After step 2 or on Turn | Dial highlight: "The tide turns in 0:37. A Titan is up at [Atoll] — follow the gold wake." + chart pin | Entering Wake radius, or first Turn re-points to new Wake |
| 4 Titan | Inside Wake | "Cast in the Wake!"; one line per bite/hook/fight stage; Tag rewards directly via S14 | First tag |
| 5 Tidebook | First open window before 0:50 after a tag or first Turn; never during the Hush | Ticket chip pulses: "The Pool gives every Warden 20 chits. Pick where the tide turns next." → opens S10 | Signing a slip or closing S10; first settlement explains win/loss |
| 6 Dock | Hold non-empty or within 140 m of a station | "Dock to sell your hold and refit." | Opening S8 and selling |

- **Join in Hush (t ≥ 50):** S3 shows "The Hush — the tide turns in 0:07. Watch the dial." with the dial highlighted and ticket chip locked ("Books closed · 0:07"); no slip prompt this tide. At the Turn the dial reveals the new Titan; the ladder resumes at step 1 and step 5 becomes eligible in the new open window. Regular fishing is not disabled.
- **Join in Last call (45–50):** normal cast hint; chip already reads "Tidebook · closes 0:05"; no Tidebook prompt until after the Turn. Books close at 50.0 while the hint stays contextual.
- **Already-tagged / out-of-order actions:** if the player tags before step 4 is shown, steps 1–4 are marked complete and the "Cast in the Wake!" prompt never appears; casts near the Wake are ordinary fishing and the launch shows the 8 s tagged marker. Docking/selling early auto-completes prerequisites. Hints queue strictly one at a time, never block input, and pause while any L3 surface is open. `Skip tips` ends the ladder; `?` → S12 → `How to play` and `Replay tips` remain.

### F2 · Returning player / next tide

1. **Same watch, already oriented:** no S3 ladder; only new events surface. Refresh or re-entry after page close is not a return — it is a fresh watch at S0 → S1 (see F11).
2. **Last call (t = 45–50):** dial label becomes `Last call`, ring fills calmly, radio strip reads "Books close in 5" (with one 5 s cue); ticket chip/window pulses; S10 remains openable and accepts sign/change/tear-up; no modal opens. New Titan hooks are still allowed until 50.0.
3. **The Hush (t = 50–60):** dial shows `The Hush` and counts down; Wake dims to "Titan diving", wake casts become ordinary fishing with toast; new Titan hooks stop; HUD audio hushes to the 5 s/10 s ticks; S10 freezes in place at `Books closed`; any already-open sheet stays with its clock. A fight already in progress continues.
4. **Turn (t = 60.0):** bell/flash, hotspot jumps, new Titan surfaces and next-3 forecast updates on S2/S5; a slip-holding client sends idempotent `C_TIDE_SETTLE` on the first tick and renders actor-only `S_TIDE_RESULT` (S10 result card persists in place if open, else 4 s ribbon under dial + polite announcement; no slip = quiet "Tide turned at [Atoll]." toast); unsigned drafts are discarded; tag count resets for the new tide; Tidebook window reopens with 0 stake; cross-turn fights remain in S6 labelled "Still on the line · [Titan]". No sheet auto-opens at the Turn.
5. **Returning from a hidden tab:** rendering and audio were paused while hidden; on visibility return, resync tick/hotspot (explicit `C_SYNC`/`C_RESUME`, never a push); if the socket is stale, S13 runs. Missed turns are not replayed as animations; dial shows current truth.

### F3 · Regular catch and hold-full

1. **Cast:** stopped, valid zone, hold not full (or a valid Wake cast when hold full), aim ≤ 80 m (hover reticle or touch preview ring) → primary `Cast` or tap/click water. Moving cancels a cast with "Stop to cast"; out-of-range clamps to the 80 m ring + reason chip. While the line waits for a bite the primary becomes `Reel in` (tap/Space) and moving cancels the line cleanly.
2. **Bite & hook:** 3–15 s wait (first cast after joining shortened), 1–2 nibbles, then bobber/ring/tone/haptic and `Hook!`; window 500–1,500 ms. Miss → toast "Missed it. Hook the moment the bobber goes under."; line ends, no cost.
3. **Fight:** `Reel (hold)` for 8–30 s, hold raises/release lowers; jumper `LEAP!` telegraph; pointer cancel/slide-off releases with "Hold released". Progress 0 or timeout → toast, no reward, back to Cast.
4. **Land common catch:** S7 Catch Ribbon slides above the action area for 2.2 s — species, weight, value, hold `n/cap`; added immediately; no scrim, no focus change, no input block; can cast/sail while it shows. Tap expands the full Catch Card as a 150 ms-guarded dialog.
5. **Land special catch:** S7 Catch Card dialog opens (new species, personal best, trophy/record class, legendary; release-only adds bounty copy and no hold slot; zone completion reward line if earned). Dismiss via button/backdrop/Esc/Space after 150 ms; focus returns. During Last call/Hush, a persistent `Special catch` ribbon waits until the Turn bell.
6. **Hold full:** when count reaches cap (6/15/30), hold pill shows `full`; ordinary Cast is disabled with inline "Hold full — dock at [Station] to sell"; primary becomes `Set course` (or `Dock & sell` / `Dock` if already in range), S3 switches to the Dock prompt. A valid Wake cast is still allowed (Titans use no hold slot). Dredge remains available; selling clears the block on return.
7. **Errors/offline:** zone lock shows "Needs Bay Survey Launch" with route to S8/Launches; server rejection shown inline + toast, never silent; disconnect → S13 freezes the line state.

### F4 · Titan encounter, tag, escape, re-cast

1. **Approach:** Wake is visible on world, S4 pin and compass; dial/S5 names current Titan and atoll. Inside the Wake the reserved badge reads "34 Wardens at the Wake · Wake bonus +15%" (or "Stampede +30%" at 50+); count is sampled once at cast and stays fixed.
2. **Titan cast:** stopped, target ≤ 200 m of the Wake, `t < 50`, not tagged this tide, otherwise valid (allowed even when hold full) → S6 opens. Not eligible = ordinary fishing: Hush "Titan diving" + toast; already tagged "It already wears your tag" + 8 s launch marker; outside 200 m normal cast.
3. **Waiting / bite / hook:** while waiting, primary is `Reel in` (tap/Space) and movement cancels the cast cleanly. Bite after 1.2–2.8 s (floor 0.9 s; Wake −0.2 s, Stampede −0.4 s), nibbles, shrinking 600–1,000 ms window + rising tone + optional haptic; primary `Hook!`. A pending bite at 0:50 cancels calmly ("The Titan dived before it bit.") with no lockout. Too late → spook "It sounds — the Wake goes still for a breath."; 3 s no-hook lockout on this Titan (primary shows 3 s), then `Cast` returns; no attempt consumed.
4. **Fight:** `Reel (hold)`; line-tension gauge shows `Slack / Taut / Snapping!` (`Snapping!` = fish outside the bar; progress drains faster, never instant fail); progress bar with numbered phase pips; phase 2 at 55% (The Ledger phase 3 at 80%); target 12–22 s (The Ledger 20–30 s), 40 s timeout frozen at 100%. The Comma pauses 1 s with "…" at phase change; The Lampwick dims the arena in phase 2; every phase call has name text + distinct cue. Crossing Hush/Turn keeps the old Titan's rules and ribbon.
5. **Landing or escape:** at 100% progress primary becomes `Tag`; tap sends `C_TAG` and the Titan lands only after the reply (see §9). Progress 0 or timeout → "It slipped the line — it's still up."; no reward, no tag consumed; if `t < 50` primary is `Cast` again for a re-cast; if Hush arrived first, no new hook on the old Titan (after the Turn, cast at the new Wake).
6. **Tag:** after the `C_TAG` reply, S14 plays 1.6 s, stamp thunks, server bounty and any stamp bonus pay, rank updates if crossed; no hold slot; launch enters 8 s tagged telegraph (status-5 timed client-side from the flag transition). One tag per Warden per tide: further Wake casts are ordinary fishing. A cross-Turn landing stamps its starting tide's Titan and leaves the new tide untagged. The Log gains the New badge.
7. **Post-fight:** focus returns to `Cast`/primary if S14 auto-collapsed; `Open Captain's Log` closes S14 and opens S9 (Titans tab); keyboard/mouse and touch follow the same state machine.

### F5 · Tidebook lifecycle (including pool glance)

| State | Trigger | S10 sheet | S2 chip / HUD |
|---|---|---|---|
| Open / Idle | Open via chip or tab, t < 50, no slip | Once-per-open glance (`C_TIDE_GLANCE`): "Reading the Pool…" → split + "as of 0:18", or "No chits on the Pool yet.", or "Pool split unavailable"; 2–4 probability-first candidates; balance 20 chits; stepper 0; `Review slip` disabled with reason | `Tidebook · closes 0:32`; no auto-open |
| Draft | Card chosen, stake ≥ 1, unsigned | Inline review entry: atoll, %, stake, returns preview; chip unchanged | Chip unchanged; draft kept locally for this tide if sheet closes |
| Review | Tap `Review slip` | Atoll, %, stake, pays, potential return, close countdown, rule line; `Sign slip · 10 chits` primary, `Back` secondary, close apart | Chip unchanged |
| Submitting | Tap `Sign slip` | Controls disabled, "Stamping…"; no double submit | Chip unchanged |
| Stamped receipt | Server accepts before 50.0; stake debited into escrow | `Slip stamped` receipt: atoll, stake, pays, return; `Change slip` + `Tear up slip`; no extra confirmation to close | `Siren Atoll · 10 chits · 0:18`; announce "Slip stamped: 10 chits on Siren Atoll at 38%." |
| Editing / Tear up | `Change slip` / `Tear up slip` | Change refunds escrowed stake and reopens editor prefilled; re-signing debits and stamps the updated slip, closing/back without re-signing leaves no slip. Tear up refunds stake (in tenths), clears ticket, returns to Idle/Open | Change restores window chip while editing; announce "Slip torn up for edit" / refund |
| Books closed | t = 50.0 while sheet open, or opened locked in Hush | Freeze in place; candidates dim + lock icon; "Books closed. The tide turns in 0:07."; receipt `Locked`; late taps get inline "Books closed — next slips open after the turn." | Signed: "Slip locked · 0:07"; unsigned: "Books closed · 0:07"; tap opens read-only S10; announce "Books closed." once |
| Turn win | t = 60.0, pick matches; `C_TIDE_SETTLE` → `S_TIDE_RESULT` | Calm result card: "The tide turned at Siren Atoll. Your slip returns 19 chits (+9)."; new balance; ledger row; persists until `Next tide` (stake 0 + fresh glance) or Close | 4 s brass-tinted ribbon with ✓; polite announcement; no auto-reopen |
| Turn lose | t = 60.0, pick differs; `C_TIDE_SETTLE` → `S_TIDE_RESULT` | "The tide turned at Gale Harbor. The sea keeps this one."; new balance; ledger row; no red flash, no re-stake CTA; `Next tide` (stake 0 + fresh glance) persists in place | 4 s neutral ribbon with dash; polite announcement; ledger row |
| Turn void / no slip | Snap outside candidates / no ticket | Void: "Tide called off — stakes refunded." + ledger row. No slip: nothing to settle | Quiet "Tide turned at [Atoll]." toast; no ledger row |
| Balance below 1 chit / courtesy | Balance below 1 chit before Turn, or settlement leaves `balance_tenths < 10` | Before: "Not enough chits for a slip. One courtesy chit arrives at the turn."; stake disabled. At settlement after outcome: +10 tenths, "Courtesy chit +1.0 · Balance {balance}" / "No one sits out on the Pool's account." | Chip "1 courtesy chit at turn"; result/ledger carries the courtesy line |
| Mid-session Hush | Joined or opened at t ≥ 50 with no slip | "Books are closed for this tide. Next slips open in 0:06."; controls frozen; no glance request | Chip "Books closed · 0:07"; tap opens this read-only sheet; next window opens at Turn |

- **Glance rule:** one `C_TIDE_GLANCE` request when the sheet opens/refreshes; never streamed, never affects odds, never required to sign. Pool split names only candidates with staked chits and adds "as of 0:18"; the caption "Crowd picks only — the reef's geometry sets the odds." is always adjacent. A new period's glance is requested only on the next open.
- **Settlement while sheet is closed:** 4 s result ribbon under the dial (win = check + brass tint; lose = dash + neutral) + polite live announcement + ledger row; never auto-opens S10. Result card inside an open sheet persists until `Next tide` or Close (not a 4 s vanish). Settlement is always an actor-only reply to `C_TIDE_SETTLE` (idempotent by `k`); never a broadcast or poll. Unsigned drafts are discarded at the Turn.

### F6 · Quartermaster: dock, browse, sell, buy launch, open crate, pick upgrade

1. **Browse anywhere:** `Table` opens S8 on its last tab (first time `Sell`). Location chip reads `Docked at [Station]` in range (≤ 140 m) or `Away · nearest [Station] · 420 m`; away Sell shows hold + `Set course`, and every transaction button is disabled with a visible reason ("Dock at [Station] to trade"). Gear is always read-only.
2. **In range:** S2 primary reads `Dock & sell` when hold has fish (or `Dock` when empty); one tap opens S8 already docked on Sell with `Sell all · $X` focused (empty hold shows "Your hold is empty. The Quartermaster is not offended."); direct tap-water still casts when idle. No anchor state, no separate Dock confirmation. Leaving is simply closing S8 and sailing.
3. **Sell:** `Sell all · $X` → pending → wallet credited, hold 0, hold pill updates, inline receipt + toast "Sold [N] fish · +$X"; Sell empty state "Your hold is empty. The Quartermaster is not offended."; close returns focus to primary.
4. **Buy launch:** on Launches, `Buy Bay Survey Launch · $100` or `Buy Offshore Cruiser · $750` (pending `Buying…`) enabled only when docked, next tier, enough cash. Pending → owned badge + inline receipt; hold cap and zone access update; cards never claim speed. Disabled reasons: "Dock at [Station] to buy", "$X more needed", "Own Bay Survey Launch first".
5. **Open Supply Crate:** on Crates, `Open · $10` enabled only when docked, launch unlocked (Tackle Tin ← Station Skiff, Surveyor's Crate ← Bay Survey Launch, Deep-Sea Case ← Offshore Cruiser), under cap, enough cash, and not in the closing window (45–60). Pending → server commits → S8 replaced by S15. During Last call/Hush, `Open` is disabled with "Crates pause while the tide turns"; an S15 already open continues.
6. **Pick upgrade (S15):** title is the crate name or `Open Supply Crate`; instruction "Choose one to keep"; three cards reveal; select one → `Keep [Skill] +x%` → pending → S15 closes and restores S8/Crates with updated cash, odds, guarantee counter and inline receipt + toast "Kept [Skill] +x%". Failure keeps S15 open with retry, no double charge; a reconnect mid-pick restores S15 from the live session.
7. **Set course / close:** `Set course` closes S8, pins the nearest station and auto-sails at fixed core speed (cancels on stick input, new pin, arrival or sheet open); at ≤ 140 m the primary becomes `Dock & sell` (or `Dock` if empty). Error on any transaction stays inline, never closes the sheet, and leaves authoritative values unchanged until confirmed.

### F7 · Captain's Log browsing

1. Open from `Log` nav, tab badge, or S14 `Open Captain's Log`; default to the last tab in this watch (first visit `Titans`). Header shows rank, total stamps, Tide Marks and the live countdown; tab badges clear when a tab/entry is viewed.
2. Switch tabs; choose sort and filter (persisted for the session). Counts update (`Showing n of m` + `Clear`); scroll and focus stay in place while data changes. Expand an entry in place for field notes, bounty table or zone details; Close/Back returns to list state.
3. Undiscovered cards stay visible with silhouette + hint; filter with zero matches shows "No entries match these filters." + `Clear filters`; all 18 titan stamps shows Full Almanac (S14) and reaches rank 7 only with the point threshold. Cross-links replace the surface (e.g., Tidebook tab → S10) rather than stacking; `Replay tips` lives in S12.
4. Esc/Close closes S9 and returns focus to the invoking nav button or S14 origin; closing after a New badge was viewed leaves the badge cleared.

### F8 · Chart and forecast

1. **Chart (S4):** open from the mini-chart chip/card; map fills, player arrow + Wake pin + nearest station + legend; zoom/pan; tap an atoll for name, bearing/distance, station status, `Set course`. `Set course` closes S4, pins the waypoint, adds a compass tick and auto-sails at fixed core speed (cancels on stick input, new pin, arrival or sheet open); Hush dims the Wake pin ("Titan diving"); Turn jumps the pin; load error shows Retry inside S4. Close/Esc/backdrop returns focus to the invoking chart chip/card.
2. **Forecast (S5):** tap/click/Enter on the Tide Dial; popover opens under the dial (dial remains visible); read current phases, next 3 titans with turn-in times, current Wake atoll and crowd bonus. Updates in place at 1 Hz and at Turn; Hush shows "The Hush — tide turns in 0:07"; clicking outside, the dial, or Esc/Close returns focus to the dial. No push or persistent alerts; forecast derives from tick alone.

### F9 · Radio and chat

1. HUD low-left strip shows the latest 1–2 Bureau/system lines (never a text field); tapping opens S11. Desktop rail/phone page opens with feed filtered `All` (`Bureau | Wardens` chips available) and the single nearby count in the header.
2. Scrolling up pauses auto-follow and shows `Jump to latest`; filter changes keep scroll position at latest. Bureau dispatches are deterministic and mirrored as captions for significant audio.
3. Chat: tap composer (never autofocused) → type up to 120 bytes with live byte counter → Send (Enter on desktop). During the 2 s cooldown Send shows a ring/count; sent line appears as a world bubble for 6 s and in the feed. Over-limit bytes are refused with helper; server rejection keeps the draft and shows inline reason; offline disables composer with "Reconnect to talk."
4. Close returns focus to the radio strip/nav; incoming messages never move focus. Empty feed shows "The radio is quiet. Bureau dispatches arrive on the tide."

### F10 · Settings and Help

1. Open S12 from HUD `?` or gear, or from S1 `How to play`. S3 `Skip tips` simply ends the ladder and leaves `?` available. One scrollable sheet, no tabs; opens at top; focus to heading.
2. Sound & feel: Sound effects, Ambient, Captions, Haptics (disabled with "Not available on this device" if unsupported), Reduce motion (starts from OS preference; manual override persists), Reduced visuals — all On/Off toggles, never sliders. Controls & reading: Left-handed, Reel Hold/Toggle, Stick Floating/Fixed, Text size S/M/L, High contrast, Quality Auto/High/Mid/Low, and On-screen controls only when touch is not auto-detected. Changes preview immediately and persist locally.
3. Help: `How to play` accordion gives the rules card (Sail, Cast/Hook/Reel, Dredge, Wake/Titans, Tidebook/chits, Quartermaster/launches/crates, memory sessions); `Replay tips` closes S12, resets orientation bits and starts S3 at step 1; joining players never see a tutorial deck. About: call sign, `Credits` inline panel, leave watch.
4. Close/Esc/backdrop returns focus to invoker; changed preferences apply to the world behind immediately.

### F11 · Disconnect, session end and loading error

1. **Load error (S0):** if terrain/core/gameplay data fails, S0 shows "No answer from Station One." / "Check your connection and try again." + `Try again` at 8 s (slow line at 4 s, stage text by 300 ms); S1 is never reachable with missing data. `Try again` loops to S0; repeated failure keeps the error card and focus on `Try again`.
2. **Join error (S1):** pending button returns to enabled with inline error "Couldn't start your watch. Try again in a moment."; call sign and sound preference stay as set.
3. **Socket drop mid-watch:** freeze world input, suspend ambient, dim world, open S13; client sends `C_RESUME`. Auto-reconnect runs for 3 s (`Reconnecting… 3 s`). On success: dismiss, restore exact prior layer and focus, toast "Back on the air."; pending crate pick restores S15, open sheet restores with server state, live fight resumes or reports actual outcome; a pending slip settles via idempotent `C_TIDE_SETTLE` on the first tick of the new period.
4. **Reconnect fails / session ended:** S13 switches to "This watch has ended." / "Sessions live in memory, so this watch cannot be rejoined." with **Kept** (call sign, settings, tips) versus **Lost** (cash, hold, launches, all Log entries/stamps/discoveries and rank, Tide Marks, Tidebook record/balance, current slip); no Reload dead end. `Start a fresh watch` → S0 → S2 with kept call sign/preferences, fresh 20 chits and empty Log; no S1 re-wall and no repeated tips unless requested.
5. **Refresh/Back/close:** leaves the page immediately; next load starts at S0 → S1 with the memory note; there is no resume. S13 never claims otherwise.

---

## 6. Global state, edge-case matrix, toasts and live region

**Phases:** Surfacing 0–2 s · Open water 2–45 s · Last call 45–50 s · The Hush 50–60 s · Turn 60.0 (new period). **Closing window = Last call + The Hush (45–60).** Line-state gates (moving, line out, active fight, open surface) apply on top of phase.

| Action | Surfacing 0–2 | Open water 2–45 | Last call 45–50 | The Hush 50–60 | Turn 60.0 |
|---|---|---|---|---|---|
| Sail | On (off while a surface/dialog covers world) | On | On | On | On |
| Reel in (line waiting for bite) | On — tap/Space; movement cancels | On | On | On | On |
| Set course (auto-sail) | On — cancels on stick input, new pin, arrival or sheet open | On | On | On | On |
| Dredge | On; core USE cooldown; off while line out/fighting or S6 fight live | On | On | On | On |
| Cast (ordinary) | On — stopped, zone open, hold < cap, ≤ 80 m; moving cancels; hold full blocks ordinary casts only | On | On | On — still allowed; Wake cast becomes ordinary + toast | On — new period |
| Titan cast/hook | On if `t < 50`, untagged, stopped, target ≤ 200 m, valid (also allowed when hold full); pending bite cancels at 0:50 ("The Titan dived before it bit.") | On | On until 50.0 | **Off** — "Titan diving"; ordinary fishing only | On for new tide if untagged |
| Wake cast when already tagged | Off as Titan — "It already wears your tag"; ordinary fishing | Same | Same | Same (plus Hush rule) | On if new tide untagged |
| Reel / fight in progress | On | On | On | On — old Titan rules; crosses Hush | On — "Still on the line" crosses Turn |
| Tag (at 100% progress) | On | On | On | On | On (cross-Turn fight) |
| Tidebook open/view | On | On | On | On — locked read-only sheet + countdown | On — settled result / new window |
| Sign, change or tear up slip | On | On | On until 50.0 | **Off** — locked; late tap gets inline reason | On — new period, 0 stake; `C_TIDE_SETTLE` on first tick if slip held |
| Quartermaster browse; Log; Chart; Forecast; Radio; Settings | On by deliberate tap | On | On | On (clock in header) | On |
| Dock & sell / Sell all / Buy launch | On if in range + funds/next tier; else **Off** with inline reason | On | On | On | On |
| Open Supply Crate → S15 | On if docked, launch unlocked, under cap, funds | On | **Off** — "Crates pause while the tide turns"; existing S15 stays | **Off** — same; existing S15 stays | On after bell |
| Unsigned Tidebook draft | Kept locally | Kept locally | Kept locally | Kept until Turn | Discarded at Turn; `Next tide` opens at stake 0 + fresh glance |
| S7 Catch Ribbon (common) | On | On | On | On | On |
| S7 Catch Card (special) | Auto dialog | Auto dialog | **Deferred** — persistent ribbon; Card opens on tap after bell | **Deferred** — same | Auto dialog for new catch; queued catch opens on tap after bell |
| S14 Tag celebration | Inline | Inline | Inline; never modal | Inline; never modal | Inline (old-tide fight) |
| Turn settlement | — | — | — | — | One 4 s ribbon + in-sheet card if S10 open; never auto-opens a sheet |

- **Non-time gates (always apply):** active S6 fight suppresses S4/S5/S8–S12/S15 and hides nav/Dredge; dial, ticket chip, wallet and hold remain visible but inert (no sheet opens); an open surface/dialog suppresses sail/cast/Dredge; hold full disables ordinary Cast ("Hold full — dock at [Station] to sell") and switches primary to `Set course` or `Dock & sell`/`Dock` but still allows a valid Wake cast; locked zone disables Cast ("Needs Bay Survey Launch"); away disables every S8 transaction ("Dock at [Station] to trade"); S15 cannot be dismissed; S13 disables everything except recovery; a special Catch Card that would block (fight or closing window) defers to a ribbon until after the Turn.
- **Toast rules:** one queue, one toast visible; bottom-centre above action/nav on phone, bottom-centre on desktop; FIFO except blocking/action errors jump the queue; passive 4 s, errors 4–6 s, action prompts stay until acted on or dismissed; tap/swipe dismisses; never steals focus, never stacks, never covers the dial or primary action. Every outcome is mirrored inline (ribbon, card, stamp, field-level error in a sheet); no duplicate toast when the owning surface already shows the receipt. No toast during a live S6 fight (inline banner only). Never toast the 1 Hz tick, crowd count, hover or radio/chat lines.
- **Live-region announcements:** two persistent visually hidden regions. **Polite `#sr-status`** announces once: phase milestones ("The Hush. Tide turns in 10 seconds.", "Five seconds.", "The tide turns: The Ledger at Tidebreaker."), hook/phase/spook/escape/tag-ready, "Slip stamped", "Books closed", settlement/courtesy, Catch Ribbon content/special-card title, stamp/rank/Full Almanac, S15 reveal, reconnect start/lost/recovered. **Assertive `#sr-alert`** is used only for Bite ("Bite! Hook now.") and blocking errors (inline in S0/S1/S13/S15 and blocked-action errors). Neither announces the 1 Hz countdown, continuous tension/progress, crowd counts, chat/radio traffic, or text already spoken by a focused dialog. Focus never moves for announcements.

---

## 7. ASCII wireframes

### 7.1 Phone 390×844 — S2 World/HUD

```text
┌──────────────────────────── 390 × 844 ─────────────────────────────┐
│ safe top ≈ 44                                                      │
│ ┌──────────────────┐  ╭──────────────╮  ┌────┐ ┌────┐              │
│ │ Warden 27 · ▲1   │  │  ◜◝ 0:42 ◟◞  │  │ ?  │ │ ⚙  │ 68 px HUD    │
│ │ $128 · HOLD 3/15 │  │  Open water  │  │48px│ │48px│ dial fixed   │
│ └──────────────────┘  ╰──────────────╯  └────┘ └────┘              │
│           [ Tidebook · closes 0:32 ]  28 px → S10                  │
│ ┌────────┐  S3 hint (optional, one line, non-modal)                │
│ │  mini  │  "The tide turns in 0:37. A Titan is up…"               │
│ │ chart  │                                                         │
│ │ 56×56  │            W O R L D  C A N V A S                       │
│ │1.2k NE │         (full-bleed; centre clear)                      │
│ └────────┘                                                         │
│                                                                    │
│         ~ ~ ~  Wake ring · fleet · your launch  ~ ~ ~              │
│                                                                    │
│ [ radio strip: 1–2 Bureau lines, low-left, tap → S11 ]             │
│                                                                    │
│ floating left stick zone (thumb lands; 112 px base)                │
│                                         [DREDGE] 48 px             │
│                                          ╭──────────╮              │
│                                          │   CAST   │ 76 px        │
│                                          │ primary  │              │
│                                          ╰──────────╯              │
│ ┌──────────┬──────────┬──────────┬──────────┐  56 + safe           │
│ │   Log    │ Tidebook │  Table   │  Radio   │                      │
│ └──────────┴──────────┴──────────┴──────────┘                      │
│ safe bottom ≈ 34                                                   │
└────────────────────────────────────────────────────────────────────┘
```

### 7.2 Phone 390×844 — S6 Titan fight overlay

```text
┌──────────────────────────── 390 × 844 ─────────────────────────────┐
│ safe top ≈ 44                                                      │
│ ┌──────────────┐  ╭──────────────╮  (nav, mini-chart               │
│ │ Warden 27    │  │  ◜◝ 0:21 ◟◞  │   and Dredge hidden             │
│ │ HOLD 3/15    │  │  Open water  │   and inert)                    │
│ └──────────────┘  ╰──────────────╯                                 │
│ [ 34 Wardens at the Wake · Wake bonus +15% ]  24 px                │
│ ╔═══════════════════════════════════════════════╗                  │
│ ║ THE COMMODORE · PHASE 1 OF 2 · STEADY          ║ phase ribbon    │
│ ║  ● ○   (numbered pips + shape; 2 or 3)         ║ under dial      │
│ ╚═══════════════════════════════════════════════╝                  │
│                                                                    │
│       W O R L D  (edges dimmed; Lampwick P2 dims arena)            │
│       Wake ring · your launch · line · Titan silhouette            │
│                                                                    │
│      progress  █████████████░░░░░░░  62%   [fish icon]             │
│      tension   [ safe band ▓▓▓▓▓▓ ]   TAUT                         │
│                                 ╭────────────╮ 84 px               │
│                                 │    REEL    │ hold; ring          │
│                                 │   (hold)   │ = tension           │
│                                 ╰────────────╯ dial                │
│                    "Hold to raise; release to drop."               │
│ at 100%: primary flips to TAG · cancel = "Hold released"           │
│ safe bottom ≈ 34                                                   │
└────────────────────────────────────────────────────────────────────┘
```

### 7.3 Phone 390×844 — S10 Tidebook slip (expanded sheet)

```text
┌──────────────────────────── 390 × 844 ─────────────────────────────┐
│ ═════════ grabber (48 px hit)                 [ Close ]            │
│ ┌─────────────────────────────────────────────────────┐            │
│ │ TIDEBOOK · ● 0:18 to close    20 chits · PLAY MONEY │ header     │
│ └─────────────────────────────────────────────────────┘ 1 Hz       │
│ Where will the tide turn next?                                     │
│ ┌─────────────────────────────────────────────────────┐            │
│ │ ( ) Siren Atoll       38% ████████░░░░  Pays 2.50×  │ radio      │
│ │ (•) Tidebreaker       34% ███████░░░░░  Pays 2.79×  │ group:     │
│ │ ( ) Coral Keys        28% ██████░░░░░░  Pays 3.39×  │ % first    │
│ └─────────────────────────────────────────────────────┘            │
│ Wardens' split: 62% Siren · 38% Tidebreaker  as of 0:18            │
│ Crowd picks only — the reef's geometry sets the odds.              │
│                                                                    │
│ Stake  [ − ] [ 0 ] [ + ]   Quick: 1 · 5 · Max   Clear              │
│ Range 1–min(25, floor(balance)). Default 0; no pre-selection.      │
│ Rule: "The tide turns to the atoll where the Wake                   │
│ surfaces. Odds come from the reef's geometry, not the crowd."      │
│ ┌─────────────────────────────────────────────────────┐            │
│ │   Review slip  (disabled: choose a stake of 1+)     │ pinned     │
│ └─────────────────────────────────────────────────────┘            │
│ Staked 0 chits this session.                                       │
│ Chits are play money with no cash value. The Pool                  │
│ returns 95%; the other 5% keeps the lamps lit.                     │
│ After Sign: stamped receipt + Change / Tear up slip;               │
│ at 0:50 freeze/lock; at Turn calm result card.                     │
│ safe bottom ≈ 34                                                   │
└────────────────────────────────────────────────────────────────────┘
```

### 7.4 Desktop 1440×900 — World HUD with right rail closed / open

```text
DESKTOP 1440×900                                            DESKTOP 1440×900
┌──────────────────── RAIL CLOSED ─────────────────────┐    ┌─────────────────── RAIL OPEN (S9) ───────────────────┐
│ Warden 27 ▲1   ╭─ 0:42 Open water ─╮  Chart          │    │ Warden 27 ▲1   ╭─ 0:42 Open water ─╮ [nav            │
│ $128 · HOLD 3  │   Tide Dial (1 Hz) │  Log           │    │ $128 · HOLD 3  │   Tide Dial (1 Hz) │ inert]         │
│                ╰────────────────────╯  Table         │    │                ╰────────────────────╯                │
│                [ Tidebook · 0:32 ]    Radio          │    │                [ Books closed · 0:07 ]               │
│                                        ?  ⚙          │    │                                                      │
│                                                      │    │                                                      │
│           W O R L D  (full width)                    │    │    W O R L D (dimmed)  │ S9 CAPTAIN'S LOG            │
│           Wake ring · fleet · launch                 │    │    input paused         │ rank ● 3 · 0:42            │
│                                                      │    │                         │ [Titans][Sea Life]         │
│ ┌────────────┐  [ Radio strip ]                      │    │                         │ [Tidebook][Stations]       │
│ │ mini chart │                                       │    │                         │ sort / filter row          │
│ │ 196×224    │           [DREDGE T] [CAST]           │    │                         │ entries (scroll)           │
│ └────────────┘                     [Space]           │    │                         │                            │
│ 64 px top bar · rail closed = full world             │    │ rail 420 px under top bar; world dim + paused        │
└──────────────────────────────────────────────────────┘    └──────────────────────────────────────────────────────┘
```

### 7.5 Desktop — S10 Tidebook rail and S8 Quartermaster rail

```text
DESKTOP — S10 TIDEBOOK (420 px rail)                        DESKTOP — S8 QUARTERMASTER (420 px rail)
┌──────────────────── LEDGER RAIL ─────────────────────┐    ┌───────────────────── TABLE RAIL ─────────────────────┐
│ TIDEBOOK · ● 0:18 to close       [Close]             │    │ Quartermaster's Table          [Close]               │
│ 20 chits · PLAY MONEY · Staked 12                    │    │ Docked at Emerald Reef · trades open                 │
│ ──────────────────────────────────────               │    │ ──────────────────────────────────────               │
│ Candidates (radio group; % first)                    │    │ [ Sell* ][ Launches ][ Crates ][ Gear ]              │
│ ( ) Siren Atoll      38% ████████░ 2.50×             │    │ ── Hold (3 fish · $18) ──────────────                │
│ (•) Tidebreaker      34% ███████░░ 2.79×             │    │ 2× Spotted Seatrout              $12                 │
│ ( ) Coral Keys       28% ██████░░░ 3.39×             │    │ 1× Sheepshead                     $6                 │
│ Pool: 62% Siren · 38% Tidebreaker 0:18               │    │ Total                            $18                 │
│ Crowd picks only — geometry sets odds.               │    │ (empty: "Your hold is empty. The Quartermaster is not offended.") │
│ Stake [−] [ 10 ] [+] Quick 1·5·Max Clear             │    │ Away: every Buy/Open disabled + reason               │
│ Rule: tide turns to the atoll where the Wake         │    │ "Dock at [Station] to trade"; Set course             │
│ surfaces; geometry sets odds.                        │    │ closes rail and auto-sails to station.               │
│ [ Review slip ]  (default stake 0)                   │    │ Crates: Open · $10 → S15 replaces rail               │
│ ──────────────────────────────────────               │    │ ──────────────────────────────────────               │
│ Review → Sign slip · 10 chits → receipt              │    │ [        Sell all · $18         ] pinned             │
│ at 50.0 lock → Turn calm result card                 │    │ (Buy Bay Survey Launch · $100 / Open · $10)          │
└──────────────────────────────────────────────────────┘    └──────────────────────────────────────────────────────┘
```

---

## 8. Cross-screen consistency rules

- **Time is always visible.** Tide Dial is fixed top-centre on S2 and remains on screen for S5/S6/S14; every L3/L4 surface over a live watch (S4, S7 card, S8, S9, S10, S11, S12, S15) carries the same 1 Hz clock in its header (S5 sits under the live dial; S0/S1/S13 have no live watch). S10 keeps its `● 0:18 to close` header; every other sheet shares `Tide 4,104 · 0:32 · books open` / `Tide 4,104 · books closed · 0:07`. At 50.0 S10 freezes its slip controls and its header switches to "The tide turns in 0:0N". Never create a second timer: the Tidebook window uses the same clock.
- **One action verb at a time.** The HUD has one primary button whose label is the next verb (`Cast`, `Reel in`, `Hook!`, `Reel (hold)`, `Tag`, `Dock & sell`, `Dock`, `Set course`); Dredge is visibly secondary. Each sheet/dialog has one primary CTA for its current state, with cancel/back visually separated; direct tap-water still casts when idle and stationary, never a second unexplained control.
- **One notification channel.** All ephemeral notices use one queued toast rail plus two persistent live regions (polite `#sr-status`; assertive `#sr-alert` only for Bite and blocking errors). Anchored receipts (S7 Ribbon/Card, S14 stamp, S10 result card/ribbon) belong to their owning surface and suppress an equivalent toast. No second banner/feed/hint channel; hints are S3; radio/chat lives in S11 and the HUD strip.
- **Focus management is deterministic.** Open → focus heading or first decision; Tab trapped in L3/L4; Esc/Close closes (except S15 and S13); close → focus invoker, fallback primary, fallback HUD landmark. Polling/updates never rebuild focused inputs; no autofocus on text fields; announcements never move focus.
- **No modal during a fight or the closing window.** While a Titan fight is live (Hook → Tag/escape) every sheet/dialog is closed and unreachable; nav/Dredge are hidden/`inert`, and dial/ticket/wallet/hold are visible but inert. From Last call through the Turn bell (t = 45–60) nothing auto-opens: special catches stay a persistent ribbon until the bell, S14/turn results render inline, crate purchases pause (an open S15 continues), and S10 locks in place. Deliberate browse sheets remain available with the clock in their header; S13 may always preempt and restore.
- **Canonical language and units.** Titles: `Captain's Log`, `Quartermaster's Table`, `Tidebook`, `Tide Forecast`, `Catch Card`, `Open Supply Crate` (or the crate name). Verbs/nouns: Cast, Reel in, Hook, Reel, Tag, Dredge, Dock, Dock & sell, Set course, Sail, Sign/Change/Tear up slip; hold, Wake, the Hush, Tide Marks, launches, chits, Supply Crates. Whole dollars (`$40`), chits up to one decimal when needed (whole-chit stakes), whole percents summing 100, payout `2.50×` (includes stake), times `0:42`. Never old terms: anchor, cooler, Fishdex, Big Frenzy, loot box, shop, boats, trap.
- **Single source per value.** One store drives dial, HUD, sheets, Log and live region; open surfaces refresh in place without closing, losing focus or changing layout. Duplicate counters are removed (one nearby count in S11; one Wake distance on mini-chart/compass).

---

## 9. Open UX decisions for review

1. **Explicit `Tag` tap (resolved):** `Reel (hold)` flips to `Tag` at full progress; the tap sends `C_TAG`, the 40 s timeout freezes at 100%, and S14/stamp/bounty/rank appear only after the reply.
2. **Closing-window special catches and crates:** spec defers special Catch Card until after the Turn bell (ribbon meanwhile) and pauses crate purchase from 45–60. Confirm this ritual pause against "browsable anywhere".
3. **Desktop rail modality (resolved):** 420 px right rail that dims/pauses the world and traps focus (not a persistent non-modal panel).
4. **Stake quick-set chips (resolved):** deliberate `1 · 5 · Max` chips beside the 0-default `−/＋` stepper (Max = min(25, floor(balance)), tenth-chit ledger); not a nudge.
5. **`Dock & sell` tap count:** spec keeps two deliberate taps to cash (HUD `Dock & sell` opens S8 docked with focused `Sell all · $X`), per GAME_DESIGN; confirm no true one-tap auto-sell is wanted.
6. **Radio chat default in S11:** spec defaults the full page to `All`, with HUD strip limited to Bureau/system lines and world bubbles 6 s; confirm whether `Wardens` should be opt-in off by default.
7. **Tagged cast target / touch Cast button:** spec uses the previewed point (default nearest valid water ahead within 80 m) for the button and direct tap-water as a shortcut; confirm aim-assist fallback.
8. **Saved call-sign scope:** spec pre-fills the last edited call-sign as a local preference after refresh while all progress resets; confirm this matches "save name/settings/tips only".
