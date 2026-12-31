#!/usr/bin/env bash
# Local dev: build, then run the server, the browser bridge and some background bots.
# Default gameplay is Tides of Titans (TIDE_GAMEPLAY=titans): the bridge serves the
# playable slice at /playable/ and the legacy Archipelago client at /. Roll back to the
# legacy Tidepool extension game with a single env flag: GAMEPLAY=tidepool ./scripts/dev.sh
#   ./scripts/dev.sh                 # titans + 150 bots
#   BOTS=0 ./scripts/dev.sh          # just you
#   TRANSPORT=tcp ./scripts/dev.sh   # the same game over TCP (default: udp, like official runs)
#   GAMEPLAY=tidepool ./scripts/dev.sh # single-flag rollback: legacy web client only
# Type /cash in chat for $10,000 (DEV_CHEATS=1, local only).
# Ports: macOS uses 7000 for AirPlay, so local runs use 7100-7115.
set -euo pipefail
cd "$(dirname "$0")/.."
PORT=${PORT:-7100}
SEED=${HOTSPOT_SEED:-$RANDOM}
T=${TRANSPORT:-udp}
BOTS=${BOTS:-150}
GAMEPLAY=${GAMEPLAY:-titans}
case "$GAMEPLAY" in
  tidepool|titans) ;;
  *) echo "GAMEPLAY must be 'tidepool' or 'titans' (got: '$GAMEPLAY')" >&2; exit 2 ;;
esac
cargo build --release -p tide-server -p tide-bot -p tide-bridge
mkdir -p results
trap 'kill 0' EXIT
DEV_CHEATS=1 HOTSPOT_SEED=$SEED TIDE_GAMEPLAY="$GAMEPLAY" ./target/release/tide-server --port "$PORT" --transport "$T" --terrain data/archipelago_terrain.txt > results/server.log 2>&1 &
sleep 0.5
if [ "$GAMEPLAY" = "titans" ]; then
  TIDE_SERVER=127.0.0.1:$PORT ./target/release/tide-bridge --listen 127.0.0.1:${WEB_PORT:-8090} --transport "$T" --playable design/playable &
else
  TIDE_SERVER=127.0.0.1:$PORT ./target/release/tide-bridge --listen 127.0.0.1:${WEB_PORT:-8090} --transport "$T" &
fi
if [ "$BOTS" -gt 0 ]; then
  ./target/release/tide-bot --port "$PORT" --seed "$SEED" --terrain data/archipelago_terrain.txt --threads 2 --transport "$T" --mode hold --warmup instant --count "$BOTS" --secs 86400 > results/bots.log 2>&1 &
fi
if [ "$GAMEPLAY" = "titans" ]; then
  echo "open http://127.0.0.1:${WEB_PORT:-8090}/playable/  (legacy: http://127.0.0.1:${WEB_PORT:-8090}/  server log: results/server.log)"
else
  echo "open http://127.0.0.1:${WEB_PORT:-8090}  (server log: results/server.log)"
fi
wait
