# SwiftGrid

**Queue-aware dispatch for 10-minute commerce, proven A/B in a live digital twin.**

CODERED'26 · Startup Track · MyStartupWave · PS 02 "HyperSpeed Quick Commerce"

---

## The pitch

In quick commerce the nearest dark store is often the slowest one. At 7:30 pm the closest store
may have eight orders waiting to be picked, while one 900 m further away has an idle picker and a
rider already at the door. Nearest-store dispatch ignores that, so delivery times grow and riders
sit idle at the same time. **SwiftGrid picks the store and the rider together.** It estimates
pack-queue, rider and travel time with an ML ETA model, solves the assignment for all open orders
at once with OR-Tools instead of one order at a time, batches compatible orders, moves idle
riders to where demand is forecast next, and recovers from stock-outs by substituting items or
splitting the order. We compare it A/B against a nearest-store baseline in a seeded digital twin
of **Koramangala–HSR–BTM (Bengaluru)** built on real OpenStreetMap roads. Both worlds get the same
orders, riders and disruptions (rain, rider shortage, stock-outs, demand surges), so any gap in
the results comes from the dispatch policy.

| World | Policy |
|---|---|
| **A · Baseline** (coral) | nearest store that has every item in stock + first free rider |
| **B · SwiftGrid** (lime) | joint store + rider choice on ML ETA, global OR-Tools assignment, batching, predictive repositioning, substitute/split stock-out recovery |

---

## Architecture

```mermaid
flowchart LR
    subgraph Browser
      W["web · Next.js 14<br/>MapLibre · Recharts<br/>:3000"]
    end
    subgraph Backend
      A["api · Node 20 / Express<br/>Socket.IO gateway<br/>:4000"]
      E["engine · FastAPI<br/>SimPy twin · LightGBM ETA<br/>OR-Tools · H3<br/>:8000"]
      R[("Redis<br/>pub/sub frames")]
      P[("Postgres<br/>run history")]
    end
    W -- "REST /api/*" --> A
    W <-. "Socket.IO frame / run_finished" .-> A
    A -- "HTTP proxy (validated, typed)" --> E
    E -- "PUBLISH swiftgrid:frames:{run_id} (~5/s)<br/>swiftgrid:events" --> R
    R -- "PSUBSCRIBE" --> A
    A -- "runs / evaluations" --> P
```

<details><summary>ASCII version</summary>

```
web (Next.js :3000) ──REST + Socket.IO──► api (Node/Express :4000) ──HTTP──► engine (FastAPI :8000)
                                             ▲   └── Postgres (:5432) run history         │
                                             └──────── Redis pub/sub frames ◄─────────────┘
```
</details>

| Service | Responsibility |
|---|---|
| `engine/` | Python 3.11 · FastAPI · SimPy · LightGBM · OR-Tools · H3. Runs both worlds in lockstep, makes the dispatch decisions, publishes live frames to Redis and runs batch evaluations. |
| `api/` | Node 20 · Express · TypeScript · Socket.IO · ioredis · pg · zod. Public gateway: validated, typed proxy to the engine; caches the ~3 MB zone (gzip + ETag); fans Redis frames out to Socket.IO rooms `run:{run_id}` with volatile emits so slow clients drop frames instead of lagging; stores run history in Postgres. It keeps serving when Redis or Postgres are down. |
| `web/` | Next.js 14 · Tailwind · maplibre-gl · recharts · socket.io-client. Side-by-side live map, KPIs, decision explanations, disruption controls and the evaluation report. |

The service contract lives in [`CONTRACT.md`](CONTRACT.md).

---

## Quick start

Requires Docker Desktop (or Docker Engine with Compose v2).

```bash
cp .env.example .env        # optional, the defaults work as-is
docker compose up --build
```

Open **http://localhost:3000**.

| URL | What |
|---|---|
| http://localhost:3000 | SwiftGrid dashboard |
| http://localhost:4000/api/health | gateway health `{ok, engine, redis, db}` |
| http://localhost:8000/docs | engine OpenAPI docs |

On first boot the engine loads the road graph and models, so its health check gives it 60 s to
start. The API answers immediately and reports `engine:false` until the engine is ready.
To reset run history, run `docker compose down -v`.

---

## Local development

Start the infrastructure in Docker and run the three services on the host:

```bash
docker compose up -d postgres redis
```

**Engine** (Python 3.11):

```bash
cd engine
python -m venv .venv
# Windows: .venv\Scripts\activate    macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --port 8000 --reload
```

**API** (Node 20+), default `ENGINE_URL=http://localhost:8000`, Redis and Postgres on localhost:

```bash
cd api
npm install
npm run dev        # tsx watch on :4000
npm test           # vitest: validation + proxy error mapping
npm run build && npm start
```

**Web** (Node 20+):

```bash
cd web
npm install
npm run dev        # http://localhost:3000, uses NEXT_PUBLIC_API_URL (default http://localhost:4000)
```

### API surface (`:4000`)

| Method & path | Notes |
|---|---|
| `GET /api/health` | `{ok, engine, redis, db}` |
| `GET /api/zone` | cached in memory, gzip, `ETag` / `304` |
| `GET /api/scenarios` | |
| `POST /api/runs` · `GET /api/runs` | `{scenario, seed, speed 1..1000}`; each run is recorded in Postgres |
| `POST /api/runs/:id/control` | `pause · resume · stop · speed` |
| `POST /api/runs/:id/disrupt` | `rain · rain_stop · rider_shortage · stockout · surge` |
| `POST /api/runs/:id/order` | `{lat, lon, items[≤30]}` → SwiftGrid quote vs baseline quote |
| `GET /api/runs/:id/orders/:order_id` · `GET /api/runs/:id/summary` | |
| `POST /api/evaluate` · `GET /api/evaluate/:job_id` | finished evaluations are stored in Postgres |
| `GET /api/history` | last 50 runs + last 20 evaluations |
| Socket.IO | emit `join`/`leave` `{run_id}`; receive `frame` and `run_finished` |

Errors always come back as JSON `{error}`: `400` validation, `404` unknown run/job, `502` engine
unreachable or failing, `504` engine timeout.

---

## Official targets

| # | Target | Threshold | How we measure it |
|---|---|---|---|
| 1 | Delivery performance | **≥ 15 % lower average delivery time** *or* **≥ 20 % higher on-time rate** vs baseline | `avg_delivery_min`, `on_time_pct` (B vs A, same seed) |
| 2 | Cost efficiency | achieved **without higher cost per order** | `cost_per_order` B ≤ A (rider time + distance, picking labour, cancellation penalty) |
| 3 | Decision latency | **< 2 s per decision at 500+ active orders** | `decision_p95_ms`, `decision_max_ms` |
| 4 | ETA accuracy | **MAE < 2 min** | `eta_mae_min` (promised vs actual) |
| 5 | Safety | **zero safety violations** | `safety_violations`, `max_speed_kmh` (riders are never pushed past speed limits) |

Every summary and evaluation result reports each target as pass/fail (`targets[]`), and the
dashboard shows them live.

---

## Results

<!-- RESULTS -->
Mean of seeds 1–5 per scenario, same orders and disruptions for both policies
(`python engine/scripts/evaluate.py` regenerates `engine/data/results.json`). A = baseline, B = SwiftGrid.

| Scenario | Orders | Avg delivery A → B | On-time (≤15 min) A → B | Cost / order A → B | ETA MAE A → B |
|---|---|---|---|---|---|
| Evening rush (surge, stock-out, rain, −6 riders) | 395 | 30.3 → **16.4 min (−46%)** | 33.2% → **49.7%** | ₹74.1 → **₹57.0 (−23%)** | 20.2 → 2.54 min |
| Normal evening | 330 | 10.7 → **9.1 min (−15%)** | 83.4% → **94.6%** | ₹60.9 → **₹55.4 (−9%)** | 2.85 → **0.80 min** |
| Full day 08:00–23:00 | 3,180 | 21.3 → **10.6 min (−50%)** | 61.0% → **82.0%** | ₹65.4 → **₹53.9 (−18%)** | 12.9 → **1.15 min** |

**Official targets:**
- **Delivery gain: passes.** Delivery time is 15–50% lower in every scenario and cost per order never increases.
- **Latency: passes.** SwiftGrid decisions take p95 5.4 ms and at most 20 ms in the stress scenario, with **1,486 active orders** at peak.
- **Safety: passes.** There are 0 speed or workload violations, and the maximum simulated rider speed is 31 km/h.
- **ETA error: passes on the normal evening and the full day, but not in the disrupted evening rush (2.54 min).** Most of that error comes from orders placed just before the 20:00 rider shortage, which a checkout-time quote cannot foresee. The next step is live ETA re-quotes.

**Ablation** (evening rush, seeds 1–3): what each lever adds.

| Variant | Avg delivery | On-time | Cost/order |
|---|---|---|---|
| Baseline: nearest store + first free rider | 30.1 min | 33.4% | ₹73.3 |
| + queue-aware store choice | 29.2 | 36.3% | ₹73.9 |
| + ML ETA (LightGBM) | 28.7 | 35.8% | ₹72.8 |
| + global assignment (OR-Tools) | 20.8 | 37.1% | ₹68.4 |
| + order batching | 17.8 | 41.5% | ₹60.5 |
| + predictive repositioning (= full SwiftGrid) | **16.1** | **50.8%** | **₹56.8** |

**ML on held-out seeds:**
- **ETA model:** LightGBM error is 1.23 min against 1.39 min for the hand-written queue + travel heuristic.
- **15-minute demand forecast:** error is 2.75 orders against 3.83 for the "same as the last 15 min" rule.

All of these are simulation results under stated, synthetic assumptions. They are not field measurements.
<!-- /RESULTS -->

---

## Reproducibility

Every run is fully determined by **scenario + seed**. The same pair produces the same order
stream, rider shifts and disruption timeline, and both worlds consume exactly the same stream.

```bash
# one live run
curl -X POST localhost:4000/api/runs -H 'content-type: application/json' \
     -d '{"scenario":"evening_rush","seed":42,"speed":60}'

# batch A/B evaluation over several scenarios and seeds (+ ablation of each SwiftGrid component)
curl -X POST localhost:4000/api/evaluate -H 'content-type: application/json' \
     -d '{"scenarios":["evening_rush"],"seeds":[1,2,3,4,5],"ablation":true}'
curl localhost:4000/api/evaluate/<job_id>
```

`GET /api/scenarios` lists the available scenarios with their clock window and SLA. Past runs and
evaluations, with their full summaries, are listed at `GET /api/history`.

---

## Data and assumptions

- **Road network**: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors,
  available under the **Open Database License (ODbL) 1.0**. Rider travel times are computed on
  this real road graph of Koramangala, HSR Layout and BTM Layout.
- **Stores**: 4 dark stores (S1–S4) at plausible locations in the zone, each with a fixed picker
  count. **Fleet**: 40 riders with shifts, breaks and speed caps.
- **Orders and SKUs are synthetic**: about 300 SKUs across grocery categories, demand varying by
  time of day and H3 hexagon (res 9), with seeded stock levels and stock-outs. No real customer or
  company data is used.
- **Disruptions** (rain, rider shortage, stock-out, demand surge) are injected identically into
  both worlds, either on a scenario timeline or live from the dashboard.
- **Cost model**: rider time and distance, picking labour, and a penalty per cancelled order, in INR.

---

## Tech stack

| Layer | Tech |
|---|---|
| Simulation & optimisation | Python 3.11, FastAPI, SimPy, LightGBM (ETA), Google OR-Tools (assignment), Uber H3, OSM road graph |
| Gateway | Node 20, Express, TypeScript, Socket.IO, ioredis, node-postgres, zod, helmet, pino |
| Frontend | Next.js 14 (App Router), TypeScript, Tailwind CSS, MapLibre GL, Recharts, socket.io-client |
| Data & messaging | PostgreSQL 16 (run history), Redis 7 (live frame pub/sub) |
| Delivery | Docker multi-stage images, Docker Compose with health-gated startup |

---

## Repository layout

```
swiftgrid/
  docker-compose.yml   .env.example   README.md   CONTRACT.md
  engine/   simulation, ML ETA, dispatch policies, evaluation      (FastAPI :8000)
  api/      gateway, Socket.IO fan-out, Postgres history          (Express :4000)
  web/      live dashboard                                        (Next.js :3000)
```
