# Step 03 — Archipelago Map & Game Pivot Plan ("Openwater v3")

## Objective

Eliminate the **85%-locked-map density bottleneck** of `openwest` (which capped v1 at 11,500 players / 1.4 GB/s peak) **without** turning Openwater into a boring core-only stub.

Transform Openwater into an **Archipelago Reef Fishing MMO**:
- **100% open ocean (`layer 0`)** across the entire `10,000 × 10,000` world,
- **9 spaced Reef Atolls / Floating Fish Markets (`layer 1`, `free 3`, `hotspot 2`)** on a `3,000`-unit grid matching the core hotspot jump length,
- **100% action-reply extensions** (zero continuous unsolicited extension traffic during bot runs, 100% identical bot/human code path per `@arjaythedev`'s PR #8 ruling),
- **Cohesive, playable browser client (`web/`)** reskinned from Tidepool's proven Canvas 2D fishing/fight/shop UI to match the Archipelago world.

---

## Phase 3.1 — Archipelago Venue Terrain Map (`terrain.txt`)

### Core geometry & parameters
- World: `10,000 × 10,000` (`400 × 400` cells of `25 × 25` units).
- Headers:
  ```text
  free 3
  hotspot 2
  ```
- Cell masks:
  - `'1'` (layer 0 = Open Sea / Sailing): **every cell by default** (`100%` of the world, `0.00%` blocked!).
  - `'3'` (layer 0 + layer 1 = Reef Atoll / Anchored Harbor): **9 squares** of `S × S` cells centered at `3,000`-unit spacing along both axes!
- Candidate origins (in cells, `origin_units / 25`):
  - **Config A (`7×7` squares, `175 × 175` u):** origins `[68, 188, 308]` (`1700, 4700, 7700` → centers `1787.5, 4787.5, 7787.5`, exact `3000.0` spacing). Already validated in `research/experiments/0007-venue-terrain/gen_venue.py`.
  - **Config B (`5×5` squares, `125 × 125` u):** origins `[68, 188, 308]` (centers `1762.5, 4762.5, 7762.5`, exact `3000.0` spacing) — tighter hotspot snap to atoll centers, check `snap_hotspot` fallback rate across 1,000 seeds!
- **Why NO locked layers (`2` or `3`) on the terrain map:**
  - `Nav.lock = None` (`crates/bot/src/nav.rs:60-64`), so `lock_tester` bots never bunch at locked cells.
  - Vessel upgrades (Skiff → Bay Cruiser → Offshore Contender) remain real game progression via `C_BUY_BOAT` (unlocking deeper casting zones, bigger coolers `6 → 15 → 30`, and distinct hull art in the `flags` byte), enforced server-side in `on_cast` without blocking bot movement!
  - `on_layer` still keeps the exact generic two-check order (`!map.allowed_at → REJECT 16`, then `!map.is_free → REJECT 17`) so the code is 100% spec-compliant for any map.

### Generator & Verification Script (`crates/common/examples/gen_archipelago.rs` or Python generator)
Write a deterministic generator + validation script that checks across **1,000 random `HOTSPOT_SEED` values** (`0..1000`):
1. `TerrainMap::validate()` returns `Ok` (`blocked == 0`, `layers == 2`, `connected == true`, `no dead 10×10 windows`, `free 3`, `hotspot 2`).
2. `HotspotPath` jump-distance distribution across 15 periods per seed:
   - Mean jump distance ≈ `3,000` units (vs `2,519` on `openwest` with `821`u dips!).
   - Count of 1,000-try `snap_hotspot` fallbacks on period 0 and periods 1..14 (target: `< 5%` on period 0, `0%` on periods 1..14).
3. Sweep `S ∈ {5, 7}` in Step 01's `bench_fanout` (`N = 20,000`, `mixed`) and Step 01's `run.sh --preset chase-hold`:
   - Pick the `S` with lower `peak_wire_gbps` AND `chasers near >= 70%` (ample margin above the 50% hard rule!).

### Smart Uniform Spawns (with Atoll Clearance)
- Keep uniform whole-map spawns across layer-0 cells (`100%` of the world — **10× larger spawn area** than `openwest`'s 10.1% land strip!).
- Add **500-unit clearance** from the 9 Reef Atoll centers when picking a spawn point (re-draw up to 16 times if within 500u of any atoll center).
  - **Why:** Prevents churn/new joins from spawning straight into an active hotspot frenzy crowd (cuts transit/join burst bytes), while still spawning players cleanly on open water across the archipelago.
  - Verify every spawned coordinate satisfies `map.allowed_at(x, y, 0)` (core rule 4).

---

## Phase 3.2 — Server Game Rules & Fair-Play Extension Audit (`crates/server/src/game.rs`, `crates/common/src/terrain.rs`)

### Keep 100% Fair-Play Compliance (Identical Bot & Human Code Path)
Audit every server→client extension opcode (`0xA0–0xFF`):

| Opcode | Old Tidepool behavior | New Archipelago Openwater behavior | Cost on bots |
|---|---|---|---|
| `S_WALLET` (`0xA2`) | Sent on join, on every core `USE`, on every `LAYER` switch, and on shop/fishing | Sent **ONLY on join (1×)** and in reply to fishing/shop/layer-sell actions (`C_CAST`/`C_SELL`/`C_BUY_BOAT`/`C_OPEN_BOX`/`C_PICK`, or `C_LAYER` when cooler > 0 to auto-sell). **Do NOT send `S_WALLET` on `on_use`!** Client updates cash display from `S_RESULT` (`use_total` + `fish_cents` or adds `core.outcomes[outcome].reward` on `S_RESULT`). | **~0 B/p/s** (1 packet on join only) |
| `S_WORLD` (`0xA5`) | ~1,080 B broadcast to **every player every 5 s** + O(N) density rebuild on every hotspot jump! | **Remove the 5 s density-grid broadcast!** Clients already receive core `S_HOTSPOT` (`0x86`) on join and every jump (for the Big Frenzy) and draw the static archipelago from `terrain.txt`. Optionally keep a tiny 25-byte `S_WORLD` only when a rare nearshore/offshore mini-frenzy spawns (every ~3 min), OR drop mini-frenzies completely so `S_WORLD` is **0 bytes**. | **0 B/p/s** (and removes the peak-tick O(N) density loop!) |
| `S_FEED` (`0xA4`) | Global broadcast on every Big Frenzy jump + rare catches | Keep ONLY for genuinely rare human catches (Trophy/Record/Legendary box/Boat purchase). Drop `FEED_FRENZY` on hotspot jumps (redundant with core `S_HOTSPOT`, which already alerts the client!). | **0 B/p/s** |
| `S_FISH` (`0xA1`) | Reply to `C_CAST`/`C_HOOK`/`C_FIGHT_END` + bite timers | Unchanged (action-reply only; track `active_casts: Vec<usize>` so `simulate()` only iterates players who actually have a line cast — **O(active_casts) = 0 ops on bots instead of O(N) scan every tick!**). | **0 ns, 0 B/p/s** |
| `S_BOBBERS` (`0xA6`) | Sent in fan-out for casting players | Unchanged when `active_bobbers > 0`, gated by single `if c.active_bobbers > 0` check (Phase 2.1). | **0 ns, 0 B/p/s** |
| `S_CHAT` (`0xA3`) | Local chat within 150u | Unchanged via `c.chat_speakers` list (Phase 2.1). | **0 ns, 0 B/p/s** |

**Fair-play check:** Zero IP checks, zero client-hello opt-ins, zero bot branches. Every connection runs the exact same code path.

### Archipelago Gameplay Rules (`crates/common/src/terrain.rs` & `crates/server/src/game.rs`)
Update the pure shared geometry module (`crates/common/src/terrain.rs` + `web/terrain.js` mirror) cleanly inside the submission (and keep root `crates/common` tests green or isolate archipelago geometry cleanly — see Step 05 note on keeping root repo clean vs submission fork!):

1. **9 Named Reef Atolls** (centers at `{1787.5, 4787.5, 7787.5}²` for `7×7`, or matching chosen `S`):
   - `ATOLLS: [(&str, f64, f64); 9]` = `Coral Keys`, `Pelican Shoal`, `Siren Atoll`, `Tidebreaker`, `Emerald Reef`, `Gale Harbor`, `Sunken Spire`, `Marlin Cay`, `Kraken Reach`.
   - Each atoll square (`layer 1` allowed) is a **Floating Fish Market & Reef Sanctuary**.
2. **Zones for `C_CAST` (radial from nearest Reef Atoll — so every part of the map is fishable!):**
   - `dist_to_nearest_atoll(x, y)`:
     - `<= 450` units → **Zone 0 (Reef Shallows)** — free for everyone (`boat_level >= 0`)! This includes every Big Frenzy (which spawns inside an atoll, radius 200u)!
     - `450..1150` units → **Zone 1 (Mid-Sea Channels)** — unlocked by buying **Bay Cruiser ($100, `boat_level >= 1`)**.
     - `> 1150` units → **Zone 2 (Abyssal Deep)** — unlocked by buying **Offshore Contender ($1,250, `boat_level >= 2`)**.
   - **Open water check:** anywhere in bounds (`[0, 10000]`) outside the tiny floating market dock platform at each atoll's exact center (or everywhere in bounds — you can cast from your anchored boat right off the reef!).
3. **Fish House / Shop proximity (`at_town`):**
   - Within `140` units of ANY of the 9 atoll centers (so anywhere inside an atoll square lets you sell, buy boats, and open boxes!).
   - Switching to `layer 1` (`E` key = "Anchor at Reef / Market") inside an atoll automatically sells your cooler if non-empty (same rewarding loop as Tidepool's dock landing!).
4. **`flags` byte (`pack_state` in `STATE` and `TICK_END`):**
   - Bits `0–1`: vessel visual (`0` Starter Skiff on L0, `1` Bay Cruiser, `2` Offshore Contender, `3` Anchored at Reef L1).
   - Bits `2–4`: activity (`0` idle, `1` waiting/line out, `2` biting, `3` fighting, `4` crab-trap USE active for 20 ticks — gives visual feedback when bots or humans press `T`!).
   - Bits `5–7`: reserved `0`.
5. **USE (`on_use`, `T` key = "Haul Crab Trap"):**
   - Core cooldown (20 ticks → `REJECT 15`), `core::roll`, `use_total += reward`, `cents += reward`, emit `S_RESULT(seq, outcome, use_total)`.
   - **No `S_WALLET` emitted on `on_use`** (client adds `G_CORE.use.outcomes[outcome].reward` to displayed `wallet.cents` on `S_RESULT`; `wallet.cents` resyncs authoritatively on any shop/sell `S_WALLET`).
   - Also check `on_use` does NOT toggle `FL_CHANGED` on bots if we don't want extra far-ring state sends! **Important detail:** Keep `states[slot]` unchanged on `on_use` (or only reflect activity in `states[slot]` for `CAST`/`BITE`/`FIGHT`) so bot `USE` actions never trigger extra far-ring `STATE` broadcasts!

### Note on Repo Isolation
Remember `.github/workflows/ci.yml` runs `core-and-reference` (`cargo test --release` + stock Tidepool conformance against `data/tidepool_terrain.txt`).
- Do **NOT** break stock Tidepool's `crates/common/src/terrain.rs` tests in the root repo!
- Put Archipelago geometry either in a new module `crates/common/src/archipelago.rs` (selected via `--game archipelago` or auto-detected from terrain map) OR apply the Archipelago game-layer changes directly inside `submissions/openwater-zeusse-neumbi/` after Step 02's engine is proven!
- **Recommended:** Keep Step 02's engine changes clean and terrain-agnostic in `crates/server`, put `archipelago.rs` alongside `terrain.rs`, and keep `data/tidepool_terrain.txt` untouched so root `cargo test --release` stays 100% green at all times!

---

## Phase 3.3 — Browser Client (`web/`) Adaptation

Target files: `submissions/openwater-zeusse-neumbi/web/{index.html,style.css,terrain.js,app.js}` (keeping `sim.js` and `fish.js` intact — 100% fight-sim parity!).

### Concrete UI & Rendering Changes
1. **`web/terrain.js`:**
   - Replace `coastX`, `pierRect`, `dockRect`, `townY` with the exact JS mirror of the 9 Reef Atolls (`ATOLLS`, `nearestAtoll(x, y)`, `zoneAt(x, y)`, `nearBuilding(x, y, r)`, `isOpenWater(x, y)`).
   - Keep `loadMap(text)`, `cellOf(x, y)`, `allowedAt(x, y, layer)`, `stepTerrain(x, y, dx, dy, layer)` exact in `Math.fround` (`f32`) matching `core::step_terrain`.
   - Load `/terrain.txt` (or `/data/terrain.txt` — **verify `crates/bridge` serves `/data/`! Copy `terrain.txt` to `data/terrain.txt` too** so `fetch('/data/terrain.txt')` works out of the box with `crates/bridge --web web --data data`!).
2. **`web/app.js` Canvas Renderer:**
   - **Ocean background:** rich layered ocean depth shading by distance from nearest atoll — vibrant turquoise reef shallows (`<= 450u`) with subtle animated wave shimmer, deep teal mid-sea channels (`450..1150u`), and abyssal indigo trenches (`> 1150u`) with subtle zone-ring buoys so players immediately see where Bay/Offshore fish live.
   - **9 Reef Atolls:** draw each `S×S`-cell reef square as an organic coral-sand atoll / wooden floating fish market platform with lanterns, market roof, mooring buoys, and its painted name (`Coral Keys`, etc.). Highlight the active **Big Frenzy** atoll with pulsing golden rings, jumping fish splashes, and an **on-screen directional compass arrow** pointing to the current hotspot when off-screen!
   - **Players:** draw everyone in their actual boat hull (Skiff / Bay Cruiser / Offshore Contender from existing `BOAT_ART` SVG/canvas sprites), with an anchor badge when on `layer 1`, wake trails when moving, bobber lines when casting, and speech bubbles when chatting.
   - **Minimap:** draw the 9 atoll markers, the pulsing gold Big Frenzy ring, your boat dot, and nearby visible players directly from core `S_HOTSPOT` + `S_STATE` (no `S_WORLD` density broadcast needed!).
   - **Economy sync:** on `S_RESULT(seq, outcome, balance)`, add `CORE_REWARDS[outcome]` to `wallet.cents` and toast `"Crab trap: caught <item> (+$X.XX)"`; on `S_WALLET`, overwrite `wallet.cents` with authoritative server balance.
   - **HUD & Onboarding:** update title screen and controls hint to **"Openwater — Archipelago Reef Fishing MMO"**:
     - `WASD` to sail · `Click / Space` to cast into any water · `Space` to hook & hold to reel · `T` to haul crab trap (`USE`) · `E` inside any Reef Atoll to anchor & auto-sell (`LAYER 1/0`) · shop button near any Reef Market · `Enter` to chat.
3. **`web/index.html` & `web/style.css`:**
   - Update `<title>` and branding from Tidepool → **Openwater**, refresh color accents (deep sea teal + coral + reef gold), ensure zero external CDN requests (100% self-contained offline assets).
   - Ensure `node --check web/app.js && node --check web/terrain.js && node --check web/sim.js && node --check web/fish.js` passes with zero warnings/errors.

---

## Exit Gates for Step 03

- [ ] `terrain.txt` passes `TerrainMap::validate()` (0.00% blocked, connected, `free 3`, `hotspot 2`) and 1,000-seed `HotspotPath` check (mean jump ≈ 3,000u).
- [ ] `bench_fanout` (`N = 20,000`, Archipelago `terrain.txt`, `mixed`):
  - `avg_bytes_per_player_s` **≤ 48,000 B/p/s** and `peak_wire_gbps` **≤ 11.5 Gbps** (comfortably below `c6in.2xlarge`'s 12.5 Gbps sustained cap!).
  - `total_tick_ms` **p50 < 18 ms, p99 < 25 ms**.
- [ ] Zero continuous unsolicited extension traffic (`S_WORLD` = 0 B, `S_WALLET` on `on_use` = 0 B, `S_FEED` on hotspot jump = 0 B).
- [ ] `run.sh --preset chase-hold` (180 s, 3 jumps) passes with **≥ 65% chasers near** on every period (hard rule: ≥ 50%).
- [ ] `tide-bot --mode check --count 200 --secs 120 --terrain <archipelago terrain.txt>` passes **25/25 `CONFORMANT`**.
- [ ] `tools/sim_parity.mjs` / `cargo test --release` passes 100%.
- [ ] Browser client loads via `tide-bridge` with **0 console errors**, draws the 9 reefs + hotspot compass, and lets a human sail, cast, hook, fight, catch, anchor/sell, buy boats, open boxes, and chat.
