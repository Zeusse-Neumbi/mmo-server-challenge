//! Example-local send staging for `bench_tx` (issue #65).
//!
//! This replicates the production `send_batch` staging in
//! `crates/server/src/udp/tx.rs` (used by `flush_one`/`flush_workers`)
//! exactly, so the v3 engine files can stay byte-identical to the
//! `37d1723` submission mirror: nonblocking `sendmmsg` on an
//! unconnected socket with an explicit destination per message,
//! a UDP_SEGMENT cmsg (`DGRAM_MAX`) only when `segs > 1`, reusable
//! thread-local staging vectors, `WouldBlock` breaks the batch,
//! other errors drop only that entry, and remaining segments are
//! counted as dropped. Callers supply segment counts as from
//! production `Packer::finish`, respecting production `send_tick`
//! MAX_SEGS (40) slicing. The extra `calls` count (one per
//! `sendmmsg` attempt, including EINTR retries — the counter the
//! former engine wrapper added) is what `bench_tx` reports as
//! syscalls; production discards it.
//!
//! The packer is *not* duplicated: callers pack with production
//! `tide_server::udp::Packer` and hand the buffers here.

use std::net::{SocketAddr, UdpSocket};
use tide::udp::DGRAM_MAX;

type Item = (SocketAddr, Vec<u8>, usize);

#[cfg(target_os = "linux")]
thread_local! {
    static SCRATCH: std::cell::RefCell<SendScratch> = std::cell::RefCell::new(SendScratch::default());
}

/// Send one batch of already-packed buffers. Each item is
/// `(dest, buffer, segment count)` as from `Packer::finish`.
/// Buffers are borrowed (never moved), so callers reuse their
/// allocations in place. Returns
/// (dropped segments, kernel bytes, send calls).
#[cfg(target_os = "linux")]
pub fn send_packed_batch(sock: &UdpSocket, batch: &mut [Item]) -> (usize, usize, usize) {
    SCRATCH.with(|sc| send_batch(sock, batch, &mut sc.borrow_mut()))
}

#[cfg(not(target_os = "linux"))]
pub fn send_packed_batch(sock: &UdpSocket, batch: &mut [Item]) -> (usize, usize, usize) {
    let (mut dropped, mut bytes, mut calls) = (0, 0, 0);
    for (addr, buf, _) in batch.iter() {
        for d in buf.chunks(DGRAM_MAX) {
            calls += 1;
            match sock.send_to(d, addr) {
                Ok(n) => bytes += n,
                Err(_) => dropped += 1,
            }
        }
    }
    (dropped, bytes, calls)
}

/// Reusable `sendmmsg` staging buffers, cleared per call (mirrors
/// production `SendScratch` in `udp/tx.rs`).
#[cfg(target_os = "linux")]
#[derive(Default)]
struct SendScratch {
    addrs: Vec<libc::sockaddr_storage>,
    namelens: Vec<libc::socklen_t>,
    iovs: Vec<libc::iovec>,
    cmsgs: Vec<[u64; 4]>,
    msgs: Vec<libc::mmsghdr>,
    segs: Vec<usize>,
}

#[cfg(target_os = "linux")]
impl SendScratch {
    #[inline]
    fn clear(&mut self) {
        self.addrs.clear();
        self.namelens.clear();
        self.iovs.clear();
        self.cmsgs.clear();
        self.msgs.clear();
        self.segs.clear();
    }
    #[inline]
    fn reserve(&mut self, n: usize) {
        if self.addrs.capacity() < n {
            self.addrs.reserve(n - self.addrs.len());
            self.namelens.reserve(n - self.namelens.len());
            self.iovs.reserve(n - self.iovs.len());
            self.cmsgs.reserve(n - self.cmsgs.len());
            self.msgs.reserve(n - self.msgs.len());
            self.segs.reserve(n - self.segs.len());
        }
    }
}

/// Stage a v4/v6 destination into `sockaddr_storage`; returns the
/// `msg_namelen` for it. Zeroes the storage first so no stale bytes leak.
#[cfg(target_os = "linux")]
fn stage_addr(addr: &SocketAddr, ss: &mut libc::sockaddr_storage) -> libc::socklen_t {
    *ss = unsafe { std::mem::zeroed() };
    match addr {
        SocketAddr::V4(v4) => {
            let s = unsafe { &mut *(ss as *mut _ as *mut libc::sockaddr_in) };
            *s = libc::sockaddr_in {
                sin_family: libc::AF_INET as libc::sa_family_t,
                sin_port: v4.port().to_be(),
                sin_addr: libc::in_addr { s_addr: u32::from_ne_bytes(v4.ip().octets()) },
                sin_zero: [0; 8],
            };
            std::mem::size_of::<libc::sockaddr_in>() as libc::socklen_t
        }
        SocketAddr::V6(v6) => {
            let s = unsafe { &mut *(ss as *mut _ as *mut libc::sockaddr_in6) };
            *s = libc::sockaddr_in6 {
                sin6_family: libc::AF_INET6 as libc::sa_family_t,
                sin6_port: v6.port().to_be(),
                sin6_flowinfo: v6.flowinfo(),
                sin6_addr: libc::in6_addr { s6_addr: v6.ip().octets() },
                sin6_scope_id: v6.scope_id(),
            };
            std::mem::size_of::<libc::sockaddr_in6>() as libc::socklen_t
        }
    }
}

/// Production `send_batch` staging, verbatim in behaviour (see
/// module docs), plus the syscall `calls` count for the bench.
#[cfg(target_os = "linux")]
fn send_batch(sock: &UdpSocket, q: &[Item], sc: &mut SendScratch) -> (usize, usize, usize) {
    use std::io::ErrorKind;
    use std::os::fd::AsRawFd;
    const SOL_UDP: libc::c_int = 17;
    const UDP_SEGMENT: libc::c_int = 103;
    sc.clear();
    sc.reserve(q.len());
    for (addr, buf, segs) in q {
        let mut ss: libc::sockaddr_storage = unsafe { std::mem::zeroed() };
        let namelen = stage_addr(addr, &mut ss);
        sc.addrs.push(ss);
        sc.namelens.push(namelen);
        sc.iovs.push(libc::iovec { iov_base: buf.as_ptr() as *mut _, iov_len: buf.len() });
        sc.segs.push(*segs);
        sc.cmsgs.push([0u64; 4]);
    }
    let n = sc.iovs.len();
    sc.msgs.reserve(n - sc.msgs.len());
    for i in 0..n {
        let mut h: libc::msghdr = unsafe { std::mem::zeroed() };
        h.msg_name = &mut sc.addrs[i] as *mut _ as *mut _;
        h.msg_namelen = sc.namelens[i];
        h.msg_iov = &mut sc.iovs[i];
        h.msg_iovlen = 1;
        if sc.segs[i] > 1 {
            unsafe {
                h.msg_control = sc.cmsgs[i].as_mut_ptr() as *mut _;
                h.msg_controllen = libc::CMSG_SPACE(2) as _;
                let c = libc::CMSG_FIRSTHDR(&h);
                (*c).cmsg_level = SOL_UDP;
                (*c).cmsg_type = UDP_SEGMENT;
                (*c).cmsg_len = libc::CMSG_LEN(2) as _;
                std::ptr::write_unaligned(libc::CMSG_DATA(c) as *mut u16, DGRAM_MAX as u16);
            }
        }
        sc.msgs.push(libc::mmsghdr { msg_hdr: h, msg_len: 0 });
    }
    let (mut done, mut bytes, mut skipped, mut calls) = (0usize, 0usize, 0usize, 0usize);
    while done < sc.msgs.len() {
        calls += 1;
        let r = unsafe { libc::sendmmsg(sock.as_raw_fd(), sc.msgs[done..].as_mut_ptr(), (sc.msgs.len() - done) as u32, 0) };
        if r <= 0 {
            match std::io::Error::last_os_error().kind() {
                ErrorKind::Interrupted => continue,
                ErrorKind::WouldBlock => break,
                _ => {
                    skipped += sc.segs[done];
                    done += 1;
                }
            }
            continue;
        }
        for m in &sc.msgs[done..done + r as usize] {
            bytes += m.msg_len as usize;
        }
        done += r as usize;
    }
    (skipped + sc.segs[done..].iter().sum::<usize>(), bytes, calls)
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    use std::time::Duration;
    use tide_server::udp::Packer;

    /// The bench send entry point must deliver exactly the
    /// production `Packer` buffer — same segment count/sizes and
    /// byte content — over a real loopback socket via sendmmsg/GSO.
    /// (Moved here from engine `udp::tx` tests by #65.)
    #[test]
    fn send_packed_batch_delivers_packer_buffer_byte_identical() {
        let recv = UdpSocket::bind("127.0.0.1:0").unwrap();
        recv.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
        let dest = recv.local_addr().unwrap();
        let sender = UdpSocket::bind("127.0.0.1:0").unwrap();
        sender.set_nonblocking(true).unwrap();
        let recs = vec![[9u8; tide::proto::STATE_RECORD]; 300];
        let mut pk = Packer::new(Vec::new(), (7, 1, 42, 2));
        assert!(pk.rel(2, &[1, 0, 0xA0]));
        pk.push_state_slice(42, &recs);
        pk.push_tick_end(42, 3, 1.5, -2.5, 1, 0);
        let (buf, segs) = pk.finish();
        assert!(segs > 1, "300 records must span multiple GSO segments, segs={segs}");
        assert!((segs - 1) * DGRAM_MAX < buf.len() && buf.len() <= segs * DGRAM_MAX, "only the final GSO segment may be short");
        let expect = buf.clone();
        let mut batch = vec![(dest, buf, segs)];
        let (dropped, bytes, calls) = send_packed_batch(&sender, &mut batch);
        assert_eq!((dropped, bytes), (0, expect.len()), "calls={calls}");
        assert!(calls >= 1);
        assert_eq!(batch[0].1, expect, "buffers restored in place for reuse");
        let mut got = Vec::new();
        let mut dgram = vec![0u8; DGRAM_MAX];
        for _ in 0..segs {
            let (n, _) = recv.recv_from(&mut dgram).expect("every GSO segment arrives");
            got.extend_from_slice(&dgram[..n]);
        }
        assert_eq!(got, expect, "loopback segments byte-identical to Packer output");
    }
}
