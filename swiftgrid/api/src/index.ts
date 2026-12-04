import http from "node:http";
import { createApp } from "./app";
import { config } from "./config";
import { Db } from "./db";
import { logger } from "./logger";
import { startRealtime, type Realtime } from "./realtime";

const db = new Db();
db.start(); // background connect + migrate with backoff; never blocks boot

let realtime: Realtime | null = null;
const app = createApp({ db, redisHealthy: () => realtime?.redisHealthy() ?? false });
const server = http.createServer(app);
realtime = startRealtime(server, db);

server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

server.listen(config.port, () => {
  logger.info(
    { port: config.port, engine: config.engineUrl, cors: config.corsOrigin },
    "swiftgrid api listening",
  );
});

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "shutting down");
  const force = setTimeout(() => process.exit(1), 8_000);
  force.unref();
  try {
    await realtime?.close(); // also closes the http server
  } catch {
    /* ignore */
  }
  await db.stop();
  process.exit(0);
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("unhandledRejection", (reason) => {
  logger.error({ reason }, "unhandled rejection");
});
