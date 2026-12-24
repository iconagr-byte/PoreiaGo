import { API_BASE, getApiBase } from '../config/api.js';
import { normalizeTrip } from '../lib/trips/tripMarket.js';
import { filterUpcomingTrips } from '../lib/trips/tripSchedule.js';
import { generateSeatMap } from '../lib/seats/generateSeatMap.js';
import { fetchOccupiedSeats, getSaasTenantId, getSaasToken } from './saasApi.js';
import { seatsTakenForTrip } from '../lib/seats/occupiedSeats.js';

function apiBase() {
  try {
    return getApiBase() || API_BASE || '';
  } catch {
    return API_BASE || '';
  }
}

/**
 * Published trips for the current office Host (tenant-scoped).
 * Never falls back to shared mock / localStorage catalogs.
 *
 * When Back Office runs on a marketing host (poreiago.com) but the JWT is an
 * office session, send Bearer + tenant_id so hydrate can merge storefront seeds
 * into Διαχείριση Εκδρομών.
 *
 * Native / sealed Wallet: pass `{ tenantId }` (Host may be localhost or a
 * broken proxy Host). Always also send browser `host` when available so
 * DomainResolver still works if tenant_id is missing.
 *
 * @param {string | { host?: string, tenantId?: string }} [hostOrOpts]
 */
export async function fetchPublicOfficeTrips(hostOrOpts) {
  let effectiveHost =
    typeof hostOrOpts === 'string' ? hostOrOpts : String(hostOrOpts?.host || '');
  if (!effectiveHost && typeof window !== 'undefined') {
    effectiveHost = window.location.host || window.location.hostname || '';
  }
  let tenantId =
    typeof hostOrOpts === 'object' && hostOrOpts
      ? String(hostOrOpts.tenantId || '').trim()
      : '';

  if (!tenantId) {
    try {
      const { getWalletTenantId } = await import('../lib/wallet/walletTenantSeal.js');
      const sealed = getWalletTenantId();
      // Sealed My Wallet office — native localhost, marketing host, or
      // desktop on the office domain (Achillio). Published catalog only.
      if (sealed) tenantId = sealed;
    } catch {
      /* ignore */
    }
  }

  if (!tenantId) {
    const saasTid = getSaasTenantId();
    if (saasTid) tenantId = String(saasTid).trim();
  }

  const params = new URLSearchParams();
  // Prefer sealed tenant_id (API honors it for published catalogs).
  // Always include browser host too — NPM often rewrites Request Host to
  // 127.0.0.1, so ?host=www.achilliotravel.com is the reliable fallback.
  if (tenantId) params.set('tenant_id', tenantId);
  if (effectiveHost) params.set('host', effectiveHost);
  const qs = params.toString() ? `?${params}` : '';
  const headers = {};
  const token = getSaasToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  // Brief retries — brief 502s during deploy left phones with an empty catalog.
  const attempts = 3;
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetch(`${apiBase()}/api/site/trips${qs}`, { headers });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          const upcoming = filterUpcomingTrips(data.map((t) => normalizeTrip(t)));
          return withLiveSeatCounts(upcoming, tenantId);
        }
      }
    } catch {
      /* offline / API down — try again */
    }
    if (i < attempts - 1) {
      await new Promise((r) => setTimeout(r, 350 * (i + 1)));
    }
  }
  return [];
}

async function withLiveSeatCounts(trips, tenantId) {
  return Promise.all(
    (trips || []).map(async (trip) => {
      let occupied = [];
      try {
        const data = await fetchOccupiedSeats(trip.id, tenantId);
        occupied = Array.isArray(data?.seats) ? data.seats : [];
      } catch {
        occupied = [];
      }
      try {
        const { loadBookings } = await import('../lib/ticketing/bookingStore.js');
        occupied = [...occupied, ...seatsTakenForTrip(trip, loadBookings())];
      } catch {
        /* local bookings unavailable */
      }
      const map = generateSeatMap(trip, { occupiedSeats: occupied });
      return {
        ...trip,
        totalSeats: map.seats.length || trip.totalSeats,
        availableSeats: map.availableCount,
      };
    }),
  );
}
