# PR-Agent vs CodeRabbit benchmark (pilot)

This is a small, reproducible pilot comparing open-source PR-Agent
`v0.51.0` against existing CodeRabbit findings on already-reviewed PRs.

## Result in one paragraph

PR-Agent is a useful **complement**, but this pilot does **not** establish
CodeRabbit parity. With the tuned configuration (`openai/gpt-6.2-sol`,
`reasoning_effort=high`, and repository rules context) PR-Agent matched **4 of
6 known CodeRabbit major findings** and produced **12 findings** across three
PRs, compared with **9** CodeRabbit findings. It missed two known majors,
including a cross-file Packer bug that required inspecting unchanged code,
and matched none of the three CodeRabbit minor/evidence findings. Several
additional PR-Agent findings appear to be real bugs CodeRabbit did not
comment on. Default Claude Sonnet 5.5 matched 2 of 6 majors with repository
context. Costs were roughly **$0.05–$0.11 per review** and wall time
**29–59 seconds** locally.

CodeRabbit remains the primary review gate; PR-Agent stays shadow-only.

## Frozen dataset

The PRs were later fixed in follow-up commits, so the benchmark freezes the
pre-fix commit that CodeRabbit reviewed in round 1. CodeRabbit comments were
taken from the PR review threads at those commits and filtered to substantive
inline findings (excluding "analysis chain" and duplicate comments).

| PR | Frozen base | Frozen head | CodeRabbit round-1 findings |
| --- | --- | --- | --- |
| [#60](https://github.com/Zeusse-Neumbi/mmo-server-challenge/pull/60) | `2a55b82` | `9407c9bd` | Major: recycled buffer not cleared before `Packer::new` (`bench_tx/main.rs:150`, needs unchanged `pack.rs`). Minor: peak-20k CSV rows duplicate 22k rows (`README.md:70`). |
| [#61](https://github.com/Zeusse-Neumbi/mmo-server-challenge/pull/61) | `2a55b82` | `16caecb1` | Major: CV gate failed (14.64% / 9.24% vs <5%) yet verdict recorded `kept` (`README.md:172`). Minor: example tests are not run by `cargo test --release` (`README.md:186`). |
| [#62](https://github.com/Zeusse-Neumbi/mmo-server-challenge/pull/62) | `bb4ed95` | `0026f9c0` | 4 Major: stale JSON reuse in `cpu_ab.sh:79`; incomplete selected CV metric (`cpu_verdict.py:169`); partial guard data disables guard (`:173`); partial drift metric skips gate (`:203`). Minor: zero-baseline drift returns `None` (`:211`). |

Total CodeRabbit baseline: **6 major + 3 minor = 9 findings**.

## Method

- PR-Agent CLI image pinned at `pragent/pr-agent@sha256:efc0620032694a336ab3d66720fed59507f5098c0a403244e200b1d976538007`
  (`v0.51.0`).
- Plain-diff mode (`--diff-file`, `--json-output`, no GitHub writes), run from
  a checkout of each frozen head so changed files are available as context.
- PR title passed as context; PR description omitted (current descriptions
  were edited after review and could leak fixes).
- Repository config based on `.pr_agent.toml`. Plain-diff does not support
  `repo_context_files`, so the "emulated" runs append `CONTRIBUTING.md` and
  `ARCHITECTURE.md` to `extra_instructions` to approximate the GitHub Action's
  repository-context loading.
- Models: `openrouter/anthropic/claude-sonnet-5.5` (PR-Agent defaults:
  reasoning `medium`, no adaptive thinking) and
  `openrouter/openai/gpt-6.2-sol` (`reasoning_effort=high`).
- `CONFIG__CUSTOM_MODEL_MAX_TOKENS=200000` avoided OpenRouter metadata-lookup
  timeouts. One transient context-prep timeout was retried; successful run is
  reported.
- Cost estimated from token usage at OpenRouter list prices ($2/M input,
  $10/M output). Wall time is local Docker run time including startup and
  model time, excluding GitHub Actions queueing.

## Results

| Config | Repo context | Findings | CodeRabbit majors matched | CodeRabbit minors matched | Avg wall time | Avg est. cost |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Claude Sonnet 5.5 (defaults) | none | 1 | 1 / 6 | 0 / 3 | 43 s | $0.090 |
| Claude Sonnet 5.5 (defaults) | emulated | 3 | 2 / 6 | 0 / 3 | 45 s | $0.110 |
| OpenAI GPT-6.2 Sol | emulated | 12 | **4 / 6** | 0 / 3 | 45 s | **$0.056** |

Per-finding recall:

| PR | CodeRabbit finding | Severity | Sonnet, no ctx | Sonnet, ctx | GPT-6.2 high, ctx |
| --- | --- | --- | --- | --- | --- |
| #60 | Recycled buffer not cleared before `Packer::new` | Major | missed | missed | missed |
| #60 | Peak-20k CSV rows duplicate 22k rows | Minor | missed | missed | missed |
| #61 | CV gate failed but recorded `kept` | Major | missed | matched | matched |
| #61 | Example tests not run by `cargo test --release` | Minor | missed | missed | missed |
| #62 | Stale JSON files reused across runs | Major | matched | matched | matched |
| #62 | Incomplete selected CV metric still passes | Major | missed | missed | missed |
| #62 | Partial default guard data disables guard | Major | missed | missed | matched |
| #62 | Partial drift metric skips gate | Major | missed | missed | matched |
| #62 | Zero-baseline drift returns `None` | Minor | missed | missed | missed |

One GPT-6.2 Sol finding ("Skipped Gates") covered both the partial-guard and
partial-drift CodeRabbit majors. The other matched GPT findings were "Failed
Gate" (#61) and "Stale Results" (#62), so three PR-Agent findings matched four
CodeRabbit major comments.

### Unmatched PR-Agent findings

GPT-6.2 Sol with context raised nine findings with no CodeRabbit counterpart:

- #60: `Batch Allocation`, `Invalid Runs`, `Production Instrumentation`,
  `Skewed Traffic`.
- #61: `Hotspot Rollover`.
- #62: `Failed Runs`, `Marginal Wins`, `Nonfinite Thresholds`,
  `Dry-Run Execution`.

Unmatched is not the same as false positive. Spot checks confirmed several
are real defects CodeRabbit did not report:

- #60 `Skewed Traffic`: `record_plan` reuses the same hash for `h % 1000` and
  `h % span`, so the hotspot bucket produces only 1050–1099 records instead of
  the documented 600–1099.
- #60 `Batch Allocation`: `send_packed_batch` allocates a fresh `Vec<Out>`
  inside every measured call.
- #62 `Nonfinite Thresholds`: `--min-improvement-pct` accepts `NaN` and the
  `<` comparison never rejects it.

Sonnet with context also raised one unmatched finding (#60 "Experiment
numbering conflict" in the experiment reservation note). Sonnet without
context added no extra findings.

## Interpretation

1. **Model choice matters more than expected.** Default Sonnet 5.5 is quiet
   but missed most known majors; GPT-6.2 Sol with high reasoning materially
   improved recall at slightly lower cost and similar wall time.
2. **Repository context matters for policy/evidence checks.** Emulating
   `CONTRIBUTING.md` + `ARCHITECTURE.md` improved Sonnet's known-major recall
   from 1/6 to 2/6 and helped both models catch the CV-gate violation.
3. **PR-Agent has a real context gap.** CodeRabbit's #60 major required
   reading unchanged `crates/server/src/udp/pack.rs` to see that
   `Packer::new` appends without clearing. Plain-diff PR-Agent only sees
   changed files and repository instruction files; neither model caught it.
   CodeRabbit also caught all three minor/evidence findings; PR-Agent matched
   none.
4. **The two reviewers find different bugs.** GPT-6.2 Sol found several
   plausible real defects CodeRabbit did not report, including in the same
   PRs. Running both in shadow may increase combined coverage even though
   PR-Agent alone is not yet CodeRabbit-equivalent.
5. **Not enough evidence to replace CodeRabbit.** Three PRs, one run per
   config, and CodeRabbit comments as a non-exhaustive ground truth. There is
   no statistically meaningful precision comparison here.

## Recommendations

- Keep the shadow workflow default at `openrouter/openai/gpt-6.2-sol`,
  `reasoning_effort=high`, with `CONTRIBUTING.md` and `ARCHITECTURE.md` as
  repo context.
- Keep CodeRabbit as the required review policy. Use PR-Agent shadow comments
  to measure overlap on new PRs and collect more cases before any promotion.
- For an app intended to exceed CodeRabbit, the main missing capabilities
  identified here are: full-repository retrieval/exploration (including
  unchanged files), deterministic policy/evidence checks, and explicit
  multi-round finding tracking.
- Note: while this pilot ran, CodeRabbit skipped automatic review on PR #77
  because the repository currently receives no automatic reviews under its
  free OSS limits (<10 stars). That is a CodeRabbit account limit and does not
  affect the historical ground truth above.

## Raw evidence

- `docs/pr-agent-benchmark/summary.csv` — per-run metrics.
- `docs/pr-agent-benchmark/raw/` — PR-Agent JSON and Markdown outputs for the
  nine runs in the primary table.

Reproduce by checking out each frozen head in a worktree, generating
`git diff <base> <head>`, and running:

```bash
docker run --rm -e OPENROUTER__KEY -e CONFIG__MODEL=... \
  -e CONFIG__REASONING_EFFORT=high -e CONFIG__CUSTOM_MODEL_MAX_TOKENS=200000 \
  -e LITELLM__ADD_SESSION_ID_TO_REQUESTS=true \
  -v "$PWD:/bench" -w /bench/wt \
  --entrypoint /bin/sh \
  pragent/pr-agent@sha256:efc0620032694a336ab3d66720fed59507f5098c0a403244e200b1d976538007 \
  -c 'exec python /app/pr_agent/cli.py --diff-file /bench/pr.diff \
      --json-output /bench/out/review.json --output /bench/out/review.md \
      --extra_config_url /bench/config.toml review \
      --plain_diff.title="<PR title>"'
```

The workflow file does not run this benchmark; historical PRs are never
modified.
