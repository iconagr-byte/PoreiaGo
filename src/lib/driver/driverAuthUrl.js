/**
 * Master QR magic links must open the office that owns the driver.
 * Achillio Travel lives on achilliotravel.com — a poreiago.com link
 * signs the scan into the wrong host.
 */

export const ACHILLIO_DRIVER_ORIGIN = 'https://www.achilliotravel.com';

function bareHost(hostname) {
  return String(hostname || '')
    .trim()
    .toLowerCase()
    .replace(/^www\./, '');
}

export function isAchillioTravelHost(hostname) {
  const host = bareHost(hostname);
  return host === 'achilliotravel.com' || host.endsWith('.achilliotravel.com');
}

/**
 * When the admin page is already on Achillio, never paint a poreiago.com QR.
 * The token itself is host-agnostic; only the origin in the URL changes.
 */
export function rewriteDriverAuthUrl(url, pageHostname) {
  const raw = String(url || '').trim();
  if (!raw || !isAchillioTravelHost(pageHostname)) return raw;
  try {
    const parsed = new URL(raw);
    if (bareHost(parsed.hostname) !== 'poreiago.com') return raw;
    return `${ACHILLIO_DRIVER_ORIGIN}${parsed.pathname}${parsed.search}`;
  } catch {
    return raw;
  }
}

/**
 * Phone opened an already-printed poreiago.com QR for an Achillio driver.
 * Bounce to the office PWA with the same token.
 */
export function driverAuthHandoffUrl(homeUrl, pageHostname, token) {
  if (bareHost(pageHostname) !== 'poreiago.com') return '';
  const tok = String(token || '').trim();
  if (!tok) return '';
  let homeHost = '';
  try {
    homeHost = new URL(String(homeUrl || '').trim()).hostname;
  } catch {
    return '';
  }
  if (!isAchillioTravelHost(homeHost)) return '';
  return `${ACHILLIO_DRIVER_ORIGIN}/driver/auth?token=${encodeURIComponent(tok)}`;
}
