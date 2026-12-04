"use client";
// Customer-facing map: tap to drop a delivery pin, then watch the chosen store and rider.
import "maplibre-gl/dist/maplibre-gl.css";
import maplibregl, { GeoJSONSource, Map as MLMap } from "maplibre-gl";
import { useEffect, useRef } from "react";
import type { Zone } from "@/lib/types";
import { C, addRoadLayers, baseStyle, fitZone, storeMarkerEl } from "./common";

type Props = {
  zone: Zone;
  pin: [number, number] | null; // [lat, lon]
  onPick?: (lat: number, lon: number) => void;
  chosenStore?: string | null;
  baselineStore?: string | null;
  rider?: [number, number] | null; // [lat, lon]
  route?: [number, number][] | null; // [lat, lon]
};

export default function CustomerMap({ zone, pin, onPick, chosenStore, baselineStore, rider, route }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const pinMarker = useRef<maplibregl.Marker | null>(null);
  const riderMarker = useRef<maplibregl.Marker | null>(null);
  const storeEls = useRef<Map<string, HTMLElement>>(new Map());
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const loaded = useRef(false);

  useEffect(() => {
    if (!box.current) return;
    const map = new maplibregl.Map({ container: box.current, style: baseStyle(zone, false), center: zone.center, zoom: 13.4, attributionControl: false, fadeDuration: 0 });
    map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: "© OpenStreetMap contributors" }), "bottom-right");
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    mapRef.current = map;
    const markers: maplibregl.Marker[] = [];
    const els = storeEls.current;
    map.on("load", () => {
      fitZone(map, zone, 30);
      addRoadLayers(map);
      map.addSource("route", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "route-glow", type: "line", source: "route", paint: { "line-color": C.lime, "line-width": 8, "line-opacity": 0.25, "line-blur": 4 } });
      map.addLayer({ id: "route", type: "line", source: "route", layout: { "line-cap": "round" }, paint: { "line-color": C.lime, "line-width": 2.4 } });
      for (const s of zone.stores) {
        const el = storeMarkerEl(s);
        els.set(s.id, el);
        markers.push(new maplibregl.Marker({ element: el, anchor: "top", offset: [0, -13] }).setLngLat([s.lon, s.lat]).addTo(map));
      }
      loaded.current = true;
    });
    map.on("click", (e) => pickRef.current?.(e.lngLat.lat, e.lngLat.lng));
    map.getCanvas().style.cursor = "crosshair";
    return () => {
      loaded.current = false;
      markers.forEach((m) => m.remove());
      els.clear();
      map.remove();
      mapRef.current = null;
    };
  }, [zone]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!pin) {
      pinMarker.current?.remove();
      pinMarker.current = null;
      return;
    }
    if (!pinMarker.current) {
      const el = document.createElement("div");
      el.className = "sg-home-pin";
      el.innerHTML = '<div class="sg-home-pulse"></div><div class="sg-home-dot"></div>';
      pinMarker.current = new maplibregl.Marker({ element: el }).setLngLat([pin[1], pin[0]]).addTo(map);
    } else pinMarker.current.setLngLat([pin[1], pin[0]]);
  }, [pin]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!rider) {
      riderMarker.current?.remove();
      riderMarker.current = null;
      return;
    }
    if (!riderMarker.current) {
      const el = document.createElement("div");
      el.className = "sg-rider-pin";
      riderMarker.current = new maplibregl.Marker({ element: el }).setLngLat([rider[1], rider[0]]).addTo(map);
    } else riderMarker.current.setLngLat([rider[1], rider[0]]);
  }, [rider]);

  useEffect(() => {
    storeEls.current.forEach((el, id) => {
      el.classList.toggle("is-chosen", id === chosenStore);
      el.classList.toggle("is-baseline", id === baselineStore && id !== chosenStore);
    });
  }, [chosenStore, baselineStore]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      const src = map.getSource("route") as GeoJSONSource | undefined;
      src?.setData({
        type: "FeatureCollection",
        features: route && route.length > 1 ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: route.map(([la, lo]) => [lo, la]) } }] : [],
      });
    };
    if (loaded.current) apply();
    else map.once("load", apply);
  }, [route]);

  return (
    <div className="absolute inset-0">
      <div ref={box} className="h-full w-full" />
    </div>
  );
}
