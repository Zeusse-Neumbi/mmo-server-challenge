use super::*;

pub fn run(cfg: ShardCfg) {
    let rng = SplitMix64(cfg.bot_seed ^ (cfg.id as u64).wrapping_mul(0x1234_5678_9ABC_DEF1));
    let path = HotspotPath::new(cfg.seed, &cfg.nav.map);
    let first = (path.x as f32, path.y as f32);
    let mut sh = Shard {
        t0: Instant::now(),
        poll: Poll::new().expect("poll"),
        bots: Vec::new(),
        free: Vec::new(),
        by_id: IdMap::default(),
        m: M::default(),
        rng,
        path,
        spots: vec![first],
        max_tick: 0,
        vis_cursor: 0,
        pchecks: Vec::new(),
        rec_counter: 0,
        connect_queue: VecDeque::new(),
        last_pop: Instant::now(),
        chase_sampled: u64::MAX,
        cfg,
    };
    sh.main_loop();
}

impl Shard {
    pub(crate) fn now_ms(&self, t: Instant) -> f64 {
        (t - self.t0).as_secs_f64() * 1000.0
    }

    /// Seeded hotspot position for period k (cached; bounded so a bogus tick can't hang us).
    pub(crate) fn spot(&mut self, k: u64) -> Option<(f32, f32)> {
        if k as usize > self.spots.len() + 100_000 {
            return None;
        }
        while self.spots.len() <= k as usize {
            self.path.advance(&self.cfg.nav.map);
            self.spots.push((self.path.x as f32, self.path.y as f32));
        }
        Some(self.spots[k as usize])
    }

    /// The server broke the protocol: count it, print what was wrong (for the
    /// first few), and drop this bot's connection.
    pub(crate) fn violation(&mut self, why: String) -> bool {
        self.m.inc(C::proto_violations);
        let n = self.m.get(C::proto_violations);
        if n <= 10 {
            eprintln!("protocol violation (bot shard {}): {why}", self.cfg.id);
        } else if n == 11 {
            eprintln!("(more protocol violations in this shard; only the first 10 are printed)");
        }
        false
    }

    /// A wrong REJECT reason: print the first few in this shard, keep the connection.
    pub(crate) fn note_once(&mut self, why: String) -> bool {
        let n = self.m.get(C::layer_reason_fail);
        if n <= 3 {
            eprintln!("wrong REJECT reason (bot shard {}): {why}", self.cfg.id);
        }
        true
    }
    fn main_loop(&mut self) {
        let mut events = Events::with_capacity(4096);
        let mut scratch = vec![0u8; 64 * 1024];
        let mut last_think = Instant::now();
        let mut last_check = Instant::now();
        let mut last_sec = Instant::now();
        while !self.cfg.stop.load(Ordering::Relaxed) {
            let _ = self.poll.poll(&mut events, Some(Duration::from_millis(5)));
            let now = Instant::now();
            for ev in events.iter() {
                let slot = ev.token().0;
                let mut dead = false;
                if ev.is_writable() {
                    if let Some(b) = self.bots.get_mut(slot).and_then(|b| b.as_mut()) {
                        if let (false, Net::Tcp(stream)) = (b.connected, &b.net) {
                            match stream.peer_addr() {
                                Ok(_) => b.connected = true,
                                Err(e) if e.kind() == ErrorKind::NotConnected => {}
                                Err(_) => dead = true,
                            }
                        }
                    }
                }
                if ev.is_readable() || ev.is_read_closed() {
                    dead |= !self.read_bot(slot, &mut scratch, now);
                }
                if ev.is_error() {
                    dead = true;
                }
                if !dead {
                    dead |= !self.flush_bot(slot);
                }
                if dead {
                    self.drop_bot(slot, true);
                }
            }
            while self.connect_queue.front().is_some_and(|&t| t <= now) {
                self.connect_queue.pop_front();
                self.connect(now);
            }
            if now - last_think >= Duration::from_millis(20) {
                last_think = now;
                for slot in 0..self.bots.len() {
                    if self.bots[slot].is_some() {
                        self.think(slot, now);
                        if !self.flush_bot(slot) {
                            self.drop_bot(slot, true);
                        }
                    }
                }
            }
            if now - last_check >= Duration::from_millis(100) {
                last_check = now;
                self.checks();
            }
            if now - last_sec >= Duration::from_secs(1) {
                last_sec = now;
                self.population(now);
                self.publish();
            }
            // our own event-loop lag: if the load generator is overloaded the step is void, not failed
            let work = now.elapsed();
            self.m.inc(C::loop_iters);
            if work > Duration::from_millis(10) {
                self.m.inc(C::loop_slow);
            }
        }
        self.publish();
    }

    fn publish(&mut self) {
        self.m.live = self.bots.iter().filter(|b| b.is_some()).count() as u64;
        self.m.welcomed = self.bots.iter().filter(|b| b.as_ref().is_some_and(|b| b.welcomed)).count() as u64;
        *self.cfg.out.lock().unwrap() = self.m.clone();
        self.cfg.beat.fetch_add(1, Ordering::Relaxed);
    }
}
