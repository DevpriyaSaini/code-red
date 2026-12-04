"use client";
import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { Box, Layers, Map as MapIcon, Play } from "lucide-react";
import type { Frame, SimEvent, Zone } from "@/lib/types";
import { createMapSync } from "@/components/map/sync";
import EventTicker from "./EventTicker";

const OpsMap = dynamic(() => import("@/components/map/OpsMap"), {
  ssr: false,
  loading: () => <MapSkeleton />,
});

export type ViewMode = "B" | "A" | "split";

function MapSkeleton() {
  return (
    <div className="grid-bg absolute inset-0 grid place-items-center bg-night">
      <div className="flex flex-col items-center gap-3">
        <div className="relative h-1 w-48 overflow-hidden rounded-full bg-white/5">
          <div className="absolute inset-y-0 w-1/2 animate-scan bg-gradient-to-r from-transparent via-cyan to-transparent" />
        </div>
        <span className="font-display text-[11px] uppercase tracking-[0.25em] text-mute">Loading street grid</span>
      </div>
    </div>
  );
}

const LEGEND: { c: string; l: string }[] = [
  { c: "#3aa9c2", l: "idle" },
  { c: "#9b7bff", l: "to store" },
  { c: "#ffc53d", l: "waiting" },
  { c: "lime", l: "delivering" },
  { c: "#8b93a8", l: "returning" },
  { c: "#3b4560", l: "break/offline" },
];

type Props = {
  zone: Zone | null;
  frame: Frame | null;
  events: SimEvent[];
  active: boolean;
  startClock?: string;
  sla?: number;
  onStart: () => void;
  busy: boolean;
};

export default function MapStage({ zone, frame, events, active, onStart, busy, sla }: Props) {
  const [view, setView] = useState<ViewMode>("B");
  const [is3d, setIs3d] = useState(true);
  const [basemap, setBasemap] = useState(false);
  const sync = useMemo(() => createMapSync(), []);
  const deliverColor = view === "A" ? "#ff4d6d" : "#c8ff3d";

  const seg = (on: boolean, color = "lime") =>
    `rounded-md px-2.5 py-1 text-[11.5px] font-semibold transition ${on ? (color === "coral" ? "bg-coral/15 text-coral shadow-[inset_0_0_0_1px_rgba(255,77,109,.45)]" : color === "cyan" ? "bg-cyan/15 text-cyan shadow-[inset_0_0_0_1px_rgba(56,225,255,.4)]" : "bg-lime/15 text-lime shadow-[inset_0_0_0_1px_rgba(200,255,61,.45)]") : "text-mute hover:text-white"}`;

  return (
    <div className="panel relative h-full min-h-[420px] overflow-hidden">
      {zone ? (
        view === "split" ? (
          <div className="absolute inset-0 grid grid-rows-2 gap-[2px] bg-white/10 md:grid-cols-2 md:grid-rows-1">
            <div className="relative">
              <OpsMap key="A" zone={zone} frame={frame} world="A" sla={sla} is3d={is3d} basemap={basemap} sync={sync} tag={{ text: "A · BASELINE", color: "#ff4d6d" }} />
            </div>
            <div className="relative">
              <OpsMap key="B" zone={zone} frame={frame} world="B" sla={sla} is3d={is3d} basemap={basemap} sync={sync} tag={{ text: "B · SWIFTGRID", color: "#c8ff3d" }} tagBelow />
            </div>
          </div>
        ) : (
          <OpsMap
            key="single"
            zone={zone}
            frame={frame}
            world={view}
            sla={sla}
            is3d={is3d}
            basemap={basemap}
            tag={view === "A" ? { text: "A · BASELINE", color: "#ff4d6d" } : { text: "B · SWIFTGRID", color: "#c8ff3d" }}
          />
        )
      ) : (
        <MapSkeleton />
      )}

      {/* controls */}
      <div className="absolute right-3 top-3 z-20 flex flex-wrap items-center justify-end gap-2">
        <div className="flex rounded-lg border border-line bg-night/80 p-0.5 backdrop-blur" role="group" aria-label="View mode">
          <button className={seg(view === "B")} onClick={() => setView("B")}>SwiftGrid</button>
          <button className={seg(view === "A", "coral")} onClick={() => setView("A")}>Baseline</button>
          <button className={seg(view === "split", "cyan")} onClick={() => setView("split")}>Split</button>
        </div>
        <div className="flex rounded-lg border border-line bg-night/80 p-0.5 backdrop-blur">
          <button className={seg(!is3d, "cyan")} onClick={() => setIs3d(false)} title="Flat view">
            <span className="flex items-center gap-1"><MapIcon size={12} />2D</span>
          </button>
          <button className={seg(is3d, "cyan")} onClick={() => setIs3d(true)} title="Tilted view with demand extrusions">
            <span className="flex items-center gap-1"><Box size={12} />3D</span>
          </button>
        </div>
        <button
          className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold backdrop-blur transition ${basemap ? "border-cyan/50 bg-cyan/10 text-cyan" : "border-line bg-night/80 text-mute hover:text-white"}`}
          onClick={() => setBasemap((b) => !b)}
          title="CARTO dark basemap (needs internet)"
        >
          <Layers size={12} /> Basemap
        </button>
      </div>

      {/* legend */}
      <div className="pointer-events-none absolute left-3 z-10 hidden rounded-lg border border-line bg-night/75 px-2.5 py-2 backdrop-blur md:block" style={{ top: 52 }}>
        <div className="mb-1 text-[9px] font-bold uppercase tracking-widest text-mute">Riders</div>
        {LEGEND.map((x) => (
          <div key={x.l} className="flex items-center gap-1.5 text-[10.5px] text-white/75">
            <span className="h-2 w-2 rounded-full" style={{ background: x.c === "lime" ? deliverColor : x.c, boxShadow: `0 0 6px ${x.c === "lime" ? deliverColor : x.c}` }} />
            {x.l}
          </div>
        ))}
        <div className="mb-1 mt-2 text-[9px] font-bold uppercase tracking-widest text-mute">Demand (30 min)</div>
        <div className="h-1.5 w-24 rounded-full" style={{ background: "linear-gradient(90deg,#1b3a7a,#5b3fd1,#c23fa6,#ff4d6d,#ffc53d)" }} />
        <div className="mt-1 flex items-center gap-1.5 text-[10.5px] text-white/75">
          <span className="h-3 w-3 rounded-full border-2 border-coral" /> queue &gt; 6
        </div>
      </div>

      {/* idle state */}
      {!active && zone && (
        <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-[radial-gradient(closest-side,rgba(5,7,13,.78),rgba(5,7,13,.25))]">
          <div className="pointer-events-auto flex flex-col items-center px-6 text-center">
            <span className="-rotate-2 font-hand text-2xl text-amber">two worlds · one city · same orders</span>
            <h2 className="mt-2 max-w-xl font-display text-2xl font-extrabold leading-tight sm:text-3xl md:text-4xl">
              Press <span className="text-lime glow-lime">Start</span> to replay the 6pm rush
            </h2>
            <p className="mt-3 hidden max-w-md text-sm text-white/60 sm:block">
              Baseline sends every order to the nearest store. SwiftGrid weighs pack queues, rider ETAs and stock in under a second, then explains each call.
            </p>
            <button className="btn btn-lime mt-5 px-5 py-2.5 font-display text-sm font-bold" onClick={onStart} disabled={busy}>
              <Play size={16} /> Start simulation
            </button>
          </div>
        </div>
      )}

      {/* ticker */}
      <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 md:right-[56px]">
        <EventTicker events={events} />
      </div>
    </div>
  );
}
