# CodeRabbit minor follow-ups (non-blocking)

Policy: `research/plans/06-v4-scale/README.md` §2 rule 6. Major/critical
findings block merge; minor/nitpick findings remaining after the per-PR
CodeRabbit round limit (max 3 review rounds/PR) are recorded here and a
follow-up GitHub issue labelled `coderabbit-minor`, then we move forward.

| Date | PR | PR HEAD | Follow-up issue | Deferred findings | Status |
|---|---|---|---|---|---|
| 2026-12-16 | #54 v4 plan docs | `a623bce` | #55 | (1) window check must run at end of tick work before sleep-to-deadline (pre-sleep elapsed check); (2) close windows on pre-sleep tick-end time `t_end` (after `now += d`, before `if now < next`); add `[100×40 ms, 99×40 ms, 60 ms, 40 ms]` → `[0,1,1]` test vector | deferred, non-blocking (docs-only wording; E1.2 not implemented yet) |
