import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  collectFleetLoadPlates,
  mergeVehicleRoutePayloads,
  plateNorm,
  resolveBusSelectValue,
  resolveDriverSelectValue,
} from './fleetPlaybackFilters.js';

test('plateNorm folds spaces and case', () => {
  assert.equal(plateNorm(' ee x 5670 '), 'EEX5670');
});

test('resolveBusSelectValue matches plate when id empty', () => {
  const buses = [
    { id: 'uuid-1', plate: 'EEX5670' },
    { id: 'uuid-2', plate: 'ABC1234' },
  ];
  assert.equal(resolveBusSelectValue('', 'EEX5670', buses), 'uuid-1');
  assert.equal(resolveBusSelectValue('uuid-2', '', buses), 'uuid-2');
  assert.equal(resolveBusSelectValue('', '', buses), '');
});

test('resolveBusSelectValue does not falsely look like Όλα when plate set', () => {
  const buses = [{ id: 'uuid-1', plate: 'EEX5670' }];
  // Before the fix, value={vehicleId||vehicleCode} was 'EEX5670' which matched
  // no <option>, so the browser painted «Όλα τα λεωφορεία».
  assert.notEqual(resolveBusSelectValue('', 'EEX5670', buses), '');
  assert.equal(resolveBusSelectValue('', 'EEX5670', buses), 'uuid-1');
  // Unknown typed plate → bus menu stays on Όλα; plate input keeps the value.
  assert.equal(resolveBusSelectValue('', 'UNKNOWN1', buses), '');
});

test('resolveDriverSelectValue falls back to Όλοι when id missing from options', () => {
  const drivers = [{ id: 'drv-1', name: 'Δαφνής', plate: 'EEX5670' }];
  assert.equal(resolveDriverSelectValue('drv-1', drivers), 'drv-1');
  assert.equal(resolveDriverSelectValue('ghost', drivers), '');
  assert.equal(resolveDriverSelectValue('', drivers), '');
});

test('collectFleetLoadPlates prefers explicit plate then fleet catalog', () => {
  assert.deepEqual(
    collectFleetLoadPlates({
      vehicleCode: 'EEX5670',
      busOptions: [{ id: '1', plate: 'ABC' }],
    }),
    ['EEX5670'],
  );

  assert.deepEqual(
    collectFleetLoadPlates({
      busOptions: [
        { id: '1', plate: 'EEX5670' },
        { id: '2', plate: 'ABC1234' },
        { id: '3', plate: 'EEX5670' },
      ],
      driverOptions: [{ id: 'd1', plate: 'ZZZ9999' }],
    }),
    ['EEX5670', 'ABC1234', 'ZZZ9999'],
  );
});

test('collectFleetLoadPlates supports Όλοι οδηγοί with empty plate via live fleet', () => {
  const plates = collectFleetLoadPlates({
    vehicleCode: '',
    vehicleId: '',
    busOptions: [],
    driverOptions: [{ id: 'd1', name: 'Δαφνής Αχιλλέας · EEX5670', plate: 'EEX5670' }],
    liveVehicles: [{ plate: 'EEX5670' }],
  });
  assert.deepEqual(plates, ['EEX5670']);
});

test('mergeVehicleRoutePayloads concatenates and sorts points', () => {
  const merged = mergeVehicleRoutePayloads([
    {
      vehicle_code: 'AAA',
      points: [{ lat: 1, lng: 1, recorded_at: '2026-11-29T12:00:00Z' }],
      point_count: 1,
    },
    {
      vehicle_code: 'BBB',
      points: [
        { lat: 2, lng: 2, recorded_at: '2026-11-29T10:00:00Z' },
        { lat: 3, lng: 3, recorded_at: '2026-11-29T14:00:00Z' },
      ],
      point_count: 2,
      truncated: true,
    },
  ]);
  assert.equal(merged.point_count, 3);
  assert.equal(merged.truncated, true);
  assert.equal(merged.points[0].lat, 2);
  assert.equal(merged.points[2].lat, 3);
  assert.match(String(merged.vehicle_code), /AAA/);
  assert.match(String(merged.vehicle_code), /BBB/);
});
