# Step 04 — Validation, Soak, E2E & Clean CI Replica Plan

## Objective

Prove with **hard, repeatable evidence** that the finished Openwater v3 server + Archipelago map + browser client will:
1. Pass every automated conformance check in GitHub Actions CI on the first push,
2. Pass every official AWS `c6in.2xlarge` hold rule (including rules NOT checked by `--mode check`, such as the **50% chase rule**, **INFO-before-STATE**, **LEAVE timing**, **malformed-frame disconnect**, and **no bot special-casing**),
3. Stay well inside both the **50 ms CPU budget** and the **12.5 Gbps NIC budget** at `20,000–22,000` players,
4. Deliver a genuinely fun, bug-free browser experience through `crates/bridge`.

Execute Gates 4.1 through 4.7 in order. Do **not** proceed to Step 05 until every single gate is green.

---

## Gate 4.1 — Unit Tests, O(N²) Visibility Oracle & Malformed-Frame Audit

Run inside the submission workspace (`submissions/openwater-zeusse-neumbi/`):

```bash
cargo test --release
```

Verify the test suite explicitly covers and passes ALL of:
1. **O(N²) Zero-Set `prev4` Visibility Oracle** (from Step 02 Phase 2.3):
   - 400 players, dense 600×600 box, 60+ ticks, 5% per-tick churn + immediate slot reuse.
   - Asserts **0** over-sharing (`d > 150.001`), **0** missed near (`<= 50`), **0** missed far (`<= 150` over 4 ticks), **0** `STATE`-before-`INFO`, **0** missing `LEAVE` (within 4 ticks of exit or disconnect), **0** duplicate `INFO` while continuously visible.
2. **Protocol & Malformed-Frame Disconnect Tests** (`docs/PROTOCOL.md:16`, audited in review because bots never send bad frames!):
   - Unknown core opcode `< 0xA0` (e.g. `0x05`, `0x7F`) → `parse_client` returns `None` → `IoThread::on_datagram` closes session and sends `K_BYE`.
   - Short payload (`C_MOVE` with 8 bytes instead of 12), trailing bytes (`C_USE` with 5 bytes), zero-length frame (`len == 0`), non-finite float (`NaN` / `Inf` in `C_MOVE`) → immediate disconnect.
   - Valid `0xA0–0xFF` unknown extension opcode → silently accepted (`CMsg::Ext`), NOT disconnected.
   - `C_LAYER` check order: disallowed cell AND locked layer (or `layer >= 4`) → `REJECT(0x04, 16)` (map checked first); allowed cell AND locked layer → `REJECT(0x04, 17)`; same layer → silent no-op.
   - `C_USE` cooldown: < 20 ticks → `REJECT(0x03, 15)`; ≥ 20 ticks → `S_RESULT` with exact cumulative `use_total` unaffected by spending `cents`.
3. **Terrain & Hotspot Determinism Tests:**
   - `TerrainMap::parse(include_str!(".../terrain.txt")).unwrap().validate().is_ok()`.
   - `data/terrain.txt` is byte-identical to `terrain.txt`.
   - 1,000-seed `HotspotPath` validation (every jump lands on a cell with bit 1 set).
4. **Fight Sim Parity Test:**
   - `node tools/sim_parity.mjs` matches Rust `tide::sim::replay` bit-for-bit across all 5 fight styles.
5. **Clippy & Warnings Check:**
   - `cargo clippy --release --all-targets` exits cleanly with no suspicious warnings (`dead_code` in hot path, unchecked casts, etc.).

---

## Gate 4.2 — Multi-Seed Conformance Checks (`tide-bot --mode check`)

Official runs draw a random `HOTSPOT_SEED`. Test at least **3 distinct seeds** (`42`, `1337`, `987654321`), full **120 seconds** (`--count 200 --secs 120`, matching CI & official runs — never just 70 s!):

```bash
for SEED in 42 1337 987654321; do
  HOTSPOT_SEED=$SEED PORT=7000 bash submissions/openwater-zeusse-neumbi/run.sh > /tmp/opencode/check-$SEED.log 2>&1 &
  SRV=$!
  for i in $(seq 1 30); do ss -uln | grep -q ':7000 ' && break; sleep 1; done
  ./target/release/tide-bot --port 7000 --seed $SEED --transport udp \
    --terrain submissions/openwater-zeusse-neumbi/terrain.txt \
    --mode check --count 200 --secs 120
  RC=$?
  kill $SRV 2>/dev/null; wait $SRV 2>/dev/null || true
  [ "$RC" -eq 0 ] || { echo "FAILED seed $SEED"; tail -n 50 /tmp/opencode/check-$SEED.log; exit 1; }
done
```

**Pass criteria (all 3 seeds):**
- Every checklist row prints `PASS` (`0` `FAIL`, `0` `NOT RUN`), ending in `CONFORMANT`.
- `visibility` = `100.000%`, `proto_violations` = `0`, `slow-kicks` = `0`, `udp-tx-drops` = `0`.
- `LAYER reject reasons` row has `> 0` probe samples and `0` failures.
- `USE odds within 5σ` has `≥ 1,000` samples and `PASS`.

---

## Gate 4.3 — Multi-Seed Chase-Rule Soak (Official Hold Rule 6)

Remember: `--mode check` does **NOT** test Map Rule 6 (`≥ 50%` of Swarmers within `1.5 × radius` of the hotspot 1 s before every jump). Official holds **fail immediately** if any minute drops below 50%.

Run **2 seeds** (`42`, `567781045` — the exact seed from our v1 official run!) with **180 s holds** (3 full hotspot periods, ramp warmup):

```bash
for SEED in 42 567781045; do
  SEED=$SEED bash research/bench/run.sh --exp 0025 --label "v3-chase-$SEED" \
    --mode hold --count 3000 --secs 180 \
    --terrain submissions/openwater-zeusse-neumbi/terrain.txt
done
```

**Pass criteria:**
- `verdict = pass`, `valid = True`, `bot_slow_loop_pct < 0.5%`.
- Inspect `bot.log`: **every** period's `chasers at the hotspot` / `chase_near` is **≥ 65%** (≥ 15% safety margin above the 50% hard limit).
- Inspect `server.log`: `slow-kicks 0`, `udp-tx-drops 0`, `late 0`, no memory growth (`RSS` flat).

---

## Gate 4.4 — 20k & 22k Synthetic Official-Density Stress + `perf` Gate

Run Step 01's `research/bench/cpu_bench.sh` against the final submission binary (`RUSTFLAGS="-C target-cpu=native"`):

1. `N = 20,000`, `workers = 4`, Archipelago `terrain.txt`, `--scenario mixed --ticks 240` (3 reps)
2. `N = 22,000`, `workers = 4`, Archipelago `terrain.txt`, `--scenario transit --ticks 200` (3 reps)
3. `N = 20,000`, `--features count-allocs`, `--scenario mixed --ticks 100`

**Pass criteria:**
- `N = 20,000` mixed: `total_tick_ms` **p50 < 18 ms, p99 < 25 ms**, `grid_ms < 0.40 ms`.
- `N = 22,000` transit: `total_tick_ms` **p99 < 35 ms**.
- Wire bandwidth projection at `N = 20,000`: **`avg_wire_gbps < 10.5 Gbps`**, **`peak_wire_gbps < 12.0 Gbps`** (headroom under AWS `c6in.2xlarge`'s 12.5 Gbps sustained NIC!).
- Wire bandwidth projection at `N = 22,000`: **`avg_wire_gbps < 12.0 Gbps`**.
- `dgrams_per_player_s < 60` (hard bot limit: `100`) and `bytes_per_player_s < 70,000` (hard bot limit: `100,000`).
- `--features count-allocs`: **`allocs_per_tick < 20`**.
- Peak RSS (`VmHWM`) **< 1.5 GiB** (well inside `c6in.2xlarge`'s 16 GiB RAM).

---

## Gate 4.5 — Local Loopback Full-Stack A/B & Ramp Comparison

Run end-to-end loopback benchmarks comparing **Openwater v3** vs **stock Tidepool** and **Openwater v1/v2**:

1. **ABBA fixed-count hold (`N = 6,000 × 75 s`, 3 reps)** — Openwater v3 vs v2:
   - Must strictly improve `bytes_per_player_s`, bot `tick_p95`, bot `tick_p99`, and bot `input_p95`.
2. **Local ramp (`start 1000, step 1000, step-secs 30, max 10000`)**:
   - Record highest valid passing step (expect bot-generator saturation around 7–9k locally; verify server `fanout ms` and `worst ms` are dramatically lower than v1/v2 at the same player counts!).

---

## Gate 4.6 — Live Browser Client E2E + Fair-Play Source Audit

### 1. Static JS checks
```bash
for f in submissions/openwater-zeusse-neumbi/web/*.js; do
  node --check "$f"
done
```

### 2. Live bridge + background bots smoke test
Start the submission server on port `7100` (with `HOTSPOT_SEED=42`), launch `tide-bridge` serving the submission's `web/` and `data/`, and attach 200 background bots (matching the Fun Round setup!):

```bash
cargo build --release -p tide-bridge -p tide-bot
HOTSPOT_SEED=42 PORT=7100 bash submissions/openwater-zeusse-neumbi/run.sh > /tmp/opencode/e2e-srv.log 2>&1 &
SRV=$!
TIDE_SERVER=127.0.0.1:7100 ./target/release/tide-bridge \
  --listen 127.0.0.1:8090 \
  --web submissions/openwater-zeusse-neumbi/web \
  --data submissions/openwater-zeusse-neumbi/data > /tmp/opencode/e2e-bridge.log 2>&1 &
BRG=$!
./target/release/tide-bot --port 7100 --seed 42 --transport udp \
  --terrain submissions/openwater-zeusse-neumbi/terrain.txt \
  --mode hold --count 200 --secs 180 --warmup instant > /tmp/opencode/e2e-bot.log 2>&1 &
BOT=$!
```

Verify in a real browser (or headless browser via `agent-browser` / `browse` tool) at `http://127.0.0.1:8090`:
- [ ] Page loads cleanly with **0 console errors** and **0 failed HTTP requests** (including `/data/game_data.json`, `/data/core.json`, `/data/terrain.txt`).
- [ ] WebSocket `/ws` connects, `WELCOME` received, player spawns on open sea with visible 9 Reef Atolls on minimap + directional hotspot compass arrow.
- [ ] `WASD` movement works smoothly with zero rubber-banding or terrain desync; other 200 background bots appear as boats sailing toward the frenzy reef!
- [ ] `T` (`USE`) hauls crab trap, shows toast + updates cash immediately; rapid second `T` shows cooldown reject toast.
- [ ] Click / `Space` casts bobber into water → wait → nibble/bite → `Space` hooks → 60 Hz fight bar plays smoothly → catch enters cooler!
- [ ] Sail into a Reef Atoll → press `E` (`LAYER 1`) → anchors and auto-sells cooler! Open shop → buy tackle box → pick card → buy Bay Cruiser (with `DEV_CHEATS=1` or earned cash) → hull updates!
- [ ] `Enter` sends local chat → speech bubble appears over player!
- [ ] Clean up `kill $BOT $BRG $SRV`.

### 3. Fair-Play Self-Audit (line-by-line check before PR!)
Grep `submissions/openwater-zeusse-neumbi/crates/` to confirm:
- Zero checks on client IP, source port, connection order, name pattern (`angler`/bot names), or "has sent extension" opt-in flags.
- Zero `DEV_CHEATS` enabled by default (`run.sh` never sets `DEV_CHEATS=1`).
- Zero kernel bypass (`AF_XDP`, `SOCK_RAW`, `PF_PACKET`, `bpf`, `tc qdisc`).
- `setup.sh` contains **`sysctl` settings ONLY** (no `apt`, no `tc`, no `iptables` if unnecessary, ENA `mq` untouched).

---

## Gate 4.7 — Clean `ubuntu:24.04` Docker CI Replica

Reproduce `.github/workflows/ci.yml` lines 124–194 **byte-for-byte** locally using Docker so GitHub CI cannot surprise you:

```bash
set -euo pipefail
ENTRY="submissions/openwater-zeusse-neumbi"
cp target/release/tide-bot /tmp/opencode/tide-bot

# Ensure no local build artifacts sneak into the container test
rm -rf "$ENTRY/target"

docker rm -f openwater-ci-box >/dev/null 2>&1 || true
docker run -d --name openwater-ci-box --network host --ulimit nofile=1000000:1000000 \
  -v "$PWD:/repo" ubuntu:24.04 sleep infinity
trap 'docker rm -f openwater-ci-box >/dev/null 2>&1 || true' EXIT

docker exec openwater-ci-box bash -c \
  'export DEBIAN_FRONTEND=noninteractive; apt-get update -qq && apt-get install -y -qq --no-install-recommends ca-certificates curl wget git gnupg xz-utils python3 iproute2 procps sudo lsb-release >/dev/null'
docker exec openwater-ci-box useradd -m -u "$(id -u)" -s /bin/bash entrant

# 1. install.sh as root
docker exec -w "/repo/$ENTRY" -e DEBIAN_FRONTEND=noninteractive openwater-ci-box bash ./install.sh

# 2. build.sh as non-root with 10-minute timeout
time docker exec -u entrant -e HOME=/home/entrant -w "/repo/$ENTRY" openwater-ci-box timeout 600 bash ./build.sh
test -f "$ENTRY/web/index.html"

# 3. run.sh as non-root + full 120s conformance check
docker exec -u entrant -e HOME=/home/entrant -e HOTSPOT_SEED=42 -e PORT=7000 \
  -w "/repo/$ENTRY" openwater-ci-box bash ./run.sh > /tmp/opencode/ci-srv.log 2>&1 &
SRV_PID=$!
for i in $(seq 1 30); do ss -uln | grep -q ':7000 ' && break; sleep 1; done

/tmp/opencode/tide-bot --port 7000 --seed 42 --transport udp \
  --terrain "$ENTRY/terrain.txt" --mode check --count 200 --secs 120
```

**Pass criteria:**
- `install.sh` exits 0 without interactive prompts or broken apt mirrors (add `--no-install-recommends` to `apt-get install` in `install.sh`!).
- `build.sh` completes well under 600 s (target < 180 s).
- `run.sh` binds UDP `7000..7015` within 30 s as non-root `entrant`.
- `tide-bot --mode check --count 200 --secs 120` prints **`CONFORMANT`** and exits `0`.
- Remember to remove `$ENTRY/target` after the Docker test so build artifacts are NEVER committed!

---

## Final Exit Gate for Step 04

- [ ] Gates 4.1 through 4.7 are **100% PASS** with logs archived under `research/runs/0025-v3-validation/`.
- [ ] `research/INDEX.md`, `research/SESSION.md`, and `research/results.csv` updated with all Step 04 measurements.
