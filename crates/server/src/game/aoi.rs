//! AOI fan-out: stamp-based visible-set scan (`build_view`).
//!
//! Phase 2.1 removed Exp 0015's `view.set` hash table (and the dead
//! `TIDE_SIMD` / `TIDE_CLASSIFY` / `TIDE_ZEROSET` branches): near ticks
//! use the clean `vis`/`vis_new` stamp path again. This module is the
//! isolated home for Phase 2.3's true zero-set `prev4` rewrite, which
//! will replace `vis`/`vis_new`/`stamp` wholesale.
//!
//! Chat speakers are delivered from `grid.chat_speakers` (populated once
//! per tick in `encode_and_grid` only when someone actually chatted),
//! so bot runs with no chat pay zero chat-scan cost and no chat frame
//! is ever dropped. STATE records are copied from the contiguous
//! grid-order `grid.rec[k]` (Phase 2.2), never gathered by slot.

use super::types::*;
use tide::proto::*;

/// One in-range candidate (d2 already tested against r_now^2 by the caller).
/// `k` is the grid-order index; `tl.sends` stores grid indices so STATE
/// records copy sequentially from `grid.rec`.
#[allow(clippy::too_many_arguments)]
#[inline(always)]
fn scan_candidate(
    items: &[u32],
    gid: &[u32],
    fl: &[u8],
    bob: &[(i8, i8)],
    k: usize,
    d2: f32,
    v: usize,
    was: u64,
    kept: u64,
    full: bool,
    every: u32,
    tl: &mut Tl,
    vis_new: &mut Vec<(u32, u32)>,
    base: usize,
) {
    let q = items[k] as usize;
    if q == v {
        return;
    }
    let id = gid[k];
    let seen = tl.stamp[q] == was | id as u64;
    if !seen && d2 > AOI * AOI {
        return;
    }
    tl.stamp[q] = kept | id as u64;
    vis_new.push((q as u32, id));
    let f = fl[k];
    let send_now = if !seen {
        tl.enters.push(q as u32);
        true
    } else {
        d2 <= NEAR * NEAR || f & (FL_CHANGED | FL_DUE) != 0 || (full && every > 1)
    };
    if send_now {
        tl.sends.push((base + k) as u32);
        // Exp 0011 bobber gate, Phase 2.1: FL_BOB (set in encode_and_grid
        // from bob[q] != (0,0), counted in `active_bobbers`) gates the
        // random bob[q] read entirely — when nobody is casting, no bobber
        // read happens at all. With the gate on, bobbers ride enters and
        // state changes plus full-survey ticks (5 Hz); lossless because
        // the client keeps the last offset per player.
        if f & FL_BOB != 0 && (!bobber_gate() || !seen || f & FL_CHANGED != 0 || (full && every > 1)) {
            tl.bobs.push((id, bob[q]));
        }
    }
}

#[allow(clippy::too_many_arguments)]
#[inline(always)]
fn scan_row_scalar(
    items: &[u32],
    px: &[f32],
    py: &[f32],
    gid: &[u32],
    fl: &[u8],
    bob: &[(i8, i8)],
    vx: f32,
    vy: f32,
    r2: f32,
    v: usize,
    was: u64,
    kept: u64,
    full: bool,
    every: u32,
    tl: &mut Tl,
    vis_new: &mut Vec<(u32, u32)>,
    base: usize,
) {
    for k in 0..items.len() {
        let dx = px[k] - vx;
        let dy = py[k] - vy;
        let d2 = dx * dx + dy * dy;
        if d2 > r2 {
            continue;
        }
        scan_candidate(items, gid, fl, bob, k, d2, v, was, kept, full, every, tl, vis_new, base);
    }
}

pub fn build_view(v: usize, view: &mut View, c: &FanCtx, tl: &mut Tl) {
    build_view_with(v, view, c, tl, survey_every());
}

/// `build_view` with an explicit survey interval (tests pin it to 4 so
/// near-tick behavior is exercised regardless of `TIDE_SURVEY_EVERY`).
pub(crate) fn build_view_with(v: usize, view: &mut View, c: &FanCtx, tl: &mut Tl, every: u32) {
    let n = c.alive.len();
    if tl.stamp.len() < n {
        tl.stamp.resize(n, 0);
    }
    tl.gen = tl.gen.wrapping_add(2);
    if tl.gen < 2 {
        tl.stamp.iter_mut().for_each(|s| *s = 0);
        tl.gen = 2;
    }
    let was = (tl.gen as u64) << 32;
    let kept = ((tl.gen + 1) as u64) << 32;
    tl.sends.clear();
    tl.enters.clear();
    tl.chat_from.clear();
    tl.bobs.clear();
    view.vis_new.clear();

    let (vx, vy) = (c.xs[v], c.ys[v]);
    let tick = c.tick;
    // Temporal-coherence survey (exp 0002): full ring every `survey_every()` ticks
    // (staggered by viewer slot), near ring only on the ticks between.
    let full = view.vis.is_empty() || every == 1 || tick.wrapping_add(v as u32) % every == 0;
    let kol = keep_r();
    let r_now = if full { kol } else { NEAR };
    for &(idx, id) in &view.vis {
        // Stamp only the entry matching the slot's current occupant: a
        // stale entry for a departed player (slot since reused, both
        // entries retained on near ticks) must not overwrite the live
        // player's stamp — it stays unstamped so the leave pass below
        // emits LEAVE for the stale id only.
        if c.ids[idx as usize] == id {
            tl.stamp[idx as usize] = was | id as u64;
        }
    }
    let (_, y0) = cell_xy(0.0, (vy - r_now).max(0.0));
    let (_, y1) = cell_xy(0.0, (vy + r_now).max(0.0));
    let g = c.grid;
    for gy in y0..=y1 {
        // nearest vertical distance from the viewer to this row of cells
        let (top, bot) = (gy as f32 * CELL, (gy + 1) as f32 * CELL);
        let dy = if vy < top { top - vy } else if vy > bot { vy - bot } else { 0.0 };
        if dy > r_now {
            continue;
        }
        let w = (r_now * r_now - dy * dy).sqrt() + 0.01;
        let (x0, _) = cell_xy((vx - w).max(0.0), 0.0);
        let (x1, _) = cell_xy((vx + w).max(0.0), 0.0);
        let row = gy * GRID;
        let r2now = r_now * r_now;
        // Per-cell scan via dirty-cell offsets: empty cells cost one
        // branch, occupied cells read payloads sequentially from
        // `cell_off[cell] .. +cell_len[cell]`.
        for cx in x0..=x1 {
            let cell = row + cx;
            let meta = &g.cells[cell];
            let len = meta.count(g.gen) as usize;
            if len == 0 {
                continue;
            }
            let a = meta.off as usize;
            let b = a + len;
            scan_row_scalar(
                &g.items[a..b],
                &g.px[a..b],
                &g.py[a..b],
                &g.gid[a..b],
                &g.fl[a..b],
                c.bob,
                vx,
                vy,
                r2now,
                v,
                was,
                kept,
                full,
                every,
                tl,
                &mut view.vis_new,
                a,
            );
        }
    }
    // Chat (Phase 2.1): deliver every speaker within AOI on the tick it
    // was sent (end_tick clears it), independent of the near-tick scan
    // radius. `chat_speakers` is empty when nobody chatted (0 ns then);
    // otherwise each speaker is checked once — no grid rescan.
    if !g.chat_speakers.is_empty() {
        // Speakers are sorted by cell; visit only speakers in cells
        // intersecting the AOI square (superset of the disc), per row
        // via binary search — cost is O(rows log S + candidates), not
        // O(viewers x speakers) on chat-heavy ticks.
        let (cx0, _) = cell_xy((vx - AOI).max(0.0), 0.0);
        let (cx1, _) = cell_xy((vx + AOI).max(0.0), 0.0);
        let (_, cy0) = cell_xy(0.0, (vy - AOI).max(0.0));
        let (_, cy1) = cell_xy(0.0, (vy + AOI).max(0.0));
        let speakers = &g.chat_speakers[..];
        for cy in cy0..=cy1 {
            let lo = (cy * GRID + cx0) as u32;
            let hi = (cy * GRID + cx1) as u32;
            let start = speakers.partition_point(|s| s.3 < lo);
            let end = speakers.partition_point(|s| s.3 <= hi);
            for &(q, sx, sy, _) in &speakers[start..end] {
                if q == v {
                    continue; // own chat appended below, as before
                }
                let dx = sx - vx;
                let dy = sy - vy;
                if dx * dx + dy * dy > AOI * AOI {
                    continue;
                }
                tl.chat_from.push(q as u32);
                // A speaker not already kept by the scan (outside the near
                // ring, or unseen) still needs enter/INFO handling and
                // visibility membership before its S_CHAT is emitted.
                let id = c.ids[q];
                if tl.stamp[q] != was | id as u64 && tl.stamp[q] != kept | id as u64 {
                    tl.enters.push(q as u32);
                    tl.sends.push(g.slot_to_grid[q]);
                    let b = c.bob[q];
                    if b != (0, 0) {
                        tl.bobs.push((id, b));
                    }
                    view.vis_new.push((q as u32, id));
                    tl.stamp[q] = kept | id as u64;
                }
        }
        }
    }
    if c.chat_idx[v] != NONE {
        tl.chat_from.push(v as u32);
    }

    let out = &mut view.out;
    for &q in &tl.enters {
        let q = q as usize;
        let a = begin(out, S_INFO);
        out.u32(c.ids[q]).str(&c.names[q]);
        end(out, a);
    }
    {
        // over UDP each STATE frame must fit in a datagram
        // (over UDP the packer splits STATE frames to fit datagrams)
        let (st, per) = if c.udp { (&mut view.unrel, STATE_MAX_RECORDS) } else { (&mut *out, STATE_MAX_RECORDS) };
        for chunk in tl.sends.chunks(per) {
            let a = begin(st, S_STATE);
            st.u32(tick).u16(chunk.len() as u16);
            for &k in chunk {
                st.extend_from_slice(&g.rec[k as usize]);
            }
            end(st, a);
        }
        // Tidepool extension: bobbers collected during the scan (exp 0011)
        for chunk in tl.bobs.chunks(BOBBERS_MAX) {
            let a = begin(st, S_BOBBERS);
            st.u32(tick).u16(chunk.len() as u16);
            for &(id, (bx, by)) in chunk {
                st.u32(id).i8(bx).i8(by);
            }
            end(st, a);
        }
    }
    // leaves: anything visible last tick that isn't kept. On near-only ticks the
    // far ring was not scanned, so far entries are retained until the next survey
    // (leaves may lag up to `every` ticks, within the contract's 4-tick allowance).
    let mut leaves_at = usize::MAX;
    if !full {
        for &(idx, id) in &view.vis {
            if tl.stamp[idx as usize] != kept | id as u64 {
                view.vis_new.push((idx, id));
            }
        }
    }
    let mut nleave = 0usize;
    for &(idx, id) in if full { &view.vis[..] } else { &[][..] } {
        let i = idx as usize;
        let still = tl.stamp[i] == kept | id as u64;
        if !still {
            if leaves_at == usize::MAX || nleave == if c.udp { LEAVE_UDP_IDS } else { LEAVE_MAX_IDS } {
                if leaves_at != usize::MAX {
                    patch_count(out, leaves_at, nleave);
                    end(out, leaves_at);
                }
                leaves_at = begin(out, S_LEAVE);
                out.u32(tick).u16(0);
                nleave = 0;
            }
            out.u32(id);
            nleave += 1;
        }
    }
    if leaves_at != usize::MAX {
        patch_count(out, leaves_at, nleave);
        end(out, leaves_at);
    }
    for &q in &tl.chat_from {
        let q = q as usize;
        let a = begin(out, S_CHAT);
        out.u32(c.ids[q]).str(&c.chats[c.chat_idx[q] as usize]);
        end(out, a);
    }
    let te = if c.udp { &mut view.unrel } else { &mut *out };
    let a = begin(te, S_TICK_END);
    te.u32(tick).u32(c.move_seq[v]).f32(vx).f32(vy).u8(c.states[v]).u8(c.layers[v]);
    end(te, a);
    std::mem::swap(&mut view.vis, &mut view.vis_new);
}

/// LEAVE count sits after the u16 len, u8 op and u32 tick.
#[inline]
fn patch_count(out: &mut [u8], at: usize, n: usize) {
    out[at + 7..at + 9].copy_from_slice(&(n as u16).to_le_bytes());
}
