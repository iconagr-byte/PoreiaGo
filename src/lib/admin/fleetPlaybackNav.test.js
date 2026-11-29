import {
  localDayRangeIso,
  resolvePlaybackDateRange,
  yesterdayIsoDate,
} from './fleetPlaybackNav.js';

function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'assert failed');
}

const y = yesterdayIsoDate(new Date('2026-11-29T12:00:00'));
assert(y === '2026-11-28', `yesterdayIsoDate got ${y}`);

const range = resolvePlaybackDateRange('yesterday');
assert(range.from && range.to, 'yesterday range missing bounds');
const from = new Date(range.from);
const to = new Date(range.to);
assert(Number.isFinite(from.getTime()) && Number.isFinite(to.getTime()), 'invalid dates');
assert(to > from, 'to must be after from');
// 8h pad → window wider than 24h (covers Athens/UTC skew for «Χθες»)
assert(to - from > 24 * 3600_000, 'expected pad beyond 24h');
assert(to - from < 48 * 3600_000, 'pad should stay under 48h');
const wide = resolvePlaybackDateRange('yesterday', '', { padHours: 18 });
assert(new Date(wide.to) - new Date(wide.from) > 40 * 3600_000, 'custom padHours');

const today = localDayRangeIso(new Date('2026-11-29T15:00:00+02:00'), { padHours: 0 });
assert(today.from && today.to, 'today range');

console.log('fleetPlaybackNav.test.js: ok');
