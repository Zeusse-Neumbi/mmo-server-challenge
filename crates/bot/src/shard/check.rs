use super::*;

impl Shard {
    // ------------------------------------------------------------ cross-checks

    pub(crate) fn checks(&mut self) {
        // 0. how many hotspot chasers made it, sampled 1 s before each jump
        let every = core().hotspot.every_ticks;
        let k = (self.max_tick / every) as u64;
        if self.max_tick % every >= every - 20 && self.chase_sampled != k {
            self.chase_sampled = k;
            if let Some((hx, hy)) = self.spot(k) {
                let r = core().hotspot.radius as f32;
                for b in self.bots.iter().flatten() {
                    if b.welcomed && b.role == Role::Swarmer {
                        self.m.inc(C::chase_n);
                        let d2 = (b.x - hx).powi(2) + (b.y - hy).powi(2);
                        if d2 <= r * r {
                            self.m.inc(C::chase_in);
                        }
                        // chasers aim at spots spread over 1.5 radii (only 44% of that disc is inside r)
                        if d2 <= (1.5 * r + 6.0).powi(2) {
                            self.m.inc(C::chase_near);
                        }
                    }
                }
            }
        }
        // 1. positions and over-sharing on sampled STATE records
        let mut keep = Vec::new();
        let checks = std::mem::take(&mut self.pchecks);
        for (obs_slot, tid, tick, obs_id, x, y) in checks {
            let Some(o) = self.bots[obs_slot].as_ref().filter(|b| b.id == obs_id) else { continue };
            let Some(&ts) = self.by_id.get(&tid) else { continue };
            let Some(t) = self.bots[ts].as_ref() else { continue };
            match (o.hist_at(tick), t.hist_at(tick)) {
                (Some(op), Some(tp)) => {
                    self.m.inc(C::pos_checks);
                    if (tp.0 - x).abs() > 0.01 || (tp.1 - y).abs() > 0.01 {
                        self.m.inc(C::pos_fail);
                    }
                    self.m.inc(C::over_checks);
                    let d = ((op.0 - tp.0).powi(2) + (op.1 - tp.1).powi(2)).sqrt();
                    if d > 155.5 {
                        self.m.inc(C::over_fail);
                    }
                }
                _ => {
                    if self.max_tick < tick + 20 {
                        keep.push((obs_slot, tid, tick, obs_id, x, y));
                    }
                }
            }
        }
        self.pchecks = keep;

        // 2. visibility: sample observers at a tick everyone has finished
        let e_max = self.max_tick.saturating_sub(8);
        if self.vis_cursor == 0 {
            self.vis_cursor = e_max;
        }
        let mut evals = 0;
        while self.vis_cursor < e_max && evals < 4 {
            self.vis_cursor += 1;
            evals += 1;
            self.visibility_at(self.vis_cursor);
        }
        if e_max > self.vis_cursor + 40 {
            self.vis_cursor = e_max; // fell behind; skip ahead
        }
    }

    pub(crate) fn visibility_at(&mut self, e: u32) {
        // own bots with a stable history at e-4..=e
        let mut pts: Vec<(usize, f32, f32)> = Vec::new();
        for (slot, b) in self.bots.iter().enumerate() {
            let Some(b) = b else { continue };
            if !b.welcomed || b.welcome_tick + 20 > e {
                continue;
            }
            if (0..5).all(|k| b.hist_at(e - k).is_some()) {
                let p = b.hist_at(e).unwrap();
                pts.push((slot, p.0, p.1));
            }
        }
        if pts.len() < 2 {
            return;
        }
        let mut cells: HashMap<(i32, i32), Vec<usize>> = HashMap::new();
        for (i, &(_, x, y)) in pts.iter().enumerate() {
            cells.entry(((x / 150.0) as i32, (y / 150.0) as i32)).or_default().push(i);
        }
        let samples = 24.min(pts.len());
        for _ in 0..samples {
            let oi = self.rng.below(pts.len() as u32) as usize;
            let (os, ox, oy) = pts[oi];
            let (cx, cy) = ((ox / 150.0) as i32, (oy / 150.0) as i32);
            for gx in cx - 1..=cx + 1 {
                for gy in cy - 1..=cy + 1 {
                    let Some(list) = cells.get(&(gx, gy)) else { continue };
                    for &ti in list {
                        if ti == oi {
                            continue;
                        }
                        let (ts, _, _) = pts[ti];
                        let o = self.bots[os].as_ref().unwrap();
                        let t = self.bots[ts].as_ref().unwrap();
                        let mut ds = [0f32; 5];
                        for k in 0..5u32 {
                            let a = o.hist_at(e - k).unwrap();
                            let bb = t.hist_at(e - k).unwrap();
                            ds[k as usize] = ((a.0 - bb.0).powi(2) + (a.1 - bb.1).powi(2)).sqrt();
                        }
                        if ds.iter().any(|&d| d > 148.0) {
                            continue;
                        }
                        let s = o.seen.get(&t.id).copied().unwrap_or_default();
                        let got = |tick: u32| tick <= s.base && s.base - tick < 64 && (s.mask >> (s.base - tick)) & 1 == 1;
                        if ds[0] <= 49.0 {
                            self.m.inc(C::vis_near);
                            if !got(e) {
                                self.m.inc(C::vis_near_fail);
                            }
                        } else {
                            self.m.inc(C::vis_far);
                            if !(0..4).any(|k| got(e - k)) {
                                self.m.inc(C::vis_far_fail);
                            }
                        }
                    }
                }
            }
        }
    }
}
