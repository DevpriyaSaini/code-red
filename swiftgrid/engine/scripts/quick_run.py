"""Headless A/B run for one scenario + seed. Usage: python scripts/quick_run.py evening_rush 42 [--noml]"""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.ml import get_models  # noqa: E402
from app.policies import make_policy  # noqa: E402
from app.scenario import SCENARIOS  # noqa: E402
from app.world import World  # noqa: E402
from app.zone import get_zone  # noqa: E402


def main():
    scen = SCENARIOS[sys.argv[1] if len(sys.argv) > 1 else "evening_rush"]
    seed = int(sys.argv[2]) if len(sys.argv) > 2 else 42
    ml = None if "--noml" in sys.argv else get_models()
    z = get_zone()
    keys = ["orders_total", "delivered", "cancelled", "on_time_pct", "avg_delivery_min", "p90_delivery_min",
            "eta_mae_min", "cost_per_order", "orders_per_rider_hour", "rider_utilization_pct", "batched_pct",
            "substitutions", "splits", "safety_violations", "max_speed_kmh", "decision_p95_ms", "decision_max_ms"]
    res = {}
    for name in ["baseline", "swiftgrid"]:
        t0 = time.time()
        w = World(z, scen, seed, make_policy(name), name, ml=ml)
        w.policy.record = False
        w.run_to_completion()
        res[name] = w.kpi()
        print(f"{name}: {time.time()-t0:.1f}s wall")
    print(f"{'kpi':24s}{'baseline':>12s}{'swiftgrid':>12s}")
    for k in keys:
        print(f"{k:24s}{res['baseline'][k]:>12}{res['swiftgrid'][k]:>12}")
    a, b = res["baseline"], res["swiftgrid"]
    if a["avg_delivery_min"]:
        print(f"avg delivery: {100*(a['avg_delivery_min']-b['avg_delivery_min'])/a['avg_delivery_min']:.1f}% lower | "
              f"on-time {b['on_time_pct']-a['on_time_pct']:+.1f} pp ({100*(b['on_time_pct']-a['on_time_pct'])/max(a['on_time_pct'],1e-9):+.1f}% rel) | "
              f"cost {100*(b['cost_per_order']-a['cost_per_order'])/a['cost_per_order']:+.1f}%")


if __name__ == "__main__":
    main()
