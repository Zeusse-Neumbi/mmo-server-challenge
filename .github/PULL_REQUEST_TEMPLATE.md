## Summary

<!-- What changes and why. Link the Issue: Closes #<n> -->

## Scope

- [ ] Issue → Branch → PR workflow followed (branch off `origin/main`, no direct `main` commits)
- [ ] No build artifacts committed (`target/`, `node_modules/`, `*.log`, `research/runs/`)
- [ ] Upstream PR #13 untouched, or submission copy synced under `submissions/openwater-zeusse-neumbi/` only

## Verification

<!-- Paste commands + results. Local numbers are A/B deltas only. -->

- [ ] `bash scripts/check_file_limits.sh` passes (≤500 lines/file; allowlist entry removed if a file shrank ≤500)
- [ ] PR diff is ≤500 changed code LOC (add+del over code files; CI PR-size gate green) or issue split into smaller leaf PRs before opening
- [ ] `bash -n` on touched `*.sh`; `node --check` on touched `web/*.js`; `py_compile` on touched `*.py`
- [ ] `cargo test --release` passes
- [ ] Benchmark/experiment evidence recorded (`research/results.csv`, `INDEX.md`, `SESSION.md`) or N/A — explain:
- [ ] Fair-play intact: frozen v1 core, no bot special-casing, action-reply extensions only, kernel networking only — or N/A

## Risk / follow-up

<!-- Regressions, rollback, follow-up Issues. -->
