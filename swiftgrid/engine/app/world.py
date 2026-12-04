"""SimPy digital twin of one zone: dark stores, pickers, riders, orders, disruptions.

Two World instances (baseline / SwiftGrid) are created with the same seed. All demand and all per-order
noise come from deterministic RNGs keyed by (seed, order id, leg), so both worlds see identical inputs and
only the dispatch policy differs.
"""
from __future__ import annotations

import math
import time
from collections import deque
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

import numpy as np
import simpy

from .scenario import (CAT_MEMBERS, N_SKU, SKU_CAT, SKU_POP, Scenario, congestion, demand_weights,
                       det_rng, hour_profile)

if TYPE_CHECKING:
    from .policies import Policy
    from .zone import Zone

HANDOFF_STORE_S = 45.0
HANDOFF_CUST_S = 60.0
CANCEL_AFTER_S = 45 * 60
DISPATCH_EVERY_S = 10.0
BREAK_AFTER_DELIVERIES = 12
BREAK_AFTER_WORK_S = 2.5 * 3600
BREAK_S = 10 * 60
SPEED_LIMIT_KMH = 40.0
RAIN_TRAVEL = 1.35
RAIN_DEMAND = 1.2
FREE_KMH_FOR_DISTANCE = 20.0

# cost model (INR)
COST_TRIP = 25.0
COST_PER_KM = 6.0
COST_WAIT_PER_MIN = 1.0
COST_PICK_ORDER = 6.0
COST_PICK_ITEM = 1.2
COST_CANCEL = 40.0

ORDER_STATE_CODE = {"queued": 0, "picking": 1, "ready": 2, "out": 3}
RIDER_STATE_CODE = {"idle": 0, "to_store": 1, "waiting": 2, "delivering": 3, "returning": 4, "break": 5, "offline": 6}


@dataclass(eq=False)
class Order:
    id: int
    node: int
    lat: float
    lon: float
    items: np.ndarray
    created: float
    ready_ev: simpy.Event | None = None
    store: int = -1
    state: str = "new"            # new|queued|picking|ready|out|delivered|cancelled|split
    rider: int | None = None
    exp_pick: float = 0.0
    ready_est: float = 0.0
    quote_min: float | None = None
    t_pick_start: float | None = None
    t_ready: float | None = None
    t_pickup: float | None = None
    t_delivered: float | None = None
    parent: "Order | None" = None
    children: list = field(default_factory=list)
    substituted: int = 0
    batched: bool = False
    cancel_reason: str | None = None
    injected: bool = False

    @property
    def age(self) -> float:
        return 0.0


@dataclass(eq=False)
class Task:
    id: int
    store: int
    orders: list[Order]


@dataclass(eq=False)
class Rider:
    id: int
    home: int
    node: int
    status: str = "idle"
    task: Task | None = None
    wake: simpy.Event | None = None
    leg: tuple | None = None       # (coords, frac, marks, t0, dur)
    leg_end: float = 0.0
    leg_dest: int = -1
    target_store: int = -1
    est_free_at: float = 0.0
    dest_node: int = -1
    leaving: bool = False
    offline: bool = False
    online_from: float = 0.0
    online_to: float | None = None
    busy_s: float = 0.0
    deliveries_since_break: int = 0
    work_start: float = 0.0
    deliveries: int = 0


@dataclass(eq=False)
class StoreState:
    idx: int
    id: str
    name: str
    node: int
    pickers: int
    queue: simpy.Store
    inv: np.ndarray
    init_inv: np.ndarray
    picking: set = field(default_factory=set)
    ready: set = field(default_factory=set)
    blocked_until: np.ndarray | None = None


class World:
    def __init__(self, zone: "Zone", scen: Scenario, seed: int, policy: "Policy", label: str,
                 ml=None, demand_w: np.ndarray | None = None) -> None:
        self.zone, self.scen, self.seed, self.policy, self.label, self.ml = zone, scen, seed, policy, label, ml
        self.env = simpy.Environment()
        self.rng = np.random.default_rng([seed, 1])          # demand stream only
        self.cdf = np.cumsum(demand_w if demand_w is not None else demand_weights(zone))
        self.rain = False
        self.surge = 1.0
        self.surge_until: float | None = None
        self._next_id = 1
        self._task_id = 1
        self.orders: dict[int, Order] = {}
        self.active: dict[int, Order] = {}
        self.events: list[dict] = []
        self.decisions: list[dict] = []
        self.catchment = np.argmin(zone.from_store, axis=0)   # nearest store per node
        self.recent_by_store = [deque() for _ in zone.stores]
        self.recent_orders: deque = deque()                     # (t, node)
        self.recent15: deque = deque()                          # order times, last 15 min
        # metrics
        self.m_total = 0
        self.m_delivered: list[float] = []
        self.m_eta_err: list[float] = []
        self.m_late = 0
        self.m_cancel = 0
        self.m_cost = 0.0
        self.m_batched_orders = 0
        self.m_subs = 0
        self.m_splits = 0
        self.m_max_kmh = 0.0
        self.m_violations = 0
        self.m_peak_active = 0
        self.m_decision_ms: deque = deque(maxlen=20000)

        rng_inv = np.random.default_rng([seed, 2])
        self.stores: list[StoreState] = []
        for s in zone.stores:
            base = np.maximum(3, np.round(SKU_POP * 900 * rng_inv.uniform(0.8, 1.2, N_SKU))).astype(int)
            pk = max(1, int(round(s["pickers"] * scen.picker_mult)))
            self.stores.append(StoreState(idx=s["idx"], id=s["id"], name=s["name"], node=s["node"], pickers=pk,
                                          queue=simpy.Store(self.env), inv=base.copy(), init_inv=base.copy(),
                                          blocked_until=np.zeros(N_SKU)))
        # riders spread across stores proportional to pickers
        weights = np.array([s.pickers for s in self.stores], dtype=float)
        alloc = np.floor(weights / weights.sum() * scen.riders).astype(int)
        while alloc.sum() < scen.riders:
            alloc[int(np.argmax(weights / weights.sum() * scen.riders - alloc))] += 1
        self.riders: list[Rider] = []
        for si, k in enumerate(alloc):
            for _ in range(k):
                r = Rider(id=len(self.riders) + 1, home=si, node=self.stores[si].node, target_store=si)
                r.wake = self.env.event()
                self.riders.append(r)

        for st in self.stores:
            for _ in range(st.pickers):
                self.env.process(self._picker(st))
        for r in self.riders:
            self.env.process(self._rider(r))
        self.env.process(self._generator())
        self.env.process(self._dispatcher())
        self.env.process(self._restocker())
        for minute, typ, params in scen.events:
            self.env.process(self._scheduled(minute * 60, typ, params))

    # ------------------------------------------------------------------ helpers
    @property
    def now(self) -> float:
        return self.env.now

    def clock(self, t: float | None = None) -> str:
        return self.scen.clock(self.now if t is None else t)

    def factor(self) -> float:
        return congestion(self.scen.hour(self.now)) * (RAIN_TRAVEL if self.rain else 1.0)

    def demand_mult(self) -> float:
        if self.surge_until is not None and self.now >= self.surge_until:
            self.surge, self.surge_until = 1.0, None
        return self.surge * (RAIN_DEMAND if self.rain else 1.0)

    def note(self, kind: str, text: str, severity: str = "info") -> None:
        self.events.append({"t": round(self.now, 1), "clock": self.clock(), "kind": kind, "text": text,
                            "severity": severity})

    def exp_pick(self, n_items: int) -> float:
        return 45.0 + 10.0 * n_items

    def store_backlog_s(self, st: StoreState) -> float:
        b = sum(o.exp_pick for o in st.queue.items if o.state == "queued")
        b += sum(max(10.0, (o.t_pick_start or self.now) + o.exp_pick - self.now) for o in st.picking)
        return b / st.pickers

    def available_riders(self) -> list[Rider]:
        return [r for r in self.riders if r.task is None and not r.offline and not r.leaving
                and r.status in ("idle", "returning")]

    def rider_node(self, r: Rider) -> int:
        if r.status == "returning" and r.leg is not None:
            return self._leg_node_now(r)
        return r.node

    def _leg(self, r: Rider) -> tuple:
        if r.leg[0] is None:
            _, a, b, t0, dur = r.leg
            coords, frac, marks, _ = self.zone.path_profile(a, b)
            r.leg = (coords, frac, marks, t0, dur)
        return r.leg

    def _leg_node_now(self, r: Rider) -> int:
        coords, frac, marks, t0, dur = self._leg(r)
        if dur <= 0:
            return r.leg_dest
        f = (self.now - t0) / dur
        k = int(np.searchsorted(marks[0], f, side="right")) - 1
        k = max(0, min(k, marks.shape[1] - 1))
        return int(marks[1][k])

    def rider_pos(self, r: Rider) -> tuple[float, float]:
        if r.leg is not None and r.status in ("to_store", "delivering", "returning"):
            coords, frac, marks, t0, dur = self._leg(r)
            f = 1.0 if dur <= 0 else min(1.0, max(0.0, (self.now - t0) / dur))
            k = int(np.searchsorted(frac, f))
            if k <= 0:
                return float(coords[0][0]), float(coords[0][1])
            if k >= len(frac):
                return float(coords[-1][0]), float(coords[-1][1])
            f0, f1 = frac[k - 1], frac[k]
            a = 0.0 if f1 <= f0 else (f - f0) / (f1 - f0)
            p = coords[k - 1] + (coords[k] - coords[k - 1]) * a
            return float(p[0]), float(p[1])
        return float(self.zone.lat[r.node]), float(self.zone.lon[r.node])

    def rider_route(self, r: Rider, max_pts: int = 24) -> list | None:
        if r.leg is None or r.status not in ("to_store", "delivering", "returning"):
            return None
        coords, frac, marks, t0, dur = self._leg(r)
        f = 1.0 if dur <= 0 else (self.now - t0) / dur
        k = int(np.searchsorted(frac, f))
        rest = coords[k:]
        if len(rest) == 0:
            return None
        if len(rest) > max_pts:
            idx = np.linspace(0, len(rest) - 1, max_pts).astype(int)
            rest = rest[idx]
        pos = self.rider_pos(r)
        return [[round(pos[0], 5), round(pos[1], 5)]] + [[round(float(a), 5), round(float(b), 5)] for a, b in rest]

    def travel_s(self, a: int, b: int, key: tuple, kind: str) -> float:
        """Realised travel time: shortest path x congestion x rain x per-trip noise (identical across worlds)."""
        if kind == "to_store":
            base = float(self.zone.to_store[key[0]][a]) if key[0] >= 0 else self.zone.time_s(a, b)
        else:
            base = self.zone.time_s(a, b)
        if not np.isfinite(base):
            base = 900.0
        noise = float(np.clip(det_rng(self.seed, *key[1:]).lognormal(0.0, 0.12), 0.85, 1.6))
        f = self.factor() * noise
        kmh = self.zone.max_edge_kmh / f
        self.m_max_kmh = max(self.m_max_kmh, kmh)
        if kmh > SPEED_LIMIT_KMH:
            self.m_violations += 1
        self.m_cost += COST_PER_KM * base / 3600 * FREE_KMH_FOR_DISTANCE
        return base * f

    def _start_leg(self, r: Rider, a: int, b: int, dur: float) -> None:
        r.leg = (None, a, b, self.now, dur)   # geometry resolved lazily (only needed for live view)
        r.leg_end = self.now + dur
        r.leg_dest = b

    # ------------------------------------------------------------------ order lifecycle
    def new_order(self, node: int, items: np.ndarray, injected: bool = False, oid: int | None = None) -> Order:
        if oid is None:
            oid = self._next_id
            self._next_id += 1
        o = Order(id=oid, node=node, lat=float(self.zone.lat[node]), lon=float(self.zone.lon[node]),
                  items=items, created=self.now, injected=injected)
        o.ready_ev = self.env.event()
        o.exp_pick = self.exp_pick(len(items))
        self.orders[o.id] = o
        self.m_total += 1
        cs = int(self.catchment[node])
        self.recent_by_store[cs].append(self.now)
        self.recent_orders.append((self.now, node))
        self.recent15.append(self.now)
        while self.recent15 and self.now - self.recent15[0] > 900:
            self.recent15.popleft()
        t0 = time.perf_counter()
        try:
            self.policy.on_order(self, o)
        finally:
            self.m_decision_ms.append((time.perf_counter() - t0) * 1000)
        return o

    def has_all(self, st: StoreState, items: np.ndarray) -> bool:
        return bool(np.all(st.inv[items] > 0))

    def assign_store(self, o: Order, s: int, quote_min: float | None) -> None:
        st = self.stores[s]
        st.inv[o.items] -= 1
        o.store = s
        o.state = "queued"
        o.quote_min = quote_min
        o.ready_est = self.now + self.store_backlog_s(st) + o.exp_pick
        self.active[o.id] = o
        st.queue.put(o)

    def cancel(self, o: Order, reason: str) -> None:
        if o.state in ("delivered", "cancelled"):
            return
        prev = o.state
        o.state = "cancelled"
        o.cancel_reason = reason
        self.active.pop(o.id, None)
        if o.store >= 0:
            st = self.stores[o.store]
            if prev == "queued":
                st.inv[o.items] += 1
                if o in st.queue.items:
                    st.queue.items.remove(o)
            st.ready.discard(o)
        root = o.parent or o
        if o.parent is not None:
            for c in o.parent.children:
                if c is not o and c.state not in ("delivered", "cancelled"):
                    self.cancel(c, reason)
            if root.state != "cancelled":
                root.state = "cancelled"
                root.cancel_reason = reason
                self.m_cancel += 1
                self.m_cost += COST_CANCEL
        else:
            self.m_cancel += 1
            self.m_cost += COST_CANCEL

    def split(self, o: Order, parts: list[tuple[int, np.ndarray]], quote_min: float | None) -> list[Order]:
        o.state = "split"
        o.quote_min = quote_min
        kids = []
        for k, (s, items) in enumerate(parts):
            c = Order(id=o.id * 100 + k + 1 + 50_000_000, node=o.node, lat=o.lat, lon=o.lon, items=items,
                      created=o.created, parent=o, injected=o.injected)
            c.ready_ev = self.env.event()
            c.exp_pick = self.exp_pick(len(items))
            o.children.append(c)
            self.orders[c.id] = c
            self.assign_store(c, s, quote_min)
            kids.append(c)
        self.m_splits += 1
        return kids

    def _deliver(self, o: Order) -> None:
        o.state = "delivered"
        o.t_delivered = self.now
        self.active.pop(o.id, None)
        root = o
        if o.parent is not None:
            if not all(c.state == "delivered" for c in o.parent.children):
                return
            root = o.parent
            root.state = "delivered"
            root.t_delivered = self.now
        mins = (self.now - root.created) / 60
        self.m_delivered.append(mins)
        if mins > self.scen.sla_min:
            self.m_late += 1
        if root.quote_min is not None:
            self.m_eta_err.append(abs(mins - root.quote_min))

    def assign_rider(self, r: Rider, store: int, orders: list[Order], est_free_at: float) -> None:
        t = Task(id=self._task_id, store=store, orders=orders)
        self._task_id += 1
        for o in orders:
            o.rider = r.id
            if len(orders) > 1:
                o.batched = True
        if len(orders) > 1:
            self.m_batched_orders += len(orders)
        r.task = t
        r.est_free_at = est_free_at
        r.dest_node = orders[-1].node
        if r.wake is not None and not r.wake.triggered:
            r.wake.succeed()

    # ------------------------------------------------------------------ processes
    def _generator(self):
        scen = self.scen
        lam_max = scen.base_rate * 1.4 * 2.4 / 60.0
        while True:
            dt = self.rng.exponential(1.0 / lam_max)
            yield self.env.timeout(dt)
            if self.now >= scen.duration_s:
                return
            lam = scen.base_rate * hour_profile(scen.hour(self.now)) * self.demand_mult() / 60.0
            u = self.rng.random()
            node = int(np.searchsorted(self.cdf, self.rng.random()))
            node = min(node, self.zone.n - 1)
            k = 1 + min(9, int(self.rng.poisson(2.3)))
            items = self.rng.choice(N_SKU, size=k, replace=False, p=SKU_POP)
            if u < min(1.0, lam / lam_max):
                self.new_order(node, np.sort(items))

    def _picker(self, st: StoreState):
        while True:
            o = yield st.queue.get()
            if o.state != "queued":
                continue
            o.state = "picking"
            o.t_pick_start = self.now
            o.ready_est = self.now + o.exp_pick
            st.picking.add(o)
            noise = float(det_rng(self.seed, o.id, 11).lognormal(0.0, 0.25)) / math.exp(0.25 ** 2 / 2)
            self.m_cost += COST_PICK_ORDER + COST_PICK_ITEM * len(o.items)
            yield self.env.timeout(o.exp_pick * noise)
            st.picking.discard(o)
            if o.state != "picking":
                continue
            o.state = "ready"
            o.t_ready = self.now
            st.ready.add(o)
            o.ready_ev.succeed()

    def _rider(self, r: Rider):
        env = self.env
        while True:
            if r.task is None:
                if r.leaving:
                    r.leaving = False
                    r.offline = True
                    r.status = "offline"
                    r.leg = None
                    r.online_to = self.now
                    r.wake = env.event()
                    yield r.wake
                    continue
                r.wake = env.event()
                if r.status == "returning" and r.leg is not None and r.leg_end > self.now:
                    yield r.wake | env.timeout(r.leg_end - self.now)
                    if r.task is None and self.now >= r.leg_end - 1e-6:
                        r.node = r.leg_dest
                        r.leg = None
                        r.status = "idle"
                    else:
                        r.node = self._leg_node_now(r)
                        r.leg = None
                        if r.task is None:
                            r.status = "idle"
                else:
                    if r.status == "returning":
                        r.node = r.leg_dest if r.leg_dest >= 0 else r.node
                        r.leg = None
                        r.status = "idle"
                    yield r.wake
                continue

            task = r.task
            st = self.stores[task.store]
            t_start = self.now
            self.m_cost += COST_TRIP
            r.status = "to_store"
            dur = self.travel_s(r.node, st.node, (task.store, r.id, task.id, 1), "to_store")
            self._start_leg(r, r.node, st.node, dur)
            if dur > 0:
                yield env.timeout(dur)
            r.node = st.node
            r.leg = None
            r.status = "waiting"
            t_wait = self.now
            evs = [o.ready_ev for o in task.orders if o.state not in ("cancelled",)]
            pending = [e for e in evs if not e.triggered]
            if pending:
                yield simpy.AllOf(env, pending)
            yield env.timeout(HANDOFF_STORE_S)
            self.m_cost += COST_WAIT_PER_MIN * (self.now - t_wait) / 60
            for o in task.orders:
                if o.state == "ready":
                    o.state = "out"
                    o.t_pickup = self.now
                st.ready.discard(o)
            r.status = "delivering"
            cur = st.node
            for o in task.orders:
                if o.state != "out":
                    continue
                dur = self.travel_s(cur, o.node, (-1, r.id, o.id, 2), "drop")
                self._start_leg(r, cur, o.node, dur)
                if dur > 0:
                    yield env.timeout(dur)
                cur = o.node
                r.node = cur
                yield env.timeout(HANDOFF_CUST_S)
                self._deliver(o)
                r.deliveries += 1
                r.deliveries_since_break += 1
            r.node = cur
            r.leg = None
            r.busy_s += self.now - t_start
            r.task = None
            if r.deliveries_since_break >= BREAK_AFTER_DELIVERIES or self.now - r.work_start >= BREAK_AFTER_WORK_S:
                r.status = "break"
                yield env.timeout(BREAK_S)
                r.deliveries_since_break = 0
                r.work_start = self.now
            if r.leaving:
                r.status = "idle"
                continue
            tgt = self.policy.return_target(self, r)
            r.target_store = tgt
            tnode = self.stores[tgt].node
            dur = self.travel_s(cur, tnode, (tgt, r.id, task.id, 3), "to_store")
            r.status = "returning"
            self._start_leg(r, cur, tnode, dur)

    def _dispatcher(self):
        while True:
            yield self.env.timeout(DISPATCH_EVERY_S)
            self.m_peak_active = max(self.m_peak_active, len(self.active))
            # customer cancellations: unassigned orders waiting too long
            for o in list(self.active.values()):
                if o.rider is None and self.now - o.created > CANCEL_AFTER_S:
                    self.cancel(o, "timeout")
            t0 = time.perf_counter()
            n = self.policy.dispatch(self)
            if n:
                per = (time.perf_counter() - t0) * 1000 / n
                self.m_decision_ms.extend([per] * min(n, 50))

    def _restocker(self):
        while True:
            yield self.env.timeout(30 * 60)
            for st in self.stores:
                low = (st.inv < 0.3 * st.init_inv) & (st.blocked_until <= self.now)
                st.inv[low] = st.init_inv[low]

    def _scheduled(self, at: float, typ: str, params: dict):
        yield self.env.timeout(at)
        self.apply_disruption(typ, params)

    # ------------------------------------------------------------------ disruptions
    def apply_disruption(self, typ: str, params: dict | None = None) -> dict:
        params = params or {}
        if typ == "rain":
            self.rain = True
            self.note("rain", "Heavy rain: travel times +35%, demand +20%", "warn")
        elif typ == "rain_stop":
            self.rain = False
            self.note("rain_stop", "Rain stopped", "info")
        elif typ == "surge":
            m = float(params.get("multiplier", 1.6))
            mins = float(params.get("minutes", 45))
            self.surge = m
            self.surge_until = self.now + mins * 60
            self.note("surge", f"Demand surge x{m:.1f} for {mins:.0f} min", "warn")
        elif typ == "rider_shortage":
            k = int(params.get("count", 6))
            online = [r for r in self.riders if not r.offline and not r.leaving]
            online.sort(key=lambda r: -r.id)
            for r in online[:k]:
                r.leaving = True
                if r.task is None and r.wake is not None and not r.wake.triggered:
                    r.wake.succeed()
            self.note("rider_shortage", f"{min(k, len(online))} riders went offline", "crit")
        elif typ == "stockout":
            sid = params.get("store_id", "S1")
            s = next((x for x in self.stores if x.id == sid), self.stores[0])
            top = np.argsort(-SKU_POP)[:18]
            extra = det_rng(self.seed, 77, s.idx, int(self.now)).choice(N_SKU, 12, replace=False)
            idx = np.unique(np.concatenate([top, extra]))
            s.inv[idx] = 0
            s.blocked_until[idx] = self.now + 75 * 60
            self.note("stockout", f"Stock-out at {s.name}: {len(idx)} popular SKUs at zero for 75 min", "crit")
        else:
            self.note("info", f"Unknown disruption {typ}")
        return self.events[-1]

    # ------------------------------------------------------------------ metrics
    def kpi(self) -> dict:
        d = np.asarray(self.m_delivered) if self.m_delivered else np.zeros(0)
        delivered = len(d)
        denom = delivered + self.m_cancel
        online_h = 0.0
        busy = 0.0
        for r in self.riders:
            end = r.online_to if r.online_to is not None else self.now
            online_h += max(0.0, end - r.online_from) / 3600
            busy += r.busy_s + ((self.now - (r.leg[3] if r.leg else self.now)) if r.task else 0.0)
        ms = np.asarray(self.m_decision_ms) if self.m_decision_ms else np.zeros(1)
        return {
            "orders_total": int(self.m_total),
            "delivered": int(delivered),
            "active": int(len(self.active)),
            "cancelled": int(self.m_cancel),
            "late": int(self.m_late),
            "on_time_pct": round(100.0 * (delivered - self.m_late) / denom, 2) if denom else 0.0,
            "avg_delivery_min": round(float(d.mean()), 2) if delivered else 0.0,
            "p90_delivery_min": round(float(np.percentile(d, 90)), 2) if delivered else 0.0,
            "eta_mae_min": round(float(np.mean(self.m_eta_err)), 2) if self.m_eta_err else 0.0,
            "cost_per_order": round(self.m_cost / delivered, 2) if delivered else 0.0,
            "orders_per_rider_hour": round(delivered / online_h, 2) if online_h > 0 else 0.0,
            "rider_utilization_pct": round(100.0 * min(1.0, busy / (online_h * 3600)), 1) if online_h > 0 else 0.0,
            "batched_pct": round(100.0 * self.m_batched_orders / max(1, delivered + len(self.active)), 1),
            "substitutions": int(self.m_subs),
            "splits": int(self.m_splits),
            "safety_violations": int(self.m_violations),
            "max_speed_kmh": round(self.m_max_kmh, 1),
            "decision_p50_ms": round(float(np.percentile(ms, 50)), 3),
            "decision_p95_ms": round(float(np.percentile(ms, 95)), 3),
            "decision_max_ms": round(float(ms.max()), 3),
        }

    def run_to_completion(self, drain_s: float = 50 * 60) -> None:
        self.env.run(until=self.scen.duration_s)
        end = self.scen.duration_s + drain_s
        while self.active and self.now < end:
            self.env.run(until=min(end, self.now + 60))
