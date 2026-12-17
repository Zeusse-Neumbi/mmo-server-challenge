//! Loopback socket/sink backend for `--mode inline-send` (Bench v2 B4, #83).
//!
//! Binds the 16 (or `--ports`) production-style nonblocking UDP port sockets via
//! the bench-only server hook, plus a discard sink that is drained and counted
//! by one helper thread. No root, no raw sockets, no ENA model: this is local
//! loopback, so the evidence labels the gate `full-send-local`/topology-limited.

use std::net::{SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
#[cfg(not(target_os = "linux"))]
use std::time::Duration;
use tide_server::udp::bench_support;

/// Bound production port sockets and their actual `(SO_SNDBUF, SO_RCVBUF)`.
pub struct Ports {
    pub bufs: Vec<(usize, usize)>,
}

impl Ports {
    pub fn install(n: usize) -> std::io::Result<Self> {
        Ok(Self { bufs: bench_support::install_ports(n)? })
    }

    pub fn sndbuf(&self) -> (usize, usize) {
        let lo = self.bufs.iter().map(|b| b.0).min().unwrap_or(0);
        let hi = self.bufs.iter().map(|b| b.0).max().unwrap_or(0);
        (lo, hi)
    }

    pub fn rcvbuf(&self) -> (usize, usize) {
        let lo = self.bufs.iter().map(|b| b.1).min().unwrap_or(0);
        let hi = self.bufs.iter().map(|b| b.1).max().unwrap_or(0);
        (lo, hi)
    }
}

/// One local discard sink: a bound loopback UDP socket with a large receive
/// buffer, drained by a counting thread so the sender measures the real
/// kernel path instead of immediately hitting a full receive queue.
pub struct DiscardSink {
    addr: SocketAddr,
    recv_buf: (usize, usize),
    stop: Arc<AtomicBool>,
    dgrams: Arc<AtomicU64>,
    bytes: Arc<AtomicU64>,
    handle: Option<std::thread::JoinHandle<()>>,
}

impl DiscardSink {
    pub fn bind(bytes: usize) -> std::io::Result<Self> {
        let sock = UdpSocket::bind("127.0.0.1:0")?;
        bench_support::set_bufs(&sock, bytes);
        let recv_buf = bench_support::sock_bufs(&sock);
        sock.set_nonblocking(true)?;
        let addr = sock.local_addr()?;
        let stop = Arc::new(AtomicBool::new(false));
        let dgrams = Arc::new(AtomicU64::new(0));
        let bytes = Arc::new(AtomicU64::new(0));
        let (st, dg, by) = (stop.clone(), dgrams.clone(), bytes.clone());
        let handle = std::thread::Builder::new()
            .name("bench-sink".into())
            .spawn(move || drain(sock, st, dg, by))?;
        Ok(Self { addr, recv_buf, stop, dgrams, bytes, handle: Some(handle) })
    }

    pub fn addr(&self) -> SocketAddr { self.addr }
    pub fn recv_buf(&self) -> (usize, usize) { self.recv_buf }

    /// Stop and join the drain thread, returning `(datagrams, payload bytes)`.
    pub fn finish(&mut self) -> (u64, u64) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(h) = self.handle.take() { let _ = h.join(); }
        (self.dgrams.load(Ordering::Relaxed), self.bytes.load(Ordering::Relaxed))
    }
}

impl Drop for DiscardSink {
    fn drop(&mut self) { self.finish(); }
}

/// Poll the socket, then drain batches with the kernel `recvmmsg` path.
#[cfg(target_os = "linux")]
fn drain(sock: UdpSocket, stop: Arc<AtomicBool>, dgrams: Arc<AtomicU64>, bytes: Arc<AtomicU64>) {
    use std::os::fd::AsRawFd;
    const N: usize = 64;
    const SZ: usize = 65_536;
    let mut bufs = vec![0u8; N * SZ];
    let mut iovs: Vec<libc::iovec> = (0..N)
        .map(|i| libc::iovec { iov_base: bufs[i * SZ..].as_mut_ptr() as *mut _, iov_len: SZ })
        .collect();
    let mut msgs: Vec<libc::mmsghdr> = (0..N).map(|_| unsafe { std::mem::zeroed() }).collect();
    for i in 0..N {
        msgs[i].msg_hdr.msg_iov = &mut iovs[i];
        msgs[i].msg_hdr.msg_iovlen = 1;
    }
    let fd = sock.as_raw_fd();
    let mut pfd = libc::pollfd { fd, events: libc::POLLIN, revents: 0 };
    loop {
        let pr = unsafe { libc::poll(&mut pfd, 1, 20) };
        if pr > 0 {
            loop {
                let r = unsafe { libc::recvmmsg(fd, msgs.as_mut_ptr(), N as u32, libc::MSG_DONTWAIT, std::ptr::null_mut()) };
                if r <= 0 { break; }
                let mut got = 0u64;
                for m in &msgs[..r as usize] { got += m.msg_len as u64; }
                dgrams.fetch_add(r as u64, Ordering::Relaxed);
                bytes.fetch_add(got, Ordering::Relaxed);
            }
        } else if stop.load(Ordering::Relaxed) {
            break;
        }
    }
}

#[cfg(not(target_os = "linux"))]
fn drain(sock: UdpSocket, stop: Arc<AtomicBool>, dgrams: Arc<AtomicU64>, bytes: Arc<AtomicU64>) {
    sock.set_read_timeout(Some(Duration::from_millis(20))).ok();
    let mut buf = vec![0u8; 65_536];
    loop {
        match sock.recv_from(&mut buf) {
            Ok((n, _)) => {
                dgrams.fetch_add(1, Ordering::Relaxed);
                bytes.fetch_add(n as u64, Ordering::Relaxed);
            }
            Err(_) if stop.load(Ordering::Relaxed) => break,
            Err(_) => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tide::proto::STATE_RECORD;
    use tide_server::net::NetStats;
    use tide_server::udp::{bench_support, flush_workers, send_tick, StateOut};

    /// Tiny deterministic session/reliable/ack fixture: real `send_tick` lock,
    /// resend window and ack path, no false slow-kick, then a real loopback
    /// `flush_workers` send. Sockets are installed once per test process.
    #[test]
    fn send_tick_lock_resend_ack_branch() {
        let _ = bench_support::install_ports(1);
        let mut sink = DiscardSink::bind(1 << 20).unwrap();
        let s = bench_support::new_session(7, sink.addr(), 0);
        let net = NetStats::default();
        let rec = vec![[0u8; STATE_RECORD]; 8];
        let spans = [(0u32, 4u32)];
        let out = StateOut { spans: &spans, rec: &rec, bob_frames: &[], tick: 10, move_seq: 0, x: 0.0, y: 0.0, state: 0, layer: 0 };
        let rel = [1u8, 0, 0xA0]; // one reliable Ext frame
        let n1 = send_tick(&s, &[], &[], &rel, 10, &net, &out);
        assert_eq!(bench_support::out_len(&s).0, 1, "reliable frame queued under the session lock");
        let n2 = send_tick(&s, &[], &[], &[], 11, &net, &out);
        assert!(n2 < n1, "within RESEND_TICKS the frame is not repacked: {n2} < {n1}");
        let n3 = send_tick(&s, &[], &[], &[], 15, &net, &out);
        assert_eq!(n3, n1, "5 ticks later the unacked frame is resent");
        assert_eq!(bench_support::ack_all(&s), 1);
        assert_eq!(bench_support::out_len(&s), (0, 0));
        let n4 = send_tick(&s, &[], &[], &[], 16, &net, &out);
        assert_eq!(n4, n2, "acked frame is not packed again");
        assert!(!s.kill.load(Ordering::Relaxed), "no false slow-kick/deadlock");
        flush_workers(&net);
        let (dgrams, bytes) = sink.finish();
        assert!(dgrams > 0 && bytes > 0, "real loopback datagrams: {dgrams}/{bytes}");
    }
}
