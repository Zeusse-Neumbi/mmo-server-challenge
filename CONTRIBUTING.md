# Contributing

Solo-maintainer production workflow for the Openwater v3 fork. Keep changes small,
measured, and reviewable — every PR should state what it changes and how it was verified.

The v4 delivery rules (leaf size, CPU-bench-first, CodeRabbit, rollback) are
codified in `research/plans/06-v4-scale/README.md` §2/§4/§6 and
`research/plans/06-v4-scale/00-governance.md`. This file is the short checklist;
the plan is authoritative where they differ in detail.

## Workflow: Issue → Branch → PR → merge

1. **Issue first.** Pick or file an Issue (`bug` / `feature` / `experiment` templates in
   `.github/ISSUE_TEMPLATE/`). State objective, scope, and acceptance gate before coding.
2. **Branch off `origin/main`.** Never commit to `main` (protected, PR-only):
   ```bash
   git fetch origin
   git worktree add -b <type>/<slug> /tmp/opencode/wt-<slug> origin/main
   ```
   Suggested prefixes: `chore/`, `feat/`, `fix/`, `bench/`, `exp/`.
3. **Implement + verify locally** (gates below). Record experiments under `research/`.
4. **Open a PR** to `main` using `.github/PULL_REQUEST_TEMPLATE.md`; link the Issue
   (`Closes #N`). Push no build artifacts (`target/`, `node_modules/`, `*.log`, `research/runs/`).
5. **Wait for checks**: `fork-ci.yml` (modularity/syntax + `cargo test --release`) and
   upstream `ci.yml` must be green. Fix forward on the branch if red.
6. **Squash-merge** and delete the head branch. Update the Issue/plan (`research/SESSION.md`,
   `research/INDEX.md`, `research/results.csv`) in the same or a follow-up PR as applicable.

Work in an isolated worktree when parallel agents/sessions are active; never reset or
checkout another session's working tree.

### Leaf lifecycle (v4)

One issue = one leaf = one small PR (see the ≤500 rule below). Lifecycle:
`Open` → prototype on branch + CPU bench + evidence → **Keep** (open code PR,
CodeRabbit + CI green, merge) **or Reject** (open a docs/evidence-only PR with
0 code LOC, record the verdict, close the issue — no behavior merge) **or
Rollback** (revert a merged PR with a small PR, record it). A leaf closes only
when its evidence is merged/linked and its completeness checklist is complete —
not on chat context. Epics (one epic issue listing sub-issues, exit gate and
rollback rule) exit only when every sub-issue is closed with a recorded verdict
and the aggregate gate passes.

## Leaf definition & PR size gate: ≤500 changed code LOC

A leaf whose diff would exceed **500 changed lines of code is not a leaf**:
**STOP and split it into smaller leaf issues before opening a PR** (and before
implementation, if you can already tell). Do not open an oversized PR and trim
later.

Definition (plan §2 rule 5): sum of additions + deletions from
`git diff --numstat origin/main...HEAD` over hand-written code files
(`.rs`, `.js`, `.mjs`, `.html`, `.sh`, `.py`, `.css`, `.toml`, `.yml`, `.yaml`).
Excluded: `Cargo.lock`, docs (`*.md`), the bounded one-time design bootstrap
(below), and mirror copies under `submissions/openwater-zeusse-neumbi/` **only
when byte-identical** to the corresponding already-reviewed root file. A
divergent mirror copy counts in full. This PR-size gate is separate from the
≤500-lines/file modularity gate below; both must pass.

**Bounded one-time design-package bootstrap exception:** when the base branch has
no `design/` tree, one maintainer-approved integration PR that first introduces
the standalone `design/` package is excluded from changed-code-LOC accounting up
to **25,000 design code LOC** (`PR_SIZE_DESIGN_CAP`, enforced by
`scripts/check_pr_size.sh`; fixture tests in `scripts/check_pr_size_selftest.sh`).
Moves into or out of `design/` still count at the non-design endpoint. Once
`design/` exists on the base branch, normal ≤500-LOC rules apply to `design/`
changes. The ≤500-lines/file gate (including `.mjs`/`.html`), design unit tests
(`node --test design/playable/tests/*.test.mjs`, run by Fork CI; its
`limits.test.mjs` enforces the UI/sim seam and no-external-runtime-URL rules),
and `node design/playable/tests/e2e_playtest.mjs` when Chrome is available still
apply.

Check locally before opening a PR:

```bash
git diff --numstat origin/main...HEAD   # sum add+del per the definition above
bash scripts/check_pr_size.sh           # PR-size gate (E0.1); CI runs the same check
bash scripts/check_file_limits.sh       # ≤500 lines/file gate
```

If the number is >500: split the issue into smaller leaves (file them, link
them from the parent epic), implement only one leaf per branch/PR, and note the
split in the PR. Docs-only PRs are 0 code LOC by this definition.

## Local gates (must pass before requesting review)

```bash
bash scripts/check_file_limits.sh   # ≤500 lines per tracked source file (see below)
bash scripts/check_pr_size_selftest.sh
for f in scripts/*.sh; do bash -n "$f"; done
python3 -m py_compile research/bench/*.py   # if present
for f in web/*.js; do node --check "$f"; done
if [ -d design/playable/tests ]; then node --test design/playable/tests/*.test.mjs; fi
cargo test --release
```

## Modularity gate: ≤ 500 lines/file

`scripts/check_file_limits.sh` scans all git-tracked `.rs`, `.js`, `.mjs`, `.py`,
`.sh`, `.css`, `.html` files (excluding `target/`, `node_modules/`) and fails if:

- any non-allowlisted file exceeds 500 lines, **or**
- an allowlisted file was deleted or shrunk to ≤500 lines (remove its allowlist entry
  in the same PR — the gate forces allowlist cleanup as refactors land).

Legacy oversized files live in `.file-size-allowlist`. Split files by responsibility
along the module map in `ARCHITECTURE.md`; do not grow allowlisted files.

## Benchmark discipline

Follow `research/METHOD.md` (lands with Issue #2) and `research/plans/`:

- One falsifiable hypothesis, **one variable** per experiment; pre-register in
  `research/experiments/NNNN-<slug>/README.md` before running.
- Held-constant controls: seeds (hotspot 42, bot 12345), load, terrain, build flags,
  CPU split. Validity first: `valid=false`/void runs are never cited as wins.
- A win needs bot-observed latency improvement (tick/input p95 **and** p99), not just
  server-internal fan-out time. Append every run to `research/results.csv`; update
  `research/INDEX.md` + `research/SESSION.md` with the verdict and mechanism.
- Local loopback deltas only; official `c6in.2xlarge` runs are scored by upstream.

### CPU-bench-first gate (v4, plan §4 — mandatory for engine/gameplay leaves)

Every engine/gameplay leaf is **pre-registered and benched before** its code PR
is opened or merged. Docs/tooling-only leaves record `benchmark: N/A` with the
reason instead.

1. **Pre-register** in the issue and in `research/experiments/NNNN-<slug>/README.md`
   before running: one falsifiable hypothesis, one variable, baseline/candidate
   commands, and exact acceptance thresholds. Controls fixed: pinned cores 0-3,
   native release build (`RUSTFLAGS="-C target-cpu=native"` unless `NATIVE=0`),
   hotspot seed 42 / bot seed 12345, same terrain/scenario/players/ticks/build
   flags, strictly sequential runs, ABBA interleaved pairs.
2. **Run ABBA interleaved pairs** (see the ABBA workflow in `research/METHOD.md`).
   Each `cpu_bench.sh` invocation runs all its reps for one label — `--label`
   only names the output rows, it does not select a binary, and the harness
   builds one fixed `./target/release/examples/bench_fanout` path from the
   working tree (`SKIP_BUILD=1` reuses it). So run **single reps and alternate
   the base/candidate binaries** (`A B B A` …; rebuild/switch the binary
   between sides) instead of `AAA BBB` blocks. One rep (runnable today; the
   plan §4.1 `converge` scenario arrives in E1 — current CLI: `steady`/`transit`/`mixed`):
   ```bash
   bash research/bench/cpu_bench.sh --exp NNNN --label base --scenario steady --players 20000 --workers 4 --ticks 700 --warmup 40 --reps 1 --terrain submissions/openwater-zeusse-neumbi/terrain.txt --seed 42
   # candidate rep: same command with --label cand, run with the candidate binary checked out/built in ABBA order
   ```
   Report medians and per-pair signs; `total_tick_ms_p50` CV must be <3%
   (performance) or <5% (powersave, documented), with governor/load recorded.
   Single-rep invocations leave `cv_total_tick_ms_p50_pct` empty (the harness
   computes CV only within a multi-rep invocation), so aggregate per side:
   collect that label's `total_tick_ms_p50` values from its
   `research/cpu_results.csv` rows and compute
   `CV% = 100 × sample stdev / mean` (the harness's own formula), recording it
   in the experiment README.
3. **Default acceptance gate** (all must hold on valid, CV-passing runs; a leaf
   may tighten, and tuning leaves may not lower the 5% bar):
   - declared primary metric improves in the predicted direction by **≥5%**
     (median of ≥3 pairs; consistent sign in ≥2/3 pairs, 3/3 if marginal;
     a pilot pair may only produce a binary reject);
   - `total_tick_ms_p50` does not regress **>2%**;
   - traffic/correctness invariants within ±3% (`avg_bytes_per_player_s`,
     neighbors) unless the leaf explicitly targets bytes; oracle/malformed
     tests unchanged; `allocs_per_tick`/RSS within stated bounds.
   - Explicitly-marked preparatory/infrastructure leaves (no primary gain to
     claim) use a **neutrality gate** instead: ≤2% p50/p99 regression when
     disabled/inline, correctness/bounds tests green, memory bounded — and
     cannot be claimed as wins.
4. **Verdict drives action.** PASS → proceed to the ≤500-LOC PR with evidence
   linked. FAIL → do **not** merge the behavior: reject/rollback the branch,
   open an evidence-only PR (0 code LOC) with the experiment README + CSV rows
   + `research/INDEX.md`/`research/SESSION.md` updates, and close the issue as
   `rejected` (or split it). If a merged change later regresses integration,
   revert it with a small PR.

### Evidence & verdict requirements

Every leaf records, on the filesystem (never only in chat):

- pre-registration (hypothesis, variable, controls, commands, thresholds);
- baseline/candidate raw run paths (git-ignored `research/runs*/`) plus durable
  CSV rows (`research/cpu_results.csv`, `research/results_v2.csv` where
  relevant; `bash scripts/check_file_limits.sh` and touched-syntax checks
  green, or N/A explained);
- the experiment `README.md` (Results, Bottleneck, Next) and updates to
  `research/INDEX.md` + `research/SESSION.md`;
- for server-affecting leaves: oracle 0 violations + `tide-bot --mode check`
  25/25 on both terrains + fair-play audit;
- an explicit verdict — `kept` / `rejected` / `rolled back` (runner:
  `PASS` → kept; `NO-WIN`/`INCONCLUSIVE` → not merged) — on the issue and in
  the PR. Corrections are new runs/rows; never edit old raw artifacts.

## CodeRabbit policy (plan §2 rule 6)

Every PR keeps CodeRabbit enabled and waits for its review. **Max 3 CodeRabbit
review rounds per PR.**

- **Major/critical/blocking findings are merge stoppers** at any round: fix
  them, or explicitly justify/waive them in the PR, and reach **zero unresolved
  major threads** before merge. A new major in a later round is still fixed
  before merge (deferring majors is not allowed).
- **Minor/nitpick findings** are non-blocking **after the 3-round limit**:
  record them in a follow-up GitHub issue labelled `coderabbit-minor` (linked
  from the PR), append a row to `research/CODE_REVIEW_FOLLOWUPS.md`, resolve/
  ack the thread with the follow-up link, and move forward. Fix quick minors
  earlier when possible. Do not burn extra rounds chasing minors.
- Fork CI (`Modularity & syntax`, `Rust tests`, PR-size gate) and
  upstream submission CI (if touched) must be green. No direct `main` commits.

## Rollback: best-proven ladder (plan §2 rule 8, §6)

State the rollback in every leaf/PR (reject branch/no merge; revert PR; env
flag default off; or restore previous map). Rules:

- Local numbers are **A/B deltas only** — they never justify keeping a change
  whose gate failed, and never replace an official score.
- Milestone official runs always keep the **current highest-scoring proven
  green SHA at rollback time** (initially v3 `37d1723` = 19,000; superseded
  whenever an official milestone improves and passes CI). A worse official
  score triggers restoring upstream PR #13 to that best-proven SHA — never a
  hard-coded older SHA — via the documented explicit-lease force-push
  procedure (plan 05 §5.5), then verify CI and update `SESSION.md`/`INDEX.md`.
- Near the deadline (after the Dec 24 code freeze): no speculative pushes;
  rollback only. Never leave PR #13 HEAD on an unbenchmarked commit.

## Upstream PR #13 isolation rule (hard)

The upstream submission diff must contain **only** files inside
`submissions/openwater-zeusse-neumbi/`. Never include `research/`, root `crates/`,
governance files, or build artifacts in that PR — upstream CI rejects it mechanically.
Engine work lands on this fork's `main` first, then is synced into the self-contained
submission copy on `origin/submission/openwater-zeusse-neumbi` (see `ARCHITECTURE.md`).

## Fair-play reminders

Frozen v1 core (`docs/CORE.md`); zero bot special-casing; action-reply extensions only;
normal kernel networking only (no AF_XDP/DPDK/raw sockets/eBPF). See `ARCHITECTURE.md`.

## Deadline Sprint Mode (temporary fast-path)

During tight deadline sprints only, paperwork is batched; the hard gates are
never batched or waived:

- **Hard gates always kept:** `scripts/check_file_limits.sh`,
  `scripts/check_pr_size.sh` (≤500 changed code LOC), `cargo test`,
  `scripts/check_bot_loopback.sh`, and the fair-play rules (`docs/CORE.md`).
- **Paperwork batched once per Stage:** `research/INDEX.md`,
  `research/SESSION.md`, experiment READMEs, and CSV rows are updated once per
  Stage instead of per leaf during deadline sprints.
- **Review:** fast local `/pre-review` for routine leaves; the
  `opencode-review` label is reserved for milestone or high-risk PRs
  (`unsafe`, concurrency, wire protocol, zero-copy).
- **Submission mirroring:** strictly via `scripts/sync_submission.sh`, then
  `bash scripts/sync_submission.sh --verify` and
  `bash scripts/sync_submission.sh --check-isolation`. Submission-owned
  `Cargo.toml`/`Cargo.lock` and `run.sh`/`build.sh`/`setup.sh`/`install.sh`
  stay preserved (never overwritten by the sync).
- **Upstream PR #13 benchmark tip:** request/trigger the `benchmark` label
  right after `:24` past the hour — the upstream reaper (Issue #27, cron
  `:23`) kills runs started before that.
- **Fast local builds:** use the local `fast` Cargo profile
  (`cargo … --profile fast`) for rapid edit-compile-test loops; keep
  `[profile.release]` (`lto = "fat"`, `codegen-units = 1`) for final/official
  builds.
