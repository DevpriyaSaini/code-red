import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.policies import BaselinePolicy, SwiftGridPolicy, solve_assignment  # noqa: E402
from app.runner import run_headless  # noqa: E402
from app.scenario import SCENARIOS  # noqa: E402
from app.world import World  # noqa: E402
from app.zone import get_zone  # noqa: E402


def _world(policy, seed=7, scen="normal_evening"):
    w = World(get_zone(), SCENARIOS[scen], seed, policy, "t")
    if hasattr(policy, "record"):
        policy.record = False
    return w


def test_both_worlds_see_identical_demand():
    a, b = _world(BaselinePolicy()), _world(SwiftGridPolicy(use_ml=False))
    a.env.run(until=3600)
    b.env.run(until=3600)
    oa = sorted((o.id, round(o.created, 6), o.node) for o in a.orders.values() if o.parent is None)
    ob = sorted((o.id, round(o.created, 6), o.node) for o in b.orders.values() if o.parent is None)
    assert oa == ob and len(oa) > 50


def test_runs_are_reproducible():
    k1, _ = run_headless("normal_evening", 3, "swiftgrid")
    k2, _ = run_headless("normal_evening", 3, "swiftgrid")
    for key in ("orders_total", "delivered", "avg_delivery_min", "on_time_pct", "cost_per_order"):
        assert k1[key] == k2[key]


def test_swiftgrid_beats_baseline_and_is_safe():
    a, _ = run_headless("evening_rush", 11, "baseline")
    b, _ = run_headless("evening_rush", 11, "swiftgrid")
    assert b["avg_delivery_min"] < a["avg_delivery_min"] * 0.85 or b["on_time_pct"] > a["on_time_pct"] * 1.2
    assert b["cost_per_order"] <= a["cost_per_order"]
    assert a["safety_violations"] == 0 and b["safety_violations"] == 0
    assert b["max_speed_kmh"] < 40


def test_assignment_solver_rectangular():
    rng = np.random.default_rng(0)
    for shape in [(3, 7), (7, 3), (5, 5)]:
        c = rng.random(shape)
        pairs = solve_assignment(c)
        assert len(pairs) == min(shape)
        assert len({i for i, _ in pairs}) == len(pairs) and len({j for _, j in pairs}) == len(pairs)
        from scipy.optimize import linear_sum_assignment
        r, cc = linear_sum_assignment(c)
        assert abs(sum(c[i, j] for i, j in pairs) - c[r, cc].sum()) < 1e-2


def test_routes_follow_roads():
    z = get_zone()
    s = z.stores[0]["node"]
    coords, frac, marks, t = z.path_profile(s, z.stores[1]["node"])
    assert t > 60 and len(coords) > 5 and frac[-1] == 1.0 and np.all(np.diff(frac) >= -1e-9)


def test_api_run_order_flow():
    c = TestClient(app)
    assert c.get("/health").json()["ok"]
    z = c.get("/zone").json()
    assert len(z["stores"]) == 4 and len(z["skus"]) >= 200
    r = c.post("/runs", json={"scenario": "normal_evening", "seed": 5, "speed": 600}).json()
    rid = r["run_id"]
    time.sleep(1.0)
    q = c.post(f"/runs/{rid}/order", json={"lat": 12.925, "lon": 77.62, "items": [z["skus"][0]["id"], z["skus"][5]["id"]]})
    assert q.status_code == 200, q.text
    body = q.json()
    assert body["quote"]["eta_min"] > 0 and body["quote"]["store_id"]
    v = c.get(f"/runs/{rid}/orders/{body['order_id']}").json()
    assert v["B"]["order_id"] == body["order_id"]
    assert c.post(f"/runs/{rid}/disrupt", json={"type": "rain"}).json()["ok"]
    f = c.get(f"/runs/{rid}/frame").json()
    assert len(f["A"]["riders"]) == len(f["B"]["riders"]) == SCENARIOS["normal_evening"].riders
    c.post(f"/runs/{rid}/control", json={"action": "stop"})
