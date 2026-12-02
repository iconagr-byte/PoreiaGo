import {
  localDayRangeIso,
  parsePlaybackFilters,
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

const week = resolvePlaybackDateRange('7d');
assert(week.from && week.to, '7d range missing bounds');
// 7 calendar days + default 8h pad on each side → wider than 7*24h
assert(
  new Date(week.to) - new Date(week.from) > 7 * 24 * 3600_000,
  '7d should include pad beyond 7 strict days',
);

const parsed = parsePlaybackFilters(new URLSearchParams('date=7d&vehicle_code=EEX5670'));
assert(parsed.dateKey === '7d', 'parse dateKey');
assert(parsed.vehicleCode === 'EEX5670', 'parse vehicleCode');
assert(
  new Date(parsed.to) - new Date(parsed.from) > 7 * 24 * 3600_000,
  'parsePlaybackFilters 7d must use the same padded window',
);

const month = resolvePlaybackDateRange('30d');
assert(month.from && month.to, '30d range missing bounds');
assert(
  new Date(month.to) - new Date(month.from) > 30 * 24 * 3600_000,
  '30d should include pad beyond 30 strict days',
);

const allTime = resolvePlaybackDateRange('all');
assert(allTime.from === undefined && allTime.to === undefined, 'all = unbounded history');

console.log('fleetPlaybackNav.test.js: ok');
