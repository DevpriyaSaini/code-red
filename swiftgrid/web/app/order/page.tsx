"use client";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Bike, Check, ChevronLeft, Loader2, MapPin, Minus, Package, Plus, Search, ShoppingBag, Sparkles, Store as StoreIcon } from "lucide-react";
import * as api from "@/lib/api";
import { fx } from "@/lib/format";
import type { OrderResponse, OrderView, RunInfo, Zone } from "@/lib/types";

const CustomerMap = dynamic(() => import("@/components/map/CustomerMap"), { ssr: false, loading: () => <div className="grid-bg absolute inset-0 bg-night" /> });

const STEPS = [
  { id: "placed", label: "Order placed", icon: ShoppingBag },
  { id: "picking", label: "Picking at store", icon: Package },
  { id: "ready", label: "Packed, rider assigned", icon: StoreIcon },
  { id: "out_for_delivery", label: "Out for delivery", icon: Bike },
  { id: "delivered", label: "Delivered", icon: Check },
];

/** Normalises engine order states (strings or OrderState numbers) to a timeline step index. */
function stepIndex(state: string | number | undefined): number {
  if (state == null) return 0;
  if (typeof state === "number") return Math.max(0, Math.min(3, state));
  const s = state.toLowerCase();
  if (s.includes("deliver") && !s.includes("out") && !s.includes("ing")) return 4;
  if (s.includes("out") || s.includes("delivering") || s === "3") return 3;
  if (s.includes("ready") || s === "2") return 2;
  if (s.includes("pick") || s === "1") return 1;
  return 0;
}

const CAT_RULES: [RegExp, string][] = [
  [/fruit|veg/i, "🥬"], [/dairy|egg|milk/i, "🥛"], [/bak|bread/i, "🥐"], [/snack/i, "🍫"], [/bever|drink/i, "🥤"],
  [/stapl|grocer/i, "🌾"], [/personal|care|beauty/i, "🧴"], [/house|clean/i, "🧽"], [/pharma|baby|health/i, "💊"], [/frozen|ice/i, "🧊"],
];
const catEmoji = (cat: string) => CAT_RULES.find(([r]) => r.test(cat))?.[1] ?? "🛒";

export default function CustomerApp() {
  const [zone, setZone] = useState<Zone | null>(null);
  const [pin, setPin] = useState<[number, number] | null>(null);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string>("All");
  const [placing, setPlacing] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<OrderResponse | null>(null);
  const [runInfo, setRunInfo] = useState<RunInfo | null>(null);
  const [view, setView] = useState<OrderView | null>(null);
  const [baseView, setBaseView] = useState<OrderView | null>(null);
  const [placedAt, setPlacedAt] = useState<number>(0);
  const [now, setNow] = useState(0); // 0 until mounted, avoids SSR clock mismatch
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    api.getZone().then(setZone, (e) => setErr(String(e?.message ?? e)));
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(t);
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  const skus = useMemo(() => zone?.skus ?? [], [zone]);
  const cats = useMemo(() => ["All", ...Array.from(new Set(skus.map((s) => s.cat)))], [skus]);
  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    return skus.filter((s) => (cat === "All" || s.cat === cat) && (!t || s.name.toLowerCase().includes(t) || s.cat.toLowerCase().includes(t)));
  }, [skus, q, cat]);
  const grouped = useMemo(() => {
    const m = new Map<string, typeof filtered>();
    for (const s of filtered.slice(0, 160)) m.set(s.cat, [...(m.get(s.cat) ?? []), s]);
    return [...m.entries()];
  }, [filtered]);
  const cartItems = Object.entries(cart).filter(([, n]) => n > 0);
  const total = cartItems.reduce((a, [id, n]) => a + (skus.find((s) => s.id === id)?.price ?? 0) * n, 0);
  const count = cartItems.reduce((a, [, n]) => a + n, 0);

  const add = (id: string, d: number) => setCart((c) => ({ ...c, [id]: Math.max(0, (c[id] ?? 0) + d) }));

  async function ensureRun(): Promise<RunInfo> {
    const saved = api.loadActiveRun();
    if (saved && (await api.isRunAlive(saved.run_id))) return saved;
    const info = await api.startRun("evening_rush", 42, 60);
    api.saveActiveRun(info);
    return info;
  }

  async function place() {
    if (!pin || !count) return;
    setErr(null);
    setPlacing(true);
    try {
      const info = await ensureRun();
      setRunInfo(info);
      const items = cartItems.flatMap(([id, n]) => Array.from({ length: n }, () => id));
      const r = await api.placeOrder(info.run_id, pin[0], pin[1], items);
      setRes(r);
      setPlacedAt(Date.now());
      setView(null);
      if (pollRef.current) clearInterval(pollRef.current);
      const tick = async () => {
        try {
          const v = await api.getOrder(info.run_id, r.order_id);
          if (v.B) setView(v.B);
          if (v.A) setBaseView(v.A);
          const st = v.B ? String(v.B.state) : "";
          if (st === "delivered" || st === "cancelled") {
            if (pollRef.current) clearInterval(pollRef.current);
          }
        } catch {
          /* transient */
        }
      };
      void tick();
      pollRef.current = setInterval(tick, 1000);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setPlacing(false);
    }
  }

  function reset() {
    if (pollRef.current) clearInterval(pollRef.current);
    setRes(null);
    setView(null);
    setBaseView(null);
    setCart({});
  }

  const step = view ? (String(view.state) === "delivered" ? 4 : stepIndex(view.state)) : 0;
  const cancelled = view && String(view.state) === "cancelled";
  const etaLeft = res && view?.age_s != null ? Math.max(0, res.quote.eta_min - view.age_s / 60) : res?.quote.eta_min ?? 0;
  const storeName = (id?: string | null) => zone?.stores.find((s) => s.id === id)?.name ?? id ?? "";

  return (
    <div className="mx-auto grid max-w-[1500px] gap-4 p-3 md:p-5 lg:h-[calc(100dvh-var(--nav-h)-var(--foot-h))] lg:grid-cols-[400px_minmax(0,1fr)]">
      {/* phone */}
      <div className="flex justify-center lg:items-center">
        <div className="relative h-[780px] max-h-[calc(100dvh-var(--nav-h)-var(--foot-h)-24px)] min-h-[640px] w-full max-w-[380px] rounded-[44px] border border-white/15 bg-[#0a0d18] p-2.5 shadow-[0_0_0_6px_#11162a,0_30px_80px_-20px_rgba(0,0,0,.9),0_0_60px_-20px_rgba(200,255,61,.25)]">
          <div className="absolute left-1/2 top-3.5 z-20 h-6 w-28 -translate-x-1/2 rounded-full bg-black" />
          <div className="relative flex h-full flex-col overflow-hidden rounded-[36px] bg-night">
            {/* status bar */}
            <div className="flex items-center justify-between px-6 pb-1 pt-3 text-[11px] font-semibold text-white/80">
              <span className="num">{now ? new Date(now).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false }) : "--:--"}</span>
              <span className="num">5G ▮▮▮</span>
            </div>

            {!res ? (
              <>
                <div className="px-4 pt-3">
                  <div className="flex items-center justify-between">
                    <div className="font-display text-[19px] font-extrabold leading-none">
                      Swift<span className="text-lime">Mart</span>
                    </div>
                    <span className="chip border-lime/40 text-lime">
                      <Sparkles size={11} /> ~10 min
                    </span>
                  </div>
                  <div className={`mt-3 flex items-center gap-2 rounded-xl border px-3 py-2 text-[12px] ${pin ? "border-amber/40 bg-amber/[0.07]" : "border-dashed border-white/20"}`}>
                    <MapPin size={15} className={pin ? "text-amber" : "text-mute"} />
                    {pin ? (
                      <span>
                        Deliver to <span className="num text-amber">{pin[0].toFixed(4)}, {pin[1].toFixed(4)}</span>
                      </span>
                    ) : (
                      <span className="text-mute">Tap the map to set your delivery spot →</span>
                    )}
                  </div>
                  <div className="relative mt-2">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
                    <input className="input w-full rounded-xl pl-8" placeholder="Search milk, chips, atta…" value={q} onChange={(e) => setQ(e.target.value)} />
                  </div>
                  <div className="-mx-4 mt-2 flex gap-1.5 overflow-x-auto px-4 pb-1">
                    {cats.map((c) => (
                      <button
                        key={c}
                        onClick={() => setCat(c)}
                        className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${cat === c ? "border-lime/50 bg-lime/15 text-lime" : "border-line text-white/60 hover:text-white"}`}
                      >
                        {c === "All" ? "" : catEmoji(c)} {c}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto px-4 pb-24">
                  {!skus.length && <div className="py-10 text-center text-sm text-mute">Loading catalogue…</div>}
                  {grouped.map(([c, list]) => (
                    <div key={c} className="mt-3">
                      <div className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-mute">
                        {catEmoji(c)} {c}
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {list.map((s) => {
                          const n = cart[s.id] ?? 0;
                          return (
                            <div key={s.id} className={`flex flex-col rounded-xl border p-2 transition ${n ? "border-lime/40 bg-lime/[0.06]" : "border-line bg-panel"}`}>
                              <div className="grid h-9 place-items-center text-xl">{catEmoji(s.cat)}</div>
                              <div className="line-clamp-2 min-h-[28px] text-[10.5px] leading-tight text-white/85">{s.name}</div>
                              <div className="mt-1 flex items-center justify-between">
                                <span className="num text-[11px] font-semibold">₹{s.price}</span>
                                {n ? (
                                  <span className="flex items-center gap-1 rounded-md bg-lime text-night">
                                    <button className="px-1" onClick={() => add(s.id, -1)} aria-label={`Remove ${s.name}`}><Minus size={11} /></button>
                                    <span className="num text-[11px] font-bold">{n}</span>
                                    <button className="px-1" onClick={() => add(s.id, 1)} aria-label={`Add ${s.name}`}><Plus size={11} /></button>
                                  </span>
                                ) : (
                                  <button className="rounded-md border border-lime/50 px-1.5 text-[10px] font-bold text-lime hover:bg-lime/10" onClick={() => add(s.id, 1)}>
                                    ADD
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                  {skus.length > 0 && !filtered.length && <div className="py-10 text-center font-hand text-xl text-white/40">nothing matches “{q}”</div>}
                </div>
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-night via-night/95 to-transparent px-3 pb-3 pt-8">
                  {err && <div className="mb-2 flex items-center gap-1.5 rounded-lg bg-coral/15 px-2 py-1.5 text-[11px] text-coral"><AlertTriangle size={13} />{err}</div>}
                  <button
                    className="flex w-full items-center justify-between rounded-2xl bg-lime px-4 py-3 text-night shadow-lime transition hover:brightness-110 disabled:cursor-not-allowed disabled:bg-[#1a2033] disabled:text-white/40 disabled:shadow-none"
                    disabled={!pin || !count || placing}
                    onClick={place}
                  >
                    <span className="text-left text-[11px] font-semibold leading-tight">
                      <span className="num">{count}</span> item{count === 1 ? "" : "s"}
                      <br />
                      <span className="num text-[14px] font-bold">₹{total}</span>
                    </span>
                    <span className="flex items-center gap-1.5 font-display text-[14px] font-bold">
                      {placing && <Loader2 size={15} className="animate-spin" />}
                      {!pin ? "Set location" : !count ? "Add items" : "Place order"}
                    </span>
                  </button>
                </div>
              </>
            ) : (
              <div className="flex flex-1 flex-col overflow-y-auto px-4 pb-4">
                <button className="mt-2 flex items-center gap-1 text-[12px] text-mute hover:text-white" onClick={reset}>
                  <ChevronLeft size={14} /> New order
                </button>
                <div className="mt-3 rounded-2xl border border-lime/30 bg-gradient-to-b from-lime/[0.1] to-transparent p-4 text-center">
                  <div className="text-[11px] uppercase tracking-[0.2em] text-lime/80">{step >= 4 ? "Delivered" : cancelled ? "Cancelled" : "Arrives in"}</div>
                  {step >= 4 ? (
                    <div className="font-display text-[44px] font-extrabold leading-none text-lime glow-lime">Enjoy!</div>
                  ) : (
                    <div className="font-display text-[56px] font-extrabold leading-none text-lime glow-lime">
                      <span className="num">{Math.max(1, Math.ceil(etaLeft))}</span>
                      <span className="text-2xl"> min</span>
                    </div>
                  )}
                  <div className="mt-1 text-[12px] text-white/70">
                    quoted <span className="num">{fx(res.quote.eta_min)} min</span> · order <span className="num">#{res.order_id}</span>
                  </div>
                </div>

                <div className="mt-3 rounded-xl border border-line bg-panel p-3">
                  <div className="flex items-center gap-2 text-[12px]">
                    <StoreIcon size={14} className="text-lime" /> Packing at <b className="text-lime">{res.quote.store_name}</b>
                  </div>
                  {res.quote.explanation && <p className="mt-1.5 text-[11.5px] leading-snug text-white/70">{res.quote.explanation}</p>}
                  <div className="mt-2 flex items-center justify-between rounded-lg border border-coral/25 bg-coral/[0.06] px-2.5 py-1.5 text-[11.5px]">
                    <span className="text-white/70">
                      Nearest-store would quote
                      <span className="block text-[10px] text-mute">{res.baseline_quote.store_name}</span>
                    </span>
                    <span className="num text-[15px] font-bold text-coral">{fx(res.baseline_quote?.eta_min)} min</span>
                  </div>
                  {res.baseline_quote && res.baseline_quote.eta_min - res.quote.eta_min > 0.5 && (
                    <div className="mt-1.5 -rotate-1 font-hand text-[19px] leading-none text-amber">
                      {fx(res.baseline_quote.eta_min - res.quote.eta_min)} min faster than nearest →
                    </div>
                  )}
                </div>

                <ol className="mt-3 space-y-0">
                  {STEPS.map((s, i) => {
                    const done = i < step || (i === 4 && step >= 4);
                    const cur = i === step && step < 4;
                    const t = view?.timeline?.find((x) => stepIndex(x.state) === i && (i !== 4 || x.state === "delivered"));
                    const Icon = s.icon;
                    return (
                      <li key={s.id} className="flex gap-3">
                        <div className="flex flex-col items-center">
                          <div
                            className={`grid h-7 w-7 place-items-center rounded-full border ${done ? "border-lime bg-lime text-night" : cur ? "border-lime text-lime shadow-lime" : "border-white/15 text-white/30"}`}
                          >
                            {cur ? <Loader2 size={13} className="animate-spin" /> : <Icon size={13} />}
                          </div>
                          {i < STEPS.length - 1 && <div className={`w-[2px] flex-1 ${i < step ? "bg-lime/70" : "bg-white/10"}`} style={{ minHeight: 14 }} />}
                        </div>
                        <div className="pb-3">
                          <div className={`text-[12.5px] font-medium ${done || cur ? "text-white" : "text-white/40"}`}>{s.label}</div>
                          {t && <div className="num text-[10px] text-mute">{t.clock}</div>}
                          {i === 3 && cur && view?.rider_id != null && <div className="text-[10.5px] text-lime">Rider R{view.rider_id} is on the way</div>}
                        </div>
                      </li>
                    );
                  })}
                </ol>
                {baseView && (
                  <div className="mt-auto rounded-lg border border-line px-2.5 py-1.5 text-[10.5px] text-mute">
                    Same order in baseline world: <span className="text-coral">{String(baseView.state).replace(/_/g, " ")}</span> at {storeName(baseView.store_id)}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* map */}
      <div className="panel relative h-[60vh] min-h-[420px] overflow-hidden lg:h-auto">
        {zone && (
          <CustomerMap
            zone={zone}
            pin={view?.lat != null && view.lon != null && res ? [view.lat, view.lon] : pin}
            onPick={res ? undefined : (la, lo) => setPin([la, lo])}
            chosenStore={res?.quote.store_id ?? null}
            baselineStore={res?.baseline_quote.store_id ?? null}
            rider={view?.rider ?? null}
            route={view?.route ?? null}
          />
        )}
        <div className="pointer-events-none absolute left-3 top-3 z-10 max-w-sm rounded-xl border border-line bg-night/80 px-4 py-3 backdrop-blur">
          <div className="font-display text-[15px] font-bold">{res ? "Live tracking" : "Where should we deliver?"}</div>
          <div className="mt-0.5 text-[12px] text-white/60">
            {res ? (
              <>
                <span className="text-lime">Lime</span> store is SwiftGrid&apos;s pick; <span className="text-coral">coral</span> is the nearest store the baseline would use.
              </>
            ) : (
              "Click anywhere in Koramangala, HSR or BTM to drop a pin."
            )}
          </div>
          {runInfo && <div className="num mt-1 text-[10px] text-mute">run {runInfo.run_id}</div>}
          {!res && <div className="mt-1 -rotate-1 font-hand text-lg text-amber">try a spot near a busy store ↘</div>}
        </div>
      </div>
    </div>
  );
}
