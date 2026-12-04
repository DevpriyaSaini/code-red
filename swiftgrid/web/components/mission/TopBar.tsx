"use client";
import { CloudRain, Gauge, MapPin, Pause, Play, Rocket, Zap } from "lucide-react";
import type { Frame, RunInfo, Scenario } from "@/lib/types";
import { SPEEDS } from "@/lib/format";

type Props = {
  zoneName: string;
  frame: Frame | null;
  run: RunInfo | null;
  finished: boolean;
  scenarios: Scenario[];
  scenario: string;
  setScenario: (s: string) => void;
  seed: number;
  setSeed: (n: number) => void;
  speed: number;
  onSpeed: (n: number) => void;
  onStart: () => void;
  onPauseResume: () => void;
  busy: boolean;
};

export default function TopBar(p: Props) {
  const { frame } = p;
  const running = !!frame && frame.status === "running" && !p.finished;
  const paused = frame?.status === "paused";
  const active = !!p.run && !p.finished;
  const progress = p.finished ? 1 : frame?.progress ?? 0;
  const clock = frame?.clock ?? p.run?.start_clock ?? "--:--";
  return (
    <div className="panel relative overflow-hidden">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-4 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-[0.16em] text-mute">
            <MapPin size={12} className="text-cyan" /> Live zone
          </div>
          <div className="truncate font-display text-[15px] font-bold text-white">{p.zoneName || "Loading zone…"}</div>
        </div>

        <div className="flex items-end gap-3">
          <div className="leading-none">
            <div className="text-[10px] uppercase tracking-[0.18em] text-mute">Sim clock</div>
            <div className={`num text-[34px] font-bold leading-none ${active ? "text-white glow-cyan" : "text-white/40"}`}>{clock}</div>
          </div>
          <div className="flex flex-col gap-1 pb-0.5">
            {frame?.weather?.rain && (
              <span className="chip border-cyan/50 bg-cyan/10 text-cyan">
                <CloudRain size={12} /> RAIN
              </span>
            )}
            {frame && (frame.weather?.surge ?? 1) > 1.01 && (
              <span className="chip border-amber/50 bg-amber/10 text-amber">
                <Zap size={12} /> SURGE ×{(frame.weather.surge ?? 1).toFixed(1)}
              </span>
            )}
            {paused && <span className="chip border-white/20 text-white/70">PAUSED</span>}
          </div>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-mute">
            Scenario
            <select className="input max-w-[220px] py-1" value={p.scenario} onChange={(e) => p.setScenario(e.target.value)}>
              {p.scenarios.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-xs text-mute">
            Seed
            <input
              className="input num w-16 py-1"
              type="number"
              value={p.seed}
              onChange={(e) => p.setSeed(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
            />
          </label>
          <button className="btn btn-lime font-display text-[13px] font-bold" onClick={p.onStart} disabled={p.busy || !p.scenario}>
            <Rocket size={15} /> {active ? "Restart" : "Start"}
          </button>
          <button className="btn w-[104px]" onClick={p.onPauseResume} disabled={!active || p.busy}>
            {running ? <Pause size={15} /> : <Play size={15} />} {running ? "Pause" : "Resume"}
          </button>
          <div className="flex items-center rounded-lg border border-line bg-night/60 p-0.5" role="group" aria-label="Simulation speed">
            <Gauge size={14} className="mx-1.5 text-mute" />
            {SPEEDS.map((s) => (
              <button
                key={s}
                onClick={() => p.onSpeed(s)}
                className={`num rounded-md px-2 py-1 text-xs transition ${p.speed === s ? "bg-cyan/15 text-cyan shadow-[inset_0_0_0_1px_rgba(56,225,255,.4)]" : "text-mute hover:text-white"}`}
              >
                {s}x
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="h-[3px] w-full bg-white/[0.04]">
        <div
          className="h-full bg-gradient-to-r from-cyan via-violet to-lime shadow-lime transition-[width] duration-300"
          style={{ width: `${(progress * 100).toFixed(2)}%` }}
        />
      </div>
    </div>
  );
}
