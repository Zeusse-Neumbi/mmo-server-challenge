## PR-Agent shadow review 🔍

Here are some key observations to aid the review process:

<table>
<tr><td>⚠️&nbsp;<strong>Risk checks:</strong> 2 finding(s) detected<br>
<strong>Risky shapes (2):</strong> <code>Removed Rust function</code> in <code>crates/server/src/udp/tx.rs</code>, <code>Removed Rust function</code> in <code>crates/server/src/udp/tx.rs</code></td></tr>
<tr><td>⏱️&nbsp;<strong>Estimated effort to review</strong>: 3 🔵🔵🔵⚪⚪</td></tr>
<tr><td>🧪&nbsp;<strong>PR contains tests</strong></td></tr>
<tr><td>🔒&nbsp;<strong>No security concerns identified</strong></td></tr>
<tr><td>⚡&nbsp;<strong>Recommended focus areas for review</strong><br><br>

<strong>Batch Allocation (confidence: 10)</strong><br>Major (blocking): `send_packed_batch` allocates and frees a fresh `Vec<Out>` inside every timed batch. Production `flush_one` passes its existing queue to `send_batch`. At 20,000 players this puts 625 allocations and frees per tick inside the batch-32 send measurements, and 20,000 at batch 1, biasing the batch-size comparison used for E2. Prepare a reusable `Out` queue outside the timed region, then time the shared send path and regenerate the baseline.

<strong>Invalid Runs (confidence: 10)</strong><br>Major (blocking): A measured run still exits successfully and emits normal benchmark JSON when the kernel rejects sends. For example, on a Linux kernel without UDP GSO support, failed sends can make the timings look better while `avg_bytes_per_player_s` still reflects the full attempted load. Reject measured runs with dropped segments or a kernel-reported byte count below the attempted count before emitting a baseline row.

<details><summary>Suggested fix</summary>

```text
let wall_ms = wall0.elapsed().as_secs_f64() * 1000.0;
if dropped != 0 || bytes_sent != bytes_att {
    eprintln!("invalid TX run: {dropped} dropped segments, {bytes_sent}/{bytes_att} bytes sent");
    std::process::exit(1);
}
```

</details>

<strong>Production Instrumentation (confidence: 9)</strong><br>Major (blocking): Production `flush_one` now uses the same function that increments the benchmark syscall counter on every send attempt, including retries. Ignoring the returned counter does not guarantee the compiler removes that work. The experiment measures the new harness but provides no production A/B neutrality evidence. Make call counting a compile-time option disabled for `flush_one`, or provide the required production neutrality measurements.

<strong>Skewed Traffic (confidence: 10)</strong><br>Minor (non-blocking): Bucket selection and the within-bucket offset reuse the same hash. When `h % 1000` selects the hotspot bucket, `h % 500` is always 450–499, so the unscaled workload generates only 1,050–1,099 records rather than sampling the stated 600–1,099 range. Use a second deterministic RNG draw for the offset, test that the hotspot bucket reaches its lower end, and refresh the affected baseline rows.

<details><summary>Suggested fix</summary>

```text
let n = (lo + rng.next_u64() % span) * scale as u64 / 1000;
```

</details>

</td></tr>
</table>
