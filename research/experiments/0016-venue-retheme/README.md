# 0016 — venue retheme (submission v3 candidate)

**Status:** design only (no code changed). Dec 14, 2026; deadline Dec 26.
**Source:** Hell Casino #3 (22,000, venue squares); exp 0007 local venue map.
**Bottleneck:** B5 (fan-out density / bytes-per-player), B1 (peak-tick CPU).

## TL;DR

Fork the v2 stack into a minimal "casino venues" game: **core protocol only, no
extension streams at all**, on the exp-0007 venue map (`free 3 / hotspot 2`,
nine 7×7-cell squares). Boats/fishing/wallet/minimap/chat are deleted; USE
becomes "play a table" (same core roll), the STATE flags byte carries
layer+activity. Effort ≈ **14–20 h focused (~2–3 days)**. Go/no-go in §5:
GO if v2 official ≥15k, conditional 13–14.5k, no-go ≤12.5k.

---

## 1. Minimal venue game design

### 1.1 Map: reuse `gen_venue.py` as-is first

`research/experiments/0007-venue-terrain/gen_venue.py` emits exactly the map to
start from (already at `venue_terrain.txt`): every cell `1` (layer 0), plus
nine 7×7-cell squares of `3` (layers 0+1) with origins at 1700/4700/7700 on
both axes → centres ≈1787/4787/7787, i.e. **grid spacing = 3000 = the hotspot
jump length**. Headers: `free 3`, `hotspot 2`. Measured properties (verified
on the file): 441 `3` cells, **0 blocked**.

Map validity (rules in `docs/CORE.md` → Terrain, enforced by
`TerrainMap::validate`, `crates/common/src/map.rs:292`):

1. Blocked share 0% ≤ 20% ✓. 2. Connected: all (cell,0) plus (square,1)
   reachable via layer switch inside any `3` cell ✓. 3. No dead 10×10
   windows ✓ (no `0`s). 4. Spawns: uniform over layer-0 cells = anywhere ✓.
5. Free layers 0+1 connected on free layers alone ✓; layer 0 free ✓;
   hotspot layer 1 is free ✓ and exists ✓. 6. Chase rule: no blocked cells,
   layer 0 standable everywhere → bot flow fields are straight lines
   (`crates/bot/src/nav.rs` `plan()`), the easiest possible navigation;
   exp 0007 already passed holds with ramp warmup (§4).

Hotspot confinement is free — no new code. `HotspotPath` (`core.rs:170-210`)
redraws up to 1000× per period until the point's cell allows a hotspot layer
(bit 1), then `snap_hotspot` fallback. Server (`game.rs:1194`, `World::new`
with the loaded map) and bots compute the identical path from the same seed +
map; the "hotspot position" checker row compares against exactly this.
Arithmetic: period 0 hits a square with p≈0.34%/draw (275,625 u² of the
9000² box) → ~294 expected draws, ~3% chance of the 1000-miss snap fallback,
which still lands on a square centre, deterministically, on both sides.
Later periods: from a venue, a 3000u jump lands in a neighbouring venue only
for near-axis angles, so accepted jumps concentrate axis-to-axis between
venues (expected ~27 draws — far from the cap). Optional later sweep:
`gen_venue.py <size>` 5/7/11 — start at the measured 7×7.

### 1.2 Layers: `free 3 / hotspot 2` — and why not layer-0-only

The task brief mentions "LAYER rejects 16/17 correct on a layer-0-only map".
Checked against the validator and the probe code, a locked-layer design
**cannot** confine the hotspot, so the exp-0007 free-3 design is the right
one; here is the evidence and the resulting LAYER behaviour:

| Design | Hotspot confined? | Checker consequence |
|---|---|---|
| **`free 3`, `hotspot 2`, squares=`3`** (chosen) | Yes | No cell allows a locked layer → `Nav.lock = None` (`nav.rs:60-64`); no 17-probes ever generated; only 16-probes |
| `free 1`, all `1` (layer-0-only) | No — `hotspot 1` lands anywhere | Density lever gone; equivalent to open map |
| `free 1`, `hotspot 2` | — | **Invalid map**: `hot & !free` rejected (`map.rs:345`) |
| `free 1`, `hotspot 1`, squares=`3` | No | Layer 1 locked → lock-tester bots walk to squares and demand REJECT 17; bunching at squares, no density gain |

On the chosen map the server keeps the generic two-check order from
`on_layer` (`game.rs:664-669`), minus boat unlocks:

1. `!map.allowed_at(pos, layer)` → `REJECT(0x04, 16)` — map checked **first**
   (CORE.md: "when both are true … the reason is 16"), also covers layer ≥ 4.
2. `!map.is_free(layer)` → `REJECT(0x04, 17)` — **unreachable on this map**
   (layers 2/3 are allowed nowhere, so they fail check 1; layers 0/1 are
   free) but kept verbatim so the code is correct for any map and audits clean.

Probe expectations (`shard.rs:1124-1140`): probes pick a layer the current
cell disallows (or ≥4) and want 16 — outside squares that's {1,2,3,≥4},
inside squares {2,3,≥4}; both get 16 from check 1 ✓. `lock_tester` wanderers
only activate when `nav.lock.is_some()` (`shard.rs:519,1150`) — never here,
so the checklist's "locked LAYER rejected (17)" row is simply absent, as on
openwest. Legal switches: layer 1 inside a square (free, allowed) accepted
silently, same-layer a no-op — current code already does exactly this minus
the boat/wallet side-effects (§2). Bots will rarely switch: on the restricted
map layer-1 distance is never strictly better than layer 0 (switching costs
a BFS step, movement is identical), and `better_layer` requires strictly
closer (`nav.rs:204`). If a bot does switch, switching back inside the square
is likewise always legal, and `step_terrain` on layer 1 is the same core rule
the bots predict with — "layer switches exact" / "movement exact" /
"terrain respected" rows stay exact.

### 1.3 Spawns, movement, visibility — unchanged core paths

- **Spawns:** keep exp-0006 uniform-over-layer-0-cells (`spawn_cells`,
  `game.rs:330,378`) → uniform over the whole world here. Delete the beach
  fallback branch (coast geometry no longer exists in-game).
- **Movement:** `simulate()` movement loop + `step_terrain(&map, …, layer)`
  untouched. Layer 0 = open-map movement; layer 1 = confined to squares.
- **Visibility:** the grid fan-out is layer-blind today (foot sees boat) and
  CORE.md forbids splitting ("two players next to each other must always see
  each other") — keep. Survey/keep-r/zero-set logic untouched.

### 1.4 What replaces boats/fishing: USE-as-play, flags-byte state

Humans get one legible loop: *run to the current venue (hotspot), stand in a
square, play tables (USE).* Server-side:

- `on_use` (`game.rs:638`) keeps everything core: 20-tick cooldown →
  `REJECT(0x03, 15)`; roll from `data/core.json` table via `core::roll`;
  `use_total += reward` (the RESULT balance — never spent, CORE.md §USE);
  RESULT queued same tick. Dropped: the twin credit to spendable `cents`
  and the follow-up `send_wallet`.
- **Flags byte** (STATE record + TICK_END, already 1 byte each, opaque to
  bots — `shard.rs` never reads it): bits 0–1 = terrain layer (0 concourse,
  1 venue floor), bits 2–4 = activity (0 idle, 1 "at table" for the 20 ticks
  after an accepted USE), bits 5–7 = 0. Transitions ride the existing
  `changed`/`FL_CHANGED` mechanism (immediate send to viewers that tick,
  `encode_and_grid`); idle play sends nothing extra. Implement as
  `pack_state(layer, activity)` at the two existing `states[]` write sites
  (join, layer switch) plus a USE-time set/clear — replacing
  `update_vessel`/`set_activity` semantics, same byte plumbing.
- **Extensions: none server-initiated.** No S_FISH/S_WALLET/S_WORLD/S_FEED/
  S_BOBBERS/S_CHAT ever emitted. The web client derives venue squares from
  the shipped `terrain.txt` (submission `data/` is served at `/data/`), draws
  the hotspot disc from the core HOTSPOT frame, names from INFO, own balance
  from RESULT. Client→server ext opcodes parse as today and are ignored
  (existing `CMsg::Ext => {}` pattern) — bots never send them; old-client
  CAST etc. become silent no-ops. This is the audit-safest posture possible:
  identical code path for bots and humans, zero ext bytes to defend
  (cf. SESSION hard rule: no bot-gated ext streams). CORE.md explicitly
  blesses minimal-ext games ("A server that sends minimal data outside the
  core can score higher", Design notes).
- Chat is cut with everything else (bots never chat → zero bench cost today;
  re-adding is ~15 lines if the fun round ever matters more than the score).

Trade-off to state plainly: this client is thin for the "Best MMO" fun vote.
The bet of v3 is Most Players; a core-only venue game is still a real,
playable lobby/race game, not a stub.

---

## 2. Strip vs keep in `game.rs`, mapped to checker items

Checker item names are the conformance-checklist rows (`crates/bot/src/main.rs:664-693`)
plus hold-only rows. "—" = no checker item can observe the feature (bots
ignore 0xA0+ ext, `shard.rs:926`), verified by reading the probe code.

### Strip

| Feature (site) | Cost today | Checker items affected |
|---|---|---|
| Fishing lifecycle: `Cast`, `on_cast/on_hook/on_fight_end`, `escape/clear_cast/record_catch`, `in_frenzy`, `fishing_level`, stock grid + regrowth, per-tick fishing-timer loop in `simulate` (`game.rs:718-1017,1153-1190,1222-1229`) | O(N) loop every tick; all state dead for bots (never cast) | — (ext only) |
| Boats/economy: `boat_lv`, `cents`, `on_buy_boat/on_sell/sell_all/at_town`, boxes `on_open_box/on_pick`, cooler/dex/best/stats/eff fields | Wallet frame ≈81 B per USE (~12 B/p/s avg) + reliable-lane resend CPU | — ; `on_layer` side-effects removed, core checks (§1.2) preserved |
| `S_WALLET` (`send_wallet` calls: join `447`, USE `654`, layer `687`, catches…) | ~81 B × every USE/layer-switch/join | — |
| `S_WORLD` minimap + `S_FEED` (`simulate:1233-1264`, `feed:531`) | ~1080 B to **every** player every 5 s ≈216 B/p/s, **plus an O(N) density rebuild triggered by `world_dirty` exactly on hotspot-jump ticks** — the known peak minute | — (ext). Removing also retires `shed_now` minimap-skip (exp 0010 rebase in the tick loop stays) |
| `S_BOBBERS` emit + `bob[]` + bobber pushes in scan paths (`1765-1773`, `scan_candidate:1575`) | ~0 B for bots (bob always (0,0)) but a branch+push in the fan-out hot loop | Visibility/positions unchanged (STATE identical) |
| Zone frenzies ×2 (`zone_frenzy`, `simulate:1204-1220`) | FEED broadcasts + minimap dirty triggers | — ; core hotspot announce path (below) untouched |
| Chat (`on_chat`, `chats/chat_idx`, `FL_CHAT` in scan+emit, `end_tick` clear) | 0 B for bots; small per-tick flag compute | — |
| `S_FISH` (`fish_event`) | 0 B for bots | — |

### Keep (core-critical, do not touch semantics)

| Feature | Checker items it serves |
|---|---|
| `on_use` core (cooldown→REJECT 15, roll, ledger, same-tick RESULT) minus wallet/cents | USE balances exact · USE odds 5σ · too-early USE rejected · USE answered ≤2 ticks/2 s · legal actions accepted |
| `on_layer` generic checks in order (map→16, free→17), same-layer no-op, applied in drain before movement | illegal LAYER rejected · LAYER reject reasons · layer switches exact · movement exact |
| `on_move` (`unit_dir` normalisation identical to bots), `step_terrain` in `simulate` | movement exact · move acks · input latency |
| Join: WELCOME (legal layer-0 spawn, tick = shared counter) + HOTSPOT, INFO-before-first-STATE on enters | players connected · terrain respected (spawn) · hotspot announced |
| Hotspot jump announce via `bcast` (`simulate:1198-1201`) — keep bcast, delete only `feed()` calls into it | hotspot position · hotspot announced |
| Grid fan-out: counting-sort grid, temporal survey (exp 0002), keep-r 150 (0003), zero-set (0015), NEAR-every-tick/FAR-every-4th, LEAVE on full surveys, TICK_END for all every tick | visibility · nobody beyond 155 · positions exact · 20 ticks/s · tick timing |
| `udp.rs` whole (senders, recvmmsg, reliable/unreliable split) | tick timing · missed ticks+drops · input latency |

Net ext-strip byte saving is honest-small (~230 B/p/s ≈ 2% at venue density);
the real wins are the terrain (§4) and removing the jump-minute O(N) minimap
rebuild + hot-loop branches from the one path that spikes.

---

## 3. Implementation plan (ordered, effort, gates)

Base: fork the submission folder (`submissions/openwater-zeusse-neumbi/`) to a
**new** folder (e.g. `submissions/venue-<user>/`) from whichever tree then
carries the best official stack — note local `crates/` currently also has
exp 0017 (cell classification, default-off) not in the submission. Keep
openwater/pr-13 untouched as fallback (§5). Edit only the fork's
`crates/server/src/game.rs` + `terrain.txt` + `web/`; `udp.rs`, `common/`,
scripts carry over (run.sh already passes `--terrain $PWD/terrain.txt`).

| # | Step | Effort | Gate |
|---|---|---|---|
| 1 | Copy venue `terrain.txt` in; smoke: server loads map, bot validates it (bot refuses invalid maps at startup, `main.rs:338`) | 0.5 h | both print "valid" |
| 2a | Behaviour-off commit: ext emits removed (wallet/fish/feed/world/bobbers/chat sends), ext handlers no-op, `on_use`/`on_layer` decoupled from wallet/boats, flags byte = layer+activity. Data structures left in place (compiles fast) | 3–4 h | conformance PASS (§3.1) |
| 2b | Surgical removal: `Cast`/fishing loops, economy fields, `bob`/`chat_idx`/`FanCtx` fields, scan-path bob/chat branches, minimap+zone-frenzy code, beach-spawn branch. Fix `scan_candidate*`/`build_view` signatures | 3–5 h | conformance PASS again + visibility row clean |
| 3 | Minimal web client: canvas renderer over core frames, squares from `terrain.txt`, venue/hotspot/balance UI. (~300 lines new vs adapting the 1900-line Tidepool `app.js` — new is cheaper) | 4–6 h | manual play via bridge/`cargo run` equivalent; not bench-gated |
| 4 | Local A/B: same stack+seeds, openwest vs venue holds + ramp; chase-rule sample over ≥2 jumps | 1–2 h | §5 hard gates |
| 5 | Clean-folder build test (fresh checkout sim: `install.sh/build.sh/run.sh` from the new folder only), push branch, request label | 1 h | CI green |

**Total ≈ 14–20 h** (2a+2b can merge if careful, but two conformance-gated
commits de-risk the hot-path surgery in 2b).

### 3.1 Conformance risks → local test for each

Server always with `--terrain <venue file>` **and** bot with the same file —
a mismatch fails "hotspot position" by construction, which is itself the test
that both sides loaded the same map:

```bash
cargo build --release -q -p tide-server -p tide-bot   # in the fork
HOTSPOT_SEED=42 ./target/release/tide-server --port 7000 --transport udp --senders 2 --terrain venue_terrain.txt &
./target/release/tide-bot --port 7000 --seed 42 --terrain venue_terrain.txt --mode check --count 200 --secs 70
```

| Risk | Checklist row(s) that catch it | Notes |
|---|---|---|
| LAYER reason order flipped during simplification | "LAYER reject reasons" (failures >0.2% & >1 fail the row) | Probes fire 10–60 s in per bot (`shard.rs:522`) — 200 bots/70 s gives ample samples; expect all-16, row PASS |
| Layer-1 switch accepted but movement wrong at square edge | "movement exact", "terrain respected", "layer switches exact" | Same `step_terrain` both sides; watch in check output |
| Bot stuck on layer 1 outside square (flow-field escape) | tick stalls → "missed ticks + drops"; `stuck()` replans | `better_layer` always offers switch-back inside squares; nav test `walk()` pattern exists (`nav.rs:224`) |
| Hotspot redraw divergence (different map/seed server vs bot) | "hotspot position", "hotspot announced" | Deterministic given same seed+map; period-0 snap fallback identical both sides |
| Scan-signature surgery breaks far-ring cadence | "visibility" (near ≤49u every tick; far ≤148u within 4 ticks) | The definitive regression test for step 2b |
| Flags churn spamming STATE (activity toggles) | "nobody beyond 155" unaffected; watch bytes/p/s in bench, not check | Activity changes only on USE accept/expire — by construction ≤1 per cooldown |
| USE odds drift if roll site touched | "USE odds within 5σ" (needs ≥1000 samples; 200 bots×70 s produces them) | Keep `c.roll(self.rng.f64())` line verbatim |
| Chase rule (official hold only, **not** in check, `main.rs:527`) | hold verdict "only X% of chasers reached…" | Local: `bash research/bench/run.sh --exp 0016 --label venue --count 5500 --secs 150 --mode hold --terrain venue_terrain.txt` (ramp warmup default); read per-period "chasers inside/near" lines, need ≥50% near. Exp 0007 precedent: PASS with ramp warmup; instant-warmup FAIL is a known artifact, don't chase it |

Bench A/B for the money gate (same count/seeds, terrain is the only variable):
`run.sh --count 5500 --secs 45 --mode hold` venue vs openwest, compare
B/p/s + fanout from the run report (absolute local counts are bot-bound per
SESSION, deltas are the signal).

---

## 4. Expected gains

Local evidence (exp 0007, hold 5,500, same stack, `research/experiments/0007-venue-terrain/README.md`):

| Terrain | B/p/s | fanout ms |
|---|---:|---:|
| tidepool (stock) | 24,215 | 31.6 |
| openwest (v1/v2 ship) | 15,046 | 27.9 |
| open (no map) | 13,223 | 24.1 |
| **venue** | **10,056 (−33% vs openwest, −58% vs tidepool)** | **23.5 (−16%)** |

Exp 0008 ramp: venue 6,250 vs openwest 6,000 — only +4% because local ramp is
bot/kernel-bound (SESSION: 7,000 local ramp is generator-bound); the fixed-count
B/p/s + fanout deltas above are the transferable signal. Add ext-strip ~−2%
bytes and removal of the jump-tick O(N) minimap rebuild (§2).

Ceiling reasoning vs Hell Casino (22,000 @ 62.8k B/p/s, NIC-bound; fit
B(N)=14,322+2.20N, payload cap ≈1.50 GB/s → ≈23k at Hell's density):
v1's official failure was **not** NIC — ENA `allowance_exceeded`=0, mean fanout
~30 ms but 51–57 ms spikes in hotspot-jump minutes with ~90 late ticks/5 s
(CPU peak cliff), at 109–119k B/p/s server-measured in those minutes.
Venue attacks both walls: −33% bytes lowers the NIC wall (score ∝ 1/(B/p/s)
once density bytes dominate → up to ×1.5), and the fanout peak falls with
visible-neighbour density/transit share (local −16% mean fanout; peak gain
is the open question v2's official signature will inform, §5). Scenarios if
the byte scaling transfers at even 2/3 strength (×1.33): v2 13k→~17k,
15k→~20k, 17k→~22–23k (then NIC-capped near Hell's wall). If CPU-peak still
binds first, expect the low end of each range — still a multiple of the
remaining alternatives on Dec 14.

---

## 5. Go / no-go (tied to v2 official score)

This refines SESSION.md's earlier "venue only if v2 ≥17k" gate using the
mid-teens framing; thresholds below assume the venue build starts from the
v2 stack (gains multiply, §4).

| v2 official | Decision | Rationale |
|---|---|---|
| **≥15,000** | **GO immediately** | ×1.33–1.5 transfer ⇒ ~20–23k, Hell territory. Start the day the score posts |
| **13,000–14,500** | **CONDITIONAL GO** | ⇒ ~17–20k expected, clears the 14k cluster. Conditions: (a) v2 failure signature is byte/fanout-shaped (venue-leverable), not e.g. login drops; (b) start **NLT Dec 19** (below); (c) local gates all pass |
| **≤12,500** | **NO-GO** | v2 stack failed to transfer (≤+1k over v1's 11,500); venue's local fanout gain is only −16%, so ⇒ ≤15k at best. Remaining days better spent on CPU-peak work (exp 0017 classification is already in the local tree) |

Hard gates regardless of v2 (all local, before any push):
1. Conformance PASS incl. "LAYER reject reasons" with probe samples > 0.
2. Hold @5,500 (or the highest locally-passing count) with B/p/s ≤ 0.75×
   same-stack openwest; chase ≥50% near over ≥2 jumps in a 150 s ramp hold.
3. Clean-folder build + scripts run standalone; maintainer-label turnaround
   (30–120 min once labeled, plus queue) still fits before Dec 26.

**Schedule guardrail:** today is Dec 14. 14–20 h of build + local bench +
CI + official turnaround needs a **Dec 19 start-latest** to keep a
revert-to-v2 fallback viable. If v2's score hasn't posted by Dec 19, decide
on the conditional branch (13k assumed) rather than drifting — an unbuilt
venue scores zero either way. Fallback preservation: new submission folder /
branch, openwater PR #13 commit (`d01b7f5`) untouched until venue is
locally proven better; revert is a branch reset, not a rewrite.
