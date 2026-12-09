import {
  clearDriverOfficeSeal,
  clearDriverTripBinding,
  driverSessionHeaders,
  getActiveTripId,
  getDriverOfficeSeal,
  getDriverSession,
  saveDriverSession,
  sealDriverOffice,
} from '../lib/driver/driverSession.js';
import { getApiBase } from '../config/api.js';
import { shouldPersistNativeDriverSession } from '../lib/capacitor/isNativeApp.js';
import { fetchBoardingManifest, adminScanTicket } from './ticketingApi.js';

export { adminScanTicket, fetchBoardingManifest };

const DEFAULT_NATIVE_DRIVER_HOST = 'https://www.achilliotravel.com';
/** Offices to try when Host-scoped login fails (driver may live on PoreiaGo vs Achillio). */
const DRIVER_OFFICE_HOSTS = [
  'https://www.achilliotravel.com',
  'https://achilliotravel.com',
  'https://www.poreiago.com',
  'https://poreiago.com',
];

function defaultDriverApiHost() {
  return (
    String(import.meta.env.VITE_NATIVE_API_BASE || '')
      .trim()
      .replace(/\/$/, '') || DEFAULT_NATIVE_DRIVER_HOST
  );
}

function uniqueApiHosts(...hosts) {
  const out = [];
  const seen = new Set();
  for (const raw of hosts) {
    const h = String(raw || '')
      .trim()
      .replace(/\/$/, '');
    if (!h || seen.has(h)) continue;
    seen.add(h);
    out.push(h);
  }
  return out;
}

function mapSessionPayload(data) {
  const rawTrip = data?.trip_id;
  const tripId = rawTrip != null && Number(rawTrip) > 0 ? Number(rawTrip) : null;
  return {
    accessToken: data.access_token,
    tripId,
    tenantId: data.tenant_id,
    driverId: data.driver_id,
    expiresAt: data.expires_at,
    schedule: data.schedule || [],
    driverName: data.driver_name || null,
    photoUrl: data.photo_url || null,
    vehiclePlate: data.vehicle_plate || null,
    vehicleCode: data.vehicle_code || null,
    vehicleImageUrl: data.vehicle_image_url || null,
    tripTitle: data.trip_title || null,
    destination: data.destination || null,
    meetingPoint: data.meeting_point || null,
    homeUrl: data.home_url || null,
  };
}

function saveMappedSession(data, apiHost = '') {
  const session = mapSessionPayload(data);
  saveDriverSession(session);
  if (shouldPersistNativeDriverSession() && session.tenantId) {
    sealDriverOffice({
      tenantId: session.tenantId,
      apiHost: apiHost || getApiBase() || defaultDriverApiHost(),
    });
  }
  return session;
}

const DEV_SESSION = {
  accessToken: 'dev-driver-session',
  // No fake trip — matches production when office has not opened an excursion.
  tripId: null,
  tenantId: '00000000-0000-0000-0000-000000000001',
  driverId: 'dev-driver',
  expiresAt: Math.floor(Date.now() / 1000) + 86400,
  schedule: [],
  driverName: 'Οδηγός Demo',
  photoUrl: null,
  vehiclePlate: 'XAH-4021',
  vehicleCode: 'XAH-4021',
  vehicleImageUrl: '/images/hero-bus-achillio.png',
};

async function postDriverLogin(apiHost, username, password) {
  const base = String(apiHost || '').replace(/\/$/, '');
  const res = await fetch(`${base}/api/driver/session/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const data = await res.json().catch(() => ({}));
  return { res, data, apiHost: base };
}

export async function loginDriver(username, password) {
  const seal = getDriverOfficeSeal();
  const sealedHost = String(seal?.apiHost || '')
    .trim()
    .replace(/\/$/, '');
  // Prefer sealed / current API host, then known office apex+www (Achillio + PoreiaGo).
  // Server error text conflates wrong password with wrong office — must try peers.
  const hosts = uniqueApiHosts(
    sealedHost,
    getApiBase(),
    defaultDriverApiHost(),
    ...DRIVER_OFFICE_HOSTS,
  );

  let lastMessage = '';
  let sawNetwork = false;

  for (const host of hosts) {
    let attempt;
    try {
      attempt = await postDriverLogin(host, username, password);
    } catch {
      sawNetwork = true;
      continue;
    }

    if (attempt.res.ok) {
      if (sealedHost && sealedHost !== attempt.apiHost) {
        clearDriverOfficeSeal();
      }
      const session = saveMappedSession(attempt.data, attempt.apiHost);
      if (attempt.data.trip_id) await cacheManifestForOffline(attempt.data.trip_id);
      return session;
    }

    const msg =
      typeof attempt.data?.detail === 'string' ? attempt.data.detail : '';
    lastMessage = msg || lastMessage;
    // 401/403: try next office Host (driver may belong there).
    if (attempt.res.status === 401 || attempt.res.status === 403) {
      continue;
    }
    // Unexpected status — stop with that message.
    throw new Error(msg || `Αποτυχία σύνδεσης οδηγού (${attempt.res.status})`);
  }

  if (import.meta.env.DEV && sawNetwork && !lastMessage) {
    saveDriverSession(DEV_SESSION);
    return DEV_SESSION;
  }

  if (!lastMessage && sawNetwork) {
    throw new Error('Δεν υπάρχει σύνδεση με τον server');
  }
  throw new Error(lastMessage || 'Λάθος όνομα χρήστη ή κωδικός');
}

/** Request password-reset email for fleet driver PWA. */
export async function forgotDriverPassword(username) {
  const res = await fetch(`${getApiBase()}/api/driver/session/forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: String(username || '').trim() }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data.detail;
    throw new Error(typeof detail === 'string' ? detail : 'Αποτυχία αιτήματος επαναφοράς');
  }
  return data;
}

/** Confirm new password from emailed reset link. */
export async function resetDriverPassword(token, newPassword) {
  const res = await fetch(`${getApiBase()}/api/driver/session/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: String(token || '').trim(),
      new_password: String(newPassword || ''),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data.detail;
    throw new Error(typeof detail === 'string' ? detail : 'Αποτυχία επαναφοράς κωδικού');
  }
  return data;
}

export async function exchangeMasterQr(qrRaw) {
  let res;
  try {
    res = await fetch(`${getApiBase()}/api/driver/session/master-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ qr_raw: qrRaw }),
    });
  } catch {
    if (import.meta.env.DEV) {
      saveDriverSession(DEV_SESSION);
      return DEV_SESSION;
    }
    throw new Error('Δεν υπάρχει σύνδεση με τον server');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (import.meta.env.DEV && qrRaw.trim().length > 4) {
      saveDriverSession(DEV_SESSION);
      return DEV_SESSION;
    }
    throw new Error(data.detail || 'Master QR invalid');
  }
  const session = saveMappedSession(data);
  if (data.trip_id) await cacheManifestForOffline(data.trip_id);
  return session;
}

export async function fetchDriverMe() {
  try {
    const res = await fetch(`${getApiBase()}/api/driver/me`, {
      headers: driverSessionHeaders(),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const session = getDriverSession();
    if (session) {
      const merged = {
        ...session,
        driverId: data.driver_id || session.driverId,
        driverName: data.driver_name || session.driverName,
        photoUrl: data.photo_url || session.photoUrl,
        vehiclePlate: data.vehicle_plate || session.vehiclePlate,
        vehicleCode: data.vehicle_code || session.vehicleCode,
        vehicleImageUrl: data.vehicle_image_url || session.vehicleImageUrl,
      };
      saveDriverSession(merged);
      return merged;
    }
    return data;
  } catch {
    return getDriverSession();
  }
}

/** HTTP fallback for live GPS when WebSocket upgrade is blocked. */
export async function postDriverTelemetryLocation(payload) {
  const res = await fetch(`${getApiBase()}/api/driver/telemetry/location`, {
    method: 'POST',
    headers: { ...driverSessionHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data.detail;
    throw new Error(typeof detail === 'string' ? detail : 'Αποτυχία αποστολής θέσης');
  }
  return data;
}

/** Explicit start-of-shift — notifies admin office (alert + Web Push). */
export async function startDriverShift() {
  const res = await fetch(`${getApiBase()}/api/driver/telemetry/shift/start`, {
    method: 'POST',
    headers: { ...driverSessionHeaders(), 'Content-Type': 'application/json' },
    keepalive: true,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data.detail;
    throw new Error(typeof detail === 'string' ? detail : 'Αποτυχία έναρξης βάρδιας');
  }
  return data;
}

/** Explicit end-of-shift — stops App GPS / duty clock; Teltonika pin stays on the office map. */
export async function endDriverShift() {
  const res = await fetch(`${getApiBase()}/api/driver/telemetry/shift/end`, {
    method: 'POST',
    headers: { ...driverSessionHeaders(), 'Content-Type': 'application/json' },
    // Survive tab close / navigation so office still gets the push.
    keepalive: true,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data.detail;
    throw new Error(typeof detail === 'string' ? detail : 'Αποτυχία τερματισμού βάρδιας');
  }
  return data;
}

export async function fetchDriverManifest() {
  const tripId = getActiveTripId();
  if (!tripId) return null;
  try {
    const res = await fetch(`${getApiBase()}/api/driver/manifest`, {
      headers: driverSessionHeaders(),
    });
    if (res.ok) {
      const data = await res.json();
      await cacheManifestForOffline(tripId, data);
      // Do not dispatch here — polling listeners would recurse. Mutating
      // flows (e.g. Scanner check-in) dispatch `driver-manifest-updated`.
      return data;
    }
    // No open excursion — clear binding so κάτοψη / Εκδρομή #1 cannot linger.
    if (res.status === 403 || res.status === 404) {
      clearDriverTripBinding();
      return null;
    }
  } catch {
    /* offline — never fall back to demo bookings without a live open trip */
  }
  return null;
}

export async function fetchDriverSchedule() {
  try {
    const res = await fetch(`${getApiBase()}/api/driver/schedule`, {
      headers: driverSessionHeaders(),
    });
    if (res.ok) {
      const data = await res.json();
      return data.stops || [];
    }
  } catch {
    /* offline */
  }
  const session = getDriverSession();
  return session?.schedule || [];
}

export async function fetchDriverTrip() {
  try {
    const res = await fetch(`${getApiBase()}/api/driver/trip`, {
      headers: driverSessionHeaders(),
    });
    if (res.ok) return res.json();
    if (res.status === 403 || res.status === 404) {
      clearDriverTripBinding();
      return null;
    }
  } catch {
    /* offline */
  }
  // Do not invent trip meta from a stale session tripId (demo #1).
  return null;
}

export async function cacheManifestForOffline(tripId, manifest) {
  if (!tripId) return;
  const key = `driver_manifest_${tripId}`;
  if (manifest) {
    localStorage.setItem(key, JSON.stringify({ manifest, cachedAt: Date.now() }));
  }
  if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
    navigator.serviceWorker.controller.postMessage({
      type: 'CACHE_MANIFEST',
      tripId,
      manifest: manifest ?? JSON.parse(localStorage.getItem(key) || '{}').manifest,
    });
  }
}

export function loadCachedManifest(tripId) {
  if (!tripId) return null;
  try {
    const raw = localStorage.getItem(`driver_manifest_${tripId}`);
    if (!raw) return null;
    return JSON.parse(raw).manifest;
  } catch {
    return null;
  }
}

export async function driverCheckin({ qrRaw, ticketId, tripId } = {}) {
  const activeTrip = tripId ?? getActiveTripId();
  const body = {};
  if (qrRaw) body.qr_raw = qrRaw;
  if (ticketId) body.ticket_id = ticketId;

  try {
    const res = await fetch(`${getApiBase()}/api/driver/checkin`, {
      method: 'POST',
      headers: { ...driverSessionHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      window.dispatchEvent(
        new CustomEvent('driver-manifest-updated', { detail: { tripId: activeTrip } }),
      );
      return data;
    }
    return { ...data, result: data.result || 'FAILURE', ok: false };
  } catch {
    if (import.meta.env.DEV && qrRaw) {
      const data = await adminScanTicket({ qr: qrRaw, tripId: activeTrip });
      window.dispatchEvent(
        new CustomEvent('driver-manifest-updated', { detail: { tripId: activeTrip } }),
      );
      return data;
    }
    throw new Error('Δεν υπάρχει σύνδεση με τον server');
  }
}

export async function submitPreTripInspection(items, notes) {
  const session = getDriverSession();
  if (!session?.accessToken) {
    localStorage.setItem(`safety_done_${session?.tripId}`, JSON.stringify(items));
    return { ok: true, local: true, cleared_for_shift: true, status: 'completed' };
  }
  try {
    const res = await fetch(`${getApiBase()}/api/driver/inspection`, {
      method: 'POST',
      headers: { ...driverSessionHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ items, notes }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      localStorage.setItem(`safety_done_${session.tripId}`, JSON.stringify(items));
      return data;
    }
  } catch {
    /* offline */
  }
  localStorage.setItem(`safety_done_${session?.tripId}`, JSON.stringify(items));
  return { ok: true, local: true, cleared_for_shift: true, status: 'completed' };
}

export async function uploadDriverExpense({ amount, category, description, receiptFile }) {
  const session = getDriverSession();
  if (!session?.accessToken) {
    const queue = JSON.parse(localStorage.getItem('driver_expense_queue') || '[]');
    queue.push({ amount, category, description, tripId: session?.tripId, at: Date.now() });
    localStorage.setItem('driver_expense_queue', JSON.stringify(queue));
    return { ok: true, queued: true };
  }

  const form = new FormData();
  form.append('amount', String(amount));
  form.append('category', category);
  if (description) form.append('description', description);
  if (receiptFile) form.append('receipt', receiptFile);

  try {
    const res = await fetch(`${getApiBase()}/api/expenses/upload`, {
      method: 'POST',
      headers: driverSessionHeaders(),
      body: form,
    });
    if (res.ok) return res.json();
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || 'Upload failed');
  } catch (err) {
    if (err.message && err.message !== 'Upload failed') throw err;
    const queue = JSON.parse(localStorage.getItem('driver_expense_queue') || '[]');
    queue.push({ amount, category, description, tripId: session.tripId, at: Date.now() });
    localStorage.setItem('driver_expense_queue', JSON.stringify(queue));
    return { ok: true, queued: true };
  }
}

function sosErrorMessage(detail, fallback = 'Αποτυχία αποστολής SOS') {
  if (typeof detail === 'string' && detail.trim()) return detail;
  if (Array.isArray(detail) && detail[0]?.msg) return String(detail[0].msg);
  return fallback;
}

export async function triggerSosAlert({ lat, lng, accuracy_m, photoFile, message }) {
  const session = getDriverSession();
  // Never fake success — office must actually receive the alert.
  if (!session?.accessToken) {
    throw new Error('Δεν είστε συνδεδεμένος — ξανασυνδεθείτε και ξαναστείλτε SOS');
  }

  if (photoFile) {
    const form = new FormData();
    form.append('lat', String(lat ?? 0));
    form.append('lng', String(lng ?? 0));
    if (accuracy_m != null) form.append('accuracy_m', String(accuracy_m));
    if (message) form.append('message', message);
    form.append('incident_type', 'sos');
    form.append('photo', photoFile);
    const res = await fetch(`${getApiBase()}/api/telemetry/sos/upload`, {
      method: 'POST',
      headers: driverSessionHeaders(),
      body: form,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(sosErrorMessage(data.detail));
    return data;
  }

  const res = await fetch(`${getApiBase()}/api/telemetry/sos`, {
    method: 'POST',
    headers: { ...driverSessionHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      lat: lat ?? 0,
      lng: lng ?? 0,
      accuracy_m,
      message,
      incident_type: 'sos',
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(sosErrorMessage(data.detail));
  return data;
}

export async function reportDriverIssue(payload) {
  const session = getDriverSession();
  if (!session?.accessToken) {
    throw new Error('Δεν είστε συνδεδεμένος — ξανασυνδεθείτε για αναφορά');
  }
  const res = await fetch(`${getApiBase()}/api/telemetry/sos`, {
    method: 'POST',
    headers: { ...driverSessionHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      lat: payload.lat ?? 0,
      lng: payload.lng ?? 0,
      accuracy_m: payload.accuracy_m,
      incident_type: payload.type || 'incident',
      message: `Driver report: ${payload.type}`,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(sosErrorMessage(data.detail, 'Αποτυχία αναφοράς'));
  return { ok: true, ticketId: data.alert_id, alert_id: data.alert_id };
}

/** @deprecated use triggerSosAlert */
export async function triggerSos() {
  return triggerSosAlert({ lat: 0, lng: 0, message: 'SOS (legacy)' });
}

export async function submitDriverExpense(form) {
  const session = getDriverSession();
  const driverId = session?.driverId;
  if (!driverId || !session?.accessToken) {
    return { ok: true, local: true, id: `local-exp-${Date.now()}` };
  }
  try {
    const res = await fetch(`${getApiBase()}/api/v1/drivers/${driverId}/expenses`, {
      method: 'POST',
      headers: {
        ...driverSessionHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: form.amount,
        category: form.category,
        trip_id: session.tripId,
        description: form.description,
        receipt_ref: form.receiptRef,
      }),
    });
    if (res.ok) return res.json();
  } catch {
    /* queue offline */
  }
  const queue = JSON.parse(localStorage.getItem('driver_expense_queue') || '[]');
  queue.push({ ...form, tripId: session.tripId, at: Date.now() });
  localStorage.setItem('driver_expense_queue', JSON.stringify(queue));
  return { ok: true, queued: true };
}

export async function submitSafetyChecklist(verificationId, items) {
  const session = getDriverSession();
  const driverId = session?.driverId || 'master-qr-driver';
  if (!session?.accessToken) {
    localStorage.setItem(`safety_done_${session?.tripId}`, JSON.stringify(items));
    return { ok: true, local: true };
  }
  try {
    let vid = verificationId;
    if (!vid) {
      const startRes = await fetch(
        `${getApiBase()}/api/v1/drivers/${driverId}/safety-checklist/start`,
        {
          method: 'POST',
          headers: { ...driverSessionHeaders(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ trip_id: session.tripId, driver_id: driverId }),
        },
      );
      if (startRes.ok) {
        const started = await startRes.json();
        vid = started.id;
      }
    }
    if (vid) {
      const res = await fetch(
        `${getApiBase()}/api/v1/drivers/${driverId}/safety-checklist/submit`,
        {
          method: 'POST',
          headers: { ...driverSessionHeaders(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ verification_id: vid, items }),
        },
      );
      if (res.ok) return res.json();
    }
  } catch {
    /* offline */
  }
  localStorage.setItem(`safety_done_${session?.tripId}`, JSON.stringify(items));
  return { ok: true, local: true };
}

export function getDaySummaryStats(manifest) {
  const boardedList = Array.isArray(manifest?.boarded_passengers)
    ? manifest.boarded_passengers
    : [];
  const boarded = manifest?.boarded_count ?? boardedList.length;
  const session = getDriverSession();
  return {
    totalKm: session?.totalKm ?? 142,
    passengersBoarded: boarded,
    boardedPassengers: boardedList,
    tripId: session?.tripId,
  };
}

/** Driver ↔ office chat */
export async function fetchDriverChatMessages({ after } = {}) {
  const q = after ? `?after=${encodeURIComponent(after)}` : '';
  const res = await fetch(`${getApiBase()}/api/driver/chat/messages${q}`, {
    headers: driverSessionHeaders(),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || 'Αποτυχία φόρτωσης chat');
  }
  return res.json();
}

export async function sendDriverChatMessage(body) {
  const res = await fetch(`${getApiBase()}/api/driver/chat/messages`, {
    method: 'POST',
    headers: { ...driverSessionHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ body }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || 'Αποτυχία αποστολής');
  }
  return res.json();
}

export async function markDriverChatRead() {
  const res = await fetch(`${getApiBase()}/api/driver/chat/read`, {
    method: 'POST',
    headers: driverSessionHeaders(),
  });
  if (!res.ok) return { ok: false };
  return res.json();
}
