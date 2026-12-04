"use client";
import { useEffect, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, Beaker, CheckCircle2, FlaskConical, Loader2, Repeat } from "lucide-react";
import TargetCard from "@/components/ui/TargetCard";
import { getEvaluation, getScenarios, startEvaluation } from "@/lib/api";
import { fmt } from "@/lib/format";
import type { EvalResult, Kpi, Scenario } from "@/lib/types";

function parseSeeds(s: string): number[] {
  return Array.from(new Set(s.split(/[\s,]+/).map((x) => parseInt(x, 10)).filter((n) => Number.isFinite(n) && n >= 0))).slice(0, 50);
}

type Metric = { key: keyof Kpi; label: string; unit: string; better: "lower" | "higher"; prefix?: string };
const METRICS: Metric[] = [
  { key: "avg_delivery_min", label: "Avg delivery", unit: "min", better: "lower" },
  { key: "on_time_pct", label: "On-time", unit: "%", better: "higher" },
  { key: "cost_per_order", label: "Cost per order", unit: "₹", better: "lower", prefix: "₹" },
];

function BarTip({ active, payload, label, unit }: { active?: boolean; payload?: { dataKey: string; value: number }[]; label?: string; unit: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-line bg-night/95 px-2.5 py-1.5 text-[11px] shadow-panel">
      <div className="mb-0.5 text-mute">{label}</div>
      {payload.map((p) => (
        <div key={p.dataKey} className="flex items-center gap-2">
          <span className={`h-2 w-2 rounded-sm ${p.dataKey === "B" ? "bg-lime" : "bg-coral"}`} />
          <span className="text-white/70">{p.dataKey === "B" ? "SwiftGrid" : "Baseline"}</span>
          <span className="num ml-auto font-semibold">{fmt(p.value, 1)} {unit}</span>
        </div>
      ))}
    </div>
  );
}

export default function EvaluationLab() {
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [seeds, setSeeds] = useState("1,2,3");
  const [ablation, setAblation] = useState(true);
  const [job, setJob] = useState<EvalResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    getScenarios().then(
      (s) => {
        setScenarios(s);
        setPicked(s.map((x) => x.id));
      },
      (e) => setErr(String(e?.message ?? e)),
    );
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const poll = (id: string) => {
    timer.current = setTimeout(async () => {
      try {
        const r = await getEvaluation(id);
        setJob(r);
        if (r.status === "done" || r.status === "error") {
          if (r.status === "error") setErr(r.error ?? "Evaluation failed");
          return;
        }
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
      }
      poll(id);
    }, 1500);
  };

  const run = async () => {
    const s = parseSeeds(seeds);
    if (!picked.length || !s.length) {
      setErr("Pick at least one scenario and one seed.");
      return;
    }
    setErr(null);
    setSubmitting(true);
    if (timer.current) clearTimeout(timer.current);
    try {
      const { job_id } = await startEvaluation({ scenarios: picked, seeds: s, ablation });
      setJob({ job_id, status: "queued", progress: 0, runs: [], aggregate: [], targets: [] });
      poll(job_id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const running = job && (job.status === "queued" || job.status === "running");
  const done = job?.status === "done";
  const scenName = (id: string) => scenarios.find((s) => s.id === id)?.name ?? id;
  const seedList = parseSeeds(seeds);

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-6 md:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-mute">
            <FlaskConical size={13} className="text-violet" /> Evaluation Lab
          </div>
          <h1 className="mt-1 font-display text-3xl font-extrabold md:text-4xl">
            Prove it across <span className="text-lime glow-lime">every seed</span>
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-white/60">
            Batch-run scenarios headless, A (nearest store) vs B (SwiftGrid) on identical seeded demand and disruptions, then check the official PS 02 targets.
          </p>
        </div>
        <div className="flex -rotate-2 items-center gap-2 font-hand text-2xl text-amber">
          <Repeat size={20} /> Every result is reproducible from scenario + seed
        </div>
      </header>

      {/* controls */}
      <section className="panel mt-6 p-4">
        <div className="grid gap-5 lg:grid-cols-[1fr_auto]">
          <div>
            <div className="panel-title mb-2">Scenarios</div>
            <div className="flex flex-wrap gap-2">
              {scenarios.map((s) => {
                const on = picked.includes(s.id);
                return (
                  <button
                    key={s.id}
                    onClick={() => setPicked((p) => (on ? p.filter((x) => x !== s.id) : [...p, s.id]))}
                    className={`rounded-lg border px-3 py-2 text-left transition ${on ? "border-lime/50 bg-lime/[0.08] shadow-lime" : "border-line bg-night/50 hover:border-white/20"}`}
                    title={s.description}
                    aria-pressed={on}
                  >
                    <div className={`flex items-center gap-1.5 text-[13px] font-semibold ${on ? "text-lime" : "text-white/80"}`}>
                      {on && <CheckCircle2 size={13} />} {s.name}
                    </div>
                    <div className="num text-[10.5px] text-mute">
                      {s.start_clock}–{s.end_clock} · SLA {s.sla_min} min
                    </div>
                  </button>
                );
              })}
              {!scenarios.length && <span className="text-sm text-mute">Loading scenarios…</span>}
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-4">
            <label className="flex flex-col gap-1 text-[11px] uppercase tracking-wider text-mute">
              Seeds
              <input className="input num w-40" value={seeds} onChange={(e) => setSeeds(e.target.value)} placeholder="1,2,3" />
              <span className="normal-case tracking-normal">{seedList.length} seed(s) × {picked.length} scenario(s) = {seedList.length * picked.length * 2} runs</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 pb-6 text-sm text-white/80">
              <input type="checkbox" className="h-4 w-4 accent-[#c8ff3d]" checked={ablation} onChange={(e) => setAblation(e.target.checked)} />
              <Beaker size={14} className="text-violet" /> Ablation study
            </label>
            <button className="btn btn-lime mb-6 px-5 py-2 font-display font-bold" onClick={run} disabled={!!running || submitting}>
              {running || submitting ? <Loader2 size={16} className="animate-spin" /> : <FlaskConical size={16} />}
              {running ? "Evaluating…" : "Run evaluation"}
            </button>
          </div>
        </div>
        {job && (
          <div className="mt-2">
            <div className="flex items-center justify-between text-[11px] text-mute">
              <span className="num">job {job.job_id}</span>
              <span className="num uppercase">
                {job.status} · {Math.round((job.progress ?? 0) * 100)}%
              </span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/[0.05]">
              <div className="h-full rounded-full bg-gradient-to-r from-violet via-cyan to-lime shadow-lime transition-[width] duration-500" style={{ width: `${(job.progress ?? 0) * 100}%` }} />
            </div>
          </div>
        )}
        {err && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-coral/40 bg-coral/10 px-3 py-2 text-sm text-coral">
            <AlertTriangle size={15} /> {err}
          </div>
        )}
      </section>

      {!job && (
        <div className="grid-bg mt-6 grid place-items-center rounded-xl border border-dashed border-line py-20 text-center">
          <div className="font-hand text-3xl text-white/35">pick scenarios + seeds, hit run</div>
          <div className="mt-2 text-sm text-mute">Results: target scorecard, per-scenario A vs B, every run, and the ablation.</div>
        </div>
      )}

      {job && job.targets?.length > 0 && (
        <section className="mt-6">
          <div className="mb-3 flex items-baseline gap-3">
            <h2 className="font-display text-xl font-bold">Official targets</h2>
            <span className="num text-sm text-mute">
              {job.targets.filter((t) => t.pass).length}/{job.targets.length} passed
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {job.targets.map((t) => (
              <TargetCard key={t.id} t={t} />
            ))}
          </div>
        </section>
      )}

      {job && job.aggregate?.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 font-display text-xl font-bold">Per scenario · A vs B</h2>
          <div className="grid gap-3 lg:grid-cols-3">
            {METRICS.map((m) => {
              const rows = job.aggregate.map((a) => ({ name: scenName(a.scenario), A: a.A[m.key] as number, B: a.B[m.key] as number }));
              return (
                <div key={m.key} className="panel p-3">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="panel-title">{m.label}</span>
                    <span className="text-[10px] text-mute">{m.better === "lower" ? "lower is better" : "higher is better"}</span>
                  </div>
                  <div className="h-[230px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={rows} margin={{ top: 8, right: 4, bottom: 0, left: -16 }} barGap={2}>
                        <CartesianGrid stroke="rgba(255,255,255,.05)" vertical={false} />
                        <XAxis dataKey="name" tick={{ fill: "#8a93b2", fontSize: 10 }} tickLine={false} axisLine={false} interval={0} tickFormatter={(v: string) => { const s = v.split(/ \+ | \(|:/)[0]; return s.length > 18 ? `${s.slice(0, 17)}…` : s; }} />
                        <YAxis tick={{ fill: "#6b7390", fontSize: 10, fontFamily: "var(--font-mono)" }} tickLine={false} axisLine={false} />
                        <Tooltip content={<BarTip unit={m.unit} />} cursor={{ fill: "rgba(255,255,255,.04)" }} />
                        <Legend iconType="square" iconSize={8} wrapperStyle={{ fontSize: 11 }} formatter={(v) => (v === "A" ? "A · Baseline" : "B · SwiftGrid")} />
                        <Bar dataKey="A" fill="#ff4d6d" radius={[4, 4, 0, 0]} maxBarSize={28} />
                        <Bar dataKey="B" fill="#c8ff3d" radius={[4, 4, 0, 0]} maxBarSize={28} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {job.aggregate.map((a) => (
              <div key={a.scenario} className="rounded-lg border border-line bg-night/50 p-3">
                <div className="text-[13px] font-semibold">{scenName(a.scenario)}</div>
                <div className="mt-1 grid grid-cols-3 gap-2 text-center">
                  <Delta label="avg time" v={a.delta.avg_delivery_pct} unit="%" good={a.delta.avg_delivery_pct < 0} />
                  <Delta label="on-time" v={a.delta.on_time_pp} unit="pp" good={a.delta.on_time_pp > 0} />
                  <Delta label="cost" v={a.delta.cost_pct} unit="%" good={a.delta.cost_pct <= 0} />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {job && job.runs?.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 font-display text-xl font-bold">
            Runs <span className="num text-sm font-normal text-mute">({job.runs.length})</span>
          </h2>
          <div className="panel max-h-[420px] overflow-auto">
            <table className="w-full min-w-[760px] text-[12.5px]">
              <thead className="sticky top-0 bg-panel text-[10px] uppercase tracking-wider text-mute">
                <tr>
                  {["Scenario", "Seed", "Policy", "Orders", "Avg min", "p90 min", "On-time %", "₹/order", "ETA MAE", "Cancelled", "p95 ms"].map((h, i) => (
                    <th key={h} className={`px-3 py-2 ${i < 3 ? "text-left" : "text-right"}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {job.runs.map((r, i) => {
                  const isB = !/base|^a$/i.test(r.policy);
                  return (
                    <tr key={i} className="border-t border-white/[0.05] hover:bg-white/[0.02]">
                      <td className="px-3 py-1.5">{scenName(r.scenario)}</td>
                      <td className="num px-3">{r.seed}</td>
                      <td className="px-3">
                        <span className={`chip ${isB ? "border-lime/40 text-lime" : "border-coral/40 text-coral"}`}>{r.policy}</span>
                      </td>
                      <td className="num px-3 text-right">{r.kpi.orders_total}</td>
                      <td className="num px-3 text-right">{fmt(r.kpi.avg_delivery_min)}</td>
                      <td className="num px-3 text-right">{fmt(r.kpi.p90_delivery_min)}</td>
                      <td className="num px-3 text-right">{fmt(r.kpi.on_time_pct)}</td>
                      <td className="num px-3 text-right">{fmt(r.kpi.cost_per_order)}</td>
                      <td className="num px-3 text-right">{fmt(r.kpi.eta_mae_min, 2)}</td>
                      <td className="num px-3 text-right">{r.kpi.cancelled}</td>
                      <td className="num px-3 text-right">{fmt(r.kpi.decision_p95_ms, 0)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {done && job.ablation && job.ablation.length > 0 && (
        <section className="mt-8">
          <div className="mb-3 flex items-baseline gap-3">
            <h2 className="font-display text-xl font-bold">Ablation</h2>
            <span className="font-hand text-xl text-amber">what each component buys</span>
          </div>
          <div className="panel overflow-x-auto">
            <table className="w-full min-w-[640px] text-[13px]">
              <thead className="text-[10px] uppercase tracking-wider text-mute">
                <tr>
                  {["Variant", "Avg min", "On-time %", "₹/order", "ETA MAE", "Batched %", "Cancelled"].map((h, i) => (
                    <th key={h} className={`px-3 py-2 ${i ? "text-right" : "text-left"}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(() => {
                  const best = Math.min(...job.ablation!.map((a) => a.kpi.avg_delivery_min));
                  return job.ablation!.map((a) => (
                    <tr key={a.variant} className={`border-t border-white/[0.05] ${a.kpi.avg_delivery_min === best ? "bg-lime/[0.06]" : ""}`}>
                      <td className="px-3 py-2 font-medium">{a.variant}</td>
                      <td className={`num px-3 text-right ${a.kpi.avg_delivery_min === best ? "font-bold text-lime" : ""}`}>{fmt(a.kpi.avg_delivery_min)}</td>
                      <td className="num px-3 text-right">{fmt(a.kpi.on_time_pct)}</td>
                      <td className="num px-3 text-right">{fmt(a.kpi.cost_per_order)}</td>
                      <td className="num px-3 text-right">{fmt(a.kpi.eta_mae_min, 2)}</td>
                      <td className="num px-3 text-right">{fmt(a.kpi.batched_pct)}</td>
                      <td className="num px-3 text-right">{a.kpi.cancelled}</td>
                    </tr>
                  ));
                })()}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

function Delta({ label, v, unit, good }: { label: string; v: number; unit: string; good: boolean }) {
  return (
    <div>
      <div className={`num text-[15px] font-bold ${good ? "text-lime" : "text-coral"}`}>
        {v > 0 ? "+" : ""}
        {fmt(v, 1)}
        <span className="text-[10px]">{unit}</span>
      </div>
      <div className="text-[10px] text-mute">{label}</div>
    </div>
  );
}
