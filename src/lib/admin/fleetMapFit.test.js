import assert from 'node:assert/strict';
import { resolveFleetFitMaxZoom, resolveFleetFitPadding } from './fleetMapFit.js';

assert.equal(resolveFleetFitMaxZoom(1), 18);
assert.equal(resolveFleetFitMaxZoom(0), 18);
assert.equal(resolveFleetFitMaxZoom(2), 16);
assert.equal(resolveFleetFitMaxZoom(4), 14.5);
assert.equal(resolveFleetFitMaxZoom(8), 13);
assert.equal(resolveFleetFitMaxZoom(12), 12);

assert.equal(resolveFleetFitPadding(1), 40);
assert.equal(resolveFleetFitPadding(3), 80);

console.log('fleetMapFit.test.js: ok');
