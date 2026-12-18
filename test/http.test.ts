import { afterEach, describe, expect, it } from "vitest";
import { parseAllowedOrigins, startHttpServer, type RunningHttpServer } from "../src/http.js";
import { VERSION } from "../src/version.js";
import { NOW, fixtureFetch } from "./helpers.js";
import { SCENARIOS } from "./scenarios.mjs";

let running: RunningHttpServer | undefined;

afterEach(async () => {
  await running?.close();
  running = undefined;
});

const MCP_HEADERS = {
  "Content-Type": "application/json",
  Accept: "application/json, text/event-stream",
};

describe("parseAllowedOrigins", () => {
  it("returns empty array for undefined or blank input", () => {
    expect(parseAllowedOrigins(undefined)).toEqual([]);
    expect(parseAllowedOrigins("   ")).toEqual([]);
  });

  it("normalizes trailing slashes and deduplicates origins", () => {
    expect(parseAllowedOrigins("https://a.example/, http://localhost:3000 https://a.example")).toEqual([
      "https://a.example",
      "http://localhost:3000",
    ]);
  });

  it("rejects malformed, non-http, or path-containing origins", () => {
    expect(() => parseAllowedOrigins("not a url")).toThrow(/Invalid origin/);
    expect(() => parseAllowedOrigins("ftp://example.com")).toThrow(/Invalid origin/);
    expect(() => parseAllowedOrigins("https://example.com/path")).toThrow(/Invalid origin/);
  });
});

describe("Streamable HTTP transport", () => {
  it("serves GET /healthz with name and version", async () => {
    running = await startHttpServer({ port: 0, fetch: fixtureFetch(), now: () => NOW });
    const base = running.url.replace(/\/mcp$/, "");
    const health = await fetch(`${base}/healthz`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ status: "ok", name: "il-transit-mcp", version: VERSION });
  });

  it("returns 404 for unknown paths and 405 for non-POST on /mcp", async () => {
    running = await startHttpServer({ port: 0, fetch: fixtureFetch(), now: () => NOW });
    const base = running.url.replace(/\/mcp$/, "");
    expect((await fetch(`${base}/unknown`)).status).toBe(404);

    const getMcp = await fetch(running.url);
    expect(getMcp.status).toBe(405);
    expect(getMcp.headers.get("allow")).toBe("POST");
  });

  it("rejects disallowed Origin headers with 403 and accepts allowed Origins", async () => {
    running = await startHttpServer({
      port: 0,
      allowedOrigins: ["https://ok.example"],
      fetch: fixtureFetch(),
      now: () => NOW,
    });
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" });

    const denied = await fetch(running.url, {
      method: "POST",
      headers: { ...MCP_HEADERS, Origin: "https://evil.example" },
      body,
    });
    expect(denied.status).toBe(403);

    const allowed = await fetch(running.url, {
      method: "POST",
      headers: { ...MCP_HEADERS, Origin: "https://ok.example" },
      body,
    });
    expect(allowed.status).toBe(200);
    expect(await allowed.text()).toContain("list_operators");
  });

  it("rejects invalid JSON body with 400", async () => {
    running = await startHttpServer({ port: 0, fetch: fixtureFetch(), now: () => NOW });
    const bad = await fetch(running.url, {
      method: "POST",
      headers: MCP_HEADERS,
      body: "{bad json",
    });
    expect(bad.status).toBe(400);
  });

  it("shares StrideClient response cache across stateless POST /mcp calls", async () => {
    const fetchStub = fixtureFetch();
    running = await startHttpServer({ port: 0, fetch: fetchStub, now: () => NOW });
    const body = JSON.stringify({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "list_operators", arguments: { date: SCENARIOS.date } },
    });
    const r1 = await fetch(running.url, { method: "POST", headers: MCP_HEADERS, body });
    const r2 = await fetch(running.url, { method: "POST", headers: MCP_HEADERS, body });
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(fetchStub.calls).toHaveLength(1);
  });
});
