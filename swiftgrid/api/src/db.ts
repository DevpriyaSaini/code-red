import { Pool } from "pg";
import { config } from "./config";
import { logger, throttledWarn } from "./logger";

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS runs (
  run_id      text PRIMARY KEY,
  scenario    text,
  seed        int,
  started_at  timestamptz DEFAULT now(),
  finished_at timestamptz,
  summary     jsonb
);
CREATE TABLE IF NOT EXISTS evaluations (
  job_id     text PRIMARY KEY,
  created_at timestamptz DEFAULT now(),
  request    jsonb,
  result     jsonb
);
CREATE INDEX IF NOT EXISTS runs_started_at_idx ON runs (started_at DESC);
CREATE INDEX IF NOT EXISTS evaluations_created_at_idx ON evaluations (created_at DESC);
`;

const warn = throttledWarn();

/**
 * Postgres access with graceful degradation: the pool is created immediately, the schema is
 * applied in a background loop with exponential backoff, and every write is best-effort
 * (failures are logged, never thrown into request handlers).
 */
export class Db {
  private pool: Pool;
  private ready = false;
  private stopped = false;
  private timer: NodeJS.Timeout | null = null;

  constructor(connectionString = config.databaseUrl) {
    this.pool = new Pool({
      connectionString,
      max: 5,
      connectionTimeoutMillis: 3_000,
      idleTimeoutMillis: 30_000,
    });
    // An idle client erroring (e.g. postgres restarted) must not crash the process.
    this.pool.on("error", (err) => {
      warn("pg-idle", { err: err.message }, "postgres idle client error");
    });
  }

  get isReady(): boolean {
    return this.ready;
  }

  /** Start the connect/migrate loop; resolves immediately (does not block boot). */
  start(): void {
    let delay = 1_000;
    const attempt = async () => {
      if (this.stopped) return;
      try {
        await this.pool.query(SCHEMA_SQL);
        this.ready = true;
        logger.info("postgres connected, schema ready");
      } catch (err) {
        warn("pg-connect", { err: (err as Error).message, retryInMs: delay }, "postgres not ready, retrying");
        this.timer = setTimeout(attempt, delay);
        delay = Math.min(delay * 2, 30_000);
      }
    };
    void attempt();
  }

  async ping(timeoutMs = 1_500): Promise<boolean> {
    if (!this.ready) return false;
    try {
      await Promise.race([
        this.pool.query("SELECT 1"),
        new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), timeoutMs)),
      ]);
      return true;
    } catch {
      return false;
    }
  }

  private async exec(label: string, sql: string, params: unknown[]): Promise<void> {
    if (!this.ready) {
      warn(`pg-skip-${label}`, {}, `postgres not ready, skipped ${label}`);
      return;
    }
    try {
      await this.pool.query(sql, params);
    } catch (err) {
      warn(`pg-${label}`, { err: (err as Error).message }, `postgres ${label} failed`);
    }
  }

  insertRun(runId: string, scenario: string | null, seed: number | null): Promise<void> {
    return this.exec(
      "insert-run",
      `INSERT INTO runs (run_id, scenario, seed) VALUES ($1, $2, $3)
       ON CONFLICT (run_id) DO NOTHING`,
      [runId, scenario, seed],
    );
  }

  /** Upsert so a run started while postgres was down still lands in history. */
  finishRun(runId: string, summary: unknown): Promise<void> {
    const s = (summary ?? {}) as { scenario?: unknown; seed?: unknown };
    return this.exec(
      "finish-run",
      `INSERT INTO runs (run_id, scenario, seed, finished_at, summary)
       VALUES ($1, $2, $3, now(), $4::jsonb)
       ON CONFLICT (run_id) DO UPDATE
         SET finished_at = now(), summary = EXCLUDED.summary`,
      [
        runId,
        typeof s.scenario === "string" ? s.scenario : null,
        Number.isInteger(s.seed) ? s.seed : null,
        JSON.stringify(summary ?? null),
      ],
    );
  }

  insertEvaluation(jobId: string, request: unknown): Promise<void> {
    return this.exec(
      "insert-eval",
      `INSERT INTO evaluations (job_id, request) VALUES ($1, $2::jsonb)
       ON CONFLICT (job_id) DO NOTHING`,
      [jobId, JSON.stringify(request ?? {})],
    );
  }

  upsertEvaluationResult(jobId: string, result: unknown): Promise<void> {
    return this.exec(
      "upsert-eval",
      `INSERT INTO evaluations (job_id, result) VALUES ($1, $2::jsonb)
       ON CONFLICT (job_id) DO UPDATE SET result = EXCLUDED.result`,
      [jobId, JSON.stringify(result)],
    );
  }

  async history(): Promise<{ runs: unknown[]; evaluations: unknown[] } | null> {
    if (!this.ready) return null;
    try {
      const [runs, evals] = await Promise.all([
        this.pool.query(
          `SELECT run_id, scenario, seed, started_at, finished_at, summary
             FROM runs ORDER BY started_at DESC LIMIT 50`,
        ),
        this.pool.query(
          `SELECT job_id, created_at, request, result
             FROM evaluations WHERE result IS NOT NULL
             ORDER BY created_at DESC LIMIT 20`,
        ),
      ]);
      return { runs: runs.rows, evaluations: evals.rows };
    } catch (err) {
      warn("pg-history", { err: (err as Error).message }, "postgres history query failed");
      return null;
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    await this.pool.end().catch(() => undefined);
  }
}

/** Minimal interface the HTTP layer depends on (lets tests pass a stub). */
export type DbLike = Pick<
  Db,
  "insertRun" | "finishRun" | "insertEvaluation" | "upsertEvaluationResult" | "history" | "ping"
>;
