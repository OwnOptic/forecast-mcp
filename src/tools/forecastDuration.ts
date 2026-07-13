/**
 * forecast_duration - Monte Carlo forecast of a project's total duration from a
 * list of tasks with three-point estimates.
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

export function registerForecastDuration(server: McpServer): void {
  server.registerTool(
    "forecast_duration",
    {
      title: "Forecast project duration (Monte Carlo)",
      description:
        "Run a Monte Carlo simulation over a list of tasks, each with an optimistic / most-likely / pessimistic duration, to produce a probabilistic forecast of the TOTAL project duration. Returns P50/P80/P90/P95, mean, standard deviation, and a distribution shape. Optionally give a `target` to get the probability of finishing within it. Use this instead of guessing a single deadline: it turns three-point estimates into calibrated confidence levels. Tasks are summed (run in series).",
      inputSchema: {
        tasks: z
          .array(taskItemSchema)
          .min(1)
          .describe("The tasks whose durations are summed into a project total."),
        target: z
          .number()
          .optional()
          .describe(
            "Optional target duration (same unit as the estimates). Returns the probability of finishing within it."
          ),
        unit: z
          .string()
          .default("days")
          .describe("Unit label for the estimates, used only for display (e.g. days, hours, weeks)."),
        ...runControls,
      },
      outputSchema: {
        ...summaryOutputShape,
        target: z.number().optional(),
        probabilityWithinTarget: z
          .number()
          .optional()
          .describe("Probability (0..1) of finishing within `target`."),
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      const { tasks, target, unit, distribution, iterations, seed } = args;
      const result = simulate(tasks, { iterations, seed, distribution });
      const stats = summarize(result.totals, [10, 50, 80, 90, 95]);
      const probabilityWithinTarget =
        target !== undefined
          ? probabilityAtMost(result.totals, target)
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
        ...(target !== undefined ? { target } : {}),
        ...(probabilityWithinTarget !== undefined
          ? { probabilityWithinTarget }
          : {}),
      };

      const text = formatForecast(
        "Project duration forecast",
        stats,
        unit,
        { iterations, distribution, seed, target, probabilityWithinTarget }
      );

      return {
        content: [{ type: "text", text }],
        structuredContent,
      };
    }
  );
}
