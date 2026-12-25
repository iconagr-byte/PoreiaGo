/** Rental length in whole days for the Graphite Drive search badge. */
export function rentDurationDays(start, end) {
  const from = new Date(start);
  const to = new Date(end);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) return 0;
  const hours = (to.getTime() - from.getTime()) / 36e5;
  return Math.max(1, Math.ceil(hours / 24));
}

export function rentDurationLabel(days, t) {
  const n = Number(days) || 0;
  if (n <= 0) return '';
  if (n === 1) return t('yd_duration_one');
  return t('yd_duration_many', { n });
}
