# Repository review instructions — Openwater v3 (mmo-server-challenge)

This is the Openwater v3 fork: a high-concurrency Rust MMO server targeting ≥20,000 concurrent players on one AWS `c6in.2xlarge`. Read `CONTRIBUTING.md`, `ARCHITECTURE.md`, `docs/CORE.md`, `docs/PROTOCOL.md`, `PRD.md`, and the issue/plan linked from the PR before judging a change.

## Hard repository rules

- **One leaf = one purpose = one PR** (outside the standalone design-package exception below). A PR must be focused on a single issue/leaf. Mixed refactors, features, and docs for unrelated work must be split.
- **≤500 changed code LOC** as computed by the trusted base-branch `scripts/check_pr_size.sh` (the kit uses this script as its authoritative size policy). Code extensions are `.rs .js .mjs .html .sh .py .css .toml .yml .yaml`; `Cargo.lock`, `*.md`, and the bounded one-time design bootstrap (below) are excluded; byte-identical copies under `submissions/openwater-zeusse-neumbi/` are excluded only when identical. A divergent mirror copy counts in full. Docs/evidence-only PRs count as 0 code LOC. A PR above 500 code LOC is not a leaf: it must be split before merge.
- **Bounded one-time design-package bootstrap exception.** A single maintainer-approved integration PR that first introduces the standalone `design/` package may be exempt from the ≤500 changed-code-LOC gate only when the base branch has no `design/` tree, and only up to **25,000 design code LOC** (`PR_SIZE_DESIGN_CAP`, enforced by `scripts/check_pr_size.sh`; committed fixture tests in `scripts/check_pr_size_selftest.sh`). Moves into or out of `design/` count at the non-design endpoint. Once `design/` exists on the base branch, normal ≤500-LOC rules apply to `design/` changes. The ≤500-lines/file limit (including `.mjs`/`.html`), design unit tests (`node --test design/playable/tests/*.test.mjs`, run by Fork CI and enforcing the UI/sim seam and no-external-runtime-URL rules), and E2E checks when Chrome is available still apply. All `crates/`, `web/`, `submissions/`, and other code remain bound by the ≤500-LOC leaf gate.
- **≤500 lines per tracked file** (`scripts/check_file_limits.sh`, `.file-size-allowlist`; `.rs .js .mjs .py .sh .css .html`). Do not grow an already oversized file; extract by responsibility. Remove an allowlist entry in the same PR when an allowlisted file shrinks to ≤500 lines.
- **No build artifacts** (`target/`, `node_modules/`, `*.log`, `research/runs/`). Do not touch upstream PR #13.
- **Fair play is frozen.** Preserve the frozen v1 core and upstream rules: no bot special-casing, extensions are action-reply only to the initiating player, kernel networking only. Flag any change that weakens fairness, protocol conformance, or the zero-set/oracle invariants.
- **Benchmark discipline.** Engine/gameplay changes follow CPU-bench-first, pre-registered, one-variable-at-a-time experiments with bot-observed evidence (tick/input p95 and p99, not server-internal timing alone). Docs/tooling/CI changes are N/A; say so. Rejected or inconclusive experiments must be recorded honestly (never claim a win without evidence). Mirror/sync updates under `submissions/openwater-zeusse-neumbi/` must be intentional and byte-identical to root files unless a documented submission difference exists.

## Review focus

- Rust correctness in hot paths: concurrency and lock ordering, atomics/memory ordering, `unsafe` blocks, bounded queues/backpressure, overflow/underflow, tick timing, allocations, UDP socket/GSO/sendmmsg handling, protocol parsing, UTF-8 boundaries, entity/AOI/visibility invariants.
- Hidden behavioral regressions under load and correctness of tests/oracles; tests in this repo are part of the PR and CI runs `cargo test --release` plus conformance checks.
- Simplicity/maintainability per the golden rule: the simplest, most reliable, cleanest, most readable code for the most value. Challenge unnecessary complexity, duplicate helpers, and file bloat.
- Safety and rollback: changes should be easy to revert or feature-flag; state the rollback in the PR description.

## Review operation

- CI (Conformance Check and Fork CI: modularity/syntax, PR-size gate, Rust tests) owns builds, tests, linters, and syntax checks. Do not ask the reviewer to rerun them or duplicate their raw output; reason from the code and the diff.
- Use the PR template's verification and risk sections as context; flag missing/incorrect claims only when they affect correctness, reviewability, or policy.
- During the pilot, CodeRabbit and PR-Agent may also review. Give independent, evidence-backed findings at Critical/Major/Minor only; do not suppress a real issue because another bot might also flag it, and do not repeat pure tool nits.
