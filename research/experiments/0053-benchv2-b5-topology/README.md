# 0053 — Bench v2 B5: topology/core-budget model, host fingerprint, efficiency metrics

**Status:** decided (kept; functional gates pass; rebased onto main for PR #119)
**Source:** own idea — issue #84, `research/plans/07-bench-v2/` (`01-architecture.md`
§4/§5, `03-cli-ux-and-profiles.md` §2/§6, `04-execution-gates.md` B5)
**Bottleneck:** B4 topology honesty (4-core local vs 8-vCPU target) + missing
host/thread-budget fingerprint in schema v3

## Hypothesis

Making the thread/core budget explicit in `bench_v2` (host fingerprint,
`workers`/`senders`/`rx_threads`/`active_threads`, `core_budget=all|matched|explicit`,
`oversubscribed`) and adding a topology-aware efficiency metric lets a local
4-core result state exactly what it can and cannot gate, while `--core-budget
matched` deterministically reconciles inline (`workers=cores`) and sender
(`workers=cores-senders`, requires `senders<cores`) budgets. On the local 4-core host,
inline/sender-sensitive modes must report `topology_limited=true` and point at
the 8-vCPU/official next step; pack mode must stay non-limited unless the
compute budget is oversubscribed. Existing pack/full-send content, defaults and
runtime caps must not change.

## Pre-registered gate (issue #84 / B5 contract, before runs)

1. **Budget formulas (unit-tested):** `matched` inline/pack `workers=cores`,
   `senders=0`; `matched` sender `workers=cores-senders` (rejected when
   `senders>=cores`, never clamped) and `workers+senders=cores`;
   `explicit`/`all` keep the flags with
   `oversubscribed = workers+senders > cores`.
2. **Impossible budgets/flags rejected (exit 64):** unknown `--core-budget`,
   `matched` together with `--workers`, `matched` sender with `senders>=cores`,
   `--workers 0`, zero available cores.
3. **Topology labels:** 4-core inline/sender `topology_limited=true`; 8-vCPU
   inline/sender not limited; oversubscription always limits; pack at 4 cores
   with `workers<=cores` is not limited.
4. **JSON/fingerprint fixture:** schema v3 carries the nested host object
   (`cpu,cores,logical,physical,smt,governor,freq_mhz,freq_max_mhz,load1,temp_c,
   kernel,arch`) plus topology fields and the efficiency fields/types.
5. **Efficiency:** `normalized_wall_ms = fanout_wall_ms * active_threads`,
   `parallel_efficiency = sum_phase_worker_ms / normalized_wall_ms` with unit
   fixtures (including the 0-denominator and >1 sampling cases documented).
6. **Runtime/behavior:** smoke ≤5 s and quick ≤60 s (unchanged caps);
   pack/full-send content counters unchanged; benchmark-example-only change.
7. **Hygiene:** `cargo test --release`, `cargo test --release --features bench`,
   clippy no new warning from touched files, file limits, ≤500 changed code LOC.

## Commands (host lock held)

```bash
flock /tmp/opencode/mmo-cpu-bench.lock -c \
  './target/release/examples/bench_v2 --profile smoke --mode pack'
flock /tmp/opencode/mmo-cpu-bench.lock -c \
  './target/release/examples/bench_v2 --profile smoke --mode inline-send'
flock /tmp/opencode/mmo-cpu-bench.lock -c \
  './target/release/examples/bench_v2 --profile quick --out <raw>/quick-pack-rN.json --json'
flock /tmp/opencode/mmo-cpu-bench.lock -c \
  './target/release/examples/bench_v2 --profile quick --mode inline-send --out <raw>/quick-inline-rN.json --json'
./target/release/examples/bench_v2 --mode inline-send --core-budget matched --explain
./target/release/examples/bench_v2 --mode inline-send --core-budget explicit --workers 6 --explain
cargo test --release && cargo test --release --features bench
cargo clippy --release -p tide-server --features bench --all-targets
bash scripts/check_file_limits.sh && bash scripts/check_pr_size.sh --base origin/main
```

Raw (gitignored): `research/runs-cpu/bench-v2/0053-b5-topology/`
(`quick-{pack,inline}-r{1,2,3}.json`, `smoke-{pack,inline}.txt`,
`explain-*.txt`).

## Implementation

`crates/server/examples/bench_v2/` only (no engine change):

- `cli.rs`: `Topology` + pure `resolve_topology(cores, mode, budget, workers,
  senders, sink_threads)`; `--senders`, `--core-budget`, `--explain`; help text;
  validation. `Args` keeps the historical 9-field shape so the shared
  `bench_fanout` scenario module is untouched; `Args.workers` mirrors the
  resolved value but run/report read `Topology::workers`.
- `metrics.rs`: topology JSON fields, shared efficiency inputs, human
  header/footer with gate scope + next step, updated schema fixtures.
- `metrics/topology.rs`: host fingerprint (physical cores restricted to the
  CPU affinity mask and clamped to the quota-capped logical budget, SMT, arch,
  freq-max), `normalized_wall_ms`/`parallel_efficiency`, gate scope, tests.
- `main.rs`: sizes the rayon pool from `Topology::workers`.

Senders only exist with a sender backend: inline-send flushes from its workers,
so `--senders N` is accepted, noted on stderr and recorded as `senders=0`
today (B6 wires the real sender adapter). `rx_threads` is 0 in these modes; a
paced mode (B10) would report real RX threads. `total_threads` counts the
compute budget + RX + main + one discard-sink drain thread per `--ports` socket
in inline/sender-sensitive modes (pack: compute + main).

## Host fingerprint (recorded, quick inline rep 1)

```json
{"cpu":"11th Gen Intel(R) Core(TM) i7-1165G7 @ 2.80GHz","cores":4,"logical":4,
 "physical":4,"smt":false,"governor":"powersave","freq_mhz":2039.887,
 "freq_max_mhz":4700.0,"load1":4.72,"temp_c":71.0,"kernel":"6.14.0-37-generic",
 "arch":"x86_64"}
```

Physical cores come from unique `(physical id, core id)` pairs in
`/proc/cpuinfo`, restricted to the process CPU mask (`Cpus_allowed_list` from
`/proc/self/status`, which honors cgroup cpusets and `taskset`/affinity) so a
pinned or container run cannot count CPUs it cannot use; when the mask or the
ids are unavailable it falls back to logical `available_parallelism`. Because
`available_parallelism` is also capped by cgroup CPU quota (`cpu.max`) while the
mask is not, the reported physical count is clamped to logical (`physical <=
logical` always) and `smt` reflects the effective quota-capped budget, not raw
topology. On the official `c6in.2xlarge` this yields 8 logical / 4 physical
(`smt=true`), matching "8 vCPU = 4 physical cores".

## Core-budget examples

4-core inline/pack rows are **recorded** on this host (`--explain` / JSON).
Sender-send rows are **modeled/unit-fixture only** (the CLI rejects
`--mode sender-send` until the B6 backend), and 8-vCPU rows are **mocked** from
the same formula because no 8-vCPU host is available locally. Matched cases are
asserted in `cli::tests::matched_budget_formulas`; the 8v sender explicit row is
formula-derived (oversubscribed, total 27).

| Host | Mode | Budget | workers | senders | active | oversub | topology_limited | total |
|---|---|---|---:|---:|---:|---|---|---:|
| 4c | inline-send | matched | 4 | 0 | 4 | false | **true** | 21 |
| 4c | inline-send | explicit | 6 | 0 | 6 | **true** | **true** | 23 |
| 4c | pack | all | 4 | 0 | 4 | false | false | 5 |
| 4c | sender-send | matched | 2 | 2 | 4 | false | **true** | 21 |
| 8v | inline-send | matched | 8 | 0 | 8 | false | false | 25 |
| 8v | sender-send | matched | 6 | 2 | 8 | false | false | 25 |
| 8v | sender-send | explicit | 8 | 2 | 10 | **true** | **true** | 27 |

`topology_limited` is automatic and computed once in `resolve_topology`:
`oversubscribed`, or (`cores < 8` or `active_threads < 8`) in a sender/
topology-sensitive mode. `total_threads` counts compute + RX + main + one
discard-sink drain thread per `--ports` socket. The human footer prints the
resulting gate scope and the next step, never a hard-gate claim:

```text
mode=inline-send gate_scope=full-send-local topology_limited=true oversubscribed=false core_budget=matched ...
next: local host has <8 cores: topology-limited, rerun on target-like 8-vCPU or official milestone for a hard gate
```

On an >=8-core host with a <8-thread budget the next line instead reads
`compute budget <8 threads: topology-limited, raise --workers or use --core-budget matched`.

## Efficiency metric

Documented and unit-tested formula (JSON `efficiency_formula`):

```text
work_worker_ms      = sum(scan_worker_ms + pack_worker_ms + send_worker_ms)
fanout_wall_ms      = sum(per-tick fanout wall: pack wall or fanout_full incl. flush)
normalized_wall_ms  = fanout_wall_ms * active_threads
parallel_efficiency = work_worker_ms / normalized_wall_ms      (0 if denominator 0)
```

`*_worker_ms` are sampled-and-extrapolated worker sums (not wall), so the
efficiency is an estimate and is **not clamped**: pack quick rep 1 measured
`work 14,823.6 / wall 3,449.5 / threads 4 → 1.074`; inline quick rep 1 measured
`22,585.3 / 6,232.7 / 4 → 0.906`. Values >1 are sampling noise, disclosed; the
metric is a topology-aware secondary comparison, never a replacement for wall
time. Fixtures cover `(400,200,2)=1.0`, `(400,400,4)=0.25`, zero wall, zero
threads and the >1 case.

## Runtime (screening; host loaded by a parallel agent)

Host: i7-1165G7 4c/4t, powersave, kernel 6.14.0-37-generic, load 1 ≈2–5 during
runs, host `flock` held, no other bench/tx process inside the lock.

| Run | Wall | Cap |
|---|---:|---:|
| smoke pack ×2 | 0.98 / 0.73 s | 5 s |
| smoke inline ×2 | 0.89 / 0.92 s | 5 s |
| quick pack ×3 | 4.31 / 5.65 / 5.91 s | 60 s (target 45) |
| quick inline ×3 | 8.94 / 8.41 / 8.01 s | 60 s |

All caps hold; pack/full-send content counters are unchanged from B2/B4c
(the same workload and sinks; only reporting/CLI fields were added). Timings
are screening only (powersave, shared host).

## Tests / limits

- `cargo test --release`: all green (server lib 33, bench_fanout 10, bench_tx 3;
  bench_v2 is bench-feature-gated).
- `cargo test --release --features bench -p tide-server --example bench_v2`:
  29 tests in the example binary = 19 bench_v2-owned `#[test]` functions
  (6 `cli` + 8 `metrics` + 4 `topology` + 1 `main`) + 10 from the path-included shared modules
  (8 legacy metrics + 2 scenario). `cargo test --release --features bench` is
  all green with server lib 34.
- `cargo clippy --release -p tide-server --features bench --all-targets`: no
  warning from any touched `bench_v2` file (pre-existing warnings elsewhere).
- `bash scripts/check_file_limits.sh`: OK.
- `bash scripts/check_pr_size.sh --base origin/main`:
  **500 changed code LOC** (limit 500).
- Server-affecting: **N/A** — only `examples/bench_v2/{cli,main,metrics}.rs` and
  `metrics/topology.rs` change; production engine/server code is untouched.
  Conformance from B4a/B4c remains valid for production code.
- `research/cpu_results.csv`: no rows. These are screening timings without a
  schema-matched CPU cell; the legacy header is the `bench_fanout` schema-v2 set
  and B11 owns the v3 parser/CSV migration. Raw v3 JSON is retained above.

## Correction note (2026-12-21)

An earlier revision of this README said "bench_v2 20 tests" without explaining
the split and wrote the matched sender formula as `max(1, cores - senders)`.
Verified at this head: the example binary really runs 29 tests, but only 19 are
bench_v2-owned (6 `cli` + 8 `metrics` + 4 `topology` + 1 `main`); the other 10 come from the shared modules
it includes (8 legacy metrics + 2 scenario). The code rejects `senders >= cores`
instead of clamping, so the formula is `workers = cores - senders`. Raw run
artifacts are unchanged.

## Verdict

**Kept.** The topology/core-budget model is explicit and unit-tested, the host
fingerprint and efficiency fields are in schema v3 with fixtures, 4-core runs
label themselves topology-limited with a concrete next step, 8-vCPU matched
budgets are modeled correctly, existing modes/defaults/caps/content are
preserved, and the change is benchmark-example-only at 500 code LOC. Rebased
onto main after B1–B4c merged; PR #119 targets `main` with `Closes #84`.
Rollback: revert this leaf PR (delete the CLI/metrics additions and this
evidence); benchmark default modes and production code are unchanged.
