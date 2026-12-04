"""Build the CODERED'26 Round 1 deck (6 slides, 16:9) for SwiftGrid.

    python render_maps.py      # once (or when zone.json changes): glowing map PNGs
    python build_deck.py       # writes ../CODERED26_SwiftGrid_Round1.pptx
    powershell -File export_pdf.ps1   # PDF + PNG previews via PowerPoint

App screenshots: drop PNGs into deck_src/screens/ and set SCREENSHOTS below
(or pass --shot2 path --shot5 path). Slot 2 = the map panel on slide 2,
slot 5 = the KPI panel in the A/B proof loop on slide 5. Images are
cover-fitted into the slot, so any aspect ratio works.
"""
import argparse
import os

from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE, MSO_CONNECTOR
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.dml import MSO_LINE
from pptx.oxml.ns import qn
from lxml import etree
from PIL import Image

import text_render as TR

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, "assets")
OUT = os.path.join(HERE, "..", "CODERED26_SwiftGrid_Round1.pptx")

# ---------- screenshot slots (fill later) ----------
SCREENSHOTS = {
    2: None,  # e.g. os.path.join(HERE, "screens", "dashboard_map.png")
    5: None,  # e.g. os.path.join(HERE, "screens", "kpi_panel.png")
}

TEAM_NAME = "[Team Name]"
TEAM_LEADER = "[Team Leader]"

# ---------- design tokens ----------
BG = "05070d"
PANEL = "0b1020"
LIME = "c8ff3d"
CYAN = "38e1ff"
VIOLET = "9b7bff"
AMBER = "ffc53d"
CORAL = "ff4d6d"
RED = "e8202a"
WHITE = "ffffff"
BODY = "c9d1e6"
MUTED = "8b97b8"
BODY_FONT = "Arial"
MONO_FONT = "Consolas"

SW, SH = 13.333, 7.5
TOTAL = 6


def rgb(h):
    return RGBColor.from_string(h.upper())


# ---------- low-level helpers ----------
def _alpha(fill_el, alpha):
    clr = fill_el.find(qn("a:srgbClr"))
    for a in clr.findall(qn("a:alpha")):
        clr.remove(a)
    el = etree.SubElement(clr, qn("a:alpha"))
    el.set("val", str(int(alpha * 100000)))


def _glow(shape, color, rad_pt=6, alpha=0.35):
    spPr = shape._element.spPr
    eff = spPr.find(qn("a:effectLst"))
    if eff is None:
        eff = etree.SubElement(spPr, qn("a:effectLst"))
    g = etree.SubElement(eff, qn("a:glow"))
    g.set("rad", str(int(Pt(rad_pt))))
    c = etree.SubElement(g, qn("a:srgbClr"))
    c.set("val", color.upper())
    a = etree.SubElement(c, qn("a:alpha"))
    a.set("val", str(int(alpha * 100000)))


def box(slide, x, y, w, h, fill=PANEL, fill_alpha=0.82, line=None, line_w=1.0,
        radius=0.12, glow=None, shape=MSO_SHAPE.ROUNDED_RECTANGLE, dash=False):
    s = slide.shapes.add_shape(shape, Inches(x), Inches(y), Inches(w), Inches(h))
    if shape == MSO_SHAPE.ROUNDED_RECTANGLE:
        s.adjustments[0] = min(0.5, radius / min(w, h))
    if fill is None:
        s.fill.background()
    else:
        s.fill.solid()
        s.fill.fore_color.rgb = rgb(fill)
        if fill_alpha < 1:
            _alpha(s.fill._xPr.find(qn("a:solidFill")), fill_alpha)
    if line is None:
        s.line.fill.background()
    else:
        s.line.color.rgb = rgb(line)
        s.line.width = Pt(line_w)
        if dash:
            s.line.dash_style = MSO_LINE.DASH
    if glow:
        _glow(s, glow, rad_pt=5, alpha=0.30)
    s.shadow.inherit = False
    s.text_frame.text = ""
    return s


def card(slide, x, y, w, h, color, glow=True, fill_alpha=0.80):
    return box(slide, x, y, w, h, line=color, line_w=1.0, glow=color if glow else None,
               fill_alpha=fill_alpha)


def R(text, size=10, color=BODY, bold=False, font=BODY_FONT, spc=None, italic=False):
    return dict(text=text, size=size, color=color, bold=bold, font=font, spc=spc, italic=italic)


def text(slide, x, y, w, h, paras, anchor="top", align="left", fill=None, margin=0.0):
    """paras: list of paragraphs; paragraph = list of R() runs or dict(runs=[...], after=pt, line=1.0)."""
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.auto_size = None
    for side in ("left", "right", "top", "bottom"):
        setattr(tf, f"margin_{side}", Inches(margin))
    tf.vertical_anchor = {"top": MSO_ANCHOR.TOP, "middle": MSO_ANCHOR.MIDDLE,
                          "bottom": MSO_ANCHOR.BOTTOM}[anchor]
    if fill:
        tb.fill.solid()
        tb.fill.fore_color.rgb = rgb(fill)
    first = True
    for p in paras:
        if isinstance(p, list):
            p = dict(runs=p)
        para = tf.paragraphs[0] if first else tf.add_paragraph()
        first = False
        para.alignment = {"left": PP_ALIGN.LEFT, "center": PP_ALIGN.CENTER,
                          "right": PP_ALIGN.RIGHT}[p.get("align", align)]
        if p.get("after") is not None:
            para.space_after = Pt(p["after"])
        if p.get("before") is not None:
            para.space_before = Pt(p["before"])
        para.line_spacing = p.get("line", 1.0)
        for r in p["runs"]:
            run = para.add_run()
            run.text = r["text"]
            f = run.font
            f.size = Pt(r["size"])
            f.bold = r["bold"]
            f.italic = r["italic"]
            f.name = r["font"]
            f.color.rgb = rgb(r["color"])
            if r["spc"]:
                run._r.get_or_add_rPr().set("spc", str(int(r["spc"])))
    return tb


def png(slide, path, x, y, w=None, h=None, alt=None):
    if w is None and h is None:
        im = Image.open(path)
        w = im.width / TR.PPI
    pic = slide.shapes.add_picture(path, Inches(x), Inches(y),
                                   Inches(w) if w else None, Inches(h) if h else None)
    if alt:
        pic._element.nvPicPr.cNvPr.set("descr", alt)
    return pic


def cover_image(slide, path, x, y, w, h, alt=None):
    """Place an image cover-fitted (center-cropped) into the box."""
    im = Image.open(path)
    ir = im.width / im.height
    br = w / h
    pic = slide.shapes.add_picture(path, Inches(x), Inches(y), Inches(w), Inches(h))
    if ir > br:  # too wide -> crop left/right
        c = (1 - br / ir) / 2
        pic.crop_left = c
        pic.crop_right = c
    else:
        c = (1 - ir / br) / 2
        pic.crop_top = c
        pic.crop_bottom = c
    if alt:
        pic._element.nvPicPr.cNvPr.set("descr", alt)
    return pic


def arrow(slide, x1, y1, x2, y2, color=MUTED, width=1.25, head=True, dash=False, tail=False):
    c = slide.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x1), Inches(y1), Inches(x2), Inches(y2))
    c.line.color.rgb = rgb(color)
    c.line.width = Pt(width)
    if dash:
        c.line.dash_style = MSO_LINE.DASH
    ln = c.line._get_or_add_ln()
    if head:
        te = etree.SubElement(ln, qn("a:tailEnd"))
        te.set("type", "triangle"); te.set("w", "med"); te.set("len", "med")
    if tail:
        he = etree.SubElement(ln, qn("a:headEnd"))
        he.set("type", "triangle"); he.set("w", "med"); he.set("len", "med")
    return c


def pill(slide, x, y, label, color, size=7, h=0.22, filled=False):
    w = len(label) * (size * 0.0083 + 0.0139) + 0.2
    s = box(slide, x, y, w, h, fill=color, fill_alpha=1.0 if filled else 0.14, line=color,
            line_w=0.75, radius=h / 2)
    tf = s.text_frame
    tf.margin_left = tf.margin_right = Inches(0.02)
    tf.margin_top = tf.margin_bottom = Inches(0)
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    tf.word_wrap = False
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    r = p.add_run()
    r.text = label
    r.font.size = Pt(size)
    r.font.bold = True
    r.font.name = BODY_FONT
    r.font.color.rgb = rgb(BG if filled else color)
    r._r.get_or_add_rPr().set("spc", "100")
    return w


def tech_pills(slide, x, y, max_w, labels, color, size=8, h=0.25, gap=0.07):
    cx, cy = x, y
    for lb in labels:
        w = len(lb) * size * 0.0082 + 0.2
        if cx + w > x + max_w:
            cx = x
            cy += h + gap
        s = box(slide, cx, cy, w, h, fill=color, fill_alpha=0.10, line=color, line_w=0.75, radius=h / 2)
        tf = s.text_frame
        tf.margin_left = tf.margin_right = Inches(0.02)
        tf.margin_top = tf.margin_bottom = Inches(0)
        tf.vertical_anchor = MSO_ANCHOR.MIDDLE
        tf.word_wrap = False
        p = tf.paragraphs[0]
        p.alignment = PP_ALIGN.CENTER
        r = p.add_run()
        r.text = lb
        r.font.size = Pt(size)
        r.font.bold = True
        r.font.name = BODY_FONT
        r.font.color.rgb = rgb(WHITE)
        cx += w + gap
    return cy + h


def kicker(slide, left, right, x=0.5, y=0.36):
    text(slide, x, y, 12.3, 0.25, [[R(left + "  ·  ", 9, MUTED, True, spc=250),
                                     R(right, 9, AMBER, True, spc=250)]])


def section_label(slide, x, y, label, color, w=4.0):
    box(slide, x, y + 0.055, 0.09, 0.09, fill=color, fill_alpha=1, radius=0.045)
    text(slide, x + 0.17, y, w, 0.22, [[R(label, 8.5, color, True, spc=200)]])


def headline(slide, runs, size=27, x=0.5, y=0.66, max_w=8.0, name="h"):
    p, w, h = TR.rich_text(runs, size, max_width_in=max_w, name=name)
    alt = "".join(t for t, _ in runs)
    png(slide, p, x - 0.03, y, w=w, alt=alt)
    return y + h


def hand(slide, txt, x, y, color="#ffc53d", size=20, arrow_dir=None, arrow_len=0.6, rotate=-3,
         max_w=4.0):
    p, w, h = TR.note(txt, color, size, arrow_dir, arrow_len, rotate, max_width_in=max_w)
    png(slide, p, x, y, w=w, alt=txt)
    return w, h


def background(slide, path=None):
    bg = slide.background
    bg.fill.solid()
    bg.fill.fore_color.rgb = rgb(BG)
    if path:
        slide.shapes.add_picture(path, 0, 0, Inches(SW), Inches(SH))


def footer(slide, n, extra=None):
    text(slide, 0.5, 7.08, 4.5, 0.25, [[R("SWIFTGRID", 8, WHITE, True, spc=250),
                                        R("  ·  " + TEAM_NAME.upper(), 8, MUTED, True, spc=150),
                                        R(f"     {n:02d} / {TOTAL:02d}", 8, AMBER, True, spc=150)]])
    if extra:
        text(slide, 4.2, 7.1, 6.6, 0.25, [[R(extra, 6.5, MUTED)]], align="center")
    p, w, h = TR.codered_mark(15)
    png(slide, p, SW - 0.45 - w, 7.25 - h / 2, w=w, alt="CODERED’26")


def screenshot_slot(slide, slot, x, y, w, h, fallback, alt, border=LIME):
    """Drop-in slot: uses SCREENSHOTS[slot] if set, else the fallback render."""
    path = SCREENSHOTS.get(slot) or fallback
    cover_image(slide, path, x, y, w, h, alt=alt)
    box(slide, x, y, w, h, fill=None, line=border, line_w=1.0, radius=0.08, glow=border)
    return path is not fallback


def left_fade_overlay():
    """RGBA overlay: dark on the left for legible text, transparent on the right."""
    import numpy as np
    path = os.path.join(ASSETS, "s1_overlay.png")
    W, H = 1600, 900
    xx = np.linspace(0, 1, W)[None, :].repeat(H, 0)
    yy = np.linspace(0, 1, H)[:, None].repeat(W, 1)
    a = np.clip((0.66 - xx) / 0.30, 0, 1) ** 1.3 * 0.93
    a = np.maximum(a, np.clip((yy - 0.84) / 0.16, 0, 1) * 0.75)
    rgba = np.zeros((H, W, 4), np.uint8)
    rgba[..., 0], rgba[..., 1], rgba[..., 2] = 5, 7, 13
    rgba[..., 3] = (a * 255).astype(np.uint8)
    Image.fromarray(rgba, "RGBA").save(path)
    return path


# ======================================================================
def slide1(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    background(s, os.path.join(ASSETS, "map_persp.png"))
    # left legibility gradient: stacked translucent panels
    s.shapes.add_picture(left_fade_overlay(), 0, 0, Inches(SW), Inches(SH))
    # official template header strip (logos recreated as text)
    box(s, 0, 0, SW, 0.72, fill=WHITE, fill_alpha=1, radius=0, shape=MSO_SHAPE.RECTANGLE)
    box(s, 0, 0.72, SW, 0.04, fill=RED, fill_alpha=1, radius=0, shape=MSO_SHAPE.RECTANGLE)
    box(s, 0.5, 0.25, 0.22, 0.22, fill=RED, fill_alpha=1, radius=0.03)
    text(s, 0.85, 0.2, 6.5, 0.34, [[R("BMS INSTITUTE OF TECHNOLOGY & MANAGEMENT", 12.5, "0b1020", True, spc=80)]],
         anchor="middle")
    text(s, 7.0, 0.2, 5.83, 0.34, [[R("CODE RED 2026", 12.5, RED, True, spc=80),
                                    R("  ·  E-CELL BMSIT&M", 12.5, "0b1020", True, spc=80)]],
         anchor="middle", align="right")

    p, w, h = TR.rich_text([("CODERED’26", "#e8202a")], 58, font=TR.PLAYFAIR, weight=900,
                           max_width_in=9, tracking=0.0, name="codered_big")
    png(s, p, 0.45, 1.0, w=w, alt="CODERED’26")
    y = 1.0 + h + 0.02
    text(s, 0.5, y, 7, 0.4, [[R("Solution Outline / Objective", 20, WHITE)]])
    y += 0.62
    p, w, h = TR.rich_text([("SwiftGrid", "#ffffff")], 46, max_width_in=8, name="title_swiftgrid")
    png(s, p, 0.46, y, w=w, alt="SwiftGrid")
    y += h + 0.05
    p, w, h = TR.rich_text([("Dispatch on ", "#ffffff"), ("predicted time,", "#ffc53d"),
                            ("not distance.", "#ffffff")], 21, weight=700, max_width_in=5.6,
                           name="pitch")
    png(s, p, 0.47, y, w=w, alt="Dispatch on predicted time, not distance")
    y += h + 0.12
    text(s, 0.5, y, 6.6, 0.75, [[R("A live digital twin and dispatch engine for one Bengaluru zone of dark stores "
                                   "(Koramangala–HSR–BTM). It picks the store and rider together on predicted "
                                   "packing queue, stock and road time, explains every decision, and proves its gains "
                                   "against a nearest-store baseline on the same seeded day.", 10.5, BODY)]])

    cy = 5.3
    card(s, 0.5, cy, 6.9, 1.6, AMBER)
    rows = [("TRACK NAME & IDEA NUMBER", "Track 06 · Startup Track — MyStartupWave · PS 02 HyperSpeed Quick Commerce"),
            ("TEAM NAME", TEAM_NAME),
            ("TEAM LEADER NAME", TEAM_LEADER)]
    for i, (k, v) in enumerate(rows):
        yy = cy + 0.15 + i * 0.47
        text(s, 0.72, yy + 0.04, 2.1, 0.3, [[R(k, 7.5, AMBER, True, spc=150)]])
        text(s, 2.85, yy, 4.45, 0.42, [[R(v, 11.5 if i else 10.5, WHITE, True)]])
        if i < 2:
            box(s, 0.72, yy + 0.43, 6.46, 0.01, fill="ffffff", fill_alpha=0.10, radius=0,
                shape=MSO_SHAPE.RECTANGLE)
    hand(s, "nearest isn't fastest", 7.75, 4.5, "#ffc53d", 22, "up-right", 0.55)
    # legend
    lx, ly = 9.0, 6.55
    box(s, lx - 0.15, ly - 0.06, 4.15, 0.38, fill=BG, fill_alpha=0.78, line="2a3350", radius=0.19)
    for i, (lbl, col) in enumerate([("SwiftGrid route", LIME), ("Baseline route", CORAL),
                                    ("Rider", CYAN), ("Dark store", AMBER)]):
        xx = lx + [0, 1.25, 2.45, 3.1][i]
        box(s, xx, ly + 0.07, 0.12, 0.12, fill=col, fill_alpha=1, radius=0.06)
        text(s, xx + 0.17, ly, 1.2, 0.26, [[R(lbl, 8, BODY, True)]])
    footer(s, 1)


# ======================================================================
def slide2(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    background(s, os.path.join(ASSETS, "bg_dim.png"))
    kicker(s, "IDEA/APPROACH DETAILS", "IDEA / SOLUTION / PROTOTYPE & USE CASES")
    headline(s, [("The nearest store is often the ", "#ffffff"), ("slowest.", "#ffc53d")], 27, max_w=7.7,
             name="h2")
    text(s, 8.75, 0.72, 4.1, 0.95, [
        dict(runs=[R("PROBLEM, IN ONE LINE", 7.5, AMBER, True, spc=200)], after=3),
        [R("Zone ops teams dispatch with distance-only rules that ignore store queues, live stock and "
           "rider position. Rushes and disruptions break the 10-minute promise and raise cost per order.",
           9.5, BODY)]])

    top = 1.86
    # ---- column A: problem
    ax, aw = 0.5, 4.05
    section_label(s, ax, top, "WHAT GOES WRONG", CORAL)
    probs = [("Nearest ≠ fastest", "Proximity is a proxy for speed, not a guarantee. Pick time grows with queue and basket, not distance."),
             ("Queue blindness", "Store A is 1.1 km away with 14 baskets queued; Store B is 2 km away and idle. The rule picks A."),
             ("Rush & disruption", "Rain slows riders, two log off, a SKU stocks out — static rules keep assigning; SLA breaches cascade."),
             ("Riders in the wrong place", "Riders idle where they dropped; the next surge starts elsewhere, so every trip starts empty.")]
    for i, (t, d) in enumerate(probs):
        yy = top + 0.3 + i * 0.56
        text(s, ax, yy, 0.4, 0.3, [[R(f"0{i+1}", 11, CORAL, True, font=MONO_FONT)]])
        text(s, ax + 0.4, yy, aw - 0.4, 0.55, [dict(runs=[R(t, 10, WHITE, True)], after=1),
                                              [R(d, 8.5, BODY)]])
    my = top + 0.3 + 4 * 0.56 + 0.06
    mh = 6.88 - my
    screenshot_slot(s, 2, ax, my, aw, mh, os.path.join(ASSETS, "map_story.png"),
                    "Real OSM roads: nearest store S1 (1.1 km, 14 baskets queued) vs S4 (2.0 km, idle)", border=LIME)
    pill(s, ax + 0.1, my + 0.1, "REAL OSM ROADS · KORAMANGALA", CYAN, size=6.5, filled=False)
    hand(s, "nearest isn't fastest!", ax + 2.25, my + 0.08, "#ffc53d", 16, None, rotate=-4)

    # ---- column B: solution
    bx, bw = 4.75, 3.95
    section_label(s, bx, top, "THE FIX · 1 CORE + 3 LEVERS", LIME)
    cy, ch = top + 0.3, 1.78
    card(s, bx, cy, bw, ch, LIME)
    pill(s, bx + 0.15, cy + 0.14, "CORE", LIME, filled=True)
    text(s, bx + 0.15, cy + 0.42, bw - 0.3, ch - 0.5, [
        dict(runs=[R("Queue-aware joint store + rider dispatch", 11, WHITE, True)], after=3),
        dict(runs=[R("Each (store that can fill the whole basket × eligible rider) pair is scored by ML-predicted time:", 8.5, BODY)], after=3),
        dict(runs=[R("ETA = max(pack-ready, rider-arrival) + handoff + road", 8.5, LIME, True, font=MONO_FONT)], after=3),
        [R("OR-Tools commits the set that minimises predicted lateness, then cost, across all open orders "
           "every few seconds. Stock is reserved atomically.", 8.5, BODY)]])
    levers = [("LEVER 2", CYAN, "Smart order batching", "Same store, same direction, short window → one trip, only if neither order's ETA breaks SLA."),
              ("LEVER 3", VIOLET, "Predictive rider positioning", "LightGBM forecasts the next 15 min of orders per H3 hex; idle riders move before the surge."),
              ("LEVER 4", AMBER, "Disruption & stock-out recovery", "Rain, rider loss or stock-out re-plans unpicked orders; split or substitute instead of cancel.")]
    ly = cy + ch + 0.12
    lh = (6.88 - ly - 0.2) / 3
    for i, (tag, col, t, d) in enumerate(levers):
        yy = ly + i * (lh + 0.1)
        card(s, bx, yy, bw, lh, col)
        pw = pill(s, bx + 0.15, yy + 0.12, tag, col)
        text(s, bx + 0.25 + pw, yy + 0.09, bw - pw - 0.4, 0.28, [[R(t, 10, WHITE, True)]])
        text(s, bx + 0.15, yy + 0.4, bw - 0.3, lh - 0.42, [[R(d, 8.5, BODY)]])

    # ---- column C: use cases
    cx, cw = 8.9, 3.95
    section_label(s, cx, top, "4 LIVE USE CASES · SAME SEED, A vs B", AMBER)
    uses = [("Evening rush · 7–9 pm", "Piles orders on the nearest store; its pack queue explodes.",
             "Spreads load by predicted queue and batches nearby orders."),
            ("Rain starts at 19:30", "Keeps old ETAs, so SLA breaches pile up.",
             "Updates travel times and ETAs, repositions riders, quotes honest ETAs."),
            ("3 riders go offline", "Orders wait for the “first free” rider.",
             "Re-optimises globally; pulls riders from the quieter store."),
            ("Milk stocks out at Store A", "Cancels the item or the whole order.",
             "Splits from Store B or offers a substitute and reserves stock.")]
    uy = top + 0.3
    uh = (6.88 - uy - 3 * 0.1) / 4
    for i, (t, a, b) in enumerate(uses):
        yy = uy + i * (uh + 0.1)
        card(s, cx, yy, cw, uh, "ffffff", glow=False, fill_alpha=0.78)
        s.shapes[-1].line.color.rgb = rgb("2a3350")
        text(s, cx + 0.15, yy + 0.08, cw - 0.3, 0.25, [[R(f"0{i+1}  ", 9.5, AMBER, True, font=MONO_FONT),
                                                       R(t, 10, WHITE, True)]])
        for j, (lab, col, d) in enumerate([("BASELINE", CORAL, a), ("SWIFTGRID", LIME, b)]):
            ry = yy + 0.38 + j * 0.34
            text(s, cx + 0.15, ry + 0.015, 0.85, 0.2, [[R(lab, 7, col, True, spc=120)]])
            text(s, cx + 0.98, ry, cw - 1.1, 0.34, [[R(d, 8.5, BODY if j == 0 else WHITE)]])
    footer(s, 2)


# ======================================================================
def slide3(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    background(s, os.path.join(ASSETS, "bg_dim.png"))
    kicker(s, "IDEA/APPROACH DETAILS", "TECHNOLOGY STACK & DEPENDENCIES / SHOW STOPPERS")
    headline(s, [("Real roads. Real ML. Runs ", "#ffffff"), ("offline.", "#ffc53d")], 27, max_w=8.0, name="h3")
    # stats
    for i, (num, col, lab) in enumerate([("6,848", "#c8ff3d", "OSM ROAD NODES"), ("17,458", "#ffc53d", "ROAD SEGMENTS")]):
        x = 9.05 + i * 1.95
        p, w, h = TR.rich_text([(num, col)], 22, max_width_in=3, name=f"stat3_{i}")
        png(s, p, x, 0.62, w=w, alt=num)
        text(s, x + 0.02, 0.62 + h, 1.9, 0.22, [[R(lab, 7, MUTED, True, spc=150)]])
    text(s, 9.07, 1.36, 3.8, 0.25, [[R("Koramangala–HSR–BTM, from OpenStreetMap (ODbL)", 8, BODY)]])

    top = 1.86
    lx, lw = 0.5, 7.55
    section_label(s, lx, top, "FINAL STACK · DOCKER COMPOSE, 5 SERVICES", LIME, w=6)
    layers = [
        ("Frontend", "web · :3000", CYAN, ["Next.js 14", "TypeScript", "Tailwind", "MapLibre GL", "Recharts", "Socket.IO client"],
         "Live zone map (stores, riders, orders), side-by-side A/B KPIs, scenario controls (rush, rain, rider shortage, stock-out), decision explainer, customer checkout with ETA."),
        ("Backend", "api · :4000", VIOLET, ["Node.js 20", "Express", "TypeScript", "Socket.IO", "Redis pub/sub", "PostgreSQL (pg)"],
         "Run control and order intake; fans out ~5 live frames/s from Redis to the dashboard; run and evaluation history in Postgres."),
        ("Engine", "engine · :8000 · Python", LIME, ["Python 3.11", "FastAPI", "SimPy", "LightGBM", "Google OR-Tools", "Uber H3", "OSMnx + SciPy Dijkstra"],
         "SimPy discrete-event twin owns the clock: seeded demand, pick queues, inventory, rider shifts, disruptions. Runs Baseline and SwiftGrid in lockstep. LightGBM ETA + 15-min demand forecast per H3 hex; OR-Tools global assignment and batching; routing in-engine on the real OSM graph."),
        ("Infra", "5 services", AMBER, ["Docker Compose", "web · api · engine · redis · postgres"],
         "One command: docker compose up. No paid APIs or keys; runs offline on an 8 GB laptop."),
    ]
    heights = [0.98, 0.98, 1.42, 0.98]
    yy = top + 0.3
    for (name, sub, col, pills_, desc), hh in zip(layers, heights):
        card(s, lx, yy, lw, hh, col)
        text(s, lx + 0.18, yy + 0.14, 1.45, 0.3, [[R(name, 12, WHITE, True)]])
        text(s, lx + 0.18, yy + 0.42, 1.45, 0.5, [[R(sub, 8, col, True, font=MONO_FONT)]])
        dw = 5.65 if name != "Infra" else 3.3
        end = tech_pills(s, lx + 1.75, yy + 0.15, 5.72, pills_, col, gap=0.06)
        text(s, lx + 1.75, end + 0.08, dw, hh - (end - yy) - 0.1, [[R(desc, 8.5, BODY)]])
        yy += hh + 0.1
    hand(s, "no API keys · no 429s · no Wi-Fi drama", lx + 5.15, yy - 0.62, "#ffc53d", 14, None,
         rotate=-3, max_w=2.3)

    # risks
    rx, rw = 8.3, 4.55
    section_label(s, rx, top, "SHOWSTOPPERS → MITIGATIONS", CORAL)
    ry0 = top + 0.3
    card(s, rx, ry0, rw, 6.88 - ry0, CORAL, glow=True)
    risks = [
        ("Routing (was OSRM)", "Now in-engine: SciPy/Dijkstra on the OSM graph, store→node trees cached. No OSRM container, no heavy preprocessing, fully offline."),
        ("“ML trained on its own simulator”", "Stochastic sim with noise and heavy tails; train/test on different seeds and days; ML ETA reported against a rule-based ETA."),
        ("< 2 s per decision at 500+ orders", "Rolling-horizon batches, top-k candidate pruning, vectorised ETA inference; p50/p95/max logged every run."),
        ("Dashboard lag from event flood", "Server-side throttling (~5 frames/s), decimated routes, WebGL map layers."),
        ("Map tiles need venue internet", "Roads are drawn from our own zone.json vector data; no tile server, no internet."),
        ("No real company data", "Allowed by the brief. Synthetic, documented assumptions (demand curves, SKU mix, rider speeds) in the repo."),
    ]
    rh = (6.88 - ry0 - 0.16) / len(risks)
    for i, (r, m) in enumerate(risks):
        yy = ry0 + 0.1 + i * rh
        text(s, rx + 0.18, yy, rw - 0.36, rh, [dict(runs=[R(r, 9.5, CORAL if i else LIME, True)], after=4),
                                               [R(m, 8.2, BODY)]])
        if i < len(risks) - 1:
            box(s, rx + 0.18, yy + rh - 0.06, rw - 0.36, 0.008, fill="ffffff", fill_alpha=0.10, radius=0,
                shape=MSO_SHAPE.RECTANGLE)
    pill(s, rx + 1.95, ry0 + 0.1, "NOW IN-ENGINE", LIME, filled=True, size=6.5, h=0.2)
    footer(s, 3)


# ======================================================================
def slide4(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    background(s, os.path.join(ASSETS, "bg_dim.png"))
    kicker(s, "IDEA/APPROACH DETAILS", "NOVELTY / MARKET ANALYSIS / REVENUE MODEL")
    headline(s, [("Every minute is ", "#ffffff"), ("margin.", "#ffc53d")], 30, max_w=8.5, name="h4")
    text(s, 8.75, 0.72, 4.1, 0.9, [
        dict(runs=[R("WHO PAYS", 7.5, AMBER, True, spc=200)], after=3),
        [R("Quick-commerce margins live and die on rider utilisation and cost per order. "
           "SwiftGrid sells measured savings on both.", 9.5, BODY)]])
    stats = [("5,026", "#ffc53d", "dark stores (Blinkit + Instamart + Zepto), May 2026 — up from 3,405"),
             ("~735", "#ffc53d", "dark stores in Bengaluru alone, the largest city market (CLSA)"),
             ("~7M+", "#38e1ff", "quick-commerce orders a day across the top 3 (Datum, Aug 2026)"),
             ("+40%", "#c8ff3d", "projected 2026 market growth to ₹1.08 L cr (Equirus)")]
    tw, gap, ty, th = 2.95, 0.18, 1.9, 0.98
    for i, (n, col, lab) in enumerate(stats):
        x = 0.5 + i * (tw + gap)
        card(s, x, ty, tw, th, col.strip("#"), fill_alpha=0.7)
        p, w, h = TR.rich_text([(n, col)], 24, max_width_in=3, name=f"stat4_{i}")
        png(s, p, x + 0.15, ty + 0.1, w=w, alt=n)
        text(s, x + 0.17, ty + 0.12 + h, tw - 0.3, th - h - 0.15, [[R(lab, 8, BODY)]])
    hand(s, "our test zone is here", 6.1, 1.18, "#ffc53d", 16, "down-left", 0.45, rotate=-2)

    cy, ch, cw, g = 3.05, 3.83, 4.0, 0.175
    cols = [0.5, 0.5 + cw + g, 0.5 + 2 * (cw + g)]
    # novelty
    x = cols[0]
    card(s, x, cy, cw, ch, LIME)
    pill(s, x + 0.15, cy + 0.14, "NOVELTY", LIME, filled=True)
    nov = [("Joint store + rider decision", "scores each (store, rider) pair on ML-predicted pack queue + travel and optimises globally — not store-then-rider by distance."),
           ("Digital twin as a policy lab", "test a batching window, a new store or a rain playbook on a seeded replica before going live."),
           ("Explainable dispatch", "every assignment carries a human-readable reason and its predicted bottleneck stage."),
           ("Recovery, not cancellation", "automatic split orders and substitutes on stock-outs."),
           ("Safety in the objective", "speed cap, breaks and fair rider load are hard rules, not afterthoughts.")]
    text(s, x + 0.15, cy + 0.48, cw - 0.3, ch - 0.55,
         [dict(runs=[R("▸ ", 10, LIME, True), R(a + " — ", 10, WHITE, True), R(b, 9.5, BODY)], after=9) for a, b in nov])
    # market
    x = cols[1]
    card(s, x, cy, cw, ch, CYAN)
    pill(s, x + 0.15, cy + 0.14, "MARKET", CYAN, filled=True)
    mk = [("Size", "~$13 B FY26 GMV, ~120% YoY (Redseer); ₹1.08 L cr in 2026 (Equirus)."),
          ("Competition", "Blinkit ~48%, Instamart ~24%, Zepto ~22%; new: Flipkart Minutes, Amazon Now, BB Now, JioMart."),
          ("Pain", "Instamart and Zepto were loss-making through 2025; margin = rider utilisation and cost per order.")]
    paras = [dict(runs=[R(a + "  ", 8.5, CYAN, True, spc=100), R(b, 9, BODY)], after=6) for a, b in mk]
    paras.append(dict(runs=[R("TARGET CUSTOMERS · BEACHHEAD FIRST", 7.5, AMBER, True, spc=150)], before=6, after=5))
    for i, (a, b) in enumerate([("Challengers & new entrants", "regional grocery, pharmacy, D2C brands launching 10–30 min delivery, with no dispatch science team."),
                                ("3PL & dark-store operators", "run stores for many brands; need utilisation and SLA proof."),
                                ("The big three (later)", "the twin as a planning tool: next store location, rain and festival playbooks.")]):
        paras.append(dict(runs=[R(f"{i+1}  ", 9.5, AMBER, True, font=MONO_FONT), R(a + " — ", 9.5, WHITE, True), R(b, 9, BODY)], after=6))
    text(s, x + 0.15, cy + 0.48, cw - 0.3, ch - 0.55, paras)
    # revenue
    x = cols[2]
    card(s, x, cy, cw, ch, AMBER)
    pill(s, x + 0.15, cy + 0.14, "REVENUE MODEL", AMBER, filled=True)
    rv = [("Dispatch SaaS", "₹8–15k per dark store / month, or ₹0.50–1 per order dispatched — anchored to measured savings in rider cost per order."),
          ("Twin & planning studio", "per-project fee for network what-ifs: new store placement, festival rider headcount."),
          ("Pilot path", "free 4-week shadow mode: SwiftGrid recommends, doesn't act; compared with live dispatch on late-order rate and cost per order → paid.")]
    text(s, x + 0.15, cy + 0.48, cw - 0.3, 2.2,
         [dict(runs=[R(a, 9, WHITE, True)], after=1) if False else
          dict(runs=[R("▸ ", 9.5, AMBER, True), R(a + " — ", 9.5, WHITE, True), R(b, 9, BODY)], after=7) for a, b in rv])
    box(s, x + 0.15, cy + 2.62, cw - 0.3, 0.008, fill="ffffff", fill_alpha=0.12, radius=0, shape=MSO_SHAPE.RECTANGLE)
    p, w, h = TR.rich_text([("≈ ₹60 L ARR", "#ffc53d")], 20, max_width_in=4, name="arr")
    png(s, p, x + 0.13, cy + 2.72, w=w, alt="approx Rs 60 lakh ARR")
    text(s, x + 0.15, cy + 2.78 + h, cw - 0.3, 0.45, [[R("Illustration: 1% of ~5,000 dark stores (50) × ₹10k / month. "
                                                         "A hypothesis to validate in a pilot, not a forecast.", 7.5, MUTED)]])
    footer(s, 4, extra="Sources: CLSA, Datum, Equirus, Redseer (2026). Estimates vary by definition; revenue figures are hypotheses.")


# ======================================================================
def slide5(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    background(s, os.path.join(ASSETS, "bg_dim.png"))
    kicker(s, "IDEA/APPROACH DETAILS", "PROCESS FLOW / BLOCK DIAGRAM")
    headline(s, [("From tap to doorstep in ", "#ffffff"), ("six", "#ffc53d"), (" steps.", "#ffffff")], 27,
             max_w=10, name="h5")

    # ---- order flow
    top = 1.42
    section_label(s, 0.5, top, "HOW AN ORDER FLOWS", CYAN)
    steps = [("ORDER", "Basket + location; checkout ETA quoted instantly", CYAN),
             ("FILTER", "Stores with full stock; eligible riders (shift, break, load)", CYAN),
             ("PREDICT", "LightGBM pick time, rider arrival, road time per pair", VIOLET),
             ("OPTIMISE", "OR-Tools assigns + batches across all open orders", LIME),
             ("EXECUTE", "Reserve stock → pick → pack → ride → deliver", AMBER),
             ("LEARN", "Log actuals and KPIs; retrain the ETA model", LIME)]
    bw, gap, by, bh = 1.83, 0.274, top + 0.3, 1.02
    centers = []
    for i, (t, d, col) in enumerate(steps):
        x = 0.5 + i * (bw + gap)
        card(s, x, by, bw, bh, col)
        c = box(s, x + 0.13, by + 0.13, 0.28, 0.28, fill=col, fill_alpha=1, radius=0.14)
        tf = c.text_frame
        tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
        tf.vertical_anchor = MSO_ANCHOR.MIDDLE
        p = tf.paragraphs[0]; p.alignment = PP_ALIGN.CENTER
        r = p.add_run(); r.text = str(i + 1); r.font.size = Pt(10); r.font.bold = True
        r.font.name = BODY_FONT; r.font.color.rgb = rgb(BG)
        text(s, x + 0.5, by + 0.14, bw - 0.55, 0.28, [[R(t, 10, WHITE, True, spc=80)]])
        text(s, x + 0.13, by + 0.48, bw - 0.24, bh - 0.5, [[R(d, 8, BODY)]])
        centers.append(x + bw / 2)
        if i:
            arrow(s, x - gap + 0.03, by + bh / 2, x - 0.03, by + bh / 2, color=WHITE, width=1.5)
    # loops under the flow
    yb = by + bh
    ly = yb + 0.2
    arrow(s, centers[5], yb, centers[5], ly, LIME, 1.25, head=False, dash=True)
    arrow(s, centers[5], ly, centers[2], ly, LIME, 1.25, head=False, dash=True)
    arrow(s, centers[2], ly, centers[2], yb + 0.01, LIME, 1.25, dash=True)
    text(s, centers[3] - 0.85, ly - 0.11, 1.7, 0.22, [[R("learn → retrain ETA", 7.5, LIME, True)]],
         align="center", fill=BG)
    dy = yb + 0.42
    pw = 0
    px = centers[2] + 0.55
    # disruption pill
    dw = pill(s, px, dy - 0.11, "DISRUPTION: RAIN · RIDER LOSS · STOCK-OUT", CORAL, size=7, filled=True)
    arrow(s, px, dy, centers[1], dy, CORAL, 1.5, head=False)
    arrow(s, centers[1], dy, centers[1], yb + 0.01, CORAL, 1.5)
    text(s, px + dw + 0.12, dy - 0.11, 3.5, 0.24, [[R("re-plans every order not yet picked up", 8, CORAL, True)]])

    # ---- architecture
    ay, ah = 3.62, 6.88 - 3.62
    ax, aw = 0.5, 7.4
    box(s, ax, ay, aw, ah, fill=PANEL, fill_alpha=0.6, line="5a6890", line_w=1, radius=0.12, dash=True)
    section_label(s, ax + 0.2, ay + 0.14, "SYSTEM ARCHITECTURE · DOCKER COMPOSE", VIOLET, w=5)

    def svc(x, y, w, h, name, port, desc, col):
        card(s, x, y, w, h, col)
        text(s, x + 0.12, y + 0.08, w - 0.2, 0.25, [[R(name, 10, WHITE, True), R("  " + port, 8, col, True, font=MONO_FONT)]])
        text(s, x + 0.12, y + 0.34, w - 0.2, h - 0.36, [[R(desc, 7.5, BODY)]])

    r1y, r1h = ay + 0.5, 1.12
    W1, G1 = 1.95, 0.55
    xs = [ax + 0.2, ax + 0.2 + W1 + G1, ax + 0.2 + 2 * (W1 + G1)]
    svc(xs[0], r1y, W1, r1h, "web", "Next.js :3000", "Ops dashboard: live map, store queues, A/B KPIs, scenario buttons, decision explainer. Customer checkout + ETA.", CYAN)
    svc(xs[1], r1y, W1, r1h, "api", "Node/Express :4000", "Run control, order intake, Socket.IO fan-out to rooms, run history.", VIOLET)
    svc(xs[2], r1y, W1, r1h, "engine", "FastAPI :8000", "SimPy twin · Baseline ⟷ SwiftGrid policies · LightGBM · OR-Tools · H3.", LIME)
    arrow(s, xs[0] + W1 + 0.03, r1y + 0.45, xs[1] - 0.03, r1y + 0.45, WHITE, 1.25, tail=True)
    text(s, xs[0] + W1, r1y + 0.08, G1, 0.35, [[R("REST", 6.5, MUTED, True)], [R("+ WS", 6.5, MUTED, True)]], align="center")
    arrow(s, xs[1] + W1 + 0.03, r1y + 0.45, xs[2] - 0.03, r1y + 0.45, WHITE, 1.25)
    text(s, xs[1] + W1, r1y + 0.22, G1, 0.2, [[R("HTTP", 6.5, MUTED, True)]], align="center")

    r2y, r2h = r1y + r1h + 0.42, 0.78
    pg_x, rd_x, osm_x = xs[1] - 0.6, xs[1] + 1.3, xs[2] + 0.55
    pgw, rdw, osw = 1.7, 1.6, 1.6
    svc(pg_x, r2y, pgw, r2h, "postgres", ":5432", "Runs, evaluations, KPI history", AMBER)
    svc(rd_x, r2y, rdw, r2h, "redis", ":6379", "Pub/sub live frames ~5/s", AMBER)
    svc(osm_x, r2y, osw, r2h, "OSM graph", "", "zone.json · 6,848 nodes · 17,458 segments", LIME)
    text(s, ax + 0.2, r2y + 0.05, 1.9, 0.75, [dict(runs=[R("ONE COMMAND", 7, AMBER, True, spc=150)], after=3),
                                             dict(runs=[R("$ docker compose up", 9, WHITE, True, font=MONO_FONT)], after=3),
                                             [R("5 services · offline", 7.5, MUTED)]])
    # api -> postgres
    arrow(s, xs[1] + 0.35, r1y + r1h + 0.03, xs[1] + 0.35, r2y - 0.03, WHITE, 1.1)
    # engine -> redis (publish), redis -> api (psubscribe)
    exr = (xs[2] + rd_x + rdw) / 2
    arrow(s, xs[2] + 0.17, r1y + r1h + 0.03, xs[2] + 0.17, r2y - 0.03, WHITE, 1.1)
    text(s, xs[2] + 0.22, r1y + r1h + 0.08, 0.7, 0.2, [[R("publish", 6.5, MUTED, True)]])
    arrow(s, xs[1] + 1.6, r2y - 0.03, xs[1] + 1.6, r1y + r1h + 0.03, WHITE, 1.1)
    text(s, xs[1] + 0.8, r1y + 0.08 + r1h, 0.7, 0.2, [[R("subscribe", 6.5, MUTED, True)]], align="right")
    arrow(s, xs[2] + 1.35, r1y + r1h + 0.03, xs[2] + 1.35, r2y - 0.03, LIME, 1.1, tail=True)
    text(s, xs[2] + 1.4, r1y + r1h + 0.08, 0.6, 0.2, [[R("Dijkstra", 6.5, MUTED, True)]])

    # ---- A/B proof loop
    px0, pw0 = 8.1, 4.75
    section_label(s, px0, ay, "A/B PROOF LOOP · WHAT JUDGES SEE", LIME, w=4.7)
    sy = ay + 0.3
    card(s, px0, sy, pw0, 0.55, WHITE, glow=False)
    text(s, px0 + 0.15, sy + 0.06, pw0 - 0.3, 0.48, [dict(runs=[R("Seed + scenario", 9.5, WHITE, True)], after=0),
                                                     [R("same orders · rain at 19:30 · 3 riders off · stock-out", 8, BODY)]])
    hw = (pw0 - 0.2) / 2
    ry = sy + 0.83
    for j, (t, d, col) in enumerate([("Run A · Baseline", "nearest store + first free rider", CORAL),
                                     ("Run B · SwiftGrid", "queue-aware joint dispatch", LIME)]):
        x = px0 + j * (hw + 0.2)
        card(s, x, ry, hw, 0.55, col)
        text(s, x + 0.12, ry + 0.06, hw - 0.2, 0.48, [dict(runs=[R(t, 9, WHITE, True)], after=0), [R(d, 7.5, BODY)]])
        arrow(s, x + hw / 2, sy + 0.55 + 0.03, x + hw / 2, ry - 0.03, col, 1.25)
    ky = ry + 0.83
    kh = 6.88 - ky
    for j, col in enumerate([CORAL, LIME]):
        x = px0 + j * (hw + 0.2) + hw / 2
        arrow(s, x, ry + 0.55 + 0.03, x, ky - 0.03, col, 1.25)
    if SCREENSHOTS.get(5):
        screenshot_slot(s, 5, px0, ky, pw0, kh, None, "SwiftGrid live KPI panel", border=LIME)
    else:
        card(s, px0, ky, pw0, kh, LIME)
        text(s, px0 + 0.15, ky + 0.1, pw0 - 0.3, kh - 0.15, [
            dict(runs=[R("KPI PANEL · PASS / FAIL VS THE BRIEF", 7.5, LIME, True, spc=150)], after=3),
            dict(runs=[R("▸ ", 8.5, LIME, True), R("≥15% lower avg delivery time or ≥20% higher on-time", 9.5, WHITE)], after=1),
            dict(runs=[R("▸ ", 8.5, LIME, True), R("cost per order ≤ baseline · p95 decision < 2 s", 9.5, WHITE)], after=1),
            dict(runs=[R("▸ ", 8.5, LIME, True), R("ETA MAE < 2 min · 0 safety violations", 9.5, WHITE)], after=3),
            [R("Reproducible from scenario + seed; judges can re-run it live.", 7.5, MUTED)]])
    footer(s, 5)


# ======================================================================
def slide6(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    background(s, os.path.join(ASSETS, "bg_dim.png"))
    kicker(s, "TEAM DETAILS", "WHO IS BUILDING SWIFTGRID")
    headline(s, [("TEAM ", "#ffffff"), ("DETAILS", "#ffc53d")], 30, max_w=8, name="h6")
    # team name row
    card(s, 0.5, 1.6, 7.8, 0.62, AMBER)
    text(s, 0.7, 1.6, 1.6, 0.62, [[R("TEAM NAME", 8, AMBER, True, spc=200)]], anchor="middle")
    text(s, 2.2, 1.6, 5.9, 0.62, [[R(TEAM_NAME, 15, WHITE, True)]], anchor="middle")
    people = [("TEAM LEADER", AMBER, "[Team Leader Name]"),
              ("MEMBER 1", LIME, "[Member 1 Name]"),
              ("MEMBER 2", CYAN, "[Member 2 Name]"),
              ("MEMBER 3", VIOLET, "[Member 3 Name]")]
    cw, ch, gx, gy = 3.82, 2.2, 0.16, 0.16
    for i, (role, col, nm) in enumerate(people):
        x = 0.5 + (i % 2) * (cw + gx)
        y = 2.42 + (i // 2) * (ch + gy)
        card(s, x, y, cw, ch, col)
        pill(s, x + 0.18, y + 0.17, role, col, filled=(i == 0))
        rows = [("NAME", nm, 14), ("PHONE NUMBER", "[Phone Number]", 11), ("EMAIL ID", "[Email ID]", 11)]
        for j, (k, v, sz) in enumerate(rows):
            yy = y + 0.55 + j * 0.53
            text(s, x + 0.18, yy, cw - 0.36, 0.2, [[R(k, 7, MUTED, True, spc=150)]])
            text(s, x + 0.18, yy + 0.17, cw - 0.36, 0.32, [[R(v, sz, WHITE, True)]])
    # right visual
    mx, my, mw = 8.6, 1.6, 4.25
    cover_image(s, os.path.join(ASSETS, "map_square.png"), mx, my, mw, mw, alt="SwiftGrid zone: 4 dark stores on real OSM roads")
    box(s, mx, my, mw, mw, fill=None, line=LIME, line_w=1.0, radius=0.08, glow=LIME)
    hand(s, "4 builders · 1 zone · 0 API keys", mx + 0.2, my + mw + 0.18, "#ffc53d", 18, None, rotate=-3,
         max_w=4.2)
    footer(s, 6)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--shot2")
    ap.add_argument("--shot5")
    ap.add_argument("--out", default=OUT)
    a = ap.parse_args()
    if a.shot2:
        SCREENSHOTS[2] = a.shot2
    if a.shot5:
        SCREENSHOTS[5] = a.shot5
    prs = Presentation()
    prs.slide_width = Inches(SW)
    prs.slide_height = Inches(SH)
    for f in (slide1, slide2, slide3, slide4, slide5, slide6):
        f(prs)
    prs.core_properties.title = "CODERED'26 · SwiftGrid · Round 1"
    prs.core_properties.subject = "Track 06 Startup Track · MyStartupWave · PS 02 HyperSpeed Quick Commerce"
    out = os.path.abspath(a.out)
    prs.save(out)
    print("saved", out)


if __name__ == "__main__":
    main()
