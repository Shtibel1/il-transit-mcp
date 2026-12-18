import { describe, expect, it } from "vitest";
import {
  IL_TIMEZONE,
  OPERATOR_ENGLISH_ALIASES,
  computeReliabilityMetrics,
  computeScheduleSummary,
  computeVehicleSummary,
  formatIsraelDate,
  formatIsraelTime,
  normalizeCity,
  parseJsonArrayString,
  parseRouteLongName,
  percentile,
  round2,
  routeTypeLabel,
  yesterdayIsraelDate,
} from "../src/lib/analytics.js";

describe("date & timezone formatting", () => {
  it("uses Asia/Jerusalem timezone constant", () => {
    expect(IL_TIMEZONE).toBe("Asia/Jerusalem");
  });

  it("formats Israel dates across midnight UTC boundaries", () => {
    expect(formatIsraelDate(new Date("2026-12-18T00:30:00.000Z"))).toBe("2026-12-18");
    expect(formatIsraelDate(new Date("2026-12-17T22:30:00.000Z"))).toBe("2026-12-18");
    expect(formatIsraelDate(new Date("2026-12-17T21:59:59.000Z"))).toBe("2026-12-17");
  });

  it("computes yesterday in Israel time", () => {
    expect(yesterdayIsraelDate(new Date("2026-12-18T07:45:00.000Z"))).toBe("2026-12-17");
    expect(yesterdayIsraelDate(new Date("2026-01-01T10:00:00.000Z"))).toBe("2025-12-31");
  });

  it("formats winter (UTC+2) and summer (UTC+3) timestamps in Asia/Jerusalem", () => {
    expect(formatIsraelTime("2026-12-16T22:10:00+00:00")).toBe("2026-12-17 00:10:00");
    expect(formatIsraelTime("2026-07-01T10:00:00Z")).toBe("2026-07-01 13:00:00");
  });

  it("returns null for invalid or empty timestamps", () => {
    expect(formatIsraelTime(null)).toBeNull();
    expect(formatIsraelTime(undefined)).toBeNull();
    expect(formatIsraelTime("")).toBeNull();
    expect(formatIsraelTime("not-a-timestamp")).toBeNull();
  });
});

describe("city & route parsing", () => {
  it("strips ASCII hyphens from Hebrew city names", () => {
    expect(normalizeCity("תל אביב - יפו")).toBe("תל אביב יפו");
    expect(normalizeCity("תל אביב-יפו")).toBe("תל אביב יפו");
  });

  it("strips Unicode dashes and collapses whitespace", () => {
    expect(normalizeCity("  מודיעין–מכבים—רעות  ")).toBe("מודיעין מכבים רעות");
    expect(normalizeCity("פרדס  חנה - כרכור")).toBe("פרדס חנה כרכור");
    expect(normalizeCity("ירושלים")).toBe("ירושלים");
  });

  it("parses Israeli GTFS route_long_name around <->", () => {
    const parsed = parseRouteLongName(
      "ת.רכבת תל אביב - סבידור/רציפים B-תל אביב יפו<->ת. מרכזית ירושלים/הורדה-ירושלים-1#",
    );
    expect(parsed.origin).toBe("ת.רכבת תל אביב - סבידור/רציפים B-תל אביב יפו");
    expect(parsed.destination).toBe("ת. מרכזית ירושלים/הורדה-ירושלים");
  });

  it("handles route_long_name with numeric alternative suffix or no arrow", () => {
    expect(parseRouteLongName("חיפה<->תל אביב-21").destination).toBe("תל אביב");
    expect(parseRouteLongName("Circular Line")).toEqual({ origin: "Circular Line", destination: null, raw: "Circular Line" });
    expect(parseRouteLongName(null)).toEqual({ origin: null, destination: null, raw: "" });
    expect(parseRouteLongName("   ")).toEqual({ origin: null, destination: null, raw: "" });
  });

  it("cleans JSON-encoded string arrays from gtfs_rides_agg", () => {
    expect(parseJsonArrayString('["480"]')).toBe("480");
    expect(parseJsonArrayString('["480","480א","480"]')).toBe("480, 480א");
    expect(parseJsonArrayString('["NaN"]')).toBeNull();
    expect(parseJsonArrayString('["null","None",""]')).toBeNull();
    expect(parseJsonArrayString("480")).toBe("480");
    expect(parseJsonArrayString("NaN")).toBeNull();
    expect(parseJsonArrayString(null)).toBeNull();
    expect(parseJsonArrayString("[broken json")).toBe("[broken json");
  });

  it("maps GTFS route_type codes to English labels", () => {
    expect(routeTypeLabel("0")).toBe("Tram / Light Rail");
    expect(routeTypeLabel("1")).toBe("Subway / Metro");
    expect(routeTypeLabel(2)).toBe("Rail");
    expect(routeTypeLabel("3")).toBe("Bus");
    expect(routeTypeLabel("4")).toBe("Ferry");
    expect(routeTypeLabel("5")).toBe("Cable Tram");
    expect(routeTypeLabel("6")).toBe("Aerial Lift / Cable Car");
    expect(routeTypeLabel("7")).toBe("Funicular");
    expect(routeTypeLabel("715")).toBe("Demand-Responsive Bus");
    expect(routeTypeLabel("999")).toBe("Other (999)");
    expect(routeTypeLabel(null)).toBe("Unknown");
  });

  it("provides bilingual operator aliases for major Israeli operators", () => {
    expect(OPERATOR_ENGLISH_ALIASES[2]).toContain("Israel Railways");
    expect(OPERATOR_ENGLISH_ALIASES[3]).toContain("Egged");
    expect(OPERATOR_ENGLISH_ALIASES[5]).toContain("Dan");
    expect(OPERATOR_ENGLISH_ALIASES[18]).toContain("Kavim");
  });
});

describe("statistics & reliability analytics", () => {
  it("computes percentiles with linear interpolation and clamping", () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile([4.5], 90)).toBe(4.5);
    expect(percentile([1, 2, 3, 4, 5], 50)).toBe(3);
    expect(percentile([0, 10], 90)).toBe(9);
    expect(percentile([1, 2, 3, 4], 50)).toBe(2.5);
    expect(percentile([1, 5, 10], -10)).toBe(1);
    expect(percentile([1, 5, 10], 150)).toBe(10);
  });

  it("rounds numbers to 2 decimals without negative zero", () => {
    expect(Object.is(round2(-0.0001), 0)).toBe(true);
    expect(round2(12.346)).toBe(12.35);
    expect(round2(-3.456)).toBe(-3.46);
  });

  it("classifies early, on-time (-2..+5m), late (>+5m), and ghost buses", () => {
    const rides = [
      { planned_start_time: "2026-12-17T06:00:00Z", actual_start_time: "2026-12-17T05:57:00Z", gtfs_ride_id: 1 }, // -3m early
      { planned_start_time: "2026-12-17T06:30:00Z", actual_start_time: "2026-12-17T06:28:00Z", gtfs_ride_id: 2 }, // -2m on-time
      { planned_start_time: "2026-12-17T07:00:00Z", actual_start_time: "2026-12-17T07:05:00Z", gtfs_ride_id: 3 }, // +5m on-time
      { planned_start_time: "2026-12-17T07:30:00Z", actual_start_time: "2026-12-17T07:42:00Z", gtfs_ride_id: 4 }, // +12m late
      { planned_start_time: "2026-12-17T08:00:00Z", actual_start_time: null, gtfs_ride_id: 5 }, // ghost bus
    ];

    const m = computeReliabilityMetrics(rides);
    expect(m.planned_rides).toBe(5);
    expect(m.executed_rides).toBe(4);
    expect(m.missing_rides).toBe(1);
    expect(m.execution_rate_pct).toBe(80);
    expect(m.early_rides).toBe(1);
    expect(m.on_time_rides).toBe(2);
    expect(m.late_rides).toBe(1);
    expect(m.on_time_rate_pct).toBe(50);
    expect(m.avg_delay_minutes).toBe(3);
    expect(m.median_delay_minutes).toBe(1.5);
    expect(m.p90_delay_minutes).toBe(9.9);
    expect(m.max_delay_minutes).toBe(12);
    expect(m.worst_delayed_sample[0]?.gtfs_ride_id).toBe(4);
    expect(m.missing_departures_sample[0]?.planned_israel_time).toBe("2026-12-17 10:00:00");
  });

  it("caps worst_delayed_sample at 5 and missing_departures_sample at 10", () => {
    const delayed = Array.from({ length: 8 }, (_, i) => ({
      planned_start_time: `2026-12-17T0${i}:00:00Z`,
      actual_start_time: `2026-12-17T0${i}:${String(10 + i).padStart(2, "0")}:00Z`,
      gtfs_ride_id: 100 + i,
    }));
    const missing = Array.from({ length: 14 }, (_, i) => ({
      planned_start_time: `2026-12-17T${String(10 + i).padStart(2, "0")}:00:00Z`,
      actual_start_time: null,
      gtfs_ride_id: 200 + i,
    }));
    const m = computeReliabilityMetrics([...delayed, ...missing]);
    expect(m.worst_delayed_sample).toHaveLength(5);
    expect(m.worst_delayed_sample[0]?.delay_minutes).toBe(17);
    expect(m.missing_departures_sample).toHaveLength(10);
  });

  it("handles empty reliability input and 100% ghost buses", () => {
    const empty = computeReliabilityMetrics([]);
    expect(empty.planned_rides).toBe(0);
    expect(empty.execution_rate_pct).toBeNull();
    expect(empty.avg_delay_minutes).toBeNull();

    const allMissing = computeReliabilityMetrics([
      { planned_start_time: "2026-12-17T08:00:00Z", actual_start_time: null, gtfs_ride_id: 1 },
    ]);
    expect(allMissing.execution_rate_pct).toBe(0);
    expect(allMissing.on_time_rate_pct).toBeNull();
    expect(allMissing.avg_delay_minutes).toBeNull();
  });

  it("computes schedule summary headway, duration, and first/last Israel departure", () => {
    const summary = computeScheduleSummary([
      { start_time: "2026-12-17T06:30:00Z", end_time: "2026-12-17T07:15:00Z" },
      { start_time: "2026-12-17T06:00:00Z", end_time: "2026-12-17T06:45:00Z" },
      { start_time: "2026-12-17T07:00:00Z", end_time: "2026-12-17T07:45:00Z" },
    ]);
    expect(summary.total_trips).toBe(3);
    expect(summary.first_departure_israel).toBe("2026-12-17 08:00:00");
    expect(summary.last_departure_israel).toBe("2026-12-17 09:00:00");
    expect(summary.avg_headway_minutes).toBe(30);
    expect(summary.avg_duration_minutes).toBe(45);
  });

  it("handles empty and single-trip schedule summaries", () => {
    expect(computeScheduleSummary([]).total_trips).toBe(0);
    const single = computeScheduleSummary([{ start_time: "2026-12-17T06:00:00Z", end_time: "2026-12-17T06:30:00Z" }]);
    expect(single.avg_headway_minutes).toBeNull();
    expect(single.avg_duration_minutes).toBe(30);
  });

  it("computes vehicle location summary stats accurately", () => {
    const summary = computeVehicleSummary([
      { vehicle_ref: "v1", velocity_kmh: 40 },
      { vehicle_ref: "v1", velocity_kmh: 60 },
      { vehicle_ref: "v2", velocity_kmh: 0 },
      { vehicle_ref: "v3", velocity_kmh: null },
    ]);
    expect(summary.total_pings).toBe(4);
    expect(summary.unique_vehicles).toBe(3);
    expect(summary.moving_vehicles).toBe(1);
    expect(summary.avg_speed_kmh).toBe(33.33);
    expect(summary.max_speed_kmh).toBe(60);
    expect(computeVehicleSummary([]).avg_speed_kmh).toBeNull();
  });
});
