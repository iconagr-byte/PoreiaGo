/** Display helpers for Graphite Drive studio fleet cards. */

const PERK_HINT =
  /χιλιόμετρ|kilomet|\bkm\b|unlimited|απεριόριστ|ακύρωσ|cancel|mileage/i;

function firstText(list) {
  if (!Array.isArray(list)) return '';
  for (const item of list) {
    const text = String(item || '').trim();
    if (text) return text;
  }
  return '';
}

function truthyFlag(value) {
  if (value === true || value === 1) return true;
  const raw = String(value || '')
    .trim()
    .toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'yes';
}

/** Daily rate × rental days. Returns null when either side is missing. */
export function graphiteFleetTripTotal(dailyRate, days) {
  const rate = Number(dailyRate);
  const n = Number(days);
  if (!Number.isFinite(rate) || rate < 0 || !Number.isFinite(n) || n <= 0) return null;
  return Math.round(rate * n);
}

export function formatGraphiteEuro(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return '';
  return `${Math.round(n)} €`;
}

/** Category / group + transmission line under the model name. */
export function graphiteFleetSubtitle(vehicle, { classTitle = '', gearLabel = '' } = {}) {
  const group = String(vehicle?.group_code || '')
    .replace(/^(Ομάδα|Group)\s+/i, '')
    .trim();
  const category = String(classTitle || vehicle?.size_label || vehicle?.category_label || '').trim();
  const gear = String(gearLabel || vehicle?.transmission || '').trim();
  return [category || (group ? `Ομάδα ${group}` : ''), gear].filter(Boolean).join(' · ');
}

/**
 * Real perk copy only — vehicle flags, perk-like highlights, then office-configured
 * included lines or guest-hero benefits. Never invents marketing badges.
 */
export function resolveGraphiteFleetPerk(vehicle, appearance, t) {
  const v = vehicle && typeof vehicle === 'object' ? vehicle : {};
  const translate = typeof t === 'function' ? t : (key) => key;

  if (
    truthyFlag(v.unlimited_km) ||
    truthyFlag(v.unlimited_mileage) ||
    truthyFlag(v.km_unlimited) ||
    truthyFlag(v.unlimited_kilometers)
  ) {
    return translate('yd_unlimited_km');
  }
  if (truthyFlag(v.free_cancellation) || truthyFlag(v.free_cancel) || truthyFlag(v.free_cancel_eligible)) {
    return translate('include_free_cancel');
  }

  const highlights = Array.isArray(v.highlights) ? v.highlights : [];
  const perkHighlight = highlights.map((item) => String(item || '').trim()).find((item) => PERK_HINT.test(item));
  if (perkHighlight) return perkHighlight;

  const included = appearance?.rent_included_defaults;
  if (Array.isArray(included) && included.length) {
    const line = firstText(included);
    if (line) return line;
  }

  const benefits = appearance?.rent_guest_hero_benefits;
  if (Array.isArray(benefits) && benefits.length) {
    const line = firstText(benefits);
    if (line) return line;
  }
  if (typeof benefits === 'string' && benefits.trim()) {
    const line = benefits
      .split(/\n+/)
      .map((item) => item.trim())
      .find(Boolean);
    if (line) return line;
  }

  return '';
}
