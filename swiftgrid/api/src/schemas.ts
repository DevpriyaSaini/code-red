import { z } from "zod";

// Unknown keys are stripped (zod default) so only contract fields reach the engine.

/** Run / job / order ids used in URL paths. Restrictive so nothing odd reaches the engine URL. */
export const idParam = z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/, "invalid id");

const speed = z.number().finite().min(1).max(1000);
const seed = z.number().int().min(0).max(2_147_483_647);

export const createRunSchema = z.object({
  scenario: z.string().trim().min(1).max(64),
  seed: seed.optional(),
  speed: speed.optional(),
});

export const controlSchema = z
  .object({
    action: z.enum(["pause", "resume", "stop", "speed"]),
    speed: speed.optional(),
  })
  .refine((b) => b.action !== "speed" || b.speed !== undefined, {
    message: "speed is required when action is 'speed'",
    path: ["speed"],
  });

export const disruptTypes = ["rain", "rain_stop", "rider_shortage", "stockout", "surge"] as const;

export const disruptSchema = z.object({
  type: z.enum(disruptTypes),
  params: z
    .object({
      count: z.number().int().min(0).max(1000).optional(),
      store_id: z.string().min(1).max(32).optional(),
      multiplier: z.number().finite().positive().max(20).optional(),
      minutes: z.number().finite().positive().max(24 * 60).optional(),
    })
    .optional(),
});

export const orderSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lon: z.number().finite().min(-180).max(180),
  items: z.array(z.string().min(1).max(64)).min(1).max(30),
});

export const evaluateSchema = z.object({
  scenarios: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
  seeds: z.array(seed).max(100).optional(),
  ablation: z.boolean().optional(),
});

/** Compact, human-readable message from a zod error. */
export function formatZodError(err: z.ZodError): string {
  return err.issues
    .map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message))
    .join("; ");
}
