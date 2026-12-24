import { getApiBase } from '../config/api.js';
import { customerAuthHeaders } from './customerAuthApi.js';
import {
  isNativeRentDemo,
  NATIVE_RENT_DEMO_OFFICE_HOST,
} from '../lib/rental/nativeRentDemo.js';

function hasPublicRentalOfficeContext() {
  try {
    if (isNativeRentDemo()) return true;
  } catch {
    /* ignore */
  }
  try {
    const tid =
      typeof localStorage !== 'undefined'
        ? String(localStorage.getItem('wallet_tenant_id') || '').trim()
        : '';
    if (tid) return true;
  } catch {
    /* ignore */
  }
  try {
    const host = String(window.location?.hostname || '').toLowerCase();
    if (!host) return false;
    // Platform marketing host has no office catalog unless a wallet seal is present.
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === 'poreiago.com' ||
      host === 'www.poreiago.com'
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function fetchWithTimeout(url, options = {}, ms = 12000) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), ms) : null;
  try {
    return await fetch(url, controller ? { ...options, signal: controller.signal } : options);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function sealedOfficeHeaders() {
  const headers = {};
  try {
    const { getWalletTenantId } = await import('../lib/wallet/walletTenantSeal.js');
    const tid = getWalletTenantId();
    if (tid) headers['X-Wallet-Tenant-Id'] = tid;
  } catch {
    /* ignore */
  }
  if (isNativeRentDemo()) {
    headers['X-Office-Host'] = NATIVE_RENT_DEMO_OFFICE_HOST;
  }
  return headers;
}

function withTenantQuery(path) {
  try {
    // Sync read — seal is in localStorage.
    const tid =
      typeof localStorage !== 'undefined'
        ? String(localStorage.getItem('wallet_tenant_id') || '').trim()
        : '';
    if (!tid) return path;
    const join = path.includes('?') ? '&' : '?';
    return `${path}${join}tenant_id=${encodeURIComponent(tid)}`;
  } catch {
    return path;
  }
}

async function customerRentalFetch(path, options = {}) {
  const officeHeaders = await sealedOfficeHeaders();
  const res = await fetch(`${getApiBase()}/api/customer/rentals${withTenantQuery(path)}`, {
    ...options,
    headers: {
      ...customerAuthHeaders(),
      ...officeHeaders,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data?.detail;
    const msg =
      typeof detail === 'string'
        ? detail
        : Array.isArray(detail)
          ? detail.map((d) => d.msg || d).join(', ')
          : data?.message || `Σφάλμα ενοικίασης (${res.status})`;
    throw new Error(msg);
  }
  return data;
}

export async function fetchCustomerRentalCatalog(category) {
  const q = category ? `?category=${encodeURIComponent(category)}` : '';
  const data = await customerRentalFetch(`/catalog${q}`);
  return data.vehicles || [];
}

async function publicRentalFetch(path, options = {}) {
  if (!hasPublicRentalOfficeContext()) {
    if (path.startsWith('/public/catalog') || path.startsWith('/public/availability')) {
      return { vehicles: [], count: 0, missing_office: true };
    }
    const err = new Error('Δεν βρέθηκε γραφείο για αυτό το Wallet. Ανοίξτε από το site του γραφείου.');
    err.status = 404;
    err.code = 'missing_office';
    throw err;
  }
  const officeHeaders = await sealedOfficeHeaders();
  const res = await fetchWithTimeout(`${getApiBase()}/api/customer/rentals${withTenantQuery(path)}`, {
    ...options,
    headers: {
      ...officeHeaders,
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data?.detail;
    const msg =
      typeof detail === 'string'
        ? detail
        : Array.isArray(detail)
          ? detail.map((d) => d.msg || d).join(', ')
          : data?.message || `Σφάλμα ενοικίασης (${res.status})`;
    throw new Error(msg);
  }
  return data;
}

export async function fetchPublicRentalCatalog(category) {
  const q = category ? `?category=${encodeURIComponent(category)}` : '';
  const data = await publicRentalFetch(`/public/catalog${q}`);
  return data.vehicles || [];
}

/** Guest rental booking lookup — email + RB-… (or booking id). */
export async function lookupPublicRentalBooking({ email, reference }) {
  const data = await publicRentalFetch('/public/lookup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: String(email || '').trim().toLowerCase(),
      reference: String(reference || '').trim(),
    }),
  });
  return data.booking || null;
}

function availabilityParams({
  startTime,
  endTime,
  category,
  minSeats,
  pickupLocation,
  dropoffLocation,
  driverMode,
}) {
  const params = new URLSearchParams({
    start_time: startTime,
    end_time: endTime,
  });
  if (category) params.set('category', category);
  if (minSeats) params.set('min_seats', String(minSeats));
  if (pickupLocation) params.set('pickup_location', pickupLocation);
  if (dropoffLocation) params.set('dropoff_location', dropoffLocation);
  if (driverMode) params.set('driver_mode', driverMode);
  return params;
}

export async function fetchPublicRentalAvailability(args) {
  const params = availabilityParams(args);
  const data = await publicRentalFetch(`/public/availability?${params}`);
  return data.vehicles || [];
}

export async function fetchCustomerRentalAvailability(args) {
  const params = availabilityParams(args);
  const data = await customerRentalFetch(`/availability?${params}`);
  return data.vehicles || [];
}

export async function fetchMyRentalBookings() {
  const data = await customerRentalFetch('/bookings');
  return data.bookings || [];
}

export async function createCustomerRentalBooking(body) {
  return customerRentalFetch('/bookings', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

function viteStripePublishableKey() {
  try {
    return String(
      import.meta.env?.VITE_STRIPE_PUBLISHABLE_KEY || import.meta.env?.VITE_STRIPE_PUBLISHABLE || '',
    ).trim();
  } catch {
    return '';
  }
}

export async function fetchRentalCheckoutConfig() {
  const fallbackKey = viteStripePublishableKey();
  try {
    const officeHeaders = await sealedOfficeHeaders();
    const res = await fetch(
      `${getApiBase()}/api/customer/rentals${withTenantQuery('/payment-config')}`,
      { headers: { ...officeHeaders } },
    );
    if (!res.ok) {
      return {
        checkout_ready: Boolean(fallbackKey),
        publishable_key: fallbackKey,
        currency: 'eur',
      };
    }
    const data = await res.json();
    const key = String(data.publishable_key || fallbackKey || '').trim();
    return {
      checkout_ready: Boolean(data.checkout_ready && key),
      publishable_key: key,
      currency: data.currency || 'eur',
    };
  } catch {
    return {
      checkout_ready: Boolean(fallbackKey),
      publishable_key: fallbackKey,
      currency: 'eur',
    };
  }
}

export async function createRentalPaymentIntent(bookingId) {
  return customerRentalFetch(`/bookings/${encodeURIComponent(bookingId)}/payment-intent`, {
    method: 'POST',
  });
}

export async function confirmRentalPayment(bookingId, paymentIntentId) {
  return customerRentalFetch(`/bookings/${encodeURIComponent(bookingId)}/confirm-payment`, {
    method: 'POST',
    body: JSON.stringify({ payment_intent_id: paymentIntentId || undefined }),
  });
}

export async function cancelCustomerRentalBooking(bookingId) {
  return customerRentalFetch(`/bookings/${encodeURIComponent(bookingId)}/cancel`, {
    method: 'POST',
  });
}

/** Permanent delete — Wallet + office desk (like bus ticket delete). */
export async function deleteCustomerRentalBooking(bookingId) {
  return customerRentalFetch(`/bookings/${encodeURIComponent(bookingId)}`, {
    method: 'DELETE',
  });
}

/** Open rental contract HTML in a new tab (print / PDF). */
export async function openCustomerRentalContract(bookingId) {
  const id = String(bookingId || '').trim();
  if (!id) throw new Error('Λείπει το id κράτησης');
  const officeHeaders = await sealedOfficeHeaders();
  const res = await fetch(
    `${getApiBase()}/api/customer/rentals${withTenantQuery(`/bookings/${encodeURIComponent(id)}/contract`)}`,
    {
      headers: {
        ...customerAuthHeaders(),
        ...officeHeaders,
      },
    },
  );
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const detail = data?.detail;
    throw new Error(
      typeof detail === 'string' ? detail : `Αποτυχία ανοίγματος σύμβασης (${res.status})`,
    );
  }
  const html = await res.text();
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const href = URL.createObjectURL(blob);
  const win = window.open(href, '_blank', 'noopener,noreferrer');
  if (!win) {
    URL.revokeObjectURL(href);
    throw new Error('Το παράθυρο μπλοκαρίστηκε — επέτρεψε pop-ups');
  }
  window.setTimeout(() => URL.revokeObjectURL(href), 120_000);
  return true;
}

/** Resend booking confirmation email from Wallet detail. */
export async function emailCustomerRentalBooking(bookingId) {
  return customerRentalFetch(`/bookings/${encodeURIComponent(bookingId)}/email`, {
    method: 'POST',
  });
}

/** Authenticated wallet member check-in. */
export async function customerRentalCheckIn(bookingId) {
  return customerRentalFetch(`/bookings/${encodeURIComponent(bookingId)}/check-in`, {
    method: 'POST',
  });
}

/**
 * Customer pickup / return inspection (fuel, km, notes, photos, signature).
 * PICKUP_CHECK also marks online_checkin_ready on the booking.
 */
export async function customerRentalInspection(bookingId, body) {
  return customerRentalFetch(`/bookings/${encodeURIComponent(bookingId)}/inspections`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** Guest online check-in lookup — surname + RN-/RB- code. */
export async function guestRentalLookup({ surname, referenceCode }) {
  const data = await publicRentalFetch('/public/check-in/lookup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      surname: String(surname || '').trim(),
      reference_code: String(referenceCode || '').trim(),
    }),
  });
  return data.booking || null;
}

/** Guest online check-in confirm (optional signature stamps the 6 pickup legal docs). */
export async function guestRentalCheckIn({
  surname,
  referenceCode,
  signatureUrl,
  signerName,
}) {
  const data = await publicRentalFetch('/public/check-in', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      surname: String(surname || '').trim(),
      reference_code: String(referenceCode || '').trim(),
      ...(signatureUrl
        ? {
            signature_url: signatureUrl,
            signer_name: signerName || undefined,
          }
        : {}),
    }),
  });
  return data.booking || null;
}

/** Authenticated Wallet — stamp the 6 pickup legal docs with one signature. */
export async function customerStampPickupLegalPack(bookingId, { signatureUrl, signerName }) {
  const data = await customerRentalFetch(
    `/bookings/${encodeURIComponent(bookingId)}/legal-pack`,
    {
      method: 'POST',
      body: JSON.stringify({
        signature_url: signatureUrl,
        signer_name: signerName || undefined,
      }),
    },
  );
  return data.booking || null;
}

/**
 * Soft native Wallet → office demo booking check-in
 * (Δοκιμαστικός Πελάτης / DEMO marker) so desk Κρατήσεις updates.
 */
export async function demoOfficeRentalCheckIn(body) {
  const data = await publicRentalFetch('/public/demo-check-in', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return data.booking || null;
}

/**
 * Soft native Wallet → office demo booking cancel
 * (Δοκιμαστικός Πελάτης / RN-DEMO01) so desk Κρατήσεις leaves active.
 */
export async function demoOfficeRentalCancel() {
  const data = await publicRentalFetch('/public/demo-cancel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  return data.booking || null;
}

/**
 * Soft native Wallet → office demo booking hard-delete
 * (Δοκιμαστικός / RN-DEMO01 removed from desk, like bus ticket delete).
 */
export async function demoOfficeRentalDelete() {
  const data = await publicRentalFetch('/public/demo-delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  return data;
}
