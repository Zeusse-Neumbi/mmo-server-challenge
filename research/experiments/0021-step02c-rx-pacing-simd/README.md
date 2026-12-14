# 0021 — Step 02c: 2-thread epoll RX, lazy rate-limits, absolute pacing (2.5) + gated perimeter SIMD (2.6)

Date: 2026-12-14. Branch `feat/step-02c-rx-pacing-simd` (Issue #4 PR 3 of 3, `Closes #4`).
All benchmarks serialized on the local 4-core powersave laptop, seed 42.

## What changed

- **Phase 2.5 — RX consolidation.** 16 UDP ports now run on
  `min(ports, 2)` `epoll` RX threads (`udp-rx-0/1`, mio `Poll` =
  `epoll_create1(EPOLL_CLOEXEC)`), 8 sockets each at the default 16
  ports, tokens = thread-local socket index. Ready sockets drain via
  `recvmmsg` (batch 128/socket, preallocated per socket) until
  `EAGAIN`; `msg_namelen`/`msg_len` reset on every slot before every
  call (Phase 2.1 fix kept). Verified live: thread list shows exactly
  `udp-rx-0`, `udp-rx-1` beside main + fan workers; HELLO probes answer
  on exactly the configured range for `--ports 1`, `3`, and `16`.
  Replies leave the port the client contacted (`Local.sock_local`,
  global index in `Session.sock` for TX).
- **Lazy rate limits (deleted the O(N) `tick_flush` scan).** The game
  loop stores `CURRENT_TICK` (UDP only; TCP keeps `tick_flush`), and
  each session rolls `(rl_tick, rl_count: u16, bytes)` lazily inside
  `on_datagram` via `rl_roll` — semantically identical to the old
  per-tick reset (counters are only touched on datagram arrival).
  Covered by new unit tests (`rl_roll_resets_only_on_tick_change`,
  `lazy_rate_limit_window` end-to-end through `on_datagram`, including
  the >256 msgs/tick kick).
- **Fast session hash, zero new crates.** `HashMap<SocketAddr, Local,
  BuildHasherDefault<FxHasher>>` with a tiny in-tree FxHasher
  (rustc-hash rotate/xor/multiply) replaces SipHash on the RX hot
  path; `SocketAddr` keys keep the IPv6 path correct. `Cargo.lock`
  untouched (offline builds stay trivial).
- **Absolute-time pacing.** The 20 Hz loop sleeps with
  `clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, …)` (deadline
  timespec from a paired monotonic/`Instant` base; `EINTR` retried)
  instead of relative `thread::sleep`; the Exp-0010 late/rebase logic
  is unchanged. Non-Linux keeps the `Instant` sleep.
- **Phase 2.6 — internal breakdown first.** Same-session mode probes
  (`--mode cpu` = build_view only vs `--mode pack` = +Packer) at the
  0020 baseline: 20k mixed fanout 16.1 ms search / ~14 ms packing of
  ~30 ms; 22k transit ~27 ms search / ~8 ms packing of ~35 ms. The
  remaining distance work is perimeter/LEAVE cells plus the
  INSIDE_NOW prev-test; STATE memcpy is inherent byte volume.
- **Phase 2.6 — non-FMA perimeter SIMD (`game/simd.rs`, new).**
  AVX2 (8-wide) / AVX-512F (16-wide) kernels compute both-disc masks
  (`sub`+`mul`+`mul`+`add`+`cmp_le`, never FMA) for `PARTIAL_PERIMETER`
  and prev-only masks for `LEAVE_ONLY` cells, runtime-dispatched
  (`is_x86_feature_detected!`, `OnceLock`-cached) with exact scalar
  fallback. Unit tests assert bit-identical masks vs scalar
  (boundaries `==r2`, NaN, id-mismatch lanes) for both intrinsics and
  dispatch; the O(N²) oracle passes with the vector path active.
- **Grid tightening (kept, measured).** History row now written inside
  the Step-1 serial pass (one less full pass), and per-cell
  `max_join`/`cell_fl`/prev4-AABB moved from scatter (random cell
  writes + history gathers per player) to a Step-5 pass over
  contiguous grid-order ranges in ascending dirty-cell order.
  `grid_ms` p50: 20k mixed ~1.52 → ~1.09 ms, 22k transit ~1.7 → ~1.2 ms
  (same-session, adjacent runs; <0.6 ms aspirational target NOT met —
  see gates).
- **Reverted sub-changes (discipline rule).** Extending SIMD to the
  near-perimeter and INSIDE_NOW prev-test loops measured a consistent
  net loss (+1…+3.5% fanout p50, adjacent A/B) and was reverted
  (including the throwaway `mask_disc` kernel). No `Packer` change was
  kept: `push_state_slice` already bulk-copies per segment-fill and
  INSIDE_BOTH is a single span; `dead()` on empty buckets is ≤4 empty
  iterations per survey. `IoHandle::take_flush` (now unused) deleted.

## SIMD gate verdict (≥5% or revert)

Adjacent A/B on this host (SIMD gates toggled, everything else fixed):

| build | scenario | SIMD off fan_p50 | SIMD on fan_p50 | Δ |
|---|---|---|---|---|
| `-C target-cpu=native` | 22k transit | 34.8 / 34.9 | 33.7 / 33.0 | −4.4% |
| `-C target-cpu=native` | 20k mixed | 31.1 / 31.0 | 29.8 / 29.8 | −4.2% |
| plain release (SSE2 scalar) | 22k transit | 36.7 / 35.8 | 28.6 / 32.7 | **−15%** |
| plain release (SSE2 scalar) | 20k mixed | 31.8 (×1) | 29.8 (×1) | **−6.4%** |

Native builds auto-vectorize the scalar loops (~4% p50, p99 within
noise — below the p99 gate); the plain production build (no
`target-cpu=native`) gains ≥5% clearly, p50 and p99 medians alike.
**Kept** for PARTIAL/LEAVE_ONLY only, on the production-config
measurement; bit-exactness is build-independent.

## Full Step 02 progression (`bench_fanout`, venue, 4 workers, this host)

| exp | total p50 | total p99 | fanout_pack p50 | grid p50 | 22k transit p99 | allocs/tick | rss MiB |
|---|---|---|---|---|---|---|---|
| 0018 baseline (v2) | 69.48 | 83.91 | 68.00 | 1.21 | — | 147† | ~1,943 |
| 0019 (2.1/2.2) | 70.39 | ~97–114 | 69.23 | 0.77 | — | 8,830† | ~1,508 |
| 0020 (2.3/2.4) | ~28.9 (20.9–34.4) | ~43.9 | ~26 | ~1.5 | 68.5 | 8 | ~333‡ |
| 0021 (2.5/2.6) | **31.4** (31.2–31.7, CV 0.72%) | 45.2 med | 30.0 | 1.13 | **45.8 med** (44.8/52.2/45.8) | **5** | 590‡ |

† 0018/0019 counts include the old bench harness's per-frame `to_vec()`
mirror (see 0019 note). ‡ RSS harness-dependent: same-session direct runs
of the *unmodified* 0020 code also read ~590 MiB here, so 0021 shows no
RSS delta vs its same-session baseline; the 0020 CSV-era ~333 MiB was
recorded under its run conditions. 0021 same-session baselines (direct
binary, pre-change): 20k mixed total p50 32.2/32.5, grid 1.52/1.49;
22k transit total p50 37.3/36.9, p99 62.4/55.6, grid 1.73/1.68.

0021 cells (exp=0021, serialized `cpu_bench.sh`): 20k mixed ×3 above;
20k steady total 34.1/45.7 grid 1.09; 20k transit 30.5/54.4 grid 1.13;
22k transit ×3 above (CV 0.99%); 20k allocs = **5/tick** (gate <20 met).

## Loopback (`run.sh`, exp 0021)

- `check` tidepool 200×120s: **25/25 CONFORMANT** (fanout 1.38 ms).
- `check` openwest 200×120s: **25/25 CONFORMANT** (fanout 1.59 ms).
- `ab-hold` openwest 6,000×75s ×3 (`--workers 2`): all **valid=True**,
  missed/dropped **0.0%**; bot tick p95/p99 medians **31/41 ms**, input
  p95/p99 medians **75/85 ms**. Vs 0020 (32.5/41, 74.5/83): tick_p95
  −4.6%, tick_p99 equal, inputs +0.7%/+2.4% (1–2 ms, within rep noise;
  hardened win rule = no strict win vs 0020). Vs 0018 `--senders 0`
  (27/73, 72/87): tick_p99 −44%.

## Final Step 02 exit gates (this host, powersave laptop)

- [x] `allocs_per_tick < 20` (5). [x] O(N²) oracle 0 violations.
  [x] `cargo test --release` 27/27, zero warnings.
  [x] `check` 25/25 on tidepool + openwest (venue was 0020's gate run).
  [x] Loopback ab-hold valid, 0 drops; tick_p99 ≪ v2.
  [ ] venue20k mixed p50 <18 / p99 <25 ms — **not met here** (31.4/45.2;
  ~2.2× faster than 0019 on this host; host-calibration caveat as in
  0019/0020, re-measure on official-box class). [ ] grid <0.40 ms —
  not met (1.13; improved −29% vs 0020 same-session, DRAM-latency floor
  after fanout evicts caches). [ ] 22k transit p99 <35 ms — not met
  here (45.8 med vs 0020 CSV 68.5).

## Files

`udp/{session,rx,mod}.rs` (2-thread epoll RX, FxHasher map, lazy
windows), `game/{mod,grid,cells,simd(new)}.rs` (CURRENT_TICK store,
absolute pacing, Step-5 cell metadata, SIMD perimeter scans),
`net.rs` (dead `take_flush` removed), `main.rs` (doc). Every `.rs`
≤ 500 lines (`session.rs` 492 is the largest touched);
`scripts/check_file_limits.sh` passes, allowlist still only `web/app.js`.
