# NNNN — <slug>

**Status:** hypothesis / pilot / decided
**Source:** <upstream PR / paper / own idea, URL>
**Bottleneck:** <B1..B8 from METHOD.md>

## Hypothesis
> One falsifiable sentence.

## Independent variable
Exactly what changes (code/config), and how to toggle it (env/flag/file).

## Held constant
Seeds, count/secs, build flags, CPU split, terrain — per METHOD.md controls.

## Acceptance criteria
Primary metric + threshold written *before* running. E.g.:
"fanout ms median drops ≥20% at count=2000 with verdict still valid, visibility ≥99.9%."

## Patch
`patch.diff` in this directory (replay: `git apply`). Base commit: ____.

## Results
Links to run dirs + the numbers (baseline vs treatment, all repetitions).

## Bottleneck addressed / mechanism
Why it worked or didn't — cite file:line. What is the new bottleneck afterwards?

## Verdict
kept / rejected / inconclusive — one paragraph. Next experiment this unblocks: ____.
