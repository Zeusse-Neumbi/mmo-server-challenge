---
name: Bug
about: Incorrect behavior, conformance failure, or regression
title: "[Bug] "
labels: bug
---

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
