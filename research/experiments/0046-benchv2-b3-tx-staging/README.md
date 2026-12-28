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
  bench as `tide_server::udp::send_packed_batch`, gated behind the existing
  `bench` feature and re-exported from `udp/mod.rs` only with that feature
  (`bench_tx` declares `required-features = ["bench"]`);
  `examples/bench_tx/send.rs` is **deleted** and the moved loopback
  byte-identity test lives in `bench_tx/main.rs` tests.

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
RUSTFLAGS="-C target-cpu=native" cargo build --release -p tide-server --features bench --example bench_tx
# baseline binary saved from f842263 before editing; candidate after
flock /tmp/opencode/mmo-cpu-bench.lock -c 'bash /tmp/opencode/b3-tx/run_pairs.sh'
#   taskset -c 0 <bench_tx> --players 20000 --ticks 100 --warmup 10 \
#     --batch 32 --seed 42 --profile steady --json
cargo test --release                   # default targets; bench_tx example skipped
cargo test --release --features bench  # includes bench_tx + moved byte test
cargo clippy --release -p tide-server --all-targets --features bench
cargo check --target x86_64-pc-windows-gnu -p tide-server --lib [--features bench]  # non-Linux branch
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
candidate `9aac04e1…dec07`. Measured commits: pre rows = `f842263`
(`origin/main` baseline), post rows = `1ddbc14` (the code commit under test).
Later commits in this PR only add evidence docs and bench-feature
gating/test changes, so the measured send path is unchanged from `1ddbc14`
to the final head.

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

Neutrality: `tick`, `send_tick` and `send_batch` medians move −0.54%, −0.48%
and −0.33% with CVs ≤1.16%, i.e. inside host noise; `pack` moves −1.30% with
CVs 0.65%/0.82% and all three pairs negative, a small consistent shift rather
than proven noise, but far below the >2% regression gate. No metric regresses
>2%; the mixed tick/send sign pattern (2-of-3 negative) is noise-consistent.
This is a *measured* neutrality claim, not an instruction-identity claim: the
diff does reshape the hot path (generic iterator adapter, `sendmmsg` call
counter), so the evidence is identical counters plus deltas within the gate,
and no performance win is claimed. RSS 378.3–378.5 MiB both sides (no
allocation regression).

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
only the final segment may be short, sends over real loopback UDP sockets,
reads until the expected byte count arrives, and asserts the received bytes
are **byte-identical** to the Packer buffer. On Linux the staging is
`sendmmsg` + UDP_SEGMENT GSO and the test additionally asserts one
`sendmmsg` call for the batch; on other targets the shared `send_to` fallback
sends one datagram per `DGRAM_MAX` chunk, so no GSO/`sendmmsg` claim is made
there:

```
test tests::send_packed_batch_delivers_packer_buffer_byte_identical ... ok
```

`udp::tx::tests::stage_addr_handles_ipv4_and_ipv6` covers IPv4/IPv6
destination staging (`sockaddr_in`/`sockaddr_in6`, family, port, address,
`msg_namelen`).

### Tests / conformance / audit

- `cargo test --release`: all default suites pass (server lib 29, bench_fanout
  10, common 28, bot 2, bridge 2; 0 failed). The `bench_tx` example is skipped
  because it now declares `required-features = ["bench"]`.
- `cargo test --release --features bench`: the same suites plus `bench_tx` 3
  (including the moved byte-identity test); 0 failed.
- CI now runs `cargo test --release -p tide-server --features bench --example
  bench_tx` after the default suite in `.github/workflows/ci.yml` and
  `fork-ci.yml`, so the moved byte-identity test is enforced on every PR.
- Clippy `-p tide-server --all-targets --features bench`: no warning/error in
  `udp/tx.rs`, `udp/mod.rs` or `examples/bench_tx`; pre-existing warnings
  elsewhere (bench_fanout, lib tests) unchanged.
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
  `udp/tx.rs` 390, `bench_tx/main.rs` 370).
- Non-Linux compile path: **verified by cross-checking** `x86_64-pc-windows-gnu`
  (`cargo check --target x86_64-pc-windows-gnu -p tide-server --lib`, with and
  without `--features bench`): both the default std-only `send_to` fallback
  and the feature-gated bench wrapper compile. The target std was installable
  in this session (an earlier attempt failed on a network reset).
  `udp/tx.rs` is warning-free on that target; only pre-existing warnings in
  `rx.rs`/`session.rs` remain. Runtime non-Linux behavior is not exercised
  here: the Linux-only `sendmmsg` call-count assertion is `cfg`-gated and the
  portable part of the loopback test checks byte delivery only.

### Corrections (review round 1)

- **Neutrality wording:** the first version said "medians move <1% (pack
  −1.3%)" and "no hot-path instruction change". Both were inaccurate: `pack`
  moved −1.30% and the hot path is reshaped (generic iterator adapter +
  `sendmmsg` call counter). The measured table and counters are unchanged;
  the paragraph above now reports the actual deltas and claims only measured
  neutrality within the >2% gate, not instruction identity.
- **`research/cpu_results.csv` rep labels:** the six 0046 rows were appended
  with the post rows in reverse run order (post rep 1 = run b-6, rep 2 = b-3,
  rep 3 = b-2) while the pre rows were in run order (1 = a-1, 2 = a-4,
  3 = a-5). The post rows are relabeled/reordered to rep 1 = b-2, 2 = b-3,
  3 = b-6 so they match the interleaved A B B A A B order in the table
  above. Measured values are unchanged and the raw JSON artifacts are
  untouched.
- **CSV `git_sha`:** the post rows carry `1ddbc14` (the code commit the
  candidate binary was built from), not the later docs/gating head. The
  pre/post mapping is recorded in the Results preamble; no measurement was
  attributed to a commit it was not taken at.

## Staging source location

`crates/server/src/udp/tx.rs`: `SendScratch` (~42–75), `stage_addr`
(~80–106), `send_batch` (Linux `sendmmsg` staging ~176–244; non-Linux
`send_to` fallback ~246–261), and the `bench`-feature-gated bench entry
`send_packed_batch` (~263–275, both cfg branches); re-exported by
`crates/server/src/udp/mod.rs` only with that feature.
`crates/server/examples/bench_tx/send.rs` is deleted; no other staging copy
exists (`grep -rn "sendmmsg" crates/server`).

## Verdict

**kept** — exact refactor: counters byte-identical, loopback byte-identity
test passes through the production implementation, timing within the >2%
regression gate (`pack` −1.30% is a small consistent shift above its CV;
`tick`/`send` are inside noise), tests/conformance green on both terrains,
one staging implementation. No performance win is claimed.

## Rollback

Revert this PR: restores `udp/tx.rs` and the example-local
`examples/bench_tx/send.rs`, removes the feature-gated `send_packed_batch`
wrapper, and drops `required-features` from the `bench_tx` example.
Production defaults were never changed, so the revert is clean.
