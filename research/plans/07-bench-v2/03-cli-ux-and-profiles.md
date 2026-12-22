# Bench v2 CLI, UX, host profiles and constant-use timing budgets

## 1. Constant-use UX goals

The new benchmark must be **cheap enough to run after every small edit** and
honest enough that its output tells the developer what kind of gate it just
passed. It must not become an hour-long official-hold clone.

Three UX rules:

1. **One obvious command** per intent (`smoke`, `quick`, `ab`, `standard`,
   `full`), with defaults matching constant-use work.
2. **Hard runtime caps + progress + early stop**, so a mistake never burns an
   hour; long/deep runs require explicit opt-in and print an estimate first.
3. **The result says what it proves**: JSON/human report includes `gate_scope`,
   `mode`, `profile`, `screening`/`official-like` workload tag, calibration
   status, host topology, drops/errors, and raw artifact path.

## 2. Local host reality and default settings

Local developer box: i7-1165G7 laptop, `nproc=4`, no SMT, usually `powersave`,
variable turbo/thermal state. Official: AWS `c6in.2xlarge` 8 vCPU Ice Lake +
separate `c6in.8xlarge` loadgen + ENA + tuned Linux.

Defaults on local:

- worker default = `min(available_parallelism, 4)` for quick/smoke; explicit
  `--workers` allowed; record cores/available_parallelism.
- pin to all available local cores (`taskset -c 0-3` at 4 cores) unless
  `--no-pin`; do not oversubscribe by default in pack mode.
- build once with `RUSTFLAGS="-C target-cpu=native"` unless `NATIVE=0`; wrapper
  reuses binary when source/features unchanged (`SKIP_BUILD=1` or freshness
  stamp); cargo tests are separate.
- optional host preflight: no competing `bench_v2`/`bench_fanout`/`bench_tx`/
  cargo/run.sh processes, governor, load average, temperature if readable;
  acquire a host-wide benchmark lock (`flock /tmp/opencode/mmo-cpu-bench.lock`)
  by default for runs and ABBA, so parallel agents/CI shells cannot corrupt CV.
- record governor, CPU model, logical/physical cores, load, temp, frequency
  when readable, kernel, git SHA, build flags, and raw paths in meta/JSON.
- `powersave` is accepted when CV/CI passes with disclosed caveat; if host
  noise breaches threshold, verdict is INCONCLUSIVE and rerun is suggested, not
  a fake reject.

Official-like/8-core verification: CLI accepts `--target-profile 8v` or records
`topology_limited` when `available_parallelism < 8`; thread/topology-sensitive
modes (sender vs inline) refuse hard promotion claim on 4-core host and print
the required next step (`run on target-like 8-vCPU or official milestone`).

## 3. Command surface

Two layers: wrapper `research/bench/bench_v2.sh` (ergonomic, builds/locks/
profiles/CSV/raw dirs/progress/caps) and Rust example `bench_v2` (the actual
benchmark, machine JSON, deterministic controls). Both expose `--help`.
Wrapper commands:

```text
bash research/bench/bench_v2.sh smoke [--terrain submissions/openwater-zeusse-neumbi/terrain.txt]
bash research/bench/bench_v2.sh quick [--mode pack|inline-send|auto] [--seed 42] [--json]
bash research/bench/bench_v2.sh ab --candidate <cmd-or-json-set> [--mode pack|inline-send]
bash research/bench/bench_v2.sh standard [--mode ...] [--seeds official+regression]
bash research/bench/bench_v2.sh full [--allow-long] ...
bash research/bench/bench_v2.sh paced [--ticks 120] ...
```

- `quick` defaults to an explicit mode label and prints whether it is a
  `screening` short peak-state run or a representative converge run; never
  silently substitutes one for the other.
- `ab`: accepts baseline/candidate executable paths or saved JSON sets, runs
  ABBA blocks under the host lock, maps schema v3 keys to existing
  `research/bench/cpu_ab.sh`/`cpu_verdict.py` (extended or metric-mapped), and
  emits deterministic JSON + exit code 0 PASS / 1 NO-WIN / 2 INCONCLUSIVE
  (usage 64). Pre-registered primary metric/threshold printed before execution.
- `--candidate` can be a command/binary built in another worktree; no checkout
  mutation of current tree. Baseline defaults to current merged main binary or a
  saved baseline JSON path provided by user; evidence records both SHAs/build
  flags.
- `--dry-run-order` prints/tests ABBA ordering without running; `--list-metrics`
  prints schema v3 fields; `--explain` shows what the selected mode includes/
  excludes and which gates it can support.
- No command defaults to a long hold; `full`/multi-period/paced > caps require
  `--allow-long` and print estimated time + countdown/ETA; SIGINT-safe raw
  output cleanup/partial status.

## 4. Runtime profiles — concrete budgets

These budgets are for the local 4-core laptop and are **enforced/targeted**
during implementation. B11 measures actual values on this host and tunes the
tick counts so caps hold; if any cap cannot be met, the profile defaults are
reduced or require `--allow-long` rather than shipping an hour-long default.

| Wrapper / mode | Players | Ticks / work | Target wall | Hard cap | Notes |
|---|---:|---|---:|---:|---|
| `smoke` pack | 2,000 | 100 | 0.3–1.5 s | 5 s | catches build/CLI/sink crashes |
| `smoke` full-send | 2,000 | 30 | 0.5–2 s | 5 s | socket/Tx smoke; deterministic bytes |
| `quick` pack (default screening) | 20,000 | 120–250 quick-converge or documented 180 ticks | 5–12 s | **20 s** (aim); hard cap 45 s incl. build? | constant edit feedback |
| `quick` inline-send (screening) | 20,000 | 60–120 ticks peak-state | 8–20 s | **30 s** | tests full pipeline quickly; `screening` tag |
| `ab` pack default | 20k quick workload, 3 ABBA blocks (6 runs) | as quick | 1–3 min | **5 min** | paired verdict; no need to rerun baseline every time? still interleaved |
| `ab` inline-send | 20k quick workload, 3 ABBA blocks | as quick-full | 2–4 min | **6 min** | topology caveats printed |
| `standard` pack/standard converge | 20k × 700, 1–3 seeds | 25–40 s/rep | 1.5–4 min | **10 min** | evidence baseline; seed set optional; if 3 seeds >cap use 1 seed + separately record or explicit opt-in |
| `standard` full-send | 20k × 700, 1 seed | 30–60 s/rep | 1–2 min/rep | **10 min** | exact full path; multiple seeds opt-in |
| `full` multi-seed/multi-period | 20k, 2–3 periods, ≥3 seeds | opt-in | 5–20+ min | refuse unless `--allow-long`, always print estimate | calibration/deep only |
| `paced` quick | 20k, 60–120 ticks @20 Hz | ≥3–6 s sleep + work | 10–30 s | **90 s** | real-wall late smoke |

Rationale: keeping weighted peak-state quick ticks short (~120–200) still
exercises the dense convergence/high-neighbour state and full production path,
while `standard`/evidence uses 700-tick official-kinematics converge for ratios
and M0-style comparisons. `quick-converge` is explicitly tagged `screening`
and never used to claim official calibration or replace full evidence.

## 5. Output and exit contract

### 5.1 Human output (stdout)

Concise, stable, ~15–25 lines:
- header: `bench_v2 <mode> <profile> scenario=... players=... workers=... seeds=... git=... host=...`
- phase/window summary table (timings ms p50/p95/p99/max, fanout pack/full,
  bytes payload/wire per player/s, neighbors, drops/errors, RSS/allocs)
- gate/classification footer:
  `mode=inline-send gate_scope=full-send-local topology_limited=true calibration=screening`
  `json=<path>  raw=<dir>  next=<suggested ab command>`
- progress on stderr: `[quick] warmup 40/40 | measured 120/120 | elapsed 7.3s | eta 0s`
  with tick/window updates no more than every ~0.25 s (avoid log spam; TTY only
  or `--progress`).

### 5.2 JSON schema v3 (last stdout line with `--json`)

Stable top-level keys documented in README/METHOD and tested with a schema
fixture. Include at minimum:

- `schema:3`, `bench:"bench_v2"`, `mode`, `profile`, `status`, `valid`,
  `invalid_reason`, `gate_scope`, `screening`, `workload_version`,
  `calibration`;
- host/workload: `host{cpu,cores,logical,governor,freq,load,temp,kernel}`,
  `workers`, `senders`, `active_threads`, `core_budget`, `topology_limited`,
  `players`, `ticks`, `warmup`, `scenario`, `seed`, `seeds`, `periods`,
  `terrain`, `git_sha`, `build_flags`;
- metrics: phase percentiles and `*_worker_ms`, `fanout_pack_ms_*`,
  `fanout_full_ms_*`, `flush_*`, `total_tick_ms_*`, payload/wire bytes per
  player/s avg/peak, dgrams, neighbors, enters/leaves, `spins`/`late_ticks_total`,
  `window5s_*` arrays/scalars, per-period breakdown for multi-period,
  `rusage_*`, `rss_mib`, `allocs_per_tick`, `send_calls`, `messages`,
  `segments`, `bytes_sent`, `drops`, `send_errors`, `queue_high_water`,
  `backpressure`, `slow_kicks` when applicable;
- `tolerance_notes`/`comparison` optional reference to comparator baseline.

JSON serialization must be deterministic given timing-free fields; timing
fields may vary run to run. Raw per-rep JSONs retained under
`research/runs-cpu/bench-v2/<exp>/<timestamp>-<label>/` (gitignored) and
durable CSV row appended to `research/cpu_results.csv` matching existing
header/migration policy (B11 updates parser/CSV mapping).

### 5.3 Exit codes (wrapper + binary)

| Code | Meaning |
|---|---|
| 0 | run/verdict PASS or successful evidence run |
| 1 | verdict NO-WIN / gate failure / benchmark error |
| 2 | INCONCLUSIVE / host noise / invalid run (CV, drops unexpected, host contention) |
| 64 | usage/CLI error |
| 130 | interrupted (raw partial artifacts documented) |

## 6. Host topology and core-budget UX (B5)

- Always print/record: `available_parallelism`, workers, RX threads (2 when
  applicable), sender threads, main/epoll, total named threads, active compute
  budget, `oversubscribed` boolean; include `--core-budget all|matched|explicit`
  and `--senders N`.
- `matched` semantics: sender mode uses `workers = cores - senders` (reject
  `senders >= cores`) so workers + senders = cores for compute; inline mode uses
  `workers = cores`;
  also support explicit `--workers`/`--senders` for sweeps with an
  `oversubscribed` warning. Record the exact formula and values in JSON.
- Compute and report `work_worker_ms` sum, `parallel_efficiency =
  sum_phase_worker_ms / (wall_ms * active_compute_threads)` (or nearest defined
  formula tested with unit fixtures), and `normalized_wall_ms = wall_ms *
  active_compute_threads` as topology-aware secondary metrics. These help
  compare shared CPU work across 4-core local and 8-vCPU target runs; they do
  not replace wall when validating threading.
- `topology_limited = true` automatically when `cores < 8` for sender/topology
  modes or when oversubscribed; report text explains resulting gate tier.

## 7. Fast-development ergonomics

- `quick` prints the exact diff-friendly primary metrics at top and writes the
  full JSON; `--brief` prints only 5 lines; `--json` suppresses human table.
- Build caching/staleness: wrapper computes cargo fingerprint or relies on
  `cargo build` incremental; supports `SKIP_BUILD=1`. A stale-binary warning is
  printed if `git rev-parse`/mtime differs from source checkout unless
  `--allow-stale`.
- Fail fast on invalid flags, missing terrain, wrong mode/topology, or missing
  loopback prerequisites; no silent fallback to pack mode when inline-send is
  requested (explicitly error or require `--allow-pack-fallback`).
- Host lock/progress: `flock` path overridable (`BENCH_LOCK`), timeout options;
  concurrent run refuses with clear message instead of contaminating timings.
- Raw artifact hygiene: raw JSON/logs stay gitignored, README evidence links
  path; no huge logs in git; cap captured output.

## 8. B11 acceptance examples

B11 is complete only when on the local 4-core host:
- `bench_v2.sh smoke` completes ≤5 s, reported exit 0, JSON valid schema v3;
- `bench_v2.sh quick` completes ≤60 s with printout and raw artifacts, declared
  `screening` label when using quick peak-state scenario;
- `bench_v2.sh ab --dry-run-order` demonstrates ABBA ordering and a saved
  fixture/file-mode verdict; `cpu_ab` integration tests pass;
- a deliberate regression fixture/candidate is NO-WIN/exit 1 and ambiguous host
  noise fixture yields INCONCLUSIVE/exit 2;
- `--help` and `--explain` document modes/profiles/caps; docs in METHOD and
  v4 plan addendum point to this plan; shell/python/bash syntax and file/PR-size
  limits pass; no default command can run longer than 15 min without explicit
  `--allow-long`.
