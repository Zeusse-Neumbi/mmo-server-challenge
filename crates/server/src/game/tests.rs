//! Unit tests for the Phase 2.2 dirty-cell grid, the Phase 2.3
//! zero-set `prev4` AOI (chat path), and grid generation wrap.
//! The full O(N^2) visibility oracle lives in `oracle_tests.rs`.

use super::aoi::build_view;
use super::types::*;
use crate::net::{ConnShared, Outbox, Peer};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use tide::map::TerrainMap;
use tide::proto::{for_each_frame, S_CHAT, S_INFO};

fn peer() -> Peer {
    Peer::Tcp(Arc::new(ConnShared { out: Mutex::new(Outbox::default()), kill: AtomicBool::new(false) }))
}

fn world_with(n: usize) -> (World, Vec<usize>) {
    let mut w = World::new_seeded(1, TerrainMap::open());
    let mut slots = Vec::new();
    for i in 0..n {
        let slot = w.alive.len();
        w.add_player(1000 + i as u32, peer(), &format!("p{i}"));
        slots.push(slot);
    }
    (w, slots)
}

fn ctx_of<'a>(w: &'a World, bcast: &'a Arc<Vec<u8>>) -> FanCtx<'a> {
    FanCtx {
        tick: w.tick, alive: &w.alive, ids: &w.ids, xs: &w.xs, ys: &w.ys, states: &w.states,
        layers: &w.layers, move_seq: &w.move_seq, names: &w.names, chat_idx: &w.chat_idx,
        chats: &w.chats, bob: &w.bob, grid: &w.grid, bcast, udp: false,
        hist_x: &w.hist_x, hist_y: &w.hist_y, hist_id: &w.hist_id, join_tick: &w.join_tick,
        dead_ring: &w.dead_ring, chat_ring: &w.chat_ring,
    }
}

#[test]
fn dirty_grid_counts_and_contiguous_rec() {
    let (mut w, s) = world_with(3);
    w.xs[s[0]] = 5000.0;
    w.ys[s[0]] = 5000.0;
    w.xs[s[1]] = 5010.0; // same 25u cell as s[0]
    w.ys[s[1]] = 5010.0;
    w.xs[s[2]] = 8000.0;
    w.ys[s[2]] = 8000.0;
    w.bob[s[1]] = (3, -2);
    w.encode_and_grid();
    let g = &w.grid;
    assert_eq!(g.dirty.len(), 2, "two occupied cells");
    assert_eq!(g.dirty.iter().map(|&c| g.cells[c as usize].count(g.gen)).sum::<u32>(), 3);
    assert_eq!(g.items.len(), 3);
    assert_eq!(g.active_bobbers, 1);
    for k in 0..g.items.len() {
        let q = g.items[k] as usize;
        assert_eq!(&g.rec[k][0..4], &w.ids[q].to_le_bytes(), "rec[k] is grid-order for slot {q}");
        assert_eq!(g.slot_to_grid[q] as usize, k);
        assert_eq!(g.gid[k], w.ids[q]);
    }
    // Bobber flag rides only the casting player, chat list is empty.
    let bob_k = g.slot_to_grid[s[1]] as usize;
    assert_ne!(g.fl[bob_k] & FL_BOB, 0);
    assert!(g.chat_speakers.is_empty());

    // Move s[1] far away: next tick's dirty set must drop the old cell
    // count to s[0] alone (cleared via dirty, not a 160k zeroing).
    w.xs[s[1]] = 9000.0;
    w.ys[s[1]] = 9000.0;
    w.encode_and_grid();
    let g = &w.grid;
    assert_eq!(g.dirty.iter().map(|&c| g.cells[c as usize].count(g.gen)).sum::<u32>(), 3);
    assert_eq!(g.dirty.len(), 3);
}

#[test]
fn chat_speaker_delivered_on_near_tick() {
    let (mut w, s) = world_with(2);
    let (v, q) = (s[0], s[1]);
    w.xs[v] = 5000.0;
    w.ys[v] = 5000.0;
    w.xs[q] = 5120.0; // 120u away: inside AOI, outside NEAR
    w.ys[q] = 5000.0;
    let bcast = Arc::new(Vec::new());
    let mut tl = Tl::default();
    w.tick = 0;
    w.encode_and_grid();
    {
        // Take the view out so the context can borrow the rest of the
        // world immutably without a raw-pointer workaround.
        let mut view = std::mem::take(&mut w.views[v]);
        let ctx = ctx_of(&w, &bcast);
        assert_eq!(view.last_survey_tick, NONE, "fresh viewer has not surveyed");
        build_view(v, &mut view, &ctx, &mut tl);
        assert_eq!(view.last_survey_tick, 0, "first tick is a full survey");
        assert_eq!(tl.enters, vec![q as u32], "first survey introduces the speaker");
        w.views[v] = view;
    }
    w.end_tick(); // tick 1; v's phase is 0, so tick 1 is a near tick
    w.chats.push("hello".to_string());
    w.chat_idx[q] = 0;
    w.encode_and_grid();
    assert_eq!(w.grid.chat_speakers.len(), 1);
    assert_eq!(w.grid.chat_speakers[0].0, q);
    {
        let mut view = std::mem::take(&mut w.views[v]);
        let ctx = ctx_of(&w, &bcast);
        build_view(v, &mut view, &ctx, &mut tl);
        assert!(tl.enters.is_empty(), "speaker already known: no duplicate INFO, got {:?}", tl.enters);
        let mut saw_chat = false;
        let mut saw_info = false;
        let _ = for_each_frame(&view.out, |op, _| {
            if op == S_CHAT {
                saw_chat = true;
            }
            if op == S_INFO {
                saw_info = true;
            }
            true
        });
        assert!(saw_chat, "chat delivered on the near tick inside AOI, got out={:?}", view.out);
        assert!(!saw_info, "no spurious INFO on the near tick");
        assert_eq!(view.last_survey_tick, 0, "near tick does not move the survey");
    }
}

#[test]
fn gen_wrap_restarts_at_one_and_counts_both_cells() {
    let (mut w, s) = world_with(2);
    w.xs[s[0]] = 5000.0;
    w.ys[s[0]] = 5000.0;
    w.xs[s[1]] = 8000.0;
    w.ys[s[1]] = 8000.0;
    // Next encode wraps gen MAX -> 0 -> restarted at 1 after the fill;
    // gen 0 must stay reserved for empty cells or first-touch dirty
    // detection never fires and both players scatter to index 0.
    w.grid.gen = u32::MAX;
    w.encode_and_grid();
    let g = &w.grid;
    assert_eq!(g.gen, 1);
    assert_eq!(g.dirty.len(), 2, "both occupied cells are dirty after wrap");
    assert_eq!(g.dirty.iter().map(|&c| g.cells[c as usize].count(g.gen)).sum::<u32>(), 2);
    let mut ids: Vec<u32> = g.items.iter().map(|&q| g.gid[q as usize]).collect();
    ids.sort_unstable();
    let mut want = vec![w.ids[s[0]], w.ids[s[1]]];
    want.sort_unstable();
    assert_eq!(ids, want, "both players present exactly once in grid order");
}
