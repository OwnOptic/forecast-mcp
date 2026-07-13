/**
 * forecast_cost - Monte Carlo forecast of a total budget from a list of cost
 * line items with three-point estimates. Shares the simulation engine with
 * forecast_duration; only the framing and default unit differ.
 */

import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { simulate } from "../engine/simulate.js";
import { summarize, probabilityAtMost } from "../engine/stats.js";
import {
  taskItemSchema,
  runControls,
  summaryOutputShape,
} from "../schemas.js";
import { formatForecast } from "../format.js";

export function registerForecastCost(server: McpServer): void {
  server.registerTool(
    "forecast_cost",
    {
      title: "Forecast total cost / budget (Monte Carlo)",
      description:
        "Run a Monte Carlo simulation over a list of cost line items, each with an optimistic / most-likely / pessimistic amount, to produce a probabilistic forecast of the TOTAL budget. Returns P50/P80/P90/P95, mean, standard deviation, and a distribution shape. Optionally give a `budget` to get the probability of coming in at or under it. Ideal for building a contingency-aware estimate instead of a single point number.",
      inputSchema: {
        items: z
          .array(taskItemSchema)
          .min(1)
          .describe("Cost line items that are summed into a total budget."),
        budget: z
          .number()
          .optional()
          .describe(
            "Optional budget cap (same unit as the estimates). Returns the probability of coming in at or under it."
          ),
        unit: z
          .string()
          .default("EUR")
          .describe("Currency or unit label, used only for display (e.g. EUR, USD, CHF)."),
        ...runControls,
      },
      outputSchema: {
        ...summaryOutputShape,
        budget: z.number().optional(),
        probabilityWithinBudget: z
          .number()
          .optional()
          .describe("Probability (0..1) of coming in at or under `budget`."),
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      const { items, budget, unit, distribution, iterations, seed } = args;
      const result = simulate(items, { iterations, seed, distribution });
      const stats = summarize(result.totals, [10, 50, 80, 90, 95]);
      const probabilityWithinBudget =
        budget !== undefined
          ? probabilityAtMost(result.totals, budget)
          : undefined;

      const structuredContent = {
        unit,
        iterations,
        seed,
        distribution,
        mean: stats.mean,
        stdDev: stats.stdDev,
        min: stats.min,
        max: stats.max,
        percentiles: stats.percentiles,
        histogram: stats.histogram,
        ...(budget !== undefined ? { budget } : {}),
        ...(probabilityWithinBudget !== undefined
          ? { probabilityWithinBudget }
          : {}),
      };

      const text = formatForecast("Total cost forecast", stats, unit, {
        iterations,
        distribution,
        seed,
        target: budget,
        probabilityWithinTarget: probabilityWithinBudget,
      });

      return {
        content: [{ type: "text", text }],
        structuredContent,
      };
    }
  );
}
