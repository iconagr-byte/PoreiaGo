import { describe, expect, it } from 'vitest';
import {
  resolveFleetVehicleKind,
  resolveFleetVehicleModel,
  resolveFleetVehiclePhotoUrl,
} from './fleetVehicleDetails.js';

describe('live fleet vehicle photos', () => {
  it('prefers rental overlay gallery photo over placeholders', () => {
    expect(
      resolveFleetVehiclePhotoUrl({
        vehicle_image_url: '/images/fleet-bus-neutral.png',
        rental_overlay: {
          photo_urls: ['/api/site/rental-photos/peugeot.jpg'],
        },
      }),
    ).toBe('/api/site/rental-photos/peugeot.jpg');
  });

  it('returns empty when only placeholder bus art exists', () => {
    expect(
      resolveFleetVehiclePhotoUrl({
        vehicle_image_url: '/images/fleet-bus-neutral.png',
      }),
    ).toBe('');
  });

  it('classifies rental vans and buses for silhouettes', () => {
    expect(resolveFleetVehicleKind({ is_rental: true, vehicle_category: 'VAN' })).toBe('VAN');
    expect(resolveFleetVehicleKind({ is_rental: true, vehicle_category: 'COMPACT' })).toBe('CAR');
    expect(resolveFleetVehicleKind({ vehicle_category: 'Luxury Coach' })).toBe('BUS');
  });

  it('reads model from overlay or live payload', () => {
    expect(resolveFleetVehicleModel({ rental_overlay: { model: 'Peugeot 208' } })).toBe(
      'Peugeot 208',
    );
    expect(resolveFleetVehicleModel({ vehicle_model: 'Mercedes Tourismo' })).toBe(
      'Mercedes Tourismo',
    );
  });
});
