import assert from 'node:assert/strict';
import {
  fleetTelemetryIndicators,
  formatPreciseCoords,
  formatUpdatedAgo,
  resolveEngineRunning,
  resolveFleetVehiclePhotoUrl,
  resolveGpsAccuracyM,
} from './fleetVehicleDetails.js';

assert.equal(
  resolveEngineRunning({ speed: 87, engine_status: 'off' }),
  true,
  'moving bus ⇒ engine ON even when ignition says off',
);
assert.equal(
  resolveEngineRunning({ speed: 0, engine_status: 'off' }),
  false,
  'stationary keeps OFF',
);

const chips = fleetTelemetryIndicators(
  { speed: 87, heading: 71, altitude_m: 641, satellites: 19, engine_status: 'off' },
  { includeMotion: false },
);
assert.deepEqual(chips.map((c) => c.key), ['engine', 'altitude', 'sats', 'accuracy']);
assert.equal(chips.find((c) => c.key === 'engine')?.value, 'ON');
assert.equal(chips.find((c) => c.key === 'accuracy')?.value, '~±5 m');

assert.deepEqual(resolveGpsAccuracyM({ accuracy_m: 4.2 }), {
  meters: 4.2,
  estimated: false,
});
assert.equal(formatPreciseCoords({ lat: 38.1234567, lng: 23.7654321 }), '38.123457, 23.765432');
assert.equal(formatUpdatedAgo(new Date().toISOString()), 'live');
assert.equal(
  resolveFleetVehiclePhotoUrl({
    rental_overlay: { photo_url: '/api/site/rental-photos/car.jpg' },
  }),
  '/api/site/rental-photos/car.jpg',
);

console.log('fleetVehicleDetails.test.js ok');
