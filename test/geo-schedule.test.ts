import { describe, expect, it } from "vitest";
import {
  boundingBox,
  haversineMeters,
  inBoundingBox,
  israelLocalToUtc,
  israelUtcOffsetMs,
  parseClockTime,
  resolveTimeWindow,
  walkMinutes,
} from "../src/lib/geo.js";
import { StrideClient } from "../src/lib/stride.js";
import { NOW, fixtureFetch } from "./helpers.js";
import { SCENARIOS } from "./scenarios.mjs";

const SAVIDOR = { lat: 32.082918, lon: 34.795635 };

function makeClient() {
  const fetch = fixtureFetch();
  return { fetch, client: new StrideClient({ fetch, now: () => NOW, retries: 0 }) };
}

describe("geo helpers", () => {
  it("computes Haversine distance (zero, symmetry, known city pair)", () => {
    expect(haversineMeters(32, 34.8, 32, 34.8)).toBe(0);
    // Tel Aviv Savidor -> Jerusalem central area: ~54 km
    const d = haversineMeters(SAVIDOR.lat, SAVIDOR.lon, 31.7887, 35.2028);
    expect(d).toBeGreaterThan(50_000);
    expect(d).toBeLessThan(56_000);
    expect(haversineMeters(31.7887, 35.2028, SAVIDOR.lat, SAVIDOR.lon)).toBeCloseTo(d, 6);
    // 0.001 degree of latitude ~= 111.2 m
    expect(haversineMeters(32, 34.8, 32.001, 34.8)).toBeCloseTo(111.2, 0);
  });

  it("builds a bounding box that contains every point within the radius", () => {
    for (const radius of [50, 300, 500, 2000]) {
      const box = boundingBox(SAVIDOR.lat, SAVIDOR.lon, radius);
      expect(inBoundingBox(SAVIDOR.lat, SAVIDOR.lon, box)).toBe(true);
      for (let deg = 0; deg < 360; deg += 5) {
        const brng = (deg * Math.PI) / 180;
        const dLat = ((radius * 0.999 * Math.cos(brng)) / 6_371_008.8) * (180 / Math.PI);
        const dLon = (((radius * 0.999 * Math.sin(brng)) / 6_371_008.8) * (180 / Math.PI)) / Math.cos((SAVIDOR.lat * Math.PI) / 180);
        expect(inBoundingBox(SAVIDOR.lat + dLat, SAVIDOR.lon + dLon, box)).toBe(true);
      }
      // and a point clearly outside is excluded by the box on the north side
      expect(inBoundingBox(box.lat_max + 0.001, SAVIDOR.lon, box)).toBe(false);
    }
  });

  it("estimates walking minutes at 80 m/min", () => {
    expect(walkMinutes(0)).toBe(0);
    expect(walkMinutes(400)).toBe(5);
    expect(walkMinutes(86)).toBe(1.1);
  });
});

describe("Israel-time window helpers", () => {
  it("parses and validates HH:MM", () => {
    expect(parseClockTime("07:30", "from_time")).toBe(450);
    expect(parseClockTime("00:00", "from_time")).toBe(0);
    expect(() => parseClockTime("24:00", "from_time")).toThrow(/HH:MM/);
    expect(() => parseClockTime("7:30", "from_time")).toThrow(/HH:MM/);
    expect(() => parseClockTime("07:60", "to_time")).toThrow(/to_time/);
  });

  it("knows winter (UTC+2) and summer (UTC+3) offsets", () => {
    expect(israelUtcOffsetMs(new Date("2026-12-17T10:00:00Z"))).toBe(2 * 3_600_000);
    expect(israelUtcOffsetMs(new Date("2026-07-01T10:00:00Z"))).toBe(3 * 3_600_000);
    expect(israelLocalToUtc("2026-12-17", 7 * 60).toISOString()).toBe("2026-12-17T05:00:00.000Z");
    expect(israelLocalToUtc("2026-07-01", 7 * 60).toISOString()).toBe("2026-07-01T04:00:00.000Z");
    // 00:30 Israel time is on the previous UTC day
    expect(israelLocalToUtc("2026-12-17", 30).toISOString()).toBe("2026-12-16T22:30:00.000Z");
  });

  it("resolves default, hours, and to_time windows", () => {
    const def = resolveTimeWindow("2026-12-17", {});
    expect(def).toMatchObject({ from_time: "06:00", to_time: "08:00", duration_minutes: 120 });
    const h = resolveTimeWindow("2026-12-17", { from_time: "07:00", hours: 1.5 });
    expect(h).toMatchObject({ from_time: "07:00", to_time: "08:30", duration_minutes: 90 });
    const t = resolveTimeWindow("2026-12-17", { from_time: "07:00", to_time: "09:00" });
    expect(t.from_utc).toBe("2026-12-17T05:00:00.000Z");
    expect(t.to_utc).toBe("2026-12-17T07:00:00.000Z");
  });

  it("rolls a to_time before from_time into the next day", () => {
    const w = resolveTimeWindow("2026-12-17", { from_time: "23:00", to_time: "01:00" });
    expect(w.duration_minutes).toBe(120);
    expect(w.to_time).toBe("01:00");
    expect(w.to_utc).toBe("2026-12-17T23:00:00.000Z");
  });

  it("caps windows at 6 hours and rejects conflicting or invalid inputs", () => {
    expect(resolveTimeWindow("2026-12-17", { from_time: "06:00", hours: 6 }).duration_minutes).toBe(360);
    expect(() => resolveTimeWindow("2026-12-17", { from_time: "06:00", hours: 7 })).toThrow(/too long/);
    expect(() => resolveTimeWindow("2026-12-17", { from_time: "06:00", to_time: "13:00" })).toThrow(/too long/);
    expect(() => resolveTimeWindow("2026-12-17", { from_time: "06:00", to_time: "05:00" })).toThrow(/too long/);
    expect(() => resolveTimeWindow("2026-12-17", { to_time: "08:00", hours: 2 })).toThrow(/not both/);
    expect(() => resolveTimeWindow("2026-12-17", { hours: 0 })).toThrow(/hours/);
    expect(() => resolveTimeWindow("2026-12-17", { from_time: "6am" })).toThrow(/from_time/);
  });
});

describe("findNearbyStops (recorded live fixtures)", () => {
  it("returns stops near Tel Aviv Savidor within 500 m, nearest first, deduplicated", async () => {
    const { client, fetch } = makeClient();
    const res = await client.findNearbyStops({ ...SAVIDOR, radius_m: 500, date: SCENARIOS.date });
    expect(res.stops_scanned).toBe(30776);
    expect(fetch.calls).toHaveLength(4); // paged full-day scan: 10,000 stops per page
    expect(res.total_within_radius).toBe(32);
    expect(res.total_returned).toBe(20);
    expect(res.stops[0]).toMatchObject({ code: 20740, gtfs_stop_id: 51218316, distance_m: 0 });
    const keys = res.stops.map((s) => s.code + ":" + s.lat.toFixed(5) + ":" + s.lon.toFixed(5));
    expect(new Set(keys).size).toBe(keys.length);
    for (let i = 1; i < res.stops.length; i++) {
      expect(res.stops[i]!.distance_m).toBeGreaterThanOrEqual(res.stops[i - 1]!.distance_m);
    }
    for (const s of res.stops) {
      const d = haversineMeters(SAVIDOR.lat, SAVIDOR.lon, s.lat, s.lon);
      expect(d).toBeLessThanOrEqual(500);
      expect(s.distance_m).toBe(Math.round(d));
      expect(s.walk_minutes).toBe(walkMinutes(d));
      expect(inBoundingBox(s.lat, s.lon, res.bounding_box)).toBe(true);
    }
  });

  it("uses defaults (radius 500, limit 20, yesterday) and reuses the cached day scan", async () => {
    const { client, fetch } = makeClient();
    const a = await client.findNearbyStops(SAVIDOR);
    expect(a.date).toBe(SCENARIOS.date);
    expect(a.query).toMatchObject({ radius_m: 500, limit: 20 });
    const b = await client.findNearbyStops({ lat: 31.816437, lon: 35.252741, radius_m: 300, limit: 10 });
    expect(b.total_within_radius).toBe(13);
    expect(b.total_returned).toBe(10);
    expect(b.stops[0]!.code).toBe(3066);
    expect(fetch.calls).toHaveLength(4);
  });

  it("respects a smaller radius and the limit", async () => {
    const { client } = makeClient();
    const res = await client.findNearbyStops({ ...SAVIDOR, radius_m: 60, limit: 50 });
    expect(res.total_within_radius).toBeGreaterThan(0);
    expect(res.total_within_radius).toBeLessThan(32);
    expect(res.stops.every((s) => s.distance_m <= 60)).toBe(true);
    const limited = await client.findNearbyStops({ ...SAVIDOR, limit: 3 });
    expect(limited.stops).toHaveLength(3);
    const capped = await client.findNearbyStops({ ...SAVIDOR, limit: 500 });
    expect(capped.query.limit).toBe(50);
  });

  it("rejects invalid radius, coordinates, and dates before calling Stride", async () => {
    const { client, fetch } = makeClient();
    await expect(client.findNearbyStops({ ...SAVIDOR, radius_m: 49 })).rejects.toThrow(/radius_m/);
    await expect(client.findNearbyStops({ ...SAVIDOR, radius_m: 2001 })).rejects.toThrow(/radius_m/);
    await expect(client.findNearbyStops({ lat: 95, lon: 34.8 })).rejects.toThrow(/lat/);
    await expect(client.findNearbyStops({ lat: 32, lon: 200 })).rejects.toThrow(/lon/);
    await expect(client.findNearbyStops({ ...SAVIDOR, date: "17/12/2026" })).rejects.toThrow(/YYYY-MM-DD/);
    expect(fetch.calls).toHaveLength(0);
  });
});

describe("getStopSchedule (recorded live fixtures)", () => {
  it("lists departures at stop code 20740 between 07:00 and 09:00 Israel time with route metadata", async () => {
    const { client } = makeClient();
    const res = await client.getStopSchedule({ code: 20740, date: SCENARIOS.date, from_time: "07:00", to_time: "09:00" });
    expect(res.stop).toMatchObject({ code: 20740, city: "תל אביב יפו" });
    expect(res.stop.name).toContain("סבידור");
    expect(res.window).toMatchObject({
      from_time: "07:00",
      to_time: "09:00",
      arrival_time_from: "2026-12-17T05:00:00.000Z",
      arrival_time_to: "2026-12-17T07:00:00.000Z",
    });
    expect(res.total_returned).toBe(11);
    expect(res.truncated).toBe(false);
    const first = res.departures[0]!;
    expect(first.departure_israel_time).toBe("2026-12-17 07:05:00");
    expect(first.route_short_name).toBe("490");
    expect(first.agency_name).toBe("אגד");
    expect(first.route_type_label).toBe("Bus");
    expect(first.destination).toBeTruthy();
    const times = res.departures.map((d) => Date.parse(d.departure_time!));
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    for (const d of res.departures) {
      expect(d.departure_israel_time! >= "2026-12-17 07:00:00").toBe(true);
      expect(d.departure_israel_time! <= "2026-12-17 09:00:00").toBe(true);
      expect(d.pickup_type).not.toBe(1);
    }
    expect(res.lines.map((l) => [l.route_short_name, l.departures])).toEqual([
      ["490", 7],
      ["480", 4],
    ]);
  });

  it("resolves a gtfs_stop_id to its stop code and date, matching the by-code result", async () => {
    const { client } = makeClient();
    const byId = await client.getStopSchedule({ gtfs_stop_id: SCENARIOS.stopId, from_time: "07:00", hours: 2 });
    const byCode = await client.getStopSchedule({ code: 20740, date: SCENARIOS.date, from_time: "07:00", to_time: "09:00" });
    expect(byId.date).toBe("2026-12-17");
    expect(byId.stop.code).toBe(20740);
    expect(byId.departures).toEqual(byCode.departures);
  });

  it("defaults to yesterday 06:00–08:00 and can include drop-off-only visits", async () => {
    const { client } = makeClient();
    const res = await client.getStopSchedule({ code: 20740, include_drop_off_only: true });
    expect(res.date).toBe(SCENARIOS.date);
    expect(res.window).toMatchObject({ from_time: "06:00", to_time: "08:00" });
    expect(res.total_returned).toBe(10);
  });

  it("applies the limit and flags truncation", async () => {
    const { client } = makeClient();
    const res = await client.getStopSchedule({ code: 20740, date: SCENARIOS.date, from_time: "07:00", to_time: "09:00", limit: 3 });
    expect(res.departures).toHaveLength(3);
    expect(res.total_in_window).toBe(11);
    expect(res.truncated).toBe(true);
  });

  it("rejects missing identifiers, mismatched code/id, unknown codes, and invalid windows", async () => {
    const { client } = makeClient();
    await expect(client.getStopSchedule({})).rejects.toThrow(/code|gtfs_stop_id/);
    await expect(client.getStopSchedule({ gtfs_stop_id: SCENARIOS.stopId, code: 12345 })).rejects.toThrow(/not 12345/);
    await expect(client.getStopSchedule({ code: 20740, from_time: "07:00", hours: 8 })).rejects.toThrow(/too long|hours/);
    await expect(client.getStopSchedule({ code: 20740, from_time: "25:00" })).rejects.toThrow(/from_time/);
    await expect(client.getStopSchedule({ code: 20740, to_time: "08:00", hours: 2 })).rejects.toThrow(/not both/);
  });
});
