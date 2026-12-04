"use client";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, BarChart3, Gauge } from "lucide-react";
import TopBar from "@/components/mission/TopBar";
import MapStage from "@/components/mission/MapStage";
import KpiPanel from "@/components/mission/KpiPanel";
import LiveCharts from "@/components/mission/LiveCharts";
import DisruptionPanel from "@/components/mission/DisruptionPanel";
import DecisionFeed from "@/components/mission/DecisionFeed";
import DecisionDrawer from "@/components/mission/DecisionDrawer";
import StoreLoad from "@/components/mission/StoreLoad";
import ResultsModal from "@/components/mission/ResultsModal";
import { getScenarios, getZone } from "@/lib/api";
import { useRun } from "@/lib/useRun";
import type { Decision, Scenario, Zone } from "@/lib/types";

export default function MissionControl() {
  const run = useRun();
  const [zone, setZone] = useState<Zone | null>(null);
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [scenario, setScenario] = useState("evening_rush");
  const [seed, setSeed] = useState(42);
  const [speed, setSpeed] = useState(60);
  const [open, setOpen] = useState<Decision | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  useEffect(() => {
    getZone().then(setZone, (e) => setLoadErr(String(e?.message ?? e)));
    getScenarios().then(
      (s) => {
        setScenarios(s);
        if (s.length && !s.some((x) => x.id === "evening_rush")) setScenario(s[0].id);
      },
      () => undefined,
    );
  }, []);

  // keep local controls in sync with a re-attached run
  useEffect(() => {
    if (run.run) {
      setScenario(run.run.scenario);
      setSeed(run.run.seed);
    }
  }, [run.run]);
  useEffect(() => {
    if (run.frame?.speed) setSpeed(run.frame.speed);
  }, [run.frame?.speed]);

  const active = !!run.run && !run.finished;
  const start = useCallback(() => void run.start(scenario, seed, speed), [run, scenario, seed, speed]);
  const onSpeed = (s: number) => {
    setSpeed(s);
    if (active) void run.control("speed", s);
  };
  const pauseResume = () => void run.control(run.frame?.status === "running" ? "pause" : "resume");
  const closeDrawer = useCallback(() => setOpen(null), []);
  const kA = run.frame?.A.kpi ?? run.summary?.kpi.A ?? null;
  const kB = run.frame?.B.kpi ?? run.summary?.kpi.B ?? null;

  return (
    <div className="flex flex-col gap-2 p-2 xl:h-[calc(100dvh-var(--nav-h)-var(--foot-h))] xl:overflow-hidden">
      <TopBar
        zoneName={zone?.name ?? ""}
        frame={run.frame}
        run={run.run}
        finished={run.finished}
        scenarios={scenarios}
        scenario={scenario}
        setScenario={setScenario}
        seed={seed}
        setSeed={setSeed}
        speed={speed}
        onSpeed={onSpeed}
        onStart={start}
        onPauseResume={pauseResume}
        busy={run.busy}
      />

      {(run.error || loadErr) && (
        <div className="flex items-center gap-2 rounded-lg border border-coral/40 bg-coral/10 px-3 py-1.5 text-sm text-coral">
          <AlertTriangle size={15} /> {run.error ?? loadErr}
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[330px_minmax(0,1fr)_350px]">
        {/* left: KPIs + charts */}
        <section className="order-2 flex min-h-0 flex-col gap-2 xl:order-1">
          <div className="panel p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="panel-title flex items-center gap-1.5">
                <Gauge size={13} className="text-lime" /> KPIs · A vs B
              </span>
              <span className="flex items-center gap-2 text-[10px]">
                <span className="text-coral">A baseline</span>
                <span className="text-lime">B SwiftGrid</span>
              </span>
            </div>
            <KpiPanel A={kA} B={kB} />
          </div>
          <div className="panel flex min-h-[300px] flex-1 flex-col p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="panel-title flex items-center gap-1.5">
                <BarChart3 size={13} className="text-cyan" /> Live trend
              </span>
              <span className="num text-[10px] text-mute">
                {kB ? `${kB.delivered} vs ${kA?.delivered ?? 0} delivered` : ""}
              </span>
            </div>
            <LiveCharts series={run.series} />
          </div>
        </section>

        {/* center: map */}
        <section className="order-1 h-[62vh] min-h-[420px] lg:col-span-2 xl:order-2 xl:col-span-1 xl:h-auto">
          <MapStage zone={zone} frame={run.frame} events={run.events} active={active || !!run.frame} onStart={start} busy={run.busy} sla={run.run?.sla_min} />
        </section>

        {/* right: disruptions, decisions, stores */}
        <section className="order-3 flex min-h-0 flex-col gap-2">
          <DisruptionPanel stores={zone?.stores ?? []} disabled={!active || run.busy} onDisrupt={(t, p) => void run.disrupt(t, p)} />
          <DecisionFeed decisions={run.decisions} stores={zone?.stores ?? []} onOpen={setOpen} />
          <StoreLoad frame={run.frame} stores={zone?.stores ?? []} />
        </section>
      </div>

      <DecisionDrawer d={open} stores={zone?.stores ?? []} onClose={closeDrawer} />
      {run.finished && run.summary && (
        <ResultsModal
          summary={run.summary}
          onClose={run.dismissSummary}
          onReplay={() => {
            run.dismissSummary();
            start();
          }}
        />
      )}
    </div>
  );
}
