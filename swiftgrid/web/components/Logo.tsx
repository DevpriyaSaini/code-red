export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
      <defs>
        <linearGradient id="sg-g" x1="0" y1="0" x2="32" y2="32">
          <stop offset="0" stopColor="#c8ff3d" />
          <stop offset="1" stopColor="#38e1ff" />
        </linearGradient>
      </defs>
      <rect x="1.5" y="1.5" width="29" height="29" rx="8" stroke="url(#sg-g)" strokeWidth="1.5" fill="#0b1020" />
      <path d="M8 11h16M8 16h16M8 21h16M11 8v16M16 8v16M21 8v16" stroke="#ffffff" strokeOpacity=".09" />
      <path d="M8.5 21.5 14 15l4 3.5 6-8" stroke="url(#sg-g)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="24" cy="10.5" r="2.6" fill="#c8ff3d" />
    </svg>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`font-display font-extrabold tracking-tight ${className}`}>
      Swift<span className="text-lime glow-lime">Grid</span>
    </span>
  );
}
