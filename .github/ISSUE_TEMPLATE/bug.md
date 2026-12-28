---
name: Bug
about: Incorrect behavior, conformance failure, or regression
title: "[Bug] "
labels: bug
---

## Parent epic & leaf type

<!-- Parent epic: #<n> (or None). Type: bugfix leaf. Plan if any:
     research/plans/06-v4-scale/README.md. -->

## Summary

<!-- What is wrong. Expected vs actual. -->

## Reproduction

<!-- Exact commands / seed / terrain. Logs or bot verdict excerpt. -->

## Impact

<!-- Conformance, visibility, latency (p95/p99), fair-play, or upstream PR #13 risk. -->

## Acceptance criteria

- [ ] Root cause identified (experiment or test added under `research/` if benchmark-related)
- [ ] Fix verified: `cargo test --release` and (if server-affecting) `tide-bot --mode check` green
- [ ] `bash scripts/check_file_limits.sh` green
- [ ] CPU-bench-first evidence/verdict recorded, or N/A (docs/tooling-only leaf) explained; regression test added where possible
- [ ] PR diff ≤500 changed code LOC (add+del over code files excl. `Cargo.lock`/`*.md`/byte-identical mirrors; divergent mirrors count; sole exception: one-time maintainer-approved `design/` bootstrap ≤25,000 design code LOC per `CONTRIBUTING.md`) — an oversized issue must be split into smaller leaves before opening the PR, so the resulting PR is ≤500
- [ ] Rollback stated (revert PR / flag default-off / restore best-proven SHA); CodeRabbit majors resolved, deferred minors linked to a `coderabbit-minor` issue if any
