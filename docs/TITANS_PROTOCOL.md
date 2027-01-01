# Tides of Titans protocol (`C_TITANS = 0xB0`, `S_TITANS = 0xB1`)

**Status:** frozen v1 (Epic G2, M0). Implemented by
[`crates/common/src/titans/proto.rs`](../crates/common/src/titans/proto.rs) and
exercised by [`crates/common/src/titans/proto_tests.rs`](../crates/common/src/titans/proto_tests.rs).
This document and that codec are the wire contract for M2 (server module) and
M3 (`WsAdapter`).

## 1. Scope and compatibility

- `C_TITANS = 0xB0` (client → server, reliable) and `S_TITANS = 0xB1` (server → client,
  reliable) live inside the permitted extension range `0xA0..=0xFF`.
- Core opcodes `< 0xA0` ([`docs/CORE.md`](CORE.md), [`docs/PROTOCOL.md`](PROTOCOL.md)) are
  untouched. In particular, a malformed frame on a core opcode still returns
  `None` from `proto::parse_client` and disconnects the client.
- Legacy Tidepool extension opcodes `0xA1–0xA8` are untouched and remain reserved
  for `web/` and rollback. Tides of Titans never repurposes them.
- `C_TITANS` and `S_TITANS` use the existing reliable lane. Every encoded
  `S_TITANS` frame must fit inside one reliable message: outer frame bytes
  (`u16 len + u8 opcode + payload`) ≤ `REL_MAX = 1300` bytes.
- All multi-byte integers and IEEE-754 floats are **little-endian**.
- `str` is the core wire string: `u8 len` (byte count) followed by `len` bytes of
  UTF-8 (`tide::proto::Put`/`Rd`).

### 1.1 Envelope

Inside the outer frame `u16 len, u8 opcode`, the payload is:

```
u8 version     // TITANS_PROTO_VERSION = 1
u8 kind        // command (C_TITANS) or event (S_TITANS) id
...payload     // kind-specific fields, in the order listed below
```

`encode_client(cmd)` / `encode_server(evt)` return this `version + kind + payload`
body (everything after the outer `opcode` byte). `put_client` wraps it as
`u16 len, u8 C_TITANS, body`.

Decoding is **fail-closed** and rejects the whole message with
`TitansDecodeErr::Malformed` on:

- non-finite `f64` values (`NaN`, `+inf`, `-inf`);
- truncated payloads, unknown string lengths, invalid UTF-8, or trailing bytes;
- out-of-bound counts/vectors, oversized chat/reject text, or control chars in
  text fields (`Unicode` general category `Cc`);
- invalid chunk fields for `SYNC_CHUNK`.

`TitansDecodeErr` has three variants:

| Variant | Meaning |
|---|---|
| `UnknownVersion` | first byte is not `TITANS_PROTO_VERSION` (1) |
| `UnknownKind` | known version, but `kind` is not defined for that direction |
| `Malformed` | everything else (short/trailing payload, bad floats/text, bad bounds) |

### 1.2 Sentinels, booleans, and bounds

- `u8` boolean fields encode `0` = false, non-zero = true; producers write `0`/`1`.
- Optional ids/indices use `u8 0xFF` = none: `titan_id`, `species_id`, `atoll`,
  `pick_atoll`, `stamp_tier_index`.
- Optional text fields use the empty string `""` = none (`wake_badge`, reject `message`).
- `TAG.period = 0xFFFFFFFF` (`u32::MAX`) means "period omitted".
- Fixed arrays are written inline in index order (e.g. `6 × f64 eff`).
- `TitansReject` codes are `TitansReject::code()` values `0..=16` (§5).
- Text fields carry `len ≤ 120` UTF-8 bytes and no control characters; `CHAT.text`
  requires `1..=120` bytes, reject `message` allows `0..=120` bytes.
- `call_sign` is `0..=16` UTF-8 bytes (empty allowed = leave default/current) and,
  when non-empty, consists only of ASCII `[A-Za-z0-9 _.-]`.

## 2. Client commands (`C_TITANS`, kind `0..=15`)

| kind | Command | Payload (exact order) | Units / bounds |
|---|---|---|---|
| 0 | `SYNC` | `str call_sign` | empty = keep/default; call-sign rules §1.2 |
| 1 | `CAST` | `f64 x, f64 y` | world units, finite |
| 2 | `REEL_IN` | *(empty)* | — |
| 3 | `HOOK` | *(empty)* | — |
| 4 | `FIGHT_END` | `u16 count, count × u16 toggle_tick` | `count ≤ 7200`; toggle = 0-based 60 Hz fight tick |
| 5 | `TAG` | `u32 period` | `period = 0xFFFFFFFF` = omitted/current; else tide period |
| 6 | `SELL` | *(empty)* | — |
| 7 | `BUY_LAUNCH` | `u8 level` | launch level `0..=2` |
| 8 | `OPEN_CRATE` | `u8 tier` | crate tier `0..=2` |
| 9 | `PICK_CRATE` | `u8 index` | card index `0..=2` |
| 10 | `CHAT` | `str text` | trimmed text `1..=120` UTF-8 bytes, no control chars |
| 11 | `TIDE_GLANCE` | *(empty)* | — |
| 12 | `TIDE_SIGN` | `u8 atoll, u16 stake` | atoll `0..=15`; whole chits `1..=25` |
| 13 | `TIDE_TEAR` | *(empty)* | — |
| 14 | `TIDE_SETTLE` | `u32 period` | tide period whose slip is settled |
| 15 | `STANDINGS` | *(empty)* | request top-5 Watch Standings (1 s rate limit) |

Notes:

- `C_MOVE` / `C_USE` stay core `0x02` / `0x03`; `C_USE` keeps its core `RESULT`
  (`0x85`) reply. `C_TITANS` commands replace only the Tidepool-specific client
  actions (`CAST`, `HOOK`, `FIGHT_END`, dock economy, chat, Tidebook).
- `CAST` coordinates use full `f64` precision (JS adapter numbers are IEEE-754
  doubles). Movement itself remains core `MOVE` with `f32` parity.
- `FIGHT_END` toggles are strictly ascending in the JS engine; the codec enforces
  only the `≤ 7200` bound and exact `u16` integer encoding. Range/monotonicity
  against `max_ticks` remains a server rule (`REJECT BAD_INPUT`).

## 3. Server replies (`S_TITANS`, kind `0..=25`)

All replies below **except kind `24` (`TITAN_TAGGED_PEER`)** are actor-only (sent
through `views[slot].events` → `RelArena`; never fan-out scanned). Kind `24`
fans out strictly to other alive human Titans views (all when `≤ 128` tracked
players, else within `2500 u`), never to bots and never to `w.bcast`. The frozen
schema contains **26 distinct `S_TITANS` kinds** `0..=25`, plus the **reassembled
`SYNC` snapshot document** carried inside `SYNC_CHUNK` bytes (§4) — the 27th
server→client structure counted by the Epic/Issue wording.

| kind | Reply | Payload (exact order) |
|---|---|---|
| 0 | `SYNC_CHUNK` | `u32 sync_id, u16 chunk_idx, u16 chunk_count, u16 data_len, [u8; data_len]` |
| 1 | `CAST_OK` | `u8 kind, f64 x, f64 y, u8 zone, u8 titan_id, u16 wake_crowd, str wake_badge, u32 bite_tick` |
| 2 | `REEL_IN` | `u8 reason, u8 titan_id` |
| 3 | `NIBBLE` | *(empty)* |
| 4 | `BITE` | `u32 window_ms, u32 deadline_tick, u8 is_titan, u8 titan_id` |
| 5 | `MISSED` | `u8 is_titan, u8 titan_id` |
| 6 | `SPOOKED` | `u8 is_titan, u8 reason, u8 titan_id, u32 lockout_until_tick` |
| 7 | `FIGHT_START` | `u32 seed, f64 h, f64 fill, f64 drain, f64 sc, f64 rs, u8 style, u16 max_ticks, u8 is_titan, u8 titan_id, u8 species_id, u8 phases_len, phases_len × (u8 style, f64 threshold), u8 pause_on_phase_change` |
| 8 | `TAG_READY` | `u8 titan_id, u32 period, u16 ticks, u8 phases_reached` |
| 9 | `CAUGHT` | `u8 species_id, u32 weight_hundredths, u8 band, u64 value_cents, u64 bounty_cents, u64 dex_reward_cents, u8 flags, u16 hold_count, u16 hold_cap, u64 cash_cents` |
| 10 | `ESCAPED` | `u8 kind, u8 reason, u8 titan_id, u32 period, u16 ticks` |
| 11 | `TAG_RESULT` | `u32 period, u8 titan_id, u8 band, u8 rolled_band, u8 promote_band, str wake_badge, u16 wake_crowd, f64 wake_bounty_mult, u64 base_bounty_cents, u64 bounty_cents, u8 stamp_tier_index, u64 stamp_bonus_cents, u32 landings, u32 personal_best_hundredths, u32 weight_hundredths, u8 new_stamp, u8 rank_index, u32 points, u8 full_almanac, u16 stamps_total, u16 stamps_max, u64 cash_cents` |
| 12 | `SELL` | `u16 count, u64 total_cents, u64 cash_cents` |
| 13 | `BOUGHT` | `u8 kind, u8 level, u64 price_cents, u64 cash_cents, u16 hold_cap, u8 launch_level` |
| 14 | `CRATE_REVEAL` | `u8 tier, u64 price_cents, u8 cards_len, cards_len × (u8 index, u8 stat, u8 rarity, f64 boost), u64 cash_cents` |
| 15 | `CRATE_KEPT` | `u8 tier, u8 index, u8 stat, u8 rarity, f64 boost, 6 × f64 eff, 6 × f64 stats` |
| 16 | `TIDE_GLANCE` | `u32 period, u16 total_slips, u8 split_len, split_len × (u8 atoll, u32 count, u8 percent), u32 as_of_tick` |
| 17 | `TIDE_SIGNED` | `u32 period, u8 atoll, u16 stake, u32 stake_tenths, u8 percent, u32 multiplier_cents, f64 multiplier, u32 returns_tenths, u64 balance_tenths` |
| 18 | `TIDE_TORN` | `u32 period, u32 refund_tenths, u64 balance_tenths` |
| 19 | `TIDE_LOCKED` | `u32 period, u8 had_slip, u8 atoll, u16 stake` |
| 20 | `TIDE_RESULT` | `u32 period, u8 had_slip, u8 outcome, u8 pick_atoll, u8 new_atoll, u16 stake, u32 stake_tenths, u32 return_tenths, u64 balance_tenths, u8 courtesy, u32 courtesy_tenths, u32 credit_tenths` |
| 21 | `CHAT` | `u32 from_id, str voice, str text, u32 tick` |
| 22 | `REJECT` | `u8 cmd_kind, u8 reason, str message` |
| 23 | `STATION_DISCOVERED` | `u8 atoll, u32 period, u64 bonus_cents, u64 cash_cents` |
| 24 | `TITAN_TAGGED_PEER` | `u32 from_id, str call_sign, u8 titan_id, u8 band, u32 weight_hundredths, u8 atoll, u32 period` |
| 25 | `STANDINGS` | `u8 count (≤ 5), count × (str call_sign, u8 rank_index, u16 stamps, u32 points, u32 best_titan_wh), u16 your_rank, u16 total_wardens` |

Field semantics and bounds:

- **Full-precision fields:** fight parameters `h, fill, drain, sc, rs`, phase
  `threshold`, wake `wake_bounty_mult`, crate `boost`, six `eff`/`stats`
  multipliers, player/world/hotspot coordinates, and Tidebook `multiplier` are
  `f64` IEEE-754 values. No rounding to `f32` on the wire.
- **Exact integer fields:** fight `seed` (`u32`), world/period ticks and
  deadlines (`u32`), fight-sim `ticks`/`max_ticks`/`toggle_tick` (`u16`), money in
  cents (`u64`), weights in hundredths of a pound (`u32`), `stake_tenths` /
  `returns_tenths` / `balance_tenths` / `courtesy_tenths` / `credit_tenths`
  (tenths of a chit), `multiplier_cents` (hundredths), `stake` (whole chits),
  crowd counts (`u16`), Tidebook counts/percent (`u16`/`u8`), and `style`
  (`u8`, index into `styles`).
- `CAST_OK`: `kind` `0` = fish, `1` = titan; `titan_id = 0xFF` for fish;
  `wake_crowd`/`wake_badge` are `0`/empty for fish. `zone` is `0..=2`.
- `REEL_IN.reason`: `0` = normal, `1` = hush. `titan_id = 0xFF` when not a titan.
- `BITE.window_ms` = hook window in milliseconds; `deadline_tick` = world tick when
  the window expires; `is_titan` `0`/`1`.
- `SPOOKED.reason`: `0` = early, `1` = titan_missed, `2` = hush;
  `lockout_until_tick = 0` when no lockout applies.
- `FIGHT_START`: `phases_len ≤ 8`; each phase is `(style, threshold)` where
  threshold is a fraction `0..=1`. `is_titan` `0`/`1`; fish uses `species_id` and
  `titan_id = 0xFF`, titan uses `titan_id` and `species_id = 0xFF`.
  `pause_on_phase_change` is `0`/`1`.
- `CAUGHT.flags` bits: `1` first of species, `2` personal best, `4` release-only,
  `8` trophy band, `16` record band, `32` flagged inhuman input.
- `ESCAPED.kind`: `0` = fish, `1` = titan; `reason`: `0` = escaped.
  `titan_id = 0xFF` for fish.
- `TAG_RESULT`: `stamp_tier_index = 0xFF` when no stamp tier; `rank_index`,
  `points`, `stamps_total`, `stamps_max`, `new_stamp`/`full_almanac` boolean flags.
- `BOUGHT.kind`: `0` = launch. `hold_cap` is the new hold capacity; `launch_level`
  is the resulting owned level.
- `CRATE_REVEAL`: `cards_len` must be exactly `3`; each card has a distinct
  `stat` (`0..=5`), `rarity` (`0..=3`), `index` (`0..=2`), and full `f64` boost.
- `CRATE_KEPT`: `eff`/`stats` each have 6 entries in stat order
  `[reel, line, rod, market, luck, bite]`.
- `TIDE_GLANCE`: `split_len ≤ 16`; each split item is an aggregate count and
  integer percent (`0..=100`) for one atoll.
- `TIDE_SIGNED`: `percent` `0..=100`; `multiplier_cents` = integer hundredths;
  `multiplier` = matching `f64` (`multiplier_cents / 100`); `balance_tenths` is
  the player's Tidebook balance after escrow.
- `TIDE_LOCKED`: when `had_slip = 0`, `atoll = 0xFF` and `stake = 0`.
- `TIDE_RESULT.outcome`: `0` = none, `1` = win, `2` = lose, `3` = void;
  `pick_atoll = 0xFF` when there was no slip. `courtesy` is `0`/`1`.
- `CHAT.from_id`: `0` = own echo; otherwise the core player id of the speaker
  (core ids start at 1). `text` obeys the 1..=120 byte/no-control rule.
- `REJECT`: `cmd_kind` is the rejected `C_TITANS` kind `0..=15` (or `0xFF` for a
  non-`C_TITANS`/core action); `reason` is a `TitansReject` code; `message` is
  optional human text (0..=120 bytes, no control chars). Core actions keep the
  core `S_REJECT` (`0x88`) path.
- `STATION_DISCOVERED`: sent only to the discovering player when they first move
  within `dockRadius` of an unvisited atoll; `atoll < 16` (decode rejects
  `atoll >= 16`), `period` is the tide of first visit, `bonus_cents` is the
  discovery award, and `cash_cents` is the player's resulting cash.
- `TITAN_TAGGED_PEER`: sent only on a fresh peer Titan tag to other alive human
  players (never bots, never `w.bcast`). If the tagging view tracks `≤ 128`
  players it goes to all other alive humans; above `128` it goes only to alive
  humans within `2500.0` world units (inclusive, squared distance). `call_sign`
  follows §1.2; `titan_id < 6`, `band < 3`, `atoll < 16` or `atoll = 0xFF`
  (none); all invalid values fail closed in both decoders.
- `STANDINGS`: actor-only reply to `STANDINGS`, top-5 entries sorted by stamps
  desc, points desc, best Titan weight desc, call sign asc, then `slot asc` as
  the final deterministic tie-break. `count ≤ 5`; `call_sign` follows §1.2;
  `rank_index < 8`; `entries_len ≤ total_wardens`; `total_wardens == 0` requires
  `your_rank == 0`, otherwise `1 ≤ your_rank ≤ total_wardens` (all symmetric and
  fail-closed in both decoders). `your_rank` and `total_wardens` are the
  requester's 1-based rank and the alive human warden count. The server caches
  the standings snapshot per `TitansWorld` and invalidates it on player
  insert/rename/disconnect, first species sighting, and fresh Titan tag, so
  repeat requests are O(1) with zero N-scan, zero sort, and zero N-string clone
  on a cache hit.

## 4. Chunked `SYNC` framing and snapshot document

### 4.1 `SYNC_CHUNK` framing (kind 0)

```
u32 sync_id
u16 chunk_idx
u16 chunk_count
u16 data_len
[u8; data_len]
```

Constants (`crates/common/src/titans/proto.rs`):

| Constant | Value | Meaning |
|---|---|---|
| `TITANS_PROTO_VERSION` | `1` | envelope version |
| `SYNC_CHUNK_MAX_DATA` | `1200` | max bytes per chunk |
| `MAX_SYNC_CHUNKS` | `32` | max chunks per snapshot |
| `MAX_SYNC_BYTES` | `32768` | max reassembled snapshot bytes |
| `REL_MAX` | `1300` | max reliable frame size (outer `u16 len + u8 opcode + body`) |

Rules and bounds:

- `1 ≤ chunk_count ≤ 32`; `chunk_idx < chunk_count`; `data_len ≤ 1200`.
- `sync_id` is chosen by the server per snapshot request; chunks of one snapshot
  share `sync_id`, `chunk_count`, and are sent in index order.
- `split_sync_chunks(sync_id, payload)` rejects `payload.len() > 32768`, splits
  into `ceil(len / 1200)` chunks (an empty snapshot is one chunk with
  `data_len = 0`), and every encoded `S_TITANS` frame stays below `REL_MAX`:
  worst-case chunk frame = `3` (outer) + `2` (version+kind) + `4+2+2+2+1200` =
  `1215 ≤ 1300`.
- `SyncReassembler::push(sync_id, chunk_idx, chunk_count, data)` accepts chunks in
  any order. It returns `Ok(Some(snapshot))` when the last missing chunk arrives
  and resets for the next snapshot; it returns `Ok(None)` while incomplete. It
  fails closed with `Malformed` on: `chunk_count == 0` or `> 32`,
  `chunk_idx ≥ chunk_count`, `data.len() > 1200`, a different `sync_id` before
  completion, a changed `chunk_count`, a duplicate `chunk_idx`, or total bytes
  exceeding `32768`. Callers discard the reassembler on error.

### 4.2 Reassembled `SYNC` snapshot payload schema

The concatenation of a snapshot's `SYNC_CHUNK.data` bytes is a versioned
`TITANS_SNAPSHOT` document (not itself wrapped in an `S_TITANS` envelope). It
mirrors `design/playable/js/sim/view.js` and uses the same primitives, sentinels,
and finite-`f64` rules as §1. A client that sees an unknown `snapshot_version`
ignores the snapshot without dropping the connection. The snapshot document
codec and its tests are implemented in M2a (#235) / M3a (#238); this section
freezes the schema now.

```
u8  snapshot_version = 1
u32 tick
u32 period
u32 period_tick
u8  phase              // 0 surfacing, 1 open, 2 lastcall, 3 hush
f64 hotspot_x
f64 hotspot_y
u8  hotspot_atoll
f64 hotspot_radius
u8  titan_id           // period % titan_count
u16 wake_crowd
u32 fleet_size         // nearby_count is derived client-side from core STATE

// Player
str call_sign
f64 x
f64 y
f64 dir_x
f64 dir_y
u8  launch_level
u8  zone               // 0..=2
u8  docked             // 0/1
u64 cash_cents
u32 tide_marks
u32 points
u8  rank_index
u16 stamps_total
u16 stamps_max
u8  full_almanac       // 0/1
6 × f64 stats          // [reel, line, rod, market, luck, bite]
6 × f64 eff
u16 hold_count
hold_count × (u8 species_id, u32 weight_hundredths, u8 band, u64 value_cents)
u16 stations_len
stations_len × (u8 visited, u32 visited_tide)  // visited_tide = 0xFFFFFFFF = none
u32 dredge_ready_tick
u8  has_pending_use
if 1: u32 use_reply_tick

// Log / progression
u16 seen_len, seen_len × u8 (0/1)
u16 personal_best_len, personal_best_len × u32 weight_hundredths
u16 species_counts_len, species_counts_len × u32
u8  titan_count
titan_count × (u32 landings, u32 best_weight_hundredths, u8 stamp_slots, stamp_slots × u8 (0/1), u8 sighted)
u16 zones_len, zones_len × u8 sea_zone_reward_paid (0/1)
u32 tagged_period        // 0xFFFFFFFF = none
u8  tagged_this_period   // 0/1

// Active cast (has_cast = 0 ends the block)
u8  has_cast
if 1:
  f64 x, f64 y
  u8  kind             // 0 fish, 1 titan
  u8  zone
  u8  cast_phase       // 0 waiting, 1 biting
  u8  species_id       // 0xFF none
  u8  titan_id         // 0xFF none
  u32 cast_tick
  u32 bite_tick
  u32 deadline_tick    // 0 = none
  u32 window_ms
  u16 wake_crowd
  str wake_badge
  u8  wake_promote_band

// Active fight (has_fight = 0 ends the block)
u8  has_fight
if 1:
  u8  is_titan
  u8  species_id       // 0xFF none
  u8  titan_id         // 0xFF none
  u8  ready            // 0/1
  u32 period
  u8  atoll_index      // 0xFF none
  u16 wake_crowd
  str wake_badge
  f64 wake_bounty_mult
  u8  wake_promote_band
  u8  phases_len, phases_len × (u8 style, f64 threshold)
  u8  pause_on_phase_change

// Tidebook
u64 balance_tenths
u16 allowance_tenths
u8  max_stake
u8  window_open        // 0/1
u8  locked             // 0/1
u8  candidates_len
candidates_len × (u8 atoll, u32 hits, f64 p, u8 percent, u32 multiplier_cents, f64 multiplier)
u8  has_slip
if 1: slip
u8  has_pending_settlement
if 1: slip
u8  has_last_result
if 1: result
// slip = u8 atoll, str atoll_name, u16 stake, u32 stake_tenths, u32 period,
//        u8 percent, u32 multiplier_cents, f64 multiplier, u32 returns_tenths, u8 locked
// result = u32 period, u8 had_slip, u8 outcome, u8 pick_atoll, str pick_atoll_name,
//          u8 new_atoll, str new_atoll_name, u16 stake, u32 stake_tenths,
//          u32 return_tenths, u64 balance_tenths, u8 courtesy, u32 courtesy_tenths,
//          u32 credit_tenths
u32 session_staked_chits
u32 session_wins
u32 session_losses
i64 session_net_tenths
u32 session_streak
u32 session_best_streak
u32 session_settled
u8  has_best_call
if 1: u8 best_call_atoll, str best_call_atoll_name, f64 best_call_multiplier
u16 landing_book_len, landing_book_len × u32

// Crates
u16 crates_len
crates_len × (u16 bought, u32 since_epic, u32 since_legendary)
u8  has_pending_pick
if 1:
  u8  tier
  u64 price_cents
  u8  cards_len        // 3
  cards_len × (u8 index, u8 stat, u8 rarity, f64 boost)

// Chat
u32 chat_ready_tick
u8  has_last_chat
if 1: u32 from_id, str voice, str text, u32 tick
```

Snapshot vector bounds (the snapshot decoder in M2a/M3a checks every length
fail-closed, and the whole reassembled document must be ≤ `MAX_SYNC_BYTES = 32768`):

- `stations_len ≤ 16` (16 atolls; `visited_tide = 0xFFFFFFFF` = never visited),
  `hold_count ≤ 30` (largest launch hold).
- `seen_len`, `personal_best_len`, and `species_counts_len` each `≤ 255` (u8
  species ids); `titan_count ≤ 16` and `stamp_slots ≤ 8`; `zones_len ≤ 16`.
- `phases_len ≤ 8`; `candidates_len ≤ 16`; `landing_book_len ≤ 16`;
  `crates_len ≤ 8`; `cards_len = 3`.
- Every `str` is ≤ 120 UTF-8 bytes with no Unicode `Cc` control chars
  (`call_sign ≤ 16` bytes per §1.2).

## 5. `S_TITANS` `REJECT` reason codes

`TitansReject` maps the canonical `adapter.local.js` reject names to exact `u8`
codes. Unknown reason codes decode as `Malformed`.

| Code | Variant | Local adapter name |
|---|---|---|
| 0 | `BadState` | `BAD_STATE` |
| 1 | `OutOfRange` | `OUT_OF_RANGE` |
| 2 | `NotWater` | `NOT_WATER` |
| 3 | `ZoneLocked` | `ZONE_LOCKED` |
| 4 | `CoolerFull` | `COOLER_FULL` |
| 5 | `NotAtTown` | `NOT_AT_TOWN` |
| 6 | `Empty` | `EMPTY` |
| 7 | `NoMoney` | `NO_MONEY` |
| 8 | `AlreadyOwned` | `ALREADY_OWNED` |
| 9 | `NeedBoat` | `NEED_BOAT` |
| 10 | `SoldOut` | `SOLD_OUT` |
| 11 | `PendingBox` | `PENDING_BOX` |
| 12 | `Locked` | `LOCKED` |
| 13 | `BadInput` | `BAD_INPUT` |
| 14 | `Rate` | `RATE` |
| 15 | `NoSlip` | `NO_SLIP` |
| 16 | `NotReady` | `NOT_READY` |

Core `USE`/`MOVE`/`LAYER` rule violations keep using core `S_REJECT` (`0x88`)
with core reasons (`15` USE cooldown, `16` LAYER not allowed, `17` LAYER locked).
`S_TITANS` `REJECT.cmd_kind` identifies the rejected `C_TITANS` kind `0..=15`.

## 6. Unknown version / kind and malformed payload policy

`proto::parse_client(C_TITANS, payload)` **always** returns
`Some(CMsg::Titans(payload.to_vec()))`, including an empty payload, unknown
version, unknown kind, or malformed body. It never returns `None`, so an unknown
`version`, unknown `kind`, or malformed `0xB0` payload **never disconnects** the
client. This rule is checked before the generic `op >= EXT_FIRST` fallback.

Semantics for the server (M2) and clients:

1. `decode_client(raw)` returns `Err(UnknownVersion | UnknownKind | Malformed)`;
   the server ignores the frame or replies with `S_TITANS REJECT` (e.g.
   `BadInput`), without closing the connection or affecting core state.
2. `decode_server(raw)` returns the same error variants; a client ignores an
   unknown-version/kind reply and may resynchronize with `SYNC`.
3. Unknown `S_TITANS` kinds and unknown snapshot `snapshot_version` are ignored
   for forward compatibility.
4. Core opcodes `< 0xA0` keep their existing strict `parse_client` drop rule:
   short/trailing/malformed core frames still return `None` and disconnect.
5. Legacy Tidepool `0xA1–0xA8` retain their existing Tidepool `CMsg` variants and
   handlers; only unmapped extension opcodes (`0xA0`, `0xB7`, `0xFF`, etc.) fall
   through to `CMsg::Ext` and are ignored.

## 7. Rust codec API (`crates/common/src/titans/proto.rs`)

- Constants: `TITANS_PROTO_VERSION`, `SYNC_CHUNK_MAX_DATA`, `MAX_SYNC_CHUNKS`,
  `MAX_SYNC_BYTES`, `MAX_TOGGLES`, `MAX_CHAT_BYTES`.
- Types: `TitansCmd` (16 client variants), `TitansEvt` (26 server variants),
  `Phase`, `Card`, `GlanceSplit`, `StandingEntry`, `TitansReject`,
  `TitansDecodeErr`, `SyncReassembler`.
- Functions: `encode_client`, `decode_client`, `encode_server`, `decode_server`,
  `split_sync_chunks`; `SyncReassembler::{new, push}`.
- `proto.rs` adds `C_TITANS = 0xB0`, `S_TITANS = 0xB1`, `CMsg::Titans(Vec<u8>)`;
  `World::handle` ignores `CMsg::Titans` until M2.

## 8. Rollback

Revert the PR; this is an additive protocol/documentation freeze. Core opcodes
and legacy Tidepool `0xA1–0xA8` paths remain unchanged, and no existing client
sends `0xB0`/`0xB1` until M2/M3 enable them.
