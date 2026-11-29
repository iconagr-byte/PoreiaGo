import assert from 'node:assert/strict';
import {
  DR_MIN_KMH,
  expSmoothAlpha,
  isStationarySpeed,
  lerpAngleDeg,
  offsetLatLngByMotion,
  stepVehicleMotion,
} from './useAnimatedFleetVehicles.js';

// 1s at 90 km/h north ≈ 25 m → ~0.000225° latitude
const north = offsetLatLngByMotion(39.5, 20.9, 0, 90, 1, 1);
assert.ok(north.lat > 39.5);
assert.ok(Math.abs(north.lng - 20.9) < 1e-8);
assert.ok(Math.abs(north.lat - 39.5 - 25 / 111320) < 1e-7);

// East bound moves longitude
const east = offsetLatLngByMotion(39.5, 20.9, 90, 90, 1, 1);
assert.ok(east.lng > 20.9);
assert.ok(Math.abs(east.lat - 39.5) < 1e-8);

// Stationary / invalid → unchanged
const still = offsetLatLngByMotion(39.5, 20.9, 45, 0, 1, 1);
assert.equal(still.lat, 39.5);
assert.equal(still.lng, 20.9);

// Shortest-path heading blend (350 → 10 goes through 0, not 180)
const turned = lerpAngleDeg(350, 10, 0.5);
assert.ok(turned > 350 || turned < 10);
assert.ok(Math.abs(turned - 0) < 5 || turned > 355 || turned < 5);

assert.ok(expSmoothAlpha(0, 400) === 0);
assert.ok(expSmoothAlpha(400, 400) > 0.5 && expSmoothAlpha(400, 400) < 0.7);

// Dead reckon + soft attract: after a short step, pin moves forward (no freeze)
const stepped = stepVehicleMotion(
  {
    lat: 39.5,
    lng: 20.9,
    targetLat: 39.5,
    targetLng: 20.9,
    heading: 0,
    headingTarget: 0,
    speed: 72,
    speedTarget: 72,
    fixTick: 1000,
    lastTick: 1000,
  },
  1016,
);
assert.ok(stepped.lat > 39.5);
assert.ok(stepped.lastTick === 1016);

// New attract ahead: soft correction still continuous (no snap back)
const corrected = stepVehicleMotion(
  {
    ...stepped,
    targetLat: 39.5004,
    targetLng: 20.9,
    fixTick: 1016,
  },
  1032,
);
assert.ok(corrected.lat > stepped.lat);

// Parked GPS noise (6 km/h) must NOT dead-reckon / loop the pin
assert.ok(isStationarySpeed(6));
assert.ok(isStationarySpeed(DR_MIN_KMH - 0.1));
assert.equal(isStationarySpeed(DR_MIN_KMH), false);
const parkedNoise = offsetLatLngByMotion(39.5, 20.9, 0, 6, 1, 1);
assert.equal(parkedNoise.lat, 39.5);
assert.equal(parkedNoise.lng, 20.9);

const parkedStep = stepVehicleMotion(
  {
    lat: 39.5,
    lng: 20.9,
    targetLat: 39.5,
    targetLng: 20.9,
    heading: 0,
    headingTarget: 0,
    speed: 6,
    speedTarget: 6,
    fixTick: 1000,
    lastTick: 1000,
  },
  1100,
);
assert.equal(parkedStep.lat, 39.5);
assert.equal(parkedStep.lng, 20.9);
assert.ok(parkedStep.speed < 6);

console.log('useAnimatedFleetVehicles.test.js: ok');
