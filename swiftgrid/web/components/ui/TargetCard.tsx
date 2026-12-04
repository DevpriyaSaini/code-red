import { CheckCircle2, XCircle } from "lucide-react";
import type { Target } from "@/lib/types";

export default function TargetCard({ t, compact = false }: { t: Target; compact?: boolean }) {
  return (
    <div className={`relative overflow-hidden rounded-xl border bg-night/60 ${compact ? "p-3" : "p-4"} ${t.pass ? "border-lime/35 shadow-lime" : "border-coral/40 shadow-coral"}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="font-display text-[13px] font-bold leading-tight">{t.name}</div>
        <span className={`chip shrink-0 ${t.pass ? "border-lime/50 bg-lime/15 text-lime" : "border-coral/50 bg-coral/15 text-coral"}`}>
          {t.pass ? <CheckCircle2 size={12} /> : <XCircle size={12} />} {t.pass ? "PASS" : "FAIL"}
        </span>
      </div>
      <div className={`num mt-2 font-bold leading-snug ${compact ? "text-[14px]" : "text-[15px]"} ${t.pass ? "text-lime" : "text-coral"}`}>{t.value}</div>
      <div className="mt-1 text-[11px] leading-snug text-mute">Target: {t.target}</div>
    </div>
  );
}
