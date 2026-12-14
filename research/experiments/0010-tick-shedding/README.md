# 0010 — tick shedding / schedule rebase

**Status:** running
**Source:** own (Ghost Town #6 issue #10 permanent-delay flaw; Hell jitter notes)
**Bottleneck:** B6

## Hypothesis
When the server falls behind, the stock loop (absolute schedule, rebase only
after 1 s) executes catch-up ticks back-to-back, bursting stale snapshots
and compounding overload. Rebasing after `TIDE_REBASE_TICKS` ticks behind
(default 20 = stock) drops the backlog; `TIDE_SHED=1` additionally skips the
minimap density rebuild while behind (rebuild happens fresh next tick).

## Protocol
Hold 6,000 x 45 s openwest (near local cliff): stock rebase=20/shed=0 vs
rebase=2/shed=1. Metrics: verdict, tick p95/p99, fanout ms.
Note: when per-tick work itself exceeds 50 ms sustained, both policies run
back-to-back — shedding only converts hiccup-then-recover tails, which is
the official death mode (Meadow/Arena p99 transit spikes).

## Results (hold 6,000 x 45 s, openwest)
| policy | tick p95/p99 | fanout ms | verdict |
|---|---|---:|---|
| stock (rebase20, shed0) | 37/68, then 26/34 | 32.08, 29.80 | pass |
| shed (rebase2, shed1) | 24/34 | 28.87 | pass |

Repeat stock matched shed — locally neutral (no sustained overload hiccups
on loopback). **Verdict: kept default-on** (rebase=2, shed on) as official
tail insurance: official v1 logs show late-tick bursts (~90/5 s) during
hotspot-jump minutes, exactly the catch-up spiral this prevents. Bot tick
latency is relative to a best-observed schedule (shard.rs), so the rebase
offset is absorbed, not poisoning p95.
