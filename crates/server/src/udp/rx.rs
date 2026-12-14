//! UDP receive loop: `recvmmsg` batching (Step 02 split).
//!
//! Phase 2.1 fix: every reused `mmsghdr` slot gets its
//! `msg_namelen`/`msg_len` reset before each `recvmmsg` call — the
//! kernel writes back the actual name length, and a stale shorter
//! value would truncate the next sender address on that slot.

use super::session::{IoThread, IDLE_TIMEOUT};
use mio::{Events, Poll};
#[cfg(not(target_os = "linux"))]
use std::io::ErrorKind;
use std::net::SocketAddr;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};


impl IoThread {
    pub(super) fn run(mut self, mut poll: Poll) {
        let mut events = Events::with_capacity(64);
        // Batched RX (exp 0005): recvmmsg over preallocated buffers. Legitimate
        // datagrams are <=1400 B (DGRAM_MAX); anything larger is truncated and
        // will fail parsing downstream, i.e. dropped like other garbage.
        #[cfg(target_os = "linux")]
        let (rx_fd, rx_bufs, rx_addrs, _rx_iovs, mut rx_msgs) = {
            use std::os::fd::AsRawFd;
            const B: usize = 32;
            let fd = self.sock.as_raw_fd();
            let mut bufs: Vec<Vec<u8>> = (0..B).map(|_| vec![0u8; 2048]).collect();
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
            let _ = (&mut bufs, &mut addrs, &mut iovs);
            (fd, bufs, addrs, iovs, msgs)
        };
        #[cfg(not(target_os = "linux"))]
        let mut buf = vec![0u8; 65536];
        let mut last_sweep = Instant::now();
        loop {
            let _ = poll.poll(&mut events, Some(Duration::from_millis(20)));
            if self.h.take_flush() {
                // a new tick: new rate-limit window
                for l in self.sessions.values_mut() {
                    l.msgs = 0;
                    l.bytes = 0;
                }
            }
            #[cfg(target_os = "linux")]
            loop {
                for m in rx_msgs.iter_mut() {
                    m.msg_hdr.msg_namelen = std::mem::size_of::<libc::sockaddr_storage>() as libc::socklen_t;
                    m.msg_len = 0;
                }
                let n = unsafe { libc::recvmmsg(rx_fd, rx_msgs.as_mut_ptr(), rx_msgs.len() as u32, libc::MSG_DONTWAIT, std::ptr::null_mut()) };
                if n <= 0 {
                    break; // WouldBlock, or a transient error (e.g. ICMP unreachable)
                }
                for i in 0..n as usize {
                    let len = (rx_msgs[i].msg_len as usize).min(rx_bufs[i].len());
                    let a = &rx_addrs[i];
                    let addr: Option<SocketAddr> = if a.ss_family == libc::AF_INET as u16 {
                        let s = unsafe { &*(a as *const libc::sockaddr_storage as *const libc::sockaddr_in) };
                        Some(SocketAddr::from((std::net::Ipv4Addr::from(u32::from_be(s.sin_addr.s_addr)), u16::from_be(s.sin_port))))
                    } else if a.ss_family == libc::AF_INET6 as u16 {
                        let s = unsafe { &*(a as *const libc::sockaddr_storage as *const libc::sockaddr_in6) };
                        Some(SocketAddr::from((std::net::Ipv6Addr::from(s.sin6_addr.s6_addr), u16::from_be(s.sin6_port))))
                    } else {
                        None
                    };
                    rx_msgs[i].msg_len = 0;
                    if let Some(addr) = addr {
                        self.stats.bytes_in.fetch_add(len as u64, Ordering::Relaxed);
                        self.on_datagram(&rx_bufs[i][..len], addr);
                    }
                }
                if (n as usize) < rx_msgs.len() {
                    break;
                }
            }
            #[cfg(not(target_os = "linux"))]
            loop {
                match self.sock.recv_from(&mut buf) {
                    Ok((n, addr)) => {
                        self.stats.bytes_in.fetch_add(n as u64, Ordering::Relaxed);
                        self.on_datagram(&buf[..n], addr);
                    }
                    Err(e) if e.kind() == ErrorKind::WouldBlock => break,
                    Err(e) if e.kind() == ErrorKind::Interrupted => continue,
                    Err(_) => break,
                }
            }
            let now = Instant::now();
            if now - last_sweep >= Duration::from_millis(50) {
                last_sweep = now;
                let dead: Vec<SocketAddr> = self
                    .sessions
                    .iter()
                    .filter(|(_, l)| l.s.kill.load(Ordering::Relaxed) || now - l.last_rx > IDLE_TIMEOUT)
                    .map(|(a, _)| *a)
                    .collect();
                for a in dead {
                    self.close(a, true);
                }
            }
            if !self.inbox.is_empty() {
                self.h.inbox.lock().unwrap().append(&mut self.inbox);
            }
        }
    }
}
