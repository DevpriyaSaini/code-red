import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import type { DbLike } from "../src/db";
import { EngineError, engineRequest, mapUpstreamStatus } from "../src/engine";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function stubDb(): DbLike & { [k: string]: any } {
  return {
    insertRun: vi.fn(async () => undefined),
    finishRun: vi.fn(async () => undefined),
    insertEvaluation: vi.fn(async () => undefined),
    upsertEvaluationResult: vi.fn(async () => undefined),
    history: vi.fn(async () => null),
    ping: vi.fn(async () => false),
  };
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("mapUpstreamStatus", () => {
  it("maps engine statuses to gateway statuses", () => {
    expect(mapUpstreamStatus(404)).toBe(404);
    expect(mapUpstreamStatus(400)).toBe(400);
    expect(mapUpstreamStatus(422)).toBe(400);
    expect(mapUpstreamStatus(409)).toBe(409);
    expect(mapUpstreamStatus(418)).toBe(400);
    expect(mapUpstreamStatus(503)).toBe(503);
    expect(mapUpstreamStatus(500)).toBe(502);
  });
});

describe("engineRequest", () => {
  it("returns parsed JSON on success", async () => {
    fetchMock.mockResolvedValue(jsonResponse([{ id: "evening_rush" }]));
    await expect(engineRequest("GET", "/scenarios")).resolves.toEqual([{ id: "evening_rush" }]);
  });
  it("uses FastAPI detail as the error message", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ detail: "run not found" }, 404));
    const err = await engineRequest("GET", "/runs/x/summary").catch((e) => e);
    expect(err).toBeInstanceOf(EngineError);
    expect(err.status).toBe(404);
    expect(err.message).toBe("run not found");
  });
  it("maps connection failures to 502 and timeouts to 504", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect((await engineRequest("GET", "/runs").catch((e) => e)).status).toBe(502);
    fetchMock.mockRejectedValueOnce(Object.assign(new Error("t"), { name: "TimeoutError" }));
    expect((await engineRequest("GET", "/runs").catch((e) => e)).status).toBe(504);
  });
  it("maps invalid JSON to 502", async () => {
    fetchMock.mockResolvedValue(new Response("<html>", { status: 200 }));
    expect((await engineRequest("GET", "/runs").catch((e) => e)).status).toBe(502);
  });
});

describe("HTTP gateway", () => {
  it("validates bodies before calling the engine", async () => {
    const app = createApp({ db: stubDb(), redisHealthy: () => false });
    const res = await request(app).post("/api/runs").send({ scenario: "evening_rush", speed: 5000 });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/speed/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON with a JSON error", async () => {
    const app = createApp({ db: stubDb(), redisHealthy: () => false });
    const res = await request(app)
      .post("/api/runs")
      .set("content-type", "application/json")
      .send("{not json");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "invalid JSON body" });
  });

  it("proxies POST /api/runs and records the run", async () => {
    const db = stubDb();
    const app = createApp({ db, redisHealthy: () => false });
    const run = { run_id: "r1", scenario: "evening_rush", seed: 42, speed: 60 };
    fetchMock.mockResolvedValue(jsonResponse(run));
    const res = await request(app).post("/api/runs").send({ scenario: "evening_rush", seed: 42, speed: 60 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual(run);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/runs$/);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ scenario: "evening_rush", seed: 42, speed: 60 });
    expect(db.insertRun).toHaveBeenCalledWith("r1", "evening_rush", 42);
  });

  it("maps engine errors to JSON {error}", async () => {
    const app = createApp({ db: stubDb(), redisHealthy: () => false });
    fetchMock.mockResolvedValue(jsonResponse({ detail: "boom" }, 500));
    const res = await request(app).get("/api/runs/r1/summary");
    expect(res.status).toBe(502);
    expect(res.body).toEqual({ error: "boom" });

    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    const down = await request(app).get("/api/scenarios");
    expect(down.status).toBe(502);
    expect(down.body).toEqual({ error: "engine unavailable" });
  });

  it("stores finished evaluations", async () => {
    const db = stubDb();
    const app = createApp({ db, redisHealthy: () => false });
    fetchMock.mockResolvedValue(jsonResponse({ job_id: "j1", status: "done", progress: 1 }));
    const res = await request(app).get("/api/evaluate/j1");
    expect(res.status).toBe(200);
    expect(db.upsertEvaluationResult).toHaveBeenCalledWith("j1", expect.objectContaining({ status: "done" }));
  });

  it("caches /api/zone, serves gzip and honours If-None-Match", async () => {
    const app = createApp({ db: stubDb(), redisHealthy: () => false });
    fetchMock.mockImplementation(async () => jsonResponse({ name: "Koramangala", stores: [] }));
    const a = await request(app).get("/api/zone").set("accept-encoding", "gzip");
    expect(a.status).toBe(200);
    expect(a.headers["content-encoding"]).toBe("gzip");
    expect(a.body.name).toBe("Koramangala");
    const etag = a.headers.etag;
    expect(etag).toBeTruthy();
    const b = await request(app).get("/api/zone").set("if-none-match", etag);
    expect(b.status).toBe(304);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("health reports dependency state and history degrades without postgres", async () => {
    const app = createApp({ db: stubDb(), redisHealthy: () => true });
    fetchMock.mockResolvedValue(jsonResponse({ ok: true }));
    const h = await request(app).get("/api/health");
    expect(h.body).toEqual({ ok: true, engine: true, redis: true, db: false });
    const hist = await request(app).get("/api/history");
    expect(hist.status).toBe(200);
    expect(hist.body).toEqual({ runs: [], evaluations: [], db: false });
  });
});
