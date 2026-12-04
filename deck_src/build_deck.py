"""Build the CODERED'26 Round 1 deck (6 slides, 16:9) for SwiftGrid in the OFFICIAL template theme.

Theme = the CODERED'26 PPT template: black canvas with the template's own gold/purple orbs,
white Arial titles ("IDEA/APPROACH DETAILS", "TEAM DETAILS"), white Arial body and the red
"CODERED'26" mark bottom-right. Backgrounds in theme/ are rendered from the template PDF with its
placeholder text removed (slide 1 keeps the logo strip and the Spectral title lockup).

    DECK_THEME=codered python render_maps.py   # themed maps -> assets_codered/
    python build_deck.py                       # -> ../CODERED26_SwiftGrid_Round1.pptx
    powershell -File export_pdf.ps1            # PDF + PNG previews via PowerPoint

Portal screenshots are read from shots/ (mission_3d, mission_split, evaluate, order).
"""
import argparse
import os

from lxml import etree
from PIL import Image
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.dml import MSO_LINE
from pptx.enum.shapes import MSO_CONNECTOR, MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Inches, Pt

HERE = os.path.dirname(os.path.abspath(__file__))
THEME = os.path.join(HERE, "theme")
MAPS = os.path.join(HERE, "assets_codered")
SHOTS = os.path.join(HERE, "shots")
OUT = os.path.join(HERE, "..", "CODERED26_SwiftGrid_Round1.pptx")

TEAM_NAME = "[Team Name]"
TEAM_LEADER = "[Team Leader Name]"
TRACK = "Track 06 · Startup Track  |  MyStartupWave · PS 02 HyperSpeed Quick Commerce"

# ---------- template palette ----------
GOLD = "F5B544"      # template gold orb, brightened for text
PURPLE = "C084FC"    # template purple orb, brightened for text
RED = "ED2024"       # CODERED'26 red (exact template value)
BASE = "FF5A63"      # baseline / bad (red family, readable on black)
WHITE = "FFFFFF"
BODY = "E6E6EA"
MUTED = "A6A6B4"
BLACK = "000000"
FONT = "Arial"

SW, SH = 13.333, 7.5


def rgb(h):
    return RGBColor.from_string(h.upper())


def shot(name):
    p = os.path.join(SHOTS, name)
    return p if os.path.exists(p) else None


# ---------- primitives ----------
def _alpha(fill_el, alpha):
    clr = fill_el.find(qn("a:srgbClr"))
    el = etree.SubElement(clr, qn("a:alpha"))
    el.set("val", str(int(alpha * 100000)))


def panel(s, x, y, w, h, line=GOLD, fill=BLACK, alpha=0.62, lw=1.0, radius=0.08, dash=False,
          shape=MSO_SHAPE.ROUNDED_RECTANGLE):
    b = s.shapes.add_shape(shape, Inches(x), Inches(y), Inches(w), Inches(h))
    if shape == MSO_SHAPE.ROUNDED_RECTANGLE:
        b.adjustments[0] = min(0.5, radius / min(w, h))
    if fill is None:
        b.fill.background()
    else:
        b.fill.solid()
        b.fill.fore_color.rgb = rgb(fill)
        if alpha < 1:
            _alpha(b.fill._xPr.find(qn("a:solidFill")), alpha)
    if line is None:
        b.line.fill.background()
    else:
        b.line.color.rgb = rgb(line)
        b.line.width = Pt(lw)
        if dash:
            b.line.dash_style = MSO_LINE.DASH
    b.shadow.inherit = False
    b.text_frame.text = ""
    return b


def rule(s, x, y, w, color=WHITE, alpha=0.18, h=0.012):
    return panel(s, x, y, w, h, line=None, fill=color, alpha=alpha, shape=MSO_SHAPE.RECTANGLE)


def R(text, size=10, color=BODY, bold=False, spc=None):
    return dict(text=text, size=size, color=color, bold=bold, spc=spc)


def text(s, x, y, w, h, paras, anchor="top", align="left", line=1.0):
    tb = s.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.auto_size = None
    for side in ("left", "right", "top", "bottom"):
        setattr(tf, f"margin_{side}", 0)
    tf.vertical_anchor = {"top": MSO_ANCHOR.TOP, "middle": MSO_ANCHOR.MIDDLE, "bottom": MSO_ANCHOR.BOTTOM}[anchor]
    for i, p in enumerate(paras):
        if isinstance(p, list):
            p = dict(runs=p)
        para = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        para.alignment = {"left": PP_ALIGN.LEFT, "center": PP_ALIGN.CENTER, "right": PP_ALIGN.RIGHT}[p.get("align", align)]
        if p.get("after") is not None:
            para.space_after = Pt(p["after"])
        if p.get("before") is not None:
            para.space_before = Pt(p["before"])
        para.line_spacing = p.get("line", line)
        for r in p["runs"]:
            run = para.add_run()
            run.text = r["text"]
            f = run.font
            f.size = Pt(r["size"])
            f.bold = r["bold"]
            f.name = FONT
            f.color.rgb = rgb(r["color"])
            if r["spc"]:
                run._r.get_or_add_rPr().set("spc", str(int(r["spc"])))
    return tb


def label(s, x, y, txt, color=GOLD, w=5.0, size=9):
    text(s, x, y, w, 0.24, [[R(txt, size, color, True, spc=150)]])


def image(s, path, x, y, w, h, alt=None, border=GOLD, crop=None):
    """Cover-fit an image into the box (optional manual crop = (l, t, r, b) fractions)."""
    pic = s.shapes.add_picture(path, Inches(x), Inches(y), Inches(w), Inches(h))
    if crop:
        pic.crop_left, pic.crop_top, pic.crop_right, pic.crop_bottom = crop
    else:
        im = Image.open(path)
        ir, br = im.width / im.height, w / h
        if ir > br:
            c = (1 - br / ir) / 2
            pic.crop_left = pic.crop_right = c
        else:
            c = (1 - ir / br) / 2
            pic.crop_top = pic.crop_bottom = c
    if alt:
        pic._element.nvPicPr.cNvPr.set("descr", alt)
    if border:
        pic.line.color.rgb = rgb(border)
        pic.line.width = Pt(1.0)
    return pic


def arrow(s, x1, y1, x2, y2, color=WHITE, width=1.25, head=True, dash=False):
    c = s.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x1), Inches(y1), Inches(x2), Inches(y2))
    c.line.color.rgb = rgb(color)
    c.line.width = Pt(width)
    if dash:
        c.line.dash_style = MSO_LINE.DASH
    if head:
        te = etree.SubElement(c.line._get_or_add_ln(), qn("a:tailEnd"))
        te.set("type", "triangle"); te.set("w", "med"); te.set("len", "med")
    return c


def chip(s, x, y, txt, color=PURPLE, size=8, h=0.24, filled=False):
    w = len(txt) * size * 0.0085 + 0.22
    b = panel(s, x, y, w, h, line=color, fill=color if filled else BLACK, alpha=1 if filled else 0.5,
              lw=0.75, radius=h / 2)
    tf = b.text_frame
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    tf.word_wrap = False
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    r = p.add_run()
    r.text = txt
    r.font.size = Pt(size)
    r.font.bold = True
    r.font.name = FONT
    r.font.color.rgb = rgb(BLACK if filled else WHITE)
    return w


def chips(s, x, y, max_w, labels, color, size=8, h=0.24, gap=0.06):
    cx, cy = x, y
    for lb in labels:
        w = len(lb) * size * 0.0085 + 0.22
        if cx + w > x + max_w:
            cx, cy = x, cy + h + gap
        chip(s, cx, cy, lb, color, size, h)
        cx += w + gap
    return cy + h


# ---------- template chrome ----------
def bg(s, name):
    s.background.fill.solid()
    s.background.fill.fore_color.rgb = rgb(BLACK)
    s.shapes.add_picture(os.path.join(THEME, name), 0, 0, Inches(SW), Inches(SH))


def codered_mark(s):
    # template: Arial Bold, #ED2024, bottom-right (pdf 1169,697 on a 1440x810 page)
    text(s, 10.82, 6.42, 2.2, 0.35, [[R("CODERED’26", 18.8, RED, True)]])


def footer(s, n, note=None):
    text(s, 0.3, 7.05, 7.5, 0.22, [[R("SWIFTGRID", 8, WHITE, True, spc=200),
                                     R(f"   ·   {n} / 6", 8, MUTED, True)]
                                    + ([R("   ·   " + note, 7, MUTED)] if note else [])])


def content_slide(prs, prompt, headline):
    """Template slides 2–5: 'IDEA/APPROACH DETAILS' (Arial, white) + prompt + red mark."""
    s = prs.slides.add_slide(prs.slide_layouts[6])
    bg(s, "bg_content.jpg")
    text(s, 0.27, 0.3, 5.4, 1.3, [[R("IDEA/APPROACH", 40.8, WHITE)], [R("DETAILS", 40.8, WHITE)]], line=0.92)
    text(s, 5.75, 0.4, 7.3, 0.4, [[R(prompt, 19, WHITE, True)]])
    text(s, 5.75, 0.86, 7.3, 0.7, [[R(h, 13, c, True) for h, c in headline]])
    codered_mark(s)
    return s


# ======================================================================
def slide1(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    bg(s, "bg_title.jpg")  # logo strip + red Spectral CODERED'26 + "Solution Outline/ Objective"
    # product lockup, right of "Objective"
    text(s, 6.25, 4.42, 6.6, 0.62, [[R("SwiftGrid", 34, GOLD, True)]])
    text(s, 6.27, 5.02, 6.6, 0.36, [[R("Dispatch on predicted time, not distance.", 15, WHITE, True)]])
    # template fields (pdf x=111, y=591/624/657 -> 1.03in, 5.47/5.78/6.08in; Arial Bold 28.2 -> 18.8pt)
    fields = [("Track Name & Idea Number: ", TRACK, 13.5),
              ("Team Name: ", TEAM_NAME, 16),
              ("Team Leader Name: ", TEAM_LEADER, 16)]
    for i, (k, v, sz) in enumerate(fields):
        text(s, 1.03, 5.47 + i * 0.305, 12.0, 0.3, [[R(k, 18.8, WHITE, True), R(v, sz, GOLD, True)]],
             anchor="bottom")
    text(s, 1.03, 6.55, 11.5, 0.6, [[R(
        "A live digital twin + dispatch engine for one Bengaluru dark-store zone (Koramangala–HSR–BTM, real OSM roads). "
        "It picks store and rider together on ML-predicted pack queue, stock and road time, explains every call, "
        "and proves the gain against a nearest-store baseline on the same seeded orders.", 10.5, BODY)]])


# ======================================================================
def slide2(prs):
    s = content_slide(prs, "Idea / Solution / Prototype & Use Cases",
                      [("The nearest store is often the slowest. ", WHITE),
                       ("SwiftGrid dispatches on predicted time.", GOLD)])
    top = 1.85
    # ---- A: problem + map
    ax, aw = 0.3, 3.95
    label(s, ax, top, "THE PROBLEM")
    probs = [("Nearest ≠ fastest", "Pick time grows with queue and basket size, not distance."),
             ("Queue blindness", "S1 is 1.1 km away with 14 baskets queued; S4 is 2 km and idle. Distance rules pick S1."),
             ("Rush & disruption", "Rain, riders logging off, stock-outs: static rules keep assigning and SLA breaches cascade."),
             ("Riders in the wrong place", "Riders idle where they dropped; the next surge starts elsewhere.")]
    for i, (t, d) in enumerate(probs):
        y = top + 0.3 + i * 0.6
        text(s, ax, y, 0.38, 0.3, [[R(f"0{i+1}", 12, RED, True)]])
        text(s, ax + 0.4, y, aw - 0.4, 0.6, [dict(runs=[R(t, 10.5, WHITE, True)], after=1), [R(d, 8.5, BODY)]])
    my = top + 0.3 + 4 * 0.6 + 0.05
    image(s, os.path.join(MAPS, "map_story.png"), ax, my, aw, 6.85 - my,
          alt="Real OSM roads: nearest store S1 (busy) in red vs SwiftGrid's pick S4 (idle) in gold")
    text(s, ax + 0.1, my + 0.06, aw - 0.2, 0.25, [[R("REAL OSM ROADS  ·  ", 7, WHITE, True, spc=100),
                                                  R("baseline route", 7, BASE, True), R("  vs  ", 7, WHITE, True),
                                                  R("SwiftGrid route", 7, GOLD, True)]])

    # ---- B: solution
    bx, bw = 4.5, 4.0
    label(s, bx, top, "THE FIX  ·  1 CORE + 3 LEVERS")
    cy, ch = top + 0.3, 1.62
    panel(s, bx, cy, bw, ch, GOLD)
    chip(s, bx + 0.14, cy + 0.12, "CORE", GOLD, filled=True)
    text(s, bx + 0.14, cy + 0.42, bw - 0.28, ch - 0.45, [
        dict(runs=[R("Queue-aware joint store + rider dispatch", 11, WHITE, True)], after=3),
        dict(runs=[R("Every (store with full basket × eligible rider) pair is scored on ML-predicted time:", 8.5, BODY)], after=3),
        dict(runs=[R("ETA = max(pack-ready, rider-arrival) + handoff + road", 8.5, GOLD, True)], after=3),
        [R("OR-Tools commits the lowest-lateness set across all open orders every 10 s.", 8.5, BODY)]])
    levers = [("BATCHING", PURPLE, "Same store, same direction → one trip, only if no order breaks its SLA."),
              ("PREDICTIVE REPOSITIONING", PURPLE, "LightGBM forecasts 15-min demand per store/H3 hex; idle riders move before the surge."),
              ("STOCK-OUT & DISRUPTION RECOVERY", GOLD, "Rain, rider loss or stock-out re-plans unpicked orders; substitute or split instead of cancel.")]
    ly, lh = cy + ch + 0.1, 0.8
    for i, (t, col, d) in enumerate(levers):
        y = ly + i * (lh + 0.08)
        panel(s, bx, y, bw, lh, col)
        text(s, bx + 0.14, y + 0.09, bw - 0.28, 0.25, [[R(f"LEVER {i+2}  ", 8, col, True, spc=100), R(t, 9.5, WHITE, True)]])
        text(s, bx + 0.14, y + 0.36, bw - 0.28, lh - 0.38, [[R(d, 8.5, BODY)]])

    # ---- C: prototype screenshot + use cases
    cx, cw = 8.75, 4.3
    label(s, cx, top, "PROTOTYPE  ·  LIVE PORTAL (RUNNING)")
    sh = cw * 9 / 16
    p = shot("mission_3d.png")
    if p:
        image(s, p, cx, top + 0.3, cw, sh, alt="SwiftGrid Mission Control: live 3D zone map, A vs B KPIs, decisions")
    text(s, cx, top + 0.33 + sh, cw, 0.22, [[R("Mission Control: live 3D twin · A vs B KPIs · explained decisions · disruption buttons", 7, MUTED)]])
    uy = top + 0.62 + sh
    label(s, cx, uy, "USE CASES  ·  SAME SEED, A vs B", PURPLE)
    uses = [("Evening rush", "spreads load by predicted pack queue + batches"),
            ("Rain at 19:30", "re-times every ETA, repositions riders"),
            ("6 riders log off", "global re-assignment across stores"),
            ("Stock-out at S1", "substitute or split from S2, no cancel")]
    for i, (t, d) in enumerate(uses):
        y = uy + 0.28 + i * 0.3
        text(s, cx, y, cw, 0.28, [[R(f"0{i+1}  ", 9, GOLD, True), R(t + "  →  ", 9.5, WHITE, True), R(d, 8.5, BODY)]])
    footer(s, 2)


# ======================================================================
def slide3(prs):
    s = content_slide(prs, "Technology Stack & Dependencies / Show-stoppers",
                      [("Real roads. Real ML. ", WHITE), ("One docker compose up, fully offline.", GOLD)])
    top = 1.85
    lx, lw = 0.3, 8.0
    label(s, lx, top, "FINAL STACK  ·  DOCKER COMPOSE, 5 SERVICES")
    layers = [
        ("Frontend", "web · :3000", PURPLE, ["Next.js 14", "TypeScript", "Tailwind", "MapLibre GL (3D)", "Recharts", "Socket.IO client"],
         "Mission Control (live map, A/B KPIs, disruptions, decision explainer), Evaluation Lab, Customer App with instant ETA quote."),
        ("Backend", "api · :4000", PURPLE, ["Node.js 20", "Express", "TypeScript", "Socket.IO", "Redis pub/sub", "PostgreSQL", "zod"],
         "Proxies the engine, fans out ~5 live frames/s from Redis to the browser, stores run + evaluation history in Postgres."),
        ("ML / Engine", "engine · :8000 · Python", GOLD, ["Python 3.12", "FastAPI", "SimPy", "LightGBM", "OR-Tools", "Uber H3", "OSMnx + SciPy Dijkstra"],
         "SimPy twin runs Baseline and SwiftGrid in lockstep on identical seeded demand. LightGBM ETA (18 features) + 15-min demand "
         "forecast; OR-Tools assignment; routing on 6,848 real OSM nodes / 17,458 segments."),
        ("Deploy", "5 containers", GOLD, ["Docker Compose", "web", "api", "engine", "redis", "postgres"],
         "No paid APIs or keys. Runs on an 8 GB laptop; 6 engine + 22 API tests green."),
    ]
    heights = [0.92, 0.92, 1.2, 0.85]
    y = top + 0.3
    for (name, sub, col, tags, desc), hh in zip(layers, heights):
        panel(s, lx, y, lw, hh, col)
        text(s, lx + 0.16, y + 0.12, 1.55, 0.3, [[R(name, 12, WHITE, True)]])
        text(s, lx + 0.16, y + 0.42, 1.55, 0.45, [[R(sub, 8, col, True)]])
        end = chips(s, lx + 1.8, y + 0.12, lw - 1.95, tags, col, size=7.5, h=0.22)
        text(s, lx + 1.8, end + 0.07, lw - 1.95, hh - (end - y) - 0.08, [[R(desc, 8.5, BODY)]])
        y += hh + 0.08

    rx, rw = 8.55, 4.5
    label(s, rx, top, "SHOW-STOPPERS → MITIGATION", BASE)
    ry = top + 0.3
    rb = 4.62
    panel(s, rx, ry, rw, rb - ry, BASE)
    risks = [
        ("OSRM too heavy →", "routing in-engine: Dijkstra on the OSM graph, cached trees."),
        ("“ML on its own sim” →", "noisy sim, train seeds ≠ test seeds; ML beats rule ETA."),
        ("< 2 s at 500+ orders →", "vectorised scoring: p95 5.4 ms at 1,486 active."),
        ("Rush ETA error 2.54 min →", "open; next: live ETA re-quotes on rain.", True),
        ("No venue internet →", "roads from our own vector zone.json, no tiles."),
        ("No company data →", "synthetic, documented assumptions (allowed)."),
    ]
    rh = (rb - ry - 0.12) / len(risks)
    for i, r in enumerate(risks):
        yy = ry + 0.08 + i * rh
        text(s, rx + 0.14, yy, rw - 0.28, rh, [[R(r[0] + " ", 8.5, BASE if len(r) > 2 else GOLD, True), R(r[1], 8, BODY)]],
             anchor="middle")
    p = shot("order.png")
    if p:
        iy = rb + 0.12
        ih = 6.3 - iy
        iw = ih * 16 / 9
        image(s, p, rx, iy, iw, ih, alt="SwiftGrid Customer App: basket, delivery pin and instant ETA quote")
        text(s, rx + iw + 0.12, iy, rw - iw - 0.12, ih, [
            dict(runs=[R("CUSTOMER APP", 8, GOLD, True, spc=120)], after=3),
            [R("Drop a pin, fill a basket, get an honest ETA + the store SwiftGrid picked, side by side with the baseline quote.", 8, BODY)]])
    footer(s, 3)


# ======================================================================
def slide4(prs):
    s = content_slide(prs, "Novelty / Market Analysis / Revenue Model",
                      [("Every minute is margin. ", WHITE), ("We sell measured savings per order.", GOLD)])
    stats = [("5,026", GOLD, "dark stores (Blinkit + Instamart + Zepto), May 2026, up from 3,405"),
             ("~735", GOLD, "dark stores in Bengaluru alone, the largest city market"),
             ("7M+", PURPLE, "quick-commerce orders a day across the top 3"),
             ("−23%", GOLD, "cost per order in our rush twin (₹74 → ₹57), 5 seeds")]
    tw, g, ty, th = 3.08, 0.15, 1.85, 0.88
    for i, (n, col, lab) in enumerate(stats):
        x = 0.3 + i * (tw + g)
        panel(s, x, ty, tw, th, col)
        text(s, x + 0.14, ty + 0.08, 1.25, 0.72, [[R(n, 24, col, True)]], anchor="middle")
        text(s, x + 1.38, ty + 0.1, tw - 1.5, th - 0.16, [[R(lab, 8.5, BODY)]], anchor="middle")

    cy, ch, cw, g = 2.88, 3.42, 4.16, 0.15
    xs = [0.3 + i * (cw + g) for i in range(3)]
    # novelty
    x = xs[0]
    panel(s, x, cy, cw, ch, GOLD)
    chip(s, x + 0.14, cy + 0.12, "NOVELTY", GOLD, filled=True)
    nov = [("Joint store + rider decision", "on predicted pack queue + travel, optimised globally."),
           ("Twin as a policy lab", "test a batching rule or rain playbook on a seeded replica first."),
           ("Explainable dispatch", "every assignment carries its reason and bottleneck."),
           ("Recovery, not cancellation", "substitute or split on stock-outs."),
           ("Safety in the objective", "speed cap, breaks, fair load are hard rules.")]
    text(s, x + 0.14, cy + 0.46, cw - 0.28, ch - 0.5,
         [dict(runs=[R("▸ ", 9.5, GOLD, True), R(a + " — ", 9.5, WHITE, True), R(b, 9, BODY)], after=6) for a, b in nov])
    # market
    x = xs[1]
    panel(s, x, cy, cw, ch, PURPLE)
    chip(s, x + 0.14, cy + 0.12, "MARKET", PURPLE, filled=True)
    paras = [dict(runs=[R(a + "  ", 8.5, PURPLE, True), R(b, 9, BODY)], after=5) for a, b in [
        ("SIZE", "~$13 B FY26 GMV, ~120% YoY; ₹1.08 L cr projected 2026 (+40%)."),
        ("PLAYERS", "Blinkit ~48%, Instamart ~24%, Zepto ~22%; Flipkart Minutes, Amazon Now, BB Now entering."),
        ("PAIN", "Margins hinge on rider utilisation and cost per order.")]]
    paras.append(dict(runs=[R("WHO BUYS FIRST", 8, GOLD, True, spc=120)], before=3, after=4))
    for i, (a, b) in enumerate([("Challengers", "regional grocery, pharmacy, D2C brands with no dispatch-science team."),
                                ("3PL / dark-store operators", "need utilisation + SLA proof per brand."),
                                ("The big three", "twin as a planning tool (store placement, festival staffing).")]):
        paras.append(dict(runs=[R(f"{i+1}  ", 9, GOLD, True), R(a + " — ", 9, WHITE, True), R(b, 8.5, BODY)], after=4))
    text(s, x + 0.14, cy + 0.46, cw - 0.28, ch - 0.5, paras)
    # revenue
    x = xs[2]
    panel(s, x, cy, cw, ch, GOLD)
    chip(s, x + 0.14, cy + 0.12, "REVENUE MODEL", GOLD, filled=True)
    rv = [("Dispatch SaaS", "₹8–15k per dark store / month, or ₹0.50–1 per order, anchored to measured savings."),
          ("Planning studio", "per-project fee for network what-ifs on the twin."),
          ("Pilot path", "free 4-week shadow mode: recommend, don't act; compare late-rate and cost/order → paid.")]
    text(s, x + 0.14, cy + 0.46, cw - 0.28, 1.95,
         [dict(runs=[R("▸ ", 9.5, GOLD, True), R(a + " — ", 9.5, WHITE, True), R(b, 9, BODY)], after=6) for a, b in rv])
    rule(s, x + 0.14, cy + 2.42, cw - 0.28)
    text(s, x + 0.14, cy + 2.5, cw - 0.28, 0.42, [[R("≈ ₹60 L ARR", 20, GOLD, True)]])
    text(s, x + 0.14, cy + 2.92, cw - 0.28, 0.45, [[R("1% of ~5,000 dark stores × ₹10k / month. "
                                                      "A hypothesis to validate in pilots.", 7.5, MUTED)]])
    footer(s, 4, "Sources: CLSA, Datum, Equirus, Redseer (2026); savings measured in our twin, 5 seeds.")


# ======================================================================
def slide5(prs):
    s = content_slide(prs, "Process Flow / Block Diagram & Measured Results",
                      [("Tap to doorstep in six steps, ", WHITE), ("proven A vs B on the same orders.", GOLD)])
    top = 1.85
    steps = [("ORDER", "Basket + location; ETA quoted at checkout", PURPLE),
             ("FILTER", "Stores with full stock; eligible riders", PURPLE),
             ("PREDICT", "LightGBM pack-ready, rider arrival, road time", GOLD),
             ("OPTIMISE", "OR-Tools assigns + batches all open orders", GOLD),
             ("EXECUTE", "Reserve stock → pick → pack → ride", PURPLE),
             ("LEARN", "Log actuals, KPIs; retrain ETA", GOLD)]
    bw, gap, bh = 1.97, 0.18, 0.92
    centers = []
    for i, (t, d, col) in enumerate(steps):
        x = 0.3 + i * (bw + gap)
        panel(s, x, top, bw, bh, col)
        c = panel(s, x + 0.12, top + 0.12, 0.28, 0.28, line=None, fill=col, alpha=1, radius=0.14)
        tf = c.text_frame
        tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
        tf.vertical_anchor = MSO_ANCHOR.MIDDLE
        p = tf.paragraphs[0]; p.alignment = PP_ALIGN.CENTER
        r = p.add_run(); r.text = str(i + 1); r.font.size = Pt(10); r.font.bold = True
        r.font.name = FONT; r.font.color.rgb = rgb(BLACK)
        text(s, x + 0.5, top + 0.13, bw - 0.55, 0.28, [[R(t, 10.5, WHITE, True, spc=60)]])
        text(s, x + 0.12, top + 0.46, bw - 0.22, bh - 0.48, [[R(d, 8.2, BODY)]])
        centers.append(x + bw / 2)
        if i:
            arrow(s, x - gap + 0.02, top + bh / 2, x - 0.02, top + bh / 2, WHITE, 1.5)
    yb = top + bh
    ly = yb + 0.2
    arrow(s, centers[5], yb, centers[5], ly, GOLD, 1.25, head=False, dash=True)
    arrow(s, centers[5], ly, centers[2], ly, GOLD, 1.25, head=False, dash=True)
    arrow(s, centers[2], ly, centers[2], yb + 0.01, GOLD, 1.25, dash=True)
    text(s, centers[3] + 0.2, ly + 0.04, 2.4, 0.2, [[R("learn → retrain ETA model", 7.5, GOLD, True)]])
    dy = ly + 0.0
    arrow(s, centers[1] + 0.9, dy, centers[1], dy, BASE, 1.5, head=False)
    arrow(s, centers[1], dy, centers[1], yb + 0.01, BASE, 1.5)
    text(s, centers[0] - 0.95, dy - 0.02, 2.4, 0.22, [[R("rain · rider loss · stock-out → re-plan", 7.5, BASE, True)]],
         align="right")

    # ---- architecture (left)
    ay = 3.42
    ax, aw, ah = 0.3, 6.2, 6.62 - 3.42
    panel(s, ax, ay, aw, ah, PURPLE, dash=True, alpha=0.5)
    label(s, ax + 0.16, ay + 0.1, "SYSTEM ARCHITECTURE", PURPLE)

    def svc(x, y, w, h, name, port, desc, col):
        panel(s, x, y, w, h, col, alpha=0.8)
        text(s, x + 0.1, y + 0.07, w - 0.15, 0.25, [[R(name, 10, WHITE, True), R("  " + port, 7.5, col, True)]])
        text(s, x + 0.1, y + 0.33, w - 0.15, h - 0.35, [[R(desc, 7.5, BODY)]])

    W, G = 1.8, 0.27
    r1y, r1h = ay + 0.42, 1.05
    xs = [ax + 0.16 + i * (W + G) for i in range(3)]
    svc(xs[0], r1y, W, r1h, "web", "Next.js :3000", "Mission Control, Evaluation Lab, Customer App.", PURPLE)
    svc(xs[1], r1y, W, r1h, "api", "Node :4000", "REST proxy, Socket.IO rooms, run history.", PURPLE)
    svc(xs[2], r1y, W, r1h, "engine", "FastAPI :8000", "SimPy twin · A ⟷ B policies · LightGBM · OR-Tools · H3.", GOLD)
    arrow(s, xs[0] + W + 0.02, r1y + r1h / 2, xs[1] - 0.02, r1y + r1h / 2, WHITE, 1.25)
    arrow(s, xs[1] + W + 0.02, r1y + r1h / 2, xs[2] - 0.02, r1y + r1h / 2, WHITE, 1.25)
    r2y, r2h = r1y + r1h + 0.38, 0.78
    svc(xs[0], r2y, W, r2h, "postgres", ":5432", "runs · evaluations", GOLD)
    svc(xs[1], r2y, W, r2h, "redis", ":6379", "pub/sub frames ~5/s", GOLD)
    svc(xs[2], r2y, W, r2h, "OSM graph", "", "6,848 nodes · 17,458 segments", GOLD)
    arrow(s, xs[1] + 0.3, r1y + r1h + 0.02, xs[0] + W - 0.3, r2y - 0.02, WHITE, 1.1)
    arrow(s, xs[2] + 0.3, r1y + r1h + 0.02, xs[1] + W - 0.3, r2y - 0.02, WHITE, 1.1)
    arrow(s, xs[1] + 0.9, r2y - 0.02, xs[1] + 0.9, r1y + r1h + 0.02, WHITE, 1.1)
    arrow(s, xs[2] + 0.9, r1y + r1h + 0.02, xs[2] + 0.9, r2y - 0.02, GOLD, 1.1)
    text(s, ax + 0.16, r2y + r2h + 0.1, aw - 0.3, 0.22, [[R("$ docker compose up", 9, GOLD, True),
                                                         R("   →  5 services, offline, no API keys", 8, MUTED)]])

    # ---- results (right)
    px, pw = 6.7, 6.35
    label(s, px, ay, "MEASURED A/B RESULTS  ·  5 SEEDS PER SCENARIO", GOLD, w=6.3)
    shw = 3.0
    shh = shw * 9 / 16
    p = shot("mission_split.png")
    if p:
        image(s, p, px, ay + 0.3, shw, shh, alt="Split view: A baseline vs B SwiftGrid on the same seeded orders")
        text(s, px, ay + 0.33 + shh, shw, 0.2, [[R("Split view: A = baseline, B = SwiftGrid", 7, MUTED)]])
    p = shot("evaluate.png")
    if p:
        ey = ay + 0.6 + shh
        eh = 6.3 - ey
        im = Image.open(p)
        frac = (im.width * eh / shw) / im.height      # visible height fraction at full width
        top_c = 0.52                                    # start at the per-seed runs table
        image(s, p, px, ey, shw, eh, alt="Evaluation Lab: per-seed A vs B runs",
              crop=(0, top_c, 0, max(0.0, 1 - top_c - frac)))
    tx = px + shw + 0.15
    tw = pw - shw - 0.15
    panel(s, tx, ay + 0.3, tw, 6.3 - ay - 0.3, GOLD)
    rows = [("Avg delivery time · evening rush", "30.3 → 16.4 min", "−46%", False),
            ("Avg delivery time · full day (3,180 orders)", "21.3 → 10.6 min", "−50%", False),
            ("On-time (≤15 min) · rush  |  cost / order", "33% → 50%  |  ₹74 → ₹57", "−23%", False),
            ("Decision latency p95 · 1,486 active orders", "5.4 ms  (target < 2 s)", "PASS", False),
            ("ETA error (MAE) · normal / full day", "0.80 / 1.15 min  (target < 2)", "PASS", False),
            ("ETA error (MAE) · disrupted rush", "2.54 min  → live re-quotes next", "OPEN", True)]
    rh = (6.3 - ay - 0.42) / len(rows)
    for i, (k, v, d, bad) in enumerate(rows):
        y = ay + 0.4 + i * rh
        text(s, tx + 0.12, y, tw - 0.24, 0.18, [[R(k, 7, MUTED, True)]])
        text(s, tx + 0.12, y + 0.16, tw - 0.75, 0.22, [[R(v, 9.5, WHITE, True)]])
        text(s, tx + tw - 0.72, y + 0.16, 0.6, 0.22, [[R(d, 9.5, BASE if bad else GOLD, True)]], align="right")
        if i < len(rows) - 1:
            rule(s, tx + 0.12, y + rh - 0.04, tw - 0.24)
    footer(s, 5, "Baseline = nearest store with full basket + first free rider. Same seeded orders in both worlds. 0 safety violations.")


# ======================================================================
def slide6(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    bg(s, "bg_team.jpg")
    # template: "TEAM / DETAILS" ArialMT 117pt (pdf) at x=143 -> 78pt at 1.32in
    text(s, 1.27, 0.62, 6.5, 2.5, [[R("TEAM", 78, WHITE)], [R("DETAILS", 78, WHITE)]], line=0.9)
    rows = [("Team Leader Name: ", TEAM_LEADER, 3.55),
            ("Member 1 Name: ", "[Member 1 Name]", 3.86),
            ("Member 2 Name: ", "[Member 2 Name]", 4.14),
            ("Member 3 Name: ", "[Member 3 Name]", 4.43),
            ("Phone Number: ", "[Phone Number]", 5.83),
            ("Email D: ", "[Email ID]", 6.14)]
    for k, v, y in rows:
        text(s, 1.62, y, 9.0, 0.3, [[R(k, 18.8, WHITE, True), R(v, 16, GOLD, True)]], anchor="bottom")
    text(s, 1.62, 4.95, 6.0, 0.3, [[R("Team Name: ", 12, MUTED, True), R(TEAM_NAME, 12, GOLD, True),
                                    R("   ·   SwiftGrid", 12, MUTED, True)]])
    codered_mark(s)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=OUT)
    a = ap.parse_args()
    prs = Presentation()
    prs.slide_width = Inches(SW)
    prs.slide_height = Inches(SH)
    for f in (slide1, slide2, slide3, slide4, slide5, slide6):
        f(prs)
    prs.core_properties.title = "CODERED'26 · SwiftGrid · Round 1"
    prs.core_properties.subject = TRACK
    out = os.path.abspath(a.out)
    prs.save(out)
    print("saved", out)


if __name__ == "__main__":
    main()
