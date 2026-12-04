import React, { useMemo } from "react";
import rough from "roughjs";
import { continueRender, delayRender, staticFile } from "remotion";

/** Hand-drawn shapes: rough.js generates sketchy SVG paths (seeded, so frames are stable). */
const gen = rough.generator();
type Opts = Parameters<typeof gen.rectangle>[4];

export type RoughShape =
  | { k: "rect"; x: number; y: number; w: number; h: number; o?: Opts }
  | { k: "ellipse"; x: number; y: number; w: number; h: number; o?: Opts }
  | { k: "line"; x1: number; y1: number; x2: number; y2: number; o?: Opts }
  | { k: "path"; d: string; o?: Opts }
  | { k: "curve"; pts: [number, number][]; o?: Opts };

const draw = (s: RoughShape) => {
  switch (s.k) {
    case "rect": return gen.rectangle(s.x, s.y, s.w, s.h, s.o);
    case "ellipse": return gen.ellipse(s.x, s.y, s.w, s.h, s.o);
    case "line": return gen.line(s.x1, s.y1, s.x2, s.y2, s.o);
    case "path": return gen.path(s.d, s.o);
    case "curve": return gen.curve(s.pts, s.o);
  }
};

/**
 * Renders rough shapes into an SVG. `progress` (0..1) draws strokes on like a pen.
 * `boil` re-seeds every few frames so the line wobbles like hand-drawn animation.
 */
export const Rough: React.FC<{
  shapes: RoughShape[];
  w: number;
  h: number;
  progress?: number;
  boil?: number;
  glow?: string;
  style?: React.CSSProperties;
}> = ({ shapes, w, h, progress = 1, boil = 0, glow, style }) => {
  const paths = useMemo(
    () =>
      shapes.flatMap((s, i) =>
        gen.toPaths(draw({ ...s, o: { seed: 7 + i + boil * 31, ...(s.o ?? {}) } } as RoughShape)),
      ),
    [shapes, boil],
  );
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: "absolute", overflow: "visible", ...style }}>
      {glow && (
        <defs>
          <filter id={`g${glow.slice(1)}`} x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="4" result="b" />
            <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>
      )}
      <g filter={glow ? `url(#g${glow.slice(1)})` : undefined}>
        {paths.map((p, i) => (
          <path
            key={i}
            d={p.d}
            stroke={p.stroke === "none" ? undefined : p.stroke}
            strokeWidth={p.strokeWidth}
            fill={p.fill ?? "none"}
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={1}
            strokeDasharray={progress < 1 ? 1 : undefined}
            strokeDashoffset={progress < 1 ? 1 - progress : undefined}
          />
        ))}
      </g>
    </svg>
  );
};

/* ------------------------------------------------------------------ fonts */
const FONTS: [string, string][] = [
  ["Unbounded", "fonts/Unbounded.ttf"],
  ["Inter", "fonts/Inter.ttf"],
  ["JetBrains Mono", "fonts/JetBrainsMono.ttf"],
  ["Caveat Brush", "fonts/CaveatBrush-Regular.ttf"],
];
let loaded = false;
export const useFonts = () => {
  if (loaded || typeof document === "undefined") return;
  loaded = true;
  const h = delayRender("fonts");
  Promise.all(
    FONTS.map(([name, file]) => {
      const ff = new FontFace(name, `url(${staticFile(file)})`, { weight: "100 900" });
      document.fonts.add(ff);
      return ff.load();
    }),
  ).then(() => continueRender(h), () => continueRender(h));
};
