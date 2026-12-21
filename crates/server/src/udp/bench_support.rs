//! Bench-only bridges for the full-send mode (Bench v2 B4, #83).
//!
//! Installs loopback UDP port sockets into the production [`SOCKETS`] table
//! without spawning the production RX threads, builds synthetic production
//! `Session`s for benchmark viewers, and exposes socket-buffer/queue helpers.
//! Compiled only with `--features bench`; production never calls this and the
//! default build is unaffected.

use super::session::{set_buffers, Session, SessState, SOCKETS, SOCK_BUF};
use std::net::{SocketAddr, UdpSocket};
use std::sync::atomic::AtomicBool;
use std::sync::Mutex;

/// Apply the production socket options (buffers + Linux don't-fragment) at
/// `bytes`: the same helper `udp::start` uses, so bench and production cannot
/// drift.
pub fn set_bufs(s: &UdpSocket, bytes: usize) -> std::io::Result<()> {
    set_buffers(s, bytes)
}

/// Actual `(SO_SNDBUF, SO_RCVBUF)` via `getsockopt` (Linux reports 2× the
/// value requested on set, and the local sysctl may clamp lower). A failed
/// `getsockopt` is returned as an error, never silently reported as `(0, 0)`.
pub fn sock_bufs(s: &UdpSocket) -> std::io::Result<(usize, usize)> {
    #[cfg(unix)]
    {
        use std::os::fd::AsRawFd;
        let get = |opt: libc::c_int| -> std::io::Result<usize> {
            let (mut v, mut len) = (0 as libc::c_int, std::mem::size_of::<libc::c_int>() as libc::socklen_t);
            let r = unsafe { libc::getsockopt(s.as_raw_fd(), libc::SOL_SOCKET, opt, &mut v as *mut _ as *mut _, &mut len) };
            if r == 0 { Ok(v.max(0) as usize) } else { Err(std::io::Error::last_os_error()) }
        };
        Ok((get(libc::SO_SNDBUF)?, get(libc::SO_RCVBUF)?))
    }
    #[cfg(not(unix))]
    {
        let _ = s;
        Err(std::io::Error::from(std::io::ErrorKind::Unsupported))
    }
}

/// Bind `n` nonblocking loopback UDP port sockets with the production socket
/// options and install them as the process `SOCKETS` table (exactly once).
/// Returns each socket's actual `(SO_SNDBUF, SO_RCVBUF)`.
pub fn install_ports(n: usize) -> std::io::Result<Vec<(usize, usize)>> {
    let mut socks = Vec::with_capacity(n);
    for _ in 0..n {
        let s = UdpSocket::bind("127.0.0.1:0")?;
        s.set_nonblocking(true)?;
        set_buffers(&s, SOCK_BUF)?;
        socks.push(s);
    }
    let bufs = socks.iter().map(sock_bufs).collect::<std::io::Result<_>>()?;
    SOCKETS.set(socks).map_err(|_| std::io::Error::other("udp sockets already installed"))?;
    Ok(bufs)
}

/// Synthetic production-style UDP session for one benchmark viewer slot.
pub fn new_session(id: u32, addr: SocketAddr, sock: usize) -> Session {
    Session {
        id,
        addr,
        sock,
        kill: AtomicBool::new(false),
        st: Mutex::new(SessState { next_seq: 1, recv_next: 1, ..Default::default() }),
    }
}

/// Synthetic ideal-client ACK: prune every queued reliable message through
/// the production [`SessState::prune_acked`] path (`seq < ack`, owned buffers
/// recycled into `spare_rel`, cap 8). Returns the number acked. This models an
/// ACK of all queued sequence numbers; no wire ACK is parsed.
pub fn ack_all(s: &Session) -> usize {
    let mut st = s.st.lock().unwrap();
    let before = st.out.len();
    let ack = st.next_seq;
    st.prune_acked(ack);
    before - st.out.len()
}

/// `(queued reliable messages, queued bytes)` for the fixture assertions.
pub fn out_len(s: &Session) -> (usize, usize) {
    let st = s.st.lock().unwrap();
    (st.out.len(), st.out_bytes)
}

/// Pooled reliable buffers available for reuse.
pub fn spare_rel(s: &Session) -> usize {
    s.st.lock().unwrap().spare_rel.len()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::net::NetStats;
    use crate::udp::session::RESEND_TICKS;
    use crate::udp::{bench_send, flush_workers, send_tick, StateOut};
    use std::sync::atomic::Ordering;
    use tide::proto::STATE_RECORD;

    /// Deterministic session/reliable/ack fixture: real `send_tick` lock,
    /// RESEND window and ack path, no false slow-kick, then a real loopback
    /// `flush_workers` send. Sockets are installed once per test process.
    #[test]
    fn send_tick_lock_resend_ack_branch() {
        let port_bufs = install_ports(1).unwrap(); // only SOCKETS user in this test binary
        let sink = UdpSocket::bind("127.0.0.1:0").unwrap();
        set_buffers(&sink, SOCK_BUF).unwrap();
        let sink_bufs = sock_bufs(&sink).unwrap();
        sink.set_nonblocking(true).unwrap();
        eprintln!("port socket (SNDBUF, RCVBUF) {port_bufs:?}; sink {sink_bufs:?}");
        let s = new_session(7, sink.local_addr().unwrap(), 0);
        let net = NetStats::default();
        let rec = vec![[0u8; STATE_RECORD]; 8];
        let spans = [(0u32, 4u32)];
        let out = StateOut { spans: &spans, rec: &rec, bob_frames: &[], tick: 10, move_seq: 0, x: 0.0, y: 0.0, state: 0, layer: 0 };
        let rel = [1u8, 0, 0xA0]; // one reliable Ext frame
        let segs0 = bench_send().segments;
        let t0 = 10;
        let n1 = send_tick(&s, &[], &[], &rel, t0, &net, &out);
        assert_eq!(out_len(&s).0, 1, "reliable frame queued under the session lock");
        let n_suppress = send_tick(&s, &[], &[], &[], t0 + RESEND_TICKS - 1, &net, &out);
        assert!(n_suppress < n1, "within RESEND_TICKS the frame is not repacked: {n_suppress} < {n1}");
        let n_resend = send_tick(&s, &[], &[], &[], t0 + RESEND_TICKS, &net, &out);
        assert_eq!(n_resend, n1, "at RESEND_TICKS the unacked frame is resent");
        assert_eq!(ack_all(&s), 1, "ideal ack prunes seq < next_seq");
        assert_eq!(out_len(&s), (0, 0));
        assert_eq!(spare_rel(&s), 1, "acked owned buffer recycled");
        let n_acked = send_tick(&s, &[], &[], &[], t0 + RESEND_TICKS + 1, &net, &out);
        assert_eq!(n_acked, n_suppress, "acked frame is not packed again");
        let n_reuse = send_tick(&s, &[], &[], &rel, t0 + RESEND_TICKS + 2, &net, &out);
        assert_eq!(n_reuse, n1, "new reliable frame packs from the pooled buffer");
        assert_eq!(spare_rel(&s), 0, "pooled buffer reused");
        assert!(!s.kill.load(Ordering::Relaxed), "no false slow-kick/deadlock");
        flush_workers(&net);
        let mut got = 0u64;
        let mut buf = [0u8; 2048];
        while sink.recv_from(&mut buf).is_ok() {
            got += 1;
        }
        let ticks = [n1, n_suppress, n_resend, n_acked, n_reuse];
        let expected = ticks.iter().filter(|&&n| n > 0).count() as u64;
        assert_eq!(bench_send().segments - segs0, expected, "one staged segment per tick");
        assert_eq!(got, expected, "exact loopback datagram count");
        assert_eq!(net.tx_drops.load(Ordering::Relaxed), 0);
    }

    /// The production ack path in `IoThread::on_datagram`: `seq < ack` is
    /// pruned, owned bodies are recycled (cap 8), in-order reliable input
    /// advances `recv_next`.
    #[test]
    fn on_datagram_ack_prunes_recycles_and_advances() {
        use crate::net::IoHandle;
        use crate::udp::session::{Body, IoThread, Local, RelOut};
        use mio::net::UdpSocket as MioUdp;
        use mio::{Poll, Token, Waker};
        use std::collections::hash_map::RandomState;
        use std::sync::Arc;
        use std::time::Instant;
        use tide::udp::{put_data_header, put_rel, set_nrel};

        let std_sock = UdpSocket::bind("127.0.0.1:0").unwrap();
        std_sock.set_nonblocking(true).unwrap();
        let poll = Poll::new().unwrap();
        let waker = Waker::new(poll.registry(), Token(usize::MAX)).unwrap();
        let mut th = IoThread::new(0, vec![MioUdp::from_std(std_sock)], Arc::new(IoHandle::new(waker)), Arc::new(NetStats::default()), RandomState::new());
        let addr = "127.0.0.1:54321".parse().unwrap();
        let s = Arc::new(new_session(43, addr, 0));
        th.sessions.insert((addr, 0), Local { s: s.clone(), conn: 7, nonce: 9, sock_local: 0, last_rx: Instant::now(), rl_tick: 0, rl_count: 0, bytes: 0 });
        {
            let mut st = s.st.lock().unwrap();
            st.next_seq = 2;
            st.out_bytes = 3;
            st.out.push_back(RelOut { seq: 1, body: Body::Own(vec![1, 0, 0xA0]), sent_tick: 0 });
        }
        let mut d = Vec::new();
        let at = put_data_header(&mut d, 43, 2, 0, 0, 0, 0);
        set_nrel(&mut d, at, 1);
        put_rel(&mut d, 1, &[1, 0, 0xA0]);
        th.on_datagram(&d, addr, 0);
        assert_eq!(out_len(&s), (0, 0), "seq < ack pruned by on_datagram");
        assert_eq!(spare_rel(&s), 1, "acked owned buffer recycled");
        assert_eq!(s.st.lock().unwrap().recv_next, 2, "in-order rel advanced recv_next");
    }
}
