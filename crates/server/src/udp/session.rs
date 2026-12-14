//! Session table, reliable queue, handshake/bye and rate limits
//! (Step 02 split of the former `udp.rs`).

use crate::net::{next_conn_id, IoHandle, NetEv, NetStats, Peer, MAX_BYTES_PER_TICK, MAX_MSGS_PER_TICK};
use mio::net::UdpSocket as MioUdp;
use mio::{Interest, Poll, Token, Waker};
use std::collections::hash_map::RandomState;
use std::collections::{BTreeMap, HashMap, VecDeque};
use std::hash::{BuildHasher, Hash, Hasher};
use std::net::{SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tide::proto::{for_each_frame, parse_client, CMsg};
use tide::udp::*;


/// Resend an unacked reliable message after this many ticks (clients ack
/// every 100 ms, so this only fires for real losses).
pub(super) const RESEND_TICKS: u32 = 5;
/// Drop a client we haven't heard from in this long.
pub(super) const IDLE_TIMEOUT: Duration = Duration::from_secs(5);
pub(super) const NEVER: u32 = u32::MAX;
const SOCK_BUF: usize = 32 << 20;

pub(super) enum Body {
    Own(Vec<u8>),
    Shared(Arc<Vec<u8>>),
}

impl Body {
    pub(super) fn bytes(&self) -> &[u8] {
        match self {
            Body::Own(v) => v,
            Body::Shared(a) => a,
        }
    }
}

pub(super) struct RelOut {
    pub(super) seq: u32,
    pub(super) body: Body,
    pub(super) sent_tick: u32,
}

#[derive(Default)]
pub struct SessState {
    pub(super) out: VecDeque<RelOut>,
    pub(super) next_seq: u32,
    pub(super) out_bytes: usize,
    pub(super) recv_next: u32,
    pub(super) ooo: BTreeMap<u32, Vec<u8>>,
    /// Pooled reliable-chunk buffers (Phase 2.4): acked `Body::Own`
    /// allocations are recycled here (capacity kept, contents cleared)
    /// instead of freed, so `send_tick` stops allocating per frame.
    pub(super) spare_rel: Vec<Vec<u8>>,
}

pub struct Session {
    pub id: u32,
    pub addr: SocketAddr,
    pub sock: usize,
    pub kill: AtomicBool,
    pub(super) st: Mutex<SessState>,
}

/// The server's sockets, one per port. Fan-out workers send on them too.
static SOCKETS: OnceLock<Vec<UdpSocket>> = OnceLock::new();

pub(super) fn sockets() -> &'static [UdpSocket] {
    SOCKETS.get().map(|v| v.as_slice()).unwrap_or(&[])
}

pub fn start(bind: &str, ports: std::ops::Range<u16>, _senders: usize, stats: Arc<NetStats>) -> std::io::Result<Vec<Arc<IoHandle>>> {
    // Phase 2.1: TX is always inline on the fan-out workers. `_senders`
    // (--senders N) is accepted for CLI compatibility and ignored: the
    // async sender pool and its global RETURNED mutex are deleted.
    let mut socks = Vec::new();
    for port in ports {
        let s = UdpSocket::bind(format!("{bind}:{port}"))?;
        s.set_nonblocking(true)?;
        set_buffers(&s);
        socks.push(s);
    }
    let clones: Vec<UdpSocket> = socks.iter().map(|s| s.try_clone()).collect::<Result<_, _>>()?;
    SOCKETS.set(socks).map_err(|_| std::io::Error::other("udp already started"))?;
    let secret = RandomState::new();
    let mut handles = Vec::new();
    for (i, s) in clones.into_iter().enumerate() {
        let poll = Poll::new()?;
        let waker = Waker::new(poll.registry(), Token(usize::MAX))?;
        let mut sock = MioUdp::from_std(s);
        poll.registry().register(&mut sock, Token(0), Interest::READABLE)?;
        let h = Arc::new(IoHandle::new(waker));
        handles.push(h.clone());
        let (st, secret) = (stats.clone(), secret.clone());
        std::thread::Builder::new()
            .name(format!("udp-{i}"))
            .spawn(move || IoThread::new(i, sock, h, st, secret).run(poll))?;
    }
    Ok(handles)
}

fn set_buffers(s: &UdpSocket) {
    #[cfg(unix)]
    {
        use std::os::fd::AsRawFd;
        let v = SOCK_BUF as libc::c_int;
        let sz = std::mem::size_of::<libc::c_int>() as libc::socklen_t;
        unsafe {
            libc::setsockopt(s.as_raw_fd(), libc::SOL_SOCKET, libc::SO_SNDBUF, &v as *const _ as *const _, sz);
            libc::setsockopt(s.as_raw_fd(), libc::SOL_SOCKET, libc::SO_RCVBUF, &v as *const _ as *const _, sz);
            // Don't-fragment: our datagrams are small enough, and the kernel then
            // skips the hashed IP-id generation it does for every datagram
            #[cfg(target_os = "linux")]
            {
                let df: libc::c_int = libc::IP_PMTUDISC_DO;
                libc::setsockopt(s.as_raw_fd(), libc::IPPROTO_IP, libc::IP_MTU_DISCOVER, &df as *const _ as *const _, sz);
            }
        }
    }
}

pub(super) struct Local {
    pub(super) s: Arc<Session>,
    conn: u32,
    nonce: u64,
    pub(super) last_rx: Instant,
    pub(super) msgs: u32,
    pub(super) bytes: usize,
}

pub(super) struct IoThread {
    pub(super) idx: usize,
    pub(super) sock: MioUdp,
    pub(super) h: Arc<IoHandle>,
    pub(super) stats: Arc<NetStats>,
    pub(super) secret: RandomState,
    pub(super) sessions: HashMap<SocketAddr, Local>,
    pub(super) inbox: Vec<NetEv>,
    pub(super) t0: Instant,
}

impl IoThread {
    pub(super) fn new(idx: usize, sock: MioUdp, h: Arc<IoHandle>, stats: Arc<NetStats>, secret: RandomState) -> Self {
        IoThread { idx, sock, h, stats, secret, sessions: HashMap::new(), inbox: Vec::new(), t0: Instant::now() }
    }

    fn cookie(&self, addr: SocketAddr, nonce: u64, epoch: u64) -> u64 {
        let mut h = self.secret.build_hasher();
        (addr, nonce, epoch).hash(&mut h);
        h.finish()
    }

    fn epoch(&self) -> u64 {
        self.t0.elapsed().as_secs() / 10
    }

    fn reply(&self, addr: SocketAddr, d: &[u8]) {
        let _ = self.sock.send_to(d, addr);
    }

    pub(super) fn close(&mut self, addr: SocketAddr, say_bye: bool) {
        if let Some(l) = self.sessions.remove(&addr) {
            if say_bye {
                let mut d = vec![K_BYE];
                d.extend_from_slice(&l.s.id.to_le_bytes());
                self.reply(addr, &d);
            }
            l.s.kill.store(true, Ordering::Relaxed);
            self.inbox.push(NetEv::Close { conn: l.conn });
            self.stats.closed.fetch_add(1, Ordering::Relaxed);
        }
    }

    pub(super) fn on_datagram(&mut self, d: &[u8], addr: SocketAddr) {
        if d.is_empty() {
            return;
        }
        let u64at = |i: usize| u64::from_le_bytes(d[i..i + 8].try_into().unwrap());
        match d[0] {
            K_HELLO if d.len() >= HELLO_MIN => {
                let nonce = u64at(1);
                let mut r = vec![K_CHALLENGE];
                r.extend_from_slice(&nonce.to_le_bytes());
                r.extend_from_slice(&self.cookie(addr, nonce, self.epoch()).to_le_bytes());
                self.reply(addr, &r);
            }
            K_CONNECT if d.len() >= 17 => {
                let (nonce, cookie) = (u64at(1), u64at(9));
                let e = self.epoch();
                if cookie != self.cookie(addr, nonce, e) && cookie != self.cookie(addr, nonce, e.wrapping_sub(1)) {
                    return;
                }
                if let Some(l) = self.sessions.get(&addr) {
                    if l.nonce == nonce {
                        // our ACCEPT was lost: say it again
                        let mut r = vec![K_ACCEPT];
                        r.extend_from_slice(&nonce.to_le_bytes());
                        r.extend_from_slice(&l.s.id.to_le_bytes());
                        self.reply(addr, &r);
                        return;
                    }
                    self.close(addr, false); // a new connection from the same address
                }
                let conn = next_conn_id();
                let id = (self.cookie(addr, nonce, u64::MAX) as u32) | 1;
                let s = Arc::new(Session {
                    id,
                    addr,
                    sock: self.idx,
                    kill: AtomicBool::new(false),
                    st: Mutex::new(SessState { next_seq: 1, recv_next: 1, ..Default::default() }),
                });
                self.sessions.insert(addr, Local { s: s.clone(), conn, nonce, last_rx: Instant::now(), msgs: 0, bytes: 0 });
                self.stats.accepted.fetch_add(1, Ordering::Relaxed);
                self.inbox.push(NetEv::Open { conn, shared: Peer::Udp(s) });
                let mut r = vec![K_ACCEPT];
                r.extend_from_slice(&nonce.to_le_bytes());
                r.extend_from_slice(&id.to_le_bytes());
                self.reply(addr, &r);
            }
            K_DATA => {
                let Some(data) = parse_data(d) else { return };
                let Some(l) = self.sessions.get_mut(&addr) else { return };
                if data.session != l.s.id {
                    return;
                }
                l.last_rx = Instant::now();
                l.bytes += d.len();
                let conn = l.conn;
                let mut ok = l.bytes <= MAX_BYTES_PER_TICK;
                let mut count = 0u32;
                {
                    let mut st = l.s.st.lock().unwrap();
                    while st.out.front().is_some_and(|m| m.seq < data.ack) {
                        let m = st.out.pop_front().unwrap();
                        st.out_bytes -= m.body.bytes().len();
                        // Recycle the chunk buffer for the next reliable
                        // frame (Phase 2.4 pooled staging; cap the pool).
                        if let Body::Own(mut v) = m.body {
                            if st.spare_rel.len() < 8 {
                                v.clear();
                                st.spare_rel.push(v);
                            }
                        }
                    }
                    for (seq, body) in data.rel {
                        if seq < st.recv_next {
                            continue;
                        }
                        if seq > st.recv_next {
                            if st.ooo.len() < 64 {
                                st.ooo.entry(seq).or_insert_with(|| body.to_vec());
                            }
                            continue;
                        }
                        ok &= deliver(body, conn, &mut self.inbox, &mut count);
                        st.recv_next += 1;
                        loop {
                            let next = st.recv_next;
                            let Some(b) = st.ooo.remove(&next) else { break };
                            ok &= deliver(&b, conn, &mut self.inbox, &mut count);
                            st.recv_next += 1;
                        }
                    }
                }
                l.msgs += count;
                if !ok || l.msgs > MAX_MSGS_PER_TICK {
                    self.close(addr, true);
                }
            }
            K_BYE => {
                if self.sessions.get(&addr).is_some_and(|l| d.len() >= 5 && u32::from_le_bytes(d[1..5].try_into().unwrap()) == l.s.id) {
                    self.close(addr, false);
                }
            }
            _ => {}
        }
    }
}

/// Parse a reliable message's frames into game messages. False on garbage.
fn deliver(body: &[u8], conn: u32, inbox: &mut Vec<NetEv>, count: &mut u32) -> bool {
    match for_each_frame(body, |op, payload| match parse_client(op, payload) {
        Some(CMsg::Ext) => {
            *count += 1;
            true
        }
        Some(msg) => {
            *count += 1;
            inbox.push(NetEv::Msg { conn, msg });
            true
        }
        None => false,
    }) {
        Ok(used) => used == body.len(),
        Err(()) => false,
    }
}
