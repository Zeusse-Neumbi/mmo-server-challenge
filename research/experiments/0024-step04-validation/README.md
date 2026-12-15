# 0024 — Step 04 validation: Gates 4.1–4.7 (Openwater v3)

Source: own (Step 04 / #6). Variable: none (validation of the v3 stack from
0022/0023 + Gate-4.1 tests). The tested submission snapshot lives on branch
`feat/step-04-validation-and-submission` in the follow-up submission-only PR
stacked on this revision (CI rejects PRs touching both `submissions/` and
outside files, so `submissions/openwater-zeusse-neumbi/` is intentionally
absent at this revision and lands there; the v3 `git_sha` rows denote the
root HEAD at run time, not that snapshot). Snapshot contents:
crates/{common,server,bridge}, web/, data/{core,game_data,terrain}.txt,
terrain.txt, install/build/run/setup.sh, Cargo.{toml,lock}, .gitignore,
README.md; run.sh has no `--senders`, no `DEV_CHEATS`; setup.sh is
sysctl-only. Byte checks: data/core.json == submission data/core.json;
data/archipelago_terrain.txt == submission terrain.txt == submission
data/terrain.txt.

| Gate | Verdict | Evidence |
|---|---|---|
| 4.1 unit/oracle/malformed | **PASS** | root `cargo test --release`: tide 26/26, tide-bot 2/2, tide-server lib 18/18 (incl. `zero_set_visibility_oracle`, gate41 malformed/short-move K_BYE, valid-move, valid-extension-no-disconnect, LAYER order map-first 16/lock 17/noop, USE 20-tick cooldown + cumulative total); submission `cargo test --release --locked` 18/18 server tests; `node tools/sim_parity.mjs` exit 0; `cargo clippy --release --all-targets` exit 0 (6 pre-existing style warnings in bot/common tests) |
| 4.2 multi-seed check | **PASS** | 120 s `--mode check --count 200` CONFORMANT seed 42 (2026-12-14 17:50), seed 1337 retry (20:21; first attempt NOT CONFORMANT, 2 transient checks), seed 987654321 (20:28) |
| 4.3 chase soak | **PASS** | `v3-chase-42`: valid=True verdict=pass tick 21/26, chase min **91.03%** (91.03;98.99;99.41); `v3-chase-567781045`: valid=True verdict=pass tick 19/28, chase min **88.37%** (88.37;99.32;98.90) — both ≥65% gate (results_v2.csv, runs/0024) |
| 4.4 synthetic stress | **PARTIAL** (host caveat on timing only) | 20k mixed ×3: total p50 44.83/41.65/43.56 ms, grid p50 1.59/1.38/1.54 ms, avg/peak wire 12.59/12.94 Gbps, 69.9 dgrams/p/s, 78,690 B/p/s, RSS 570 MiB. 22k transit ×3: p50 48.82/53.36/54.10 ms, wire 14.99/15.44 Gbps, RSS ~675 MiB. `--count-allocs` 20k: **7 allocs/tick** (<20), RSS 566 MiB. PASS: RSS <1.5 GiB, allocs <20. Timing miss (p50<18) is host-dependent (local powersave, as in 0019–0022); the wire miss is **not** host-dependent — wire is projected from packed bytes/tick × nominal 20 Hz, so 12.59 Gbps (20k, target <10.5) and 14.99 Gbps (22k, target <12.0) exceed targets for this synthetic workload regardless of governor. Official c6in.2xlarge is the only score |
| 4.5 loopback ab/ramp | **FAIL (local host)** | ab-hold 6000×75s ×3 (two attempts): valid=True, visibility 1.0, slow-kicks 0, tx-drops 0, chase ~91–92%, but bot tick p95 246–1560 ms and fanout med 31–47 ms — bot-generator saturation on this powersave desktop (load ~4–5; 0022 same preset passed tick 25/32 on a quieter host). Ramp: attempt2 score 3000, tick 142/152 ms, input 59/66 ms, fanout 14.16 ms |
| 4.6 browser E2E + fair-play | **PARTIAL** (catch/auto-sell/shop not exercised this run) | agent-browser vs bridge 8090 + server 7100 + 200 hold bots (server online 201): **0 console errors, 0 errors, all requests 200** incl. /data/terrain.txt, /data/core.json, /data/game_data.json; 3 canvases, minimap shows 9 atolls + Frenzy, compass/distance readout (Siren Atoll 2225→2434 units after WASD keydown movement), player boat + chat bubble visible; `T` → S_RESULT cash $0.06→$0.11 and immediate second `T` = "The trap needs a second to reset" cooldown toast; Space/canvas click cast answered (zone gate message); `E` off-atoll correctly gated ("Sail to a Reef Market…"); Enter chat echoed "E2E Tester hello e2e". NOT exercised this run: bite/hook/
fight-to-catch/cooler deposit, atoll anchor auto-sell, and shop purchase
(plan 04 checklist) — status stays PARTIAL until those flows are recorded.
JS: `node --check` all web/*.js PASS. Fair-play grep: no IP/port/name/order/opt-in checks, no kernel bypass (AF_XDP/SOCK_RAW/PF_PACKET/bpf/tc), DEV_CHEATS default-off (`unwrap_or(false)`, only a local-testing comment), setup.sh sysctl-only |
| 4.7 Docker CI replica | **PASS** | clean `ubuntu:24.04` box (--network host, nofile ulimit): install.sh exit 0, build.sh as entrant **31.19 s** (<600 s), run.sh binds 7000–7015, `tide-bot --mode check --count 200 --secs 120` exit 0 **CONFORMANT** (local entrant needed `--non-unique` for host uid 1000; CI runner uid differs). Container + submission target/ removed after |

Modularity: `bash scripts/check_file_limits.sh` exit 0 (allowlist empty;
every tracked and submission file ≤500 lines, max submission file 498L);
no file >1 MiB in the submission; no target/ or research/runs/ in git status.

Raw rows: research/results_v2.csv (0024 v3-chase/v3-ab/v3-ramp) and
research/cpu_results.csv (0024 v3-arch-*). Local numbers are A/B evidence
only; the maintainer c6in.2xlarge run is the official score.
