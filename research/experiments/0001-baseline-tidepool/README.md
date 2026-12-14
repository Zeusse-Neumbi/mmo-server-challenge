# 0001 — baseline-tidepool

**Status:** running
**Source:** stock repo @ 39fd6b0 (Tidepool as shipped)
**Bottleneck:** B1+B7 (reference points for all later A/Bs)

## Hypothesis
Stock Tidepool on this 4-vCPU laptop (2 cores server / 2 cores bot, loopback) is
fan-out-bound at 1,500–2,000 bots: server fanout phase dominates sim+grid by >10×,
and tick jitter fails before the bot-side causes a void.

## Independent variable
None (control). Stock code, default flags, Tidepool terrain, beach spawns.

## Held constant
Seeds 42/12345; `--mode hold --warmup instant`; threads=2 bot shards.

## Acceptance criteria
A run counts as a usable baseline iff bot JSON `valid=true` (or a clean FAIL with
server-phase attribution) and ≥3 server stats samples exist.

## Results
See `research/runs/0001-baseline-tidepool/*` and `results.csv` rows `exp=0001`.

## Results
- hold 1,500×45 s: **pass**, fanout 5.2 ms, 7.7 KB/p/s (after fixing a harness
  bug where the bot wasn't passed `--terrain`; that invalid run is kept in
  `results.csv` as `baseline-hold1500`).
- ramp (500/500/30s): **score 4,500**, fan-out 33.9 ms at the failing steps.

## Verdict
Baseline established. Local ceiling 4,500 (ramp) is the control for 0008.
