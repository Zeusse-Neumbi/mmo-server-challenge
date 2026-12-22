# 0057 — Bench v2 B11: fast UX wrapper, profiles, runtime caps, verdict mapping and gate-policy docs

**Status:** decided (wrapper/profiles/caps/ABBA mapping/docs kept; replacement PR
targets `main` after B7, B8 v2, B9 v3 and B10 v2 merged; B6 sender adapter remains
conditional/blocked)
**Source:** own idea — issue #90 (Bench v2 B11), `research/plans/07-bench-v2/`
**Bottleneck:** constant-use benchmark UX and gate honesty (no default hour-long run;
one lock; explicit caps; schema-v3 verdict path; legacy pack conclusions marked)

## Hypothesis

A single wrapper (`research/bench/bench_v2.sh`) over the production-faithful
`bench_v2` example can give every intent one command with a hard wall cap, a
host-wide lock, build reuse and a schema-v3 ABBA verdict, without changing the
benchmark itself. If the caps and labels are enforced, developers can run after
every edit and still know which gate (pack hard / full-send topology-limited /
official) a result can support.

## Pre-registered gate (issue #90, before running)

1. On the local 4-core host: `smoke` ≤5 s, `quick` ≤60 s (clear screening label),
   default `ab` ≤5 min, `paced` quick ≤90 s; no default command >15 min and
   `full` refuses without `--allow-long`.
2. Runtime-cap enforcement actually times out/refuses; a cap above the profile
   cap is rejected without `--allow-long`.
3. Wrapper help, invalid flags, stale-binary warning/refusal, host-lock refusal,
   progress on stderr, JSON as the last stdout line, concise summary and raw
   artifact path all work.
4. Schema-v3 ABBA fixtures cover PASS / NO-WIN / INCONCLUSIVE / CV / byte-drift;
   existing `cpu_ab.sh`/`cpu_verdict.py` self-test stays green.
5. Docs: METHOD records commands/caps and the hard/full-send/topology/official
   tiers; the v4 addendum marks legacy pack M0 and E2/E3.2 conclusions as
   historical/superseded for gating; PR template mentions `gate_scope`.
6. `cargo test --release` and `--features bench`, clippy (no new warnings),
   `bash -n`/shellcheck, file limits, changed code LOC ≤500.

## Design

- `research/bench/bench_v2.sh` (new, 456 lines) maps commands to the existing
  binary profiles: `smoke`, `quick`, `paced`, `standard`; `full` adds
  `--seeds official-v3+42 --scenario hold --periods 2` and requires
  `--allow-long`; `ab` drives `cpu_ab.sh`.
- Caps are enforced with `timeout --signal=INT --kill-after=5`; timeout maps to
  exit 2, interrupt to 130, usage to 64.
- Build: `cargo build --release -p tide-server --example bench_v2 --features
  bench`, skipped when the binary is fresh; `SKIP_BUILD=1` refuses a stale
  binary unless `--allow-stale`. Native build (`-C target-cpu=native`) is the
  default (`NATIVE=0` disables).
- Host lock: `flock` on `BENCH_LOCK` (default
  `/tmp/opencode/mmo-cpu-bench.lock`), non-blocking refusal by default,
  `--wait` to queue; preflight prints cores/governor/load and competing bench
  processes.
- Raw artifacts: `research/runs-cpu/bench-v2/<exp>/<timestamp>-<cmd>-<pid>/`
  (`cmd.txt`, `meta.txt`, `stdout.log`, `stderr.log`, `run.json`), gitignored.
- `ab`: file mode (JSON file/dir/glob sets) or exec mode
  (`--baseline-cmd`/`--candidate-cmd`, or `--candidate-bin` with the quick
  workload). Schema-v3 mapping: primary `total_tick_ms_p50`, lower-better,
  ≥5%, drift `avg_payload_bytes_per_player_s,avg_neighbors`, CV/guard defaults
  from `cpu_verdict.py`. `--dry-run-order` prints the ABBA plan.
- `--self-test` runs five schema-v3 fixture cases under
  `research/bench/testdata/bench-v2/` through `cpu_verdict.py`, plus wrapper
  unit checks (build/staleness, cap mapping, AB routing/flag forwarding, CSV
  mapping).
- `cpu_ab.sh` is unchanged; `cpu_verdict.py` now rejects invalid runs before
  pairing (`status`, `valid=false`, non-null `invalid_reason`/`full_invalid_reason`,
  legacy `full_valid=false`, separate `pace_valid=false`/`pace_invalid_reason`,
  drops/send errors/tx drops/truncation/slow kicks). Current emitters fold
  full-send validity into the top-level fields; paced validity is never folded,
  so the verdict must not trust top-level `valid` alone.
- AB exec mode routes `--baseline`/`--candidate` as JSON set, executable or
  command (never silently substituting `$BIN`), forwards `--terrain`, `--seed`,
  `--players`, `--ticks` and `-- <args>` (each `printf %q`-quoted for `bash -c`),
  appends `--out "$CPU_AB_OUT"` to generated commands, and calls the
  build/staleness check when either side uses this worktree binary.
- Interrupted runs (130) print the partial-artifact path and exit 130 before
  JSON/CSV/copy work; timeout/SIGKILL 137 maps to 2. `--dry-run-order` shows the
  resolved workload flags, and `ab --brief` captures `cpu_ab` output and prints
  only the verdict line (or tails `ab.log` when no verdict exists, never naming
  a missing verdict path). Generated binary paths are `%q`-quoted for
  `bash -c`, and build provenance is resolved from every command token (bare,
  `taskset`-prefixed, `~`/`$HOME`/PATH forms) so only a side that really uses
  this worktree binary triggers the local build/staleness check. `--exp` must be
  a simple name (no slash) so raw artifacts stay under the gitignored tree, and
  `--pairs` is rejected in AB file mode instead of being silently ignored. The
  self-test resets output flags so it stays hermetic under `--json`/`--allow-long`.

## Commands (host lock held for timed runs)

```bash
bash research/bench/bench_v2.sh smoke --json
bash research/bench/bench_v2.sh smoke --mode inline-send
bash research/bench/bench_v2.sh quick --brief
bash research/bench/bench_v2.sh paced --brief
bash research/bench/bench_v2.sh standard --brief
bash research/bench/bench_v2.sh ab --candidate-bin target/release/examples/bench_v2 --json
bash research/bench/bench_v2.sh ab --dry-run-order --pairs 2 --candidate-bin target/release/examples/bench_v2
bash research/bench/bench_v2.sh ab --baseline research/bench/testdata/bench-v2/base \
  --candidate research/bench/testdata/bench-v2/pass --json
bash research/bench/bench_v2.sh --self-test
```

The commands are generic: the raw artifacts below were produced with
`--exp 0057-b11-ux` (or `BENCH_EXP=0057-b11-ux`), which is why they live under
that directory instead of the default `wrapper/`.

Host: 11th Gen Intel i7-1165G7, 4 cores/4 logical, **powersave**, kernel
6.14.0-37-generic, load1 ~1.7–6.0 during runs (shared host). Local numbers are
screening, not official.

## Measured profile runtimes (wrapper wall, this host)

| Command | Wall | Hard cap | Result |
|---|---:|---:|---|
| `smoke` (pack) | **1.2 s** | 5 s | ok, schema-v3 JSON last line |
| `smoke --mode inline-send` | **1.1–2.5 s** | 5 s | ok |
| `quick` (pack, 20k×120) | **8.1 s** | 60 s | ok, `screening` seed 42 |
| `paced` (20k×120 inline, shipped default) | **24.2 s** (B10 binary-direct; 7.1 s at `--players 10000`) | 90 s | cited, not re-measured by this wrapper |
| `standard` (20k×700) | **45.3 s** | 600 s | ok |
| `ab` default (3 blocks, 6 pairs) | **122 s** | 300 s | INCONCLUSIVE (see below) |

All are well below their caps and no default command approaches 15 min.

## Cap / refusal / lock / stale tests

| Case | Command | Exit | Observed |
|---|---|---:|---|
| cap timeout | `quick --ticks 100000 --cap 2` | **2** | `quick runtime cap 2s exceeded (raw: ...)` |
| cap above profile | `quick --cap 999` | **64** | `cap 999s exceeds the quick profile cap 60s; pass --allow-long` |
| long opt-in | `full` | **64** | refuses, prints estimate and `--allow-long` requirement |
| stale binary | `SKIP_BUILD=1 smoke` after touching a source | **1** | `stale/missing bench_v2 binary (source newer: ...main.rs)` |
| stale allowed | `SKIP_BUILD=1 smoke --allow-stale` | **0** | runs with the warning |
| lock busy | `smoke --lock <held lock>` | **2** | `another benchmark holds <lock> ...` |
| invalid mode | `quick --mode bogus` | **64** | usage error |

Progress (stderr, `--progress` on a cap-3 s run):
`[quick] elapsed 1s / cap 3s (eta <=2s)` … once per second.

## ABBA verdict (default exec, 3 blocks / 6 pairs)

Same binary on both sides (timing measurement, not a real optimisation):
`INCONCLUSIVE`, exit **2**, primary `total_tick_ms_p50`, improvement +2.94%,
signs 6/6 (need 4), guard PASS, **CV baseline 5.00% / candidate 6.23% > 5%
(powersave limit)**. The verdict is honest host-noise rejection, not a fake
PASS/NO-WIN. Dry-run order: `A B B A A B B A A B B A` for 3 blocks.

Schema-v3 file fixtures through `bench_v2.sh --self-test`:

| Case | Verdict | Exit |
|---|---|---:|
| pass | PASS | 0 |
| no-win | NO-WIN | 1 |
| cv | INCONCLUSIVE | 2 |
| byte-drift | NO-WIN | 1 |
| inconclusive (malformed file) | INCONCLUSIVE | 2 |

Synthetic validity checks in `cpu_verdict.py --self-test` (one field mutated per case):

| Case | Verdict | Exit |
|---|---|---:|
| full_valid=false | INCONCLUSIVE | 2 |
| pace_valid=false (paced run) | INCONCLUSIVE | 2 |
| pace_invalid_reason set | INCONCLUSIVE | 2 |
| drops > 0 | INCONCLUSIVE | 2 |
| status=error | INCONCLUSIVE | 2 |
| invalid_reason set | INCONCLUSIVE | 2 |

Wrapper file-mode fixtures: PASS (exit 0, +9.90%) and NO-WIN (exit 1, −0.99%).

## Docs

- `research/METHOD.md`: new "Bench v2 fast benchmark" section with the command/
  cap table, gate tiers (hard pack / full-send topology-limited / official),
  legacy historical status and the pack-mode caveat.
- `research/plans/06-v4-scale/README.md` addendum: old pack-mode E2/E3.2
  conclusions marked **superseded for gating**, to be re-gated with full-send +
  matched budget or official evidence; points at METHOD.
- `.github/PULL_REQUEST_TEMPLATE.md`: CPU-bench checkbox now asks for
  `gate_scope` (`pack-local` hard gate / `full-send-local`; `topology_limited`
  is a separate flag, not a scope) and the `PASS`/`NO-WIN`/`INCONCLUSIVE` verdict.
- Links point at `research/plans/07-bench-v2/` (existing plan tree).

## Checks

- `bash -n research/bench/bench_v2.sh`: OK.
- `shellcheck -S warning research/bench/bench_v2.sh`: clean (rc 0).
- `python3 -m py_compile research/bench/cpu_verdict.py`: OK.
- `cpu_verdict.py --self-test`: 27/27 green (adds full-send-invalid, drops,
  status, invalid-reason, paced-validity, slow-kicks, dropped-segments and the
  other validity fields).
- `bench_v2.sh --self-test` (also with `--json` and `--allow-long`): green
  (5 schema-v3 fixtures + 21 wrapper checks: allow-stale existing/missing,
  137 cap mapping, AB classification, workload forwarding, binary-path
  quoting, external vs local build provenance, bare/taskset/`~`/PATH command
  forms, quoted-argument round-trip, `--out "$CPU_AB_OUT"`, CSV mapping,
  brief gate label).
- `cargo test --release`: all green (lib + bench_fanout 10 + docs; bench_tx/
  bench_v2 need `--features bench`).
- `cargo test --release --features bench`: all green (bench_v2 36, bench_tx 3,
  bench_fanout 10, server lib 52, others).
- Clippy (`-p tide-server --example bench_v2 --features bench`): only the
  pre-existing escaped-newline warning in `metrics.rs`; **no new warnings**
  (this leaf changes no Rust).
- `bash scripts/check_file_limits.sh`: OK (all tracked source files ≤500 lines).
- Changed code LOC: **497** vs `origin/main`
  (`bench_v2.sh` 456 + `cpu_verdict.py` 41; limit 500). Files are 456 and 425
  lines (both <= 500).
- `research/cpu_results.csv`: schema-v3 rows are mapped by `append_cpu_csv` in
  `bench_v2.sh` onto the existing header owned by `cpu_bench.sh` (shared cells:
  `total_tick_ms_p50`, `avg_neighbors`, scan/pack/send worker percentiles,
  `rss_mib`, `rusage_*`, window scalars;
  `avg_payload_bytes_per_player_s` -> `avg_bytes_per_player_s`,
  `peak_payload_bytes_per_player_s` -> `peak_bytes_per_player_s`). The wrapper
  no longer copies the schema or migrates the header, so the two writers cannot
  drift; `--list-metrics` prints the cpu_results.csv header columns. An empty/missing CSV is
  refused (cpu_bench.sh owns the header) and `rep` is 1 because one wrapper
  invocation is one repetition. Rows are appended only for
  rc=0 evidence runs (not screening, aggregate multi-seed or invalid runs);
  wrapper metadata (truncated `git_sha`, timestamp, exp/label) wins over JSON
  fields, and the self-test asserts avg/peak/shared cells; no timing row is
  claimed for this leaf's AB verdict, and no `cpu_results.csv` row is committed
  for the standard/AB local runs (they stay in gitignored raw artifacts): N/A
  for tooling-only evidence.

## Server-affecting gate

N/A: benchmark wrapper, fixtures and docs only; no engine/gameplay code, no
production default change. Oracle/conformance are not re-run for this leaf
(the binary and server are unchanged by B11).

## Raw artifacts (gitignored)

`research/runs-cpu/bench-v2/0057-b11-ux/`:

- `20261217-181712-smoke-1300154/`
- `20261217-181720-quick-1300552/`
- `20261217-181737-paced-1300950/`
- `20261217-181802-standard-1302146/`
- `20261217-181858-ab-1304924/` (verdict + 12 paired runs)

Cap/stale/lock/inline smoke runs were captured under
`research/runs-cpu/bench-v2/wrapper/`.

## Verdict

**Kept.** All profile caps hold with large margin, cap/refusal/lock/stale paths
behave with the documented exit codes, JSON is the last stdout line, the ABBA
path produces deterministic schema-v3 verdicts (PASS/NO-WIN/INCONCLUSIVE, with
CV and byte-drift fixtures), and the gate-policy docs now separate hard,
full-send/topology and official evidence.

## Rollback

Revert the merge commit, or revert this leaf PR's files: remove `bench_v2.sh`,
its fixtures and the METHOD/addendum/template edits; restore the pre-B11
`cpu_verdict.py` (this PR adds invalid-run guards before pairing); and revert
the SESSION/INDEX/this README edits. The schema-v3 `bench_v2` binary remains
usable directly (`--json`), and all historical `bench_fanout`/`bench_tx`/M0
evidence stays readable and unchanged.
