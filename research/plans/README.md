# Openwater v3 Pivot — Master Execution Plan

**Goal:** Reach Top 5 (**≥ 20,000 players** held 5 minutes on AWS `c6in.2xlarge`) with a genuinely playable, fair-play-compliant MMO before the **December 26, 2026** submission deadline.

**Current baseline (Dec 14, 2026):**
- PR #13 (`submissions/openwater-zeusse-neumbi/`): v1 official = **11,500** (`openwest` map, 53.5 KB/p/s avg, 1.4 GB/s peak spikes, 51–57 ms fan-out cliff). v2 (`d01b7f5`) pending label, but contains known regressions (`--senders 2`, `batch=8`, L3-thrashing `view.set` hash table, slow serial grid).
- Scoreboard context: Hell Casino #3 = **22,000**, DOORBUSTER #8 = **20,000** (v7.3 pending), Ghost Town #6 = **18,000** (v3 pending), Starfall Arena #4 = **15,000**, Meadow #5 / Snow #7 / ABYSS #9 = **14,000**.

## Step Plans (execute strictly in order)

| Step | Plan file | Scope | Target schedule | Hard exit gate |
|---|---|---|---|---|
| 01 | [01-benchmark-harness.md](01-benchmark-harness.md) | Host tuning, deterministic 20k-density synthetic CPU/`perf` benchmark, hardened loopback `tide-bot` harness | Day 1 (Dec 14–15) | Reproducible (<3% CV) 20k CPU baseline + `perf stat` counters + chase-capable loopback runner |
| 02 | [02-engine-architecture.md](02-engine-architecture.md) | Engine rebuild (`game.rs`, `udp.rs`, `main.rs`): revert v2 regressions, fast grid, true zero-set `prev4` AOI, spatial-order cell-classified single-copy TX, 2-thread RX | Days 2–4 (Dec 15–18) | 20k synthetic tick time cut ≥ 3× (target < 18 ms on 4 local cores / < 25 ms projected on `c6in.2xlarge`), 0 oracle mismatches, 25/25 `tide-bot --mode check` PASS |
| 03 | [03-archipelago-map-and-game.md](03-archipelago-map-and-game.md) | Archipelago + 9 Reef Atolls map (`free 3 / hotspot 2`, 100% open L0), action-reply-only fishing extensions, `web/` client reskin | Days 5–6 (Dec 18–20) | Valid map (all 6 rules), ≥ 50% chasers near across ≥ 3 jumps, −55%+ B/p/s vs stock Tidepool, playable browser client |
| 04 | [04-validation-and-e2e.md](04-validation-and-e2e.md) | O(N²) visibility oracle, multi-seed conformance, chase-rule soak, loopback A/B, live `tide-bridge` browser E2E, clean `ubuntu:24.04` Docker CI replica | Day 7 (Dec 20–21) | 100% gates green, including fresh Docker container `install.sh → build.sh → run.sh → tide-bot check` |
| 05 | [05-submission-and-release.md](05-submission-and-release.md) | Sync self-contained `submissions/openwater-zeusse-neumbi/`, PR #13 update, official AWS artifact autopsy, pre-Dec-26 tuning & rollback runbook | Days 8–11 (Dec 21–25) | GitHub CI 2/2 green, official AWS benchmark run completed and audited before Dec 26 |

## Non-Negotiable Rules (every step must verify)

1. **Frozen v1 core contract** (`docs/CORE.md`, `docs/PROTOCOL.md`): exact 5 u/tick `f32` terrain movement, 20 Hz tick counter starting at 0, AOI enter 150u / never > 155u, near (≤ 50u) every tick, far (50–155u) at least every 4th tick, USE cooldown 20 ticks (`REJECT 15`), LAYER check order map (`16`) then lock (`17`), datagrams ≤ 1,400 bytes, malformed core frame drops client.
2. **Zero bot special-casing**: identical binary, config, and code path for bots and humans. Continuous unsolicited extension streams must go to everyone (keep them ~0 B/p/s); action-reply extensions (`CAST`/`HOOK`/`FIGHT_END`/`SELL`/`BUY_BOAT`/`OPEN_BOX`/`PICK`/`CHAT`) are fair-play compliant per maintainer ruling on PR #8.
3. **Normal kernel networking only**: no AF_XDP, DPDK, raw sockets, packet-building eBPF, custom kernels, or `tc qdisc root fq` on ENA (`setup.sh` is `sysctl` only).
4. **Filesystem tracking**: record every experiment, benchmark run, and verdict under `research/` (`results.csv`, `INDEX.md`, `SESSION.md`, and run directories). Never rely on chat history alone.
5. **PR isolation**: when pushing to PR #13, **only** files inside `submissions/openwater-zeusse-neumbi/` may appear in the PR diff (no `research/`, no root `crates/` edits, no `target/` artifacts).

## Handoff Convention for Agents

When an agent completes any step (or sub-phase):
1. Verify every acceptance gate listed at the bottom of that step's plan file.
2. Append all measured runs to `research/results.csv` (or the step's CSV) and update `research/SESSION.md` + `research/INDEX.md`.
3. Do **not** skip ahead to the next step if any gate fails; fix or revert first.
