//! Sender-thread tests (split from `sender.rs` to keep the module <= 500 lines).

use super::*;
use crate::udp::txqueue::TxQueueConfig;
use std::time::Duration;

fn leak_queue(cfg: TxQueueConfig) -> &'static TxQueue {
    Box::leak(Box::new(TxQueue::with_config(cfg)))
}

fn small() -> TxQueueConfig {
    TxQueueConfig {
        max_blocks: 8,
        max_queued_blocks: 8,
        block_bytes: 56_000,
    }
}
fn wait_until(mut f: impl FnMut() -> bool) {
    for _ in 0..3000 {
        if f() {
            return;
        }
        std::thread::sleep(Duration::from_millis(1));
    }
    panic!("timed out waiting");
}

fn push(q: &'static TxQueue, addr: std::net::SocketAddr, data: &[u8]) {
    let mut b = q.acquire().expect("pool slot");
    b.buf_mut().extend_from_slice(data);
    b.set_addr(addr);
    q.try_push(b).unwrap();
}

fn pool(ports: Vec<SenderPort>, senders: usize) -> SenderPool {
    SenderPool::spawn(
        ports,
        SenderConfig { senders, batch: 64 },
        Arc::new(NetStats::default()),
    )
}

#[test]
fn config_defaults_and_clamps() {
    assert_eq!(
        resolve_for(16, None, None, None, 4),
        SenderConfig {
            senders: 4,
            batch: 64
        }
    );
    assert_eq!(resolve_for(16, Some(99), None, None, 4).senders, 8);
    assert_eq!(
        resolve_for(16, None, Some(1), Some(96), 4),
        SenderConfig {
            senders: 2,
            batch: 96
        }
    );
    assert_eq!(
        resolve_for(16, Some(3), Some(8), None, 4).senders,
        3,
        "CLI wins over env"
    );
    assert_eq!(
        resolve_for(2, Some(8), None, None, 4).senders,
        2,
        "one owner per port"
    );
    assert_eq!(resolve_for(0, Some(8), None, None, 4).senders, 0);
    assert_eq!(resolve_for(16, None, None, Some(1000), 4).batch, MAX_BATCH);
}

/// Per-port FIFO across ticks + byte-identical loopback delivery + full
/// recycling accounting (checked_out 0, free+queued = pool, recycled =
/// dequeued).
#[test]
fn per_port_fifo_bytes_identical_and_no_leak() {
    let q = leak_queue(small());
    let recv = UdpSocket::bind("127.0.0.1:0").unwrap();
    let send = UdpSocket::bind("127.0.0.1:0").unwrap();
    recv.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
    let addr = recv.local_addr().unwrap();
    for m in [b"a1".as_slice(), b"b1", b"a2"] {
        push(q, addr, m);
    }
    let p = pool(
        vec![SenderPort {
            q,
            sock: Some(send),
        }],
        1,
    );
    p.wake();
    let mut got = Vec::new();
    let mut buf = [0u8; 2048];
    for _ in 0..3 {
        let (n, _) = recv.recv_from(&mut buf).unwrap();
        got.extend_from_slice(&buf[..n]);
    }
    assert_eq!(got, b"a1b1a2", "FIFO and exact bytes");
    p.shutdown();
    let s = q.stats();
    assert_eq!((s.checked_out_blocks, s.queued_depth), (0, 0));
    assert_eq!(
        s.free_blocks + s.queued_depth,
        3,
        "every block back in the pool"
    );
    assert_eq!(s.recycled_blocks, s.dequeued_blocks);
    assert_eq!(
        p.counters.recycled.load(Ordering::Relaxed),
        p.counters.blocks.load(Ordering::Relaxed)
    );
}

#[test]
fn full_backpressure_recovers_after_drain() {
    let q = leak_queue(TxQueueConfig {
        max_blocks: 4,
        max_queued_blocks: 2,
        block_bytes: 16,
    });
    let addr = "127.0.0.1:7000".parse().unwrap();
    push(q, addr, b"aa");
    push(q, addr, b"bb");
    let mut third = q.acquire().unwrap();
    third.buf_mut().extend_from_slice(b"cc");
    third.set_addr(addr);
    let mut third = q.try_push(third).unwrap_err().into_block();
    assert_eq!(q.stats().backpressure_blocks, 1);
    let p = pool(vec![SenderPort { q, sock: None }], 1);
    p.wake();
    wait_until(|| q.stats().queued_depth == 0);
    // Retry the preserved block once the sender recycled the backlog.
    while let Err(e) = q.try_push(third) {
        third = e.into_block();
        std::thread::sleep(Duration::from_millis(1));
    }
    p.wake();
    wait_until(|| q.stats().queued_depth == 0);
    p.shutdown();
    assert_eq!(q.stats().checked_out_blocks, 0);
}

/// Idle senders sleep (no busy pass), a coalesced wake drains, and shutdown
/// performs a final drain of work enqueued without a wake.
#[test]
fn wake_liveness_idle_and_final_drain() {
    let q = leak_queue(small());
    let addr = "127.0.0.1:7000".parse().unwrap();
    let p = pool(vec![SenderPort { q, sock: None }], 1);
    std::thread::sleep(Duration::from_millis(30));
    assert_eq!(
        p.counters.passes.load(Ordering::Relaxed),
        0,
        "idle sender must not spin"
    );
    assert_eq!(
        p.wake.notifies.load(Ordering::Relaxed),
        0,
        "idle sender must not be woken"
    );
    (0..6).for_each(|_| push(q, addr, b"x"));
    p.wake();
    p.wake(); // coalesced: generations collapse into one drain
    wait_until(|| q.stats().dequeued_blocks >= 6);
    push(q, addr, b"tail"); // no wake: only the shutdown final drain sees it
    p.shutdown();
    assert_eq!(
        (q.stats().queued_depth, q.stats().checked_out_blocks),
        (0, 0)
    );
    assert_eq!(q.stats().dequeued_blocks, q.stats().recycled_blocks);
}

/// Each port is owned by exactly one sender and sends from that port's
/// socket, so the source port is preserved.
#[test]
fn each_port_sends_from_its_own_socket() {
    let recv = UdpSocket::bind("127.0.0.1:0").unwrap();
    recv.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
    let addr = recv.local_addr().unwrap();
    let (q0, q1) = (leak_queue(small()), leak_queue(small()));
    let s0 = UdpSocket::bind("127.0.0.1:0").unwrap();
    let s1 = UdpSocket::bind("127.0.0.1:0").unwrap();
    let mut want = [
        s0.local_addr().unwrap().port(),
        s1.local_addr().unwrap().port(),
    ];
    want.sort();
    push(q0, addr, b"p0");
    push(q1, addr, b"p1");
    let p = pool(
        vec![
            SenderPort {
                q: q0,
                sock: Some(s0),
            },
            SenderPort {
                q: q1,
                sock: Some(s1),
            },
        ],
        2,
    );
    p.wake();
    let mut got = [0u16; 2];
    for g in &mut got {
        *g = recv.recv_from(&mut [0u8; 64]).unwrap().1.port();
    }
    got.sort();
    assert_eq!(got, want);
    p.shutdown();
}

/// Wake edges coalesce: many producer notifications with no drain in between
/// bump the generation (and pay the futex) once, not once per block.
#[test]
fn producer_wakes_coalesce_until_drain() {
    let w = Wake::default();
    for _ in 0..100 {
        w.notify_work();
    }
    assert_eq!(w.notifies.load(Ordering::Relaxed), 1);
    assert!(w.pending.load(Ordering::Relaxed));
    w.pending.store(false, Ordering::Release);
    w.notify_work();
    assert_eq!(w.notifies.load(Ordering::Relaxed), 2);
}

/// Liveness without any tick-end wake: producers only signal `notify_work`
/// on enqueue; the sender must drain the whole concurrent burst, and every
/// block must come back (checked_out 0, recycled == dequeued).
#[test]
fn producer_wake_drains_concurrent_burst_without_tick_end() {
    let q = leak_queue(TxQueueConfig {
        max_blocks: 16,
        max_queued_blocks: 4,
        block_bytes: 1600,
    });
    let addr = "127.0.0.1:7000".parse().unwrap();
    let p = pool(vec![SenderPort { q, sock: None }], 1);
    let per = 100u32;
    std::thread::scope(|s| {
        for _ in 0..2 {
            s.spawn(|| {
                for _ in 0..per {
                    let mut b = loop {
                        match q.acquire() {
                            Some(b) => break b,
                            None => std::thread::yield_now(),
                        }
                    };
                    b.buf_mut().extend_from_slice(b"xx");
                    b.set_addr(addr);
                    loop {
                        match q.try_push(b) {
                            Ok(()) => {
                                p.notify_work();
                                break;
                            }
                            Err(e) => {
                                b = e.into_block();
                                std::thread::yield_now();
                            }
                        }
                    }
                }
            });
        }
    });
    let total = 2 * per as u64;
    wait_until(|| q.stats().dequeued_blocks == total);
    p.shutdown();
    let s = q.stats();
    assert_eq!((s.queued_depth, s.checked_out_blocks), (0, 0));
    assert_eq!((s.enqueued_blocks, s.recycled_blocks), (total, total));
    assert!(s.free_blocks <= 16 && s.high_water_bytes <= q.config().max_queued_bytes());
    assert!(
        p.wake.notifies.load(Ordering::Relaxed) > 0,
        "producer wake actually fired"
    );
    assert!(
        p.counters.passes.load(Ordering::Relaxed) > 0,
        "sender did the drain"
    );
}
