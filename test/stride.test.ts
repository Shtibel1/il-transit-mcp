import { describe, expect, it } from "vitest";
import { StrideApiError, StrideClient } from "../src/lib/stride.js";
import { NOW, fixtureFetch } from "./helpers.js";
import { SCENARIOS } from "./scenarios.mjs";

function makeClient(fetch = fixtureFetch()) {
  return {
    fetch,
    client: new StrideClient({
      fetch,
      now: () => NOW,
      retries: 1,
      retryDelayMs: 1,
    }),
  };
}

describe("StrideClient (recorded live fixtures)", () => {
  it("defaults date to yesterday in Asia/Jerusalem", () => {
    const { client } = makeClient();
    expect(client.defaultDate).toBe(SCENARIOS.date);
  });

  it("lists all active Israeli operators", async () => {
    const { client } = makeClient();
    const all = await client.listOperators();
    expect(all.date).toBe(SCENARIOS.date);
    expect(all.total).toBeGreaterThan(20);
    expect(all.operators.some((o) => o.operator_ref === 3 && o.agency_name === "אגד")).toBe(true);
    expect(all.operators.some((o) => o.operator_ref === 2 && o.agency_name === "רכבת ישראל")).toBe(true);
  });

  it("filters operators by Hebrew name, English alias, operator_ref, and respects limit", async () => {
    const { client, fetch } = makeClient();
    const byEn = await client.listOperators({ query: "Egged" });
    expect(byEn.operators.some((o) => o.operator_ref === 3)).toBe(true);

    const byHe = await client.listOperators({ query: "רכבת" });
    expect(byHe.operators.some((o) => o.operator_ref === 2)).toBe(true);

    const byRef = await client.listOperators({ query: "5" });
    expect(byRef.operators.some((o) => o.operator_ref === 5)).toBe(true);

    const limited = await client.listOperators({ limit: 3 });
    expect(limited.operators).toHaveLength(3);
    // All 4 calls shared the single cached /gtfs_agencies/list fetch
    expect(fetch.calls).toHaveLength(1);
  });

  it("searches routes with parsed origin/destination, route type label, and deduplication", async () => {
    const { client } = makeClient();
    const res = await client.searchRoutes({ route_short_name: "480", operator_ref: 3, date: SCENARIOS.date, limit: 10 });
    expect(res.total_returned).toBeGreaterThan(0);
    const first = res.routes[0]!;
    expect(first.route_short_name).toBe("480");
    expect(first.route_type_label).toBe("Bus");
    expect(first.origin).toBeTruthy();
    expect(first.destination).toBeTruthy();

    const keys = res.routes.map((r) => `${r.line_ref}:${r.operator_ref}:${r.route_direction}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("fetches single route details via getRoute", async () => {
    const { client } = makeClient();
    const route = await client.getRoute(SCENARIOS.routeId);
    expect(route.id).toBe(SCENARIOS.routeId);
    expect(route.line_ref).toBe(SCENARIOS.lineRef);
    expect(route.route_short_name).toBe("480");
    expect(route.route_type_label).toBe("Bus");
    expect(route.origin).toContain("סבידור");
    expect(route.destination).toContain("ירושלים");
  });

  it("searches stops by 5-digit stop code", async () => {
    const { client } = makeClient();
    const byCode = await client.searchStops({ code: SCENARIOS.stopCode, date: SCENARIOS.date, limit: 10 });
    expect(byCode.total_returned).toBe(1);
    expect(byCode.stops[0]?.code).toBe(20740);
    expect(byCode.stops[0]?.city).toBe("תל אביב יפו");
  });

  it("normalizes hyphenated Hebrew city names when searching stops", async () => {
    const { client } = makeClient();
    const byCity = await client.searchStops({ city: "תל אביב - יפו", date: SCENARIOS.date, limit: 15 });
    expect(byCity.normalized_city).toBe("תל אביב יפו");
    expect(byCity.total_returned).toBeGreaterThan(0);
    expect(byCity.stops[0]?.city).toBe("תל אביב יפו");
  });

  it("rejects searchStops when neither code nor city is provided", async () => {
    const { client } = makeClient();
    await expect(client.searchStops({})).rejects.toThrow(/code|city/i);
  });

  it("fetches single stop details via getStop", async () => {
    const { client } = makeClient();
    const stop = await client.getStop(SCENARIOS.stopId);
    expect(stop.id).toBe(SCENARIOS.stopId);
    expect(stop.code).toBe(20740);
    expect(stop.lat).toBeCloseTo(32.0829, 2);
    expect(stop.lon).toBeCloseTo(34.7956, 2);
  });

  it("lists scheduled route rides by gtfs_route_id with Israel-time formatting and summary", async () => {
    const { client } = makeClient();
    const byId = await client.getRouteRides({ gtfs_route_id: SCENARIOS.routeId, limit: 50 });
    expect(byId.summary.total_trips).toBeGreaterThan(0);
    expect(byId.summary.avg_headway_minutes).toBeGreaterThan(0);
    expect(byId.summary.avg_duration_minutes).toBeGreaterThan(0);
    expect(byId.rides[0]?.start_israel_time).toMatch(/^2026-12-17 /);
    expect(byId.rides[0]?.duration_minutes).toBeGreaterThan(0);
  });

  it("lists scheduled route rides by line_ref + operator_ref + date", async () => {
    const { client } = makeClient();
    const byLine = await client.getRouteRides({
      line_ref: SCENARIOS.lineRef,
      operator_ref: SCENARIOS.operatorRef,
      date: SCENARIOS.date,
      limit: 20,
    });
    expect(byLine.rides.length).toBeGreaterThan(0);
    expect(byLine.query.date).toBe(SCENARIOS.date);
  });

  it("rejects getRouteRides when neither gtfs_route_id nor line_ref+operator_ref are given", async () => {
    const { client } = makeClient();
    await expect(client.getRouteRides({})).rejects.toThrow(/gtfs_route_id/);
    await expect(client.getRouteRides({ line_ref: 7020 })).rejects.toThrow(/operator_ref/);
  });

  it("gets ordered ride stops and auto-derives arrival_time window via /gtfs_rides/get", async () => {
    const { client } = makeClient();
    const res = await client.getRideStops({ gtfs_ride_id: SCENARIOS.rideId });
    expect(res.total_stops).toBeGreaterThan(1);
    expect(res.stops[0]?.stop_sequence).toBe(1);
    for (let i = 1; i < res.stops.length; i++) {
      expect(res.stops[i]!.stop_sequence).toBeGreaterThanOrEqual(res.stops[i - 1]!.stop_sequence);
    }
    expect(res.stops[0]?.arrival_israel_time).toMatch(/^2026-12-17 /);
  });

  it("analyzes route reliability on Egged line 480", async () => {
    const { client } = makeClient();
    const res = await client.getRouteReliability({
      operator_ref: SCENARIOS.operatorRef,
      line_ref: SCENARIOS.lineRef,
      date_from: SCENARIOS.date,
      date_to: SCENARIOS.date,
    });
    expect(res.metrics.planned_rides).toBeGreaterThan(0);
    expect(res.metrics.executed_rides + res.metrics.missing_rides).toBe(res.metrics.planned_rides);
    expect(res.metrics.execution_rate_pct).not.toBeNull();
    expect(res.metrics.median_delay_minutes).not.toBeNull();
  });

  it("computes operator performance scorecard sorted by volume and by reliability", async () => {
    const { client } = makeClient();
    const byVol = await client.getOperatorPerformance({
      date_from: SCENARIOS.date,
      date_to: SCENARIOS.date,
      group_by: "operator_ref",
      sort_by: "volume",
    });
    expect(byVol.system_totals.planned_rides).toBeGreaterThan(50_000);
    expect(byVol.system_totals.execution_rate_pct).toBeGreaterThan(80);
    expect(byVol.rows[0]!.planned_rides).toBeGreaterThanOrEqual(byVol.rows[1]!.planned_rides);
    expect(byVol.rows.some((r) => r.operator_ref === 3 && r.agency_name === "אגד")).toBe(true);

    const byRel = await client.getOperatorPerformance({
      date_from: SCENARIOS.date,
      date_to: SCENARIOS.date,
      group_by: "operator_ref",
      sort_by: "reliability",
      limit: 5,
    });
    expect(byRel.rows).toHaveLength(5);
    expect(byRel.rows[0]!.execution_rate_pct ?? 0).toBeGreaterThanOrEqual(byRel.rows[1]!.execution_rate_pct ?? 0);
  });

  it("supports grouping operator performance by gtfs_route_hour", async () => {
    const { client } = makeClient();
    const byHour = await client.getOperatorPerformance({
      date_from: SCENARIOS.date,
      date_to: SCENARIOS.date,
      group_by: "gtfs_route_hour",
    });
    expect(byHour.rows.length).toBeGreaterThan(10);
    expect(byHour.system_totals.planned_rides).toBeGreaterThan(50_000);
  });

  it("queries SIRI GPS vehicle locations with speed and vehicle summary stats", async () => {
    const { client } = makeClient();
    const res = await client.getVehicleLocations({
      operator_ref: 5,
      recorded_at_time_from: "2026-12-18T07:30:00.000Z",
      recorded_at_time_to: "2026-12-18T07:45:00.000Z",
      limit: 25,
    });
    expect(res.summary.total_pings).toBeGreaterThan(0);
    expect(res.summary.unique_vehicles).toBeGreaterThan(0);
    expect(res.locations[0]?.lat).toBeGreaterThan(29);
    expect(res.locations[0]?.lon).toBeGreaterThan(34);
    expect(res.locations[0]?.recorded_israel_time).toMatch(/^2026-12-18 /);
  });

  it("retries transient 503 and 429 responses", async () => {
    let attempts = 0;
    const flakyFetch = (async () => {
      attempts++;
      if (attempts === 1) return new Response("busy", { status: 429 });
      if (attempts === 2) return new Response("error", { status: 503 });
      return new Response(JSON.stringify([{ date: "2026-12-17", operator_ref: 3, agency_name: "אגד" }]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof globalThis.fetch;

    const client = new StrideClient({ fetch: flakyFetch, retries: 2, retryDelayMs: 1, now: () => NOW });
    const res = await client.listOperators({ date: "2026-12-17" });
    expect(attempts).toBe(3);
    expect(res.total).toBe(1);
  });

  it("does not retry 4xx errors and throws StrideApiError", async () => {
    let attempts = 0;
    const errFetch = (async () => {
      attempts++;
      return new Response("bad request", { status: 400 });
    }) as typeof globalThis.fetch;
    const client = new StrideClient({ fetch: errFetch, retries: 2, retryDelayMs: 1, now: () => NOW });
    await expect(client.getRoute(999)).rejects.toBeInstanceOf(StrideApiError);
    expect(attempts).toBe(1);
  });

  it("validates date strings strictly as YYYY-MM-DD and supports clearCache()", async () => {
    const { client, fetch } = makeClient();
    await expect(client.listOperators({ date: "17-12-2026" })).rejects.toThrow(/YYYY-MM-DD/);
    await client.listOperators();
    expect(fetch.calls).toHaveLength(1);
    client.clearCache();
    await client.listOperators();
    expect(fetch.calls).toHaveLength(2);
  });
});
