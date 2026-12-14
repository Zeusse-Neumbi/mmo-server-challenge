use super::*;
use super::helpers::*;

impl Shard {
    // ------------------------------------------------------------ server messages

    pub(crate) fn handle(&mut self, slot: usize, op: u8, p: &[u8], now: Instant) -> bool {
        let mut r = Rd::new(p);
        let welcomed = self.bots[slot].as_ref().unwrap().welcomed;
        if !welcomed && op != S_WELCOME && op < EXT_FIRST {
            return self.violation(format!("{} before WELCOME (WELCOME must be the first core frame to a new player)", op_name(op)));
        }
        let size = core().world.size as f32;
        match op {
            S_WELCOME => {
                let (Some(id), Some(tick), Some(x), Some(y), Some(_name)) = (r.u32(), r.u32(), r.f32(), r.f32(), r.str()) else {
                    return self.violation(short(p, "WELCOME", "u32 playerId, u32 tick, f32 x, f32 y, str name"));
                };
                let max_tick = self.max_tick;
                let why = if welcomed {
                    Some("a second WELCOME on the same connection".to_string())
                } else if id == 0 {
                    Some("WELCOME playerId 0 (ids must be non-zero)".to_string())
                } else if self.by_id.contains_key(&id) || self.cfg.ids.lock().unwrap().contains(&id) {
                    Some(format!("WELCOME playerId {id} is already the id of another connected player (ids must be unique across all ports)"))
                } else if tick >= 1 << 31 {
                    Some(format!("WELCOME tick {tick} is not a plausible tick number (ticks count from 0 at server start)"))
                } else if max_tick > 0 && (tick as i64 - max_tick as i64).abs() > 40 {
                    Some(format!("WELCOME tick {tick} is more than 40 ticks from the newest tick other players see ({max_tick}); every port must share one tick counter"))
                } else if !(0.0..=size).contains(&x) || !(0.0..=size).contains(&y) {
                    Some(format!("WELCOME position ({x}, {y}) is outside the world 0..{size}"))
                } else {
                    None
                };
                if let Some(why) = why {
                    return self.violation(why);
                }
                self.cfg.ids.lock().unwrap().insert(id);
                let b = self.bots[slot].as_mut().unwrap();
                let lat = (now - b.hello_at).as_secs_f64() * 1000.0;
                b.id = id;
                b.welcomed = true;
                b.welcomed_at = now;
                b.welcome_tick = tick;
                b.last_rx = now;
                b.x = x;
                b.y = y;
                b.layer = 0;
                // everyone starts on layer 0, on a cell that allows it
                self.m.inc(C::terrain_checks);
                if !self.cfg.nav.map.allowed_at(x, y, 0) {
                    self.m.inc(C::terrain_fail);
                }
                let b = self.bots[slot].as_mut().unwrap();
                if !b.login_counted {
                    b.login_counted = true;
                    self.m.inc(C::logins);
                    self.m.login_lat.add(lat);
                }
                self.by_id.insert(id, slot);
            }
            S_STATE => {
                let (Some(tick), Some(n)) = (r.u32(), r.u16()) else { return self.violation(short(p, "STATE", "u32 tick, u16 n, ...")) };
                let rest = r.rest();
                if rest.len() != n as usize * STATE_RECORD {
                    return self.violation(format!(
                        "STATE tick {tick} says n = {n} records ({} bytes) but has {} bytes after the 6-byte header (each record is {STATE_RECORD} bytes: u32 id, f32 x, f32 y, u8 flags)",
                        n as usize * STATE_RECORD,
                        rest.len()
                    ));
                }
                let b = self.bots[slot].as_ref().unwrap();
                // a record only counts if it arrives before its tick is closed
                if b.have_tick && tick != b.last_tick + 1 {
                    return true;
                }
                let obs_id = b.id;
                for rec in rest.chunks_exact(STATE_RECORD) {
                    let id = u32::from_le_bytes(rec[0..4].try_into().unwrap());
                    if !self.by_id.contains_key(&id) {
                        continue;
                    }
                    let x = f32::from_le_bytes(rec[4..8].try_into().unwrap());
                    let y = f32::from_le_bytes(rec[8..12].try_into().unwrap());
                    let b = self.bots[slot].as_mut().unwrap();
                    let s = b.seen.entry(id).or_default();
                    if tick >= s.base {
                        let sh = tick - s.base;
                        s.mask = if sh >= 64 { 0 } else { s.mask << sh };
                        s.base = tick;
                        s.mask |= 1;
                    } else if s.base - tick < 64 {
                        s.mask |= 1 << (s.base - tick);
                    }
                    self.rec_counter = self.rec_counter.wrapping_add(1);
                    if self.rec_counter % 8 == 0 && self.pchecks.len() < 200_000 {
                        self.pchecks.push((slot, id, tick, obs_id, x, y));
                    }
                }
            }
            S_LEAVE => {
                let (Some(tick), Some(n)) = (r.u32(), r.u16()) else { return self.violation(short(p, "LEAVE", "u32 tick, u16 n, ...")) };
                let got = r.rest().len();
                if got != n as usize * 4 {
                    return self.violation(format!("LEAVE tick {tick} says n = {n} ids ({} bytes) but has {got} bytes after the 6-byte header", n as usize * 4));
                }
            }
            S_INFO => {
                let (Some(_id), Some(_name)) = (r.u32(), r.str()) else { return self.violation(short(p, "INFO", "u32 id, str name")) };
            }
            S_TICK_END => return self.on_tick_end(slot, p, &mut r, now),
            S_RESULT => {
                let (Some(seq), Some(outcome), Some(balance)) = (r.u32(), r.u16(), r.u64()) else {
                    return self.violation(short(p, "RESULT", "u32 seq, u16 outcome, u64 balance"));
                };
                let c = core();
                let b = self.bots[slot].as_mut().unwrap();
                if let Some(i) = b.use_expired.iter().position(|&s| s == seq) {
                    // answered, but more than 2 s late: it already counts as unanswered
                    b.use_expired.remove(i);
                    b.balance = balance; // the server's ledger includes it; follow it so later balances still compare
                    self.m.inc(C::use_after_timeout);
                    if self.m.get(C::use_after_timeout) == 1 {
                        eprintln!("note: a RESULT arrived more than 2 s after its USE (counted as unanswered; the server is falling behind)");
                    }
                    return true;
                }
                let Some(i) = b.use_pend.iter().position(|u| u.seq == seq) else {
                    return self.violation(format!("RESULT for seq {seq}, which is not a USE this bot sent and is still waiting on"));
                };
                let u = b.use_pend.remove(i).unwrap();
                if outcome as usize >= c.use_.outcomes.len() {
                    return self.violation(format!("RESULT outcome {outcome} is out of range (data/core.json has {} outcomes)", c.use_.outcomes.len()));
                }
                self.m.inc(C::uses);
                self.m.input_lat.add((now - u.at).as_secs_f64() * 1000.0);
                if u.probe {
                    // it was too soon: it should have been rejected
                    self.m.inc(C::probe_fail);
                }
                if b.last_tick > u.tick + c.use_.reply_ticks + 1 {
                    self.m.inc(C::use_late);
                }
                b.balance += c.use_.outcomes[outcome as usize].reward;
                if balance != b.balance {
                    self.m.inc(C::ledger_fail);
                    b.balance = balance; // count each mismatch once
                }
                self.m.outcomes[outcome as usize] += 1;
                b.last_result = Some(now);
                b.next_use = now + Duration::from_secs_f64(match b.role {
                    Role::User => 1.5 + 1.5 * b.rng.f64(),
                    _ => 8.0 + 12.0 * b.rng.f64(),
                });
            }
            S_HOTSPOT => {
                let (Some(tick), Some(x), Some(y), Some(rad)) = (r.u32(), r.f32(), r.f32(), r.f32()) else {
                    return self.violation(short(p, "HOTSPOT", "u32 tick, f32 x, f32 y, f32 radius"));
                };
                let every = core().hotspot.every_ticks;
                let k = (tick / every) as u64;
                let Some((hx, hy)) = self.spot(k) else {
                    return self.violation(format!("HOTSPOT tick {tick} (period {k}) is far beyond any plausible tick (ticks count from 0 at server start)"));
                };
                self.m.inc(C::hotspot_checks);
                // a message right at a period boundary may describe either period
                let near_edge = tick % every < 3 || tick % every > every - 3;
                let alt = if near_edge && k > 0 { self.spot(k - 1) } else { None };
                let matches = |(px, py): (f32, f32)| (px - x).abs() < 0.5 && (py - y).abs() < 0.5;
                if !(matches((hx, hy)) || alt.is_some_and(matches)) || (rad - core().hotspot.radius as f32).abs() > 0.01 {
                    self.m.inc(C::hotspot_fail);
                }
                let b = self.bots[slot].as_mut().unwrap();
                b.hotspot_k = Some(b.hotspot_k.map_or(k, |h| h.max(k)));
            }
            S_REJECT => {
                let (Some(rop), Some(reason)) = (r.u8(), r.u8()) else { return self.violation(short(p, "REJECT", "u8 opcode, u8 reason")) };
                let b = self.bots[slot].as_mut().unwrap();
                if rop == C_LAYER {
                    match b.layer_pend.take() {
                        Some(p) if p.probe => {
                            // rejected, as it should be; now the reason: 16 not allowed here, 17 locked
                            if reason != p.want {
                                self.m.inc(C::layer_reason_fail);
                                if p.want == 17 {
                                    self.m.inc(C::lock_fail);
                                }
                                let what = if p.want == 17 { "a locked layer this cell allows" } else { "a layer this cell doesn't allow" };
                                return self.note_once(format!("LAYER {} ({what}) got REJECT reason {reason}; expected {} (docs/CORE.md -> Terrain)", p.layer, p.want));
                            }
                            return true;
                        }
                        _ => {
                            self.m.inc(C::unexpected_rejects);
                            return true;
                        }
                    }
                }
                if rop == C_USE {
                    if let Some(i) = b.use_pend.iter().position(|u| u.probe) {
                        b.use_pend.remove(i);
                        return true;
                    }
                }
                if rop == C_USE {
                    // a legal USE was rejected; forget the oldest one
                    b.use_pend.pop_front();
                }
                self.m.inc(C::unexpected_rejects);
            }
            op if op >= EXT_FIRST => {}
            _ => return self.violation(format!("unknown core opcode 0x{op:02x} (server core frames are 0x81-0x88; extensions are 0xA0-0xFF)")),
        }
        true
    }
}
