import { describe, expect, it } from "vitest";
import { StrideClient, type RawRideStop } from "../src/lib/stride.js";
import { joinDirectTrips } from "../src/lib/trips.js";
import { NOW, fixtureFetch } from "./helpers.js";
import { SCENARIOS } from "./scenarios.mjs";

function makeClient() {
  const fetch = fixtureFetch();
  return { fetch, client: new StrideClient({ fetch, now: () => NOW, retries: 0 }) };
}

const WINDOW = { from_time: "07:00", to_time: "09:00" } as const;

describe("findDirectTrips (recorded live fixtures)", () => {
  it("finds every 480/490 ride from Savidor (20740) to Hemed interchange (640) between 07:00 and 09:00", async () => {
    const { client, fetch } = makeClient();
    const res = await client.findDirectTrips({ from_code: 20740, to_code: 640, date: SCENARIOS.date, ...WINDOW });
    expect(fetch.calls).toHaveLength(2);
    expect(res.from).toMatchObject({ code: 20740, city: "תל אביב יפו" });
    expect(res.from.name).toContain("סבידור");
    expect(res.to).toMatchObject({ code: 640, name: "מחלף חמד" });
    expect(res.window).toMatchObject({ from_time: "07:00", to_time: "09:00", max_travel_minutes: 180 });
    expect(res.total_trips).toBe(11);
    expect(res.truncated).toBe(false);
    expect(res.note).toBeUndefined();
    expect(res.trips[0]).toMatchObject({
      route_short_name: "490",
      agency_name: "אגד",
      departure_israel_time: "2026-12-17 07:05:00",
      arrival_israel_time: "2026-12-17 07:43:05",
      travel_minutes: 38.08,
      stops_travelled: 3,
      route_type_label: "Bus",
    });
    const deps = res.trips.map((t) => Date.parse(t.departure_time!));
    expect([...deps].sort((a, b) => a - b)).toEqual(deps);
    for (const t of res.trips) {
      expect(t.to_stop_sequence).toBeGreaterThan(t.from_stop_sequence);
      expect(Date.parse(t.arrival_time!)).toBeGreaterThan(Date.parse(t.departure_time!));
      expect(t.departure_israel_time! >= "2026-12-17 07:00:00" && t.departure_israel_time! <= "2026-12-17 09:00:00").toBe(true);
    }
    expect(res.lines.map((l) => [l.route_short_name, l.trips, l.first_departure_israel_time, l.last_departure_israel_time])).toEqual([
      ["490", 7, "2026-12-17 07:05:00", "2026-12-17 09:00:00"],
      ["480", 4, "2026-12-17 07:20:00", "2026-12-17 08:50:00"],
    ]);
    expect(res.fastest).toMatchObject({ route_short_name: "490", travel_minutes: 38.08 });
  });

  it("reports opposite-direction rides instead of trips when the stops are swapped", async () => {
    const { client } = makeClient();
    const res = await client.findDirectTrips({ from_code: 640, to_code: 20740, date: SCENARIOS.date, ...WINDOW });
    expect(res.total_trips).toBe(0);
    expect(res.trips).toEqual([]);
    expect(res.fastest).toBeNull();
    expect(res.wrong_direction).toBe(8);
    expect(res.note).toMatch(/opposite direction/);
  });

  it("excludes rides that do not allow alighting at the destination (480 at Kibbutz Galuyot)", async () => {
    const { client } = makeClient();
    const res = await client.findDirectTrips({ from_code: 20740, to_code: 25069, date: SCENARIOS.date, ...WINDOW });
    expect(res.total_trips).toBe(0);
    expect(res.excluded_no_alighting).toBe(4);
    expect(res.excluded_no_boarding).toBe(0);
    expect(res.note).toMatch(/alighting at the destination \(4\)/);
  });

  it("applies the limit and flags truncation", async () => {
    const { client } = makeClient();
    const res = await client.findDirectTrips({ from_code: 20740, to_code: 640, date: SCENARIOS.date, ...WINDOW, limit: 3 });
    expect(res.trips).toHaveLength(3);
    expect(res.total_trips).toBe(11);
    expect(res.total_returned).toBe(3);
    expect(res.truncated).toBe(true);
  });

  it("rejects bad stop codes and invalid windows before calling the API", async () => {
    const { client, fetch } = makeClient();
    await expect(client.findDirectTrips({ from_code: 20740, to_code: 20740 })).rejects.toThrow(/same stop/);
    await expect(client.findDirectTrips({ from_code: 0, to_code: 640 })).rejects.toThrow(/positive integer/);
    await expect(client.findDirectTrips({ from_code: 20740, to_code: 640, from_time: "07:00", hours: 8 })).rejects.toThrow(/too long/);
    await expect(client.findDirectTrips({ from_code: 20740, to_code: 640, date: "17/12/2026" })).rejects.toThrow(/date/);
    expect(fetch.calls).toHaveLength(0);
  });
});

// Minimal stop visits for edge cases the live fixtures do not cover (loop rides, long rides).
function visit(ride: number, seq: number, time: string, extra: Partial<RawRideStop> = {}): RawRideStop {
  return {
    id: ride * 100 + seq,
    gtfs_stop_id: 1000 + seq,
    gtfs_ride_id: ride,
    arrival_time: time,
    departure_time: time,
    stop_sequence: seq,
    pickup_type: 0,
    drop_off_type: 0,
    shape_dist_traveled: null,
    gtfs_stop__code: null,
    gtfs_stop__lat: null,
    gtfs_stop__lon: null,
    gtfs_stop__name: null,
    gtfs_stop__city: null,
    gtfs_route__route_short_name: "1",
    ...extra,
  } as RawRideStop;
}

describe("joinDirectTrips", () => {
  const win = { fromMs: Date.parse("2026-12-17T05:00:00Z"), toMs: Date.parse("2026-12-17T07:00:00Z") };

  it("uses the first boardable origin visit and the first alightable destination after it on loop rides", () => {
    const origins = [visit(1, 2, "2026-12-17T05:10:00Z", { pickup_type: 1 }), visit(1, 8, "2026-12-17T05:40:00Z")];
    const dests = [visit(1, 5, "2026-12-17T05:25:00Z"), visit(1, 12, "2026-12-17T06:00:00Z"), visit(1, 15, "2026-12-17T06:10:00Z")];
    const out = joinDirectTrips(origins, dests, win);
    expect(out.trips).toHaveLength(1);
    expect(out.trips[0]).toMatchObject({ from_stop_sequence: 8, to_stop_sequence: 12, travel_minutes: 20, stops_travelled: 4 });
  });

  it("ignores origin visits outside the window and drops rides longer than maxTravelMinutes", () => {
    const origins = [visit(1, 1, "2026-12-17T04:59:00Z"), visit(2, 1, "2026-12-17T05:30:00Z"), visit(3, 1, "2026-12-17T06:00:00Z")];
    const dests = [visit(1, 4, "2026-12-17T05:20:00Z"), visit(2, 4, "2026-12-17T08:00:00Z"), visit(3, 4, "2026-12-17T06:45:00Z")];
    const out = joinDirectTrips(origins, dests, { ...win, maxTravelMinutes: 60 });
    expect(out.trips.map((t) => t.gtfs_ride_id)).toEqual([3]);
    expect(out.excluded_too_long).toBe(1);
    expect(out.lines).toEqual([expect.objectContaining({ trips: 1, min_travel_minutes: 45, median_travel_minutes: 45 })]);
  });

  it("classifies boarding-restricted and opposite-direction rides", () => {
    const origins = [visit(1, 1, "2026-12-17T05:10:00Z", { pickup_type: 1 }), visit(2, 6, "2026-12-17T05:10:00Z")];
    const dests = [visit(1, 3, "2026-12-17T05:30:00Z"), visit(2, 2, "2026-12-17T05:00:00Z")];
    const out = joinDirectTrips(origins, dests, win);
    expect(out.trips).toEqual([]);
    expect(out.excluded_no_boarding).toBe(1);
    expect(out.wrong_direction).toBe(1);
  });
});
