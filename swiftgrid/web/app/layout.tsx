import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import Nav from "@/components/Nav";
import "./globals.css";

// Self-hosted (from @fontsource packages) so Docker builds never depend on fonts.googleapis.com.
const display = localFont({
  src: [
    { path: "../node_modules/@fontsource/unbounded/files/unbounded-latin-500-normal.woff2", weight: "500" },
    { path: "../node_modules/@fontsource/unbounded/files/unbounded-latin-700-normal.woff2", weight: "700" },
    { path: "../node_modules/@fontsource/unbounded/files/unbounded-latin-800-normal.woff2", weight: "800" },
  ],
  variable: "--font-display",
  display: "swap",
});
const sans = localFont({
  src: "../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-sans",
  display: "swap",
});
const hand = localFont({
  src: "../node_modules/@fontsource/caveat-brush/files/caveat-brush-latin-400-normal.woff2",
  weight: "400",
  variable: "--font-hand",
  display: "swap",
});
const mono = localFont({
  src: [
    { path: "../node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2", weight: "400" },
    { path: "../node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-600-normal.woff2", weight: "600" },
    { path: "../node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2", weight: "700" },
  ],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "SwiftGrid · Quick-commerce digital twin",
  description: "Live digital twin of a Bengaluru quick-commerce zone: queue-aware store and rider assignment vs nearest-store baseline.",
};

export const viewport: Viewport = { themeColor: "#05070d", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${hand.variable} ${mono.variable}`}>
      <body className="min-h-screen font-sans antialiased">
        <div className="flex min-h-screen flex-col">
          <Nav />
          <main className="flex-1">{children}</main>
          <footer className="flex h-[var(--foot-h)] items-center justify-between border-t border-line px-4 text-[11px] text-mute">
            <span>
              Map data © OpenStreetMap contributors · SwiftGrid · CODERED&apos;26 Startup Track · PS 02 HyperSpeed Quick Commerce
            </span>
            <span className="hidden font-mono sm:inline">A = baseline · B = SwiftGrid</span>
          </footer>
        </div>
      </body>
    </html>
  );
}
