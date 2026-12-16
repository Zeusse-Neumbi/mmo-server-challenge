# CodeRabbit minor follow-ups (non-blocking)

Policy: `research/plans/06-v4-scale/README.md` §2 rule 6. Major/critical
findings block merge; minor/nitpick findings remaining after the per-PR
CodeRabbit round limit (max 3 review rounds/PR) are recorded here and a
follow-up GitHub issue labelled `coderabbit-minor`, then we move forward.

| Date | PR | PR HEAD | Follow-up issue | Deferred findings | Status |
|---|---|---|---|---|---|
| 2026-12-16 | #54 v4 plan docs | `a623bce` | #55 | (1) window check must run at end of tick work before sleep-to-deadline (pre-sleep elapsed check); (2) close windows on pre-sleep tick-end time `t_end` (after `now += d`, before `if now < next`); add `[100×40 ms, 99×40 ms, 60 ms, 40 ms]` → `[0,1,1]` test vector | resolved by [#63](https://github.com/Zeusse-Neumbi/mmo-server-challenge/pull/63) (docs-only: pre-sleep `t_end` window-close order + `[100×40 ms, 99×40 ms, 60 ms, 40 ms]` → `[0,1,1]` vector incl. trailing flush; #30/#33 bodies updated) |
| 2026-12-16 | #58 E0.2 workflow docs (#28) | `38abf8a` | #59 | Round-3 minors (3-round limit reached; rounds 1–2 minors fixed, 0 majors): (1) experiment template pilot/win checkboxes must allow neutrality/rejected/N-A outcomes; (2) PR template CPU-bench checkbox add `inconclusive` verdict; (3) PR template CodeRabbit checkbox: waived majors must also be closed (zero unresolved); (4) CONTRIBUTING CV aggregation filter `cpu_results.csv` by `exp`+`label`, unique labels; (5) CONTRIBUTING evidence requirements scoped to benchmarked leaves (docs/tooling N/A) | deferred, non-blocking (docs wording only) |
| 2026-12-16 | #56 E0.1 PR-size gate | `7fff648` | #57 | Fork-CI `pull_request` workflow orchestration comes from the proposed revision (a PR editing `fork-ci.yml` could alter verdict production); checker copy itself is base-owned since round 1. Fully independent verdict needs `workflow_run`/branch-protection design | deferred, non-blocking (round-2 minor; inherent to same-repo PR workflows, visible in review) |
