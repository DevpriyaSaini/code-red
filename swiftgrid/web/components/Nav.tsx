"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Activity, FlaskConical, Smartphone } from "lucide-react";
import { getMode, onMode, type Mode } from "@/lib/api";
import { LogoMark, Wordmark } from "./Logo";

const LINKS = [
  { href: "/", label: "Mission Control", icon: Activity },
  { href: "/evaluate", label: "Evaluation Lab", icon: FlaskConical },
  { href: "/order", label: "Customer App", icon: Smartphone },
];

export default function Nav() {
  const path = usePathname();
  const [mode, setMode] = useState<Mode | null>(null);
  useEffect(() => {
    void getMode();
    const off = onMode(setMode);
    return () => {
      off();
    };
  }, []);
  return (
    <header className="sticky top-0 z-40 flex h-[var(--nav-h)] items-center gap-4 border-b border-line bg-night/85 px-4 backdrop-blur-md">
      <Link href="/" className="flex shrink-0 items-center gap-2">
        <LogoMark size={26} />
        <Wordmark className="hidden text-[17px] min-[420px]:inline" />
      </Link>
      <nav className="flex min-w-0 items-center gap-1 overflow-x-auto">
        {LINKS.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? path === "/" : path.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium transition ${
                active ? "bg-white/[0.07] text-white shadow-[inset_0_-2px_0_#c8ff3d]" : "text-mute hover:bg-white/[0.04] hover:text-white"
              }`}
            >
              <Icon size={15} className={active ? "text-lime" : ""} />
              <span className="hidden sm:inline">{label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="ml-auto flex items-center gap-2">
        {mode && (
          <span
            title={mode === "mock" ? "API unreachable or NEXT_PUBLIC_MOCK=1: using the in-browser mock engine" : "Connected to the SwiftGrid API"}
            className={`chip whitespace-nowrap ${mode === "live" ? "border-lime/40 text-lime" : "border-amber/40 text-amber"}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${mode === "live" ? "bg-lime" : "bg-amber"} animate-pulse`} />
            {mode === "live" ? "LIVE" : "MOCK"}<span className="hidden sm:inline">&nbsp;ENGINE</span>
          </span>
        )}
      </div>
    </header>
  );
}
