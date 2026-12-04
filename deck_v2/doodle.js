/* Hand-drawn pass: rough.js borders, scribbles, notes and arrows on top of the laid-out slides. */
document.fonts.ready.then(() => {
  const NS = 'http://www.w3.org/2000/svg';
  const col = (el) => { const c = getComputedStyle(el).getPropertyValue('--c').trim(); return c ? `rgb(${c})` : '#e9ecf5'; };
  let seed = 7;
  const opt = (stroke, extra = {}) => ({ stroke, strokeWidth: 2.1, roughness: 1.35, bowing: 1.4, seed: seed++, ...extra });

  function svgIn(host, pad = 6) {
    const s = document.createElementNS(NS, 'svg');
    const w = host.offsetWidth + pad * 2, h = host.offsetHeight + pad * 2;
    s.setAttribute('width', w); s.setAttribute('height', h);
    s.style.cssText = `position:absolute; left:${-pad}px; top:${-pad}px; pointer-events:none; overflow:visible; z-index:3;`;
    host.appendChild(s);
    return { s, rc: rough.svg(s), w, h, pad };
  }
  const glow = (node) => node; /* paper style: ink, no neon glow */

  /* 1. paper cut-outs: every card becomes a slightly wobbly piece of dark card stock, held by colour-coded washi tape */
  let rnd = 11; const R = () => ((rnd = (rnd * 9301 + 49297) % 233280) / 233280);
  const trip = (el) => (getComputedStyle(el).getPropertyValue('--c').trim() || '233,236,245').split(',').map(Number);
  const NOISE = "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .55 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")";
  function tape(host, x, y, w, rot, rgb, a = .62) {
    const t = document.createElement('div');
    const j = () => (2 + R() * 5).toFixed(1);
    t.style.cssText = `position:absolute; left:${x}px; top:${y}px; width:${w}px; height:26px; z-index:8; transform:rotate(${rot}deg);
      background:linear-gradient(180deg, rgba(${rgb},${a}) 0%, rgba(${rgb},${a - .1}) 100%), ${NOISE}; background-blend-mode: multiply;
      clip-path:polygon(0 ${j()}%, ${j()}% 20%, 0 40%, ${j()}% 60%, 0 80%, ${j()}% 100%, 100% 100%, ${100 - j()}% 80%, 100% 60%, ${100 - j()}% 40%, 100% 20%, ${100 - j()}% 0, 0 0);
      box-shadow:0 1px 2px rgba(0,0,0,.35); opacity:.92;`;
    host.appendChild(t);
  }
  document.querySelectorAll('.card').forEach((el, i) => {
    const [r, g, b] = trip(el), soft = el.classList.contains('soft');
    const paper = `rgb(${Math.round(22 + r * .05)},${Math.round(24 + g * .05)},${Math.round(30 + b * .05)})`;
    el.style.background = 'transparent'; el.style.boxShadow = 'none'; el.style.backdropFilter = 'none'; el.style.isolation = 'isolate';
    const w = el.offsetWidth, h = el.offsetHeight, P = 4;
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('width', w + P * 2); s.setAttribute('height', h + P * 2);
    s.style.cssText = `position:absolute; left:${-P}px; top:${-P}px; z-index:-1; pointer-events:none; overflow:visible; filter:drop-shadow(0 ${soft ? 4 : 9}px ${soft ? 6 : 10}px rgba(0,0,0,.75));`;
    const jit = () => (R() - .5) * 3;
    const poly = [[P + jit(), P + jit()], [P + w * .5, P + jit() * .6], [P + w + jit(), P + jit()], [P + w + jit() * .6, P + h * .5], [P + w + jit(), P + h + jit()], [P + w * .5, P + h + jit() * .6], [P + jit(), P + h + jit()], [P + jit() * .6, P + h * .5]];
    s.appendChild(rough.svg(s).polygon(poly, { fill: paper, fillStyle: 'solid', stroke: 'rgba(255,255,255,.07)', strokeWidth: 1, roughness: .5, seed: seed++ }));
    el.prepend(s);
    const grain = document.createElement('div');
    grain.style.cssText = `position:absolute; inset:2px; z-index:-1; pointer-events:none; background:${NOISE}; opacity:.07; mix-blend-mode:overlay; border-radius:2px;`;
    el.prepend(grain);
    el.style.transform = `${el.style.transform || ''} rotate(${((R() - .5) * (soft ? .3 : .9)).toFixed(2)}deg)`;
    if (!soft) {
      const tw = Math.min(110, Math.max(70, w * .22));
      if (R() > .5 && h >= 110) tape(el, w - tw + 16, -8, tw, 30 + R() * 8, `${r},${g},${b}`);
      else tape(el, w * (.5 + R() * .3) - tw / 2, -13, tw, (R() - .5) * 8, `${r},${g},${b}`);
    }
  });
  document.querySelectorAll('.shot').forEach((el) => {
    el.style.boxShadow = '0 0 0 7px #ebe7dc, 0 16px 26px -6px rgba(0,0,0,.85)';
    el.style.borderRadius = '2px';
    const im = el.querySelector('img'); if (im) im.style.borderRadius = '0';
    if (el.dataset.tape !== 'no') {
      tape(el, el.offsetWidth * .12 - 45, -18, 96, -5, '255,236,170', .55);
      tape(el, el.offsetWidth * .86 - 45, -18, 96, 6, '255,236,170', .55);
    }
  });
  document.querySelectorAll('.ibox').forEach((el) => {
    const c = col(el), { s, rc, w, h } = svgIn(el, 3);
    el.style.background = 'transparent';
    s.appendChild(rc.circle(w / 2, h / 2, Math.min(w, h) - 2, opt(c, { strokeWidth: 1.8, roughness: 1.1 })));
  });

  /* 2. scribble underline under highlighted headline words */
  document.querySelectorAll('.headline em, .scribble').forEach((em) => {
    const slide = em.closest('.slide'), sr = slide.getBoundingClientRect();
    [...em.getClientRects()].forEach((r) => {
      const s = document.createElementNS(NS, 'svg');
      s.setAttribute('width', 1920); s.setAttribute('height', 1080);
      s.style.cssText = 'position:absolute; left:0; top:0; pointer-events:none; z-index:2;';
      const rc = rough.svg(s), x0 = r.left - sr.left, x1 = r.right - sr.left, y = r.bottom - sr.top + 2;
      s.appendChild(glow(rc.curve([[x0, y + 2], [(x0 + x1) / 2, y - 3], [x1, y + 1]], opt('#c8ff3d', { strokeWidth: 3, roughness: 1.8 })), '#c8ff3d', 3));
      slide.appendChild(s);
    });
  });

  /* 3. annotation layer helpers (slide coordinates) */
  function layer(id) {
    const slide = document.getElementById(id);
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('width', 1920); s.setAttribute('height', 1080);
    s.style.cssText = 'position:absolute; left:0; top:0; pointer-events:none; z-index:6;';
    slide.appendChild(s);
    return { slide, s, rc: rough.svg(s) };
  }
  function arrow(L, pts, c, w = 2.6) {
    L.s.appendChild(glow(L.rc.curve(pts, opt(c, { strokeWidth: w, roughness: 1.2 })), c));
    const [a, b] = [pts[pts.length - 2], pts[pts.length - 1]];
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), k = 16;
    [-0.5, 0.5].forEach((d) => L.s.appendChild(glow(L.rc.line(b[0], b[1], b[0] - k * Math.cos(ang + d), b[1] - k * Math.sin(ang + d), opt(c, { strokeWidth: w })), c)));
  }
  function ring(L, cx, cy, w, h, c) { L.s.appendChild(glow(L.rc.ellipse(cx, cy, w, h, opt(c, { strokeWidth: 2.6, roughness: 1.6 })), c, 4)); }
  function note(L, x, y, text, c, rot = -4, size = 30) {
    const d = document.createElement('div');
    d.className = 'hand';
    d.style.cssText = `position:absolute; left:${x}px; top:${y}px; font-size:${size}px; line-height:1; color:${c}; transform:rotate(${rot}deg); transform-origin:left top;
      text-shadow:0 2px 0 #05070d, 0 0 14px rgba(0,0,0,.9); white-space:nowrap; z-index:7;`;
    d.innerHTML = text; L.slide.appendChild(d); return d;
  }
  function center(el, slideId) {
    const sr = document.getElementById(slideId).getBoundingClientRect(), r = el.getBoundingClientRect();
    return [r.left - sr.left + r.width / 2, r.top - sr.top + r.height / 2, r.width, r.height];
  }
  const LIME = '#c8ff3d', CORAL = '#ff4d6d', AMBER = '#ffc53d', CYAN = '#38e1ff', VIOLET = '#9b7bff';

  /* slide 1 */
  {
    const L = layer('s1');
    const chip = document.querySelector('#s1 [data-pct="evening_rush.avg_delivery_min"]');
    const [cx, cy, w, h] = center(chip, 's1'); ring(L, cx, cy, w + 34, h + 26, LIME);
    arrow(L, [[1600, 690], [1560, 650], [1540, 590]], LIME);
  }
  /* slide 2 */
  {
    const L = layer('s2');
    ring(L, 222, 562, 200, 62, CORAL);
    arrow(L, [[560, 566], [572, 520], [534, 486]], AMBER);
    note(L, 1640, 300, 'it runs. not a mock-up.', AMBER, 5, 28);
    arrow(L, [[1700, 336], [1660, 380], [1600, 410]], AMBER, 2.2);
  }
  /* slide 3 */
  {
    const L = layer('s3');
    note(L, 300, 942, 'every layer is real, nothing decorative', LIME, -2, 30);
    note(L, 1250, 884, 'one 8 GB laptop, zero API keys', CYAN, -2, 27);
    arrow(L, [[1236, 898], [1222, 880], [1226, 856]], CYAN, 2.2);
    const open = [...document.querySelectorAll('#s3 .chip')].find((c) => c.textContent.trim() === 'OPEN');
    if (open) { const [cx, cy, w, h] = center(open, 's3'); ring(L, cx, cy, w + 26, h + 20, CORAL); }
  }
  /* slide 4 */
  {
    const L = layer('s4');
    note(L, 80, 838, 'every ✓ runs in the portal today', LIME, -2, 28);
    const arr = [...document.querySelectorAll('#s4 .big')].find((b) => b.textContent.includes('ARR'));
    if (arr) { const [cx, cy, w, h] = center(arr, 's4'); L.s.appendChild(glow(L.rc.curve([[cx - w / 2, cy + h / 2 + 2], [cx, cy + h / 2 - 3], [cx + w / 2, cy + h / 2 + 3]], opt(AMBER, { strokeWidth: 3.2, roughness: 2 })), AMBER)); }
    const g = [...document.querySelectorAll('#s4 .big')].find((b) => b.textContent.trim() === '+48%');
    if (g) { const [cx, cy, w, h] = center(g, 's4'); ring(L, cx, cy, w + 34, h + 14, VIOLET); }
  }
  /* slide 5 */
  {
    const L = layer('s5');
    /* replace the › chevrons with hand-drawn arrows between steps */
    document.querySelectorAll('#flow > .abs').forEach((e) => { if (e.textContent.trim() === '›') e.remove(); });
    for (let i = 0; i < 5; i++) { const x = 42 + i * 310 + 284; arrow(L, [[x + 2, 342], [x + 12, 338], [x + 24, 342]], '#e9ecf5', 2.2); }
    const vals = [...document.querySelectorAll('#ablation .mono')].filter((m) => /^\d/.test(m.textContent.trim()));
    const last = vals[vals.length - 1], big = vals.find((m) => m.textContent.includes('−7.9'));
    if (last) { const [cx, cy, w, h] = center(last, 's5'); ring(L, cx - 18, cy, 80, h + 22, LIME); note(L, cx - 300, cy + 26, 'same orders, ~half the wait', LIME, -2, 26); }
    if (big) { const [cx, cy, w, h] = center(big, 's5'); ring(L, cx + 22, cy, 64, h + 18, AMBER); }
  }
  /* slide 6 */
  {
    const L = layer('s6');
    note(L, 1440, 760, 'see you in Bengaluru!', LIME, -4, 34);
    /* doodle scooter */
    const g = L.rc, o = (c) => opt(c, { strokeWidth: 2.4, roughness: 1.4 });
    const X = 1560, Y = 850;
    [[X, Y, 34], [X + 110, Y, 34]].forEach(([x, y, d]) => L.s.appendChild(glow(g.circle(x, y, d, o(CYAN)), CYAN)));
    L.s.appendChild(glow(g.linearPath([[X + 17, Y], [X + 70, Y], [X + 92, Y - 40], [X + 72, Y - 40]], o(CYAN)), CYAN));
    L.s.appendChild(glow(g.linearPath([[X + 92, Y - 40], [X + 110, Y]], o(CYAN)), CYAN));
    L.s.appendChild(glow(g.rectangle(X + 6, Y - 56, 42, 36, o(AMBER)), AMBER));
    L.s.appendChild(glow(g.linearPath([[X + 48, Y - 38], [X + 70, Y - 18]], o(CYAN)), CYAN));
    [[-40, -30], [-56, -14], [-38, 2]].forEach(([dx, dy]) => L.s.appendChild(glow(g.line(X + dx - 30, Y + dy, X + dx, Y + dy, o(LIME)), LIME)));
  }
  window.DOODLED = true;
});
