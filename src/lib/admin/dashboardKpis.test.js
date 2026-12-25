import { describe, expect, it } from 'vitest';
import { computeDashboardKpis } from './dashboardKpis.js';

describe('dashboard KPIs', () => {
  it('returns empty fleet placeholders without mock numbers', () => {
    const empty = computeDashboardKpis({ bookings: [], trips: [], fleetVehicles: [] });
    expect(empty.fleetStatus).toBe('—');
    expect(empty.activeBookings).toBe(0);
    expect(empty.fleetTotal).toBe(0);
    expect(empty.bookingCount).toBe(0);
  });

  it('counts active fleet vehicles from service status', () => {
    const withFleet = computeDashboardKpis({
      bookings: [],
      trips: [],
      fleetVehicles: [
        { id: '1', service_status: 'OK', plate_number: 'AAA-1111' },
        { id: '2', service_status: 'Warning', plate_number: 'BBB-2222' },
        { id: '3', service_status: 'Urgent', plate_number: 'CCC-3333' },
      ],
    });
    expect(withFleet.fleetStatus).toBe('2/3 Ενεργά');
    expect(withFleet.fleetActive).toBe(2);
    expect(withFleet.fleetTotal).toBe(3);
  });
});
