/**
 * Lightweight assertions for GPS session segmentation (no vitest required).
 */
import {
  segmentGpsSessions,
  summarizeRoutePoints,
  pathLengthKm,
  routeDayKey,
  formatRouteDayTitle,
  formatRouteDaySpan,
  groupSessionsByRouteDay,
} from './fleetVehicleHistory.js';

const continuous = [
  { lat: 38.1, lng: 23.7, recorded_at: '2026-03-25T08:00:00.000Z', speed_kmh: 40 },
  { lat: 38.11, lng: 23.71, recorded_at: '2026-03-25T08:05:00.000Z', speed_kmh: 50 },
  { lat: 38.12, lng: 23.72, recorded_at: '2026-03-25T08:10:00.000Z', speed_kmh: 45 },
];
const one = segmentGpsSessions(continuous, { activeWithinMs: 0 });
console.assert(one.length === 1, 'continuous → 1 session');
console.assert(one[0].maxSpeed === 50, 'max speed captured');

const gapped = [
  { lat: 38.1, lng: 23.7, recorded_at: '2026-03-25T08:00:00.000Z', speed_kmh: 30 },
  { lat: 38.11, lng: 23.71, recorded_at: '2026-03-25T08:10:00.000Z', speed_kmh: 35 },
  { lat: 38.2, lng: 23.8, recorded_at: '2026-03-25T08:55:00.000Z', speed_kmh: 20 },
  { lat: 38.21, lng: 23.81, recorded_at: '2026-03-25T09:00:00.000Z', speed_kmh: 25 },
];
const two = segmentGpsSessions(gapped, { gapMs: 20 * 60 * 1000, activeWithinMs: 0 });
console.assert(two.length === 2, 'gap → 2 sessions');
console.assert(two[0].enteredAt === '2026-03-25T08:00:00.000Z', 'enter time');
console.assert(two[0].exitedAt === '2026-03-25T08:10:00.000Z', 'exit time');

const summary = summarizeRoutePoints(continuous);
console.assert(summary.maxSpeed === 50, 'summary max');
console.assert(pathLengthKm(continuous) > 0, 'path length');

function localIso(y, m, d, h, min) {
  return new Date(y, m - 1, d, h, min, 0, 0).toISOString();
}

const sunday = localIso(2026, 12, 13, 4, 25);
const sundayLater = localIso(2026, 12, 13, 7, 10);
const monday = localIso(2026, 12, 14, 9, 0);
console.assert(routeDayKey(sunday) === '2026-12-13', 'local day key');
console.assert(routeDayKey(monday) === '2026-12-14', 'next local day');
const title = formatRouteDayTitle(sunday);
console.assert(/13/.test(title) && /δεκ/i.test(title), `day title has date: ${title}`);
console.assert(title.charAt(0) === title.charAt(0).toLocaleUpperCase('el-GR'), 'day title capitalized');

const grouped = groupSessionsByRouteDay([
  { id: 'a', index: 1, enteredAt: sundayLater },
  { id: 'b', index: 2, enteredAt: monday },
  { id: 'c', index: 3, enteredAt: sunday },
]);
console.assert(grouped.length === 2, 'two route days');
console.assert(grouped[0].dayKey === '2026-12-14', 'newest day first');
console.assert(grouped[1].sessions.map((s) => s.id).join(',') === 'c,a', 'day stays in departure order');
const span = formatRouteDaySpan(grouped);
console.assert(span.includes('–'), `span joins days: ${span}`);
console.assert(formatRouteDaySpan(grouped.slice(1)) === grouped[1].title, 'one day uses its title');

console.log('fleetVehicleHistory.sessions.test.js: ok');
