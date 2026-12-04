import type { Server as HttpServer } from "node:http";
import Redis from "ioredis";
import { Server as IOServer, Socket } from "socket.io";
import { config, corsOrigins } from "./config";
import type { DbLike } from "./db";
import { logger, throttledWarn } from "./logger";

export const FRAME_PATTERN = "swiftgrid:frames:*";
export const FRAME_PREFIX = "swiftgrid:frames:";
export const EVENTS_CHANNEL = "swiftgrid:events";

const warn = throttledWarn();
const room = (runId: string) => `run:${runId}`;

/** Accept `{run_id}` (contract) or a bare string for convenience. */
function runIdFrom(payload: unknown): string | null {
  const v =
    typeof payload === "string"
      ? payload
      : payload && typeof payload === "object"
        ? (payload as { run_id?: unknown }).run_id
        : undefined;
  return typeof v === "string" && /^[A-Za-z0-9_.:-]{1,128}$/.test(v) ? v : null;
}

export interface Realtime {
  io: IOServer;
  redisHealthy: () => boolean;
  close: () => Promise<void>;
}

export function startRealtime(server: HttpServer, db: DbLike): Realtime {
  const io = new IOServer(server, {
    cors: { origin: corsOrigins(config.corsOrigin) },
    // frames are ~5/s and fairly large; per-message deflate costs more CPU than it saves here
    perMessageDeflate: false,
  });

  io.on("connection", (socket: Socket) => {
    socket.on("join", (payload: unknown, ack?: unknown) => {
      const id = runIdFrom(payload);
      if (id) void socket.join(room(id));
      if (typeof ack === "function") ack({ ok: !!id });
    });
    socket.on("leave", (payload: unknown, ack?: unknown) => {
      const id = runIdFrom(payload);
      if (id) void socket.leave(room(id));
      if (typeof ack === "function") ack({ ok: !!id });
    });
  });

  // One subscriber connection; ioredis re-subscribes automatically after reconnects.
  const sub = new Redis(config.redisUrl, {
    lazyConnect: false,
    maxRetriesPerRequest: null,
    enableOfflineQueue: true,
    retryStrategy: (times) => Math.min(500 * 2 ** Math.min(times, 6), 15_000),
  });

  sub.on("ready", () => logger.info("redis subscriber ready"));
  sub.on("error", (err) => warn("redis", { err: err.message }, "redis error (will keep retrying)"));
  sub.on("end", () => logger.warn("redis connection ended"));

  sub.psubscribe(FRAME_PATTERN).catch((err) => warn("redis-psub", { err: err.message }, "psubscribe failed"));
  sub.subscribe(EVENTS_CHANNEL).catch((err) => warn("redis-sub", { err: err.message }, "subscribe failed"));

  sub.on("pmessage", (_pattern: string, channel: string, message: string) => {
    const runId = channel.slice(FRAME_PREFIX.length);
    const r = room(runId);
    // Skip the JSON parse entirely when nobody is watching this run.
    if (!io.sockets.adapter.rooms.get(r)?.size) return;
    let frame: unknown;
    try {
      frame = JSON.parse(message);
    } catch {
      warn("bad-frame", { channel }, "dropping unparseable frame");
      return;
    }
    // volatile: if a client's transport is still busy with the previous frame, this one is dropped
    io.to(r).volatile.emit("frame", frame);
  });

  sub.on("message", (channel: string, message: string) => {
    if (channel !== EVENTS_CHANNEL) return;
    let evt: { type?: unknown; run_id?: unknown; summary?: unknown };
    try {
      evt = JSON.parse(message);
    } catch {
      warn("bad-event", {}, "dropping unparseable event");
      return;
    }
    if (evt?.type !== "run_finished" || typeof evt.run_id !== "string") return;
    const runId = evt.run_id;
    logger.info({ run_id: runId }, "run finished");
    io.to(room(runId)).emit("run_finished", { run_id: runId, summary: evt.summary ?? null });
    void db.finishRun(runId, evt.summary ?? null);
  });

  return {
    io,
    redisHealthy: () => sub.status === "ready",
    close: async () => {
      await new Promise<void>((resolve) => io.close(() => resolve()));
      sub.disconnect();
    },
  };
}
