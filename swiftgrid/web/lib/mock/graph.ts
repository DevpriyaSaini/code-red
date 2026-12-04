// Road graph with Dijkstra (binary heap) for the in-browser mock engine.
import type { RawZone } from "./zone";

export type Path = { pts: [number, number][]; cum: number[]; len: number };

class Heap {
  k: number[] = [];
  v: number[] = [];
  push(key: number, val: number) {
    const k = this.k;
    const v = this.v;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p];
      v[i] = v[p];
      i = p;
    }
    k[i] = key;
    v[i] = val;
  }
  pop(): [number, number] | null {
    const k = this.k;
    const v = this.v;
    if (!k.length) return null;
    const rk = k[0];
    const rv = v[0];
    const lk = k.pop() as number;
    const lv = v.pop() as number;
    const n = k.length;
    if (n) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && k[r] < k[l] ? r : l;
        if (k[c] >= lk) break;
        k[i] = k[c];
        v[i] = v[c];
        i = c;
      }
      k[i] = lk;
      v[i] = lv;
    }
    return [rk, rv];
  }
  get size() {
    return this.k.length;
  }
}

export type Tree = { dist: Float64Array; pred: Int32Array; predEdge: Int32Array };

export class Graph {
  raw: RawZone;
  adj: { to: number; e: number; w: number }[][];
  n: number;
  constructor(raw: RawZone) {
    this.raw = raw;
    this.n = raw.nodes.length;
    this.adj = Array.from({ length: this.n }, () => []);
    raw.edges.forEach((ed, i) => {
      const w = ed.len;
      this.adj[ed.u].push({ to: ed.v, e: i, w });
      this.adj[ed.v].push({ to: ed.u, e: i, w });
    });
  }

  nearestNode(lat: number, lon: number): number {
    let best = 0;
    let bd = Infinity;
    const nodes = this.raw.nodes;
    for (let i = 0; i < nodes.length; i++) {
      if (!this.adj[i].length) continue;
      const d = (nodes[i][0] - lat) ** 2 + ((nodes[i][1] - lon) * 0.975) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  }

  tree(src: number, target = -1): Tree {
    const dist = new Float64Array(this.n).fill(Infinity);
    const pred = new Int32Array(this.n).fill(-1);
    const predEdge = new Int32Array(this.n).fill(-1);
    dist[src] = 0;
    const h = new Heap();
    h.push(0, src);
    while (h.size) {
      const top = h.pop() as [number, number];
      const [d, u] = top;
      if (d > dist[u]) continue;
      if (u === target) break;
      for (const a of this.adj[u]) {
        const nd = d + a.w;
        if (nd < dist[a.to]) {
          dist[a.to] = nd;
          pred[a.to] = u;
          predEdge[a.to] = a.e;
          h.push(nd, a.to);
        }
      }
    }
    return { dist, pred, predEdge };
  }

  /** Path from tree source to `to`, following the edge geometry. */
  pathFromTree(t: Tree, to: number): Path | null {
    if (!isFinite(t.dist[to])) return null;
    const segs: [number, number][][] = [];
    let cur = to;
    while (t.pred[cur] !== -1) {
      const e = this.raw.edges[t.predEdge[cur]];
      const prev = t.pred[cur];
      segs.push(e.u === prev ? e.c : [...e.c].reverse());
      cur = prev;
    }
    segs.reverse();
    const pts: [number, number][] = [];
    for (const s of segs) for (let i = pts.length ? 1 : 0; i < s.length; i++) pts.push(s[i]);
    if (!pts.length) pts.push(this.raw.nodes[to]);
    return withCum(pts);
  }

  route(from: number, to: number): Path | null {
    if (from === to) return withCum([this.raw.nodes[from]]);
    return this.pathFromTree(this.tree(from, to), to);
  }
}

export function haversine(a: [number, number], b: [number, number]): number {
  const dLat = (b[0] - a[0]) * 110540;
  const dLon = (b[1] - a[1]) * 111320 * Math.cos((a[0] * Math.PI) / 180);
  return Math.sqrt(dLat * dLat + dLon * dLon);
}

export function withCum(pts: [number, number][]): Path {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + haversine(pts[i - 1], pts[i]));
  return { pts, cum, len: cum[cum.length - 1] };
}

export function reversePath(p: Path): Path {
  return withCum([...p.pts].reverse());
}

export function concatPath(a: Path, b: Path): Path {
  return withCum([...a.pts, ...b.pts.slice(1)]);
}

export function pointAt(p: Path, d: number): [number, number] {
  if (d <= 0) return p.pts[0];
  if (d >= p.len) return p.pts[p.pts.length - 1];
  let lo = 0;
  let hi = p.cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (p.cum[mid] <= d) lo = mid;
    else hi = mid;
  }
  const seg = p.cum[hi] - p.cum[lo] || 1;
  const f = (d - p.cum[lo]) / seg;
  const a = p.pts[lo];
  const b = p.pts[hi];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

/** Remaining coords from distance d, decimated to at most `max` points. */
export function remaining(p: Path, d: number, max = 40): [number, number][] {
  let i = 0;
  while (i < p.cum.length && p.cum[i] <= d) i++;
  const rest = p.pts.slice(i);
  const step = Math.max(1, Math.ceil(rest.length / max));
  const out: [number, number][] = [pointAt(p, d)];
  for (let j = 0; j < rest.length; j += step) out.push(rest[j]);
  if (rest.length && out[out.length - 1] !== rest[rest.length - 1]) out.push(rest[rest.length - 1]);
  return out.map(([a, b]) => [+a.toFixed(6), +b.toFixed(6)]);
}
