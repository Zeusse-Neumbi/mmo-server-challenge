//! Zero-copy multi-`iovec` STATE TX straight from `grid.rec` (#149): full `STATE_SEG` datagrams stage
//! only a 30-byte header + second `iovec` into `rec`; `TIDE_TX_IOVEC=0` falls back to `Packer`.
use super::{pack::{StateOut, MAX_SEGMENTS, STATE_SEG}, rel_arena::RelArena, session::Session, sockopt, tx::{self, SendScratch, MAX_SEGS}};
#[cfg(feature = "bench")] use super::tx::{COUNTERS, FLUSH_SEND_MAX_NS};
use crate::net::NetStats;
use std::{net::{SocketAddr, UdpSocket}, os::fd::AsRawFd, sync::{atomic::Ordering, OnceLock}};
use tide::{proto::STATE_RECORD, udp::{put_data_header, put_rel, set_nrel, DATA_HDR, NSEG_AT, REL_HDR}};
const STATE_HDR: usize = 9;
const CONTENT_SEGMENTS: usize = MAX_SEGMENTS - 1; const EXT_MIN_RECORDS: usize = 16;
const FLUSH_MSGS: usize = 64; const FLUSH_BUF: usize = 256 * 1024; const FLUSH_ENTRIES: usize = 1024;
const _: () = assert!(MAX_SEGS * 2 <= libc::UIO_MAXIOV as usize);
fn parse_iovec_enabled(raw: Option<&str>) -> bool { raw.map(str::trim) != Some("0") }
fn iovec_enabled() -> bool {
    static V: OnceLock<bool> = OnceLock::new();
    *V.get_or_init(|| parse_iovec_enabled(std::env::var("TIDE_TX_IOVEC").ok().as_deref()))
}
/// Runtime rollback + activation guard: legacy `Packer` when disabled, sender mode, or no sockets.
pub(super) fn active() -> bool {
    cfg!(target_os = "linux") && iovec_enabled() && super::txmode::tx_mode() == super::txmode::TxMode::Inline && !super::session::sockets().is_empty()
}
#[derive(Clone, Copy)] enum Seg { Buf { off: u32, len: u32 }, Ext { ptr: *const u8, len: u32 } }
#[derive(Clone, Copy)] struct ClientSpan { addr: SocketAddr, n: u32 }
#[derive(Default)]
pub(super) struct IovecBatch {
    buf: Vec<u8>, segs: Vec<Seg>, seg_counts: Vec<u8>, clients: Vec<ClientSpan>, hdr_offs: Vec<u32>, descs: Vec<(u32, u32)>,
    sock: Option<usize>, has_ext: bool, rec_base: Option<usize>, nmsgs: usize, sc: SendScratch,
}
impl IovecBatch {
    fn reset(&mut self) {
        self.buf.clear(); self.segs.clear(); self.seg_counts.clear(); self.clients.clear(); self.hdr_offs.clear(); self.sock = None; self.has_ext = false; self.rec_base = None; self.nmsgs = 0;
    }
    pub(super) fn needs_flush(&self) -> bool { self.nmsgs >= FLUSH_MSGS || self.buf.len() >= FLUSH_BUF || self.segs.len() >= FLUSH_ENTRIES }
    /// Stage one client tick; flush first on socket or `rec` change.
    #[allow(clippy::too_many_arguments)]
    fn stage(&mut self, sock: usize, addr: SocketAddr, hdr: (u32, u32, u32, u32), arena: &mut RelArena, tick: u32, stats: &NetStats, out: &StateOut) -> (u64, usize, u64) {
        self.stage_with(sock, addr, hdr, arena, tick, stats, out, &|b: &mut IovecBatch, stats: &NetStats| b.flush(stats))
    }
    /// Stage with an explicit flush target (production resolves the port socket; tests bind local ones).
    #[allow(clippy::too_many_arguments)]
    fn stage_with<F: Fn(&mut IovecBatch, &NetStats) -> u64>(&mut self, sock: usize, addr: SocketAddr, hdr: (u32, u32, u32, u32), arena: &mut RelArena, tick: u32, stats: &NetStats, out: &StateOut, flush: &F) -> (u64, usize, u64) {
        let rec_base = out.rec.as_ptr() as usize;
        let mut flush_ns = 0u64;
        if !self.clients.is_empty() && (self.sock != Some(sock) || (self.has_ext && self.rec_base != Some(rec_base))) { flush_ns = flush(self, stats); }
        self.sock = Some(sock); self.rec_base = Some(rec_base); let first = self.segs.len();
        let (trunc, trunc_rel) = { let mut st = Stage::new(self, hdr);
            arena.pack_due_with(tick, |seq, body| st.rel(seq, body));
            for &(a, b) in out.spans { if a < b { st.push_span(out.tick, &out.rec[a as usize..b as usize]); } }
            st.unrel(out.bob_frames); st.push_tick_end(out.tick, out.move_seq, out.x, out.y, out.state, out.layer); st.finish(addr) };
        let total = self.segs[first..].iter().map(|s| match *s { Seg::Buf { len, .. } | Seg::Ext { len, .. } => len as u64 }).sum();
        (total, trunc + trunc_rel, flush_ns)
    }
    /// Flush staged segments on this worker's port socket; returns send ns (0 without bench).
    pub(super) fn flush(&mut self, stats: &NetStats) -> u64 {
        if self.clients.is_empty() { return 0; }
        let idx = self.sock.unwrap_or(0);
        match super::session::sockets().get(idx) { Some(sock) => self.flush_to(sock, sockopt::socket_gso(idx), stats), None => { self.reset(); 0 } }
    }
    /// Build a two-pass `mmsghdr` train (<=46 segments/message, <=UIO_MAXIOV iovecs), send, account.
    fn flush_to(&mut self, sock: &UdpSocket, gso: bool, stats: &NetStats) -> u64 {
        if self.clients.is_empty() { return 0; }
        #[cfg(feature = "bench")] let t0 = std::time::Instant::now();
        self.sc.clear(); self.descs.clear();
        let (mut entry, mut seg_i, mut attempted, mut total_segs) = (0usize, 0usize, 0usize, 0usize);
        for c in &self.clients {
            let (is_v6, addr_idx) = self.sc.stage_addr(&c.addr); let mut left = c.n as usize;
            while left > 0 {
                let (iov0, mut iovn, mut prev, mut k) = (self.sc.iovs.len(), 0usize, None::<(u32, u32)>, 0usize);
                while k < left.min(MAX_SEGS) {
                    let cnt = self.seg_counts[seg_i] as usize;
                    if iovn > 0 && iovn + cnt > libc::UIO_MAXIOV as usize { break; }
                    seg_i += 1; k += 1;
                    for _ in 0..cnt {
                        match self.segs[entry] {
                            Seg::Buf { off, len } => {
                                attempted += len as usize;
                                if let Some((poff, plen)) = prev.filter(|&(poff, plen)| poff + plen == off) {
                                    self.sc.iovs.last_mut().unwrap().iov_len += len as usize; prev = Some((poff, plen + len)); entry += 1; continue;
                                }
                                let ptr = unsafe { self.buf.as_ptr().add(off as usize) } as *mut _;
                                self.sc.iovs.push(libc::iovec { iov_base: ptr, iov_len: len as usize }); iovn += 1; prev = Some((off, len));
                            }
                            Seg::Ext { ptr, len } => {
                                attempted += len as usize;
                                self.sc.iovs.push(libc::iovec { iov_base: ptr as *mut _, iov_len: len as usize }); iovn += 1; prev = None;
                            }
                        }
                        entry += 1;
                    }
                }
                self.sc.addr_idx.push((is_v6, addr_idx)); self.sc.segs.push(k);
                self.descs.push((iov0 as u32, iovn as u32)); total_segs += k; left -= k;
            }
        }
        let nmsgs = self.descs.len();
        self.sc.msgs.clear();
        if !gso { self.sc.cmsgs.clear(); self.sc.cmsgs.resize(nmsgs, [0u64; 4]); }
        for mi in 0..nmsgs {
            let (is_v6, ai) = self.sc.addr_idx[mi]; let mut h: libc::msghdr = unsafe { std::mem::zeroed() };
            let (name, nlen) = if is_v6 {
                ((&mut self.sc.addrs_v6[ai as usize] as *mut libc::sockaddr_in6).cast(), std::mem::size_of::<libc::sockaddr_in6>() as libc::socklen_t)
            } else {
                ((&mut self.sc.addrs_v4[ai as usize] as *mut libc::sockaddr_in).cast(), std::mem::size_of::<libc::sockaddr_in>() as libc::socklen_t)
            };
            h.msg_name = name; h.msg_namelen = nlen;
            let (i0, n) = self.descs[mi]; h.msg_iov = unsafe { self.sc.iovs.as_mut_ptr().add(i0 as usize) }; h.msg_iovlen = n as _;
            if self.sc.segs[mi] > 1 && !gso { sockopt::stage_segment_cmsg(&mut h, &mut self.sc.cmsgs[mi], STATE_SEG as u16); }
            self.sc.msgs.push(libc::mmsghdr { msg_hdr: h, msg_len: 0 });
        }
        let fd = sock.as_raw_fd();
        let (dropped, bytes, _calls) = tx::send_loop(
            &mut self.sc.msgs, &self.sc.segs,
            |msgs| { let r = unsafe { libc::sendmmsg(fd, msgs.as_mut_ptr(), msgs.len() as u32, 0) }; if r < 0 { Err(std::io::Error::last_os_error().raw_os_error().unwrap_or(0)) } else { Ok(r as usize) } },
            || { let mut pfd = libc::pollfd { fd, events: libc::POLLOUT, revents: 0 }; unsafe { libc::poll(&mut pfd, 1, 1) }; },
        );
        stats.bytes_out.fetch_add(bytes as u64, Ordering::Relaxed);
        if dropped > 0 { stats.tx_drops.fetch_add(dropped as u64, Ordering::Relaxed); }
        #[cfg(feature = "bench")] let elapsed = {
            let (ns, c) = (t0.elapsed().as_nanos() as u64, &COUNTERS);
            c.calls.fetch_add(_calls as u64, Ordering::Relaxed); c.messages.fetch_add(nmsgs as u64, Ordering::Relaxed);
            c.segments.fetch_add(total_segs as u64, Ordering::Relaxed); c.attempted.fetch_add(attempted as u64, Ordering::Relaxed);
            c.sent.fetch_add(bytes as u64, Ordering::Relaxed); c.dropped.fetch_add(dropped as u64, Ordering::Relaxed);
            c.send_ns.fetch_add(ns, Ordering::Relaxed); FLUSH_SEND_MAX_NS.fetch_max(ns, Ordering::Relaxed);
            ns
        };
        #[cfg(not(feature = "bench"))] let elapsed = { let _ = (attempted, total_segs); 0u64 };
        self.reset(); elapsed
    }
}

struct Stage<'a> {
    b: &'a mut IovecBatch, hdr: (u32, u32, u32, u32), segs: usize, cur: usize, nrel_at: usize, n: u16,
    seg_buf_start: usize, seg_iov_cnt: usize, seg_len: usize,
    state_at: usize, state_count: u32, state_tick: u32, trunc: usize, trunc_rel: usize,
}
impl<'a> Stage<'a> {
    fn new(b: &'a mut IovecBatch, hdr: (u32, u32, u32, u32)) -> Self {
        let mut s = Stage { b, hdr, segs: 0, cur: 0, nrel_at: 0, n: 0, seg_buf_start: 0, seg_iov_cnt: 0, seg_len: 0,
            state_at: usize::MAX, state_count: 0, state_tick: 0, trunc: 0, trunc_rel: 0 };
        s.b.hdr_offs.clear(); s.open(); s
    }
    fn open(&mut self) {
        self.cur = self.b.buf.len(); self.seg_buf_start = self.cur; self.seg_iov_cnt = 0; let (s, a, t, r) = self.hdr;
        self.nrel_at = put_data_header(&mut self.b.buf, s, a, t, r, self.segs as u8, 0); self.b.hdr_offs.push(self.cur as u32); self.n = 0; self.segs += 1;
        self.seg_len = DATA_HDR;
    }
    fn room(&self) -> usize { STATE_SEG - self.seg_len }
    fn has_content(&self) -> bool { self.seg_len > DATA_HDR }
    fn flush_state(&mut self) {
        if self.state_at == usize::MAX { return; }
        let (body, at) = ((7 + self.state_count as usize * STATE_RECORD) as u16, self.state_at);
        self.b.buf[at..at + 2].copy_from_slice(&body.to_le_bytes()); self.b.buf[at + 7..at + 9].copy_from_slice(&(self.state_count as u16).to_le_bytes());
        self.state_at = usize::MAX; self.state_count = 0;
    }
    /// Flush the b.buf piece collected for the open segment as one `Seg::Buf`.
    fn flush_seg_buf(&mut self) {
        let len = self.b.buf.len() - self.seg_buf_start;
        if len > 0 { self.b.segs.push(Seg::Buf { off: self.seg_buf_start as u32, len: len as u32 }); self.seg_iov_cnt += 1; }
        self.seg_buf_start = self.b.buf.len();
    }
    fn close_plain(&mut self) {
        self.flush_state(); set_nrel(&mut self.b.buf, self.nrel_at, self.n);
        debug_assert!(self.seg_len <= STATE_SEG, "segment overflow");
        self.b.buf.resize(self.b.buf.len() + STATE_SEG.saturating_sub(self.seg_len), 0);
        self.flush_seg_buf(); self.b.seg_counts.push(self.seg_iov_cnt as u8);
    }
    fn next(&mut self) { self.close_plain(); self.open(); }
    fn next_within(&mut self, limit: usize) -> bool { if self.segs >= limit { return false; } self.next(); true }
    fn rel(&mut self, seq: u32, body: &[u8]) -> bool {
        self.flush_state();
        if REL_HDR + body.len() > self.room() && self.has_content() && !self.next_within(CONTENT_SEGMENTS) { self.trunc_rel += 1; return false; }
        put_rel(&mut self.b.buf, seq, body); self.seg_len += REL_HDR + body.len(); self.n += 1; true
    }
    fn open_state(&mut self, tick: u32) {
        self.state_at = self.b.buf.len(); self.state_tick = tick; self.state_count = 0;
        self.b.buf.extend_from_slice(&[0, 0, tide::proto::S_STATE]); self.b.buf.extend_from_slice(&tick.to_le_bytes()); self.b.buf.extend_from_slice(&0u16.to_le_bytes());
        self.seg_len += STATE_HDR;
    }
    fn copy_state(&mut self, tick: u32, recs: &[[u8; STATE_RECORD]]) -> (usize, bool) {
        if self.state_at == usize::MAX || self.state_tick != tick {
            self.flush_state();
            if STATE_HDR + STATE_RECORD > self.room() && self.has_content() { if !self.next_within(CONTENT_SEGMENTS) { self.trunc += recs.len(); return (0, true); } return (0, false); }
            self.open_state(tick);
        }
        let fit = self.room() / STATE_RECORD;
        if fit == 0 { if !self.next_within(CONTENT_SEGMENTS) { self.trunc += recs.len(); return (0, true); } return (0, false); }
        let k = fit.min(recs.len());
        if k >= EXT_MIN_RECORDS {
            self.flush_seg_buf();
            self.b.segs.push(Seg::Ext { ptr: recs.as_ptr() as *const u8, len: (k * STATE_RECORD) as u32 });
            self.seg_iov_cnt += 1; self.seg_len += k * STATE_RECORD; self.state_count += k as u32; self.b.has_ext = true;
            return (k, false);
        }
        let bytes = unsafe { std::slice::from_raw_parts(recs.as_ptr() as *const u8, k * STATE_RECORD) };
        self.b.buf.extend_from_slice(bytes); self.seg_len += k * STATE_RECORD; self.state_count += k as u32; (k, false)
    }
    fn push_span(&mut self, tick: u32, recs: &[[u8; STATE_RECORD]]) {
        let mut cur = 0usize;
        while cur < recs.len() { let (k, stop) = self.copy_state(tick, &recs[cur..]); if stop { break; } cur += k; }
    }
    fn unrel(&mut self, frames: &[u8]) {
        self.flush_state(); let mut p = 0usize;
        while p + 2 <= frames.len() {
            let len = 2 + u16::from_le_bytes([frames[p], frames[p + 1]]) as usize; let f = &frames[p..p + len]; p += len;
            if len <= self.room() { self.b.buf.extend_from_slice(f); self.seg_len += len; continue; }
            if f[2] == tide::proto::S_STATE {
                let tick = u32::from_le_bytes([f[3], f[4], f[5], f[6]]); let mut recs = &f[STATE_HDR..];
                while !recs.is_empty() {
                    let fit = self.room().saturating_sub(STATE_HDR) / STATE_RECORD;
                    if fit == 0 { if !self.next_within(CONTENT_SEGMENTS) { self.trunc += recs.len() / STATE_RECORD; break; } continue; }
                    let k = fit.min(recs.len() / STATE_RECORD);
                    self.b.buf.extend_from_slice(&((1 + 4 + 2 + k * STATE_RECORD) as u16).to_le_bytes());
                    self.b.buf.extend_from_slice(&[tide::proto::S_STATE]); self.b.buf.extend_from_slice(&tick.to_le_bytes()); self.b.buf.extend_from_slice(&(k as u16).to_le_bytes());
                    self.b.buf.extend_from_slice(&recs[..k * STATE_RECORD]); recs = &recs[k * STATE_RECORD..];
                    self.seg_len += STATE_HDR + k * STATE_RECORD;
                }
            } else if self.has_content() && !self.next_within(CONTENT_SEGMENTS) { self.trunc += 1; }
            else { if self.has_content() && len > self.room() { self.trunc += 1; continue; } self.b.buf.extend_from_slice(f); self.seg_len += len; }
        }
    }
    fn push_tick_end(&mut self, tick: u32, move_seq: u32, x: f32, y: f32, state: u8, layer: u8) {
        self.flush_state();
        if 21 > self.room() && self.has_content() && !self.next_within(MAX_SEGMENTS) { self.trunc += 1; return; }
        self.b.buf.extend_from_slice(&19u16.to_le_bytes()); self.b.buf.extend_from_slice(&[tide::proto::S_TICK_END]);
        self.b.buf.extend_from_slice(&tick.to_le_bytes()); self.b.buf.extend_from_slice(&move_seq.to_le_bytes());
        self.b.buf.extend_from_slice(&x.to_le_bytes()); self.b.buf.extend_from_slice(&y.to_le_bytes()); self.b.buf.extend_from_slice(&[state, layer]);
        self.seg_len += 21;
    }
    fn finish(mut self, addr: SocketAddr) -> (usize, usize) {
        self.flush_state(); set_nrel(&mut self.b.buf, self.nrel_at, self.n);
        self.flush_seg_buf();
        if self.seg_iov_cnt > 0 { self.b.seg_counts.push(self.seg_iov_cnt as u8); }
        let segs = self.segs.min(MAX_SEGMENTS); debug_assert_eq!(segs, self.segs, "iovec packer exceeded 255 segments");
        for &off in &self.b.hdr_offs { self.b.buf[off as usize + NSEG_AT] = segs as u8; }
        self.b.clients.push(ClientSpan { addr, n: segs as u32 }); self.b.nmsgs += segs.div_ceil(MAX_SEGS);
        (self.trunc, self.trunc_rel)
    }
}

/// Route one staged tick through `Tx.iovec`; returns packed bytes.
pub(super) fn send_tick(s: &Session, arena: &mut RelArena, tick: u32, hdr: (u32, u32, u32, u32), stats: &NetStats, out: &StateOut) -> u64 {
    #[cfg(feature = "bench")] let t0 = std::time::Instant::now();
    tx::TX.with(|tx| {
        let tx = &mut *tx.borrow_mut();
        let (total, trunc, _pre_flush_ns) = tx.iovec.stage(s.sock, s.addr, hdr, arena, tick, stats, out);
        if trunc > 0 { stats.pack_truncated.fetch_add(trunc as u64, Ordering::Relaxed); }
        #[cfg(feature = "bench")] let (t_stage, pre_flush_ns) = (t0.elapsed().as_nanos() as u64, _pre_flush_ns);
        #[cfg(feature = "bench")] let mut post_flush_ns = 0u64;
        if tx.iovec.needs_flush() {
            #[cfg(feature = "bench")] { post_flush_ns = tx.iovec.flush(stats); }
            #[cfg(not(feature = "bench"))] { let _ = tx.iovec.flush(stats); }
        }
        #[cfg(feature = "bench")] {
            let t_end = t0.elapsed().as_nanos() as u64; let c = &COUNTERS;
            c.pack_ns.fetch_add(t_stage.saturating_sub(pre_flush_ns), Ordering::Relaxed);
            c.queue_ns.fetch_add((t_end - t_stage).saturating_sub(post_flush_ns), Ordering::Relaxed);
        }
        total
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{net::Ipv4Addr, time::Duration};
    fn out<'a>(tick: u32, spans: &'a [(u32, u32)], rec: &'a [[u8; STATE_RECORD]], bob: &'a [u8]) -> StateOut<'a> {
        StateOut { spans, rec, bob_frames: bob, tick, move_seq: 3, x: 1.5, y: -2.5, state: 1, layer: 0 }
    }
    fn reconstruct(b: &IovecBatch) -> Vec<Vec<u8>> {
        let (mut out, mut ei) = (Vec::new(), 0usize);
        for &cnt in &b.seg_counts {
            let mut d = Vec::new();
            for _ in 0..cnt {
                match b.segs[ei] {
                    Seg::Buf { off, len } => d.extend_from_slice(&b.buf[off as usize..(off + len) as usize]),
                    Seg::Ext { ptr, len } => unsafe { d.extend_from_slice(std::slice::from_raw_parts(ptr, len as usize)) },
                }
                ei += 1;
            }
            out.push(d);
        }
        assert_eq!(ei, b.segs.len()); out
    }
    #[test]
    fn parse_iovec_enabled_defaults_on_unless_zero() {
        assert!(parse_iovec_enabled(None) && parse_iovec_enabled(Some("1")) && parse_iovec_enabled(Some("on")));
        assert!(!parse_iovec_enabled(Some("0")) && !parse_iovec_enabled(Some(" 0 ")));
    }
    #[test]
    fn matches_pack_reference_byte_for_byte() {
        let pool: Vec<[u8; STATE_RECORD]> = (0..28_000usize).map(|i| {
            let (mut r, v) = ([0u8; STATE_RECORD], (i as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15));
            for (k, b) in r.iter_mut().enumerate() { *b = (v >> (k * 7 % 56)) as u8 ^ (i as u8).wrapping_add(k as u8); }
            r
        }).collect();
        let (mut rng, mut ext_segs, mut saw_trunc, mut saw_trunc_rel, mut saw_tick_end) = (0x1234_5678u64, 0usize, false, false, false);
        let edge = [1usize, 15, 16, 17, 30, 60, 104, 105, 106, 250];
        for i in 0..210usize {
            let (tick, id) = (100 + i as u32, i as u32 + 1);
            let n = match i % 8 { 0 => 0, 1 => 1, 2 => 37, 3 => 105, 4 => 106, 5 => 500, 6 => 5_000, _ => if i == 199 { 27_000 } else { (rng % 300 + 1) as usize } };
            let mut spans = Vec::new();
            if i >= 200 { let l = edge[i - 200] as u32; spans.push((0, l)); spans.push((1000, 1000 + l)); }
            else if n > 0 {
                if n > 2_000 || i % 4 == 0 { spans.push((0, n as u32)); }
                else {
                    let (mut cur, mut rem) = (0usize, n);
                    while rem > 0 {
                        rng = rng.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                        let take = ((rng >> 33) as usize % 250 + 1).min(rem);
                        let off = cur + ((rng >> 20) as usize % 3);
                        spans.push((off as u32, (off + take) as u32)); cur = off + take; rem -= take;
                    }
                    if i % 16 == 0 { spans.push((0, 0)); }
                }
            }
            let (rec, mut bob) = (&pool[..], Vec::new());
            for j in 0..(if i % 3 == 0 { i % 3 + 1 } else { 0 }) {
                let blen = 8 + (i * 7 + j * 5) % 90;
                bob.extend_from_slice(&((blen + 1) as u16).to_le_bytes()); bob.push(tide::proto::S_BOBBERS);
                for k in 0..blen { bob.push((i + j + k) as u8); }
            }
            let mut arenas = [RelArena::default(), RelArena::default()];
            if i % 5 == 0 {
                let (frames, blen) = if i == 195 { (300, 1300) } else { (1 + i % 3, 17 + i % 40) };
                for j in 0..frames {
                    let mut f = ((blen + 1) as u16).to_le_bytes().to_vec();
                    f.push(0xA0); f.extend(std::iter::repeat_n((i + j) as u8, blen));
                    for a in &mut arenas { a.enqueue(&f); }
                }
            }
            let (hdr, addr) = ((id, 1, tick, arenas[0].next_seq()), SocketAddr::from((Ipv4Addr::LOCALHOST, 7000 + (i % 200) as u16)));
            let o = out(tick, &spans, rec, &bob);
            let mut pk = super::super::pack::Packer::new(Vec::new(), hdr);
            arenas[1].pack_due(tick, &mut pk); pk.push_state_spans(o.tick, o.spans, o.rec); pk.unrel(o.bob_frames);
            pk.push_tick_end(o.tick, o.move_seq, o.x, o.y, o.state, o.layer);
            let trunc_pk = pk.truncated() + pk.truncated_rel();
            saw_trunc |= pk.truncated() > 0; saw_trunc_rel |= pk.truncated_rel() > 0;
            let (ref_buf, ref_segs) = pk.finish();
            let mut batch = IovecBatch::default();
            let (total, trunc, _) = batch.stage(0, addr, hdr, &mut arenas[0], tick, &NetStats::default(), &o);
            assert_eq!((total as usize, trunc), (ref_buf.len(), trunc_pk), "client {i} bytes/trunc");
            let got = reconstruct(&batch);
            assert_eq!(got.len(), ref_segs, "client {i} segments");
            for (k, seg) in got.iter().enumerate() {
                let (a, b) = if k + 1 == ref_segs { ((ref_segs - 1) * STATE_SEG, ref_buf.len()) } else { (k * STATE_SEG, (k + 1) * STATE_SEG) };
                assert_eq!(seg.as_slice(), &ref_buf[a..b], "client {i} segment {k}");
            }
            ext_segs += batch.segs.iter().filter(|s| matches!(s, Seg::Ext { .. })).count();
            saw_tick_end |= got.iter().any(|s| s.windows(3).any(|w| w == [19, 0, tide::proto::S_TICK_END]));
        }
        assert!(ext_segs > 0 && saw_trunc && saw_trunc_rel && saw_tick_end, "ext={ext_segs} trunc={saw_trunc}/{saw_trunc_rel} tick_end={saw_tick_end}");
    }
    #[test]
    fn ext_inside_nonempty_segment_and_multi_ext_per_segment() {
        let rec: Vec<[u8; STATE_RECORD]> = (0..1400usize).map(|i| [(i.wrapping_mul(37) % 251) as u8; STATE_RECORD]).collect();
        let tick = 77u32; let mut frames = Vec::new();
        for (op, len) in [(tide::proto::S_INFO, 24usize), (tide::proto::S_LEAVE, 10usize)] {
            frames.extend_from_slice(&((len + 1) as u16).to_le_bytes()); frames.push(op); frames.extend(std::iter::repeat_n(0x5A, len));
        }
        let spans = [(0u32, 30u32), (30, 60), (60, 90), (90, 105)];
        let o = out(tick, &spans, &rec, &[]);
        let (mut r1, mut r2) = (RelArena::default(), RelArena::default());
        r1.enqueue(&frames); r2.enqueue(&frames);
        let hdr = (9, 1, tick, r2.next_seq());
        let mut pk = super::super::pack::Packer::new(Vec::new(), hdr);
        r2.pack_due(tick, &mut pk); pk.push_state_spans(o.tick, o.spans, o.rec); pk.push_tick_end(o.tick, o.move_seq, o.x, o.y, o.state, o.layer);
        let (ref_buf, ref_segs) = pk.finish();
        let mut batch = IovecBatch::default();
        let (total, trunc, _) = batch.stage(0, SocketAddr::from((Ipv4Addr::LOCALHOST, 7000)), hdr, &mut r1, tick, &NetStats::default(), &o);
        assert_eq!((total as usize, trunc), (ref_buf.len(), 0));
        let got = reconstruct(&batch); assert_eq!(got.len(), ref_segs);
        for (k, seg) in got.iter().enumerate() {
            let (a, b) = if k + 1 == ref_segs { ((ref_segs - 1) * STATE_SEG, ref_buf.len()) } else { (k * STATE_SEG, (k + 1) * STATE_SEG) };
            assert_eq!(seg.as_slice(), &ref_buf[a..b], "segment {k}");
        }
        assert!(matches!(batch.segs[0], Seg::Buf { len, .. } if len as usize > DATA_HDR + STATE_HDR), "segment 0 holds reliable INFO/LEAVE frames");
        let first = batch.seg_counts[0] as usize;
        let exts = batch.segs[..first].iter().filter(|s| matches!(s, Seg::Ext { .. })).count();
        assert_eq!(exts, 3, "segment 0 already holds reliable frames but still packs 3 Seg::Ext spans");
    }
    #[test]
    fn loopback_multiiovec_fifty_segments() {
        let sink = UdpSocket::bind("127.0.0.1:0").unwrap(); let rcvbuf: libc::c_int = 1 << 20;
        unsafe { libc::setsockopt(sink.as_raw_fd(), libc::SOL_SOCKET, libc::SO_RCVBUF, &rcvbuf as *const _ as *const _, std::mem::size_of::<libc::c_int>() as libc::socklen_t) };
        sink.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
        let sender = UdpSocket::bind("127.0.0.1:0").unwrap(); sender.set_nonblocking(true).unwrap();
        let gso = sockopt::enable_socket_gso(&sender, STATE_SEG as u16);
        let rec: Vec<[u8; STATE_RECORD]> = (0..49 * 105 + 103).map(|i| [(i % 251) as u8; STATE_RECORD]).collect();
        let (spans, tick) = ([(0u32, rec.len() as u32)], 10u32); let o = out(tick, &spans, &rec, &[]);
        let mut pk = super::super::pack::Packer::new(Vec::new(), (7, 1, tick, 1));
        pk.push_state_spans(tick, o.spans, o.rec); pk.push_tick_end(tick, o.move_seq, o.x, o.y, o.state, o.layer);
        let (expect, ref_segs) = pk.finish(); assert_eq!(ref_segs, 50, "fixture must be 50 segments");
        let (mut batch, stats) = (IovecBatch::default(), NetStats::default());
        let (total, trunc, _) = batch.stage(0, sink.local_addr().unwrap(), (7, 1, tick, 1), &mut RelArena::default(), tick, &stats, &o);
        assert_eq!((total as usize, trunc), (expect.len(), 0));
        assert!(batch.segs.iter().any(|s| matches!(s, Seg::Ext { .. })), "fixture must take zero-copy path");
        assert_eq!(batch.nmsgs, 2, "50 segments = 46 + 4 -> 2 messages");
        let _ = batch.flush_to(&sender, gso, &stats);
        assert_eq!((stats.tx_drops.load(Ordering::Relaxed), stats.bytes_out.load(Ordering::Relaxed)), (0, expect.len() as u64));
        let (mut got, mut got_n) = (Vec::new(), 0usize); let mut buf = vec![0u8; STATE_SEG + 16];
        while let Ok((n, _)) = sink.recv_from(&mut buf) { got.extend_from_slice(&buf[..n]); got_n += 1; }
        assert_eq!(got_n, 50, "50 datagrams received");
        assert_eq!(got, expect, "reassembled loopback datagrams match Packer byte-for-byte");
    }
    #[test]
    fn multi_client_batch_and_sock_rec_change_flush() {
        let mut sinks = Vec::new();
        for _ in 0..3 {
            let s = UdpSocket::bind("127.0.0.1:0").unwrap(); let v: libc::c_int = 1 << 20;
            unsafe { libc::setsockopt(s.as_raw_fd(), libc::SOL_SOCKET, libc::SO_RCVBUF, &v as *const _ as *const _, std::mem::size_of::<libc::c_int>() as libc::socklen_t) };
            s.set_read_timeout(Some(Duration::from_secs(2))).unwrap(); sinks.push(s);
        }
        let (r1, r2, r3) = (&sinks[0], &sinks[1], &sinks[2]);
        let (s1, s2) = (UdpSocket::bind("127.0.0.1:0").unwrap(), UdpSocket::bind("127.0.0.1:0").unwrap());
        s1.set_nonblocking(true).unwrap(); s2.set_nonblocking(true).unwrap();
        let (g1, g2) = (sockopt::enable_socket_gso(&s1, STATE_SEG as u16), sockopt::enable_socket_gso(&s2, STATE_SEG as u16));
        let (p1, p2) = (s1.local_addr().unwrap().port(), s2.local_addr().unwrap().port());
        let mut rec_a: Vec<[u8; STATE_RECORD]> = (0..210).map(|i| [0x11 ^ (i as u8); STATE_RECORD]).collect();
        let rec_b: Vec<[u8; STATE_RECORD]> = (0..210).map(|i| [0xA0 | (i as u8 & 0x0F); STATE_RECORD]).collect();
        let (sp1, sp2) = ([(0u32, 210u32)], [(200u32, 210u32)]);
        let (sp3, sp4) = ([(0u32, 105u32)], [(105u32, 210u32)]);
        let tick = 10u32;
        let packed = |id: u32, o: &StateOut| -> (Vec<u8>, usize) {
            let mut pk = super::super::pack::Packer::new(Vec::new(), (id, 1, o.tick, 1));
            pk.push_state_spans(o.tick, o.spans, o.rec); pk.push_tick_end(o.tick, o.move_seq, o.x, o.y, o.state, o.layer);
            pk.finish()
        };
        let (e1, n1) = { let o = out(tick, &sp1, &rec_a, &[]); packed(1, &o) };
        let (e2, n2) = { let o = out(tick, &sp2, &rec_a, &[]); packed(2, &o) };
        let (e3, n3) = { let o = out(tick, &sp3, &rec_b, &[]); packed(3, &o) };
        let (e4, n4) = { let o = out(tick, &sp4, &rec_b, &[]); packed(4, &o) };
        let stats = NetStats::default();
        let mut batch = IovecBatch::default();
        let flush = |b: &mut IovecBatch, stats: &NetStats| -> u64 {
            let (sock, gso) = if b.sock == Some(1) { (&s2, g2) } else { (&s1, g1) };
            b.flush_to(sock, gso, stats)
        };
        let mut arena = RelArena::default();
        { let o = out(tick, &sp1, &rec_a, &[]); batch.stage_with(0, r1.local_addr().unwrap(), (1, 1, tick, 1), &mut arena, tick, &stats, &o, &flush); }
        { let o = out(tick, &sp2, &rec_a, &[]); batch.stage_with(0, r2.local_addr().unwrap(), (2, 1, tick, 1), &mut arena, tick, &stats, &o, &flush); }
        assert!(batch.segs.iter().any(|s| matches!(s, Seg::Ext { .. })), "client 1 must use Seg::Ext");
        { let o = out(tick, &sp3, &rec_b, &[]); batch.stage_with(0, r3.local_addr().unwrap(), (3, 1, tick, 1), &mut arena, tick, &stats, &o, &flush); }
        rec_a.fill([0xFF; STATE_RECORD]);
        { let o = out(tick, &sp4, &rec_b, &[]); batch.stage_with(1, r1.local_addr().unwrap(), (4, 1, tick, 1), &mut arena, tick, &stats, &o, &flush); }
        let _ = batch.flush_to(&s2, g2, &stats);
        let drain = |sock: &UdpSocket, n: usize| -> Vec<(u16, Vec<u8>)> {
            let mut v = Vec::new(); let mut buf = vec![0u8; STATE_SEG + 16];
            for _ in 0..n { let (k, from) = sock.recv_from(&mut buf).unwrap(); v.push((from.port(), buf[..k].to_vec())); }
            v
        };
        let by_port = |ds: &[(u16, Vec<u8>)], port: u16| -> (usize, Vec<u8>) {
            let (mut n, mut b) = (0usize, Vec::new());
            for (p, d) in ds { if *p == port { n += 1; b.extend_from_slice(d); } }
            (n, b)
        };
        let d1 = drain(r1, n1 + n4);
        assert!(d1.iter().all(|(p, _)| *p == p1 || *p == p2), "r1 receives only s1/s2");
        assert_eq!(by_port(&d1, p1), (n1, e1), "client 1 flushed on s1 with unpoisoned rec_a");
        assert_eq!(by_port(&d1, p2), (n4, e4), "client 4 left on s2");
        assert_eq!(by_port(&drain(r2, n2), p1), (n2, e2), "client 2 multi-client batch flushed on s1");
        assert_eq!(by_port(&drain(r3, n3), p1), (n3, e3), "client 3 flushed on s1 before socket change");
    }
}
