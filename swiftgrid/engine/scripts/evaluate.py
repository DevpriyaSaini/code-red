"""Reproducible A/B evaluation across scenarios x seeds (+ ablation). Writes data/results.json and prints a table.

Usage: python scripts/evaluate.py [--seeds 1,2,3,4,5]
"""
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.runner import ABLATION, _mean_kpi, run_headless, targets  # noqa: E402

SCENS = ["evening_rush", "normal_evening", "full_day"]


def main():
    seeds = [1, 2, 3, 4, 5]
    if "--seeds" in sys.argv:
        seeds = [int(x) for x in sys.argv[sys.argv.index("--seeds") + 1].split(",")]
    t0 = time.time()
    runs, peak = [], 0
    for sc in SCENS:
        for sd in seeds:
            for pol in ("baseline", "swiftgrid"):
                k, pk = run_headless(sc, sd, pol)
                peak = max(peak, pk)
                runs.append({"scenario": sc, "seed": sd, "policy": pol, "kpi": k})
        print(f"{sc} done ({time.time()-t0:.0f}s)")
    agg = {}
    for sc in SCENS:
        A = _mean_kpi([r["kpi"] for r in runs if r["scenario"] == sc and r["policy"] == "baseline"])
        B = _mean_kpi([r["kpi"] for r in runs if r["scenario"] == sc and r["policy"] == "swiftgrid"])
        agg[sc] = {"A": A, "B": B, "targets": targets(A, B)}
    # latency under load
    sk_b, sk_peak = run_headless("stress", 1, "swiftgrid")
    sk_a, _ = run_headless("stress", 1, "baseline")
    stress = {"A": sk_a, "B": sk_b, "peak_active": sk_peak}
    abl = []
    for name, flags in ABLATION:
        ks = [run_headless("evening_rush", sd, "baseline" if flags is None else "swiftgrid", flags)[0] for sd in seeds[:3]]
        abl.append({"variant": name, "kpi": _mean_kpi(ks)})
    out = {"seeds": seeds, "scenarios": SCENS, "aggregate": agg, "stress": stress, "ablation": abl,
           "runs": runs, "generated_at": time.strftime("%Y-%m-%d %H:%M")}
    p = Path(__file__).resolve().parents[1] / "data" / "results.json"
    p.write_text(json.dumps(out, indent=1))

    cols = ["orders_total", "on_time_pct", "avg_delivery_min", "p90_delivery_min", "cost_per_order", "eta_mae_min",
            "orders_per_rider_hour", "batched_pct", "cancelled", "safety_violations"]
    for sc, v in agg.items():
        print(f"\n== {sc} (mean of seeds {seeds})")
        for c in cols:
            print(f"  {c:24s}{v['A'][c]:>10}{v['B'][c]:>10}")
        for t in v["targets"]:
            print(f"  [{'PASS' if t['pass'] else 'FAIL'}] {t['name']}: {t['value']}")
    print(f"\n== stress: peak active {sk_peak}, SwiftGrid decision p95 {sk_b['decision_p95_ms']} ms, max {sk_b['decision_max_ms']} ms")
    print("\n== ablation (evening_rush)")
    for a in abl:
        k = a["kpi"]
        print(f"  {a['variant']:42s} avg {k['avg_delivery_min']:6.2f}  on-time {k['on_time_pct']:6.2f}  cost {k['cost_per_order']:6.2f}  ETA MAE {k['eta_mae_min']:5.2f}")
    print(f"\ntotal {time.time()-t0:.0f}s -> {p}")


if __name__ == "__main__":
    main()
