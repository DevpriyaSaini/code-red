"""ML models: delivery-ETA regressor and per-store 15-minute demand forecaster (LightGBM).

Models are trained offline by `scripts/train.py` on simulator days with *training* seeds and saved to
data/models. If they are missing the engine falls back to transparent heuristics.
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np

MODEL_DIR = Path(__file__).resolve().parents[1] / "data" / "models"

ETA_FEATURES = ["hour", "rain", "surge", "items", "travel_min", "queue_orders", "wait_min", "pickers",
                "avail_riders", "rider_min", "active_orders", "unassigned", "heur_min", "ready_orders",
                "zone_last15", "rider_min_next", "busy_riders", "store_unassigned"]
DEMAND_FEATURES = ["hour", "rain", "surge", "c15", "c30", "c60", "store"]


class Models:
    def __init__(self) -> None:
        self.eta = None
        self.demand = None
        self.meta: dict = {}
        try:
            import joblib
            if (MODEL_DIR / "eta.joblib").exists():
                self.eta = joblib.load(MODEL_DIR / "eta.joblib")
            if (MODEL_DIR / "demand.joblib").exists():
                self.demand = joblib.load(MODEL_DIR / "demand.joblib")
            if (MODEL_DIR / "metrics.json").exists():
                self.meta = json.loads((MODEL_DIR / "metrics.json").read_text())
        except Exception as e:  # pragma: no cover - defensive
            print("model load failed:", e)

    def predict_eta(self, X: np.ndarray) -> np.ndarray | None:
        if self.eta is None:
            return None
        return np.asarray(self.eta.predict(X, num_threads=1) if hasattr(self.eta, "booster_") else self.eta.predict(X))

    def predict_demand(self, X: np.ndarray) -> np.ndarray | None:
        if self.demand is None:
            return None
        return np.asarray(self.demand.predict(X))


_MODELS: Models | None = None


def get_models() -> Models:
    global _MODELS
    if _MODELS is None:
        _MODELS = Models()
    return _MODELS
