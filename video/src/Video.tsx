import React from "react";
import { AbsoluteFill, Audio, Easing, Img, OffthreadVideo, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import { useFonts } from "./rough";
import {
  Arrow, C, Chip, Circle, Grain, HAND, MONO, Neon, Pop, Stamp, Subs, TITLE, UI, Underline, W, Wipe, clamp, glow, ramp, useProg, useT, wt,
} from "./kit";
import SC from "./scenes.json";
import TL from "./timeline.json";
import CLICKS from "../public/rec/clicks.json";

export const FPS = 30;
export const TOTAL = TL.total;
const f = (s: number) => Math.round(s * FPS);
type Key = keyof typeof SC;
const SCN = Object.fromEntries(TL.scenes.map((s) => [s.key, s])) as Record<string, { key: string; vis: number; start: number; dur: number }>;

/** words of a scene, timed relative to the scene's visible start (its Sequence) */
const useWords = (key: Key) => {
  const s = SCN[key];
  const lead = s.start - s.vis;
  const words: W[] = SC[key].words.map((w) => ({ w: w.w, s: w.s + lead, e: w.e + lead }));
  const at = (re: RegExp, n = 0) => wt(words, re, n);
  return { words, at, lead, end: lead + s.dur };
};

const KEYS = /SwiftGrid|nearest|fastest|predicted|LightGBM|OR-Tools|thirty|sixteen|twenty-three|ten|milliseconds|open|rain|six|why|idle|fourteen|late|honest|together|substitutes|Same|offline|one/i;

/* ================================================================== shared bits */
const Bg: React.FC<{ a?: string; b?: string }> = ({ a = C.lime, b = C.violet }) => (
  <AbsoluteFill style={{ background: "#05060b" }}>
    <AbsoluteFill style={{ background: `radial-gradient(circle at 82% 18%, ${C.amber}26, transparent 38%), radial-gradient(circle at 8% 92%, ${b}26, transparent 40%), radial-gradient(circle at 50% 50%, ${a}0a, transparent 60%)` }} />
  </AbsoluteFill>
);

const Note: React.FC<{ at: number; x: number; y: number; c?: string; size?: number; rot?: number; children: React.ReactNode }> = ({ at, x, y, c = C.lime, size = 54, rot = -4, children }) => (
  <Wipe at={at} len={0.45} style={{ position: "absolute", left: x, top: y, fontFamily: HAND, fontSize: size, color: c, transform: `rotate(${rot}deg)`, textShadow: glow(c, 0.35), whiteSpace: "nowrap" }}>
    {children}
  </Wipe>
);

const SceneFade: React.FC<{ children: React.ReactNode; dur: number; inLen?: number; outLen?: number }> = ({ children, dur, inLen = 0.3, outLen = 0.25 }) => {
  const t = useT();
  const o = Math.min(ramp(t, 0, inLen), 1 - ramp(t, dur - outLen, dur));
  const s = 1.04 - 0.04 * ramp(t, 0, 0.5);
  return <AbsoluteFill style={{ opacity: o, transform: `scale(${s})` }}>{children}</AbsoluteFill>;
};

const Logo: React.FC<{ size?: number }> = ({ size = 120 }) => (
  <div style={{ display: "flex", alignItems: "center", gap: size * 0.28 }}>
    <div style={{ width: size * 0.9, height: size * 0.9, borderRadius: size * 0.22, border: `${size * 0.055}px solid ${C.lime}`, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: glow(C.lime, 0.5), background: "#0b0f06" }}>
      <svg width={size * 0.56} height={size * 0.56} viewBox="0 0 24 24" fill="none" stroke={C.lime} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 17l6-6 4 4 8-8" /><path d="M14 7h7v7" />
      </svg>
    </div>
    <div style={{ fontFamily: TITLE, fontWeight: 800, fontSize: size, letterSpacing: -size * 0.03, color: C.ink, lineHeight: 1 }}>
      Swift<span style={{ color: C.lime, textShadow: glow(C.lime, 0.45) }}>Grid</span>
    </div>
  </div>
);

/** fake cursor + click ripple driven by recorder click log (clip time → scene time) */
const Cursor: React.FC<{ clicks: { x: number; y: number; t: number }[]; map: (ct: number) => number; from: [number, number] }> = ({ clicks, map, from }) => {
  const t = useT();
  const pts = clicks.map((c) => ({ x: c.x, y: c.y, t: map(c.t) }));
  let x = from[0], y = from[1];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const k = ramp(t, p.t - 0.55, p.t - 0.05, 0, 1, Easing.inOut(Easing.cubic));
    x += (p.x - x) * k;
    y += (p.y - y) * k;
  }
  return (
    <>
      {pts.map((p, i) => {
        const k = ramp(t, p.t, p.t + 0.5, 0, 1, Easing.out(Easing.cubic));
        if (t < p.t || k >= 1) return null;
        return <div key={i} style={{ position: "absolute", left: p.x - 50 * k, top: p.y - 50 * k, width: 100 * k, height: 100 * k, borderRadius: 999, border: `5px solid ${C.lime}`, opacity: 1 - k }} />;
      })}
      <svg width={44} height={52} viewBox="0 0 22 26" style={{ position: "absolute", left: x - 4, top: y - 2, filter: "drop-shadow(0 3px 6px #000c)" }}>
        <path d="M2 2 L2 21 L7 16.5 L10.5 24 L14 22.5 L10.5 15.5 L17 15.5 Z" fill="#fff" stroke="#000" strokeWidth={1.4} strokeLinejoin="round" />
      </svg>
    </>
  );
};

/** browser chrome around a recording, with an inner 1920x1080 coordinate space */
const Frame: React.FC<{ url: string; children: React.ReactNode; zoom?: number; ox?: number; oy?: number; c?: string }> = ({ url, children, zoom = 1, ox = 960, oy = 540, c = C.lime }) => {
  const S = 0.86;
  return (
    <div style={{ position: "absolute", left: 960 - (1920 * S) / 2, top: 34, width: 1920 * S, height: (1080 + 48) * S, borderRadius: 18, overflow: "hidden", boxShadow: `0 30px 90px #000d, 0 0 0 2px ${c}77, 0 0 50px ${c}30`, background: "#0a0c14" }}>
      <div style={{ height: 48 * S, display: "flex", alignItems: "center", gap: 10, padding: "0 18px", background: "#141826" }}>
        {["#FF5F57", "#FEBC2E", "#28C840"].map((k) => <div key={k} style={{ width: 13, height: 13, borderRadius: 9, background: k }} />)}
        <div style={{ marginLeft: 18, width: 560, height: 28, borderRadius: 14, background: "#0b0e18", color: C.muted, fontFamily: UI, fontSize: 17, display: "flex", alignItems: "center", padding: "0 16px" }}>{url}</div>
      </div>
      <div style={{ position: "relative", width: 1920 * S, height: 1080 * S, overflow: "hidden" }}>
        <div style={{ position: "absolute", width: 1920, height: 1080, transform: `scale(${S}) `, transformOrigin: "0 0" }}>
          <div style={{ position: "absolute", width: 1920, height: 1080, transform: `scale(${zoom})`, transformOrigin: `${ox}px ${oy}px` }}>{children}</div>
        </div>
      </div>
    </div>
  );
};

const Clip: React.FC<{ src: string; from: number; at: number; len: number; rate?: number }> = ({ src, from, at, len, rate = 1 }) => (
  <Sequence from={f(at)} durationInFrames={f(len)} layout="none">
    <OffthreadVideo src={staticFile(src)} trimBefore={f(from)} playbackRate={rate} muted style={{ position: "absolute", width: 1920, height: 1080 }} />
  </Sequence>
);

const Sfx: React.FC<{ at: number; s: string; v?: number }> = ({ at, s, v = 0.5 }) => (
  <Sequence from={Math.max(0, f(at))} layout="none"><Audio src={staticFile(`sfx/${s}.wav`)} volume={v} /></Sequence>
);

/* ================================================================== 1 · cold open */
const S1: React.FC = () => {
  const { at, words, end } = useWords("s1");
  const t = useT();
  const tEx = at(/Except/);
  // 10:00 runs down (accelerating) to 0:00, then counts up as late
  const k = ramp(t, 0.3, tEx - 0.15, 0, 1, Easing.in(Easing.quad));
  const late = t > tEx - 0.15;
  const secs = late ? Math.min(15 * 60, ramp(t, tEx - 0.15, tEx + 1.2, 0, 15 * 60, Easing.out(Easing.cubic))) : 600 * (1 - k);
  const mm = Math.floor(secs / 60), ss = Math.floor(secs % 60);
  const shake = late && t - tEx < 0.4 ? Math.sin((t - tEx) * 80) * 14 * (1 - (t - tEx) / 0.4) : 0;
  const col = late ? C.coral : C.lime;
  return (
    <SceneFade dur={end + 0.6}>
      <Bg a={col} />
      <div style={{ position: "absolute", left: 960 - 230, top: 90, width: 460, height: 900, borderRadius: 64, background: "#0c0f18", border: "10px solid #1c2133", boxShadow: `0 40px 120px #000, 0 0 80px ${col}22`, transform: `translateX(${shake}px) rotate(${shake * 0.08}deg)`, overflow: "hidden" }}>
        <div style={{ position: "absolute", left: 160, top: 14, width: 120, height: 30, borderRadius: 16, background: "#000" }} />
        <div style={{ padding: "70px 34px 0", fontFamily: UI, color: C.ink }}>
          <div style={{ fontFamily: TITLE, fontWeight: 700, fontSize: 30 }}>Your order</div>
          <div style={{ fontSize: 20, color: C.muted, marginTop: 6 }}>milk · bread · eggs</div>
          <div style={{ marginTop: 60, fontSize: 24, letterSpacing: 4, color: C.muted, fontFamily: MONO }}>{late ? "RUNNING LATE" : "ARRIVING IN"}</div>
          <div style={{ fontFamily: TITLE, fontWeight: 800, fontSize: late ? 92 : 120, color: col, textShadow: glow(col, 0.7), marginTop: 8, whiteSpace: "nowrap" }}>
            {late ? `+${mm}:${String(ss).padStart(2, "0")}` : `${mm}:${String(ss).padStart(2, "0")}`}
          </div>
          <div style={{ marginTop: 40, height: 12, borderRadius: 6, background: "#1c2133", overflow: "hidden" }}>
            <div style={{ width: `${late ? 100 : k * 100}%`, height: "100%", background: col }} />
          </div>
          <div style={{ marginTop: 50, display: "flex", flexDirection: "column", gap: 22, fontSize: 22 }}>
            {["Order placed", "Packing at store", "Rider on the way"].map((s, i) => (
              <div key={s} style={{ display: "flex", alignItems: "center", gap: 14, color: i < 2 || late ? C.ink : C.muted }}>
                <div style={{ width: 22, height: 22, borderRadius: 12, background: i < 2 ? C.lime : late ? C.coral : "#1c2133" }} />{s}
              </div>
            ))}
          </div>
        </div>
      </div>
      <Stamp at={tEx + 0.1} style={{ left: 1290, top: 380 }} rot={-8}>
        <div style={{ fontFamily: TITLE, fontWeight: 800, fontSize: 64, color: C.coral, border: `6px solid ${C.coral}`, padding: "6px 26px", borderRadius: 12, boxShadow: glow(C.coral, 0.6) }}>+15 MIN LATE</div>
      </Stamp>
      <Pop at={0.25} style={{ left: 90, top: 330 }} rot={-6}>
        <div style={{ fontFamily: TITLE, fontWeight: 800, fontSize: 80, color: C.ink, lineHeight: 1 }}>10-minute<br /><span style={{ color: C.lime }}>delivery.</span></div>
      </Pop>
      <Note at={at(/not/) + 0.2} x={1310} y={560} c={C.amber} size={62} rot={-6}>sound familiar?</Note>
      <Arrow at={at(/not/) + 0.5} pts={[[1330, 640], [1260, 700], [1170, 720]]} c={C.amber} />
      <Subs words={words} keys={KEYS} />
      <Sfx at={tEx} s="stamp" v={0.7} />
    </SceneFade>
  );
};

/* ================================================================== 2 · the problem, on the real map */
const S2: React.FC = () => {
  const { at, words, end } = useWords("s2");
  const t = useT();
  const z = 1.12 + 0.1 * ramp(t, 0, end, 0, 1, Easing.inOut(Easing.sin));
  const late = at(/late/);
  return (
    <SceneFade dur={end + 0.9}>
      <AbsoluteFill style={{ background: "#000" }} />
      <div style={{ position: "absolute", left: 960 - 800 * z, top: 540 - 500 * z - 40, width: 1600, height: 1000, transform: `scale(${z})`, transformOrigin: "0 0" }}>
        <Img src={staticFile("art/map_story.png")} style={{ width: 1600, height: 1000, filter: `brightness(${0.55 + 0.45 * ramp(t, 0.2, 1.5)})` }} />
        <Neon at={at(/fourteen/)} color={C.coral} w={1600} h={1000} shapes={[{ k: "ellipse", x: 480, y: 815, w: 470, h: 140, o: { roughness: 2.2 } }, { k: "ellipse", x: 235, y: 700, w: 130, h: 130, o: { roughness: 2.2 } }]} />
        <Neon at={at(/idle/) - 0.2} color={C.lime} w={1600} h={1000} shapes={[{ k: "ellipse", x: 1162, y: 580, w: 330, h: 120, o: { roughness: 2.2 } }, { k: "ellipse", x: 1340, y: 465, w: 120, h: 120, o: { roughness: 2.2 } }]} />
        <Note at={at(/rule/)} x={690} y={660} c={C.amber} size={60} rot={-7}>nearest ≠ fastest!</Note>
        <Arrow at={at(/rule/) + 0.3} pts={[[760, 720], [640, 760], [560, 790]]} c={C.amber} />
      </div>
      <Pop at={0.1} style={{ left: 70, top: 60 }} rot={-3}>
        <Chip c={C.amber} size={30}>7:30 PM · BENGALURU · RUSH</Chip>
      </Pop>
      <Pop at={at(/fourteen/) + 0.2} style={{ left: 70, top: 150 }}><Chip c={C.coral} size={26}>A · TODAY: NEAREST STORE</Chip></Pop>
      <Pop at={at(/idle/)} style={{ left: 70, top: 220 }}><Chip c={C.lime} size={26}>B · IDLE, 2.0 KM AWAY</Chip></Pop>
      <Stamp at={late} style={{ left: 1260, top: 140 }} rot={-6}>
        <div style={{ fontFamily: TITLE, fontWeight: 800, fontSize: 70, color: C.coral, border: `6px solid ${C.coral}`, padding: "4px 26px", borderRadius: 12, background: "#000b", boxShadow: glow(C.coral, 0.6) }}>LATE</div>
      </Stamp>
      <Sfx at={late} s="stamp" v={0.6} />
      <Subs words={words} keys={KEYS} />
    </SceneFade>
  );
};

/* ================================================================== 3 · title hit */
const S3: React.FC = () => {
  const { at, words, end } = useWords("s3");
  const t = useT();
  const hit = at(/SwiftGrid/);
  const sw = ramp(t, 0, hit, 0, 1, Easing.out(Easing.cubic));
  const flash = t > hit ? 1 - ramp(t, hit, hit + 0.35) : 0;
  return (
    <SceneFade dur={end + 0.8} inLen={0.15}>
      <Bg />
      <div style={{ position: "absolute", left: 0, top: 0, width: 1920, height: 1080, perspective: 1600 }}>
        <Img src={staticFile("art/map_persp.png")} style={{ position: "absolute", left: -60, top: 20 + 100 * (1 - sw), width: 2040, height: 1148, opacity: 0.85 * sw, transform: `rotateX(${(1 - sw) * 35}deg) rotateZ(${(1 - sw) * -6}deg) scale(${1.1 - 0.1 * sw})`, transformOrigin: "60% 70%" }} />
      </div>
      <AbsoluteFill style={{ background: "linear-gradient(90deg, #05060bf2 0%, #05060bc0 42%, transparent 70%)" }} />
      <Stamp at={hit} style={{ left: 130, top: 330 }} rot={0}>
        <Logo size={150} />
      </Stamp>
      <Wipe at={at(/dispatches/)} len={0.6} style={{ position: "absolute", left: 140, top: 560, fontFamily: TITLE, fontWeight: 700, fontSize: 56, color: C.ink, lineHeight: 1.25 }}>
        Dispatch on <span style={{ color: C.lime }}>predicted time</span>,<br />
        not <span style={{ color: C.coral, position: "relative" }}>distance.</span>
      </Wipe>
      <Neon at={at(/distance/) + 0.2} color={C.coral} shapes={[{ k: "line", x1: 300, y1: 682, x2: 640, y2: 672 }]} sw={6} />
      <AbsoluteFill style={{ background: C.lime, opacity: flash * 0.35, mixBlendMode: "screen" }} />
      <Subs words={words} keys={KEYS} />
    </SceneFade>
  );
};

/* ================================================================== 4 · how it works */
const Icon: React.FC<{ d: string; c: string; size?: number }> = ({ d, c, size = 52 }) => (
  <div style={{ width: size, height: size, borderRadius: size, border: `3px solid ${c}`, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: glow(c, 0.3) }}>
    <svg width={size * 0.55} height={size * 0.55} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
  </div>
);
const Lever: React.FC<{ at: number; x: number; c: string; tag: string; title: string; body: string; icon: string }> = ({ at, x, c, tag, title, body, icon }) => (
  <>
    <Pop at={at} style={{ left: x, top: 560, width: 400, height: 300 }} from={0.7}>
      <div style={{ width: 400, height: 300, padding: "26px 28px", boxSizing: "border-box", background: `linear-gradient(160deg, ${c}1f, #0b0d16ee 60%)`, fontFamily: UI, color: C.ink }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <Icon d={icon} c={c} />
          <div style={{ fontFamily: MONO, fontSize: 20, color: c, border: `2px solid ${c}`, borderRadius: 999, padding: "3px 14px", letterSpacing: 2 }}>{tag}</div>
        </div>
        <div style={{ fontFamily: TITLE, fontWeight: 700, fontSize: 34, marginTop: 22, lineHeight: 1.15 }}>{title}</div>
        <div style={{ fontSize: 24, color: "#c3cbe3", marginTop: 14, lineHeight: 1.35 }}>{body}</div>
      </div>
    </Pop>
    <Neon at={at + 0.05} len={0.6} color={c} sw={3.5} shapes={[{ k: "rect", x: x, y: 560, w: 400, h: 300, o: { roughness: 1.4 } }]} />
  </>
);

const S4: React.FC = () => {
  const { at, words, end } = useWords("s4");
  const t = useT();
  const parts: [string, string, number][] = [
    ["ETA = max(", C.ink, 0.3],
    ["pack-ready", C.amber, at(/pack/)],
    [", ", C.ink, at(/pack/)],
    ["rider-arrival", C.cyan, at(/rider/, 1)],
    [") + handoff + ", C.ink, at(/rider/, 1)],
    ["road", C.ink, at(/road/)],
  ];
  return (
    <SceneFade dur={end + 1.0}>
      <Bg a={C.violet} />
      <Wipe at={0.2} style={{ position: "absolute", left: 120, top: 70, fontFamily: MONO, letterSpacing: 6, fontSize: 26, color: C.muted }}>FOR EVERY ORDER · EVERY STORE × RIDER PAIR</Wipe>
      <div style={{ position: "absolute", left: 120, top: 140, fontFamily: MONO, fontWeight: 700, fontSize: 54, whiteSpace: "pre" }}>
        {parts.map(([s, c, a], i) => {
          const on = t >= a;
          return <span key={i} style={{ color: on ? c : "#2a3047", textShadow: on && c !== C.ink ? glow(c, 0.5) : "none" }}>{s}</span>;
        })}
      </div>
      <Underline at={at(/LightGBM/)} x={300} y={225} w={1150} c={C.violet} />
      <Pop at={at(/LightGBM/)} style={{ left: 120, top: 280 }} rot={-2}><Chip c={C.violet} size={30}>all predicted by LightGBM</Chip></Pop>
      <Pop at={at(/OR-Tools/)} style={{ left: 760, top: 280 }} rot={2}><Chip c={C.lime} size={30}>OR-Tools assigns all open orders together</Chip></Pop>
      <Lever at={at(/OR-Tools/) + 0.3} x={120} c={C.lime} tag="CORE" icon="M13 2 3 14h9l-1 8 10-12h-9l1-8z" title="Joint store + rider" body="global assignment, every 10 s" />
      <Lever at={at(/batches/)} x={560} c={C.cyan} tag="LEVER 2" icon="M5 18a2.5 2.5 0 1 0 0-.01M19 18a2.5 2.5 0 1 0 0-.01M5 18h4l3-6h4l3 6M12 12V6h4" title="Smart batching" body="same store, same direction, one trip" />
      <Lever at={at(/moves/)} x={1000} c={C.violet} tag="LEVER 3" icon="M3 17l6-6 4 4 8-8M14 7h7v7" title="Repositioning" body="idle riders move before the surge" />
      <Lever at={at(/stock/)} x={1440} c={C.amber} tag="LEVER 4" icon="M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8" title="Stock-out recovery" body="substitute or split, never cancel" />
      <Note at={at(/substitutes/)} x={1400} y={890} c={C.amber} size={46} rot={-4}>no cancels!</Note>
      {[at(/OR-Tools/) + 0.3, at(/batches/), at(/moves/), at(/stock/)].map((a, i) => <Sfx key={i} at={a} s="pop" v={0.45} />)}
      <Subs words={words} keys={KEYS} />
    </SceneFade>
  );
};

/* ================================================================== 5 · live demo */
const S5: React.FC = () => {
  const { at, words, end, lead } = useWords("s5");
  const t = useT();
  const L = lead;
  // cut points (sequence time)
  const tB = L + 15.4, tC = L + 17.0, tD = L + 20.9, tEnd = end + 1.0;
  const fromA = 8.6, fromB = 2.6, fromC = 2.95, fromD = 0.3;
  const zD = ramp(t, at(/decision/) - 0.5, at(/decision/) + 0.3, 1, 1.75);
  const zLR = t < tB ? 1 + 0.06 * ramp(t, at(/Left/), at(/Left/) + 1.5) : 1;
  const inD = t >= tD;
  return (
    <SceneFade dur={tEnd}>
      <Bg />
      <Frame url="localhost:3000 · Mission Control" zoom={inD ? zD : zLR} ox={inD ? 1650 : 960} oy={inD ? 200 : 560}>
        <Clip src="rec/A.mp4" from={fromA} at={0} len={tB} />
        <Clip src="rec/B.mp4" from={fromB} at={tB} len={tC - tB} />
        <Clip src="rec/C.mp4" from={fromC} at={tC} len={tD - tC} />
        <Clip src="rec/D.mp4" from={fromD} at={tD} len={tEnd - tD} />
        {t < tB && <Cursor clicks={CLICKS.A.slice(3)} map={(c) => c - fromA} from={[1700, 900]} />}
        {t >= tB && t < tC && <Cursor clicks={CLICKS.B} map={(c) => c - fromB + tB} from={[1500, 400]} />}
        {t >= tC && t < tD && <Cursor clicks={CLICKS.C} map={(c) => c - fromC + tC} from={[1655, 191]} />}
        {inD && <Cursor clicks={CLICKS.D} map={(c) => c - fromD + tD} from={[1600, 500]} />}
        {t < tB && (
          <>
            <Neon at={at(/Left/)} color={C.coral} sw={5} shapes={[{ k: "rect", x: 350, y: 140, w: 590, h: 880, o: { roughness: 1.8 } }]} />
            <Neon at={at(/Right/)} color={C.lime} sw={5} shapes={[{ k: "rect", x: 955, y: 140, w: 590, h: 880, o: { roughness: 1.8 } }]} />
          </>
        )}
        {t >= tB && t < tC && <Circle at={tB + 0.6} x={1655} y={191} w={200} h={70} c={C.cyan} />}
        {t >= tC && t < tD && <Circle at={tC + 0.55} x={1655} y={229} w={260} h={70} c={C.cyan} />}
        {inD && <Neon at={at(/tells/)} color={C.lime} sw={4} shapes={[{ k: "rect", x: 1370, y: 100, w: 530, h: 80, o: { roughness: 1.6 } }]} />}
      </Frame>
      {/* chips & notes in screen space */}
      <Pop at={0.2} style={{ left: 60, top: 960 }}><Chip c={C.cyan} size={24}>LIVE DIGITAL TWIN · REAL OSM ROADS</Chip></Pop>
      {t < tB && (
        <>
          <Pop at={at(/Left/)} style={{ left: 330, top: 120 }} rot={-3}><Chip c={C.coral} size={30} solid>A · NEAREST STORE</Chip></Pop>
          <Pop at={at(/Right/)} style={{ left: 870, top: 120 }} rot={3}><Chip c={C.lime} size={30} solid>B · SWIFTGRID</Chip></Pop>
          <Note at={at(/Same/)} x={1200} y={950} c={C.amber} size={50} rot={-3}>same orders · same riders · same seed</Note>
        </>
      )}
      {t >= tB && t < tD && <Note at={tB + 0.7} x={1160} y={330} c={C.cyan} size={64} rot={-6}>{t < tC ? "make it rain!" : "−6 riders!"}</Note>}
      {inD && <Note at={at(/why/) - 0.2} x={760} y={830} c={C.lime} size={60} rot={-4}>every decision explains itself</Note>}
      <Sfx at={tB + 0.8} s="pop" v={0.4} />
      <Sfx at={tC + 0.5} s="pop" v={0.4} />
      <Sfx at={tD} s="whoosh" v={0.3} />
      <Subs words={words} keys={KEYS} />
    </SceneFade>
  );
};

/* ================================================================== 6 · customer app */
const S6: React.FC = () => {
  const { at, words, end, lead } = useWords("s6");
  const t = useT();
  const cut = lead + 3.3;
  const tEnd = end + 0.9;
  const z = t < cut ? 1 : ramp(t, at(/app/) - 0.4, at(/app/) + 0.4, 1.25, 1.9);
  return (
    <SceneFade dur={tEnd}>
      <Bg a={C.cyan} />
      <Frame url="localhost:3000/order · Customer App" zoom={z} ox={420} oy={470} c={C.cyan}>
        <Clip src="rec/E.mp4" from={2.6} at={0} len={cut} rate={11.4 / cut} />
        <Clip src="rec/E.mp4" from={15.0} at={cut} len={tEnd - cut} />
        {t < cut && <Cursor clicks={CLICKS.E} map={(c) => (c - 2.6) * (cut / 11.4)} from={[1300, 700]} />}
        {t >= cut && (
          <>
            <Circle at={at(/honest/) > cut ? at(/honest/) : cut + 0.2} x={360} y={306} w={250} h={110} c={C.lime} />
            <Neon at={at(/nearest/)} color={C.coral} sw={3} shapes={[{ k: "rect", x: 265, y: 455, w: 330, h: 50, o: { roughness: 1.5 } }]} />
            <Underline at={at(/why/) - 0.2} x={280} y={545} w={280} c={C.lime} />
          </>
        )}
      </Frame>
      {t >= cut && (
        <>
          <Note at={at(/honest/) > cut ? at(/honest/) + 0.2 : cut + 0.4} x={1080} y={250} c={C.lime} size={64} rot={-5}>honest ETA at checkout</Note>
          <Note at={at(/picked/)} x={1080} y={600} c={C.amber} size={56} rot={-4}>“nearest would quote…” + why</Note>
          <Arrow at={at(/picked/) + 0.3} pts={[[1070, 660], [960, 700], [880, 690]]} c={C.amber} />
        </>
      )}
      <Subs words={words} keys={KEYS} />
    </SceneFade>
  );
};

/* ================================================================== 7 · proof */
const BARS: [string, number, string][] = [
  ["Baseline · nearest store", 30.1, C.coral],
  ["+ queue-aware store choice", 29.2, C.amber],
  ["+ ML ETA (LightGBM)", 28.7, C.violet],
  ["+ global assignment (OR-Tools)", 20.8, C.lime],
  ["+ order batching", 17.8, C.cyan],
  ["+ predictive repositioning", 16.1, C.lime],
];
const Counter: React.FC<{ at: number; x: number; y: number; c: string; big: string; sub: string; sub2: string }> = ({ at, x, y, c, big, sub, sub2 }) => (
  <>
    <Pop at={at} style={{ left: x, top: y, width: 560, height: 150 }} from={0.6}>
      <div style={{ width: 560, height: 150, padding: "18px 26px", boxSizing: "border-box", background: `linear-gradient(160deg, ${c}22, #0b0d16ee 70%)`, display: "flex", alignItems: "center", gap: 26 }}>
        <div style={{ fontFamily: TITLE, fontWeight: 800, fontSize: 76, color: c, textShadow: glow(c, 0.5), whiteSpace: "nowrap" }}>{big}</div>
        <div style={{ fontFamily: UI, color: C.ink, fontSize: 25, lineHeight: 1.3 }}>{sub}<br /><span style={{ color: C.muted, fontSize: 21 }}>{sub2}</span></div>
      </div>
    </Pop>
    <Neon at={at + 0.05} color={c} sw={3} shapes={[{ k: "rect", x, y, w: 560, h: 150, o: { roughness: 1.3 } }]} />
  </>
);

const S7: React.FC = () => {
  const { at, words, end } = useWords("s7");
  const t = useT();
  const evalOut = ramp(t, 1.6, 2.4);
  const b0 = at(/average/), b1 = at(/sixteen/);
  const open = at(/open/);
  const dim = ramp(t, open - 0.1, open + 0.3) * (1 - ramp(t, end + 0.2, end + 0.6));
  return (
    <SceneFade dur={end + 0.9}>
      <Bg a={C.lime} />
      <Img src={staticFile("art/evaluate_full.png")} style={{ position: "absolute", left: -40 - 120 * ramp(t, 0, 2.4), top: -60, width: 2000 * 1.08, opacity: 1 - 0.85 * evalOut, filter: `blur(${evalOut * 10}px)` }} />
      <Note at={0.4} x={1180} y={560} c={C.lime} size={64} rot={-5}>{t < 2.4 ? "5 seeds, every run logged" : ""}</Note>
      <div style={{ opacity: evalOut }}>
        <div style={{ position: "absolute", left: 100, top: 80, fontFamily: MONO, fontSize: 24, letterSpacing: 5, color: C.muted }}>AVG DELIVERY TIME · EVENING RUSH · MIN</div>
        {BARS.map(([name, v, c], i) => {
          const a = b0 + (i / (BARS.length - 1)) * (b1 - b0 - 0.3);
          const p = ramp(t, a, a + 0.5, 0, 1, Easing.out(Easing.cubic));
          const y = 140 + i * 102;
          return (
            <div key={i} style={{ position: "absolute", left: 100, top: y, opacity: Math.min(1, p * 3) }}>
              <div style={{ fontFamily: UI, fontWeight: 600, fontSize: 26, color: i === 0 ? C.coral : C.ink }}>{name}</div>
              <div style={{ marginTop: 10, height: 34, width: (v / 30.1) * 860 * p, background: `linear-gradient(90deg, ${c}55, ${c})`, borderRadius: 6, boxShadow: glow(c, 0.3) }} />
              <div style={{ position: "absolute", left: (v / 30.1) * 860 * p + 18, top: 34, fontFamily: MONO, fontWeight: 700, fontSize: 32, color: c }}>{v.toFixed(1)}</div>
            </div>
          );
        })}
        <Circle at={b1 + 0.1} x={618} y={702} w={150} h={80} c={C.lime} />
        <Note at={b1 + 0.3} x={420} y={790} c={C.lime} size={52} rot={-3}>same orders, ~half the wait</Note>
        <Counter at={b1} x={1240} y={130} c={C.lime} big="−46%" sub="avg delivery time" sub2="30.3 → 16.4 min · 5 seeds" />
        <Counter at={at(/twenty-three/)} x={1240} y={320} c={C.amber} big="−23%" sub="cost per order" sub2="₹74 → ₹57" />
        <Counter at={at(/milliseconds/) - 0.2} x={1240} y={510} c={C.cyan} big="<10ms" sub="per decision" sub2={t > at(/fifteen/) ? "1,486 active orders" : "p95, rush & stress"} />
      </div>
      <AbsoluteFill style={{ background: "#05060b", opacity: dim * 0.82 }} />
      {t > open - 0.1 && (
        <Stamp at={open} style={{ left: 330, top: 330 }} rot={-3}>
          <div style={{ width: 1260, padding: "34px 44px", boxSizing: "border-box", background: "#120a10", border: `5px solid ${C.coral}`, borderRadius: 18, boxShadow: glow(C.coral, 0.5), fontFamily: UI, color: C.ink }}>
            <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
              <div style={{ fontFamily: TITLE, fontWeight: 800, fontSize: 34, color: "#000", background: C.coral, borderRadius: 999, padding: "6px 24px" }}>OPEN</div>
              <div style={{ fontFamily: MONO, fontSize: 26, color: C.muted, letterSpacing: 3 }}>ONE TARGET NOT MET YET</div>
            </div>
            <div style={{ fontFamily: TITLE, fontWeight: 700, fontSize: 44, marginTop: 22, whiteSpace: "nowrap" }}>ETA error, disrupted rush: <span style={{ color: C.coral }}>2.54 min</span></div>
            <div style={{ fontSize: 30, color: "#c3cbe3", marginTop: 10 }}>target &lt; 2 min · normal evening 0.80 · full day 1.15</div>
          </div>
        </Stamp>
      )}
      <Note at={at(/Live/)} x={980} y={700} c={C.lime} size={60} rot={-4}>next: live re-quotes</Note>
      <Sfx at={b1} s="pop" v={0.45} /><Sfx at={at(/twenty-three/)} s="pop" v={0.45} /><Sfx at={at(/milliseconds/) - 0.2} s="pop" v={0.45} />
      <Sfx at={open} s="stamp" v={0.45} />
      <Subs words={words} keys={KEYS} />
    </SceneFade>
  );
};

/* ================================================================== 8 · close */
const SVCS = ["postgres", "redis", "engine", "api", "web"];
const S8: React.FC = () => {
  const { at, words, end } = useWords("s8");
  const t = useT();
  const team = at(/We/);
  const fin = at(/SwiftGrid/);
  const total = end + 3.6;
  const term = 1 - ramp(t, team - 0.3, team);
  const teamO = ramp(t, team - 0.3, team) * (1 - ramp(t, fin - 0.4, fin - 0.05));
  const scoot = ramp(t, team + 0.5, fin, -300, 2200, Easing.linear);
  return (
    <AbsoluteFill>
      <Bg />
      {/* terminal */}
      <div style={{ position: "absolute", left: 360, top: 200, width: 1200, height: 560, opacity: term * ramp(t, 0, 0.3), borderRadius: 18, background: "#0b0e16", boxShadow: `0 30px 90px #000, 0 0 0 2px ${C.lime}55`, fontFamily: MONO, fontSize: 32, color: C.ink, padding: "26px 40px", boxSizing: "border-box" }}>
        <div style={{ display: "flex", gap: 10, marginBottom: 26 }}>{["#FF5F57", "#FEBC2E", "#28C840"].map((k) => <div key={k} style={{ width: 14, height: 14, borderRadius: 9, background: k }} />)}</div>
        <div><span style={{ color: C.lime }}>~/swiftgrid $ </span>{"docker compose up".slice(0, Math.max(0, Math.floor((t - 0.3) * 22)))}</div>
        {SVCS.map((s, i) => {
          const a = 1.4 + i * 0.32;
          return t > a ? (
            <div key={s} style={{ marginTop: 16, display: "flex", gap: 18, alignItems: "center" }}>
              <div style={{ width: 18, height: 18, borderRadius: 10, background: C.lime, boxShadow: glow(C.lime, 0.5) }} />
              <span style={{ color: C.muted }}>✔ container</span> swiftgrid-{s}-1 <span style={{ color: C.lime }}>Healthy</span>
            </div>
          ) : null;
        })}
      </div>
      {term > 0 && <Note at={at(/offline/)} x={1150} y={790} c={C.lime} size={58} rot={-4}>offline · one laptop · no API keys</Note>}
      {/* team slide */}
      <Img src={staticFile("art/s6.png")} style={{ position: "absolute", left: 0, top: 0, width: 1920, height: 1080, opacity: teamO, transform: `scale(${1.08 - 0.06 * ramp(t, team - 0.3, fin)})` }} />
      {teamO > 0 && (
        <svg width={170} height={100} viewBox="0 0 34 20" style={{ position: "absolute", left: scoot, top: 950, filter: `drop-shadow(0 0 6px ${C.cyan})` }} fill="none" stroke={C.cyan} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
          <circle cx="7" cy="15" r="3.6" /><circle cx="27" cy="15" r="3.6" /><path d="M7 15h9l4-8h4l3 8M20 7l-1-3h-3" /><rect x="5" y="3" width="8" height="7" stroke={C.amber} /><path d="M-6 9h7M-8 13h6" stroke={C.lime} />
        </svg>
      )}
      {/* end card */}
      <div style={{ opacity: ramp(t, fin - 0.4, fin) }}>
        <Bg a={C.lime} b={C.coral} />
        <Stamp at={fin} style={{ left: 960 - 470, top: 280 }} rot={0}><Logo size={140} /></Stamp>
        <Wipe at={at(/nearest/)} len={0.7} style={{ position: "absolute", left: 0, width: 1920, top: 500, textAlign: "center", fontFamily: TITLE, fontWeight: 700, fontSize: 54, color: C.ink }}>
          The <span style={{ color: C.coral }}>nearest</span> store isn't always the <span style={{ color: C.lime }}>fastest</span>.
        </Wipe>
        <Note at={at(/Now/)} x={640} y={600} c={C.lime} size={72} rot={-3}>now you'll know which one is.</Note>
        <Pop at={at(/is\./) + 0.4} style={{ left: 0, width: 1920, top: 800, display: "flex", justifyContent: "center", gap: 20 }}>
          <Chip c={C.amber} size={26}>TEAM HEALTH_WARRIORS</Chip>
          <Chip c={C.cyan} size={26}>IIT JAMMU · MNIT JAIPUR</Chip>
          <Chip c={C.coral} size={26}>CODERED'26 · TRACK 06</Chip>
        </Pop>
      </div>
      <Sfx at={fin} s="chime" v={0.5} />
      {t < end + 0.3 && <Subs words={words} keys={KEYS} />}
      <AbsoluteFill style={{ background: "#000", opacity: ramp(t, total - 0.8, total) }} />
    </AbsoluteFill>
  );
};

/* ================================================================== assembly */
const SCENES: Record<string, React.FC> = { s1: S1, s2: S2, s3: S3, s4: S4, s5: S5, s6: S6, s7: S7, s8: S8 };

export const SwiftGridVideo: React.FC = () => {
  useFonts();
  const frame = useCurrentFrame();
  const t = frame / FPS;
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      {TL.scenes.map((s, i) => {
        const next = TL.scenes[i + 1];
        const endT = next ? next.vis + 0.05 : TL.total;
        const Comp = SCENES[s.key];
        return (
          <Sequence key={s.key} from={f(s.vis)} durationInFrames={f(endT - s.vis)}>
            <Comp />
          </Sequence>
        );
      })}
      {TL.scenes.map((s) => (
        <Sequence key={"v" + s.key} from={f(s.start)} layout="none">
          <Audio src={staticFile(`voice/${s.key}.wav`)} volume={1} />
        </Sequence>
      ))}
      <Audio src={staticFile("music/score.wav")} volume={(fr) => {
        const tt = fr / FPS;
        // duck under the voice
        const speaking = TL.scenes.some((s) => tt > s.start - 0.15 && tt < s.start + s.dur + 0.1);
        return speaking ? 0.16 : 0.3;
      }} />
      <Grain amount={0.06} />
      <div style={{ position: "absolute", right: 34, top: 26, fontFamily: MONO, fontSize: 18, letterSpacing: 3, color: "#ffffff55", opacity: interpolate(t, [2, 3], [0, 1], clamp) }}>SWIFTGRID · CODERED'26</div>
    </AbsoluteFill>
  );
};
