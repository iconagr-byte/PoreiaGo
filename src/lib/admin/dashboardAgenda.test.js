import { describe, expect, it } from 'vitest';
import {
  bookingDisplayAmount,
  bookingStatusTone,
  dashboardGreeting,
  listDashboardAgenda,
  listRecentBookings,
  listTodayDepartures,
  listUpcomingDepartures,
} from './dashboardAgenda.js';

const now = new Date('2026-12-25T10:00:00.000Z');

const trips = [
  { id: 1, title: 'Μετέωρα', departureTime: '2026-12-25T08:00:00.000Z' },
  { id: 2, title: 'Δελφοί', departureTime: '2026-12-25T14:30:00.000Z' },
  { id: 3, title: 'Ναύπλιο', departureTime: '2026-12-27T09:00:00.000Z' },
  { id: 4, title: 'Χωρίς ώρα' },
];

describe('dashboard agenda', () => {
  it('lists today departures in clock order', () => {
    expect(listTodayDepartures(trips, now).map((t) => t.id)).toEqual([1, 2]);
  });

  it('lists upcoming departures from today onward', () => {
    expect(listUpcomingDepartures(trips, { now, limit: 2 }).map((t) => t.id)).toEqual([1, 2]);
  });

  it('prefers today agenda and falls back to upcoming trips', () => {
    const today = listDashboardAgenda(trips, { now, limit: 6 });
    expect(today.mode).toBe('today');
    expect(today.trips).toHaveLength(2);

    const upcoming = listDashboardAgenda(
      [{ id: 9, title: 'Αύριο', departureTime: '2026-12-26T07:00:00.000Z' }],
      { now, limit: 6 },
    );
    expect(upcoming.mode).toBe('upcoming');
    expect(upcoming.trips[0].id).toBe(9);
  });

  it('uses real booking amounts and status tones', () => {
    expect(bookingDisplayAmount({ price: 90 })).toBe(90);
    expect(bookingDisplayAmount({ seats: ['1A', '1B'] })).toBe(90);
    expect(bookingStatusTone('Επιβεβαιωμένη')).toBe('ok');
    expect(bookingStatusTone('Εκκρεμεί')).toBe('warn');
  });

  it('sorts recent bookings by date', () => {
    const recent = listRecentBookings(
      [
        { id: 'B-1', date: '2026-12-20' },
        { id: 'B-2', date: '2026-12-24' },
      ],
      1,
    );
    expect(recent[0].id).toBe('B-2');
  });

  it('greets by local hour', () => {
    expect(dashboardGreeting(new Date('2026-12-25T08:00:00'))).toBe('Καλημέρα');
    expect(dashboardGreeting(new Date('2026-12-25T18:00:00'))).toBe('Καλησπέρα');
  });
});
