use super::*;

impl Shard {
    // ------------------------------------------------------------ behavior

    pub(crate) fn think(&mut self, slot: usize, now: Instant) {
        let every = core().hotspot.every_ticks;
        let k = (self.max_tick / every) as u64;
        let spot = self.spot(k).unwrap_or(self.spots[0]);
        let Some(b) = self.bots[slot].as_mut() else { return };
        if !b.welcomed || !b.have_tick {
            if !b.login_counted && now - b.hello_at > Duration::from_secs(2) {
                b.login_counted = true;
                self.m.inc(C::login_timeouts);
            }
            if now - b.hello_at > Duration::from_secs(5) && (!b.welcomed || now - b.last_rx > Duration::from_secs(1)) {
                self.drop_bot(slot, true);
            }
            return;
        }
        // a connection that stops getting ticks counts as missed ticks, then a drop
        if now - b.last_rx > Duration::from_secs(1) {
            self.m.inc(C::stalls);
            self.m.add(C::missed_ticks, 20);
            self.drop_bot(slot, true);
            return;
        }
        // USEs that never got an answer
        while b.use_pend.front().is_some_and(|u| now - u.at > REPLY) {
            let u = b.use_pend.pop_front().unwrap();
            if b.use_expired.len() >= 32 {
                b.use_expired.pop_front();
            }
            b.use_expired.push_back(u.seq);
            if u.probe {
                self.m.inc(C::probe_fail);
            } else {
                self.m.inc(C::use_noreply);
            }
        }

        // USE, and now and then a deliberate too-early one
        if b.use_pend.is_empty() {
            if now >= b.probe_at && b.last_result.is_some_and(|t| now - t < Duration::from_millis(150)) {
                b.probe_at = now + Duration::from_secs_f64(30.0 + 60.0 * b.rng.f64());
                b.use_seq += 1;
                let seq = b.use_seq;
                b.use_pend.push_back(PendingUse { seq, at: now, tick: b.last_tick, probe: true });
                b.send(&CMsg::Use { seq });
                self.m.inc(C::probes);
            } else if now >= b.next_use {
                b.use_seq += 1;
                let seq = b.use_seq;
                b.use_pend.push_back(PendingUse { seq, at: now, tick: b.last_tick, probe: false });
                b.send(&CMsg::Use { seq });
                b.next_use = now + Duration::from_secs(30); // until the RESULT says otherwise
            }
        }

        // a LAYER probe nobody answered, or a legal one that's taking too long
        if let Some(p) = b.layer_pend {
            if p.probe && now - p.at > REPLY {
                b.layer_pend = None;
                self.m.inc(C::layer_probe_fail);
                if p.want == 17 {
                    self.m.inc(C::lock_fail);
                }
            }
        }
        // now and then a deliberately illegal LAYER: one this cell doesn't allow
        // (or >= 4) must get REJECT 16; a locked one the cell allows, REJECT 17
        if now >= b.layer_probe_at && b.layer_pend.is_none() && b.stopped() {
            b.layer_probe_at = now + Duration::from_secs_f64(30.0 + 60.0 * b.rng.f64());
            let full = &*self.cfg.nav.full;
            let cell = TerrainMap::cell_of(b.x, b.y);
            let bad: Vec<u8> = (0..MAX_LAYERS).filter(|&l| !full.allowed(cell, l)).collect();
            let locked: Vec<u8> = (0..MAX_LAYERS).filter(|&l| full.allowed(cell, l) && !full.is_free(l)).collect();
            let force = std::mem::take(&mut b.lock_ready);
            if !locked.is_empty() && (bad.is_empty() || force || b.rng.below(2) == 0) {
                let l = locked[b.rng.below(locked.len() as u32) as usize];
                b.send_layer_want(l, true, 17, now);
                self.m.inc(C::lock_probes);
            } else {
                let l = if bad.is_empty() { MAX_LAYERS + b.rng.below(4) as u8 } else { bad[b.rng.below(bad.len() as u32) as usize] };
                b.send_layer_want(l, true, 16, now);
            }
            self.m.inc(C::layer_probes);
        }

        // where to go
        if now < b.pause_until {
            b.set_dir(0.0, 0.0);
            return;
        }
        let nav = self.cfg.nav.clone();
        let size = core().world.size as f32;
        match b.role {
            Role::Wanderer if b.lock_tester && nav.lock.is_some() => {
                // walk to the nearest cell that allows a locked layer, then ask for it
                // there (the probe above picks the locked layer on such a cell)
                if b.follow(&nav, nav.lock.as_ref().unwrap(), 0, now) {
                    b.set_dir(0.0, 0.0);
                    if b.stopped() && b.layer_pend.is_none() {
                        b.lock_tester = false;
                        b.lock_ready = true;
                        b.layer_probe_at = now;
                    }
                }
            }
            Role::Wanderer => {
                // follow one of the shared waypoint fields; pick the nearest of 4 random ones
                if b.wp == usize::MAX {
                    let cell = TerrainMap::cell_of(b.x, b.y);
                    let mut best = (FAR, usize::MAX);
                    for _ in 0..4 {
                        let i = b.rng.below(nav.waypoints.len() as u32) as usize;
                        let d = nav.waypoints[i].1.get(cell, b.layer);
                        if d > 8 && d < best.0 {
                            best = (d, i);
                        }
                    }
                    if best.1 == usize::MAX {
                        b.pause_until = now + Duration::from_secs_f64(b.rng.f64() * 2.0);
                        return;
                    }
                    b.wp = best.1;
                    b.slack = b.rng.below(8) as u16;
                    b.goal = None;
                }
                let wp = b.wp;
                if b.follow(&nav, &nav.waypoints[wp].1, b.slack, now) {
                    b.set_dir(0.0, 0.0);
                    b.wp = usize::MAX;
                    b.goal = None;
                    b.pause_until = now + Duration::from_secs_f64(b.rng.f64() * 5.0);
                }
            }
            Role::Swarmer => {
                // crowd the hotspot: follow this period's field into the circle, then
                // head for a personal spot within 1.5 radii (where bots stood before terrain)
                if b.hot_k != k {
                    b.hot_k = k;
                    b.goal = None;
                    b.target = None;
                }
                let Some(f) = nav.hotspot_field(k) else {
                    b.set_dir(0.0, 0.0); // its field is being made (a few ms)
                    return;
                };
                if let Some((tx, ty)) = b.target {
                    if (tx - b.x).powi(2) + (ty - b.y).powi(2) < 36.0 {
                        b.set_dir(0.0, 0.0);
                    } else if b.stuck() {
                        b.target = None;
                        b.set_dir(0.0, 0.0);
                    } else {
                        b.set_dir(tx - b.x, ty - b.y);
                    }
                } else if b.follow(&nav, &f, 0, now) {
                    let r = core().hotspot.radius as f32;
                    let mut pick = (b.x, b.y);
                    for _ in 0..8 {
                        let a = b.rng.f64() as f32 * std::f32::consts::TAU;
                        let d = b.rng.f64().sqrt() as f32 * 1.5 * r;
                        let (tx, ty) = ((spot.0 + a.cos() * d).clamp(0.0, size), (spot.1 + a.sin() * d).clamp(0.0, size));
                        if nav.map.line_clear(b.x, b.y, tx, ty, b.layer) {
                            pick = (tx, ty);
                            break;
                        }
                    }
                    b.target = Some(pick);
                    b.goal = None;
                }
            }
            Role::User => {
                if b.target.is_none() && b.rng.f64() < 0.002 {
                    let a = b.rng.f64() as f32 * std::f32::consts::TAU;
                    let d = 30.0 + b.rng.f64() as f32 * 120.0;
                    b.target = Some(((b.x + a.cos() * d).clamp(50.0, size - 50.0), (b.y + a.sin() * d).clamp(50.0, size - 50.0)));
                }
                match b.target {
                    Some((tx, ty)) => {
                        let (dx, dy) = (tx - b.x, ty - b.y);
                        // arrived, or walked into terrain this layer can't cross
                        if dx * dx + dy * dy < 36.0 || b.stuck() {
                            b.set_dir(0.0, 0.0);
                            b.target = None;
                            b.pause_until = now + Duration::from_secs_f64(b.rng.f64() * 5.0);
                        } else {
                            b.set_dir(dx, dy);
                        }
                    }
                    None => b.set_dir(0.0, 0.0),
                }
            }
        }
    }
}
