/**
 * sensitivity_analysis - which tasks drive the uncertainty?
 *
 * Runs the Monte Carlo simulation while keeping each task's draws, then measures
 * how strongly each task correlates with the project total. Tasks with the
 * largest variance contribution are where tightening the estimate (or de-risking
 * the work) pays off most. This is the classic "tornado chart" input.
 */

import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { simulate } from "../engine/simulate.js";
import { correlation, stdDev } from "../engine/stats.js";
import { taskItemSchema, runControls } from "../schemas.js";
import { fmt } from "../format.js";

export function registerSensitivityAnalysis(server: McpServer): void {
  server.registerTool(
    "sensitivity_analysis",
    {
      title: "Sensitivity analysis (variance drivers)",
      description:
        "Identify which tasks contribute most to the uncertainty in a project total. Runs the Monte Carlo simulation and, for each task, computes its correlation with the total and its share of the total variance. Returns tasks ranked from biggest to smallest driver, so you know where reducing estimate uncertainty or de-risking the work has the most impact. This is the data behind a tornado chart.",
      inputSchema: {
        tasks: z.array(taskItemSchema).min(2).describe("At least two tasks (a single task is trivially 100%)."),
        unit: z.string().default("days"),
        ...runControls,
      },
      outputSchema: {
        unit: z.string(),
        iterations: z.number().int(),
        seed: z.number().int(),
        distribution: z.string(),
        totalStdDev: z.number(),
        drivers: z.array(
          z.object({
            name: z.string(),
            correlation: z
              .number()
              .describe("Pearson correlation of this task's draws with the project total (-1..1)."),
            contributionPct: z
              .number()
              .describe("Share of total variance attributable to this task (0..100, sums to ~100)."),
            stdDev: z.number().describe("Standard deviation of this task's own draws."),
          })
        ),
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      const { tasks, unit, distribution, iterations, seed } = args;
      const result = simulate(tasks, { iterations, seed, distribution });
      const totalStd = stdDev(result.totals);

      const raw = result.perItem.map((draws, i) => {
        const r = correlation(draws, result.totals);
        return {
          name: result.itemNames[i],
          correlation: r,
          rSquared: r * r,
          stdDev: stdDev(draws),
        };
      });

      const sumR2 = raw.reduce((acc, d) => acc + d.rSquared, 0) || 1;
      const drivers = raw
        .map((d) => ({
          name: d.name,
          correlation: d.correlation,
          contributionPct: (d.rSquared / sumR2) * 100,
          stdDev: d.stdDev,
        }))
        .sort((a, b) => b.contributionPct - a.contributionPct);

      const lines: string[] = [];
      lines.push("Sensitivity analysis - what drives the uncertainty");
      lines.push(
        `${iterations.toLocaleString("en-US")} simulations - ${distribution} - total std dev ${fmt(totalStd)} ${unit}`
      );
      lines.push("");
      lines.push("Variance drivers (largest first):");
      const maxPct = drivers[0]?.contributionPct ?? 1;
      for (const d of drivers) {
        const barLen = Math.round((d.contributionPct / maxPct) * 20);
        const bar = "█".repeat(Math.max(0, barLen)).padEnd(20, " ");
        lines.push(
          `  ${bar} ${d.contributionPct.toFixed(1).padStart(5, " ")}%  ${d.name} (r=${d.correlation.toFixed(2)})`
        );
      }

      return {
        content: [{ type: "text", text: lines.join("\n") }],
        structuredContent: {
          unit,
          iterations,
          seed,
          distribution,
          totalStdDev: totalStd,
          drivers,
        },
      };
    }
  );
}
