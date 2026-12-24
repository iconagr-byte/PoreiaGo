import { mockBookings } from '../../data/mockData.js';
import { ensureCustomerForPassenger } from '../customers/customerStore.js';
import { loadTrips } from '../trips/tripStore.js';
import {
  getSaasTenantId,
  saasCreateGuestBooking,
  syncTicketForBoarding,
} from '../../services/saasApi.js';
import { findSeatConflicts, seatsTakenForTrip } from '../seats/occupiedSeats.js';
import { dispatchPartnerEvent } from '../../services/growthApi.js';
import { API_BASE } from '../../config/api.js';
import { getCustomerToken } from '../auth.js';
import {
  cancelAdminBooking,
  deleteAdminBooking,
  patchAdminBooking,
} from '../../services/adminBookingsApi.js';
import { confirmBankDepositSecure, recordCashPaymentSecure } from '../../services/paymentSettingsApi.js';
import {
  notifyPaymentConfirmationSafe,
  PAYMENT_NOTIFY_EVENTS,
} from '../../services/paymentNotificationApi.js';
import {
  fetchAllBookingsFromServer,
  fetchMyBookingsFromServer,
  upsertBookingOnServer,
} from '../../services/customerBookingsApi.js';
import { CHECK_IN } from './constants.js';
import { localIdFromReference } from './bookingIds.js';
import {
  buildPaymentMethodLabel,
  buildPaymentStatusLabel,
  computeDepositSplit,
  normalizeDepositPercent,
  PAYMENT_PLAN_DEPOSIT,
  PAYMENT_PLAN_FULL,
  roundMoney,
} from '../payments/depositPayment.js';
import { PAYMENT_METHOD_BANK } from '../payments/bankTransfer.js';
import { isPendingTicketMethod, pendingCheckoutStatusLabel } from '../payments/ticketCheckout.js';
import {
  isAuthenticatedOfficeSession,
  officeStorageKey,
} from '../admin/officeTenantStore.js';
import { stripDemoBookings } from '../admin/demoCatalog.js';
import {
  filterBookingsForWalletOffice,
  getWalletTenantId,
  walletOfficeStorageKey,
} from '../wallet/walletTenantSeal.js';

const STORAGE_KEY_BASE = 'aerostride_bookings_v1';

function storageKey() {
  // Customer My Wallet: namespace by sealed office. Admin sessions keep officeStorageKey.
  if (!isAuthenticatedOfficeSession() && getWalletTenantId()) {
    return walletOfficeStorageKey(STORAGE_KEY_BASE);
  }
  return officeStorageKey(STORAGE_KEY_BASE);
}

/**
 * @typedef {typeof mockBookings[0] & {
 *   tripId?: number,
 *   checkInStatus?: string,
 *   qrIssuedAt?: string,
 * }} BookingRecord
 */

export function isBookingPaid(booking) {
  if (!booking) return false;
  const ps = String(booking.paymentStatus || '').toUpperCase();
  return (
    ps.includes('PAID') ||
    ps.includes('DEPOSIT') ||
    ps.includes('ΠΡΟΚΑΤΑΒΟΛ') ||
    booking.status === 'Επιβεβαιωμένη' ||
    booking.status === 'CONFIRMED'
  );
}

export function isBookingFullyPaid(booking) {
  if (!booking) return false;
  if (Number(booking.balanceDue) > 0) return false;
  return isBookingPaid(booking);
}

export function isBookingCancelled(booking) {
  if (!booking) return false;
  const ps = String(booking.paymentStatus || '').toUpperCase();
  const cs = String(booking.checkInStatus || '').toUpperCase();
  return ps.includes('CANCELLED') || cs === 'CANCELLED' || booking.status === 'Ακυρωμένη';
}

function tripIdFromTitle(title) {
  const trip = loadTrips().find((t) => t.title === title);
  return trip?.id ?? 0;
}

function seedTripIds(bookings) {
  return bookings.map((b) => ({
    checkInStatus: b.checkedIn ? CHECK_IN.CHECKED_IN : CHECK_IN.NONE,
    tripId: b.tripId ?? tripIdFromTitle(b.tripTitle) ?? 0,
    ...b,
  }));
}

/** Συγχώνευση server/local κρατήσεων στο localStorage cache. */
export function mergeBookingsIntoStore(incoming) {
  if (!incoming?.length) return loadBookings();
  const map = new Map(loadBookings().map((b) => [b.id, b]));
  for (const b of incoming) {
    // Server (Postgres) wins on conflict — never keep stale local seats over remote.
    map.set(b.id, { ...(map.get(b.id) || {}), ...b });
  }
  const merged = [...map.values()];
  saveBookings(merged);
  return merged;
}

/**
 * Replace one customer's bookings with the Postgres-reconciled wallet list.
 * Drops orphans / inflated seat lists that localStorage invented.
 */
export function replaceCustomerBookingsInStore(email, remoteBookings) {
  const key = String(email || '').trim().toLowerCase();
  const others = loadBookings().filter(
    (b) => String(b.email || '').toLowerCase() !== key,
  );
  const incoming = Array.isArray(remoteBookings) ? remoteBookings.filter(Boolean) : [];
  const stamped = incoming.map((b) => ({
    ...b,
    email: key || b.email,
  }));
  saveBookings([...others, ...stamped]);
  return stamped;
}

/** Control Panel — φόρτωση από server. */
export async function loadAllBookingsAsync() {
  try {
    const remote = await fetchAllBookingsFromServer();
    if (remote.length) mergeBookingsIntoStore(remote);
  } catch (err) {
    console.warn('[bookings] server load failed, using cache', err);
  }
  return loadBookings();
}

/** My Wallet — pull Postgres-reconciled bookings (desktop source of truth). */
export async function loadBookingsForCustomer(email) {
  const key = String(email || '').trim().toLowerCase();
  const sealed = getWalletTenantId();
  const localForUser = filterBookingsForWalletOffice(
    loadBookings().filter((b) => String(b.email || '').toLowerCase() === key),
    sealed,
  );

  if (!getCustomerToken()) {
    return localForUser;
  }

  try {
    // Pull-first — never push inflated localStorage seats to the server.
    const remote = await fetchMyBookingsFromServer();
    const sealedRemote = filterBookingsForWalletOffice(remote, sealed);
    replaceCustomerBookingsInStore(key, sealedRemote);
    return filterBookingsForWalletOffice(
      loadBookings().filter((b) => String(b.email || '').toLowerCase() === key),
      sealed,
    );
  } catch (err) {
    console.warn('[bookings] customer pull failed', err);
    return localForUser;
  }
}

async function pushBookingToServer(booking) {
  if (!getCustomerToken() || !booking) return booking;
  try {
    const saved = await upsertBookingOnServer(booking);
    mergeBookingsIntoStore([saved]);
    return saved;
  } catch (err) {
    console.warn('[bookings] push to server failed', err);
    return booking;
  }
}

export function loadBookings() {
  try {
    const raw = localStorage.getItem(storageKey());
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        if (isAuthenticatedOfficeSession()) {
          const clean = stripDemoBookings(parsed);
          if (clean.length !== parsed.length) {
            try {
              saveBookings(clean);
            } catch {
              /* ignore */
            }
          }
          return clean;
        }
        return parsed;
      }
    }
  } catch {
    /* fall through */
  }

  // Authenticated office: never inject platform demo bookings.
  if (isAuthenticatedOfficeSession()) {
    return [];
  }

  const seeded = seedTripIds(mockBookings);
  saveBookings(seeded);
  return seeded;
}

/** @param {BookingRecord[]} bookings */
export function saveBookings(bookings) {
  localStorage.setItem(storageKey(), JSON.stringify(bookings));
}

/** @param {string} bookingId */
export function getBookingById(bookingId) {
  const all = loadBookings();
  return (
    all.find((b) => b.id === bookingId || b.saasBookingId === bookingId) ?? null
  );
}

/**
 * @param {string} bookingId
 * @param {Partial<BookingRecord>} patch
 */
export function updateBooking(bookingId, patch) {
  const all = loadBookings();
  const idx = all.findIndex((b) => b.id === bookingId);
  if (idx === -1) return null;
  all[idx] = { ...all[idx], ...patch };
  saveBookings(all);
  return all[idx];
}

export function markCheckedIn(bookingId, status = CHECK_IN.BOARDED) {
  return updateBooking(bookingId, {
    checkInStatus: status,
    checkedIn: true,
    checkedInAt: new Date().toISOString(),
  });
}

export async function markCheckedInAsync(bookingId, status = CHECK_IN.BOARDED) {
  const booking = getBookingById(bookingId);
  const key =
    booking?.saasBookingId || booking?.pnr || booking?.ticketRef || bookingId;
  try {
    const saved = await patchAdminBooking(key, {
      checkedIn: true,
      checkInStatus: status,
    });
    mergeBookingsIntoStore([saved]);
    return saved;
  } catch {
    return markCheckedIn(bookingId, status);
  }
}

/** @param {BookingRecord} booking */
export function addBooking(booking) {
  const all = loadBookings();
  all.push(booking);
  saveBookings(all);
  return booking;
}

function randomPnr() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 10; i += 1) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

function buildLocalBooking({
  trip,
  seats,
  total,
  passenger,
  paymentMethod,
  paymentPlan = PAYMENT_PLAN_FULL,
  amountPaid,
  balanceDue,
  depositPercent,
  saasMeta,
  extras = [],
  extrasTotal = 0,
  seatSubtotal = null,
  bookingSource = 'Website (B2C)',
  agentName = 'Online Auto',
}) {
  const email = passenger.email.trim().toLowerCase();
  const customer = ensureCustomerForPassenger(passenger);
  const seatList = seats.split(',').map((s) => s.trim()).filter(Boolean);
  const pct = normalizeDepositPercent(depositPercent);
  const split = computeDepositSplit(total, pct);
  const unpaidHold = isPendingTicketMethod(paymentMethod);
  const paidNow = unpaidHold
    ? 0
    : roundMoney(amountPaid ?? (paymentPlan === PAYMENT_PLAN_DEPOSIT ? split.depositAmount : total));
  const remaining = unpaidHold
    ? roundMoney(total)
    : roundMoney(
        balanceDue ?? (paymentPlan === PAYMENT_PLAN_DEPOSIT ? split.balanceDue : 0),
      );
  const taxes = Math.round(total * 0.24 * 100) / 100;
  const basePrice = Math.round((total - taxes) * 100) / 100;
  const now = new Date();
  let paymentLabel = unpaidHold
    ? pendingCheckoutStatusLabel(paymentMethod)
    : buildPaymentStatusLabel(paymentPlan, paymentMethod, pct);
  const paymentMethodLabel = buildPaymentMethodLabel(paymentPlan, paymentMethod, pct);
  const extrasList = Array.isArray(extras) ? extras : [];
  const extrasSum = roundMoney(extrasTotal || extrasList.reduce((s, x) => s + (Number(x.lineTotalEur) || 0), 0));
  const seatsTotal = roundMoney(
    seatSubtotal != null ? seatSubtotal : Math.max(0, total - extrasSum),
  );
  const extrasNote = extrasList.length
    ? `Extras: ${extrasList.map((x) => x.title).join(', ')} (€${extrasSum.toFixed(2)}).`
    : '';

  const dep = trip.departureTime ? new Date(trip.departureTime) : now;
  const ref = saasMeta?.referenceCode || randomPnr();
  const depositNote =
    paymentPlan === PAYMENT_PLAN_DEPOSIT
      ? `Προκαταβολή ${pct}% (€${paidNow.toFixed(2)}) · Υπόλοιπο €${remaining.toFixed(2)} μετρητά στο λεωφορείο.`
      : '';

  return {
    id: saasMeta?.referenceCode
      ? localIdFromReference(saasMeta.referenceCode)
      : saasMeta?.saasBookingId
        ? `B-${String(saasMeta.saasBookingId).slice(0, 8)}`
        : `B-${Date.now()}`,
    saasBookingId: saasMeta?.saasBookingId || null,
    customerId: customer.id,
    customerName: passenger.name.trim(),
    ...(Array.isArray(passenger.passengers) && passenger.passengers.length
      ? { passengers: passenger.passengers }
      : {}),
    tripTitle: trip.title,
    tripId: trip.id,
    date: dep.toISOString().slice(0, 10),
    time: dep.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' }),
    seats: seatList,
    seat: seatList.join(', '),
    price: total,
    seatSubtotal: seatsTotal,
    extras: extrasList,
    extrasTotal: extrasSum,
    amountPaid: paidNow,
    balanceDue: remaining,
    paymentPlan,
    depositPercent: pct,
    balanceDueMethod: remaining > 0 ? 'cash_on_bus' : null,
    status: unpaidHold ? 'Εκκρεμής' : 'Επιβεβαιωμένη',
    checkInStatus: CHECK_IN.NONE,
    checkedIn: false,
    phone: passenger.phone.trim(),
    email,
    dietary: 'Καμία',
    luggage: '1 Μικρή Αποσκευή',
    paymentStatus: paymentLabel,
    paymentMethod: paymentMethodLabel,
    paymentDate: now.toISOString().replace('T', ' ').slice(0, 19),
    notes: [saasMeta?.syncedToSaas ? 'Συγχρονισμένο με SaaS API' : '', depositNote, extrasNote]
      .filter(Boolean)
      .join(' '),
    boardingPassIssued: !unpaidHold,
    pnr: ref,
    ticketRef: saasMeta?.ticketRef || saasMeta?.referenceCode || null,
    transactionId: saasMeta?.saasBookingId
      ? `TXN-${saasMeta.saasBookingId}`
      : `TXN-${Date.now()}`,
    invoiceNumber: `INV-${now.getFullYear()}-${String(Date.now()).slice(-6)}`,
    basePrice,
    taxes,
    bookingSource: bookingSource || 'Website (B2C)',
    agentName: agentName || 'Online Auto',
    syncedToSaas: Boolean(saasMeta?.syncedToSaas),
  };
}

function applyBankTransferPending(
  booking,
  { paymentMethod, amountDue, paymentPlan, depositPercent, busBalanceDue = 0, bankAccountId = null },
) {
  if (isPendingTicketMethod(paymentMethod) && paymentMethod !== PAYMENT_METHOD_BANK) {
    return {
      ...booking,
      status: 'Εκκρεμής',
      amountPaid: 0,
      balanceDue: roundMoney(booking.price || amountDue),
      paymentStatus: pendingCheckoutStatusLabel(paymentMethod),
      boardingPassIssued: false,
    };
  }
  if (paymentMethod !== PAYMENT_METHOD_BANK) return booking;
  const pct = normalizeDepositPercent(depositPercent);
  const bankDue = roundMoney(amountDue);
  const busNote =
    paymentPlan === PAYMENT_PLAN_DEPOSIT && busBalanceDue > 0
      ? ` Υπόλοιπο €${roundMoney(busBalanceDue).toFixed(2)} μετρητά στο λεωφορείο μετά την κατάθεση.`
      : '';
  return {
    ...booking,
    status: 'Εκκρεμής',
    amountPaid: 0,
    balanceDue: bankDue,
    bankAccountId: bankAccountId || null,
    balanceDueMethod: paymentPlan === PAYMENT_PLAN_DEPOSIT && busBalanceDue > 0 ? 'cash_on_bus' : 'bank_transfer',
    paymentStatus: buildPaymentStatusLabel(paymentPlan, PAYMENT_METHOD_BANK, pct),
    paymentMethod: buildPaymentMethodLabel(paymentPlan, PAYMENT_METHOD_BANK, pct),
    notes: `${booking.notes || ''} Αναμένεται τραπεζική κατάθεση €${bankDue.toFixed(2)} · αιτιολογία ${booking.pnr || '—'}.${busNote}`.trim(),
    boardingPassIssued: false,
  };
}

/**
 * Δημιουργία κράτησης μετά το checkout — SaaS API πρώτα, localStorage fallback.
 * @param {{ trip: object, seats: string, total: number, amountPaid?: number, balanceDue?: number, paymentPlan?: string, passenger: { name: string, email: string, phone: string }, paymentMethod: string }} input
 */
export async function createBookingFromCheckout({
  trip,
  seats,
  total,
  amountPaid,
  balanceDue,
  paymentPlan = PAYMENT_PLAN_FULL,
  depositPercent,
  passenger,
  paymentMethod,
  bankAccountId = null,
  extras = [],
  extrasTotal = 0,
  seatSubtotal = null,
  bookingSource,
  agentName,
}) {
  const seatList = seats.split(',').map((s) => s.trim()).filter(Boolean);
  const localConflicts = findSeatConflicts(seatList, seatsTakenForTrip(trip, loadBookings()));
  if (localConflicts.length) {
    throw new Error(`Οι θέσεις είναι ήδη κατειλημμένες: ${localConflicts.join(', ')}`);
  }
  const pct = normalizeDepositPercent(depositPercent);
  const split = computeDepositSplit(total, pct);
  const paidNow = roundMoney(
    amountPaid ?? (paymentPlan === PAYMENT_PLAN_DEPOSIT ? split.depositAmount : total),
  );
  const remaining = roundMoney(
    balanceDue ?? (paymentPlan === PAYMENT_PLAN_DEPOSIT ? split.balanceDue : 0),
  );
  const paymentMethodMeta = buildPaymentMethodLabel(paymentPlan, paymentMethod, pct);
  // Wallet sealed office wins over marketing DEV tenant / empty SaaS session.
  // Host can still resolve Achillio when both are empty (Capacitor → office API).
  const tenantId = getWalletTenantId() || getSaasTenantId() || null;
  const extrasList = Array.isArray(extras) ? extras : [];
  const extrasSum = roundMoney(extrasTotal || 0);
  const seatsTotal = roundMoney(seatSubtotal != null ? seatSubtotal : total);
  const sourceLabel = bookingSource || 'Website (B2C)';
  const isWalletLive =
    Boolean(getWalletTenantId()) ||
    /my wallet|wallet auto/i.test(String(sourceLabel)) ||
    /wallet auto/i.test(String(agentName || ''));
  const tripExternalId = Number(trip?.id);
  const externalTripId =
    Number.isFinite(tripExternalId) && tripExternalId > 0 ? Math.trunc(tripExternalId) : null;

  // Always attempt SaaS guest create for Wallet / sealed / when tenant known.
  // Previously a 500/network failure silently wrote localStorage only — office saw 0 κρατήσεις.
  const shouldCommitSaas = isWalletLive || Boolean(tenantId);
  if (shouldCommitSaas) {
    try {
      const api = await saasCreateGuestBooking({
        tenantId: tenantId || undefined,
        passengerName: passenger.name.trim(),
        passengerEmail: passenger.email.trim(),
        seatLabel: seatList.join(', '),
        amountEur: 0,
        extras: extrasList,
        externalTripId,
        tripTitle: trip.title,
        paymentMethod: paymentMethod || paymentMethodMeta,
        phone: passenger.phone.trim(),
        seats: seatList,
        passengers: Array.isArray(passenger.passengers) ? passenger.passengers : undefined,
        billing: passenger.billing || undefined,
        paymentPlan,
        totalEur: total,
        balanceDue: remaining,
        depositPercent: pct,
        source: sourceLabel,
        agentName: agentName || 'Online Auto',
        departureAt: trip.departureTime || null,
      });
      const booking = applyBankTransferPending(
        buildLocalBooking({
          trip,
          seats,
          total,
          passenger,
          paymentMethod,
          paymentPlan,
          amountPaid: Number(api.amount_paid) || 0,
          balanceDue: Math.max(0, roundMoney((Number(api.total_price) || total) - (Number(api.amount_paid) || 0))),
          depositPercent: pct,
          extras: extrasList,
          extrasTotal: extrasSum,
          seatSubtotal: seatsTotal,
          bookingSource,
          agentName,
          saasMeta: {
            saasBookingId: api.id,
            referenceCode: api.reference_code,
            syncedToSaas: true,
          },
        }),
        {
          paymentMethod,
          amountDue: paidNow || remaining || total,
          paymentPlan,
          depositPercent: pct,
          busBalanceDue: paymentPlan === PAYMENT_PLAN_DEPOSIT ? remaining : 0,
          bankAccountId,
        },
      );
      // One-shot My Wallet activate after guest checkout (server-minted).
      if (api.wallet_activate_token) {
        booking.walletActivateToken = String(api.wallet_activate_token);
      }
      const saved = addBooking(booking);
      try {
        const sync = await syncTicketForBoarding(saved);
        if (sync?.ticket_ref) {
          updateBooking(saved.id, { ticketRef: sync.ticket_ref });
          saved.ticketRef = sync.ticket_ref;
        }
        saved.ticketSynced = true;
      } catch (syncErr) {
        console.warn('[checkout] ticket sync failed', syncErr);
      }
      dispatchPartnerEvent('booking.confirmed', {
        booking_id: saved.id,
        trip_id: trip.id,
        trip_title: trip.title,
        amount_eur: paidNow,
        total_eur: total,
        balance_due: remaining,
        payment_plan: paymentPlan,
        seats: seatList,
        passenger_email: passenger.email.trim().toLowerCase(),
      }).catch(() => {});
      await pushBookingToServer(saved);
      // Office + customer payment emails are sent server-side from POST /bookings/guest
      // when amount_paid > 0 (require_office). Skip frontend fire-and-forget to avoid duplicates.
      return saved;
    } catch (err) {
      // Seat conflict / validation — never invent a local double booking.
      if (
        err?.status === 409 ||
        err?.code === 'seat_conflict' ||
        /κατειλημ|seat.?conflict|θέσε/i.test(String(err?.message || ''))
      ) {
        throw err;
      }
      // Wallet / sealed office: never pretend success with a local-only pass.
      if (isWalletLive) {
        const msg = String(err?.message || '').trim();
        throw new Error(
          msg ||
            'Η κράτηση δεν καταχωρήθηκε στο γραφείο. Ελέγξτε τη σύνδεση και δοκιμάστε ξανά.',
        );
      }
      console.warn('[checkout] SaaS booking failed, using localStorage', err);
    }
  }

  const saved = addBooking(
    applyBankTransferPending(
      buildLocalBooking({
        trip,
        seats,
        total,
        passenger,
        paymentMethod,
        paymentPlan,
        amountPaid: paidNow,
        balanceDue: remaining,
        depositPercent: pct,
        extras: extrasList,
        extrasTotal: extrasSum,
        seatSubtotal: seatsTotal,
        bookingSource,
        agentName,
        saasMeta: null,
      }),
      {
        paymentMethod,
        amountDue: paidNow || remaining || total,
        paymentPlan,
        depositPercent: pct,
        busBalanceDue: paymentPlan === PAYMENT_PLAN_DEPOSIT ? remaining : 0,
        bankAccountId,
      },
    ),
  );
  try {
    const sync = await syncTicketForBoarding(saved);
    if (sync?.ticket_ref) {
      updateBooking(saved.id, { ticketRef: sync.ticket_ref });
      saved.ticketRef = sync.ticket_ref;
    }
    saved.ticketSynced = true;
  } catch {
    /* offline — QR falls back to bt1 local token */
  }
  await pushBookingToServer(saved);
  dispatchPartnerEvent('booking.confirmed', {
    booking_id: saved.id,
    trip_id: trip.id,
    trip_title: trip.title,
    amount_eur: paidNow,
    total_eur: total,
    balance_due: remaining,
    payment_plan: paymentPlan,
    seats: seatList,
    passenger_email: passenger.email.trim().toLowerCase(),
  }).catch(() => {});
  notifyPaymentConfirmationSafe(saved, { paymentMethod, paymentPlan });
  return saved;
}

/** Admin: ασφαλής επιβεβαίωση τραπεζικής κατάθεσης */
export async function confirmBankTransferPayment(bookingId, confirmation = {}) {
  const booking = getBookingById(bookingId);
  if (!booking) throw new Error('Δεν βρέθηκε κράτηση');

  try {
    const saved = await confirmBankDepositSecure(bookingId, confirmation);
    mergeBookingsIntoStore([saved]);
    return saved;
  } catch (err) {
    const msg = String(err?.message || '');
    const isOffline =
      msg.includes('Failed to fetch') ||
      msg.includes('NetworkError') ||
      msg.includes('503') ||
      msg.includes('Postgres unavailable');
    if (!isOffline) throw err;
    const total = roundMoney(Number(booking.price) || 0);
    const bankDue = roundMoney(Number(booking.balanceDue) || 0);
    const newPaid = bankDue > 0 ? bankDue : total;
    const pct = normalizeDepositPercent(booking.depositPercent);
    let newBalance = 0;
    let paymentStatus = 'PAID (Bank Transfer)';
    let paymentMethod = 'Τραπεζική μεταφορά';

    if (booking.paymentPlan === PAYMENT_PLAN_DEPOSIT) {
      newBalance = roundMoney(Math.max(0, total - newPaid));
      paymentStatus = `DEPOSIT ${pct}% (Bank Transfer confirmed)`;
      paymentMethod = `Τραπεζική μεταφορά · προκαταβολή ${pct}%`;
    }

    const patch = {
      status: 'Επιβεβαιωμένη',
      paymentStatus,
      paymentMethod,
      amountPaid: newPaid,
      balanceDue: newBalance,
      boardingPassIssued: true,
      notes: `${booking.notes || ''} Κατάθεση επιβεβαιώθηκε ${new Date().toLocaleString('el-GR')}.`.trim(),
    };

    try {
      const saved = await patchAdminBooking(bookingId, patch);
      mergeBookingsIntoStore([saved]);
      notifyPaymentConfirmationSafe(saved, { event: PAYMENT_NOTIFY_EVENTS.BANK_CONFIRMED });
      return saved;
    } catch {
      const local = updateBooking(bookingId, patch);
      notifyPaymentConfirmationSafe(local, { event: PAYMENT_NOTIFY_EVENTS.BANK_CONFIRMED });
      return local;
    }
  }
}

export async function recordCashPayment(bookingId, payload = {}) {
  const booking = getBookingById(bookingId);
  if (!booking) throw new Error('Δεν βρέθηκε κράτηση');

  try {
    const saved = await recordCashPaymentSecure(bookingId, payload);
    const normalized = saved.cashPayment
      ? { ...saved, lastCashAmount: payload.amount }
      : saved;
    mergeBookingsIntoStore([normalized]);
    try {
      const sync = await syncTicketForBoarding({
        ...normalized,
        paymentStatus: normalized.paymentStatus || 'PAID',
      });
      if (sync?.ticket_ref) {
        updateBooking(normalized.id, { ticketRef: sync.ticket_ref, boardingPassIssued: true });
        normalized.ticketRef = sync.ticket_ref;
        normalized.boardingPassIssued = true;
      }
    } catch (syncErr) {
      console.warn('[cash] ticket re-sync failed', syncErr);
    }
    // Cash confirmation emails (customer + office) are sent server-side.
    return normalized;
  } catch (err) {
    const msg = String(err?.message || '');
    const isOffline =
      msg.includes('Failed to fetch') ||
      msg.includes('NetworkError') ||
      msg.includes('503') ||
      msg.includes('Postgres unavailable');
    if (!isOffline) throw err;
    throw new Error('Η καταχώρηση μετρητών απαιτεί σύνδεση με τον server');
  }
}

/**
 * Remove a booking from the local office cache (all id aliases).
 * @param {string} bookingId
 */
export function removeBookingFromStore(bookingId) {
  const key = String(bookingId || '').trim();
  if (!key) return loadBookings();
  const next = loadBookings().filter((b) => {
    const ids = [b.id, b.saasBookingId, b.pnr, b.ticketRef, b.reference_code]
      .filter(Boolean)
      .map((v) => String(v));
    return !ids.includes(key);
  });
  saveBookings(next);
  return next;
}

/**
 * Μόνιμη διαγραφή κράτησης (τεστ / λάθος) — Postgres + local cache.
 * @param {string} bookingId
 */
export async function deleteBooking(bookingId) {
  const booking = getBookingById(bookingId);
  const key =
    booking?.saasBookingId ||
    booking?.pnr ||
    booking?.id ||
    bookingId;
  try {
    await deleteAdminBooking(key);
  } catch (err) {
    // Still purge local cache if server already removed it.
    if (!/404|not found|δεν βρέθηκε/i.test(String(err?.message || ''))) {
      throw err;
    }
  }
  // Drop every alias for this row from the office cache.
  for (const alias of [booking?.id, booking?.saasBookingId, booking?.pnr, bookingId]) {
    if (alias) removeBookingFromStore(alias);
  }
  try {
    const { notifyBookingsChanged } = await import('./bookingSyncEvents.js');
    notifyBookingsChanged({
      reason: 'delete',
      bookingId: booking?.id || bookingId,
    });
  } catch {
    /* ignore */
  }
  dispatchPartnerEvent('booking.deleted', {
    booking_id: booking?.id || bookingId,
    trip_id: booking?.tripId,
    trip_title: booking?.tripTitle,
    passenger_email: booking?.email,
  }).catch(() => {});
  return loadBookings();
}

/**
 * Ακύρωση κράτησης — localStorage + SQLite ticketing + partner webhook.
 * @param {string} bookingId
 */
export async function cancelBooking(bookingId) {
  const booking = getBookingById(bookingId);
  if (!booking) {
    throw new Error('Δεν βρέθηκε κράτηση');
  }
  if (isBookingCancelled(booking)) {
    return booking;
  }

  const lookupKey =
    booking.saasBookingId || booking.pnr || booking.ticketRef || bookingId;
  try {
    const fromPg = await cancelAdminBooking(lookupKey);
    mergeBookingsIntoStore([fromPg]);
    dispatchPartnerEvent('booking.cancelled', {
      booking_id: fromPg.id,
      trip_id: fromPg.tripId,
      trip_title: fromPg.tripTitle,
      passenger_email: fromPg.email,
      seats: fromPg.seats || [fromPg.seat],
    }).catch(() => {});
    return fromPg;
  } catch {
    /* fallback local + SQLite ticketing */
  }

  const updated = updateBooking(bookingId, {
    status: 'Ακυρωμένη',
    paymentStatus: 'CANCELLED',
    checkInStatus: 'CANCELLED',
    cancelledAt: new Date().toISOString(),
  });

  const ticketId = booking.saasBookingId || booking.id;
  try {
    await fetch(`${API_BASE}/api/tickets/${encodeURIComponent(ticketId)}/cancel`, {
      method: 'POST',
    });
  } catch {
    /* offline — local state still cancelled */
  }

  dispatchPartnerEvent('booking.cancelled', {
    booking_id: updated.id,
    trip_id: updated.tripId,
    trip_title: updated.tripTitle,
    passenger_email: updated.email,
    seats: updated.seats || [updated.seat],
  }).catch(() => {});

  await pushBookingToServer(updated);

  return updated;
}
