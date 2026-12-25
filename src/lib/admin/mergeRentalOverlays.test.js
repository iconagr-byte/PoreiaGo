import assert from 'node:assert/strict';
import { mergeRentalOverlays, rentalFleetMapLabel } from './mergeRentalOverlays.js';

const vehicles = [
  { id: 'v1', bus_plate: 'ΡΕΝΤ-001', vehicle_code: 'ΡΕΝΤ-001', driver_name: 'Νίκος', speed: 40 },
];
const overlays = [
  {
    booking_id: 'b1',
    client_name: 'Μαρία',
    plate_number: 'ΡΕΝΤ-001',
    gps_device_id: 'dev-9',
    label: 'Ενοικίαση · Μαρία',
    model: 'Peugeot 208',
    category: 'COMPACT',
    photo_url: '/api/site/rental-photos/peugeot.jpg',
    photo_urls: ['/api/site/rental-photos/peugeot.jpg'],
  },
];
const out = mergeRentalOverlays(vehicles, overlays);
assert.equal(out[0].is_rental, true);
assert.equal(out[0].rental_client_name, 'Μαρία');
assert.equal(out[0].trip_title, 'Ενοικίαση · ΡΕΝΤ-001');
assert.equal(out[0].driver_name, 'Ενοικίαση · ΡΕΝΤ-001');
assert.equal(rentalFleetMapLabel({ gps_device_id: 'x1' }), 'Ενοικίαση · device x1');
assert.doesNotMatch(out[0].trip_title, /Μαρία/);
assert.equal(out[0].vehicle_model, 'Peugeot 208');
assert.equal(out[0].vehicle_category, 'COMPACT');
assert.equal(out[0].vehicle_image_url, '/api/site/rental-photos/peugeot.jpg');

// Overlay-only GPS match by device id (rent cars often share Teltonika IMEI field).
const byDevice = mergeRentalOverlays(
  [{ id: 'v2', gps_device_id: 'dev-9', bus_plate: 'EEX9999', speed: 0 }],
  overlays,
);
assert.equal(byDevice[0].is_rental, true);
assert.match(byDevice[0].trip_title, /Ενοικίαση/);

console.log('mergeRentalOverlays: OK');
