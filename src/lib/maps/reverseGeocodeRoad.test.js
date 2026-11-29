import assert from 'node:assert/strict';
import { pickRoadCode, pickRoadCodes, formatRoadLabel } from './reverseGeocodeRoad.js';

assert.equal(pickRoadCode('Α2;E90'), 'E90');
assert.deepEqual(pickRoadCodes('Α2;E90'), ['E90', 'Α2']);
assert.equal(pickRoadCode('E91'), 'E91');
assert.equal(pickRoadCode('Α2'), 'Α2');
assert.equal(pickRoadCode('A2;EO8'), 'A2');
assert.equal(pickRoadCode(''), null);

assert.equal(formatRoadLabel({ code: 'E91', name: 'Εγνατία' }), 'E91 · Εγνατία');
assert.equal(
  formatRoadLabel({ codes: ['E90', 'Α2'], name: 'Εγνατία Οδός' }),
  'E90 · Α2 · Εγνατία Οδός',
);
assert.equal(formatRoadLabel({ code: 'E91', name: '' }), 'E91');
assert.equal(formatRoadLabel({ code: '', name: 'Λεωφ. Κηφισίας' }), 'Λεωφ. Κηφισίας');
assert.equal(formatRoadLabel({}), null);

console.log('reverseGeocodeRoad.test.js: ok');
