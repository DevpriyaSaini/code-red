function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export const config = {
  port: num("PORT", 4000),
  engineUrl: (process.env.ENGINE_URL || "http://localhost:8000").replace(/\/+$/, ""),
  redisUrl: process.env.REDIS_URL || "redis://localhost:6379",
  databaseUrl:
    process.env.DATABASE_URL || "postgres://swiftgrid:swiftgrid@localhost:5432/swiftgrid",
  corsOrigin: process.env.CORS_ORIGIN || "*",
  logLevel: process.env.LOG_LEVEL || "info",
  timeouts: {
    /** default engine request timeout */
    default: num("ENGINE_TIMEOUT_MS", 5_000),
    /** POST /evaluate kicks off a batch job, give it a bit longer */
    evaluateStart: num("ENGINE_EVALUATE_TIMEOUT_MS", 10_000),
    /** first /zone fetch may build the road graph on the engine side; it is cached after */
    zone: num("ENGINE_ZONE_TIMEOUT_MS", 30_000),
    /** health probe */
    health: 1_500,
  },
};

/** Parse CORS_ORIGIN: "*" or a comma-separated list of origins. */
export function corsOrigins(value: string): string | string[] {
  const v = value.trim();
  if (v === "" || v === "*") return "*";
  const list = v.split(",").map((s) => s.trim()).filter(Boolean);
  return list.length === 1 ? list[0] : list;
}
