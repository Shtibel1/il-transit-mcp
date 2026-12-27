import { VERSION } from "../version.js";
import {
  OPERATOR_ENGLISH_ALIASES,
  computeReliabilityMetrics,
  computeScheduleSummary,
  computeVehicleSummary,
  formatIsraelTime,
  normalizeCity,
  parseJsonArrayString,
  parseRouteLongName,
  round2,
  routeTypeLabel,
  yesterdayIsraelDate,
  type RawRideExecution,
  type ReliabilityMetrics,
  type ScheduleSummary,
  type VehicleLocationSummary,
} from "./analytics.js";
import { TtlCache } from "./cache.js";
import {
  boundingBox,
  haversineMeters,
  inBoundingBox,
  resolveTimeWindow,
  walkMinutes,
  type BoundingBox,
} from "./geo.js";
import { joinDirectTrips, type DirectTripItem, type DirectTripLineSummary } from "./trips.js";

export { VERSION };
export const DEFAULT_BASE_URL = "https://open-bus-stride-api.hasadna.org.il";

export interface StrideClientOptions {
  baseUrl?: string;
  fetch?: typeof globalThis.fetch;
  cacheTtlMs?: number;
  maxCacheEntries?: number;
  timeoutMs?: number;
  retries?: number;
  retryDelayMs?: number;
  now?: () => Date;
}

export class StrideApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly url: string,
    readonly body?: string,
  ) {
    super(message);
    this.name = "StrideApiError";
  }
}

// Raw API response shapes from Open Bus Stride API
export interface RawAgency {
  date: string;
  operator_ref: number;
  agency_name: string;
}

export interface RawRoute {
  id: number;
  date: string;
  line_ref: number;
  operator_ref: number;
  route_short_name: string | null;
  route_long_name: string | null;
  route_mkt: string | null;
  route_direction: string | null;
  route_alternative: string | null;
  agency_name: string | null;
  route_type: string | null;
}

export interface RawStop {
  id: number;
  date: string;
  code: number;
  lat: number;
  lon: number;
  name: string | null;
  city: string | null;
}

export interface RawRide {
  id: number;
  gtfs_route_id: number;
  journey_ref: string | null;
  start_time: string;
  end_time: string;
  gtfs_route__date?: string;
  gtfs_route__line_ref?: number;
  gtfs_route__operator_ref?: number;
  gtfs_route__route_short_name?: string | null;
  gtfs_route__route_long_name?: string | null;
  gtfs_route__agency_name?: string | null;
}

export interface RawRideStop {
  id: number;
  gtfs_stop_id: number;
  gtfs_ride_id: number;
  arrival_time: string | null;
  departure_time: string | null;
  stop_sequence: number;
  pickup_type: number | null;
  drop_off_type: number | null;
  shape_dist_traveled: number | null;
  gtfs_stop__code: number | null;
  gtfs_stop__lat: number | null;
  gtfs_stop__lon: number | null;
  gtfs_stop__name: string | null;
  gtfs_stop__city: string | null;
  gtfs_stop__date?: string | null;
  gtfs_ride__gtfs_route_id?: number | null;
  gtfs_ride__journey_ref?: string | null;
  gtfs_ride__start_time?: string | null;
  gtfs_ride__end_time?: string | null;
  gtfs_route__line_ref?: number | null;
  gtfs_route__operator_ref?: number | null;
  gtfs_route__route_short_name?: string | null;
  gtfs_route__route_long_name?: string | null;
  gtfs_route__route_direction?: string | null;
  gtfs_route__agency_name?: string | null;
  gtfs_route__route_type?: string | null;
}

export interface RawRidesAggRow {
  gtfs_route_date: string | null;
  gtfs_route_hour: string | number | null;
  operator_ref: number | null;
  day_of_week: string | null;
  line_ref: number | null;
  route_short_name: string | null;
  route_long_name: string | null;
  total_routes: number | null;
  total_planned_rides: number;
  total_actual_rides: number;
}

export interface RawSiriVehicleLocation {
  id: number;
  recorded_at_time: string;
  lon: number;
  lat: number;
  bearing: number | null;
  velocity: number | null;
  distance_from_journey_start: number | null;
  siri_route__line_ref: number | null;
  siri_route__operator_ref: number | null;
  siri_ride__id: number | null;
  siri_ride__journey_ref: string | null;
  siri_ride__scheduled_start_time: string | null;
  siri_ride__vehicle_ref: string | null;
  siri_ride__gtfs_ride_id: number | null;
}

// Normalized / enriched outputs returned by StrideClient methods
export interface OperatorItem {
  operator_ref: number;
  agency_name: string;
  english_aliases: string[];
  date: string;
}

export interface RouteItem {
  id: number;
  date: string;
  line_ref: number;
  operator_ref: number;
  agency_name: string | null;
  route_short_name: string | null;
  route_long_name: string | null;
  origin: string | null;
  destination: string | null;
  route_mkt: string | null;
  route_direction: string | null;
  route_alternative: string | null;
  route_type: string | null;
  route_type_label: string;
}

export interface StopItem {
  id: number;
  date: string;
  code: number;
  name: string | null;
  city: string | null;
  lat: number;
  lon: number;
}

export interface RouteRideItem {
  gtfs_ride_id: number;
  gtfs_route_id: number;
  journey_ref: string | null;
  start_time: string;
  start_israel_time: string | null;
  end_time: string;
  end_israel_time: string | null;
  duration_minutes: number | null;
}

export interface RideStopItem {
  stop_sequence: number;
  gtfs_stop_id: number;
  stop_code: number | null;
  stop_name: string | null;
  city: string | null;
  lat: number | null;
  lon: number | null;
  arrival_time: string | null;
  arrival_israel_time: string | null;
  departure_time: string | null;
  departure_israel_time: string | null;
}

export interface OperatorPerformanceRow {
  operator_ref: number | null;
  agency_name: string | null;
  gtfs_route_date: string | null;
  gtfs_route_hour: string | number | null;
  line_ref: number | null;
  route_short_name: string | null;
  route_long_name: string | null;
  total_routes: number | null;
  planned_rides: number;
  actual_rides: number;
  missing_rides: number;
  execution_rate_pct: number | null;
}

export interface VehicleLocationItem {
  id: number;
  recorded_at_time: string;
  recorded_israel_time: string | null;
  operator_ref: number | null;
  line_ref: number | null;
  vehicle_ref: string | null;
  gtfs_ride_id: number | null;
  scheduled_start_time: string | null;
  lat: number;
  lon: number;
  velocity_kmh: number | null;
  bearing: number | null;
  distance_from_journey_start_m: number | null;
}

export interface NearbyStopItem {
  gtfs_stop_id: number;
  code: number;
  name: string | null;
  city: string | null;
  lat: number;
  lon: number;
  distance_m: number;
  walk_minutes: number;
}

export interface StopScheduleItem {
  departure_time: string | null;
  departure_israel_time: string | null;
  arrival_time: string | null;
  arrival_israel_time: string | null;
  route_short_name: string | null;
  operator_ref: number | null;
  agency_name: string | null;
  line_ref: number | null;
  route_direction: string | null;
  origin: string | null;
  destination: string | null;
  route_type_label: string;
  gtfs_ride_id: number;
  gtfs_route_id: number | null;
  gtfs_stop_id: number;
  stop_sequence: number;
  pickup_type: number | null;
  drop_off_type: number | null;
}

export interface StopScheduleLineSummary {
  route_short_name: string | null;
  operator_ref: number | null;
  agency_name: string | null;
  line_ref: number | null;
  route_direction: string | null;
  destination: string | null;
  departures: number;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Page size for full-day /gtfs_stops/list scans (larger limits, and limit=-1, return HTTP 500 on Stride). */
const STOPS_PAGE_SIZE = 10_000;
const STOPS_MAX_PAGES = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

export const NEARBY_DEFAULT_RADIUS_M = 500;
export const NEARBY_MIN_RADIUS_M = 50;
export const NEARBY_MAX_RADIUS_M = 2000;

function assertDate(value: string, label: string): string {
  const trimmed = value.trim();
  if (!DATE_RE.test(trimmed)) {
    throw new Error(`Invalid ${label}: expected YYYY-MM-DD, got "${value}"`);
  }
  return trimmed;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function enrichRoute(raw: RawRoute): RouteItem {
  const parsed = parseRouteLongName(raw.route_long_name);
  return {
    id: raw.id,
    date: raw.date,
    line_ref: raw.line_ref,
    operator_ref: raw.operator_ref,
    agency_name: raw.agency_name,
    route_short_name: raw.route_short_name,
    route_long_name: raw.route_long_name,
    origin: parsed.origin,
    destination: parsed.destination,
    route_mkt: raw.route_mkt,
    route_direction: raw.route_direction,
    route_alternative: raw.route_alternative,
    route_type: raw.route_type,
    route_type_label: routeTypeLabel(raw.route_type),
  };
}

export class StrideClient {
  private readonly baseUrl: string;
  private readonly fetchFn: typeof globalThis.fetch;
  private readonly cache: TtlCache<unknown>;
  private readonly defaultTtlMs: number;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly retryDelayMs: number;
  private readonly now: () => Date;

  constructor(options: StrideClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.fetchFn = options.fetch ?? globalThis.fetch;
    this.defaultTtlMs = options.cacheTtlMs ?? 300_000; // 5 minutes
    this.cache = new TtlCache<unknown>(this.defaultTtlMs, options.maxCacheEntries ?? 256);
    this.timeoutMs = options.timeoutMs ?? 25_000;
    this.retries = options.retries ?? 2;
    this.retryDelayMs = options.retryDelayMs ?? 400;
    this.now = options.now ?? (() => new Date());
  }

  get defaultDate(): string {
    return yesterdayIsraelDate(this.now());
  }

  clearCache(): void {
    this.cache.clear();
    this.stopsByDate.clear();
  }

  private async request<T>(
    path: string,
    params: Record<string, string | number | boolean | undefined | null> = {},
    ttlMs: number = this.defaultTtlMs,
  ): Promise<T> {
    const url = new URL(`${this.baseUrl}${path}`);
    const sortedEntries = Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== null && v !== "")
      .sort(([a], [b]) => a.localeCompare(b));
    for (const [k, v] of sortedEntries) {
      url.searchParams.set(k, String(v));
    }
    const urlStr = url.toString();

    return this.cache.getOrCreate(
      urlStr,
      () => this.fetchWithRetry<T>(urlStr),
      ttlMs,
    ) as Promise<T>;
  }

  private async fetchWithRetry<T>(url: string): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const res = await this.fetchFn(url, {
          method: "GET",
          headers: {
            Accept: "application/json",
            "User-Agent": `il-transit-mcp/${VERSION} (+https://github.com/Shtibel1/il-transit-mcp)`,
          },
          signal: controller.signal,
        });
        clearTimeout(timer);

        if (!res.ok) {
          const text = await res.text().catch(() => "");
          const retryable = res.status === 429 || res.status >= 500;
          const err = new StrideApiError(
            `Stride API HTTP ${res.status} for ${new URL(url).pathname}`,
            res.status,
            url,
            text.slice(0, 500),
          );
          if (retryable && attempt < this.retries) {
            lastError = err;
            await sleep(this.retryDelayMs * (attempt + 1));
            continue;
          }
          throw err;
        }

        return (await res.json()) as T;
      } catch (err) {
        clearTimeout(timer);
        if (err instanceof StrideApiError) throw err;
        lastError = err;
        if (attempt < this.retries) {
          await sleep(this.retryDelayMs * (attempt + 1));
          continue;
        }
        const msg = err instanceof Error ? err.message : String(err);
        throw new StrideApiError(`Stride API network error: ${msg}`, 0, url);
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  /** 1. List Israeli transit operators for a date with optional Hebrew/English search filter. */
  async listOperators(options: { date?: string; query?: string; limit?: number } = {}): Promise<{
    date: string;
    total: number;
    operators: OperatorItem[];
  }> {
    const date = options.date ? assertDate(options.date, "date") : this.defaultDate;
    const raw = await this.request<RawAgency[]>(
      "/gtfs_agencies/list",
      { date_from: date, date_to: date, limit: 500 },
      Math.max(this.defaultTtlMs, 3_600_000),
    );

    const byRef = new Map<number, OperatorItem>();
    for (const row of raw) {
      if (!byRef.has(row.operator_ref)) {
        byRef.set(row.operator_ref, {
          operator_ref: row.operator_ref,
          agency_name: row.agency_name,
          english_aliases: [...(OPERATOR_ENGLISH_ALIASES[row.operator_ref] ?? [])],
          date: row.date,
        });
      }
    }

    let list = [...byRef.values()].sort((a, b) => a.operator_ref - b.operator_ref);
    const q = options.query?.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (op) =>
          op.agency_name.toLowerCase().includes(q) ||
          String(op.operator_ref) === q ||
          op.english_aliases.some((alias) => alias.toLowerCase().includes(q)),
      );
    }

    const total = list.length;
    if (options.limit && options.limit > 0) {
      list = list.slice(0, options.limit);
    }

    return { date, total, operators: list };
  }

  /** 2. Search GTFS routes with parsed origin/destination, route type label, and deduplication. */
  async searchRoutes(options: {
    route_short_name?: string;
    operator_ref?: number;
    agency_name?: string;
    route_long_name_contains?: string;
    route_mkt?: string;
    direction?: string;
    date?: string;
    limit?: number;
  } = {}): Promise<{
    date: string;
    total_returned: number;
    routes: RouteItem[];
  }> {
    const date = options.date ? assertDate(options.date, "date") : this.defaultDate;
    const limit = Math.min(Math.max(options.limit ?? 25, 1), 200);
    // Fetch slightly more to absorb duplicates across alternatives on the same day
    const fetchLimit = Math.min(limit * 3, 300);

    const raw = await this.request<RawRoute[]>("/gtfs_routes/list", {
      date_from: date,
      date_to: date,
      route_short_name: options.route_short_name,
      operator_refs: options.operator_ref,
      agency_name: options.agency_name,
      route_long_name_contains: options.route_long_name_contains,
      route_mkt: options.route_mkt,
      route_direction: options.direction,
      limit: fetchLimit,
      order_by: "id asc",
    });

    const seen = new Set<string>();
    const deduped: RouteItem[] = [];
    for (const row of raw) {
      const key = `${row.line_ref}:${row.operator_ref}:${row.route_direction ?? ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push(enrichRoute(row));
      if (deduped.length >= limit) break;
    }

    return {
      date,
      total_returned: deduped.length,
      routes: deduped,
    };
  }

  /** 3. Fetch full details for a gtfs_route_id. */
  async getRoute(id: number): Promise<RouteItem> {
    const raw = await this.request<RawRoute>("/gtfs_routes/get", { id });
    return enrichRoute(raw);
  }

  /** 4. Search GTFS stops by 5-digit code or city (hyphen-normalized), deduplicating (code, lat, lon). */
  async searchStops(options: {
    code?: number;
    city?: string;
    date?: string;
    limit?: number;
  }): Promise<{
    date: string;
    normalized_city?: string;
    total_returned: number;
    stops: StopItem[];
  }> {
    if (options.code === undefined && !options.city?.trim()) {
      throw new Error("Provide at least one filter: code (5-digit stop code) or city.");
    }
    const date = options.date ? assertDate(options.date, "date") : this.defaultDate;
    const limit = Math.min(Math.max(options.limit ?? 30, 1), 200);
    const normalizedCity = options.city ? normalizeCity(options.city) : undefined;

    const raw = await this.request<RawStop[]>("/gtfs_stops/list", {
      date_from: date,
      date_to: date,
      code: options.code,
      city: normalizedCity,
      limit: Math.min(limit * 2, 300),
    });

    const seen = new Set<string>();
    const stops: StopItem[] = [];
    for (const row of raw) {
      const key = `${row.code}:${row.lat.toFixed(5)}:${row.lon.toFixed(5)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      stops.push({
        id: row.id,
        date: row.date,
        code: row.code,
        name: row.name,
        city: row.city,
        lat: row.lat,
        lon: row.lon,
      });
      if (stops.length >= limit) break;
    }

    return {
      date,
      ...(normalizedCity ? { normalized_city: normalizedCity } : {}),
      total_returned: stops.length,
      stops,
    };
  }

  /** 5. Fetch full details for a gtfs_stop_id. */
  async getStop(id: number): Promise<StopItem> {
    const row = await this.request<RawStop>("/gtfs_stops/get", { id });
    return {
      id: row.id,
      date: row.date,
      code: row.code,
      name: row.name,
      city: row.city,
      lat: row.lat,
      lon: row.lon,
    };
  }

  /** 6. List scheduled GTFS rides for a route with Israel-time formatting and schedule summary. */
  async getRouteRides(options: {
    gtfs_route_id?: number;
    line_ref?: number;
    operator_ref?: number;
    date?: string;
    limit?: number;
  }): Promise<{
    query: { gtfs_route_id?: number; line_ref?: number; operator_ref?: number; date?: string };
    summary: ScheduleSummary;
    rides: RouteRideItem[];
  }> {
    if (options.gtfs_route_id === undefined && (options.line_ref === undefined || options.operator_ref === undefined)) {
      throw new Error("Provide either gtfs_route_id, or both line_ref and operator_ref.");
    }
    const limit = Math.min(Math.max(options.limit ?? 100, 1), 500);
    const params: Record<string, string | number | undefined> = {
      limit,
      order_by: "start_time asc",
    };

    let resolvedDate: string | undefined;
    if (options.gtfs_route_id !== undefined) {
      params.gtfs_route_id = options.gtfs_route_id;
    } else {
      resolvedDate = options.date ? assertDate(options.date, "date") : this.defaultDate;
      params.gtfs_route__date_from = resolvedDate;
      params.gtfs_route__date_to = resolvedDate;
      params.gtfs_route__line_refs = options.line_ref;
      params.gtfs_route__operator_refs = options.operator_ref;
    }

    const raw = await this.request<RawRide[]>("/gtfs_rides/list", params);
    const rides: RouteRideItem[] = raw.map((r) => {
      const startMs = Date.parse(r.start_time);
      const endMs = Date.parse(r.end_time);
      const duration =
        !Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs >= startMs
          ? round2((endMs - startMs) / 60_000)
          : null;
      return {
        gtfs_ride_id: r.id,
        gtfs_route_id: r.gtfs_route_id,
        journey_ref: r.journey_ref,
        start_time: r.start_time,
        start_israel_time: formatIsraelTime(r.start_time),
        end_time: r.end_time,
        end_israel_time: formatIsraelTime(r.end_time),
        duration_minutes: duration,
      };
    });

    return {
      query: {
        ...(options.gtfs_route_id !== undefined ? { gtfs_route_id: options.gtfs_route_id } : {}),
        ...(options.line_ref !== undefined ? { line_ref: options.line_ref } : {}),
        ...(options.operator_ref !== undefined ? { operator_ref: options.operator_ref } : {}),
        ...(resolvedDate ? { date: resolvedDate } : {}),
      },
      summary: computeScheduleSummary(raw),
      rides,
    };
  }

  /** 7. Get ordered stop-by-stop itinerary for a gtfs_ride_id. */
  async getRideStops(options: {
    gtfs_ride_id: number;
    arrival_time_from?: string;
    arrival_time_to?: string;
    limit?: number;
  }): Promise<{
    gtfs_ride_id: number;
    arrival_time_from: string;
    arrival_time_to: string;
    total_stops: number;
    stops: RideStopItem[];
  }> {
    let from = options.arrival_time_from;
    let to = options.arrival_time_to;

    // Stride requires arrival_time_from and arrival_time_to; derive them from /gtfs_rides/get if omitted.
    if (!from || !to) {
      const ride = await this.request<RawRide>("/gtfs_rides/get", { id: options.gtfs_ride_id });
      const startMs = Date.parse(ride.start_time);
      const endMs = Date.parse(ride.end_time);
      if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
        throw new Error(`Could not derive arrival_time window for gtfs_ride_id ${options.gtfs_ride_id}`);
      }
      from = from ?? new Date(startMs - 30 * 60_000).toISOString();
      to = to ?? new Date(endMs + 30 * 60_000).toISOString();
    }

    const limit = Math.min(Math.max(options.limit ?? 150, 1), 300);
    const raw = await this.request<RawRideStop[]>("/gtfs_ride_stops/list", {
      gtfs_ride_ids: options.gtfs_ride_id,
      arrival_time_from: from,
      arrival_time_to: to,
      limit,
      order_by: "stop_sequence asc",
    });

    const stops: RideStopItem[] = [...raw]
      .sort((a, b) => a.stop_sequence - b.stop_sequence)
      .map((s) => ({
        stop_sequence: s.stop_sequence,
        gtfs_stop_id: s.gtfs_stop_id,
        stop_code: s.gtfs_stop__code,
        stop_name: s.gtfs_stop__name,
        city: s.gtfs_stop__city,
        lat: s.gtfs_stop__lat,
        lon: s.gtfs_stop__lon,
        arrival_time: s.arrival_time,
        arrival_israel_time: formatIsraelTime(s.arrival_time),
        departure_time: s.departure_time,
        departure_israel_time: formatIsraelTime(s.departure_time),
      }));

    return {
      gtfs_ride_id: options.gtfs_ride_id,
      arrival_time_from: from,
      arrival_time_to: to,
      total_stops: stops.length,
      stops,
    };
  }

  /** 8. Analyze planned vs. actual rides (ghost buses, delays, percentiles) via /rides_execution/list. */
  async getRouteReliability(options: {
    operator_ref: number;
    line_ref: number;
    date_from?: string;
    date_to?: string;
    limit?: number;
  }): Promise<{
    operator_ref: number;
    line_ref: number;
    date_from: string;
    date_to: string;
    metrics: ReliabilityMetrics;
  }> {
    const dateFrom = options.date_from ? assertDate(options.date_from, "date_from") : this.defaultDate;
    const dateTo = options.date_to ? assertDate(options.date_to, "date_to") : dateFrom;
    const limit = Math.min(Math.max(options.limit ?? 500, 1), 2000);

    const raw = await this.request<RawRideExecution[]>("/rides_execution/list", {
      date_from: dateFrom,
      date_to: dateTo,
      operator_ref: options.operator_ref,
      line_ref: options.line_ref,
      limit,
    });

    return {
      operator_ref: options.operator_ref,
      line_ref: options.line_ref,
      date_from: dateFrom,
      date_to: dateTo,
      metrics: computeReliabilityMetrics(raw),
    };
  }

  /** 9. System-wide or grouped reliability scorecard via /gtfs_rides_agg/group_by. */
  async getOperatorPerformance(options: {
    date_from?: string;
    date_to?: string;
    group_by?: "operator_ref" | "gtfs_route_date" | "gtfs_route_hour" | "operator_ref,line_ref";
    sort_by?: "volume" | "reliability";
    exclude_hours_from?: number;
    exclude_hours_to?: number;
    limit?: number;
  } = {}): Promise<{
    date_from: string;
    date_to: string;
    group_by: string;
    system_totals: {
      planned_rides: number;
      actual_rides: number;
      missing_rides: number;
      execution_rate_pct: number | null;
    };
    rows: OperatorPerformanceRow[];
  }> {
    const dateFrom = options.date_from ? assertDate(options.date_from, "date_from") : this.defaultDate;
    const dateTo = options.date_to ? assertDate(options.date_to, "date_to") : dateFrom;
    const groupBy = options.group_by ?? "operator_ref";
    const sortBy = options.sort_by ?? "volume";

    const [rawRows, agenciesRes] = await Promise.all([
      this.request<RawRidesAggRow[]>(
        "/gtfs_rides_agg/group_by",
        {
          date_from: dateFrom,
          date_to: dateTo,
          group_by: groupBy,
          exclude_hours_from: options.exclude_hours_from,
          exclude_hours_to: options.exclude_hours_to,
        },
        Math.max(this.defaultTtlMs, 3_600_000),
      ),
      groupBy.includes("operator_ref")
        ? this.listOperators({ date: dateFrom }).catch(() => ({ date: dateFrom, total: 0, operators: [] }))
        : Promise.resolve({ date: dateFrom, total: 0, operators: [] }),
    ]);

    const nameByRef = new Map<number, string>();
    for (const op of agenciesRes.operators) {
      nameByRef.set(op.operator_ref, op.agency_name);
    }

    let totalPlanned = 0;
    let totalActual = 0;

    let rows: OperatorPerformanceRow[] = rawRows.map((r) => {
      const planned = r.total_planned_rides ?? 0;
      const actual = r.total_actual_rides ?? 0;
      const missing = Math.max(0, planned - actual);
      totalPlanned += planned;
      totalActual += actual;
      return {
        operator_ref: r.operator_ref,
        agency_name: r.operator_ref != null ? (nameByRef.get(r.operator_ref) ?? null) : null,
        gtfs_route_date: r.gtfs_route_date,
        gtfs_route_hour: r.gtfs_route_hour,
        line_ref: r.line_ref,
        route_short_name: parseJsonArrayString(r.route_short_name),
        route_long_name: parseJsonArrayString(r.route_long_name),
        total_routes: r.total_routes,
        planned_rides: planned,
        actual_rides: actual,
        missing_rides: missing,
        execution_rate_pct: planned > 0 ? round2((actual / planned) * 100) : null,
      };
    });

    if (sortBy === "reliability") {
      rows.sort((a, b) => (b.execution_rate_pct ?? -1) - (a.execution_rate_pct ?? -1) || b.planned_rides - a.planned_rides);
    } else if (groupBy === "gtfs_route_date") {
      rows.sort((a, b) => (a.gtfs_route_date ?? "").localeCompare(b.gtfs_route_date ?? ""));
    } else if (groupBy === "gtfs_route_hour") {
      rows.sort((a, b) => String(a.gtfs_route_hour ?? "").localeCompare(String(b.gtfs_route_hour ?? ""), undefined, { numeric: true }));
    } else {
      rows.sort((a, b) => b.planned_rides - a.planned_rides);
    }

    if (options.limit && options.limit > 0) {
      rows = rows.slice(0, options.limit);
    }

    return {
      date_from: dateFrom,
      date_to: dateTo,
      group_by: groupBy,
      system_totals: {
        planned_rides: totalPlanned,
        actual_rides: totalActual,
        missing_rides: Math.max(0, totalPlanned - totalActual),
        execution_rate_pct: totalPlanned > 0 ? round2((totalActual / totalPlanned) * 100) : null,
      },
      rows,
    };
  }

  /** 10. Query SIRI GPS vehicle locations with bounded time window and summary stats. */
  async getVehicleLocations(options: {
    line_ref?: number;
    operator_ref?: number;
    vehicle_ref?: string;
    lat_min?: number;
    lat_max?: number;
    lon_min?: number;
    lon_max?: number;
    recorded_at_time_from?: string;
    recorded_at_time_to?: string;
    window_minutes?: number;
    limit?: number;
  } = {}): Promise<{
    recorded_at_time_from: string;
    recorded_at_time_to: string;
    summary: VehicleLocationSummary;
    locations: VehicleLocationItem[];
  }> {
    const windowMin = Math.min(Math.max(options.window_minutes ?? 15, 1), 120);
    const nowMs = this.now().getTime();
    const to = options.recorded_at_time_to ?? new Date(nowMs).toISOString();
    const from =
      options.recorded_at_time_from ??
      new Date((options.recorded_at_time_to ? Date.parse(options.recorded_at_time_to) : nowMs) - windowMin * 60_000).toISOString();

    const limit = Math.min(Math.max(options.limit ?? 50, 1), 300);

    const raw = await this.request<RawSiriVehicleLocation[]>(
      "/siri_vehicle_locations/list",
      {
        siri_routes__line_ref: options.line_ref,
        siri_routes__operator_ref: options.operator_ref,
        siri_ride__vehicle_ref: options.vehicle_ref,
        lat__greater_or_equal: options.lat_min,
        lat__lower_or_equal: options.lat_max,
        lon__greater_or_equal: options.lon_min,
        lon__lower_or_equal: options.lon_max,
        recorded_at_time_from: from,
        recorded_at_time_to: to,
        limit,
        order_by: "recorded_at_time desc",
      },
      Math.min(this.defaultTtlMs, 30_000),
    );

    const locations: VehicleLocationItem[] = raw.map((row) => ({
      id: row.id,
      recorded_at_time: row.recorded_at_time,
      recorded_israel_time: formatIsraelTime(row.recorded_at_time),
      operator_ref: row.siri_route__operator_ref,
      line_ref: row.siri_route__line_ref,
      vehicle_ref: row.siri_ride__vehicle_ref,
      gtfs_ride_id: row.siri_ride__gtfs_ride_id,
      scheduled_start_time: row.siri_ride__scheduled_start_time,
      lat: row.lat,
      lon: row.lon,
      velocity_kmh: row.velocity,
      bearing: row.bearing,
      distance_from_journey_start_m: row.distance_from_journey_start,
    }));

    return {
      recorded_at_time_from: from,
      recorded_at_time_to: to,
      summary: computeVehicleSummary(locations),
      locations,
    };
  }

  /**
   * Load every GTFS stop for a date by paging /gtfs_stops/list with limit/offset.
   * Stride's /gtfs_stops/list has no lat/lon filter parameters, so geo search is done client-side.
   * Pages are cached individually; the assembled list is memoized per date for up to 24h.
   */
  private readonly stopsByDate = new Map<string, { expires: number; promise: Promise<RawStop[]> }>();

  private loadStopsForDate(date: string): Promise<RawStop[]> {
    const hit = this.stopsByDate.get(date);
    const nowMs = this.now().getTime();
    if (hit && hit.expires > nowMs) return hit.promise;
    const promise = (async () => {
      const all: RawStop[] = [];
      for (let page = 0; page < STOPS_MAX_PAGES; page++) {
        const chunk = await this.request<RawStop[]>(
          "/gtfs_stops/list",
          { date_from: date, date_to: date, limit: STOPS_PAGE_SIZE, offset: page * STOPS_PAGE_SIZE },
          Math.max(this.defaultTtlMs, DAY_MS),
        );
        all.push(...chunk);
        if (chunk.length < STOPS_PAGE_SIZE) break;
      }
      return all;
    })();
    this.stopsByDate.set(date, { expires: nowMs + DAY_MS, promise });
    promise.catch(() => this.stopsByDate.delete(date));
    return promise;
  }

  /** 11. Find GTFS stops within radius_m of (lat, lon), nearest first, with distance and walking estimate. */
  async findNearbyStops(options: {
    lat: number;
    lon: number;
    radius_m?: number;
    date?: string;
    limit?: number;
  }): Promise<{
    date: string;
    query: { lat: number; lon: number; radius_m: number; limit: number };
    bounding_box: BoundingBox;
    stops_scanned: number;
    total_within_radius: number;
    total_returned: number;
    stops: NearbyStopItem[];
  }> {
    const { lat, lon } = options;
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) throw new Error(`Invalid lat: expected -90..90, got ${lat}`);
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) throw new Error(`Invalid lon: expected -180..180, got ${lon}`);
    const radius = options.radius_m ?? NEARBY_DEFAULT_RADIUS_M;
    if (!Number.isFinite(radius) || radius < NEARBY_MIN_RADIUS_M || radius > NEARBY_MAX_RADIUS_M) {
      throw new Error(`Invalid radius_m: expected ${NEARBY_MIN_RADIUS_M}..${NEARBY_MAX_RADIUS_M}, got ${radius}`);
    }
    const limit = Math.min(Math.max(Math.floor(options.limit ?? 20), 1), 50);
    const date = options.date ? assertDate(options.date, "date") : this.defaultDate;
    const box = boundingBox(lat, lon, radius);

    const all = await this.loadStopsForDate(date);
    const best = new Map<string, NearbyStopItem>();
    for (const row of all) {
      if (!Number.isFinite(row.lat) || !Number.isFinite(row.lon)) continue;
      if (!inBoundingBox(row.lat, row.lon, box)) continue;
      const dist = haversineMeters(lat, lon, row.lat, row.lon);
      if (dist > radius) continue;
      const key = `${row.code}:${row.lat.toFixed(5)}:${row.lon.toFixed(5)}`;
      const prev = best.get(key);
      // Keep the lowest gtfs_stop_id among identical (code, lat, lon) duplicates for stable output.
      if (prev && prev.gtfs_stop_id <= row.id) continue;
      best.set(key, {
        gtfs_stop_id: row.id,
        code: row.code,
        name: row.name,
        city: row.city,
        lat: row.lat,
        lon: row.lon,
        distance_m: Math.round(dist),
        walk_minutes: walkMinutes(dist),
      });
    }

    const rawDist = (x: NearbyStopItem) => haversineMeters(lat, lon, x.lat, x.lon);
    const matched = [...best.values()].sort(
      (a, b) => rawDist(a) - rawDist(b) || a.code - b.code || a.gtfs_stop_id - b.gtfs_stop_id,
    );
    const stops = matched.slice(0, limit);

    return {
      date,
      query: { lat, lon, radius_m: radius, limit },
      bounding_box: box,
      stops_scanned: all.length,
      total_within_radius: matched.length,
      total_returned: stops.length,
      stops,
    };
  }

  /** 12. Scheduled GTFS arrivals/departures at a stop (by code or gtfs_stop_id) within a bounded Israel-time window. */
  async getStopSchedule(options: {
    code?: number;
    gtfs_stop_id?: number;
    date?: string;
    from_time?: string;
    to_time?: string;
    hours?: number;
    include_drop_off_only?: boolean;
    limit?: number;
  }): Promise<{
    date: string;
    stop: {
      code: number;
      name: string | null;
      city: string | null;
      lat: number | null;
      lon: number | null;
      gtfs_stop_ids: number[];
    };
    window: {
      from_time: string;
      to_time: string;
      duration_minutes: number;
      arrival_time_from: string;
      arrival_time_to: string;
      from_israel_time: string | null;
      to_israel_time: string | null;
    };
    total_in_window: number;
    drop_off_only_excluded: number;
    total_returned: number;
    truncated: boolean;
    lines: StopScheduleLineSummary[];
    departures: StopScheduleItem[];
  }> {
    if (options.code === undefined && options.gtfs_stop_id === undefined) {
      throw new Error("Provide a stop identifier: code (5-digit stop code) or gtfs_stop_id.");
    }
    const limit = Math.min(Math.max(Math.floor(options.limit ?? 100), 1), 500);

    let resolved: RawStop | undefined;
    let date: string;
    if (options.gtfs_stop_id !== undefined) {
      resolved = await this.request<RawStop>("/gtfs_stops/get", { id: options.gtfs_stop_id });
      if (options.code !== undefined && options.code !== resolved.code) {
        throw new Error(`gtfs_stop_id ${options.gtfs_stop_id} has stop code ${resolved.code}, not ${options.code}.`);
      }
      date = options.date ? assertDate(options.date, "date") : resolved.date;
    } else {
      date = options.date ? assertDate(options.date, "date") : this.defaultDate;
    }
    const code = options.code ?? resolved!.code;

    if (!resolved || resolved.date !== date) {
      const rows = await this.request<RawStop[]>("/gtfs_stops/list", {
        date_from: date,
        date_to: date,
        code,
        limit: 50,
      });
      if (rows.length === 0 && !resolved) {
        throw new Error(`No GTFS stop with code ${code} on ${date}. Check the 5-digit stop code or date.`);
      }
      if (rows.length > 0) {
        resolved = [...rows].sort((a, b) => a.id - b.id)[0];
      }
    }

    const win = resolveTimeWindow(date, {
      from_time: options.from_time,
      to_time: options.to_time,
      hours: options.hours,
    });

    // /gtfs_ride_stops/list filtered by gtfs_stop__code covers every gtfs_stop_id sharing the code on that date,
    // and returns ride + route metadata inline (no join needed).
    const fetchLimit = 5000;
    const raw = await this.request<RawRideStop[]>("/gtfs_ride_stops/list", {
      gtfs_stop__code: code,
      arrival_time_from: win.from_utc,
      arrival_time_to: win.to_utc,
      limit: fetchLimit,
      order_by: "arrival_time asc",
    });

    const fromMs = Date.parse(win.from_utc);
    const toMs = Date.parse(win.to_utc);
    const seen = new Set<string>();
    const items: StopScheduleItem[] = [];
    let dropOffOnly = 0;
    const stopIds = new Set<number>();
    for (const r of raw) {
      const a = Date.parse(r.arrival_time ?? r.departure_time ?? "");
      const t = Date.parse(r.departure_time ?? r.arrival_time ?? "");
      // Keep events whose arrival OR departure falls inside the window (bounds inclusive).
      const inWindow =
        (!Number.isNaN(a) && a >= fromMs && a <= toMs) || (!Number.isNaN(t) && t >= fromMs && t <= toMs);
      if (!inWindow) continue;
      stopIds.add(r.gtfs_stop_id);
      const key = `${r.gtfs_ride_id}:${r.stop_sequence}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (r.pickup_type === 1 && !options.include_drop_off_only) {
        dropOffOnly++;
        continue;
      }
      const parsed = parseRouteLongName(r.gtfs_route__route_long_name);
      items.push({
        departure_time: r.departure_time,
        departure_israel_time: formatIsraelTime(r.departure_time),
        arrival_time: r.arrival_time,
        arrival_israel_time: formatIsraelTime(r.arrival_time),
        route_short_name: r.gtfs_route__route_short_name ?? null,
        operator_ref: r.gtfs_route__operator_ref ?? null,
        agency_name: r.gtfs_route__agency_name ?? null,
        line_ref: r.gtfs_route__line_ref ?? null,
        route_direction: r.gtfs_route__route_direction ?? null,
        origin: parsed.origin,
        destination: parsed.destination,
        route_type_label: routeTypeLabel(r.gtfs_route__route_type),
        gtfs_ride_id: r.gtfs_ride_id,
        gtfs_route_id: r.gtfs_ride__gtfs_route_id ?? null,
        gtfs_stop_id: r.gtfs_stop_id,
        stop_sequence: r.stop_sequence,
        pickup_type: r.pickup_type,
        drop_off_type: r.drop_off_type,
      });
    }

    const sortKey = (x: StopScheduleItem) => Date.parse(x.departure_time ?? x.arrival_time ?? "") || 0;
    items.sort((a, b) => sortKey(a) - sortKey(b) || a.gtfs_ride_id - b.gtfs_ride_id);

    const lineMap = new Map<string, StopScheduleLineSummary>();
    for (const it of items) {
      const k = `${it.operator_ref}:${it.line_ref}:${it.route_direction ?? ""}`;
      const cur = lineMap.get(k);
      if (cur) cur.departures++;
      else
        lineMap.set(k, {
          route_short_name: it.route_short_name,
          operator_ref: it.operator_ref,
          agency_name: it.agency_name,
          line_ref: it.line_ref,
          route_direction: it.route_direction,
          destination: it.destination,
          departures: 1,
        });
    }

    const out = items.slice(0, limit);
    return {
      date,
      stop: {
        code,
        name: resolved?.name ?? raw[0]?.gtfs_stop__name ?? null,
        city: resolved?.city ?? raw[0]?.gtfs_stop__city ?? null,
        lat: resolved?.lat ?? raw[0]?.gtfs_stop__lat ?? null,
        lon: resolved?.lon ?? raw[0]?.gtfs_stop__lon ?? null,
        gtfs_stop_ids: [...stopIds].sort((a, b) => a - b),
      },
      window: {
        from_time: win.from_time,
        to_time: win.to_time,
        duration_minutes: win.duration_minutes,
        arrival_time_from: win.from_utc,
        arrival_time_to: win.to_utc,
        from_israel_time: formatIsraelTime(win.from_utc),
        to_israel_time: formatIsraelTime(win.to_utc),
      },
      total_in_window: items.length,
      drop_off_only_excluded: dropOffOnly,
      total_returned: out.length,
      truncated: raw.length >= fetchLimit || items.length > out.length,
      lines: [...lineMap.values()].sort(
        (a, b) => b.departures - a.departures || (a.route_short_name ?? "").localeCompare(b.route_short_name ?? ""),
      ),
      departures: out,
    };
  }

  /**
   * Direct (no-transfer) trips from one stop code to another: rides that board at from_code inside a
   * bounded Israel-time window and later stop at to_code where alighting is allowed.
   * Two /gtfs_ride_stops/list queries (origin window, destination window extended by max_travel_minutes)
   * joined on gtfs_ride_id with stop_sequence ordering.
   */
  async findDirectTrips(options: {
    from_code: number;
    to_code: number;
    date?: string;
    from_time?: string;
    to_time?: string;
    hours?: number;
    max_travel_minutes?: number;
    limit?: number;
  }): Promise<{
    date: string;
    from: { code: number; name: string | null; city: string | null };
    to: { code: number; name: string | null; city: string | null };
    window: {
      from_time: string;
      to_time: string;
      duration_minutes: number;
      from_israel_time: string | null;
      to_israel_time: string | null;
      max_travel_minutes: number;
    };
    total_trips: number;
    total_returned: number;
    truncated: boolean;
    excluded_no_boarding: number;
    excluded_no_alighting: number;
    wrong_direction: number;
    excluded_too_long: number;
    fastest: DirectTripItem | null;
    lines: DirectTripLineSummary[];
    trips: DirectTripItem[];
    note?: string;
  }> {
    const { from_code, to_code } = options;
    if (!Number.isInteger(from_code) || from_code <= 0 || !Number.isInteger(to_code) || to_code <= 0) {
      throw new Error("from_code and to_code must be positive integer stop codes (מק\"ט תחנה).");
    }
    if (from_code === to_code) throw new Error("from_code and to_code are the same stop.");
    const date = options.date ? assertDate(options.date, "date") : this.defaultDate;
    const limit = Math.min(Math.max(Math.floor(options.limit ?? 50), 1), 200);
    const maxTravel = Math.min(Math.max(Math.floor(options.max_travel_minutes ?? 180), 10), 360);
    const win = resolveTimeWindow(date, { from_time: options.from_time, to_time: options.to_time, hours: options.hours });
    const fromMs = Date.parse(win.from_utc);
    const toMs = Date.parse(win.to_utc);
    const destTo = new Date(toMs + maxTravel * 60_000).toISOString();

    const [originVisits, destinationVisits] = await Promise.all([
      this.request<RawRideStop[]>("/gtfs_ride_stops/list", {
        gtfs_stop__code: from_code,
        arrival_time_from: win.from_utc,
        arrival_time_to: win.to_utc,
        limit: 5000,
        order_by: "arrival_time asc",
      }),
      this.request<RawRideStop[]>("/gtfs_ride_stops/list", {
        gtfs_stop__code: to_code,
        arrival_time_from: win.from_utc,
        arrival_time_to: destTo,
        limit: 5000,
        order_by: "arrival_time asc",
      }),
    ]);

    const joined = joinDirectTrips(originVisits, destinationVisits, { fromMs, toMs, maxTravelMinutes: maxTravel });
    const withTravel = joined.trips;
    let fastest: DirectTripItem | null = null;
    for (const t of withTravel) {
      if (t.travel_minutes !== null && (!fastest || t.travel_minutes < fastest.travel_minutes!)) fastest = t;
    }
    const stopInfo = (code: number, rows: RawRideStop[]) => ({
      code,
      name: rows[0]?.gtfs_stop__name ?? null,
      city: rows[0]?.gtfs_stop__city ?? null,
    });

    let note: string | undefined;
    if (originVisits.length === 0) {
      note = `No scheduled visits at stop ${from_code} in this window. Check the code with search_stops or widen the window.`;
    } else if (joined.trips.length === 0) {
      const restricted = joined.excluded_no_boarding + joined.excluded_no_alighting;
      if (restricted > 0) {
        note = `${restricted} ride(s) pass both stops but do not allow boarding at the origin (${joined.excluded_no_boarding}) or alighting at the destination (${joined.excluded_no_alighting}), typical of intercity express lines inside a city.`;
      } else if (joined.wrong_direction > 0) {
        note = `${joined.wrong_direction} ride(s) serve both stops but in the opposite direction: swap from_code and to_code or use the stop across the street.`;
      } else if (joined.excluded_too_long > 0) {
        note = `${joined.excluded_too_long} direct ride(s) exceed max_travel_minutes=${maxTravel}.`;
      } else {
        note = "No direct ride connects these stops in this window; a transfer is needed (try find_nearby_stops around each end).";
      }
    }

    return {
      date,
      from: stopInfo(from_code, originVisits),
      to: stopInfo(to_code, destinationVisits),
      window: {
        from_time: win.from_time,
        to_time: win.to_time,
        duration_minutes: win.duration_minutes,
        from_israel_time: formatIsraelTime(win.from_utc),
        to_israel_time: formatIsraelTime(win.to_utc),
        max_travel_minutes: maxTravel,
      },
      total_trips: withTravel.length,
      total_returned: Math.min(withTravel.length, limit),
      truncated: withTravel.length > limit,
      excluded_no_boarding: joined.excluded_no_boarding,
      excluded_no_alighting: joined.excluded_no_alighting,
      wrong_direction: joined.wrong_direction,
      excluded_too_long: joined.excluded_too_long,
      fastest,
      lines: joined.lines,
      trips: withTravel.slice(0, limit),
      ...(note ? { note } : {}),
    };
  }
}
