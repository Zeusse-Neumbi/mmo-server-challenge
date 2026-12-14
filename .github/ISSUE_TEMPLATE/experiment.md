---
name: Experiment
about: Pre-registered benchmark experiment (one variable, bot-measured verdict)
title: "[Experiment] "
labels: benchmark
---

## Hypothesis

<!-- One falsifiable claim. Independent variable / held constant / acceptance criteria. -->

## Controls

- Seeds (hotspot/bot), load (`--count`/`--secs`/preset), terrain, binary flags, CPU split:

## Acceptance criteria

- [ ] Pilot A/B run pair recorded under `research/runs/` (git-ignored) + `research/results.csv`
- [ ] Win rule: bot-observed tick/input p95+p99 improve on valid runs (see `research/METHOD.md`)
- [ ] Verdict in `research/experiments/NNNN-<slug>/README.md` + `research/INDEX.md` row

## Results

<!-- Link summary.json/md per run. Void/invalid runs reported as void, never as wins. -->
