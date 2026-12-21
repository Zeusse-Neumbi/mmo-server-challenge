//! Bench-only bridges for the full-send mode (Bench v2 B4, #83).
//!
//! Installs loopback UDP port sockets into the production [`SOCKETS`] table
//! without spawning the production RX threads, builds synthetic production
//! `Session`s for benchmark viewers, and exposes socket-buffer/queue helpers.
//! Compiled only with `--features bench`; production never calls this and the
//! default build is unaffected.

use super::session::{set_buffers, Session, SessState, SOCKETS};
use std::net::{SocketAddr, UdpSocket};
use std::sync::atomic::AtomicBool;
use std::sync::Mutex;

/// Production socket-buffer request (`session::SOCK_BUF`), exposed for bench
/// callers; one definition, so it cannot drift.
pub const SOCK_BUF: usize = super::session::SOCK_BUF;

/// Production reliable resend window, exposed for bench fixtures (kept in
/// sync by construction).
pub const RESEND_TICKS: u32 = super::session::RESEND_TICKS;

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

/// Cumulative client ACK (B8): pop `seq < ack`, exactly like the RX
/// `data.ack` path, recycling spare buffers. Returns messages popped.
pub fn ack_upto(s: &Session, ack: u32) -> usize {
    let mut st = s.st.lock().unwrap();
    let mut n = 0;
    while st.out.front().is_some_and(|m| m.seq < ack) {
        let m = st.out.pop_front().unwrap();
        st.out_bytes -= m.body.bytes().len();
        if let super::session::Body::Own(mut v) = m.body {
            if st.spare_rel.len() < 8 { v.clear(); st.spare_rel.push(v); }
        }
        n += 1;
    }
    n
}

/// Current next outgoing sequence: the source of a delayed cumulative ACK.
pub fn next_seq(s: &Session) -> u32 { s.st.lock().unwrap().next_seq }

/// `(depth, queued bytes, messages due for a RESEND at `tick`)`.
pub fn reliable_stats(s: &Session, tick: u32) -> (usize, usize, usize) {
    let st = s.st.lock().unwrap();
    let due = st.out.iter()
        .filter(|m| m.sent_tick != super::session::NEVER && tick.wrapping_sub(m.sent_tick) >= super::session::RESEND_TICKS)
        .count();
    (st.out.len(), st.out_bytes, due)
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
    use crate::udp::{flush_workers, send_tick, StateOut};
    use std::sync::atomic::Ordering;
    use std::time::Duration;
    use tide::proto::STATE_RECORD;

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

    /// Deterministic session/reliable/ack fixture: real `send_tick` lock,
    /// RESEND window and ack path, no false slow-kick, then a real loopback
    /// `flush_workers` send. Sockets are installed once per test process.
    #[test]
    fn send_tick_lock_resend_ack_branch() {
        let port_bufs = install_ports(1).unwrap(); // only SOCKETS user in this test binary
        let sink = UdpSocket::bind("127.0.0.1:0").unwrap();
        set_bufs(&sink, SOCK_BUF);
        let sink_bufs = sock_bufs(&sink);
        sink.set_read_timeout(Some(Duration::from_millis(500))).unwrap();
        eprintln!("port socket (SNDBUF, RCVBUF) {port_bufs:?}; sink {sink_bufs:?}");
        let s = new_session(7, sink.local_addr().unwrap(), 0);
        let net = NetStats::default();
        let rec = vec![[0u8; STATE_RECORD]; 8];
        let spans = [(0u32, 4u32)];
        let out = StateOut { spans: &spans, rec: &rec, bob_frames: &[], tick: 10, move_seq: 0, x: 0.0, y: 0.0, state: 0, layer: 0 };
        let rel = [1u8, 0, 0xA0]; // one reliable Ext frame
        let n1 = send_tick(&s, &[], &[], &rel, 10, &net, &out);
        assert_eq!(out_len(&s).0, 1, "reliable frame queued under the session lock");
        let n2 = send_tick(&s, &[], &[], &[], 11, &net, &out);
        assert!(n2 < n1, "within RESEND_TICKS the frame is not repacked: {n2} < {n1}");
        let n3 = send_tick(&s, &[], &[], &[], 15, &net, &out);
        assert_eq!(n3, n1, "5 ticks later the unacked frame is resent");
        assert_eq!(ack_all(&s), 1);
        assert_eq!(out_len(&s), (0, 0));
        let n4 = send_tick(&s, &[], &[], &[], 16, &net, &out);
        assert_eq!(n4, n2, "acked frame is not packed again");
        // Late ACK (age 8 > RESEND_TICKS): resends refresh sent_tick, so a
        // sent_tick-based ack would never fire; a delayed cumulative seq ack
        // still drains the queue and never false-kicks.
        let rel2 = [1u8, 0, 0xA0, 1, 0, 0xA0];
        send_tick(&s, &[], &[], &rel2, 16, &net, &out);
        assert_eq!(out_len(&s).0, 1, "one reliable chunk holds both small frames");
        assert_eq!(reliable_stats(&s, 17), (1, 6, 0), "within the window nothing is due");
        assert_eq!(reliable_stats(&s, 21).2, 1, "at 5 ticks the chunk is due for resend");
        let (mut ring, mut drained, mut peak) = (std::collections::VecDeque::new(), false, 0);
        for t in 17..=28 {
            send_tick(&s, &[], &[], &[], t, &net, &out); // resends at 21 and 26
            peak = peak.max(reliable_stats(&s, t).0); // sampled before ack, as the workload does
            ring.push_back(next_seq(&s));
            if ring.len() > 8 { drained |= ack_upto(&s, ring.pop_front().unwrap()) > 0; }
        }
        assert_eq!(peak, 1, "post-send backlog peak is seen before the ack");
        assert!(drained, "age-8 cumulative ack pops after >5 ticks");
        assert_eq!(out_len(&s), (0, 0), "queue drained despite resends");
        assert!(!s.kill.load(Ordering::Relaxed), "no false slow-kick/deadlock");
        flush_workers(&net);
        let mut got = 0u64;
        let mut buf = [0u8; 65_536];
        while sink.recv_from(&mut buf).is_ok() {
            got += 1;
        }
        assert!(got > 0, "real loopback datagrams: {got}");
        assert_eq!(net.tx_drops.load(Ordering::Relaxed), 0);
    }
}
