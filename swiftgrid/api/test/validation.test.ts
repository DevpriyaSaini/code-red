import { describe, expect, it } from "vitest";
import {
  controlSchema,
  createRunSchema,
  disruptSchema,
  evaluateSchema,
  idParam,
  orderSchema,
} from "../src/schemas";

describe("createRunSchema", () => {
  it("accepts the contract example", () => {
    expect(createRunSchema.parse({ scenario: "evening_rush", seed: 42, speed: 60 })).toEqual({
      scenario: "evening_rush",
      seed: 42,
      speed: 60,
    });
  });
  it("rejects non-integer seed, out-of-range speed and missing scenario", () => {
    expect(createRunSchema.safeParse({ scenario: "x", seed: 4.2 }).success).toBe(false);
    expect(createRunSchema.safeParse({ scenario: "x", speed: 0 }).success).toBe(false);
    expect(createRunSchema.safeParse({ scenario: "x", speed: 1001 }).success).toBe(false);
    expect(createRunSchema.safeParse({ seed: 1 }).success).toBe(false);
    expect(createRunSchema.safeParse({ scenario: 7 }).success).toBe(false);
  });
  it("strips unknown keys", () => {
    expect(createRunSchema.parse({ scenario: "a", evil: true })).toEqual({ scenario: "a" });
  });
});

describe("controlSchema", () => {
  it("requires speed for the speed action", () => {
    expect(controlSchema.safeParse({ action: "speed" }).success).toBe(false);
    expect(controlSchema.safeParse({ action: "speed", speed: 120 }).success).toBe(true);
    expect(controlSchema.safeParse({ action: "pause" }).success).toBe(true);
    expect(controlSchema.safeParse({ action: "rewind" }).success).toBe(false);
  });
});

describe("disruptSchema", () => {
  it("accepts every contract disruption type", () => {
    for (const type of ["rain", "rain_stop", "rider_shortage", "stockout", "surge"]) {
      expect(disruptSchema.safeParse({ type }).success).toBe(true);
    }
  });
  it("rejects unknown types and bad params", () => {
    expect(disruptSchema.safeParse({ type: "earthquake" }).success).toBe(false);
    expect(disruptSchema.safeParse({ type: "surge", params: { multiplier: -1 } }).success).toBe(false);
    expect(
      disruptSchema.safeParse({ type: "stockout", params: { store_id: "S2", minutes: 30 } }).success,
    ).toBe(true);
  });
});

describe("orderSchema", () => {
  const ok = { lat: 12.93, lon: 77.62, items: ["sku_1"] };
  it("accepts a valid order", () => {
    expect(orderSchema.safeParse(ok).success).toBe(true);
  });
  it("caps items at 30 and requires numeric coordinates", () => {
    const items = Array.from({ length: 31 }, (_, i) => `sku_${i}`);
    expect(orderSchema.safeParse({ ...ok, items }).success).toBe(false);
    expect(orderSchema.safeParse({ ...ok, items: items.slice(0, 30) }).success).toBe(true);
    expect(orderSchema.safeParse({ ...ok, lat: "12.9" }).success).toBe(false);
    expect(orderSchema.safeParse({ ...ok, items: [] }).success).toBe(false);
    expect(orderSchema.safeParse({ ...ok, lon: 999 }).success).toBe(false);
  });
});

describe("evaluateSchema / idParam", () => {
  it("validates evaluate bodies", () => {
    expect(evaluateSchema.safeParse({}).success).toBe(true);
    expect(evaluateSchema.safeParse({ scenarios: ["evening_rush"], seeds: [1, 2], ablation: true }).success).toBe(true);
    expect(evaluateSchema.safeParse({ seeds: [1.5] }).success).toBe(false);
  });
  it("rejects path-traversal-ish ids", () => {
    expect(idParam.safeParse("run_abc-123").success).toBe(true);
    expect(idParam.safeParse("../zone").success).toBe(false);
    expect(idParam.safeParse("a/b").success).toBe(false);
  });
});
