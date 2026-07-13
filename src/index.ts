#!/usr/bin/env node
/**
 * forecast-mcp - a Monte Carlo forecasting engine exposed over the Model
 * Context Protocol. Gives any MCP-capable AI client the ability to run
 * thousands of probabilistic simulations for project duration, cost, and
 * delivery-date forecasting - something LLMs cannot do reliably in-context.
 *
 * Transport: stdio (local). Fully offline; no network or API keys.
 */

import { fileURLToPath } from "node:url";
import process from "node:process";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { registerForecastDuration } from "./tools/forecastDuration.js";
import { registerForecastCost } from "./tools/forecastCost.js";
import { registerForecastCompletion } from "./tools/forecastCompletion.js";
import { registerPertEstimate } from "./tools/pertEstimate.js";
import { registerSensitivityAnalysis } from "./tools/sensitivityAnalysis.js";

const VERSION = "0.1.0";

export function createServer(): McpServer {
  const server = new McpServer(
    { name: "forecast-mcp", version: VERSION },
    {
      instructions:
        "Probabilistic forecasting tools. Provide three-point estimates (optimistic/mostLikely/pessimistic) for tasks or costs, or historical throughput for delivery forecasts. Prefer these tools over guessing a single number: they return calibrated P50/P80/P90/P95 confidence levels. Results are reproducible via the `seed` argument.",
    }
  );

  registerForecastDuration(server);
  registerForecastCost(server);
  registerForecastCompletion(server);
  registerPertEstimate(server);
  registerSensitivityAnalysis(server);

  return server;
}

async function main(): Promise<void> {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // stdio servers communicate on stdout; log lifecycle to stderr only.
  process.stderr.write(`forecast-mcp ${VERSION} ready (stdio)\n`);
}

/** Only launch the stdio server when run directly, not when imported (e.g. by tests). */
function isMainModule(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return fileURLToPath(import.meta.url) === entry;
  } catch {
    return false;
  }
}

if (isMainModule()) {
  main().catch((err) => {
    process.stderr.write(`forecast-mcp fatal: ${String(err)}\n`);
    process.exit(1);
  });
}
