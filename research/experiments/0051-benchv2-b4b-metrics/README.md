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

- bench_v2 example tests: 18 passed after rebasing onto main's B2 pack tests,
  including the pack field-mapping fixture
  (`fanout_pack_ms_*` distinct from `pack_worker_ms_*`, zero send fields), the
  full field-mapping fixture (distinct series per phase, parsed JSON), the
  invalid/escaped-reason fixture, the topology fixture, the mode-source
  fixture and the existing pack schema fixture.
- Pack smoke 2k×30 vs the B2 pack reference (exp 0047): `payload_bytes`
  41,815,739, `segments` 75,328, `max_neighbors` 399, `avg_neighbors` 42.387783,
  enters/leaves identical; `mode=pack`, `gate_scope=pack-local`; send fields
  zero. The raw JSON was kept at
  `research/runs-cpu/bench-v2/0051-b4b/pack-smoke.json` (gitignored); the
  documented command writes stdout unless `--out <path>` is added.
- Clippy: no new warning in `metrics.rs`; file limits OK.

## Verdict

**Kept.** Reporting-only leaf; B4c consumes these fields. Rollback: revert the
leaf PR. No `research/cpu_results.csv` row (no CPU bench cells; fixture and
pack parity only).

## Schema v3 fields and units (full-send reporting)

One flat JSON object per run (`schema: 3`, `bench: "bench_v2"`). Percentile
suites are `_p50`, `_p95`, `_p99`, `_max` over measured ticks. Full-only tail
fields (`segments_sent`, `barrier_ms_*`, `session_worker_ms_*`,
`queue_worker_ms_*`, `avg/max_neighbors_full`, `enters/leaves_full`,
`bytes_attempted`, `tx_drops`, `pack_truncated_full`, `ports`, socket/sink
bounds, `sessions`, `reliable_acked`) are absent from pack-mode JSON;
pack-mode `fanout_full_ms_*`, `flush_worker_ms_*` and `send_worker_ms_*` are
`null`.

| Field | Unit | Source / meaning |
| --- | --- | --- |
| `mode` | string | Validated CLI mode (`pack` / `inline-send`), not inferred from the payload |
| `status`, `valid`, `invalid_reason` | string, bool, string/null | Run validity; full-send validity is propagated here (invalid send path ⇒ `status:"invalid"`, escaped reason) |
| `gate_scope` | string | `pack-local` or `full-send-local` |
| `workers`, `active_threads` | threads | CLI worker budget; topology classification uses effective threads = `min(workers, cores)` |
| `senders` | threads | Sender threads (0 for inline-send; sender mode wires this) |
| `core_budget` | string | `all` until the B5 core-budget model lands |
| `topology_limited` | bool | Full-send only: true when effective threads < 8, host cores < 8, or workers oversubscribe |
| `fanout_pack_ms_*` | ms | Fanout diagnostic: pack mode = fanout+pack wall; full mode = fanout phase before flush |
| `fanout_full_ms_*` | ms | Full tick wall including flush/barrier (`null` in pack mode) |
| `flush_worker_ms_*`, `send_worker_ms_*` | ms | Flush and send phases (`null` in pack mode) |
| `screening_window`, `periods` | string, count | Effective screening scenario label and hotspot periods covered |
| `timing_cv`, `timing_valid` | ratio, bool | CV over `total_tick_ms` and its `<= 0.05` validity flag |
| `pack_worker_ms_*` | ms | Packer phase: pack mode = production packer; full mode = `send_tick` pack phase |
| `phase_sample_every` | ticks | Phase sampling interval |
| `segments` | datagrams | Datagrams emitted over the run (sum over ticks) |
| `payload_bytes`, `wire_bytes` | bytes | Packed payload vs wire bytes including headers |
| `bytes_sent` | bytes | Bytes accepted by the kernel send path |
| `messages`, `send_calls` | count | `send_tick` messages and `sendmmsg` calls |
| `drops`, `send_errors`, `slow_kicks` | count | `drops` = pack truncations + send drops; `send_errors`/`slow_kicks` are send-path failures |
| `queue_high_water`, `backpressure`, `spins` | null / count | `null` in full-send (not instrumented yet); `0` in pack mode (no send queue) |
| `barrier_ms_*` | ms | Flush wall minus the kernel send time |
| `session_worker_ms_*`, `queue_worker_ms_*` | ms | Session and TX queue phases |
| `avg_neighbors_full`, `max_neighbors_full` | viewers | Full-path neighbor counts |
| `enters_full`, `leaves_full` | count | Full-path interest events |
| `bytes_attempted` | bytes | Payload+header bytes handed to the send path |
| `segments_sent` | segments | Segments handed to the kernel; distinct from `segments` (datagrams) |
| `tx_drops`, `pack_truncated`, `pack_truncated_rel`, `pack_truncated_full` | count | TX queue drops / truncated packs (top-level pack path, relative, full-send path) |
| `ports` | sockets | Loopback ports |
| `sock_sndbuf_min/max`, `sock_rcvbuf_min/max`, `sink_rcvbuf_min/max` | bytes | Actual kernel buffer bounds |
| `sink_recv_dgrams`, `sink_recv_bytes`, `sink_missing_est` | count/bytes | Discard-sink received vs estimated missing |
| `sessions`, `reliable_acked` | count | Session slots and acknowledged reliable events |
| `rss_mib` | MiB | Peak RSS |
| `rusage_*` | ms / counts | User/sys CPU, faults, context switches |
| `allocs_per_tick` | null | Always `null` in bench_v2; no alloc counter is wired (the `count-allocs` feature is not used here) |

### Downstream parser notes

- Parse the flat object; treat `queue_high_water`, `backpressure` and `spins`
  as nullable (`null` in full-send, `0` in pack mode where no send queue
  exists) and `allocs_per_tick` as always null in bench_v2.
- Do not conflate `segments` (datagrams) with `segments_sent` (segments handed
  to the send path), nor `fanout_pack_ms_*` (fanout diagnostic) with
  `pack_worker_ms_*` (pack phase).
- Use top-level `valid`/`invalid_reason`; there is no separate `full_valid`
  duplicate. `fanout_full_ms_*` includes flush/barrier; `total_tick_ms_*`
  includes sim + grid + fanout.
- Zero send fields in pack mode mean "not applicable", not a measured zero.

## Review-round corrections

- `fanout_pack_ms_*` in pack mode had been fed the pack-worker series; it is
  restored to the fanout series (`d.fan`), with `pack_worker_ms_*` from
  `d.pack`. Human and JSON now read the same source.
- Top-level `status`/`valid`/`invalid_reason` now propagate the full-send
  validity; the duplicate `full_valid`/`full_invalid_reason` tail keys were
  removed.
- `topology_limited` now also classifies effective active threads and
  oversubscription, not just host cores.
- Full-send fixtures use a distinct single-sample series per phase and parse
  the JSON, so a swapped field fails on a different value; pack fixtures pin
  zero send fields and unchanged `fanout_pack_ms_*`. Test count is now 18.
- `segments_sent`, both `sink_rcvbuf` bounds and the four session/queue
  percentiles are emitted; `queue_high_water`/`backpressure`/`spins` are
  documented nullable placeholders instead of fake zeros.
- Round 1 follow-up: `emit()` maps an invalid full-send run to exit 2;
  `active_threads` stays the literal worker budget while topology classification
  uses the effective threads; pack keeps `0` for the unmeasured queue counters
  (full-send emits `null`); mode/screening strings are escaped; phase/gate
  derivation is shared between JSON and human; fixtures use distinct series for
  every `Data`/`Full` field.
- Raw artifacts above are unchanged; this section records later corrections.
- Results/INDEX/SESSION test counts corrected to the current 18 (main's pack
  tests plus the B4b fixtures) and stale fixture/key references dropped.
- After rebasing onto `main`, the schema also carries main's B2 fields:
  `screening_window`, `timing_cv`/`timing_valid`, `periods`,
  `pack_truncated`/`pack_truncated_rel`; `fanout_full_ms_*`,
  `flush_worker_ms_*` and `send_worker_ms_*` are `null` in pack mode.
  `pack_truncated_full` is the full-send path's truncation counter, distinct
  from the top-level `pack_truncated`.
