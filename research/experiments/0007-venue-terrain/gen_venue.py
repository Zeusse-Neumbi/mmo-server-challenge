#!/usr/bin/env python3
"""Venue terrain (Hell Casino pattern): layer0 everywhere ('1'), layer1 ('3')
in nine 7x7-cell squares at 1700/4700/7700 on both axes. Hotspot lands only
in squares (hotspot 2); free layers 0+1. 0 blocked cells -> map-valid.
usage: gen_venue.py [size_cells=7] [origins=1700,4700,7700] > venue_terrain.txt
"""
import sys
size = int(sys.argv[1]) if len(sys.argv) > 1 else 7
origins = [int(x) // 25 for x in (sys.argv[2].split(",") if len(sys.argv) > 2 else "1700,4700,7700".split(","))]
grid = [["1"] * 400 for _ in range(400)]
for oy in origins:
    for ox in origins:
        for dy in range(size):
            for dx in range(size):
                grid[oy + dy][ox + dx] = "3"
print("free 3")
print("hotspot 2")
print("\n".join("".join(r) for r in grid))
