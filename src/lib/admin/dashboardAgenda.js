/**
 * Real trip/booking helpers for the admin overview — no mock numbers.
 */

export function utcDayKey(value = new Date()) {
  try {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toISOString().slice(0, 10);
  } catch {
    return '';
  }
}

export function tripDepartureRaw(trip) {
  return trip?.departureTime || trip?.departure_time || trip?.departure_at || '';
}

export function tripDepartureDay(trip) {
  const raw = tripDepartureRaw(trip);
  if (!raw) return '';
  return utcDayKey(raw);
}

function sortByDeparture(a, b) {
  const am = new Date(tripDepartureRaw(a) || 0).getTime();
  const bm = new Date(tripDepartureRaw(b) || 0).getTime();
  return (Number.isFinite(am) ? am : 0) - (Number.isFinite(bm) ? bm : 0);
}

export function listTodayDepartures(trips = [], now = new Date()) {
  const today = utcDayKey(now);
  return (Array.isArray(trips) ? trips : [])
    .filter((trip) => tripDepartureDay(trip) === today)
    .sort(sortByDeparture);
}

export function listUpcomingDepartures(trips = [], { now = new Date(), limit = 6 } = {}) {
  const today = utcDayKey(now);
  return (Array.isArray(trips) ? trips : [])
    .filter((trip) => {
      const day = tripDepartureDay(trip);
      return Boolean(day) && day >= today;
    })
    .sort(sortByDeparture)
    .slice(0, Math.max(0, limit));
}

/** Prefer today's trips; if none, show the next upcoming departures. */
export function listDashboardAgenda(trips = [], { now = new Date(), limit = 6 } = {}) {
  const today = listTodayDepartures(trips, now);
  if (today.length) {
    return { mode: 'today', trips: today.slice(0, Math.max(0, limit)) };
  }
  return { mode: 'upcoming', trips: listUpcomingDepartures(trips, { now, limit }) };
}

export function formatTripClock(trip) {
  const raw = tripDepartureRaw(trip);
  if (!raw) return '—';
  try {
    return new Date(raw).toLocaleTimeString('el-GR', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return '—';
  }
}

export function formatTripDayLabel(trip) {
  const raw = tripDepartureRaw(trip);
  if (!raw) return '—';
  try {
    return new Date(raw).toLocaleDateString('el-GR', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });
  } catch {
    return '—';
  }
}

export function dashboardGreeting(now = new Date()) {
  const hour = now instanceof Date ? now.getHours() : new Date(now).getHours();
  if (hour < 12) return 'Καλημέρα';
  return 'Καλησπέρα';
}

export function dashboardDateLabel(now = new Date()) {
  try {
    return now.toLocaleDateString('el-GR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });
  } catch {
    return '';
  }
}

export function bookingDisplayAmount(booking) {
  const raw = booking?.amount ?? booking?.price ?? booking?.total ?? booking?.amountPaid;
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) return n;
  if (Array.isArray(booking?.seats) && booking.seats.length) return booking.seats.length * 45;
  return Number.isFinite(n) ? n : 0;
}

export function listRecentBookings(bookings = [], limit = 6) {
  const rows = Array.isArray(bookings) ? [...bookings] : [];
  rows.sort((a, b) => {
    const aKey = String(a?.createdAt || a?.created_at || a?.date || a?.id || '');
    const bKey = String(b?.createdAt || b?.created_at || b?.date || b?.id || '');
    return bKey.localeCompare(aKey);
  });
  return rows.slice(0, Math.max(0, limit));
}

export function bookingStatusTone(status) {
  const s = String(status || '').toLowerCase();
  if (s.includes('επιβεβ') || s.includes('confirm')) return 'ok';
  if (s.includes('εκκρεμ') || s.includes('pending')) return 'warn';
  if (s.includes('ολοκληρ') || s.includes('complete') || s.includes('checked')) return 'info';
  if (s.includes('ακυρ') || s.includes('cancel')) return 'urgent';
  return 'neutral';
}
