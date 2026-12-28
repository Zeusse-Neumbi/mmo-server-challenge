# Decision Log — design draft v0.1

> **Historical draft log:** the standalone playable build is
> [`playable/`](playable/README.md) (merged to `main` in Epic #205) and its
> data is canonical where it differs from these v0.1 calls (16 atolls,
> 4,096 rays, 1/2/3 stamps, $30–$100 bounties, self-hosted fonts in
> `playable/fonts/`). Server wiring: [`WIRING_PLAN.md`](WIRING_PLAN.md).

Short record of product/experience decisions made while drafting. "Locked"
means downstream docs/prototype assume it; "Open" means flagged in `REVIEW.md`
or `GAME_DESIGN.md §12` for the user's review.

| # | Decision | Status | Why | Where |
|---|---|---|---|---|
| D1 | Design lives in a separate worktree/branch (`design/titans-tidebook`); no engine, server or client implementation here. | Locked | Protects v4 work; zero breaking surface. | `BRIEF.md` |
| D2 | Core myth: **The Bell Under the Reefs** — a drowned bell tolls every 60 s; where its note breaks the surface is the Wake; titans rise to see who called; the Bureau officially denies the Bell. | Locked (subject to story review) | Makes the core's 60 s hotspot rule feel authored; explains Tidebook as keepers' guesswork; warm-civic wonder not horror. | `STORY_BIBLE.md`, research/narrative |
| D3 | Titan roster of six on a fixed period cycle: The Commodore, Old Perigee, The Comma, The Harbourmaster, The Lampwick, The Ledger. | Locked (names open to tone pass) | Distinct silhouettes + fight styles; first/last titan bookend the cycle; matches Bureau/atoll lore. | `GAME_DESIGN.md §3`, `STORY_BIBLE.md` |
| D4 | **Chits** are Tidebook-only play money with no cash value (start 20, courtesy chit when balance is below one chit, 95% return). Cash `$` never enters or leaves the Tidebook. | Locked | Removes gambling/cash-out dark patterns; keeps Tidebook a social almanac game; core `USE` balance and wallet stay separate. | `GAME_DESIGN.md §4/§6` |
| D5 | One-tap entry: auto-assigned "Warden 27" call sign; name not required before play. | Locked | First interaction in ~1 tap; follows mobile onboarding research. | `GAME_DESIGN.md §8`, `UX_*` |
| D6 | Open Design binding = `kami` design system + `emil-design-eng` skill; project direction "Bureau of Titanology" (paper almanac + warm night HUD, Fraunces / Public Sans / IBM Plex Mono). | Locked | Only evaluated dual-surface system with AA contrast; emil gives live-interaction craft; avoids generic dark neon dashboard. | `.open-design.json`, `DESIGN_SYSTEM.md`, research/open-design-selection |
| D7 | Collection book is named **Captain's Log** (tabs: Titans, Sea Life, Tidebook, Stations). | Locked | Matches narrative voice; replaces "Fishdex"/"Field Log" drift. | `GAME_DESIGN.md §5.4` |
| D8 | Common catches show a non-blocking **Catch Ribbon**; Catch Card dialog only for new species / personal best / trophy-record / legendary. No 600 ms lockout. | Locked | Fixes modal fatigue in current client. | `UX_ARCHITECTURE.md`, audit issue 7 |
| D9 | Quartermaster browse-anywhere, transact-at-dock; "Dock" action appears within 140 u; sell is one tap when docked. | Locked | Removes dead panel problem; keeps station meaningful. | `GAME_DESIGN.md §5.2` |
| D10 | Canonical screen IDs S0–S15 used across UX docs and prototype (see `UX_ARCHITECTURE.md`). | Locked | Cross-doc consistency. | `UX_ARCHITECTURE.md` |
| D11 | World clock is live for everyone (no per-player fresh tide); onboarding adapts to current phase incl. Hush. | Locked | Keeps every client identical and zero server state. | `GAME_DESIGN.md §2/§8` |
| D12 | No new engine calls/bytes on bot path; gameplay is extension-layer + client-derived; status flags only written on actions. | Locked | Protects official score / top-5 eligibility. | `BRIEF.md` constraints, `GAME_DESIGN.md §11` |
| D13 | Tidebook crowd pool is a **glance** (request/reply) not a live pushed stream; odds are geometry-fixed, pool is social context only. | Locked | Avoids unsolicited extension traffic and fake-bot-liquidity problem. | `GAME_DESIGN.md §4.2` |
| D14 | Launch top price $750 (vs current $1,250); Bay stays $100. | Locked (price tunable) | Fits a 20–40 min session; purely data. | `GAME_DESIGN.md §12` |
| D15 | Supply crates kept on day one (re-skinned, transparent odds, choose-one), gating locked: Tin←Station Skiff, Surveyor's←Bay Survey Launch, Deep-Sea←Offshore Cruiser. | Locked | Core gear depth; wording avoids casino tropes; drop is still a one-line cut. | `GAME_DESIGN.md §12` |
| D16 | Onboarding first-Titan timing is adaptive (may take 1–2 tides depending on spawn); first-session promise is ≤3 min, not a first-minute tag. | Locked | Engine spawns are uniform; don't promise a first Titan in under 60 s. | `GAME_DESIGN.md §8` |
| D17 | Post-v1 extras: "File dispatch" export and station pennants / Station-of-the-Tide board. | Deferred (V1.1) — except zero-wire pennant/launch/cosmetic variety moved into V1 by review lock | High zero-wire vote value; crowd identity cannot wait because all flags bits are already spent | `GAME_DESIGN.md §10`, `REVIEW.md` |

## Post-review locks (draft v0.1a)

Applied across `GAME_DESIGN`, `UX_ARCHITECTURE`, `UX_MOBILE`,
`DESIGN_SYSTEM`, `COPY_DECK`, `STORY_BIBLE` after the independent review in
`REVIEW.md`. These supersede earlier wording in the docs if anything is missed.

- **First-session promise** replaces "first-minute promise": minute one =
  Start → cast → first catch → Turn bell and Wake/Titan call; the first session
  (≤ 3 min) contains tag, stamp, slip signed before 0:50, settlement at Turn,
  and dock/sell. No slip can be signed during the Hush; the ticket chip is
  persistent from join; there is no $5 slip.
- **Tenth-chit ledger:** balances/returns held in tenths; whole-chit stakes
  1–min(25, floor(balance)); signing escrows stake; return_tenths =
  floor(stake_chits × 10 × floor2(0.95/p)); courtesy +1.0 chit at settlement
  whenever `balance_tenths < 10`, credited in the same result; pre-Turn
  disabled state says "1 courtesy chit at turn".
- **Transport contract (GD §11):** hidden future hotspot draw; idempotent
  `C_TIDE_SETTLE` → actor-only `S_TIDE_RESULT` at Turn; final Tag is
  `C_TAG` → reply (S14/stamp/bounty wait); `C_RESUME`, `C_SYNC`,
  `C_TIDE_GLANCE`; named feed events are not broadcasts; 40 s fight timeout
  freezes at 100% until Tag; pending Titan bite at 0:50 cancels calmly;
  already-hooked fights continue.
- **Primary action map:** in station range primary is `Dock & sell` (fish) /
  `Dock` (empty); tap-water still casts; `Set course` is the only travel verb
  (auto-sail at fixed core speed, cancels on input/new pin/arrival/sheet);
  waiting line shows `Reel in`; hold-full blocks ordinary cast but Wake casts
  are allowed.
- **S1/S12 lock:** S1 toggles Sound, Captions, Haptics (omit if unsupported);
  S12 is one scrollable sheet with Sound & feel / Controls & reading / Help /
  About, On/Off toggles, Haptics disabled-with-reason, Quality and Reduced
  visuals included.
- **Copy locks:** S1 promise "One shared sea. A Titan every 60 seconds. Cast,
  tag it, call the next tide."; S0 "No answer from Station One." / "Try
  again"; S13 "This watch has ended." / `Start a fresh watch`; S8 empty "Your
  hold is empty. The Quartermaster is not offended."; "where the Wake
  surfaces" in the Tidebook rule; "fishable/clear water" for valid targets
  ("Open water" is a phase only); metres `m` in player copy; ASCII call signs
  1–16 chars; launch buy buttons use full names; S15 title is the crate name /
  "Open Supply Crate".
- **Mechanics/edge locks:** Titan band odds 85/12/3 (tunable) with Stampede
  promoting one step; Dredge = core USE award/cooldown and Tide Marks = core
  balance (no invented reward scale; finds are cosmetic names); crate gating
  Tackle Tin←Station Skiff, Surveyor's Crate←Bay Survey Launch, Deep-Sea
  Case←Offshore Cruiser; rank 7 needs Full Almanac (18 Titan stamps); S6 HUD
  visible but inert; unsigned drafts expire at Turn; special Catch Cards defer
  past the Hush; new S15 purchases pause 45–60; zero-wire station pennant /
  launch / cosmetic variety ships in V1.
- **A11y locks:** `#sr-status` polite for milestones/results/hook/phase/tag/
  slips, `#sr-alert` assertive only for Bite and blocking errors; rail 420 px;
  minimap 196×224; HUD ≤20% of phone viewport; chart markers 48 px; phase
  pills `Surfacing → Open water → Last call → The Hush`, Turn = Surfacing pill
  + "The tide turns"; ticket chip priority as in `COPY_DECK`; loading timeline
  300 ms / 4 s / 8 s.
