/**
 * pert_estimate - fast analytical three-point estimate. No simulation, so it is
 * instant and fully deterministic. Complements the Monte Carlo tools and serves
 * as a sanity check (its mean should match forecast_duration's mean closely).
 */

import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { pertEstimate } from "../engine/pert.js";
import { fmt } from "../format.js";

export function registerPertEstimate(server: McpServer): void {
  server.registerTool(
    "pert_estimate",
    {
      title: "PERT three-point estimate (analytical)",
      description:
        "Compute a classic PERT estimate from tasks with optimistic / most-likely / pessimistic values. Returns each task's expected value and standard deviation, the rolled-up project mean and standard deviation, and the value achievable at each confidence level (via a normal approximation). Instant and deterministic - use it for a quick estimate or to cross-check a Monte Carlo forecast. Assumes tasks are independent and summed.",
      inputSchema: {
        tasks: z
          .array(
            z
              .object({
                name: z.string().min(1),
                optimistic: z.number(),
                mostLikely: z.number(),
                pessimistic: z.number(),
              })
              .refine(
                (o) =>
                  o.optimistic <= o.mostLikely && o.mostLikely <= o.pessimistic,
                { message: "Require optimistic <= mostLikely <= pessimistic." }
              )
          )
          .min(1),
        unit: z.string().default("days").describe("Unit label for display."),
        confidence: z
          .array(z.number().min(1).max(99))
          .default([50, 80, 90, 95])
          .describe("Confidence levels (percent) at which to report achievable values."),
      },
      outputSchema: {
        unit: z.string(),
        items: z.array(
          z.object({
            name: z.string(),
            mean: z.number(),
            stdDev: z.number(),
            variance: z.number(),
          })
        ),
        projectMean: z.number(),
        projectStdDev: z.number(),
        projectVariance: z.number(),
        confidenceLevels: z.record(z.string(), z.number()),
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      const { tasks, unit, confidence } = args;
      const result = pertEstimate(tasks, confidence);

      const lines: string[] = [];
      lines.push("PERT estimate (analytical)");
      lines.push("");
      lines.push(`Project mean: ${fmt(result.projectMean)} ${unit}`);
      lines.push(`Project std dev: ${fmt(result.projectStdDev)} ${unit}`);
      lines.push("");
      lines.push("Achievable value by confidence level:");
      for (const [c, v] of Object.entries(result.confidenceLevels).sort(
        (a, b) => Number(a[0]) - Number(b[0])
      )) {
        lines.push(`  ${c}%: ${fmt(v)} ${unit}`);
      }
      lines.push("");
      lines.push("Per task (mean +/- std dev):");
      for (const it of result.items) {
        lines.push(`  ${it.name}: ${fmt(it.mean)} +/- ${fmt(it.stdDev)} ${unit}`);
      }

      return {
        content: [{ type: "text", text: lines.join("\n") }],
        structuredContent: { unit, ...result },
      };
    }
  );
}
