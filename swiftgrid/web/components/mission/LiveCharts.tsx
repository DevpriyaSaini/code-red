"use client";
import { memo } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { SeriesPoint } from "@/lib/types";
import { fx } from "@/lib/format";

type Row = { clock: string; A: number; B: number };

function ChartTip({ active, payload, label, unit }: { active?: boolean; payload?: { dataKey: string; value: number }[]; label?: string; unit: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-line bg-night/95 px-2.5 py-1.5 text-[11px] shadow-panel">
      <div className="num mb-0.5 text-mute">{label}</div>
      {payload.map((p) => (
        <div key={p.dataKey} className="flex items-center gap-2">
          <span className={`h-[2px] w-3 ${p.dataKey === "B" ? "bg-lime" : "bg-coral"}`} />
          <span className="text-white/70">{p.dataKey === "B" ? "SwiftGrid" : "Baseline"}</span>
          <span className="num ml-auto font-semibold text-white">
            {fx(p.value)}
            {unit}
          </span>
        </div>
      ))}
    </div>
  );
}

function Mini({ title, rows, unit, domain }: { title: string; rows: Row[]; unit: string; domain?: [number | "auto", number | "auto"] }) {
  const last = rows[rows.length - 1];
  return (
    <div className="flex min-h-0 flex-1 flex-col rounded-lg border border-line bg-night/50 p-2">
      <div className="mb-1 flex items-center justify-between">
        <span className="text-[10.5px] font-medium uppercase tracking-wider text-mute">{title}</span>
        <span className="flex items-center gap-2 text-[10px] text-white/70">
          <span className="flex items-center gap-1"><span className="h-[2px] w-3 bg-coral" />A {last ? <b className="num">{fx(last.A)}</b> : null}</span>
          <span className="flex items-center gap-1"><span className="h-[2px] w-3 bg-lime" />B {last ? <b className="num">{fx(last.B)}</b> : null}</span>
        </span>
      </div>
      <div className="min-h-[90px] flex-1">
        {rows.length < 2 ? (
          <div className="grid h-full place-items-center font-hand text-lg text-white/30">plots every 5 sim-minutes…</div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 4, right: 6, bottom: 0, left: -22 }}>
              <CartesianGrid stroke="rgba(255,255,255,.05)" vertical={false} />
              <XAxis dataKey="clock" tick={{ fill: "#6b7390", fontSize: 9, fontFamily: "var(--font-mono)" }} tickLine={false} axisLine={false} minTickGap={24} />
              <YAxis domain={domain ?? ["auto", "auto"]} tick={{ fill: "#6b7390", fontSize: 9, fontFamily: "var(--font-mono)" }} tickLine={false} axisLine={false} width={44} />
              <Tooltip content={<ChartTip unit={unit} />} cursor={{ stroke: "rgba(255,255,255,.18)" }} />
              <Line type="monotone" dataKey="A" stroke="#ff4d6d" strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="B" stroke="#c8ff3d" strokeWidth={2} dot={false} isAnimationActive={false} style={{ filter: "drop-shadow(0 0 4px rgba(200,255,61,.6))" }} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

function LiveCharts({ series: all }: { series: SeriesPoint[] }) {
  // skip warm-up points before the first delivery in either world
  const series = all.filter((s) => s.A.avg_delivery_min > 0 || s.B.avg_delivery_min > 0);
  const onTime = series.map((s) => ({ clock: s.clock, A: s.A.on_time_pct, B: s.B.on_time_pct }));
  const avg = series.map((s) => ({ clock: s.clock, A: s.A.avg_delivery_min, B: s.B.avg_delivery_min }));
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <Mini title="On-time %" rows={onTime} unit="%" domain={[0, 100]} />
      <Mini title="Avg delivery (min)" rows={avg} unit=" min" domain={[0, "auto"]} />
    </div>
  );
}
export default memo(LiveCharts);
