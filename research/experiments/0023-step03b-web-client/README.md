# 0023 — Step 03B: modular Openwater web client (Issue #5, PR 2 of 2)

## Question
Can the 1,898-line `web/app.js` God-file be split into <=500-line ES modules
and reskinned to the Archipelago world without breaking sim parity or the
action-reply server rules from Step 03A?

## Change
- `web/terrain.js` (129L): exact JS mirror of `crates/common/src/archipelago.rs`
  (S=7, origins [68,188,308], 9 named ATOLLS, nearestAtoll/zoneAt/atTown/
  isOpenWater) + f32-exact loadMap/cellOf/allowedAt/stepTerrain. Loads
  `/data/terrain.txt` first, falls back to `/data/archipelago_terrain.txt`.
- `web/app.js` 1,898L -> 121L boot/loop/wiring; new `web/client/`: state.js
  (167L), net.js (266L: S_HOTSPOT frenzy, S_RESULT adds core reward + crab
  toast, authoritative S_WALLET, no S_WORLD), hud.js (200L), shop.js (228L
  Reef Market), input.js (167L: WASD/T/E/Enter/touch), render_world.js
  (384L: layered depth shading, zone rings, 9 atoll markets, frenzy),
  render_entities.js (257L: hulls, wake, bobbers, compass, minimap).
- `web/sim.js`, `web/fish.js`, `web/fish/*.js` untouched. `.file-size-allowlist`
  now EMPTY (0 God-files repo-wide). Tidepool -> Openwater rebrand, teal/coral/gold palette, zero CDN.

## Verdict: kept
- `bash scripts/check_file_limits.sh` exits 0 with an empty allowlist.
- `node --check` clean on every web JS; `node tools/sim_parity.mjs` PASS.
- `cargo test --release` PASS (all suites).
- Live E2E (tide-server archipelago + tide-bridge, agent-browser):
  HTTP 200 + JS MIME for /, app/terrain/sim/fish, all /client/*.js,
  /data/*.json, /data/archipelago_terrain.txt; 0 console errors.
  Join -> WELCOME id assigned, S_HOTSPOT frenzy received; WASD MOVE moves
  the player; T (USE) -> S_RESULT credits cash + crab-trap toast;
  sailed to within 352u of Kraken Reach, CAST -> S_FISH waiting,
  bobber rendering; minimap shows 9 atolls; off-screen frenzy compass arrow.
  The only 404 is the deliberate /data/terrain.txt fallback probe in the
  root-repo layout (succeeds via archipelago_terrain.txt).

Step 03 (#5) is complete with this PR.
