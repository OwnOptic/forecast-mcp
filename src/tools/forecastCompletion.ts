/**
 * forecast_completion - flow-based "when will it be done?" forecast.
 *
 * Instead of estimating each task, this uses historical throughput (items
 * completed per period) and bootstraps future periods to answer: how many
 * periods until a backlog of N items is cleared? This is the Monte Carlo
 * delivery-forecasting method popular in agile / no-estimates teams.
 */

import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { simulateCompletion } from "../engine/simulate.js";
import { summarize, probabilityAtMost } from "../engine/stats.js";
import { runControls, histogramBucketShape } from "../schemas.js";
import { fmt, percentileTable, sparkline } from "../format.js";

/** Add `days` calendar days to an ISO date (YYYY-MM-DD), returning an ISO date. */
function addCalendarDays(isoDate: string, days: number): string {
  const d = new Date(isoDate + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + Math.ceil(days));
  return d.toISOString().slice(0, 10);
}

export function registerForecastCompletion(server: McpServer): void {
  server.registerTool(
    "forecast_completion",
    {
      title: "Forecast delivery date from throughput (Monte Carlo)",
      description:
        "Answer 'when will it be done?' from historical throughput instead of per-task estimates. Give the number of items completed in each recent period (e.g. stories per sprint) and the remaining backlog; the tool bootstraps future periods to forecast how many periods are needed to clear the backlog. Returns P50/P80/P90/P95 in periods, and calendar dates when a start date and period length are supplied. Optionally model scope creep with `splitRate`.",
      inputSchema: {
        throughputSamples: z
          .array(z.number().nonnegative())
          .min(1)
          .describe(
            "Historical items completed per period (e.g. [5, 8, 3, 6, 7]). Sampled with replacement to model future periods."
          ),
        backlog: z
          .number()
          .positive()
          .describe("Number of remaining items to complete (or the low end of a range)."),
        backlogHigh: z
          .number()
          .positive()
          .optional()
          .describe(
            "Optional high end of the backlog range. If set, backlog is sampled uniformly between `backlog` and `backlogHigh` (models scope uncertainty)."
          ),
        periodLabel: z
          .string()
          .default("period")
          .describe("Label for one throughput period (e.g. sprint, week)."),
        startDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("Optional ISO start date (YYYY-MM-DD) to translate periods into calendar dates."),
        periodDays: z
          .number()
          .positive()
          .default(7)
          .describe("Calendar days per period, used with startDate to compute completion dates."),
        splitRate: z
          .number()
          .min(0)
          .default(0)
          .describe(
            "Scope-creep factor: expected new items created per completed item (0 = fixed scope, 0.1 = 10% growth)."
          ),
        targetPeriods: z
          .number()
          .positive()
          .optional()
          .describe("Optional target number of periods. Returns the probability of finishing within it."),
        ...runControls,
      },
      outputSchema: {
        periodLabel: z.string(),
        iterations: z.number().int(),
        seed: z.number().int(),
        mean: z.number(),
        stdDev: z.number(),
        min: z.number(),
        max: z.number(),
        percentiles: z.record(z.string(), z.number()),
        histogram: z.array(histogramBucketShape),
        completionDates: z.record(z.string(), z.string()).optional(),
        targetPeriods: z.number().optional(),
        probabilityWithinTarget: z.number().optional(),
        scopeCreepCapped: z
          .boolean()
          .describe("True if any run hit the internal period cap (usually runaway scope creep)."),
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      const {
        throughputSamples,
        backlog,
        backlogHigh,
        periodLabel,
        startDate,
        periodDays,
        splitRate,
        targetPeriods,
        iterations,
        seed,
      } = args;

      const result = simulateCompletion({
        throughputSamples,
        backlogMin: backlog,
        backlogMax: backlogHigh ?? backlog,
        iterations,
        seed,
        splitRate,
        maxPeriods: 10000,
      });
      const stats = summarize(result.periods, [10, 50, 80, 90, 95]);

      const completionDates = startDate
        ? Object.fromEntries(
            Object.entries(stats.percentiles).map(([p, periods]) => [
              p,
              addCalendarDays(startDate, periods * periodDays),
            ])
          )
        : undefined;

      const probabilityWithinTarget =
        targetPeriods !== undefined
          ? probabilityAtMost(result.periods, targetPeriods)
          : undefined;

      const structuredContent = {
        periodLabel,
        iterations,
        seed,
        mean: stats.mean,
        stdDev: stats.stdDev,
        min: stats.min,
        max: stats.max,
        percentiles: stats.percentiles,
        histogram: stats.histogram,
        scopeCreepCapped: result.hitCap,
        ...(completionDates ? { completionDates } : {}),
        ...(targetPeriods !== undefined ? { targetPeriods } : {}),
        ...(probabilityWithinTarget !== undefined
          ? { probabilityWithinTarget }
          : {}),
      };

      const lines: string[] = [];
      lines.push("Delivery forecast (throughput-based)");
      lines.push(
        `${iterations.toLocaleString("en-US")} simulations - backlog ${fmt(backlog)}${
          backlogHigh ? ` to ${fmt(backlogHigh)}` : ""
        } items - seed ${seed}`
      );
      lines.push("");
      lines.push(`Mean: ${fmt(stats.mean)} ${periodLabel}s   Std dev: ${fmt(stats.stdDev)}`);
      lines.push("");
      lines.push(`Periods to done (${periodLabel}s):`);
      lines.push(percentileTable(stats.percentiles, periodLabel + "s"));
      if (completionDates) {
        lines.push("");
        lines.push("Completion dates:");
        for (const [p, date] of Object.entries(completionDates).sort(
          (a, b) => Number(a[0]) - Number(b[0])
        )) {
          lines.push(`  P${p.padStart(2, " ")}: ${date}`);
        }
      }
      lines.push("");
      lines.push(`Distribution shape: ${sparkline(stats.histogram)}`);
      if (probabilityWithinTarget !== undefined) {
        lines.push("");
        lines.push(
          `Probability of finishing within ${fmt(targetPeriods!)} ${periodLabel}s: ${(
            probabilityWithinTarget * 100
          ).toFixed(1)}%`
        );
      }
      if (result.hitCap) {
        lines.push("");
        lines.push(
          "Warning: some runs never finished (scope creep outpaced throughput). Lower splitRate or raise throughput."
        );
      }

      return {
        content: [{ type: "text", text: lines.join("\n") }],
        structuredContent,
      };
    }
  );
}
