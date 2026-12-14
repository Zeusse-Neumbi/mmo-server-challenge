use super::*;
use super::helpers::*;

impl Shard {
    pub(crate) fn on_tick_end(&mut self, slot: usize, p: &[u8], r: &mut Rd, now: Instant) -> bool {
        let (Some(tick), Some(seq), Some(x), Some(y), Some(_flags), Some(layer)) = (r.u32(), r.u32(), r.f32(), r.f32(), r.u8(), r.u8()) else {
            return self.violation(short(p, "TICK_END", "u32 tick, u32 lastMoveSeq, f32 x, f32 y, u8 flags, u8 layer = 18 bytes"));
        };
        let size = core().world.size as f32;
        let why = {
            let b = self.bots[slot].as_ref().unwrap();
            if b.have_tick && tick <= b.last_tick {
                Some(format!("TICK_END tick {tick} is not after the previous TICK_END's tick {}", b.last_tick))
            } else if b.have_tick && tick > b.last_tick + 200 {
                Some(format!("TICK_END tick {tick} jumps more than 200 ticks past the previous one ({})", b.last_tick))
            } else if !b.have_tick && tick < b.welcome_tick {
                Some(format!("first TICK_END tick {tick} is before the WELCOME tick {}", b.welcome_tick))
            } else if !b.have_tick && tick > b.welcome_tick + 200 {
                Some(format!("first TICK_END tick {tick} is more than 200 ticks after the WELCOME tick {}", b.welcome_tick))
            } else if seq > b.move_seq {
                Some(format!("TICK_END lastMoveSeq {seq} is higher than any MOVE seq this bot has sent ({})", b.move_seq))
            } else if !(0.0..=size).contains(&x) || !(0.0..=size).contains(&y) {
                Some(format!("TICK_END position ({x}, {y}) is outside the world 0..{size}"))
            } else {
                None
            }
        };
        if let Some(why) = why {
            return self.violation(why);
        }
        let nm = self.now_ms(now);
        let b = self.bots[slot].as_mut().unwrap();
        b.last_rx = now;
        // tick delivery latency relative to the best-observed schedule
        let est = nm - tick as f64 * 50.0;
        if tick >= b.est_rot + 600 {
            b.est_rot = tick;
            b.est_prev = b.est_cur;
            b.est_cur = f64::INFINITY;
        }
        b.est_cur = b.est_cur.min(est);
        self.m.tick_lat.add(nm - (b.est_cur.min(b.est_prev) + tick as f64 * 50.0));
        // input latency: MOVE sent -> first TICK_END acknowledging it (bot's own clock)
        while b.move_pend.front().is_some_and(|m| m.0 <= seq) {
            let (_, at) = b.move_pend.pop_front().unwrap();
            self.m.input_lat.add((now - at).as_secs_f64() * 1000.0);
        }
        self.m.inc(C::ticks);
        if b.have_tick && tick != b.last_tick + 1 {
            self.m.add(C::missed_ticks, (tick - b.last_tick - 1) as u64);
        }
        let map = &*self.cfg.nav.map;
        let consecutive = b.have_tick && tick == b.last_tick + 1;
        // layers: unchanged unless we asked (LAYER), and the switch was legal where we stood
        self.m.inc(C::layer_checks);
        if layer != b.layer {
            match b.layer_pend {
                Some(p) if p.layer == layer => {
                    b.layer_pend = None;
                    let legal = layer < MAX_LAYERS && (!consecutive || map.allowed_at(b.x, b.y, layer));
                    if p.probe {
                        self.m.inc(C::layer_probe_fail); // an illegal LAYER was applied
                        if p.want == 17 {
                            self.m.inc(C::lock_fail);
                        }
                        self.m.inc(C::layer_fail);
                    } else if !legal {
                        self.m.inc(C::layer_fail);
                    }
                }
                _ => self.m.inc(C::layer_fail), // a layer we never asked for
            }
        }
        b.layer = layer;
        // terrain: you can only ever stand on a cell that allows your layer
        self.m.inc(C::terrain_checks);
        if !map.allowed_at(x, y, layer) {
            self.m.inc(C::terrain_fail);
        }
        if (x, y) != (b.x, b.y) {
            b.moved_tick = tick;
        }
        // movement is exact: 5 units a tick in the acknowledged direction, clamped to the
        // world, sliding along or stopping at cells the map doesn't allow on this layer
        // (a LAYER is applied before that tick's movement, so this tick's layer counts)
        if consecutive {
            let (px, py) = (b.x, b.y);
            self.m.inc(C::move_checks);
            let bad = if seq == b.move_seq && b.prev_ack == b.move_seq {
                let (ex, ey) = step_terrain(map, px, py, b.dir.0, b.dir.1, layer);
                (x - ex).abs() > 0.01 || (y - ey).abs() > 0.01
            } else {
                // the direction changed this tick: just the speed limit
                let d = (((x - px) as f64).powi(2) + ((y - py) as f64).powi(2)).sqrt();
                d > core().step() + 0.01
            };
            if bad {
                self.m.inc(C::move_fail);
            }
            // a MOVE must be acknowledged within 10 ticks
            if seq != b.move_seq && tick > b.move_sent_tick + 10 {
                self.m.inc(C::move_ack_fail);
                b.move_sent_tick = tick; // count once per 10 ticks
            }
            self.m.inc(C::move_acks);
        }
        b.prev_ack = seq;
        b.x = x;
        b.y = y;
        b.last_tick = tick;
        b.have_tick = true;
        b.hist[(tick as usize) % HIST] = (tick, x, y);
        // the hotspot must be announced on join and within 2 s of every move
        let every = core().hotspot.every_ticks;
        let k = (tick / every) as u64;
        if tick % every >= 40 && tick >= b.welcome_tick + 40 && b.hotspot_k.is_none_or(|h| h < k) {
            self.m.inc(C::hotspot_missing);
            b.hotspot_k = Some(k); // count once per period
        }
        if tick % every == 40 {
            self.m.inc(C::hotspot_due);
        }
        if tick > self.max_tick {
            self.max_tick = tick;
        }
        true
    }
}
