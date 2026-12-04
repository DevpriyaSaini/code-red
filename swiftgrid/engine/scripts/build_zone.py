"""Download the OpenStreetMap drive network for one Bengaluru zone and save a compact JSON graph.

Usage: python scripts/build_zone.py  (writes engine/data/zone.json)
The output is committed so Docker builds and the demo work fully offline.
OSM data (c) OpenStreetMap contributors, ODbL.
"""
import json
from pathlib import Path

import osmnx as ox

# Koramangala - HSR Layout - BTM Layout, Bengaluru
NORTH, SOUTH, EAST, WEST = 12.9470, 12.9000, 77.6560, 77.6000

STORES = [
    {"id": "S1", "name": "Koramangala 5th Blk", "lat": 12.9352, "lon": 77.6146, "pickers": 3},
    {"id": "S2", "name": "HSR Sector 2", "lat": 12.9105, "lon": 77.6440, "pickers": 3},
    {"id": "S3", "name": "BTM 2nd Stage", "lat": 12.9166, "lon": 77.6101, "pickers": 2},
    {"id": "S4", "name": "Ejipura", "lat": 12.9390, "lon": 77.6330, "pickers": 4},
]

# two-wheeler effective speeds (km/h) incl. signals; capped well under urban limits
SPEEDS = {
    "primary": 24, "primary_link": 22, "secondary": 22, "secondary_link": 20,
    "tertiary": 20, "tertiary_link": 18, "trunk": 26, "trunk_link": 22,
    "residential": 16, "living_street": 12, "unclassified": 16, "service": 12,
}


def main() -> None:
    ox.settings.use_cache = True
    G = ox.graph_from_bbox((WEST, SOUTH, EAST, NORTH), network_type="drive", simplify=True)
    G = ox.truncate.largest_component(G, strongly=True)
    nodes = list(G.nodes)
    idx = {n: i for i, n in enumerate(nodes)}
    out_nodes = [[round(G.nodes[n]["y"], 6), round(G.nodes[n]["x"], 6)] for n in nodes]
    edges = []
    for u, v, k, d in G.edges(keys=True, data=True):
        hw = d.get("highway", "residential")
        if isinstance(hw, list):
            hw = hw[0]
        speed = SPEEDS.get(hw, 15)
        if "geometry" in d:
            coords = [[round(y, 6), round(x, 6)] for x, y in d["geometry"].coords]
        else:
            coords = [out_nodes[idx[u]], out_nodes[idx[v]]]
        edges.append({
            "u": idx[u], "v": idx[v], "len": round(float(d.get("length", 0)), 1),
            "kmh": speed, "hw": hw, "c": coords,
        })
    out = {
        "name": "Koramangala-HSR-BTM, Bengaluru",
        "bbox": [WEST, SOUTH, EAST, NORTH],
        "attribution": "(c) OpenStreetMap contributors, ODbL",
        "nodes": out_nodes,
        "edges": edges,
        "stores": STORES,
    }
    p = Path(__file__).resolve().parents[1] / "data" / "zone.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(out, separators=(",", ":")))
    print(f"nodes={len(out_nodes)} edges={len(edges)} -> {p} ({p.stat().st_size/1e6:.1f} MB)")


if __name__ == "__main__":
    main()
