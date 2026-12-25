//! Production tick pacing decision (extracted from the `run` loop) so the
//! benchmark replays the exact absolute-deadline / late / rebase policy:
//! `next += TICK`; sleep if the deadline is ahead, else count late and rebase
//! once more than `rebase_ticks` behind.

use std::sync::OnceLock;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use super::types::{rebase_ticks, TICK};

pub const DEFAULT_PACE_MS: u32 = 0;
pub const PACE_MIN_BYTES: u64 = 256 * 1024;
pub const PACE_STEP_BYTES: u64 = 64 * 1024;
pub const PACE_MAX_WAIT_NS: u64 = 1_500_000;
pub const PACE_SLEEP_FLOOR_NS: u64 = 50_000;

/// Parse `TIDE_PACE_MS`: unset/unparsable -> default, clamp `0..=45` (0 disables).
pub fn parse_pace_ms(raw: Option<&str>) -> u32 {
    raw.and_then(|s| s.trim().parse().ok()).unwrap_or(DEFAULT_PACE_MS).min(45)
}

pub fn pace_ms() -> u32 {
    static V: OnceLock<u32> = OnceLock::new();
    *V.get_or_init(|| parse_pace_ms(std::env::var("TIDE_PACE_MS").ok().as_deref()))
}

/// Pure byte-paced wait: spread `sent_bytes` of an estimated `est_bytes`
/// tick over `pace_ms` from tick start; 0 = no sleep.
pub fn pace_wait_ns(elapsed_ns: u64, sent_bytes: u64, est_bytes: u64, pace_ms: u32) -> u64 {
    if pace_ms == 0 || est_bytes < PACE_MIN_BYTES || sent_bytes == 0 { return 0; }
    let budget_ns = (pace_ms as u64) * 1_000_000;
    if elapsed_ns >= budget_ns { return 0; }
    let target_ns = ((sent_bytes as u128).saturating_mul(budget_ns as u128) / (est_bytes as u128)).min(budget_ns as u128) as u64;
    if elapsed_ns >= target_ns { return 0; }
    let wait = (target_ns - elapsed_ns).min(PACE_MAX_WAIT_NS);
    if wait < PACE_SLEEP_FLOOR_NS { 0 } else { wait }
}

/// Per-tick TX pacer shared by fan-out workers (atomic sent counter).
pub struct TxPace {
    tick_start: Instant,
    est_bytes: u64,
    pace_ms: u32,
    sent_bytes: AtomicU64,
}

impl TxPace {
    pub fn new(tick_start: Instant, last_tick_bytes: u64, pace_ms: u32) -> Self {
        Self { tick_start, est_bytes: last_tick_bytes.saturating_mul(5) / 4, pace_ms, sent_bytes: AtomicU64::new(0) }
    }

    pub fn active(&self) -> bool { self.pace_ms > 0 }

    pub fn on_flush(&self, bytes: u64) {
        if self.pace_ms == 0 { return; }
        let sent = self.sent_bytes.fetch_add(bytes, Ordering::Relaxed) + bytes;
        let wait = pace_wait_ns(self.tick_start.elapsed().as_nanos() as u64, sent, self.est_bytes, self.pace_ms);
        if wait > 0 { std::thread::sleep(Duration::from_nanos(wait)); }
    }
}

/// Result of advancing the schedule at the end of one tick.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Pace {
    /// Deadline is in the future: sleep until it.
    OnTime { deadline: Instant },
    /// Deadline already passed: count late (and maybe rebase).
    Late { rebased: bool },
}

/// Absolute-deadline tick schedule with production late/rebase policy.
#[derive(Clone, Debug)]
pub struct TickPacer {
    next: Instant,
    tick: Duration,
    rebase_after: Duration,
    rebases: u64,
}

impl TickPacer {
    pub fn new(start: Instant, tick: Duration, rebase_ticks: u32) -> Self {
        Self { next: start, tick, rebase_after: tick * rebase_ticks.max(1), rebases: 0 }
    }

    /// Production schedule: 20 Hz `TICK` and the `TIDE_REBASE_TICKS` policy.
    pub fn production(start: Instant) -> Self {
        Self::new(start, TICK, rebase_ticks())
    }

    /// Advance one tick against the clock reading `now` (after tick work).
    pub fn advance(&mut self, now: Instant) -> Pace {
        self.next += self.tick;
        if self.next > now {
            Pace::OnTime { deadline: self.next }
        } else {
            let rebased = now - self.next > self.rebase_after;
            if rebased {
                self.next = now;
                self.rebases += 1;
            }
            Pace::Late { rebased }
        }
    }

    /// Rebase threshold in ticks (`TIDE_REBASE_TICKS`, default 20).
    pub fn rebase_ticks(&self) -> u32 { (self.rebase_after.as_nanos() / self.tick.as_nanos().max(1)) as u32 }
}

#[cfg(test)]
mod tests {
    use super::super::types::parse_rebase_ticks;
    use super::*;

    /// Replay work with sleep-to-deadline; returns (late, rebases, window late).
    fn simulate(work_ms: &[u64]) -> (u64, u64, Vec<u64>) {
        let start = Instant::now();
        let mut p = TickPacer::new(start, Duration::from_millis(50), 2);
        let (mut now, mut window_start_ms, mut late_in_window, mut windows) = (start, 0u128, 0u64, Vec::new());
        for &d in work_ms {
            now += Duration::from_millis(d);
            if (now - start).as_millis().saturating_sub(window_start_ms) >= 5000 {
                windows.push(late_in_window);
                (late_in_window, window_start_ms) = (0, (now - start).as_millis());
            }
            match p.advance(now) { Pace::OnTime { deadline } => now = deadline, Pace::Late { .. } => late_in_window += 1 }
        }
        if late_in_window > 0 { windows.push(late_in_window); }
        (windows.iter().sum(), p.rebases, windows)
    }

    #[test]
    fn production_vectors_unchanged() {
        for (w, late) in [(&[55, 46][..], 2), (&[40, 20, 15, 60], 1), (&[10, 60], 1)] { assert_eq!(simulate(w).0, late); }
        let mut d = vec![40u64; 99];
        d.push(60);
        assert_eq!(simulate(&d), (1, 0, vec![0, 1]), "[99x40,60] window order");
        let mut d = vec![40u64; 199];
        d.extend([60, 40]);
        assert_eq!(simulate(&d), (2, 0, vec![0, 1, 1]), "[100x40,99x40,60,40]");
    }

    #[test]
    fn rebase_resets_schedule_then_sleeps() {
        let start = Instant::now();
        let (mut p, now) = (TickPacer::new(start, Duration::from_millis(50), 2), start + Duration::from_millis(200));
        assert_eq!(p.advance(now), Pace::Late { rebased: true });
        assert_eq!(p.rebases, 1);
        assert_eq!(p.advance(now + Duration::from_millis(10)), Pace::OnTime { deadline: now + Duration::from_millis(50) });
        // A small overrun is late but does not rebase.
        let mut p = TickPacer::new(start, Duration::from_millis(50), 2);
        assert_eq!((p.advance(start + Duration::from_millis(55)), p.rebases), (Pace::Late { rebased: false }, 0));
    }

    #[test]
    fn rebase_ticks_defaults_to_twenty() {
        assert_eq!(parse_rebase_ticks(None), 20);
        assert_eq!(parse_rebase_ticks(Some("bad")), 20);
        assert_eq!(parse_rebase_ticks(Some("0")), 1);
        assert_eq!(parse_rebase_ticks(Some("5000")), 1000);
        assert_eq!(parse_rebase_ticks(Some("5")), 5);
        if std::env::var_os("TIDE_REBASE_TICKS").is_none() {
            assert_eq!(rebase_ticks(), 20);
            assert_eq!(TickPacer::production(Instant::now()).rebase_ticks(), 20);
        }
    }

    #[test]
    fn twenty_tick_threshold_rebases_only_after_twenty_late_ticks() {
        let start = Instant::now();
        let mut p = TickPacer::new(start, TICK, 20);
        assert_eq!(p.rebase_ticks(), 20);
        // Two consecutive ticks finishing 120 ms behind schedule: late, no rebase.
        assert_eq!(p.advance(start + Duration::from_millis(170)), Pace::Late { rebased: false });
        assert_eq!(p.advance(start + Duration::from_millis(220)), Pace::Late { rebased: false });
        assert_eq!(p.rebases, 0);
        // Exactly 20 ticks (1000 ms) behind: strict `>` means still no rebase.
        assert_eq!(p.advance(start + Duration::from_millis(1150)), Pace::Late { rebased: false });
        assert_eq!(p.rebases, 0);
        // Just over 1000 ms behind (21 ticks): rebase exactly once.
        assert_eq!(p.advance(start + Duration::from_millis(1201)), Pace::Late { rebased: true });
        assert_eq!(p.rebases, 1);
    }

    #[test]
    fn tx_pace_parse_and_wait() {
        assert_eq!(parse_pace_ms(None), 0);
        assert_eq!(parse_pace_ms(Some("bad")), 0);
        assert_eq!(parse_pace_ms(Some("0")), 0);
        assert_eq!(parse_pace_ms(Some("38")), 38);
        assert_eq!(parse_pace_ms(Some("46")), 45);
        let est = 1_000_000u64;
        assert_eq!(pace_wait_ns(0, 100_000, est, 0), 0, "disabled");
        assert_eq!(pace_wait_ns(0, 100_000, PACE_MIN_BYTES - 1, 38), 0, "below min");
        assert_eq!(pace_wait_ns(0, 0, est, 38), 0, "zero sent");
        assert_eq!(pace_wait_ns(38_000_000, 100_000, est, 38), 0, "elapsed >= budget");
        // sent=250k/1M -> target 9.5ms; elapsed 10ms is past it.
        assert_eq!(pace_wait_ns(10_000_000, 250_000, est, 38), 0, "elapsed >= target");
        assert_eq!(pace_wait_ns(0, 250_000, est, 38), PACE_MAX_WAIT_NS, "capped");
        assert_eq!(pace_wait_ns(9_490_000, 250_000, est, 38), 0, "sub-floor (10k < 50k)");
        // sent > est: target capped to budget 38ms -> wait capped at max.
        assert_eq!(pace_wait_ns(0, 2_000_000, est, 38), PACE_MAX_WAIT_NS, "sent>est capped to budget");
        assert_eq!(pace_wait_ns(37_000_000, 2_000_000, est, 38), 1_000_000, "within budget");
    }
}
