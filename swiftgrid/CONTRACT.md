# SwiftGrid: service contract (source of truth for all services)

SwiftGrid is our CODERED'26 entry (Startup Track · MyStartupWave · PS 02 "HyperSpeed Quick Commerce").
It is a live digital twin of one Bengaluru zone (Koramangala–HSR–BTM) with 4 dark stores and 40 riders.
**Two worlds run in lockstep on the same seeded orders and disruptions:**
- **A = Baseline**: nearest store with full stock + first free rider.
- **B = SwiftGrid**: queue-aware joint store/rider choice using ML ETA, global assignment (OR-Tools), batching, predictive repositioning, and stock-out recovery (substitute/split).

```
web (Next.js :3000) ──REST + Socket.IO──► api (Node/Express :4000) ──HTTP──► engine (FastAPI :8000)
                                             ▲   └── Postgres (:5432) run history         │
                                             └──────── Redis pub/sub frames ◄─────────────┘
```

## Repository layout
```
swiftgrid/
  docker-compose.yml   .env.example   README.md   CONTRACT.md
  engine/   Python 3.11 · FastAPI · SimPy · LightGBM · OR-Tools · H3   (owner: lead)
  api/      Node 20 · Express · TypeScript · Socket.IO · ioredis · pg   (owner: api agent)
  web/      Next.js 14 App Router · TypeScript · Tailwind · maplibre-gl · recharts · socket.io-client (owner: web agent)
```

## Ports and env
| service | port | env |
|---|---|---|
| web | 3000 | `NEXT_PUBLIC_API_URL` (browser-facing, default `http://localhost:4000`) |
| api | 4000 | `ENGINE_URL` (default `http://engine:8000`), `REDIS_URL` (`redis://redis:6379`), `DATABASE_URL` (`postgres://swiftgrid:swiftgrid@postgres:5432/swiftgrid`), `CORS_ORIGIN` (`*`) |
| engine | 8000 | `REDIS_URL` |
| redis | 6379 | |
| postgres | 5432 | user/pass/db = swiftgrid |

## Engine HTTP API (internal; api proxies 1:1 under `/api`)
All JSON. A = baseline, B = swiftgrid everywhere.

| method & path | body | response |
|---|---|---|
| `GET /health` | – | `{ok:true}` |
| `GET /zone` | – | `Zone` (below), ~2–3 MB, cache it |
| `GET /scenarios` | – | `[{id,name,description,start_clock,end_clock,sla_min}]` |
| `POST /runs` | `{scenario:"evening_rush", seed:42, speed:60}` | `{run_id, scenario, seed, speed, start_clock, end_clock, sla_min}` (run starts immediately) |
| `GET /runs` | – | `[{run_id, scenario, seed, status, clock, progress}]` |
| `POST /runs/{id}/control` | `{action:"pause"\|"resume"\|"stop"\|"speed", speed?:number}` | `{ok, status, speed}` |
| `POST /runs/{id}/disrupt` | `{type:"rain"\|"rain_stop"\|"rider_shortage"\|"stockout"\|"surge", params?:{count?:number, store_id?:string, multiplier?:number, minutes?:number}}` | `{ok, event:Event}` |
| `POST /runs/{id}/order` | `{lat, lon, items:string[] /*sku ids*/}` | `{order_id, quote:{eta_min, store_id, store_name, explanation}, baseline_quote:{eta_min, store_id, store_name}}` |
| `GET /runs/{id}/orders/{order_id}` | – | `{A:OrderView\|null, B:OrderView\|null}` |
| `GET /runs/{id}/summary` | – | `Summary` |
| `POST /evaluate` | `{scenarios?:string[], seeds?:number[], ablation?:boolean}` | `{job_id}` |
| `GET /evaluate/{job_id}` | – | `EvalResult` |

### Zone
```ts
type Zone = {
  name: string; bbox: [w,s,e,n]; attribution: string;
  roads: GeoJSON.FeatureCollection<LineString, {hw: string /*primary|secondary|tertiary|residential|...*/}>;
  stores: {id:string; name:string; lat:number; lon:number; pickers:number}[];   // S1..S4
  hexes: GeoJSON.FeatureCollection<Polygon, {h3: string}>;   // H3 res-9 cells covering the zone
  skus: {id:string; name:string; cat:string; price:number}[];  // ~300
  center: [lon, lat];
}
```

### Live frames (Redis channel `swiftgrid:frames:{run_id}`, ~5 per second)
```ts
type Frame = {
  type: "frame"; run_id: string;
  t: number;            // sim seconds since scenario start
  clock: string;        // "19:32"
  status: "running"|"paused"|"finished"; speed: number; progress: number; // 0..1
  weather: { rain: boolean; surge: number /*demand multiplier*/ };
  A: World; B: World;
  hex: { cells: string[]; counts: number[] };   // orders in last 30 sim-min per H3 cell (union of both worlds' identical demand)
  events: Event[];       // NEW since previous frame (may be empty)
  decisions: Decision[]; // NEW SwiftGrid decisions since previous frame (cap 20)
  series?: SeriesPoint;  // present every 5 sim-minutes
};
type World = {
  riders: [id:number, lat:number, lon:number, status:RiderStatus, load:number][];
  stores: {id:string; queue:number /*orders waiting to be picked*/; picking:number; ready:number /*packed, awaiting rider*/; pickers:number; stockouts:number}[];
  orders: [id:number, lat:number, lon:number, state:OrderState, store:number /*index into stores, -1 none*/, age_s:number][]; // active only
  routes: [rider_id:number, coords:[lat,lon][]][]; // remaining path for riders currently moving (status 1,3,4), coords decimated
  kpi: Kpi;
};
// RiderStatus: 0 idle · 1 to_store · 2 waiting_pickup · 3 delivering · 4 returning/repositioning · 5 break · 6 offline
// OrderState:  0 queued_for_pick · 1 picking · 2 ready_waiting_rider · 3 out_for_delivery
type Kpi = {
  orders_total:number; delivered:number; active:number; cancelled:number; late:number;
  on_time_pct:number;          // delivered within SLA / (delivered + cancelled), 0..100
  avg_delivery_min:number; p90_delivery_min:number; eta_mae_min:number;
  cost_per_order:number;       // INR per delivered order (rider time+distance, picking labour, cancellation penalty)
  orders_per_rider_hour:number; rider_utilization_pct:number; batched_pct:number;
  substitutions:number; splits:number; safety_violations:number; max_speed_kmh:number;
  decision_p50_ms:number; decision_p95_ms:number; decision_max_ms:number;
};
type Event = { t:number; clock:string; kind:"rain"|"rain_stop"|"rider_shortage"|"stockout"|"surge"|"restock"|"info"|"order"; text:string; severity:"info"|"warn"|"crit" };
type Decision = {
  order_id:number; clock:string;
  chosen: { store_id:string; eta_min:number; rider_id?:number };
  baseline: { store_id:string|null; eta_min:number|null };
  candidates: { store_id:string; queue_min:number; rider_min:number; travel_min:number; total_min:number; feasible:boolean; note?:string }[];
  reason: string;              // human readable, e.g. "Chose HSR Sector 2 over BTM 2nd Stage: pack queue 2.1 vs 8.4 min, ETA 11.2 vs 16.9 min"
  kind: "assign"|"batch"|"substitute"|"split"|"reroute";
};
type SeriesPoint = { clock:string; t:number; A:{on_time_pct:number; avg_delivery_min:number; active:number; cost_per_order:number}; B:{...same} };
```
Redis channel `swiftgrid:events` receives `{type:"run_finished", run_id, summary:Summary}` once per run.

### OrderView (`GET /runs/{id}/orders/{order_id}` → `{A: OrderView|null, B: OrderView|null}`)
```ts
type OrderView = { order_id:number; id:number; state:"placed"|"picking"|"ready"|"out_for_delivery"|"delivered"|"cancelled";
  store_id:string|null; store_name:string|null; rider_id:number|null; rider:[lat,lon]|null; route:[lat,lon][]|null;
  lat:number; lon:number; age_s:number; items:number; eta_min:number|null; quote_min:number|null; eta_clock:string|null;
  delivered_clock:string|null; delivered_min:number|null; cancel_reason:string|null; batched:boolean; split:boolean; substituted:boolean;
  timeline:{state:string; clock:string}[] };
```

### Summary / evaluation
```ts
type Summary = { run_id, scenario, seed, status, clock, sla_min, kpi:{A:Kpi, B:Kpi}, series:SeriesPoint[], targets:Target[] };
type Target = { id:string; name:string; target:string; value:string; pass:boolean };
// targets: delivery_gain (≥15% lower avg time OR ≥20% higher on-time), cost (B cost/order ≤ A), latency (p95 < 2000ms),
//          eta_mae (B < 2 min), safety (0 violations)
type EvalResult = { job_id, status:"queued"|"running"|"done"|"error", progress:number,
  runs:{scenario:string; seed:number; policy:string; kpi:Kpi}[],
  aggregate:{scenario:string; A:Kpi; B:Kpi; delta:{avg_delivery_pct:number; on_time_pp:number; cost_pct:number}}[],
  ablation?: {variant:string; kpi:Kpi}[], targets: Target[] };
```

## Node API (public, :4000)
- Proxies every engine route above under `/api` (e.g. `GET /api/zone` → `GET engine/zone`; cache `/zone` in memory).
- `GET /api/history` → `{runs:[...rows from runs table], evaluations:[...]}`.
- Socket.IO (default path): client emits `join` `{run_id}` / `leave` `{run_id}`; server emits `frame` (Frame) to room `run:{run_id}` and `run_finished` `{run_id, summary}`. Use one Redis `psubscribe('swiftgrid:frames:*')`.
- Postgres tables (create on boot): `runs(run_id text pk, scenario text, seed int, started_at timestamptz default now(), finished_at timestamptz, summary jsonb)`, `evaluations(job_id text pk, created_at timestamptz default now(), request jsonb, result jsonb)`. Insert run on `POST /api/runs`; update on `run_finished`. Store evaluation when GET returns status done.

## Design language (web + deck)
Dark "night-city" aesthetic: background `#05070d`, panels `#0b1020` with 1px borders `rgba(255,255,255,.08)` and soft neon glows.
Accents: lime `#c8ff3d` (SwiftGrid / good), amber `#ffc53d` (warning / highlight), coral `#ff4d6d` (baseline / bad / late), cyan `#38e1ff` (info / riders), violet `#9b7bff`.
Fonts: headings **Unbounded** (700/800), body **Inter**, handwritten annotations **Caveat Brush** (amber/coral), numbers **JetBrains Mono**.
Baseline is always coral, SwiftGrid always lime.
