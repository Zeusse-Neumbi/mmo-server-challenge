//! Sender-mode schema-v3 tail and human line (Bench v2 B6, #85).
//!
//! `--mode sender-send` drains through the production sender threads, so the
//! inline `send_calls`/`messages`/... fields still describe enqueue while these
//! describe the sender pool: busy/wake, bounded-queue high-water/backpressure,
//! and dropped blocks/bytes.

use super::fnum;
use crate::sender_bench::SenderSummary;

pub fn extra(s: Option<&SenderSummary>) -> String {
    let Some(s) = s else { return String::new() };
    let mut e = String::new();
    for (k, v) in [
        ("sender_busy_ms", fnum(s.busy_ms)),
        ("sender_wakeups", s.wakeups.to_string()),
        ("txq_queued_bytes_high_water", s.queued_bytes_high_water.to_string()),
        ("txq_queued_depth_final", s.queued_depth.to_string()),
        ("txq_backpressure_blocks", s.backpressure.to_string()),
        ("txq_dropped_blocks", s.dropped_blocks.to_string()),
        ("txq_dropped_bytes", s.dropped_bytes.to_string()),
        ("txq_enqueued_blocks", s.enqueued.to_string()),
        ("txq_dequeued_blocks", s.dequeued.to_string()),
    ] {
        e.push_str(&format!(",\"{k}\":{v}"));
    }
    e
}

pub fn human(s: Option<&SenderSummary>) -> Option<String> {
    let s = s?;
    Some(format!(
        "sender busy_ms {:.3} wakeups {}   txq high_water {} B depth {} backpressure {} dropped {} blocks/{} B enqueued {} dequeued {}",
        s.busy_ms, s.wakeups, s.queued_bytes_high_water, s.queued_depth, s.backpressure,
        s.dropped_blocks, s.dropped_bytes, s.enqueued, s.dequeued
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sender_fields_are_reported_only_when_present() {
        assert!(extra(None).is_empty() && human(None).is_none());
        let s = SenderSummary { busy_ms: 1.5, wakeups: 2, backpressure: 3, dropped_blocks: 4, ..Default::default() };
        assert!(extra(Some(&s)).contains("\"sender_wakeups\":2,\"txq_queued_bytes_high_water\":0") && extra(Some(&s)).contains("\"txq_backpressure_blocks\":3,\"txq_dropped_blocks\":4"));
        assert!(human(Some(&s)).unwrap().contains("backpressure 3 dropped 4 blocks"));
    }
}
