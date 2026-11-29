import assert from 'node:assert/strict';
import {
  fleetTelemetryIndicators,
  resolveEngineRunning,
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
assert.deepEqual(chips.map((c) => c.key), ['engine', 'altitude', 'sats']);
assert.equal(chips.find((c) => c.key === 'engine')?.value, 'ON');

console.log('fleetVehicleDetails.test.js ok');
