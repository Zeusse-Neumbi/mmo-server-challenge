# Openwater — Tidepool fork, rebuilt for capacity

A top-down fishing MMO on the frozen v1 core (fork of Tidepool, the reference
entry), with the server fan-out rebuilt from the techniques proven by the
current leaderboard entries (Hell Casino 22k, DOORBUSTER 20k, Ghost Town 18k)
and tuned by controlled local experiments (`research/` in the working repo).

## Terrain: open-west map

Same coastline/zones/boats as Tidepool, one map change: land cells also allow
the free skiff layer (`1` → `3`). The core hotspot (layer 1) can therefore land
anywhere in the west, and the chaser crowd stands over a full 2-D disc instead
of being clipped into the 500u shore strip. Locally this cut bytes/player/s by
~38% at equal load (24.2k → 15.0k B/p/s @5,500 players, ramp warmup).
Bay/offshore progression eastward is unchanged; docks still work.

## Server optimizations (each measured locally, A/B vs stock Tidepool)

| Change | Source pattern | Local effect @5,500 hold |
|---|---|---:|
| Temporal-coherence AOI: full survey every 4th tick/viewer, near-50 scan between | DOORBUSTER/Ghost/Meadow/Hell | fan-out 41.0 → 31.6 ms |
| Exit view at 150u (not 155u) | Hell Casino/Meadow | bytes −4% |
| Counting-sort grid (was parallel key sort + 160k binary searches) | Arena/Meadow/Ghost | neutral @5.5k, O(N) at scale |
| `recvmmsg` batched RX (was 1 syscall/datagram) | Arena/Ghost/DOORBUSTER | neutral locally (loopback), fewer syscalls |
| Uniform whole-map spawns over layer-0-legal cells (was beach strip) | Arena/Meadow/Snow | bytes −15% |
| `-C target-cpu=native` (build == run box) | DOORBUSTER/Ghost/Meadow | — |
| `setup.sh` sysctls: 128 MiB buffer ceilings, `netdev_budget=1200`, udp_mem ×2 | DOORBUSTER/Ghost/ABYSS | NIC-side (official box) |

Local mini-ramp (500-step, 6,000 max, 2 cores server / 2 cores bot):
stock Tidepool **4,500** → this stack **6,000** (open-west map) / 6,250 (venue map).
Local numbers are A/B evidence only — not official scores.

Runtime knobs (env, defaults are the tuned values):
`TIDE_SURVEY_EVERY` (1–8, default 4), `TIDE_KEEP_R` (150–155, default 150),
`TIDE_SPAWN` (`uniform` default, `beach` = stock coastline spawns).

## Run

```bash
./install.sh   # root, once
./build.sh     # release, target-cpu=native
PORT=7000 HOTSPOT_SEED=42 ./run.sh
```

Browser client: Tidepool's `web/` (served by the repo bridge with `--web web --data data`).
