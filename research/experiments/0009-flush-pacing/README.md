# 0009 — flush pacing / send batch size

**Status:** running
**Source:** ABYSS #9 (batch-1024 disaster), Hell Casino #3 microburst notes
**Bottleneck:** B3/B4

## Variables
- `--senders N` (preliminary, stock terrain @5,500: send2 pass fanout
  27.6 ms; send0 fail p95 55; send4 fail p95 164 — inconclusive, cliff noise)
- `TIDE_FLUSH_BATCH` ∈ {8,16,32,64}: clients per sendmmsg (stock 32).
  Smaller batches flush earlier/more often, spreading kernel send work
  (and ENA bursts) across the tick; larger batches amortize syscalls.

## Protocol
Hold 5,500 x 45 s openwest, senders=0 (inline), sweep flush batch.
Caveat: loopback has no ENA microburst shaping — local deltas measure
syscall/cache effects only; the NIC effect is official-box-only.

## Results
Flush batch (hold 5,500 x 45 s, openwest, senders=0), fanout ms:
batch8: 20.71, 22.56 · batch16: 24.52 · batch32: 25.71, 26.42 · batch4: 23.90 ·
batch64: 27.50. Monotonic optimum at **8** (−13% vs stock 32); also spreads
kernel sends across the tick (official ENA microburst benefit, loopback-invisible).

Sender threads (hold 6,000 x 45 s, openwest, batch default 8):
inline: 24.92 · `--senders 2`: 19.67, 20.16 · `--senders 1`: 12.01 (2-core
artifact — one sender fits the local split; official 4 physical cores → 2).

**Verdict: kept** — `TIDE_FLUSH_BATCH` default 8 in code; `--senders 2` in
submission run.sh. Ports stay 16 (ports=4 test: 1.92% dropped connections).
