"use client";
import { useEffect } from "react";
import { Check, X } from "lucide-react";
import type { Decision, Store } from "@/lib/types";
import { KIND_STYLE } from "./kind";
import { fx } from "@/lib/format";

export default function DecisionDrawer({ d, stores, onClose }: { d: Decision | null; stores: Store[]; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  if (!d) return null;
  const name = (id: string | null) => stores.find((s) => s.id === id)?.name ?? id ?? "–";
  const diff = !!d.baseline.store_id && d.baseline.store_id !== d.chosen.store_id;
  const saved = d.baseline.eta_min != null && d.chosen.eta_min != null ? d.baseline.eta_min - d.chosen.eta_min : null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px] animate-fadeIn" onClick={onClose} />
      <aside className="relative flex h-full w-full max-w-[560px] flex-col border-l border-line bg-panel shadow-panel animate-drawerIn" role="dialog" aria-label="Decision detail">
        <div className="flex items-start justify-between border-b border-line p-5">
          <div>
            <div className="flex items-center gap-2">
              <span className={`chip uppercase ${KIND_STYLE[d.kind]}`}>{d.kind}</span>
              <span className="num text-sm text-mute">{d.clock}</span>
              {d.order_id > 0 && <span className="num text-sm text-white/50">order #{d.order_id}</span>}
            </div>
            <h2 className="mt-3 font-display text-xl font-bold leading-snug">Why {name(d.chosen.store_id)}?</h2>
          </div>
          <button className="btn h-8 w-8 p-0" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">
          <p className="rounded-lg border border-lime/20 bg-lime/[0.05] p-3 text-[14px] leading-relaxed text-white/90">{d.reason}</p>

          <div className="mt-5 grid grid-cols-2 gap-3">
            <div className="rounded-lg border border-lime/30 bg-night/60 p-3 shadow-lime">
              <div className="text-[10px] font-bold uppercase tracking-widest text-lime">B · SwiftGrid chose</div>
              <div className="mt-1 font-display text-[15px] font-bold">{name(d.chosen.store_id)}</div>
              <div className="num mt-1 text-2xl font-bold text-lime glow-lime">{fx(d.chosen.eta_min)} min</div>
              {d.chosen.rider_id != null && <div className="num text-[11px] text-mute">rider R{d.chosen.rider_id}</div>}
            </div>
            <div className="rounded-lg border border-coral/30 bg-night/60 p-3">
              <div className="text-[10px] font-bold uppercase tracking-widest text-coral">A · Baseline would pick</div>
              <div className="mt-1 font-display text-[15px] font-bold">{name(d.baseline.store_id)}</div>
              <div className="num mt-1 text-2xl font-bold text-coral">{d.baseline.eta_min != null ? `${fx(d.baseline.eta_min)} min` : "–"}</div>
            </div>
          </div>

          {diff && (
            <div className="mt-3 flex items-center gap-2 font-hand text-[22px] leading-none text-amber">
              nearest isn&apos;t fastest →{" "}
              {saved != null && saved > 0 && <span className="text-lime">saves {fx(saved)} min</span>}
            </div>
          )}

          {(d.candidates?.length ?? 0) > 0 && (
            <>
              <div className="panel-title mb-2 mt-6">Candidates scored</div>
              <div className="overflow-x-auto rounded-lg border border-line">
                <table className="w-full text-[12.5px]">
                  <thead className="bg-white/[0.03] text-[10px] uppercase tracking-wider text-mute">
                    <tr>
                      <th className="px-3 py-2 text-left">Store</th>
                      <th className="px-2 py-2 text-right">Queue</th>
                      <th className="px-2 py-2 text-right">Rider</th>
                      <th className="px-2 py-2 text-right">Travel</th>
                      <th className="px-2 py-2 text-right">Total</th>
                      <th className="px-3 py-2 text-center">Feasible</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.candidates.map((c) => {
                      const chosen = c.store_id === d.chosen.store_id;
                      const base = c.store_id === d.baseline.store_id;
                      return (
                        <tr
                          key={c.store_id}
                          className={`border-t border-white/[0.05] ${chosen ? "bg-lime/[0.09] text-lime" : base ? "bg-coral/[0.07] text-coral" : "text-white/75"}`}
                        >
                          <td className="px-3 py-2">
                            <div className="font-semibold">{name(c.store_id)}</div>
                            <div className="text-[10px] opacity-70">
                              {c.store_id}
                              {chosen && " · chosen"}
                              {base && " · baseline"}
                              {c.note && ` · ${c.note}`}
                            </div>
                          </td>
                          <td className="num px-2 text-right">{fx(c.queue_min)}</td>
                          <td className="num px-2 text-right">{fx(c.rider_min)}</td>
                          <td className="num px-2 text-right">{fx(c.travel_min)}</td>
                          <td className="num px-2 text-right font-bold">{fx(c.total_min)}</td>
                          <td className="px-3 text-center">{c.feasible ? <Check size={14} className="inline text-lime" /> : <X size={14} className="inline text-coral" />}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-[11px] text-mute">All values in minutes, as estimated by the SwiftGrid ETA model at decision time.</p>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
