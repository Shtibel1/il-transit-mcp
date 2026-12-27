<div align="center">

# 🚌 il-transit-mcp

[![CI](https://github.com/Shtibel1/il-transit-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/Shtibel1/il-transit-mcp/actions/workflows/ci.yml)
[![version](https://img.shields.io/github/package-json/v/Shtibel1/il-transit-mcp?color=0ea5e9)](package.json)
[![license](https://img.shields.io/github/license/Shtibel1/il-transit-mcp?color=34d399)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
[![MCP](https://img.shields.io/badge/Model_Context_Protocol-server-4f46e5)](https://modelcontextprotocol.io)
![Data](https://img.shields.io/badge/data-Open_Bus_Stride-0284c7)

**Israeli public transit for any MCP client: search GTFS routes, stops, and schedules, find nearby stops, list departures at a stop, query real-time SIRI GPS vehicle locations, and analyze planned-vs-actual bus reliability, delays, and ghost buses — powered by the public Open Bus Stride API.**

</div>

<p align="center"><a href="#quick-start">Quick start</a> · <a href="#tools">Tools</a> · <a href="#resources">Resources</a> · <a href="#example-prompts">Example prompts</a> · <a href="#israeli-gtfssiri-notes">Israeli GTFS/SIRI notes</a> · <a href="#development">Development</a></p>

A [Model Context Protocol](https://modelcontextprotocol.io) server backed by the [Hasadna Open Bus Stride API](https://open-bus-stride-api.hasadna.org.il) (`open-bus-stride-api.hasadna.org.il`) — free, open Israeli Ministry of Transportation GTFS and SIRI telemetry with **no API key required**.

It turns Stride's date-partitioned GTFS tables, raw SIRI GPS pings, and execution logs into clean, Israel-time (`Asia/Jerusalem`) analytics for AI agents: bilingual operator lookup, parsed Hebrew origin/destination routes, hyphen-normalized city stop search, scheduled headway summaries, stop-by-stop itineraries, delay percentiles (`avg`, `median`, `p90`, `max`), ghost-bus detection, and national operator scorecards.

Part of a family of Israeli MCP servers: [sefaria-mcp](https://github.com/Shtibel1/sefaria-mcp), [knesset-mcp](https://github.com/Shtibel1/knesset-mcp), [cbs-mcp](https://github.com/Shtibel1/cbs-mcp), [boi-mcp](https://github.com/Shtibel1/boi-mcp), [il-opendata-mcp](https://github.com/Shtibel1/il-opendata-mcp), and [hebrew-il-mcp](https://github.com/Shtibel1/hebrew-il-mcp).

## Quick start

### Claude Desktop / Cursor (stdio)

Run directly with `npx` (Node.js ≥ 20):

```json
{
  "mcpServers": {
    "il-transit": {
      "command": "npx",
      "args": ["-y", "github:Shtibel1/il-transit-mcp"]
    }
  }
}
```

Or after cloning and building locally (`npm ci && npm run build`):

```json
{
  "mcpServers": {
    "il-transit": {
      "command": "node",
      "args": ["/path/to/il-transit-mcp/dist/cli.js"]
    }
  }
}
```

### Streamable HTTP

Stateless Streamable HTTP server exposing `POST /mcp` and `GET /healthz`:

```bash
node dist/cli.js --http --port 3000 --host 127.0.0.1 --allowed-origin https://app.example
```

Environment variables `PORT`, `HOST`, `ALLOWED_ORIGINS` (comma-separated), and `IL_TRANSIT_CACHE_TTL` (seconds, default `300`, `0` disables caching) are supported when CLI flags are omitted. Requests carrying an `Origin` header not listed in `ALLOWED_ORIGINS` are rejected with `403` (DNS-rebinding protection).

### Docker

The image runs as non-root `USER node` and serves Streamable HTTP on port `3000`:

```bash
docker build -t il-transit-mcp .
docker run --rm -p 3000:3000 -e ALLOWED_ORIGINS=https://app.example il-transit-mcp
curl -fsS http://127.0.0.1:3000/healthz
```

## Tools

| Tool | Description |
| --- | --- |
| `list_operators` | List Israeli transit operators (Egged, Dan, Israel Railways, Kavim, Metropoline, Electra Afikim, Cfir, Dankal, etc.) with optional `date` and Hebrew/English `query` filter. |
| `search_routes` | Search GTFS routes by `route_short_name`, `operator_ref`, `agency_name`, `route_long_name_contains`, `route_mkt`, `direction`, and `date`. Parses `origin`/`destination` around `<->`, maps GTFS `route_type` labels, and deduplicates by `(line_ref, operator_ref, route_direction)`. |
| `get_route` | Fetch full details for a `gtfs_route_id` with parsed `origin`/`destination` and `route_type_label`. |
| `search_stops` | Search stops by 5-digit MOT stop code (`מק"ט תחנה`) or Hebrew `city` (automatically normalizing hyphens like `תל אביב - יפו` → `תל אביב יפו`), deduplicating identical `(code, lat, lon)` entries. |
| `get_stop` | Fetch full details (name, stop code, city, lat/lon) for a `gtfs_stop_id`. |
| `find_nearby_stops` | Find stops near (`lat`, `lon`) within `radius_m` (default 500, 50–2000) for a `date`, optional `limit` (default 20, max 50). Pre-filters by bounding box, deduplicates identical `(code, lat, lon)` records, applies an exact Haversine filter, and returns stops nearest-first with `distance_m` and `walk_minutes` (80 m/min). |
| `get_route_rides` | List scheduled GTFS rides for a route (`gtfs_route_id` or `line_ref` + `operator_ref` + `date`) with Israel-time formatting, trip duration, and schedule summary (first/last departure, total trips, average headway in minutes). |
| `get_stop_schedule` | Scheduled departures at a stop (`code` or `gtfs_stop_id`) in a bounded Israel-time window: `date`, `from_time` (HH:MM, default 06:00), `to_time` or `hours` (default 2, max 6). Covers all `gtfs_stop_id`s sharing the stop code, enriches each departure with line, operator, direction, origin/destination and Israel-time arrival/departure, skips drop-off-only visits unless `include_drop_off_only`, and summarizes departures per line. |
| `find_direct_trips` | Direct (no-transfer) rides from `from_code` to `to_code` departing in a bounded Israel-time window (`date`, `from_time`, `to_time` or `hours`, max 6h). Joins the two stops' GTFS visits on ride id + `stop_sequence`, so only rides that reach the destination after the origin count; skips no-boarding (`pickup_type=1`) and no-alighting (`drop_off_type=1`) visits and rides longer than `max_travel_minutes` (default 180). Returns trips with departure/arrival, `travel_minutes`, `stops_travelled`, the `fastest` trip, a per-line summary (trips, first/last departure, min/median travel time) and why other rides were excluded. |
| `get_ride_stops` | Get the ordered stop-by-stop itinerary for a `gtfs_ride_id`, sorted by `stop_sequence`, with stop names, codes, cities, coordinates, and Israel-time arrivals. Automatically derives the required `arrival_time` window via `/gtfs_rides/get` if omitted. |
| `get_route_reliability` | Analyze planned vs. actual rides via `/rides_execution/list` for `(operator_ref, line_ref, date_from, date_to)`. Computes execution rate, ghost buses (`actual_start_time == null`), on-time (`-2` to `+5` min) / late (`> +5` min) / early (`< -2` min) counts, `avg`/`median`/`p90`/`max` delay in minutes, plus samples of worst-delayed and missing departures in Israel time. |
| `get_operator_performance` | System-wide or grouped reliability scorecard via `/gtfs_rides_agg/group_by` (`operator_ref`, `gtfs_route_date`, `gtfs_route_hour`, or `operator_ref,line_ref`), enriched with Hebrew operator names, `execution_rate_pct`, `missing_rides`, cleaned route name arrays, and sorting by `volume` or `reliability`. |
| `get_vehicle_locations` | Query SIRI real-time GPS vehicle locations by `line_ref`, `operator_ref`, `vehicle_ref`, or lat/lon bounding box within a bounded time window (default 15 min), returning coordinates, speed, bearing, and summary stats (`unique_vehicles`, `moving_vehicles`, `avg_speed_kmh`, `max_speed_kmh`). |

## Resources

| URI | Description |
| --- | --- |
| `transit://operators` | Active Israeli public transit operators with `operator_ref` IDs and Hebrew/English aliases. |
| `transit://reliability/yesterday` | Yesterday's system-wide Israeli public transit reliability scorecard grouped by operator (`Asia/Jerusalem` date). |

## Example prompts

- *"How reliable was Egged line 480 between Tel Aviv Savidor and Jerusalem yesterday? Were there any ghost buses or major delays?"*
- *"Compare yesterday's system-wide execution rates across all Israeli bus operators — who had the highest percentage of missing rides?"*
- *"Find bus stop 20740 in Tel Aviv and show the scheduled departures and stop-by-stop itinerary for the first morning ride on line 480."*
- *"Which bus stops are within a 5-minute walk of Tel Aviv Savidor Center? List the closest ones with walking times."*
- *"What buses leave from stop 20740 (Savidor platforms B) between 07:00 and 09:00, and which lines run most often?"*
- *"Which buses go directly from Savidor (stop 20740) to Hemed interchange (stop 640) between 07:00 and 09:00, and which one is fastest?"*
- *"Show live SIRI GPS vehicle locations for Dan (operator 5) in the last 15 minutes, including how many buses are currently moving and their average speed."*

## Israeli GTFS/SIRI notes

This server handles several Israeli GTFS / Open Bus Stride API quirks automatically:

1. **Date-partitioned GTFS tables**: `/gtfs_agencies/list`, `/gtfs_routes/list`, and `/gtfs_stops/list` always receive explicit `date_from` and `date_to` parameters (defaulting to yesterday in `Asia/Jerusalem`) so queries stay fast and never time out.
2. **City hyphen normalization**: Israeli GTFS stores city names without hyphens (`"תל אביב יפו"`, not `"תל אביב - יפו"`). `search_stops` strips ASCII and Unicode hyphens before querying Stride.
3. **Israeli `route_long_name` format**: Routes are formatted as `"<origin><-><destination>-<dir><alt>"` (e.g. `"...<->ת. מרכזית ירושלים/הורדה-ירושלים-1#"`). `search_routes` and `get_route` parse `origin` and `destination` cleanly.
4. **Ghost buses**: In `/rides_execution/list`, `actual_start_time: null` marks a scheduled departure that never ran.
5. **JSON-encoded aggregate strings**: `/gtfs_rides_agg/group_by` can return `route_short_name` / `route_long_name` as JSON string arrays such as `'["480"]'` or `'["NaN"]'` — parsed and cleaned automatically.
6. **Mandatory `arrival_time` window**: `/gtfs_ride_stops/list` requires `arrival_time_from` / `arrival_time_to`. When omitted, `get_ride_stops` resolves the ride's `start_time`..`end_time` via `/gtfs_rides/get` and pads by ±30 minutes.
7. **No geo filter on `/gtfs_stops/list`**: Stride exposes no lat/lon parameters on `/gtfs_stops/list` (unknown parameters are silently ignored), and `limit` above 10,000 (including `limit=-1`) returns HTTP 500. `find_nearby_stops` therefore pages through the day's ~30k stops in 10,000-row pages, caches them for 24 hours, and filters locally.
8. **Stop codes span several `gtfs_stop_id`s**: the same 5-digit stop code can map to multiple `gtfs_stop_id` records on one day, so `get_stop_schedule` filters `/gtfs_ride_stops/list` by `gtfs_stop__code` rather than a single id. Windows are converted from `Asia/Jerusalem` wall-clock time (UTC+2 winter / UTC+3 summer) to UTC.
9. **Direct trips respect boarding rules**: intercity express lines often stop inside a city for boarding only (`drop_off_type=1`) and at the far end for alighting only (`pickup_type=1`). `find_direct_trips` checks both flags and the `stop_sequence` order, so Savidor → Kibbutz Galuyot on line 480 is reported as `excluded_no_alighting`, not as a 5-minute ride, and swapped stops are reported as `wrong_direction`.

## Development

```bash
npm ci
npm run typecheck
npm test        # 100% offline Vitest suite backed by recorded live Stride fixtures
npm run build
```

To refresh the recorded fixtures from the live Open Bus Stride API:

```bash
npm run record-fixtures
```

## License

[MIT](LICENSE) © 2026 Nadav Shtibel. Transit data provided by the [Open Bus Stride API](https://open-bus-stride-api.hasadna.org.il) (The Public Knowledge Workshop / Hasadna) using Israeli Ministry of Transportation open GTFS/SIRI feeds.
