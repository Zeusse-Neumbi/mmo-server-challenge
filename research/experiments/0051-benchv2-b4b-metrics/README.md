# 0051 — Bench v2 B4b: full-send schema v3 metrics fields and fixtures

**Status:** decided (kept; reporting-only, pack mode unchanged)
**Source:** own idea — issue #95 (split from #83), `research/plans/07-bench-v2/`
**Bottleneck:** B4/bench fidelity reporting (full-send phase/send fields)

## Hypothesis

The full-send reporting surface can be added to `bench_v2/metrics.rs` as its
own leaf: a `Full` field group plus schema-v3 keys for phase attribution
(scan/pack/queue/session/flush/send/barrier), `fanout_full_ms_*`,
`flush_worker_ms_*`, `barrier_ms_*`, send calls/messages/segments/attempted/
sent/dropped/errors, payload-vs-wire separation, control/validity and socket/
sink diagnostics. Pack mode keeps its existing fields and `gate_scope`
`pack-local` and reports zero send fields; a fixture test pins the schema.

## Pre-registered gate (issue #95)

1. `cargo test --release --features bench` green; schema-v3 full fixture test
   asserts the new keys and balanced JSON.
2. Pack mode deterministic content unchanged vs the B2 baseline on the same
   seed/workload, `gate_scope=pack-local`, send fields zero.
3. No mode/sink/main/CLI implementation in this leaf (one-line `full: None`
   placeholder in main so the shared `Data` type compiles).
4. Clippy no new warning in touched files; file limits; ≤500 changed code LOC.
5. Server-affecting checks N/A: example-only reporting change, production
   untouched.

## Commands

```bash
cargo test --release --features bench --example bench_v2
flock /tmp/opencode/mmo-cpu-bench.lock -c \
  './target/release/examples/bench_v2 --profile smoke --ticks 30 --mode pack --json'
cargo clippy --release --features bench --all-targets
```

## Results

- bench_v2 example tests: 13 passed, including
  `schema_v3_full_fixture_has_send_path_fields` (asserts
  `mode=inline-send`, `gate_scope=full-send-local`, `send_calls`, `bytes_sent`,
  `sink_recv_dgrams`, `barrier_ms_p50`, `topology_limited`, `ports`,
  `reliable_acked`, `full_valid`, and balanced braces) and the existing pack
  schema fixture.
- Pack smoke 2k×30 vs the B2/0049 reference: `payload_bytes` 41,815,739,
  `segments` 75,328, `max_neighbors` 399, `avg_neighbors` 42.387783,
  enters/leaves identical; `mode=pack`, `gate_scope=pack-local`; send fields
  zero. Raw: `research/runs-cpu/bench-v2/0051-b4b/pack-smoke.json`.
- Clippy: no new warning in `metrics.rs`; file limits OK.

## Verdict

**Kept.** Reporting-only leaf; B4c consumes these fields. Rollback: revert the
leaf PR. No `research/cpu_results.csv` row (no CPU bench cells; fixture and
pack parity only).
