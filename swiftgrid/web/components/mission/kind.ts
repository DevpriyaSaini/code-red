import type { DecisionKind } from "@/lib/types";

export const KIND_STYLE: Record<DecisionKind, string> = {
  assign: "border-lime/40 text-lime bg-lime/10",
  batch: "border-cyan/40 text-cyan bg-cyan/10",
  substitute: "border-violet/40 text-violet bg-violet/10",
  split: "border-amber/40 text-amber bg-amber/10",
  reroute: "border-white/25 text-white/80 bg-white/5",
};
