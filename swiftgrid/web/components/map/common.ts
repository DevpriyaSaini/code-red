// Shared MapLibre style pieces: night-city background, glowing roads, store markers.
import type { Map as MLMap, StyleSpecification, ExpressionSpecification } from "maplibre-gl";
import type { Store, Zone } from "@/lib/types";

export const C = {
  bg: "#05070d",
  lime: "#c8ff3d",
  amber: "#ffc53d",
  coral: "#ff4d6d",
  cyan: "#38e1ff",
  violet: "#9b7bff",
  grey: "#7d8598",
};

export const RIDER_COLORS = (world: "A" | "B"): string[] => [
  "#3aa9c2", // 0 idle (cyan-dim)
  C.violet, // 1 to_store
  C.amber, // 2 waiting_pickup
  world === "B" ? C.lime : C.coral, // 3 delivering
  "#8b93a8", // 4 returning / repositioning
  "#3b4560", // 5 break
  "#252b3b", // 6 offline
];
export const ORDER_COLORS = (world: "A" | "B"): string[] => [C.amber, C.violet, C.cyan, world === "B" ? C.lime : C.coral];

export function baseStyle(zone: Zone, basemap: boolean): StyleSpecification {
  return {
    version: 8,
    sources: {
      carto: {
        type: "raster",
        tiles: ["a", "b", "c", "d"].map((s) => `https://${s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png`),
        tileSize: 256,
        attribution: "© CARTO",
        maxzoom: 19,
      },
      roads: { type: "geojson", data: zone.roads, attribution: "© OpenStreetMap contributors" },
    },
    layers: [
      { id: "bg", type: "background", paint: { "background-color": C.bg } },
      { id: "carto", type: "raster", source: "carto", layout: { visibility: basemap ? "visible" : "none" }, paint: { "raster-opacity": 0.55, "raster-saturation": -0.6 } },
    ],
  };
}

const roadColor: ExpressionSpecification = [
  "match",
  ["get", "hw"],
  ["motorway", "trunk", "primary", "motorway_link", "trunk_link", "primary_link"],
  "#ffb347",
  ["secondary", "secondary_link"],
  "#ffc53d",
  ["tertiary", "tertiary_link"],
  "#8e86d8",
  "#4a5a7c",
];
const roadRank: ExpressionSpecification = [
  "match",
  ["get", "hw"],
  ["motorway", "trunk", "primary", "motorway_link", "trunk_link", "primary_link"],
  3,
  ["secondary", "secondary_link"],
  2.4,
  ["tertiary", "tertiary_link"],
  1.6,
  1,
];

export function addRoadLayers(map: MLMap, before?: string) {
  map.addLayer(
    {
      id: "roads-glow",
      type: "line",
      source: "roads",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": roadColor,
        "line-width": ["interpolate", ["linear"], ["zoom"], 12, ["*", roadRank, 2.2], 16, ["*", roadRank, 7]],
        "line-blur": ["interpolate", ["linear"], ["zoom"], 12, 2, 16, 6],
        "line-opacity": ["match", ["get", "hw"], ["residential", "living_street", "unclassified", "service"], 0.07, 0.22],
      },
    },
    before,
  );
  map.addLayer(
    {
      id: "roads-core",
      type: "line",
      source: "roads",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": roadColor,
        "line-width": ["interpolate", ["linear"], ["zoom"], 12, ["*", roadRank, 0.35], 16, ["*", roadRank, 1.3]],
        "line-opacity": ["match", ["get", "hw"], ["residential", "living_street", "unclassified", "service"], 0.38, 0.85],
      },
    },
    before,
  );
}

export function storeMarkerEl(store: Store, opts?: { compact?: boolean }) {
  const el = document.createElement("div");
  el.className = "sg-store-marker";
  el.innerHTML = `<div class="sg-store-pin"><span>${store.id}</span></div>${opts?.compact ? "" : `<div class="sg-store-label">${store.name}</div>`}`;
  return el;
}

export function fitZone(map: MLMap, zone: Zone, pad = 30) {
  const [w, s, e, n] = zone.bbox;
  map.fitBounds(
    [
      [w, s],
      [e, n],
    ],
    { padding: pad, duration: 0 },
  );
}
