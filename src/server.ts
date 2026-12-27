import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { StrideClient, type StrideClientOptions } from "./lib/stride.js";
import { VERSION } from "./version.js";

const json = (value: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
  structuredContent: value as Record<string, unknown>,
});

const fail = (err: unknown) => ({
  isError: true,
  content: [{ type: "text" as const, text: err instanceof Error ? err.message : String(err) }],
});

function safe<A>(fn: (args: A) => unknown | Promise<unknown>) {
  return async (args: A) => {
    try {
      return json(await fn(args));
    } catch (err) {
      return fail(err);
    }
  };
}

const resource = (uri: URL, value: unknown) => ({
  contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(value, null, 2) }],
});

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD date")
  .optional()
  .describe("Date in YYYY-MM-DD format (Israel time). Defaults to yesterday in Asia/Jerusalem.");

const positiveInt = z.number().int().positive();

/**
 * Build the MCP server. Pass client options, or an existing StrideClient to share
 * its response cache across server instances (the stateless HTTP transport does this).
 */
export function createServer(options: StrideClientOptions | StrideClient = {}): McpServer {
  const server = new McpServer({ name: "il-transit-mcp", version: VERSION });
  const stride = options instanceof StrideClient ? options : new StrideClient(options);

  server.registerTool(
    "list_operators",
    {
      title: "List Israeli transit operators",
      description:
        "List Israeli public transit operators (Egged, Dan, Israel Railways, Kavim, Metropoline, Electra Afikim, Superbus, Cfir, Dankal, etc.) with their operator_ref IDs and Hebrew/English names. Use operator_ref in search_routes, get_route_rides, get_route_reliability, and get_vehicle_locations.",
      inputSchema: {
        date: isoDate,
        query: z.string().trim().min(1).max(100).optional().describe("Optional Hebrew or English filter, e.g. 'אגד', 'Egged', 'Rail', 'דן'"),
        limit: z.number().int().min(1).max(200).optional().describe("Max operators to return"),
      },
    },
    safe((a: { date?: string; query?: string; limit?: number }) => stride.listOperators(a)),
  );

  server.registerTool(
    "search_routes",
    {
      title: "Search GTFS routes",
      description:
        "Search Israeli public transit routes by line number (route_short_name, e.g. '480'), operator_ref, agency_name, route_long_name_contains, route_mkt, or direction for a date. Returns deduplicated routes with parsed origin/destination, line_ref, gtfs_route_id, and route type label (Bus/Rail/Tram/etc.).",
      inputSchema: {
        route_short_name: z.string().trim().min(1).max(30).optional().describe("Public line number, e.g. '480', '5', '910'"),
        operator_ref: positiveInt.optional().describe("Operator ID from list_operators (e.g. 3 for Egged, 5 for Dan, 2 for Israel Railways)"),
        agency_name: z.string().trim().min(1).max(100).optional().describe("Hebrew agency name, e.g. 'אגד', 'דן'"),
        route_long_name_contains: z.string().trim().min(1).max(100).optional().describe("Substring in route_long_name (Hebrew), e.g. 'ירושלים' or 'סבידור'"),
        route_mkt: z.string().trim().min(1).max(30).optional().describe("5-digit MOT route catalog number (מק\"ט קו), e.g. '10480'"),
        direction: z.string().trim().min(1).max(10).optional().describe("Direction code, usually '1', '2', or '3'"),
        date: isoDate,
        limit: z.number().int().min(1).max(200).optional().describe("Max routes to return (default 25)"),
      },
    },
    safe((a: {
      route_short_name?: string;
      operator_ref?: number;
      agency_name?: string;
      route_long_name_contains?: string;
      route_mkt?: string;
      direction?: string;
      date?: string;
      limit?: number;
    }) => stride.searchRoutes(a)),
  );

  server.registerTool(
    "get_route",
    {
      title: "Get GTFS route details",
      description: "Fetch full details for a specific gtfs_route_id, including parsed origin/destination and route type label.",
      inputSchema: {
        gtfs_route_id: positiveInt.describe("GTFS route ID from search_routes"),
      },
    },
    safe((a: { gtfs_route_id: number }) => stride.getRoute(a.gtfs_route_id)),
  );

  server.registerTool(
    "search_stops",
    {
      title: "Search GTFS stops",
      description:
        "Search Israeli public transit stops by 5-digit stop code (מק\"ט תחנה, printed on physical bus stop signs) or Hebrew city name for a date. Automatically normalizes city hyphens (e.g. 'תל אביב - יפו' -> 'תל אביב יפו') and deduplicates identical (code, lat, lon) records.",
      inputSchema: {
        code: positiveInt.optional().describe("5-digit MOT stop code (מק\"ט תחנה), e.g. 20740"),
        city: z.string().trim().min(1).max(100).optional().describe("Hebrew city name, e.g. 'תל אביב יפו', 'תל אביב - יפו', 'ירושלים', 'חדרה'"),
        date: isoDate,
        limit: z.number().int().min(1).max(200).optional().describe("Max stops to return (default 30)"),
      },
    },
    safe((a: { code?: number; city?: string; date?: string; limit?: number }) => stride.searchStops(a)),
  );

  server.registerTool(
    "get_stop",
    {
      title: "Get GTFS stop details",
      description: "Fetch full details (name, stop code, city, lat/lon) for a specific gtfs_stop_id.",
      inputSchema: {
        gtfs_stop_id: positiveInt.describe("GTFS stop ID from search_stops or get_ride_stops"),
      },
    },
    safe((a: { gtfs_stop_id: number }) => stride.getStop(a.gtfs_stop_id)),
  );

  server.registerTool(
    "get_route_rides",
    {
      title: "List scheduled GTFS rides for a route",
      description:
        "List scheduled GTFS rides (departures) for a route by gtfs_route_id, or by line_ref + operator_ref + date. Returns Israel-time formatted departures, trip durations, and a schedule summary (first/last departure, total trips, average headway in minutes).",
      inputSchema: {
        gtfs_route_id: positiveInt.optional().describe("GTFS route ID from search_routes"),
        line_ref: positiveInt.optional().describe("Line ref (use together with operator_ref and optional date)"),
        operator_ref: positiveInt.optional().describe("Operator ref (use together with line_ref)"),
        date: isoDate,
        limit: z.number().int().min(1).max(500).optional().describe("Max rides to return (default 100)"),
      },
    },
    safe((a: { gtfs_route_id?: number; line_ref?: number; operator_ref?: number; date?: string; limit?: number }) =>
      stride.getRouteRides(a),
    ),
  );

  server.registerTool(
    "get_ride_stops",
    {
      title: "Get ordered stop-by-stop ride itinerary",
      description:
        "Get the ordered stop-by-stop itinerary for a scheduled gtfs_ride_id, sorted by stop_sequence with stop names, 5-digit codes, cities, coordinates, and Israel-time arrival/departure times. Automatically derives the required arrival_time window from the ride if omitted.",
      inputSchema: {
        gtfs_ride_id: positiveInt.describe("GTFS ride ID from get_route_rides or get_route_reliability"),
        arrival_time_from: z.string().trim().min(10).max(40).optional().describe("Optional ISO-8601 lower bound for arrival_time"),
        arrival_time_to: z.string().trim().min(10).max(40).optional().describe("Optional ISO-8601 upper bound for arrival_time"),
        limit: z.number().int().min(1).max(300).optional().describe("Max stops to return (default 150)"),
      },
    },
    safe((a: { gtfs_ride_id: number; arrival_time_from?: string; arrival_time_to?: string; limit?: number }) =>
      stride.getRideStops(a),
    ),
  );

  server.registerTool(
    "get_route_reliability",
    {
      title: "Analyze route reliability & ghost buses",
      description:
        "Analyze planned vs. actual bus/train executions for a route (operator_ref + line_ref) over a date range via /rides_execution/list. Computes execution rate, ghost buses (missing rides where actual_start_time is null), on-time (-2 to +5 min) / late (> +5 min) / early (< -2 min) counts, avg/median/p90/max delay in minutes, and samples of worst-delayed and missing departures in Israel time.",
      inputSchema: {
        operator_ref: positiveInt.describe("Operator ref from list_operators or search_routes"),
        line_ref: positiveInt.describe("Line ref from search_routes"),
        date_from: isoDate,
        date_to: isoDate,
        limit: z.number().int().min(1).max(2000).optional().describe("Max ride executions to analyze (default 500)"),
      },
    },
    safe((a: { operator_ref: number; line_ref: number; date_from?: string; date_to?: string; limit?: number }) =>
      stride.getRouteReliability(a),
    ),
  );

  server.registerTool(
    "get_operator_performance",
    {
      title: "System-wide or grouped operator reliability scorecard",
      description:
        "Compute a system-wide or grouped transit reliability scorecard via /gtfs_rides_agg/group_by (by operator_ref, gtfs_route_date, gtfs_route_hour, or operator_ref,line_ref). Enriches operator_ref rows with Hebrew agency names, calculates execution_rate_pct and missing_rides, cleans JSON-encoded route name arrays, and sorts by volume or reliability.",
      inputSchema: {
        date_from: isoDate,
        date_to: isoDate,
        group_by: z
          .enum(["operator_ref", "gtfs_route_date", "gtfs_route_hour", "operator_ref,line_ref"])
          .optional()
          .describe("Grouping dimension (default 'operator_ref')"),
        sort_by: z.enum(["volume", "reliability"]).optional().describe("Sort order: 'volume' (planned rides desc, default) or 'reliability' (execution_rate_pct desc)"),
        exclude_hours_from: z.number().int().min(0).max(23).optional().describe("Optional start hour (0-23) to exclude from aggregation"),
        exclude_hours_to: z.number().int().min(0).max(23).optional().describe("Optional end hour (0-23) to exclude from aggregation"),
        limit: z.number().int().min(1).max(200).optional().describe("Max rows to return"),
      },
    },
    safe((a: {
      date_from?: string;
      date_to?: string;
      group_by?: "operator_ref" | "gtfs_route_date" | "gtfs_route_hour" | "operator_ref,line_ref";
      sort_by?: "volume" | "reliability";
      exclude_hours_from?: number;
      exclude_hours_to?: number;
      limit?: number;
    }) => stride.getOperatorPerformance(a)),
  );

  server.registerTool(
    "get_vehicle_locations",
    {
      title: "Query SIRI real-time GPS vehicle locations",
      description:
        "Query SIRI GPS vehicle location pings by line_ref, operator_ref, vehicle_ref, or a lat/lon bounding box within a bounded time window (defaults to the last 15 minutes). Returns coordinates, velocity (km/h), bearing, Israel timestamps, and summary stats (unique vehicles, moving vehicles, avg/max speed).",
      inputSchema: {
        line_ref: positiveInt.optional().describe("Filter by SIRI line_ref"),
        operator_ref: positiveInt.optional().describe("Filter by SIRI operator_ref"),
        vehicle_ref: z.string().trim().min(1).max(40).optional().describe("Filter by vehicle ID / license number"),
        lat_min: z.number().min(29).max(34).optional().describe("Bounding box min latitude (Israel ~29.4–33.4)"),
        lat_max: z.number().min(29).max(34).optional().describe("Bounding box max latitude"),
        lon_min: z.number().min(34).max(36).optional().describe("Bounding box min longitude (Israel ~34.2–35.9)"),
        lon_max: z.number().min(34).max(36).optional().describe("Bounding box max longitude"),
        recorded_at_time_from: z.string().trim().min(10).max(40).optional().describe("ISO-8601 start timestamp (default: window_minutes before recorded_at_time_to)"),
        recorded_at_time_to: z.string().trim().min(10).max(40).optional().describe("ISO-8601 end timestamp (default: now)"),
        window_minutes: z.number().int().min(1).max(120).optional().describe("Time window in minutes when recorded_at_time_from is omitted (default 15, max 120)"),
        limit: z.number().int().min(1).max(300).optional().describe("Max GPS pings to return (default 50)"),
      },
    },
    safe((a: {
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
    }) => stride.getVehicleLocations(a)),
  );

  server.registerTool(
    "find_nearby_stops",
    {
      title: "Find nearby transit stops",
      description:
        "Find Israeli public transit stops near a coordinate (lat, lon) within radius_m (default 500, 50–2000) for a date. Scans the day's GTFS stops, pre-filters by a lat/lon bounding box, deduplicates identical (code, lat, lon) records, keeps only stops whose exact Haversine distance is <= radius_m, and returns them nearest-first with distance_m and estimated walk_minutes (80 m/min). Use the returned code with get_stop_schedule.",
      inputSchema: {
        lat: z.number().min(29).max(34).describe("Latitude (WGS84), Israel ~29.4–33.4, e.g. 32.082918 for Tel Aviv Savidor"),
        lon: z.number().min(34).max(36.2).describe("Longitude (WGS84), Israel ~34.2–35.9, e.g. 34.795635 for Tel Aviv Savidor"),
        radius_m: z.number().min(50).max(2000).optional().describe("Search radius in meters (default 500, min 50, max 2000)"),
        date: isoDate,
        limit: z.number().int().min(1).max(50).optional().describe("Max stops to return (default 20, max 50)"),
      },
    },
    safe((a: { lat: number; lon: number; radius_m?: number; date?: string; limit?: number }) => stride.findNearbyStops(a)),
  );

  server.registerTool(
    "get_stop_schedule",
    {
      title: "Get scheduled departures at a stop",
      description:
        "List scheduled GTFS departures at a stop, identified by its 5-digit stop code or a gtfs_stop_id, within a bounded Israel-time window on a date: from_time (HH:MM, default 06:00) until to_time (HH:MM) or for a number of hours (default 2, max 6). Covers every gtfs_stop_id sharing the stop code, enriches each departure with line number, operator, direction, origin/destination and Israel-time arrival/departure, excludes drop-off-only visits (pickup_type=1) unless include_drop_off_only is true, and summarizes departures per line.",
      inputSchema: {
        code: positiveInt.optional().describe("5-digit MOT stop code (מק\"ט תחנה), e.g. 20740"),
        gtfs_stop_id: positiveInt.optional().describe("GTFS stop ID from search_stops, get_stop, or find_nearby_stops (resolved to its stop code)"),
        date: isoDate,
        from_time: z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM (24h)").optional().describe("Window start, Israel time HH:MM (default 06:00)"),
        to_time: z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM (24h)").optional().describe("Window end, Israel time HH:MM (a value <= from_time means the next day). Mutually exclusive with hours"),
        hours: z.number().positive().max(6).optional().describe("Window length in hours from from_time (default 2, max 6)"),
        include_drop_off_only: z.boolean().optional().describe("Include visits where passengers cannot board (pickup_type=1, e.g. terminal arrivals). Default false"),
        limit: z.number().int().min(1).max(500).optional().describe("Max departures to return (default 100)"),
      },
    },
    safe((a: {
      code?: number;
      gtfs_stop_id?: number;
      date?: string;
      from_time?: string;
      to_time?: string;
      hours?: number;
      include_drop_off_only?: boolean;
      limit?: number;
    }) => stride.getStopSchedule(a)),
  );

  server.registerTool(
    "find_direct_trips",
    {
      title: "Find direct trips between two stops",
      description:
        "Find direct (no-transfer) scheduled rides from one stop to another, by 5-digit stop codes, departing the origin inside a bounded Israel-time window on a date (from_time default 06:00, to_time or hours default 2, max 6). Joins the day's GTFS stop visits on ride id and stop_sequence so only rides that reach to_code after from_code count, skips visits where boarding (pickup_type=1) or alighting (drop_off_type=1) is not allowed, and drops rides longer than max_travel_minutes (default 180). Returns trips sorted by departure with Israel-time departure/arrival, travel_minutes and stops_travelled, the fastest trip, a per-line summary (trips, first/last departure, min/median travel time), and counts of rides excluded for boarding, alighting or opposite direction. Find stop codes with search_stops or find_nearby_stops.",
      inputSchema: {
        from_code: positiveInt.describe("Origin 5-digit MOT stop code (מק\"ט תחנה), e.g. 20740 for Tel Aviv Savidor platforms B"),
        to_code: positiveInt.describe("Destination 5-digit MOT stop code, e.g. 640 for Hemed interchange"),
        date: isoDate,
        from_time: z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM (24h)").optional().describe("Earliest departure from the origin, Israel time HH:MM (default 06:00)"),
        to_time: z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM (24h)").optional().describe("Latest departure from the origin, Israel time HH:MM (a value <= from_time means the next day). Mutually exclusive with hours"),
        hours: z.number().positive().max(6).optional().describe("Departure window length in hours from from_time (default 2, max 6)"),
        max_travel_minutes: z.number().int().min(10).max(360).optional().describe("Ignore rides that take longer than this (default 180, 10–360)"),
        limit: z.number().int().min(1).max(200).optional().describe("Max trips to return (default 50, max 200)"),
      },
    },
    safe((a: {
      from_code: number;
      to_code: number;
      date?: string;
      from_time?: string;
      to_time?: string;
      hours?: number;
      max_travel_minutes?: number;
      limit?: number;
    }) => stride.findDirectTrips(a)),
  );

  // 2 MCP Resources
  server.registerResource(
    "operators",
    "transit://operators",
    {
      title: "Israeli Public Transit Operators",
      description: "Active Israeli public transit operators with operator_ref IDs and Hebrew/English names.",
      mimeType: "application/json",
    },
    async (uri) => resource(uri, await stride.listOperators()),
  );

  server.registerResource(
    "reliability-yesterday",
    "transit://reliability/yesterday",
    {
      title: "Yesterday's Operator Reliability Scorecard",
      description: "Yesterday's system-wide Israeli public transit reliability scorecard grouped by operator (Asia/Jerusalem date).",
      mimeType: "application/json",
    },
    async (uri) => resource(uri, await stride.getOperatorPerformance({ group_by: "operator_ref" })),
  );

  return server;
}
