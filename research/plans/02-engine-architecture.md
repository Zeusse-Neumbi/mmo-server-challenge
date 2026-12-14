# Step 02 — Architectural Bottleneck Fixes Plan

## Objective

Rebuild the hot path of `crates/server/src/{game,udp,main}.rs` so that **20,000–22,000 players** on a 100%-open/venue map comfortably stay under the 50 ms tick budget (target: **< 18 ms p50 / < 25 ms p99** on 4 physical cores during **transit peak minutes**, **~0 heap allocations/tick** in steady state, and **zero global lock contention**), while remaining **100% conformant** with `docs/CORE.md` and `docs/PROTOCOL.md`.

**Execution rule:** Implement **one phase at a time** (2.1 → 2.6). After *every* phase:
1. Run `cargo test --release`.
2. Run Step 01's `bench_fanout` (steady + transit @ 20k) and record before/after deltas in `research/cpu_results.csv`.
3. Run `tide-bot --mode check --count 200 --secs 70` (or `120` at the end of Step 02).
4. **Revert any sub-change that does not beat baseline on `bench_fanout` or loopback bot `tick_p95/p99`.** Never promote a change on intuition alone.

---

## Phase 2.1 — Revert v2 Regressions & Fix Immediate Bugs (Quick Wins, Low Risk)

Target files: `crates/server/src/udp.rs`, `crates/server/src/game.rs`, `submissions/openwater-zeusse-neumbi/run.sh` (synced in Step 05; test in `crates/server` first).

### Changes
1. **Remove `--senders 2` bottleneck; restore synchronous inline per-worker TX (`--senders 0` default):**
   - Keep `--senders` flag functional if needed for experiments, but default to `0` (all 8 fan-out workers call `sendmmsg` in parallel across all 8 cores/ENA queues, zero unbounded channel queue, zero `RETURNED` global mutex!).
   - Delete `static RETURNED: Mutex<Vec<Vec<u8>>>` contention completely from the inline path (`Tx.pool` stays 100% thread-local).
2. **Release `s.st` (`Mutex<SessState>`) BEFORE `Packer::unrel` and `tx.push` / `sendmmsg` (`crates/server/src/udp.rs:696-744`):**
   - Acquire `s.st.lock()` ONLY to:
     1. Append new reliable chunks (`events`, `bcast`, `rel`) and check `MAX_BACKLOG`,
     2. Read `hdr = (s.id, st.recv_next, tick, st.next_seq)`,
     3. Pack due reliable messages (`pk.rel(...)`) and stamp `m.sent_tick = tick`.
   - **Drop `st` immediately** (`drop(st);`), THEN run `pk.unrel(unrel)`, `pk.finish()`, and `tx.push(...)` (which calls `send_batch` / `sendmmsg`) completely lock-free!
3. **Eliminate per-call heap allocations in `send_batch()` (`crates/server/src/udp.rs:531-586`):**
   - Move `addrs: Vec<libc::sockaddr_in>`, `iovs: Vec<libc::iovec>`, `cmsgs: Vec<[u64; 4]>`, `msgs: Vec<libc::mmsghdr>`, `segs: Vec<usize>` into a reusable `SendScratch` struct stored inside `thread_local! TX` (preallocated to `BATCH` capacity, cleared with `.clear()` per call, **zero malloc/free**!).
   - Pre-initialize the `UDP_SEGMENT` cmsg template (`SOL_UDP`, `UDP_SEGMENT`, `DGRAM_MAX as u16`) once in `SendScratch` so the per-message loop only sets `h.msg_control` when `segs[i] > 1`.
   - Raise default `flush_batch()` from `8` back to **`32`–`64`** (sweep `{16, 32, 64}` on Step 01 loopback + `bench_fanout` with `SendScratch`; pick the winner on bot `tick_p95/p99`).
4. **Fix `recvmmsg` `msg_namelen` reset (`crates/server/src/udp.rs:246-263`):**
   - After reading `rx_addrs[i]`, reset:
     ```rust
     rx_msgs[i].msg_hdr.msg_namelen = std::mem::size_of::<libc::sockaddr_storage>() as libc::socklen_t;
     rx_msgs[i].msg_len = 0;
     ```
5. **Remove Exp 0015's L3-thrashing `view.set` hash table (`crates/server/src/game.rs:172, 1433-1532, 1960-1962`):**
   - Clean out `view.set`, `set_*`, `scan_row_zero_near*`, and `zeroset_on()` before implementing *true* zero-set in Phase 2.3.
   - Also remove dead/rejected `TIDE_SIMD` AVX2 path (`scan_row_avx2`) and `TIDE_CLASSIFY` draft so `game.rs` is clean before Phases 2.2–2.4.
6. **Fix `FL_CHAT` and `bobber_gate` correctness:**
   - Track `chat_speakers: Vec<(usize, f32, f32)>` (populating `(slot, xs[slot], ys[slot])` once per tick in `encode_and_grid` only when `!self.chats.is_empty()`). In `build_view`, only iterate `chat_speakers` when `!c.chat_speakers.is_empty()` (0 ns during bot runs; 100% of 50–150u human chat delivered!).
   - Track `active_bobbers: usize` (count of alive players with `bob[q] != (0, 0)`). When `active_bobbers == 0`, skip bobber reads entirely; when `> 0`, set `FL_BOB` in `gr.fl[k]` and emit bobber on enter + full-survey ticks (5 Hz for casting humans, 100% lossless, zero random `bob[q]` reads when nobody is casting!).

### Phase 2.1 Gate
- `bench_fanout --features count-allocs` shows `send_batch` allocations drop to **0**.
- Loopback `ab-hold` shows bot `tick_p95/p99` equal or better than v2 (`--senders 2`).
- `tide-bot --mode check` PASS (25/25).

---

## Phase 2.2 — Fast Spatial Grid Rebuild + Contiguous Grid-Order `STATE` Records

Target file: `crates/server/src/game.rs` (`Grid`, `encode_and_grid`).

### Problems being solved
1. Current counting sort serially touches `160,000 × (4 + 4 + 8) = 2.56 MB` every tick (`start` zero + prefix-sum + `u64` `keys` copy) and runs **4 separate `rayon::par_extend` barriers** (`grid` took 0.80–1.80 ms vs 0.44 ms stock!).
2. `self.recs` is in random `slot` order, forcing a random gather `&c.recs[q as usize]` for every single sent `STATE` record (`game.rs:1899`).

### Exact design
1. **Replace `gr.keys: Vec<u64>` with `gr.cursor: Vec<u32>`** (halves memory bandwidth, 640 KB instead of 1.28 MB) and **keep `gr.nonempty_cells: Vec<u32>`** or **benchmark 25u (`400×400 = 160k`) vs 50u (`200×200 = 40k`) cells**:
   - Note: `400×400` (`CELL = 25.0`) is better for Phase 2.4 cell classification (more cells fit fully inside `NEAR = 50.0` and `AOI = 150.0`!), while dirty-cell clearing makes `400×400` nearly free!
   - **Fast dirty-cell counting sort for `CELL = 25.0` (`400×400 = 160,000` cells):**
     - Maintain `gr.count: Vec<u32>` (len `160_000`), `gr.start: Vec<u32>` (len `160_001`), `gr.dirty: Vec<u32>` (cells with count > 0 last tick), and `gr.row_nonempty: [u64; 400 * 7]` (a **22.4 KB L1-resident bitset** of which cells are non-empty — 400 rows × 7 `u64`s = 448 bits/row >= 400 cols! Even simpler: `row_count: [u32; 400]` lets `build_view` skip completely empty rows in 1 cycle!).
     - Step 1 (clear only dirty cells): `for &c in &gr.dirty { gr.count[c as usize] = 0; } gr.dirty.clear();` — touches only ~2,000–10,000 cells instead of 160,000!
     - Step 2 (count + record cell per alive slot into `slot_cell: Vec<u32>` so `cell_xy` is only computed ONCE!):
       ```rust
       let mut nalive = 0usize;
       for i in 0..n {
           if alive[i] {
               let (cx, cy) = cell_xy(xs[i], ys[i]);
               let cell = (cy * GRID + cx) as u32;
               slot_cell[i] = cell;
               let cnt = &mut gr.count[cell as usize];
               if *cnt == 0 { gr.dirty.push(cell); }
               *cnt += 1;
               nalive += 1;
           }
       }
       ```
     - Step 3 (prefix sum `gr.start` using SIMD-friendly linear scan — or notice `gr.start` only needs `start[cell]` and `start[cell+1]` for cells! Even better: **store `gr.cell_off: Vec<u32>` + `gr.cell_len: Vec<u32>`** (or `gr.cell_span: Vec<(u32, u32)>`, 8 B/cell = 1.28 MB, cleared ONLY via `gr.dirty`!!):
       - **WAIT — LOOK HOW FAST `cell_span` + `dirty` IS:**
         1. Clear ONLY `dirty` cells (`cell_len[c] = 0`, ~3k ops = **3 µs**!).
         2. Count alive players into `cell_len[c]`, pushing newly non-zero `c` to `dirty` (`N` ops = **25 µs**!).
         3. Sort `gr.dirty`? **NO — don't even sort!** Wait: if `cell_off[c]` doesn't need to be contiguous across a row (because Phase 2.4 scans cell-by-cell anyway!), then prefix-summing ONLY over `&gr.dirty` (`let mut off = 0; for &c in &gr.dirty { cell_off[c] = off; cursor[c] = off; off += cell_len[c]; }`) takes **5 µs** instead of scanning 160,000 cells!!
         4. Check: if you want row-contiguous scans (`a..b` across `x0..=x1`), `start` must be monotonic across `0..160_000`. If you scan per-cell (`for cx in x0..=x1 { let len = cell_len[row + cx]; if len == 0 { continue; } let off = cell_off[row + cx]; ... }`), **`dirty`-only prefix sum completely eliminates ALL 160,000-cell loops AND keeps empty-cell skips at 1 branch!**
         5. Even better: scatter `items` in 1 pass using `cursor[cell]`:
            `items[cursor[cell]] = i as u32; cursor[cell] += 1;`
2. **Single fused parallel pass filling ALL grid-order payloads (`gr.px`, `gr.py`, `gr.gid`, `gr.fl`, `gr.rec`, and in Phase 2.3 `gr.prev4_x/y/id`):**
   - Resize all grid-order arrays to `nalive` (using `unsafe { set_len }` or `.resize` once; no per-tick reallocation).
   - Run **ONE** `rayon` parallel chunk loop (`chunks_mut(512)` over `0..nalive`) that reads `q = items[k]` ONCE and writes:
     - `gr.px[k] = xs[q]`
     - `gr.py[k] = ys[q]`
     - `gr.gid[k] = ids[q]`
     - `gr.rec[k]` (13-byte packed `[id_le, x_le, y_le, states[q]]` — **replaces `self.recs` entirely!**)
     - `gr.fl[k]` (`FL_CHANGED` / `FL_BOB` as needed)
     - `gr.slot_to_grid[q] = k as u32` (used in Phase 2.4 to skip self `v` cleanly during whole-cell `memcpy`!)
   - Also compute per-dirty-cell metadata in parallel (or during scatter):
     - `gr.cell_max_join[cell]: u32` (max `join_tick[q]` among players in `cell` — used by Phase 2.3/2.4 fast-path!).
     - `gr.cell_prev4_aabb[cell]: [f32; 4]` (tight `[min_px, max_px, min_py, max_py]` of players' `prev4` positions — used by Phase 2.4!).

### Phase 2.2 Gate
- `bench_fanout` at `N = 20,000`: `grid_ms` p50 drops from `~1.5–2.5 ms` to **`< 0.40 ms`**.
- `build_view` reads `&g.rec[k]` instead of `&c.recs[q]` (contiguous copy).
- `cargo test --release` + `tide-bot --mode check` PASS.

---

## Phase 2.3 — True Zero-Set `prev4` Temporal-Coherence AOI

Target file: `crates/server/src/game.rs`.

### Objective
**Completely delete** `View.vis`, `View.vis_new`, `View.set`, and `Tl.stamp`. Reduce per-viewer AOI state from ~16–32 KB/viewer (**~250 MB** at 20k) to **16 bytes/viewer (320 KB total)**!

### Exact Data Structures
1. **Per-slot 8-tick position & ID ring buffer on `World`** (indexed by `t & 7`, `HIST_MASK = 7`):
   ```rust
   const HIST_LEN: usize = 8;
   const HIST_MASK: usize = HIST_LEN - 1;
   // In World:
   hist_x: [Vec<f32>; HIST_LEN],   // hist_x[t & 7][slot] = x after tick t's movement
   hist_y: [Vec<f32>; HIST_LEN],   // hist_y[t & 7][slot] = y after tick t's movement
   hist_id: [Vec<u32>; HIST_LEN],  // hist_id[t & 7][slot] = player id if alive at tick t, else 0
   join_tick: Vec<u32>,            // tick when current player in `slot` joined
   ```
   - Memory at `25,000` slots: `8 × 25,000 × 12 B = 2.4 MB` total (stays L3-resident!).
   - When a new slot is pushed, push `0.0` / `0` to all 8 `hist_*` arrays and `0` to `join_tick`.
   - When a player joins at `slot` on tick `T` (`spawn_player` during `drain`):
     - `join_tick[slot] = T;`
     - `hist_id[T & 7][slot] = id;` (and `hist_x`/`hist_y` written after `simulate()` movement!).
     - Note: for `t < T`, `hist_id[t & 7][slot]` is either `0` or an older player's `old_id != id`, so `hist_id[prev_t & 7][slot] == id` is guaranteed **false** for any `prev_t < T`!
   - At the end of `simulate()` (right after movement, before `encode_and_grid()`):
     - Write `hist_x[T & 7][slot] = xs[slot]`, `hist_y[T & 7][slot] = ys[slot]`, `hist_id[T & 7][slot] = if alive[slot] { ids[slot] } else { 0 }` for `0..n` (fast sequential loop, < 0.05 ms!).
2. **Disconnect tombstones for exact `LEAVE` delivery (`dead_ring: [Vec<DeadPlayer>; HIST_LEN]`):**
   ```rust
   struct DeadPlayer {
       id: u32,
       slot: u32,
       join_tick: u32,
       /// Snapshot of this player's positions at ticks [T-4 .. T-1] before disconnect,
       /// in case `slot` is reused on the very same tick!
       hist_x: [f32; HIST_LEN],
       hist_y: [f32; HIST_LEN],
       hist_id: [u32; HIST_LEN],
   }
   ```
   - At start of tick `T`, `dead_ring[T & 7].clear()`.
   - When player `slot` disconnects during `drain()` on tick `T`:
     - Copy its 8-tick mini-history into `dead_ring[T & 7].push(DeadPlayer { ... })` BEFORE freeing `slot` (so even immediate same-tick slot reuse cannot clobber the departed player's history!).
     - At 20k players with 1%/min churn, `dead_ring[t]` averages **0.17 entries** (almost always 0 or 1)!
3. **Minimal per-viewer AOI state in `View` (16 bytes total!):**
   ```rust
   struct View {
       phase: u8,             // 0..4, assigned balanced per port: (port_conn_counter & 3)
       last_survey_tick: u32, // u32::MAX (NONE) on join tick before first survey
       last_survey_x: f32,
       last_survey_y: f32,
       // output scratch buffers (TCP fallback / reliable events)
       events: Vec<u8>,
       out: Vec<u8>,          // reliable INFO/LEAVE/CHAT frames for this tick
       unrel: Vec<u8>,        // removed in Phase 2.4 when packing directly into Packer!
   }
   ```
4. **Grid-order `prev4` arrays populated in `encode_and_grid()` (Phase 2.2 fused pass):**
   - Let `t4 = tick.wrapping_sub(4)`. (When `tick < 4`, `prev4_id[k] = 0`.)
   - In the single fused parallel pass of `encode_and_grid()`:
     - `gr.prev4_x[k] = hist_x[t4 & 7][q]`
     - `gr.prev4_y[k] = hist_y[t4 & 7][q]`
     - `gr.prev4_id[k] = hist_id[t4 & 7][q]`
     - `gr.join_tick[k] = join_tick[q]`
   - Thus, for the **99.9%** of full-survey viewers whose `last_survey_tick == tick - 4`, **every `prev4` lookup is 100% sequential in grid order!**

### Exact Mathematical Rules in `build_view(v, tick)`

Use a single helper `#[inline(always)] fn in_disc(ax: f32, ay: f32, bx: f32, by: f32, r2: f32) -> bool` with **non-FMA** `let dx = ax - bx; let dy = ay - by; dx * dx + dy * dy <= r2` so `in_now(T)` and `in_prev(T + 4)` are **bit-identical**!

Let `AOI = 150.0`, `AOI2 = 150.0 * 150.0`, `NEAR = 50.0`, `NEAR2 = 50.0 * 50.0`.
(Note: keeping enter radius == exit radius == `150.0` matches `TIDE_KEEP_R = 150` AND guarantees bit-identical `in_now` / `in_prev` symmetry! `150.0 <= 155.0` so over-sharing is 0.00%!)

- **Branch 1 — First tick alive (`view.last_survey_tick == NONE`):**
  - Full scan of cells intersecting `circle((vx, vy), 150.0)`.
  - For every candidate `q != v` with `in_disc(px, py, vx, vy, AOI2)`:
    - Emit `INFO(q)` + `STATE(q)` (and `BOBBER(q)` if `FL_BOB`).
  - No `LEAVE`s.
  - Set `view.last_survey_tick = tick; view.last_survey_x = vx; view.last_survey_y = vy;`.

- **Branch 2 — Near-only tick (`(tick & 3) as u8 != view.phase`):**
  - `prev_t = view.last_survey_tick` (guaranteed `1 <= tick - prev_t <= 3`).
  - Scan ONLY cells intersecting `circle((vx, vy), 50.0)` (~13–21 cells!).
  - For every candidate `q != v` with `in_disc(px, py, vx, vy, NEAR2)`:
    - Emit `STATE(q)`.
    - **Enter check (almost never executes!):** ONLY if `gr.join_tick[k] > prev_t` (a player who spawned after `v`'s last survey — ~0.001% of candidates!):
      - Check if `q` was ALREADY within `NEAR` of `v` on any earlier tick `t' ∈ join_tick[q] .. tick`:
        ```rust
        let mut already_entered = false;
        for tp in gr.join_tick[k]..tick {
            let m = (tp as usize) & HIST_MASK;
            if c.hist_id[m][q] == id && in_disc(c.hist_x[m][q], c.hist_y[m][q], c.hist_x[m][v], c.hist_y[m][v], NEAR2) {
                already_entered = true;
                break;
            }
        }
        if !already_entered { emit INFO(q); }
        ```
      - **Proof of correctness for `join_tick[q] <= prev_t`:** Since speed is 5 u/tick and `tick - prev_t <= 3`, `dist(prev_t) <= 50 + 2 * 5 * 3 = 80 <= 150`, so `q` was ALREADY inside `v`'s `AOI` at `prev_t` and already received `INFO(q)`!
  - Do NOT update `view.last_survey_tick`.

- **Branch 3 — Full survey tick (`(tick & 3) as u8 == view.phase`):**
  - `prev_t = view.last_survey_tick`, `delta = tick - prev_t` (`delta == 4` for 99.9% of viewers; `1..=3` only on a viewer's second-ever survey).
  - `(pvx, pvy) = (view.last_survey_x, view.last_survey_y)`.
  - `max_move = 5.0 * delta as f32` (`20.0` when `delta == 4`).
  - `leave_r = AOI + max_move` (`170.0` when `delta == 4`).
  - Scan cells intersecting `circle((vx, vy), 150.0) ∪ circle((pvx, pvy), leave_r)`:
    - For every candidate `q != v`:
      - `in_now = in_disc(px, py, vx, vy, AOI2)`
      - `in_prev`:
        - Fast path (`delta == 4`): `gr.prev4_id[k] == id && in_disc(gr.prev4_x[k], gr.prev4_y[k], pvx, pvy, AOI2)`
        - Rare path (`delta < 4`): `c.hist_id[prev_t & 7][q] == id && in_disc(c.hist_x[prev_t & 7][q], c.hist_y[prev_t & 7][q], pvx, pvy, AOI2)`
      - If `in_now`:
        - Emit `STATE(q)` (and `BOBBER(q)` if `FL_BOB`).
        - If `!in_prev`:
          - Check if already entered on a near tick (ONLY possible if `gr.join_tick[k] > prev_t`): if not, emit `INFO(q)`!
      - Else if `in_prev`:
        - Emit `LEAVE(id)`!
      - Else if `gr.join_tick[k] > prev_t`:
        - Rare edge case: `q` spawned after `prev_t`, entered `NEAR` on an intermediate tick `t' ∈ join_tick[q]..tick`, and moved outside `150`? Impossible! (`50 + 30 = 80 < 150`!). So NO `LEAVE` is possible for `join_tick[q] > prev_t` while `q` is still alive!
  - **Departed players (`dead_ring`):**
    - For `td` in `(prev_t + 1)..=tick`:
      - For `dp` in `&c.dead_ring[(td as usize) & HIST_MASK]`:
        - Was `dp` visible to `v` before disconnecting?
          - If `dp.join_tick <= prev_t`: check `dp.hist_id[prev_t & 7] == dp.id && in_disc(dp.hist_x[prev_t & 7], dp.hist_y[prev_t & 7], pvx, pvy, AOI2)`.
          - Else (`dp.join_tick > prev_t`): check if any `tp` in `dp.join_tick..td` had `in_disc(dp.hist_x[tp & 7], dp.hist_y[tp & 7], c.hist_x[tp & 7][v], c.hist_y[tp & 7][v], NEAR2)`.
        - If yes: emit `LEAVE(dp.id)`!
  - Update `view.last_survey_tick = tick; view.last_survey_x = vx; view.last_survey_y = vy;`.

### Mandatory O(N²) Visibility Oracle Unit Test (write BEFORE enabling in benchmarks!)
Add a unit test in `crates/server/src/game.rs` (`#[cfg(test)] mod tests`) that simulates 400 players in a dense 600×600 arena for 60 ticks with:
- Random movement + rapid direction reversals + world-edge clamping + terrain wall sliding,
- 5% per-tick disconnects + immediate same-tick slot-reusing reconnects (stressing `dead_ring` and `hist_id`!),
- Checking for EVERY viewer `v` and EVERY target `q` on EVERY tick `T`:
  1. No `STATE` record ever sent for `d > 150.001` (zero over-sharing).
  2. Every `q` with `d <= 50.0` appears in `STATE(T)`.
  3. Every `q` with `d <= 150.0` for 4 consecutive ticks appears at least once in `STATE(T-3..=T)`.
  4. **Exact `INFO`-before-first-`STATE` invariant**: whenever `q` appears in `STATE(T)`, `q` is in the client's known-visible set (received `INFO(q)` on or before `T` without an intervening `LEAVE(q)`).
  5. **Exact `LEAVE` invariant**: whenever `q` leaves `> 150` or disconnects, `LEAVE(q)` arrives within 4 ticks, and no duplicate `INFO(q)` is sent while `q` remains visible.

### Phase 2.3 Gate
- O(N²) oracle test passes with **0 violations across all 60 ticks × 400 × 400 pairs**.
- `bench_fanout` at `N = 20,000` shows **sharp drop in `LLC-load-misses`**, **~200 MB lower RSS**, and **lower `fanout_pack_ms` especially on `transit`**.
- `tide-bot --mode check --count 200 --secs 120` PASS (25/25).

---

## Phase 2.4 — Spatial-Order Fan-Out + Cell Classification + Single-Copy Direct Packing

Target files: `crates/server/src/game.rs`, `crates/server/src/udp.rs`.

### 1. Spatial-Order Fan-Out + Fine-Grained Work Balancing
- **Why:** Currently `self.views.par_iter_mut().with_min_len(64)` processes viewers in random slot order (zero L1/L2 grid-cell reuse between consecutive viewers) and creates heavy straggler chunks.
- **Exact change:**
  - Iterate over `grid.items` (or `grid.dirty` cells!) so **all viewers standing in the same 25×25 cell are processed back-to-back on the SAME CPU core**!
  - Because `grid.items` contains unique alive slot indices `0..nalive`, wrap `&mut self.views` in a tiny `Send + Sync` disjoint-slot accessor (`UnsafeCell` / `SyncSlice` — sound because `grid.items` is a permutation of alive slots with zero duplicates; assert uniqueness in debug builds!).
  - Partition `grid.items` into fine-grained dynamic work chunks (`with_min_len(16)` or an atomic chunk cursor of size `16` viewers, or LPT-sorted by cell density descending so hotspot cells start FIRST at `t = 0` and sparse wanderers fill the tail!).
  - **LPT trick (huge tail-latency win!):** Sort work units (or start from densest dirty cells first) so no core ever starts a 600-neighbor hotspot chunk at `t = 18 ms` while the other 7 cores sit idle!

### 2. Per-Cell Classification (now unlocked by Phase 2.3's zero-set + contiguous `gr.rec`!)
For each non-empty cell `c = (cx, cy)` with `len = gr.cell_len[c]`, `off = gr.cell_off[c]`:
Let `xlo = cx * 25.0`, `xhi = xlo + 25.0`, `ylo = cy * 25.0`, `yhi = ylo + 25.0`.
Compute conservative closed-box distances:
- `near2(xlo..xhi, ylo..yhi, vx, vy)`: nearest point distance²
- `far2(xlo..xhi, ylo..yhi, vx, vy)`: farthest corner distance²

- **On a NEAR tick (`r = 50.0`):**
  1. `near2(cell, v_now) > NEAR2` → **SKIP CELL**.
  2. `far2(cell, v_now) <= NEAR2 && gr.cell_max_join[c] <= prev_t` → **FAST BULK COPY (`INSIDE_NEAR`)**:
     - Zero distance checks, zero join checks!
     - Copy `&gr.rec[off .. off+len]` directly into the UDP Packer (skipping `v`'s single index `gr.slot_to_grid[v]` if `v` is in this cell!).
  3. Else → scalar distance loop over `off .. off+len`.

- **On a FULL survey tick (`delta == 4`, `r = 150.0`, `leave_r = 170.0`):**
  1. `near2(cell, v_now) > AOI2 && near2(cell, v_prev) > 170.0²` → **SKIP CELL**.
     - Even tighter with `gr.cell_prev4_aabb[c]` (`[min_px, max_px, min_py, max_py]`): skip if `near2(cell, v_now) > AOI2 && near2(prev4_aabb, v_prev) > AOI2`!
  2. `far2(cell, v_now) <= AOI2 && far2(prev4_aabb, v_prev) <= AOI2 && gr.cell_max_join[c] <= prev_t` → **FAST BULK COPY (`INSIDE_BOTH`)**:
     - Zero `d_now` checks, zero `d_prev` checks, zero `INFO`, zero `LEAVE`!
     - **Single `memcpy` of `&gr.rec[off .. off+len]` straight into the UDP Packer** (splitting around `v` if `v` is in this cell)!
     - For a 150u disc over 25×25 cells, **~55–65% of all visible neighbors** hit this zero-branch `memcpy` fast path!
  3. `far2(cell, v_now) <= AOI2` (inside now, near outer `prev4` boundary or has fresh joiner) → **NO `d_now` check**: bulk-copy records, loop only to check `!in_prev` → `INFO`!
  4. Else (`PARTIAL_PERIMETER`) → per-candidate `in_now` / `in_prev` loop.

### 3. Single-Copy Direct-to-Packer TX + Pooled Reliable Chunks (`crates/server/src/udp.rs`)
- **Eliminate `view.unrel` double copy:**
  - Extend `Packer` with:
    - `pub fn push_state_slice(&mut self, tick: u32, recs: &[[u8; STATE_RECORD]])` — writes `S_STATE` frame headers directly into `Packer.buf`, splitting cleanly across `DGRAM_MAX = 1400` segments so every 13-byte record is copied **EXACTLY ONCE** (`gr.rec` → `Packer.buf`)!
    - `pub fn push_state_one(&mut self, tick: u32, rec: &[u8; STATE_RECORD])` — appends one 13-byte record directly into an open `S_STATE` frame inside `Packer.buf` (flushing/patching the frame's `u16 len` and `u16 count` only when the segment fills or when `finish_state()` is called!).
    - `pub fn push_tick_end(&mut self, tick: u32, move_seq: u32, x: f32, y: f32, state: u8, layer: u8)` — writes the 21-byte `S_TICK_END` frame directly into `Packer.buf`.
  - **Order of operations in `fanout()` per UDP viewer:**
    1. Run `build_view_direct()` which writes:
       - `INFO` / `LEAVE` / `CHAT` reliable frames into thread-local `tl.rel_buf` (no per-viewer `view.out` memory bloat!).
       - `STATE` records directly into `Packer`? **Wait — remember the wire order!** Reliable frames (`pk.rel(...)`) MUST come **BEFORE** unreliable `STATE` frames in each `DATA` datagram (`DATA_HDR`, then `nrel` reliable msgs, then unreliable tail!).
       - Therefore, **two clean zero-double-copy options**:
         - **Option A (recommended, cleanest):** Build `tl.enters` (indices), `tl.leaves` (ids), and `tl.state_spans: Vec<(u32, u32)>` (contiguous ranges `[a..b]` inside `gr.rec`! Bulk cells push ONE `(a, b)` span; partial cells push `(k, k+1)` or coalesce adjacent hits!). Then:
           1. Serialize `tl.enters` + `tl.leaves` + `tl.chat` into `tl.rel_buf`.
           2. Lock `s.st` briefly → enqueue `events`, `bcast`, `tl.rel_buf` → open `Packer` → pack due reliable msgs → **drop `s.st` lock!**
           3. Stream `tl.state_spans` **directly** from `gr.rec` into `Packer` via `push_state_slice` (**single copy of every 13-byte record!**) → `push_tick_end` → `pk.finish()` → `tx.push()`.
         - **Why Option A is superior:** `s.st` lock stays ultra-short, `Packer` writes reliable-then-unreliable strictly in-order in a single pass, `view.out` and `view.unrel` are completely deleted from `View` (saving MBs of per-viewer Vecs!), and every 13-byte STATE record is copied **once**!
- **Eliminate `c.to_vec()` malloc churn in `SessState`:**
  - Keep a small `spare_rel: Vec<Vec<u8>>` pool inside `SessState` (capacity 8): when the IO thread pops acked `RelOut { body: Body::Own(mut v) }`, it clears and pushes `v` back into `st.spare_rel` (up to 8); `send_tick` pops from `st.spare_rel` and copies `c` into it via `extend_from_slice` instead of calling `c.to_vec()`!
  - Result: **zero heap allocations per tick in steady state AND during transit!**

### Phase 2.4 Gate
- `bench_fanout --features count-allocs` at `N = 20,000`: **`allocs_per_tick < 20`** (only rare churn/join allocations).
- `bench_fanout` at `N = 20,000` (`venue`, `mixed` / `transit`): **`total_tick_ms` p50 < 18 ms, p99 < 25 ms** on 4 local cores!
- O(N²) visibility oracle PASS + `tide-bot --mode check --count 200 --secs 120` PASS (25/25).

---

## Phase 2.5 — RX Thread Consolidation, Lazy Rate-Limits & Monotonic Tick Pacing

Target files: `crates/server/src/udp.rs`, `crates/server/src/game.rs`, `crates/server/src/main.rs`.

### Changes
1. **Collapse 16 UDP RX threads → 2 `epoll` RX threads (8 sockets each):**
   - Register 8 `MioUdp` sockets per RX thread with `Token(local_idx)` (socket index `rx_id * 8 + local_idx`).
   - Use `recvmmsg` with batch size `128` (preallocated once per RX thread, `128 × 1536 B = 192 KB`).
   - Total server threads on `c6in.2xlarge`: **8 rayon fan-out workers + 2 RX threads + 1 tick thread = 11 threads** (down from 27!).
   - Keep `ports = 16` (`7000..7015` — required by protocol!).
2. **Eliminate the per-tick 16-thread wake storm (`io.tick_flush()`):**
   - Store `static CURRENT_TICK: AtomicU32` updated at tick start by `game::run`.
   - Each `Local` session in `IoThread` stores `rate_tick: u32`. On `K_DATA` RX, if `l.rate_tick != cur_tick { l.rate_tick = cur_tick; l.msgs = 0; l.bytes = 0; }`.
   - **Never call `io.tick_flush()` for UDP!** RX threads sleep peacefully on `epoll` until packets actually arrive (plus 50 ms timeout for idle sweeps) instead of waking 16 threads and scanning all 20,000 `HashMap` entries 20 times a second!
3. **Fast session map hash (`FxHash` / `IdHasher`) in `IoThread`:**
   - Replace `HashMap<SocketAddr, Local>` (SipHash) with `HashMap<u64, Local, BuildHasherDefault<FxHasher>>` keyed by packed `(ipv4_u32 << 16) | port_u16` (with fallback map for IPv6 if ever needed). Eliminates SipHash cost on every received datagram.
4. **Monotonic `clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME)` tick pacing (`crates/server/src/game.rs:2067-2080`):**
   - Replace `std::thread::sleep(next - now)` with Linux `clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, ...)` (using `next` directly from `clock_gettime(CLOCK_MONOTONIC)`) to cut OS sleep overshoot jitter.
   - Keep Exp 0010's schedule rebase (`rebase_ticks = 2`) ONLY when genuinely > 2 ticks behind so a single hiccup doesn't cascade into stale catch-up bursts.

### Phase 2.5 Gate
- Loopback `ab-hold` (3 reps) shows lower `tick_p95/p99` and `input_p95/p99` vs Phase 2.4, zero login timeouts, zero dropped connections.
- `tide-bot --mode check --count 200 --secs 120` PASS (25/25).

---

## Phase 2.6 — (Optional, Harness-Gated) Non-FMA SIMD on `PARTIAL_PERIMETER` Cells Only

**Only attempt if Phase 2.4 + 2.5 still has `fanout_pack_ms` p99 > 20 ms at `N = 22,000` transit.**

- Because Phase 2.4 already eliminates distance tests for the 55–65% of interior cells (`INSIDE_BOTH` / `INSIDE_NEAR`), SIMD only targets `PARTIAL_PERIMETER` cells with `len >= 8`.
- Implement non-FMA AVX2 (8-wide) and/or AVX-512F (16-wide, supported on BOTH this Tiger Lake laptop and AWS `c6in.2xlarge` Ice Lake!) computing BOTH `d_now2 <= AOI2` and `d_prev2 <= AOI2` masks simultaneously, emitting spans via `trailing_zeros` / `trailing_ones`.
- **Hard gate:** Must improve `bench_fanout` `N = 22,000` `transit` p99 by **≥ 5%** with **0 mismatches** on the O(N²) oracle test (bit-identical to scalar). Otherwise **do not keep**.

---

## Final Exit Gates for Step 02

- [ ] `bench_fanout` (`N = 20,000`, `venue`, `mixed`, 4 cores): `total_tick_ms` **p50 < 18 ms, p99 < 25 ms**, `grid_ms` **< 0.40 ms**, `allocs_per_tick < 20`.
- [ ] `bench_fanout` (`N = 22,000`, `venue`, `transit`, 4 cores): `total_tick_ms` **p99 < 35 ms** (leaves ≥ 15 ms headroom for kernel TX / NIC softIRQ on `c6in.2xlarge`).
- [ ] O(N²) visibility oracle unit test PASS with 0 violations.
- [ ] `cargo test --release` 100% PASS.
- [ ] `tide-bot --mode check --count 200 --secs 120` PASS (25/25 `CONFORMANT`) on both `tidepool_terrain.txt` and `venue_terrain.txt`.
- [ ] Loopback `ab-hold` (3× ABBA) beats v2 on bot `tick_p95`, `tick_p99`, and `input_p95` at equal player count and higher ramp ceiling.
- [ ] All experiment notes & CSV rows recorded in `research/`.
