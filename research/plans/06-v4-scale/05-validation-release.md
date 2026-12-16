# Epic 5 — Validation, submission sync, official benchmark & rollback ladder

**Goal:** turn locally proven candidates into official scores safely, with
strict gates, recorded evidence, explicit rollback and deadline protection.
Official runs are scarce (maintainer `benchmark` label + 30–60 min); only run
them at milestones after all leaf/epic gates and validation pass.

**Baseline/best-proven:** initially v3 `37d1723` = **19,000** (hold p95 25/p99
47 ms). Always maintain a **best-proven table**; rollback target is the current
highest-scoring proven green SHA at rollback time (becomes the M1 SHA after a
kept ≥20k official run, then M2 if better) — never a hard-coded older SHA.
Targets: M1 ≥20,000; M2 ≥21,000 (stretch 22,000+). Freeze Dec 24; deadline Dec 26.

**Rules:** every evidence/sync PR ≤500 changed code LOC (mirror copies verified
byte-identical excluded; if a sync diff contains divergent code, split it);
CodeRabbit review + zero unresolved actionable threads + CI green before merge;
official PR #13 diff only `submissions/openwater-zeusse-neumbi/`; never leave
unbenchmarked HEAD; on regression restore best-proven SHA with explicit-lease
force-push (plan 05 §5.5) and record.

## Leaves

### E5.1 — Milestone 1 validation pack (after E2 gate)
- **Files:** evidence/docs PR (scripts unchanged; ≤500 code LOC); experiment
  `README.md`, `results_v2.csv` rows, INDEX/SESSION.
- **Run/checklist:** `cargo test --release` + `clippy`; `check_file_limits.sh`;
  oracle 0 violations; malformed-frame tests; `tide-bot --mode check --count 200
  --secs 120` seeds 42/1337/987654321 on tidepool + submission terrain; chase-hold
  seeds 42/567781045 (`SEED=<seed> ... --terrain <submission terrain> --preset
  chase-hold`) with complete per-period bot.log lines independently checked
  ≥65% every period; loopback
  `ab-hold` 6k valid (not void; host load documented); clean `ubuntu:24.04`
  Docker install→build→run→check CONFORMANT; browser bridge E2E full flow
  (join/move/USE/cast/bite/hook/catch/cooler/anchor auto-sell/shop/chat, 0
  console errors); fair-play grep (no bot special-casing/kernel bypass/cheat
  default); PR #13 isolation check later.
- **Gate:** every item PASS with evidence paths; any FAIL → fix/revert leaf(s),
  rerun; no official run until green. PR CodeRabbit/CI green.

### E5.2 — Milestone 1 sync, official benchmark & keep/rollback decision
- **Files:** submission sync data/code mirror (verify byte-identical to merged
  root; ≤500 changed code LOC per PR; split mirror PR if needed), evidence doc.
- **Steps:** copy synced files into `submissions/openwater-zeusse-neumbi/`;
  verify self-contained build + scripts; commit on submission branch/worktree
  (only submission folder diff vs upstream/main); push to upstream PR #13;
  watch CI 2/2 green; request `benchmark` label with concise comment; download
  and autopsy artifact: score, ramp/hold table, server phase split/peaks/late,
  ENA, bytes, RSS, failure signature vs v3 baseline; record in
  `research/experiments/0027-v4-official-m1/README.md` (JSON/log excerpts +
  INDEX/SESSION/README scoreboard).
- **Decision gate:** keep new commit only if official score >19,000 (target
  ≥20,000) and hold validates all thresholds; if kept, update best-proven
  table to the new M1 SHA (only if CI 2/2 green). If ≤19,000 / CI fail /
  regression: rollback PR #13 to the **current highest-scoring proven green SHA
  at rollback time** (initially `37d1723` at 19,000) per explicit-lease
  procedure, verify CI, record rollback. No code changes after result without
  new leaf.
- **Rollback:** as above; keep 19k fallback documented.

### E5.3 — Milestone 2 validation, sync, official benchmark & final freeze
- **Files/evidence:** same as E5.1/E5.2 for E3+E4 candidate, ≤500 code LOC per
  mirror/evidence PR; final README/scoreboard/SESSION/INDEX cleanup.
- **Steps:** repeat full validation pack on combined candidate (include
  accepted map/E2E if map changed); sync + submission-only PR #13 update; CI
  2/2 green; request label; official run before Dec 24; autopsy with phase
  split/prefix; compare vs M1 and best-proven.
- **Gate:** if official score improves over best-proven (target ≥21,000, stretch
  22,000+) and CI green, keep and update best-proven to M2 SHA; else rollback
  PR #13 to the **current highest-scoring proven green SHA at rollback time**
  (the kept M1 SHA whenever it is best-proven — even if its score is 19,500
  rather than ≥20,000 — otherwise `37d1723` 19k) and record. Freeze code
  by **Dec 24** (no new behavior after; emergency
  rollback only Dec 25–26); final verification: PR #13 green on HEAD, official
  score for HEAD recorded, only submission folder in PR diff, docs synced,
  fallback SHA and artifacts archived.
- **Rollback:** restore the **current highest-scoring proven green SHA at
  rollback time** (best-proven table) via explicit-lease force-push, CI/score
  verified, SESSION/INDEX updated.
