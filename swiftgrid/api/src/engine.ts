import { config } from "./config";

/** Error raised for any failed engine call; `status` is the HTTP status the API should return. */
export class EngineError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly upstreamStatus?: number,
  ) {
    super(message);
    this.name = "EngineError";
  }
}

export interface EngineRequestOptions {
  body?: unknown;
  timeoutMs?: number;
  baseUrl?: string;
}

/**
 * Map an upstream (engine) HTTP status to the status the gateway returns.
 * - client errors the caller can fix (400/404/409/422) pass through, 422 becomes 400
 *   because the gateway already validated shape and the engine rejected a value
 * - 429 passes through, 503 becomes 503 (engine busy / warming up)
 * - everything else (5xx, odd codes) is a bad gateway
 */
export function mapUpstreamStatus(status: number): number {
  if (status === 422) return 400;
  if ([400, 404, 409, 429, 503].includes(status)) return status;
  if (status >= 400 && status < 500) return 400;
  return 502;
}

/** Pull a readable message out of an engine error body (FastAPI uses `{detail}`). */
export function extractErrorMessage(body: unknown, fallback: string): string {
  if (body && typeof body === "object") {
    const b = body as Record<string, unknown>;
    const detail = b.detail ?? b.error ?? b.message;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail)) {
      // FastAPI validation errors: [{loc, msg, type}]
      const msgs = detail
        .map((d) =>
          d && typeof d === "object" && "msg" in d
            ? `${Array.isArray((d as any).loc) ? (d as any).loc.join(".") + ": " : ""}${(d as any).msg}`
            : JSON.stringify(d),
        )
        .join("; ");
      if (msgs) return msgs;
    }
    if (detail !== undefined) return JSON.stringify(detail);
  }
  if (typeof body === "string" && body.trim()) return body.trim().slice(0, 300);
  return fallback;
}

function isAbort(err: unknown): boolean {
  const name = (err as { name?: string } | null)?.name;
  return name === "TimeoutError" || name === "AbortError";
}

/** Raw response used when the caller wants the bytes (e.g. the zone cache). */
export async function engineFetchRaw(
  method: "GET" | "POST",
  path: string,
  opts: EngineRequestOptions = {},
): Promise<{ status: number; text: string }> {
  const url = `${opts.baseUrl ?? config.engineUrl}${path}`;
  const timeoutMs = opts.timeoutMs ?? config.timeouts.default;
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers:
        opts.body !== undefined
          ? { "content-type": "application/json", accept: "application/json" }
          : { accept: "application/json" },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if (isAbort(err)) throw new EngineError(504, `engine timed out after ${timeoutMs} ms`);
    throw new EngineError(502, "engine unavailable");
  }

  let text: string;
  try {
    text = await res.text();
  } catch (err) {
    if (isAbort(err)) throw new EngineError(504, `engine timed out after ${timeoutMs} ms`);
    throw new EngineError(502, "engine response interrupted");
  }

  if (!res.ok) {
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      /* keep text */
    }
    throw new EngineError(
      mapUpstreamStatus(res.status),
      extractErrorMessage(parsed, `engine returned ${res.status}`),
      res.status,
    );
  }
  return { status: res.status, text };
}

/** Call the engine and return its parsed JSON body; throws EngineError on any failure. */
export async function engineRequest<T = unknown>(
  method: "GET" | "POST",
  path: string,
  opts: EngineRequestOptions = {},
): Promise<T> {
  const { text } = await engineFetchRaw(method, path, opts);
  if (text === "") return null as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new EngineError(502, "engine returned invalid JSON");
  }
}

/** Cheap liveness probe for /api/health. */
export async function engineHealthy(): Promise<boolean> {
  try {
    await engineFetchRaw("GET", "/health", { timeoutMs: config.timeouts.health });
    return true;
  } catch {
    return false;
  }
}
