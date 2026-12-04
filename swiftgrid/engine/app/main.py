"""SwiftGrid engine HTTP API (see CONTRACT.md)."""
from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from pydantic import BaseModel, Field

from .ml import get_models
from .runner import JOBS, REGISTRY, EvalJob
from .scenario import CATALOG, SCENARIOS
from .zone import get_zone

@asynccontextmanager
async def lifespan(_: FastAPI):
    get_zone().geo()   # warm caches before serving
    get_models()
    yield


app = FastAPI(title="SwiftGrid engine", version="1.0.0", lifespan=lifespan)
app.add_middleware(GZipMiddleware, minimum_size=2048)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


class RunReq(BaseModel):
    scenario: str = "evening_rush"
    seed: int = 42
    speed: float = Field(60, ge=1, le=1000)


class ControlReq(BaseModel):
    action: Literal["pause", "resume", "stop", "speed"]
    speed: float | None = None


class DisruptReq(BaseModel):
    type: Literal["rain", "rain_stop", "rider_shortage", "stockout", "surge"]
    params: dict | None = None


class OrderReq(BaseModel):
    lat: float
    lon: float
    items: list[str] = Field(min_length=1, max_length=30)


class EvalReq(BaseModel):
    scenarios: list[str] | None = None
    seeds: list[int] | None = None
    ablation: bool = False


def _run(rid: str):
    r = REGISTRY.get(rid)
    if r is None:
        raise HTTPException(404, "run not found")
    return r


@app.get("/health")
def health():
    m = get_models()
    return {"ok": True, "models": {"eta": m.eta is not None, "demand": m.demand is not None}, "model_metrics": m.meta}


@app.get("/zone")
def zone():
    z = get_zone()
    return {**z.geo(), "skus": [{k: c[k] for k in ("id", "name", "cat", "price")} for c in CATALOG]}


@app.get("/scenarios")
def scenarios():
    return [s.public() for s in SCENARIOS.values()]


@app.post("/runs")
def create_run(req: RunReq):
    if req.scenario not in SCENARIOS:
        raise HTTPException(400, f"unknown scenario {req.scenario}")
    r = REGISTRY.create(req.scenario, req.seed, req.speed)
    s = r.scen
    return {"run_id": r.id, "scenario": s.id, "seed": r.seed, "speed": r.speed, "start_clock": s.clock(0),
            "end_clock": s.clock(s.duration_s), "sla_min": s.sla_min}


@app.get("/runs")
def list_runs():
    return [r.info() for r in list(REGISTRY.runs.values())]


@app.post("/runs/{rid}/control")
def control(rid: str, req: ControlReq):
    return _run(rid).control(req.action, req.speed)


@app.post("/runs/{rid}/disrupt")
def disrupt(rid: str, req: DisruptReq):
    r = _run(rid)
    if r.status not in ("running", "paused"):
        raise HTTPException(409, "run is not active")
    return {"ok": True, "event": r.disrupt(req.type, req.params)}


@app.post("/runs/{rid}/order")
def order(rid: str, req: OrderReq):
    r = _run(rid)
    if r.status not in ("running", "paused"):
        raise HTTPException(409, "run is not active")
    try:
        return r.inject_order(req.lat, req.lon, req.items)
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.get("/runs/{rid}/orders/{oid}")
def order_view(rid: str, oid: int):
    return _run(rid).order_view(oid)


@app.get("/runs/{rid}/frame")
def last_frame(rid: str):
    r = _run(rid)
    return r.last_frame or {}


@app.get("/runs/{rid}/summary")
def summary(rid: str):
    r = _run(rid)
    return r.summary or r.make_summary()


@app.post("/evaluate")
def evaluate(req: EvalReq):
    sc = req.scenarios or ["evening_rush", "normal_evening"]
    bad = [s for s in sc if s not in SCENARIOS]
    if bad:
        raise HTTPException(400, f"unknown scenarios {bad}")
    seeds = (req.seeds or [1, 2, 3])[:10]
    job = EvalJob(sc, seeds, req.ablation)
    JOBS[job.id] = job
    return {"job_id": job.id}


@app.get("/evaluate/{jid}")
def evaluate_view(jid: str):
    j = JOBS.get(jid)
    if j is None:
        raise HTTPException(404, "job not found")
    return j.view()
