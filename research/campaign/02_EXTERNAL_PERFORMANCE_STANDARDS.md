# 02 — External performance-engineering standards

**Scope:** a single-box, high-concurrency Rust MMO server in the shape of this
challenge: one AWS `c6in.2xlarge` (8 vCPU, 16 GiB, 12.5 Gbps baseline ENA), a
20 Hz / 50 ms authoritative tick, UDP game state, 150-unit interest radius, one
shared world, bots as players. The public leaderboard top was 22,000 on
2026-12-16 and this fork's reference entry held 19,000; the campaign's working
band is 20k–27k+ (`research/INDEX.md`, `PRD.md`).

**Method:** local challenge documents first (`PRD.md`, `ARCHITECTURE.md`,
`docs/UPSTREAM_CHALLENGE.md`, `docs/CORE.md`, `research/METHOD.md`,
`research/plans/`, `research/experiments/`), then external sources found with
web search. Every external factual claim below links a URL. Anything that is my
own arithmetic or inference is labelled **Inference** or **Speculation**, not
attributed to a source. Where a popular idea did not survive scrutiny I say so.

**Tags used in tables:** `HIGH` = worth doing, `MED` = measure first,
`LOW` = little expected value here, `RISK` = correctness/operational danger,
`BANNED` = excluded by the challenge rules.

---

## Executive summary

1. **The binding resource is the 50 ms tick budget at hotspot peaks, and
   secondarily wire bytes/PPS.** At the official 19k run the server sent
   ~72,056 B/player/s (from `research/experiments/0025-v3-official-19k/`).
   **Inference:** 20,000 × 72 KB/s ≈ 1.44 GB/s ≈ 11.5 Gbps, i.e. ~92% of the
   12.5 Gbps baseline; 27,000 players at the same rate would need ~15.5 Gbps,
   above baseline. Bytes per player per second is therefore a hard
   constraint, not only a tie-breaker.
2. **Normal-kernel UDP done well is the right envelope here.** The external
   record (Cloudflare's 1M pps work, `recvmmsg`/`sendmmsg`, UDP GSO/GRO,
   RSS/RPS/RFS, `SO_REUSEPORT`) shows the kernel path scales when syscalls are
   batched, sockets are steered to the right cores, and buffers are sized to
   the arrival rate. Kernel bypass (DPDK/AF_XDP) is both disallowed here and
   technically awkward on a virtualized ENA NIC; it is not the answer.
3. **Absolute deadlines are table stakes, but timer slack is a real,
   cheap tail lever.** `clock_nanosleep(TIMER_ABSTIME)` is already used here;
   the default 50 µs timer slack still applies to it and can be removed with
   `prctl(PR_SET_TIMERSLACK, 1)`.
4. **Interest management is already at the literature's good end.** The
   150/155 hysteresis, near-every-tick / far-every-4-ticks split, spatial grid
   with dirty cells and persistent previous-tick sets map directly onto the
   standard taxonomy (uniform grid / spatial hash, aura–AOI, hysteresis,
   priority updates). Remaining headroom is mostly in packing and scheduling,
   not in the AOI algorithm itself.
5. **Tail latency must be measured, not inferred.** At 100-way fan-out a 1%
   per-worker straggler hits ~63% of ticks (`The Tail at Scale`). Percentiles
   need HdrHistogram-style recording, coordinated-omission correction in load
   generators, and per-window (not whole-run) reporting.
6. **The benchmark methodology matters as much as the code.** Paired,
   randomized ABBA trials on the same instance, confidence intervals instead of
   point medians, A/A controls, and CV gates are the documented way to avoid
   false wins in noisy cloud environments (Kalibera & Jones; Georges et al.;
   Laaber et al.; Bulej et al.; Mytkowicz et al.).
7. **The local research programme already implements most of the standards
   above** (Bench v2, ABBA runner, CV gates, modeled late ticks, alloc counts,
   host metadata). The largest methodological gaps are true interleaved ABBA
   (the preset runner currently does AAA/BBB), confidence intervals on p99
   metrics, and routine A/A tests.
8. **Avoid the fashionable-but-wrong list:** `MSG_ZEROCOPY` for 1.4 KB
   datagrams (documented to pay off only above ~10 KB), blanket transparent
   huge pages, lock-free MPMC queues everywhere (Vyukov's own queue is not
   lock-free in the formal sense), `SCHED_FIFO` for the tick thread on a
   4-core box (risks starving network softirqs), and io_uring rewrites without
   evidence that syscalls are the bottleneck.

---

## 0. Challenge-specific constraints that filter every idea

| Constraint | Consequence |
|---|---|
| One `c6in.2xlarge`: AWS lists 8 vCPU, 16 GiB, 12.5 Gbps baseline / up to 40 burst, 8 ENA queues, 1 network card ([AWS c6i](https://aws.amazon.com/ec2/instance-types/c6i), [AWS compute specs](https://docs.aws.amazon.com/ec2/latest/instancetypes/co.html), [ENA queues](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ena-queues.html)) | 8 vCPU is 4 physical cores × 2 SMT threads on third-party spec sites ([InstanceFinder](https://instancefinder.com/aws/i/c6in.2xlarge.html)); thread counts above 4 real cores contend. Every core spent spinning is a core not doing AOI or send. |
| Fair play: identical binary/config/path for bots and humans; normal kernel networking only (`epoll`, `recvmmsg`, `sendmmsg`, UDP GSO allowed; no AF_XDP, DPDK, raw sockets, packet-building eBPF, custom kernels, `tc fq` on ENA); `setup.sh` sysctl-only (`ARCHITECTURE.md`, [upstream challenge](https://github.com/arjaythedev/mmo-server-challenge)) | Kernel bypass and bot-specific fast paths are out. Optimizations must be transport- or algorithm-level and shared by the bridge path. |
| Fixed rules: 5 units/tick exact movement, 20 Hz, 150/155 visibility, ≤1400 B datagrams, `TICK_END` every tick, hotspot jumping 3,000 u / 60 s (`docs/CORE.md`) | You cannot change the simulation rate or slow time. Improvements are implementation efficiency only. |
| Scoring: highest 5-minute hold; jitter p95 < 50 ms, p99 < 100 ms; ties on p99 jitter then bytes/player/s (`PRD.md`) | Tail jitter is the primary metric; bytes are both a constraint and a tie-breaker. |
| ≤500 changed code LOC per PR and ≤500 lines per file (`CONTRIBUTING.md`, `scripts/check_file_limits.sh`) | Every recommendation must fit one small leaf PR. Large rewrites (io_uring, new transport) are hard to justify. |

---

## 1. High-performance server architecture

### 1.1 What the external state of the art says

**Event loops and readiness notification.** The classic scaling result is that
readiness APIs with a persistent kernel interest set (`epoll`, `kqueue`) cost
O(ready) per wait instead of O(registered), which is what made the C10K problem
routine ([Kegel, The C10K problem](http://www.kegel.com/c10k.html),
[epoll(7)](https://man7.org/linux/man-pages/man7/epoll.7.html)). Modern practice
is one event loop per core with run-to-completion, batching the readiness set,
and keeping the hot path lock-free and allocation-free.

**Batching beats micro-optimizing syscalls.** Cloudflare's study of receiving
1M UDP pps shows that pinning, using the NIC's multiple RX queues with RSS,
steering flows, using `SO_REUSEPORT`, `recvmmsg`, and sizing socket buffers
moves a naive ~200–370k pps single-queue setup to the million-pps range
([Cloudflare](https://blog.cloudflare.com/how-to-receive-a-million-packets)).
The original `sendmmsg` patch measured ~20% more UDP packets/s at batch 64
versus batch 1 ([LWN](https://lwn.net/Articles/441169)); `recvmmsg` was added for
the same reason ([LWN](https://lwn.net/Articles/334532)).

**io_uring vs epoll is workload-dependent.** io_uring amortizes syscalls over a
shared submission/completion ring and shines at high IOPS or many concurrent
operations ([Axboe, Efficient IO with io_uring](https://kernel.dk/io_uring.pdf)).
But public measurements disagree: some see ~25–65% throughput gains on HTTP
echo ([Seipp](https://ryanseipp.com/posts/iouring-vs-epoll),
[bona](https://blog.victorbona.dev/blog/io-uring-vs-epoll-measured)), others
see no gain or regressions at thousands of sockets
([linux-modern-io-multiplexing](https://github.com/Robert-ML/linux-modern-io-multiplexing),
[Wang](https://wanglong.cv/articles/io-uring-vs-epoll-performance)). The honest
conclusion: fewer syscalls is not automatically more throughput; only a paired
test decides.

**SO_REUSEPORT.** Since Linux 3.9, multiple sockets can bind the same UDP
port and the kernel distributes datagrams by 4-tuple hash, which removes the
single-listener bottleneck ([LWN](https://lwn.net/Articles/542629)). Cloudflare
used it to fix a single NGINX worker taking all load
([Cloudflare](https://blog.cloudflare.com/the-sad-state-of-linux-socket-balancing)).
The catch is flow affinity: during socket add/remove, flows can migrate and
reorder.

**Receive steering.** RSS hashes flows in hardware; RPS spreads protocol
processing in software; RFS steers to the CPU consuming the flow; XPS steers TX
queues ([kernel scaling docs](https://docs.kernel.org/networking/scaling.html)).
This matters when the NIC has fewer queues than cores or when softirq work
lands on the wrong core.

**Kernel bypass caveats.** AF_XDP gives a zero-copy path from the driver into
user space, but zero-copy requires driver/NIC support and a fallback to copy
mode otherwise ([AF_XDP docs](https://www.kernel.org/doc/html/latest/networking/af_xdp.html)).
DPDK takes over the NIC with poll-mode drivers and dedicated cores
([DPDK](https://doc.dpdk.org/guides/prog_guide/ethdev/ethdev.html),
[dpdk.org](http://dpdk.org/)). Both trade the kernel's scheduling for a core
that must poll continuously, and both need a NIC/IOMMU path a Nitro virtual
device may not expose.

**Zero-copy.** `MSG_ZEROCOPY` avoids copies by pinning user pages, but the
kernel documentation says it is generally only effective for writes over
~10 KB, because page accounting and completion notification dominate below
that ([MSG_ZEROCOPY](http://docs.kernel.org/networking/msg_zerocopy.html)). UDP
GSO is the better fit for small datagrams: one large buffer traverses the stack
once and is segmented late ([segmentation offloads](https://docs.kernel.org/networking/segmentation-offloads.html),
[Cloudflare UDP GSO](https://blog.cloudflare.com/accelerating-udp-packet-transmission-for-quic)).

**Cache, NUMA, huge pages.** False sharing is diagnosed with `perf c2c`
([kernel docs](https://docs.kernel.org/kernel-hacking/false-sharing.html)); on
NUMA systems first-touch placement can be better or much worse than interleave
depending on the workload ([ACM Queue](https://queue.acm.org/doi/full/10.1145/2838344.2852078)).
Huge pages reduce TLB pressure for large working sets; real gains show up in
database-style workloads ([Percona](https://www.percona.com/blog/benchmark-postgresql-with-linux-hugepages),
[FOSDEM talk](https://archive.fosdem.org/2019/schedule/event/hugepages_databases/attachments/slides/3038/export/events/attachments/hugepages_databases/slides/3038/Huge_pages_and_databases___FOSDEM19.pdf)),
but transparent huge pages have also been measured as neutral-to-negative for
OLTP and can add `khugepaged` latency spikes
([Percona](https://www.percona.com/blog/settling-the-myth-of-transparent-hugepages-for-databases/)).

**Allocators and arenas.** mimalloc's technical report claims 7% / 14% over
tcmalloc / jemalloc on redis and consistent strength across benchmarks
([Leijen et al.](https://www.microsoft.com/en-us/research/wp-content/uploads/2019/06/mimalloc-tr-v1.pdf)).
The bigger lesson for a game server is to avoid general-purpose allocation in
the tick at all: per-tick arenas, fixed pools and ring buffers dominate.

**Lock-free vs bounded queues.** The Disruptor paper reports ~3 orders of
magnitude lower mean latency and ~8× throughput for a ring-buffer pipeline vs a
queue-based one ([LMAX](https://lmax-exchange.github.io/disruptor/disruptor.html)).
Vyukov's bounded MPMC queue is a good reference design but he notes it is "not
lockfree in the official meaning, just implemented by means of atomic RMW
operations w/o mutexes" ([1024cores](https://www.1024cores.net/home/lock-free-algorithms/queues/bounded-mpmc-queue)).
Bounded queues are the safety property: an unbounded queue turns overload into
memory growth and latency, which is exactly how the v2 server died near 12k
(`research/plans/06-v4-scale/02-tx-pipeline.md`).

**Scheduling.** Work stealing keeps cores busy when task sizes vary, but stolen
tasks lose cache locality ([Tokio runtime docs](https://docs.rs/tokio/latest/tokio/runtime),
[Rayon FAQ](https://github.com/rayon-rs/rayon/blob/main/FAQ.md),
[Tokio scheduler post](https://tokio.rs/blog/2019-10-scheduler)). For a fixed
50 ms tick with a known fan-out, deterministic LPT partitioning (already used
here) is often better than stealing.

### 1.2 Mapping to this challenge

| Idea | Applicability here | Verdict |
|---|---|---|
| `epoll` + `recvmmsg` RX threads, one owner per socket | Already the v3 design (2 RX threads, pinned, batched) | `HIGH`, done |
| `sendmmsg` + UDP GSO on TX, pack once per datagram | Already shipped; GSO max 64 datagrams per call ([udp(7)](https://man7.org/linux/man-pages/man7/udp.7.html)) | `HIGH`, done |
| Spread sends across the tick instead of one burst | Flush batch 8 was −13% fanout vs 32 locally (`research/experiments/0009-flush-pacing/`); it also reduces ENA microbursts | `HIGH`, done; keep sweeping |
| `SO_REUSEPORT` per RX thread | 16 ports exist; multiple sockets per port could scale RX across cores without a dispatcher. Must A/B, watch reordering and session affinity | `MED` |
| RPS/RFS | `ops/tune-linux.sh` already enables RPS only when RX queues < CPUs; c6in.2xlarge has 8 queues for 8 vCPU, so it disables RPS | `HIGH`, done; re-check per instance |
| io_uring for UDP | Allowed by the rules, but the measured literature is mixed and the current path is already batched. Only if profiling shows syscall CPU > ~5% | `MED`, low priority |
| Busy polling (`SO_BUSY_POLL`) | AWS recommends 50–100 µs for latency ([AWS](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ena-improve-network-latency-linux.html), [kernel docs](https://docs.kernel.org/admin-guide/sysctl/net.html)); costs CPU on a 4-core box | `MED`, measure off-CPU first |
| Kernel bypass (DPDK/AF_XDP) | Explicitly outside the rules; also zero-copy may not be supported on ENA; costs a full core | `BANNED` / `RISK` |
| `MSG_ZEROCOPY` | 1,400 B datagrams are far below the ~10 KB break-even | `LOW` |
| Huge pages for big arrays | Working set is a few hundred MiB; TLB pressure plausible but unproven. THP can add jitter | `MED`/`LOW`, measure TLB misses |
| NUMA first-touch | c6in.2xlarge is a small single-NUMA-node VM in practice; pinning + local allocation is enough | `LOW` |
| mimalloc/jemalloc | Only 5–9 allocations/tick were measured (`research/experiments/0021-step02c-rx-pacing-simd/`, `0031`); swap is a one-line A/B but expected wash | `LOW` |
| Bounded SPSC/per-port TX rings | In progress as E2.2/E2.3 (`research/plans/06-v4-scale/02-tx-pipeline.md`); matches Disruptor/1024cores guidance | `HIGH` |
| Work stealing for fan-out | Rayon is already used; LPT work units already balance. Stealing helps only if hotspot skew defeats static split | `MED`/`LOW` |

### 1.3 Flags

- **`RISK`** `SCHED_FIFO` on the tick thread: on 4 physical cores, a
  high-priority spinning tick thread can starve network softirqs and the RX
  threads. The timer-slack man page notes that real-time policies bypass timer
  slack ([PR_SET_TIMERSLACK](https://man7.org/linux/man-pages/man2/PR_SET_TIMERSLACK.2const.html)),
  which is convenient, but the starvation risk is real. Prefer `nice -20` and
  short critical sections.
- **`RISK`** `SO_REUSEPORT` without flow-affinity care: socket restarts can
  move a client's 4-tuple to another socket mid-stream and reorder its inputs.
  With per-client sequence handling this may be tolerable; prove it.
- **`LOW`/hype** io_uring and busy polling when the measured bottleneck is
  fan-out/packing, not syscalls.
- **`BANNED`** DPDK/AF_XDP/raw sockets/`tc fq` (fair-play and deployment rules).

---

## 2. MMO / game-server literature and engineering writeups

> **Naming note:** "DOORBUSTER" is not a published system. In this challenge it
> is a competing submission (#8, officially 20,000 per `research/INDEX.md`).
> The fork's own plan describes it as using TxBlocks, socket-level GSO, 8
> sender threads and `sendmmsg(128)` (`research/plans/06-v4-scale/02-tx-pipeline.md`),
> but that is second-hand. There is no peer-reviewed DOORBUSTER paper; treat its
> internals as unverified. The analogous published system is **Donnybrook**
> (SIGCOMM 2008), summarised below.

### 2.1 What the external record says

- **EVE Online (CCP):** a single-shard MMO with an authoritative server built
  on Stackless Python tasklets. Under overload CCP *slows the game clock* (time
  dilation, TiDi) so the tasklet queue stays short instead of letting the queue
  grow unboundedly; in the Battle of Asakai TiDi hit its 10% floor and the fight
  still completed ([Introducing TiDi](https://www.eveonline.com/news/view/introducing-time-dilation-tidi),
  [TiDi follow-up](https://www.eveonline.com/news/view/time-dilation-hows-that-going),
  [DatacenterKnowledge](https://www.datacenterknowledge.com/servers/experiencing-heavy-server-load-just-slow-down-time)).
  Peak concurrent users reached 65,303 in 2013 ([Engadget](https://www.engadget.com/2013-05-06-eve-online-smashes-pcu-record-during-anniversary-celebrations.html),
  [Wikipedia](http://en.wikipedia.org/wiki/EVE_Online)); 30,000 concurrent on
  one shard was reported in 2006
  ([DatacenterKnowledge](https://www.datacenterknowledge.com/servers/eve-online-30-000-users-on-one-server-shard)).
- **World of Warcraft (Blizzard):** zone servers plus sharding/copies when a
  zone is full; the 2006 Ahn'Qiraj gate event overloaded servers and shaped
  later tooling ([GDC 2021 talk](https://gdcvault.com/play/1027535/),
  [Massively Overpowered summary](https://massivelyop.com/2021/08/27/gdc-2021-war-stories-from-wows-servers)).
  Its inter-server serialization/routing layer is JAM
  ([GDC 2013](https://www.gdcvault.com/play/1017733/Network-Serialization-and-Routing-in)).
  An unofficial operations blog reports a 2.5 Hz game-server tick
  ([Bowling Bash](http://bowling-bash.blogspot.com/2014/07/tidbits-about-wow-backend.html))
  -- useful context, not authoritative.
- **Overwatch (Blizzard):** ECS-based simulation with fixed 16 ms command
  frames (7 ms in tournament mode), client prediction/rollback, a small server
  input buffer, and a "time dilation" feedback signal to clients when inputs
  starve ([GDC 2017](https://www.gdcvault.com/play/1024001/Overwatch-Gameplay-Architecture-and)).
- **Riot Games:** determinism and replay tooling for League of Legends
  (Project Chronobreak) is a well-documented case of making a server
  reproducible for debugging ([Riot](https://www.riotgames.com/en/news/determinism-league-legends-fixing-divergences));
  VALORANT's netcode writeup covers server authority, prediction and lag
  compensation ([Riot Technology](https://technology.riotgames.com/news/peeking-valorants-netcode)).
- **Valve / Source:** classic server-authoritative model with client
  prediction, interpolation and server-side lag compensation rewinding up to
  one second of player history
  ([Source networking](https://developer.valvesoftware.com/wiki/Source_Multiplayer_Networking),
  [Lag compensation](https://developer.valvesoftware.com/wiki/Lag_compensation)).
- **Quake 3:** per-client snapshot history, visibility culling, and delta
  compression against the last snapshot the client acknowledged
  ([jfedor](https://www.jfedor.org/quake3), [Sanglard](https://fabiensanglard.net/quake3/network.php)).
- **Donnybrook (SIGCOMM 2008):** models human attention as a small "interest
  set", sends high-frequency updates only for the few attended objects, and
  uses a game-specific multicast for the rest; simulated up to 900 players
  ([paper](http://ccr.sigcomm.org/online/files/p389-bharambe.pdf),
  [ACM](https://dl.acm.org/doi/10.1145/1402958.1403002)).
- **Space Station 14 / RobustToolbox:** authoritative server, component-state
  replication, PVS culling of entities outside a player's view, Lidgren over
  UDP ([networking docs](https://docs.spacestation14.com/en/ss14-by-example/basic-networking-and-you.html),
  [RobustToolbox](https://github.com/space-wizards/RobustToolbox),
  [PVS overview](https://deepwiki.com/space-wizards/RobustToolbox/1.1-architecture-overview)).
- **Veloren (Rust):** region-subscription entity sync, per-stream priorities
  and promises (reliable/ordered/compressed) over QUIC or TCP
  ([veloren_network](https://docs.veloren.net/veloren_network/),
  [protocol overview](https://deepwiki.com/veloren/veloren/2.1-network-protocol)).
- **Interest-management surveys:** Kuang et al. 2014
  ([ACM CSUR](https://dl.acm.org/doi/10.1145/2535417)) and Boulanger et al. 2006
  ([NetGames](https://dl.acm.org/doi/10.1145/1230040.1230069)); a Cambridge
  thesis summarises the latter as finding tile-based approaches a good
  accuracy/speed compromise ([UCAM-CL-TR-809](https://www.cl.cam.ac.uk/techreports/UCAM-CL-TR-809.pdf)).

### 2.2 Mapping to this challenge

| Idea | Applicability | Verdict |
|---|---|---|
| EVE TiDi (slow the clock) | Impossible: the 20 Hz schedule and exact 5 u/tick movement are frozen, and jitter is measured against absolute due times | `BANNED` mechanically; principle maps to tick shedding/rebase |
| TiDi principle: keep the queue short, degrade gracefully | Already implemented as rebase-after-N + cosmetic shed (`research/experiments/0010-tick-shedding/`); extend to dropping stale *state* updates rather than queueing them | `HIGH` |
| Overwatch: fixed tick, small input buffer, merge stale inputs | Only the input buffer part applies; bots have no prediction. Merge/drop stale MOVE inputs per client instead of unbounded RX backlog | `MED` |
| WoW: shards/zone copies | Explicitly disallowed (one shared world, no shards) | `BANNED` |
| Source: lag compensation / rewind | Not applicable: server-authoritative exact movement, no hitscan. Only relevant to the human bridge's interpolation, not the score | `LOW` |
| Quake 3 delta snapshots against acked baseline | Could cut bytes, but requires ack tracking and per-client baselines; most players move every tick, and the protocol fixes most bytes | `MED`/`RISK` |
| Donnybrook interest sets / priority updates | Already embodied by the 20 Hz near / 5 Hz far rule and the 4-tick cap; the rule leaves little room below 5 Hz | `LOW` (headroom), `HIGH` as validation |
| SS14 PVS / Veloren region subscription | Same family as the existing grid + AOI; confirms the design | `HIGH`, done |
| WoW/EVED scale-out patterns | Not transferable to one box; only operational lessons (hotspot overload, AOI limits) apply | `LOW` |

### 2.3 Flags

- **`LOW`/hype** copying large-studio architectures (shards, databases,
  matchmaking, service meshes): this challenge is one process on one box.
- **`RISK`** delta snapshots against acknowledged baselines: under loss the
  baseline ages, the delta grows, and a wrong baseline corrupts exact positions
  the bots check. The byte win is uncertain because almost everyone moves.
- **Unverified** claims about competitor internals (including DOORBUSTER):
  never cite them as fact in a design decision.

---

## 3. Networking

### 3.1 What the external record says

**Segmentation and batching.** UDP GSO lets one large send traverse the stack
and be split into up to 64 datagrams; the segment size is set with
`UDP_SEGMENT` ([udp(7)](https://man7.org/linux/man-pages/man7/udp.7.html),
[kernel offloads](https://docs.kernel.org/networking/segmentation-offloads.html)).
Cloudflare measured substantial pps gains for QUIC by using UDP GSO
([Cloudflare](https://blog.cloudflare.com/accelerating-udp-packet-transmission-for-quic)).
On receive, UDP GRO is opt-in per socket because it changes datagram
boundaries; the application must handle bundled segments
([Red Hat](https://developers.redhat.com/articles/2021/11/05/improve-udp-performance-rhel-85)).
`recvmmsg`/`sendmmsg` amortize syscalls ([LWN recvmmsg](https://lwn.net/Articles/334532),
[LWN sendmmsg](https://lwn.net/Articles/441169)).

**Socket buffers.** A `SO_RCVBUF` request is capped by `net.core.rmem_max`,
and the kernel doubles the accepted value for bookkeeping; the buffer is a
*time budget*: it absorbs bursts but cannot fix a sustained rate mismatch
([Red Hat UDP tuning](https://docs.redhat.com/en/documentation/Red_Hat_Enterprise_Linux/10/html/network_troubleshooting_and_performance_tuning/tuning-udp-connections),
[socket buffer explainer](https://shredstream.sh/learn/kernel-receive-buffers),
[Baeldung](https://www.baeldung.com/linux/udp-socket-buffer)). `RcvbufErrors`
in `/proc/net/udp` and `nstat` is the fingerprint of buffer overflow.

**Pacing, queue control, backpressure.** CoDel drops based on *sojourn time*
(minimum delay over an interval) rather than queue length, aiming to keep
standing queue near 5 ms ([ACM Queue](https://queue.acm.org/doi/10.1145/2208917.2209336),
[RFC 8289](https://www.rfc-editor.org/rfc/rfc8289.html)); fq_codel adds fair
per-flow queues ([RFC 8290](https://www.rfc-editor.org/rfc/rfc8290.html)).
BBR models bottleneck bandwidth and minimum RTT to avoid bufferbloat, but it is
a TCP sender algorithm ([CACM](https://cacm.acm.org/practice/bbr-congestion-based-congestion-control),
[BBR draft](https://datatracker.ietf.org/doc/html/draft-ietf-ccwg-bbr)).
For UDP game traffic there is no kernel congestion control; the application
must pace and shed. Backoff with jitter prevents synchronised retries
([AWS](https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter));
backoff alone does not fix long-term overload, only reducing work does
([Brooker](https://brooker.co.za/blog/2022/08/11/backoff.html)).

**Reliable layer design.** Real-time games use unreliable, sequenced state
plus a small reliable lane, because waiting for retransmits of state is worse
than losing it ([Gaffer: reliability over UDP](https://gafferongames.com/post/reliability_ordering_and_congestion_avoidance_over_udp),
[Gaffer: snapshot interpolation](https://gafferongames.com/post/snapshot_interpolation)).
KCP is a popular ARQ-over-UDP reference ([KCP](https://github.com/skywind3000/kcp));
QUIC now offers unreliable datagrams inside a congestion-controlled connection
([RFC 9221](https://www.rfc-editor.org/rfc/rfc9221.html)).

**Tail latency and coordinated omission.** Percentiles hide stalls when the
load generator waits for each response before issuing the next request; the
missing samples must be reconstructed from the intended schedule
([Gil Tene, How NOT to Measure Latency](https://www.infoq.com/presentations/latency-pitfalls),
[wrk2](https://github.com/giltene/wrk2),
[ScyllaDB](https://www.scylladb.com/2021/04/22/on-coordinated-omission)).
HdrHistogram records wide ranges at bounded relative error without allocation
([HdrHistogram](https://github.com/HdrHistogram/HdrHistogram)).

**AWS-specific limits.** ENA exposes allowance counters
(`pps_allowance_exceeded`, `bw_in/out_allowance_exceeded`,
`conntrack_allowance_exceeded`) that are the real ceiling
([AWS monitoring](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/monitoring-network-performance-ena.html)).
Single-flow bandwidth is capped (5 Gbps, or 5–10 Gbps depending on protocol
and placement), so aggregate throughput needs many flows
([ENA best practices](https://github.com/amzn/amzn-drivers/blob/master/kernel/linux/ena/ENA_Linux_Best_Practices.rst)).
`c6in.2xlarge` has 8 ENA queues and 4 interfaces
([ENA queues](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ena-queues.html)).
EKS Auto Mode's allowlist (e.g. `net.core.rmem_max` up to 128 MiB,
`netdev_max_backlog` up to 3.24M) is a useful external sanity check on what
AWS considers safe (https://docs.aws.amazon.com/eks/latest/userguide/create-node-class.html).

### 3.2 Mapping to this challenge

| Idea | Applicability | Verdict |
|---|---|---|
| UDP GSO on TX with per-datagram ≤1400 B | Already done; max 64 segments per call | `HIGH`, done |
| Flush batch sweep (8/16/32/64/128) | Local optimum was 8; the external max is 64 per GSO call, and `sendmmsg` batching is separate | `HIGH`, keep paired sweeps |
| `sendmmsg`/`recvmmsg` | Already done | `HIGH`, done |
| UDP GRO on RX | Could cut per-packet cost when many datagrams from one flow arrive per tick, but requires parsing bundles and changes semantics | `MED`/`RISK` |
| Socket buffer sizing | Compute one tick of ingress: at 20k players and ~1 input/tick, 400k pps; each 1.4 KB skb costs ~2.3 KB truesize, so 16 MiB holds ~7k datagrams ≈ 17 ms. That is marginal for a 50 ms tick; monitor `RcvbufErrors` and size to ≥2 ticks with margin | `HIGH` |
| App-level pacing (spread sends across the tick) | The only congestion control available; also reduces ENA microbursts. `tc fq` is banned on ENA | `HIGH`, done via flush batch |
| CoDel/fq_codel on the NIC | Root qdisc is likely fq_codel already on Ubuntu/systemd; changing it is outside sysctl-only `setup.sh`, and `tc fq` is banned. CoDel's *principle* (watch sojourn time) applies to the app's own queue | `LOW`/`BANNED` for tc changes |
| BBR | TCP-only; not applicable to raw UDP game state | `LOW` (concept only) |
| Reliable lane: sequence + ack + selective resend, bounded | The protocol already has a reliable lane; keep the resend buffer bounded and merge superseded state | `HIGH` |
| KCP / QUIC-DATAGRAM as transport | Both are heavier than the fixed custom protocol; QUIC's handshake/CC is overkill for a scoring bot fleet | `LOW` |
| Coordinated-omission-correct load generation | The bot measures `TICK_END` lateness against absolute due time, which is the right shape; ensure bot thread stalls are excluded (already `bot_slow_loop_pct`) | `HIGH` |
| HdrHistogram for p99/p99.9 | Better than ad-hoc percentile arrays; fixed relative error | `HIGH` |
| Monitor ENA allowance counters | The real hardware ceiling; `ethtool -S` in every official run | `HIGH` |
| RPS/RFS/RSS tuning | Already handled; c6in.2xlarge has 8 queues | `HIGH`, done |
| Busy poll | AWS suggests 50–100 µs; costs CPU | `MED` |
| MSG_ZEROCOPY | Below the ~10 KB break-even | `LOW` |

### 3.3 Arithmetic worth keeping (Inference, not sourced)

- 12.5 Gbps = 1.5625 GB/s. At 72 KB/player/s: 1.5625e9 / 72,000 ≈ **21,700
  players** before the bandwidth ceiling; at 46 KB: ≈ **34,000**.
- At 20,000 players and 72 KB/player/s the server is at ~11.5 Gbps, ~92% of
  baseline. **Speculation:** this, not only tick CPU, is why the leaderboard
  clusters around 20–22k. If true, the highest-leverage work is *bytes per
  player* (update priority, packing, far-player cadence within the 4-tick
  rule), and `pps_allowance_exceeded` / `bw_out_allowance_exceeded` should be
  graphed alongside tick time.
- At ~3.6 KB/tick/player and 1,400 B datagrams, ~3 datagrams/tick/player →
  ~60 datagrams/s/player → ~1.2M pps at 20k. GSO makes the *syscall* count tiny
  but the NIC still emits every datagram. **Speculation:** ENA PPS allowance
  may bind before bytes; measure it.

### 3.4 Flags

- **`RISK`** UDP GRO: bundled datagrams break any code that assumes one
  `recv` = one datagram, and the bundle must be parsed with the same framing.
- **`RISK`** oversized GSO buffers: >64 segments fails or splits; the 1,400 B
  rule must hold after segmentation.
- **`LOW`** `tc`/qdisc surgery on ENA: banned and hard to observe.
- **`BANNED`** kernel bypass, raw sockets, packet-building eBPF.

---

## 4. Tick scheduling and jitter

### 4.1 What the external record says

- **Absolute deadlines.** `clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME)` is
  immune to preemption between reading the clock and sleeping, unlike a
  relative `sleep` ([man page](https://man7.org/linux/man-pages/man3/clock_nanosleep.3p.html),
  [BEC Systems](https://bec-systems.com/175/how-to-implement-realtime-periodic-tasks-in-linux-applications)).
- **Timer slack.** Every thread has a timer-slack value; expirations of
  `clock_nanosleep`, `epoll_wait`, futex waits and others may be delayed by up
  to that value to coalesce wakeups. `init`'s default is 50,000 ns and children
  inherit it; `prctl(PR_SET_TIMERSLACK, 1)` reduces it
  ([PR_SET_TIMERSLACK](https://man7.org/linux/man-pages/man2/PR_SET_TIMERSLACK.2const.html),
  [LWN](https://lwn.net/Articles/369549)). Real-time threads are exempt.
- **Sleep overshoot.** Even without slack, a sleep entails a context switch
  and wakeup latency; hybrid sleep-then-spin trades CPU for a tighter deadline
  (common in low-latency trading and audio).
- **Worker pools.** Work stealing adapts to uneven tasks but migrates cache
  lines ([Tokio](https://docs.rs/tokio/latest/tokio/runtime),
  [Rayon](https://github.com/rayon-rs/rayon/blob/main/FAQ.md)).
- **Tick shedding/rebase.** If a tick overruns, running catch-up ticks
  back-to-back compounds the overload and sends stale snapshots. Dropping the
  backlog and resuming at the current deadline converts a death spiral into a
  hiccup. This is the game-loop "spiral of death" problem
  (Game Programming Patterns, [game loop chapter](http://gameprogrammingpatterns.com/game-loop.html)).
- **Percentiles.** Report p95/p99/p99.9/max per window; histograms beat means
  ([Gil Tene](https://www.infoq.com/presentations/latency-pitfalls),
  [HdrHistogram](https://github.com/HdrHistogram/HdrHistogram)).

### 4.2 Mapping to this challenge

| Idea | Applicability | Verdict |
|---|---|---|
| Absolute deadlines (`next += 50 ms`, no drift) | Already implemented (`crates/server/src/game/mod.rs`, exp 0021/0056) | `HIGH`, done |
| `prctl(PR_SET_TIMERSLACK, 1)` on tick/RX/TX threads | Applies to `clock_nanosleep` even with `TIMER_ABSTIME`; a few lines; directly targets p99 jitter | `HIGH` |
| Hybrid sleep + short spin before deadline | Last ~100–200 µs spin costs ≤0.4% of a core at 50 ms period; may cut wakeup jitter | `MED`/`HIGH` |
| Rebase/shed when late | Already default-on (exp 0010); keep and log per-window late counts | `HIGH`, done |
| Never skip simulation; only cosmetic work | Required for exactness; current policy matches | `HIGH` |
| Static LPT partition for fan-out | Already used; avoids stealing migration | `HIGH`, done |
| Work stealing for uneven hotspot work | Rayon already in use; measure whether LPT balance is enough | `MED` |
| Dedicated tick thread, RX threads, sender threads | Already the shape; watch total threads vs 8 vCPU | `HIGH` |
| `SCHED_FIFO` for the tick | Exempts from slack but risks starving softirq on 4 cores | `RISK` |
| Catch-up ticks after a miss | The known anti-pattern; avoid | `LOW` |
| Per-window p99.9 and max | More informative than whole-run p99; the scoring step is the worst window | `HIGH` |

### 4.3 Flags

- **`RISK`** real-time priority or full-core spinning: it steals the very core
  that must run the network softirq.
- **`LOW`** trying to eliminate jitter entirely: the box is a cloud VM with
  SMT and noisy neighbours; measure and bound, don't chase zero.

---

## 5. AOI / interest management

### 5.1 What the external record says

- **Uniform grid / spatial hash** is the standard broad phase for moving
  points: O(1) cell lookup, full rebuild each step is cheap, no hierarchy
  maintenance ([Teschner et al., VMV 2003](https://cgl.ethz.ch/Downloads/Publications/Papers/2003/Tes03/Tes03.pdf)).
- **Aura/AOI with hysteresis** avoids enter/exit thrash at the boundary; the
  DVE literature surveys region-based, aura-based, tile-traversal, Delaunay and
  ray-tracing schemes and their trade-offs
  ([Kuang et al., CSUR 2014](https://dl.acm.org/doi/10.1145/2535417),
  [Boulanger et al., NetGames 2006](https://dl.acm.org/doi/10.1145/1230040.1230069)).
- **Priority/attention-based updates** (Donnybrook) exploit the fact that a
  viewer can only attend to a few objects, sending less important state less
  often ([SIGCOMM 2008](http://ccr.sigcomm.org/online/files/p389-bharambe.pdf)).
- **State delta and quantization** are standard: bit-packed fields, quantized
  positions, deltas against an acknowledged snapshot
  ([Quake 3 protocol](https://www.jfedor.org/quake3),
  [Gaffer: snapshot compression](https://gafferongames.com/post/snapshot_compression)).
- **Flow fields** compute one direction field per goal, so cost is independent
  of the number of agents; used in Supreme Commander 2 for hundreds of units
  ([Emerson, Game AI Pro ch. 23](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter23_Crowd_Pathfinding_and_Steering_Using_Flow_Field_Tiles.pdf)).

### 5.2 Mapping to this challenge

| Idea | Applicability | Verdict |
|---|---|---|
| Uniform grid over the 10,000² world | Already used (25 u terrain cells; 150 u view = 6-cell radius) | `HIGH`, done |
| Dirty-cell rebuild + counting sort into contiguous arrays | Already done (exp 0019); matches broad-phase literature | `HIGH`, done |
| Persistent previous-tick sets ("zero set") | Already done (exp 0015/0020); avoids per-tick allocation and hash churn | `HIGH`, done |
| Hysteresis 150 enter / 155 exit | Required by the rules and exactly the literature's recommendation | `HIGH`, done |
| Temporal hysteresis (far players every 4th tick) | Required and implemented (exp 0002) | `HIGH`, done |
| Near 20 Hz / far 5 Hz priority | The rule's floor is 5 Hz, so Donnybrook-style attention budgeting has little headroom | `LOW` |
| State delta / bit packing | Possibly some bytes, but exact positions and the fixed protocol limit it; must stay loss-tolerant | `MED`/`RISK` |
| Compression beyond quantization (LZ4 etc.) | Per-datagram overhead and CPU likely outweigh gains on 1.4 KB payloads of mostly-incompressible positions | `LOW`, measure |
| Terrain-aware visibility (walls) | The rules are distance-only (150 u); terrain affects movement, not visibility. Do not add occlusion | `BANNED` by the core rules |
| Flow-field navigation ("terrain-flow chasing") | Relevant to bot/NPC steering around terrain, not to the server's per-tick broadcast. The bot is the load generator, not the scored server | `LOW` for score; `MED` for bot realism |
| Hierarchical grid / BVH | Dense hotspot cells can hold hundreds of players; a hierarchy may help the worst cell, but rebuild cost rises | `MED` |
| Spatial hash with timestamps | Alternative rebuild-free structure; current contiguous grid is cache-friendlier | `LOW` |

### 5.3 Flags

- **`LOW`/hype** adding occlusion or line-of-sight: it violates the distance-only
  visibility rule and costs raycasts.
- **`RISK`** delta compression without an ack-safe baseline: exact position
  checks tolerate almost no errors (≤0.2%).
- **`MED`** hierarchical AOI: only if profiling shows hotspot cells dominating.

---

## 6. Benchmark methodology

### 6.1 What the external record says

- **Measurement bias is real and can flip conclusions.** Changing link order
  or environment size changed SPEC results enough to reverse an `-O2` vs
  `-O3` verdict; randomizing the experimental setup is the recommended
  mitigation ([Mytkowicz et al., ASPLOS 2009](https://dl.acm.org/doi/10.1145/1508284.1508275)).
  STABILIZER goes further, re-randomizing code/heap/stack layout at runtime,
  and finds `-O3` vs `-O2` indistinguishable from noise on SPEC CPU2006
  ([Curtsinger & Berger, ASPLOS 2013](https://dl.acm.org/doi/10.1145/2451116.2451141)).
- **Confidence intervals, not point estimates.** Performance differences are
  often ~10% and within run-to-run noise; report CIs and choose repetitions by
  where the variance is ([Kalibera & Jones, ISMM 2013](https://dl.acm.org/doi/10.1145/2555670.2464160),
  [Georges et al., OOPSLA 2007](https://dl.acm.org/doi/10.1145/1297027.1297033)).
- **Cloud variability.** Across AWS/GCE/Azure, microbenchmark CVs ranged from
  0.03% to >100%; paired trials on the same instance detect ≤10% slowdowns with
  high confidence, while unpaired trials need many more instances
  ([Laaber et al., EMSE 2019](https://link.springer.com/article/10.1007/s10664-019-09681-1)).
- **Crossover designs.** AB/BA (and ABBA) designs estimate the treatment
  effect within subject, cancelling between-subject variance, but carryover
  and period effects must be modelled or washed out
  ([AB/BA tutorial](https://cttir.github.io/tutorials/tutorials/experimental-design/crossover-designs.html),
  [AB/BA variance in SE](https://link.springer.com/article/10.1007/s10664-017-9574-5),
  [four-period crossover](https://digitalcommons.wayne.edu/cgi/viewcontent.cgi?article=1080&context=jmasm)).
- **Duet benchmarking.** Running two versions concurrently on the same VM
  exposes both to the same interference and narrowed 99% CIs by 2.3–12.5×
  (ScalaBench) and 23.8–82.4× (SPEC CPU 2017)
  ([Bulej et al., ICPE 2020](https://dl.acm.org/doi/10.1145/3358960.3379132),
  [preprint](https://arxiv.org/abs/2001.05811)).
- **Warmup/steady state.** Separate startup from steady state and discard
  warmup (JIT, page faults, cache warming); use checkpoint-based steady-state
  detection rather than a fixed number of iterations where possible
  ([Georges et al.](https://dl.acm.org/doi/10.1145/1297027.1297033),
  [Kalibera & Jones](https://dl.acm.org/doi/10.1145/2555670.2464160)).
- **Tail latency.** Fan-out makes rare slow components common; measure the
  distribution, not the mean ([Dean & Barroso, CACM 2013](https://cacm.acm.org/magazines/2013/2/160173-the-tail-at-scale/fulltext)).
- **Profiling.** Use on-CPU flame graphs for CPU, off-CPU analysis for blocked
  time ([Brendan Gregg](https://www.brendangregg.com/offcpuanalysis.html),
  [off-CPU flame graphs](https://www.brendangregg.com/FlameGraphs/offcpuflamegraphs.html)),
  `perf c2c` for cache-line contention
  ([kernel docs](https://docs.kernel.org/kernel-hacking/false-sharing.html)),
  and `perf stat` counters per phase.

### 6.2 Mapping to this challenge

| Practice | Current state in this fork | Gap / action | Verdict |
|---|---|---|---|
| Paired A/B on the same host | `research/bench/run.sh`, `cpu_ab.sh` | Presets run AAA/BBB; interleave A B B A per block | `HIGH` |
| Randomized order | Not consistently | Randomize block start and label order | `HIGH` |
| ABBA ×3 pairs with sign consistency | Documented in `METHOD.md` | Enforce per-pair signs, not just medians | `HIGH` |
| A/A controls | Rarely run | Run A/A to estimate false-positive rate per metric | `HIGH` |
| CV gate | <3% CPU, <5% powersave | Keep; add CI width alongside CV | `HIGH` |
| Confidence intervals | Medians and ranges currently | Bootstrap CI for median/mean per metric | `HIGH` |
| Warmup/steady state | Ramp warmup or instant | Report last-N-minute steady state for holds; discard ramp | `MED` |
| Load-generator validity | `bot_slow_loop_pct`, void flags | Keep; add generator-capacity calibration (max pps it can offer) | `HIGH` |
| Open-loop / coordinated omission | Bot measures TICK_END vs absolute due time; inputs are per-client | Verify no closed-loop backoff in the bot's send loop; record expected-interval-corrected latencies | `HIGH` |
| HdrHistogram-style percentiles | CSV p95/p99 fields | Store full histograms per window for p99.9/max | `MED` |
| Per-window tail metrics | 5 s windows exist in Bench v2 | Use worst window (scoring step), not whole-run p99 | `HIGH` |
| Bottleneck profiling | Fan-out phase timers, `perf` optional | Add off-CPU + `perf c2c` to the standard profiling recipe | `MED` |
| Memory/RSS/allocs | RSS and `--count-allocs` | Add `smaps_rollup`/PSS and per-tick alloc histogram | `MED` |
| Host metadata (governor, SMT, noisy neighbours) | Recorded per run | Add steal time, frequency, and co-tenant hints | `MED` |
| Duet/co-located comparison | Not used | Could halve cloud noise for CPU-only benches; needs two copies of the binary | `MED` |
| Stabilizer-style layout randomization | Not used | Too invasive for this project; acknowledge layout bias in microbenches | `LOW` |
| Multiple instances | Official runs are one instance | Local decisions should be confirmed on more than one box when possible | `MED` |

### 6.3 Flags

- **`RISK`** treating a single 5-minute official hold as ground truth: one
  sample cannot separate a 5% effect from host noise. Keep raw logs and prefer
  paired local evidence plus the official run as confirmation.
- **`LOW`/hype** running hundreds of unpaired trials on one noisy box and
  calling it statistics; pairing and CIs matter more than repetition count.
- **`RISK`** optimizing the metric instead of the mechanism (e.g. lowering
  `fanout_ms` by offloading work while bot-observed latency gets worse). The
  local win rule already forbids this.

---

## 7. Prioritized, actionable ideas

Each item is sized to fit one ≤500-LOC PR and states its evidence gate.
`P0` = do next; `P1` = do if the gate shows headroom; `P2` = only with
evidence.

### P0 — high value, low risk

1. **Set timer slack on latency-critical threads** (`prctl(PR_SET_TIMERSLACK, 1)`
   for tick, RX, TX). Expected effect: removes up to 50 µs of wakeup delay from
   `clock_nanosleep`/`epoll_wait`/futex waits. Gate: paired tick p99 and
   TICK_END p99, CV-valid. LOC: tiny.
2. **Hybrid sleep + bounded spin before the tick deadline** (spin only the last
   100–200 µs with `std::hint::spin_loop`). Gate: p99 jitter improves by a
   pre-registered margin; CPU idle cost reported. LOC: small.
3. **Size UDP socket buffers from measured ingress, and dashboard
   `RcvbufErrors`/`nstat`/ENA allowance counters.** At 20k players, 16 MiB is
   only ~17 ms of ingress (Inference). Gate: no `RcvbufErrors` at the scoring
   step; buffer memory bounded. LOC: config + metrics.
4. **Interleaved, randomized ABBA with per-pair signs and an A/A control** in
   the A/B runner. This is methodology, not engine code, but it protects every
   later decision. Gate: A/A false-positive rate <5%.
5. **Bootstrap confidence intervals for primary metrics** (tick p95/p99,
   input p95/p99, fanout p50/p99, bytes/player/s). Gate: the same verdict as
   the sign test on a re-analysis of archived runs.
6. **Full per-window histograms in the load generator** (p99.9, max, per 5 s
   window) so the scoring step, not the run average, is judged. Gate: no
   behaviour change, JSON schema additive.
7. **Keep the bounded TX pipeline (E2.2/E2.3) and reject anything unbounded.**
   Evidence: v2 died near 12k with an unbounded queue; Disruptor/1024cores both
   recommend bounded rings.

### P1 — medium value, must be measured

8. **`SO_REUSEPORT` RX sharding** (N sockets per port, one per RX thread).
   Gate: RX CPU or drop rate improves; no increase in reordered/late inputs;
   per-client affinity test.
9. **UDP GRO on RX** with an explicit segment parser. Gate: RX CPU −5% with
   zero parse errors and identical state; fallback off by default.
10. **Busy polling (`SO_BUSY_POLL` 50 µs) on RX sockets only.** Gate: off-CPU
    time on RX threads shows wakeup latency; tick jitter improves; CPU headroom
    still ≥ the pre-registered margin.
11. **`perf c2c` + off-CPU profiling of a 20k converge run** and a short
    write-up of the top 5 contended lines. Gate: none (diagnostic), but it
    should name the next optimization.
12. **Allocator A/B** (system vs mimalloc) with the existing alloc counters and
    RSS. Gate: ≥3% on the primary metric; otherwise record and reject.
13. **Huge-page A/B for the largest long-lived arrays** (`madvise(MADV_HUGEPAGE)`
    or explicit 2 MiB pages via sysctl). Gate: `perf stat` dTLB misses drop and
    p99 does not regress; revert if `khugepaged` spikes appear.
14. **`io_uring` RX/TX spike** only if syscall CPU is >5% of the tick. Gate:
    paired A/B on syscall count and tick p50/p99; otherwise stop early.

### P2 / not recommended

15. **Kernel bypass (AF_XDP/DPDK/raw sockets/eBPF packet building).**
    `BANNED` by the rules; technically uncertain on ENA; costs a polling core.
16. **`SCHED_FIFO` on the tick thread.** `RISK` of starving softirq on 4 cores.
17. **`MSG_ZEROCOPY` for 1.4 KB datagrams.** Below the documented ~10 KB
    break-even.
18. **Blanket transparent huge pages / NUMA interleave.** Evidence is mixed
    and the VM is small; measure before enabling.
19. **Lock-free MPMC everywhere.** Prefer SPSC or bounded per-port rings;
    Vyukov's MPMC is not formally lock-free.
20. **Full delta-snapshot protocol rework.** High complexity, uncertain byte
    win, exactness risk.
21. **Time dilation / sharding / instancing.** Excluded by the frozen rules.
22. **Flow-field navigation as a server optimization.** It is a bot/NPC
    movement technique; the scored server does not pathfind bots.

---

## 8. What the sources collectively say to *not* do

- Do not add unbounded queues "to be safe": they convert overload into memory
  growth and latency ([1024cores](https://www.1024cores.net/home/lock-free-algorithms/queues/bounded-mpmc-queue),
  local v2 post-mortem).
- Do not chase syscalls with io_uring if the profile is fan-out/packing: the
  measured literature is mixed ([Wang](https://wanglong.cv/articles/io-uring-vs-epoll-performance),
  [Seipp](https://ryanseipp.com/posts/iouring-vs-epoll)).
- Do not trust a single benchmark order: link order and environment can flip a
  verdict ([Mytkowicz](https://dl.acm.org/doi/10.1145/1508284.1508275)).
- Do not report a mean or a point median without a CI in a noisy cloud
  ([Kalibera & Jones](https://dl.acm.org/doi/10.1145/2555670.2464160),
  [Laaber](https://link.springer.com/article/10.1007/s10664-019-09681-1)).
- Do not let the load generator coordinate with the server: it hides exactly
  the stalls the score punishes ([Gil Tene](https://www.infoq.com/presentations/latency-pitfalls)).
- Do not spend a core on polling or real-time priority unless the off-CPU data
  says wakeup latency is the problem.

---

## References

**Networking and kernel**

1. Cloudflare, *How to receive a million packets per second* — https://blog.cloudflare.com/how-to-receive-a-million-packets
2. Linux kernel, *Segmentation Offloads* — https://docs.kernel.org/networking/segmentation-offloads.html
3. Cloudflare, *Accelerating UDP packet transmission for QUIC* — https://blog.cloudflare.com/accelerating-udp-packet-transmission-for-quic
4. `udp(7)` man page (UDP_SEGMENT, UDP_GRO) — https://man7.org/linux/man-pages/man7/udp.7.html
5. LWN, *The SO_REUSEPORT socket option* — https://lwn.net/Articles/542629
6. Cloudflare, *Why does one NGINX worker take all the load?* — https://blog.cloudflare.com/the-sad-state-of-linux-socket-balancing
7. Linux kernel, *Scaling in the Linux Networking Stack* (RSS/RPS/RFS/XPS) — https://docs.kernel.org/networking/scaling.html
8. Linux kernel, *NAPI* (busy polling) — https://docs.kernel.org/networking/napi.html
9. Linux kernel, `/proc/sys/net` documentation — https://docs.kernel.org/admin-guide/sysctl/net.html
10. Linux kernel, *MSG_ZEROCOPY* — http://docs.kernel.org/networking/msg_zerocopy.html
11. Linux kernel, *AF_XDP* — https://www.kernel.org/doc/html/latest/networking/af_xdp.html
12. DPDK, *Poll Mode Driver* — https://doc.dpdk.org/guides/prog_guide/ethdev/ethdev.html ; project site — http://dpdk.org/
13. Jens Axboe, *Efficient IO with io_uring* — https://kernel.dk/io_uring.pdf
14. LWN, *New socket API: recvmmsg* — https://lwn.net/Articles/334532
15. LWN, *net: Add sendmmsg socket system call* — https://lwn.net/Articles/441169
16. Dan Kegel, *The C10K problem* — http://www.kegel.com/c10k.html
17. `epoll(7)` man page — https://man7.org/linux/man-pages/man7/epoll.7.html
18. Linux kernel, *False Sharing* (perf c2c) — https://docs.kernel.org/kernel-hacking/false-sharing.html

**Server architecture, memory and concurrency**

19. ACM Queue, *Challenges of Memory Management on Modern NUMA Systems* — https://queue.acm.org/doi/full/10.1145/2838344.2852078
20. Daan Leijen et al., *Mimalloc: Free List Sharding in Action* — https://www.microsoft.com/en-us/research/wp-content/uploads/2019/06/mimalloc-tr-v1.pdf
21. LMAX, *Disruptor technical paper* — https://lmax-exchange.github.io/disruptor/disruptor.html
22. Dmitry Vyukov, *Bounded MPMC queue* — https://www.1024cores.net/home/lock-free-algorithms/queues/bounded-mpmc-queue
23. Tokio, *Runtime* (work stealing) — https://docs.rs/tokio/latest/tokio/runtime
24. Rayon FAQ, *How does Rayon balance work?* — https://github.com/rayon-rs/rayon/blob/main/FAQ.md
25. Tokio, *Making the Tokio scheduler 10x faster* — https://tokio.rs/blog/2019-10-scheduler

**Games, MMOs and interest management**

26. CCP, *Introducing Time Dilation (TiDi)* — https://www.eveonline.com/news/view/introducing-time-dilation-tidi
27. CCP, *Time Dilation – How's That Going?* — https://www.eveonline.com/news/view/time-dilation-hows-that-going
28. DatacenterKnowledge, *Experiencing Heavy Server Load? Just Slow Down Time* — https://www.datacenterknowledge.com/servers/experiencing-heavy-server-load-just-slow-down-time
29. Engadget, *EVE Online smashes PCU record* (65,303) — https://www.engadget.com/2013-05-06-eve-online-smashes-pcu-record-during-anniversary-celebrations.html
30. DatacenterKnowledge, *EVE Online: 30,000 Users on One Server Shard* — https://www.datacenterknowledge.com/servers/eve-online-30-000-users-on-one-server-shard
31. Timothy Ford, *Overwatch Gameplay Architecture and Netcode* (GDC 2017) — https://www.gdcvault.com/play/1024001/Overwatch-Gameplay-Architecture-and
32. Riot Games, *Determinism in League of Legends: Fixing Divergences* — https://www.riotgames.com/en/news/determinism-league-legends-fixing-divergences
33. Riot Technology, *Peeking into VALORANT's Netcode* — https://technology.riotgames.com/news/peeking-valorants-netcode
34. Valve, *Source Multiplayer Networking* — https://developer.valvesoftware.com/wiki/Source_Multiplayer_Networking
35. Valve, *Lag Compensation* — https://developer.valvesoftware.com/wiki/Lag_Compensation
36. jfedor, *Quake 3 Network Protocol* — https://www.jfedor.org/quake3
37. Fabien Sanglard, *Quake 3 Source Code Review: Network Model* — https://fabiensanglard.net/quake3/network.php
38. Bharambe et al., *Donnybrook: Enabling Large-Scale, High-Speed, Peer-to-Peer Games* (SIGCOMM 2008) — http://ccr.sigcomm.org/online/files/p389-bharambe.pdf
39. Space Wizards, *Basic Networking and You* (SS14) — https://docs.spacestation14.com/en/ss14-by-example/basic-networking-and-you.html
40. RobustToolbox repository — https://github.com/space-wizards/RobustToolbox
41. Veloren, `veloren_network` docs — https://docs.veloren.net/veloren_network/
42. Kuang et al., *Interest Management for Distributed Virtual Environments: A Survey* (CSUR 2014) — https://dl.acm.org/doi/10.1145/2535417
43. Boulanger et al., *Comparing Interest Management Algorithms for Massively Multiplayer Games* (NetGames 2006) — https://dl.acm.org/doi/10.1145/1230040.1230069
44. UCAM-CL-TR-809, *Distributed Virtual Environment Scalability and Security* — https://www.cl.cam.ac.uk/techreports/UCAM-CL-TR-809.pdf
45. Teschner et al., *Optimized Spatial Hashing for Collision Detection of Deformable Objects* (VMV 2003) — https://cgl.ethz.ch/Downloads/Publications/Papers/2003/Tes03/Tes03.pdf
46. Elijah Emerson, *Crowd Pathfinding and Steering Using Flow Field Tiles* (Game AI Pro 23) — http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter23_Crowd_Pathfinding_and_Steering_Using_Flow_Field_Tiles.pdf
47. Gaffer On Games, *Snapshot Interpolation* — https://gafferongames.com/post/snapshot_interpolation
48. Gaffer On Games, *Reliability, Ordering and Congestion Avoidance over UDP* — https://gafferongames.com/post/reliability_ordering_and_congestion_avoidance_over_udp
49. Gaffer On Games, *Snapshot Compression* — https://gafferongames.com/post/snapshot_compression
50. KCP, *A Fast and Reliable ARQ Protocol* — https://github.com/skywind3000/kcp
51. RFC 9221, *An Unreliable Datagram Extension to QUIC* — https://www.rfc-editor.org/rfc/rfc9221.html

**Queueing, congestion and tail latency**

52. Nichols & Jacobson, *Controlling Queue Delay* (ACM Queue 2012) — https://queue.acm.org/doi/10.1145/2208917.2209336
53. RFC 8289, *Controlled Delay Active Queue Management* — https://www.rfc-editor.org/rfc/rfc8289.html
54. RFC 8290, *The Flow Queue CoDel Packet Scheduler and AQM Algorithm* — https://www.rfc-editor.org/rfc/rfc8290.html
55. Cardwell et al., *BBR: Congestion-Based Congestion Control* (ACM Queue) — https://queue.acm.org/doi/10.1145/3012426.3022184
56. IETF, *BBR Congestion Control* draft — https://datatracker.ietf.org/doc/html/draft-ietf-ccwg-bbr
57. Dean & Barroso, *The Tail at Scale* (CACM 2013) — https://cacm.acm.org/magazines/2013/2/160173-the-tail-at-scale/fulltext
58. Gil Tene, *How NOT to Measure Latency* (InfoQ) — https://www.infoq.com/presentations/latency-pitfalls
59. HdrHistogram — https://github.com/HdrHistogram/HdrHistogram
60. wrk2 (constant-throughput, latency-correct load generator) — https://github.com/giltene/wrk2
61. ScyllaDB, *On Coordinated Omission* — https://www.scylladb.com/2021/04/22/on-coordinated-omission
62. Wydrowski et al., *Load is not what you should balance: Introducing Prequal* (NSDI'24) — https://www.usenix.org/conference/nsdi24/presentation/wydrowski
63. Marc Brooker, *Exponential Backoff and Jitter* (AWS) — https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/
64. Marc Brooker, *What is Backoff For?* — https://brooker.co.za/blog/2022/08/11/backoff.html

**Measurement methodology and profiling**

65. Kalibera & Jones, *Rigorous Benchmarking in Reasonable Time* (ISMM 2013) — https://dl.acm.org/doi/10.1145/2555670.2464160
66. Mytkowicz et al., *Producing Wrong Data Without Doing Anything Obviously Wrong!* (ASPLOS 2009) — https://dl.acm.org/doi/10.1145/1508284.1508275
67. Georges et al., *Statistically Rigorous Java Performance Evaluation* (OOPSLA 2007) — https://dl.acm.org/doi/10.1145/1297027.1297033
68. Curtsinger & Berger, *STABILIZER: Statistically Sound Performance Evaluation* (ASPLOS 2013) — https://dl.acm.org/doi/10.1145/2451116.2451141
69. Bulej et al., *Duet Benchmarking: Improving Measurement Accuracy in the Cloud* (ICPE 2020) — https://dl.acm.org/doi/10.1145/3358960.3379132
70. Laaber et al., *Software Microbenchmarking in the Cloud. How Bad is it Really?* (EMSE 2019) — https://link.springer.com/article/10.1007/s10664-019-09681-1
71. *Effect sizes and their variance for AB/BA crossover design studies* (EMSE 2017) — https://link.springer.com/article/10.1007/s10664-017-9574-5
72. *AB/BA Crossover Design* tutorial — https://cttir.github.io/tutorials/tutorials/experimental-design/crossover-designs.html
73. Brendan Gregg, *Off-CPU Analysis* — https://www.brendangregg.com/offcpuanalysis.html
74. Brendan Gregg, *Off-CPU Flame Graphs* — https://www.brendangregg.com/FlameGraphs/offcpuflamegraphs.html

**Platform (AWS) and timing**

75. AWS, *Amazon EC2 C6i/C6in instances* — https://aws.amazon.com/ec2/instance-types/c6i
76. AWS, *Specifications for compute optimized instances* — https://docs.aws.amazon.com/ec2/latest/instancetypes/co.html
77. AWS, *EC2 instance network bandwidth* — https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-network-bandwidth.html
78. AWS, *ENA queues* — https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ena-queues.html
79. AWS, *Nitro system considerations for performance tuning* — https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ena-nitro-perf.html
80. AWS, *Improve network latency for Linux based EC2 instances* — https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ena-improve-network-latency-linux.html
81. AWS, *Monitor network performance for ENA settings* — https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/monitoring-network-performance-ena.html
82. AWS ENA best practices (amzn-drivers) — https://github.com/amzn/amzn-drivers/blob/master/kernel/linux/ena/ENA_Linux_Best_Practices.rst
83. AWS, *Create a Node Class for Amazon EKS* (sysctl allowlist) — https://docs.aws.amazon.com/eks/latest/userguide/create-node-class.html
84. `clock_nanosleep(3p)` man page — https://man7.org/linux/man-pages/man3/clock_nanosleep.3p.html
85. `PR_SET_TIMERSLACK(2const)` man page — https://man7.org/linux/man-pages/man2/PR_SET_TIMERSLACK.2const.html
86. LWN, *Timer slack* — https://lwn.net/Articles/369549
87. Linux Foundation RT wiki, *High resolution timers* — https://wiki.linuxfoundation.org/realtime/documentation/technical_details/hr_timers
88. BEC Systems, *How to implement realtime periodic tasks in Linux applications* — https://bec-systems.com/175/how-to-implement-realtime-periodic-tasks-in-linux-applications
