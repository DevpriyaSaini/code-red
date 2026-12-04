import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { config } from "./config";
import { engineFetchRaw, EngineError } from "./engine";
import { logger } from "./logger";

export interface ZoneEntry {
  raw: Buffer;
  gzip: Buffer;
  etag: string;
}

/**
 * In-memory cache of GET /zone (~3 MB). The payload is fetched once, validated as JSON,
 * gzipped once and served with a strong ETag. Concurrent first requests share one fetch;
 * a failed fetch is not cached so the next request retries.
 */
export class ZoneCache {
  private entry: ZoneEntry | null = null;
  private inflight: Promise<ZoneEntry> | null = null;

  get(): Promise<ZoneEntry> {
    if (this.entry) return Promise.resolve(this.entry);
    if (!this.inflight) {
      this.inflight = this.load().finally(() => {
        this.inflight = null;
      });
    }
    return this.inflight;
  }

  clear(): void {
    this.entry = null;
  }

  private async load(): Promise<ZoneEntry> {
    const { text } = await engineFetchRaw("GET", "/zone", { timeoutMs: config.timeouts.zone });
    try {
      JSON.parse(text);
    } catch {
      throw new EngineError(502, "engine returned invalid zone JSON");
    }
    const raw = Buffer.from(text, "utf8");
    const gzip = gzipSync(raw, { level: 6 });
    const etag = `"${createHash("sha1").update(raw).digest("base64url")}"`;
    this.entry = { raw, gzip, etag };
    logger.info({ bytes: raw.length, gzipBytes: gzip.length }, "zone cached");
    return this.entry;
  }
}
