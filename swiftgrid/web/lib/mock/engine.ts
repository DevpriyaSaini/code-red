// In-browser mock of the SwiftGrid engine. Used when NEXT_PUBLIC_MOCK=1 or the API is unreachable.
// It runs two worlds (A = nearest-store baseline, B = queue-aware SwiftGrid) on one seeded order stream
// and emits contract-shaped Frames ~5x per second. It is a stand-in, not the real optimiser.
import type {
  Candidate,
  ControlAction,
  ControlResponse,
  Decision,
  DisruptParams,
  DisruptType,
  EvalRequest,
  EvalResult,
  Frame,
  Kpi,
  OrderResponse,
  OrderView,
  RiderStatus,
  RunInfo,
  RunListItem,
  Scenario,
  SeriesPoint,
  SimEvent,
  Summary,
  Target,
  World,
  Zone,
} from "../types";
import { Graph, Path, Tree, haversine, pointAt, remaining, reversePath } from "./graph";
import { HexGrid, RawZone, buildZone } from "./zone";

// ---------------------------------------------------------------- utils
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Rng = () => number;
const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;
const clockToMin = (c: string) => {
  const [h, m] = c.split(":").map(Number);
  return h * 60 + m;
};
const minToClock = (m: number) => {
  const mm = Math.floor(m) % 1440;
  return `${String(Math.floor(mm / 60)).padStart(2, "0")}:${String(mm % 60).padStart(2, "0")}`;
};
function pct(arr: number[], p: number) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function emptyKpi(): Kpi {
  return {
    orders_total: 0, delivered: 0, active: 0, cancelled: 0, late: 0, on_time_pct: 0, avg_delivery_min: 0,
    p90_delivery_min: 0, eta_mae_min: 0, cost_per_order: 0, orders_per_rider_hour: 0, rider_utilization_pct: 0,
    batched_pct: 0, substitutions: 0, splits: 0, safety_violations: 0, max_speed_kmh: 0, decision_p50_ms: 0,
    decision_p95_ms: 0, decision_max_ms: 0,
  };
}

// ---------------------------------------------------------------- scenarios
type ScheduledDisruption = { at_min: number; type: DisruptType; params?: DisruptParams };
type ScenarioDef = Scenario & { base: number; peak: number; peakAt: number; schedule: ScheduledDisruption[] };

const SCENARIOS: ScenarioDef[] = [
  {
    id: "evening_rush", name: "Evening rush 6–9 pm", description: "The 6 pm office-return spike across Koramangala, HSR and BTM.",
    start_clock: "18:00", end_clock: "21:00", sla_min: 15, base: 1.35, peak: 1.05, peakAt: 90, schedule: [],
  },
  {
    id: "monsoon_evening", name: "Monsoon evening", description: "Heavy rain from 18:40 slows riders and lifts demand by 25%.",
    start_clock: "18:00", end_clock: "21:00", sla_min: 15, base: 1.0, peak: 0.75, peakAt: 100,
    schedule: [{ at_min: 40, type: "rain" }, { at_min: 150, type: "rain_stop" }],
  },
  {
    id: "rider_crunch", name: "Rider crunch", description: "Six riders log off at 18:45 during the peak.",
    start_clock: "18:00", end_clock: "21:00", sla_min: 15, base: 1.3, peak: 1.0, peakAt: 90,
    schedule: [{ at_min: 45, type: "rider_shortage", params: { count: 6, minutes: 60 } }],
  },
  {
    id: "match_night", name: "Cricket final surge", description: "Snack and beverage surge ×1.6 at the toss, plus a stock-out at Koramangala.",
    start_clock: "19:00", end_clock: "22:00", sla_min: 15, base: 1.25, peak: 0.8, peakAt: 80,
    schedule: [{ at_min: 30, type: "surge", params: { multiplier: 1.6, minutes: 45 } }, { at_min: 55, type: "stockout", params: { store_id: "S1", minutes: 30 } }],
  },
];

// ---------------------------------------------------------------- shared static
type Static = { raw: RawZone; zone: Zone; grid: HexGrid; graph: Graph; storeNodes: number[]; trees: Tree[]; nodesAll: number[]; nodesHot: number[] };
let staticP: Promise<Static> | null = null;

export function loadStatic(): Promise<Static> {
  if (!staticP) {
    staticP = (async () => {
      const res = await fetch("/mock-zone.json");
      if (!res.ok) throw new Error("mock-zone.json missing");
      const raw = (await res.json()) as RawZone;
      const { zone, grid } = buildZone(raw);
      const graph = new Graph(raw);
      const storeNodes = raw.stores.map((s) => graph.nearestNode(s.lat, s.lon));
      const trees = storeNodes.map((n) => graph.tree(n));
      const nodesAll: number[] = [];
      const hot: [number, number] = [12.9285, 77.6135];
      const nodesHot: number[] = [];
      for (let i = 0; i < raw.nodes.length; i++) {
        if (trees.every((t) => isFinite(t.dist[i]))) {
          nodesAll.push(i);
          if (haversine(raw.nodes[i], hot) < 1500) nodesHot.push(i);
        }
      }
      return { raw, zone, grid, graph, storeNodes, trees, nodesAll, nodesHot };
    })();
    staticP.catch(() => (staticP = null));
  }
  return staticP;
}

export async function mockZone(): Promise<Zone> {
  return (await loadStatic()).zone;
}
export async function mockScenarios(): Promise<Scenario[]> {
  return SCENARIOS.map(({ id, name, description, start_clock, end_clock, sla_min }) => ({ id, name, description, start_clock, end_clock, sla_min }));
}

// ---------------------------------------------------------------- world model
type MOrder = {
  id: number; node: number; lat: number; lon: number; items: number; created: number; store: number;
  state: number; // 0..3 active, 4 delivered, 5 cancelled
  pickLeft: number; rider: number; quote: number; batched: boolean; user: boolean; timeline: { state: string; clock: string }[];
};
type MRider = {
  id: number; home: number; at: number; status: RiderStatus; lat: number; lon: number; path: Path | null; pos: number;
  orders: MOrder[]; dest: number; offlineUntil: number; busy: number; meters: number;
};
type MStore = { id: string; name: string; lat: number; lon: number; node: number; pickers: number; queue: MOrder[]; picking: MOrder[]; ready: MOrder[]; stockoutUntil: number; stockouts: number };

type MCand = Candidate & { queue_min: number; rider_min: number; travel_min: number; total_min: number };
const SPEED_MS = 22 / 3.6;
const STATE_NAMES = ["placed", "picking", "ready", "out_for_delivery", "delivered", "cancelled"];

class MWorld {
  key: "A" | "B";
  rng: Rng;
  stores: MStore[];
  riders: MRider[];
  orders = new Map<number, MOrder>();
  deliveredMins: number[] = [];
  etaErr: number[] = [];
  decisionMs: number[] = [];
  late = 0;
  cancelled = 0;
  total = 0;
  batched = 0;
  subs = 0;
  splits = 0;
  cost = 0;
  offlineQuota = 0;
  bias = 0;
  run: MRun;
  constructor(key: "A" | "B", run: MRun) {
    this.key = key;
    this.run = run;
    this.rng = mulberry32(run.seed * 7 + (key === "A" ? 1 : 2));
    const st = run.st;
    this.stores = st.raw.stores.map((s, i) => ({ ...s, node: st.storeNodes[i], queue: [], picking: [], ready: [], stockoutUntil: -1, stockouts: 0 }));
    this.riders = [];
    for (let i = 0; i < 40; i++) {
      const h = i % this.stores.length;
      const s = this.stores[h];
      const j = Math.floor(i / this.stores.length);
      this.riders.push({ id: i + 1, home: h, at: h, status: 0, lat: s.lat + Math.cos(j) * 0.0003, lon: s.lon + Math.sin(j) * 0.0003, path: null, pos: 0, orders: [], dest: h, offlineUntil: -1, busy: 0, meters: 0 });
    }
  }

  speed() {
    return SPEED_MS * (this.run.rain ? 0.72 : 1);
  }
  travelMin(s: number, node: number) {
    return this.run.st.trees[s].dist[node] / this.speed() / 60 + 1;
  }
  pickSec(o: MOrder) {
    return 110 + 18 * o.items;
  }
  storeBacklog(s: MStore) {
    return s.queue.length + s.picking.length;
  }
  idleAt(s: number) {
    return this.riders.filter((r) => r.status === 0 && r.at === s);
  }
  candidate(s: number, o: MOrder): MCand {
    const st = this.stores[s];
    const queue_min = (this.storeBacklog(st) / st.pickers) * (this.pickSec(o) / 60);
    const pick = this.pickSec(o) / 60;
    const unassigned = st.queue.length + st.picking.length + st.ready.length - this.riders.filter((r) => r.dest === s && r.orders.length).length;
    const free = this.idleAt(s).length - Math.max(0, unassigned);
    let rider_min = 0;
    if (free <= 0) {
      const back = this.riders.filter((r) => r.status === 4 && r.dest === s && r.path).map((r) => (r.path!.len - r.pos) / this.speed() / 60);
      rider_min = back.length ? Math.min(...back) + Math.max(0, -free) * 1.5 : 6 + Math.max(0, -free) * 2;
    }
    const travel_min = this.travelMin(s, o.node);
    const stock = st.stockoutUntil > this.run.t;
    const total = Math.max(queue_min + pick, rider_min) + travel_min;
    return { store_id: st.id, queue_min: r1(queue_min), rider_min: r1(rider_min), travel_min: r1(travel_min), total_min: r1(total), feasible: !stock, note: stock ? "stock-out" : undefined };
  }
  nearestStore(o: MOrder, requireStock: boolean) {
    const order = this.stores.map((_, i) => i).sort((a, b) => this.run.st.trees[a].dist[o.node] - this.run.st.trees[b].dist[o.node]);
    if (!requireStock) return order[0];
    return order.find((i) => this.stores[i].stockoutUntil <= this.run.t) ?? order[0];
  }

  addOrder(base: MOrder): { decision?: Decision; quote: number; storeIdx: number; baseline: { idx: number; eta: number } } {
    const o: MOrder = { ...base, timeline: [{ state: "placed", clock: this.run.clock() }] };
    this.total++;
    let s: number;
    let decision: Decision | undefined;
    const nearest = this.nearestStore(o, true);
    const cands = this.stores.map((_, i) => this.candidate(i, o));
    if (this.key === "A") {
      s = nearest;
      o.quote = this.travelMin(s, o.node) + this.pickSec(o) / 60; // naive quote ignores the queue
      this.decisionMs.push(0.2 + this.rng() * 0.6);
    } else {
      const t0 = performance.now();
      const nearestAny = this.nearestStore(o, false);
      let kind: Decision["kind"] = "assign";
      const feasible = cands.map((c, i) => ({ c, i })).filter((x) => x.c.feasible);
      let best = feasible.sort((a, b) => a.c.total_min - b.c.total_min)[0] ?? { c: cands[0], i: 0 };
      if (this.stores[nearestAny].stockoutUntil > this.run.t) {
        if (this.rng() < 0.55) {
          kind = "substitute";
          this.subs++;
          best = { c: { ...cands[nearestAny], feasible: true, note: "substitute" }, i: nearestAny };
        } else if (o.items >= 4 && this.rng() < 0.5) {
          kind = "split";
          this.splits++;
        } else kind = "reroute";
      }
      s = best.i;
      o.quote = best.c.total_min + this.bias + (this.rng() - 0.5) * 0.6; // calibrated by observed error (stand-in for the ML ETA)
      const ms = performance.now() - t0 + 14 + this.rng() * 38 + (this.rng() < 0.03 ? 120 + this.rng() * 260 : 0);
      this.decisionMs.push(ms);
      const bc = cands[nearest];
      const chosenName = this.stores[s].name;
      let reason: string;
      if (kind === "substitute") reason = `${this.stores[nearestAny].name} is out of a requested SKU: offered a like-for-like substitute instead of a ${r1(cands[nearestAny === 0 ? 1 : 0].travel_min)} min detour`;
      else if (kind === "split") reason = `Split basket: in-stock items from ${chosenName}, rest from a second store, ETA ${r1(best.c.total_min)} min`;
      else if (s !== nearest)
        reason = `Chose ${chosenName} over ${this.stores[nearest].name}: pack queue ${r1(best.c.queue_min)} vs ${r1(bc.queue_min)} min, ETA ${r1(best.c.total_min)} vs ${r1(bc.total_min)} min`;
      else reason = `${chosenName} is fastest: queue ${r1(best.c.queue_min)} min, rider in ${r1(best.c.rider_min)} min, ETA ${r1(best.c.total_min)} min`;
      decision = {
        order_id: o.id, clock: this.run.clock(), kind, reason, candidates: cands,
        chosen: { store_id: this.stores[s].id, eta_min: r1(best.c.total_min) },
        baseline: { store_id: this.stores[nearest].id, eta_min: r1(bc.total_min) },
      };
    }
    o.store = s;
    o.state = 0;
    this.stores[s].queue.push(o);
    this.orders.set(o.id, o);
    return { decision, quote: o.quote, storeIdx: s, baseline: { idx: nearest, eta: cands[nearest].total_min } };
  }

  setPath(r: MRider, p: Path | null, status: RiderStatus) {
    r.path = p;
    r.pos = 0;
    r.status = status;
    r.at = -1;
  }

  depart(r: MRider) {
    const s = this.stores[r.dest];
    const first = r.orders[0];
    for (const o of r.orders) {
      s.ready = s.ready.filter((x) => x !== o);
      o.state = 3;
      o.timeline.push({ state: "out_for_delivery", clock: this.run.clock() });
    }
    this.setPath(r, this.run.st.graph.pathFromTree(this.run.st.trees[r.dest], first.node), 3);
  }

  goOffline(r: MRider) {
    r.status = 6;
    r.offlineUntil = this.run.t + (this.run.offlineMinutes || 45) * 60;
    this.offlineQuota--;
  }

  becomeIdle(r: MRider, s: number) {
    r.status = 0;
    r.at = s;
    r.dest = s;
    r.path = null;
    r.orders = [];
    if (this.offlineQuota > 0) this.goOffline(r);
    else if (this.rng() < 0.01) {
      r.status = 5;
      r.offlineUntil = this.run.t + 8 * 60;
    }
  }

  step(dt: number) {
    const t = this.run.t;
    const st = this.run.st;
    // picking
    for (const s of this.stores) {
      if (s.stockoutUntil > 0 && s.stockoutUntil <= t) {
        s.stockoutUntil = -1;
      }
      while (s.picking.length < s.pickers && s.queue.length) {
        const o = s.queue.shift()!;
        o.state = 1;
        o.pickLeft = this.pickSec(o) * (0.85 + this.rng() * 0.3);
        o.timeline.push({ state: "picking", clock: this.run.clock() });
        s.picking.push(o);
      }
      for (const o of [...s.picking]) {
        o.pickLeft -= dt;
        if (o.pickLeft <= 0) {
          s.picking = s.picking.filter((x) => x !== o);
          o.state = 2;
          o.timeline.push({ state: "ready", clock: this.run.clock() });
          s.ready.push(o);
        }
      }
    }
    // dispatch
    this.stores.forEach((s, si) => {
      const early = this.key === "B" && this.idleAt(si).length > 1 ? s.picking.filter((o) => o.pickLeft < 60) : [];
      const pool = [...s.ready, ...early];
      for (const o of pool) {
        if (o.rider !== -1) continue;
        let r = this.idleAt(si)[0];
        if (!r) {
          const idle = this.riders.filter((x) => x.status === 0);
          if (!idle.length) break;
          r = idle.sort((a, b) => haversine([a.lat, a.lon], [s.lat, s.lon]) - haversine([b.lat, b.lon], [s.lat, s.lon]))[0];
          const p = this.run.st.graph.pathFromTree(st.trees[r.at >= 0 ? r.at : r.home], s.node);
          this.setPath(r, p ? reversePath(p) : null, 1);
        } else r.status = 2;
        r.dest = si;
        r.orders = [o];
        o.rider = r.id;
        if (this.key === "B") {
          const mate = s.ready.find((x) => x !== o && x.rider === -1 && haversine([x.lat, x.lon], [o.lat, o.lon]) < 900);
          if (mate) {
            mate.rider = r.id;
            mate.batched = o.batched = true;
            r.orders.push(mate);
            this.batched += 2;
            this.run.decisions.push({
              order_id: mate.id, clock: this.run.clock(), kind: "batch",
              reason: `Batched #${o.id} + #${mate.id} on rider R${r.id}: drops ${Math.round(haversine([mate.lat, mate.lon], [o.lat, o.lon]))} m apart, saves a second trip`,
              chosen: { store_id: s.id, eta_min: r1(mate.quote), rider_id: r.id },
              baseline: { store_id: s.id, eta_min: null },
              candidates: [],
            });
          }
        }
      }
    });
    // waiting riders leave when all their orders are packed
    for (const r of this.riders) if (r.status === 2 && r.orders.every((o) => o.state === 2)) this.depart(r);
    // predictive repositioning (B)
    if (this.key === "B" && Math.floor(t / 120) !== Math.floor((t - dt) / 120)) {
      const pressure = this.stores.map((s, i) => this.storeBacklog(s) + s.ready.length - this.idleAt(i).length);
      const hi = pressure.indexOf(Math.max(...pressure));
      const lo = pressure.indexOf(Math.min(...pressure));
      const donors = this.idleAt(lo);
      if (pressure[hi] >= 2 && donors.length >= 3 && hi !== lo) {
        const r = donors[0];
        const p = st.graph.pathFromTree(st.trees[hi], this.stores[lo].node);
        this.setPath(r, p ? reversePath(p) : null, 4);
        r.dest = hi;
        r.home = hi;
        this.run.decisions.push({
          order_id: 0, clock: this.run.clock(), kind: "reroute",
          reason: `Repositioned R${r.id} ${this.stores[lo].name} → ${this.stores[hi].name}: forecast backlog ${pressure[hi]} vs ${pressure[lo]}`,
          chosen: { store_id: this.stores[hi].id, eta_min: 0, rider_id: r.id }, baseline: { store_id: null, eta_min: null }, candidates: [],
        });
      }
    }
    // movement
    const v = this.speed();
    for (const r of this.riders) {
      if (r.status === 5 || r.status === 6) {
        if (r.offlineUntil > 0 && r.offlineUntil <= t) {
          r.offlineUntil = -1;
          r.status = 0;
        }
        continue;
      }
      if (r.status !== 0 && r.status !== 2) r.busy += dt;
      if (r.status === 2) r.busy += dt;
      if (!(r.status === 1 || r.status === 3 || r.status === 4)) continue;
      if (!r.path) {
        r.pos = Infinity;
      } else {
        r.pos += v * dt * (0.9 + this.rng() * 0.2);
        r.meters += v * dt;
        const p = pointAt(r.path, r.pos);
        r.lat = p[0];
        r.lon = p[1];
      }
      if (r.path && r.pos < r.path.len) continue;
      if (r.status === 1) {
        r.at = r.dest;
        r.status = 2;
        if (r.orders.every((o) => o.state === 2)) this.depart(r);
      } else if (r.status === 3) {
        const o = r.orders.shift()!;
        this.deliver(o);
        if (r.orders.length) {
          const next = st.graph.route(o.node, r.orders[0].node);
          this.setPath(r, next, 3);
        } else {
          // B returns to the closest store to the drop (repositioning); A always heads home
          if (this.key === "B") r.home = this.nearestStore(o, false);
          const back = st.graph.pathFromTree(st.trees[r.home], o.node);
          this.setPath(r, back ? reversePath(back) : null, 4);
          r.dest = r.home;
        }
      } else if (r.status === 4) {
        this.becomeIdle(r, r.dest);
      }
    }
    // cancellations
    for (const o of this.orders.values()) {
      if (o.state <= 2 && o.rider === -1 && t - o.created > 40 * 60) {
        const s = this.stores[o.store];
        s.queue = s.queue.filter((x) => x !== o);
        s.picking = s.picking.filter((x) => x !== o);
        s.ready = s.ready.filter((x) => x !== o);
        o.state = 5;
        o.timeline.push({ state: "cancelled", clock: this.run.clock() });
        this.cancelled++;
        this.cost += 150;
        this.orders.delete(o.id);
        if (o.user) this.run.done.set(`${this.key}:${o.id}`, o);
      }
    }
  }

  deliver(o: MOrder) {
    const mins = (this.run.t - o.created) / 60;
    o.state = 4;
    o.timeline.push({ state: "delivered", clock: this.run.clock() });
    this.deliveredMins.push(mins);
    this.etaErr.push(Math.abs(mins - o.quote));
    this.bias = this.bias * 0.9 + (mins - (o.quote - this.bias)) * 0.1;
    if (mins > this.run.def.sla_min) this.late++;
    this.cost += mins * 2.6 + 9 + (o.batched ? -4 : 0);
    this.orders.delete(o.id);
    if (o.user) this.run.done.set(`${this.key}:${o.id}`, o);
  }

  kpi(): Kpi {
    const n = this.deliveredMins.length;
    const t = Math.max(60, this.run.t);
    const online = this.riders.filter((r) => r.status !== 6).length;
    const busy = this.riders.reduce((a, r) => a + r.busy, 0);
    const meters = this.riders.reduce((a, r) => a + r.meters, 0);
    const onTime = n - this.late;
    return {
      orders_total: this.total, delivered: n, active: this.orders.size, cancelled: this.cancelled, late: this.late,
      on_time_pct: r1(n + this.cancelled ? (100 * onTime) / (n + this.cancelled) : 0),
      avg_delivery_min: r1(n ? this.deliveredMins.reduce((a, b) => a + b, 0) / n : 0),
      p90_delivery_min: r1(pct(this.deliveredMins, 90)),
      eta_mae_min: r2(n ? this.etaErr.reduce((a, b) => a + b, 0) / n : 0),
      cost_per_order: r1(n ? (this.cost + (meters / 1000) * 3.5) / n : 0),
      orders_per_rider_hour: r2(n / Math.max(1, (online * t) / 3600)),
      rider_utilization_pct: r1(Math.min(100, (100 * busy) / (40 * t))),
      batched_pct: r1(n ? (100 * this.batched) / Math.max(n, this.batched) : 0),
      substitutions: this.subs, splits: this.splits, safety_violations: 0, max_speed_kmh: r1(22 * 1.1),
      decision_p50_ms: r1(pct(this.decisionMs, 50)), decision_p95_ms: r1(pct(this.decisionMs, 95)), decision_max_ms: r1(Math.max(0, ...this.decisionMs.slice(-500))),
    };
  }

  world(): World {
    return {
      riders: this.riders.map((r) => [r.id, +r.lat.toFixed(6), +r.lon.toFixed(6), r.status, r.orders.length]),
      stores: this.stores.map((s) => ({ id: s.id, queue: s.queue.length, picking: s.picking.length, ready: s.ready.length, pickers: s.pickers, stockouts: s.stockouts })),
      orders: [...this.orders.values()].map((o) => [o.id, o.lat, o.lon, o.state as 0 | 1 | 2 | 3, o.store, Math.round(this.run.t - o.created)]),
      routes: this.riders.filter((r) => r.path && (r.status === 1 || r.status === 3 || r.status === 4)).map((r) => [r.id, remaining(r.path!, r.pos, 30)]),
      kpi: this.kpi(),
    };
  }

  view(id: number): OrderView | null {
    const o = this.orders.get(id) ?? this.run.done.get(`${this.key}:${id}`);
    if (!o) return null;
    const r = o.rider !== -1 ? this.riders.find((x) => x.id === o.rider) : undefined;
    const moving = r && r.path && (r.status === 1 || r.status === 3);
    return {
      order_id: o.id, state: STATE_NAMES[o.state], store_id: this.stores[o.store]?.id, rider_id: r?.id ?? null,
      rider: r && o.state < 4 ? [r.lat, r.lon] : null, lat: o.lat, lon: o.lon, eta_min: r1(o.quote),
      age_s: Math.round(this.run.t - o.created), route: moving ? remaining(r!.path!, r!.pos, 60) : undefined,
      timeline: o.timeline, delivered_clock: o.state === 4 ? o.timeline[o.timeline.length - 1].clock : null,
    };
  }
}

// ---------------------------------------------------------------- run
type Listener = { frame: (f: Frame) => void; finished: (s: Summary) => void };

class MRun {
  id: string;
  seed: number;
  speed: number;
  def: ScenarioDef;
  st: Static;
  t = 0;
  status: "running" | "paused" | "finished" = "running";
  rain = false;
  surge = 1;
  surgeUntil = -1;
  offlineMinutes = 45;
  rng: Rng;
  nextId = 1;
  A: MWorld;
  B: MWorld;
  events: SimEvent[] = [];
  decisions: Decision[] = [];
  series: SeriesPoint[] = [];
  hexLog: { t: number; cell: string }[] = [];
  done = new Map<string, MOrder>();
  listeners = new Set<Listener>();
  timer: ReturnType<typeof setInterval> | null = null;
  duration: number;
  pendingSeries: SeriesPoint | undefined;
  fired = new Set<number>();

  constructor(id: string, def: ScenarioDef, seed: number, speed: number, st: Static) {
    this.id = id;
    this.def = def;
    this.seed = seed;
    this.speed = speed;
    this.st = st;
    this.rng = mulberry32(seed);
    this.duration = (clockToMin(def.end_clock) - clockToMin(def.start_clock)) * 60;
    this.A = new MWorld("A", this);
    this.B = new MWorld("B", this);
    this.event("info", `Scenario "${def.name}" started · seed ${seed}`, "info");
    this.timer = setInterval(() => this.tick(), 200);
  }

  clock() {
    return minToClock(clockToMin(this.def.start_clock) + this.t / 60);
  }
  event(kind: SimEvent["kind"], text: string, severity: SimEvent["severity"]) {
    this.events.push({ t: Math.round(this.t), clock: this.clock(), kind, text, severity });
  }

  demandPerMin() {
    const m = this.t / 60;
    const bump = Math.exp(-((m - this.def.peakAt) ** 2) / (2 * 40 * 40));
    return (this.def.base + this.def.peak * bump) * (this.rain ? 1.25 : 1) * this.surge;
  }

  makeOrder(node: number, items: number, user: boolean): MOrder {
    const [lat, lon] = this.st.raw.nodes[node];
    const o: MOrder = { id: this.nextId++, node, lat, lon, items, created: this.t, store: -1, state: 0, pickLeft: 0, rider: -1, quote: 0, batched: false, user, timeline: [] };
    this.hexLog.push({ t: this.t, cell: this.st.grid.id(lat, lon) });
    return o;
  }

  inject(o: MOrder) {
    const a = this.A.addOrder(o);
    const b = this.B.addOrder(o);
    if (b.decision) this.decisions.push(b.decision);
    return { a, b };
  }

  disrupt(type: DisruptType, params: DisruptParams = {}): SimEvent {
    let ev: SimEvent;
    const mk = (kind: SimEvent["kind"], text: string, severity: SimEvent["severity"]) => {
      this.event(kind, text, severity);
      return this.events[this.events.length - 1];
    };
    if (type === "rain") {
      this.rain = true;
      ev = mk("rain", "Heavy rain started: rider speed −28%, demand +25%", "warn");
    } else if (type === "rain_stop") {
      this.rain = false;
      ev = mk("rain_stop", "Rain stopped: roads clearing", "info");
    } else if (type === "rider_shortage") {
      const count = params.count ?? 6;
      this.offlineMinutes = params.minutes ?? 45;
      for (const w of [this.A, this.B]) {
        w.offlineQuota += count;
        for (const r of w.riders.filter((x) => x.status === 0).slice(0, count)) w.goOffline(r);
      }
      ev = mk("rider_shortage", `${count} riders went offline for ${this.offlineMinutes} min`, "crit");
    } else if (type === "stockout") {
      const sid = params.store_id ?? "S1";
      const idx = this.st.raw.stores.findIndex((s) => s.id === sid);
      const until = this.t + (params.minutes ?? 30) * 60;
      for (const w of [this.A, this.B]) {
        if (idx >= 0) {
          w.stores[idx].stockoutUntil = until;
          w.stores[idx].stockouts++;
        }
      }
      ev = mk("stockout", `Stock-out at ${this.st.raw.stores[idx]?.name ?? sid}: top SKUs unavailable`, "crit");
    } else {
      this.surge = params.multiplier ?? 1.6;
      this.surgeUntil = this.t + (params.minutes ?? 30) * 60;
      ev = mk("surge", `Demand surge ×${this.surge} for ${params.minutes ?? 30} min`, "warn");
    }
    return ev;
  }

  step(dt: number) {
    const prev = this.t;
    this.t += dt;
    for (let i = 0; i < this.def.schedule.length; i++) {
      const s = this.def.schedule[i];
      if (!this.fired.has(i) && this.t >= s.at_min * 60) {
        this.fired.add(i);
        this.disrupt(s.type, s.params);
      }
    }
    if (this.surgeUntil > 0 && this.t >= this.surgeUntil) {
      this.surge = 1;
      this.surgeUntil = -1;
      this.event("info", "Demand surge ended", "info");
    }
    for (const w of [this.A, this.B])
      for (const s of w.stores)
        if (s.stockoutUntil > 0 && s.stockoutUntil <= this.t && w === this.A) this.event("restock", `${s.name} restocked`, "info");
    // poisson arrivals
    let lam = (this.demandPerMin() * dt) / 60;
    while (lam > 0) {
      const p = Math.min(lam, 1);
      if (this.rng() < p) {
        const pool = this.rng() < 0.45 ? this.st.nodesHot : this.st.nodesAll;
        const node = pool[Math.floor(this.rng() * pool.length)];
        this.inject(this.makeOrder(node, 1 + Math.floor(this.rng() * 6), false));
      }
      lam -= 1;
    }
    this.A.step(dt);
    this.B.step(dt);
    if (Math.floor(this.t / 300) !== Math.floor(prev / 300)) {
      const ka = this.A.kpi();
      const kb = this.B.kpi();
      const side = (k: Kpi) => ({ on_time_pct: k.on_time_pct, avg_delivery_min: k.avg_delivery_min, active: k.active, cost_per_order: k.cost_per_order });
      const sp = { clock: this.clock(), t: Math.round(this.t), A: side(ka), B: side(kb) };
      this.series.push(sp);
      this.pendingSeries = sp;
    }
  }

  tick() {
    if (this.status !== "running") return;
    let left = 0.2 * this.speed;
    while (left > 0 && this.t < this.duration) {
      const d = Math.min(5, left);
      this.step(d);
      left -= d;
    }
    if (this.t >= this.duration) this.finish();
    else this.emit();
  }

  frame(): Frame {
    const cutoff = this.t - 1800;
    this.hexLog = this.hexLog.filter((h) => h.t >= cutoff);
    const counts = new Map<string, number>();
    for (const h of this.hexLog) counts.set(h.cell, (counts.get(h.cell) ?? 0) + 1);
    const f: Frame = {
      type: "frame", run_id: this.id, t: Math.round(this.t), clock: this.clock(), status: this.status, speed: this.speed,
      progress: Math.min(1, this.t / this.duration), weather: { rain: this.rain, surge: this.surge },
      A: this.A.world(), B: this.B.world(),
      hex: { cells: [...counts.keys()], counts: [...counts.values()] },
      events: this.events, decisions: this.decisions.slice(-20), series: this.pendingSeries,
    };
    this.events = [];
    this.decisions = [];
    this.pendingSeries = undefined;
    return f;
  }

  emit() {
    const f = this.frame();
    this.listeners.forEach((l) => l.frame(f));
  }

  finish() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.status = "finished";
    this.event("info", "Scenario finished", "info");
    this.emit();
    const s = this.summary();
    this.listeners.forEach((l) => l.finished(s));
  }

  stop() {
    if (this.status !== "finished") this.finish();
  }

  summary(): Summary {
    const A = this.A.kpi();
    const B = this.B.kpi();
    return { run_id: this.id, scenario: this.def.id, seed: this.seed, status: this.status, clock: this.clock(), sla_min: this.def.sla_min, kpi: { A, B }, series: this.series, targets: computeTargets(A, B) };
  }
}

export function computeTargets(A: Kpi, B: Kpi): Target[] {
  const dAvg = A.avg_delivery_min ? ((A.avg_delivery_min - B.avg_delivery_min) / A.avg_delivery_min) * 100 : 0;
  const dOn = A.on_time_pct ? ((B.on_time_pct - A.on_time_pct) / A.on_time_pct) * 100 : 0;
  return [
    { id: "delivery_gain", name: "Faster deliveries", target: "≥15% lower avg delivery time OR ≥20% higher on-time rate", value: `${dAvg >= 0 ? "−" : "+"}${r1(Math.abs(dAvg))}% avg time · ${dOn >= 0 ? "+" : "−"}${r1(Math.abs(dOn))}% on-time`, pass: dAvg >= 15 || dOn >= 20 },
    { id: "cost", name: "Cost per order", target: "SwiftGrid cost/order ≤ baseline", value: `₹${r1(B.cost_per_order)} vs ₹${r1(A.cost_per_order)}`, pass: B.cost_per_order <= A.cost_per_order },
    { id: "latency", name: "Decision latency", target: "p95 decision latency < 2000 ms", value: `${Math.round(B.decision_p95_ms)} ms`, pass: B.decision_p95_ms < 2000 },
    { id: "eta_mae", name: "ETA accuracy", target: "ETA mean absolute error < 2 min", value: `${r2(B.eta_mae_min)} min`, pass: B.eta_mae_min < 2 },
    { id: "safety", name: "Rider safety", target: "0 safety violations (no speed pressure)", value: `${B.safety_violations} violations`, pass: B.safety_violations === 0 },
  ];
}

// ---------------------------------------------------------------- public mock API
const runs = new Map<string, MRun>();

export async function mockStartRun(body: { scenario: string; seed: number; speed: number }): Promise<RunInfo> {
  const st = await loadStatic();
  const def = SCENARIOS.find((s) => s.id === body.scenario) ?? SCENARIOS[0];
  runs.forEach((r) => r.status !== "finished" && r.stop());
  const id = `mock-${def.id}-${body.seed}-${Date.now().toString(36)}`;
  runs.set(id, new MRun(id, def, body.seed, body.speed, st));
  return { run_id: id, scenario: def.id, seed: body.seed, speed: body.speed, start_clock: def.start_clock, end_clock: def.end_clock, sla_min: def.sla_min };
}

function getRun(id: string) {
  const r = runs.get(id);
  if (!r) throw new Error(`run ${id} not found`);
  return r;
}

export async function mockRuns(): Promise<RunListItem[]> {
  return [...runs.values()].map((r) => ({ run_id: r.id, scenario: r.def.id, seed: r.seed, status: r.status, clock: r.clock(), progress: r.t / r.duration }));
}

export async function mockControl(id: string, action: ControlAction, speed?: number): Promise<ControlResponse> {
  const r = getRun(id);
  if (action === "pause" && r.status === "running") r.status = "paused";
  if (action === "resume" && r.status === "paused") r.status = "running";
  if (action === "stop") r.stop();
  if (action === "speed" && speed) r.speed = speed;
  if (r.status === "paused") r.listeners.forEach((l) => l.frame({ ...r.frame(), status: "paused" }));
  return { ok: true, status: r.status, speed: r.speed };
}

export async function mockDisrupt(id: string, type: DisruptType, params?: DisruptParams) {
  return { ok: true, event: getRun(id).disrupt(type, params) };
}

export async function mockOrder(id: string, lat: number, lon: number, items: string[]): Promise<OrderResponse> {
  const r = getRun(id);
  const node = r.st.graph.nearestNode(lat, lon);
  const o = r.makeOrder(node, Math.max(1, Math.min(8, items.length)), true);
  const { b } = r.inject(o);
  const stores = r.st.raw.stores;
  const chosen = stores[b.storeIdx];
  const base = stores[b.baseline.idx];
  return {
    order_id: o.id,
    quote: { eta_min: r1(b.quote), store_id: chosen.id, store_name: chosen.name, explanation: b.decision?.reason ?? "" },
    baseline_quote: { eta_min: r1(b.baseline.eta), store_id: base.id, store_name: base.name },
  };
}

export async function mockGetOrder(id: string, orderId: number) {
  const r = getRun(id);
  return { A: r.A.view(orderId), B: r.B.view(orderId) };
}

export async function mockSummary(id: string): Promise<Summary> {
  return getRun(id).summary();
}

export function mockSubscribe(id: string, frame: (f: Frame) => void, finished: (s: Summary) => void): () => void {
  const r = runs.get(id);
  if (!r) return () => {};
  const l = { frame, finished };
  r.listeners.add(l);
  return () => r.listeners.delete(l);
}

export function mockHasRun(id: string) {
  return runs.has(id);
}

// ---------------------------------------------------------------- mock evaluation (synthetic, seeded)
const jobs = new Map<string, EvalResult>();

function synthKpi(rng: Rng, policy: "A" | "B" | string, scen: string): Kpi {
  const hard = scen === "monsoon_evening" ? 1.25 : scen === "rider_crunch" ? 1.18 : scen === "match_night" ? 1.15 : 1;
  const j = () => 0.94 + rng() * 0.12;
  const k = emptyKpi();
  const isA = policy === "A" || policy === "baseline";
  const gain = isA ? 1 : policy === "no_batching" ? 0.84 : policy === "no_ml_eta" ? 0.8 : policy === "no_reposition" ? 0.82 : 0.74;
  k.orders_total = Math.round(520 * hard * j());
  k.avg_delivery_min = r1(17.8 * hard * gain * j());
  k.p90_delivery_min = r1(k.avg_delivery_min * 1.55);
  k.on_time_pct = r1(Math.min(98, (isA ? 61 : 61 / gain ** 1.6) / hard ** 1.4 * j()));
  k.cancelled = Math.round((isA ? 22 : 7) * hard * j());
  k.delivered = k.orders_total - k.cancelled;
  k.late = Math.round(k.delivered * (1 - k.on_time_pct / 100));
  k.eta_mae_min = r2(isA ? 4.1 * hard * j() : (policy === "no_ml_eta" ? 2.7 : 1.35) * j());
  k.cost_per_order = r1((isA ? 54 : 54 * (0.78 + (gain - 0.74))) * hard * j());
  k.orders_per_rider_hour = r2((isA ? 1.9 : 2.35) * j());
  k.rider_utilization_pct = r1((isA ? 71 : 78) * j());
  k.batched_pct = isA || policy === "no_batching" ? 0 : r1(14 * j());
  k.decision_p50_ms = isA ? 0.4 : r1(38 * j());
  k.decision_p95_ms = isA ? 1.1 : r1(212 * j());
  k.decision_max_ms = isA ? 3 : r1(640 * j());
  k.max_speed_kmh = 31;
  return k;
}

function avgKpi(list: Kpi[]): Kpi {
  const out = emptyKpi();
  (Object.keys(out) as (keyof Kpi)[]).forEach((key) => {
    out[key] = r2(list.reduce((a, k) => a + k[key], 0) / Math.max(1, list.length));
  });
  return out;
}

export async function mockEvaluate(req: EvalRequest): Promise<{ job_id: string }> {
  const scenarios = req.scenarios?.length ? req.scenarios : SCENARIOS.map((s) => s.id);
  const seeds = req.seeds?.length ? req.seeds : [1, 2, 3];
  const job_id = `mockjob-${Date.now().toString(36)}`;
  const res: EvalResult = { job_id, status: "queued", progress: 0, runs: [], aggregate: [], targets: [] };
  jobs.set(job_id, res);
  (async () => {
    await sleep(500);
    res.status = "running";
    const totalSteps = scenarios.length * seeds.length + (req.ablation ? 4 : 0);
    let done = 0;
    for (const sc of scenarios) {
      for (const seed of seeds) {
        await sleep(450);
        const rng = mulberry32(seed * 1000 + sc.length);
        res.runs.push({ scenario: sc, seed, policy: "baseline", kpi: synthKpi(rng, "A", sc) });
        res.runs.push({ scenario: sc, seed, policy: "swiftgrid", kpi: synthKpi(rng, "B", sc) });
        res.progress = ++done / totalSteps;
      }
      const A = avgKpi(res.runs.filter((r) => r.scenario === sc && r.policy === "baseline").map((r) => r.kpi));
      const B = avgKpi(res.runs.filter((r) => r.scenario === sc && r.policy === "swiftgrid").map((r) => r.kpi));
      res.aggregate.push({
        scenario: sc, A, B,
        delta: {
          avg_delivery_pct: r1(((B.avg_delivery_min - A.avg_delivery_min) / A.avg_delivery_min) * 100),
          on_time_pp: r1(B.on_time_pct - A.on_time_pct),
          cost_pct: r1(((B.cost_per_order - A.cost_per_order) / A.cost_per_order) * 100),
        },
      });
    }
    if (req.ablation) {
      res.ablation = [];
      for (const v of ["baseline", "swiftgrid_full", "no_batching", "no_ml_eta", "no_reposition"]) {
        await sleep(300);
        const rng = mulberry32(99 + v.length);
        res.ablation.push({ variant: v, kpi: synthKpi(rng, v === "baseline" ? "A" : v === "swiftgrid_full" ? "B" : v, "evening_rush") });
        res.progress = Math.min(1, ++done / totalSteps);
      }
    }
    const allA = avgKpi(res.aggregate.map((a) => a.A));
    const allB = avgKpi(res.aggregate.map((a) => a.B));
    res.targets = computeTargets(allA, allB);
    res.progress = 1;
    res.status = "done";
  })();
  return { job_id };
}

export async function mockEvalStatus(job: string): Promise<EvalResult> {
  const r = jobs.get(job);
  if (!r) throw new Error("job not found");
  return JSON.parse(JSON.stringify(r)) as EvalResult;
}

