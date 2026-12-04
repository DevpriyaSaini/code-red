// Mirrors CONTRACT.md exactly. A = baseline, B = SwiftGrid everywhere.
import type { FeatureCollection, LineString, Polygon } from "geojson";

export type WorldKey = "A" | "B";

export type Store = { id: string; name: string; lat: number; lon: number; pickers: number };
export type Sku = { id: string; name: string; cat: string; price: number };

export type Zone = {
  name: string;
  bbox: [number, number, number, number]; // [w,s,e,n]
  attribution: string;
  roads: FeatureCollection<LineString, { hw: string }>;
  stores: Store[];
  hexes: FeatureCollection<Polygon, { h3: string }>;
  skus: Sku[];
  center: [number, number]; // [lon, lat]
};

export type Scenario = {
  id: string;
  name: string;
  description: string;
  start_clock: string;
  end_clock: string;
  sla_min: number;
};

export type RunInfo = {
  run_id: string;
  scenario: string;
  seed: number;
  speed: number;
  start_clock: string;
  end_clock: string;
  sla_min: number;
};

export type RunListItem = { run_id: string; scenario: string; seed: number; status: string; clock: string; progress: number };

export type ControlAction = "pause" | "resume" | "stop" | "speed";
export type ControlResponse = { ok: boolean; status: string; speed: number };

export type DisruptType = "rain" | "rain_stop" | "rider_shortage" | "stockout" | "surge";
export type DisruptParams = { count?: number; store_id?: string; multiplier?: number; minutes?: number };

/** 0 idle · 1 to_store · 2 waiting_pickup · 3 delivering · 4 returning/repositioning · 5 break · 6 offline */
export type RiderStatus = 0 | 1 | 2 | 3 | 4 | 5 | 6;
/** 0 queued_for_pick · 1 picking · 2 ready_waiting_rider · 3 out_for_delivery */
export type OrderState = 0 | 1 | 2 | 3;

export type RiderTuple = [id: number, lat: number, lon: number, status: RiderStatus, load: number];
export type OrderTuple = [id: number, lat: number, lon: number, state: OrderState, store: number, age_s: number];
export type RouteTuple = [rider_id: number, coords: [number, number][]];

export type StoreLoad = { id: string; queue: number; picking: number; ready: number; pickers: number; stockouts: number };

export type Kpi = {
  orders_total: number;
  delivered: number;
  active: number;
  cancelled: number;
  late: number;
  on_time_pct: number;
  avg_delivery_min: number;
  p90_delivery_min: number;
  eta_mae_min: number;
  cost_per_order: number;
  orders_per_rider_hour: number;
  rider_utilization_pct: number;
  batched_pct: number;
  substitutions: number;
  splits: number;
  safety_violations: number;
  max_speed_kmh: number;
  decision_p50_ms: number;
  decision_p95_ms: number;
  decision_max_ms: number;
};

export type World = {
  riders: RiderTuple[];
  stores: StoreLoad[];
  orders: OrderTuple[];
  routes: RouteTuple[];
  kpi: Kpi;
};

export type EventKind = "rain" | "rain_stop" | "rider_shortage" | "stockout" | "surge" | "restock" | "info" | "order";
export type SimEvent = { t: number; clock: string; kind: EventKind; text: string; severity: "info" | "warn" | "crit" };

export type DecisionKind = "assign" | "batch" | "substitute" | "split" | "reroute";
export type Candidate = {
  store_id: string;
  queue_min: number | null;
  rider_min: number | null;
  travel_min: number | null;
  total_min: number | null;
  feasible: boolean;
  note?: string;
};
export type Decision = {
  order_id: number;
  clock: string;
  chosen: { store_id: string; eta_min: number | null; rider_id?: number | null };
  baseline: { store_id: string | null; eta_min: number | null };
  candidates: Candidate[];
  reason: string;
  kind: DecisionKind;
};

export type SeriesSide = { on_time_pct: number; avg_delivery_min: number; active: number; cost_per_order: number };
export type SeriesPoint = { clock: string; t: number; A: SeriesSide; B: SeriesSide };

export type Frame = {
  type: "frame";
  run_id: string;
  t: number;
  clock: string;
  status: "running" | "paused" | "finished";
  speed: number;
  progress: number;
  weather: { rain: boolean; surge: number };
  A: World;
  B: World;
  hex: { cells: string[]; counts: number[] };
  events: SimEvent[];
  decisions: Decision[];
  series?: SeriesPoint;
};

export type Target = { id: string; name: string; target: string; value: string; pass: boolean };

export type Summary = {
  run_id: string;
  scenario: string;
  seed: number;
  status: string;
  clock: string;
  sla_min: number;
  kpi: { A: Kpi; B: Kpi };
  series: SeriesPoint[];
  targets: Target[];
};

export type Quote = { eta_min: number; store_id: string; store_name: string; explanation: string };
export type OrderResponse = {
  order_id: number;
  quote: Quote;
  baseline_quote: { eta_min: number; store_id: string; store_name: string };
};

/**
 * OrderView is not specified in CONTRACT.md. The fields below are what the web app
 * reads, all optional, and the parser in lib/api.ts tolerates numeric OrderState too.
 */
export type OrderView = {
  order_id: number;
  state: string | number; // "placed"|"picking"|"ready"|"out_for_delivery"|"delivered"|"cancelled" or OrderState number
  store_id?: string;
  rider_id?: number | null;
  rider?: [number, number] | null; // [lat, lon]
  lat?: number;
  lon?: number;
  eta_min?: number;
  age_s?: number;
  route?: [number, number][]; // [lat, lon]
  timeline?: { state: string; clock: string }[];
  delivered_clock?: string | null;
};

export type EvalRequest = { scenarios?: string[]; seeds?: number[]; ablation?: boolean };
export type EvalResult = {
  job_id: string;
  status: "queued" | "running" | "done" | "error";
  progress: number;
  runs: { scenario: string; seed: number; policy: string; kpi: Kpi }[];
  aggregate: {
    scenario: string;
    A: Kpi;
    B: Kpi;
    delta: { avg_delivery_pct: number; on_time_pp: number; cost_pct: number };
  }[];
  ablation?: { variant: string; kpi: Kpi }[];
  targets: Target[];
  error?: string;
};

export type RunFinished = { type?: "run_finished"; run_id: string; summary: Summary };
