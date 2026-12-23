#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
exec env TIDE_TX_BATCH=128 TIDE_TXQ_DEPTH=512 ./target/release/tide-server --port "${PORT:-7000}" --ports 16 --transport udp --tx-mode sender --senders 8 --terrain "$PWD/terrain.txt"
