// REST client for the SwiftGrid Node API, with transparent fallback to the in-browser mock engine.
import type {
  ControlAction,
  ControlResponse,
  DisruptParams,
  DisruptType,
  EvalRequest,
  EvalResult,
  OrderResponse,
  OrderView,
  RunInfo,
  RunListItem,
  Scenario,
  SimEvent,
  Summary,
  Zone,
} from "./types";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000").replace(/\/$/, "");
const FORCE_MOCK = process.env.NEXT_PUBLIC_MOCK === "1";

export type Mode = "live" | "mock";
let modeP: Promise<Mode> | null = null;
const modeListeners = new Set<(m: Mode) => void>();
let currentMode: Mode | null = null;

async function probe(): Promise<Mode> {
  if (FORCE_MOCK) return "mock";
  try {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 2500);
    const res = await fetch(`${API_URL}/api/scenarios`, { signal: ctl.signal, cache: "no-store" });
    clearTimeout(to);
    return res.ok ? "live" : "mock";
  } catch {
    return "mock";
  }
}

/** Resolves once per page load: "live" if the API answers, otherwise "mock". */
export function getMode(): Promise<Mode> {
  if (!modeP) {
    modeP = probe().then((m) => {
      currentMode = m;
      modeListeners.forEach((l) => l(m));
      return m;
    });
  }
  return modeP;
}
export function peekMode() {
  return currentMode;
}
export function onMode(l: (m: Mode) => void) {
  modeListeners.add(l);
  if (currentMode) l(currentMode);
  return () => modeListeners.delete(l);
}

const mock = () => import("./mock/engine");

async function http<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}/api${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
    cache: "no-store",
  });
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const j = await res.json();
      msg = j.detail || j.error || j.message || msg;
    } catch {
      /* ignore */
    }
    throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
  }
  return (await res.json()) as T;
}
const post = <T>(path: string, body: unknown) => http<T>(path, { method: "POST", body: JSON.stringify(body) });

let zoneP: Promise<Zone> | null = null;
export function getZone(): Promise<Zone> {
  if (!zoneP) {
    zoneP = (async () => ((await getMode()) === "mock" ? (await mock()).mockZone() : http<Zone>("/zone")))();
    zoneP.catch(() => (zoneP = null));
  }
  return zoneP;
}

export async function getScenarios(): Promise<Scenario[]> {
  return (await getMode()) === "mock" ? (await mock()).mockScenarios() : http<Scenario[]>("/scenarios");
}

export async function startRun(scenario: string, seed: number, speed: number): Promise<RunInfo> {
  if ((await getMode()) === "mock") return (await mock()).mockStartRun({ scenario, seed, speed });
  const before = new Set((await listRuns().catch(() => [] as RunListItem[])).map((r) => r.run_id));
  try {
    return await post<RunInfo>("/runs", { scenario, seed, speed });
  } catch (e) {
    // The API proxy can time out (504) while the engine still creates the run. Adopt it if it appears.
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const fresh = (await listRuns().catch(() => [] as RunListItem[])).find(
        (r) => !before.has(r.run_id) && r.scenario === scenario && r.seed === seed && r.status !== "finished",
      );
      if (fresh) {
        const sc = (await getScenarios().catch(() => [] as Scenario[])).find((x) => x.id === scenario);
        return {
          run_id: fresh.run_id, scenario, seed, speed,
          start_clock: sc?.start_clock ?? fresh.clock, end_clock: sc?.end_clock ?? "", sla_min: sc?.sla_min ?? 15,
        };
      }
    }
    throw e;
  }
}

export async function listRuns(): Promise<RunListItem[]> {
  return (await getMode()) === "mock" ? (await mock()).mockRuns() : http<RunListItem[]>("/runs");
}

export async function controlRun(id: string, action: ControlAction, speed?: number): Promise<ControlResponse> {
  return (await getMode()) === "mock" ? (await mock()).mockControl(id, action, speed) : post<ControlResponse>(`/runs/${id}/control`, { action, speed });
}

export async function disrupt(id: string, type: DisruptType, params?: DisruptParams): Promise<{ ok: boolean; event: SimEvent }> {
  return (await getMode()) === "mock" ? (await mock()).mockDisrupt(id, type, params) : post(`/runs/${id}/disrupt`, { type, params });
}

export async function placeOrder(id: string, lat: number, lon: number, items: string[]): Promise<OrderResponse> {
  return (await getMode()) === "mock" ? (await mock()).mockOrder(id, lat, lon, items) : post<OrderResponse>(`/runs/${id}/order`, { lat, lon, items });
}

export async function getOrder(id: string, orderId: number): Promise<{ A: OrderView | null; B: OrderView | null }> {
  return (await getMode()) === "mock" ? (await mock()).mockGetOrder(id, orderId) : http(`/runs/${id}/orders/${orderId}`);
}

export async function getSummary(id: string): Promise<Summary> {
  return (await getMode()) === "mock" ? (await mock()).mockSummary(id) : http<Summary>(`/runs/${id}/summary`);
}

export async function startEvaluation(req: EvalRequest): Promise<{ job_id: string }> {
  return (await getMode()) === "mock" ? (await mock()).mockEvaluate(req) : post<{ job_id: string }>("/evaluate", req);
}

export async function getEvaluation(job: string): Promise<EvalResult> {
  return (await getMode()) === "mock" ? (await mock()).mockEvalStatus(job) : http<EvalResult>(`/evaluate/${job}`);
}

/** True if the run exists and isn't finished. */
export async function isRunAlive(id: string): Promise<boolean> {
  try {
    if ((await getMode()) === "mock") {
      const m = await mock();
      if (!m.mockHasRun(id)) return false;
    }
    const runs = await listRuns();
    const r = runs.find((x) => x.run_id === id);
    return !!r && r.status !== "finished" && r.status !== "stopped" && r.status !== "error";
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- active run persistence
const KEY = "swiftgrid.activeRun";
export function saveActiveRun(info: RunInfo | null) {
  try {
    if (info) localStorage.setItem(KEY, JSON.stringify(info));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
}
export function loadActiveRun(): RunInfo | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as RunInfo) : null;
  } catch {
    return null;
  }
}
