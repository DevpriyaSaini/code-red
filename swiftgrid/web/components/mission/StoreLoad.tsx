"use client";
import { memo } from "react";
import { Store as StoreIcon } from "lucide-react";
import type { Frame, Store } from "@/lib/types";

const MAX = 14;

function Bar({ q, p, r, side }: { q: number; p: number; r: number; side: "A" | "B" }) {
  const w = (n: number) => `${Math.min(100, (n / MAX) * 100)}%`;
  const total = q + p + r;
  return (
    <div className="flex items-center gap-1.5">
      <span className={`w-3 text-[9px] font-bold ${side === "A" ? "text-coral" : "text-lime"}`}>{side}</span>
      <div className="flex h-[7px] flex-1 gap-[2px] overflow-hidden rounded-full bg-white/[0.04]">
        <div className={`h-full rounded-full transition-all duration-500 ${q > 6 ? "bg-coral" : "bg-amber"}`} style={{ width: w(q) }} title={`queue ${q}`} />
        <div className="h-full rounded-full bg-violet transition-all duration-500" style={{ width: w(p) }} title={`picking ${p}`} />
        <div className="h-full rounded-full bg-cyan transition-all duration-500" style={{ width: w(r) }} title={`ready ${r}`} />
      </div>
      <span className={`num w-5 text-right text-[10px] ${q > 6 ? "text-coral" : "text-white/60"}`}>{total}</span>
    </div>
  );
}

function StoreLoad({ frame, stores }: { frame: Frame | null; stores: Store[] }) {
  return (
    <div className="panel p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="panel-title flex items-center gap-1.5">
          <StoreIcon size={13} className="text-cyan" /> Store load
        </span>
        <span className="flex items-center gap-2 text-[9.5px] text-mute">
          <span className="flex items-center gap-1"><i className="h-1.5 w-1.5 rounded-full bg-amber" />queue</span>
          <span className="flex items-center gap-1"><i className="h-1.5 w-1.5 rounded-full bg-violet" />picking</span>
          <span className="flex items-center gap-1"><i className="h-1.5 w-1.5 rounded-full bg-cyan" />ready</span>
        </span>
      </div>
      <div className="space-y-2">
        {stores.map((s, i) => {
          const a = frame?.A.stores.find((x) => x.id === s.id) ?? frame?.A.stores[i];
          const b = frame?.B.stores.find((x) => x.id === s.id) ?? frame?.B.stores[i];
          return (
            <div key={s.id}>
              <div className="mb-0.5 flex items-center justify-between text-[11px]">
                <span className="truncate text-white/85">
                  <span className="num mr-1 text-cyan">{s.id}</span>
                  {s.name}
                </span>
                <span className="num text-[10px] text-mute">
                  {s.pickers} pickers{(b?.stockouts ?? 0) > 0 && <span className="ml-1 text-violet">· {b!.stockouts} SKUs out</span>}
                </span>
              </div>
              <Bar side="A" q={a?.queue ?? 0} p={a?.picking ?? 0} r={a?.ready ?? 0} />
              <Bar side="B" q={b?.queue ?? 0} p={b?.picking ?? 0} r={b?.ready ?? 0} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
export default memo(StoreLoad);
