import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        night: "#05070d",
        panel: "#0b1020",
        panel2: "#0f1630",
        line: "rgba(255,255,255,0.08)",
        lime: "#c8ff3d",
        amber: "#ffc53d",
        coral: "#ff4d6d",
        cyan: "#38e1ff",
        violet: "#9b7bff",
        mute: "#8a93b2",
      },
      fontFamily: {
        display: ["var(--font-display)", "system-ui", "sans-serif"],
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        hand: ["var(--font-hand)", "cursive"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      boxShadow: {
        lime: "0 0 24px -4px rgba(200,255,61,.45)",
        coral: "0 0 24px -4px rgba(255,77,109,.45)",
        cyan: "0 0 24px -4px rgba(56,225,255,.45)",
        amber: "0 0 24px -4px rgba(255,197,61,.45)",
        panel: "0 10px 40px -10px rgba(0,0,0,.6), inset 0 1px 0 rgba(255,255,255,.04)",
      },
      keyframes: {
        pulseRing: { "0%": { transform: "scale(.6)", opacity: ".9" }, "100%": { transform: "scale(2.2)", opacity: "0" } },
        slideIn: { "0%": { transform: "translateY(-6px)", opacity: "0" }, "100%": { transform: "none", opacity: "1" } },
        drawerIn: { "0%": { transform: "translateX(100%)" }, "100%": { transform: "none" } },
        fadeIn: { "0%": { opacity: "0" }, "100%": { opacity: "1" } },
        scan: { "0%": { transform: "translateX(-100%)" }, "100%": { transform: "translateX(100%)" } },
      },
      animation: {
        pulseRing: "pulseRing 1.8s ease-out infinite",
        slideIn: "slideIn .35s ease-out both",
        drawerIn: "drawerIn .3s cubic-bezier(.2,.8,.2,1) both",
        fadeIn: "fadeIn .3s ease-out both",
        scan: "scan 2.4s linear infinite",
      },
    },
  },
  plugins: [],
};
export default config;
