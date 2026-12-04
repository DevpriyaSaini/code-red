"""Render headline / stat / handwritten-note text as transparent PNGs (2x+ crisp).

Fonts live in deck_src/fonts (Google Fonts, OFL). Every function returns
(png_path, width_in, height_in) so the deck builder can place it at true size.
"""
import hashlib
import math
import os

from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
FONTS = os.path.join(HERE, "fonts")
CACHE = os.path.join(HERE, "assets", "text")
os.makedirs(CACHE, exist_ok=True)

PPI = 300  # pixels per inch of the generated PNGs (about 2x a 150 dpi export)

UNBOUNDED = "Unbounded[wght].ttf"
INTER = "Inter[opsz,wght].ttf"
CAVEAT = "CaveatBrush-Regular.ttf"
PLAYFAIR = "PlayfairDisplay[wght].ttf"
MONO = "JetBrainsMono[wght].ttf"


def _font(name, px, weight=None):
    f = ImageFont.truetype(os.path.join(FONTS, name), int(px))
    if weight is not None:
        axes = f.get_variation_axes()
        vals = []
        for a in axes:
            nm = a["name"].decode() if isinstance(a["name"], bytes) else a["name"]
            vals.append(weight if nm.lower().startswith("weight") else a["default"])
        f.set_variation_by_axes(vals)
    return f


def _key(*parts):
    return hashlib.md5(repr(parts).encode()).hexdigest()[:12]


def rich_text(runs, size_pt, font=UNBOUNDED, weight=900, max_width_in=8.0,
              line_height=1.08, tracking=-0.02, name=None):
    """runs: [(text, '#rrggbb'), ...]. Words wrap across runs. Returns (path, w_in, h_in)."""
    px = size_pt / 72.0 * PPI
    f = _font(font, px, weight)
    max_w = max_width_in * PPI
    space = f.getlength(" ")
    track = tracking * px

    def wlen(w):
        return f.getlength(w) + track * max(len(w) - 1, 0)

    # tokens: (word, color, newline_before)
    tokens = []
    for text, color in runs:
        parts = text.split("\n")
        for pi, part in enumerate(parts):
            for wi, w in enumerate(part.split(" ")):
                if w == "":
                    continue
                tokens.append([w, color, pi > 0 and wi == 0])
    lines, cur, cur_w = [], [], 0.0
    for w, c, nl in tokens:
        ww = wlen(w)
        if cur and (nl or cur_w + space + ww > max_w):
            lines.append(cur)
            cur, cur_w = [], 0.0
        cur.append((w, c, ww))
        cur_w += (space if len(cur) > 1 else 0) + ww
    if cur:
        lines.append(cur)
    asc, desc = f.getmetrics()
    lh = px * line_height
    width = max(sum(t[2] for t in ln) + space * (len(ln) - 1) for ln in lines)
    height = lh * (len(lines) - 1) + asc + desc
    pad = int(px * 0.08)
    img = Image.new("RGBA", (int(width + 2 * pad), int(height + 2 * pad)), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    y = pad
    for ln in lines:
        x = pad
        for w, c, ww in ln:
            if track:
                for ch in w:
                    d.text((x, y), ch, font=f, fill=c)
                    x += f.getlength(ch) + track
                x -= track
            else:
                d.text((x, y), w, font=f, fill=c)
                x += ww
            x += space
        y += lh
    bbox = img.getbbox()
    if bbox:
        img = img.crop((0, max(bbox[1] - pad, 0), img.width, min(bbox[3] + pad, img.height)))
    path = os.path.join(CACHE, (name or "t") + "_" + _key(runs, size_pt, font, weight, max_width_in) + ".png")
    img.save(path)
    return path, img.width / PPI, img.height / PPI


def _bezier(p0, p1, p2, n=40):
    pts = []
    for i in range(n + 1):
        t = i / n
        x = (1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t ** 2 * p2[0]
        y = (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t ** 2 * p2[1]
        pts.append((x, y))
    return pts


def note(text, color="#ffc53d", size_pt=20, arrow=None, arrow_len_in=0.7, rotate=-3,
         name="note", max_width_in=4.0):
    """Handwritten Caveat Brush annotation with an optional hand-drawn arrow.

    arrow: None | 'right' | 'left' | 'down' | 'up' | 'down-right' | 'down-left' | 'up-right' | 'up-left'
    """
    px = size_pt / 72.0 * PPI
    f = _font(CAVEAT, px)
    # wrap
    words, lines, cur = text.split(" "), [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if f.getlength(t) > max_width_in * PPI and cur:
            lines.append(cur)
            cur = w
        else:
            cur = t
    lines.append(cur)
    tw = max(f.getlength(l) for l in lines)
    lh = px * 1.0
    th = lh * len(lines) + px * 0.25
    L = arrow_len_in * PPI
    pad = px * 0.5
    W = int(tw + 2 * pad + (L if arrow in ("right", "left", "down-right", "up-right", "down-left", "up-left") else 0))
    H = int(th + 2 * pad + (L if arrow in ("down", "up", "down-right", "down-left", "up-right", "up-left") else 0))
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    ox = pad + (L if arrow in ("left", "down-left", "up-left") else 0)
    oy = pad + (L if arrow in ("up", "up-right", "up-left") else 0)
    for i, l in enumerate(lines):
        d.text((ox, oy + i * lh), l, font=f, fill=color)
    lw = max(3, int(px * 0.075))
    cx_text_mid = oy + th / 2
    if arrow:
        if arrow == "right":
            p0 = (ox + tw + px * 0.15, cx_text_mid)
            p2 = (W - pad * 0.4, cx_text_mid + px * 0.1)
            p1 = ((p0[0] + p2[0]) / 2, cx_text_mid - px * 0.5)
        elif arrow == "left":
            p0 = (ox - px * 0.15, cx_text_mid)
            p2 = (pad * 0.4, cx_text_mid + px * 0.1)
            p1 = ((p0[0] + p2[0]) / 2, cx_text_mid - px * 0.5)
        elif arrow == "down":
            p0 = (ox + tw * 0.5, oy + th)
            p2 = (ox + tw * 0.4, H - pad * 0.4)
            p1 = (ox + tw * 0.62, (p0[1] + p2[1]) / 2)
        elif arrow == "up":
            p0 = (ox + tw * 0.5, oy - px * 0.05)
            p2 = (ox + tw * 0.4, pad * 0.4)
            p1 = (ox + tw * 0.62, (p0[1] + p2[1]) / 2)
        elif arrow == "down-right":
            p0 = (ox + tw * 0.85, oy + th)
            p2 = (W - pad * 0.5, H - pad * 0.5)
            p1 = (ox + tw * 0.9, H - pad * 0.6)
        elif arrow == "down-left":
            p0 = (ox + tw * 0.15, oy + th)
            p2 = (pad * 0.5, H - pad * 0.5)
            p1 = (ox + tw * 0.1, H - pad * 0.6)
        elif arrow == "up-right":
            p0 = (ox + tw * 0.85, oy)
            p2 = (W - pad * 0.5, pad * 0.5)
            p1 = (ox + tw * 0.9, pad * 0.6)
        else:  # up-left
            p0 = (ox + tw * 0.15, oy)
            p2 = (pad * 0.5, pad * 0.5)
            p1 = (ox + tw * 0.1, pad * 0.6)
        pts = _bezier(p0, p1, p2)
        d.line(pts, fill=color, width=lw, joint="curve")
        # arrow head from the last segment direction
        (xa, ya), (xb, yb) = pts[-4], pts[-1]
        ang = math.atan2(yb - ya, xb - xa)
        hl = px * 0.42
        for s in (+1, -1):
            a = ang + math.pi - s * 0.5
            d.line([(xb, yb), (xb + hl * math.cos(a), yb + hl * math.sin(a))], fill=color, width=lw)
    if rotate:
        img = img.rotate(rotate, resample=Image.BICUBIC, expand=True)
    bbox = img.getbbox()
    img = img.crop(bbox)
    path = os.path.join(CACHE, name + "_" + _key(text, color, size_pt, arrow, arrow_len_in, rotate) + ".png")
    img.save(path)
    return path, img.width / PPI, img.height / PPI


def codered_mark(size_pt=14, color="#e8202a", name="codered"):
    return rich_text([("CODERED’26", color)], size_pt, font=PLAYFAIR, weight=900,
                     max_width_in=20, tracking=0.0, name=name)
