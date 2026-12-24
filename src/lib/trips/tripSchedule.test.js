import { describe, expect, it } from 'vitest';
import { filterUpcomingTrips, isPastTrip } from './tripSchedule.js';

describe('public trip schedule', () => {
  const now = Date.parse('2026-12-24T12:00:00Z');

  it('hides trips whose departure instant is already past', () => {
    expect(
      isPastTrip({ departureTime: '2026-12-05T05:30:00.000Z' }, now),
    ).toBe(true);
    expect(
      isPastTrip({ departureTime: '2026-12-26T08:00:00Z' }, now),
    ).toBe(false);
  });

  it('keeps trips with no departure and filters mixed catalogs', () => {
    const rows = filterUpcomingTrips(
      [
        { id: 1, departureTime: '2026-12-05T05:30:00.000Z' },
        { id: 2, departureTime: '2026-12-26T08:00:00Z' },
        { id: 3 },
      ],
      now,
    );
    expect(rows.map((t) => t.id)).toEqual([2, 3]);
  });
});
