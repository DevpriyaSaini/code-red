"""Render deck.html to slide PNGs, and (with --all) to a PDF and a PPTX.

    python build_data.py            # refresh numbers from swiftgrid/engine/data/results.json
    python render.py s2 s5          # quick PNG previews of chosen slides -> out/sN.png
    python render.py --all          # every slide + out/SwiftGrid_CODERED26_Round1_v2.pdf / .pptx
"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
OUT = HERE / "out"
OUT.mkdir(exist_ok=True)
NAME = "CODERED26_SwiftGrid_Round1_v2"

args = [a for a in sys.argv[1:] if not a.startswith("--")]
full = "--all" in sys.argv
ids = args or [f"s{i}" for i in range(1, 7)]

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    pg = b.new_page(viewport={"width": 1920, "height": 1080}, device_scale_factor=2)
    pg.on("console", lambda m: print("console:", m.text) if m.type in ("error", "warning") else None)
    pg.on("pageerror", lambda e: print("PAGE ERROR:", e))
    pg.goto((HERE / "deck.html").as_uri())
    pg.wait_for_load_state("networkidle")
    pg.evaluate("document.fonts.ready")
    pg.wait_for_function("window.DOODLED === true")
    pg.wait_for_timeout(400)
    LINKS = {}
    for sid in ids:
        pg.locator(f"#{sid}").screenshot(path=str(OUT / f"{sid}.png"))
        LINKS[sid] = pg.evaluate(f"""(() => {{ const s = document.getElementById('{sid}').getBoundingClientRect();
            return [...document.querySelectorAll('#{sid} a[href]')].map(a => {{ const r = a.getBoundingClientRect();
            return [a.href, r.left - s.left, r.top - s.top, r.width, r.height]; }}); }})()""")
        print("wrote", OUT / f"{sid}.png")
    b.close()

if full:
    import pymupdf
    from pptx import Presentation
    from pptx.util import Emu

    from PIL import Image
    pngs = []
    for i in range(1, 7):
        j = OUT / f"s{i}.jpg"
        Image.open(OUT / f"s{i}.png").convert("RGB").save(j, quality=90, optimize=True, subsampling=0)
        pngs.append(j)
    doc = pymupdf.open()
    for i, f in enumerate(pngs):
        page = doc.new_page(width=1920 * 0.75, height=1080 * 0.75)
        page.insert_image(page.rect, filename=str(f))
        for href, x, y, w, h in LINKS.get(f"s{i + 1}", []):
            page.insert_link({"kind": pymupdf.LINK_URI, "uri": href, "from": pymupdf.Rect(x * .75, y * .75, (x + w) * .75, (y + h) * .75)})
    doc.save(str(OUT / f"{NAME}.pdf"), deflate=True)

    prs = Presentation()
    prs.slide_width, prs.slide_height = Emu(12192000), Emu(6858000)
    notes = (HERE / "notes.txt").read_text(encoding="utf8").split("\n---\n") if (HERE / "notes.txt").exists() else []
    for i, f in enumerate(pngs):
        s = prs.slides.add_slide(prs.slide_layouts[6])
        s.shapes.add_picture(str(f), 0, 0, prs.slide_width, prs.slide_height)
        for href, x, y, w, h in LINKS.get(f"s{i + 1}", []):
            k = 12192000 / 1920
            box = s.shapes.add_shape(1, Emu(int(x * k)), Emu(int(y * k)), Emu(int(w * k)), Emu(int(h * k)))
            box.fill.background(); box.line.fill.background(); box.shadow.inherit = False
            box.click_action.hyperlink.address = href
        if i < len(notes):
            s.notes_slide.notes_text_frame.text = notes[i].strip()
    prs.save(str(OUT / f"{NAME}.pptx"))
    print("wrote PDF + PPTX in", OUT)
