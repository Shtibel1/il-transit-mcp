import { formatIsraelTime, parseRouteLongName, percentile, round2, routeTypeLabel } from "./analytics.js";
import type { RawRideStop } from "./stride.js";

/** One direct (no-transfer) ride from an origin stop code to a destination stop code. */
export interface DirectTripItem {
  departure_time: string | null;
  departure_israel_time: string | null;
  arrival_time: string | null;
  arrival_israel_time: string | null;
  travel_minutes: number | null;
  /** Stops ridden, counted by stop_sequence (1 = the destination is the next stop). */
  stops_travelled: number;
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
  from_gtfs_stop_id: number;
  from_stop_sequence: number;
  to_gtfs_stop_id: number;
  to_stop_sequence: number;
}

export interface DirectTripLineSummary {
  route_short_name: string | null;
  operator_ref: number | null;
  agency_name: string | null;
  line_ref: number | null;
  route_direction: string | null;
  destination: string | null;
  trips: number;
  first_departure_israel_time: string | null;
  last_departure_israel_time: string | null;
  min_travel_minutes: number | null;
  median_travel_minutes: number | null;
}

export interface DirectTripJoin {
  trips: DirectTripItem[];
  lines: DirectTripLineSummary[];
  /** Rides that pass the origin then the destination but where boarding (pickup_type=1) or alighting (drop_off_type=1) is not allowed. */
  excluded_no_boarding: number;
  excluded_no_alighting: number;
  /** Rides that visit both stops but reach the destination first (opposite direction). */
  wrong_direction: number;
  /** Direct rides dropped because the trip takes longer than maxTravelMinutes. */
  excluded_too_long: number;
}

function eventMs(time: string | null | undefined): number {
  const ms = Date.parse(time ?? "");
  return Number.isNaN(ms) ? Number.NaN : ms;
}

/**
 * Join stop visits at an origin and a destination into direct trips.
 *
 * A ride qualifies when it visits the origin with a lower stop_sequence than the destination,
 * the origin departure falls inside [fromMs, toMs], passengers may board at the origin
 * (pickup_type != 1) and alight at the destination (drop_off_type != 1), and the ride takes no longer
 * than maxTravelMinutes when given. Loop rides that pass
 * a stop twice use the earliest qualifying origin visit and the first destination visit after it.
 */
export function joinDirectTrips(
  originVisits: readonly RawRideStop[],
  destinationVisits: readonly RawRideStop[],
  window: { fromMs: number; toMs: number; maxTravelMinutes?: number },
): DirectTripJoin {
  const destByRide = new Map<number, RawRideStop[]>();
  for (const d of destinationVisits) {
    const list = destByRide.get(d.gtfs_ride_id);
    if (list) list.push(d);
    else destByRide.set(d.gtfs_ride_id, [d]);
  }
  for (const list of destByRide.values()) list.sort((a, b) => a.stop_sequence - b.stop_sequence);

  const originByRide = new Map<number, RawRideStop[]>();
  for (const o of originVisits) {
    const t = eventMs(o.departure_time ?? o.arrival_time);
    if (Number.isNaN(t) || t < window.fromMs || t > window.toMs) continue;
    const list = originByRide.get(o.gtfs_ride_id);
    if (list) list.push(o);
    else originByRide.set(o.gtfs_ride_id, [o]);
  }

  const trips: DirectTripItem[] = [];
  let noBoarding = 0;
  let noAlighting = 0;
  let wrongDirection = 0;
  let tooLong = 0;
  for (const [rideId, origins] of originByRide) {
    const dests = destByRide.get(rideId);
    if (!dests) continue;
    origins.sort((a, b) => a.stop_sequence - b.stop_sequence);
    let trip: DirectTripItem | null = null;
    let sawForward = false;
    let blockedBoarding = false;
    let blockedAlighting = false;
    for (const o of origins) {
      const forward = dests.filter((d) => d.stop_sequence > o.stop_sequence);
      if (forward.length === 0) continue;
      sawForward = true;
      if (o.pickup_type === 1) {
        blockedBoarding = true;
        continue;
      }
      const d = forward.find((x) => x.drop_off_type !== 1);
      if (!d) {
        blockedAlighting = true;
        continue;
      }
      trip = buildTrip(o, d);
      break;
    }
    if (trip && window.maxTravelMinutes !== undefined && trip.travel_minutes !== null && trip.travel_minutes > window.maxTravelMinutes) tooLong++;
    else if (trip) trips.push(trip);
    else if (!sawForward) wrongDirection++;
    else if (blockedBoarding) noBoarding++;
    else if (blockedAlighting) noAlighting++;
  }

  const depKey = (t: DirectTripItem) => eventMs(t.departure_time ?? t.arrival_time) || 0;
  trips.sort((a, b) => depKey(a) - depKey(b) || a.gtfs_ride_id - b.gtfs_ride_id);

  return {
    trips,
    lines: summarizeLines(trips),
    excluded_no_boarding: noBoarding,
    excluded_no_alighting: noAlighting,
    wrong_direction: wrongDirection,
    excluded_too_long: tooLong,
  };
}

function buildTrip(o: RawRideStop, d: RawRideStop): DirectTripItem {
  const dep = o.departure_time ?? o.arrival_time;
  const arr = d.arrival_time ?? d.departure_time;
  const depMs = eventMs(dep);
  const arrMs = eventMs(arr);
  const travel = Number.isNaN(depMs) || Number.isNaN(arrMs) ? null : round2((arrMs - depMs) / 60_000);
  const parsed = parseRouteLongName(o.gtfs_route__route_long_name);
  return {
    departure_time: dep,
    departure_israel_time: formatIsraelTime(dep),
    arrival_time: arr,
    arrival_israel_time: formatIsraelTime(arr),
    travel_minutes: travel,
    stops_travelled: d.stop_sequence - o.stop_sequence,
    route_short_name: o.gtfs_route__route_short_name ?? null,
    operator_ref: o.gtfs_route__operator_ref ?? null,
    agency_name: o.gtfs_route__agency_name ?? null,
    line_ref: o.gtfs_route__line_ref ?? null,
    route_direction: o.gtfs_route__route_direction ?? null,
    origin: parsed.origin,
    destination: parsed.destination,
    route_type_label: routeTypeLabel(o.gtfs_route__route_type),
    gtfs_ride_id: o.gtfs_ride_id,
    gtfs_route_id: o.gtfs_ride__gtfs_route_id ?? null,
    from_gtfs_stop_id: o.gtfs_stop_id,
    from_stop_sequence: o.stop_sequence,
    to_gtfs_stop_id: d.gtfs_stop_id,
    to_stop_sequence: d.stop_sequence,
  };
}

function summarizeLines(trips: readonly DirectTripItem[]): DirectTripLineSummary[] {
  const groups = new Map<string, DirectTripItem[]>();
  for (const t of trips) {
    const k = `${t.operator_ref}:${t.line_ref}:${t.route_direction ?? ""}`;
    const list = groups.get(k);
    if (list) list.push(t);
    else groups.set(k, [t]);
  }
  const out: DirectTripLineSummary[] = [];
  for (const list of groups.values()) {
    const first = list[0]!;
    const travel = list
      .map((t) => t.travel_minutes)
      .filter((m): m is number => m !== null)
      .sort((a, b) => a - b);
    out.push({
      route_short_name: first.route_short_name,
      operator_ref: first.operator_ref,
      agency_name: first.agency_name,
      line_ref: first.line_ref,
      route_direction: first.route_direction,
      destination: first.destination,
      trips: list.length,
      first_departure_israel_time: first.departure_israel_time,
      last_departure_israel_time: list[list.length - 1]!.departure_israel_time,
      min_travel_minutes: travel[0] ?? null,
      median_travel_minutes: percentile(travel, 50),
    });
  }
  return out.sort((a, b) => b.trips - a.trips || (a.min_travel_minutes ?? Infinity) - (b.min_travel_minutes ?? Infinity));
}
