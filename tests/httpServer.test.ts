import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { Server as HttpServer } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { startHttpServer } from "../dist/httpServer.js";

let httpServer: HttpServer;
let baseUrl: string;

beforeAll(async () => {
  // Port 0 asks the OS for a free ephemeral port; read the real port back off
  // the listening server so the test never collides with anything else.
  httpServer = await startHttpServer({ port: 0, host: "127.0.0.1" });
  const address = httpServer.address();
  if (address === null || typeof address === "string") {
    throw new Error("Expected an AddressInfo from the HTTP server.");
  }
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => httpServer.close(() => resolve()));
});

describe("Streamable HTTP transport", () => {
  it("answers a health check", async () => {
    const res = await fetch(`${baseUrl}/healthz`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("ok");
    expect(body.server).toBe("forecast-mcp");
  });

  it("rejects GET and DELETE on /mcp (stateless server)", async () => {
    const get = await fetch(`${baseUrl}/mcp`);
    expect(get.status).toBe(405);
    const del = await fetch(`${baseUrl}/mcp`, { method: "DELETE" });
    expect(del.status).toBe(405);
  });

  it("serves a full MCP session over HTTP: list and call a tool", async () => {
    const transport = new StreamableHTTPClientTransport(
      new URL(`${baseUrl}/mcp`)
    );
    const client = new Client({ name: "http-test-client", version: "1.0.0" });
    await client.connect(transport);

    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toContain("forecast_duration");

    const result: any = await client.callTool({
      name: "pert_estimate",
      arguments: {
        tasks: [
          { name: "design", optimistic: 2, mostLikely: 4, pessimistic: 8 },
          { name: "build", optimistic: 5, mostLikely: 10, pessimistic: 30 },
        ],
      },
    });
    // PERT mean = (2 + 4*4 + 8)/6 + (5 + 4*10 + 30)/6 = 4.333 + 12.5 = 16.833
    expect(result.structuredContent.projectMean).toBeCloseTo(16.83, 1);

    await client.close();
  });

  it("each call is independent (stateless: no session persists across requests)", async () => {
    // Two separate client connections against the same stateless endpoint
    // should each work standalone - there is no shared session to break.
    for (let i = 0; i < 2; i++) {
      const transport = new StreamableHTTPClientTransport(
        new URL(`${baseUrl}/mcp`)
      );
      const client = new Client({ name: `client-${i}`, version: "1.0.0" });
      await client.connect(transport);
      const { tools } = await client.listTools();
      expect(tools.length).toBe(5);
      await client.close();
    }
  });
});
