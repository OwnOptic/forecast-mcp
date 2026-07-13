import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../dist/index.js";

let client: Client;

beforeAll(async () => {
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const server = createServer();
  await server.connect(serverTransport);
  client = new Client({ name: "test-client", version: "1.0.0" });
  await client.connect(clientTransport);
});

afterAll(async () => {
  await client.close();
});

const tasks = [
  { name: "design", optimistic: 2, mostLikely: 4, pessimistic: 8 },
  { name: "build", optimistic: 5, mostLikely: 10, pessimistic: 30 },
  { name: "test", optimistic: 1, mostLikely: 3, pessimistic: 6 },
];

describe("tool registration", () => {
  it("exposes all five tools", async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual(
      [
        "forecast_completion",
        "forecast_cost",
        "forecast_duration",
        "pert_estimate",
        "sensitivity_analysis",
      ].sort()
    );
  });
});

describe("forecast_duration", () => {
  it("returns monotonic percentiles and a target probability", async () => {
    const res: any = await client.callTool({
      name: "forecast_duration",
      arguments: { tasks, unit: "days", target: 25, iterations: 20000 },
    });
    const s = res.structuredContent;
    expect(s.percentiles["50"]).toBeLessThanOrEqual(s.percentiles["80"]);
    expect(s.percentiles["80"]).toBeLessThanOrEqual(s.percentiles["95"]);
    expect(s.probabilityWithinTarget).toBeGreaterThan(0);
    expect(s.probabilityWithinTarget).toBeLessThanOrEqual(1);
    expect(res.content[0].type).toBe("text");
  });

  it("is reproducible across identical calls (default seed)", async () => {
    const a: any = await client.callTool({
      name: "forecast_duration",
      arguments: { tasks, iterations: 5000 },
    });
    const b: any = await client.callTool({
      name: "forecast_duration",
      arguments: { tasks, iterations: 5000 },
    });
    expect(a.structuredContent.percentiles).toEqual(
      b.structuredContent.percentiles
    );
  });
});

describe("forecast_cost", () => {
  it("returns a budget probability", async () => {
    const res: any = await client.callTool({
      name: "forecast_cost",
      arguments: {
        items: [
          { name: "licenses", optimistic: 1000, mostLikely: 1500, pessimistic: 3000 },
          { name: "services", optimistic: 5000, mostLikely: 8000, pessimistic: 15000 },
        ],
        unit: "CHF",
        budget: 12000,
        iterations: 20000,
      },
    });
    const s = res.structuredContent;
    expect(s.unit).toBe("CHF");
    expect(s.probabilityWithinBudget).toBeGreaterThan(0);
    expect(s.probabilityWithinBudget).toBeLessThan(1);
  });
});

describe("forecast_completion", () => {
  it("forecasts periods and calendar dates", async () => {
    const res: any = await client.callTool({
      name: "forecast_completion",
      arguments: {
        throughputSamples: [4, 5, 6, 5, 4, 6],
        backlog: 40,
        periodLabel: "sprint",
        startDate: "2026-07-13",
        periodDays: 14,
        iterations: 20000,
      },
    });
    const s = res.structuredContent;
    expect(s.percentiles["50"]).toBeGreaterThan(0);
    expect(s.completionDates["50"]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Later percentiles finish no earlier than earlier ones.
    expect(s.completionDates["95"] >= s.completionDates["50"]).toBe(true);
  });
});

describe("pert_estimate", () => {
  it("agrees with forecast_duration on the project mean", async () => {
    const pert: any = await client.callTool({
      name: "pert_estimate",
      arguments: { tasks },
    });
    const sim: any = await client.callTool({
      name: "forecast_duration",
      arguments: { tasks, iterations: 40000 },
    });
    const pertMean = pert.structuredContent.projectMean;
    const simMean = sim.structuredContent.mean;
    expect(Math.abs(pertMean - simMean)).toBeLessThan(0.6);
  });
});

describe("sensitivity_analysis", () => {
  it("ranks the widest-range task as the top driver", async () => {
    const res: any = await client.callTool({
      name: "sensitivity_analysis",
      arguments: { tasks, iterations: 20000 },
    });
    const drivers = res.structuredContent.drivers;
    // 'build' has the widest optimistic..pessimistic spread (5..30).
    expect(drivers[0].name).toBe("build");
    const total = drivers.reduce(
      (acc: number, d: any) => acc + d.contributionPct,
      0
    );
    expect(total).toBeCloseTo(100, 4);
  });
});
