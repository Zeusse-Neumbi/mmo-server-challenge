# 0046 — Bench v2 B3: shared production TX send staging (`bench_tx` de-duplication)

**Status:** decided — **kept** (exact refactor; neutrality gate met).
**Source:** own, leaf issue #82 (Epic #79 Bench v2), plan
`research/plans/07-bench-v2/` (architecture §3 B3, execution gates B3).
**Bottleneck:** benchmark fidelity / drift risk — production `udp/tx.rs` and
`examples/bench_tx/send.rs` were two copies of the same `sendmmsg` + GSO
staging. Bench v2 requires the benchmark to execute the production hot path,
and a production staging change must never silently diverge from the bench.

## Hypothesis (pre-registered before running)

Replacing the example-local send staging with the production `send_batch`
(now returning its `sendmmsg` call count, which production discards) and
deleting `examples/bench_tx/send.rs` is behavior-neutral: on fixed inputs
`bench_tx` reports **identical** segments/bytes/syscalls/dropped counts and
the loopback byte-identity test still passes, while `tick_ms_p50` and
`send_tick_ms_p50` stay within host noise (no >2% regression, CV <5%
powersave). Staging exists in exactly one place afterwards.

## Independent variable

One variable: where send staging lives.

- **A (baseline, `origin/main` `f842263`):** example-local copy
  `crates/server/examples/bench_tx/send.rs` (225 lines) replicating
  production staging; production `udp/tx.rs` has its own copy.
- **B (candidate):** production `crates/server/src/udp/tx.rs` `send_batch`
  is the single implementation (generic over `(SocketAddr, &[u8], segs)`
  items, same `SendScratch`, `stage_addr`, `sendmmsg`/UDP_SEGMENT cmsg,
  WouldBlock/drop accounting, now also counting sends). It is exposed to the
  bench as `tide_server::udp::send_packed_batch` (re-exported from
  `udp/mod.rs`); `examples/bench_tx/send.rs` is **deleted** and the moved
  loopback byte-identity test lives in `bench_tx/main.rs` tests.

Production `Tx::flush_one`/`flush_workers` call the same function; no
production default, queueing, batching (`TIDE_FLUSH_BATCH`) or segment
slicing (`MAX_SEGS`) behavior changes. Non-`bench_tx` production code keeps
its previous thread-local `SendScratch` inside `Tx`.

## Held constant

- Same host (i7-1165G7, 4 vCPU laptop), governor **`powersave`**, native
  release (`RUSTFLAGS="-C target-cpu=native"`), single sender thread
  `taskset -c 0`.
- Fixed bench inputs: `--players 20000 --ticks 100 --warmup 10 --batch 32
  --seed 42 --profile steady --json`.
- Same source tree/worktree; baseline binary built at `f842263` before the
  change, candidate binary after it. Host-wide lock
  `flock /tmp/opencode/mmo-cpu-bench.lock` around every timed invocation;
  `pgrep -x bench_tx|bench_fanout` empty at sequence start (abort otherwise).
- Interleaved order A B B A A B (3 runs per side, one shared session).

## Commands

```bash
RUSTFLAGS="-C target-cpu=native" cargo build --release -p tide-server --example bench_tx
# baseline binary saved from f842263 before editing; candidate after
flock /tmp/opencode/mmo-cpu-bench.lock -c 'bash /tmp/opencode/b3-tx/run_pairs.sh'
#   taskset -c 0 <bench_tx> --players 20000 --ticks 100 --warmup 10 \
#     --batch 32 --seed 42 --profile steady --json
cargo test --release
cargo clippy --release -p tide-server --all-targets
bash scripts/check_file_limits.sh
flock /tmp/opencode/mmo-cpu-bench.lock -c 'bash /tmp/opencode/b3-tx/run_check.sh'  # tide-bot both terrains
bash scripts/check_pr_size.sh origin/main HEAD
```

## Acceptance criteria (from issue #82, written before the runs)

1. `bench_tx` outputs/bytes/segments/syscall counts identical pre/post on
   fixed inputs; loopback delivered bytes match production `Packer` output
   segment-for-segment.
2. IPv4/IPv6 staging tests green; non-Linux compile path preserved.
3. Production `cargo test --release` green, clippy no new warnings,
   `tide-bot --mode check` CONFORMANT 25/25 on both terrains, fair-play intact.
4. No hot-path/allocation regression: pre/post `tick_ms_p50` within CV/noise
   (no >2% regression), same RSS class.
5. One staging implementation remains; files ≤500 lines; PR ≤500 changed
   code LOC.

## Results

Raw dirs (gitignored): `research/runs-cpu/0046-benchv2-b3-tx-staging/`
(`bench/{a,b}-*.json`, `check/bot-*.log`, `check/server-*.log`,
`binaries.sha256`). Baselines: `bench_tx` SHA-256 `cc77858a…638f0`,
candidate `9aac04e1…dec07`.

### `bench_tx` pre/post (20k steady, 100 ticks + 10 warmup, batch 32, core 0)

| Side | run | tick p50 ms | send_tick p50 ms | pack p50 ms | send/batch p50 ms | wall ms |
|---|---|---:|---:|---:|---:|---:|
| A baseline | a-1 | 107.867 | 93.881 | 13.731 | 0.1465 | 12114.0 |
| B candidate | b-2 | 106.838 | 93.334 | 13.429 | 0.1460 | 12001.2 |
| B candidate | b-3 | 107.281 | 93.432 | 13.346 | 0.1460 | 12034.0 |
| A baseline | a-4 | 108.240 | 94.290 | 13.559 | 0.1474 | 12142.7 |
| A baseline | a-5 | 107.143 | 93.481 | 13.606 | 0.1465 | 12084.9 |
| B candidate | b-6 | 108.983 | 95.278 | 13.566 | 0.1487 | 12248.9 |

| Metric | A median | B median | Δ median | A CV | B CV | Per-pair sign (A→B) |
|---|---:|---:|---:|---:|---:|---|
| tick_ms_p50 | 107.867 | 107.281 | **−0.54%** | 0.52% | 1.05% | −, −, + |
| send_tick_ms_p50 | 93.881 | 93.432 | −0.48% | 0.43% | 1.16% | −, −, + |
| pack_ms_p50 | 13.606 | 13.429 | −1.30% | 0.65% | 0.82% | −, −, − |
| send_batch_ms_p50 | 0.1465 | 0.1460 | −0.33% | 0.36% | 1.04% | −, −, + |

Neutrality: medians move <1% (pack −1.3%), all CVs <1.2% ≪ 5% powersave gate,
no metric regresses >2%; the 2-of-3 sign pattern is noise-consistent for a
refactor with no hot-path instruction change. RSS 378.3–378.5 MiB both sides
(no allocation regression).

**Counter identity (every run, both sides):** `syscalls=62500`,
`messages=2000000`, `segments=6162891`, `bytes_attempted=7307954308`,
`bytes_sent=7307954308`, `dropped_segments=0`,
`avg_bytes_per_player_s=73079.54308`, `peak_bytes_per_player_s=74086.779`,
`avg_records_per_viewer_tick=271.17197`.

*Host note:* absolute tick times (~108 ms) are much higher than the historical
M0 rows (~68–70 ms, exp 0027/0031) because the host is currently slower/loaded;
only the same-session A/B ratio is meaningful. All raw runs are retained.

### Segment byte-identity proof

The loopback test now calls the shared production staging
(`send_packed_batch` → `send_batch`). It packs 300 STATE records + one
reliable frame + TICK_END with production `Packer`, asserts `segs > 1` and
only the final GSO segment may be short, sends over real loopback UDP
sockets, reassembles the GSO segments, and asserts the received bytes
are **byte-identical** to the Packer buffer:

```
test tests::send_packed_batch_delivers_packer_buffer_byte_identical ... ok
```

`udp::tx::tests::stage_addr_handles_ipv4_and_ipv6` covers IPv4/IPv6
destination staging (`sockaddr_in`/`sockaddr_in6`, family, port, address,
`msg_namelen`).

### Tests / conformance / audit

- `cargo test --release`: all suites pass (lib 29, bench_tx 3, bench_fanout
  10, common 28, bot 2, bridge 2; 0 failed).
- Clippy `-p tide-server --all-targets`: no warning/error in `udp/tx.rs` or
  `examples/bench_tx`; pre-existing warnings elsewhere (bench_fanout, lib
  tests) unchanged.
- `tide-bot --mode check` (200 bots, seed 42, 16 ports):
  **CONFORMANT** on Tidepool and Archipelago (25/25 checks each; `valid
  frames and datagrams 0 violations`, visibility 100%). Logs in
  `research/runs-cpu/0046-benchv2-b3-tx-staging/check/`.
- Fair-play audit: diff touches only send staging/wrapper/bench wiring; no
  IP/port/name/order/opt-in branch, no raw sockets/kernel bypass, no bot
  special-casing (see `git diff` on the four files).
- Oracle: covered by the production test suite (`cargo test --release`,
  oracle tests included) with 0 violations.
- `bash scripts/check_file_limits.sh`: OK (all source files ≤500 lines;
  `udp/tx.rs` 388, `bench_tx/main.rs` 357).
- Non-Linux compile path: **not verifiable in this environment** — only
  `x86_64-unknown-linux-gnu` std is installed and `rustup target add
  x86_64-pc-windows-gnu` failed (network reset). The non-Linux branch is the
  previous std-only `send_to` fallback, moved verbatim plus a per-chunk call
  counter; it uses no libc. Disclosed rather than claimed green.

## Staging source location

`crates/server/src/udp/tx.rs`: `SendScratch` (~41–75), `stage_addr`
(~79–105), `send_batch` (Linux `sendmmsg` staging ~175–243; non-Linux
`send_to` fallback ~245–258), and public bench entry `send_packed_batch`
(~264–273); re-exported by
`crates/server/src/udp/mod.rs`. `crates/server/examples/bench_tx/send.rs` is
deleted; no other staging copy exists (`grep -rn "sendmmsg" crates/server`).

## Verdict

**kept** — exact refactor: counters byte-identical, loopback byte-identity
test passes through the production implementation, timing neutral within CV,
tests/conformance green on both terrains, one staging implementation.
No performance win is claimed.

## Rollback

Revert this PR: restores `udp/tx.rs` and the example-local
`examples/bench_tx/send.rs`, removes the public `send_packed_batch` wrapper.
Production defaults were never changed, so the revert is clean.
