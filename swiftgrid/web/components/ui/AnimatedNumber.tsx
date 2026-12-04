"use client";
import { useEffect, useRef, useState } from "react";

/** Tweens between values with requestAnimationFrame (ease-out cubic). */
export default function AnimatedNumber({ value, decimals = 1, prefix = "", suffix = "", duration = 600, className = "" }: {
  value: number | null | undefined;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  duration?: number;
  className?: string;
}) {
  const [shown, setShown] = useState(value ?? 0);
  const from = useRef(value ?? 0);
  const cur = useRef(value ?? 0);
  useEffect(() => {
    if (value == null || !isFinite(value)) return;
    from.current = cur.current;
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      const e = 1 - Math.pow(1 - p, 3);
      cur.current = from.current + (value - from.current) * e;
      setShown(cur.current);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  if (value == null || !isFinite(value)) return <span className={className}>–</span>;
  return (
    <span className={`num ${className}`}>
      {prefix}
      {shown.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}
      {suffix}
    </span>
  );
}
