# Changelog

All notable changes to `il-transit-mcp` will be documented in this file.

## [0.3.0] - 2026-12-27

### Added
- **`find_direct_trips`**: direct (no-transfer) scheduled rides between two stop codes in a bounded Israel-time departure window. Two `/gtfs_ride_stops/list` queries (origin window, destination window extended by `max_travel_minutes`) are joined on `gtfs_ride_id` with `stop_sequence` ordering. Boarding (`pickup_type=1`) and alighting (`drop_off_type=1`) restrictions are enforced, loop rides use the first valid origin/destination pair, and the result includes `travel_minutes`, `stops_travelled`, the fastest trip, a per-line summary (first/last departure, min/median travel time) and counts of rides excluded for boarding, alighting, direction or length, with a plain-language `note` when nothing matches.
- `joinDirectTrips` pure join helper and `DirectTripItem` / `DirectTripLineSummary` types exported from the package entry point.
- Recorded live Stride fixtures for Savidor → Hemed interchange, the reverse direction and an alighting-restricted stop; offline Vitest suite grows from 91 to 100 tests.

## [0.2.0] - 2026-12-19

### Added
- **`find_nearby_stops`**: geo-search for Israeli transit stops around (`lat`, `lon`) within `radius_m` (default 500, 50–2000), optional `date` and `limit` (default 20, max 50). Pages through the day's `/gtfs_stops/list` (10,000 rows per page, cached for 24h), pre-filters with a lat/lon bounding box, deduplicates identical (`code`, `lat`, `lon`) records, keeps stops whose exact Haversine distance is ≤ `radius_m`, and returns them nearest-first with `distance_m` and estimated `walk_minutes` (80 m/min).
- **`get_stop_schedule`**: scheduled GTFS departures at a stop by 5-digit `code` or `gtfs_stop_id` within a bounded Israel-time window (`date`, `from_time` default 06:00, `to_time` or `hours` default 2, max 6h). Queries `/gtfs_ride_stops/list` with `gtfs_stop__code` + `arrival_time_from/to`, which covers every GTFS stop id sharing the code and returns ride/route metadata inline. Excludes drop-off-only visits (`pickup_type=1`) unless `include_drop_off_only` is true, and adds a per-line departure summary.
- New geo/time helpers (`haversineMeters`, `boundingBox`, `israelLocalToUtc`, `resolveTimeWindow`) exported from the package entry point.
- Recorded live Stride fixtures for the new tools; offline Vitest suite grows from 70 to 91 tests.

## [0.1.0] - 2026-12-18

### Added
- **10 MCP tools** backed by the Open Bus Stride API (`https://open-bus-stride-api.hasadna.org.il`):
  - `list_operators` (with Hebrew & English alias search)
  - `search_routes` & `get_route` (with `<->` origin/destination parsing, GTFS route type labels, and deduplication)
  - `search_stops` & `get_stop` (with Israeli city hyphen normalization and coordinate deduplication)
  - `get_route_rides` (Israel-time schedule, duration, and average headway summary)
  - `get_ride_stops` (ordered stop-by-stop itinerary with automatic `arrival_time` window resolution)
  - `get_route_reliability` (planned vs. actual execution rate, ghost buses, early/on-time/late buckets, avg/median/p90/max delays)
  - `get_operator_performance` (system-wide or grouped reliability scorecard enriched with Hebrew agency names)
  - `get_vehicle_locations` (SIRI real-time GPS vehicle pings with speed & unique-vehicle summary stats)
- **2 MCP resources**: `transit://operators` and `transit://reliability/yesterday`.
- **Dual transports**: stdio (`il-transit-mcp`) and stateless Streamable HTTP (`--http`, `POST /mcp`, `GET /healthz`, `ALLOWED_ORIGINS` DNS-rebinding protection).
- **In-memory TTL cache** with in-flight promise deduplication and immediate error eviction.
- **Non-root multi-stage Dockerfile** (`USER node`) and GitHub Actions CI matrix (Node 20/22/24 + Docker smoke test).
- **70 offline Vitest tests** replaying recorded live Stride API fixtures.
