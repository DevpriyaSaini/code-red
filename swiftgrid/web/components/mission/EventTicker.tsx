"use client";
import { memo } from "react";
import { AlertTriangle, CloudRain, Info, PackageX, Siren, TrendingUp, UserMinus } from "lucide-react";
import type { SimEvent } from "@/lib/types";

const SEV = {
  info: "border-cyan/30 text-cyan/90 bg-cyan/[0.06]",
  warn: "border-amber/40 text-amber bg-amber/[0.08]",
  crit: "border-coral/50 text-coral bg-coral/[0.1] shadow-coral",
};
const ICON = { rain: CloudRain, rain_stop: CloudRain, rider_shortage: UserMinus, stockout: PackageX, surge: TrendingUp, restock: Info, info: Info, order: Info };

function EventTicker({ events }: { events: SimEvent[] }) {
  const list = events.slice(0, 8);
  return (
    <div className="pointer-events-auto flex items-center gap-2 overflow-hidden rounded-lg border border-line bg-night/80 px-2 py-1.5 backdrop-blur">
      <span className="flex shrink-0 items-center gap-1 border-r border-line pr-2 font-display text-[10px] font-bold uppercase tracking-widest text-mute">
        <Siren size={12} className="text-coral" /> Events
      </span>
      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden [mask-image:linear-gradient(90deg,#000_85%,transparent)]">
        {!list.length && <span className="text-[11px] text-white/35">Quiet so far. Try a disruption.</span>}
        {list.map((e, i) => {
          const Icon = e.severity === "crit" ? AlertTriangle : ICON[e.kind] ?? Info;
          return (
            <span key={`${e.t}-${e.kind}-${e.text}`} className={`chip shrink-0 whitespace-nowrap py-[3px] ${SEV[e.severity] ?? SEV.info} ${i === 0 ? "" : "opacity-80"}`}>
              <Icon size={11} />
              <span className="num opacity-70">{e.clock}</span>
              <span className="font-medium">{e.text}</span>
            </span>
          );
        })}
      </div>
    </div>
  );
}
export default memo(EventTicker);
