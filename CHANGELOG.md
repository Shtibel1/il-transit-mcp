# Changelog

All notable changes to `il-transit-mcp` will be documented in this file.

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
