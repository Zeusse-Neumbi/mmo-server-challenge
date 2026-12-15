//! Datagram packing (Step 02 split; Phase 2.4 single-copy direct
//! STATE streaming).
//!
//! `Packer` packs one client's tick into DGRAM_MAX-byte GSO segments
//! of one buffer. Reliable frames are packed first (the wire order),
//! then STATE records stream directly from grid-order spans of
//! pre-packed 13-byte records (`push_state_slice`) so every record is
//! copied exactly once; bobber frames (already serialized) and the
//! TICK_END frame follow.

use std::sync::Arc;
use tide::proto::STATE_RECORD;
use tide::udp::*;

/// Frame header of an S_STATE frame: u16 len, u8 op, u32 tick, u16 count.
const STATE_HDR: usize = 9;

/// Everything `send_tick` needs to stream this tick's unreliable tail
/// after the reliable messages, without an intermediate byte buffer.
pub struct StateOut<'a> {
    /// Contiguous grid-order ranges `[a, b)` into `rec`.
    pub spans: &'a [(u32, u32)],
    pub rec: &'a [[u8; STATE_RECORD]],
    /// Pre-serialized S_BOBBERS frames (may be empty).
    pub bob_frames: &'a [u8],
    pub tick: u32,
    pub move_seq: u32,
    pub x: f32,
    pub y: f32,
    pub state: u8,
    pub layer: u8,
}

/// Packs one client's tick into DGRAM_MAX-byte segments of one buffer.
pub struct Packer {
    buf: Vec<u8>,
    start: usize, // where the current datagram begins
    nrel_at: usize,
    n: u16,
    segs: usize,
    hdr: (u32, u32, u32, u32),
    /// Byte offset of the currently open S_STATE frame's length field,
    /// or `usize::MAX` when none is open; its records end the buffer.
    state_at: usize,
    state_count: u32,
    state_tick: u32,
}

impl Packer {
    pub fn new(buf: Vec<u8>, hdr: (u32, u32, u32, u32)) -> Self {
        let mut p = Packer { buf, start: 0, nrel_at: 0, n: 0, segs: 0, hdr, state_at: usize::MAX, state_count: 0, state_tick: 0 };
        p.open();
        p
    }
    fn open(&mut self) {
        self.start = self.buf.len();
        let (s, a, t, r) = self.hdr;
        self.nrel_at = put_data_header(&mut self.buf, s, a, t, r, self.segs as u8, 0);
        self.n = 0;
        self.segs += 1;
    }
    fn room(&self) -> usize {
        DGRAM_MAX - (self.buf.len() - self.start)
    }
    fn has_content(&self) -> bool {
        self.buf.len() - self.start > DATA_HDR
    }
    /// Patch the open STATE frame's length/count (no-op if none open).
    fn flush_state(&mut self) {
        if self.state_at == usize::MAX {
            return;
        }
        let body = (7 + self.state_count as usize * STATE_RECORD) as u16;
        self.buf[self.state_at..self.state_at + 2].copy_from_slice(&body.to_le_bytes());
        let cnt_at = self.state_at + 7;
        self.buf[cnt_at..cnt_at + 2].copy_from_slice(&(self.state_count as u16).to_le_bytes());
        self.state_at = usize::MAX;
        self.state_count = 0;
    }
    /// Close the current datagram (pad it to full size) and start the next.
    fn next(&mut self) {
        self.flush_state();
        set_nrel(&mut self.buf, self.nrel_at, self.n);
        self.buf.resize(self.start + DGRAM_MAX, 0);
        self.open();
    }
    pub fn rel(&mut self, seq: u32, body: &[u8]) {
        self.flush_state();
        if REL_HDR + body.len() > self.room() && self.has_content() {
            self.next();
        }
        put_rel(&mut self.buf, seq, body);
        self.n += 1;
    }
    /// Open a fresh S_STATE frame in the current datagram. The caller
    /// guarantees room for at least one record (or calls `next` first).
    fn open_state(&mut self, tick: u32) {
        debug_assert!(self.state_at == usize::MAX);
        self.state_at = self.buf.len();
        self.state_tick = tick;
        self.state_count = 0;
        self.buf.extend_from_slice(&0u16.to_le_bytes());
        self.buf.push(tide::proto::S_STATE);
        self.buf.extend_from_slice(&tick.to_le_bytes());
        self.buf.extend_from_slice(&0u16.to_le_bytes());
    }
    /// Records that fit in the open STATE frame right now. The frame
    /// header is already written, so `room()` excludes it.
    fn state_fit(&self) -> usize {
        self.room() / STATE_RECORD
    }
    /// Stream one record into the open/next STATE frame (single copy).
    pub fn push_state_one(&mut self, tick: u32, rec: &[u8; STATE_RECORD]) {
        self.push_state_slice(tick, std::slice::from_ref(rec));
    }
    /// Stream a contiguous slice of pre-packed STATE records (one
    /// bulk copy per datagram-fill), splitting frames across segments
    /// so every frame fits one DGRAM_MAX datagram.
    pub fn push_state_slice(&mut self, tick: u32, recs: &[[u8; STATE_RECORD]]) {
        let mut recs = recs;
        while !recs.is_empty() {
            if self.state_at == usize::MAX || self.state_tick != tick {
                self.flush_state();
                if STATE_HDR + STATE_RECORD > self.room() && self.has_content() {
                    self.next();
                }
                self.open_state(tick);
            }
            let fit = self.state_fit();
            if fit == 0 {
                self.next();
                continue;
            }
            let k = fit.min(recs.len());
            // SAFETY: `recs[..k]` are `k * STATE_RECORD` valid bytes.
            let bytes = unsafe { std::slice::from_raw_parts(recs.as_ptr() as *const u8, k * STATE_RECORD) };
            self.buf.extend_from_slice(bytes);
            self.state_count += k as u32;
            recs = &recs[k..];
        }
    }
    /// Stream every span of grid-order records for this tick.
    pub fn push_state_spans(&mut self, tick: u32, spans: &[(u32, u32)], rec: &[[u8; STATE_RECORD]]) {
        for &(a, b) in spans {
            if a < b {
                self.push_state_slice(tick, &rec[a as usize..b as usize]);
            }
        }
    }
    pub fn push_tick_end(&mut self, tick: u32, move_seq: u32, x: f32, y: f32, state: u8, layer: u8) {
        self.flush_state();
        // frame: u16 len + u8 op + u32 tick + u32 seq + f32 x + f32 y + u8 + u8 = 21
        if 21 > self.room() && self.has_content() {
            self.next();
        }
        self.buf.extend_from_slice(&19u16.to_le_bytes());
        self.buf.push(tide::proto::S_TICK_END);
        self.buf.extend_from_slice(&tick.to_le_bytes());
        self.buf.extend_from_slice(&move_seq.to_le_bytes());
        self.buf.extend_from_slice(&x.to_le_bytes());
        self.buf.extend_from_slice(&y.to_le_bytes());
        self.buf.push(state);
        self.buf.push(layer);
    }
    /// Unreliable frames; STATE frames are split by record to fill each datagram.
    pub fn unrel(&mut self, frames: &[u8]) {
        self.flush_state();
        let mut p = 0;
        while p + 2 <= frames.len() {
            let len = 2 + u16::from_le_bytes([frames[p], frames[p + 1]]) as usize;
            let f = &frames[p..p + len];
            p += len;
            if len <= self.room() {
                self.buf.extend_from_slice(f);
                continue;
            }
            if f[2] == tide::proto::S_STATE {
                let tick = u32::from_le_bytes([f[3], f[4], f[5], f[6]]);
                let mut recs = &f[STATE_HDR..];
                while !recs.is_empty() {
                    let fit = self.room().saturating_sub(STATE_HDR) / STATE_RECORD;
                    if fit == 0 {
                        self.next();
                        continue;
                    }
                    let k = fit.min(recs.len() / STATE_RECORD);
                    let body = 1 + 4 + 2 + k * STATE_RECORD;
                    self.buf.extend_from_slice(&(body as u16).to_le_bytes());
                    self.buf.push(tide::proto::S_STATE);
                    self.buf.extend_from_slice(&tick.to_le_bytes());
                    self.buf.extend_from_slice(&(k as u16).to_le_bytes());
                    self.buf.extend_from_slice(&recs[..k * STATE_RECORD]);
                    recs = &recs[k * STATE_RECORD..];
                }
            } else {
                if self.has_content() {
                    self.next();
                }
                self.buf.extend_from_slice(f);
            }
        }
    }
    pub fn finish(mut self) -> (Vec<u8>, usize) {
        self.flush_state();
        set_nrel(&mut self.buf, self.nrel_at, self.n);
        // now we know how many datagrams this tick took
        for k in 0..self.segs {
            self.buf[k * DGRAM_MAX + NSEG_AT] = self.segs as u8;
        }
        (self.buf, self.segs)
    }
}

/// Split this tick's broadcast bytes into shared reliable chunks (once per tick).
pub fn chunk_broadcast(bcast: &[u8]) -> Vec<Arc<Vec<u8>>> {
    let mut v = Vec::new();
    split_frames(bcast, |c| v.push(Arc::new(c.to_vec())));
    v
}
