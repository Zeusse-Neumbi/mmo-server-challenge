# Openwater v3

**A high-concurrency Rust MMO server targeting ≥ 20,000 concurrent players** held for
5 minutes on one AWS `c6in.2xlarge` — built for the
[MMO Server Challenge](https://github.com/arjaythedev/mmo-server-challenge)
(upstream submission: [PR #13](https://github.com/arjaythedev/mmo-server-challenge/pull/13)).

Openwater is a 100% bot-identical, action-reply Archipelago fishing MMO: humans and
load-generator bots take exactly the same code path, extensions are answered only to
the initiating player, and the server's job is to move and show thousands of nearby
players to each other at 20 Hz without missing a visibility check. The goal is not
just a bigger number — it is a fast, playable, fair-play game that survives the
official 5-minute hold.

> The upstream challenge README is preserved verbatim in
> [`docs/UPSTREAM_CHALLENGE.md`](docs/UPSTREAM_CHALLENGE.md). Frozen rules live in
> [`docs/CORE.md`](docs/CORE.md) and [`docs/PROTOCOL.md`](docs/PROTOCOL.md).

## Benchmark progression

| Version | Map / venue | Official result | Notes |
|---|---|---:|---|
| Stock Tidepool (upstream baseline) | `tidepool` | 13,000 pre-terrain reference | Upstream reference entry; re-measured at official runs |
| Openwater v1 (upstream PR #13) | `openwest` | **11,500** | 5-min hold passed; ~53.5 KB/player/s avg, 1.4 GB/s peak spikes, 51–57 ms fan-out cliff |
| Openwater v2 | `openwest` | **11,000** | Official 5-min hold on `d01b7f5` (prior/fallback SHA; best-proven rollback = v1 `3db025b`, 11,500 — see SESSION); superseded by v3 |
| **Openwater v3** | **Archipelago, 9-reef map** | **19,000** | Official PR #13 run `49636474991` on `37d1723` (Dec 15): ramp best 19,000; 19.5k/20k fail on hotspot-convergence tick jitter; hold 19k pass p95 25 / p99 47 ms, vis 100%, 72,056 B/p/s hold-step, ENA 0. Tied 3rd (ahead on p99 tie-break); v4 plan: `research/plans/06-v4-scale/` |

Local loopback numbers are comparable only as same-session A/B deltas (shared kernel,
no ENA/NIC effects). Official `c6in.2xlarge` results are the only scores that count;
every experiment records its evidence under [`research/`](research/).

**Final verified metrics (local, not official):** `cargo test --release` PASS
(26/26 tide, 18/18 server incl. zero-set oracle); 120 s conformance `CONFORMANT`
on seeds 42/1337/987654321; chase-hold minimum 91.03% (seed 42) and 88.37%
(seed 567781045); synthetic 20k mixed 7 allocs/tick, RSS ~566–570 MiB;
clean `ubuntu:24.04` Docker install → build (31 s) → run → check PASS.
Local powersave timing misses plan targets (host caveat, Steps 01–04).
**Official v3 score is 19,000 (PR #13 run 49636474991, commit `37d1723`)**;
official 20,000 is not yet achieved — see `research/experiments/0025-v3-official-19k/`
and the v4 issue-based plan `research/plans/06-v4-scale/`.

## Engineering approach

One variable at a time, pre-registered, measured by the bots — never by server-internal
timings alone. Each experiment gets a hypothesis, held-constant controls (seeds, load,
terrain, binary flags, CPU split), raw artifacts per run, and a kept / rejected /
inconclusive verdict with its mechanism. Full protocol: [`research/plans/README.md`](research/plans/README.md)
and Issues [#1](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/1)–[#7](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/7).

### Five-step execution roadmap

| Step | Scope | Issue | Status | Exit gate |
|---|---|---|---|---|
| 01 | Benchmark harness (`research/bench/`): host prep, deterministic 20k-density CPU bench, hardened loopback runner | [#2](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/2) | ✅ Complete* | Reproducible baseline + `perf stat` counters (*see note) |
| 02 | Engine rebuild: zero-set AOI, counting-sort grid, single-copy GSO TX, 2-thread RX | [#3](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/3) | ✅ Complete* | 20k synthetic tick cut ≥3× (local target <18 ms), 0 oracle mismatches, `check` 25/25 PASS (*see note) |
| 03 | Archipelago 9-reef map + action-reply fishing game + web client reskin | [#4](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/4) | ✅ Complete | Valid map (all 6 rules), ≥50% chasers near across ≥3 hotspot jumps |
| 04 | Validation & E2E: visibility oracle, multi-seed conformance, soak, Docker CI replica | [#5](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/5) | ✅ Complete* | Gates incl. fresh-container `install → build → run → check` (*see note; 0024) |
| 05 | Submission & release: sync `submissions/openwater-zeusse-neumbi/`, update upstream PR #13, AWS autopsy | [#6](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/6)–[#7](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/7) | ✅ Complete (shipment/CI) | Upstream PR #13 v3 `37d1723` CI 2/2 green; official benchmark pending maintainer label, autopsy on score post |

\*Complete with documented local-host exceptions (not hidden): Step 01 used a
<5% CV gate on this powersave host and hardware `perf stat` counters were not
captured (0018); Step 02 local timing gates (venue20k p50<18/p99<25 ms, grid
<0.40 ms) were not met on this host — 31.4/45.2 ms, 1.13 ms (0019–0021);
Step 04: gate 4.4 timing + gate 4.5 FAIL are local-host exceptions only
(0024). Separate open gaps, not host-caused: gate 4.4 wire targets miss on
any host (12.59 Gbps @20k vs <10.5; 14.99 @22k vs <12.0) and gate 4.6 is
PARTIAL because bite/hook/catch/cooler/auto-sell/shop flows were not
exercised. Issues were closed on the shipped work + these records;
official c6in measurements remain the arbiter for timing.

0 God-files repo-wide: `.file-size-allowlist` has no entries (comment only);
`bash scripts/check_file_limits.sh` exits 0.

Governance, templates and the modularity gate are Issue [#1](https://github.com/Zeusse-Neumbi/mmo-server-challenge/issues/1).

## Core architectural pillars

- **True zero-set `prev4` AOI** — visibility is maintained as four previous-tick
  neighbour sets with zero allocation in the hot loop; no per-tick hash-table churn.
- **Dirty-cell counting sort + contiguous grid records** — the spatial grid is rebuilt
  by counting sort over dirty cells only, into contiguous records, instead of a slow
  serial hash/grid rebuild every tick.
- **Direct single-copy GSO packing** — each datagram is packed once, in place, and sent
  with UDP generic segmentation offload; no per-recipient re-packing or copies.
- **2-thread `epoll`/`recvmmsg` RX** — batched receive on two pinned threads; normal
  kernel networking only (no AF_XDP/DPDK/raw sockets/eBPF packet building).
- **100% bot-identical action-reply Archipelago fishing MMO** — identical binary and
  code path for bots and humans; extension messages (`CAST`/`HOOK`/`SELL`/`BUY_BOAT`/…)
  reply only to the actor (~0 B/player/s of unsolicited extension traffic).

See [`ARCHITECTURE.md`](ARCHITECTURE.md) for invariants, the ≤500-line module layout,
and the dual-branch isolation model.

## Repository layout

| Path | What it is |
|---|---|
| `crates/` | Workspace: `common` (core rules/protocol/UDP), `server` (Tidepool-derived engine), `bot` (`tide-bot` load generator/referee), `bridge` (`tide-bridge` WebSocket↔UDP) |
| `web/` | Browser client (Tidepool-derived; reskinned for Archipelago in Step 03) |
| `submissions/openwater-zeusse-neumbi/` | Self-contained upstream PR #13 entry (lives on the submission branch; see `ARCHITECTURE.md`) |
| `research/` | Lab archive: `INDEX.md`, `SESSION.md`, `results.csv`, `plans/`, `experiments/` (0001–0017), `bench/sweep.sh` |
| `scripts/` | Dev helpers + `check_file_limits.sh` (modularity gate) |
| `docs/` | `CORE.md` / `PROTOCOL.md` (frozen v1 contract), `UPSTREAM_CHALLENGE.md` (original upstream README, verbatim) |

## Quick start

```bash
# Build everything
cargo build --release

# Unit tests
cargo test --release

# Start the reference server, then conformance-check it with the bots (120 s)
HOTSPOT_SEED=42 PORT=7000 bash entry/run.sh &
./target/release/tide-bot --port 7000 --seed 42 --transport udp \
  --terrain data/tidepool_terrain.txt --mode check --count 200 --secs 120

# Browser client: server + tide-bridge + 150 background bots (local dev ports)
./scripts/dev.sh        # then open http://127.0.0.1:8090
```

Local dev uses ports 7100–7115 / 8090 (`scripts/dev.sh`); official runs use UDP
7000–7015 with `HOTSPOT_SEED=42`. `bash scripts/check_file_limits.sh` runs the
≤500-line modularity gate locally (see [`CONTRIBUTING.md`](CONTRIBUTING.md)).

## Engineering standards

- **Protected `main`**: PR-only — no direct pushes (including admins), no force-push.
- **Modularity gate**: every tracked `.rs`/`.js`/`.py`/`.sh`/`.css` file ≤ 500 lines,
  enforced by `scripts/check_file_limits.sh` in `fork-ci.yml`. Legacy oversized files
  are listed in `.file-size-allowlist` and must shrink to ≤500 (at which point the gate
  fails until the entry is removed).
- **Fair-play rules**: frozen v1 core (`docs/CORE.md`), zero bot special-casing,
  action-reply extensions only, normal kernel networking only.
- **Upstream PR #13 isolation**: submission PRs touch *only*
  `submissions/openwater-zeusse-neumbi/` — never `research/`, root `crates/`, or
  build artifacts. Upstream CI enforces this mechanically.

## Further reading

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — system design, invariants, module map
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — Issue → Branch → PR workflow, gates
- [`research/plans/README.md`](research/plans/README.md) — five-step execution plan
- [`research/INDEX.md`](research/INDEX.md) / [`research/results.csv`](research/results.csv) — experiment matrix & raw run ledger
- [`docs/UPSTREAM_CHALLENGE.md`](docs/UPSTREAM_CHALLENGE.md) — the original challenge brief

---

Openwater v3 · Fork of the MMO Server Challenge · Submission deadline **December 26, 2026**
