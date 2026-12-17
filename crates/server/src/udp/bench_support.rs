//! Bench-only bridges for the full-send mode (Bench v2 B4, #83).
//!
//! Installs loopback UDP port sockets into the production [`SOCKETS`] table
//! without spawning the production RX threads, builds synthetic production
//! `Session`s for benchmark viewers, and exposes socket-buffer/queue helpers.
//! Compiled only with `--features bench`; production never calls this and the
//! default build is unaffected.

use super::session::{Session, SessState, SOCKETS};
use std::net::{SocketAddr, UdpSocket};
use std::sync::atomic::AtomicBool;
use std::sync::Mutex;

/// Production `session::SOCK_BUF`: 32 MiB, clamped by the kernel/sysctl.
pub const SOCK_BUF: usize = 32 << 20;

#[cfg(unix)]
fn set_opt(s: &UdpSocket, opt: libc::c_int, v: usize) {
    use std::os::fd::AsRawFd;
    let v = v as libc::c_int;
    let sz = std::mem::size_of::<libc::c_int>() as libc::socklen_t;
    unsafe {
        libc::setsockopt(s.as_raw_fd(), libc::SOL_SOCKET, opt, &v as *const _ as *const _, sz);
    }
}

#[cfg(not(unix))]
fn set_opt(_s: &UdpSocket, _opt: i32, _v: usize) {}

/// Apply production-sized send/receive buffers (kernel may clamp).
pub fn set_bufs(s: &UdpSocket, bytes: usize) {
    #[cfg(unix)]
    {
        set_opt(s, libc::SO_SNDBUF, bytes);
        set_opt(s, libc::SO_RCVBUF, bytes);
    }
    #[cfg(not(unix))]
    let _ = (s, bytes);
}

/// Actual `(SO_SNDBUF, SO_RCVBUF)` via `getsockopt` (Linux reports 2× the
/// value requested on set, and the local sysctl may clamp lower).
pub fn sock_bufs(s: &UdpSocket) -> (usize, usize) {
    #[cfg(unix)]
    {
        use std::os::fd::AsRawFd;
        let get = |opt: libc::c_int| {
            let mut v: libc::c_int = 0;
            let mut len = std::mem::size_of::<libc::c_int>() as libc::socklen_t;
            let r = unsafe {
                libc::getsockopt(s.as_raw_fd(), libc::SOL_SOCKET, opt, &mut v as *mut _ as *mut _, &mut len)
            };
            if r == 0 { v.max(0) as usize } else { 0 }
        };
        (get(libc::SO_SNDBUF), get(libc::SO_RCVBUF))
    }
    #[cfg(not(unix))]
    {
        let _ = s;
        (0, 0)
    }
}

/// Bind `n` nonblocking loopback UDP port sockets with production buffers and
/// install them as the process `SOCKETS` table (exactly once). Returns each
/// socket's actual `(SO_SNDBUF, SO_RCVBUF)`.
pub fn install_ports(n: usize) -> std::io::Result<Vec<(usize, usize)>> {
    let mut socks = Vec::with_capacity(n);
    for _ in 0..n {
        let s = UdpSocket::bind("127.0.0.1:0")?;
        s.set_nonblocking(true)?;
        set_bufs(&s, SOCK_BUF);
        socks.push(s);
    }
    let bufs = socks.iter().map(sock_bufs).collect();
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

/// What an ideal client ACK would free: pop every queued reliable message.
/// Returns the number of messages popped.
pub fn ack_all(s: &Session) -> usize {
    let mut st = s.st.lock().unwrap();
    let mut n = 0;
    while let Some(m) = st.out.pop_front() {
        st.out_bytes -= m.body.bytes().len();
        n += 1;
    }
    n
}

/// `(queued reliable messages, queued bytes)` for the fixture assertions.
pub fn out_len(s: &Session) -> (usize, usize) {
    let st = s.st.lock().unwrap();
    (st.out.len(), st.out_bytes)
}
