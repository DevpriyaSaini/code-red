"use client";
import Link from "next/link";
import { Trophy, X } from "lucide-react";
import TargetCard from "@/components/ui/TargetCard";
import { KPI_DEFS, compare, fmt } from "@/lib/format";
import type { Summary } from "@/lib/types";

export default function ResultsModal({ summary, onClose, onReplay }: { summary: Summary; onClose: () => void; onReplay: () => void }) {
  const passed = summary.targets.filter((t) => t.pass).length;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm animate-fadeIn" onClick={onClose} />
      <div className="panel relative max-h-[92vh] w-full max-w-4xl overflow-y-auto p-6 animate-slideIn" role="dialog" aria-label="Run results">
        <button className="btn absolute right-4 top-4 h-8 w-8 p-0" onClick={onClose} aria-label="Close">
          <X size={16} />
        </button>
        <div className="flex items-center gap-3 pr-10">
          <div className="grid h-12 w-12 place-items-center rounded-xl border border-lime/40 bg-lime/10 shadow-lime">
            <Trophy className="text-lime" />
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-[0.2em] text-mute">
              Run complete · {summary.scenario} · seed <span className="num">{summary.seed}</span> · ended {summary.clock}
            </div>
            <h2 className="font-display text-2xl font-extrabold">
              <span className="text-lime glow-lime num">{passed}</span>
              <span className="text-white/50">/{summary.targets.length}</span> targets met
            </h2>
          </div>
          <span className="ml-auto hidden -rotate-3 font-hand text-2xl text-amber md:block">same orders, same rain, smarter grid</span>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {summary.targets.map((t) => (
            <TargetCard key={t.id} t={t} compact />
          ))}
        </div>

        <div className="mt-5 overflow-x-auto rounded-xl border border-line">
          <table className="w-full text-sm">
            <thead className="bg-white/[0.03] text-[10px] uppercase tracking-wider text-mute">
              <tr>
                <th className="px-3 py-2 text-left">KPI</th>
                <th className="px-3 py-2 text-right text-coral">A · Baseline</th>
                <th className="px-3 py-2 text-right text-lime">B · SwiftGrid</th>
                <th className="px-3 py-2 text-right">Δ</th>
              </tr>
            </thead>
            <tbody>
              {KPI_DEFS.map((d) => {
                const a = summary.kpi.A[d.key] as number;
                const b = summary.kpi.B[d.key] as number;
                const c = compare(a, b, d.better);
                const delta = d.note ? d.note : c.same ? "=" : `${c.d > 0 ? "+" : ""}${d.unit === "%" ? `${fmt(c.d, 1)} pp` : `${fmt(c.pct, 1)}%`}`;
                const tone = d.note ? (b < 2000 ? "text-lime" : "text-coral") : c.same ? "text-mute" : c.good ? "text-lime" : "text-coral";
                return (
                  <tr key={d.key} className="border-t border-white/[0.05]">
                    <td className="px-3 py-1.5 text-white/80">{d.label}</td>
                    <td className="num px-3 text-right text-coral/90">{d.prefix}{fmt(a, d.decimals)}{d.unit ? ` ${d.unit}` : ""}</td>
                    <td className="num px-3 text-right font-semibold text-lime">{d.prefix}{fmt(b, d.decimals)}{d.unit ? ` ${d.unit}` : ""}</td>
                    <td className={`num px-3 text-right ${tone}`}>{delta}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          <span className="mr-auto text-[11px] text-mute">Reproducible from scenario + seed.</span>
          <Link href="/evaluate" className="btn">Run full evaluation</Link>
          <button className="btn btn-lime font-display font-bold" onClick={onReplay}>Replay</button>
        </div>
      </div>
    </div>
  );
}
