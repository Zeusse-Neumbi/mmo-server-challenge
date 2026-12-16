# 0032 — E2.1 socket-level UDP_SEGMENT GSO option + TX microbench A/B

**Status:** completed — **rejected** (evidence-only PR, 0 code LOC; the
candidate implementation was built, tested and benchmarked, then reverted)
**Source:** own, leaf issue #34 (Epic 2, `research/plans/06-v4-scale/02-tx-pipeline.md` E2.1)
**Bottleneck:** B3 kernel send CPU — per-message cmsg construction in the
production `sendmmsg` staging (`udp/tx.rs::send_batch`).

## Hypothesis (pre-registered before running)

Setting `setsockopt(SOL_UDP, UDP_SEGMENT, 1400)` once per UDP socket and
dropping the per-message UDP_SEGMENT cmsg reduces kernel-send CPU on the
same packet mix by ≥5%: the kernel skips per-message cmsg parsing/copying
while segmenting identically. Syscall *count* (one `sendmmsg` per batch)
is unchanged by construction, so the gate is on send time / sys CPU, with
bytes and segments required identical.

Kernel probe on this host (Linux 6.14.0-37-generic, before implementation):
socket-level option takes a 4-byte `int` (1400 accepted, `getsockopt`
reads 1400 back; a 2-byte `unsigned short` is `EINVAL` — unlike the cmsg
payload, which is `u16`). Loopback segmentation with the socket option,
cmsg, IPv4 and IPv6, and sizes 3000/2800/1401/1400/small, all produce
identical segment sizes `[1400, 1400, 200]` etc. and byte-identical
payloads. So the mechanism is available here; the question is only cost.

## Independent variable

One variable: GSO staging mode.

- Baseline (A): per-message UDP_SEGMENT cmsg (`segs > 1`), current
  production behaviour. Bench: `bench_tx --gso cmsg`.
- Candidate (B): socket-level `UDP_SEGMENT=1400` set once at socket setup;
  `sendmmsg` messages carry one iovec and no cmsg. Bench:
  `bench_tx --gso socket` (fails loudly, exit 2, if the option is
  refused) / `--gso auto` (try socket-level, else cmsg, reported).
- Production: `udp/session.rs::start` tries the socket option once per
  socket (env `TIDE_GSO=cmsg` forces the legacy path as rollback knob);
  `udp/tx.rs::send_batch` skips cmsg construction only for sockets where
  setup succeeded, per-socket fallback otherwise. Non-Linux unchanged.

Bench default stays `--gso cmsg` (historical/M0-comparable); the mode is
reported in JSON (`gso_mode`, `gso_socket_active`, `gso_errno`).

## Held constant

Same packet mix: production `Packer`, seed 42, `--players 20000
--ticks 100 --warmup 10 --batch 32`, profile `steady` (primary) and
`peak` (secondary confirmation), native release build
(`RUSTFLAGS="-C target-cpu=native"`), single sender thread pinned to
core 0 (`taskset -c 0`), governor `powersave` (recorded per run;
CV gate <5% on the primary metric), sequential ABBA pairs via
`research/bench/cpu_ab.sh` (3 blocks = 6 pairs), no other bench running.

## Commands (pre-registered)

```bash
RUSTFLAGS="-C target-cpu=native" cargo build --release -p tide-server --example bench_tx
# pilot: one A/B pair each mode (see Results)
# full: cpu_ab.sh exec mode, primary send_tick_ms_p50 (lower, >=5%),
# guard tick_ms_p50 (<=2% regression), CV metric send_tick_ms_p50,
# drift metrics bytes_attempted,segments,bytes_sent (expect exact)
bash research/bench/cpu_ab.sh --pairs 3 \
  --out-dir research/runs-cpu/0032-gso-ab \
  --baseline-cmd 'taskset -c 0 ./target/release/examples/bench_tx --players 20000 --ticks 100 --warmup 10 --batch 32 --seed 42 --profile steady --gso cmsg --json' \
  --candidate-cmd 'taskset -c 0 ./target/release/examples/bench_tx --players 20000 --ticks 100 --warmup 10 --batch 32 --seed 42 --profile steady --gso socket --json' \
  --primary send_tick_ms_p50 --direction lower --min-improvement-pct 5 \
  --guard-metric tick_ms_p50 --cv-metric send_tick_ms_p50 \
  --drift-metrics bytes_attempted,segments,bytes_sent
cargo test --release
bash scripts/check_file_limits.sh
bash scripts/check_pr_size.sh origin/main HEAD   # <= 500 changed code LOC
```

## Acceptance criteria (from issue #34, written before the runs)

1. `send_tick_ms_p50` median improves ≥5% (candidate vs baseline) over
   ≥3 ABBA pairs, CV <5% per side (powersave), via `cpu_ab.sh` verdict
   PASS; `tick_ms_p50` guard regression ≤2%.
2. Identical `bytes_attempted` / `segments` / `bytes_sent` / dropped in
   every rep (drift gate), plus loopback byte-equality tests for both
   staging modes (IPv4 + IPv6 socket-level segmentation).
3. `cargo test --release` green; clippy clean on touched code;
   file-limits and PR-size (≤500) green.
4. Server-affecting: oracle 0 violations (in `cargo test --release`)
   + `tide-bot --mode check` 25/25 CONFORMANT on both terrains
   (tidepool + archipelago/openwater; exact terrains recorded below)
   + fair-play audit (diff touches only `setsockopt(UDP_SEGMENT)` on
   ordinary UDP sockets; no kernel bypass).
5. FAIL → do **not** merge behaviour: evidence-only PR (0 code LOC),
   close #34 rejected. PASS → keep implementation (production tries
   socket-level at setup with per-socket cmsg fallback; bench default
   remains `cmsg`).

## Results

Candidate built first (production `udp/gso.rs` helper + `tx.rs`/
`session.rs` wiring + `bench_tx --gso cmsg|socket|auto`, 218 changed
code LOC — inside the 500 budget, `session.rs` kept at 499 lines by
extracting the helper and removing one blank line). All numbers below
are candidate-vs-baseline on the candidate build; the code was then
reverted (see Verdict).

**Pilot (steady, 20k):** two adjacent pairs, `send_tick_ms_p50`
socket vs cmsg −0.1% and −1.3%; bytes/segments identical.

**Full ABBA (`cpu_ab.sh`, 3 blocks = 6 pairs, steady 20k, core 0,
powersave):**

| metric | cmsg (A) median | socket (B) median | Δ |
|---|---|---|---|
| `send_tick_ms_p50` (primary) | 62.989 ms | 62.182 ms | **−1.28%** |
| `tick_ms_p50` (guard) | 74.197 ms | 73.402 ms | −1.07% (pass ≤2%) |
| `rusage_sys_ms` | 6,999 ms | 6,908 ms | −1.30% |
| `send_batch_ms_p50` | 0.1000 ms | 0.0986 ms | −1.42% |
| syscalls (`sendmmsg` calls) | 62,500 | 62,500 | 0 (unchanged by construction) |
| bytes_attempted / segments / bytes_sent | 7,307,954,308 / 6,162,891 / same | identical | 0.0% drift, 0 dropped, every rep |

All 6 pairs improved on the primary (−1.98%, −1.01%, −1.49%, −1.14%,
−1.73%, −1.23%): a real, sign-consistent ~1.3% send-time saving, but
far below the ≥5% gate. Runner verdict: **INCONCLUSIVE** (exit 2)
solely on the CV gate — `send_tick_ms_p50` CV 18.2% / 17.8% vs the 5%
powersave limit, because pair 1 of each side landed in the host's
slow send regime (~91–93 ms vs the ~62 ms of the other five reps; the
send bimodality already recorded in exps 0027/0031). The paired deltas
are regime-matched (adjacent runs) and the gate fails on magnitude
(−1.28% ≪ 5%) regardless of CV, so no rerun could rescue it.
Verdict JSON: `research/runs/0032-e2-1-gso/verdict-steady.json`
(regenerated by `--dry-run` file mode over the exec-mode outputs in
`research/runs-cpu/0032-gso-ab/20261216-083357-672423/`).

**Peak pilot (indicative):** pair 1 invalid (host regime switched
between adjacent runs, 85.6 → 106.0 ms — disclosed, not used); pair 2
−0.8% on `send_tick_ms_p50`, bytes/segments identical (8,319,851 /
10,293,443,799). Consistent with the ~1% steady effect.

**Correctness (candidate tree):** `cargo test --release -p tide-server
--lib --example bench_tx`: lib 25 pass (incl. new
`udp::gso::tests::socket_level_gso_segments_like_cmsg_ipv4_and_ipv6` —
3000 B → `[1400,1400,200]` byte-identical on v4 and v6, boundaries
1400/1401/small single-datagram — and the visibility oracle suite),
`bench_tx` 4 pass (incl. new socket-GSO byte-identical Packer delivery
v4+v6); clippy clean on touched files (pre-existing warnings elsewhere
untouched). `--gso socket` was verified active (`gso_socket_active=1`,
errno 0) in every candidate rep; `--gso bogus` exits 2.

**Final tree:** `cargo test --release` 68 pass (28+2+2+23+10+3);
`check_file_limits.sh` OK; `git diff origin/main -- crates/` empty
(engine files byte-identical to `origin/main` again). Server-affecting
checks on the final PR: oracle/tide-bot N/A (0 code LOC, exp-0031
precedent) — the candidate's own loopback/oracle tests above are the
correctness record. Fair-play: the candidate only called
`setsockopt(SOL_UDP, UDP_SEGMENT)` on ordinary UDP sockets (no raw /
AF_XDP/bypass); this PR touches no code at all.

## Verdict

**rejected** — mechanism verified end-to-end (option accepted on this
kernel, IPv4/IPv6 segmentation byte-identical, per-socket cmsg
fallback designed and tested), and the effect is real but small:
−1.28% median `send_tick_ms_p50` (6/6 pairs), −1.30% sys CPU, zero
syscall-count change. That is below the pre-registered ≥5% gate, so
per issue #34 the behaviour is **not merged**: this PR is
evidence-only (0 code LOC — experiment README, INDEX/SESSION updates,
16 `cpu_results.csv` rows labelled `bench_tx-gso32-{cmsg,socket}[-peak]-20000`,
git_sha `2363ca69c1d6` i.e. the `origin/main` base the candidate was
built on). The candidate's reusable findings for any future leaf:
the socket option takes a 4-byte `int` (2-byte `EINVAL`, unlike the
`u16` cmsg), verify with `getsockopt`, and expect ~1% — worth
re-gating only inside a design where userspace staging (not kernel
loopback enqueue) dominates.

**Rollback:** already applied on this branch — candidate code reverted
before the PR; production and `bench_tx` remain exactly `origin/main`
(cmsg staging, no `--gso` flag). To revive: reimplement the reverted
218-LOC candidate (described above) behind the same gate.
