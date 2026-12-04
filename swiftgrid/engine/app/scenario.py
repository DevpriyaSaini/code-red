"""Scenarios, SKU catalogue and the seeded demand model (identical for both policies)."""
from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np

# ---------------------------------------------------------------- catalogue
_CATS = {
    "Dairy & Eggs": ["Toned Milk 500ml", "Full Cream Milk 1L", "Curd 400g", "Paneer 200g", "Butter 100g", "Cheese Slices",
                     "Eggs 6pc", "Eggs 12pc", "Greek Yogurt", "Buttermilk", "Ghee 500ml", "Fresh Cream"],
    "Fruits & Veg": ["Onion 1kg", "Tomato 500g", "Potato 1kg", "Banana 6pc", "Apple 4pc", "Coriander", "Green Chilli",
                     "Lemon 4pc", "Ginger 100g", "Garlic 100g", "Cucumber", "Carrot 500g", "Spinach", "Capsicum", "Mango"],
    "Bakery": ["Sandwich Bread", "Brown Bread", "Pav 6pc", "Croissant", "Rusk", "Muffin", "Burger Buns"],
    "Snacks": ["Potato Chips", "Nachos", "Bhujia", "Cookies", "Chocolate Bar", "Cream Biscuits", "Popcorn", "Peanuts",
               "Protein Bar", "Dark Chocolate", "Instant Noodles", "Cup Noodles"],
    "Beverages": ["Cola 750ml", "Soda 600ml", "Orange Juice 1L", "Coconut Water", "Energy Drink", "Cold Coffee",
                  "Green Tea", "Tea 250g", "Coffee 100g", "Mineral Water 1L", "Lassi"],
    "Staples": ["Basmati Rice 1kg", "Atta 5kg", "Toor Dal 1kg", "Sugar 1kg", "Salt 1kg", "Sunflower Oil 1L",
                "Poha 500g", "Rava 500g", "Besan 500g", "Masala Mix"],
    "Frozen": ["Ice Cream Tub", "Frozen Peas", "Frozen Parotta", "Veg Nuggets", "Frozen Momos", "Ice Cubes"],
    "Personal Care": ["Toothpaste", "Shampoo", "Soap 4pc", "Face Wash", "Deodorant", "Sanitary Pads", "Razor"],
    "Household": ["Dish Wash Liquid", "Detergent 1kg", "Garbage Bags", "Tissue Roll", "Floor Cleaner", "Batteries AA",
                  "Mosquito Repellent", "Aluminium Foil"],
    "Baby & Pharma": ["Diapers M", "Baby Wipes", "Paracetamol", "ORS Sachet", "Band-Aid", "Antacid"],
}
_BRANDS = ["Fresho", "DailyPick", "UrbanKart", "GreenLeaf", "Nandi", "Kaveri"]


def build_catalog(n_target: int = 300) -> list[dict]:
    rng = np.random.default_rng(7)
    items = []
    base = [(cat, name) for cat, names in _CATS.items() for name in names]
    i = 0
    while len(items) < n_target:
        cat, name = base[i % len(base)]
        brand = _BRANDS[(i // len(base)) % len(_BRANDS)]
        items.append({"id": f"K{len(items):03d}", "name": f"{brand} {name}", "cat": cat,
                      "price": int(rng.integers(15, 450))})
        i += 1
    # popularity: Zipf-like, shuffled so categories mix
    order = rng.permutation(len(items))
    pop = 1.0 / np.power(np.arange(1, len(items) + 1), 0.9)
    pop = pop / pop.sum()
    for rank, idx in enumerate(order):
        items[idx]["pop"] = float(pop[rank])
    return items


CATALOG = build_catalog()
N_SKU = len(CATALOG)
SKU_POP = np.array([c["pop"] for c in CATALOG])
SKU_CAT = [c["cat"] for c in CATALOG]
SKU_INDEX = {c["id"]: i for i, c in enumerate(CATALOG)}
CAT_MEMBERS: dict[str, list[int]] = {}
for _i, _c in enumerate(SKU_CAT):
    CAT_MEMBERS.setdefault(_c, []).append(_i)


# ---------------------------------------------------------------- scenarios
@dataclass
class Scenario:
    id: str
    name: str
    description: str
    start_h: float
    end_h: float
    base_rate: float              # orders / minute at profile 1.0
    riders: int = 40
    sla_min: float = 15.0
    picker_mult: float = 1.0
    events: list[tuple[float, str, dict]] = field(default_factory=list)  # (minutes from start, type, params)

    @property
    def duration_s(self) -> float:
        return (self.end_h - self.start_h) * 3600

    def clock(self, t: float) -> str:
        m = int(self.start_h * 60 + t // 60)
        return f"{(m // 60) % 24:02d}:{m % 60:02d}"

    def hour(self, t: float) -> float:
        return self.start_h + t / 3600

    def public(self) -> dict:
        return {"id": self.id, "name": self.name, "description": self.description,
                "start_clock": self.clock(0), "end_clock": self.clock(self.duration_s), "sla_min": self.sla_min,
                "riders": self.riders, "events": [{"at": self.clock(m * 60), "type": t, "params": p} for m, t, p in self.events]}


def hour_profile(h: float) -> float:
    """Relative demand by hour of day (quick-commerce shape: breakfast bump, big evening peak)."""
    peaks = 0.35 + 0.55 * math.exp(-((h - 8.5) / 1.3) ** 2) + 0.45 * math.exp(-((h - 13.0) / 1.5) ** 2) \
        + 1.0 * math.exp(-((h - 20.0) / 1.7) ** 2)
    return peaks


def congestion(h: float) -> float:
    """Road travel-time multiplier by hour (Bengaluru peaks)."""
    return 1.0 + 0.28 * math.exp(-((h - 9.0) / 1.2) ** 2) + 0.32 * math.exp(-((h - 19.0) / 1.6) ** 2)


SCENARIOS: dict[str, Scenario] = {s.id: s for s in [
    Scenario("evening_rush", "Evening rush + disruptions",
             "18:00-21:00. Demand surge at 18:40, stock-out at Koramangala 19:10, rain from 19:30, "
             "6 riders log off at 20:00. The live demo scenario.",
             18.0, 21.0, base_rate=1.62,
             events=[(40, "surge", {"multiplier": 1.4, "minutes": 50}),
                     (70, "stockout", {"store_id": "S1"}),
                     (90, "rain", {}),
                     (120, "rider_shortage", {"count": 6}),
                     (155, "rain_stop", {})]),
    Scenario("normal_evening", "Normal evening (no disruptions)",
             "18:00-21:00 regular demand, clear weather. Control scenario.",
             18.0, 21.0, base_rate=1.6),
    Scenario("full_day", "Full day (≈4,000 orders)",
             "08:00-23:00. Thousands of orders, evening rain at 19:00-20:15 and a stock-out at HSR at 13:00.",
             8.0, 23.0, base_rate=5.0, riders=100, picker_mult=2.0,
             events=[(300, "stockout", {"store_id": "S2"}), (660, "rain", {}), (735, "rain_stop", {})]),
    Scenario("stress", "Stress: 500+ active orders",
             "19:00-20:00 at extreme demand (≈35 orders/min) to measure dispatch latency with 500+ concurrent orders.",
             19.0, 20.0, base_rate=30.0, riders=140, picker_mult=3.0, sla_min=15.0),
]}


def demand_weights(zone) -> np.ndarray:
    """Customer location weights over road nodes: residential hotspots (seeded, fixed)."""
    hotspots = [  # lat, lon, weight, sigma_deg
        (12.9345, 77.6255, 1.0, 0.006),   # Koramangala 4th-6th blk
        (12.9150, 77.6160, 1.2, 0.006),   # BTM
        (12.9120, 77.6370, 0.9, 0.007),   # HSR
        (12.9400, 77.6400, 0.6, 0.006),   # Ejipura / Viveknagar side
        (12.9230, 77.6230, 0.7, 0.008),   # Madiwala / Jakkasandra
    ]
    w = np.full(zone.n, 0.08)
    for la, lo, wt, sg in hotspots:
        d2 = ((zone.lat - la) ** 2 + ((zone.lon - lo) * 0.975) ** 2) / (sg ** 2)
        w += wt * np.exp(-0.5 * d2)
    return w / w.sum()


def det_rng(*keys: int) -> np.random.Generator:
    """Deterministic RNG from integer keys: identical noise for the same order in both worlds."""
    return np.random.default_rng([int(k) & 0xFFFFFFFF for k in keys])
