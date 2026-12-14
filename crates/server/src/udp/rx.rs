//! UDP receive loop: `epoll` + `recvmmsg` batching (Step 02 split).
//!
//! Phase 2.5: one RX thread owns a chunk of up to 8 sockets (2 threads
//! for the default 16 ports, `min(ports, 2)` in general) registered in
//! a single mio `Poll` (`epoll_create1(EPOLL_CLOEXEC)` on Linux, tokens
//! are thread-local socket indexes). Ready sockets are drained with
//! `recvmmsg` until `EAGAIN`/`EWOULDBLOCK`. Phase 2.1 fix kept: every
//! reused `mmsghdr` slot gets its `msg_namelen`/`msg_len` reset before
//! each `recvmmsg` call — the kernel writes back the actual name
//! length, and a stale shorter value would truncate the next sender
//! address on that slot. Rate-limit windows roll lazily inside
//! `on_datagram` via `CURRENT_TICK` (no per-tick flush scan here).

use super::session::{IoThread, SessionKey, IDLE_TIMEOUT};
use mio::{Events, Poll};
#[cfg(not(target_os = "linux"))]
use std::io::ErrorKind;
use std::net::SocketAddr;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

/// Datagrams per `recvmmsg` call per socket (preallocated once).
#[cfg(target_os = "linux")]
const RX_BATCH: usize = 128;

/// Preallocated `recvmmsg` staging for one socket (Phase 2.5: one per
/// socket owned by this thread; buffers are never reallocated).
#[cfg(target_os = "linux")]
#[allow(dead_code)] // `iovs` storage must outlive the `msg_iov` pointers into it
struct RxBatch {
    bufs: Vec<Vec<u8>>,
    addrs: Vec<libc::sockaddr_storage>,
    iovs: Vec<libc::iovec>,
    msgs: Vec<libc::mmsghdr>,
}

#[cfg(target_os = "linux")]
impl RxBatch {
    fn new() -> Self {
        const B: usize = RX_BATCH;
        // Legitimate datagrams are <=1400 B (DGRAM_MAX); anything larger
        // is truncated and fails parsing downstream, like garbage.
        let bufs: Vec<Vec<u8>> = (0..B).map(|_| vec![0u8; 2048]).collect();
        let mut addrs: Vec<libc::sockaddr_storage> = (0..B).map(|_| unsafe { std::mem::zeroed() }).collect();
        let mut iovs: Vec<libc::iovec> = bufs
            .iter()
            .map(|b| libc::iovec { iov_base: b.as_ptr() as *mut _, iov_len: b.len() })
            .collect();
        let msgs: Vec<libc::mmsghdr> = (0..B)
            .map(|i| {
                let mut h: libc::msghdr = unsafe { std::mem::zeroed() };
                h.msg_name = unsafe { addrs.as_mut_ptr().add(i) } as *mut _;
                h.msg_namelen = std::mem::size_of::<libc::sockaddr_storage>() as libc::socklen_t;
                h.msg_iov = unsafe { iovs.as_mut_ptr().add(i) };
                h.msg_iovlen = 1;
                libc::mmsghdr { msg_hdr: h, msg_len: 0 }
            })
            .collect();
        // SAFETY of the raw pointers into `bufs`/`addrs`/`iovs`: their
        // heap allocations stay put for the batch's lifetime (only the
        // Vec headers move on return; nothing reallocates afterwards),
        // and contents are mutated only through these pointers by the
        // kernel. `iovs` itself is retained in the struct for this.
        RxBatch { bufs, addrs, iovs, msgs }
    }
}

impl IoThread {
    /// Drain one socket with `recvmmsg` until the kernel queue is empty
    /// (`EAGAIN`) or a short batch signals the same.
    #[cfg(target_os = "linux")]
    fn drain_sock(&mut self, local: usize, batch: &mut RxBatch) {
        use std::os::fd::AsRawFd;
        let fd = self.socks[local].as_raw_fd();
        loop {
            for m in batch.msgs.iter_mut() {
                m.msg_hdr.msg_namelen = std::mem::size_of::<libc::sockaddr_storage>() as libc::socklen_t;
                m.msg_len = 0;
            }
            let n = unsafe {
                libc::recvmmsg(fd, batch.msgs.as_mut_ptr(), batch.msgs.len() as u32, libc::MSG_DONTWAIT, std::ptr::null_mut())
            };
            if n <= 0 {
                break; // WouldBlock, or a transient error (e.g. ICMP unreachable)
            }
            for i in 0..n as usize {
                let len = (batch.msgs[i].msg_len as usize).min(batch.bufs[i].len());
                let a = &batch.addrs[i];
                let addr: Option<SocketAddr> = if a.ss_family == libc::AF_INET as u16 {
                    let s = unsafe { &*(a as *const libc::sockaddr_storage as *const libc::sockaddr_in) };
                    Some(SocketAddr::from((std::net::Ipv4Addr::from(u32::from_be(s.sin_addr.s_addr)), u16::from_be(s.sin_port))))
                } else if a.ss_family == libc::AF_INET6 as u16 {
                    let s = unsafe { &*(a as *const libc::sockaddr_storage as *const libc::sockaddr_in6) };
                    Some(SocketAddr::from((std::net::Ipv6Addr::from(s.sin6_addr.s6_addr), u16::from_be(s.sin6_port))))
                } else {
                    None
                };
                batch.msgs[i].msg_len = 0;
                if let Some(addr) = addr {
                    self.stats.bytes_in.fetch_add(len as u64, Ordering::Relaxed);
                    let buf = &batch.bufs[i][..len];
                    self.on_datagram(buf, addr, local);
                }
            }
            if (n as usize) < batch.msgs.len() {
                break;
            }
        }
    }

    pub(super) fn run(mut self, mut poll: Poll) {
        let mut events = Events::with_capacity(64);
        #[cfg(target_os = "linux")]
        let mut batches: Vec<RxBatch> = self.socks.iter().map(|_| RxBatch::new()).collect();
        #[cfg(not(target_os = "linux"))]
        let mut buf = vec![0u8; 65536];
        let mut ready: Vec<usize> = Vec::new();
        let mut last_sweep = Instant::now();
        loop {
            // 20 ms timeout only bounds idle-sweep latency; readiness
            // wakes `poll` immediately. Level-triggered epoll plus
            // drain-to-EAGAIN makes missed wakeups impossible.
            let _ = poll.poll(&mut events, Some(Duration::from_millis(20)));
            ready.clear();
            for ev in events.iter() {
                let local = ev.token().0;
                if local < self.socks.len() && ev.is_readable() {
                    ready.push(local);
                }
            }
            #[cfg(target_os = "linux")]
            for &local in &ready {
                self.drain_sock(local, &mut batches[local]);
            }
            #[cfg(not(target_os = "linux"))]
            for &local in &ready {
                loop {
                    match self.socks[local].recv_from(&mut buf) {
                        Ok((n, addr)) => {
                            self.stats.bytes_in.fetch_add(n as u64, Ordering::Relaxed);
                            self.on_datagram(&buf[..n], addr, local);
                        }
                        Err(e) if e.kind() == ErrorKind::WouldBlock => break,
                        Err(e) if e.kind() == ErrorKind::Interrupted => continue,
                        Err(_) => break,
                    }
                }
            }
            let now = Instant::now();
            if now - last_sweep >= Duration::from_millis(50) {
                last_sweep = now;
                let dead: Vec<SessionKey> = self
                    .sessions
                    .iter()
                    .filter(|(_, l)| l.s.kill.load(Ordering::Relaxed) || now - l.last_rx > IDLE_TIMEOUT)
                    .map(|(k, _)| *k)
                    .collect();
                for (a, sock_local) in dead {
                    self.close(a, sock_local, true);
                }
            }
            if !self.inbox.is_empty() {
                self.h.inbox.lock().unwrap().append(&mut self.inbox);
            }
        }
    }
}
