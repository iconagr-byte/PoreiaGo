/**
 * Multi-tenant SaaS API (/api/v1) — JWT auth, bookings, API keys.
 */
import { API_BASE, getApiBase } from '../config/api.js';

/** Prefer live resolve (Capacitor boot) over import-time snapshot. */
function apiBase() {
  try {
    return getApiBase() || API_BASE || '';
  } catch {
    return API_BASE || '';
  }
}
import { clearSaasRoles, decodeJwtPayload, getSaasRoles, storeSaasRoles, storeSaasRolesFromToken } from '../lib/saasJwt.js';
import { forgetCachedAdminOfficeModules } from '../lib/admin/officeModulesCache.js';
import { forgetAdminView } from '../lib/admin/adminBootView.js';
import { handleAuthFailure, isAuthFailureStatus } from '../lib/authSession.js';
import { localIdFromReference } from '../lib/ticketing/bookingIds.js';

const TOKEN_KEY = 'saas_access_token';
const REFRESH_KEY = 'saas_refresh_token';
const TENANT_KEY = 'saas_tenant_id';
const EMAIL_KEY = 'saas_user_email';
const IMPERSONATION_ORIGINAL_TOKEN_KEY = 'saas_impersonation_original_token';
const IMPERSONATION_ORIGINAL_TENANT_KEY = 'saas_impersonation_original_tenant_id';
const IMPERSONATION_ORIGINAL_ROLES_KEY = 'saas_impersonation_original_roles';
const DEV_TENANT = import.meta.env.VITE_SAAS_TENANT_ID || '';

function notifySaasSessionChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('saas-session-changed'));
  }
}

async function parseError(res) {
  if ([502, 503, 504].includes(res.status)) {
    const e = new Error(
      'Ο server είναι προσωρινά εκτός (deploy/αναβάθμιση). Περιμένετε ~1 λεπτό και δοκιμάστε ξανά.',
    );
    e.status = res.status;
    throw e;
  }
  const raw = await res.text().catch(() => '');
  let err = {};
  try {
    err = raw ? JSON.parse(raw) : {};
  } catch {
    if (/bad gateway|gateway time-out|503|502|504/i.test(raw)) {
      const e = new Error(
        'Ο server είναι προσωρινά εκτός (deploy/αναβάθμιση). Περιμένετε ~1 λεπτό και δοκιμάστε ξανά.',
      );
      e.status = res.status;
      throw e;
    }
  }
  let detail = err.detail ?? res.statusText ?? 'Request failed';
  let code = null;
  let seats = null;
  if (Array.isArray(detail)) {
    detail = detail.map((d) => d.msg || JSON.stringify(d)).join(', ');
  } else if (typeof detail === 'object' && detail) {
    code = detail.code || null;
    seats = detail.seats || null;
    detail = detail.message || JSON.stringify(detail);
  }
  const msg = String(detail || '').trim();
  const e = new Error(msg || `Αποτυχία αίτησης (${res.status})`);
  e.status = res.status;
  if (code) e.code = code;
  if (seats) e.seats = seats;
  throw e;
}

export function getSaasToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function getSaasTenantId() {
  return localStorage.getItem(TENANT_KEY) || DEV_TENANT;
}

export function getSaasUserEmail() {
  return String(localStorage.getItem(EMAIL_KEY) || '').trim();
}

export function getSaasRefreshToken() {
  return localStorage.getItem(REFRESH_KEY);
}

export function setSaasSession({ accessToken, tenantId, email, refreshToken }) {
  const previousTenantId = localStorage.getItem(TENANT_KEY) || '';
  if (accessToken) {
    localStorage.setItem(TOKEN_KEY, accessToken);
    storeSaasRolesFromToken(accessToken);
  }
  if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken);
  if (tenantId) localStorage.setItem(TENANT_KEY, tenantId);
  if (email) localStorage.setItem(EMAIL_KEY, email);
  if (tenantId && previousTenantId !== tenantId) {
    // Dynamic import avoids circular dependency with officeTenantStore.
    import('../lib/admin/officeTenantStore.js')
      .then((m) => m.resetOfficeLocalCachesForTenant(previousTenantId, tenantId))
      .catch(() => {});
  }
  notifySaasSessionChanged();
}

export function clearSaasSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(TENANT_KEY);
  localStorage.removeItem(EMAIL_KEY);
  forgetCachedAdminOfficeModules();
  forgetAdminView();
  localStorage.removeItem(IMPERSONATION_ORIGINAL_TOKEN_KEY);
  localStorage.removeItem(IMPERSONATION_ORIGINAL_TENANT_KEY);
  localStorage.removeItem(IMPERSONATION_ORIGINAL_ROLES_KEY);
  clearSaasRoles();
  notifySaasSessionChanged();
}

/** SuperAdmin masquerade — stash original session, apply impersonation JWT. */
export function startImpersonationSession(tokenResponse) {
  const currentToken = getSaasToken();
  if (currentToken && !localStorage.getItem(IMPERSONATION_ORIGINAL_TOKEN_KEY)) {
    localStorage.setItem(IMPERSONATION_ORIGINAL_TOKEN_KEY, currentToken);
    localStorage.setItem(IMPERSONATION_ORIGINAL_TENANT_KEY, getSaasTenantId() || '');
    localStorage.setItem(IMPERSONATION_ORIGINAL_ROLES_KEY, JSON.stringify(getSaasRoles()));
  }
  const tenantId =
    tokenResponse.tenant_id || decodeJwtPayload(tokenResponse.access_token)?.tenant_id;
  setSaasSession({
    accessToken: tokenResponse.access_token,
    tenantId,
    email: localStorage.getItem(EMAIL_KEY) || undefined,
  });
  if (Array.isArray(tokenResponse.roles) && tokenResponse.roles.length) {
    storeSaasRoles(tokenResponse.roles);
  }
}

/** Restore superadmin session after impersonation. */
export function exitImpersonationSession() {
  const originalToken = localStorage.getItem(IMPERSONATION_ORIGINAL_TOKEN_KEY);
  if (!originalToken) return false;
  const originalTenant = localStorage.getItem(IMPERSONATION_ORIGINAL_TENANT_KEY) || undefined;
  let originalRoles = [];
  try {
    originalRoles = JSON.parse(localStorage.getItem(IMPERSONATION_ORIGINAL_ROLES_KEY) || '[]');
  } catch {
    originalRoles = [];
  }
  setSaasSession({
    accessToken: originalToken,
    tenantId: originalTenant,
  });
  if (originalRoles.length) {
    storeSaasRoles(originalRoles);
  }
  localStorage.removeItem(IMPERSONATION_ORIGINAL_TOKEN_KEY);
  localStorage.removeItem(IMPERSONATION_ORIGINAL_TENANT_KEY);
  localStorage.removeItem(IMPERSONATION_ORIGINAL_ROLES_KEY);
  return true;
}

export function hasImpersonationBackup() {
  return Boolean(localStorage.getItem(IMPERSONATION_ORIGINAL_TOKEN_KEY));
}

export function saasAuthHeaders() {
  const token = getSaasToken();
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export async function saasFetch(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: { ...saasAuthHeaders(), ...options.headers },
  });
  if (isAuthFailureStatus(res.status)) {
    handleAuthFailure();
    await parseError(res);
  }
  if (!res.ok) await parseError(res);
  if (res.status === 204) return null;
  return res.json();
}

function networkLoginError(err) {
  const raw = String(err?.message || err || '').trim();
  if (
    err?.name === 'TypeError' ||
    /failed to fetch|networkerror|load failed|network request failed/i.test(raw)
  ) {
    return new Error(
      'Δεν υπάρχει σύνδεση με τον server (πιθανό deploy). Περιμένετε ~1 λεπτό και δοκιμάστε ξανά.',
    );
  }
  return err instanceof Error ? err : new Error(raw || 'Αποτυχία σύνδεσης');
}

function officeHostHeader() {
  try {
    const host = String(window.location?.hostname || '')
      .trim()
      .toLowerCase();
    if (!host || host === 'localhost' || host === '127.0.0.1') return {};
    return { 'X-Office-Host': host };
  } catch {
    return {};
  }
}

/** POST /api/v1/auth/login — email + password; tenant resolved by backend. */
export async function saasLogin({ email, password, tenantSlug, tenantId, mfaCode }) {
  let res;
  try {
    res = await fetch(`${apiBase()}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...officeHostHeader() },
      body: JSON.stringify({
        email,
        password,
        tenant_slug: tenantSlug || undefined,
        tenant_id: tenantId || undefined,
        mfa_code: mfaCode || undefined,
      }),
    });
  } catch (err) {
    throw networkLoginError(err);
  }
  if (!res.ok) await parseError(res);
  const data = await res.json();
  const resolvedTenantId =
    data.tenant_id || decodeJwtPayload(data.access_token)?.tenant_id || DEV_TENANT;
  const roles = Array.isArray(data.roles) && data.roles.length
    ? data.roles
    : storeSaasRolesFromToken(data.access_token);
  setSaasSession({
    accessToken: data.access_token,
    tenantId: resolvedTenantId,
    email,
    refreshToken: data.refresh_token || undefined,
  });
  if (Array.isArray(data.roles) && data.roles.length) {
    storeSaasRoles(data.roles);
  }
  return { ...data, roles };
}

/** Best-effort email from a Google GIS id_token (unverified decode for session label). */
function emailFromGoogleIdToken(idToken) {
  const payload = decodeJwtPayload(idToken);
  const email = String(payload?.email || '').trim().toLowerCase();
  return email || undefined;
}

/** POST /api/v1/auth/google — admin Back Office Google Sign-In. */
export async function saasGoogleLogin({ idToken, tenantSlug, tenantId, email, mfaCode }) {
  let res;
  try {
    res = await fetch(`${apiBase()}/api/v1/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...officeHostHeader() },
      body: JSON.stringify({
        id_token: idToken,
        tenant_slug: tenantSlug || undefined,
        tenant_id: tenantId || undefined,
        mfa_code: mfaCode || undefined,
      }),
    });
  } catch (err) {
    throw networkLoginError(err);
  }
  if (!res.ok) await parseError(res);
  const data = await res.json();
  const resolvedTenantId =
    data.tenant_id || decodeJwtPayload(data.access_token)?.tenant_id || DEV_TENANT;
  const resolvedEmail =
    email ||
    emailFromGoogleIdToken(idToken) ||
    getSaasUserEmail() ||
    undefined;
  setSaasSession({
    accessToken: data.access_token,
    tenantId: resolvedTenantId,
    email: resolvedEmail,
    refreshToken: data.refresh_token || undefined,
  });
  if (Array.isArray(data.roles) && data.roles.length) {
    storeSaasRoles(data.roles);
  } else {
    storeSaasRolesFromToken(data.access_token);
  }
  return data;
}

/** POST /api/v1/auth/dev-login — local dev fallback when Postgres/seed unavailable. */
export async function saasDevLogin({ email, password, tenantSlug }) {
  let res;
  try {
    res = await fetch(`${API_BASE}/api/v1/auth/dev-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password,
        tenant_slug: tenantSlug || undefined,
      }),
    });
  } catch (err) {
    throw networkLoginError(err);
  }
  if (!res.ok) await parseError(res);
  const data = await res.json();
  const resolvedTenantId =
    data.tenant_id || decodeJwtPayload(data.access_token)?.tenant_id || DEV_TENANT;
  const roles = Array.isArray(data.roles) && data.roles.length
    ? data.roles
    : storeSaasRolesFromToken(data.access_token);
  setSaasSession({
    accessToken: data.access_token,
    tenantId: resolvedTenantId,
    email,
    refreshToken: data.refresh_token || undefined,
  });
  if (Array.isArray(data.roles) && data.roles.length) {
    storeSaasRoles(data.roles);
  }
  return { ...data, roles, devFallback: true };
}

/** POST /api/v1/operations/master-qr — requires SaaS JWT + trip in Postgres. */
export async function issueSaasMasterQr({ tripId, driverId }) {
  const data = await saasFetch('/api/v1/operations/master-qr', {
    method: 'POST',
    body: JSON.stringify({
      trip_id: Number(tripId),
      driver_id: driverId || undefined,
    }),
  });
  const expiresAt =
    typeof data.expires_at === 'string'
      ? Math.floor(new Date(data.expires_at).getTime() / 1000)
      : data.expires_at;
  return {
    qr_content: data.qr_payload,
    trip_id: data.trip_id,
    tenant_id: getSaasTenantId(),
    expires_at: expiresAt,
    manifest_url: data.manifest_url,
    source: 'postgres',
  };
}

export async function fetchSaasBookings() {
  return saasFetch('/api/v1/bookings');
}

/** B2C checkout — no JWT; uses VITE_SAAS_TENANT_ID or stored tenant. */
/** POST /api/v1/bookings/lookup — email + reference required. */
export async function saasLookupGuestBooking({ tenantId, email, referenceCode }) {
  const tid = tenantId || getSaasTenantId() || undefined;
  const body = {
    passenger_email: email.trim().toLowerCase(),
    reference_code: referenceCode.trim(),
  };
  // Backend can resolve tenant from Host on custom domains when omitted.
  if (tid) body.tenant_id = tid;
  const res = await fetch(`${API_BASE}/api/v1/bookings/lookup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) await parseError(res);
  return res.json();
}

export async function saasCreateGuestBooking(payload) {
  let sealedWalletTenant = null;
  try {
    const { getWalletTenantId } = await import('../lib/wallet/walletTenantSeal.js');
    sealedWalletTenant = getWalletTenantId();
  } catch {
    sealedWalletTenant = null;
  }
  const tenantId = payload.tenantId || sealedWalletTenant || getSaasTenantId() || null;
  // Host (Achillio / Capacitor → www.achilliotravel.com) can resolve tenant when omitted.
  const body = {
      passenger_name: payload.passengerName,
      passenger_email: payload.passengerEmail,
      seat_label: payload.seatLabel,
      amount_eur: payload.amountEur,
      trip_title: payload.tripTitle ?? null,
      payment_method: payload.paymentMethod ?? null,
      phone: payload.phone ?? null,
      seats: payload.seats ?? [],
      payment_plan: payload.paymentPlan ?? null,
      total_eur: payload.totalEur ?? null,
      balance_due: payload.balanceDue ?? null,
      deposit_percent: payload.depositPercent ?? null,
      source: payload.source ?? null,
      agent_name: payload.agentName ?? null,
      departure_at: payload.departureAt ?? null,
    };
  if (tenantId) body.tenant_id = tenantId;
  const tripNum = Number(payload.externalTripId);
  if (Number.isFinite(tripNum) && tripNum > 0) {
    body.external_trip_id = Math.trunc(tripNum);
  }
  if (Array.isArray(payload.passengers) && payload.passengers.length) {
    body.passengers = payload.passengers;
  }
  // Τιμολόγιο / απόδειξη (validated again on the server).
  if (payload.billing && typeof payload.billing === 'object') {
    body.billing = payload.billing;
  }
  if (Array.isArray(payload.extras) && payload.extras.length) {
    body.extras = payload.extras.map((item) => ({
      id: item.id || item.formKey || item.form_key,
      formKey: item.formKey || item.form_key || item.id,
    }));
  }
  // When the shopper is logged into My Wallet, stamp the booking with their
  // account so the office CRM / wallet know who booked (no re-entry of identity).
  const headers = { 'Content-Type': 'application/json' };
  try {
    const { getCustomerToken } = await import('../lib/auth.js');
    const token = getCustomerToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch {
    /* ignore */
  }
  const res = await fetch(`${apiBase()}/api/v1/bookings/guest`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) await parseError(res);
  return res.json();
}

/** Public B2C — occupied seat codes for a trip (no passenger PII). */
export async function fetchOccupiedSeats(externalTripId, tenantId) {
  let sealedWalletTenant = null;
  try {
    const { getWalletTenantId } = await import('../lib/wallet/walletTenantSeal.js');
    sealedWalletTenant = getWalletTenantId();
  } catch {
    sealedWalletTenant = null;
  }
  const tid = tenantId || sealedWalletTenant || getSaasTenantId();
  const params = new URLSearchParams({
    external_trip_id: String(externalTripId),
  });
  if (tid) params.set('tenant_id', tid);
  const res = await fetch(`${apiBase()}/api/v1/bookings/occupied-seats?${params}`);
  if (!res.ok) await parseError(res);
  return res.json();
}

export async function createSaasApiKey(name, scope = 'telemetry') {
  return saasFetch('/api/v1/api-keys', {
    method: 'POST',
    body: JSON.stringify({ name, scope }),
  });
}

/** Register booking in ticketing SQLite for QR scan / boarding. */
export async function syncTicketForBoarding(booking) {
  const trip = booking.tripId ?? 0;
  const dep = booking.date
    ? `${booking.date}T${booking.time || '08:00'}:00`
    : new Date().toISOString();
  const canonicalId = localIdFromReference(booking.pnr || booking.id) || booking.id;
  const res = await fetch(`${apiBase()}/api/tickets/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: canonicalId,
      trip_id: trip,
      customer_name: booking.customerName,
      seat_number: booking.seat || booking.seats?.join(', ') || '—',
      payment_status:
        Number(booking.balanceDue) > 0 ? 'DEPOSIT' : 'PAID',
      phone: booking.phone,
      departure_at: dep,
      saas_booking_id: booking.saasBookingId || null,
      email: booking.email,
      passengers: Array.isArray(booking.passengers) ? booking.passengers : undefined,
    }),
  });
  if (!res.ok) await parseError(res);
  return res.json();
}

export async function checkSaasHealth() {
  const res = await fetch(`${API_BASE}/api/v1/health`);
  return res.ok;
}
