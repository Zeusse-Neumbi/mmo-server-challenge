#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
# --senders 2: dedicated threads do the sendmmsg kernel work off the fan-out
# critical path (measured -20% fan-out locally, exp 0009). Ports stay 16:
# fewer IO threads concentrate handshake bursts and drop connections.
exec ./target/release/tide-server --port "${PORT:-7000}" --ports 16 --senders 2 --transport udp --terrain "$PWD/terrain.txt"
