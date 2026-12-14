# 0022 — Step 03A: Archipelago map + fair-play server rules (Issue #5, PR 1/2)

Branch `feat/step-03a-archipelago-map-server` (Refs #5). Plan:
`research/plans/03-archipelago-map-and-game.md` §3.1/§3.2 + Exit Gates.
Phase 3.3 (browser client) is PR 2.

## Verdict: KEPT — S=7 shipped in `data/archipelago_terrain.txt`

Local host is powersave/noisy; all numbers are same-session A/B only.

## Phase 3.1 — Map sweep S ∈ {5, 7}

Generator `crates/common/examples/gen_archipelago.rs` (audit → stderr,
map → stdout/`--out`); shared geometry in `crates/common/src/archipelago.rs`
(`terrain.rs` untouched). Both configs: 400×400, `free 3`, `hotspot 2`,
`'1'` everywhere else, 9 `'3'` squares at origins `[68, 188, 308]`.

| Config | Square | Centres (per axis) | 1k-seed jump mean (min..max) | snap fallback p0 | fallback p1..14 |
|---|---|---|---|---|---|
| A: S=7 | 175×175u, 441 cells | {1787.5, 4787.5, 7787.5} | 3000.0u (3000.0..3000.0) | **28/1000 (2.80%)** | 0/14000 (0.000%) |
| B: S=5 | 125×125u, 225 cells | {1762.5, 4762.5, 7762.5} | 3000.0u (3000.0..3000.0) | 166/1000 (16.60%) | 0/14000 (0.000%) |

(Jumps are exactly 3000u: accepted draws land on the un-folded 3000u
circle in a neighbouring atoll; fallback centres are exact cell centres.)

`TerrainMap::validate()`: 2 layers, 0 blocked (0.00%), connected, free 3 / hot 2.
S=5 fails the <5% period-0 fallback target 3× over → **S=7 chosen**.
`bench_fanout` cannot separate them (synthetic crowd packs inside the
200u hotspot radius either way, see below), so the 1k-seed stats decide.

## bench_fanout @20k (4 workers, serialized, cpu_bench exp 0022)

| Run | total p50 (CV 0.62%) | p99 | avg B/p/s | peak wire Gbps | allocs/tick |
|---|---|---|---|---|---|
| arch7 mixed ×3 | 31.45 / 31.40 / 31.09 ms | 49.4 / 44.0 / 43.9 ms | 78,700 | 12.93 | — |
| arch7 transit ×1 | 30.09 ms | 41.82 ms | 77,864 | 12.84 | — |
| arch5 mixed ×1 | 31.28 ms | 50.35 ms | 78,702 | 12.93 | — |
| arch7 mixed `--count-allocs` | 32.13 ms | 55.00 ms | 78,700 | 12.93 | **7** (63,076 B) |

~280 avg neighbours/player in the synthetic pack. The ≤48k B/p/s /
≤11.5 Gbps / p50<18ms synthetic exit gates are NOT met on this
powersave host (consistent with 0020/0021 local numbers); the
authoritative wire proof is real-bot loopback below.

## Phase 3.2 — Auto-detected fair-play rules (all gated on `world.archipelago`)

`is_archipelago_map`: blocked==0, layers==2, free==3, hot==2.
Tidepool map → false (4 layers) → stock behaviour, upstream CI green.
The exp-0007 Venue map shares this signature, so `TIDE_RULES=legacy`
(or `=archipelago`) overrides the auto-detected ruleset for operators
who need legacy comparability on an Archipelago-shaped map.

- `S_WORLD` (0xA5): never built/broadcast in Archipelago mode (density
  rebuild on jumps removed too; clients use core `S_HOTSPOT`).
- `S_WALLET` (0xA2): join + fishing/shop replies + layer-1 auto-sell
  only. Never on `on_use`; `on_use` also never touches `states[]`.
- `S_FEED` (0xA4): rare catches/boats/legendary boxes only; no
  `FEED_FRENZY` on hotspot jumps; zone-frenzy mini-spawns disabled.
- `active_casts: Vec<usize>` + `cast_idx` swap-remove (`game/casts.rs`):
  `simulate()` fishing timers iterate casters only (0 ops on bots).
  Lifecycle unit-tested (join/cast/cancel-hook/disconnect-reuse/swap).
- Spawns: uniform layer-0 + up to 16 redraws ≥500u from any atoll,
  `allowed_at` re-verified after f32 cast (unit-tested, 120 spawns).
- `on_cast`: radial zones (≤450 free / ≤1150 Bay / >1150 Offshore).
  `on_layer`: core order REJECT 16 then 17, layer-1 anchor auto-sells.
  Shop: `at_town` = within 140u of any atoll centre.
  `flags`: vessel 0 Skiff / 1 Bay / 2 Offshore / 3 Anchored-L1,
  activity bits 2–4 unchanged.

## Real-bot loopback (serialized; bot `bytes_per_player_s`)

| Run (preset) | Valid | B/p/s | tick p95/p99 | chasers-near |
|---|---|---|---|---|
| check archipelago 200×120s | CONFORMANT | — | 3/3 ms | see bot.log |
| check tidepool 200×120s | CONFORMANT | — | — | — |
| chase-hold archipelago 3000×180s | pass | 7,953 | 16/21 ms | **89.6% / 99.3% / 99.5%** (gate ≥65%) |
| ab-hold archipelago 6000×75s | pass | **10,117** | 25/32 ms | 92.1% |
| ab-hold openwest 6000×75s | pass | 18,402 | 32/41 ms | 96.2% |
| ab-hold tidepool 6000×75s | **VOID** (bot slow-loop 1.13%) | 27,670 | 32/53 ms | 99.8% |
| ab-hold tidepool 3000×75s | pass | 13,875 | 21/25 ms | 96.9% |
| ab-hold archipelago 3000×75s | pass | **5,259** | 16/20 ms | 91.7% |

Reductions: 6k arch vs openwest **−45.0%** valid; 3k arch vs tidepool
**−62.1%** valid (meets −55% target); 6k vs tidepool −63.4% but VOID —
cited only as indicative (harness rule: void runs never count as wins).
Projected 20k wire = B/p/s ×20000×8/1e9: arch@6k **1.62 Gbps** (vs
openwest 2.94, tidepool-void 4.43); arch@3k 0.84 vs tidepool 2.22.

Check rows: tidepool prints 25 PASS rows; archipelago prints 24
applicable rows (the locked-LAYER row is N/A: bots hold both free
layers 0/1 on a `free 3` map). Both verdicts CONFORMANT.

## Verification

- `bash scripts/check_file_limits.sh` → OK (only `web/app.js` allowlisted).
- `cargo test --release` → 34/34 pass, 0 warnings (20 common incl. 4 new
  archipelago tests + committed-map equality; 12 server incl. 3 new:
  active_casts lifecycle, auto-detect+spawn clearance, zero-unsolicited-ext).
- `data/tidepool_terrain.txt` untouched; stock Tidepool tests untouched.
