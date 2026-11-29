/**
 * Lightweight assertions for excursion GPS report (no vitest required).
 */
import {
  detectGpsStops,
  summarizeAltitude,
  buildExcursionReport,
  buildExcursionReportHtml,
  formatDurationMin,
} from './fleetExcursionReport.js';

const moving = [
  { lat: 38.1, lng: 23.7, recorded_at: '2026-06-01T08:00:00.000Z', speed_kmh: 40, altitude_m: 10 },
  { lat: 38.11, lng: 23.71, recorded_at: '2026-06-01T08:10:00.000Z', speed_kmh: 55, altitude_m: 40 },
  { lat: 38.12, lng: 23.72, recorded_at: '2026-06-01T08:20:00.000Z', speed_kmh: 95, altitude_m: 80 },
];

// Stop: 3 minutes idle in place
const withStop = [
  ...moving,
  { lat: 38.12, lng: 23.72, recorded_at: '2026-06-01T08:21:00.000Z', speed_kmh: 0, altitude_m: 80 },
  { lat: 38.1201, lng: 23.7201, recorded_at: '2026-06-01T08:22:00.000Z', speed_kmh: 1, altitude_m: 81 },
  { lat: 38.1202, lng: 23.7202, recorded_at: '2026-06-01T08:24:00.000Z', speed_kmh: 0, altitude_m: 82 },
  { lat: 38.13, lng: 23.73, recorded_at: '2026-06-01T08:30:00.000Z', speed_kmh: 45, altitude_m: 60 },
];

const stops = detectGpsStops(withStop);
console.assert(stops.length >= 1, 'detects at least one GPS stop');
console.assert(stops[0].dwellMin >= 1.5, 'stop dwell >= 1.5 min');

const alt = summarizeAltitude(withStop);
console.assert(alt.available === true, 'altitude available');
console.assert(alt.maxM >= alt.minM, 'max >= min altitude');
console.assert(alt.gainM > 0, 'elevation gain positive');

const report = buildExcursionReport(withStop, {
  plate: 'EEX5670',
  driverName: 'Νίκος',
  dateLabel: 'Δοκιμή',
});
console.assert(report.pointCount === withStop.length, 'point count');
console.assert(report.maxSpeedKmh === 95, 'max speed');
console.assert(report.movingAvgKmh > 0, 'moving avg');
console.assert(report.distanceKm > 0, 'distance');
console.assert(report.stopCount >= 1, 'stop count in report');
console.assert(report.meta.plate === 'EEX5670', 'meta plate');
console.assert(report.overspeedPct > 0, 'overspeed from 95 km/h segment');
console.assert(formatDurationMin(90) === '1ώ 30λ', 'duration format');
console.assert(formatDurationMin(12) === '12λ', 'short duration');

const empty = buildExcursionReport([]);
console.assert(empty.pointCount === 0, 'empty report');
console.assert(empty.stopCount === 0, 'no stops when empty');

const html = buildExcursionReportHtml(report, { autoPrint: true });
console.assert(html.includes('<!DOCTYPE html>'), 'html doctype');
console.assert(html.includes('EEX5670'), 'plate in html');
console.assert(html.includes('window.print'), 'auto-print boot');
console.assert(html.includes('Στάσεις που έκανε το λεωφορείο'), 'stops section');
console.assert(html.includes('Μέρος στάθμευσης'), 'stop place column');
console.assert(html.includes('hooks'), 'insight hooks section');
console.assert(html.includes('split-bar'), 'motion mix bar');
console.assert(html.includes('Κίνηση vs στάθμευση'), 'motion hook title');

const withPlace = {
  ...report,
  stops: report.stops.map((s) => ({
    ...s,
    placeLabel: 'Πλατεία Κεντρική',
    placeDetail: 'Καρπενήσι · Ευρυτανία',
    mapsUrl: 'https://www.openstreetmap.org/?mlat=38.12&mlon=23.72#map=17/38.12/23.72',
  })),
};
const htmlPlace = buildExcursionReportHtml(withPlace);
console.assert(htmlPlace.includes('Πλατεία Κεντρική'), 'place name in stop row');
console.assert(htmlPlace.includes('Χάρτης'), 'maps link in stop row');
console.assert(htmlPlace.includes('openstreetmap.org'), 'osm link');
console.assert(
  html.includes('arcgisonline.com') || html.includes('tile.openstreetmap.org'),
  'free map tiles without API key',
);
console.assert(!html.includes('basemaps.cartocdn.com'), 'no Carto API-key tiles');
console.assert(html.includes('map-stage'), 'map stage');
console.assert(html.includes('map-paper'), 'paper map backdrop');
console.assert(html.includes('chart-range'), 'chart min/max range');
console.assert(html.includes('Αργά'), 'speed legend');
console.assert(html.includes('linearGradient'), 'chart area fill');
console.assert(html.includes('χωρίς API key'), 'no-api-key badge');

const noAlt = buildExcursionReport([
  { lat: 38.1, lng: 23.7, recorded_at: '2026-06-01T08:00:00.000Z', speed_kmh: 40 },
  { lat: 38.11, lng: 23.71, recorded_at: '2026-06-01T08:10:00.000Z', speed_kmh: 55 },
  { lat: 38.12, lng: 23.72, recorded_at: '2026-06-01T08:20:00.000Z', speed_kmh: 60 },
]);
const htmlNoAlt = buildExcursionReportHtml(noAlt);
console.assert(htmlNoAlt.includes('Χωρίς δεδομένα υψομέτρου'), 'empty altitude hint');

let threw = false;
try {
  buildExcursionReportHtml(empty, { autoPrint: false });
} catch {
  threw = true;
}
console.assert(threw, 'empty html throws');

console.log('fleetExcursionReport.test.js: ok');
