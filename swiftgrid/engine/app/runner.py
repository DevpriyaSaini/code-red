"""Live lockstep runs (baseline A vs SwiftGrid B) streamed as frames, plus headless evaluation jobs."""
from __future__ import annotations

import json
import os
import threading
import time
import uuid
from collections import Counter

import numpy as np

from .ml import get_models
from .policies import BaselinePolicy, SwiftGridPolicy
from .scenario import SCENARIOS, SKU_INDEX, Scenario
from .world import ORDER_STATE_CODE, RIDER_STATE_CODE, World
from .zone import get_zone

TICK_S = 0.2
DRAIN_S = 50 * 60
MAX_LIVE = 4


# ---------------------------------------------------------------- redis publisher (optional)
class Publisher:
    def __init__(self) -> None:
        self.url = os.environ.get("REDIS_URL", "redis://localhost:6379")
        self.r = None
        self._next_try = 0.0

    def _client(self):
        if self.r is None and time.time() >= self._next_try:
            try:
                import redis
                c = redis.Redis.from_url(self.url, socket_connect_timeout=1, socket_timeout=2)
                c.ping()
                self.r = c
            except Exception:
                self.r = None
                self._next_try = time.time() + 10
        return self.r

    def publish(self, channel: str, payload: dict) -> None:
        c = self._client()
        if c is None:
            return
        try:
            c.publish(channel, json.dumps(payload, separators=(",", ":")))
        except Exception:
            self.r = None
            self._next_try = time.time() + 5


PUBLISHER = Publisher()


# ---------------------------------------------------------------- targets
def targets(A: dict, B: dict, peak_active: int | None = None) -> list[dict]:
    out = []
    a_avg, b_avg = A["avg_delivery_min"], B["avg_delivery_min"]
    dt = (a_avg - b_avg) / a_avg * 100 if a_avg else 0.0
    rel_ot = (B["on_time_pct"] - A["on_time_pct"]) / A["on_time_pct"] * 100 if A["on_time_pct"] else 0.0
    cost_ok = B["cost_per_order"] <= A["cost_per_order"]
    out.append({"id": "delivery_gain", "name": "Delivery improvement",
                "target": "≥15% lower avg delivery time OR ≥20% higher on-time rate, same scenario",
                "value": f"{dt:.1f}% lower avg time · {rel_ot:+.1f}% on-time ({B['on_time_pct']-A['on_time_pct']:+.1f} pp)",
                "pass": bool(dt >= 15 or rel_ot >= 20)})
    cp = (B["cost_per_order"] - A["cost_per_order"]) / A["cost_per_order"] * 100 if A["cost_per_order"] else 0.0
    out.append({"id": "cost", "name": "Cost per order", "target": "No increase vs baseline",
                "value": f"₹{B['cost_per_order']:.1f} vs ₹{A['cost_per_order']:.1f} ({cp:+.1f}%)", "pass": bool(cost_ok)})
    lat = f"p95 {B['decision_p95_ms']:.1f} ms · max {B['decision_max_ms']:.1f} ms"
    if peak_active is not None:
        lat += f" · peak {peak_active} active orders"
    out.append({"id": "latency", "name": "Decision speed", "target": "< 2 s per order at 500+ active orders",
                "value": lat, "pass": bool(B["decision_p95_ms"] < 2000)})
    out.append({"id": "eta_mae", "name": "ETA accuracy", "target": "Mean absolute error < 2 min",
                "value": f"{B['eta_mae_min']:.2f} min (baseline quote {A['eta_mae_min']:.2f} min)",
                "pass": bool(0 < B["eta_mae_min"] < 2 or (B["eta_mae_min"] == 0 and B["delivered"] == 0))})
    out.append({"id": "safety", "name": "Rider safety", "target": "No unsafe speed / workload; breaks respected",
                "value": f"{A['safety_violations'] + B['safety_violations']} violations · max {max(A['max_speed_kmh'], B['max_speed_kmh']):.0f} km/h",
                "pass": bool(A["safety_violations"] == 0 and B["safety_violations"] == 0)})
    return out


# ---------------------------------------------------------------- live run
def _world_view(w: World) -> dict:
    riders, routes = [], []
    for r in w.riders:
        lat, lon = w.rider_pos(r)
        load = len(r.task.orders) if r.task else 0
        riders.append([r.id, round(lat, 5), round(lon, 5), RIDER_STATE_CODE.get(r.status, 0), load])
        rt = w.rider_route(r)
        if rt:
            routes.append([r.id, rt])
    stores = []
    for st in w.stores:
        q = sum(1 for o in st.queue.items if o.state == "queued")
        stores.append({"id": st.id, "queue": q, "picking": len(st.picking), "ready": len(st.ready),
                       "pickers": st.pickers, "stockouts": int(np.sum(st.inv <= 0))})
    orders = []
    for o in w.active.values():
        code = ORDER_STATE_CODE.get(o.state)
        if code is None:
            continue
        orders.append([o.id, round(o.lat, 5), round(o.lon, 5), code, o.store, int(w.now - o.created)])
    return {"riders": riders, "stores": stores, "orders": orders, "routes": routes, "kpi": w.kpi()}


class LiveRun:
    def __init__(self, scen: Scenario, seed: int, speed: float) -> None:
        self.id = uuid.uuid4().hex[:10]
        self.scen, self.seed, self.speed = scen, seed, float(speed)
        zone, ml = get_zone(), get_models()
        self.A = World(zone, scen, seed, BaselinePolicy(), "A", ml=ml)
        self.B = World(zone, scen, seed, SwiftGridPolicy(), "B", ml=ml)
        self.status = "running"
        self.lock = threading.Lock()
        self.series: list[dict] = []
        self.next_series = 0.0
        self.recent_decisions: list[dict] = []
        self.recent_events: list[dict] = []
        self.last_frame: dict | None = None
        self._inj = 0
        self.summary: dict | None = None
        self.thread = threading.Thread(target=self._loop, daemon=True)
        self.thread.start()

    @property
    def now(self) -> float:
        return self.B.now

    def progress(self) -> float:
        return float(min(1.0, self.now / self.scen.duration_s))

    def info(self) -> dict:
        return {"run_id": self.id, "scenario": self.scen.id, "seed": self.seed, "status": self.status,
                "clock": self.scen.clock(self.now), "progress": round(self.progress(), 4), "speed": self.speed}

    def _sample_series(self) -> dict | None:
        if self.now + 1e-6 < self.next_series:
            return None
        self.next_series = self.now + 300

        def pick(k):
            return {"on_time_pct": k["on_time_pct"], "avg_delivery_min": k["avg_delivery_min"],
                    "active": k["active"], "cost_per_order": k["cost_per_order"]}
        p = {"clock": self.scen.clock(self.now), "t": round(self.now, 1), "A": pick(self.A.kpi()), "B": pick(self.B.kpi())}
        self.series.append(p)
        return p

    def _hex(self) -> dict:
        dq = self.B.recent_orders
        while dq and self.now - dq[0][0] > 1800:
            dq.popleft()
        cells = self.A.zone.h3_cells
        c = Counter(cells[n] for _, n in dq)
        return {"cells": list(c.keys()), "counts": list(c.values())}

    def _frame(self) -> dict:
        ev = self.B.events[:]
        self.B.events.clear()
        self.A.events.clear()
        dec = self.B.decisions[:]
        self.B.decisions.clear()
        self.recent_events = (self.recent_events + ev)[-100:]
        self.recent_decisions = (self.recent_decisions + dec)[-200:]
        f = {"type": "frame", "run_id": self.id, "t": round(self.now, 1), "clock": self.scen.clock(self.now),
             "status": self.status, "speed": self.speed, "progress": round(self.progress(), 4),
             "weather": {"rain": self.B.rain, "surge": round(self.B.demand_mult() / (1.2 if self.B.rain else 1.0), 2)},
             "A": _world_view(self.A), "B": _world_view(self.B), "hex": self._hex(),
             "events": ev, "decisions": dec[-20:]}
        s = self._sample_series()
        if s:
            f["series"] = s
        return f

    def _done(self) -> bool:
        if self.now >= self.scen.duration_s + DRAIN_S:
            return True
        return self.now >= self.scen.duration_s and not self.A.active and not self.B.active

    def _loop(self) -> None:
        while self.status in ("running", "paused"):
            t0 = time.time()
            frame = None
            with self.lock:
                if self.status == "running":
                    target = self.now + self.speed * TICK_S
                    self.A.env.run(until=target)
                    self.B.env.run(until=target)
                    if self._done():
                        self.status = "finished"
                    frame = self._frame()
                    self.last_frame = frame
            if frame is not None:
                PUBLISHER.publish(f"swiftgrid:frames:{self.id}", frame)
            if self.status == "finished":
                self.summary = self.make_summary()
                PUBLISHER.publish("swiftgrid:events", {"type": "run_finished", "run_id": self.id, "summary": self.summary})
                break
            time.sleep(max(0.0, TICK_S - (time.time() - t0)))

    # --------------------------------------------------------- control
    def control(self, action: str, speed: float | None = None) -> dict:
        with self.lock:
            if action == "pause" and self.status == "running":
                self.status = "paused"
            elif action == "resume" and self.status == "paused":
                self.status = "running"
            elif action == "stop" and self.status in ("running", "paused"):
                self.status = "stopped"
            elif action == "speed" and speed:
                self.speed = float(max(1.0, min(1000.0, speed)))
        return {"ok": True, "status": self.status, "speed": self.speed}

    def disrupt(self, typ: str, params: dict | None) -> dict:
        with self.lock:
            self.A.apply_disruption(typ, params or {})
            return self.B.apply_disruption(typ, params or {})

    def inject_order(self, lat: float, lon: float, items: list[str]) -> dict:
        idx = np.array(sorted({SKU_INDEX[i] for i in items if i in SKU_INDEX}), dtype=int)
        if len(idx) == 0:
            raise ValueError("no valid items")
        with self.lock:
            self._inj += 1
            oid = 1_000_000 + self._inj
            node = self.B.zone.nearest_node(lat, lon)
            ob = self.B.new_order(node, idx, injected=True, oid=oid)
            oa = self.A.new_order(node, idx.copy(), injected=True, oid=oid)
            dec = next((d for d in reversed(self.B.decisions) if d["order_id"] == oid), None)
            sb = self.B.stores[ob.children[0].store if ob.children else ob.store] if (ob.store >= 0 or ob.children) else None
            sa = self.A.stores[oa.store] if oa.store >= 0 else None
            return {"order_id": oid,
                    "quote": {"eta_min": ob.quote_min, "store_id": sb.id if sb else None, "store_name": sb.name if sb else None,
                              "explanation": dec["reason"] if dec else ("Order could not be fulfilled" if ob.state == "cancelled" else "")},
                    "baseline_quote": {"eta_min": oa.quote_min, "store_id": sa.id if sa else None,
                                       "store_name": sa.name if sa else None}}

    def order_view(self, oid: int) -> dict:
        with self.lock:
            return {"A": _order_view(self.A, oid), "B": _order_view(self.B, oid)}

    def make_summary(self) -> dict:
        A, B = self.A.kpi(), self.B.kpi()
        return {"run_id": self.id, "scenario": self.scen.id, "seed": self.seed, "status": self.status,
                "clock": self.scen.clock(self.now), "sla_min": self.scen.sla_min, "kpi": {"A": A, "B": B},
                "series": self.series, "targets": targets(A, B, max(self.A.m_peak_active, self.B.m_peak_active)),
                "decisions": self.recent_decisions[-50:], "events": self.recent_events}


def _order_view(w: World, oid: int) -> dict | None:
    o = w.orders.get(oid)
    if o is None:
        return None
    parts = o.children or [o]
    state = o.state
    if o.children:
        states = [c.state for c in o.children]
        order = ["queued", "picking", "ready", "out", "delivered"]
        state = "cancelled" if "cancelled" in states else min(states, key=lambda s: order.index(s) if s in order else 0)
    rider_pos = None
    rider_id = None
    for p in parts:
        if p.rider is not None:
            rider_id = p.rider
            r = next(x for x in w.riders if x.id == p.rider)
            if p.state in ("queued", "picking", "ready", "out"):
                la, lo = w.rider_pos(r)
                rider_pos = [round(la, 5), round(lo, 5)]
    c = w.clock

    def ck(t):
        return c(t) if t is not None else None
    st = w.stores[parts[0].store] if parts[0].store >= 0 else None
    eta_clock = c(o.created + o.quote_min * 60) if o.quote_min is not None else None
    route = None
    if rider_id is not None and state == "out":
        r = next(x for x in w.riders if x.id == rider_id)
        route = w.rider_route(r)
    times = {"placed": ck(o.created),
             "picking": ck(min((p.t_pick_start for p in parts if p.t_pick_start), default=None)),
             "ready": ck(max(p.t_ready for p in parts)) if all(p.t_ready for p in parts) else None,
             "out_for_delivery": ck(min((p.t_pickup for p in parts if p.t_pickup), default=None)),
             "delivered": ck(o.t_delivered)}
    public_state = {"queued": "placed", "new": "placed", "out": "out_for_delivery", "split": "placed"}.get(state, state)
    return {"id": o.id, "order_id": o.id, "state": public_state, "store_id": st.id if st else None,
            "store_name": st.name if st else None, "rider_id": rider_id, "rider_pos": rider_pos, "rider": rider_pos,
            "route": route, "lat": o.lat, "lon": o.lon, "age_s": int(w.now - o.created),
            "items": len(o.items), "quote_min": o.quote_min, "eta_min": o.quote_min, "eta_clock": eta_clock,
            "cancel_reason": o.cancel_reason, "delivered_clock": ck(o.t_delivered),
            "delivered_min": round((o.t_delivered - o.created) / 60, 2) if o.t_delivered else None,
            "substituted": bool(o.substituted), "batched": any(p.batched for p in parts), "split": bool(o.children),
            "timeline": [{"state": k, "clock": v} for k, v in times.items() if v is not None], "times": times}


class RunRegistry:
    def __init__(self) -> None:
        self.runs: dict[str, LiveRun] = {}
        self.lock = threading.Lock()

    def create(self, scenario: str, seed: int, speed: float) -> LiveRun:
        scen = SCENARIOS[scenario]
        with self.lock:
            live = [r for r in self.runs.values() if r.status in ("running", "paused")]
            live.sort(key=lambda r: r.thread.name)
            while len(live) >= MAX_LIVE:
                live.pop(0).control("stop")
            if len(self.runs) > 30:
                for k in [k for k, r in self.runs.items() if r.status not in ("running", "paused")][:10]:
                    self.runs.pop(k, None)
            run = LiveRun(scen, seed, speed)
            self.runs[run.id] = run
            return run

    def get(self, rid: str) -> LiveRun | None:
        return self.runs.get(rid)


REGISTRY = RunRegistry()


# ---------------------------------------------------------------- evaluation jobs
ABLATION = [
    ("Baseline: nearest store + first free rider", None),
    ("+ queue-aware store choice", dict(global_assign=False, batching=False, reposition=False, recovery=False, use_ml=False)),
    ("+ ML ETA (LightGBM)", dict(global_assign=False, batching=False, reposition=False, recovery=False, use_ml=True)),
    ("+ global assignment (OR-Tools)", dict(global_assign=True, batching=False, reposition=False, recovery=False, use_ml=True)),
    ("+ order batching", dict(global_assign=True, batching=True, reposition=False, recovery=False, use_ml=True)),
    ("+ predictive repositioning", dict(global_assign=True, batching=True, reposition=True, recovery=False, use_ml=True)),
    ("Full SwiftGrid (+ stock-out recovery)", dict()),
]


def run_headless(scen_id: str, seed: int, policy: str, flags: dict | None = None) -> tuple[dict, int]:
    zone, ml = get_zone(), get_models()
    pol = BaselinePolicy() if policy == "baseline" else SwiftGridPolicy(**(flags or {}))
    if hasattr(pol, "record"):
        pol.record = False
    w = World(zone, SCENARIOS[scen_id], seed, pol, policy, ml=ml)
    w.run_to_completion()
    return w.kpi(), w.m_peak_active


def _mean_kpi(ks: list[dict]) -> dict:
    out = {}
    for k in ks[0]:
        vals = [x[k] for x in ks]
        out[k] = round(float(np.mean(vals)), 3) if k not in ("decision_p95_ms", "decision_max_ms", "max_speed_kmh",
                                                             "safety_violations") else round(float(np.max(vals)), 3)
    return out


class EvalJob:
    def __init__(self, scenarios: list[str], seeds: list[int], ablation: bool) -> None:
        self.id = uuid.uuid4().hex[:10]
        self.scenarios, self.seeds, self.ablation = scenarios, seeds, ablation
        self.status, self.progress, self.error = "queued", 0.0, None
        self.runs: list[dict] = []
        self.result: dict | None = None
        threading.Thread(target=self._go, daemon=True).start()

    def _go(self) -> None:
        try:
            self.status = "running"
            total = len(self.scenarios) * len(self.seeds) * 2 + (len(ABLATION) if self.ablation else 0)
            done = 0
            peak = 0
            for sc in self.scenarios:
                for sd in self.seeds:
                    for pol in ("baseline", "swiftgrid"):
                        k, pk = run_headless(sc, sd, pol)
                        peak = max(peak, pk)
                        self.runs.append({"scenario": sc, "seed": sd, "policy": pol, "kpi": k})
                        done += 1
                        self.progress = done / total
            agg = []
            for sc in self.scenarios:
                A = _mean_kpi([r["kpi"] for r in self.runs if r["scenario"] == sc and r["policy"] == "baseline"])
                B = _mean_kpi([r["kpi"] for r in self.runs if r["scenario"] == sc and r["policy"] == "swiftgrid"])
                agg.append({"scenario": sc, "A": A, "B": B, "delta": {
                    "avg_delivery_pct": round((B["avg_delivery_min"] - A["avg_delivery_min"]) / max(A["avg_delivery_min"], 1e-9) * 100, 2),
                    "on_time_pp": round(B["on_time_pct"] - A["on_time_pct"], 2),
                    "cost_pct": round((B["cost_per_order"] - A["cost_per_order"]) / max(A["cost_per_order"], 1e-9) * 100, 2)}})
            abl = None
            if self.ablation:
                abl = []
                sc, sd = self.scenarios[0], self.seeds[0]
                for name, flags in ABLATION:
                    k, _ = run_headless(sc, sd, "baseline" if flags is None else "swiftgrid", flags)
                    abl.append({"variant": name, "kpi": k})
                    done += 1
                    self.progress = done / total
            allA = _mean_kpi([r["kpi"] for r in self.runs if r["policy"] == "baseline"])
            allB = _mean_kpi([r["kpi"] for r in self.runs if r["policy"] == "swiftgrid"])
            self.result = {"aggregate": agg, "ablation": abl, "targets": targets(allA, allB, peak)}
            self.status = "done"
            self.progress = 1.0
        except Exception as e:  # pragma: no cover
            self.status, self.error = "error", repr(e)

    def view(self) -> dict:
        out = {"job_id": self.id, "status": self.status, "progress": round(self.progress, 3), "runs": self.runs,
               "aggregate": [], "targets": [], "ablation": None, "scenarios": self.scenarios, "seeds": self.seeds}
        if self.result:
            out.update(self.result)
        if self.error:
            out["error"] = self.error
        return out


JOBS: dict[str, EvalJob] = {}
