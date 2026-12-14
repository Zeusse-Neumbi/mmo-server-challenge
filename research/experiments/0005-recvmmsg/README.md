# 0005 — recvmmsg batched RX

**Status:** decided — kept, *neutral locally*
**Source:** Arena #4, Ghost #6, Hell Casino #3, DOORBUSTER #8
**Bottleneck:** B7

## Hypothesis
One `recv_from` per datagram wastes syscalls; `recvmmsg(32)` amortizes them.

## Results (local, hold 5,500, survey=4 keep=150)
Pass either way; fan-out phase unchanged (RX cost sits in IO threads, invisible
locally on loopback). Kept on syscall-count grounds — every top-3 entry does this.
Caveat: buffers are 2,048 B × 32; legitimate datagrams ≤1,400 B, larger garbage
is truncated/dropped. Linux-only (`#cfg`), portable fallback retained.
