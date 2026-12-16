# Experiment index

Official scores (upstream PR comments, `c6in.2xlarge`, checked 2026-12-16):
Hell Casino #3 = 22,000 · DOORBUSTER #8 = 20,000 · **Openwater v3 #13 = 19,000**
(tied 3rd; p99 tie-break 47 ms vs ABYSS 51 / Ghost 88) · ABYSS #9 = 19,000 ·
Ghost Town #6 = 19,000 · Snow Man's Land #7 = 17,000 · Starfall Arena #4 = 15,000 ·
Starfall Meadow #5 = 14,000 · Million-Pound Fish #11 = 10,000 · Tidepool = 13,000
(pre-terrain) · Openwater v1 = 11,500 · v2 = 11,000. Top-5 floor = 19,000.
v3 autopsy: `experiments/0025-v3-official-19k/`; v4 plan:
`plans/06-v4-scale/`.

Local results are A/B deltas only (see METHOD.md validity limits). Raw data: `results.csv`.

| Exp | Slug | Source | Variable | Verdict | Headline result |
|---|---|---|---|---|---|
| 0001 | baseline-tidepool | stock repo | — (control) | decided | local ramp 4,500 |
| 0002 | temporal-survey | #8/#6/#5/#3 | full survey 1-in-N ticks, near-only between | **kept** (N=4) | fanout −23% @5.5k; N=8 fails visibility (boundary) |
| 0003 | keep-radius | #3/#5 | exit view at 150u not 155u | **kept** | bytes −4% |
| 0004 | counting-sort-grid | #4/#5/#6/#8 | replace sort+partition_point | kept* | neutral @5.5k (inconclusive local) |
| 0005 | recvmmsg-rx | #4/#6/#8/#3 | batched RX | kept* | neutral local (loopback) |
| 0006 | spawn-uniform | #4/#5/#7/#12 | whole-map spawns vs beach strip | **kept** | bytes −15% |
| 0007 | venue-terrain | #3 | hotspot venues / openwest / open maps | **kept openwest** | bytes −38% openwest, −58% venue |
| 0008 | fullstack-ramp | stack of 0002–0007 | combined | **submission v1** | local ramp 6,000 (openwest) / 6,250 (venue) |
| 0009 | flush-pacing | #9 | sendmmsg batch + sender threads | **kept** (batch8, `--senders 2`) | fanout −13% batch8; −20% senders2 @6k |
| 0010 | tick-shedding | own (vs #6/#3 flaw) | rebase + shed cosmetic work when late | **kept** (default on) | local neutral; official tail insurance |
| 0011 | ext-traffic-audit | #3 (flags-byte) | bobber repeats gated | **kept** (default on) | byte-neutral local (bots cast rarely); lossless |
| 0012 | simd-culling | #8/#9/#11 | AVX2 distance prefilter | rejected (default off) | neutral-to-negative local; distance isn't the cost |
| 0013 | maze-transit-terrain | own | layer-0 maze stretches crowd transit | idea | — |
| 0014 | language-ports | #9 C, #12 Go, #3 Nelua, #6 Valk | reimplement winner in C/Go | idea | — |
| 0015 | zero-set-survey | #8 | persistent visible set, no per-tick rebuild | **kept** (default on) | local neutral; conformance PASS; 6,500 hold PASS |
| 0016 | venue-retheme | #3 | arena game on 9-square venue map | **designed** (2026-12-14) | core-only "play a table" fork of v2 stack; reuse exp-0007 map as-is; ~14–20 h; GO if v2 ≥15k (see experiments/0016-venue-retheme/README.md) |
| 0017 | cell-classification | #8 | fully-inside cells skip distance tests | rejected (default off) | conformance PASS; local fanout +3–5% (overhead ≥ saving); main-tree only |
| 0018 | harness-baseline | own (Step 01) | serialized CPU + loopback baselines, all 8 gates | **done** (all PASS) | venue20k total p50 69.5ms CV0.59%, zeroset0 +3.3% p50/+22% p99, 147 allocs/tick; senders2 NO WIN locally (bot tick worse); check 25/25, chase min 92% (see experiments/0018-harness-baseline/README.md) |
| 0019 | step02a-quickwins-grid | own (Step 02 PR1, #4) | modularize game/udp ≤500L; inline zero-alloc TX, drop s.st before send, recvmmsg namelen fix, remove view.set/TIDE_SIMD/CLASSIFY/ZEROSET, chat_speakers+FL_BOB; dirty-cell gen-tagged counting sort + contiguous grid-order rec | **kept** (grid gate miss documented) | grid 1.21→0.77ms (−36%, gate <0.40 NOT met on powersave host), total p50 69.48→70.39ms (stamp fanout +~3% cancels grid win; RSS −22%), check 25/25, ab-openwest valid=True tick p95 37ms med (see experiments/0019-step02a-quickwins-grid/README.md) |
| 0020 | step02b-zeroset-gso | own (Step 02 PR2, #4) | true zero-set prev4 AOI (8-tick ring + dead_ring + chat_ring, 16 B/viewer) + O(N²) oracle; spatial LPT cell-order fan-out, INSIDE_BOTH/NEAR bulk spans; single-copy direct Packer + pooled reliable buffers | **kept** | oracle 0 violations (400×80 ticks); venue20k mixed total p50 70.4→~28.9ms (range 20.9–34.4, powersave host), fanout p50 69.2→~26, RSS 1508→333 MiB, allocs 8/tick (<20 gate met; 18/25ms gate NOT met locally, host caveat), grid 0.77→~1.5ms; check 25/25 both terrains; ab-hold both PASS tick p99 39–43ms (see experiments/0020-step02b-zeroset-gso/README.md) |
| 0021 | step02c-rx-pacing-simd | own (Step 02 PR3, #4) | 2-thread epoll/recvmmsg RX (was 16), lazy CURRENT_TICK rate-limits (tick_flush scan deleted), zero-dep FxHash session map, clock_nanosleep TIMER_ABSTIME pacing; non-FMA AVX2/AVX512 PARTIAL+LEAVE perimeter SIMD (bit-exact, gated), Step-5 cell metadata | **kept** (extended SIMD reverted) | venue20k mixed total p50 med 31.4ms CV0.72%, grid 1.5→1.13ms (-29% same-session), 22k-transit p99 med 45.8 (0020 CSV 68.5), allocs 5/tick; SIMD non-native A/B -15% fanout p50 (native -4%); check 25/25 tidepool+openwest; ab-openwest x3 valid tick p95/p99 med 31/41ms (vs 0020 32.5/41, inputs ~equal); 27/27 tests (see experiments/0021-step02c-rx-pacing-simd/README.md) |

| 0022 | step03a-archipelago-map | own (Step 03 PR1, #5) | 9-reef Archipelago map (S=7 chosen over S=5: 2.8% vs 16.6% p0 fallback), auto-detected fair-play rules (no S_WORLD/S_WALLET-on-USE/FEED_FRENZY), active_casts O(casters), 500u-clear spawns | **kept** | 1k-seed jumps exactly 3000u, fallback p1..14 0%; bench20k p50 ~31.3ms allocs 7/tick (synthetic gates missed on powersave host); real-bot −62.1% B/p/s vs Tidepool @3k valid (−63.4% @6k VOID-indicative), −45.0% vs openwest @6k; chase-hold 89.6/99.3/99.5%; check CONFORMANT both maps (see experiments/0022-step03a-archipelago-map/README.md) |

| 0023 | step03b-web-client | own (Step 03 PR2, #5) | modularize web/app.js 1898L -> app.js 121L + client/{state,net,hud,shop,input,render_world,render_entities}.js (all <=400L), Archipelago terrain.js mirror, Openwater reskin, empty .file-size-allowlist | **kept** | check_file_limits 0 God-files; sim_parity PASS; cargo test PASS; live bridge E2E: join/S_HOTSPOT/MOVE/USE->S_RESULT(+reward toast)/CAST->S_FISH waiting, 0 console errors (see experiments/0023-step03b-web-client/README.md) |
| 0024 | step04-validation | own (Step 04, #6) | Gate-4.1 tests (oracle + malformed/K_BYE + LAYER order + USE cooldown) in root & submission; multi-seed check/chase; 20k/22k synthetic + allocs; loopback ab/ramp; browser E2E 200 bots; clean Docker CI replica; synced submission folder | **done** (4.4/4.5 local-host caveats) | 4.1 tests+parity+clippy PASS; 4.2 CONFORMANT seeds 42/1337/987654321; 4.3 chase min 91.03%/88.37% pass; 4.4 RSS 570–676MiB & 7 allocs/tick PASS, timing missed on powersave host and wire (12.59/14.99 Gbps synthetic) above plan targets regardless of host; 4.5 local ab FAIL host-saturation (valid, vis 1.0, chase ~91%); 4.6 E2E 0 console/network errors PARTIAL (catch/auto-sell/shop not exercised); 4.7 Docker build 31s + CONFORMANT PASS (see experiments/0024-step04-validation/README.md) |

| 0025 | v3-official-19k | own (PR #13 run 49636474991) | official AWS benchmark on `37d1723` | **official 19,000 kept** | hold 19k p95 25/p99 47, vis 100%, 72,056 B/p/s, ENA 0; 19.5k/20k fail at hotspot-convergence spike (47–49 ms fanout, 60 late/5s → schedule rebase ~100 ms); v4 plan `plans/06-v4-scale/` (see experiments/0025-v3-official-19k/README.md) |
| 0026 | e0-1-pr-size-gate | own (#27, v4 E0.1) | `scripts/check_pr_size.sh` + fork-CI PR job + template checkbox | **kept** (benchmark N/A, tooling) | fixtures: 500 pass / 501 fail; +501 `.mjs` and +501 inline-JS `web/index.html` fail; byte-identical mirror excluded (300 counted), divergent mirror counts (600 fail); docs/Cargo.lock excluded; rename/delete handled (see experiments/0026-e0-1-pr-size-gate/README.md) |
| 0027 | e1-3-tx-microbench | own (E1.3, #31) | new `bench_tx`: production Packer + production sendmmsg/GSO (`udp::send_packed_batch` over shared `send_batch`) to bound loopback discard sink; deterministic record-count mixture at 19k/20k/22k (steady/peak profiles) | **kept** | steady tick p50 64.6/67.9/82.9 ms @19/20/22k (single sender thread, core 0), CV 1.22/0.46/0.93%, 20k wall 7.5s; send ≈83% of pack+send (56.6/67.9ms @20k), batch32 local floor (batch sweep 1/8/32/128 → 68.6/64.4/56.3/62.9 ms send/tick); byte-identical Packer delivery test; check CONFORMANT both terrains; shipped name `bench_tx` for E2 gates (see experiments/0027-e1-3-tx-microbench/README.md) |
| 0028 | e1-4-cpu-ab | own (E1.4, #32) | `research/bench/cpu_ab.sh` + `cpu_verdict.py`: metric-agnostic ABBA CPU A/B runner (medians/ranges/per-pair signs, CV <3% perf/<5% powersave, guard ≤2%, bytes/neighbors ±3% drift, pre-registered primary/threshold) → deterministic PASS/NO-WIN/INCONCLUSIVE JSON + exit 0/1/2 | **kept** (tooling, bench N/A) | self-test 13/13 fixtures green (incl. partial-CV/guard/drift INCONCLUSIVE, zero-baseline drift, stale-outdir; CodeRabbit round-1 fixes); file-mode dry-run PASS +9.90% deterministic; exec stdout-JSON recovery + failing-command INCONCLUSIVE verified; no CSV rows (fixtures only, explained) (see experiments/0028-e1-4-cpu-ab/README.md) |
| 0029 | e1-1-converge | own (#29, v4 E1.1) | `bench_fanout --scenario converge`: official 40/40/20 mix (Swarmer / Wanderer→Roamer / User→Camper), 3,000u jump at m_idx=0, flow-to-centre then spread to 1.5r, settle still; `converge_tail_*` keys (last-100 means) after the 41-key base JSON | **kept** | 20k×700 <45s (reps ~24–33s); peak/steady bytes 3.23× (≥1.6), fanout p99/tail-mean 2.74× (≥1.25) median paired ×3 on CV-valid attempt-4 sets (conv700 CV 0.89%, settled CV 1.64%, powersave; attempts 1–3 CV-invalid shared-host, ratios pass there too); steady/transit/mixed deterministic fields identical before/after; cargo test 58 pass (bench example tests now run via test=true), PR-size ≤500 (see experiments/0029-e1-1-converge/README.md) |

\* kept on scaling/proven-pattern grounds; local effect neutral at pilot sizes.

Latency targets: local pilot = 2,000 players × 60 s (fan-out-bound locally);
full = 3,000 × 120 s or ramp. Official confirmation only via maintainer benchmark label.
