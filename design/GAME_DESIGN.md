# Game Design — Openwater: Tides of Titans

**Status:** v0.1 design draft, **updated to the playable canon where marked**.

> **Canon status:** the implemented standalone game lives in
> [`playable/`](playable/README.md) and its datasets in `playable/data/*.json`
> (merged to `main` in Epic #205). The playable canon uses **16 atolls**
> (4×4 “Sixteen Reefs”), a **4,096-ray** Tidebook scan with **exact integer**
> cents/tenths settlement, **1 / 2 / 3** Titan stamp thresholds (18 total),
> base Titan bounties **$30/$40/$45/$50/$55/$100** paid in whole dollars, and
> Stampede **+30% bounty without band promotion**. Rows below are updated to
> those values; any remaining 9-reef/2,048-ray prose is historical v0.1 draft.
> Server wiring is planned in [`WIRING_PLAN.md`](WIRING_PLAN.md).

This document defines *what the player does and why*. Visual/interaction
specification lives in `UX_ARCHITECTURE.md`, `UX_MOBILE.md` and
`DESIGN_SYSTEM.md`; voice and lore live in `STORY_BIBLE.md`.

---

## 1. Design in one page

**One sentence:** every sixty seconds the sea keeps its appointment — a Titan
surfaces at the shared Wake, the Tidebook closes its slips, and a thousand
Wardens turn as one.

**The first session (the honest promise)**

**Minute one** = `Start your watch` → cast → first catch → hear the Turn bell
and see the new Wake and Titan call. **First session (≤ 3 min)** = tag → stamp
→ Tidebook slip signed before t = 50 → settles at the Turn. The first Titan may
first appear on tide 2 (D16). The ticket chip is persistent from join; it never
"appears" in the Hush.

1. **0–20 s** — Start your watch (no briefing screen, no tutorial deck), cast
   once where you float, land a first catch.
2. **20–60 s** — The Tide Dial counts down and the radio calls the turn. Hear
   the Turn bell, see the new Wake and Titan call, and follow the gold wake on
   your chart and compass.
3. **60–180 s (first session)** — At the Wake cast, hook the Titan, hold
   through a two-or-three-phase fight, and stamp it into your Captain's Log.
   The Bureau pays a bounty. In an open window before t = 50, open the Tidebook
   and sign a slip; it locks at the Hush and settles at the Turn. By now you
   have met every verb.

**Player verbs**

| Verb | Where | Input (desktop / touch) | Cost / cooldown | Belongs to |
|---|---|---|---|---|
| Sail | world | WASD / thumbstick | none | core |
| Cast | world | click/Space / tap water or Cast button | while stopped, range 80 u | gameplay |
| Reel in | line out, waiting for a bite | click/Space / primary `Reel in` or move | none | gameplay |
| Hook | line out | click/Space / tap or action button | inside bite window | gameplay |
| Reel | fight | hold click/Space / hold action button | fight duration | gameplay |
| Dredge | world | `T` / Dredge chip | core USE cooldown | core + flavour |
| Dock | station (≤140 u) | `E` / primary `Dock & sell` (hold non-empty) or `Dock` (empty) | none | gameplay |
| Set course | chart / world pin | drop pin, then primary `Set course` | none | gameplay |
| Sign slip | Tidebook | sheet | 1 slip per period | gameplay |
| Chat | Radio | `Enter` / chat sheet | 2 s, 120 bytes | gameplay |
| Open panels | HUD | click tabs / bottom sheet | none | UI only |

Nothing else is required to play. Every other system is optional depth.

**Design pillars** (from `BRIEF.md`)

1. The minute is the monster.
2. One-button courage, two-thumb sailing.
3. A crowd you can read.
4. Everything is an almanac.
5. Warm, wry, slightly strange.

---

## 2. The Tide clock (the spine)

- Period = one **Tide** = 60 s = 1,200 engine ticks. Period number
  `k = floor(tick / 1200)`. Every client computes the same `k` and phase from
  core ticks.
- Hotspot jump follows the frozen core rule (3,000 u hop, reflected, snapped
  to hotspot cells; in the archipelago that means one of the sixteen atoll
  squares). The hotspot's current atoll is the one containing its x/y.
- **Phase map inside each period** (`t` = seconds since period start):

| Phase | Window | World | UI | Server rules |
|---|---|---|---|---|
| **Surfacing** | t = 0–2 s | New hotspot; titan reveal flourish | Turn bell, new `SURFACING` pill + headline "The tide turns", banner "[Titan] at [Atoll]" | Titan = `cycle[k mod 6]` |
| **Open water** | t = 2–45 s | Titan active; fishing allowed everywhere | Dial counts down; forecast next 3; Tidebook open | Titan hooks accepted; slips accepted |
| **Last call** | t = 45–50 s | Wake shimmering; radio "five seconds" | Slip button pulses; "Books close in 5" | slips accepted until t = 50.0 |
| **The Hush** | t = 50–60 s | Wake dims; no new titan hooks; Titan "dives" for anyone not already hooked | Books closed; dial locks, pulses; no new slips/cancels; all HUD audio hushed except tick | Slips locked; titan cast is regular fishing only |
| **The Turn** | t = 60.0 s | Hotspot jumps; old wake gone; new titan surfaces | Bell, flash, settlement card, new forecast | Settle slips against new hotspot atoll; new period |

- **Fights in progress are never taken away.** If a Titan fight crosses the
  Turn, it continues to its conclusion under the old Titan's rules. A Titan
  bite that has not hooked by t = 50 cancels calmly at the Hush ("The Titan
  dived before it bit.") with no lockout; an already-hooked fight continues.
- **Snapping!** means the fish is outside the bar: line progress drains faster
  for as long as it stays outside, never an instant fail.
- **One tag per Warden per tide.** After you land "your" titan for period `k`,
  casts near the Wake in period `k` behave as ordinary fishing (flavour: "it
  already wears your tag"). Escape/spook does **not** consume the attempt; you
  may re-cast while the period is open.
- **Titan hook window.** A cast is a Titan cast when (a) cast target is within
  200 u of the hotspot, (b) `t < 50 s`, (c) the player has not tagged the
  current period's titan, and (d) the cast is otherwise valid. The server
  decides using the tick of receipt; clients preview the state from local tick
  and position.
- **Join mid-period.** New players can join at any phase. The dial always
  shows the truth; onboarding tips adapt (e.g., "The Hush — the tide turns in
  6 s. Watch."). No phase is a dead end: regular fishing works in every phase.

**Why the Hush exists:** it converts a background countdown into a shared
ritual. For ten seconds the water goes quiet, the Tidebook locks, the next
titan is imminent, and the whole server's attention is on the dial. It also
gives the UX a clean moment to settle, explain, and reset.

---

## 3. Titans

### 3.1 Roster (names working; final proper nouns in `STORY_BIBLE.md`)

Titans surface in a fixed six-period cycle (`k mod 6`) so every client can
forecast the next three from the tick alone. The order is designed to
alternate fight styles and moods.

| # | Titan | Fight style(s) | Form & visual ID | Fantasy | Base bounty |
|---|---|---|---|---|---:|
| 0 | **The Commodore** | steady → bulldog | colossal, pompous grouper; old hat-like barnacle; sulks under Tidebreaker's dock steps | the first titan most Wardens tag; tells the others (tutorial anchor) | $30 |
| 1 | **Old Perigee** | jumper → jumper | manta so wide she carries her own weather; slow wingbeats, church-calm | the one nobody minds waiting for | $40 |
| 2 | **The Comma** | darter → darter | ribbon eel with a question-mark scar; curls around the line and pauses for exactly one second | live punctuation; fake-out lunges | $45 |
| 3 | **The Harbourmaster** | bulldog → steady | hermit crab carrying lost buoys, boots, one postbox and a bell | inspections, tolls and immovable opinions | $50 |
| 4 | **The Lampwick** | runner → darter | angler titan whose lure looks exactly like Gale Harbor Light; the arena dims in phase 2 | a lighthouse that learned to swim; collects boats, neatly, by size | $55 |
| 5 | **The Ledger** | steady → bulldog → runner | ancient coelacanth, scale rows like columns of figures; 3 phases; the first titan in the Bureau's books | the one on the Bureau seal; counts slowly, always arrives | $100 |

- Cycle index 0–5 is visible on the Tide Dial forecast as three upcoming
  glyphs and names ("Next: Old Perigee in 0:42").
- Each Titan has a 2-phase fight (**The Ledger**: 3 phases). Phase 2 begins at
  55% line progress; The Ledger's third phase at 80%.
- The Comma has one signature beat: at each phase change its fish icon holds
  still for exactly one second (no input needed; UI shows "…"), then darts.
- The Lampwick dims the arena palette in phase 2 (visual only; contrast
  floors for HUD text remain).
- Difficulty is tuned so starting gear can land every titan with ordinary
  play (no upgrades required). Upgrades increase forgiveness (bar height,
  drain rate), not eligibility.
- After landing: **the Bureau does not kill titans.** You win the tug-of-war,
  attach a brass tag at the jaw/fin/shell, and the Titan dives. The "Tagged"
  flourish plays for 1.6 s, the Captain's Log stamp thunks in, and the bounty is
  paid to wallet.

### 3.2 Titan encounter loop

1. **Approach.** Wake marker visible on world (glowing ring, rising bubbles,
   silhouette under the surface) and on chart/compass at any distance.
2. **Cast inside the Wake.** Cast target within 200 u of hotspot; player
   stationary; valid cast. Hold-full does not block a Titan cast (Titans use no
   hold slot) even though ordinary casts are blocked. On success: `CAST_OK`
   equivalent with `titan=true`.
3. **Bite.** 1.2–2.8 s (reduced by Bite Speed, floor 0.9 s). 1–2 nibbles
   telegraph. Bite window 600–1,000 ms depending on titan; shrinking ring
   around the bobber/reticle + rising tone. Too late = spook ("It sounds —
   the Wake goes still for a breath"), 3 s no-hook lockout on this titan,
   re-cast allowed.
3a. **Cancel while waiting.** While the line is out waiting for the bite, the
   primary becomes `Reel in` (tap/Space or moving cancels the cast cleanly and
   returns to `Cast`); the player is never trapped waiting for a Titan bite.
4. **Fight.** Reuse the deterministic hold-to-reel fight bar, restyled as a
   **line-tension dial** around the action button/player and a phase ribbon:
   - Existing five styles drive the fish icon; Titan versions are larger,
     slower-readable, and have per-phase parameter overrides.
   - Phase pips (2 or 3) above the bar; on phase change the titan "calls"
     (name appears + distinct sound/haptic + shockwave ring) and the style
     changes; The Ledger changes twice (The Ledger's phases: steady → bulldog
     → runner).
   - Target duration: 12–22 s (The Ledger 20–30 s). Generous timeout 40 s.
   - `Snapping!` = the fish is outside the bar; line progress drains faster
     while it stays outside, never an instant fail. The 40 s timeout freezes at
     100% progress ("no timer, no penalty for waiting").
   - Escaped (progress 0 or timeout): Titan escapes, no tag consumed, half
     bounty? No — **no reward**, can re-cast if time remains.
5. **Tag.** At 100% the player taps `Tag`, sending `C_TAG`. Landing triggers
   the tag flourish, stamp, bounty, rank update and status-5 marker only after
   the server reply. No hold slot is used (Titans are released).

### 3.3 The Wake bonus (crowd matters)

At the moment of a Titan cast, the gameplay host counts players (all core
players, human or bot) within 250 u of the hotspot:

| Crowd | Badge | Effect |
|---:|---|---|
| 0–9 | none | standard bounty |
| 10–49 | **Wake** | +15% bounty, bite −0.2 s |
| 50+ | **Stampede** | +30% bounty, bite −0.4 s, promotes band one step (ordinary→trophy→record) |

Shown beside the dial while inside the Wake: "34 Wardens at the Wake · Wake
bonus +15%". This is the mechanical reason the crowd is a feature, not noise.
The count is taken once per cast; it costs nothing on the bot path (bots never
cast).

**Bounty band.** On each landed Titan the server rolls the weight band from
that Titan's band odds (default ordinary/trophy/record 85/12/3, per-titan and
tunable). Stampede adds its flat +30% bounty bonus and **does not promote the
band** (the original v0.1 one-step promotion was removed to smooth the crowd-50
cliff). The band, Wake bonus and final whole-dollar
`round(base × band multiplier × Wake bonus)` bounty are returned in the Tag
reply. Weight is flavour and personal best only, never a bounty input.

### 3.4 Captain's Log stamps and bounties

Each titan has three stamps in the Captain's Log:

| Stamp | Requirement | Stamps pay | Unlocks |
|---|---|---:|---|
| **Sighted** (bronze) | 1 landing | +$25 | Field note I (appears in log entry) |
| **Documented** (silver) | 2 landings | +$50 | Field note II + tail sketch |
| **Certified** (gold) | 3 landings | +$100 | Field note III + gold nameplate trim |

- "Landings" count per session (no accounts).
- Bounty = round(base × band multiplier (ordinary 1.0, trophy 1.5, record
  3.0) × Wake bonus) to whole dollars, returned in the Tag reply and paid on
  tag. The band is the server roll from §3.3, never derived from weight.
- The heaviest landed weight is kept as the entry's "Personal best"
  (flavour/collection only).
- Completing all 18 stamps = **Full Almanac**, a session-long celebration; it
  reaches the top Warden rank only when the 18-point threshold is also met
  (see §5.5).

### 3.5 Status you can see (zero extra bytes)

The engine's existing STATE/TICK_END flags byte has unused bits (vessel 2 b,
activity 3 b, top 3 b free). Gameplay writes them only when an action fires:

| Field | Values | Shown as |
|---|---|---|
| Activity 0–3 | idle / line out / bite / fighting | existing rod/line/bite telegraphs |
| Activity 4 | titan hooked | golden rod arc + tank "Hooked" tag over the nameplate |
| Activity 5 | just tagged (8 s) | bright icon above the boat + wake sparkle trail |
| Top 3 bits (0–7) | Warden rank | rank chevrons beside the name + slight nameplate frame |

The 8 s status-5 glow is timed client-side from the flag transition; the server never schedules a per-tick clear (flags are written only on player actions).

Everything else about your profile stays private to your own client.

---

## 4. Tidebook

### 4.1 What it is

A one-slip prediction ledger on where the next hotspot lands, run by the
Keepers' Pool as a Bureau almanac game. Stakes are **chits** — play money with
no cash value, never bought, sold, transferred or exchanged for `$`. It turns
every 60-second turn into a personal ritual even when you are far from the
Wake.

### 4.2 Candidates and odds

From the current hotspot position, the next tide's legal landing is one of the
neighbour atolls on the 3,000-u ring (after core reflection and allow-layer
redraw). There are **2 candidates from a corner atoll, 3 from an edge atoll,
4 from the centre atoll** (occasionally 3–4 elsewhere because of reflection).

- Both server and client compute the candidate set from the current hotspot
  position with a deterministic 4,096-ray scan of the exact core jump/reflect/
  redraw geometry and the same atoll-square rule the engine uses. Rays that
  never hit an allowed cell are ignored (conditional probabilities).
- `p_i = hits_i / Σ hits`. Probabilities are displayed as whole percents that
  sum to 100% (largest remainder). Exact integer math:
  `multiplierCents = max(101, floor((95 * total) / hits))` and
  `returnsTenths = floor(stake * multiplierCents / 10)`. "Pays 1.90×" includes
  the returned stake. The odds **do not** depend on how the crowd bets: the
  reef decides, the crowd only keeps score.
- **Hidden future draw.** The next hotspot jump draw is server-held and
  unrevealed until the Turn. Clients preview candidate odds only from current
  hotspot geometry; no tick, hotspot field, forecast or seed exposes a
  derivable next position.
- Server is authoritative for candidates, p, payout and settlement. Its scan
  uses the identical 4,096-ray grid as the client; a cross-language parity test
  guards it.
- **Crowd pool (social only):** the server tracks chits staked per candidate
  for the current tide (`pool_i`). When the Tidebook sheet opens, the client
  asks once (`C_TIDE_GLANCE`) and shows "Wardens' split: 62% Siren · 38%
  Tidebreaker" with a caption "as of 0:18". No streaming, no effect on odds.
- **Example** (hotspot at Emerald Reef, centre): four candidates at ~25%
  each, payout 3.80×. At a corner: two at ~50%, payout 1.90×.

### 4.3 Chits and slip rules

- **Allowance:** every session starts with **20 chits** from the Keepers' Pool.
  Chits are a Tidebook-only score: no cash value, no purchases, no conversion
  to `$`, no transfers; they vanish with the session.
- **Ledger:** balance and returns are held in **tenths of a chit**; the UI
  displays up to one decimal when needed (whole amounts may drop `.0`, except
  the courtesy result line). Balance is the available balance. Signing debits
  the stake immediately into escrow.
- **Courtesy chit:** at settlement, after applying the outcome, if
  `balance_tenths < 10` (too little for the 1-chit minimum stake) the Pool
  credits **+10 tenths (1.0 chit)** in the same result ("Courtesy chit +1.0 ·
  Balance 1.0" when 0 remained; "Courtesy chit +1.0 · Balance 1.4" when 0.4
  remained — copy uses the `{balance}` placeholder; "No one sits out on the
  Pool's account"). Before the Turn a balance below 1 chit shows "1 courtesy
  chit at turn".
- **Window:** slips accepted `t ∈ [0, 50)` of each period for the turn at the
  end of that period.
- **One open slip per Warden** per period. It can be changed or torn up until
  close; at t = 50 it locks ("Books closed").
- **Stake:** whole chits, **1 to min(25, floor(balance))**. Quick-set chips
  are `1`, `5`, `Max` = min(25, floor(balance)). A lower stake is as easy as a
  higher one; the default is 0 until the player chooses.
- **Payout:** `multiplier = floor2(0.95 / p_i)` (min 1.01);
  `return_tenths = floor(stake_chits × 10 × multiplier)`. Win credits
  `return_tenths` (stake included); loss keeps the stake (already debited);
  cancel / tear-up refunds `stake_chits × 10` tenths. Example: 10 chits at
  1.90× → `floor(100 × 1.90) = 190` tenths = 19.0 chits, net +9.0; a 1-chit
  stake at 1.90× returns 19 tenths = 1.9 chits, net +0.9. The 95% claim is true
  at every stake size.
- **Cancel:** before t = 50, "Tear up slip" refunds the stake (in tenths) and
  clears the ticket.
- **No bet is a valid choice.** The UI never auto-places a slip, never
  pre-fills a large stake, and never re-stakes after a loss. The only nudge
  is the ticket chip pulsing while the window is open.
- **Guardrails:** no borrowing, no stake changes after close, no odds boost,
  no cash-out, no cash framing. The slip footer always reads: "Chits are play
  money with no cash value. The Pool returns 95%; the other 5% keeps the
  lamps lit." The sheet shows a session line: "Staked 12 chits this session."
- **Outcome order:** the tide turns to the atoll whose square contains the new
  hotspot. If (exceptionally) the hotspot snaps to a cell not inside a
  candidate atoll, that turn is void: all stakes refunded and a "Tide called
  off" line is logged. (The geometry check makes this near-impossible; define
  it anyway.)

### 4.4 Tidebook lifecycle (UI states)

| State | Trigger | Sheet | HUD |
|---|---|---|---|
| **Idle / open** | `t < 50`, no slip | Candidate cards with %, payout, crowd split, 0-default stake stepper, "Sign slip" | Ticket chip: "Tidebook · closes 0:32" |
| **Slip drafted** | stake > 0, not signed | Review step inside slip: atoll, %, stake, return, rule, close time; primary "Sign slip · 10 chits"; Cancel distinct | chip unchanged |
| **Slip placed** | Signed, `t < 50` | Stamped receipt: atoll, stake, pays, return, "Tear up slip" | Chip shows pick: "Siren Atoll · 10 chits · 0:18" |
| **Books closed** | `t ∈ [50, 60)` | Dimmed candidates, lock icon, "Books closed. The tide turns in 0:07." | Signed: "Slip locked · 0:07"; no slip: "Books closed · 0:07"; hourglass pulse |
| **Turn / settle** | `t = 0` new period | If slip: result card + ledger row (persists in place until Next tide/Close); else quiet "Tide turned at [Atoll]" toast | Dial bell; result ribbon under dial |
| **Win** | Settlement matches | "The tide turned at Siren Atoll. Your slip returns 19 chits (+9)." + new balance + next window | Ribbon with check icon + brass tint |
| **Lose** | Settlement differs | "The tide turned at Gale Harbor. The sea keeps this one." + next window | Ribbon with dash icon; no red flash |
| **No slip** | Turn | nothing to settle; ledger unchanged | Quiet turn toast |
| **Mid-session start** | join at `t ≥ 50` | "Books are closed for this tide. Next slips open in 0:06." | Chip "Books closed · 0:07" |
| **Balance below 1 chit (before Turn)** | balance falls below 1 chit pre-Turn | "Not enough chits for a slip. One courtesy chit arrives at the turn."; stake disabled | Chip "1 courtesy chit at turn" |
| **Courtesy at settlement** | after outcome, `balance_tenths < 10` | Same result adds "Courtesy chit +1.0 · Balance {balance}" | Result/ledger row carries the courtesy line |
| **Draft at Turn** | unsigned draft when Turn fires | Discarded; `Next tide` opens the editor at stake 0 and requests a fresh glance | Chip returns to the new window state |

### 4.5 Almanac tab

Inside Captain's Log → Tidebook: session record, net chits, best call,
current/best streak, a 9-atoll "Landing Book" row per atoll ("Called right 2×",
"Yet to call"), and the crowd-split note. One-card explainer: "Two to four
atolls are in reach each tide. The odds come from the reef's geometry, not the
crowd. The Pool returns 95%; 5% keeps the lamps lit. Chits have no cash value."
The first correct call at an atoll stamps that atoll's landing row.

---

## 5. The expedition layer (regular fishing, market, progression)

This layer is the calm between tides and the source of the long loop. It
reuses the current game data and feel, renamed and reorganized.

### 5.1 Cast → catch

- Cast: stay still, target fishable water within 80 u (reticle; invalid
  reasons shown live on desktop, on touch a short ring preview + reason chip).
  Zone gate by launch tier; Hush does not disable ordinary fishing. While the
  line waits for a bite, the primary becomes `Reel in` (tap/Space) and moving
  also cancels the cast cleanly.
- Bite: 3–15 s (Bite Speed and Wake/Wake-adjacent bite rules shorten), 1–2
  nibbles, then the bite ring/submerged bobber. Hook within 500–1,500 ms
  (shown as a shrinking ring, audio cue, haptic).
- Fight: existing hold-to-reel, five fish styles, 8–30 s. Jumper "LEAP!"
  telegraph stays.
- Landing:
  - **Ordinary catch** (common/rare, not new, not personal best, not
    trophy/record): **Catch Ribbon** slides in above the action area
    (non-blocking, 2.2 s): species, weight, value, "hold 7/15". Tap/click
    expands to full Catch Card.
  - **Special catch** (new species, personal best, trophy/record class,
    legendary): **Catch Card** dialog (same anatomy as today, redesigned).
    If a card would block (live Titan fight or the closing window Last
    call–Hush), it defers to a persistent ribbon and opens after the Turn or
    fight; dismiss by button, backdrop or Esc/Space after 150 ms guard. Never
    600 ms lockouts.
- Hold: capacity 6 / 15 / 30 by launch. Hold-full blocks ordinary casting
  until sold (a valid Wake cast is still allowed; Titans use no hold slot);
  prompt offers `Set course` to the nearest station and highlights Dock.
- Fish data: 23 species across the 3 zones, same weights/values/rarity/fight
  styles (content can be renamed only if narrative requires; names currently
  are real species and feel at home).

### 5.2 Stations & Quartermaster

- Sixteen atolls are the sixteen Bureau stations. Docking range ≤140 u of station
  centre. In range the primary becomes `Dock & sell` (hold non-empty) or
  `Dock` (hold empty), opening S8 docked; direct tap-water still casts when
  idle. `Set course` is the one travel verb (water or station pins): it
  auto-sails at fixed core speed, cancels on stick input, a new pin, arrival
  or sheet open, and never changes speed.
- **Dock** opens Quartermaster sheet (desktop right rail; phone bottom sheet)
  and shows a one-tap **"Sell all · $X"** primary button if the hold has fish.
  No separate anchor state is needed. Leaving is just sailing.
- Quartermaster is browsable anywhere (catalogue mode) with a persistent
  location chip; **transactions require docked state**. This removes the
  current dead-panel problem while keeping the station meaningful.
- Tabs (segmented control): **Sell** | **Launches** | **Crates** | **Gear**.

| Pane | Content | Key states |
|---|---|---|
| Sell | Hold contents grouped by species, total value, "Sell all"; empty state "Your hold is empty. The Quartermaster is not offended." | docked+fish; docked empty; away→"Nearest [Station] · 420 m · Set course" |
| Launches | 3 cards: Station Skiff (owned), Bay Survey Launch $100, Offshore Cruiser $750* | affordable/docked; not next tier; away; owned (badge) |
| Crates | 3 supply crate cards: Tackle Tin $10 (20 max; ← Station Skiff), Surveyor's Crate $50 (30 max; ← Bay Survey Launch), Deep-Sea Case $300 (unlimited; ← Offshore Cruiser) | unlocked by launch; odds bar + plain odds + guarantee meter; sold out; away |
| Gear | 6 skills with current effective %, bar toward cap, plain description | read-only summary (upgrades come from crates) |

*Launch prices are proposed tuning; they are data, not architecture. Existing
prices were $100/$1250; the lower top tier is proposed to fit a 20–40 minute
fun-round session. Marked tunable.

- Launches change hold capacity and zone access, not movement speed (core
  movement is fixed). Copy must never promise speed.

### 5.3 Supply crates (formerly "loot boxes")

- Opening a crate costs cash at a docked station, then a **choose one to
  keep** step: three cards flip/reveal in sequence (existing flip-pick
  pattern), each showing tier, skill, and boost %; the player must keep one.
  The pick is server-authoritative and survives reconnects only while the
  session lives.
- **Launch gating:** Tackle Tin ← Station Skiff (owned), Surveyor's Crate ←
  Bay Survey Launch, Deep-Sea Case ← Offshore Cruiser.
- An already-open S15 pick continues across the closing window; no new
  crate purchase or S15 starts between t = 45 and 60.
- Names and copy avoid casino language: "Supply Crate", "Field upgrade",
  "Choose one to keep", "Guaranteed Epic in N crates" instead of "pity".
- Odds breakdown remains visible on the crate card and is live from the crate
  data (common/rare/epic/legendary with soft-pity math in
  `data/game_data.json`); sample values in copy decks are placeholders, never
  shipped constants.
- **Gear skills** (6, same caps & diminishing returns): Reel Speed, Line
  Strength, Rod Control, Market Sense (renamed from Market Price), Lure Luck,
  Bite Speed. Plain descriptions:
  - Reel Speed — catches come in faster
  - Line Strength — the fish slips less while you fight
  - Rod Control — taller catch bar (easier to keep the fish in)
  - Market Sense — fish sell for more at the Quartermaster
  - Lure Luck — rarer and bigger fish
  - Bite Speed — shorter waits between casts

### 5.4 Captain's Log

A single almanac sheet/rail with four tabs and a shared header (rank, total
stamps, session clock). Badges on tabs when something new is added.

| Tab | Entry structure | Empty / mystery states |
|---|---|---|
| **Titans** | 6 entries: big numbered silhouette, name, style pip, 3 stamp slots, personal best weight, 3 field-note lines (unlock per stamp), bounty table | Undiscovered: "Unrecorded" + silhouette + "Surfaces on tide 1 of 6" style hint? Forecast teaches; show name after first sighting (period passed) or first landing. Stamp slots show requirements "1 / 2 / 3". |
| **Sea Life** | 23 species grouped by 3 zones; progress bar per zone + completion reward ($50/$400/$2500); row with art/silhouette, rarity, size range, price, personal best | Unseen silhouette; "Not yet recorded"; zone complete state with stamp. |
| **Tidebook** | Record: wins/losses, net, best call, streak; 16 atoll landing-count rows; explainer | No slips yet: "Your first slip is on the Bureau"; no shaming. |
| **Stations** | 16 atolls: crest, name, call sign, 2-line dossier, "Visited / Not yet visited", station perk line (flavour only) | Locked dossiers are shown as tantalizing one-liners (not hidden). |

### 5.5 Warden rank (visible status)

Rank index 0–7 is carried in the free top 3 flag bits. Thresholds by total
Captain's Log stamps + discovered species (simple points):

`points = titan_stamps + floor(sea_life_seen / 4)`
Thresholds: 0, 1, 2, 4, 7, 10, 14, 18 → ranks 0..6 by points. Rank 7
"Keeper of the Almanac" requires both the 18-point threshold and Full Almanac
(all 18 Titan stamps); sea-life points alone advance ranks 0–6 only.
Final names (canon, from `STORY_BIBLE.md`): Deputy Warden → Tide Warden →
Wake Watcher → Linekeeper → Reef Inspector → Stormreader → Titanographer →
Keeper of the Almanac".

---

## 6. Economy & pacing

- **Currencies:**
  - `$` **cash** (wallet): the only spendable money. Earned from selling fish,
    Titan bounties and stamp bonuses. Spent at the Quartermaster (launches,
    supply crates). Never comes from the Tidebook.
  - **Chits**: Tidebook-only play money with no cash value. Start with 20 per
    session; one courtesy chit at the Turn whenever balance is below one chit; never bought,
    sold, exchanged or transferred.
  - **Tide Marks**: core USE balance (Dredge), a non-spendable score shown in
    the Captain's Log header/help. Dredge is the existing core USE action with
    its core award and core cooldown; the extension invents no reward table or
    cooldown. The six find names are cosmetic labels for the six core outcome
    tiers ("Dredge find", never "Tide-find"); the reward shown is the amount in
    the core USE reply. Never mixes with `$` or chits.
- **Sources of `$`:** selling fish; Titan bounties; stamp bonuses.
- **Sinks of `$`:** launches ($100, $750 proposed), supply crates
  ($10/$50/$300).
- **Tidebook economy:** 20-chit session allowance in tenths; whole-chit
  stakes 1–min(25, floor(balance)) escrowed on signing; returns in tenths
  (`floor(stake × 10 × multiplier)`), 95% returned in chits, 5% sink; 1.0
  courtesy chit at settlement when balance_tenths is below 10; no connection to `$`.
- **Session pacing targets** (to validate in playtest/prototype):
  - 0–1 min: Start → first catch → Turn bell, first sight of Wake/Titan.
  - 1–3 min (first session): first Titan tag ($30–$125 range incl.
    bounty/stamp), first Tidebook slip signed before 0:50 and settled at Turn.
  - 5–10 min: Bay Survey Launch ($100) within reach; first crate opened;
    2–4 stamps.
  - 15–30 min: Mid-Sea species; multiple Tidebook cycles; 6–10 stamps;
    Offshore Cruiser starts to feel reachable.
  - 30–60 min: Deeps; Titan stamps silver; full-almanac is a stretch goal.
- **Anti-frustration:** the first cast after joining gets a shortened bite;
  repeated spooks never cost money; the 20-chit allowance and a courtesy chit prevent
  dead ends; free tier stays viable; all titans landable with starting gear;
  no energy timers.
- **Tuning variables** (one table, data-driven): titan bounties,
  per-titan band odds (default ordinary/trophy/record 85/12/3), stamp bonuses,
  chit allowance/cap, multiplier edge, launch prices, crate odds (existing),
  species tables (existing), fight params.

---

## 7. Social design

- **Crowd legibility:** 1,000 players within view are rendered with rank
  chevrons, launch type, activity, hooked/tagged telegraphs and nameplates
  that appear at useful zoom; wake crowd count shown near the dial when in
  range. V1 also gives every Warden zero-byte client-derived variety (station
  pennant, launch/cosmetic variation) from a stable ID/flags — no wire cost —
  so the launch build never reads as 1,000 identical skiffs. The world should
  read as "a working fleet", not particle noise.
- **Chat:** local range (visible/nearby), 120-byte messages, 2 s cooldown,
  bubbles above speakers for 6 s and a persistent Radio sheet. Default feed is
  Bureau dispatches + system lines; player chat is opt-in visible via bubbles
  and the Radio sheet; no global toxic firehose.
- **Radio:** a client-side deterministic dispatcher (from tick/period/hotspot)
  + self events + nearby-player status-derived lines ("A Warden has tagged a
  Titan at Siren Atoll" derived locally when a nearby player's flag transitions
  to tagged, or delivered as a bounded nearby-viewer frame on that human
  action). `TAG_SEEN` and `TITAN_ESCAPE` are not world broadcasts. Zero extra
  bytes on the bot path, always on-topic, gives the world a voice.
- **No PvP, no trading, no parties** in this scope: the shared event and the
  crowd are the multiplayer.
- **Bots:** they never cast, bet, chat, dock or buy; they must look like
  ordinary Wardens sailing between stations and dredging. All visuals for
  them derive from core state only.

---

## 8. First-session script (adaptive)

The client knows tick, hotspot, own position, hold, wallet, chits, stamps and
a local "orientation" progress bitmask (persisted locally so tips are not
repeated after refresh).

**Join screen (one-tap):** title, locked promise ("One shared sea. A Titan
every 60 seconds. Cast, tag it, call the next tide."), a single primary
**"Start your watch"** button, and compact toggles for Sound, Captions and
Haptics (Haptics omitted when unsupported; all default on; audio unlocks on the
join tap). The call sign is auto-assigned ("Warden 27") with an optional inline
edit for players who want their own; no required name field, no tutorial deck.
Loading state while core + gameplay data arrive; clear retry if offline
("No answer from Station One." / "Check your connection and try again." /
`Try again`). Tiny note: "Sessions live in memory — refreshing starts a fresh
watch." 

**Orientation ladder** (non-blocking, one hint at a time; skippable from
Settings; each step completes on event, not on a timer):

1. **Cast** — hint near action button: "Tap the water to cast." (desktop:
   "Click the water or press Space to cast.") -> completes on cast.
2. **Catch** — "Bite! Tap now." / "Hold to keep the fish in your bar." ->
   completes on first landed fish. After landing, a single toast: "Logged."
3. **Read the tide** — dial highlights; "The tide turns in 0:37. A Titan is up
   at [Atoll] — follow the gold wake." Chart pin + compass. -> completes when
   entering the Wake radius (or after the first turn, re-point to new Wake).
4. **Titan** — inside Wake: "Cast in the Wake!"; bite/hook/fight as normal
   with a one-line tip per stage; -> completes on first tag. Stamp celebration
   is the reward, no extra tutorial modal.
5. **Tidebook** — introduced only in an open window before 0:50, never during
   the Hush (first open window after a tag or after the first Turn; a player
   who joined in Last call or Hush gets this step in the next open window).
   The ticket chip pulses; "The Pool gives every Warden 20 chits. Pick where
   the tide turns next." -> opens the slip sheet; completes on signing a slip
   or closing the sheet (skipping is fine). At the first settlement the result
   ribbon explains win/loss. A small caption on the sheet: "Chits are play
   money. No cash value."
6. **Dock** — when hold non-empty or within 140 u of a station: "Dock to sell
   your hold and refit." -> completes on opening Quartermaster and selling.

After step 6 (or on skip), the orientation card collapses into a small
"?"/Help entry. The ladder never blocks input; prompts queue, never stack. If
the player does a later step early (e.g., docks before step 6), mark all
prerequisites complete automatically.

**Adaptive messages when joining mid-period:** if `t ≥ 50` at join: "The
Hush — the tide turns in 0:07. Watch the dial."; if `t < 50` and no first
step done, normal cast hint.

---

## 9. States, errors, edge cases

| Situation | Gameplay rule | UX |
|---|---|---|
| Cast while moving | Cancels/sets line | Existing rule: moving cancels cast; UI hint "Stop to cast" near button while moving |
| Line out waiting for bite | Primary becomes `Reel in` (tap/Space); movement cancels cleanly | No trap; returns to `Cast`; no cost |
| Snapping! | Fish outside the bar; line progress drains faster, never instant fail | Gauge shows `Snapping!` text + shape + colour |
| Pending Titan bite at 0:50 | Cancels calmly at the Hush ("The Titan dived before it bit."), no lockout | Fight already hooked continues across Hush/Turn |
| Special catch in fight or closing window | Catch Card deferred; persistent ribbon | Card opens after Turn/fight on tap |
| Cast out of range | Reject | Reticle clamps to 80 u ring / inline reason; toast on touch |
| Cast in locked zone | Reject | reason "Needs Bay Survey Launch" + link to Launches |
| Hold full | Ordinary cast rejected; valid Wake/Titan cast still allowed (Titans use no hold slot) | "Hold full — dock at [Station] to sell" with `Set course` / `Dock & sell` |
| Titan hook during Hush | Not a titan cast; ordinary fish | Wake dimmed + "Titan diving" label; toast if cast inside wake |
| Already tagged current titan | Ordinary fish | world tag marker above own boat; log hint |
| Escaped Titan | Can re-cast until Hush | "It slipped the line — it's still up" toast; no penalty |
| Double-tap action | Client debounce 120 ms; server seq validation | no visual glitch |
| Input during sheet | Movement suppressed while sheet open; world dims slightly | sheet close returns focus |
| Tidebook chits balance below 1 chit | Sign disabled; at settlement after outcome, if balance_tenths < 10 credit +10 tenths | Pre-Turn: "Not enough chits for a slip. One courtesy chit arrives at the turn."; result: "Courtesy chit +1.0 · Balance {balance}" |
| Unsigned Tidebook draft | Discarded at Turn; `Next tide` opens editor at stake 0 + fresh glance | Draft is not a slip until signed |
| S6 live fight HUD | Dial, ticket chip, wallet and hold stay visible but inert (no sheets) | No sheet can open mid-fight |
| S15 in closing window | An already-open pick continues; no new crate purchase/S15 starts t = 45–60 | Existing S15 stays until Keep |
| Tidebook books closed while sheet open | No bet/cancel | Locked sheet state with countdown; fields freeze |
| Join in Hush | No slips this turn | Chip "Books closed · 0:07"; S10 read-only "Books are closed for this tide. Next slips open in 0:06." |
| Refresh / disconnect | Session lost (no accounts) | Auto-reconnect attempt 3 s with `C_RESUME`; if fail: "This watch has ended." / "Sessions live in memory, so this watch cannot be rejoined." / `Start a fresh watch`; save name/settings/tips only |
| Name invalid/empty | Server validates; ASCII `[A-Za-z0-9 _.-]`, 1–16 characters | inline helper: "Letters, numbers, spaces, `_ - .` · 16 characters"; empty submit error "Call sign can't be empty. Use Warden 27 or type one."; default suggestion |
| Duplicate/out-of-order extension frames | seq numbers; ignore stale | no UI effect |
| Rapid actions | Server rejects with reasons | toast copy; never silent |
| Reduced motion | all animated flourishes have static fallback | settings toggle + OS media query |
| Muted audio | WebAudio not started until gesture; persist mute | join screen sound toggle |
| Off-hotspot / far from everything | regular fishing works anywhere | no dead states; compass to nearest station on chart |

---

## 10. Scope, build order, cuts

**V1 (must ship for the first build)**

- Session join/sync, core movement, cast/bite/hook/fight/catch, hold, sell,
  launches (3), supply crates (3), six gear skills, 23 species data.
- Titans: all 6 on the 6-cycle, 2 phases (The Ledger 3), Wake bonus,
  bounties, stamps, Captain's Log entries, status bits, Tide Dial + forecast.
- Tidebook: candidate/odds computation, slips (one open, change/cancel),
  20-chit allowance + courtesy chit, settlement, result ribbon, almanac tab,
  ticket chip, crowd-pool glance.
- Radio/chat, onboarding ladder, Settings & Help (one scrollable sheet: Sound
  & feel · Controls & reading · Help · About), mobile bottom sheets, desktop
  rail, chart sheet; zero-byte client-derived station pennant/launch/cosmetic
  variety for the crowd (from stable ID/flags).
- Determinism tests (fight sim parity, odds parity, titan cycle), protocol
  golden frames, zero-extension-bot-run verification.

**V1.1 (nice after first build)**

- "File dispatch" export: a client-generated PNG / copyable session postcard
  (Titans tagged, slips called, atolls visited, Warden rank) — zero wire cost,
  strong community-vote artifact.
- "Station of the Tide" board on the chart (zero wire cost; the V1
  client-derived station pennants/launch variety already ship).
- Field-note illustrations/lore per stamp; station dossiers fully written;
  more combat juice per titan (screen shake, wake silhouettes, calls);
  refined audio cues; full stats/history; accessibility extras; deterministic
  weather/ambient art.

**Cut order if schedule bites** (drop from the end)

1. Stations tab dossiers → simple 9-card grid.
2. Titan roster 6 → 3 (The Commodore, Old Perigee, The Ledger; cycle 3).
3. Supply crates 3 → 1 (Tackle Tin only; keep pick mechanic).
4. Launches 3 → 2 tiers (drop Offshore/Deeps; keep gear hooks).
5. Forecast beyond next titan; Field notes; Radio deterministic flavour
   lines.
6. Deep stats for Sea Life → keep dex list & completion.

**Explicit non-goals for this version**

- Accounts, persistence, leaderboards across sessions, trading, parties,
  PvP, real-money anything, new maps, terrain or movement changes, engine
  edits (other than the agreed host seam by implementation team).

---

## 11. Live tuning & fairness notes

- **Server authoritative** for: cast validity, Titan selection (period
  cycle), bite window (server tick + RNG seed for the cast), fight replay
  (client sends hold toggles; server replays deterministic sim), bounty /
  band roll / weight, Tidebook candidates/odds/settlement/courtesy, wallet,
  cash/hold, crates/upgrades, chat validation, stamp awarding, rank and
  status flags.
- **Client predicts** only what it can derive: period phase, titan identity/
  forecast, hotspot atoll, odds preview, UI states. Any mismatch is corrected
  by the reply to an explicit request (`C_SYNC`, `C_RESUME`, `C_TIDE_SETTLE`,
  `C_TAG`) — never a silent push or polling loop.

### 11.1 Transport & authority contract

- **Hidden future draw.** The next hotspot jump is drawn server-side and held
  unrevealed until the Turn. Clients preview odds only from the current
  hotspot geometry; no tick, hotspot, forecast or seed exposes a derivable
  next position. A void-turn settlement still returns its graded reply.
- **Settlement:** a slip-holding client sends idempotent `C_TIDE_SETTLE`
  (keyed by period `k`) on the first tick of the new period and renders the
  server's actor-only `S_TIDE_RESULT` (outcome, return, new balance, courtesy
  line). No broadcast, no polling, no join snapshot. Retries with the same `k`
  return the same result.
- **Tag:** the final `Tag` sends `C_TAG`; S14, stamp, bounty, rank and the
  status-5 marker show only after the server reply. The 40 s timeout freezes at
  100% progress. `C_TAG` is idempotent per tide.
- **Pool glance:** `C_TIDE_GLANCE` when the Tidebook sheet opens; one reply,
  no stream, no effect on odds.
- **Join/reconnect:** `C_SYNC` returns the initial profile (wallet, hold,
  launches, log, rank, chits, current slip, pending S15 pick); `C_RESUME`
  re-establishes a dropped session and restores the authoritative state.
- **Named occurrences are not broadcasts.** `TAG_SEEN` / `TITAN_ESCAPE`-style
  feed lines derive locally from nearby flag transitions or from bounded
  nearby-viewer frames sent on a human action; they are never world broadcasts.
- **Bot path:** zero per-tick gameplay calls or extension bytes on bot-only
  ticks; no per-tick scans. Extension sends occur only in reply to a human
  action or an explicit client request above.
### 11.2 Randomness, tunables, fair-play & performance

- **Randomness:** cast-level outcomes seeded per action by server and
  disclosed in replies (species, weight, bite delays, titan bite window);
  same model as current fishing so bots/fair-play audits stay familiar.
- **Tunables table** lives in a single `gameplay` data file; prototype
  controls are only for copy.
- **Fair-play:** no bot special-casing; extension frames only actor replies
  + bounded, explicit-action local events; no continuous streams.
- **Performance guards:** zero gameplay calls/allocations on bot-only ticks;
  timers sparse via `next_due` compare; join profile only on explicit client
  sync; status bits written only on player actions; monthly (per build) parity
  gates on synthetic 20k tick, allocs/tick, 6k hold and official-style bytes.

---

## 12. Resolved questions (post-review locks)

All items below are locked unless marked tunable; the full resolution record
is in §13 and `COPY_DECK.md §17`.

1. **Title:** locked — `Openwater: Tides of Titans` as title, `OPENWATER
   PRESENTS` + `TIDES OF TITANS` as brand line/wordmark.
2. **Titan roster and proper nouns:** locked — The Commodore, Old Perigee,
   The Comma, The Harbourmaster, The Lampwick, The Ledger (canon in
   `STORY_BIBLE.md`).
3. **Offshore Cruiser price:** locked **$750** (tunable data); Bay Survey
   Launch $100.
4. **Chits:** locked — 20 starting chits, tenth-chit ledger, whole-chit stake
   1–min(25, floor(balance)), 95% return, 1.0 courtesy chit at settlement
   whenever `balance_tenths < 10`.
5. **Joining period:** live world clock (no per-player fresh tide); adaptive
   hints only.
6. **Supply Crates:** locked on day one — Tackle Tin ← Station Skiff,
   Surveyor's Crate ← Bay Survey Launch, Deep-Sea Case ← Offshore Cruiser;
   transparent live odds and one-of-three field upgrades. Third-party cut
   remains an implementation option only if schedule bites.
7. **Refresh / persistence:** locked — only call sign, settings and
   orientation bits persist locally; never game state. Sessions are in-memory
   "watches"; S13 copy is honest about it.

---

## 13. Locked resolutions applied (REVIEW P0/P1)

- **First session:** minute one = Start → cast → first catch → Turn bell /
  Wake + Titan call; first session (≤ 3 min) = tag → stamp → slip signed
  before t = 50 → settles at Turn. D16 kept; first Titan may arrive on tide 2.
  Ticket chip persistent from join; onboarding introduces Tidebook only in an
  open window before 0:50, never during the Hush.
- **Tidebook ledger:** tenth-chit balance/returns; whole-chit stakes
  1–min(25, floor(balance)) escrowed on sign; multiplier `floor2(0.95/p)` (min
  1.01); `return_tenths = floor(stake_chits × 10 × multiplier)`; courtesy +10
  tenths at settlement only when `balance_tenths < 10`; quick chips 1 / 5 /
  Max = min(25, floor(balance)).
- **Transport:** hidden future draw; `C_TIDE_SETTLE` → `S_TIDE_RESULT`
  (actor-only, idempotent by `k`); `C_TAG` action-reply (40 s timeout frozen
  at 100%); `C_TIDE_GLANCE`, `C_RESUME`, `C_SYNC`; named feed lines derive
  locally or from bounded nearby-viewer frames, not broadcasts; zero per-tick
  gameplay calls/bytes on bot path.
- **UI locks:** S1 = Sound, Captions, Haptics (omitted if unsupported); S12 =
  one scrollable sheet (Sound & feel · Controls & reading · Help · About), no
  tabs, On/Off toggles, no unexposed controlSize; in-range primary =
  `Dock & sell` / `Dock`; one `Set course`; `Reel in` line cancel; HUD ≤20%,
  rail 420 px, minimap 196×224, markers 48 px; two live regions
  (`#sr-status` polite; `#sr-alert` assertive for Bite and blocking errors).
- **Copy/canon:** S1 promise, S0, S13, S8 empty, `Slip stamped`, rule line
  "where the Wake surfaces", "fishable/clear water" for targets, metres in
  player copy, phase pills + chip priority, ASCII call signs, full launch
  button names, sanctioned form codes, live crate odds with Epic-or-better 13%
  sample, Dredge = core USE award/cooldown with cosmetic find names, canon
  tiers Common/Rare/Epic/Legendary, "Still on the line · [Titan]", S15 title =
  crate name or "Open Supply Crate".
- **Rules/edges:** band = server roll from per-titan odds (default 85/12/3) ×
  Wake bonus (Stampede promotes one step), rounded to whole `$` in Tag reply;
  `Snapping!` drains progress faster; pending Titan bite cancels at 0:50;
  hold-full allows Wake casts; unsigned drafts discarded at Turn; S6 HUD
  visible but inert; S10 Turn result persists; S7 special cards defer if they
  would block; S15 already open continues 45–60 but no new S15 starts; rank 7
  requires Full Almanac + threshold, ranks 0–6 by points; V1 ships zero-byte
  client-derived station pennant/launch/cosmetic variety, board to V1.1.
