"use client";
import { memo } from "react";
import { BrainCircuit, ChevronRight } from "lucide-react";
import type { Decision, Store } from "@/lib/types";
import { KIND_STYLE } from "./kind";

function DecisionFeed({ decisions, stores, onOpen }: { decisions: Decision[]; stores: Store[]; onOpen: (d: Decision) => void }) {
  const name = (id: string | null) => stores.find((s) => s.id === id)?.name ?? id ?? "–";
  return (
    <div className="panel flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between border-b border-line px-3 py-2">
        <span className="panel-title flex items-center gap-1.5">
          <BrainCircuit size={13} className="text-lime" /> SwiftGrid decisions
        </span>
        <span className="num text-[10px] text-mute">{decisions.length} latest</span>
      </div>
      <div className="min-h-[160px] flex-1 overflow-y-auto">
        {!decisions.length && (
          <div className="grid h-full place-items-center px-6 py-8 text-center font-hand text-lg leading-tight text-white/30">
            every store + rider choice shows up here, with the reason why
          </div>
        )}
        {decisions.map((d) => {
          const diff = d.baseline.store_id && d.baseline.store_id !== d.chosen.store_id;
          return (
            <button
              key={`${d.order_id}-${d.clock}-${d.kind}-${d.reason}`}
              onClick={() => onOpen(d)}
              className="group block w-full border-b border-white/[0.04] px-3 py-2 text-left transition hover:bg-white/[0.04]"
            >
              <div className="flex items-center gap-2">
                <span className="num text-[11px] text-mute">{d.clock}</span>
                <span className={`chip px-1.5 py-0 text-[9.5px] uppercase ${KIND_STYLE[d.kind] ?? KIND_STYLE.assign}`}>{d.kind}</span>
                {d.order_id > 0 && <span className="num text-[10px] text-white/40">#{d.order_id}</span>}
                {diff && <span className="ml-auto font-hand text-[13px] leading-none text-amber">not nearest</span>}
                <ChevronRight size={13} className={`${diff ? "" : "ml-auto"} text-white/20 transition group-hover:text-white/70`} />
              </div>
              <p className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-white/80">{d.reason}</p>
              {diff && (
                <div className="mt-0.5 text-[10.5px] text-white/45">
                  <span className="text-lime">{name(d.chosen.store_id)}</span> vs nearest <span className="text-coral">{name(d.baseline.store_id)}</span>
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
export default memo(DecisionFeed);
