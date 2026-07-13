/**
 * Builds the forecast-mcp MCP server: registers all tools against a fresh
 * McpServer instance. Kept separate from the transport/bootstrap code in
 * index.ts and httpServer.ts so both stdio and HTTP entry points (and tests)
 * can create servers the same way.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { registerForecastDuration } from "./tools/forecastDuration.js";
import { registerForecastCost } from "./tools/forecastCost.js";
import { registerForecastCompletion } from "./tools/forecastCompletion.js";
import { registerPertEstimate } from "./tools/pertEstimate.js";
import { registerSensitivityAnalysis } from "./tools/sensitivityAnalysis.js";

export const VERSION = "0.1.0";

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
