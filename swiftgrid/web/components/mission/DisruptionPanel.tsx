"use client";
import { useState } from "react";
import { CloudRain, PackageX, Sun, TrendingUp, UserMinus } from "lucide-react";
import type { DisruptParams, DisruptType, Store } from "@/lib/types";

type Props = { stores: Store[]; disabled: boolean; onDisrupt: (t: DisruptType, p?: DisruptParams) => void };

export default function DisruptionPanel({ stores, disabled, onDisrupt }: Props) {
  const [store, setStore] = useState("S1");
  const btn = "btn h-8 justify-start px-2 text-[12px]";
  return (
    <div className="panel p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="panel-title">Inject disruption</span>
        <span className="font-hand text-[15px] leading-none text-amber">hit both worlds at once</span>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <button className={`${btn} hover:border-cyan/50 hover:text-cyan`} disabled={disabled} onClick={() => onDisrupt("rain")}>
          <CloudRain size={14} className="text-cyan" /> Rain
        </button>
        <button className={btn} disabled={disabled} onClick={() => onDisrupt("rain_stop")}>
          <Sun size={14} className="text-amber" /> Stop rain
        </button>
        <button className={`${btn} hover:border-coral/50 hover:text-coral`} disabled={disabled} onClick={() => onDisrupt("rider_shortage", { count: 6 })}>
          <UserMinus size={14} className="text-coral" /> Rider shortage (−6)
        </button>
        <button className={`${btn} hover:border-amber/50 hover:text-amber`} disabled={disabled} onClick={() => onDisrupt("surge", { multiplier: 1.6 })}>
          <TrendingUp size={14} className="text-amber" /> Demand surge ×1.6
        </button>
        <div className="col-span-2 flex gap-1.5">
          <button className={`${btn} flex-1 hover:border-violet/50 hover:text-violet`} disabled={disabled} onClick={() => onDisrupt("stockout", { store_id: store })}>
            <PackageX size={14} className="text-violet" /> Stock-out
          </button>
          <select className="input h-8 py-0 text-xs" value={store} onChange={(e) => setStore(e.target.value)} aria-label="Stock-out store">
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.id} · {s.name}
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}
