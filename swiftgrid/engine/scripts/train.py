"""Train the ETA and demand models on simulated days (training seeds only) and report held-out accuracy.

Usage: python scripts/train.py            -> writes data/models/{eta,demand}.joblib + metrics.json
Seeds 1000-1011 train, 2000-2003 validate. Evaluation/demo seeds (1-99) are never used for training.
"""
import json
import sys
import time
from pathlib import Path

import joblib
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from lightgbm import LGBMRegressor  # noqa: E402

from app.ml import DEMAND_FEATURES, ETA_FEATURES, MODEL_DIR, get_models  # noqa: E402
from app.policies import SwiftGridPolicy  # noqa: E402
from app.scenario import SCENARIOS  # noqa: E402
from app.world import World  # noqa: E402
from app.zone import get_zone  # noqa: E402

TRAIN_SEEDS = list(range(1000, 1012))
VAL_SEEDS = list(range(2000, 2004))
SCENS = ["evening_rush", "normal_evening", "full_day"]
# second pass: collect data under the deployed ML policy (fixes distribution shift)
USE_ML = "--bootstrap" in sys.argv


def simulate(scen_id: str, seed: int):
    z = get_zone()
    scen = SCENARIOS[scen_id]
    models = get_models() if USE_ML else None
    pol = SwiftGridPolicy(use_ml=models is not None)
    pol.record = False
    w = World(z, scen, seed, pol, "train", ml=models)
    states = []

    def sampler():
        while True:
            states.append((w.now, float(w.rain), w.demand_mult()))
            yield w.env.timeout(300)

    w.env.process(sampler())
    w.run_to_completion()
    X, y, heur = [], [], []
    for o in w.orders.values():
        if o.parent is None and o.state == "delivered" and getattr(o, "feats", None) is not None:
            X.append(o.feats)
            y.append((o.t_delivered - o.created) / 60)
            heur.append(o.feats[ETA_FEATURES.index("heur_min")])
    # demand: per store, every 5 min -> orders in next 15 min of that store's catchment
    created = {s: [] for s in range(len(w.stores))}
    for o in w.orders.values():
        if o.parent is None:
            created[int(w.catchment[o.node])].append(o.created)
    D, Dy = [], []
    for t, rain, mult in states:
        if t + 900 > scen.duration_s:
            break
        for s, ts in created.items():
            a = np.asarray(ts)
            D.append([scen.hour(t), rain, mult, np.sum((a > t - 900) & (a <= t)), np.sum((a > t - 1800) & (a <= t)),
                      np.sum((a > t - 3600) & (a <= t)), s])
            Dy.append(np.sum((a > t) & (a <= t + 900)))
    return X, y, heur, D, Dy


def collect(seeds):
    X, y, H, D, Dy = [], [], [], [], []
    for sc in SCENS:
        for sd in seeds:
            a, b, c, d, e = simulate(sc, sd)
            X += a; y += b; H += c; D += d; Dy += e
    return np.array(X, float), np.array(y, float), np.array(H, float), np.array(D, float), np.array(Dy, float)


def main():
    t0 = time.time()
    Xtr, ytr, _, Dtr, Dytr = collect(TRAIN_SEEDS)
    Xva, yva, Hva, Dva, Dyva = collect(VAL_SEEDS)
    print(f"collected train={len(ytr)} val={len(yva)} orders in {time.time()-t0:.0f}s")

    eta = LGBMRegressor(n_estimators=500, learning_rate=0.04, num_leaves=31, min_child_samples=30,
                        subsample=0.8, subsample_freq=1, colsample_bytree=0.9, objective="l1", n_jobs=1, verbose=-1)
    eta.fit(Xtr, ytr)
    p = eta.predict(Xva)
    mae_ml = float(np.mean(np.abs(p - yva)))
    mae_h = float(np.mean(np.abs(Hva - yva)))

    dem = LGBMRegressor(n_estimators=300, learning_rate=0.05, num_leaves=15, min_child_samples=20,
                        objective="poisson", n_jobs=1, verbose=-1)
    dem.fit(Dtr, Dytr)
    pd_ = dem.predict(Dva)
    mae_d = float(np.mean(np.abs(pd_ - Dyva)))
    naive = Dva[:, DEMAND_FEATURES.index("c15")]
    mae_dn = float(np.mean(np.abs(naive - Dyva)))

    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(eta, MODEL_DIR / "eta.joblib")
    joblib.dump(dem, MODEL_DIR / "demand.joblib")
    imp = sorted(zip(ETA_FEATURES, eta.feature_importances_.tolist()), key=lambda x: -x[1])
    metrics = {
        "trained_at": time.strftime("%Y-%m-%d %H:%M"),
        "train_seeds": TRAIN_SEEDS, "val_seeds": VAL_SEEDS, "scenarios": SCENS,
        "eta": {"n_train": int(len(ytr)), "n_val": int(len(yva)), "mae_min_ml": round(mae_ml, 3),
                "mae_min_heuristic": round(mae_h, 3), "feature_importance": imp},
        "demand": {"n_train": int(len(Dytr)), "n_val": int(len(Dyva)), "mae_orders_ml": round(mae_d, 3),
                   "mae_orders_last15": round(mae_dn, 3)},
    }
    (MODEL_DIR / "metrics.json").write_text(json.dumps(metrics, indent=2))
    print(json.dumps(metrics, indent=2))


if __name__ == "__main__":
    main()
