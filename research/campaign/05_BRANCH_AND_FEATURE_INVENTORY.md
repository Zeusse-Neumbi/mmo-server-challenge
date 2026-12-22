# 05 — Branch & feature inventory

Read-only inventory, 2026-12-22. Repo: `/home/nkz/Projects/mmo-server-challenge`
(origin `Zeusse-Neumbi/mmo-server-challenge`, upstream `arjaythedev/mmo-server-challenge`).

- `origin/main` = `c3afd59` = PR **#126** (E2.4b sender bench) in the local checkout. After that,
  PR **#127** merged as `081423c` (2026-12-22 21:41Z, verified with `gh`). Local `main` = `d226914`,
  older still.
- `WT` = `/home/nkz/.local/share/opencode/worktree/5f3dd6`; `RC` = `/tmp/opencode`.
- Main worktree is clean except one untracked file, `research/TESTING_WORKFLOW_RESEARCH.md`; it is user work and must be preserved.
- Merge detection: PRs are **squash-merged**, so `git branch --merged` only shows `main` and
  `research/performance-campaign`. "Merged" below means *content landed via a merged PR*, per `gh`.
- Delete policy: user wants branches removed once implementation/benchmarking is done, but evidence
  must be recorded first. "Safe" below assumes that evidence step is done.

## 1. v4 Epic 2 (TX pipeline)

| Branch | Worktree | Tip | In origin/main | PR / issue | Evidence & verdict | Remaining | Safe to delete? |
|---|---|---|---|---|---|---|---|
| `feat/e2-1-gso-socket` | `WT/e2-1-gso-socket` | `ee8dcb3` E2.1 GSO rejected | Yes (squash #69) | #69 merged; #34 closed | exp **0032** on main: socket `UDP_SEGMENT`; **rejected** (−1.28% p50, ≪5% gate; 0 code LOC) | none | Yes |
| `feat/e2-2-txqueue` | `WT/e2-2-txqueue` | `f9205fe` E2.2 txqueue evidence | Yes (squash #68) | #68 merged; #35 closed | exp **0033** on main: bounded TxBlock queue; **kept neutral/unwired** | none | Yes |
| `feat/e2-3-enqueue` | `WT/e2-3-enqueue` | `414eaf9` isolate sender-mode tests | Yes (squash #71) | #71 merged 2026-12-22; #36 closed | exp **0034** on main: `--tx-mode sender`; **kept neutrality exception** (−7.19% p50, no win claimed) | none | Yes |
| `feat/e2-4a-sender-core` (v1) | `WT/e2-4a-sender-core` | `a2f2229` 0039 evidence | **No** (superseded by v2) | no PR; #74 closed by #125 | exp **0039 only on this branch** (not on main): sender threads; **kept core, no CPU win**, inline default | Store 0039 before deletion | After evidence |
| `feat/e2-4a-sender-core-v2` | `RC/rework-e2-4a-sender` | `6f3debc` sender socket clone fix | Yes (squash #125) | #125 merged; #74 closed | Code only (`udp/tx/sender.rs`, `txmode.rs`); no research doc in PR | none | Yes |
| `feat/e2-4b-sender-bench` (v1) | `WT/e2-4b-sender-bench` | `8a67f7d` 0042 evidence | **No** (superseded by v2) | no PR; #75 still open | exp **0042 only on this branch** (not on main): **rejected for default promotion** (INCONCLUSIVE CV; inline kept) | Store 0042 before deletion | After evidence |
| `feat/e2-4b-sender-bench-v2` | `RC/rework-e2-4b-sender-bench` | `0ba20aa` docs after port | Yes (squash #126 = origin/main tip) | #126 merged; #75 open | Code only (`bench_fanout/sender_bench.rs`); default promotion still not done | Close/finish #75 | Yes (code merged) |
| `feat/e2-4c-sender-wake` (v1) | `WT/e2-4c-sender-wake` | `50cbfbf` 0043 file-limit notes | **No** (superseded by v2) | no PR; #78 closed by #127 | exp **0043 older copy only on branch**: **FAIL for promotion**, wake fix opt-in only | Store/supersede with v2 evidence | After evidence |
| `feat/e2-4c-sender-wake-v2` | `RC/rework-e2-4c-sender-wake` | `6b5ca19` retry counters + 0043 gate evidence | **Yes** (squash #127 = `081423c`) | **PR #127 MERGED** 2026-12-22 21:41Z; #78 closed | exp **0043** updated in PR: **not promoted**, primary missed, CV 5.63% → INCONCLUSIVE; sender stays opt-in | none (default promotion tracked by #75) | Yes after evidence is stored |
| `feat/benchv2-b4-fullsend` | none | `acf7556` B4 evidence 0049 | **No** | no PR (stack base) | exp **0049 only on this branch** (not on main): B4 full-send 797 LOC, split into B4a/b | Store 0049 before deletion | After evidence |

## 2. v4 Epic 3 (hot-path CPU)

| Branch | Worktree | Tip | In origin/main | PR / issue | Evidence & verdict | Remaining | Safe to delete? |
|---|---|---|---|---|---|---|---|
| `feat/e3-1-cells32` | `WT/e3-1-cells32` | `ebd040c` 0035 rejected | No | **PR #72 OPEN** (CI green, mergeable UNKNOWN); #40 closed | exp **0035** on branch: 32 u cells; **rejected** (<5% converge gate; prototype reverted) | Resolve #72 (merge evidence or store + close) | After evidence |
| `rebench/e3-1-cells32` | `RC/rebench/e3-1-cells32` | `26dddbb` 32 u + terrain spawn decode | No | no PR | Prototype only, 5 files/+167; no evidence doc; 1 unpushed commit | Rebench, record results | **No** (in progress) |
| `feat/e3-2-scheduler` | `WT/e3-2-scheduler` | `f44e40f` revert prototype | No | no PR; #41 open | exp **0040** on branch: dense work units; **rejected** (<5%, prototype reverted) | Store 0040, close #41 | After evidence |
| `rebench/e3-2-scheduler` | `RC/rebench/e3-2-scheduler` | `bdb7827` dense units on B1 FanSink | No | no PR | Prototype only, 3 files/+63; no evidence; 1 unpushed | Rebench, record results | **No** (in progress) |
| `feat/e3-3-simd` | `WT/e3-3-simd` | `9d282df` 0037 CV qualification | No | **PR #73 OPEN** (CI green); #42 open | exp **0037** + `candidate-simd.patch` on branch: **rejected** (<5% gate, 2 ABBA attempts) | Resolve #73 | After evidence |
| `rebench/e3-3-simd` | `RC/rebench/e3-3-simd` | `6783052` SIMD masks rebench | No | no PR | Prototype only, 2 files/+270; no evidence; 1 unpushed | Rebench, record results | **No** (in progress) |
| `feat/e3-5-grid-history` | `WT/e3-5-grid-history` | `aef309f` 0036 below gate | No | **PR #70 OPEN** (CI green); #44 open | exp **0036** on branch: grid/history share <10%; **rejected at prerequisite gate** | Resolve #70 | After evidence |
| `feat/e3-5-chat-window-v2` | `RC/rework-e3-5-chat-window` | `3b058bd` exact per-viewer chat window | No (1 ahead / 1 behind) | no PR; #44 open | **bench_v2 pack r2 PASS**: total −44.69%, scan −52.57%, 6/6 pairs, CV 1.76/3.95%, guard PASS (`e3-5-chat-window-verdict-r2.json`); r1 was INCONCLUSIVE on CV 11.48% | Land as a focused PR, then full-send + official validation | **No** (win, land it) |
| `feat/e3-5-prev-aabb-v2` | `RC/rework-e3-5-prev-aabb` | `751ac1b` tri-state prev4 AABB | No (1 ahead / 1 behind) | no PR; #44 open | **bench_v2 pack L1 NO-WIN**: scan +0.475%, total −1.006%, 1/6 signs, CV valid (`e3-5-prev-aabb-verdict.json`) | Record evidence and abandon this design | After evidence |

## 3. v4 Epic 4 (terrain / maps)

| Branch | Worktree | Tip | In origin/main | PR / issue | Evidence & verdict | Remaining | Safe to delete? |
|---|---|---|---|---|---|---|---|
| `feat/e4-1-terrain-bench` | `WT/e4-1-terrain-bench` | `8d58fcc` E4.1 evidence 0041 | No | no PR; #46 open | exp **0041** on branch: flow-field converge nav; **kept** (CPU gate PASS) | Open/merge PR (prerequisite for E4.2/E4.3) | **No** until merged |
| `feat/e4-2-map-candidates` | `WT/e4-2-map-candidates` | `51523e2` E4.2 evidence 0038 | No | no PR (held until E4.1 lands); #47 open | exp **0038** on branch: generator/validator + 4 valid candidates; **kept** | Merge after E4.1 | **No** until merged |
| `e4-3-map-pilot` | `WT/e4-3-map-pilot` | `6c0108e` pilot, all rejected | No | no PR; #48 open | exp **0044** on branch: converge-map pilot; **no candidate carried forward**; local-only, 1 unpushed | Store 0044, then close as pilot | After evidence |
| `e4-4-map-variants` | `WT/e4-4-map-variants` | `b23a0d6` variant screen | No | no PR; #49 open | exp **0045** on branch: **no candidate**, best −2.4%; local-only, 1 unpushed. **Number collides with Bench v2 B1 `0045` on main** → renumber when storing | Store (renumbered), then close | After evidence |

## 4. Bench v2 (B1–B11; B6 = issue #85)

| Branch | Worktree | Tip | In origin/main | PR / issue | Evidence & verdict | Safe to delete? |
|---|---|---|---|---|---|---|
| B1 `feat/benchv2-b1-fanout-core` | `WT/benchv2-b1-fanout-core` | `e91dddf` fanout flush test | Yes (#93) | #93; #80 closed | exp **0045**: shared fanout core; **kept** | Yes |
| B2 `feat/benchv2-b2-pack` | `WT/benchv2-b2-pack` + `WT/benchv2-b2-fix` | `fc775eb` gate exit codes | Yes (#105) | #105; #81 closed | exp **0047**: pack mode/schema v3; **kept** | Yes after inspecting dirty `b2-pack` worktree |
| B3 `feat/benchv2-b3-tx-staging` | `WT/benchv2-b3-tx-staging` | `e229b94` 0046 line count | Yes (#92) | #92; #82 closed | exp **0046**: shared TX staging; **kept neutral** | Yes after inspecting dirty worktree |
| B4a `feat/benchv2-b4a-session-hooks` | `WT/benchv2-b4a-fix` | `bbefe57` round-2 evidence | Yes (#106) | #106; #94 closed | exp **0050**: loopback/session/TX hooks; **kept** | Yes |
| B4b `feat/benchv2-b4b-metrics` | `WT/benchv2-b4b-fix` | `5a47a03` review fixes | Yes (#107) | #107; #95 closed | exp **0051**: full-send schema v3; **kept** | Yes |
| B4c `feat/benchv2-b4c-fullsend-mode` | `WT/benchv2-b4-fullsend` | `a4f58f8` honest inline gate | Yes (#108) | #108; #83 closed; **#96 still open (stale)** | exp **0052**: inline-send loopback; **kept, receiver-limited** | Yes after closing #96 |
| B4c-tests `feat/benchv2-b4c-parity-tests` | `WT/benchv2-b4c-fix` | `4392bf5` rebase parity test | Yes (#118) | #118; #115 closed | parity/determinism tests; no research doc | Yes |
| B5 `feat/benchv2-b5-topology` | `WT/benchv2-b5-topology` | `eef4b85` clamp physical cores | Yes (#119; v1 #109 closed) | #119; #84 closed | exp **0053**: topology/core budget; **kept** | Yes after inspecting dirty worktree |
| **B6** | none | — | — | **#85 OPEN** | Sender-mode adapter + matched-budget inline-vs-sender A/B; no branch/evidence yet | Nothing to delete; pending |
| B7 `feat/benchv2-b7-seeds` | `WT/benchv2-b7-seeds` + `WT/benchv2-b7-fix` | `5c95e5c` multi-seed exit | Yes (#110) | #110; #86 closed | exp **0054**: seed sets/periods; **kept** | Yes after inspecting dirty `b7-seeds` worktree |
| B8 v1 `feat/benchv2-b8-workload` | `WT/benchv2-b8-workload` | `5201447` round-1 fixes | No | #111 **CLOSED**; #87 closed via v2 | Superseded; 16 unpushed commits | After confirming v2 has all evidence |
| B8 v2 `feat/benchv2-b8-workload-v2` | `WT/benchv2-b8-v2` | `bc7e672` round-1 fixes | Yes (#121) | #121; #87 closed | exp **0055**: realistic workload; **kept** | Yes |
| B9 v1 `feat/benchv2-b9-comparator` | `WT/benchv2-b9-comparator` | `93e66e4` round-2 findings | No | #112 **CLOSED** | Superseded | Yes after inspecting dirty worktree |
| B9 v2 `feat/benchv2-b9-comparator-v2` | `WT/benchv2-b9-fix` | `f41c22c` round-2 findings | No | #117 **CLOSED** | Superseded | Yes |
| B9 v3 `feat/benchv2-b9-comparator-v3` | `WT/benchv2-b9-v3` | `8451069` retarget evidence | Yes (#120) | #120; #88 closed | exp **0048**: comparator; **kept** | Yes |
| B10 v1 `feat/benchv2-b10-paced` | `WT/benchv2-b10-paced` | `96e7509` paced evidence | No | #113 **CLOSED** | Superseded; 21 unpushed | Yes after confirming v2 evidence |
| B10 v2 `feat/benchv2-b10-paced-v2` | `WT/benchv2-b10-fix` | `358c801` paced real-wall mode | Yes (#122) | #122; #89 closed | exp **0056**: paced mode; **kept** | Yes |
| B11 v1 `feat/benchv2-b11-ux` | `WT/benchv2-b11-ux` | `69fb0b2` gate tiers evidence | No | #114 **CLOSED** | Superseded; 23 unpushed. `b11-fix` local branch is a duplicate of `origin/feat/benchv2-b11-ux` (`206a836`) | Yes after confirming v2 evidence |
| B11 v2 `feat/benchv2-b11-ux-v2` | `WT/benchv2-b11-fix` | `36d52e8` pacing/quiesce fixes | No | intermediate of #123 | Dirty worktree (`MM` template, `M` INDEX, `MM` METHOD) | Inspect, then delete |
| B11 v2-rebased `feat/benchv2-b11-ux-v2-rebased` | `WT/benchv2-b11-v2-fresh` | `f873135` dropped_segments/JSON | Yes (#123) | #123; #90 closed | exp **0057**: fast UX wrapper; **kept** | Yes |

## 5. Temporary, research, backup and stacked branches

| Branch | Worktree | Tip | Status | Notes / delete guidance |
|---|---|---|---|---|
| `research/performance-campaign` | `RC/research-campaign` | `c3afd59` (= origin/main) | Active campaign branch, no commits yet | Keep; this worktree hosts the research campaign output |
| `design/titans-tidebook` | `WT/design/titans-tidebook` | `acf4dfb` design draft | No PR, not v4 | User design work; **do not delete** without asking |
| `rebench/e3-1-cells32`, `rebench/e3-2-scheduler`, `rebench/e3-3-simd` | `RC/rebench/*` | see §2 | Local-only, 1 unpushed commit each | In-progress rebench prototypes; delete only after results are recorded |
| `feat/e3-5-chat-window-v2`, `feat/e3-5-prev-aabb-v2` | `RC/rework-e3-5-*` | see §2 | Local-only, 1 unpushed commit each | Chat-window is a gate PASS (land it); prev-AABB is NO-WIN (record, then abandon) |
| `b11-fix` | none | `206a836` | Duplicate of `origin/feat/benchv2-b11-ux` | Stale; safe to delete |
| `backup/e2-3-pre-rebase-2`, `backup/e2-3-pre-rebase-20261222` | none | `2a33a42` (identical) | Backup of pre-rebase E2.3 (PR #71 merged) | Duplicate backups; safe to delete |
| `backup/b4b-pre-rebase` | none | `567e63e` | Backup of pre-rebase B4b (PR #107 merged) | Safe to delete |
| `submission/openwater-zeusse-neumbi` | none | `37d1723` | Upstream submission branch (PR #13, open) | Keep; not a cleanup target |
| Pre-v4 merged branches (`feat/step-*`, `feat/e0-*`, `feat/e1-*`, `fix/e1-3-engine-manifest`, `docs/followup-55-window-order`, `docs/e1-5-m0-baseline`, `docs/bench-v2-plan`, `refactor/modularize-shared-crates`, `fix/step-05-hardening`) | mostly `WT/*` | see `git branch -vv` | All merged (#9–#20, #56–#67, #91) | Safe to delete; evidence is on main |
| `origin/benchv2-stack/b2b3-base` | none (remote only) | `5c303aa` | Stacked base branch, no PR | Remote-only; prune when B2/B3 cleanup is done |

## 6. Open PRs and issues

| Kind | Number | Title / state |
|---|---|---|
| PR | **#73** | E3.3 SIMD rejected evidence — OPEN (CI green) |
| PR | **#72** | E3.1 32 u cells rejected evidence — OPEN (CI green) |
| PR | **#70** | E3.5 grid/history below gate evidence — OPEN (CI green) |
| Issue | **#75** | E2.4b default promotion still open although code PR #126 merged |
| Issue | **#78** | E2.4c gate — CLOSED with PR #127 |
| Issue | **#85** | Bench v2 B6 sender-mode adapter / matched-budget A/B — no branch |
| Issue | **#96** | Bench v2.4c issue still open although #108/#118 merged — stale |
| Issues | #23–#26 | Epic 2/3/4/5 trackers |
| Issues | #38, #39 | E2.5 sender sweep, E2.6 worker/affinity sweep — unstarted, no branches |
| Issues | #41, #42, #43, #44, #45 | E3.2, E3.3, E3.4, E3.5, E3.6 leaves |
| Issues | #46–#50 | E4.1–E4.5 leaves |
| Issues | #51–#53 | E5.1–E5.3 validation/release |
| Issues | #57, #59 | CodeRabbit minor follow-ups |
| Issue | #79 | Epic 6 Bench v2 tracker |

## 7. Bottom line

- **Merged/current main:** all Bench v2 leaves with merged PRs (B1, B2, B3, B4a, B4b, B4c, B4c-tests, B5, B7, B8-v2, B9-v3, B10-v2, B11-v2-rebased), plus E2.1, E2.2, E2.3, E2.4a-v2, E2.4b-v2 and the pre-v4 stack.
- **Completed/rejected candidates whose evidence must be stored before branch deletion:** E2.4a-v1 (0039), E2.4b-v1 (0042), E2.4c-v1 (0043 old), Bench B4 base (0049), E3.1 (0035, PR #72), E3.2 (0040), E3.3 (0037, PR #73), E3.5 (0036, PR #70), E4.1 (0041), E4.2 (0038), E4.3 (0044), E4.4 (0045, renumber due to collision).
- **Pending / not yet evaluated:** E2.5 (#38), E2.6 (#39), E3.4 (#43), E3.6 (#45), E4.5 (#50), E5.1–E5.3 (#51–#53), Bench B6 (#85); plus the rebench prototypes.
- **E3.5 results:** chat-window `PASS` in r2 (land it, then full-send/official); prev-AABB `NO-WIN` (record and abandon).
- **Open decisions:** PR #73, #72, #70; issues #75, #96. PR #127 merged (`081423c`) and #78 closed.
- **Stale duplicates/temp to clean:** `b11-fix`, three `backup/*` branches, duplicate B2/B7 worktrees (same branch checked out twice), superseded B8/B9/B10/B11 v1 worktrees, and dirty worktrees that need a `git diff` review first (`b2-pack`, `b3-tx-staging`, `b4-fullsend`, `b5-topology`, `b7-seeds`, `b8-workload`, `b9-comparator`, `b11-fix`).
