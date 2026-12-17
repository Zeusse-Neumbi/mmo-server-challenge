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
    late: u64,
    rebases: u64,
}

impl TickPacer {
    pub fn new(start: Instant, tick: Duration, rebase_ticks: u32) -> Self {
        Self { next: start, tick, rebase_after: tick * rebase_ticks.max(1), late: 0, rebases: 0 }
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
            self.late += 1;
            let rebased = now - self.next > self.rebase_after;
            if rebased {
                self.next = now;
                self.rebases += 1;
            }
            Pace::Late { rebased }
        }
    }

    pub fn late(&self) -> u64 { self.late }
    pub fn rebases(&self) -> u64 { self.rebases }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Replay work durations through the pacer, applying the "sleep advances
    /// the clock to the deadline" rule the production loop gets from the OS.
    /// Returns (late, rebases, per-window late ticks).
    fn simulate(work_ms: &[u64]) -> (u64, u64, Vec<u64>) {
        let start = Instant::now();
        let mut p = TickPacer::new(start, Duration::from_millis(50), 2);
        let (mut now, mut window_start_ms, mut late_in_window) = (start, 0u128, 0u64);
        let mut windows = Vec::new();
        for &d in work_ms {
            now += Duration::from_millis(d);
            if (now - start).as_millis().saturating_sub(window_start_ms) >= 5000 {
                windows.push(late_in_window);
                (late_in_window, window_start_ms) = (0, (now - start).as_millis());
            }
            match p.advance(now) {
                Pace::OnTime { deadline } => now = deadline,
                Pace::Late { .. } => late_in_window += 1,
            }
        }
        if late_in_window > 0 { windows.push(late_in_window); }
        (p.late(), p.rebases(), windows)
    }

    #[test]
    fn production_vectors_unchanged() {
        assert_eq!(simulate(&[55, 46]).0, 2);
        assert_eq!(simulate(&[40, 20, 15, 60]).0, 1);
        assert_eq!(simulate(&[10, 60]).0, 1);
        let mut d = vec![40u64; 99];
        d.push(60);
        assert_eq!(simulate(&d), (1, 0, vec![0, 1]), "[99x40,60] window order");
        let mut d = vec![40u64; 100];
        d.extend(vec![40u64; 99]);
        d.extend([60, 40]);
        assert_eq!(simulate(&d), (2, 0, vec![0, 1, 1]), "[100x40,99x40,60,40]");
    }

    #[test]
    fn rebase_resets_schedule_then_sleeps() {
        let start = Instant::now();
        let mut p = TickPacer::new(start, Duration::from_millis(50), 2);
        let now = start + Duration::from_millis(200);
        assert_eq!(p.advance(now), Pace::Late { rebased: true });
        assert_eq!(p.rebases(), 1);
        let after = now + Duration::from_millis(10);
        assert_eq!(p.advance(after), Pace::OnTime { deadline: now + Duration::from_millis(50) });
        // A small overrun is late but does not rebase.
        let mut p = TickPacer::new(start, Duration::from_millis(50), 2);
        assert_eq!(p.advance(start + Duration::from_millis(55)), Pace::Late { rebased: false });
        assert_eq!(p.rebases(), 0);
    }
}
