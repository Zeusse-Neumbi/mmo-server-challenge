---
name: Experiment
about: Pre-registered benchmark experiment (one variable, bot-measured verdict)
title: "[Experiment] "
labels: benchmark
---

## Parent epic & leaf type

<!-- Parent epic: #<n> (or None). Type: epic / leaf / experiment-only.
     Plan: research/plans/06-v4-scale/README.md §4 (CPU-bench-first protocol). -->

## Hypothesis

<!-- One falsifiable claim, one variable. Independent variable / held constant /
     acceptance criteria incl. exact baseline/candidate commands + thresholds,
     pre-registered before running (research/experiments/NNNN-<slug>/README.md). -->

## Leaf size (≤500 changed code LOC)

<!-- Estimated add+del over .rs/.js/.mjs/.html/.sh/.py/.css/.toml/.yml/.yaml
     (excl. Cargo.lock, *.md docs, byte-identical mirror copies; divergent
     mirrors count). MUST be ≤500: if it would exceed 500, STOP and split this
     issue into smaller leaf issues before opening a PR. Evidence-only/reject
     PRs are 0 code LOC. Sole exception: one-time maintainer-approved design/
     bootstrap when base lacks design/, capped at 25,000 design code LOC. -->

## Controls

- Seeds (hotspot 42 / bot 12345), load (`--count`/`--secs`/preset), terrain, binary flags, CPU split (pinned cores 0-3 for CPU bench), sequential ABBA pairs, CV <3% performance / <5% powersave documented:

## Acceptance criteria

- [ ] Pilot A/B run pair recorded under `research/runs/` (git-ignored) + `research/results.csv`
- [ ] CPU-bench-first gate (plan §4.2): ≥3 ABBA pairs (pilot pair may only binary-reject); primary metric ≥5% in predicted direction, `total_tick_ms_p50` regression ≤2%, traffic/correctness invariants within ±3% — or the preparatory-leaf neutrality gate (≤2% p50/p99 regression, tests green, bounded memory), or N/A (docs/tooling-only leaf) explained
- [ ] Win rule: bot-observed tick/input p95+p99 improve on valid runs (see `research/METHOD.md`)
- [ ] Verdict (`kept`/`rejected`/`inconclusive`) in `research/experiments/NNNN-<slug>/README.md` + `research/INDEX.md` row + `research/SESSION.md`; CSV rows in `research/cpu_results.csv` and/or `research/results_v2.csv` as applicable
- [ ] PR diff ≤500 changed code LOC (`bash scripts/check_pr_size.sh` + CI PR-size gate green; sole exception: one-time maintainer-approved `design/` bootstrap ≤25,000 design code LOC per `CONTRIBUTING.md`) — an oversized issue must be split before the PR so the resulting PR is ≤500; CodeRabbit majors resolved (zero unresolved major threads); deferred minors → `coderabbit-minor` issue + `research/CODE_REVIEW_FOLLOWUPS.md`

## Results

<!-- Link summary.json/md per run. Void/invalid runs reported as void, never as wins. -->

## Rollback

<!-- On FAIL: no behavior merge — reject/rollback branch, evidence-only PR
     (0 code LOC), close as rejected. On later regression: revert PR, or
     restore the current highest-scoring proven-green SHA. Local numbers are
     A/B deltas only. -->
