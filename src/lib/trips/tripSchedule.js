/**
 * Public storefront schedule helpers.
 * Compare departure instants (ISO timestamps), not local calendar dates,
 * so a trip that already left is hidden even across timezone offsets.
 */

export function tripDepartureMs(trip) {
  const raw = trip?.departureTime || trip?.departure_time || trip?.departure_at || '';
  if (!raw) return null;
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/** True when the trip has a departure in the past. Missing dates stay listed. */
export function isPastTrip(trip, now = Date.now()) {
  const ms = tripDepartureMs(trip);
  if (ms == null) return false;
  const current = now instanceof Date ? now.getTime() : Number(now);
  if (!Number.isFinite(current)) return false;
  return ms < current;
}

export function filterUpcomingTrips(trips, now = Date.now()) {
  return (Array.isArray(trips) ? trips : []).filter((trip) => !isPastTrip(trip, now));
}
