import { describe, expect, it } from 'vitest';
import { generateSeatMap } from './generateSeatMap.js';

describe('generateSeatMap', () => {
  it('caps Luxury Coach maps to trip.totalSeats so cards and picker match', () => {
    const map = generateSeatMap({
      id: 91001,
      vehicleType: 'Luxury Coach',
      totalSeats: 30,
    });
    expect(map.seats).toHaveLength(30);
    expect(map.availableCount).toBe(30);
  });

  it('subtracts occupied seats from the capped map', () => {
    const map = generateSeatMap(
      { id: 91001, vehicleType: 'Luxury Coach', totalSeats: 30 },
      { occupiedSeats: ['1A', '1B'] },
    );
    expect(map.availableCount).toBe(28);
  });
});
