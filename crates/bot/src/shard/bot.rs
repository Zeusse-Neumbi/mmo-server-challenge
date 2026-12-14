use super::*;

impl Bot {
    pub(crate) fn send(&mut self, m: &CMsg) {
        put_client(&mut self.wbuf, m);
    }
    /// Stopped, and the server has acknowledged it: our position is final.
    pub(crate) fn stopped(&self) -> bool {
        self.have_tick && self.dir == (0.0, 0.0) && self.prev_ack == self.move_seq
    }
    /// Heading somewhere for 10+ ticks without moving.
    pub(crate) fn stuck(&self) -> bool {
        self.dir != (0.0, 0.0) && self.prev_ack == self.move_seq && self.last_tick >= self.moved_tick + 10
    }
    pub(crate) fn send_layer(&mut self, layer: u8, probe: bool, now: Instant) {
        self.send_layer_want(layer, probe, 0, now);
    }
    pub(crate) fn send_layer_want(&mut self, layer: u8, probe: bool, want: u8, now: Instant) {
        self.layer_seq += 1;
        let seq = self.layer_seq;
        self.layer_pend = Some(LayerReq { layer, tick: self.last_tick, at: now, probe, want });
        self.send(&CMsg::Layer { seq, layer });
    }
    /// Follow flow field `f` one think. Returns true on arrival (within `slack` cells).
    pub(crate) fn follow(&mut self, nav: &Nav, f: &Field, slack: u16, now: Instant) -> bool {
        if let Some(p) = self.layer_pend {
            if !p.probe {
                // waiting for our layer switch; resend if it hasn't happened in 10 ticks
                self.set_dir(0.0, 0.0);
                if self.last_tick > p.tick + 10 && self.stopped() {
                    self.send_layer(p.layer, false, now);
                }
                return false;
            }
        }
        let replan = match self.goal {
            None => true,
            Some((gx, gy)) => (gx - self.x).powi(2) + (gy - self.y).powi(2) < 36.0 || self.stuck(),
        };
        if replan {
            self.goal = None;
            match nav.plan(f, self.x, self.y, self.layer, slack) {
                Step::Arrived | Step::Lost => return true,
                Step::Switch(l) => {
                    self.set_dir(0.0, 0.0);
                    if self.stopped() && self.layer_pend.is_none() {
                        self.send_layer(l, false, now);
                    }
                    return false;
                }
                Step::Goto(gx, gy) => self.goal = Some((gx, gy)),
            }
        }
        if let Some((gx, gy)) = self.goal {
            self.set_dir(gx - self.x, gy - self.y);
        }
        false
    }
    /// Head in direction (dx, dy); only sends a MOVE when it really changes.
    pub(crate) fn set_dir(&mut self, dx: f32, dy: f32) {
        let d = unit_dir(dx, dy);
        let changed = (d.0 - self.dir.0).abs() > 0.03 || (d.1 - self.dir.1).abs() > 0.03 || (d == (0.0, 0.0)) != (self.dir == (0.0, 0.0));
        if changed {
            // predict with exactly what the server will use: its own normalization of what we send
            self.dir = unit_dir(d.0, d.1);
            self.move_seq += 1;
            self.move_sent_tick = self.last_tick;
            self.moved_tick = self.last_tick;
            if self.move_pend.len() >= 8 {
                self.move_pend.pop_front();
            }
            self.move_pend.push_back((self.move_seq, Instant::now()));
            let seq = self.move_seq;
            self.send(&CMsg::Move { seq, dx: d.0, dy: d.1 });
        }
    }
    pub(crate) fn hist_at(&self, t: u32) -> Option<(f32, f32)> {
        let h = self.hist[(t as usize) % HIST];
        if h.0 == t && self.have_tick {
            Some((h.1, h.2))
        } else {
            None
        }
    }
}
