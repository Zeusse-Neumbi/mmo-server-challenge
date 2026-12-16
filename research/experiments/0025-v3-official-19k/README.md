# 0025 — Openwater v3 official benchmark: **19,000 players**

Date: 2026-12-15 (result 21:03 UTC). Source: own submission, upstream PR #13.
Commit: `37d17231e40558098aede13c91034b99b0422a10`. Official run: GitHub Actions
[`49636474991`](https://github.com/arjaythedev/mmo-server-challenge/actions/runs/49636474991).
Artifact: `benchmark-49636474991-1` (local autopsy copy under
`/tmp/opencode/v3art/benchmark-49636474991-1/`; raw logs not committed).
HOTSPOT_SEED `684978865`. Server AWS `c6in.2xlarge`, load generator `c6in.8xlarge`.

## Official result

| Stage | Result | Tick p50 / p95 / p99 | Input p95 / p99 | Visibility | Bytes / notes |
|---|---|---|---|---|---|
| Conformance check 200 × 120 s | PASS (25/25) | 1 / 1 / 1 ms | 45 / 45 ms | 100% | 2-layer terrain valid |
| Ramp 19,000 | PASS | 12 / 25 / 30 ms | 84 / 90 ms | 100% | 71,843 B/p/s, 0 missed/dropped |
| Ramp 19,500 | FAIL | 12 / **63** / **100** ms | 86 / 91 ms | 100% | 73,187 B/p/s; jitter only |
| Ramp 20,000 | FAIL | **106** / 122 / 130 ms | 87 / 93 ms | 100% | 69,757 B/p/s; missed 0.17%, drops 0 |
| Hold 19,000 × 300 s | **PASS** | **12 / 25 / 47 ms** | **84 / 90 ms** | **100.000%** (100,915,182 checks) | **72,056 B/p/s** hold-step (10.95 Gbps avg); whole-run comment 52,671 |
| -> Score | **19,000** | | | | odds PASS; 0 drops, 0 missed; ENA all 0; slow-kicks 0; tx-drops 0 |

Chase periods (hold): 45%, 45%, 45%, 44% inside radius; 98–100% within 1.5
radii. Hold counters: 114,022,775 ticks, 410,645,653,834 bytes in,
378,799,564 datagrams, 951 logins, 0 login timeouts, 0 stalls.

Official scoreboard at result time: Hell Casino #3 22,000; DOORBUSTER #8
20,000; **Openwater #13 19,000 (tied 3rd, ahead of ABYSS 19k p99 51/Ghost 19k
p99 88 on p99 tie-break)**; Snow Man's Land #7 fell to 17,000 on its Dec 15
head. Top-5 floor is now 19,000.

## Server log autopsy (`server-hold19000.log`, 5 s windows)

Full-population windows only (tick 21719..27848; 62 windows):

- steady fanout: 35–37 ms; out ~1.1 GB/s (`~58k B/p/s`); late 0.
- every hotspot period shows a **convergence spike** around phase ~500–650
  after the jump (`tick % 1200`): fanout rises 35 → 41 → **47.3 ms avg**,
  worst **53.8 ms**, late **63 / 5 s**, out **2.01 GB/s** (`105,844 B/p/s`).
  Then falls back to 35 ms by phase ~720 as Swarmers spread to targets.
- hold aggregate: fanout median 37.0 ms, p95 46.2 ms, max 47.3 ms; late ticks
  213 in 5 spike windows; peak out 2011 MB/s. No `slow-kicks`, no
  `udp-tx-drops`. ENA counters after run all zero (not NIC-bound).

Ramp 19.5k/20k show the same peak: 19.5k fanout 47.8 avg / 53.9 worst / 56
late (judged p95 63, p99 100); 20k 48.6 / 54.3 / 60 late (judged p50 106,
p95 122, p99 130).

### Mechanism (hypothesis supported by logs + bot code)

1. Steady state 35 ms is inside the 50 ms budget; the ~30 s convergence window
   pushes average fanout to ~47–49 ms plus sim/grid overhead, crossing 50 ms
   on many ticks.
2. The tick loop's `rebase_ticks=2` resets `next = now` once backlog exceeds
   100 ms, permanently shifting the tick schedule ~100 ms.
3. Bot jitter is relative to the best-observed schedule in a rolling 600-tick
   (30 s) window (`crates/bot/src/shard/tick.rs`). That ~100 ms shift therefore
   appears as ~100 ms median jitter for the remainder of the 45 s window
   (20k: p50 106 ms). At 19.5k only the tail crosses (p95 63/p99 100).
4. Root cause is CPU/tick headroom during the convergence peak — not steady
   state and not ENA/NIC.

### Competitor comparison (artifacts analyzed)

| Entry (commit) | Hold score | Hold p95/p99 | Hold-step B/p/s | Server steady/peak fanout | Late ticks | Notes |
|---|---:|---:|---:|---|---:|---|
| Hell Casino (f71818a) | 22,000 | 19/40 ms | 88,161 | capacity logs: app~1 user core, ~3.5 sys cores, 13–22 Gbps (peak ~28) | — | Nelua, bounded worker→sender queue, ENA exceeded 3.9M yet passes |
| DOORBUSTER (effe7f3) | 20,000 | 27/34 ms | 79,303 | med 34.1 ms, peak 45.7 avg / 51.6 worst | 26 | 9 atriums, 25u prev4 AABB, socket GSO + TxBlocks + 8 senders (`sendmmsg128`) |
| **Openwater v3 (37d1723)** | **19,000** | **25/47 ms** | **72,056** | med 37.0 ms, peak 47.3 / 53.8 | 213 | 9 7x7 atolls; inline TX and per-tick broadcast flush barrier |
| ABYSS (002d47d) | 19,000 | 25/51 ms | 71,383 | med 34 ms, peak 50.8 | — | C; separate send phase; fails 20k (p95 100/p99 150) |
| Ghost Town (62f95de) | 19,000 | 20/88 ms | 78,358 | peak 46–52 ms | — | 20k hold collapses (892/1181 ms) |
| Snow Man's Land (beee18d) | 17,000 | 11/15 ms | 46,445 | — | — | regressed from 18k (variance) |

Conclusion: steady efficiency is close to DOORBUSTER's, but the tail (late
ticks / convergence peak) is worse and is the first place to optimize.
Network is not binding at 19k: AWS lists c6in.2xlarge at 12.5 Gbps baseline /
up to 40 Gbps burst; our ENA counters are 0; Hell passes 22k at 15.5 Gbps avg.

## Local benchmark gap identified

`crates/server/examples/bench_fanout/scenario.rs` `apply_jump` sets Swarmer
targets to `new_spot + home_offset` (parallel translation); real bots flow to
the hotspot center, compress, then spread to personal spots in 1.5 r. That is
why official logs show the phase-620 bytes/fanout spike while the local bench
stays flat (~31 ms at 20k). Role mix is also 45/25/20/5/5 locally vs 40/40/20
official, and the bench lacks send-path/phase/late-window instrumentation.
Plan `research/plans/06-v4-scale/` makes fixing this Epic 1 before any
optimization.

## Verdict

**Kept — official 19,000, current best-proven fallback `37d1723`.** v4 plan
targets 20k (tie #2; 21k clear #2; 22k+ challenge Hell). Raw artifact evidence
should be attached to the v4 milestone issue; no local numbers supersede
official.
