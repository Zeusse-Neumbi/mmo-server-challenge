# Alignment Audit — Openwater: Tides of Titans (final closure, prototype v0.1b)

> **Historical record:** this audit covers the archived v0.1b 9-reef prototype.
> The canonical implemented 16-site slice is [`playable/`](playable/README.md)
> (see `prototype/README.md` for canon deltas and `WIRING_PLAN.md` for server
> wiring).

**Auditor:** independent alignment re-verification (final closure pass), 22 Dec 2026 16:16–16:30. **Scope:** docs, tokens.css, REVIEW, prototype source/README, screenshots + README, rendered-DOM checks. Read-only except this file.
**Verdict:** **Aligned — ready for design review.** 0 blockers · 0 majors · 0 open minors. All earlier audit items (P0–P4, M1–M3/m1–m9) and REVIEW §10.2 items H1–H5/M1–M9/L1–L3 are closed in source, docs and final captures. Only the documented prototype simulation limits remain (`prototype/README.md:69–80`).

## 1. Final closure fixes — verified

| Fix | Result / evidence |
|---|---|
| S1 helper + inline alerts | **Verified.** `entry.js:67` helper is exactly "Letters, numbers, spaces, _ - . · 16 characters." `entry.js:68` callsign error has `role="alert"` + `aria-describedby="callsign-help-… callsign-err-…"`; `entry.js:85` join-failed error has inline `role="alert"` (COPY_DECK:50/54/56). `actions.js:45–48` validation path only sets `callErr`/`state='invalid'` and refreshes — no `announce()`, so `#sr-alert` is untouched and the error is announced once. Rendered phone/desktop `S1?state=invalid` and `state=error` each show 1 transient inline `role="alert"` plus the 2 persistent regions; no double announcement. |
| S12 label | **Verified.** `radio.js:102` control label "Left-handed"; `data.js:413` note "Left-handed"; 0 "Left-handed layout" hits anywhere; regenerated `phone-settings.png` shows "Left-handed". |
| tools.css dead rule | **Verified.** 0 `.chart-zooms` hits in JS/HTML/CSS; dead 38 px rules removed; live `.chart-zoom-layer` and 48 px `.chart-tool` rules intact; file 145 lines. |
| Bookkeeping | **Verified.** `README.md:56` reads "(0 blockers, 0 majors — aligned, ready for design review)"; `REVIEW.md:29` addendum and `:234` §10.4 state the micro-nits are closed and no design-doc findings remain open. §10.1–§10.5 are the dated pre-cleanup review-round record (71-capture/stale-PNG notes there are historical), superseded by the addendum and §10.4. |
| Screenshots re-capture | **Verified.** All 74 PNGs rewritten 16:22:54–16:23:56 (local), after the last source edit (`actions.js` 16:22:47; previous newest edit 16:16). Capture list in `/tmp/opencode/capture.py` matches the 74 files exactly. `screenshots/README.md:3` ("fresh from the final code; no pre-cleanup captures remain") is now true. Spot-read `phone-settings.png` and `phone-join-edit.png` show the new copy. |

## 2. Verification matrix

- **JS/CSS:** `node --check` clean on all 20 JS modules; 0 unresolved relative imports; 0 files >500 lines (max `art.js` 495).
- **Rendered live regions (82 states):** all 74 capture URLs plus S1 invalid/error in phone/desktop/both and S0/S4 error. Every state has exactly the 2 persistent regions with locked ids/roles: `#sr-status` (`role=status aria-live=polite aria-atomic`) and `#sr-alert` (`role=alert aria-live=assertive aria-atomic`). 0 duplicate ids (including Both view). Only extra `role="alert"` nodes are the transient S1 invalid/error inline alerts (1 per device frame; required by COPY_DECK — not persistent regions). S11 feed is `role="log" aria-live="polite"`; S0 error / S13 use `role="alertdialog"`. No unexpected `aria-live` attributes.
- **Banned strings:** 0 real player-facing hits in docs or prototype JS/HTML/CSS; remaining grep matches are ban lists/guardrails, REVIEW history, canon names ("Wake Watcher" rank) or internal code (`art.js` `boat()` canvas helper, not copy).
- **Screenshots:** 75 directory entries = 74 PNG + README; 74/74 cited, 0 missing/uncited; dimensions match claims — 24×1440×900 (22 desktop + 2 shell), 47×390×844, 2×320×568, 1×844×390; all valid PNGs (66,309–362,988 bytes); all mtimes after all source edits.
- **Docs/links:** README 21 links and screenshots README 2 links all resolve; locked README/DECISIONS/GAME_DESIGN/COPY_DECK facts and prototype README claims unchanged from prior pass and still accurate.
- **Prior closures re-confirmed:** H1–H5, M1–M9, L1–L3 per §2 of the previous pass remain fixed in current source/captures (no regressions introduced by the closure edits).

## 3. Remaining items

| ID | Severity | Status |
|---|---|---|
| — | — | **No open blockers, majors or minors.** |

**Documented, non-blocking simulation limits (unchanged, `prototype/README.md:69–80`):** fixed snapshot clocks/counts, no live 1 Hz/engine/socket/fleet/persistence, no audio, Tip 1 only, Titan progress/hold does not accumulate, no ribbon auto-dismiss/S0 auto-advance/S14 auto-collapse, S15 pause notes-only, S10 full-height deviation, basic focus trap only (no roving radio-arrow keys), illustrative species/odds beyond Tackle Tin, "Both" view id suffixes.

## 4. Final verdict

**Aligned — ready for design review.** 0 blockers, 0 majors, 0 open minors. Docs, prototype source and the final 16:22–16:23 screenshot set are mutually consistent; all REVIEW §10.2 items and all earlier audit findings are closed. No design-doc changes or architectural work remain.
