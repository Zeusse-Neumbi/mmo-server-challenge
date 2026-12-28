# Current Product Audit — Openwater v3 web client & game UX

**Scope:** static inspection of `web/index.html`, `web/style.css`, `web/app.js`, `web/client/*.js`, `web/fish.js` (+ `web/fish/`), `web/sim.js`, `web/terrain.js`, `data/game_data.json`, `docs/CORE.md`, `docs/PROTOCOL.md`.
**Method:** code reading and judgement; no server was run; no screenshots exist in the repo. Line refs are to the current worktree.
**Purpose:** tell the *Tides of Titans* redesign what to keep and what to kill. This is not a bug tracker for the ship build.

---

## 1. Complete UI inventory (every screen, panel, modal, overlay, control)

### A. Join gate — `#join` (fixed overlay over the live ocean, camera idles near Emerald Reef)
- **Trigger:** page load; hidden on `connect()` (`net.js:43`). Backdrop is the real canvas (`app.js:37-38`).
- **Contents:** logo mark, H1 "Openwater", 3-line blurb, name input (`maxlength=16`, required, autofocused once `game_data.json` loads), "Start fishing" button, `.join-keys` row.
- **State:** submit does nothing if `st.G` is still loading (`app.js:45`) — silent fail. Name validity rules are server-side only.

### B. Top bar — `#topbar` (always visible)
- **Brand:** mark + "Openwater" word (word hidden ≤640px).
- **Zone strip — `nav#zones`:** 3 `.zone-btn` spans rendered from `renderZones()`: zone icon + name, `.active` = zone of `me`, `.locked` = lock icon + `title` tooltip naming the required boat. **Not clickable** (looks like a segmented control; `style.css:357-359`). Labels hidden ≤640px.
- **Wallet block:**
  - `Cash` → `#money` (`$0.00`, tabular).
  - `#goal` → boat-goal progress bar + "`$X to <next boat model>`" or "Buy the X!"; hidden when top boat owned and hidden by CSS below 1180px.
  - `Cooler` → `#cooler` (`n/cap`, turns red when full) + `#cooler-value` (client-side estimated catch value, green).
  - `#sell` "Sell catch" button: disabled when cooler 0; click → SELL if at market, else toast with nearest market distance; during fishing → "Land your fish first" (`shop.js:220-224`).

### C. Stage overlays (inside `#stage`, over `#scene` canvas)
- **`#hint`** — single top-center pill, one line, driven by `updateHint()` 1×/frame. States in priority order: bite alert `Bite! Press Space or click` / `Bite! Tap now` (`.alert`, 20px amber); `Wait for the bobber to go under.`; `Setting the hook…`; blank while fighting/fishing; inside atoll: `Press E / Tap here to anchor at <Market> and auto-sell your catch` (`.good`, `data-act="boat"`, clickable) or `…to set sail (your catch sells…)`; anchored: `Anchored at <Market>… Sail to the open layer-0 water to move freely.`; within market radius: market copy + sell hint; cooler full → nearest market + distance; can afford first boat → "Buy it at any Reef Market"; moving → blank; default: `Point at the water and click or press Space to cast` / `Tap the water to cast`.
- **`#banner`** — transient title card (2.6 s): zone change (name + `ZONE_SUB`) or entering 220u of a market ("<Market>" / "Reef Market · sell your catch, buy boats and boxes"). `aria-hidden`.
- **`#toast`** — 2.8 s bottom-center pill (`role=status`): cast errors, REJECT copy, trap haul `Crab trap: caught <loot> (+$X)`, "The Big Frenzy moved! Follow the gold ring on your chart.", sold total, kept upgrade, "You cast into the frenzy…", escape/spook/miss copy.
- **`#chart`** — minimap card, bottom-left. Header "Archipelago chart" + `N nearby`; 180px canvas (360px backing); legend You / Atolls / Frenzy. **Hidden at ≤640px on coarse pointers**; legend hidden ≤900px.
- **`#keys`** — desktop cheat-sheet card shown for 45 s after `connect()`: WASD sail · Click/Space cast & reel · T haul crab trap · E anchor/auto-sell at a Reef Atoll · Enter chat (`index.html:42`).
- **`#stick`** — 112px thumbstick, bottom-right, coarse pointer only (`#stick` 8-direction quantised, `input.js:126-146`).
- **`#fight` panel** — shown on `F.FIGHT`, hidden on `endFishing()`: `.fight-title` (one of 5 `STYLE_TITLE` lines), 150×420 `#meter` canvas at `min(420px,52vh)` (coarse: `min(336px,40vh)`), `.fight-help` ("Hold Space or the mouse…" / touch variant). Desktop right-center; coarse `right:140px`; coarse ≤640 bottom-left.
- **Canvas-drawn overlays** (`render_world.js`, `render_entities.js`):
  - Aim reticle + 80u cast-range dashed ring + valid(invalid) line and inline reason chip (desktop pointer only, while idle and no modal).
  - Anchor chevrons + pixel pill at the player near atolls: `E · anchor & sell` / `Tap · anchor & sell` (coarse) — **the pill is not clickable; the tap target is the separate top `#hint` pill**.
  - Off-screen Big Frenzy edge compass arrow + distance pill `Big Frenzy {d}u`.
  - Hotspot in world: gold iris, dashed rotating ring, 46 bait-splash particles, 12 gulls with shadows, label pill `Big Frenzy · bites come fast`.
  - Atoll name pills (zoom ≥1.4 or at market), market-radius dashed rings (140u), gold pulse rings if hotspot within 320u of an atoll, sand square, market platform art, structures (9 rigs, 13 wrecks, 14 reefs with fish shadows).
  - Zone rings (450u white dashed, 1150u gold dashed) with bobbing buoys; depth halos; wave shimmer in three zone tints.
  - Boats/anglers/wakes, ⚓ pill when anchored, fishing rod + line + bobber, red/white bobber + pulsing `BITE!` (self) / `!` (others), thrash rings, name pills (self always, others zoom ≥1.8, collision-skipped), 6 s chat bubbles, zone/atoll labels.
  - FX: splash, nibble ring, floating `+$X`.

### D. Side panel — `#side` (always visible; 4 flat tabs, 32px tall)
- **`Shop` tab** (`renderShop`): town card — `.here` ("You're at the floating market…") or away ("Shop at any Reef Market · Nearest is <name>. Sail within 140 units…" + live `town-arrow` "`N units ↑/↓`" updated 2×/s); heading **Loot boxes** (3 cards: icon, name, sub, price button, stacked odds bar, legend with boosted ▲, "Odds per card · N% chance of Epic+ in this box · N left", pity boost note); heading **Boats** (2 cards: SVG plate, model, `length/name · unlocks <zone> · cooler N`, Owned badge or price button, save bar + "$X to go"). Buttons disabled on locked/sold out/unaffordable/pending box; `away` only dims non-disabled buttons.
- **`Upgrades` tab** (`renderUpgrades`): lede + 6 stat rows (name, effective `+x.x%`, gradient bar, description, "% collected", "max +N%").
- **`Fishdex` tab** (`renderDex`): "N of 23 species caught" + bar; zone headers with completion reward; rows = fish SVG (silhouette if unseen), tier dot + name, typical range · record · `$x.xx/lb` or "release only", personal best + count this trip, server best + holder.
- **`Anglers` tab** (`renderAnglers`): "Within sight · N" (max 40 rows: avatar dot, name, boat, activity chip Waiting/Bite!/Fighting/Crab trap, distance; empty-state copy), then "Big catches on the radio" (up to 12 feed rows: fish art, species, angler, trophy/record tag, weight).
- Tab switching (`showTab`) lazily renders dex/anglers; anglers re-renders every ~2 s while active.

### E. Social column — `#social` ("Reef radio")
- Header with antenna icon, `#online` = "`N nearby`" (ents + self, same string as the chart header); `#feed` (`aria-live=polite`, 200-message cap) mixing global FEED (notable catch, server best, boat bought, legendary card, dex completed, frenzy moved/feeding frenzy), local CHAT (`name text`, own highlighted), and sys lines; `#chat-form` with input only (no send button, `maxlength=120` chars, placeholder "Press Enter to talk to anglers nearby").
- **Hidden entirely ≤640px** (no mobile chat/feed replacement).

### F. Modals — `#modal > #modal-card` (one slot, `role=dialog`, `aria-modal=true`)
- **Catch card** (`showCatch`): tier-tinted plate, rarity + Trophy/Record-class tags, 300px fish SVG, name, 52px weight, optional dex-complete reward line, value-in-cooler or release-bounty line, facts line (typical/IGFA record), chips (New in your Fishdex / Personal best / Frenzy catch), "Back to fishing" disabled for 600 ms. Dismiss only via that button (backdrop and Space/Enter/WASD guarded by `catchArmedAt`).
- **Upgrade pick** (`showPick`): box name, "Paid $X · Choose one upgrade to keep", 3 flip cards (tier, +boost%, stat name, description), enabled at 300/680/1060 ms staggered; no dismiss (blocked while `st.picking`); reopens from server wallet whenever `wallet.box` is present.
- **Boat bought** (`showBoat`): big illustrated plate, model, spec line, anchoring how-to (touch copy says "Press the anchor button" — no such button exists), "Let's go".
- **Connection lost** (`ws.onclose`): title, one line, "Reload" button → `location.reload()`.

---

## 2. Player flows

### Desktop flow (mouse + keyboard)
1. **Load → join.** Page paints ocean around Emerald Reef behind `#join`. `app.js` loads terrain + core.json + game_data.json; name input gets focus. Typing a name and clicking "Start fishing" (or Enter) sends HELLO over `/ws`; overlay hides; `#keys` card shows for 45 s. No connecting/loading state; socket failure jumps straight to "Lost the connection".
2. **Welcome.** WELCOME sets position/name; sys feed line "You're on the air as <name>. Sail the archipelago and click the water to cast." Hint: "Point at the water and click or press Space to cast". No other onboarding.
3. **Sail.** WASD/arrows → MOVE `(dx,dy)`. Moving while a line is out cancels it. Camera follows with easing, world has no pan/zoom except mouse wheel (1.2–6, default 3.2).
4. **Cast.** Hovering water shows reticle + range ring; invalid targets show reason inline (not open water / too far / still moving / cooler full / zone boat locked). Click/Space → CAST; 320 ms cast animation; F.CAST_OK → waiting, hint "Wait for the bobber to go under."
5. **Bite.** F.NIBBLE → ripple rings. F.BITE → bobber + `BITE!` pill + alert hint "Bite! Press Space or click". Hook window is server-timed but **no visible timer**.
6. **Hook & fight.** Space/click → HOOK → F.FIGHT → panel appears with style title, meter (fish icon, catch bar, progress strip, `LEAP!` telegraph for jumpers), help line. Hold Space/LMB to raise the bar, release to drop; toggles are recorded and sent at result; server replays. Landed → `Landed it!` + F.CAUGHT → catch modal; escaped/timeout → toast + `endFishing()`.
7. **Catch loop.** Catch card (600 ms lockout, button or Enter/Space/WASD) → cooler +1, cooler value increments locally, hint re-evaluates. Spook/miss/escape → toast only.
8. **Market & selling.** At a Reef Atoll square (175×175u), E toggles anchor (auto-sells cooler at market); `#hint`/chevrons/canvas pill change accordingly. Away from atoll, E opens Shop tab and toasts distance. Sell button always visible top-right.
9. **Shop.** Click box price → OPEN_BOX → WALLET kind 3 → flip pick modal → click card → PICK → WALLET kind 4 → toast "Kept +x.x% <stat>" and modal closes. Buy boat → WALLET kind 2 → boat modal (suppressed on very first wallet sync via `wallet.seen`).
10. **Other verbs.** T = crab trap USE (toast result, 1 s server cooldown, no cooldown UI). Enter = focus chat; Enter again sends; Esc blurs. Tabs: Upgrades / Fishdex / Anglers. Mouse wheel zoom.
11. **Interruptions.** `blur` clears keys/mouse. Any modal blocks movement/chat/trap; Enter/Space/WASD can dismiss non-catch modals. `ws.onclose` → dead-end Reload modal. Refresh = brand-new player.

### Touch / phone flow
1. **Load.** `TOUCH = matchMedia('(pointer: coarse)')` at module load. `.join-keys` is replaced with: "Thumb stick to sail · Tap the water to cast · Tap to hook, hold to reel · **T / button: crab trap**" (no such button exists), and `.fight-help` becomes "Hold your finger down to raise the bar. Keep the fish inside it." Keyboard still autofocuses the name field, which summons the soft keyboard over the join card.
2. **After join.** `#stick` appears bottom-right; `#keys` stays hidden; `#chart` is hidden on coarse ≤640px; `#social` is hidden ≤640px; `#goal` is hidden ≤1180px.
3. **Sail.** Thumbstick pointerdown captures pointer, quantises to 8 directions, pointerup/cancel resets.
4. **Cast.** `pointerdown` on `#scene` → `primary(x,y)` casts at tapped point. No aim preview on touch (reticle needs hover), so range/zone rejections surface only as a toast after the tap.
5. **Hook / fight.** Tap anywhere on water while waiting/biting → HOOK, then hold finger on `#scene` or the `#fight` panel to raise the bar. Releasing lifts pressure. No dedicated reel button; fight panel sits bottom-left (≤640) while stick sits bottom-right.
6. **Anchor/sell.** Only via tapping the top `#hint` pill when it shows the anchor/sell text (`data-act="boat"`). The on-canvas pill that says "Tap · anchor & sell" does nothing when tapped.
7. **Trap, chat, zoom.** Unreachable: T is keyboard-only (no button); chat input is display:none ≤640; wheel zoom has no touch equivalent. Minibox/modal interactions are tap-based and work.
8. **Refresh/disconnect.** Same as desktop — new session, Lost the connection modal with Reload.

### Mobile-specific code summary
- `TOUCH` const (`state.js:44`) drives join keys, fight help, hint copy, anchor labels.
- CSS `@media (pointer: coarse)`: shows `#stick`, hides `#keys`, shifts `#fight`; with `max-width:640px` hides `#chart` and moves `#fight` left.
- `#stick` uses Pointer Events + `setPointerCapture`, 8-way angle snapping, 14px dead zone.
- `touch-action:none` on `#scene`, `#fight`, `#meter`, `#stick`; `overscroll-behavior:none`; `user-select:none` on those.
- Canvas `pointerdown` only handles primary pointer; `pointercancel`/`pointerup` on window clears `mouseDown` but `pointercancel` does not reset `fight.pressed` unless Space is held.

---

## 3. Information architecture & usability findings

**Clutter / reading order.** Desktop shows everything at once: brand, zone strip, cash, goal, cooler, sell, ocean, hint, banner, minimap, compass, atoll pills, frenzy label, name pills, fight panel, 4-tab side panel, feed, chat. All regions have similar visual weight; nothing tells the eye where to look first. Two separate "N nearby" counters (Reef radio + chart header) duplicate the same number.

**Tide / hotspot discoverability (largest gap vs. brief).** The 60 s tide exists only on the server as `S_HOTSPOT`. The client has **no tide clock, no countdown, no forecast, no "tide" vocabulary anywhere**. The hotspot is announced only after it moved (toast + feed), represented by a gold ring on a 180px minimap, a canvas label if on screen, and an edge arrow. On phones the minimap is hidden while the toast still says "Follow the gold ring on your chart." "Big Frenzy" and feeding-frenzy share vocabulary; the benefit ("bites come fast") is only learned by reading the world label or casting into it.

**Discoverability of core loops.** Three competing instruction surfaces (`.join-keys`, 45 s `#keys` card, `#hint` pill) plus one sys line. The anchor→auto-sell→shop loop (the gate to all progression) is taught only by the 45 s card and the top hint; the canvas pill near the boat even says "Tap/E · anchor & sell" without being an input. Crab trap is a bare key ("T") with no object, cooldown or feedback beyond a toast. Upgrades tab gives no route back to boxes. The Shop tab is the largest persistent panel yet is *unusable most of the session* (must be within 140u of an atoll), so the right-hand column is mostly dead real estate. Zone strip looks like navigation but is inert status.

**Menu depth / modal overload.** Depth is shallow (4 tabs, 3 modal kinds) — good. But modal *frequency* is high: every fish opens a full-screen-blocking catch card with a 600 ms lockout, plus flip-pick and boat modals on top of the same slot; pick cannot be dismissed; catch cannot be click-away dismissed while other modals can (inconsistent). Modals interrupt the fishing rhythm on every common fish. The anglers tab re-renders its whole innerHTML every ~2 s while active, which can drop keyboard focus and scroll position.

**Copy and term drift (concrete).**
- Zone names: UI uses `T.ZONE_NAMES` = Reef Shallows / Mid-Sea Channels / Abyssal Deep, but `game_data.json` says Shore / Nearshore / Offshore — leaked verbatim in the boat-bought modal (`zone.name`) and in the "completed the … Fishdex" feed line. `ZONE_SUB` still calls the boats "Bay Cruiser" and "Offshore Contender" while the shop sells "Pathfinder 2300 HPS" and "Contender 44 ST"; code comments call level 0 "Skiff / 5-gallon bucket" and "On foot".
- "Reef Market" vs legacy "town" (`townInfo`, `lastTownKey`, `.town`), "floating Fish Market", "market platform"; placeholders/docs say "Tidepool" while the game is "Openwater".
- "Fishdex" vs planned Captain's Log; "Loot boxes" (gambling connotation) for tackle boxes; "haul crab trap" for a trap that is never placed; "Big Frenzy" vs "feeding frenzy" (FEED type 6) and "hotspot".
- Touch-only lies: join copy promises a "button" for crab trap; boat modal says "Press the anchor button"; chat placeholder says "Press Enter"; toast says "gold ring on your chart" when the chart is hidden.
- Min-entry errors: `PICK`/`SHOP` price labels show `$10.00`, `$100.00` (cents noise); "Cooler" value is an estimate never reconciled until sold; REJECT reason 16 "You can only anchor inside a Reef Atoll" fires only server-side; reason 3 "That's not open water" is unreachable client-side because `isOpenWater` only checks world bounds.

**Affordance & state feedback.**
- Away-from-market shop buttons are dimmed via CSS but remain clickable and fail with a toast; disabled buttons never say why (pending box, not next boat, unaffordable).
- Locked-zone explanation exists only as a `title` attribute (hover-only).
- Bite window is real (`st.fishing.until = now + w`) but never displayed; `until` is unused.
- No sound anywhere in the client; no vibration; no haptics.
- No "connecting / waiting for server / reconnecting" states. If data fetches fail, join silently does nothing; if the socket drops, only Reload.
- `#keys` shows every connect for 45 s (including reconnects) and duplicates join copy; `.brand small` CSS exists without markup; `#reel`, `.lb/.rank/.lb-boat`, `.btn.ghost`, `.ucard .front .real` are dead CSS from earlier builds.
- `#goal` (cash → next boat) is suppressed below 1180px, so phone users lose the main progression nudge.

**State persistence traps on refresh.**
- Zero `localStorage`/`sessionStorage` in the repo. Refresh loses name, cash, cooler, boat, boxes, stats, dex, pending box, personal bests, server-best, big-catches feed, hotspot knowledge, chat history. Sessions are in-memory by constraint, but the client could still persist name/settings/seen-tips; it persists nothing and never explains that progress is session-only until it vanishes.
- Disconnect modal's only action is Reload → guaranteed wipe. No auto-reconnect or resume.
- Pending box does survive refresh via wallet sync (server-side) and reopens the pick modal; first wallet sync deliberately suppresses the boat modal (`wallet.seen`), while the first zone entry never banners (`lastZone` starts null).
- Inputs: chat `maxlength=120` counts UTF-16 chars, `W.str()` truncates to 255 bytes, protocol allows 120 bytes → multibyte chat or long names can be REJECTed ("Invalid input") or silently renamed; join copy never states the allowed name characters.

---

## 4. Mobile, touch & accessibility issues in the code

**Layout / viewport.**
- `#app` grid row minimums exceed viewport height at common sizes: 641–900px width → `56 + 320 + 280 + 200 = 856px` minimum inside `height:100dvh; overflow:hidden`; ≤640px → `52 + 340 + 230 = 622px` minimum, which clips on short phones (e.g. 568px tall); landscape phones (e.g. 844×390) hit the 900px single-column stack and overflow badly. Bottom of `#side`/`#social` is cut off with no page scroll.
- `html, body { height:100%; overflow:hidden }` + fixed `#app`: soft keyboard for chat/name has no scroll-into-view strategy; iOS zooms on focus of inputs under 16px (`#chat-input` is 13px; join input is 17px, fine).
- `viewport-fit=cover` is set but only `#stick` uses `env(safe-area-inset-bottom)`; topbar, hint, chart, toast, fight panel, modal and join card ignore all safe-area insets (notch, home indicator, landscape sides).
- `100dvh` with `100vh` fallback is present — good. Pinch-zoom is not disabled (good).

**Hidden functionality on phone.**
- `#social` `display:none` ≤640px → no chat, no feed, no system messages; no mobile chat button.
- `#chart` `display:none` on `(pointer:coarse) and (max-width:640px)` → no minimap at all; only the edge compass arrow. Toast still references "your chart".
- No crab-trap control; no zoom control (wheel-only); no anchor button; no pinch.
- Fight panel on small phones moves to bottom-left at 150px wide, `#meter` `min(336px, 40vh)`; the hold target is the canvas or that narrow panel, not a dedicated reel button; thumbstick stays on-screen and active.

**Touch handler robustness.**
- Fight `pressed` is set on canvas `pointerdown` and cleared only on window `pointerup` (or Space keyup). `pointercancel` (scroll gesture, OS interruption, notification) is not handled → bar can stay held or drop unpredictably. No `setPointerCapture` on canvas for fight holds.
- `TOUCH` is evaluated once at load; no `change` listener. `@media (pointer:coarse)` shows the stick independently of `TOUCH`; hybrid devices can get stick without touch copy or vice versa.
- Thumbstick knob has `transition: transform .08s` (disabled while `.on`) — fine; no visual for dead zone; stick is bottom-right where the fight panel sits on tablets (coarse >640px: fight `right:140px`, stick right 18px, 112px wide → about 10px gap; tight).
- Tap-to-cast has no aim preview or range/zone indication before the tap; errors only appear as toasts.

**Tap targets & type sizes.**
- Tabs and zone pills are 32px high; side-panel buttons ≈31px (7px pad + 13.5px text); `#hint` is ~35px; fight panel is 150px wide. All below the 44px touch guideline. Legend, odds, dex meta, chart legend and join keys are 11–12px; minimap labels are 8px canvas text. `kbd` is 11px. Canvas text does not respond to OS/browser text scaling.
- Hover-only content: `.zone-btn.locked` `title` tooltip (inaccessible by touch and keyboard since it is a non-focusable span), card/ucard hover lift. No `:active` styling for most spans.

**Keyboard, focus, screen reader.**
- `#modal-card` has `role=dialog aria-modal` but no `aria-labelledby`, no focus move into the dialog, no focus trap, no focus restore; background controls remain tabbable and re-render live underneath. The pick/catch dialogs require clicking cards/buttons that are not pre-focused.
- Canvas world, minimap, fight meter, frenzy label and aim reticle have no text alternatives; `#hint` (the main instruction channel) is not `aria-live`; `#toast` has `role=status` (good); `#feed` has `aria-live=polite` (good), but the 200-message firehose will be noisy for screen readers.
- `#hint` is a clickable `div` with no `role`/`tabindex`/key handler (desktop has E; touch has no keyboard path — acceptable only because switch/keyboard users on desktop have E).
- `:focus { outline:none }` globally relies on `:focus-visible`; zone tooltips and stick have no keyboard equivalent. Buttons omit `type` (harmless inside no form, join button is inside a form and defaults to submit — intended).
- Anglers tab innerHTML replacement every ~2 s while active can evict focus (e.g. while reading on keyboard) and reset scroll.

**Canvas scaling / DPR / motion.**
- DPR is capped at 2 (`Math.min(2, devicePixelRatio)`), resized via `ResizeObserver`, transform set each resize — good. Minimap has fixed 360×360 backing store, displayed at 180px (132px ≤900px, hidden on coarse phones) — sharp enough. Canvas font stack `ui-rounded, "SF Pro Rounded"…` falls back to Segoe UI/system on Android and Windows (no webfonts bundled).
- `prefers-reduced-motion` kills CSS animations/transitions, but **all canvas motion continues**: waves, gulls, buoys, pulsing rings, `LEAP!` flash at 16 Hz, camera easing, bite pulse, `incoming` feed row is disabled but the fight meter still flashes. No in-game motion/effects toggle.
- Rendering runs full rAF with ~46 bait particles, 12 gulls w/ shadows, per-cell wave shimmer; no visibilitychange pause. No perf measurement here, but phones render the same scene at DPR 2 without quality scaling.

---

## 5. Top 12 prioritized issues for the redesign

| # | Issue | Severity | Why it hurts | Fix direction |
|---|---|---|---|---|
| 1 | **No tide clock, forecast or pre-jump signal** — 60 s hotspot jump is invisible until after it happens | Critical | The brief's core beat ("the minute is the monster") does not exist in the current client; players cannot plan, anticipate, or feel the rhythm | Persistent Tide Dial with seconds to next turn, named next atoll/forecast, 5 s warning, unmistakable centre-stage turn; tie all systems to it |
| 2 | **Phone layout is broken, not just cramped** — fixed grid rows exceed dvh and clip side/social; ≤640px hides chat, feed and minimap; landscape unusable | Critical | "Perfect on a phone" is a pillar; current client loses navigation, chat and bottom controls on phones | One full-bleed stage with overlay HUD + bottom sheet; stage owns remaining height; minimap always available (collapsible); test at 320×568, 390×844, 844×390 |
| 3 | **Core verbs unreachable on touch** — no trap button, no anchor button, no pinch/zoom; "Tap · anchor & sell" canvas pill isn't tappable; anchor only via top hint pill | Critical | Touch players literally cannot progress past first cooler or use trap; copy promises nonexistent buttons | Persistent action bar / state-driven primary button (Cast → Hook → Anchor & Sell → Open Market) with 44px+ targets; remove or make every labelled affordance real |
| 4 | **No first-minute onboarding** — 3 instruction surfaces, 45 s expiry, shop visible but unusable, anchor/sell rule buried, join can silently do nothing before data loads | High | New player in a bot sea has no goal or sequence in the first 20 s; primary review question fails | Guided 3-step first minute (cast→land→sail/sell) anchored to Tide Dial; checklist collapses after completion; explicit loading/error on join |
| 5 | **Refresh / disconnect wipes identity and progress with no recovery** — nothing persisted, Reload-only dead end, name forgotten | High | One flicker or Wi-Fi hiccup ends the session; "sessions are short" still does not excuse a reload button that guarantees loss | Persist name/UI prefs/seen-tips client-side; auto-reconnect + resume while session lives; show explicit "session ended / what is saved" states |
| 6 | **Fight on touch is fragile and bite timing is invisible** — small bottom-left panel, no reel button, missing pointercancel, no bite-window timer bar, no sound | High | Fight is the game's best verb; missed hooks feel unfair when the window is unseen and lost touches stick | Big press-and-hold reel zone (thumb-right), pointer capture + cancel, visible shrinking bite timer ring, haptics/audio cues, show result before modal |
| 7 | **Modal chain fatigue + inconsistent input traps** — modal per fish with 600 ms lockout, two different dismiss rules, pick modal reopens, no focus handling | High | Interrupts fishing rhythm on every common catch; keyboard/SR users get stranded | Common catch = non-blocking toast/plate; modal only for trophy/record/new species/upgrade; one dismiss rule; trap focus |
| 8 | **Term and data drift** — zone names, boat identities, Fishdex/Captain's Log, Reef Market/town/Fish Market, Big Frenzy/feeding frenzy, trap | High | Same thing has 2–3 names; some leaks come straight from `game_data.json`; erodes the almanac/fiction feel | Single canon glossary; one zone-name source (rewrite `game_data.json` labels); rewrite all client copy against it |
| 9 | **Shop is dead most of the session and explains itself poorly** — away buttons clickable-but-rejected, disabled states unexplained, price-only buttons, odds/pity jargon, loot-box framing | Medium-High | Largest panel is useless while sailing; purchase failures feel like bugs; gambling tone clashes with cozy field bureau | Context-aware Quartermaster sheet at market (or explicit remote catalogue + sail CTA); verb+price buttons; inline disabled reasons; plain-language odds; rename boxes |
| 10 | **Desktop overload with no priority order** — all systems visible at once, duplicated counts, inert segmented-looking zone strip, two anchor affordances | Medium | Players scan chrome instead of the water; new content (Tidebook, Titans) would make it worse | Establish hierarchy: Tide Dial + one contextual prompt + primary action; move logbook/market/social to drawers/tabs; collapsible radio; make zone strip explicit status or real filter |
| 11 | **Hotspot navigation is too quiet** — 180px minimap ring, unnamed edge arrow, no named direction, toast points at hidden chart | Medium | Titan/hotspot is the headline mechanic; missing a 60 s turn because of a tiny ring is unforgivable | Named destination chip with distance/bearing always on HUD ("Siren Atoll · 2,140u ↗"), minimap pin + edge tab, pre-jump callout |
| 12 | **Protocol-copy and input edge bugs** — chat 120 chars vs 120 bytes (W.str truncates 255) → REJECT; unicode names silently replaced; unreachable/wrong REJECT strings | Medium | Real users with emoji/non-ASCII hit "Invalid input"; name rules hidden | Byte-aware counter/truncation at 120 bytes; server rules echoed in join helper text; prune dead REJECT/UI copy |

*Honourable mention (fold into 2/3/7):* accessibility — 11–12px text, 32px targets, hover-only tooltips, no dialog focus handling, canvas-only world/fight info, reduced-motion ignores canvas, no sound layer at all.

---

## 6. Keep list

**Mechanics worth preserving**
- Cast → nibble → bite → hook → hold-to-reel fight loop; 60 Hz deterministic `FightSim` (server replays toggles) and its 5 fish styles (steady, darter, bulldog, runner, jumper) with the jumper `LEAP!` telegraph.
- Hold-to-raise / release-to-drop bar with a moving fish and a progress strip (two independent things to watch = depth without extra buttons).
- 60 s hotspot jump, 3 boat-gated zones, 9 named atolls, 140u market reach, 175u atoll square, anchor toggle at atoll with auto-sell.
- Cooler cap + estimated value + auto-sell; Sell button always visible.
- Crab trap (USE, 1 s cooldown, 6 loot outcomes) — keep, but give it a real control and object.
- Species bands (normal/trophy/record-class), personal best, server best, release-only species with conservation bounty, global "big catch" radio feed.
- Fishdex zone completion rewards; box pity/soft-pity with transparent odds; permanent stat upgrades with diminishing returns to caps.
- Out-of-sight discipline: everyone on one shared map.

**UI / visual / copy assets**
- Palette and tokens: deep-sea teal chrome (`#06202E`, `#082A3A`, `#0F2536`, `#153049`), reef gold `#FFB547`, coral self `#FF6A45`, mint good `#5BD6A0`, rarity ramp (`#B1B1B1/#2F8CFF/#B13DFF/#F0A030`), display/body font stacks, tabular numerals, pill/badge/card vocabulary.
- Chart-as-minimap base (`buildMinimapBase` + `drawMinimap`): atoll halos, sand squares with market roofs, structure marks, pulsing frenzy ring, viewed-boat dots, viewport rect, coral player heading arrow, legend — right idea, needs larger presence and a tide layer. (Fix typo "REEF SHALLLOWS".)
- Hand-tuned flat-vector fish art for all 23 species with silhouette mode; two side-profile boat SVGs; top-down canvas boats with wakes; angler look hashing; gulls/bait-splash frenzy; rig/wreck/reef world dressing; lantern glow market platform.
- Catch card anatomy (tier plate, rarity/band tags, big weight, value vs release-bounty line, facts, chips) — reuse for key catches only.
- Flip-card upgrade pick; shop boat/box cards with odds bar + save bar; dex row grid (art / info / best, zone grouping, completion reward); anglers list with activity chips; radio feed mix of world events + local chat.
- Toast, banner, contextual hint pattern; inline aim-reticle reasons; `STYLE_TITLE` lines; style of microcopy ("Land your fish first", "Spooked it. Wait for the bobber to go under.", "Missed it. Hook the moment the bobber goes under.", "Release only: no legal commercial sale. Released for a $X conservation bounty.", "New in your Fishdex", "Big Frenzy · bites come fast", "Reef radio", "Archipelago chart").
- Zero-dependency, zero-external-asset build; `prefers-reduced-motion` hook, `100dvh` + `viewport-fit=cover` + `focus-visible` foundations; clean module split (state / net / hud / input / render / shop).

---

## 7. Content & data inventory (for the rewrite)

**World / core (docs + `game_data.json`)**
- World 10,000 × 10,000 u; 20 Hz ticks; movement fixed 5 u/tick (100 u/s) regardless of boat; AOI 150 (hysteresis 155), near 50, far every 4 ticks; cast range 80u; interact radius 60u; chat cooldown 2 s, max 120 bytes; name max 16 bytes; world bounds only (no land collision).
- 9 atolls on a 3×3 grid (centres at 1,787.5 / 4,787.5 / 7,787.5): Coral Keys, Pelican Shoal, Siren Atoll, Tidebreaker, Emerald Reef, Gale Harbor, Sunken Spire, Marlin Cay, Kraken Reach. Each: square 175u, market radius 140u, shallows 450u, mid-sea 1150u.
- Zones: 3 (ids 0–2), Fishdex rewards $50 / $400 / $2500. UI names (terrain.js): Reef Shallows · Mid-Sea Channels · Abyssal Deep. Data names: Shore · Nearshore · Offshore.
- Hotspot ("Big Frenzy"): jumps exactly 3,000u every 1,200 ticks (60 s), radius 200u, seeded periodic path; always open to free layers. World params also list zone frenzy radius 250u / 1,200 ticks, structure bite factor 0.6 (present in data, not used by the current client).
- 36 structures: 9 rigs (r 60), 13 wrecks (r 35–40), 14 reefs (r 45).
- `core.json` USE outcomes (trap): hermit crab, blue crab, stone crab, lobster, sunken coin purse, pirate's doubloon ← weights 600/250/100/40/9/1 → rewards 1¢, 5¢, 25¢, $1, $10, $100.
- REJECT reasons 1–17; FEED types 1–6; FISH subtypes 1–8; WALLET kinds 0–4.

**Species — 23 total (7 / 9 / 7 by zone; 8 common, 7 rare, 4 epic, 4 legendary; 4 release-only)**
- **Reef Shallows (zone 0):** Sheepshead (C, 1–5 lb, $1.04/lb, rec 21.3), Southern Flounder (C, 1–4, $4.78, 20.6), Spotted Seatrout (C, 1–4, $3.81, 17.4), Black Drum (C, 2–30, $1.30, 113), Florida Pompano (R, 1–3, $5.07, 8.25), Red Drum (R, 3–40, release-only, rec 94.1), Tarpon (L, 40–150, release-only, rec 286.6).
- **Mid-Sea Channels (zone 1):** Vermilion Snapper (C, 0.5–2, $3.66, 7.2), Spanish Mackerel (C, 1–4, $1.36, 13), Gray Triggerfish (C, 1.5–5, $3.03, 13.6), Red Snapper (R, 4–20, $5.40, 50.25), Gag Grouper (R, 8–30, $7.19, 80.4), King Mackerel (R, 8–30, $2.86, 93), Cobia (E, 15–50, $4.10, 135.6), Greater Amberjack (E, 20–60, $2.37, 155.75), Goliath Grouper (L, 50–400, release-only, rec 680).
- **Abyssal Deep (zone 2):** Mahi-mahi (C, 5–25, $2.99, 87), Golden Tilefish (R, 5–25, $4.13, 50), Snowy Grouper (R, 5–30, $6.24, 70.4), Wahoo (E, 20–60, $4.13, 184), Yellowfin Tuna (E, 30–120, $4.71, 427), Swordfish (L, 60–200, $4.66, 1,182), Blue Marlin (L, 150–500, release-only, rec 1,402).
- Fight-style spread: steady 4, darter 4, bulldog 8, runner 3, jumper 4. 23 species each have a bespoke SVG in `web/fish/species-{shore,nearshore,offshore}.js` (plus `GENERIC` fallback).

**Boats — 3 levels**
| Lvl | Data name / model | Length | Price | Cooler | Unlocks | Listed speed | In-world art |
|---|---|---|---|---|---|---|---|
| 0 | On foot — "5-gallon bucket" | 0' | $0 | 6 | Reef Shallows | 100 | small skiff art (no purchase, never shown in shop) |
| 1 | Bay boat — Pathfinder 2300 HPS | 23' | $100 | 15 | Mid-Sea Channels | 250 (unused by core) | bay-boat canvas hull + SVG profile |
| 2 | Offshore boat — Contender 44 ST | 44' | $1,250 | 30 | Abyssal Deep | 400 (unused by core) | big-boat canvas hull + SVG profile |

**Boxes — 3 tiers** (price = base × (1+0.12n)^1.5; odds shown per card; pity raises Epic/Legendary odds linearly from soft to pity thresholds)
| Tier | Name | Unlock | Base price | C / R / E / L | Epic soft→pity | Legendary soft→pity | Cap |
|---|---|---|---|---|---|---|---|
| 0 | Tackle Box | — | $10 | 75 / 22 / 3 / 0% | 5 → 10 | — | 20 bought |
| 1 | Bay Box | Bay boat | $50 | 45 / 38 / 15 / 2% | 5 → 10 | 25 → 40 | 30 bought |
| 2 | Offshore Box | Offshore boat | $300 | 20 / 42 / 30 / 8% | 5 → 10 | 15 → 25 | none |

**Upgrade stats — 6** (effective bonus = cap·(1−e^(−total/cap)); rarity card boost ranges in brackets)
Reel Speed cap +60% "Catch progress fills faster" [1–2 / 3–5 / 6–9 / 12–15%]; Line Strength +35% "Progress drains slower when the fish slips out"; Rod Control +35% "Taller catch bar"; Market Price +50% "Fish sell for more at the dock"; Lure Luck +100% "Rarer species and trophy-size rolls"; Bite Speed +60% "Fish bite sooner".

**Visual vocabulary to inherit or replace**
- Present: 23 fish silhouettes, 2 boat profiles, top-down boats, angler avatars (8 shirts × 5 skins × 2 hats), rigs/wrecks/reefs, gold "Big Frenzy" (no creature — just bait splash + gulls + ring), 9 sand-square atolls with identical market-platform art, 3-zone ocean halos, icons (anchor, boat, wave, lock, box, check, book, up-trend, bird, release, house, pin, radio antenna).
- Absent (new for v4): any titan creature, tide dial, forecast/almanac, Tidebook slips, Captain's Log stamps/ledger, weather, characters/voices, sound, onboarding, persistence, player-to-UI focus management. These are greenfield.
