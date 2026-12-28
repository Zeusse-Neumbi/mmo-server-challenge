---
name: Feature
about: New capability, engine change, or gameplay feature
title: "[Feature] "
labels: enhancement
---

## Parent epic & leaf type

<!-- Parent epic: #<n> (or None). Type: epic / leaf / bugfix / docs-only.
     Reference plan: research/plans/06-v4-scale/README.md (+ epic doc). -->

## Objective

<!-- What and why. Link plan step / research experiment if any. -->

## Scope

<!-- In scope / out of scope. Files or crates affected (keep ≤500 lines/file). -->

## Leaf size (≤500 changed code LOC)

<!-- Estimated add+del over .rs/.js/.mjs/.html/.sh/.py/.css/.toml/.yml/.yaml
     (excl. Cargo.lock, *.md docs, byte-identical mirror copies; divergent
     mirrors count). MUST be ≤500: if the change would exceed 500 changed
     code LOC, STOP and split into smaller leaf issues before implementation.
     Sole exception: one-time maintainer-approved design/ bootstrap when base
     lacks design/, capped at 25,000 design code LOC (CONTRIBUTING.md). -->

## CPU-bench-first gate

<!-- Engine/gameplay leaves: pre-registered hypothesis + single variable +
     baseline/candidate commands + acceptance thresholds (plan §4), or
     "N/A — docs/tooling" with reason. Preparatory/infra leaves: state the
     neutrality gate (≤2% p50/p99 regression, tests green, bounded memory). -->

## Acceptance criteria

- [ ]
- [ ] `bash scripts/check_file_limits.sh` + `cargo test --release` green
- [ ] PR diff ≤500 changed code LOC (`bash scripts/check_pr_size.sh` + CI PR-size gate green) — an oversized issue must be split into smaller leaves before the PR, so the resulting PR is ≤500 (sole exception: one-time maintainer-approved `design/` bootstrap ≤25,000 design code LOC per `CONTRIBUTING.md`)
- [ ] Benchmark/conformance evidence attached or N/A
- [ ] Evidence recorded (experiment README, `research/cpu_results.csv`/`results_v2.csv` if applicable, `research/INDEX.md`, `research/SESSION.md`) and verdict (`kept`/`rejected`/`rolled back`) stated, or N/A explained

## Completeness checklist

- [ ] Pre-registered hypothesis + baseline/candidate commands + thresholds (or benchmark N/A — docs/tooling-only leaf — explained)
- [ ] CPU bench A/B runs recorded (≥3 pairs, or explicit pilot reject); CV/governor noted; void runs reported as void (or benchmark N/A — docs/tooling-only leaf — explained)
- [ ] Declared acceptance gate met, OR explicitly rejected with an evidence-only PR (0 code LOC) and verdict (or benchmark N/A — docs/tooling-only leaf — explained)
- [ ] If server-affecting: oracle 0 violations + `tide-bot --mode check` 25/25 both terrains + fair-play audit
- [ ] CodeRabbit: majors resolved (zero unresolved major threads); deferred minors → `coderabbit-minor` issue + `research/CODE_REVIEW_FOLLOWUPS.md`

## Rollback

<!-- Reject branch/no merge, revert PR, flag default-off, or restore the
     current highest-scoring proven-green SHA. Local numbers are A/B deltas only. -->

## Notes

<!-- Fair-play impact, upstream PR #13 isolation. -->
