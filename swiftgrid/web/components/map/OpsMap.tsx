"use client";
// Live operations map: glowing roads, H3 demand extrusions, stores, riders, orders and routes.
import "maplibre-gl/dist/maplibre-gl.css";
import maplibregl, { GeoJSONSource, Map as MLMap } from "maplibre-gl";
import type { Feature, FeatureCollection, LineString, Point, Polygon } from "geojson";
import { useEffect, useRef, useState } from "react";
import type { Frame, WorldKey, Zone } from "@/lib/types";
import type { MapSync } from "./sync";
import { C, ORDER_COLORS, RIDER_COLORS, addRoadLayers, baseStyle, fitZone, storeMarkerEl } from "./common";


type Props = {
  zone: Zone;
  frame: Frame | null;
  world: WorldKey;
  is3d: boolean;
  basemap: boolean;
  sync?: MapSync;
  tag?: { text: string; color: string } | null;
  tagBelow?: boolean;
  sla?: number;
};

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };
const TELEPORT = 0.01; // degrees, ~1 km: snap instead of lerp

export default function OpsMap({ zone, frame, world, is3d, basemap, sync, tag, tagBelow, sla = 15 }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState(false);
  const mapRef = useRef<MLMap | null>(null);
  const ready = useRef(false);
  const frameRef = useRef<Frame | null>(frame);
  const pending = useRef(false);
  const riderAnim = useRef<{ from: Map<number, [number, number]>; to: Map<number, [number, number]>; status: Map<number, number>; load: Map<number, number>; t0: number; dur: number; lastFrameAt: number }>({
    from: new Map(), to: new Map(), status: new Map(), load: new Map(), t0: 0, dur: 200, lastFrameAt: 0,
  });
  const hexBase = useRef<Feature<Polygon, { h3: string }>[]>([]);
  const worldRef = useRef(world);
  worldRef.current = world;
  const slaRef = useRef(sla);
  slaRef.current = sla;

  // ---------------------------------------------------------------- init
  useEffect(() => {
    if (!box.current) return;
    const map = new maplibregl.Map({
      container: box.current,
      style: baseStyle(zone, basemap),
      center: zone.center,
      zoom: 13.4,
      pitch: is3d ? 55 : 0,
      bearing: is3d ? -20 : 0,
      attributionControl: false,
      maxPitch: 70,
      fadeDuration: 0,
    });
    map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: "© OpenStreetMap contributors" }), "bottom-right");
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true, showZoom: true }), "bottom-right");
    mapRef.current = map;
    hexBase.current = zone.hexes.features;
    const markers: maplibregl.Marker[] = [];
    setDrawn(false);
    map.once("idle", () => setDrawn(true));

    map.on("load", () => {
      fitZone(map, zone, 24);
      if (is3d) map.jumpTo({ pitch: 55, bearing: -20 });
      map.addSource("hexgrid", { type: "geojson", data: zone.hexes });
      map.addSource("hex", { type: "geojson", data: EMPTY });
      map.addSource("routes", { type: "geojson", data: EMPTY });
      map.addSource("orders", { type: "geojson", data: EMPTY });
      map.addSource("stores", { type: "geojson", data: storesFC(zone, null, world) });
      map.addSource("riders", { type: "geojson", data: EMPTY });

      map.addLayer({ id: "hexgrid", type: "line", source: "hexgrid", paint: { "line-color": "#38e1ff", "line-opacity": 0.045, "line-width": 0.6 } });
      addRoadLayers(map);
      map.addLayer({
        id: "hex",
        type: "fill-extrusion",
        source: "hex",
        paint: {
          "fill-extrusion-color": ["interpolate", ["linear"], ["get", "count"], 1, "#1b3a7a", 3, "#5b3fd1", 6, "#c23fa6", 10, "#ff4d6d", 16, "#ffc53d"],
          "fill-extrusion-height": ["*", ["get", "count"], is3d ? 55 : 0],
          "fill-extrusion-base": 0,
          "fill-extrusion-opacity": 0.5,
        },
      });
      map.addLayer({
        id: "routes",
        type: "line",
        source: "routes",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": ["get", "color"], "line-width": 1.4, "line-opacity": 0.55, "line-dasharray": [2, 1.5] },
      });
      map.addLayer({
        id: "orders-halo",
        type: "circle",
        source: "orders",
        paint: { "circle-color": ["get", "color"], "circle-radius": 6, "circle-opacity": 0.25, "circle-blur": 0.6 },
      });
      map.addLayer({
        id: "orders",
        type: "circle",
        source: "orders",
        paint: { "circle-color": ["get", "color"], "circle-radius": 2.6, "circle-stroke-width": ["case", ["get", "late"], 1.2, 0], "circle-stroke-color": C.coral },
      });
      map.addLayer({
        id: "stores-ring",
        type: "circle",
        source: "stores",
        paint: {
          "circle-radius": ["get", "ring"],
          "circle-color": "rgba(0,0,0,0)",
          "circle-stroke-color": ["get", "ringColor"],
          "circle-stroke-width": 2,
          "circle-stroke-opacity": 0.85,
        },
      });
      map.addLayer({ id: "stores-glow", type: "circle", source: "stores", paint: { "circle-radius": ["*", ["get", "ring"], 1.4], "circle-color": ["get", "ringColor"], "circle-opacity": 0.16, "circle-blur": 1 } });
      map.addLayer({
        id: "riders-glow",
        type: "circle",
        source: "riders",
        paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 6, 16, 12], "circle-color": ["get", "color"], "circle-opacity": ["get", "glow"], "circle-blur": 1 },
      });
      map.addLayer({
        id: "riders",
        type: "circle",
        source: "riders",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 2.6, 16, 5],
          "circle-color": ["get", "color"],
          "circle-stroke-color": "#05070d",
          "circle-stroke-width": 0.8,
        },
      });

      for (const s of zone.stores) {
        markers.push(new maplibregl.Marker({ element: storeMarkerEl(s), anchor: "top", offset: [0, -13] }).setLngLat([s.lon, s.lat]).addTo(map));
      }
      ready.current = true;
      if (frameRef.current) applyFrame(frameRef.current, true);
      // "idle" never fires while the pulse loop repaints, so clear the loader after the first full render
      map.once("render", () => setDrawn(true));
    });

    // camera sync between split maps
    if (sync) {
      sync.maps.add(map);
      map.on("move", () => {
        if (sync.lock) return;
        sync.lock = true;
        const cam = { center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() };
        sync.maps.forEach((m) => m !== map && m.jumpTo(cam));
        sync.lock = false;
      });
    }

    // pulse + rider interpolation loop
    let raf = 0;
    let lastPulse = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (!ready.current) return;
      const a = riderAnim.current;
      if (now - a.t0 < a.dur + 34) pushRiders(Math.min(1, (now - a.t0) / a.dur));
      if (now - lastPulse > 70) {
        lastPulse = now;
        const p = (now % 1600) / 1600;
        map.setPaintProperty("orders-halo", "circle-radius", 3 + p * 9);
        map.setPaintProperty("orders-halo", "circle-opacity", 0.45 * (1 - p));
      }
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ready.current = false;
      markers.forEach((m) => m.remove());
      sync?.maps.delete(map);
      map.remove();
      mapRef.current = null;
    };
    // map is created once per zone; other props are applied by the effects below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zone]);

  // ---------------------------------------------------------------- frame application
  function pushRiders(f: number) {
    const map = mapRef.current;
    if (!map) return;
    const a = riderAnim.current;
    const colors = RIDER_COLORS(worldRef.current);
    const feats: Feature<Point>[] = [];
    a.to.forEach((to, id) => {
      const from = a.from.get(id) ?? to;
      const st = a.status.get(id) ?? 0;
      const lon = from[0] + (to[0] - from[0]) * f;
      const lat = from[1] + (to[1] - from[1]) * f;
      feats.push({
        type: "Feature",
        properties: { color: colors[st], glow: st === 3 ? 0.55 : st >= 5 ? 0 : 0.28, load: a.load.get(id) ?? 0 },
        geometry: { type: "Point", coordinates: [lon, lat] },
      });
    });
    (map.getSource("riders") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: feats });
  }

  function applyFrame(fr: Frame, snap = false) {
    const map = mapRef.current;
    if (!map || !ready.current) return;
    const w = fr[worldRef.current];
    if (!w) return;
    // riders: set up interpolation
    const a = riderAnim.current;
    const now = performance.now();
    const interval = a.lastFrameAt ? Math.min(600, Math.max(80, now - a.lastFrameAt)) : 200;
    a.lastFrameAt = now;
    const cur = new Map<number, [number, number]>();
    const f0 = Math.min(1, (now - a.t0) / a.dur);
    a.to.forEach((to, id) => {
      const from = a.from.get(id) ?? to;
      cur.set(id, [from[0] + (to[0] - from[0]) * f0, from[1] + (to[1] - from[1]) * f0]);
    });
    const to = new Map<number, [number, number]>();
    const status = new Map<number, number>();
    const load = new Map<number, number>();
    for (const [id, lat, lon, st, ld] of w.riders) {
      to.set(id, [lon, lat]);
      status.set(id, st);
      load.set(id, ld);
      const c = cur.get(id);
      if (!c || snap || Math.abs(c[0] - lon) + Math.abs(c[1] - lat) > TELEPORT) cur.set(id, [lon, lat]);
    }
    a.from = cur;
    a.to = to;
    a.status = status;
    a.load = load;
    a.t0 = now;
    a.dur = interval;
    pushRiders(0);

    // orders
    const ocol = ORDER_COLORS(worldRef.current);
    const slaS = (slaRef.current || 15) * 60;
    const orders: Feature<Point>[] = w.orders.map(([id, lat, lon, st, , age]) => ({
      type: "Feature",
      properties: { id, color: ocol[st] ?? C.amber, late: age > slaS },
      geometry: { type: "Point", coordinates: [lon, lat] },
    }));
    (map.getSource("orders") as GeoJSONSource).setData({ type: "FeatureCollection", features: orders });

    // routes
    const rcol = RIDER_COLORS(worldRef.current);
    const routes: Feature<LineString>[] = [];
    for (const [rid, coords] of w.routes) {
      if (coords.length < 2) continue;
      routes.push({ type: "Feature", properties: { color: rcol[status.get(rid) ?? 1] }, geometry: { type: "LineString", coordinates: coords.map(([la, lo]) => [lo, la]) } });
    }
    (map.getSource("routes") as GeoJSONSource).setData({ type: "FeatureCollection", features: routes });

    // hexes
    const counts = new Map<string, number>();
    fr.hex.cells.forEach((c, i) => counts.set(c, fr.hex.counts[i]));
    const hexes: Feature<Polygon>[] = [];
    for (const h of hexBase.current) {
      const n = counts.get(h.properties.h3);
      if (n) hexes.push({ type: "Feature", properties: { count: n }, geometry: h.geometry });
    }
    (map.getSource("hex") as GeoJSONSource).setData({ type: "FeatureCollection", features: hexes });

    // stores
    (map.getSource("stores") as GeoJSONSource).setData(storesFC(zone, fr, worldRef.current));
  }

  useEffect(() => {
    frameRef.current = frame;
    if (!frame || pending.current) return;
    pending.current = true;
    requestAnimationFrame(() => {
      pending.current = false;
      if (frameRef.current) applyFrame(frameRef.current);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame]);

  // clear dynamic layers when the run goes away
  useEffect(() => {
    const map = mapRef.current;
    if (frame || !map || !ready.current) return;
    for (const id of ["hex", "routes", "orders", "riders"]) (map.getSource(id) as GeoJSONSource | undefined)?.setData(EMPTY);
    riderAnim.current.to = new Map();
    (map.getSource("stores") as GeoJSONSource | undefined)?.setData(storesFC(zone, null, world));
  }, [frame, zone, world]);

  // 2D / 3D
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      map.easeTo({ pitch: is3d ? 55 : 0, bearing: is3d ? -20 : 0, duration: 900 });
      if (map.getLayer("hex")) map.setPaintProperty("hex", "fill-extrusion-height", ["*", ["get", "count"], is3d ? 55 : 0]);
    };
    if (ready.current) apply();
    else map.once("load", apply);
  }, [is3d]);

  // basemap toggle
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => map.getLayer("carto") && map.setLayoutProperty("carto", "visibility", basemap ? "visible" : "none");
    if (map.isStyleLoaded()) apply();
    else map.once("load", apply);
  }, [basemap]);

  // world change: re-apply current frame with new colours
  useEffect(() => {
    if (frameRef.current && ready.current) applyFrame(frameRef.current, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world]);

  return (
    <div className="sg-ops-map absolute inset-0 overflow-hidden">
      <div ref={box} className="h-full w-full" />
      {!drawn && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="flex flex-col items-center gap-2">
            <div className="relative h-1 w-40 overflow-hidden rounded-full bg-white/5">
              <div className="absolute inset-y-0 w-1/2 animate-scan bg-gradient-to-r from-transparent via-cyan to-transparent" />
            </div>
            <span className="font-display text-[10px] uppercase tracking-[0.25em] text-mute">Drawing street grid</span>
          </div>
        </div>
      )}
      {tag && (
        <div
          className={`pointer-events-none absolute left-3 z-10 hidden rounded-md sm:block border px-3 py-1.5 font-display text-sm font-extrabold tracking-wide backdrop-blur ${tagBelow ? "top-14" : "top-3"}`}
          style={{ color: tag.color, borderColor: tag.color + "66", background: "rgba(5,7,13,.72)", boxShadow: `0 0 28px -6px ${tag.color}` }}
        >
          {tag.text}
        </div>
      )}
    </div>
  );
}

function storesFC(zone: Zone, fr: Frame | null, world: WorldKey): FeatureCollection<Point> {
  const loads = fr?.[world]?.stores;
  return {
    type: "FeatureCollection",
    features: zone.stores.map((s, i) => {
      const l = loads?.find((x) => x.id === s.id) ?? loads?.[i];
      const q = l?.queue ?? 0;
      return {
        type: "Feature",
        properties: { id: s.id, ring: Math.min(48, 12 + q * 2.4), ringColor: q > 6 ? C.coral : world === "B" ? C.lime : C.cyan, queue: q },
        geometry: { type: "Point", coordinates: [s.lon, s.lat] },
      };
    }),
  };
}
