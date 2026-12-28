# Openwater: Tides of Titans — design prototype v0.1b

> **Archived visual/flow prototype — historical 9-reef canon.** This is the
> original simulated-state design prototype kept for visual/interaction
> reference. It is **not** the current gameplay/data canon and is not wired to
> the server. The canonical standalone game is
> [`../playable/`](../playable/README.md) (16-site 4×4 “Sixteen Reefs”,
> 4,096-ray Tidebook, exact integer settlement, 1/2/3 stamps, $30–$100 base
> bounties, self-hosted fonts in `../playable/fonts/`). Server wiring is planned
> in [`../WIRING_PLAN.md`](../WIRING_PLAN.md).
>
> | Area | Archived prototype (v0.1b) | Canonical `../playable/` |
> |---|---|---|
> | World | 9 atolls | **16 atolls** (4×4, `ORIGINS=[18,138,258,378]`, `S=4`) |
> | Tidebook geometry scan | 2,048 rays | **4,096 rays** |
> | Tidebook math / settlement | float `floor2` | **exact integer** cents/tenths |
> | Titan stamp thresholds | 1 / 3 / 6 | **1 / 2 / 3** (18 total) |
> | Titan base bounties | $40/$50/$55/$65/$75/$150 | **$30/$40/$45/$50/$55/$100** |
> | Stampede crowd bonus | promotes weight band one step | **+30% bounty only** (no band cliff) |
> | Fonts | `prototype/fonts/` + old token imports | **`playable/fonts/`** self-hosted via `tokens.css` |
> | Runtime | static snapshot states, no live clock/audio | **live 60 s loop**, audio, 190 unit tests + Chrome CDP E2E |
>
> The prototype remains runnable for historical review; all original 9-reef
> copy, screenshots and numbers below are intentionally left as the v0.1b record.

Self-contained, **no-network**, simulated-state prototype of the Bureau of Titanology interface. Reference captures: phone **390×844** and desktop **1440×900**; responsive checks cover **320×568** portrait and **844×390** landscape. Vanilla HTML/CSS/JS modules, no build step, no engine or server code. Copy and states follow the locked review resolutions (`ALIGNMENT_AUDIT.md` §1–§7) and the §10.2 prototype cleanup.

## Open it

```bash
cd design
python3 -m http.server 8123
# http://127.0.0.1:8123/prototype/index.html
```

The shell has a screen navigator, state chips, **Phone / Desktop / Both**, a 16-step **Guided watch** stepper, a **Notes** drawer with per-screen design notes + doc links, **Reduce motion** and **Copy link**. Sidebar and stage scroll independently on desktop.

### URL parameters

| Param | Values | Effect |
|---|---|---|
| `view` | `phone` \| `desktop` \| `both` | Device(s) to render (default `both`; `bare=1` defaults to one) |
| `screen` | `S0`…`S15` | Screen id |
| `state` | see matrix | Screen state (falls back to the first state) |
| `tab` | `sell` \| `launches` \| `crates` \| `gear` | Quartermaster tab (S8) |
| `guide` | `0`…`15` | Guided-watch step (sets screen + state) |
| `notes` | `1` | Open the design-notes drawer |
| `bare` | `1` | Hide the shell; render the device at the exact viewport (captures) |
| `motion` / `visuals` / `hand` / `contrast` / `text` | `reduce`, `low`, `left`, `high`, `S\|M\|L` | Seed Settings preferences; kept in sync in the URL |

Hash parameters (`#screen=S6&state=tag-ready`) override the query; Back/Forward, hash edits and shell actions update the URL via `history.replaceState`.

## Screens & states

| ID | Screen (surface) | States in shell / URL |
|---|---|---|
| S0 | Loading | `loading`, `slow`, `error` |
| S1 | Join (paper card over sea) | `default`, `edit`, `invalid`, `error` |
| S2 | World / HUD | `idle`, `line`, `bite`, `reel`, `catch`, `hush`, `docked` (Dock & sell), `dockempty` (Dock), `holdfull`, `turn`, `tagged` |
| S3 | Orientation hint | `default`, `hush` |
| S4 | Archipelago Chart (phone page / desktop dialog) | `open`, `hush`, `error` |
| S5 | Tide Forecast (popover under dial) | `open`, `hush`, `tagged` |
| S6 | Titan Encounter | `phase2`, `phase1`, `bite`, `phase3`, `pause`, `tag-ready`, `escape`, `cross-turn` (“Still on the line · The Ledger”) |
| S7 | Catch Result | `ribbon`, `card`, `deferred` |
| S8 | Quartermaster's Table (page / 420 px rail) | `docked`, `empty`, `away` × tab |
| S9 | Captain's Log (page / 420 px rail) | `titans`, `sealife`, `tidebook`, `stations` |
| S10 | Tidebook Slip (bottom sheet / rail) | `open`, `review`, `placed`, `closed` (locked slip 0:07), `closed-unsigned` (no slip 0:07), `hushjoin` (joined in Hush 0:06, read-only), `win`, `lose`, `courtesy`, `zero` (balance under 1 chit) |
| S11 | Radio & chat (page / rail) | `feed`, `bureau`, `wardens`, `empty` |
| S12 | Settings & Help (one sheet, no tabs) | `default`, `help` |
| S13 | Session / connection (forced card) | `reconnecting`, `back`, `lost`, `loaderror` |
| S14 | Tag celebration | `default`, `receipt` |
| S15 | Supply Crate (blocking modal) | `pick`, `selected` (closes on Keep; blocked from starting new at 0:45–1:00) |

All states above have named captures in `../screenshots/README.md` (74 PNGs).

## Guided watch (16 steps)

Join → First cast → Bite! → Hook & reel → Catch Ribbon → Turn bell & Titan callout (`S2/turn`) → Sail to Wake (`S4`) → Titan fight phases (`S6/phase2`) → Tag celebration (`S14`) → Tidebook open → Sign slip (receipt) → Hush · slip locked (`S10/closed`) → Turn settles · Right → Dock & sell (`S8/sell`) → Supply Crate (`S15/pick`) → Captain's Log stamped (`S9/titans`). Back/Next update the URL and both views; 16 tick marks show progress.

## Interactions that work

- **Tidebook:** candidate select, stepper `−/+/1/5/Max/Clear` (whole chits 1–20), live return preview in tenths, review → sign (“Stamping…” → receipt) → change/tear up (refund) → next tide. `fmtChits(tenths)` shows integers whole and one decimal only when needed (`25`, `35`, `1.9`, `1.4`); no `.0` is printed. Courtesy (`courtesy`) shows 0.4 → 1.4 after a 1-chit loss. The sheet is compacted so pick + stake fit at 390×844; when a sheet body is cut (notably 320×568 and S10 `zero`/`hushjoin`) a sticky “Scroll for more ↓” cue disappears at the end. See the full-height deviation under Known gaps.
- **Quartermaster:** all tabs; Sell all (+$30, receipt, empty hold, fishable-water copy); Buy Bay Survey Launch ($100, unlocks Surveyor's Crate and re-gates the Offshore Cruiser); Open Tackle Tin → S15; Choose one → Keep → Crates with toast + Gear bar (Lure Luck +8%). Away disables transactions with reasons; Set course closes and auto-sails.
- **Pick-One:** cards select (`aria-pressed`), Keep enables only with a choice; no Close/Esc. Phone title sits full-width under the kicker, clock chip below it; footer copy “Choose one to keep. Your pick is final.”
- **Captain's Log:** tabs, Titan filter, 4 logged + 3 unknown Titans, 23 sea-life rows, Landing Book + record, station dossiers. Header: **Linekeeper · 4 of 18 stamps**, “Points: 5 · Next rank at 7” (4 stamps + ⌊6/4⌋ = 5 ≥ 4). Stations count is computed from `ATOLLS`: **5 of 9 visited**. Sea Life zone bands show “Reward on completion: $X” until every species is seen; only then “Zone complete · +$X” + stamp.
- **Chart:** atoll hit targets (48 px) select a station; selecting the already-selected atoll or Set course closes to S2 with “Course set — sailing to …” (auto-sails at cruising speed; cancels on stick, new pin, arrival or opening a sheet). Zoom/fit/centre work. Phone drops soundings and compacts zone labels.
- **HUD:** Cast → line out (`Reel in` → idle); Bite! → Hook! → fish reel snapshot (press-hold visual); Dredge cycles six sample finds matching the `../data/core.json` USE ladder (+1/+5/+25/+100/+1,000/+10,000 Tide Marks; find names are cosmetic labels; no live core reply exists). Catch HUD, ribbon and Catch Card all show **hold 4/6**; Dock/Dock & sell → Quartermaster; help/settings/minimap/dial/ticket/nav; Esc closes overlays (not during a fight, S13, S15).
- **Radio:** All/Bureau/Wardens, UTF-8 byte counter, 120-byte guard, 2 s Send cooldown, sent messages append, draft kept.
- **Settings:** switches + segmented controls; Reduce motion stops canvas animation + pulses; Left-handed mirrors stick/cluster; Text size zooms sheet bodies; High contrast strengthens borders; Quality defaults to `auto`; Haptics shows disabled “Not available on this device” when `vibrate` is missing (S1 omits the toggle).
- **Shell:** view switch, Guided watch, navigator, state chips, notes, docs menu, Reduce motion, Copy link; hash/query navigation. Modal dialogs (`role=dialog`/`alertdialog`) take initial focus, trap Tab/Shift+Tab and restore focus after re-render; in **Both** view every element id and ARIA/url reference is suffixed per device so ids stay unique.

## Known gaps

- **State snapshots, not a live game.** Fixed dial times/counts per state; no 1 Hz clock, WebSocket, engine, fleet simulation or persistence (refresh restores URL state only; call sign/settings are not saved). Sheet/Tidebook clocks are per-state matching snapshots, not a live clock.
- **No audio.** Sound/Ambient/Captions/Haptics are preference toggles. “Check connection” only announces advice.
- **Orientation:** Tip 1 coach card only (“Tap the water to cast.”); the 6-step ladder is not implemented.
- **Titan fight:** snapshots for phases/tension/pause/escape/cross-turn; hold shows a pressed state while pressed but progress does not accumulate. Canvas silhouettes exist for The Commodore, The Ledger and The Comma; the other three appear only as Log marks/forecast icons.
- **No auto-dismiss:** Catch Ribbon does not auto-dismiss; S0 Loading does not auto-advance; S14 does not auto-collapse to the receipt chip; S15 pause 0:45–1:00 is notes-only. S15 deliberately has no Close/Esc.
- **S10 detent deviation (prototype-only):** S10 opens as a compact full-height sheet (`.sheet--tall`) rather than the locked mid detent; this is deliberate so candidates + stake stay visible/scrollable with the scroll cue at 390×844 and 320×568.
- **Focus/keys:** basic modal Tab trap + focus restore only; no roving radio-arrow key pattern.
- **Data samples:** species list, fish weights, bounties, session stats and Surveyor's Crate / Deep-Sea Case odds are illustrative placeholders (Tackle Tin 62/25/10/3 and Epic-or-better 13% come from the brief). Dredge's six sample awards match the core `core.json` USE ladder; find names are cosmetic. Log Tidebook record (“Staked 12 chits”) and S10's dynamic session line are separate snapshots.
- **Log rows:** Titan entries are not individually collapsible; Sea Life lists all 23 rows.
- **Shell chrome:** presenter-only shell controls stay outside the 48 px in-device target pass; small SVG map labels are decorative.

## What changed in the v0.1b cleanup

- **Highs:** S10 compacted pick/stake + scroll cue (H1); S15 phone header stacked, full-width title (H2); S14 tag card meta stacked/contained + desktop verified (H3); Sea Life completion reward logic (H4); 320 px and 844×390 landscape rules (H5).
- **Meds:** Stations 5 of 9 from data (M1); catch HUD/ribbon/card hold 4/6 (M2); type floors ≥11 meta / ≥12 status-action (M3); all in-device targets ≥48×48 (M4); `role=log`, unique ids in Both, basic focus trap (M5); six desktop top-bar buttons (M6); copy cleanup in S10/S11/S12/S15 (M7); Tip 1 cast-only (M8); Dredge ladder note (M9).
- **Lows:** snapshot coherence — `tagged` 0:12/Last call/closes 0:02, zero courtesy chip, hushjoin 0:06, one Review Back (L1); HUD-safe canvas labels, thinned phone chart labels, flat join scrim (L2); all **74** captures regenerated (L3).

## File map

```
prototype/index.html            shell skeleton
prototype/css/                  shell, base, hud, paper, qm-log, tidebook, tools, responsive (each ≤500 lines)
prototype/js/app.js             shell render, device scaling, URL history, focus trap, scroll cues, responsive classes
prototype/js/store.js           URL parse/sync, navigation, guide, announcer (#sr-status / #sr-alert)
prototype/js/actions.js         event delegation + simulated interactions
prototype/js/data.js            canon names, states, guided watch, dispatches, finds, crates, gear
prototype/js/render.js          screen → renderer table
prototype/js/entry.js           S0, S1          js/world.js      S2, S3, S5, S6, S7, S14 + Catch Card
prototype/js/hud.js             HUD builders    js/hud-extra.js  S6 data/ribbon, forecast, tag, ribbon
prototype/js/art.js             procedural dusk sea, fleet, Wake, Titan silhouettes
prototype/js/chart.js           chart SVG + HUD mini charts
prototype/js/qm.js              S8              js/logbook.js    S9
prototype/js/tidebook.js        S10             js/radio.js      S11, S12
prototype/js/overlays.js        S4, S13, S15    js/chrome.js     sheet/rail shells, clock chip, pips
prototype/js/icons.js / marks.js / util.js      icons / atoll crests + Titan & fish marks / fmtChits
```

All `.js` / `.css` files are ≤ 500 lines; no external requests. The shared
`../tokens.css` now imports the self-hosted faces from `../playable/fonts/`;
the prototype's own `fonts/` folder remains as archived v0.1b material.

## Screenshots (`design/screenshots/`, 74 files, all regenerated from v0.1b source)

Required set (unchanged names): `phone-join`, `phone-hud`, `phone-titan`, `phone-catch-ribbon`, `phone-tidebook-open`, `phone-tidebook-placed`, `phone-log`, `phone-quartermaster`, `phone-pick-one`, `phone-settings`, `desktop-join`, `desktop-hud`, `desktop-tidebook`, `desktop-quartermaster`, `desktop-log` — plus the full 74-file index in `../screenshots/README.md`.
New responsive checks: `phone-hud-320.png`, `phone-tidebook-open-320.png` (320×568); `phone-hud-landscape.png` (844×390).
Shell: `shell-both.png`, `shell-notes.png` (1440×900, chrome visible, brand v0.1b).
