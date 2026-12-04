"""Dispatch policies.

Baseline  : nearest store holding the full basket + first available (nearest) rider, FIFO, one order per trip.
SwiftGrid : queue-aware joint store choice (ML ETA), global rider assignment (OR-Tools), batching,
            predictive rider repositioning, stock-out recovery (substitute / split).
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import TYPE_CHECKING

import numpy as np

from .ml import ETA_FEATURES
from .scenario import CAT_MEMBERS, SKU_CAT, det_rng
from .world import HANDOFF_CUST_S, HANDOFF_STORE_S, RAIN_TRAVEL

if TYPE_CHECKING:
    from .world import Order, Rider, World

try:
    from ortools.graph.python import linear_sum_assignment as _ortools_lsa
except Exception:  # pragma: no cover
    _ortools_lsa = None
from scipy.optimize import linear_sum_assignment as _scipy_lsa


def solve_assignment(cost: np.ndarray) -> list[tuple[int, int]]:
    """Min-cost assignment on a rectangular matrix [R, J]. OR-Tools first, SciPy fallback."""
    R, J = cost.shape
    if R == 0 or J == 0:
        return []
    if _ortools_lsa is not None:
        try:
            transpose = R > J
            C = cost.T if transpose else cost
            r, j = C.shape
            c = np.round((C - C.min()) * 10).astype(np.int64)
            a = _ortools_lsa.SimpleLinearSumAssignment()
            left = np.repeat(np.arange(r), j)
            right = np.tile(np.arange(j), r)
            a.add_arcs_with_cost(left, right, c.ravel())
            if a.solve() == a.OPTIMAL:
                pairs = [(i, a.right_mate(i)) for i in range(r)]
                return [(b, i) for i, b in pairs] if transpose else pairs
        except Exception:
            pass
    rr, cc = _scipy_lsa(cost)
    return list(zip(rr.tolist(), cc.tolist()))


class Policy:
    name = "policy"

    def on_order(self, w: "World", o: "Order") -> None: ...

    def dispatch(self, w: "World") -> int: ...

    def return_target(self, w: "World", r: "Rider") -> int:
        return r.home


# ====================================================================== shared estimators
def rider_arrival_by_store(w: "World") -> np.ndarray:
    """For each store, sorted array of seconds until each rider could be at that store."""
    f = w.factor()
    S = len(w.stores)
    out = []
    avail, busy = [], []
    for r in w.riders:
        if r.offline or r.leaving:
            continue
        if r.task is None and r.status in ("idle", "returning"):
            avail.append(w.rider_node(r))
        elif r.task is not None:
            busy.append((max(0.0, r.est_free_at - w.now), r.dest_node))
    an = np.array(avail, dtype=int)
    for s in range(S):
        a = w.zone.to_store[s][an] * f if len(an) else np.zeros(0)
        if busy:
            b = np.array([t + w.zone.to_store[s][n] * f for t, n in busy])
            a = np.concatenate([a, b])
        out.append(np.sort(a) if len(a) else np.array([1800.0]))
    return out


def unassigned_by_store(w: "World") -> np.ndarray:
    u = np.zeros(len(w.stores), dtype=int)
    for o in w.active.values():
        if o.rider is None and o.store >= 0:
            u[o.store] += 1
    return u


@dataclass
class Cand:
    s: int
    wait_s: float
    pick_s: float
    rider_s: float
    travel_s: float
    heur_min: float
    pred_min: float
    feats: list
    note: str = ""
    items: np.ndarray | None = None


def estimate_candidates(w: "World", o: "Order", stores: list[int], items_by_store: dict | None = None,
                        use_ml: bool = True, queue_aware: bool = True) -> list[Cand]:
    f = w.factor()
    arr = rider_arrival_by_store(w)
    un = unassigned_by_store(w)
    n_un = int(un.sum())
    n_avail = len(w.available_riders())
    n_busy = sum(1 for r in w.riders if r.task is not None)
    hour = w.scen.hour(w.now)
    cands = []
    for s in stores:
        st = w.stores[s]
        items = items_by_store.get(s, o.items) if items_by_store else o.items
        pick = w.exp_pick(len(items))
        wait = w.store_backlog_s(st) if queue_aware else 0.0
        k = min(len(arr[s]) - 1, int(un[s]))
        rider = float(arr[s][k]) if queue_aware else float(arr[s][0])
        travel = float(w.zone.from_store[s][o.node]) * f
        ready = wait + pick
        heur = (max(ready, rider) + HANDOFF_STORE_S + travel + HANDOFF_CUST_S) / 60.0
        nxt = float(arr[s][min(len(arr[s]) - 1, k + 1)])
        feats = [hour, float(w.rain), w.demand_mult(), len(items), travel / 60, len(st.queue.items), wait / 60,
                 st.pickers, n_avail, rider / 60, len(w.active), n_un, heur, len(st.ready),
                 len(w.recent15), nxt / 60, n_busy, int(un[s])]
        cands.append(Cand(s, wait, pick, rider, travel, heur, heur, feats, items=items))
    if use_ml and w.ml is not None and w.ml.eta is not None and cands:
        X = np.asarray([c.feats for c in cands], dtype=float)
        p = w.ml.predict_eta(X)
        if p is not None:
            for c, v in zip(cands, p):
                c.pred_min = float(max(1.5, v))
    return cands


def _cand_row(w: "World", c: Cand, feasible: bool = True, note: str = "") -> dict:
    return {"store_id": w.stores[c.s].id, "queue_min": round(c.wait_s / 60, 1), "rider_min": round(c.rider_s / 60, 1),
            "travel_min": round(c.travel_s / 60, 1), "total_min": round(c.pred_min, 1), "feasible": feasible,
            "note": note or c.note}


# ====================================================================== baseline
class BaselinePolicy(Policy):
    name = "baseline"

    def on_order(self, w, o):
        feas = [s for s in range(len(w.stores)) if w.has_all(w.stores[s], o.items)]
        if not feas:
            w.cancel(o, "stockout")
            return
        s = min(feas, key=lambda i: w.zone.from_store[i][o.node])
        # naive quote: average pick + road time, no queue / rider awareness
        quote = (w.exp_pick(len(o.items)) + HANDOFF_STORE_S + w.zone.from_store[s][o.node] * w.factor()
                 + HANDOFF_CUST_S) / 60.0 + 2.0
        w.assign_store(o, s, round(quote, 2))

    def dispatch(self, w):
        pending = sorted((o for o in w.active.values() if o.rider is None and o.state in ("queued", "picking", "ready")),
                         key=lambda o: o.created)
        if not pending:
            return 0
        avail = w.available_riders()
        n = 0
        for o in pending:
            if not avail:
                break
            nodes = np.array([w.rider_node(r) for r in avail])
            t = w.zone.to_store[o.store][nodes]
            i = int(np.argmin(t))
            r = avail.pop(i)
            f = w.factor()
            est = w.now + t[i] * f + max(0.0, o.ready_est - w.now) + HANDOFF_STORE_S \
                + w.zone.from_store[o.store][o.node] * f + HANDOFF_CUST_S
            w.assign_rider(r, o.store, [o], est)
            n += 1
        return n


# ====================================================================== SwiftGrid
class SwiftGridPolicy(Policy):
    name = "swiftgrid"

    def __init__(self, queue_aware=True, global_assign=True, batching=True, reposition=True, recovery=True,
                 use_ml=True, lookahead_s=420.0, max_batch=3, max_decisions=400):
        self.queue_aware, self.global_assign, self.batching = queue_aware, global_assign, batching
        self.reposition, self.recovery, self.use_ml = reposition, recovery, use_ml
        self.lookahead_s, self.max_batch = lookahead_s, max_batch
        self.record = True

    # ------------------------------------------------------------- store choice
    def _score(self, w, c: Cand) -> float:
        sla = w.scen.sla_min
        return c.pred_min + 0.12 * c.travel_s / 60 + 2.0 * max(0.0, c.pred_min - sla)

    def on_order(self, w, o):
        S = range(len(w.stores))
        feas = [s for s in S if w.has_all(w.stores[s], o.items)]
        nearest_any = min(S, key=lambda i: w.zone.from_store[i][o.node])
        kind = "assign"
        cands: list[Cand] = []
        if feas:
            if not self.queue_aware:
                s = min(feas, key=lambda i: w.zone.from_store[i][o.node])
                cands = estimate_candidates(w, o, [s], use_ml=self.use_ml, queue_aware=False)
            else:
                cands = estimate_candidates(w, o, feas, use_ml=self.use_ml)
        elif self.recovery:
            cands, kind = self._recover(w, o)
            if kind == "split":
                return
        if not cands:
            w.cancel(o, "stockout")
            if self.record:
                w.decisions.append({"order_id": o.id, "clock": w.clock(), "kind": "reroute",
                                    "chosen": {"store_id": "-", "eta_min": 0}, "baseline": {"store_id": None, "eta_min": None},
                                    "candidates": [], "reason": "No store can fill or substitute this basket; order declined"})
            return
        best = min(cands, key=lambda c: self._score(w, c))
        if best.items is not None and not np.array_equal(best.items, o.items):
            o.substituted = int(np.sum(~np.isin(best.items, o.items)))
            o.items = best.items
            o.exp_pick = w.exp_pick(len(o.items))
        w.assign_store(o, best.s, round(best.pred_min, 2))
        o.feats = best.feats
        if self.record:
            self._record(w, o, best, cands, feas, nearest_any, kind)

    def _record(self, w, o, best: Cand, cands: list[Cand], feas: list[int], nearest_any: int, kind: str):
        base_store = min(feas, key=lambda i: w.zone.from_store[i][o.node]) if feas else None
        base_c = next((c for c in cands if c.s == base_store), None)
        name = w.stores[best.s].name
        if kind == "substitute":
            reason = f"Out of stock nearby: substituted {best.note} and served from {name} (ETA {best.pred_min:.1f} min)"
        elif base_c is not None and base_c.s != best.s:
            reason = (f"Chose {name} over nearest {w.stores[base_c.s].name}: pack queue {best.wait_s/60:.1f} vs "
                      f"{base_c.wait_s/60:.1f} min, ETA {best.pred_min:.1f} vs {base_c.pred_min:.1f} min")
        else:
            reason = (f"Nearest store {name} is also fastest: queue {best.wait_s/60:.1f} min, "
                      f"rider {best.rider_s/60:.1f} min, road {best.travel_s/60:.1f} min")
        rows = [_cand_row(w, c) for c in cands]
        for s in range(len(w.stores)):
            if s not in [c.s for c in cands]:
                rows.append({"store_id": w.stores[s].id, "queue_min": round(w.store_backlog_s(w.stores[s]) / 60, 1),
                             "rider_min": None, "travel_min": round(w.zone.from_store[s][o.node] * w.factor() / 60, 1),
                             "total_min": None, "feasible": False, "note": "missing items"})
        w.decisions.append({
            "order_id": o.id, "clock": w.clock(), "kind": kind,
            "chosen": {"store_id": w.stores[best.s].id, "eta_min": round(best.pred_min, 1)},
            "baseline": {"store_id": w.stores[base_c.s].id if base_c else None,
                         "eta_min": round(base_c.pred_min, 1) if base_c else None},
            "candidates": rows, "reason": reason,
        })
        if len(w.decisions) > 400:
            del w.decisions[:200]

    def _recover(self, w, o) -> tuple[list[Cand], str]:
        """Try substitutions (same category, customer accepts with p=0.85), then a two-store split."""
        accept = det_rng(w.seed, o.id, 31).random() < 0.85
        items_by_store, notes, subs_count = {}, {}, {}
        if accept:
            for s, st in enumerate(w.stores):
                new_items = []
                swapped = []
                ok = True
                for sku in o.items:
                    if st.inv[sku] > 0:
                        new_items.append(sku)
                        continue
                    alts = [a for a in CAT_MEMBERS[SKU_CAT[sku]] if st.inv[a] > 0 and a not in o.items and a not in new_items]
                    if not alts:
                        ok = False
                        break
                    new_items.append(alts[0])
                    swapped.append(sku)
                if ok and len(swapped) <= 2:
                    items_by_store[s] = np.array(sorted(new_items))
                    notes[s] = f"{len(swapped)} item(s)"
                    subs_count[s] = len(swapped)
        if items_by_store:
            cands = estimate_candidates(w, o, list(items_by_store), items_by_store, use_ml=self.use_ml)
            for c in cands:
                c.note = notes[c.s]
            best = min(cands, key=lambda c: self._score(w, c))
            w.m_subs += subs_count[best.s]
            return cands, "substitute"
        # split: store with most items + the best store for the rest
        S = len(w.stores)
        have = [np.array([w.stores[s].inv[k] > 0 for k in o.items]) for s in range(S)]
        a = int(np.argmax([h.sum() for h in have]))
        rest = o.items[~have[a]]
        b_opts = [s for s in range(S) if s != a and np.all(w.stores[s].inv[rest] > 0)]
        if have[a].sum() == 0 or not b_opts:
            return [], "assign"
        b = min(b_opts, key=lambda s: w.zone.from_store[s][o.node])
        parts = [(a, o.items[have[a]]), (b, rest)]
        ca = estimate_candidates(w, o, [a], {a: parts[0][1]}, use_ml=self.use_ml)[0]
        cb = estimate_candidates(w, o, [b], {b: parts[1][1]}, use_ml=self.use_ml)[0]
        q = max(ca.pred_min, cb.pred_min)
        w.split(o, parts, round(q, 2))
        if self.record:
            w.decisions.append({
                "order_id": o.id, "clock": w.clock(), "kind": "split",
                "chosen": {"store_id": f"{w.stores[a].id}+{w.stores[b].id}", "eta_min": round(q, 1)},
                "baseline": {"store_id": None, "eta_min": None},
                "candidates": [_cand_row(w, ca, note=f"{len(parts[0][1])} items"), _cand_row(w, cb, note=f"{len(rest)} items")],
                "reason": f"No single store has the basket: split {len(parts[0][1])} items from {w.stores[a].name} "
                          f"+ {len(rest)} from {w.stores[b].name} instead of cancelling",
            })
        return [], "split"

    # ------------------------------------------------------------- rider assignment
    def dispatch(self, w):
        pend = [o for o in w.active.values() if o.rider is None and o.state in ("queued", "picking", "ready")]
        if not pend:
            return 0
        now = w.now
        pend = [o for o in pend if o.ready_est - now <= self.lookahead_s]
        avail = w.available_riders()
        if not pend or not avail:
            return 0
        if not self.global_assign:
            return BaselinePolicy.dispatch(self, w)  # type: ignore[arg-type]
        f = w.factor()
        rnodes = np.array([w.rider_node(r) for r in avail])
        S_idx = np.array([o.store for o in pend])
        cnodes = np.array([o.node for o in pend])
        A = w.zone.to_store[S_idx][:, rnodes].T * f                                  # [R, J] seconds
        ready_rem = np.maximum(0.0, np.array([o.ready_est for o in pend]) - now)     # [J]
        travel = w.zone.from_store[S_idx, cnodes] * f                                # [J]
        age = now - np.array([o.created for o in pend])                              # [J]
        cost = A + 0.5 * np.maximum(0.0, ready_rem[None, :] - A) + 0.3 * travel[None, :] - 1.5 * age[None, :]
        cost = np.where(A > 1500, cost + 1e5, cost)
        pairs = solve_assignment(cost)
        taken = set()
        n = 0
        for i, j in pairs:
            if A[i, j] > 1500:
                continue
            r, o = avail[i], pend[j]
            if o.id in taken:
                continue
            taken.add(o.id)
            group = [o]
            if self.batching:
                group = self._batch(w, o, pend, taken, A[i, j], ready_rem[j])
            pickup = now + max(A[i, j], max(max(0.0, g.ready_est - now) for g in group)) + HANDOFF_STORE_S
            t = pickup
            cur = w.stores[o.store].node
            for g in group:
                t += (w.zone.from_store[o.store][g.node] if cur == w.stores[o.store].node else w.zone.time_s(cur, g.node)) * f + HANDOFF_CUST_S
                cur = g.node
            w.assign_rider(r, o.store, group, t)
            n += len(group)
            if len(group) > 1 and self.record:
                w.decisions.append({
                    "order_id": o.id, "clock": w.clock(), "kind": "batch",
                    "chosen": {"store_id": w.stores[o.store].id, "eta_min": round((t - o.created) / 60, 1), "rider_id": r.id},
                    "baseline": {"store_id": w.stores[o.store].id, "eta_min": None},
                    "candidates": [],
                    "reason": f"Rider {r.id} takes {len(group)} orders from {w.stores[o.store].name} in one trip "
                              f"(same direction, all within {w.scen.sla_min:.0f}-min SLA)",
                })
        return n

    def _batch(self, w, o, pend, taken, arrive_s, ready_rem_o) -> list:
        f = w.factor()
        s = o.store
        st_node = w.stores[s].node
        so = w.zone.from_store[s]
        sla_s = w.scen.sla_min * 60
        group = [o]
        v0 = np.array([o.lat - w.zone.lat[st_node], (o.lon - w.zone.lon[st_node]) * 0.975])
        for c in pend:
            if len(group) >= self.max_batch:
                break
            if c.id in taken or c.store != s or c is o:
                continue
            if abs(c.ready_est - o.ready_est) > 150:
                continue
            v1 = np.array([c.lat - w.zone.lat[st_node], (c.lon - w.zone.lon[st_node]) * 0.975])
            n0, n1 = np.linalg.norm(v0), np.linalg.norm(v1)
            if n0 == 0 or n1 == 0 or np.dot(v0, v1) / (n0 * n1) < 0.75:   # ~41 degrees
                continue
            seq = sorted(group + [c], key=lambda g: so[g.node])
            pickup = w.now + max(arrive_s, max(max(0.0, g.ready_est - w.now) for g in seq)) + HANDOFF_STORE_S
            t, cur, ok = pickup, st_node, True
            for g in seq:
                leg = so[g.node] if cur == st_node else w.zone.time_s(cur, g.node)
                t += leg * f + HANDOFF_CUST_S
                cur = g.node
                solo = pickup + so[g.node] * f + HANDOFF_CUST_S
                # keep the SLA, or (if already late) never add more than 4 min vs a dedicated trip
                if t - g.created > sla_s - 60 and t - solo > 240:
                    ok = False
                    break
            if ok:
                group = seq
                taken.add(c.id)
        return group

    # ------------------------------------------------------------- repositioning
    def return_target(self, w, r):
        if not self.reposition:
            return r.home
        S = len(w.stores)
        now = w.now
        counts = []
        for s in range(S):
            dq = w.recent_by_store[s]
            while dq and now - dq[0] > 3600:
                dq.popleft()
            arr = np.asarray(dq)
            counts.append([np.sum(arr > now - 900), np.sum(arr > now - 1800), len(arr)])
        fc = None
        if w.ml is not None and w.ml.demand is not None:
            X = np.array([[w.scen.hour(now), float(w.rain), w.demand_mult(), c[0], c[1], c[2], s]
                          for s, c in enumerate(counts)], dtype=float)
            fc = w.ml.predict_demand(X)
        if fc is None:
            fc = np.array([0.6 * c[0] + 0.25 * c[1] / 2 + 0.15 * c[2] / 4 for c in counts]) * w.demand_mult()
        supply = np.zeros(S)
        for x in w.riders:
            if x.offline or x.leaving or x is r:
                continue
            if x.task is None and x.status in ("idle", "returning"):
                supply[x.target_store if x.status == "returning" else int(np.argmin(w.zone.to_store[:, x.node]))] += 1
            elif x.task is not None:
                supply[x.task.store] += 0.3
        un = unassigned_by_store(w)
        need = (np.asarray(fc) + un) / (1.0 + supply)
        travel_min = w.zone.to_store[:, r.node] * w.factor() / 60
        score = need - 0.08 * travel_min
        return int(np.argmax(score))


def make_policy(name: str, **flags) -> Policy:
    if name == "baseline":
        return BaselinePolicy()
    return SwiftGridPolicy(**flags)
