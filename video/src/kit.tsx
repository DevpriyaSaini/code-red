import React from "react";
import { AbsoluteFill, Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { Rough, RoughShape } from "./rough";

/* ================================================================== palette (deck neon) */
export const C = {
  night: "#07090f",
  navy: "#10142a",
  ink: "#eef2ff",
  muted: "#8e98b8",
  lime: "#c8ff3d",
  coral: "#ff4d6d",
  amber: "#ffc53d",
  cyan: "#38e1ff",
  violet: "#9b7bff",
  teal: "#38e1ff",
  pink: "#ff4d6d",
};
export const TITLE = "Unbounded, sans-serif";
export const NUM = "Unbounded, sans-serif";
export const HAND = "'Caveat Brush', cursive";
export const UI = "Inter, system-ui, sans-serif";
export const MONO = "'JetBrains Mono', monospace";
export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/* ================================================================== time */
export const useT = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  return f / fps;
};
export const usePop = (at: number, damping = 12, stiffness = 170) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: f - at * fps, fps, config: { damping, stiffness, mass: 0.6 } });
};
export const useProg = (at: number, len: number, ease = Easing.out(Easing.cubic)) => {
  const t = useT();
  return interpolate(t, [at, at + len], [0, 1], { ...clamp, easing: ease });
};
export const ramp = (t: number, a: number, b: number, v0 = 0, v1 = 1, ease = Easing.inOut(Easing.cubic)) =>
  interpolate(t, [a, b], [v0, v1], { ...clamp, easing: ease });

/* ================================================================== words */
export type W = { w: string; s: number; e: number };
export const wt = (ws: W[], re: RegExp, n = 0) => {
  const hits = ws.filter((w) => re.test(w.w));
  if (!hits[n]) throw new Error(`word ${re} #${n} not found in: ${ws.map((w) => w.w).join(" ")}`);
  return hits[n].s;
};

/* ================================================================== backgrounds */
export const Night: React.FC<{ glow?: string }> = ({ glow = C.teal }) => (
  <AbsoluteFill style={{ background: `radial-gradient(ellipse 70% 60% at 50% 45%, ${C.navy} 0%, ${C.night} 70%, #05070F 100%)` }}>
    <AbsoluteFill style={{ background: `radial-gradient(ellipse 40% 30% at 20% 15%, ${glow}12, transparent), radial-gradient(ellipse 35% 30% at 85% 85%, ${C.pink}10, transparent)` }} />
    <AbsoluteFill
      style={{
        opacity: 0.18,
        backgroundImage: `linear-gradient(${C.teal}22 1px, transparent 1px), linear-gradient(90deg, ${C.teal}22 1px, transparent 1px)`,
        backgroundSize: "80px 80px",
        maskImage: "radial-gradient(ellipse 60% 55% at 50% 50%, #000 20%, transparent 80%)",
      }}
    />
  </AbsoluteFill>
);

/** Film grain + vignette, on top of everything. */
export const Grain: React.FC<{ amount?: number }> = ({ amount = 0.09 }) => {
  const f = useCurrentFrame();
  const seed = f % 6;
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <svg width={1920} height={1080} style={{ position: "absolute", opacity: amount, mixBlendMode: "overlay" }}>
        <filter id={`grain${seed}`}>
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves={2} seed={seed * 13} />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width={1920} height={1080} filter={`url(#grain${seed})`} />
      </svg>
      <AbsoluteFill style={{ boxShadow: "inset 0 0 260px 40px #000c" }} />
    </AbsoluteFill>
  );
};

/** Cinematic letterbox; k = 1 bars fully in (2.39:1), 0 = gone. */
export const Letterbox: React.FC<{ k: number }> = ({ k }) => {
  const h = 138 * k;
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <div style={{ position: "absolute", left: 0, top: 0, width: 1920, height: h, background: "#000" }} />
      <div style={{ position: "absolute", left: 0, bottom: 0, width: 1920, height: h, background: "#000" }} />
    </AbsoluteFill>
  );
};

/* ================================================================== neon text */
export const glow = (c: string, s = 1) => `0 0 ${6 * s}px ${c}cc, 0 0 ${18 * s}px ${c}88, 0 0 ${40 * s}px ${c}44`;

/** Text that types on letter by letter (cyber) or wipes (hand). */
export const Type: React.FC<{ at: number; text: string; cps?: number; style?: React.CSSProperties; caret?: boolean }> = ({ at, text, cps = 28, style, caret = true }) => {
  const t = useT();
  if (t < at) return null;
  const n = Math.min(text.length, Math.floor((t - at) * cps));
  const blink = Math.floor(t * 2.5) % 2 === 0;
  return (
    <div style={{ whiteSpace: "pre", ...style }}>
      {text.slice(0, n)}
      {caret && (n < text.length || blink) ? <span style={{ opacity: 0.8 }}>▍</span> : null}
    </div>
  );
};

export const Wipe: React.FC<{ at: number; len?: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ at, len = 0.5, children, style }) => {
  const p = useProg(at, len);
  if (p <= 0) return null;
  return <div style={{ clipPath: `inset(-30% ${(1 - p) * 100}% -40% -5%)`, ...style }}>{children}</div>;
};

/* ================================================================== pop / stamp */
export const Pop: React.FC<{ at: number; children: React.ReactNode; style?: React.CSSProperties; rot?: number; from?: number; origin?: string }> = ({ at, children, style, rot = 0, from = 0.4, origin = "50% 50%" }) => {
  const p = usePop(at);
  const t = useT();
  if (t < at) return <div style={{ position: "absolute", visibility: "hidden", ...style }}>{children}</div>;
  return (
    <div style={{ position: "absolute", transform: `scale(${from + (1 - from) * p}) rotate(${rot + (1 - p) * 8}deg)`, opacity: Math.min(1, p * 2.5), transformOrigin: origin, ...style }}>
      {children}
    </div>
  );
};

/** Big stamp: drops from 2.2x with a shake. */
export const Stamp: React.FC<{ at: number; children: React.ReactNode; style?: React.CSSProperties; rot?: number }> = ({ at, children, style, rot = -4 }) => {
  const t = useT();
  const p = usePop(at, 14, 260);
  if (t < at) return null;
  const sh = t - at < 0.25 ? Math.sin((t - at) * 90) * 6 * (1 - (t - at) / 0.25) : 0;
  return (
    <div style={{ position: "absolute", transform: `translate(${sh}px, ${sh * 0.6}px) scale(${2.2 - 1.2 * p}) rotate(${rot}deg)`, opacity: Math.min(1, p * 3), ...style }}>
      {children}
    </div>
  );
};

/* ================================================================== neon doodles (rough.js) */
export const Neon: React.FC<{ at: number; len?: number; shapes: RoughShape[]; color: string; w?: number; h?: number; style?: React.CSSProperties; sw?: number }> = ({
  at, len = 0.5, shapes, color, w = 1920, h = 1080, style, sw = 4,
}) => {
  const p = useProg(at, len);
  const f = useCurrentFrame();
  if (p <= 0) return null;
  return (
    <div style={{ position: "absolute", left: 0, top: 0, filter: `drop-shadow(0 0 6px ${color}) drop-shadow(0 0 16px ${color}88)`, ...style }}>
      <Rough shapes={shapes.map((s) => ({ ...s, o: { stroke: color, strokeWidth: sw, roughness: 1.6, ...(s.o ?? {}) } }) as RoughShape)} w={w} h={h} progress={p} boil={p >= 1 ? Math.floor(f / 5) % 3 : 0} />
    </div>
  );
};

export const Circle: React.FC<{ at: number; x: number; y: number; w: number; h: number; c?: string; len?: number }> = ({ at, x, y, w, h, c = C.pink, len = 0.55 }) => (
  <Neon at={at} len={len} color={c} shapes={[{ k: "ellipse", x, y, w, h, o: { roughness: 2.2 } }, { k: "ellipse", x: x + 4, y: y - 3, w: w * 1.04, h: h * 0.97, o: { roughness: 2.6, strokeWidth: 2 } }]} />
);

export const Arrow: React.FC<{ at: number; pts: [number, number][]; c?: string; len?: number; sw?: number }> = ({ at, pts, c = C.lime, len = 0.45, sw = 4 }) => {
  const [x, y] = pts[pts.length - 1];
  const [px, py] = pts[pts.length - 2];
  const a = Math.atan2(y - py, x - px);
  const hl = 26;
  const h1 = [x - hl * Math.cos(a - 0.5), y - hl * Math.sin(a - 0.5)];
  const h2 = [x - hl * Math.cos(a + 0.5), y - hl * Math.sin(a + 0.5)];
  return (
    <Neon at={at} len={len} color={c} sw={sw} shapes={[{ k: "curve", pts }, { k: "path", d: `M${h1[0]} ${h1[1]} L${x} ${y} L${h2[0]} ${h2[1]}`, o: { roughness: 1.1 } }]} />
  );
};

export const Underline: React.FC<{ at: number; x: number; y: number; w: number; c?: string; len?: number }> = ({ at, x, y, w, c = C.lime, len = 0.35 }) => (
  <Neon at={at} len={len} color={c} shapes={[{ k: "curve", pts: [[x, y], [x + w * 0.3, y + 5], [x + w * 0.65, y - 3], [x + w, y + 4]] }]} />
);

/* ================================================================== tag chip */
export const Chip: React.FC<{ c: string; children: React.ReactNode; size?: number; style?: React.CSSProperties; solid?: boolean }> = ({ c, children, size = 30, style, solid }) => (
  <div
    style={{
      display: "inline-flex", alignItems: "center", gap: 12, padding: `${size * 0.28}px ${size * 0.7}px`, borderRadius: 999,
      border: `3px solid ${c}`, color: solid ? C.night : c, background: solid ? c : `${C.night}d8`, fontFamily: TITLE, fontSize: size,
      boxShadow: glow(c, 0.6), whiteSpace: "nowrap", letterSpacing: 1, ...style,
    }}
  >
    {children}
  </div>
);

/* ================================================================== polaroid */
export const Polaroid: React.FC<{ src: string; w: number; h: number; label?: string; tape?: string; rot?: number; style?: React.CSSProperties; zoom?: number; children?: React.ReactNode }> = ({
  src, w, h, label, tape = C.lime, rot = 0, style, zoom = 1, children,
}) => (
  <div style={{ position: "absolute", width: w, padding: 14, paddingBottom: label ? 58 : 14, background: "#F2F0EA", transform: `rotate(${rot}deg)`, boxShadow: "10px 16px 30px #000a", ...style }}>
    <div style={{ width: w, height: h, overflow: "hidden", position: "relative" }}>
      <Img src={staticFile(src)} style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${zoom})` }} />
      {children}
    </div>
    {label && <div style={{ position: "absolute", left: 18, bottom: 12, fontFamily: HAND, fontWeight: 700, fontSize: 32, color: "#1B2033" }}>{label}</div>}
    <div style={{ position: "absolute", top: -16, left: w / 2 - 50, width: 130, height: 34, background: tape + "bb", transform: "rotate(-4deg)" }} />
  </div>
);

/* ================================================================== subtitles */
const chunk = (ws: W[], maxW = 7) => {
  const out: W[][] = [];
  let cur: W[] = [];
  ws.forEach((w) => {
    cur.push(w);
    if (cur.length >= maxW || (/[.,!?]$/.test(w.w) && cur.length >= 3)) {
      out.push(cur);
      cur = [];
    }
  });
  if (cur.length) out.push(cur);
  return out;
};
export const Subs: React.FC<{ words: W[]; bottom?: number; size?: number; keys?: RegExp; dim?: boolean }> = ({
  words, bottom = 40, size = 40, keys = /HopperEye|sensor|Kardhani|Chennai|Saidapet|67|100|10|11|3,000|8%|nine|beats|zero|nothing|nobody|WhatsApp|YOLO|doorstep|street|ward|mock|demo/i, dim,
}) => {
  const t = useT();
  const chunks = chunk(words);
  const cur = chunks.find((c, i) => {
    const end = i + 1 < chunks.length ? Math.min(chunks[i + 1][0].s, c[c.length - 1].e + 0.9) : c[c.length - 1].e + 0.7;
    return t >= c[0].s - 0.06 && t < end;
  });
  if (!cur) return null;
  return (
    <div style={{ position: "absolute", left: 0, width: 1920, bottom, display: "flex", justifyContent: "center", pointerEvents: "none" }}>
      <div style={{ background: dim ? "transparent" : "#070A14c8", borderRadius: 14, padding: "6px 24px 9px", fontFamily: UI, fontWeight: 600, fontSize: size, color: C.ink, letterSpacing: 0.2 }}>
        {cur.map((w, i) => {
          const on = t >= w.s;
          const key = keys.test(w.w);
          return (
            <span key={i} style={{ color: key && on ? C.lime : on ? C.ink : C.ink + "70", textShadow: key && on ? glow(C.lime, 0.35) : "none" }}>
              {w.w}{" "}
            </span>
          );
        })}
      </div>
    </div>
  );
};

/* ================================================================== section card "JOB 01 · DOORSTEP" */
export const JobCard: React.FC<{ at: number; n: string; name: string; c: string; out: number }> = ({ at, n, name, c, out }) => {
  const t = useT();
  const p = useProg(at, 0.35);
  const o = 1 - ramp(t, out, out + 0.3);
  if (t < at || o <= 0) return null;
  return (
    <AbsoluteFill style={{ opacity: o, background: `${C.night}${Math.round(0xe0 * o).toString(16).padStart(2, "0")}`, alignItems: "center", justifyContent: "center" }}>
      <div style={{ transform: `translateY(${(1 - p) * 30}px)`, opacity: p, textAlign: "center" }}>
        <div style={{ fontFamily: NUM, fontSize: 40, color: C.muted, letterSpacing: 14 }}>JOB {n}</div>
        <div style={{ fontFamily: TITLE, fontSize: 150, color: c, textShadow: glow(c, 1.2), letterSpacing: 8 }}>{name}</div>
      </div>
    </AbsoluteFill>
  );
};

/* ================================================================== screen recording frame (browser window with 3D tilt) */
export const Browser: React.FC<{ children: React.ReactNode; url: string; style?: React.CSSProperties; c?: string }> = ({ children, url, style, c = C.teal }) => (
  <div style={{ position: "absolute", width: 1920, height: 1080 + 56, borderRadius: 22, overflow: "hidden", background: "#0A0E1A", boxShadow: `0 40px 120px #000c, 0 0 0 2px ${c}66, 0 0 60px ${c}33`, ...style }}>
    <div style={{ height: 56, display: "flex", alignItems: "center", gap: 12, padding: "0 22px", background: "#141A2C" }}>
      {["#FF5F57", "#FEBC2E", "#28C840"].map((k) => <div key={k} style={{ width: 16, height: 16, borderRadius: 9, background: k }} />)}
      <div style={{ marginLeft: 24, flex: 1, maxWidth: 760, height: 34, borderRadius: 17, background: "#0B0F1C", color: C.muted, fontFamily: UI, fontSize: 20, display: "flex", alignItems: "center", padding: "0 20px" }}>🔒 {url}</div>
    </div>
    <div style={{ position: "relative", width: 1920, height: 1080, overflow: "hidden" }}>{children}</div>
  </div>
);
