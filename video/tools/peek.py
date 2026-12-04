import sys, json
from playwright.sync_api import sync_playwright
url = sys.argv[1]; out = sys.argv[2]
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    pg = b.new_page(viewport={"width": 1920, "height": 1080})
    pg.goto(url); pg.wait_for_timeout(9000)
    pg.screenshot(path=out)
    els = pg.evaluate("""[...document.querySelectorAll('button, select, a, input')].map(e=>{const r=e.getBoundingClientRect();return [e.tagName, (e.innerText||e.value||e.getAttribute('aria-label')||'').trim().slice(0,40), Math.round(r.x), Math.round(r.y)]}).filter(x=>x[2]>=0)""")
    for e in els: print(e)
    b.close()
