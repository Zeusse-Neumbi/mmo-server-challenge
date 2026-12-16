# 0026 — E0.1 PR changed-code line size gate (#27)

**Status:** kept (tooling-only; benchmark N/A)
**Source:** issue #27; plan `research/plans/06-v4-scale/README.md` §2.5/§2.6, `00-governance.md` E0.1
**Bottleneck:** n/a (delivery governance)

## Hypothesis
`scripts/check_pr_size.sh` + a `pull_request` job in `fork-ci.yml` (fetch-depth 0,
`git diff --numstat origin/main...HEAD`) mechanically reject PRs with >500 changed
code LOC (add+del over `.rs .js .mjs .html .sh .py .css .toml .yml .yaml`;
`Cargo.lock`/`*.md` excluded; `submissions/openwater-zeusse-neumbi/` mirrors excluded
only when byte-identical — blob hash at HEAD — to the root path; missing counterpart counts).

## Independent variable
New gate script, CI job `PR size gate (<= 500 code LOC)`, PR-template checkbox.
No runtime/engine behavior. Toggle/test: `scripts/check_pr_size.sh [BASE HEAD]`
(or `--base/--head/--limit`, env `PR_SIZE_BASE/PR_SIZE_HEAD/PR_SIZE_LIMIT`).

## Held constant
N/A (no bench). Fixtures in throwaway git repos under `/tmp/opencode/pr-size-fixtures`
(not committed); each case is a branch off a 1-commit base, checked out before running
the script so the mirror working-tree fallback matches HEAD.

## Acceptance criteria (pre-registered in issue #27)
500 passes; 501 fails; +501 lines in `tools/sim_parity.mjs` fails; +501 lines of inline
JS in `web/index.html` fails; identical mirror excluded, divergent mirror counts+fails;
`bash -n` passes; CI job on PRs; this PR itself ≤500 code LOC.

## Results (fixture log excerpts, `fixture failures: 0`)
```
pass500:      +500/-0 src/a.rs            total 500  OK   (rc=0)
fail501:      +501/-0 src/a.rs            total 501  FAILED (rc=1)
mjs501:       +501/-0 tools/sim_parity.mjs total 501 FAILED (rc=1)
html501:      +501/-0 web/index.html      total 501  FAILED (rc=1)
mirror-ident: +300 src/app.rs; excluded mirror (identical) ... total 300 OK (rc=0)
mirror-div:   +300 src/app.rs +300 mirror (divergent) total 600 FAILED (rc=1)
docs-lock:    README.md/Cargo.lock +600 each, total 0 OK (rc=0)
rename-del:   +2/-1 src/new.rs (rename), +0/-10 src/del.rs, total 13 OK (rc=0)
```
Also verified `bash -n scripts/check_pr_size.sh`, `bash scripts/check_file_limits.sh`
OK, and the script against this branch vs `origin/main` (see PR).
CodeRabbit round-1 minors (all fixed): HEAD blob mismatch is authoritative over the
working tree (divergent ref with identical checkout still counted, rc=1); a failing
`git diff` (no merge base) exits 2 instead of reporting 0; fork-CI runs the base
branch's checker copy when present (PR-head copy only as bootstrap fallback).
Round-2 minors: missing HEAD counterpart now counts (no working-tree fallback);
binary-attributed code files are counted from `--text` patch lines (501-line
`.gitattributes`-binary fixture fails) instead of being skipped; the workflow-
orchestration independence minor is deferred to follow-up #57 (see
`research/CODE_REVIEW_FOLLOWUPS.md`). Round-3 minors in the binary fallback also
fixed: hunk-aware +/- counting (content lines starting `+++`/`---` counted),
literal `:(literal)` pathspecs (colon-leading filenames), and both rename
endpoints passed to the fallback diff (unchanged rename = 0).

## Bottleneck addressed / mechanism
Oversized PRs previously relied on the ≤500-lines/file gate + review discipline only.
The diff-based gate counts add+del per PR, handles adds/deletes/renames
(`dir/{old => new}` numstat form), skips binaries, and only exempts mirror copies whose
content hash equals the root file at HEAD.

## Verdict
kept — all fixture acceptance criteria met. Benchmark: N/A (tooling/docs only).
Rollback: revert this PR; no runtime effect.
