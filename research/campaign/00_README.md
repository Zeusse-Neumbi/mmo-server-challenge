# Research campaign index

This directory is the durable home of the December 2026 performance research
campaign. All campaign research documents are stored here, in the repository,
not in `/tmp` or a chat transcript.

| File | What it is |
|---|---|
| [`00_README.md`](00_README.md) | This index. |
| [`00_CAMPAIGN_SYNTHESIS.md`](00_CAMPAIGN_SYNTHESIS.md) | Master synthesis: what is proven, what is not, the idea ledger, the protocol rules and the prioritized roadmap. Read this first. |
| [`01_UPSTREAM_TOP_PR_AUDIT.md`](01_UPSTREAM_TOP_PR_AUDIT.md) | Reconstruction of the official leaderboard and an audit of the top five upstream submissions (27k Subota, 23k AGI, 22k Hell Casino, 22k Snow Man's Land, 20k DOORBUSTER), plus adoptable patterns. |
| [`02_EXTERNAL_PERFORMANCE_STANDARDS.md`](02_EXTERNAL_PERFORMANCE_STANDARDS.md) | External performance-engineering literature mapped to this challenge: networking, tick scheduling, AOI, benchmark methodology. |
| [`03_BENCHMARK_AND_METHOD_AUDIT.md`](03_BENCHMARK_AND_METHOD_AUDIT.md) | Audit of the local Bench v2 / ABBA / verdict harness, the December 22 rebench case studies, statistical weaknesses and a recommended protocol. |
| [`04_IMPLEMENTATION_IDEAS.md`](04_IMPLEMENTATION_IDEAS.md) | Hypothesis-first implementation ideas ranked by impact/confidence/effort/risk, with the experiment that would decide each one. |
| [`05_BRANCH_AND_FEATURE_INVENTORY.md`](05_BRANCH_AND_FEATURE_INVENTORY.md) | Read-only inventory of branches, worktrees, PRs and issues, with evidence and deletion guidance. |
| [`06_FOLLOWUP_EXPERIMENTS_2026-12-22.md`](06_FOLLOWUP_EXPERIMENTS_2026-12-22.md) | Follow-up A/B results (chat single-range, survey balance, cell bitset, timer slack), the archive of rejected candidates, and the merged/submission state. All four candidates were not kept. |
| [`07_OFFICIAL_5FA7A37_AUTOPSY_AND_FINAL_PROBES.md`](07_OFFICIAL_5FA7A37_AUTOPSY_AND_FINAL_PROBES.md) | Official run `51194736325` on `5fa7a37`: score 19,000, conformance PASS, hold p95/p99 26/54 ms; server-log autopsy of the convergence peak; v3 `37d1723` comparison; and the final local probes (microbundle, Morton cell order), both NO-WIN and not kept. |
| [`archive/`](archive/) | Archived rejected/reopened candidate READMEs, the durable rebench verdict JSONs (`archive/verdicts/`), and the official `5fa7a37` artifact copy (`archive/official-51194736325/`). Evidence is kept here before a branch is deleted. |

## Reading order

1. `00_CAMPAIGN_SYNTHESIS.md` for the decisions and the current state.
2. `03_BENCHMARK_AND_METHOD_AUDIT.md` before trusting any local number.
3. `01_UPSTREAM_TOP_PR_AUDIT.md` for the official competitive picture.
4. `04_IMPLEMENTATION_IDEAS.md` for what to try next.
5. `02_EXTERNAL_PERFORMANCE_STANDARDS.md` when a design needs external grounding.
6. `05_BRANCH_AND_FEATURE_INVENTORY.md` when cleaning up or resuming a branch.

## Evidence note

The raw benchmark artifacts cited by these reports live under
`/tmp/opencode/rebench/` (verdict JSONs, run JSONs, gate logs). That location is
ephemeral. The synthesis's protocol rules require the verdict JSONs, a one-page
README and CSV rows to be copied into the repository before a branch is deleted
or a result is used for a promotion decision. Numbers in these reports are always
cited to a verdict file, a report section or an upstream PR comment; nothing is
invented.

Snapshot date: 2026-12-22. Branch: `research/performance-campaign`.
