# Step 05 — Submission Packaging, PR #13 Update & Official Benchmark Runbook

## Objective

Package Openwater v3 cleanly inside `submissions/openwater-zeusse-neumbi/`, update PR #13 with zero diff leakage outside the submission folder, confirm green GitHub Actions CI, analyze the official AWS `c6in.2xlarge` benchmark artifacts systematically, and execute at most one high-signal final polish pass before the **December 26, 2026** deadline (with a clean rollback path at all times).

---

## Phase 5.1 — Self-Contained Submission Sync & Audit

Verify every file in `submissions/openwater-zeusse-neumbi/` matches the submission contract (`README.md` → *How to Submit*):

| File / Dir | Checklist |
|---|---|
| `install.sh` | Runs as `root` on clean Ubuntu 24.04; uses `apt-get install -y -qq --no-install-recommends`; installs Rust toolchain into `/usr/local/rustup` + `/usr/local/cargo` with wrappers in `/usr/local/bin/{cargo,rustc,rustup}`; pin stable toolchain or verified version if desired; `chmod +x`. |
| `build.sh` | Runs non-root; `RUSTFLAGS="${RUSTFLAGS:-} -C target-cpu=native" cargo build --release --locked -p tide-server`; completes < 10 min; `chmod +x`. |
| `run.sh` | Runs non-root in foreground (`exec ./target/release/tide-server --port "${PORT:-7000}" --ports 16 --transport udp --terrain "$PWD/terrain.txt"` — **NO `--senders 2`!**); `chmod +x`. |
| `setup.sh` | Runs as `root` after `ops/tune-linux.sh`; **`sysctl` ONLY** (128 MiB buffers, `netdev_max_backlog=250000`, `netdev_budget=1200`, `udp_mem`, ENA `mq` untouched); `chmod +x`. |
| `terrain.txt` | Final validated Archipelago + 9 Reef Atolls map (`free 3`, `hotspot 2`, 0% blocked). |
| `data/` | `core.json` (unchanged from frozen v1!), `game_data.json`, and `terrain.txt` (byte-identical copy of `../terrain.txt` so `tide-bridge` serves it at `/data/terrain.txt`!). Remove unused `data/tidepool_terrain.txt` if superseded (check no tests/code reference it!). |
| `crates/` | Self-contained copies of `common/`, `server/`, `bridge/` (no `../` paths pointing outside `submissions/openwater-zeusse-neumbi/`); `Cargo.toml` + `Cargo.lock` synced and `--locked` tested. |
| `web/` | Updated Archipelago browser client (`index.html`, `app.js`, `terrain.js`, `sim.js`, `fish.js`, `style.css`), zero broken links, zero external CDN dependencies. |
| `.gitignore` | Ignores `target/`, `*.log`, `results/`. |
| `README.md` | Accurate, concise overview of **Openwater v3 (Archipelago Reef Fishing MMO)**: gameplay & controls, stack, architecture summary (true zero-set `prev4` AOI, dirty-cell grid with contiguous records, spatial-order cell-classified direct GSO packing, 2-thread `recvmmsg` RX, Archipelago 9-reef terrain), local A/B evidence (clearly labeled local vs official), and build/run instructions. |

### Hygiene checks before committing
```bash
# 1. Remove any local build artifacts inside submission
rm -rf submissions/openwater-zeusse-neumbi/target

# 2. Verify NO binary / oversized files exist
find submissions/openwater-zeusse-neumbi -type f -size +1M

# 3. Verify core.json is byte-identical to root frozen contract
cmp -s data/core.json submissions/openwater-zeusse-neumbi/data/core.json

# 4. Verify terrain.txt == data/terrain.txt
cmp -s submissions/openwater-zeusse-neumbi/terrain.txt submissions/openwater-zeusse-neumbi/data/terrain.txt

# 5. Verify executable bits on scripts
ls -l submissions/openwater-zeusse-neumbi/*.sh
```

---

## Phase 5.2 — Clean PR #13 Worktree & Push Procedure

**Never push from the dirty research worktree!** Always prepare the PR commit in an isolated temporary worktree so `research/` and root `crates/` edits can never leak into PR #13.

### Exact git steps
1. Ensure remote refs are current:
   ```bash
   git fetch origin
   # Verify upstream and fork remotes (check `git remote -v` first!)
   ```
2. Record the fallback commit SHA currently on PR #13 (`d01b7f5` or whichever commit holds the best official score so far) in `research/SESSION.md` BEFORE pushing.
3. Create an isolated worktree on the PR branch (`submission/openwater-zeusse-neumbi`) under `/tmp/opencode/pr13-v3`:
   ```bash
   git worktree add /tmp/opencode/pr13-v3 <fork-remote>/submission/openwater-zeusse-neumbi
   # Or checkout the existing branch inside the worktree
   ```
4. Replace ONLY `submissions/openwater-zeusse-neumbi/` inside `/tmp/opencode/pr13-v3` with the clean audited folder (excluding `target/`):
   ```bash
   rm -rf /tmp/opencode/pr13-v3/submissions/openwater-zeusse-neumbi
   rsync -a --exclude='target' submissions/openwater-zeusse-neumbi/ /tmp/opencode/pr13-v3/submissions/openwater-zeusse-neumbi/
   ```
5. **Strict PR diff check (MANDATORY before push):**
   ```bash
   cd /tmp/opencode/pr13-v3
   git status --short
   git diff --name-only <upstream-remote>/main...HEAD
   # MUST list ONLY paths matching ^submissions/openwater-zeusse-neumbi/ !
   ```
6. Commit with a clear message summarizing v3 architecture + Archipelago game, push to the fork branch backing PR #13, and remove `/tmp/opencode/pr13-v3`:
   ```bash
   git add submissions/openwater-zeusse-neumbi
   git commit -m "Openwater v3: true zero-set prev4 AOI, direct GSO packing, Archipelago 9-reef fishing MMO"
   git push <fork-remote> HEAD:submission/openwater-zeusse-neumbi
   cd /home/nkz/Projects/mmo-server-challenge
   git worktree remove /tmp/opencode/pr13-v3
   ```

---

## Phase 5.3 — CI Confirmation & Official Benchmark Request

1. Watch GitHub Actions on PR #13 until **both jobs pass**:
   - `Core tests & Tidepool conformance` — PASS
   - `Submission conformance check` (clean `ubuntu:24.04` container) — PASS
2. Only after **both** jobs are green, post one concise, respectful comment on PR #13 tagging `@arjaythedev`:
   - State commit SHA, v3 headline changes (true zero-set `prev4` AOI, single-copy GSO packing, 2-thread RX, Archipelago 9-reef fishing MMO with updated browser client, 100% bot-identical path).
   - Confirm clean-container 25/25 conformance + multi-seed chase-rule hold + browser E2E passed.
   - Request a `benchmark` label when convenient.
   - **Etiquette:** Do not spam multiple comments; wait patiently for the maintainer's batch.

---

## Phase 5.4 — Official AWS Benchmark Artifact Autopsy Runbook

Once GitHub Actions posts the official score comment on PR #13, **download and inspect the run artifact** before making any further changes!

### Exact diagnostic table to extract from the official run artifact
1. **Overall score & ramp vs hold gap:**
   - Ramp best step vs confirmed 5-minute hold score, tick `p95`/`p99`, `bytes/player/s`, `visibility %`.
2. **NIC / ENA counters (`ethtool -S` in artifact):**
   - `bw_out_allowance_exceeded`
   - `pps_allowance_exceeded`
   - `conntrack_allowance_exceeded`
   - `linklocal_allowance_exceeded`
3. **Server log (`server.log`) at the failing hold step (and passing hold step):**
   - Mean & **max** `avg sim`, `grid`, `fanout`, `worst`, `late` ticks/5 s
   - Mean & **peak** `out MB/s` and `B/player/s` during hotspot-jump transit minutes vs steady minutes
   - `slow-kicks` and `udp-tx-drops`
4. **Bot failure reasons (`bot.json` / comment table):**
   - Tick `p95` vs `p99` spike, `input latency`, `missed ticks`, `dropped connections`, `USE late`, or `chase` %.

### Decision Matrix for Final Pre-Dec-26 Pass (Dec 22–25)

| Official failure signature | Root cause | Next action |
|---|---|---|
| **Score ≥ 20,000, `bw_out_allowance_exceeded > 0`, `fanout < 30 ms`** | Hit the physical 12.5 Gbps AWS NIC wall (same as Hell Casino 22k / DOORBUSTER 20k) | **Celebrate — Top 5 territory!** Only polish the browser client UX/art for the Fun Round vote (zero risk to hot path) or tiny density tweak (e.g., spawn clearance / `S=5` vs `S=7` reef size if < 22k). |
| **Score 16,000–19,500, ENA clean (`0`), `fanout` spikes > 45 ms on jump minutes** | Still CPU-bound in `PARTIAL_PERIMETER` transit scans or kernel TX | Enable **Phase 2.6 AVX-512F non-FMA perimeter SIMD** (verified on Step 01 `bench_fanout` first!) and/or tune `flush_batch` (`32` vs `64` vs `128`) and LPT chunking. |
| **`udp-tx-drops > 0` or `bw_out_allowance_exceeded` at < 1.3 GB/s** | Microburst shaping on ENA | Verify `setup.sh` sysctls applied (`wmem_max=128M`, `mq` preserved), check `flush_batch` (avoid giant single-burst flushes; try `32` or `64`), ensure per-port balanced survey phase (`(port_conn_idx & 3)`). |
| **`missed ticks` / `input latency` while `fanout < 25 ms`** | RX thread saturation or lock stall | Check `rx` thread count (`2` → `4` RX threads with `recvmmsg(256)`), check `s.st` lock scope, verify `SO_RCVBUF` size. |
| **Chase rule < 50% on a random seed** | Reef placement or warmup edge case | Inspect the failing seed with `HotspotPath` + `run.sh --preset chase-hold`; adjust reef square size/origins to guarantee 0% bad paths. |
| **Any regression below best proven score with < 48 h to deadline (Dec 24–25)** | Unproven late change | **Execute rollback immediately** to the highest-scoring green commit SHA recorded in `research/SESSION.md`! |

---

## Phase 5.5 — Rollback & Deadline Safety Protocol

- **Deadline:** December 26, 2026 (freeze final code changes by **December 24** so maintainer benchmark turnaround + CI has 48 hours of buffer).
- **Best-score tracking:** After every official benchmark run, record `(commit SHA, official score, tick p99, B/p/s, failure mode)` at the top of `research/SESSION.md`.
- **Rollback command** (if a late commit regresses or breaks CI near the deadline):
  ```bash
  git worktree add /tmp/opencode/pr13-revert <fork-remote>/submission/openwater-zeusse-neumbi \
    && cd /tmp/opencode/pr13-revert \
    && git reset --hard <BEST_PROVEN_SHA> \
    && git push --force-with-lease <fork-remote> HEAD:submission/openwater-zeusse-neumbi
  ```
  Recovery: if the push fails after the worktree was created, the worktree
  stays registered and re-running `worktree add` will fail (chain stops).
  Always address it explicitly — never a bare `git reset` from another
  checkout: verify with `git -C /tmp/opencode/pr13-revert status`, then
  resume with `git -C /tmp/opencode/pr13-revert reset --hard <BEST_PROVEN_SHA>`
  and an explicit-lease push. Capture the expected remote tip SHA *before*
  the first attempt (e.g. the SHA currently backing PR #13) and use exactly
  that SHA in the lease — never a bare `--force-with-lease`, whose tracking
  ref a background fetch could have moved: `git -C /tmp/opencode/pr13-revert push --force-with-lease=refs/heads/submission/openwater-zeusse-neumbi:<captured-sha> <fork-remote> HEAD:submission/openwater-zeusse-neumbi`.
  If the lease is rejected (remote advanced), first `git -C /tmp/opencode/pr13-revert fetch <fork-remote>`,
  inspect the new remote tip, confirm overwriting it is intended, then retry
  with an explicit lease naming that newly inspected SHA.
  To restart instead: `cd` back to the original checkout first (removing the
  worktree you are standing in fails), then `git worktree remove /tmp/opencode/pr13-revert`
  and re-run the whole chain. Never reset a pre-existing unrelated worktree.
- **Final pre-deadline check (Dec 25):** Confirm PR #13 has:
  1. Both CI checks green on `HEAD`,
  2. Only `submissions/openwater-zeusse-neumbi/` in the PR diff,
  3. An official benchmark score posted for `HEAD` (never leave an unbenchmarked commit sitting at `HEAD` past Dec 26!).
