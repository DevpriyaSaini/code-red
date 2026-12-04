import pino from "pino";
import { config } from "./config";

export const logger = pino({
  level: process.env.NODE_ENV === "test" ? "silent" : config.logLevel,
  base: { svc: "api" },
});

/**
 * Returns a logger function that emits at most one message per `intervalMs`
 * for the same key. Used for retry loops so a dead dependency does not flood the log.
 */
export function throttledWarn(intervalMs = 15_000) {
  const last = new Map<string, number>();
  return (key: string, obj: Record<string, unknown>, msg: string) => {
    const now = Date.now();
    if (now - (last.get(key) ?? 0) < intervalMs) return;
    last.set(key, now);
    logger.warn(obj, msg);
  };
}
