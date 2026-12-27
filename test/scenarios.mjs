// Shared scenarios for scripts/record-fixtures.mjs and Vitest tests.
// Every fixture is recorded from the live Open Bus Stride API so tests run 100% offline in CI.

export function fixtureKey(input, init = {}) {
  const url = typeof input === "string" ? new URL(input) : input instanceof URL ? input : new URL(input.url);
  const method = (init.method ?? "GET").toUpperCase();
  const params = [...url.searchParams.entries()].sort(([a], [b]) => a.localeCompare(b));
  const qs = params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
  return `${method} ${url.pathname}${qs ? `?${qs}` : ""}`;
}

export const SCENARIOS = {
  now: "2026-12-18T07:45:00.000Z",
  date: "2026-12-17",
  routeId: 10107713,
  lineRef: 7020,
  operatorRef: 3,
  stopId: 51218316,
  stopCode: 20740,
  rideId: 166729025,
  cases: [
    {
      name: "list_operators",
      run: (c) => c.listOperators({ date: "2026-12-17" }),
    },
    {
      name: "search_routes_480",
      run: (c) => c.searchRoutes({ route_short_name: "480", operator_ref: 3, date: "2026-12-17", limit: 10 }),
    },
    {
      name: "get_route_480",
      run: (c) => c.getRoute(10107713),
    },
    {
      name: "search_stops_by_code",
      run: (c) => c.searchStops({ code: 20740, date: "2026-12-17", limit: 10 }),
    },
    {
      name: "search_stops_by_city_hyphenated",
      run: (c) => c.searchStops({ city: "תל אביב - יפו", date: "2026-12-17", limit: 15 }),
    },
    {
      name: "get_stop_savidor",
      run: (c) => c.getStop(51218316),
    },
    {
      name: "get_route_rides_by_id",
      run: (c) => c.getRouteRides({ gtfs_route_id: 10107713, limit: 50 }),
    },
    {
      name: "get_route_rides_by_line_ref",
      run: (c) => c.getRouteRides({ line_ref: 7020, operator_ref: 3, date: "2026-12-17", limit: 20 }),
    },
    {
      name: "get_ride_stops_auto_window",
      run: (c) => c.getRideStops({ gtfs_ride_id: 166729025 }),
    },
    {
      name: "get_route_reliability_480",
      run: (c) => c.getRouteReliability({ operator_ref: 3, line_ref: 7020, date_from: "2026-12-17", date_to: "2026-12-17" }),
    },
    {
      name: "get_operator_performance_by_operator",
      run: (c) => c.getOperatorPerformance({ date_from: "2026-12-17", date_to: "2026-12-17", group_by: "operator_ref" }),
    },
    {
      name: "get_operator_performance_by_hour",
      run: (c) => c.getOperatorPerformance({ date_from: "2026-12-17", date_to: "2026-12-17", group_by: "gtfs_route_hour" }),
    },
    {
      name: "get_vehicle_locations_dan",
      run: (c) =>
        c.getVehicleLocations({
          operator_ref: 5,
          recorded_at_time_from: "2026-12-18T07:30:00.000Z",
          recorded_at_time_to: "2026-12-18T07:45:00.000Z",
          limit: 25,
        }),
    },
    {
      name: "find_nearby_stops_savidor_500m",
      run: (c) => c.findNearbyStops({ lat: 32.082918, lon: 34.795635, radius_m: 500, date: "2026-12-17" }),
    },
    {
      name: "find_nearby_stops_jerusalem_center_300m",
      run: (c) => c.findNearbyStops({ lat: 31.816437, lon: 35.252741, radius_m: 300, date: "2026-12-17", limit: 10 }),
    },
    {
      name: "get_stop_schedule_by_code",
      run: (c) => c.getStopSchedule({ code: 20740, date: "2026-12-17", from_time: "07:00", to_time: "09:00" }),
    },
    {
      name: "get_stop_schedule_by_gtfs_stop_id",
      run: (c) => c.getStopSchedule({ gtfs_stop_id: 51218316, from_time: "07:00", hours: 2 }),
    },
    {
      name: "get_stop_schedule_default_window_include_drop_off_only",
      run: (c) => c.getStopSchedule({ code: 20740, include_drop_off_only: true }),
    },
    {
      name: "find_direct_trips_savidor_to_hemed",
      run: (c) => c.findDirectTrips({ from_code: 20740, to_code: 640, date: "2026-12-17", from_time: "07:00", to_time: "09:00" }),
    },
    {
      name: "find_direct_trips_hemed_to_savidor_reverse",
      run: (c) => c.findDirectTrips({ from_code: 640, to_code: 20740, date: "2026-12-17", from_time: "07:00", to_time: "09:00" }),
    },
    {
      name: "find_direct_trips_savidor_to_kibbutz_galuyot_no_alighting",
      run: (c) => c.findDirectTrips({ from_code: 20740, to_code: 25069, date: "2026-12-17", from_time: "07:00", to_time: "09:00" }),
    },
  ],
};
