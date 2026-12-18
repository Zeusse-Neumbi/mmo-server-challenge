# PR-Agent shadow reviewer

`PR-Agent` is an open-source, bring-your-own-key pull-request reviewer (MIT).
This repository runs it in **shadow mode** alongside CodeRabbit to measure
quality and noise before changing the review policy.

- Workflow: `.github/workflows/pr-agent.yml`
- Repo settings: `.pr_agent.toml`
- Version: `The-PR-Agent/pr-agent` `v0.51.0`, digest-pinned in the workflow.
- Shadow guarantees: not a required check, comments only (no approve / request
  changes / push), skipped cleanly when no provider credential is configured,
  and `continue-on-error` so a model/API failure cannot block the project.

## Enable it

1. Add one repository secret under **Settings → Secrets and variables →
   Actions**:

   | Provider | Secret | Example `PR_AGENT_MODEL` |
   | --- | --- | --- |
   | OpenRouter (default) | `OPENROUTER_API_KEY` | `openrouter/openai/gpt-6.2-sol` |
   | OpenCode Go | `OPENCODE_API_KEY` | `opencode_go/glm-5.3-flash` |
   | Anthropic | `ANTHROPIC_API_KEY` | `anthropic/claude-sonnet-5-5` |
   | OpenAI | `OPENAI_API_KEY` | `openai/gpt-6.1-sol` |
   | Google AI Studio | `GEMINI_API_KEY` | `gemini/gemini-3.8-flash` |

2. Optionally set repository variables under **Settings → Secrets and
   variables → Actions → Variables**:

   - `PR_AGENT_MODEL` — overrides the default
     `openrouter/openai/gpt-6.2-sol`.
   - `PR_AGENT_FALLBACK_MODELS` — JSON list, default `[]`.
   - `PR_AGENT_REASONING_EFFORT` — default `high` (the benchmark showed a
     large recall gain over the model default).
   - `PR_AGENT_MODEL_MAX_TOKENS` — context budget, default `200000`; also
     avoids a slow OpenRouter metadata lookup that can time out in CI.

   If unset, the default OpenRouter model is used. The
   preflight step checks that the matching secret exists; without it the job
   exits green with a notice and makes no model calls.

3. That is all. PR-Agent runs on new/updated PRs and on `/` commands from
   owners, members, and collaborators.

To pause shadow reviews, remove the provider secret (or disable the workflow).

## Behavior

- PR events: `opened`, `reopened`, `ready_for_review`, `synchronize`
  (draft PRs are skipped; non-draft PRs run `/describe` and `/review`, and
  pushes run `/describe` and `/review`). `skip_unchanged_diff = true` avoids
  duplicate model calls for unchanged diffs.
- Comment commands: `/review`, `/describe`, `/ask`, `/improve`, `/help`.
  Only comments from `OWNER`, `MEMBER`, or `COLLABORATOR` are accepted, and
  only comments starting with `/` trigger the job.
- `/describe` publishes a persistent comment, never overwrites the PR body.
- Repo-specific guidance lives in `.pr_agent.toml` (`extra_instructions`,
  `CONTRIBUTING.md` and `ARCHITECTURE.md` as repo context, inline findings
  with committable suggestions, persistent finding state).
- Run details and estimated API cost are included in comments so shadow runs
  can be compared with CodeRabbit.

## Security / fork PRs

The workflow uses `pull_request_target` so fork PRs can be reviewed with
repository secrets. PR-Agent fetches the diff and metadata through the GitHub
API; the workflow never checks out or runs PR code. Do **not** add
`actions/checkout`, build/test steps, or any PR-controlled execution to this
workflow. Comment commands are limited to trusted author associations.

The workflow asks for only `contents: read`, `issues: write`, and
`pull-requests: write`. `GITHUB_TOKEN` is scoped to PR comments through
PR-Agent's API calls; no write-scoped checkout credentials are created.

Provider credentials are exposed only to the PR-Agent container. The model can
read PR content and repo context through PR-Agent prompts, so treat PR text as
untrusted and never put secrets in PR descriptions, commit messages, or files.

## Tuning

Edit `.pr_agent.toml` (loaded from `main` by PR-Agent, so PRs cannot change
their own reviewer settings) and/or the repository variables. Useful knobs:

- `[config] repo_context_files`, `repo_context_max_lines`
- `[config] skip_unchanged_diff`, `persistent_inline_comments`
- `[pr_reviewer] min_finding_confidence`, `num_max_findings`
- `[pr_reviewer] extra_instructions`
- `[pr_description] publish_description_as_comment`
- `[pr_code_suggestions] committable_code_suggestions`

The full reference is the upstream
[configuration.toml](https://github.com/The-PR-Agent/pr-agent/blob/v0.51.0/pr_agent/settings/configuration.toml).
Keep this file minimal; do not copy the whole upstream config.

## Evaluation against CodeRabbit

Public benchmarks do not include a direct head-to-head between open-source
PR-Agent and CodeRabbit, so quality is evaluated locally on this repo:

1. Select already-reviewed historical PRs and freeze the commit CodeRabbit
   reviewed (base + head).
2. Run PR-Agent `v0.51.0` via its `plain-diff` CLI mode with the repo config
   (`--diff-file`, `--json-output`) and no GitHub posting. The JSON output
   includes parsed findings and token usage.
3. Compare findings with CodeRabbit threads at the same commit and adjudicate:
   actionable bugs caught / missed, false positives on clean changes,
   severity agreement, runtime, and model cost.
4. Keep CodeRabbit as the active review policy until shadow evidence supports
   any change.

The initial benchmark on three frozen CodeRabbit-reviewed PRs
([#60](https://github.com/Zeusse-Neumbi/mmo-server-challenge/pull/60),
[#61](https://github.com/Zeusse-Neumbi/mmo-server-challenge/pull/61),
[#62](https://github.com/Zeusse-Neumbi/mmo-server-challenge/pull/62)) found
that default Claude Sonnet 5.5 matched 2/6 CodeRabbit major findings, while
GPT-6.2 Sol with high reasoning and repository context matched 4/6 at similar
noise volume. PR-Agent also surfaced additional likely-valid issues CodeRabbit
did not comment on. It still missed 2/6 known majors (including a cross-file
Packer buffer bug in unchanged `pack.rs`), so it is **not a proven
CodeRabbit replacement** and remains shadow-only.

See [`docs/PR_AGENT_BENCHMARK.md`](PR_AGENT_BENCHMARK.md) for the dataset,
method, per-PR evidence, raw outputs, costs, and limitations.

Benchmark artifacts are kept outside historical PR threads and do not modify
existing PRs.
