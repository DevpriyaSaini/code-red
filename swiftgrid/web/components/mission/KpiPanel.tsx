"use client";
import { memo } from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import AnimatedNumber from "@/components/ui/AnimatedNumber";
import { KPI_DEFS, compare } from "@/lib/format";
import type { Kpi } from "@/lib/types";

function KpiPanel({ A, B }: { A: Kpi | null; B: Kpi | null }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {KPI_DEFS.map((d) => {
        const a = A ? (A[d.key] as number) : null;
        const b = B ? (B[d.key] as number) : null;
        const c = a != null && b != null && !d.note ? compare(a, b, d.better) : null;
        const Arrow = !c || c.same ? Minus : c.d < 0 ? ArrowDownRight : ArrowUpRight;
        const tone = !c || c.same ? "text-mute" : c.good ? "text-lime" : "text-coral";
        return (
          <div key={d.key} className="relative overflow-hidden rounded-lg border border-line bg-night/50 px-2.5 py-2">
            <div className="flex items-center justify-between">
              <span className="truncate text-[10.5px] font-medium uppercase tracking-wider text-mute">{d.label}</span>
              {d.note ? (
                <span className={`num text-[9.5px] ${b != null && b < 2000 ? "text-lime" : "text-mute"}`}>{d.note}</span>
              ) : (
              <span className={`flex items-center text-[10.5px] font-semibold ${tone}`} title="B vs A">
                <Arrow size={13} />
                {c && !c.same ? <span className="num">{Math.abs(d.unit === "%" ? c.d : c.pct).toFixed(d.unit === "%" ? 1 : 0)}{d.unit === "%" ? "pp" : "%"}</span> : null}
              </span>
              )}
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-[9px] font-bold text-lime/70">B</span>
              <AnimatedNumber value={b} decimals={d.decimals} prefix={d.prefix} className="text-[20px] font-bold leading-none text-lime glow-lime" />
              {d.unit && <span className="text-[10px] text-mute">{d.unit}</span>}
            </div>
            <div className="mt-0.5 flex items-baseline gap-1.5">
              <span className="text-[9px] font-bold text-coral/70">A</span>
              <AnimatedNumber value={a} decimals={d.decimals} prefix={d.prefix} className="text-[12.5px] font-semibold text-coral/90" />
            </div>
            <div className={`absolute inset-y-0 left-0 w-[2px] ${d.note && b != null ? (b < 2000 ? "bg-lime/70" : "bg-coral/70") : c && !c.same ? (c.good ? "bg-lime/70" : "bg-coral/70") : "bg-white/5"}`} />
          </div>
        );
      })}
    </div>
  );
}
export default memo(KpiPanel);
