# Screenshot Index — design prototype v0.1b (archived)

> **Archived prototype captures — historical 9-reef canon.** These 74 PNGs are
> the v0.1b simulated-state prototype screenshots, not captures of the current
> **16-reef** standalone playable slice in [`../playable/`](../playable/README.md)
> and not live server screenshots. The canonical playable slice is tested with
> `node design/playable/tests/e2e_playtest.mjs`, which writes current
> verification screenshots to `/tmp/opencode/titans-e2e/<config>/`. See
> [`../prototype/README.md`](../prototype/README.md) for the canon delta table.

**74 captures** regenerated from the v0.1b source after the `REVIEW.md §10.2` cleanup (22 Dec 2026). Every file is fresh from the final code; no pre-cleanup captures remain.

Capture method: headless Chrome (`--headless=new --hide-scrollbars --force-device-scale-factor=1 --virtual-time-budget=2500`) against `python3 -m http.server 8123` run from `design/`, using the bare device URL:

`http://127.0.0.1:8123/prototype/index.html?view=<phone|desktop|both>&screen=S..&state=..&bare=1`

- **Phone captures** (50): 47 at **390×844** (`bare=1`), plus `phone-hud-320.png` and `phone-tidebook-open-320.png` at **320×568**, and `phone-hud-landscape.png` at **844×390**.
- **Desktop captures** (22): **1440×900** (`bare=1`).
- **Shell captures** (2): **1440×900**, chrome visible (no `bare=1`).
- **URL/state note:** every `<phone|desktop>-<slug>.png` maps to its screen/state via the matrix in [`../prototype/README.md`](../prototype/README.md) (e.g. `phone-tidebook-open.png` = `screen=S10&state=open`; `phone-hud-catch.png` = `screen=S2&state=catch`; `desktop-quartermaster-crates.png` = `screen=S8&state=docked&tab=crates`). The three new viewport captures use `screen=S2&state=idle` at 320×568 / 844×390 and `screen=S10&state=open` at 320×568. `shell-both.png` = `?view=both&screen=S2&state=idle`; `shell-notes.png` = `?view=desktop&screen=S6&state=phase2&guide=7&notes=1`.

S10 opens as a compact **full-height** sheet rather than the locked mid detent (prototype-only deviation documented in `../prototype/README.md`); at 320×568 the pinned footer stays clear and the “Scroll for more ↓” cue marks the scrollable body.

## Key captures

| File | Screen / state |
|---|---|
| `phone-join.png`, `desktop-join.png` | S1 Join, one-tap entry + promise |
| `phone-hud.png`, `phone-hud-320.png`, `phone-hud-landscape.png`, `desktop-hud.png` | S2 World/HUD idle at 390×844, 320×568, 844×390, 1440×900 |
| `phone-hud-bite.png`, `phone-hud-reel.png`, `phone-hud-catch.png`, `phone-hud-hush.png` | S2 Bite / reel / Catch Ribbon (HUD hold 4/6) / The Hush |
| `phone-titan.png`, `phone-titan-phase3.png`, `phone-titan-tag-ready.png` | S6 Titan encounter phases |
| `phone-titan-cross-turn.png`, `desktop-titan-cross-turn.png` | S6 “Still on the line · The Ledger” after Turn |
| `phone-catch-ribbon.png`, `phone-catch-card.png` | S7 Catch Ribbon / special Catch Card (both hold 4/6) |
| `phone-tidebook-open.png`, `phone-tidebook-open-320.png`, `phone-tidebook-review.png`, `phone-tidebook-placed.png` | S10 Tidebook open (390 / 320 px) → review → stamped receipt |
| `phone-tidebook-closed.png`, `phone-tidebook-win.png`, `phone-tidebook-lose.png` | S10 books closed / Turn results |
| `phone-tidebook-courtesy.png`, `phone-tidebook-zero.png`, `phone-tidebook-hushjoin.png` | S10 courtesy top-up, below-1-chit (courtesy chip), Hush join 0:06 |
| `desktop-tidebook.png`, `desktop-tidebook-placed.png` | S10 desktop 420 px paper rail |
| `phone-log.png`, `phone-log-sealife.png`, `phone-log-tidebook.png`, `phone-log-stations.png` | S9 Captain's Log tabs; Sea Life “Reward on completion”; Stations 5 of 9 |
| `phone-quartermaster.png`, `phone-quartermaster-launches.png`, `phone-quartermaster-crates.png`, `phone-quartermaster-gear.png`, `phone-quartermaster-away.png` | S8 Quartermaster tabs/states |
| `phone-pick-one.png`, `phone-pick-one-selected.png` | S15 Open Supply Crate → chosen (phone title full-width) |
| `phone-chart.png`, `phone-chart-hush.png`, `desktop-chart.png` | S4 Chart (phone soundings dropped, labels compacted) |
| `phone-forecast.png`, `desktop-forecast.png` | S5 Tide Forecast |
| `phone-settings.png`, `phone-settings-help.png` | S12 Settings & Help |
| `phone-session-lost.png`, `phone-session-reconnecting.png` | S13 session states |
| `phone-tag.png`, `desktop-tag.png` | S14 Tag celebration (meta contained at 390 + desktop) |
| `phone-orientation.png` | S3 Tip 1 of 6 · Cast, cast sentence only |
| `phone-radio.png`, `desktop-radio.png` | S11 Radio feed/composer |
| `shell-both.png`, `shell-notes.png` | Prototype shell v0.1b: both frames / notes drawer |

## All captures by screen (74)

- **S0 Loading:** `phone-loading.png`
- **S1 Join:** `phone-join.png`, `phone-join-edit.png`, `desktop-join.png`
- **S2 World/HUD:** `phone-hud.png`, `phone-hud-320.png`, `phone-hud-landscape.png`, `phone-hud-bite.png`, `phone-hud-reel.png`, `phone-hud-catch.png`, `phone-hud-hush.png`, `phone-hud-docked.png`, `phone-hud-dock-empty.png`, `desktop-hud.png`, `desktop-hud-hush.png`, `desktop-hud-dock-empty.png`
- **S3 Orientation:** `phone-orientation.png`
- **S4 Chart:** `phone-chart.png`, `phone-chart-hush.png`, `desktop-chart.png`
- **S5 Forecast:** `phone-forecast.png`, `desktop-forecast.png`
- **S6 Titan Encounter:** `phone-titan.png`, `phone-titan-phase3.png`, `phone-titan-tag-ready.png`, `phone-titan-cross-turn.png`, `desktop-titan.png`, `desktop-titan-cross-turn.png`
- **S7 Catch Result:** `phone-catch-ribbon.png`, `phone-catch-card.png`, `desktop-catch-card.png`
- **S8 Quartermaster:** `phone-quartermaster.png`, `phone-quartermaster-launches.png`, `phone-quartermaster-crates.png`, `phone-quartermaster-gear.png`, `phone-quartermaster-away.png`, `desktop-quartermaster.png`, `desktop-quartermaster-crates.png`
- **S9 Captain's Log:** `phone-log.png`, `phone-log-sealife.png`, `phone-log-tidebook.png`, `phone-log-stations.png`, `desktop-log.png`, `desktop-log-stations.png`
- **S10 Tidebook:** `phone-tidebook-open.png`, `phone-tidebook-open-320.png`, `phone-tidebook-review.png`, `phone-tidebook-placed.png`, `phone-tidebook-closed.png`, `phone-tidebook-closed-unsigned.png`, `phone-tidebook-win.png`, `phone-tidebook-lose.png`, `phone-tidebook-zero.png`, `phone-tidebook-courtesy.png`, `phone-tidebook-hushjoin.png`, `desktop-tidebook.png`, `desktop-tidebook-placed.png`, `desktop-tidebook-courtesy.png`, `desktop-tidebook-hushjoin.png`
- **S11 Radio:** `phone-radio.png`, `desktop-radio.png`
- **S12 Settings & Help:** `phone-settings.png`, `phone-settings-help.png`, `desktop-settings.png`
- **S13 Session/connection:** `phone-session-lost.png`, `phone-session-reconnecting.png`, `desktop-session-lost.png`
- **S14 Tag celebration:** `phone-tag.png`, `desktop-tag.png`
- **S15 Supply Crate:** `phone-pick-one.png`, `phone-pick-one-selected.png`, `desktop-pick-one.png`
- **Shell:** `shell-both.png`, `shell-notes.png`

## Notes

- Captures are static snapshots from the simulated-state prototype; they are not live screenshots of a running server/engine. Manifest/state/clock values are fixed per fixture.
- Prototype-only gaps (no live clock/audio/engine, Tip 1 only, no auto-dismiss, S10 full-height deviation, data samples) are listed in [`../prototype/README.md`](../prototype/README.md) and `REVIEW.md §10`.
- To regenerate a capture after a prototype change, serve `design/` on port 8123 and run headless Chrome at 390×844 (phone) or 1440×900 (desktop) with `--virtual-time-budget=2500` against the bare URL pattern above; use 320×568 or 844×390 for the viewport checks.
