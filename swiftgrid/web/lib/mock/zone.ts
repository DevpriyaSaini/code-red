// Builds a contract-shaped Zone from the engine's raw zone.json (copied to /public/mock-zone.json).
// Raw coords are [lat, lon]; GeoJSON wants [lon, lat].
import type { Feature, LineString, Polygon } from "geojson";
import type { Sku, Store, Zone } from "../types";

export type RawEdge = { u: number; v: number; len: number; kmh: number; hw: string; c: [number, number][] };
export type RawZone = {
  name: string;
  bbox: [number, number, number, number];
  attribution: string;
  nodes: [number, number][];
  edges: RawEdge[];
  stores: Store[];
};

const HEX_R = 175; // metres, ~ H3 res-9 edge length
const SQ3 = Math.sqrt(3);

export class HexGrid {
  lat0: number;
  lon0: number;
  kx: number;
  ky = 110540;
  constructor(bbox: [number, number, number, number]) {
    this.lon0 = (bbox[0] + bbox[2]) / 2;
    this.lat0 = (bbox[1] + bbox[3]) / 2;
    this.kx = 111320 * Math.cos((this.lat0 * Math.PI) / 180);
  }
  toXY(lat: number, lon: number): [number, number] {
    return [(lon - this.lon0) * this.kx, (lat - this.lat0) * this.ky];
  }
  toLonLat(x: number, y: number): [number, number] {
    return [this.lon0 + x / this.kx, this.lat0 + y / this.ky];
  }
  axial(lat: number, lon: number): [number, number] {
    const [x, y] = this.toXY(lat, lon);
    const qf = ((SQ3 / 3) * x - y / 3) / HEX_R;
    const rf = ((2 / 3) * y) / HEX_R;
    const sf = -qf - rf;
    let q = Math.round(qf);
    let r = Math.round(rf);
    const s = Math.round(sf);
    const dq = Math.abs(q - qf);
    const dr = Math.abs(r - rf);
    const ds = Math.abs(s - sf);
    if (dq > dr && dq > ds) q = -r - s;
    else if (dr > ds) r = -q - s;
    return [q, r];
  }
  id(lat: number, lon: number): string {
    const [q, r] = this.axial(lat, lon);
    return `m${q}_${r}`;
  }
  polygon(q: number, r: number): [number, number][] {
    const cx = HEX_R * SQ3 * (q + r / 2);
    const cy = HEX_R * 1.5 * r;
    const ring: [number, number][] = [];
    for (let i = 0; i < 6; i++) {
      const a = ((60 * i + 30) * Math.PI) / 180;
      ring.push(this.toLonLat(cx + HEX_R * Math.cos(a), cy + HEX_R * Math.sin(a)));
    }
    ring.push(ring[0]);
    return ring;
  }
}

const SKU_CATALOG: Record<string, string[]> = {
  "Fruits & Veg": ["Banana (6)", "Tomato 500g", "Onion 1kg", "Potato 1kg", "Coriander", "Apple Shimla 4pc", "Green Chilli", "Cucumber", "Lemon (4)", "Carrot 500g"],
  Dairy: ["Nandini Milk 500ml", "Curd 400g", "Paneer 200g", "Butter 100g", "Cheese Slices", "Ghee 500ml", "Buttermilk", "Greek Yogurt"],
  Bakery: ["Brown Bread", "Pav (6)", "Croissant", "Rusk", "Multigrain Bread", "Muffin Choco"],
  Snacks: ["Masala Chips", "Bhujia 200g", "Dark Chocolate", "Nachos", "Peanut Chikki", "Cookies Butter", "Popcorn", "Protein Bar"],
  Beverages: ["Filter Coffee 200g", "Masala Chai", "Cold Coffee", "Coconut Water", "Cola 750ml", "Orange Juice 1L", "Mineral Water 1L", "Energy Drink"],
  Staples: ["Basmati Rice 1kg", "Atta 5kg", "Toor Dal 1kg", "Sugar 1kg", "Sunflower Oil 1L", "Salt 1kg", "Maggi (4)", "Idli Batter"],
  "Personal care": ["Toothpaste", "Shampoo 180ml", "Soap (3)", "Face Wash", "Deodorant", "Sanitary Pads"],
  Household: ["Dish Wash Gel", "Detergent 1kg", "Garbage Bags", "Floor Cleaner", "AA Batteries (4)", "Tissue Roll"],
  Pharmacy: ["Paracetamol 650", "ORS Sachets", "Band-aid", "Cough Syrup", "Vicks", "Antacid"],
};

export function mockSkus(): Sku[] {
  const out: Sku[] = [];
  let n = 1;
  let h = 7;
  for (const [cat, names] of Object.entries(SKU_CATALOG)) {
    for (const name of names) {
      h = (h * 9301 + 49297) % 233280;
      out.push({ id: `SKU${String(n++).padStart(3, "0")}`, name, cat, price: 15 + Math.round((h / 233280) * 380) });
    }
  }
  return out;
}

export function buildZone(raw: RawZone): { zone: Zone; grid: HexGrid } {
  const seen = new Set<string>();
  const roads: Feature<LineString, { hw: string }>[] = [];
  for (const e of raw.edges) {
    const key = e.u < e.v ? `${e.u}-${e.v}` : `${e.v}-${e.u}`;
    if (seen.has(key)) continue;
    seen.add(key);
    roads.push({
      type: "Feature",
      properties: { hw: e.hw },
      geometry: { type: "LineString", coordinates: e.c.map(([la, lo]) => [lo, la]) },
    });
  }
  const grid = new HexGrid(raw.bbox);
  const [w, s, e, n] = raw.bbox;
  const hexes: Feature<Polygon, { h3: string }>[] = [];
  const corners = [grid.axial(s, w), grid.axial(n, e), grid.axial(s, e), grid.axial(n, w)];
  const qs = corners.map((c) => c[0]);
  const rs = corners.map((c) => c[1]);
  for (let r = Math.min(...rs) - 1; r <= Math.max(...rs) + 1; r++) {
    for (let q = Math.min(...qs) - 2; q <= Math.max(...qs) + 2; q++) {
      const [lon, lat] = grid.toLonLat(HEX_R * SQ3 * (q + r / 2), HEX_R * 1.5 * r);
      if (lon < w || lon > e || lat < s || lat > n) continue;
      hexes.push({ type: "Feature", properties: { h3: `m${q}_${r}` }, geometry: { type: "Polygon", coordinates: [grid.polygon(q, r)] } });
    }
  }
  const zone: Zone = {
    name: raw.name,
    bbox: raw.bbox,
    attribution: raw.attribution,
    roads: { type: "FeatureCollection", features: roads },
    stores: raw.stores,
    hexes: { type: "FeatureCollection", features: hexes },
    skus: mockSkus(),
    center: [(w + e) / 2, (s + n) / 2],
  };
  return { zone, grid };
}
