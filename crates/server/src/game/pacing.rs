//! Production tick pacing decision (extracted from the `run` loop) so the
//! benchmark replays the exact absolute-deadline / late / rebase policy:
//! `next += TICK`; sleep if the deadline is ahead, else count late and rebase
//! once more than `rebase_ticks` behind.

use std::time::{Duration, Instant};

use super::types::{rebase_ticks, TICK};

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
}
