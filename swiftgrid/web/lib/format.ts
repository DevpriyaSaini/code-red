import type { Kpi } from "./types";

export type KpiDef = { key: keyof Kpi; label: string; unit?: string; prefix?: string; decimals: number; better: "lower" | "higher"; note?: string };

export const KPI_DEFS: KpiDef[] = [
  { key: "avg_delivery_min", label: "Avg delivery", unit: "min", decimals: 1, better: "lower" },
  { key: "on_time_pct", label: "On-time", unit: "%", decimals: 1, better: "higher" },
  { key: "cost_per_order", label: "Cost / order", prefix: "₹", decimals: 1, better: "lower" },
  { key: "orders_per_rider_hour", label: "Orders/rider-h", decimals: 2, better: "higher" },
  { key: "eta_mae_min", label: "ETA MAE", unit: "min", decimals: 2, better: "lower" },
  { key: "decision_p95_ms", label: "p95 decision", unit: "ms", decimals: 0, better: "lower", note: "target < 2000" },
  { key: "cancelled", label: "Cancelled", decimals: 0, better: "lower" },
  { key: "batched_pct", label: "Batched", unit: "%", decimals: 1, better: "higher" },
];

/** Returns signed delta B−A, and whether B is better. */
export function compare(a: number, b: number, better: "lower" | "higher") {
  const d = b - a;
  const good = better === "lower" ? d < 0 : d > 0;
  const pct = a ? (d / Math.abs(a)) * 100 : 0;
  return { d, pct, good, same: Math.abs(d) < 1e-9 };
}

export const fmt = (n: number | null | undefined, dec = 1) =>
  n == null || !isFinite(n) ? "–" : n.toLocaleString("en-IN", { minimumFractionDigits: dec, maximumFractionDigits: dec });

/** Null-safe fixed-decimal formatting for values that may be missing in engine payloads. */
export const fx = (n: number | null | undefined, dec = 1) => (n == null || !isFinite(n) ? "–" : n.toFixed(dec));

export const SPEEDS = [15, 30, 60, 120, 300];
