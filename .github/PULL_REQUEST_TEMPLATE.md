## Summary

<!-- What changes and why. Link the Issue: Closes #<n> -->

## Scope

- [ ] Issue → Branch → PR workflow followed (branch off `origin/main`, no direct `main` commits)
- [ ] Leaf size: PR diff is ≤500 changed code LOC (add+del over `.rs`/`.js`/`.mjs`/`.html`/`.sh`/`.py`/`.css`/`.toml`/`.yml`/`.yaml`; excl. `Cargo.lock`, `*.md` docs, byte-identical mirror copies — divergent mirrors count); PR-size check green (`git diff --numstat origin/main...HEAD`; CI gate once E0.1/#27 lands) — this resulting PR is ≤500 changed code LOC (if the issue was oversized it was split into smaller leaves before opening, so the resulting PR meets the limit; see `CONTRIBUTING.md`)
- [ ] No build artifacts committed (`target/`, `node_modules/`, `*.log`, `research/runs/`)
- [ ] Upstream PR #13 untouched, or submission copy synced under `submissions/openwater-zeusse-neumbi/` only

## Verification

<!-- Paste commands + results. Local numbers are A/B deltas only. -->

- [ ] `bash scripts/check_file_limits.sh` passes (≤500 lines/file; allowlist entry removed if a file shrank ≤500)
- [ ] PR diff is ≤500 changed code LOC (add+del over code files; CI PR-size gate green) or issue split into smaller leaf PRs before opening
- [ ] `bash -n` on touched `*.sh`; `node --check` on touched `web/*.js`; `py_compile` on touched `*.py`
- [ ] `cargo test --release` passes
- [ ] Benchmark/experiment evidence recorded (`research/results.csv`, `INDEX.md`, `SESSION.md`) or N/A — explain:
- [ ] CPU-bench-first evidence/verdict recorded (pre-registration, baseline/candidate runs + CV/governor note, `research/cpu_results.csv`/`results_v2.csv` rows, verdict `kept`/`rejected` in experiment README + `INDEX.md`/`SESSION.md`) or N/A (docs/tooling) — explain:
- [ ] CodeRabbit reviewed (max 3 rounds): all major/critical/blocking findings resolved — zero unresolved major threads — or fix/waiver explicitly justified above; any deferred minor/nitpicks linked to a `coderabbit-minor` follow-up issue + `research/CODE_REVIEW_FOLLOWUPS.md` row (if any):
- [ ] Fair-play intact: frozen v1 core, no bot special-casing, action-reply extensions only, kernel networking only — or N/A

## Risk / follow-up

<!-- Regressions, rollback, follow-up Issues. -->

- [ ] Rollback stated (reject/no merge, revert PR, flag default-off, or restore current highest-scoring proven-green SHA — local numbers are A/B deltas only):
- [ ] Follow-up issues filed for deferred findings, or none:
