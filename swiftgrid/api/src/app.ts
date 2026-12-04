import compression from "compression";
import cors from "cors";
import express, { NextFunction, Request, RequestHandler, Response } from "express";
import helmet from "helmet";
import { z, ZodTypeAny } from "zod";
import { config, corsOrigins } from "./config";
import type { DbLike } from "./db";
import { EngineError, engineHealthy, engineRequest } from "./engine";
import { logger } from "./logger";
import {
  controlSchema,
  createRunSchema,
  disruptSchema,
  evaluateSchema,
  formatZodError,
  idParam,
  orderSchema,
} from "./schemas";
import { ZoneCache } from "./zoneCache";

export interface AppDeps {
  db: DbLike;
  redisHealthy: () => boolean;
  zoneCache?: ZoneCache;
}

/** Thrown by handlers for client-side problems. */
class HttpError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res).catch(next);
  };

function parseBody<S extends ZodTypeAny>(schema: S, body: unknown): z.infer<S> {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw new HttpError(400, formatZodError(r.error));
  return r.data;
}

function parseId(value: unknown, name = "id"): string {
  const r = idParam.safeParse(value);
  if (!r.success) throw new HttpError(400, `invalid ${name}`);
  return encodeURIComponent(r.data);
}

export function createApp(deps: AppDeps) {
  const { db } = deps;
  const zone = deps.zoneCache ?? new ZoneCache();
  const app = express();

  app.disable("x-powered-by");
  app.set("etag", false); // we set ETags explicitly where they matter (zone)
  app.set("trust proxy", true);
  app.use(
    helmet({
      // JSON API consumed cross-origin by the web app
      crossOriginResourcePolicy: { policy: "cross-origin" },
      contentSecurityPolicy: false,
    }),
  );
  app.use(cors({ origin: corsOrigins(config.corsOrigin) }));
  app.use(compression({ threshold: 1024 }));
  app.use(express.json({ limit: "100kb" }));

  const api = express.Router();

  // ---- health -------------------------------------------------------------
  api.get(
    "/health",
    wrap(async (_req, res) => {
      const [engine, dbOk] = await Promise.all([engineHealthy(), db.ping()]);
      res.set("cache-control", "no-store");
      res.json({ ok: true, engine, redis: deps.redisHealthy(), db: dbOk });
    }),
  );

  // ---- zone (cached, pre-gzipped, ETag) ------------------------------------
  api.get(
    "/zone",
    wrap(async (req, res) => {
      const entry = await zone.get();
      res.set({
        ETag: entry.etag,
        "Cache-Control": "public, max-age=300, must-revalidate",
        Vary: "Accept-Encoding",
        "Content-Type": "application/json; charset=utf-8",
      });
      if (req.fresh) {
        res.status(304).end();
        return;
      }
      if (req.acceptsEncodings("gzip") === "gzip") {
        // compression middleware skips responses that already carry Content-Encoding
        res.set("Content-Encoding", "gzip");
        res.send(entry.gzip);
      } else {
        res.send(entry.raw);
      }
    }),
  );

  // ---- scenarios / runs ----------------------------------------------------
  api.get(
    "/scenarios",
    wrap(async (_req, res) => {
      res.json(await engineRequest("GET", "/scenarios"));
    }),
  );

  api.post(
    "/runs",
    wrap(async (req, res) => {
      const body = parseBody(createRunSchema, req.body);
      const run = await engineRequest<Record<string, unknown>>("POST", "/runs", { body });
      const runId = run && typeof run.run_id === "string" ? run.run_id : null;
      if (runId) {
        const seed = Number.isInteger(run.seed) ? (run.seed as number) : body.seed ?? null;
        const scenario = typeof run.scenario === "string" ? run.scenario : body.scenario;
        void db.insertRun(runId, scenario, seed);
      }
      res.json(run);
    }),
  );

  api.get(
    "/runs",
    wrap(async (_req, res) => {
      res.json(await engineRequest("GET", "/runs"));
    }),
  );

  api.post(
    "/runs/:id/control",
    wrap(async (req, res) => {
      const id = parseId(req.params.id, "run id");
      const body = parseBody(controlSchema, req.body);
      res.json(await engineRequest("POST", `/runs/${id}/control`, { body }));
    }),
  );

  api.post(
    "/runs/:id/disrupt",
    wrap(async (req, res) => {
      const id = parseId(req.params.id, "run id");
      const body = parseBody(disruptSchema, req.body);
      res.json(await engineRequest("POST", `/runs/${id}/disrupt`, { body }));
    }),
  );

  api.post(
    "/runs/:id/order",
    wrap(async (req, res) => {
      const id = parseId(req.params.id, "run id");
      const body = parseBody(orderSchema, req.body);
      res.json(await engineRequest("POST", `/runs/${id}/order`, { body }));
    }),
  );

  api.get(
    "/runs/:id/orders/:orderId",
    wrap(async (req, res) => {
      const id = parseId(req.params.id, "run id");
      const orderId = parseId(req.params.orderId, "order id");
      res.json(await engineRequest("GET", `/runs/${id}/orders/${orderId}`));
    }),
  );

  api.get(
    "/runs/:id/summary",
    wrap(async (req, res) => {
      const id = parseId(req.params.id, "run id");
      res.json(await engineRequest("GET", `/runs/${id}/summary`));
    }),
  );

  // ---- evaluation ----------------------------------------------------------
  api.post(
    "/evaluate",
    wrap(async (req, res) => {
      const body = parseBody(evaluateSchema, req.body);
      const out = await engineRequest<Record<string, unknown>>("POST", "/evaluate", {
        body,
        timeoutMs: config.timeouts.evaluateStart,
      });
      if (out && typeof out.job_id === "string") void db.insertEvaluation(out.job_id, body);
      res.json(out);
    }),
  );

  api.get(
    "/evaluate/:id",
    wrap(async (req, res) => {
      const raw = String(req.params.id);
      const id = parseId(raw, "job id");
      const out = await engineRequest<Record<string, unknown>>("GET", `/evaluate/${id}`);
      if (out && out.status === "done") void db.upsertEvaluationResult(raw, out);
      res.set("cache-control", "no-store");
      res.json(out);
    }),
  );

  // ---- history (postgres) --------------------------------------------------
  api.get(
    "/history",
    wrap(async (_req, res) => {
      const h = await db.history();
      res.set("cache-control", "no-store");
      // Degrade gracefully: same shape, empty lists, flag so the UI can show a hint.
      res.json(h ? { ...h, db: true } : { runs: [], evaluations: [], db: false });
    }),
  );

  api.use((_req, res) => {
    res.status(404).json({ error: "not found" });
  });

  app.use("/api", api);
  app.get("/", (_req, res) => {
    res.json({ name: "swiftgrid-api", health: "/api/health" });
  });
  app.use((_req, res) => {
    res.status(404).json({ error: "not found" });
  });

  // ---- error mapping -------------------------------------------------------
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    if (err instanceof EngineError) {
      const log = err.status >= 500 ? logger.warn.bind(logger) : logger.info.bind(logger);
      log({ path: req.path, status: err.status, upstream: err.upstreamStatus, err: err.message }, "engine error");
      res.status(err.status).json({ error: err.message });
      return;
    }
    // body-parser errors (malformed JSON, too large) carry a status
    const status = (err as { status?: number; statusCode?: number })?.status ??
      (err as { statusCode?: number })?.statusCode;
    if (typeof status === "number" && status >= 400 && status < 500) {
      const type = (err as { type?: string }).type;
      res.status(status).json({
        error: type === "entity.parse.failed" ? "invalid JSON body" : (err as Error).message,
      });
      return;
    }
    logger.error({ err, path: req.path }, "unhandled error");
    res.status(500).json({ error: "internal error" });
  });

  return app;
}
