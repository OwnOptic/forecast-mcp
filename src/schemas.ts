/**
 * Shared Zod schemas for tool inputs and outputs.
 *
 * Input shapes are exported as raw shapes (plain objects of Zod types) so they
 * can be passed straight to `server.registerTool`. Output shapes are likewise
 * raw shapes used as `outputSchema`, which the SDK validates `structuredContent`
 * against.
 */

import { z } from "zod";
import { DEFAULT_SEED } from "./engine/prng.js";

export const DEFAULT_ITERATIONS = 10000;
export const MAX_ITERATIONS = 200000;

export const distributionEnum = z
  .enum(["pert", "triangular", "normal", "lognormal", "uniform"])
  .describe(
    "Probability distribution for the estimate. 'pert' (beta-PERT) is the project-management default."
  );

/** A single line item with a three-point estimate. */
export const taskItemSchema = z
  .object({
    name: z.string().min(1).describe("Human-readable name of the task or cost line item."),
    optimistic: z
      .number()
      .describe("Best-case value (10th percentile / everything goes right)."),
    mostLikely: z.number().describe("Most likely value (the mode)."),
    pessimistic: z
      .number()
      .describe("Worst-case value (90th percentile / things go wrong)."),
    distribution: distributionEnum.optional().describe(
      "Optional per-item distribution override; defaults to the run-level distribution."
    ),
  })
  .refine((o) => o.optimistic <= o.mostLikely && o.mostLikely <= o.pessimistic, {
    message:
      "Require optimistic <= mostLikely <= pessimistic for each item.",
  });

export type TaskItemInput = z.infer<typeof taskItemSchema>;

/** Common Monte Carlo run controls reused across tools. */
export const runControls = {
  distribution: distributionEnum.default("pert"),
  iterations: z
    .number()
    .int()
    .min(100)
    .max(MAX_ITERATIONS)
    .default(DEFAULT_ITERATIONS)
    .describe(`Number of Monte Carlo iterations (100..${MAX_ITERATIONS}).`),
  seed: z
    .number()
    .int()
    .default(DEFAULT_SEED)
    .describe(
      "PRNG seed. Fixed by default so results are reproducible; change it to explore alternate random streams."
    ),
};

// ---------------------------------------------------------------------------
// Reusable output shapes
// ---------------------------------------------------------------------------

export const histogramBucketShape = z.object({
  start: z.number(),
  end: z.number(),
  count: z.number().int(),
});

/** Fields shared by the simulation-based outputs. */
export const summaryOutputShape = {
  unit: z.string().describe("Unit of the forecast values (e.g. days, EUR)."),
  iterations: z.number().int(),
  seed: z.number().int(),
  distribution: z.string(),
  mean: z.number(),
  stdDev: z.number(),
  min: z.number(),
  max: z.number(),
  percentiles: z
    .record(z.string(), z.number())
    .describe("Map of percentile label (e.g. '80') to value."),
  histogram: z.array(histogramBucketShape),
};
