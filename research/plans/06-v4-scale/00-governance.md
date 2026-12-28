# Epic 0 — Delivery governance: leaf PR size gate, CodeRabbit review & evidence discipline

**Goal:** make the plan's process rules mechanically enforced before any engine
work lands. No behavior code in this epic.

**Exit gate:** CI enforces ≤500 changed lines of hand-written code per PR
(sole exception: a maintainer-approved one-time `design/` bootstrap when the base
has no `design/` tree, capped at 25,000 design code LOC; see `CONTRIBUTING.md`);
templates/CONTRIBUTING state the leaf + CodeRabbit + CPU-bench-first + rollback
rules; docs PRs merged with CodeRabbit green.

## Leaves

### E0.1 — PR changed-line size gate (≤500 code LOC)
- **Scope:** add `scripts/check_pr_size.sh`; add a `pull_request` CI job in
  `.github/workflows/fork-ci.yml` with full history (`fetch-depth: 0`) that
  computes additions+deletions from `git diff --numstat origin/main...HEAD`.
- **Definition of code LOC:** sum add+del over `.rs,.js,.mjs,.html,.sh,.py,.css,.toml,.yml,.yaml`;
  exclude `Cargo.lock`, docs (`*.md`), and mirror copies under
  `submissions/openwater-zeusse-neumbi/` only when byte-identical to the
  corresponding root file (sync PRs verify hashes; anything divergent counts).
  One-time `design/` bootstrap when the base tree has no `design/` is excluded
  up to `PR_SIZE_DESIGN_CAP` (25,000 design code LOC); after `design/` exists on
  the base, normal rules count it.
- **Acceptance:** local script tests (fixture diffs: 500 passes, 501 fails,
  including fixtures adding 501 lines to a `.mjs` file such as
  `tools/sim_parity.mjs` **and 501 lines of inline JavaScript to
  `web/index.html`**; mirror-copy exception verified only when identical;
  design-bootstrap cap/one-time/completed fixtures in
  `scripts/check_pr_size_selftest.sh`); CI job runs on PRs; PR template checkbox
  added; `bash -n` passes; PR ≤500 code LOC itself. (The file-size gate now also
  covers `.mjs`/`.html`; this PR-size gate counts `.html` too.)
- **Benchmark:** N/A (tooling/docs only; record `N/A` in evidence).
- **Rollback:** revert PR.

### E0.2 — Codify leaf / CodeRabbit / benchmark-first workflow
- **Scope:** update `CONTRIBUTING.md`, `.github/PULL_REQUEST_TEMPLATE.md`,
  `.github/ISSUE_TEMPLATE/` (add concise epic/leaf fields or update
  feature/experiment templates), and `research/METHOD.md` with: leaf split rule
  (≤500 code LOC → else split issue/PR), CodeRabbit policy (**major/critical
  findings block merge; minor/nitpick findings after the 3-round limit are
  recorded in a follow-up issue labelled `coderabbit-minor` +
  `research/CODE_REVIEW_FOLLOWUPS.md` and are non-blocking; max 3 review
  rounds per PR**), CPU-bench-first pre-registration & acceptance/rollback,
  evidence/verdict requirements, best-proven rollback ladder.
- **Acceptance:** docs describe exact commands and checklists; no code change;
  links to `research/plans/06-v4-scale/`; CodeRabbit/CI green.
- **Benchmark:** N/A.
- **Rollback:** revert docs PR.
