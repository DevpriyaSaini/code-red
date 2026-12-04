"""Road network of the zone: shortest-path travel times and route geometry on real OSM roads."""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

import h3
import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra

DATA_DIR = Path(__file__).resolve().parents[1] / "data"
H3_RES = 9


class Zone:
    def __init__(self, path: Path = DATA_DIR / "zone.json") -> None:
        d = json.loads(path.read_text())
        self.name: str = d["name"]
        self.bbox = d["bbox"]
        self.attribution = d["attribution"]
        nodes = np.asarray(d["nodes"], dtype=float)
        self.lat = nodes[:, 0]
        self.lon = nodes[:, 1]
        self.n = len(nodes)
        self._raw_edges = d["edges"]

        best: dict[tuple[int, int], tuple[float, float, list, str, int]] = {}
        for e in d["edges"]:
            t = e["len"] / (e["kmh"] / 3.6)  # seconds at free-flow two-wheeler speed
            key = (e["u"], e["v"])
            if key not in best or t < best[key][0]:
                best[key] = (max(t, 0.5), e["len"], e["c"], e["hw"], e["kmh"])
        self.edge_geom = {k: v[2] for k, v in best.items()}
        self.edge_kmh = {k: v[4] for k, v in best.items()}
        self.edge_time = {k: v[0] for k, v in best.items()}
        rows = np.fromiter((k[0] for k in best), dtype=np.int32)
        cols = np.fromiter((k[1] for k in best), dtype=np.int32)
        times = np.fromiter((v[0] for v in best.values()), dtype=float)
        self.max_edge_kmh = max(v[4] for v in best.values())
        self.T = csr_matrix((times, (rows, cols)), shape=(self.n, self.n))
        self.TT = self.T.transpose().tocsr()

        self.stores = []
        for i, s in enumerate(d["stores"]):
            node = self.nearest_node(s["lat"], s["lon"])
            self.stores.append({**s, "idx": i, "node": node,
                                "lat": float(self.lat[node]), "lon": float(self.lon[node])})
        self.store_nodes = np.array([s["node"] for s in self.stores])
        # precompute store trees (hot path)
        self.from_store = np.vstack([self._from(int(n))[0] for n in self.store_nodes])  # [S, N] store -> node
        self.to_store = np.vstack([self._to(int(n))[0] for n in self.store_nodes])      # [S, N] node -> store
        self.h3_cells = [h3.latlng_to_cell(float(a), float(b), H3_RES) for a, b in zip(self.lat, self.lon)]
        self._geo_cache: dict | None = None

    # ---------- geometry helpers ----------
    def nearest_node(self, lat: float, lon: float) -> int:
        dy = (self.lat - lat)
        dx = (self.lon - lon) * np.cos(np.radians(lat))
        return int(np.argmin(dx * dx + dy * dy))

    @lru_cache(maxsize=384)
    def _from(self, src: int):
        dist, pred = dijkstra(self.T, indices=src, return_predecessors=True)
        return dist, pred

    @lru_cache(maxsize=64)
    def _to(self, dst: int):
        dist, pred = dijkstra(self.TT, indices=dst, return_predecessors=True)
        return dist, pred

    def time_s(self, a: int, b: int) -> float:
        if a == b:
            return 0.0
        return float(self._from(a)[0][b])

    def path_nodes(self, a: int, b: int) -> list[int]:
        if a == b:
            return [a]
        _, pred = self._from(a)
        out = [b]
        cur = b
        while cur != a:
            cur = int(pred[cur])
            if cur < 0:
                return [a, b]
            out.append(cur)
        out.reverse()
        return out

    @lru_cache(maxsize=20000)
    def path_profile(self, a: int, b: int) -> tuple[np.ndarray, np.ndarray, np.ndarray, float]:
        """Return (coords[k,2] lat/lon, cumulative time fraction[k], node_ids at node points, total_free_time_s)."""
        nodes = self.path_nodes(a, b)
        if len(nodes) < 2:
            c = np.array([[self.lat[a], self.lon[a]]])
            return c, np.array([1.0]), np.array([a]), 0.0
        coords: list[list[float]] = []
        tcum: list[float] = []
        node_marks: list[tuple[float, int]] = [(0.0, nodes[0])]
        t = 0.0
        for u, v in zip(nodes[:-1], nodes[1:]):
            g = self.edge_geom.get((u, v)) or [[self.lat[u], self.lon[u]], [self.lat[v], self.lon[v]]]
            et = self.edge_time.get((u, v), 1.0)
            seg = np.asarray(g, dtype=float)
            # distribute edge time along geometry by segment length
            d = np.sqrt(((np.diff(seg, axis=0) * [1.0, 0.975]) ** 2).sum(1))
            tot = d.sum() or 1.0
            local = np.concatenate([[0.0], np.cumsum(d) / tot]) * et
            start = 0 if not coords else 1
            for p, lt in zip(seg[start:], local[start:]):
                coords.append([p[0], p[1]])
                tcum.append(t + lt)
            t += et
            node_marks.append((t, v))
        tc = np.asarray(tcum)
        frac = tc / t if t > 0 else np.ones_like(tc)
        marks = np.array([m[0] / t if t > 0 else 1.0 for m in node_marks])
        mark_nodes = np.array([m[1] for m in node_marks])
        return np.asarray(coords), frac, np.vstack([marks, mark_nodes]), t

    # ---------- GeoJSON for clients ----------
    def geo(self) -> dict:
        if self._geo_cache is None:
            feats = []
            seen = set()
            for e in self._raw_edges:
                key = (min(e["u"], e["v"]), max(e["u"], e["v"]))
                if key in seen:
                    continue
                seen.add(key)
                feats.append({"type": "Feature", "properties": {"hw": e["hw"]},
                              "geometry": {"type": "LineString",
                                           "coordinates": [[round(c[1], 5), round(c[0], 5)] for c in e["c"]]}})
            cells = sorted(set(self.h3_cells))
            hex_feats = []
            for c in cells:
                ring = [[round(lo, 6), round(la, 6)] for la, lo in h3.cell_to_boundary(c)]
                ring.append(ring[0])
                hex_feats.append({"type": "Feature", "properties": {"h3": c},
                                  "geometry": {"type": "Polygon", "coordinates": [ring]}})
            w, s, e_, n = self.bbox
            self._geo_cache = {
                "name": self.name, "bbox": self.bbox, "attribution": self.attribution,
                "center": [round((w + e_) / 2, 5), round((s + n) / 2, 5)],
                "roads": {"type": "FeatureCollection", "features": feats},
                "hexes": {"type": "FeatureCollection", "features": hex_feats},
                "stores": [{k: s[k] for k in ("id", "name", "lat", "lon", "pickers")} for s in self.stores],
            }
        return self._geo_cache


_ZONE: Zone | None = None


def get_zone() -> Zone:
    global _ZONE
    if _ZONE is None:
        _ZONE = Zone()
    return _ZONE
