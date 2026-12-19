import { IL_TIMEZONE } from "./analytics.js";

/** Mean Earth radius in meters (IUGG). */
export const EARTH_RADIUS_M = 6_371_008.8;

/** Assumed walking speed for walk_minutes estimates (meters per minute, ~4.8 km/h). */
export const WALK_SPEED_M_PER_MIN = 80;

const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance between two WGS84 points in meters (Haversine formula). */
export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

export interface BoundingBox {
  lat_min: number;
  lat_max: number;
  lon_min: number;
  lon_max: number;
}

/**
 * Lat/lon bounding box that fully contains the circle of radius_m around (lat, lon).
 * The longitude span uses the latitude edge closest to the pole so the box never clips the circle.
 */
export function boundingBox(lat: number, lon: number, radiusM: number): BoundingBox {
  const latDelta = (radiusM / EARTH_RADIUS_M) * (180 / Math.PI);
  const edgeLat = Math.min(89.9, Math.max(Math.abs(lat - latDelta), Math.abs(lat + latDelta)));
  const lonDelta = latDelta / Math.max(Math.cos(toRad(edgeLat)), 1e-9);
  const round6 = (v: number) => Math.round(v * 1e6) / 1e6;
  return {
    lat_min: round6(lat - latDelta),
    lat_max: round6(lat + latDelta),
    lon_min: round6(lon - lonDelta),
    lon_max: round6(lon + lonDelta),
  };
}

export function inBoundingBox(lat: number, lon: number, box: BoundingBox): boolean {
  return lat >= box.lat_min && lat <= box.lat_max && lon >= box.lon_min && lon <= box.lon_max;
}

/** Estimated walking minutes for a distance at WALK_SPEED_M_PER_MIN, rounded to 1 decimal. */
export function walkMinutes(distanceM: number): number {
  return Math.round((distanceM / WALK_SPEED_M_PER_MIN) * 10) / 10;
}

const OFFSET_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: IL_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** UTC offset of Asia/Jerusalem at the given instant, in milliseconds (e.g. +2h in winter, +3h in summer). */
export function israelUtcOffsetMs(instant: Date): number {
  const parts = OFFSET_FMT.formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Parse "HH:MM" (24h) into minutes since midnight. Throws on invalid input. */
export function parseClockTime(value: string, label: string): number {
  const m = TIME_RE.exec(value.trim());
  if (!m) throw new Error('Invalid ' + label + ': expected HH:MM (24h), got "' + value + '"');
  return Number(m[1]) * 60 + Number(m[2]);
}

/** Format minutes since midnight as "HH:MM" (values >= 1440 roll into the next day, shown modulo 24h). */
export function formatClockTime(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
}

/**
 * Convert an Israel-local wall clock (YYYY-MM-DD + minutes since local midnight; may exceed 1440 to mean the next day)
 * to a UTC Date, correctly handling winter (UTC+2) / summer (UTC+3) offsets.
 */
export function israelLocalToUtc(date: string, minutesOfDay: number): Date {
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  const wallAsUtc = Date.UTC(y, mo - 1, d, 0, minutesOfDay);
  // Two-pass offset resolution: estimate with the offset at the naive instant, then refine.
  let utc = wallAsUtc - israelUtcOffsetMs(new Date(wallAsUtc));
  utc = wallAsUtc - israelUtcOffsetMs(new Date(utc));
  return new Date(utc);
}

export interface TimeWindowInput {
  from_time?: string;
  to_time?: string;
  hours?: number;
}

export interface ResolvedTimeWindow {
  from_time: string;
  to_time: string;
  from_minutes: number;
  to_minutes: number;
  duration_minutes: number;
  from_utc: string;
  to_utc: string;
}

export const DEFAULT_WINDOW_FROM = "06:00";
export const DEFAULT_WINDOW_HOURS = 2;
export const MAX_WINDOW_HOURS = 6;

/**
 * Resolve a bounded Israel-local time window on a date.
 * - from_time defaults to 06:00.
 * - End is to_time, or from_time + hours (default 2h). to_time and hours are mutually exclusive.
 * - to_time earlier than from_time rolls into the next day (e.g. 23:00 -> 01:00).
 * - Windows longer than MAX_WINDOW_HOURS are rejected.
 */
export function resolveTimeWindow(date: string, input: TimeWindowInput): ResolvedTimeWindow {
  if (input.to_time !== undefined && input.hours !== undefined) {
    throw new Error("Provide either to_time or hours, not both.");
  }
  const fromMinutes = parseClockTime(input.from_time ?? DEFAULT_WINDOW_FROM, "from_time");
  let toMinutes: number;
  if (input.to_time !== undefined) {
    toMinutes = parseClockTime(input.to_time, "to_time");
    if (toMinutes <= fromMinutes) toMinutes += 1440;
  } else {
    const hours = input.hours ?? DEFAULT_WINDOW_HOURS;
    if (!Number.isFinite(hours) || hours <= 0) throw new Error("Invalid hours: expected a positive number, got " + hours);
    toMinutes = fromMinutes + Math.round(hours * 60);
  }
  const duration = toMinutes - fromMinutes;
  if (duration > MAX_WINDOW_HOURS * 60) {
    throw new Error(
      "Time window too long: " + duration / 60 + "h exceeds the " + MAX_WINDOW_HOURS + "h maximum. Narrow from_time/to_time or hours.",
    );
  }
  return {
    from_time: formatClockTime(fromMinutes),
    to_time: formatClockTime(toMinutes),
    from_minutes: fromMinutes,
    to_minutes: toMinutes,
    duration_minutes: duration,
    from_utc: israelLocalToUtc(date, fromMinutes).toISOString(),
    to_utc: israelLocalToUtc(date, toMinutes).toISOString(),
  };
}
