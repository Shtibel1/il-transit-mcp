export const IL_TIMEZONE = "Asia/Jerusalem";

/** Common Israeli transit operator English aliases (for bilingual search in list_operators). */
export const OPERATOR_ENGLISH_ALIASES: Record<number, readonly string[]> = {
  2: ["Israel Railways", "Rakevet Israel", "Train", "Rail"],
  3: ["Egged"],
  4: ["Electra Afikim Transportation", "Afikim"],
  5: ["Dan"],
  6: ["UNBS", "Nazareth", "Nazareth Travel"],
  7: ["Nazareth Transport", "NTT"],
  8: ["G.B. Tours", "GB Tours"],
  10: ["Eilat", "Egged Taavura"],
  14: ["Nativ Express"],
  15: ["Metropoline"],
  16: ["Superbus"],
  18: ["Kavim"],
  21: ["Cfir", "Kfir", "Jerusalem Light Rail", "JLR"],
  22: ["Tevel", "Dankal", "Tel Aviv Light Rail", "Red Line"],
  23: ["Galim"],
  24: ["Golan Regional Council"],
  25: ["Electra Afikim", "Afikim"],
  31: ["Dan Badarom", "Dan South"],
  32: ["Dan Beersheva", "Dan Beer Sheva"],
  33: ["Dan Batzafon", "Metronit", "Dan North"],
  34: ["Tnufa"],
  35: ["Beit Shemesh Express"],
  37: ["Extra", "Extra Public Transport"],
  38: ["Extra Jerusalem"],
  42: ["Carmelit", "Haifa Subway"],
  44: ["Derech Egged"],
  45: ["Derech Egged", "Egged"],
  47: ["Derech Egged", "Egged"],
  49: ["Carmelit", "Cable Car", "Rachbalit"],
  50: ["Jerusalem East", "East Jerusalem"],
  51: ["Jerusalem East", "East Jerusalem"],
  91: ["Service Taxi", "Monit Sherut"],
  93: ["Service Taxi", "Monit Sherut"],
  97: ["Odelia Taxi", "Service Taxi"],
};

const DATE_PARTS_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: IL_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const DATETIME_PARTS_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: IL_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** Format a Date as YYYY-MM-DD in Asia/Jerusalem. */
export function formatIsraelDate(date: Date): string {
  return DATE_PARTS_FMT.format(date);
}

/** Return yesterday's YYYY-MM-DD date in Asia/Jerusalem (safe default for GTFS date-partitioned queries). */
export function yesterdayIsraelDate(now: Date = new Date()): string {
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  return formatIsraelDate(yesterday);
}

/** Format an ISO-8601 timestamp in Asia/Jerusalem as "YYYY-MM-DD HH:mm:ss". Returns null if invalid. */
export function formatIsraelTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const parts = DATETIME_PARTS_FMT.formatToParts(new Date(ms));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}:${get("second")}`;
}

/** Round to 2 decimal places (avoiding -0). */
export function round2(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Normalize Israeli city names for GTFS /gtfs_stops/list queries.
 * Israeli GTFS omits hyphens (e.g. "תל אביב יפו" instead of "תל אביב - יפו").
 */
export function normalizeCity(city: string): string {
  return city
    .replace(/[\u2010-\u2015\u2212\-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export interface ParsedRouteLongName {
  origin: string | null;
  destination: string | null;
  raw: string;
}

/**
 * Parse Israeli GTFS route_long_name around "<->".
 * Example: "ת.רכבת תל אביב - סבידור/רציפים B-תל אביב יפו<->ת. מרכזית ירושלים/הורדה-ירושלים-1#"
 * -> origin: "ת.רכבת תל אביב - סבידור/רציפים B-תל אביב יפו"
 * -> destination: "ת. מרכזית ירושלים/הורדה-ירושלים"
 */
export function parseRouteLongName(longName: string | null | undefined): ParsedRouteLongName {
  const raw = (longName ?? "").trim();
  if (!raw) return { origin: null, destination: null, raw: "" };
  const idx = raw.indexOf("<->");
  if (idx === -1) {
    return { origin: raw, destination: null, raw };
  }
  const origin = raw.slice(0, idx).trim() || null;
  let dest = raw.slice(idx + 3).trim();
  // Strip trailing Israeli GTFS direction/alternative suffix like "-1#", "-2#", "-10", "-2א"
  dest = dest.replace(/-[0-9]+[\w#א-ת]?$/, "").trim();
  return { origin, destination: dest || null, raw };
}

/**
 * Clean JSON-encoded string array fields from /gtfs_rides_agg/group_by
 * (e.g. '["480"]' -> "480", '["NaN"]' -> null, '["480","480א"]' -> "480, 480א").
 */
export function parseJsonArrayString(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = String(value).trim();
  if (!trimmed || trimmed === "NaN" || trimmed === "null") return null;
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const cleaned = parsed
          .map((item) => (item == null ? "" : String(item).trim()))
          .filter((item) => item !== "" && item !== "NaN" && item !== "null" && item !== "None");
        if (cleaned.length === 0) return null;
        return [...new Set(cleaned)].join(", ");
      }
    } catch {
      // Fall through to raw string
    }
  }
  return trimmed;
}

/** Map GTFS route_type numeric code to a readable English label. */
export function routeTypeLabel(routeType: string | number | null | undefined): string {
  const code = routeType == null ? "" : String(routeType).trim();
  switch (code) {
    case "0":
      return "Tram / Light Rail";
    case "1":
      return "Subway / Metro";
    case "2":
      return "Rail";
    case "3":
      return "Bus";
    case "4":
      return "Ferry";
    case "5":
      return "Cable Tram";
    case "6":
      return "Aerial Lift / Cable Car";
    case "7":
      return "Funicular";
    case "715":
      return "Demand-Responsive Bus";
    case "":
      return "Unknown";
    default:
      return `Other (${code})`;
  }
}

/** Compute percentile (0..100) using linear interpolation on a pre-sorted numeric array. */
export function percentile(sortedValues: readonly number[], p: number): number | null {
  if (sortedValues.length === 0) return null;
  if (sortedValues.length === 1) return round2(sortedValues[0]!);
  const clamped = Math.max(0, Math.min(100, p));
  const rank = (clamped / 100) * (sortedValues.length - 1);
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  if (lower === upper) return round2(sortedValues[lower]!);
  const weight = rank - lower;
  return round2(sortedValues[lower]! + weight * (sortedValues[upper]! - sortedValues[lower]!));
}

export interface RawRideExecution {
  planned_start_time: string;
  actual_start_time: string | null;
  gtfs_ride_id: number | null;
}

export interface DelayedRideSample {
  gtfs_ride_id: number | null;
  planned_start_time: string;
  planned_israel_time: string | null;
  actual_start_time: string;
  actual_israel_time: string | null;
  delay_minutes: number;
}

export interface MissingRideSample {
  gtfs_ride_id: number | null;
  planned_start_time: string;
  planned_israel_time: string | null;
}

export interface ReliabilityMetrics {
  planned_rides: number;
  executed_rides: number;
  missing_rides: number;
  execution_rate_pct: number | null;
  on_time_rides: number;
  late_rides: number;
  early_rides: number;
  on_time_rate_pct: number | null;
  avg_delay_minutes: number | null;
  median_delay_minutes: number | null;
  p90_delay_minutes: number | null;
  max_delay_minutes: number | null;
  worst_delayed_sample: DelayedRideSample[];
  missing_departures_sample: MissingRideSample[];
}

/**
 * Compute planned-vs-actual reliability metrics from /rides_execution/list rows.
 * - Ghost bus (missing ride): actual_start_time is null.
 * - On-time window: -2 <= delay_minutes <= +5.
 * - Late: delay_minutes > +5.
 * - Early: delay_minutes < -2.
 */
export function computeReliabilityMetrics(rides: readonly RawRideExecution[]): ReliabilityMetrics {
  const plannedRides = rides.length;
  const delays: number[] = [];
  const delayedEntries: DelayedRideSample[] = [];
  const missingEntries: MissingRideSample[] = [];

  let executedRides = 0;
  let onTimeRides = 0;
  let lateRides = 0;
  let earlyRides = 0;

  for (const ride of rides) {
    if (!ride.actual_start_time) {
      missingEntries.push({
        gtfs_ride_id: ride.gtfs_ride_id ?? null,
        planned_start_time: ride.planned_start_time,
        planned_israel_time: formatIsraelTime(ride.planned_start_time),
      });
      continue;
    }

    const plannedMs = Date.parse(ride.planned_start_time);
    const actualMs = Date.parse(ride.actual_start_time);
    if (Number.isNaN(plannedMs) || Number.isNaN(actualMs)) {
      executedRides++;
      continue;
    }

    executedRides++;
    const delayMin = (actualMs - plannedMs) / 60_000;
    delays.push(delayMin);

    if (delayMin < -2) earlyRides++;
    else if (delayMin > 5) lateRides++;
    else onTimeRides++;

    delayedEntries.push({
      gtfs_ride_id: ride.gtfs_ride_id ?? null,
      planned_start_time: ride.planned_start_time,
      planned_israel_time: formatIsraelTime(ride.planned_start_time),
      actual_start_time: ride.actual_start_time,
      actual_israel_time: formatIsraelTime(ride.actual_start_time),
      delay_minutes: round2(delayMin),
    });
  }

  const missingRides = plannedRides - executedRides;
  const sortedDelays = [...delays].sort((a, b) => a - b);
  const avgDelay =
    sortedDelays.length > 0 ? round2(sortedDelays.reduce((sum, v) => sum + v, 0) / sortedDelays.length) : null;
  const medianDelay = percentile(sortedDelays, 50);
  const p90Delay = percentile(sortedDelays, 90);
  const maxDelay = sortedDelays.length > 0 ? round2(sortedDelays[sortedDelays.length - 1]!) : null;

  delayedEntries.sort((a, b) => b.delay_minutes - a.delay_minutes);

  return {
    planned_rides: plannedRides,
    executed_rides: executedRides,
    missing_rides: missingRides,
    execution_rate_pct: plannedRides > 0 ? round2((executedRides / plannedRides) * 100) : null,
    on_time_rides: onTimeRides,
    late_rides: lateRides,
    early_rides: earlyRides,
    on_time_rate_pct: delays.length > 0 ? round2((onTimeRides / delays.length) * 100) : null,
    avg_delay_minutes: avgDelay,
    median_delay_minutes: medianDelay,
    p90_delay_minutes: p90Delay,
    max_delay_minutes: maxDelay,
    worst_delayed_sample: delayedEntries.slice(0, 5),
    missing_departures_sample: missingEntries.slice(0, 10),
  };
}

export interface ScheduleSummary {
  total_trips: number;
  first_departure_iso: string | null;
  first_departure_israel: string | null;
  last_departure_iso: string | null;
  last_departure_israel: string | null;
  avg_headway_minutes: number | null;
  avg_duration_minutes: number | null;
}

/** Summarize scheduled GTFS rides (first/last departure, total trips, average headway & trip duration). */
export function computeScheduleSummary(
  rides: readonly { start_time: string; end_time: string }[],
): ScheduleSummary {
  if (rides.length === 0) {
    return {
      total_trips: 0,
      first_departure_iso: null,
      first_departure_israel: null,
      last_departure_iso: null,
      last_departure_israel: null,
      avg_headway_minutes: null,
      avg_duration_minutes: null,
    };
  }

  const parsed = rides
    .map((r) => ({
      start_time: r.start_time,
      end_time: r.end_time,
      startMs: Date.parse(r.start_time),
      endMs: Date.parse(r.end_time),
    }))
    .filter((r) => !Number.isNaN(r.startMs))
    .sort((a, b) => a.startMs - b.startMs);

  if (parsed.length === 0) {
    return {
      total_trips: rides.length,
      first_departure_iso: null,
      first_departure_israel: null,
      last_departure_iso: null,
      last_departure_israel: null,
      avg_headway_minutes: null,
      avg_duration_minutes: null,
    };
  }

  const first = parsed[0]!;
  const last = parsed[parsed.length - 1]!;

  let avgHeadway: number | null = null;
  if (parsed.length >= 2) {
    const gaps: number[] = [];
    for (let i = 1; i < parsed.length; i++) {
      const gapMin = (parsed[i]!.startMs - parsed[i - 1]!.startMs) / 60_000;
      if (gapMin >= 0) gaps.push(gapMin);
    }
    if (gaps.length > 0) {
      avgHeadway = round2(gaps.reduce((s, g) => s + g, 0) / gaps.length);
    }
  }

  const durations = parsed
    .filter((r) => !Number.isNaN(r.endMs) && r.endMs >= r.startMs)
    .map((r) => (r.endMs - r.startMs) / 60_000);
  const avgDuration =
    durations.length > 0 ? round2(durations.reduce((s, d) => s + d, 0) / durations.length) : null;

  return {
    total_trips: rides.length,
    first_departure_iso: first.start_time,
    first_departure_israel: formatIsraelTime(first.start_time),
    last_departure_iso: last.start_time,
    last_departure_israel: formatIsraelTime(last.start_time),
    avg_headway_minutes: avgHeadway,
    avg_duration_minutes: avgDuration,
  };
}

export interface VehicleLocationSummary {
  total_pings: number;
  unique_vehicles: number;
  moving_vehicles: number;
  avg_speed_kmh: number | null;
  max_speed_kmh: number | null;
}

/** Compute summary stats from SIRI GPS vehicle location pings. */
export function computeVehicleSummary(
  locations: readonly { vehicle_ref: string | null; velocity_kmh: number | null }[],
): VehicleLocationSummary {
  const vehicles = new Set<string>();
  const movingVehicles = new Set<string>();
  const speeds: number[] = [];

  for (const loc of locations) {
    if (loc.vehicle_ref) vehicles.add(loc.vehicle_ref);
    if (loc.velocity_kmh != null && Number.isFinite(loc.velocity_kmh)) {
      speeds.push(loc.velocity_kmh);
      if (loc.velocity_kmh > 0 && loc.vehicle_ref) movingVehicles.add(loc.vehicle_ref);
    }
  }

  const avgSpeed = speeds.length > 0 ? round2(speeds.reduce((s, v) => s + v, 0) / speeds.length) : null;
  const maxSpeed = speeds.length > 0 ? round2(Math.max(...speeds)) : null;

  return {
    total_pings: locations.length,
    unique_vehicles: vehicles.size,
    moving_vehicles: movingVehicles.size,
    avg_speed_kmh: avgSpeed,
    max_speed_kmh: maxSpeed,
  };
}
