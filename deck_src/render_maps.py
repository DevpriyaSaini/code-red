"""Render glowing road-network visuals from the real OSM zone graph (zone.json).

Outputs (deck_src/assets):
  map_bg.png        2400x1350 full-bleed background, all 4 stores, A/B routes, riders
  map_persp.png     2400x1350 3D-ish perspective cover (title slide)
  map_story.png     1600x1000 zoomed "nearest isn't fastest" story (slide 2)
  map_square.png    1400x1400 square crop for side panels (slides 3/6)

Run:  python render_maps.py
"""
import json
import os
import heapq

import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.collections import LineCollection
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageChops

HERE = os.path.dirname(os.path.abspath(__file__))
ZONE = os.path.join(HERE, "..", "swiftgrid", "engine", "data", "zone.json")
OUT = os.path.join(HERE, "assets")
FONTS = os.path.join(HERE, "fonts")
os.makedirs(OUT, exist_ok=True)

LIME = "#c8ff3d"
CORAL = "#ff4d6d"
AMBER = "#ffc53d"
CYAN = "#38e1ff"
VIOLET = "#9b7bff"
BG = (5, 7, 13)
THEME = os.environ.get("DECK_THEME", "")
if THEME == "codered":  # official CODERED'26 template palette: black, gold, purple, red
    OUT = os.path.join(HERE, "assets_codered")
    os.makedirs(OUT, exist_ok=True)
    LIME = "#ffb534"    # SwiftGrid route -> template gold
    CORAL = "#ff2b36"   # baseline route -> CODERED red
    AMBER = "#ffb534"
    CYAN = "#e3b8ff"    # riders -> light purple
    VIOLET = "#a855f7"
    BG = (0, 0, 0)

with open(ZONE, encoding="utf8") as f:
    Z = json.load(f)
NODES = np.array(Z["nodes"])  # lat, lon
EDGES = Z["edges"]
STORES = Z["stores"]
LAT0 = float(NODES[:, 0].mean())
COSL = np.cos(np.radians(LAT0))

# ---------- graph + shortest paths ----------
ADJ = [[] for _ in range(len(NODES))]
for i, e in enumerate(EDGES):
    t = e["len"] / max(e["kmh"], 5) * 3.6
    ADJ[e["u"]].append((e["v"], t, i))


def nearest_node(lat, lon):
    d = (NODES[:, 0] - lat) ** 2 + ((NODES[:, 1] - lon) * COSL) ** 2
    return int(np.argmin(d))


def shortest_path(a_latlon, b_latlon):
    """Dijkstra by travel time; returns list of [lat,lon] following real road geometry."""
    s, g = nearest_node(*a_latlon), nearest_node(*b_latlon)
    dist = {s: 0.0}
    prev = {}
    pq = [(0.0, s)]
    while pq:
        d, u = heapq.heappop(pq)
        if u == g:
            break
        if d > dist.get(u, 1e18):
            continue
        for v, w, ei in ADJ[u]:
            nd = d + w
            if nd < dist.get(v, 1e18):
                dist[v] = nd
                prev[v] = (u, ei)
                heapq.heappush(pq, (nd, v))
    pts = []
    v = g
    while v != s and v in prev:
        u, ei = prev[v]
        c = EDGES[ei]["c"]
        # edge geometry oriented u->v
        seg = c if np.allclose(c[0], NODES[u], atol=1e-4) else c[::-1]
        pts = seg[1:] + pts if pts else seg[:]
        v = u
    if not pts:
        return [list(a_latlon), list(b_latlon)]
    return [list(NODES[s])] + pts


# ---------- projection ----------
def make_view(center, width_km, w, h):
    lat_c, lon_c = center
    width_deg_x = width_km / 111.32  # in "equal-area" degrees (lon*cos)
    half_w = width_deg_x / 2
    half_h = half_w * h / w
    cx = lon_c * COSL
    return (cx - half_w, cx + half_w, lat_c - half_h, lat_c + half_h)


def xy(latlon_list):
    a = np.asarray(latlon_list)
    return np.column_stack([a[:, 1] * COSL, a[:, 0]])


def to_px(lat, lon, view, w, h):
    x0, x1, y0, y1 = view
    x = (lon * COSL - x0) / (x1 - x0) * w
    y = (1 - (lat - y0) / (y1 - y0)) * h
    return x, y


ROAD_STYLE = {
    # hw: (color, linewidth_pt, z)
    "trunk": ("#fff4d6", 2.4, 5),
    "trunk_link": ("#fff4d6", 1.6, 5),
    "primary": ("#ffe2a0", 2.1, 5),
    "primary_link": ("#ffe2a0", 1.4, 5),
    "secondary": ("#ffc964", 1.6, 4),
    "secondary_link": ("#ffc964", 1.1, 4),
    "tertiary": ("#5f86d6", 1.0, 3),
    "tertiary_link": ("#5f86d6", 0.8, 3),
}
RES_STYLE = ("#22396e", 0.55, 2)
if THEME == "codered":
    ROAD_STYLE = {
        "trunk": ("#f3e8ff", 2.4, 5), "trunk_link": ("#f3e8ff", 1.6, 5),
        "primary": ("#d8b4fe", 2.1, 5), "primary_link": ("#d8b4fe", 1.4, 5),
        "secondary": ("#a855f7", 1.6, 4), "secondary_link": ("#a855f7", 1.1, 4),
        "tertiary": ("#6b2fa8", 1.0, 3), "tertiary_link": ("#6b2fa8", 0.8, 3),
    }
    RES_STYLE = ("#2a1340", 0.55, 2)


def _bloom(img, radii=((3, 0.9), (10, 0.8), (28, 0.7), (70, 0.5))):
    base = np.asarray(img).astype(np.float32) / 255.0
    acc = base.copy()
    for r, wgt in radii:
        b = np.asarray(img.filter(ImageFilter.GaussianBlur(r))).astype(np.float32) / 255.0
        acc += b * wgt
    # soft tone map
    acc = 1 - np.exp(-acc * 1.25)
    return Image.fromarray(np.clip(acc * 255, 0, 255).astype(np.uint8))


def render(w, h, center, width_km, routes=(), riders=0, road_gain=1.0, seed=7,
           customers=(), store_glow=True):
    """Return (PIL RGB image, view). routes: list of (latlon path, color, lw)."""
    view = make_view(center, width_km, w, h)
    dpi = 200
    fig = plt.figure(figsize=(w / dpi, h / dpi), dpi=dpi, facecolor="black")
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set_facecolor("black")
    ax.set_xlim(view[0], view[1])
    ax.set_ylim(view[2], view[3])
    ax.axis("off")
    scale = w / 2400.0
    groups = {}
    for e in EDGES:
        if e["u"] > e["v"]:
            continue
        st = ROAD_STYLE.get(e["hw"], RES_STYLE)
        groups.setdefault(st, []).append(xy(e["c"]))
    for (col, lw, z), segs in sorted(groups.items(), key=lambda kv: kv[0][2]):
        lc = LineCollection(segs, colors=col, linewidths=lw * scale * 1.6 * road_gain,
                            alpha=0.95, zorder=z, capstyle="round")
        ax.add_collection(lc)
    for path, col, lw in routes:
        p = xy(path)
        ax.plot(p[:, 0], p[:, 1], color=col, lw=lw * scale * 1.6, zorder=10,
                solid_capstyle="round", solid_joinstyle="round")
    rng = np.random.default_rng(seed)
    if riders:
        idx = rng.choice(len(NODES), riders, replace=False)
        p = xy(NODES[idx])
        ax.scatter(p[:, 0], p[:, 1], s=26 * scale * 2, c=CYAN, zorder=11, linewidths=0)
    for c in customers:
        p = xy([c])
        ax.scatter(p[:, 0], p[:, 1], s=60 * scale * 2, c="white", zorder=12, linewidths=0)
    if store_glow:
        for s in STORES:
            p = xy([[s["lat"], s["lon"]]])
            ax.scatter(p[:, 0], p[:, 1], s=900 * scale * 2, c=AMBER, alpha=0.35, zorder=12, linewidths=0)
            ax.scatter(p[:, 0], p[:, 1], s=260 * scale * 2, c="#fff3c4", zorder=13, linewidths=0)
    fig.canvas.draw()
    arr = np.asarray(fig.canvas.buffer_rgba())[:, :, :3].copy()
    plt.close(fig)
    img = Image.fromarray(arr).resize((w, h), Image.LANCZOS)
    img = _bloom(img)
    # lift black to the navy bg with a vignette
    base = Image.new("RGB", (w, h), BG)
    img = ImageChops.add(base, img)
    return img, view


def font(name, size, weight=None):
    if THEME == "codered" and "Inter" in name:
        return ImageFont.truetype("C:/Windows/Fonts/arialbd.ttf", size)
    f = ImageFont.truetype(os.path.join(FONTS, name), size)
    if weight:
        try:
            f.set_variation_by_axes([weight] if "Inter" not in name else [14, weight])
        except Exception:
            pass
    return f


def pin_label(img, view, lat, lon, text, color=AMBER, dx=26, dy=-26, size=34, sub=None,
              sub_color=None):
    d = ImageDraw.Draw(img, "RGBA")
    w, h = img.size
    x, y = to_px(lat, lon, view, w, h)
    f = font("Inter[opsz,wght].ttf", size, 700)
    fs = font("Inter[opsz,wght].ttf", int(size * 0.8), 600)
    tw = d.textlength(text, font=f)
    sw = d.textlength(sub, font=fs) if sub else 0
    bw = max(tw, sw) + size * 0.9
    bh = size * (2.45 if sub else 1.45)
    bx = x + dx if dx >= 0 else x + dx - bw
    by = y + dy - bh / 2
    d.line([(x, y), (bx if dx >= 0 else bx + bw, by + bh / 2)], fill=color + "cc", width=3)
    d.rounded_rectangle([bx, by, bx + bw, by + bh], radius=size * 0.4, fill=(0, 0, 0, 215) if THEME == "codered" else (8, 12, 24, 215),
                        outline=color, width=3)
    d.text((bx + size * 0.45, by + size * 0.22), text, font=f, fill="white")
    if sub:
        d.text((bx + size * 0.45, by + size * 1.25), sub, font=fs, fill=sub_color or color)


def vignette(img, strength=0.55, left_dark=0.0):
    w, h = img.size
    yy, xx = np.mgrid[0:h, 0:w]
    r = np.sqrt(((xx - w / 2) / (w / 2)) ** 2 + ((yy - h / 2) / (h / 2)) ** 2)
    m = np.clip(1 - strength * np.clip(r - 0.35, 0, None), 0, 1)
    if left_dark:
        m *= np.clip(0.15 + (xx / w) / left_dark, 0, 1)
    a = np.asarray(img).astype(np.float32)
    bg = np.array(BG, np.float32)
    out = bg + (a - bg) * m[..., None]
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))


# ---------- demo routes ----------
S = {s["id"]: (s["lat"], s["lon"]) for s in STORES}
CUSTOMERS = [
    (12.9420, 77.6200),  # story customer: S1 1.1 km by road (busy), S4 2.0 km (idle)
    (12.9205, 77.6330),
    (12.9330, 77.6420),
    (12.9050, 77.6300),
    (12.9420, 77.6180),
    (12.9120, 77.6530),
]
AB = [  # (customer, baseline store, swiftgrid store)
    (CUSTOMERS[0], "S1", "S4"),
    (CUSTOMERS[1], "S1", "S2"),
    (CUSTOMERS[2], "S4", "S2"),
    (CUSTOMERS[3], "S3", "S2"),
    (CUSTOMERS[4], "S1", "S4"),
    (CUSTOMERS[5], "S2", "S2"),
]


def main():
    global CUSTOMERS
    CUSTOMERS = [tuple(NODES[nearest_node(*c)]) for c in CUSTOMERS]
    routes = []
    for (c0, a, b), c in zip(AB, CUSTOMERS):
        if a != b:
            routes.append((shortest_path(S[a], c), CORAL, 2.2))
        routes.append((shortest_path(S[b], c), LIME, 2.6))
    center = (float(NODES[:, 0].mean()), float(NODES[:, 1].mean()))

    # 1) full background
    img, view = render(2400, 1350, center, 9.6, routes=routes, riders=40,
                       customers=CUSTOMERS)
    img.save(os.path.join(OUT, "map_bg_clean.png"))
    lab = img.copy()
    for s in STORES:
        pin_label(lab, view, s["lat"], s["lon"], f'{s["id"]} · {s["name"]}', size=30)
    lab.save(os.path.join(OUT, "map_bg.png"))

    # 2) perspective cover
    pflat, pview = render(2000, 2000, center, 5.7, routes=routes, riders=40, customers=CUSTOMERS)
    persp = perspective(pflat, pview)
    persp.save(os.path.join(OUT, "map_persp.png"))

    # 3) story crop: customer near S1 (busy) vs S4 (idle)
    c = CUSTOMERS[0]
    r_base = shortest_path(S["S1"], c)
    r_sg = shortest_path(S["S4"], c)
    sc = (12.9385, 77.6240)
    st, sview = render(1600, 1000, sc, 2.9, routes=[(r_base, CORAL, 4.5), (r_sg, LIME, 5)],
                       riders=0, customers=[c], road_gain=1.25)
    pin_label(st, sview, *S["S1"], "S1 · nearest · 1.1 km", color=CORAL, dx=40, dy=110, size=40,
              sub="queue: 14 baskets", sub_color=CORAL)
    pin_label(st, sview, *S["S4"], "S4 · 2.0 km", color=LIME, dx=-40, dy=110, size=40,
              sub="queue: 1 basket", sub_color=LIME)
    pin_label(st, sview, *c, "Customer", color="#ffffff", dx=50, dy=-40, size=36)
    st.save(os.path.join(OUT, "map_story.png"))

    # 4) square side panel (whole zone)
    sq, qview = render(1400, 1400, center, 6.2, routes=routes, riders=40, customers=CUSTOMERS)
    for s in STORES:
        pin_label(sq, qview, s["lat"], s["lon"], s["id"], size=34, dx=22, dy=-22)
    sq.save(os.path.join(OUT, "map_square.png"))
    # 5) dimmed texture background for content slides
    a = np.asarray(img).astype(np.float32)
    bg = np.array(BG, np.float32)
    dim = bg + (a - bg) * 0.16
    Image.fromarray(np.clip(dim, 0, 255).astype(np.uint8)).save(os.path.join(OUT, "bg_dim.png"))
    print("maps written to", OUT)


def homography(src, dst):
    A = []
    for (x, y), (u, v) in zip(src, dst):
        A.append([x, y, 1, 0, 0, 0, -u * x, -u * y, -u])
        A.append([0, 0, 0, x, y, 1, -v * x, -v * y, -v])
    _, _, vt = np.linalg.svd(np.array(A, float))
    Hm = vt[-1].reshape(3, 3)
    return Hm / Hm[2, 2]


def perspective(flat, view):
    """Tilt the flat map like a 3D city plane receding toward a horizon."""
    W, H = 2400, 1350
    big = flat.resize((int(flat.width * 1.0), int(flat.height * 1.0)))
    fw, fh = big.size
    # where the flat image corners land on the output (trapezoid)
    dst = [(W * 0.47, H * 0.27), (W * 0.99, H * 0.27), (W * 1.30, H * 1.25), (W * 0.20, H * 1.25)]
    src = [(0, 0), (fw, 0), (fw, fh), (0, fh)]
    Hout2in = homography(dst, src)
    coeffs = (Hout2in / Hout2in[2, 2]).flatten()[:8]
    out = big.transform((W, H), Image.PERSPECTIVE, tuple(coeffs), Image.BICUBIC,
                        fillcolor=BG)
    a = np.asarray(out).astype(np.float32)
    yy = np.mgrid[0:H, 0:W][0] / H
    fade = np.clip((yy - 0.28) / 0.30, 0, 1) ** 1.4  # fade into the horizon
    bg = np.array(BG, np.float32)
    a = bg + (a - bg) * fade[..., None]
    out = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    # horizon haze
    haze = Image.new("RGB", (W, H), BG)
    hd = ImageDraw.Draw(haze)
    hd.ellipse([W * 0.25, H * 0.22, W * 1.05, H * 0.42], fill=(40, 30, 70))
    haze = haze.filter(ImageFilter.GaussianBlur(90))
    out = ImageChops.add(out, ImageChops.subtract(haze, Image.new("RGB", (W, H), BG)))
    # vertical light beams for stores
    Hin2out = np.linalg.inv(Hout2in)
    d = ImageDraw.Draw(out, "RGBA")
    beams = Image.new("RGB", (W, H), (0, 0, 0))
    bd = ImageDraw.Draw(beams)
    pts = []
    for s in STORES:
        x, y = to_px(s["lat"], s["lon"], view, fw, fh)
        p = Hin2out @ np.array([x, y, 1.0])
        ox, oy = p[0] / p[2], p[1] / p[2]
        sz = 0.6 + 0.8 * (oy / H)
        pts.append((ox, oy, sz, s))
        bd.rectangle([ox - 5 * sz, oy - 260 * sz, ox + 5 * sz, oy], fill=(255, 197, 61))
        bd.ellipse([ox - 40 * sz, oy - 14 * sz, ox + 40 * sz, oy + 14 * sz], fill=(255, 197, 61))
    beams = _bloom(beams.filter(ImageFilter.GaussianBlur(2)), radii=((6, 1.0), (24, 0.8), (60, 0.5)))
    out = ImageChops.screen(out, beams)
    d = ImageDraw.Draw(out, "RGBA")
    f = font("Inter[opsz,wght].ttf", 30, 700)
    for ox, oy, sz, s in pts:
        if not (0 < ox < W - 40 and 0 < oy < H):
            continue
        d.ellipse([ox - 11 * sz, oy - 11 * sz, ox + 11 * sz, oy + 11 * sz], fill="#fff6d8")
        t = f'{s["id"]} · {s["name"]}'
        tw = d.textlength(t, font=f)
        tx, ty = ox - tw / 2, oy - 300 * sz - 30
        tx = min(max(tx, 20), W - tw - 30)
        d.rounded_rectangle([tx - 16, ty - 8, tx + tw + 16, ty + 42], radius=20,
                            fill=(8, 12, 24, 210), outline=AMBER, width=2)
        d.text((tx, ty - 2), t, font=f, fill="white")
    return out


if __name__ == "__main__":
    main()
