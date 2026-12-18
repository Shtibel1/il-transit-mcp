import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { createServer } from "../src/server.js";
import { NOW, fixtureFetch } from "./helpers.js";
import { SCENARIOS } from "./scenarios.mjs";

let closeAll: (() => Promise<void>) | undefined;

async function connect() {
  const fetch = fixtureFetch();
  const server = createServer({ fetch, now: () => NOW, retries: 0 });
  const client = new Client({ name: "test-client", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  closeAll = async () => {
    await client.close();
    await server.close();
  };
  return { client, fetch };
}

afterEach(async () => {
  await closeAll?.();
  closeAll = undefined;
});

async function callJson(client: Client, name: string, args: Record<string, unknown>) {
  const res = await client.callTool({ name, arguments: args });
  expect(res.isError, `tool ${name} failed`).not.toBe(true);
  expect(res.structuredContent).toBeTruthy();
  const text = (res.content as { type: string; text: string }[])[0]!.text;
  return JSON.parse(text);
}

describe("MCP server tools & resources", () => {
  it("lists all 10 registered tools", async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "get_operator_performance",
      "get_ride_stops",
      "get_route",
      "get_route_reliability",
      "get_route_rides",
      "get_stop",
      "get_vehicle_locations",
      "list_operators",
      "search_routes",
      "search_stops",
    ]);
  });

  it("lists both registered MCP resources", async () => {
    const { client } = await connect();
    const { resources } = await client.listResources();
    expect(resources.map((r) => r.uri).sort()).toEqual([
      "transit://operators",
      "transit://reliability/yesterday",
    ]);
  });

  it("runs list_operators tool", async () => {
    const { client } = await connect();
    const data = await callJson(client, "list_operators", { date: SCENARIOS.date, query: "Egged" });
    expect(data.operators[0].operator_ref).toBe(3);
  });

  it("runs search_routes tool", async () => {
    const { client } = await connect();
    const data = await callJson(client, "search_routes", { route_short_name: "480", operator_ref: 3, date: SCENARIOS.date, limit: 10 });
    expect(data.routes[0].route_short_name).toBe("480");
  });

  it("runs get_route tool", async () => {
    const { client } = await connect();
    const data = await callJson(client, "get_route", { gtfs_route_id: SCENARIOS.routeId });
    expect(data.id).toBe(SCENARIOS.routeId);
  });

  it("runs search_stops tool", async () => {
    const { client } = await connect();
    const data = await callJson(client, "search_stops", { code: SCENARIOS.stopCode, date: SCENARIOS.date, limit: 10 });
    expect(data.stops[0].code).toBe(20740);
  });

  it("runs get_stop tool", async () => {
    const { client } = await connect();
    const data = await callJson(client, "get_stop", { gtfs_stop_id: SCENARIOS.stopId });
    expect(data.id).toBe(SCENARIOS.stopId);
  });

  it("runs get_route_rides tool", async () => {
    const { client } = await connect();
    const data = await callJson(client, "get_route_rides", { gtfs_route_id: SCENARIOS.routeId, limit: 50 });
    expect(data.summary.total_trips).toBeGreaterThan(0);
  });

  it("runs get_ride_stops tool", async () => {
    const { client } = await connect();
    const data = await callJson(client, "get_ride_stops", { gtfs_ride_id: SCENARIOS.rideId });
    expect(data.total_stops).toBeGreaterThan(1);
  });

  it("runs get_route_reliability tool", async () => {
    const { client } = await connect();
    const data = await callJson(client, "get_route_reliability", {
      operator_ref: 3,
      line_ref: 7020,
      date_from: SCENARIOS.date,
      date_to: SCENARIOS.date,
    });
    expect(data.metrics.planned_rides).toBeGreaterThan(0);
  });

  it("runs get_operator_performance tool", async () => {
    const { client } = await connect();
    const data = await callJson(client, "get_operator_performance", {
      date_from: SCENARIOS.date,
      date_to: SCENARIOS.date,
      group_by: "operator_ref",
    });
    expect(data.system_totals.planned_rides).toBeGreaterThan(50_000);
  });

  it("runs get_vehicle_locations tool", async () => {
    const { client } = await connect();
    const data = await callJson(client, "get_vehicle_locations", {
      operator_ref: 5,
      recorded_at_time_from: "2026-12-18T07:30:00.000Z",
      recorded_at_time_to: "2026-12-18T07:45:00.000Z",
      limit: 25,
    });
    expect(data.summary.unique_vehicles).toBeGreaterThan(0);
  });

  it("reads transit://operators resource", async () => {
    const { client } = await connect();
    const res = await client.readResource({ uri: "transit://operators" });
    const data = JSON.parse((res.contents[0] as { text: string }).text);
    expect(data.total).toBeGreaterThan(20);
  });

  it("reads transit://reliability/yesterday resource", async () => {
    const { client } = await connect();
    const res = await client.readResource({ uri: "transit://reliability/yesterday" });
    const data = JSON.parse((res.contents[0] as { text: string }).text);
    expect(data.system_totals.planned_rides).toBeGreaterThan(50_000);
  });

  it("returns isError: true on domain validation errors", async () => {
    const { client } = await connect();
    const res = await client.callTool({ name: "search_stops", arguments: {} });
    expect(res.isError).toBe(true);
  });
});
