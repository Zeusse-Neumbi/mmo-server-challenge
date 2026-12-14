use super::helpers::*;
use super::*;

impl Shard {
    // ------------------------------------------------------------ population

    pub(crate) fn population(&mut self, now: Instant) {
        // tick slots: ticks every bot welcomed for the whole interval should have received
        let dt = (now - self.last_pop).as_secs_f64();
        let since = self.last_pop;
        self.last_pop = now;
        let full = self.bots.iter().filter(|b| b.as_ref().is_some_and(|b| b.welcomed && b.welcomed_at <= since)).count() as u64;
        self.m.add(C::tick_slots, full * (dt * 20.0).round() as u64);

        let target = self.cfg.target.load(Ordering::Relaxed);
        let live = self.bots.iter().filter(|b| b.is_some()).count();
        // churn: disconnect a few and let them reconnect as new players
        if self.cfg.churn_per_min > 0.0 {
            let p = self.cfg.churn_per_min / 60.0;
            for slot in 0..self.bots.len() {
                if self.bots[slot].as_ref().is_some_and(|b| b.welcomed) && self.rng.f64() < p {
                    self.drop_bot(slot, false);
                }
            }
        }
        let live2 = self.bots.iter().filter(|b| b.is_some()).count() + self.connect_queue.len();
        if live2 < target {
            // spread new connections at random moments across the next second
            let n = (target - live2).min(self.cfg.connect_per_sec);
            let mut at: Vec<Instant> = (0..n).map(|_| now + Duration::from_secs_f64(self.rng.f64())).collect();
            at.sort();
            self.connect_queue.extend(at);
        } else if live > target {
            let mut extra = live - target;
            for slot in (0..self.bots.len()).rev() {
                if extra == 0 {
                    break;
                }
                if self.bots[slot].is_some() {
                    self.drop_bot(slot, false);
                    extra -= 1;
                }
            }
        }
    }

    pub(crate) fn connect(&mut self, now: Instant) {
        let addr = self.cfg.addrs[self.rng.below(self.cfg.addrs.len() as u32) as usize];
        let slot = self.free.pop().unwrap_or_else(|| {
            self.bots.push(None);
            self.bots.len() - 1
        });
        let net = if self.cfg.udp {
            let bind: SocketAddr = if addr.is_ipv4() { "0.0.0.0:0".parse().unwrap() } else { "[::]:0".parse().unwrap() };
            let sock = UdpSocket::bind(bind).and_then(|mut s| {
                s.connect(addr)?;
                self.poll.registry().register(&mut s, Token(slot), Interest::READABLE)?;
                Ok(s)
            });
            match sock {
                Ok(s) => Net::Udp(s, Box::new(ClientConn::new(self.rng.next_u64()))),
                Err(_) => {
                    self.m.inc(C::connect_fail);
                    self.free.push(slot);
                    return;
                }
            }
        } else {
            let mut stream = match TcpStream::connect(addr) {
                Ok(s) => s,
                Err(_) => {
                    self.m.inc(C::connect_fail);
                    self.free.push(slot);
                    return;
                }
            };
            let _ = stream.set_nodelay(true);
            if self.poll.registry().register(&mut stream, Token(slot), Interest::READABLE | Interest::WRITABLE).is_err() {
                self.m.inc(C::connect_fail);
                self.free.push(slot);
                return;
            }
            Net::Tcp(stream)
        };
        self.m.inc(C::connects);
        let mut rng = SplitMix64(self.rng.next_u64());
        let role = match rng.below(10) {
            0..=3 => Role::Wanderer,
            4..=7 => Role::Swarmer,
            _ => Role::User,
        };
        let name = random_name(&mut rng);
        let lock_tester = role == Role::Wanderer && rng.below(3) == 0;
        let first_use = now + Duration::from_secs_f64(2.0 + 10.0 * rng.f64());
        let probe_at = now + Duration::from_secs_f64(20.0 + 60.0 * rng.f64());
        let layer_probe_at = now + Duration::from_secs_f64(10.0 + 50.0 * rng.f64());
        let mut b = Bot {
            net,
            connected: self.cfg.udp,
            rbuf: Vec::with_capacity(16 * 1024),
            wbuf: Vec::with_capacity(256),
            wpos: 0,
            hello_at: now,
            welcomed: false,
            welcomed_at: now,
            welcome_tick: 0,
            login_counted: false,
            last_rx: now,
            id: 0,
            rng,
            role,
            x: 0.0,
            y: 0.0,
            last_tick: 0,
            have_tick: false,
            est_cur: f64::INFINITY,
            est_prev: f64::INFINITY,
            est_rot: 0,
            hist: [(u32::MAX, 0.0, 0.0); HIST],
            seen: IdMap::default(),
            hotspot_k: None,
            move_seq: 0,
            move_sent_tick: 0,
            prev_ack: 0,
            dir: (0.0, 0.0),
            move_pend: VecDeque::new(),
            target: None,
            pause_until: now,
            moved_tick: 0,
            layer: 0,
            layer_pend: None,
            layer_seq: 0,
            layer_probe_at,
            lock_tester,
            lock_ready: false,
            goal: None,
            wp: usize::MAX,
            slack: 0,
            hot_k: u64::MAX,
            use_seq: 0,
            use_pend: VecDeque::new(),
            use_expired: VecDeque::new(),
            next_use: first_use,
            last_result: None,
            probe_at,
            balance: 0,
        };
        b.send(&CMsg::Hello { name });
        self.bots[slot] = Some(b);
    }

    pub(crate) fn drop_bot(&mut self, slot: usize, unexpected: bool) {
        if let Some(mut b) = self.bots[slot].take() {
            match &mut b.net {
                Net::Tcp(s) => {
                    let _ = self.poll.registry().deregister(s);
                }
                Net::Udp(s, c) => {
                    c.bye(|d| {
                        let _ = s.send(d);
                    });
                    let _ = self.poll.registry().deregister(s);
                }
            }
            if b.id != 0 && self.by_id.get(&b.id) == Some(&slot) {
                self.by_id.remove(&b.id);
                self.cfg.ids.lock().unwrap().remove(&b.id);
            }
            if unexpected {
                self.m.inc(C::drops);
            }
            self.free.push(slot);
        }
    }

    pub(crate) fn flush_bot(&mut self, slot: usize) -> bool {
        let Some(b) = self.bots[slot].as_mut() else { return true };
        if !b.connected {
            return true;
        }
        match &mut b.net {
            Net::Udp(sock, conn) => {
                if !b.wbuf.is_empty() {
                    conn.queue(&b.wbuf);
                    b.wbuf.clear();
                }
                let mut ok = true;
                conn.poll(Instant::now(), |d| {
                    if let Err(e) = sock.send(d) {
                        // a full socket buffer just loses the datagram; anything else is fatal
                        ok &= e.kind() == ErrorKind::WouldBlock;
                    }
                });
                ok && !conn.is_closed() && conn.unacked() < (1 << 20)
            }
            Net::Tcp(stream) => {
                while b.wpos < b.wbuf.len() {
                    match stream.write(&b.wbuf[b.wpos..]) {
                        Ok(0) => return false,
                        Ok(n) => b.wpos += n,
                        Err(e) if e.kind() == ErrorKind::WouldBlock => break,
                        Err(e) if e.kind() == ErrorKind::NotConnected => return true,
                        Err(e) if e.kind() == ErrorKind::Interrupted => continue,
                        Err(_) => return false,
                    }
                }
                if b.wpos == b.wbuf.len() {
                    b.wbuf.clear();
                    b.wpos = 0;
                }
                true
            }
        }
    }

    pub(crate) fn read_bot(&mut self, slot: usize, scratch: &mut [u8], now: Instant) -> bool {
        loop {
            let Some(b) = self.bots[slot].as_mut() else { return true };
            let r = match &mut b.net {
                Net::Tcp(stream) => match stream.read(scratch) {
                    Ok(0) => return false,
                    Ok(n) => {
                        b.rbuf.extend_from_slice(&scratch[..n]);
                        Ok(n)
                    }
                    Err(e) => Err(e),
                },
                Net::Udp(sock, conn) => match sock.recv(scratch) {
                    Ok(n) => {
                        if n > tide::udp::DGRAM_MAX {
                            // bigger datagrams wouldn't survive a normal internet path
                            return self.violation(format!("a {n}-byte datagram (UDP datagrams are at most {} bytes, docs/PROTOCOL.md)", tide::udp::DGRAM_MAX));
                        }
                        let before = (conn.dropped_stale, conn.dropped_gap, conn.dup_rel, conn.partial_ticks);
                        if !conn.on_datagram(&scratch[..n], &mut b.rbuf) {
                            return false;
                        }
                        self.m.add(C::udp_stale, conn.dropped_stale - before.0);
                        self.m.add(C::udp_gap, conn.dropped_gap - before.1);
                        self.m.add(C::udp_dup_rel, conn.dup_rel - before.2);
                        self.m.add(C::udp_partial, conn.partial_ticks - before.3);
                        Ok(n)
                    }
                    Err(e) => Err(e),
                },
            };
            match r {
                Ok(n) => {
                    if let Some(b) = self.bots[slot].as_mut() {
                        b.connected = true;
                    }
                    self.m.add(C::bytes_in, n as u64);
                    self.m.add(C::dgrams_in, 1);
                    if !self.process_rbuf(slot, now) {
                        return false;
                    }
                }
                Err(e) if e.kind() == ErrorKind::WouldBlock => return true,
                Err(e) if e.kind() == ErrorKind::Interrupted => continue,
                Err(e) if e.kind() == ErrorKind::NotConnected => return true,
                Err(_) => return false,
            }
        }
    }

    /// Handle every complete frame in the bot's read buffer.
    pub(crate) fn process_rbuf(&mut self, slot: usize, now: Instant) -> bool {
        let Some(b) = self.bots[slot].as_mut() else { return true };
        let buf = std::mem::take(&mut b.rbuf);
        let mut ok = true;
        let res = for_each_frame(&buf, |op, payload| {
            if !self.handle(slot, op, payload, now) {
                ok = false;
            }
            ok
        });
        let Some(b) = self.bots[slot].as_mut() else { return true };
        b.rbuf = buf;
        match res {
            Ok(used) => {
                b.rbuf.drain(..used);
            }
            Err(()) => {
                if ok {
                    // for_each_frame only fails by itself on a zero-length frame
                    return self.violation("a frame with length 0 (every frame has at least an opcode)".to_string());
                }
                return false;
            }
        }
        b.rbuf.len() <= 1 << 20
    }
}
