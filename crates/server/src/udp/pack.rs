//! Datagram packing (Step 02 split).

use std::sync::Arc;
use tide::udp::*;


/// Packs one client's tick into DGRAM_MAX-byte segments of one buffer.
pub struct Packer {
    buf: Vec<u8>,
    start: usize, // where the current datagram begins
    nrel_at: usize,
    n: u16,
    segs: usize,
    hdr: (u32, u32, u32, u32),
}

impl Packer {
    pub fn new(buf: Vec<u8>, hdr: (u32, u32, u32, u32)) -> Self {
        let mut p = Packer { buf, start: 0, nrel_at: 0, n: 0, segs: 0, hdr };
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
    /// Close the current datagram (pad it to full size) and start the next.
    fn next(&mut self) {
        set_nrel(&mut self.buf, self.nrel_at, self.n);
        self.buf.resize(self.start + DGRAM_MAX, 0);
        self.open();
    }
    pub fn rel(&mut self, seq: u32, body: &[u8]) {
        if REL_HDR + body.len() > self.room() && self.has_content() {
            self.next();
        }
        put_rel(&mut self.buf, seq, body);
        self.n += 1;
    }
    /// Unreliable frames; STATE frames are split by record to fill each datagram.
    pub fn unrel(&mut self, frames: &[u8]) {
        const STATE_HDR: usize = 3 + 4 + 2;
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
                let tick = &f[3..7];
                let mut recs = &f[STATE_HDR..];
                while !recs.is_empty() {
                    let fit = self.room().saturating_sub(STATE_HDR) / tide::proto::STATE_RECORD;
                    if fit == 0 {
                        self.next();
                        continue;
                    }
                    let k = fit.min(recs.len() / tide::proto::STATE_RECORD);
                    let body = 1 + 4 + 2 + k * tide::proto::STATE_RECORD;
                    self.buf.extend_from_slice(&(body as u16).to_le_bytes());
                    self.buf.push(tide::proto::S_STATE);
                    self.buf.extend_from_slice(tick);
                    self.buf.extend_from_slice(&(k as u16).to_le_bytes());
                    self.buf.extend_from_slice(&recs[..k * tide::proto::STATE_RECORD]);
                    recs = &recs[k * tide::proto::STATE_RECORD..];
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
