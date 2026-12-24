import { API_BASE, getApiBase } from '../config/api.js';

function apiBase() {
  try {
    return getApiBase() || API_BASE || '';
  } catch {
    return API_BASE || '';
  }
}

export function viteStripePublishableKey() {
  try {
    return String(
      import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY || import.meta.env.VITE_STRIPE_PUBLISHABLE || '',
    ).trim();
  } catch {
    return '';
  }
}

export async function fetchTicketCheckoutConfig() {
  const fallbackKey = viteStripePublishableKey();
  try {
    const res = await fetch(`${apiBase()}/api/v1/payments/ticket-config`);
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

export async function createTicketPaymentIntent({
  bookingId,
  referenceCode,
  passengerEmail,
  tenantId,
}) {
  const body = {
    passenger_email: passengerEmail,
  };
  if (bookingId) body.booking_id = bookingId;
  if (referenceCode) body.reference_code = referenceCode;
  if (tenantId) body.tenant_id = tenantId;
  const res = await fetch(`${apiBase()}/api/v1/payments/ticket-intent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data?.detail;
    const message =
      typeof detail === 'string'
        ? detail
        : detail?.message || 'Αποτυχία έναρξης πληρωμής κάρτας';
    const err = new Error(message);
    err.status = res.status;
    throw err;
  }
  return data;
}
