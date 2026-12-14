# Contributing

Solo-maintainer production workflow for the Openwater v3 fork. Keep changes small,
measured, and reviewable — every PR should state what it changes and how it was verified.

## Workflow: Issue → Branch → PR → merge

1. **Issue first.** Pick or file an Issue (`bug` / `feature` / `experiment` templates in
   `.github/ISSUE_TEMPLATE/`). State objective, scope, and acceptance gate before coding.
2. **Branch off `origin/main`.** Never commit to `main` (protected, PR-only):
   ```bash
   git fetch origin
   git worktree add -b <type>/<slug> /tmp/opencode/wt-<slug> origin/main
   ```
   Suggested prefixes: `chore/`, `feat/`, `fix/`, `bench/`, `exp/`.
3. **Implement + verify locally** (gates below). Record experiments under `research/`.
4. **Open a PR** to `main` using `.github/PULL_REQUEST_TEMPLATE.md`; link the Issue
   (`Closes #N`). Push no build artifacts (`target/`, `node_modules/`, `*.log`, `research/runs/`).
5. **Wait for checks**: `fork-ci.yml` (modularity/syntax + `cargo test --release`) and
   upstream `ci.yml` must be green. Fix forward on the branch if red.
6. **Squash-merge** and delete the head branch. Update the Issue/plan (`research/SESSION.md`,
   `research/INDEX.md`, `research/results.csv`) in the same or a follow-up PR as applicable.

Work in an isolated worktree when parallel agents/sessions are active; never reset or
checkout another session's working tree.

## Local gates (must pass before requesting review)

```bash
bash scripts/check_file_limits.sh   # ≤500 lines per tracked source file (see below)
for f in scripts/*.sh; do bash -n "$f"; done
python3 -m py_compile research/bench/*.py   # if present
for f in web/*.js; do node --check "$f"; done
cargo test --release
```

## Modularity gate: ≤ 500 lines/file

`scripts/check_file_limits.sh` scans all git-tracked `.rs`, `.js`, `.py`, `.sh`,
`.css` files (excluding `target/`, `node_modules/`) and fails if:

- any non-allowlisted file exceeds 500 lines, **or**
- an allowlisted file was deleted or shrunk to ≤500 lines (remove its allowlist entry
  in the same PR — the gate forces allowlist cleanup as refactors land).

Legacy oversized files live in `.file-size-allowlist`. Split files by responsibility
along the module map in `ARCHITECTURE.md`; do not grow allowlisted files.

## Benchmark discipline

Follow `research/METHOD.md` (lands with Issue #2) and `research/plans/`:

- One falsifiable hypothesis, **one variable** per experiment; pre-register in
  `research/experiments/NNNN-<slug>/README.md` before running.
- Held-constant controls: seeds (hotspot 42, bot 12345), load, terrain, build flags,
  CPU split. Validity first: `valid=false`/void runs are never cited as wins.
- A win needs bot-observed latency improvement (tick/input p95 **and** p99), not just
  server-internal fan-out time. Append every run to `research/results.csv`; update
  `research/INDEX.md` + `research/SESSION.md` with the verdict and mechanism.
- Local loopback deltas only; official `c6in.2xlarge` runs are scored by upstream.

## Upstream PR #13 isolation rule (hard)

The upstream submission diff must contain **only** files inside
`submissions/openwater-zeusse-neumbi/`. Never include `research/`, root `crates/`,
governance files, or build artifacts in that PR — upstream CI rejects it mechanically.
Engine work lands on this fork's `main` first, then is synced into the self-contained
submission copy on `origin/submission/openwater-zeusse-neumbi` (see `ARCHITECTURE.md`).

## Fair-play reminders

Frozen v1 core (`docs/CORE.md`); zero bot special-casing; action-reply extensions only;
normal kernel networking only (no AF_XDP/DPDK/raw sockets/eBPF). See `ARCHITECTURE.md`.
