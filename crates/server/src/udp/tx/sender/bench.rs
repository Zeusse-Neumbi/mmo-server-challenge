//! Bench-only sender send totals (Bench v2 B6, #85).
//!
//! The sender threads call `send_batch` directly, so the inline `BenchSend`
//! counters never see their kernel sends. These totals mirror the same fields
//! so `bench_v2 --mode sender-send` can report real calls/messages/segments and
//! attempted/sent/dropped bytes instead of zeros. Compiled only with
//! `--features bench`.

use super::{SenderCounters, POOL};
use std::sync::atomic::Ordering;

/// Kernel-send totals from the sender threads, mirroring `BenchSend`:
/// `messages` is one packed client tick (a TxBlock), `segments` the attempted
/// datagrams, and `attempted`/`sent` are UDP payload bytes.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct SenderSend {
    pub calls: u64,
    pub messages: u64,
    pub segments: u64,
    pub attempted: u64,
    pub sent: u64,
    pub dropped: u64,
}

impl SenderSend {
    pub fn delta(self, before: Self) -> Self {
        SenderSend {
            calls: self.calls.saturating_sub(before.calls),
            messages: self.messages.saturating_sub(before.messages),
            segments: self.segments.saturating_sub(before.segments),
            attempted: self.attempted.saturating_sub(before.attempted),
            sent: self.sent.saturating_sub(before.sent),
            dropped: self.dropped.saturating_sub(before.dropped),
        }
    }
}

impl SenderCounters {
    pub(super) fn record_send(&self, calls: usize, messages: usize, segments: usize, attempted: usize, sent: usize, dropped: usize) {
        self.calls.fetch_add(calls as u64, Ordering::Relaxed);
        self.messages.fetch_add(messages as u64, Ordering::Relaxed);
        self.segments.fetch_add(segments as u64, Ordering::Relaxed);
        self.attempted.fetch_add(attempted as u64, Ordering::Relaxed);
        self.sent.fetch_add(sent as u64, Ordering::Relaxed);
        self.dropped.fetch_add(dropped as u64, Ordering::Relaxed);
    }
}

/// Snapshot the sender-thread send totals (0 before start).
pub fn sender_send() -> SenderSend {
    POOL.get()
        .map(|p| {
            let c = &p.counters;
            SenderSend {
                calls: c.calls.load(Ordering::Relaxed),
                messages: c.messages.load(Ordering::Relaxed),
                segments: c.segments.load(Ordering::Relaxed),
                attempted: c.attempted.load(Ordering::Relaxed),
                sent: c.sent.load(Ordering::Relaxed),
                dropped: c.dropped.load(Ordering::Relaxed),
            }
        })
        .unwrap_or_default()
}
