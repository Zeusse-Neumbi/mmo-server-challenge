# UX & Mobile Patterns — Practical Rulebook

**Project:** Openwater: Tides of Titans (browser MMO, phone + desktop). Design-only research note.
**Audience:** authors of `DESIGN_SYSTEM.md`, `UX_MOBILE.md`, `UX_ARCHITECTURE.md`, `prototype/`, and `REVIEW.md`.
**How to read:** rules start with **Must / Should / Never** and end with evidence tags (see Sources; `BRIEF` = `design/BRIEF.md`). Numbers marked *project budget* are decisions derived from the cited guidance for this game — verify on real phones.
**Brief constraints that shape every rule** (`design/BRIEF.md`): the 60 s tide is a real-time rule (fixed timers are legitimate — never add artificial urgency); no accounts and refresh loses the profile, so every arrival must be playable in one tap; play money only; "understand in 20 s, feel something in 60 s, phone-first, excellent on desktop".

---

## 1. First-time experience & onboarding
Principle: **the first tide is the tutorial.**

- **Must** put the player in the world and in control within one tap: no splash, no title menu, no account/name/consent/notification ask, no lore crawl. Target: interactive ≤ 5 s on a mid phone; first meaningful action (Cast) within ~10 s [HIG-ONB, APP-GAMES, POKI, WEB-DEV-RAIL].
- **Must** teach by doing: one verb at a time, at the moment it is needed; the coach mark points at the real control and waits for the player to use it (Cast → Sail → Hook → Hold to reel → Tag); it disappears on success [NN-COACH, HIG-ONB, APP-GAMES].
- **Must** keep each coach mark to one short sentence + one gesture/arrow visual, one on screen, non-modal (the player can act through it), never repeated after the action succeeds [NN-COACH, NN-ONB].
- **Must** allow skipping, and keep a labelled "How to play" entry (a `?` in the top bar) that replays the tips and holds the rules card at any time [APP-GAMES, HIG-ONB].
- **Should** use progressive disclosure: reveal Tidebook, Quartermaster and Logbook mechanics only when their tide phase opens; show a teased/locked tab instead of explaining it up front [NN-PD, NN-TUT, APP-GAMES].
- **Should** use pull revelations: contextual help appears only when needed (e.g., player idles 6–8 s during a titan phase; first opening of the Tidebook) [NN-TUT, NN-ONB].
- **Should** give returning players in the same session zero repeated coach marks; self-labelling controls plus the `?` card cover a refreshed player [APP-GAMES, NN-ONB].
- **Should** deliver the first win inside the first tide: first cast lands generously, first tag is hard to miss, first Tidebook slip is placeable at minimum stake and settles before the first minute ends [APP-GAMES, NN-RESP].
- **Never** open with a modal wall, slide deck tutorial, multi-step form, name prompt before play, lore dump or feature tour [HIG-ONB, APP-GAMES, NN-ONB, POKI].
- **Never** rely on memory for rules: each rule is repeated where the decision happens (one-line footer on the Tidebook slip; one-line hint on each titan phase) [NN-TUT, GC-RTS3].

## 2. Touch controls on the 2D canvas
Principle: **one-button courage, two-thumb sailing.**

- **Must** use a floating (relative) thumbstick on the left half for movement: origin appears where the thumb lands, base becomes visible on touch, ~8–10 px dead zone, knob tracks the thumb; left = move, right = act [HIG-CTRL].
- **Must** use a right-thumb contextual primary button that names the current verb and nothing else: `Cast` → `Sail here` → `Hook!` → `Reel (hold)` → `Tag` → `Cast`; one primary action at a time [HIG-GAMES, HIG-CTRL, BRIEF].
- **Must** size hit areas: in-play primary controls ≥ 64×64 CSS px, ≥ 12 px apart; every other control ≥ 48×48 CSS px (Apple 44 pt, Xbox 15 mm, Material's 48 dp touch target and drag handle); WCAG's 24 px is an absolute floor, not a target [HIG-BTN, M3-SHEET, GAG-TARGET, XAG-107, WAI-TSM].
- **Must** show an unmistakable pressed/active state around the control (ring, fill, label change) because the thumb covers its centre; visual acknowledgement lands ≤ 100 ms [HIG-BTN, WEB-DEV-RAIL].
- **Must** disambiguate tap vs drag on pointerdown: release with movement below the threshold (~8–10 px, or native touch slop) is a tap; movement past it becomes a drag for that pointer; never fire both for one gesture; classify swipes on release [MDN-POINTER].
- **Must** stop browser gestures on the play surface only: `touch-action: none` on the canvas/stage, `touch-action: manipulation` on repeatedly tapped buttons, `overscroll-behavior: none` on `html, body`, `user-select: none`, cancel `contextmenu`; keep live hit regions out of the outer ~20 px where edge back-swipes begin [MDN-TOUCH, MDN-OVERSCROLL, CHROME-OVERSCROLL, WEBKIT-TAP].
- **Must** never use `user-scalable=no` or `maximum-scale=1` to stop zoom; `touch-action` on the game surface keeps menus and sheets pinch-zoomable [MDN-VIEWPORT].
- **Must** handle multi-touch by `pointerId` (left stick + right action simultaneously), capture each pointer, and clear state on `pointerup`, `pointercancel` and `lostpointercapture` so drags never stick [MDN-POINTER].
- **Must** make hold-to-reel legible: immediate visual + sound on press, a tension gauge with a safe band and text state (`Slack` / `Taut` / `Snapping!`), release to strike, slide-off cancels with a clear "cancelled" state; no rapid tapping required [ANDROID-GAME, GAG-BASIC].
- **Should** place actions where thumbs rest: movement lower-left, primary action lower-right, secondary strip along the bottom; top corners for status and menu only. Grips change constantly (49% one-handed, 36% cradled, 15% two-handed; ~75% of touches are thumb), so do not hard-code a single "thumb zone" [HOOBER13, HOOBER17].
- **Should** handle safe areas with `viewport-fit=cover` + `env(safe-area-inset-*)` padding on HUD and controls; only backgrounds run edge-to-edge [MDN-ENV].
- **Should** make portrait the primary phone layout and reflow for landscape (stick/action to bottom corners, compressed HUD); never lock orientation for sheets or menus; a rotate hint is allowed only for a flow that truly needs width [XAG-107, HIG-CTRL].
- **Should** offer a left-handed mirror and control size (S/M/L) in Settings — the mirror toggle is the minimum [GAG-REMAP, XAG-107].
- **Should** treat haptics as optional enhancement: feature-detect `navigator.vibrate`, use only after a user gesture, only for discrete events, never per frame, never as sole feedback (iOS Safari has no Vibration API) [MDN-VIBRATE, GAG-HAP].
- **Should** offer tap-to-sail as an alternative to the stick and a toggle mode alongside hold-to-reel [WCAG 2.5.7, ANDROID-GAME].
- **Never** use invisible gestures for core verbs, multi-finger chords, double-tap or long-press without a visible button alternative [HIG-CTRL, GAG-REMAP].
- **Never** put live targets in screen corners/edges, under the notch or home indicator, in the top third for one-handed play, or move the stick during a drag [HOOBER13, MDN-ENV, XAG-107].

## 3. Game HUD hierarchy
Principle: **the playfield is the interface; the HUD is a margin.**

- **Must** classify every element: *persistent* (acted on within seconds: tide dial, current contextual action, titan state when surfaced, cash), *contextual* (prompts, line tension, phase, stake timing), *on-demand* (Logbook, chart, Tidebook, radio feed, table) [HUD-CANISIUS, HUD-GAMEDESIGN].
- **Must** keep the centre of the playfield clear and pin HUD to fixed homes that never move within a session: tide dial top-centre, cash/rank top-left or top-right, action cluster bottom-right, stick zone bottom-left [HUD-GAMEDESIGN, HUD-CANISIUS].
- **Must** cap the top bar at the tide dial + one compact status cluster + the menu/`?` button, inside the safe area; total persistent HUD ≤ ~25% of a 390×844 viewport (*project budget*) [HUD-GAMEDESIGN, HIG-GAMES, MDN-ENV].
- **Must** make the Tide Dial the heartbeat: progress ring + seconds (`0:12`) + phase label + next event ("Tide turns to ?"); fixed-width numerals, 1 Hz updates, no layout shift, fixed position [BRIEF, HUD-GAMEDESIGN, WEB-DEV-CLS].
- **Must** give the last 10 s one distinct but calm state (ring fills, label "Turning…", one cue at 10 s and 5 s); never flash more than 3×/s [WCAG 2.3.1, XAG-102].
- **Must** keep the fight legible: titan phase bar top-centre under the dial with numbered phase pips and a distinct shape/pattern per phase; line tension as a separate gauge beside the Reel control with safe-zone band + text state; never colour-only [XAG-102, XAG-103, WCAG 1.4.1].
- **Must** keep the radio feed (bot/player/Tidebook items) to the last 1–2 lines in a low corner strip; tapping opens a full-height sheet with history; the chat input exists only there, never on the playfield [HUD-CANISIUS, M3-SHEET].
- **Must** follow toast etiquette: one at a time, bottom but above controls/navigation, no focus steal, 4–10 s for passive messages, action toasts persist until acted on or dismissed, never stacked, and every outcome is mirrored inline (logbook stamp, result card) so nothing critical exists only in a toast [M3-SNACK, NN-NOTIF, WCAG 4.1.3].
- **Should** match notification type to urgency: passive news → toast/feed; something the player must act on (window closing, stake rejected) → inline state in the slip or a persistent banner, not a fleeting toast [NN-NOTIF].
- **Should** keep the chart/minimap glanceable: north-up chart, player arrow, hotspot ring plus an off-view direction pointer, atoll names only on the full chart; every marker has a unique glyph + colour [HUD-GAMEDESIGN, XAG-103].
- **Should** animate changes, not idle states: a value pulses or tints once when it changes, then rests; contextual prompts vanish when the moment passes [HUD-GAMEDESIGN].
- **Should** show a compact Tidebook chip beside the dial only while a slip is open ("Tidebook closes 0:12"); the full slip stays in its sheet [BRIEF, HUD-GAMEDESIGN].
- **Never** stack persistent panels across several corners of a phone screen, or place HUD text over the playfield centre, under thumbs, or under the notch/home indicator [HUD-GAMEDESIGN, MDN-ENV].
- **Never** open a modal during an active titan fight or while the Tidebook window is closing; use inline chips/banners instead [NN-NOTIF, HUD-CANISIUS].

## 4. Sheets, tabs, modals & keyboard on mobile
Principle: **sheets for a glance or a quick commitment; full pages for reading and typing.**

- **Must** use a modal bottom sheet for a short, scoped task (Tidebook slip, one log entry, filters, settings): full width up to 640 px, drag handle with ≥ 48 dp hit area, scrim tap + swipe-down + close button all dismiss, initial height ≤ 50% for menu-like sheets and expandable for content sheets [M3-SHEET, HIG-SHEETS].
- **Must** use a full-screen page/sheet for prolonged or heavy flows: Captain's Log index, almanac/rules, radio/chat thread, How to Play, Quartermaster [HIG-SHEETS].
- **Must** show one sheet at a time and never stack sheets; a sheet that opens another first closes or replaces the current one [HIG-SHEETS].
- **Must** include a visible grabber on resizable sheets, support a medium and an expanded detent, and keep the primary action pinned above the bottom safe-area inset in both [HIG-SHEETS, M3-SHEET].
- **Must** confirm before dismissing a sheet that holds unsaved or irreversible input (a drafted log note, a half-typed chat line); committed slips and read-only views dismiss without ceremony [HIG-SHEETS, NN-CONFIRM].
- **Must** manage focus: move focus into the dialog on open (first field, or the heading with `tabindex="-1"` for long content), trap Tab, Esc closes, focus returns to the invoking control; accessible name via `aria-labelledby`; use `<dialog>`/`showModal()` or equivalent [APG-DIALOG, WAI-ARIA].
- **Must** keep bottom navigation to 3–5 destinations with icon + short label (`Deck · Tidebook · Logbook · Table`); in-page tabs only for related views (Logbook: `Titans · Atolls · Dispatches · Records`), high-use tab first and selected by default, selection shown by fill/weight/line as well as hue [NN-TABS, WCAG 1.4.1].
- **Must** set every text field (`input, textarea, select`) to ≥ 16 px computed font size so iOS Safari does not zoom on focus; never solve it with `maximum-scale=1` [IOS-ZOOM, MDN-VIEWPORT].
- **Must** keep the composer and Send button above the keyboard: `interactive-widget=resizes-content` where supported (Chrome Android 108+, Safari 27.3+), plus a `visualViewport` `resize`/`scroll` listener that lifts the composer by `innerHeight − vv.height − vv.offsetTop` where only the visual viewport resizes (iOS Safari ≤ 27.2) [MDN-VIEWPORT, MDN-VV, CHROME-VP].
- **Must** open chat/name inputs only in a full-height sheet where the input can scroll above the keyboard, and never auto-focus them on open (auto-focus pops the keyboard over the playfield) [HIG-SHEETS, MDN-VV].
- **Should** keep time visible inside any sheet: the sheet header repeats the tide dial or Tidebook countdown so the player never has to close it to check the clock [HUD-GAMEDESIGN].
- **Should** use a non-modal standard sheet for always-visible secondary content (collapsed Tidebook slip card) rather than a modal [M3-SHEET].
- **Should** make rows in sheets ≥ 48 px tall with 16 px side padding and avoid nested vertical scroll areas inside a draggable sheet [M3-SHEET].
- **Never** auto-open a modal on load or interrupt play with a sheet the player did not request; never let a toast or sheet cover navigation or the primary action [NN-ONB, M3-SNACK, APG-DIALOG].
- **Never** use a modal for a passive outcome ("You won $40") when an inline result card works [NN-NOTIF].

## 5. Tidebook: play-money prediction UX
Principle: **a bureau ledger, not a casino floor.**

- **Must** label every Tidebook surface as play money: `Play money · no real value · no purchases · no cash-out`. No purchase path, no real currency, no exchange [BRIEF].
- **Must** state the resolution rule in one sentence where the stake is placed, with the close time and what happens at zero: "The tide turns to the atoll with the most Wardens staked. Closes when the dial reaches 0:00." [GC-RTS3, AGCO, AVARK].
- **Must** express the market as probability first: each of the nine atolls shows a plain `%` (`Coral Keys 34%`) with a proportional bar; decimal odds or multipliers are optional secondary text; never odds-only [AVARK, GC-RTS3].
- **Must** show the public pool split across all nine atolls (who the crowd backs) on the slip and almanac page so the forecast reads as a social instrument [BRIEF, AVARK].
- **Must** build the stake stepper explicitly: default 0 (never a large pre-fill), `−`/`+` steps, quick chips `Min · ¼ · ½ · Max`, one-tap `Clear`, clamped to balance and a per-tide cap; total stake and `If right: $X (net +$Y)` stay visible at the point of decision; lowering is as easy as raising [GC-RTS3, BETSLIP, NN-CONFIRM].
- **Must** use a review-then-commit step inside the slip: the review lists atoll, probability, stake, potential return, close time and rule; the primary button states the consequence (`Stake $120 on Coral Keys`); Cancel is distinct and placed apart; nothing commits on a single stray tap [NN-CONFIRM, NN-PROX, AGCO].
- **Must** acknowledge submission immediately with a receipt state: `Slip stamped · $120 on Coral Keys at 34% · settles when the tide turns in 0:27`, with a tide/slip reference; the slip becomes `Locked` and cannot be double-submitted [AGCO, BETSLIP].
- **Must** handle the closing window explicitly: at 0:00 stake controls disable, the slip stays visible as `Window closed · settling…`, late taps get an inline reason and are never silently dropped [AGCO, BETSLIP].
- **Must** settle with one result card and one ledger row: outcome atoll, your pick, right/wrong, stake, payout, new balance, next window (`Next slip opens 0:03`); announced in a polite live region; also kept in the Logbook [WCAG 4.1.3, WAI-STATUS, BRIEF].
- **Must** handle losses calmly: one wry line, no red flashing, no "you lost!", no immediate re-stake CTA, no "double or nothing", no auto-rebet; the next slip opens with zero stake and the fresh pool [SPRINGER-RG, GC-RTS3].
- **Must** ban problem-gambling patterns: near-miss animations, loss-framed "win it back", streak/boost nudges, fake or resetting countdowns, auto-stake or max defaults, celebratory effects on a loss, "cash out" framing; the only countdown is the real tide clock [SPRINGER-RG, GC-RTS3, AGCO].
- **Should** show trust signals: rule, close time, full pool, and a `How the tide is decided` link; after settlement the full outcome split is shown so results are verifiable [AVARK, GC-RTS3].
- **Should** offer a voluntary session reality check (`Staked $X this session · play money`) and a per-tide cap; with no accounts this is session-only [SPRINGER-RG].
- **Should** keep the slip one tap from the HUD while a window is open and surface the window state (open / closing / closed / settling) on the tide dial itself [HUD-GAMEDESIGN].
- **Never** introduce real-money language, purchases, odds boosts, parlays, "win back" or cash-out, and never let settlement be a dead end — the result card always leads to the next window or the ledger [BRIEF, SPRINGER-RG, NN-EMPTY].

## 6. Captain's Log & collection UX
Principle: **every action leaves a mark; the book must look good half-empty.**

- **Must** organise the Logbook into four mnemonic sections (`Titans`, `Atolls`, `Dispatches`, `Records`), show `n of m` counts everywhere, and cross-link an atoll page to its titans, tide history and Tidebook outcomes [BRIEF, NN-PD].
- **Must** give entries explicit discovery states: `Undiscovered` (silhouette + atoll hint + how to find), `Logged` (stamp, tide number, atoll, tier), `New` (badge until viewed); undiscovered entries stay visible so depth is telegraphed [NN-PD, NN-EMPTY].
- **Must** make logging a receipt: stamp animation + one sound + one toast + the entry marked `New`, revisitable later [BRIEF, NN-NOTIF].
- **Must** write every empty state in three parts — status ("No titans logged yet"), why/how ("Titans surface at the hotspot when the tide turns"), direct action ("Sail to the hotspot" / "Open the Tidebook") — and distinguish first-use, no-results and error [NN-EMPTY].
- **Must** support scanning and sorting: sort by `Recent · Tide · Atoll · Tier`; atoll filter chips with a result count and visible `Clear`; sort/filter persists for the session; two-column grid on phone with thumbnail + ≤ 2-line label [NN-TABS, NN-EMPTY, BRIEF].
- **Must** apply `content-visibility: auto` + `contain-intrinsic-size` to long log and dispatch lists so hidden sections and tabs do not render [WEB-DEV-CV].
- **Should** keep a tab badge dot on Logbook until new entries are seen, and never show an empty grid where an empty-state card belongs [NN-EMPTY].
- **Never** hide undiscovered entries completely, make infinite scroll the only route to items, or show the count only at the end of the list [NN-PD, NN-EMPTY].

## 7. Accessibility (must-pass baseline)
Principle: **the game works with any one channel missing.**

- **Must** encode every state in at least two independent channels — colour + icon/shape + text: win/loss (`✓ Right` / `✗ Missed`), titan phases (numbered pips + shape), atoll markers (unique glyphs), tier (badge + pattern), selection (fill + check) [WCAG 1.4.1, XAG-103, GAG-BASIC].
- **Must** meet contrast against the worst-case background (moving water, translucent panels): body text ≥ 4.5:1, large text ≥ 3:1, UI components, icons, gauges and focus rings ≥ 3:1; give HUD text a near-opaque panel or scrim (≥ 85% opacity, *project default*) over the playfield [WCAG 1.4.3, 1.4.11, XAG-102].
- **Must** pick a palette that survives red-green deficiency: prefer blue vs amber/yellow, vary lightness, never red vs green as the only pair, and check every screen under deuteranopia/protanopia simulation [XAG-103, GAG-BASIC].
- **Must** keep type readable: inputs and body ≥ 16 px, metadata ≥ 12–13 px at high contrast, nothing below 11 px; layouts survive 200% text zoom and 320 px reflow without clipping labels or losing actions [WCAG 1.4.4, 1.4.10, IOS-ZOOM].
- **Must** honour `prefers-reduced-motion: reduce`: no screen shake, wave parallax, bobbing, slide/scale transitions or confetti; keep final states and short cross-fades; auto-playing motion > 5 s can be paused; nothing flashes more than 3×/s [WCAG 2.3.3, 2.2.2, 2.3.1, WAI-RM].
- **Must** add an in-game `Reduce motion` toggle for players who cannot set the OS flag, and never convey an outcome by motion alone [WAI-RM, GAG-BASIC].
- **Must** announce status through one persistent live region (`role="status"`, `aria-live="polite"`): tide turning, titan surfaced, entry stamped, slip accepted, settlement result; never move focus for these, never announce the 1 Hz clock; `role="alert"` only for errors [WCAG 4.1.3, WAI-STATUS].
- **Must** give the canvas an accessible name and a visually hidden DOM summary of the current situation (titan state, bearing/distance to hotspot), and keep every HUD value as real DOM text [WCAG 1.1.1, 4.1.2, APG-DIALOG].
- **Must** provide non-drag alternatives for every drag/hold gesture (tap-to-sail, toggle-to-reel) and full keyboard operation on desktop with visible focus [WCAG 2.5.7, 2.1.1, GAG-REMAP].
- **Must** keep audio non-essential: no information by sound alone; radio dispatches are always on-screen text; important sound captions are toggleable and can be enabled before the first sound [GAG-CAPTION, XAG-104].
- **Should** gather accessibility settings in one place reachable from the first screen and from the play HUD: Text size (S/M/L), High contrast, Reduce motion, Left-handed layout, SFX/Ambient volume, Haptics, Captions [XAG-105, GAG-BASIC, HIG-GAMES].
- **Never** use placeholder text as a label, hover-only affordances, colour-only focus, or timed reading of instructions [WCAG 1.4.1, APG-DIALOG].

## 8. Canvas performance budget on phones
Principle: **60 fps on a mid phone is a design constraint, not polish.**

| Budget (project, from cited guidance) | Target | Basis |
|---|---|---|
| Frame work (JS + draw) | ≤ 10 ms at 60 Hz; frame ≤ 16.7 ms | [WEB-DEV-RAIL, WEB-DEV-RENDER] |
| Low tier floor | 30 fps with LOD; auto step-down when p95 frame > 20 ms for 2 s | [WEB-DEV-RAIL, NN-RESP] |
| Input → visual ack | ≤ 100 ms (tap, stick, Cast) | [WEB-DEV-RAIL] |
| First interactive | ≤ 5 s mid phone on 4G; prototype ≤ 2 s local | [WEB-DEV-RAIL] |
| Canvas DPR | `min(devicePixelRatio, 2)`; 1.5 or 1 on low tier | [MDN-DPR, PLAYKOVO, WEB-DEV-CANVAS] |
| Page footprint | ≤ ~150 MB phone target; JS heap ≤ 50 MB; images ≤ 25 MB; audio ≤ 10 MB | [FB-PERF] |
| Canvas layers | ≤ 2 full-screen backing stores (visible + offscreen) | [MDN-CANVAS-OPT, FB-PERF] |
| Crowd | 1,000 bots exist; draw only on-screen entities, merge far bots into density marks, label ≤ ~12 | [BRIEF, HUD-GAMEDESIGN] |

- **Must** run one `requestAnimationFrame` loop using its timestamp delta (frame-rate independent; never `setInterval`), and stop drawing and audio when `document.hidden` [MDN-RAF, MDN-AUDIO-STATE].
- **Must** pre-render repeated art (boats, wake, atoll rings, markers, labels) to offscreen canvases sized tight to their bounds and blit with `drawImage`; batch by state; use `OffscreenCanvas` + worker only if profiling shows main-thread contention [MDN-CANVAS-OPT, WEB-DEV-CANVAS, WEB-DEV-OFFSCREEN].
- **Must** avoid per-frame allocation, per-frame DOM reads/writes, `getImageData` in the loop, canvas resizes inside rAF and expensive `shadowBlur`/filters on phones; batch DOM reads then writes outside the loop [WEB-DEV-RENDER, MDN-CANVAS-OPT].
- **Must** animate DOM with `transform`/`opacity` only (never `top/left/width/height/margin`) and use `will-change` only where measured; no `will-change` carpet-bombing [WEB-DEV-ANIM, WEB-DEV-RENDER].
- **Must** load fonts without blocking play: ≤ 2 families, self-hosted WOFF2, preload the 1–2 critical faces, `font-display: swap` for UI text and `optional` for display faces, metric-matched fallback (`size-adjust`), system stack for body; build canvas text sprites only after `document.fonts.ready` [WEB-DEV-FONT, WEB-DEV-CLS].
- **Must** apply `content-visibility: auto` (+ `contain-intrinsic-size`) to offscreen sheets and lists, and not render closed sheets [WEB-DEV-CV].
- **Should** ship an adaptive quality governor: low-tier start from a boot probe (cores, memory hint, first 60 frames) and rolling frame stats stepping DPR → particles/wake → crowd detail → label density, stepping down only [WEB-DEV-RAIL, PLAYKOVO].
- **Should** expose `Reduced visuals` (static water, no particles, no wake trails) in Settings, on by default when reduced motion is set [WAI-RM, WEB-DEV-RAIL].
- **Never** need WebGL/3D, huge texture atlases or more than two webfont weights for this 2D game; never run third-party scripts during play; never let the 1 Hz tide clock re-render DOM panels wholesale [WEB-DEV-CANVAS, MDN-CANVAS-OPT].

## 9. Sound & haptics
Principle: **short, synthesized, optional, remembered.**

- **Must** own one `AudioContext`, resumed inside an accepted user gesture (click, keydown, pointerup/touchend — a touch `pointerdown` may not count on iOS); unlock on the first tap (`Cast`); on `suspended`, iOS `interrupted` or tab hidden, wait for the next gesture/visibility change and resume [MDN-AUDIO-BP, MDN-AUDIO-STATE, MDN-AUTOPLAY].
- **Must** synthesize cues in Web Audio (oscillator/noise + gain envelope) instead of shipping large audio files: stick click, reel tick, hook thunk, stamp, win chime, soft loss thud, tide-turn bell, 10 s/5 s ticks; ≤ ~400 ms except the ambient bed, gentle attack/release to avoid clicks, routed through a master gain [MDN-AUDIO-BP].
- **Must** persist choices (SFX volume, ambient volume, captions, haptics, mute) in `localStorage`; separate SFX and ambient controls; a one-tap mute on the HUD showing state by icon + label [GAG-VOL, XAG-105].
- **Must** pair every sound with a visual/text counterpart — no information by sound alone; dispatches and significant sounds appear as captions [GAG-CAPTION, XAG-104].
- **Must** make haptics optional and discrete: feature-detect `navigator.vibrate`; one short pulse for hook, stamp and tide jump; never in a drag/scroll loop, never the only feedback, never before user activation; iOS Safari does not support it [MDN-VIBRATE, GAG-HAP, HIG-HAP].
- **Should** align haptic, sound and visual for the same event from one semantic table (one pattern = one meaning); never reuse a positive cue for a negative outcome [HIG-HAP].
- **Should** keep ambient to one quiet layer, suspend audio when the tab is hidden, and never duck SFX longer than the cue [MDN-AUDIO-STATE, GAG-VOL].
- **Never** autoplay music before a gesture, play sound on load or on every frame of the reel, or reset mute per sheet or per tide [MDN-AUDIO-BP, GAG-VOL].

## 10. Ship checklist (derived from rules above)
**Must**
- [ ] One-tap entry into play; no splash, menu, name prompt or modal wall; Cast reachable in ≤ 10 s (1)
- [ ] Coach marks: one line + visual each, sequential, non-modal, dismissed on success; "How to play" always reachable (1)
- [ ] Floating left stick + one contextual right-thumb verb button; both usable simultaneously with two thumbs (2)
- [ ] Hit areas: primary ≥ 64 px, other ≥ 48 px, ≥ 12 px gaps, safe-area insets respected (2)
- [ ] `touch-action`, `overscroll-behavior`, no zoom disabling via viewport meta, pointer capture + cancel cleanup (2)
- [ ] Hold-to-reel has press feedback, tension gauge with text state, cancel state and a toggle alternative (2, 7)
- [ ] Tide dial fixed top-centre, 1 Hz, no layout shift; centre of playfield and thumb zones clear (3)
- [ ] Toast = one at a time, no focus steal, inline mirror of every outcome (3)
- [ ] Sheets: one at a time, dots + close + scrim, focus trap/return, full page for long flows (4)
- [ ] Inputs ≥ 16 px, composer lifted above keyboard via `resizes-content` + `visualViewport` (4)
- [ ] Tidebook: play-money label, one-line rule, `%` probability, 0-default stepper, review → locked receipt → explicit close → result card (5)
- [ ] Logbook: four sections, three discovery states, empty states with action, sort/filter with counts (6)
- [ ] Every state uses colour + icon/shape + text; 4.5:1 / 3:1 contrast; 16 px inputs; reduced-motion path (7)
- [ ] Live region announces tide turns, stamps, slips and settlements without moving focus (7)
- [ ] rAF loop with delta, DPR ≤ 2, offscreen sprites, crowd LOD, adaptive low tier (8)
- [ ] Audio unlocked on gesture, synthesized cues, separate SFX/ambient controls persisted, captions on (9)

**Should**
- [ ] Progressive disclosure of Tidebook/Logbook/shop until their phase opens; pull-revelation hints only (1)
- [ ] Left-handed mirror, control size, text size, high contrast, reduce motion in Settings (2, 7)
- [ ] Landscape reflow tested; no hard orientation lock for sheets or menus (2)
- [ ] Chart/minimap markers carry unique glyph + colour; tide-dial/Tidebook chip while a slip is open (3)
- [ ] Tidebook session reality check and per-tide cap; settlement split shown after results (5)
- [ ] Logbook cross-links atoll ↔ titan ↔ tide history ↔ Tidebook outcome (6)
- [ ] Quality governor and `Reduced visuals` toggle; font loading ≤ 2 families (8)
- [ ] One semantic haptic/sound table; ambient suspended when hidden (9)

**Never**
- [ ] Splash/title screens, tutorial decks, modal tours, pre-play name prompts or forced consent asks (1)
- [ ] Invisible gestures, multi-finger chords, double-tap/long-press-only verbs, edge or notch targets (2)
- [ ] HUD over the playfield centre or thumbs; stacked toasts; modals during a titan fight or closing window (3)
- [ ] Stacked sheets, auto-opened modals, inputs hidden by the keyboard, `maximum-scale=1` (4)
- [ ] Odds-only display, pre-filled large stake, auto-rebet, near-miss effects, "win back" or "cash out" copy, real-money language (5)
- [ ] Blank empty states, hidden undiscovered entries, infinite-scroll-only lists (6)
- [ ] Colour-only meaning, motion-only outcomes, sound-only information, focus-stealing announcements (7)
- [ ] Per-frame DOM writes/allocations, raw DPR 3, WebGL/3D, autoplaying audio, per-frame vibration (8, 9)

---

## Sources
**Onboarding & information architecture**
- **NN-PD** Progressive Disclosure — https://nngroup.com/articles/progressive-disclosure/
- **NN-COACH** Instructional Overlays and Coach Marks for Mobile Apps — https://nngroup.com/articles/mobile-instructional-overlay/
- **NN-ONB** Mobile-App Onboarding: Components and Techniques — https://nngroup.com/articles/mobile-app-onboarding/
- **NN-TUT** Onboarding Tutorials vs. Contextual Help — https://nngroup.com/articles/onboarding-tutorials/
- **NN-EMPTY** Designing Empty States in Complex Applications — https://nngroup.com/articles/empty-state-interface-design/
- **NN-TABS** Tabs, Used Right — https://nngroup.com/articles/tabs-used-right/
- **NN-NOTIF** Indicators, Validations, and Notifications — https://nngroup.com/articles/indicators-validations-notifications/
- **NN-CONFIRM** Confirmation Dialogs Can Prevent User Errors — https://nngroup.com/articles/confirmation-dialog/
- **NN-PROX** Dangerous UX: Consequential Options Close to Benign Options — https://nngroup.com/articles/proximity-consequential-options/
- **NN-RESP** Response Time Limits — https://nngroup.com/articles/response-times-3-important-limits/
- **HIG-ONB** Apple HIG Onboarding — https://developer.apple.com/design/human-interface-guidelines/onboarding
- **HIG-GAMES** Apple HIG Designing for games — https://developer.apple.com/design/human-interface-guidelines/designing-for-games
- **HIG-CTRL** Apple HIG Game controls — https://developer.apple.com/design/human-interface-guidelines/game-controls
- **HIG-BTN** Apple HIG Buttons — https://developer.apple.com/design/human-interface-guidelines/buttons
- **HIG-SHEETS** Apple HIG Sheets — https://developer.apple.com/design/human-interface-guidelines/sheets
- **HIG-HAP** Apple HIG Playing haptics — https://developer.apple.com/design/human-interface-guidelines/playing-haptics
- **APP-GAMES** Apple: Onboarding for Games — https://developer.apple.com/app-store/onboarding-for-games/
- **POKI** Poki for Developers: Easy access & onboarding — https://developers.poki.com/guide/easy-access
- **M3-SHEET** Material 3 Bottom sheets (+ specs, 48 dp drag handle) — https://m3.material.io/components/bottom-sheets/guidelines · /specs
- **M3-SNACK** Material 3 Snackbar (+ accessibility) — https://m3.material.io/components/snackbar/guidelines · /accessibility

**Standards, accessibility & platforms**
- **WCAG** WCAG 2.2 (criteria cited by number: 1.1.1, 1.4.1, 1.4.3, 1.4.4, 1.4.10, 1.4.11, 2.1.1, 2.2.1, 2.2.2, 2.3.1, 2.3.3, 2.5.7, 2.5.8, 4.1.2, 4.1.3) — https://w3.org/TR/WCAG22/
- **WAI-TSM** Understanding SC 2.5.8 Target Size (Minimum) — https://w3.org/WAI/WCAG22/Understanding/target-size-minimum
- **WAI-STATUS** Understanding SC 4.1.3 Status Messages — https://w3.org/WAI/WCAG22/Understanding/status-messages
- **WAI-RM** Understanding SC 2.3.3 Animation from Interactions — https://w3.org/WAI/WCAG22/Understanding/animation-from-interactions
- **WAI-ARIA** WAI-ARIA 1.3 (dialog role, focus constraints) — https://w3.org/TR/wai-aria-1.3/
- **APG-DIALOG** WAI-ARIA APG Dialog (Modal) Pattern — https://w3.org/WAI/ARIA/apg/patterns/dialog-modal/
- **GAG-BASIC** Game Accessibility Guidelines: Basic — https://gameaccessibilityguidelines.com/basic
- **GAG-TARGET** GAG: Interactive elements / virtual controls large and well spaced — https://gameaccessibilityguidelines.com/ensure-interactive-elements-virtual-controls-are-large-and-well-spaced-particularly-on-small-or-touch-screens
- **GAG-REMAP** GAG: Allow controls to be remapped / reconfigured — https://gameaccessibilityguidelines.com/allow-controls-to-be-remapped-reconfigured
- **GAG-HAP** GAG: Include toggle/slider for any haptics — https://gameaccessibilityguidelines.com/include-toggle-slider-for-any-haptics
- **GAG-VOL** GAG: Provide separate volume controls or mutes — https://gameaccessibilityguidelines.com/provide-separate-volume-controls-or-mutes-for-effects-speech-and-background-music
- **GAG-CAPTION** GAG: Provide captions or visuals for significant background sounds — https://gameaccessibilityguidelines.com/provide-captions-or-visuals-for-significant-background-sounds
- **XAG-102, XAG-103, XAG-104, XAG-105, XAG-107** Xbox Accessibility Guidelines (contrast; additional channels; subtitles & captions; audio controls; input, touch sizing, remapping, orientation) — https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/102 (…/103, /104, /105, /107)
- **ANDROID-GAME** Android: Game controller recommended practices (hold ↔ toggle, remapping) — https://developer.android.com/games/sdk/game-controller/recommended-practices

**Touch, thumb reach, viewport & keyboard**
- **HOOBER13** How Do Users Really Hold Mobile Devices? — https://uxmatters.com/mt/archives/2013/02/how-do-users-really-hold-mobile-devices.php
- **HOOBER17** Design for Fingers, Touch, and People, Part 1 — https://uxmatters.com/mt/archives/2017/03/design-for-fingers-touch-and-people-part-1.php
- **MDN-POINTER** MDN Pointer events — https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events
- **MDN-TOUCH** MDN `touch-action` — https://developer.mozilla.org/en-US/docs/Web/CSS/touch-action
- **MDN-OVERSCROLL** MDN `overscroll-behavior` — https://developer.mozilla.org/en-US/docs/Web/CSS/overscroll-behavior
- **CHROME-OVERSCROLL** Chrome: Take control of your scroll — https://developer.chrome.com/blog/overscroll-behavior
- **WEBKIT-TAP** WebKit: More Responsive Tapping on iOS — https://webkit.org/blog/5610/more-responsive-tapping-on-ios/
- **MDN-ENV** MDN `env()` / safe-area insets — https://developer.mozilla.org/en-US/docs/Web/CSS/env
- **MDN-VIEWPORT** MDN viewport meta (`interactive-widget`, `viewport-fit`) — https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/meta/name/viewport
- **MDN-VV** MDN VisualViewport — https://developer.mozilla.org/en-US/docs/Web/API/VisualViewport
- **CHROME-VP** Chrome: viewport resize behavior changes (OSK) — https://developer.chrome.com/blog/viewport-resize-behavior
- **IOS-ZOOM** CSS-Tricks: 16px or larger text prevents iOS form zoom — https://css-tricks.com/16px-or-larger-text-prevents-ios-form-zoom

**Performance, audio & haptics on the web**
- **WEB-DEV-RAIL** web.dev: Measure performance with the RAIL model — https://web.dev/articles/rail
- **WEB-DEV-RENDER** web.dev: Rendering performance — https://web.dev/articles/rendering-performance
- **WEB-DEV-ANIM** web.dev: How to create high-performance CSS animations — https://web.dev/articles/animations-guide
- **WEB-DEV-CANVAS** web.dev: Improving HTML5 Canvas performance — https://web.dev/articles/canvas-performance
- **MDN-CANVAS-OPT** MDN: Optimizing canvas — https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas
- **MDN-DPR** MDN `devicePixelRatio` — https://developer.mozilla.org/en-US/docs/Web/API/Window/devicePixelRatio
- **PLAYKOVO** Canvas size and devicePixelRatio (practitioner, DPR cap 2) — https://developer.playkovo.com/developers/blog/canvas-resolution-devicepixelratio-html5-games
- **WEB-DEV-OFFSCREEN** web.dev: OffscreenCanvas — https://web.dev/articles/offscreen-canvas
- **WEB-DEV-CV** web.dev: `content-visibility` — https://web.dev/articles/content-visibility
- **WEB-DEV-FONT** web.dev: Optimize WebFont loading and rendering — https://web.dev/articles/optimize-webfont-loading
- **WEB-DEV-CLS** web.dev: Optimize Cumulative Layout Shift — https://web.dev/articles/optimize-cls
- **MDN-RAF** MDN `requestAnimationFrame` — https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame
- **FB-PERF** Meta for Developers: Game Performance (memory budgets) — https://developers.facebook.com/documentation/games/build/game-performance
- **MDN-AUDIO-BP** MDN: Web Audio API best practices — https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices
- **MDN-AUDIO-STATE** MDN: BaseAudioContext.state (iOS `interrupted`, hidden tabs) — https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/state
- **MDN-AUTOPLAY** MDN: Autoplay guide for media and Web Audio — https://developer.mozilla.org/en-US/docs/Web/Media/Autoplay_guide
- **MDN-VIBRATE** MDN: `navigator.vibrate()` — https://developer.mozilla.org/en-US/docs/Web/API/Navigator/vibrate

**Game UX, betting guardrails, HUD & prediction practitioners**
- **GC-RTS3** UK Gambling Commission RTS 3: rules, game descriptions, likelihood of winning — https://gamblingcommission.gov.uk/guidance/regulatory-returns-guidance/rts-3-rules-game-descriptions-and-the-likelihood-of-winning
- **AGCO** AGCO Ontario: Game Design and Features — https://agco.ca/en/responsibilities-and-resources/game-design-and-features
- **SPRINGER-RG** Addictive UX: Heuristic Evidence from Online Gambling UX (Springer, 2026) — https://link.springer.com/chapter/10.1007/978-3-032-14518-5_9
- **AVARK** Prediction market design patterns (practitioner guide) — https://avark.agency/learn/prediction-market-design-patterns
- **BETSLIP** Bet slip UX design patterns (practitioner guide) — https://spinlab.studio/bet-slip-ux
- **HUD-CANISIUS** HUD Design for PC Games: What Belongs on Screen? — https://canisius-ui.com/fieldnotes/hud-design-pc-games
- **HUD-GAMEDESIGN** HUD Design Principles: Displaying Information Without Obscuring the Game — https://gamedesign.gg/articles/hud-design-principles

**Note on evidence:** normative standards and platform guidance (WCAG/WAI, Apple HIG, Material 3, Xbox XAG, Game Accessibility Guidelines) are binding. NN/g, MDN, web.dev and Chrome for Developers are research or engineering guidance and are treated as binding defaults for this project. Practitioner sources (PlayKovo, Avark, Spinlab, Canisius, GameDesign.gg, CSS-Tricks) supply concrete patterns and numeric heuristics and are labelled as such. Live iPhone Safari behaviour was not tested for this note; keyboard and haptics rules state documented capability limits (MDN/WebKit) and must be confirmed on device during prototype review.
