/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/saasApi.js', () => ({
  getSaasTenantId: () => 'tenant-1',
  saasCreateGuestBooking: vi.fn(async () => ({
    id: '11111111-1111-1111-1111-111111111111',
    reference_code: 'BK-PEND1',
    amount_paid: 0,
    total_price: 40,
    payment_status: 'pending',
    status: 'pending',
  })),
  syncTicketForBoarding: vi.fn(async () => ({})),
}));

vi.mock('../wallet/walletTenantSeal.js', () => ({
  getWalletTenantId: () => 'tenant-1',
  filterBookingsForWalletOffice: (rows) => rows,
  walletOfficeStorageKey: (base) => base,
}));

vi.mock('../admin/officeTenantStore.js', () => ({
  isAuthenticatedOfficeSession: () => false,
  officeStorageKey: (base) => base,
}));

vi.mock('../customers/customerStore.js', () => ({
  ensureCustomerForPassenger: () => ({ id: 'c1' }),
}));

vi.mock('../trips/tripStore.js', () => ({
  loadTrips: () => [],
}));

vi.mock('../../services/growthApi.js', () => ({
  dispatchPartnerEvent: vi.fn(async () => ({})),
}));

vi.mock('../../services/customerBookingsApi.js', () => ({
  fetchAllBookingsFromServer: vi.fn(async () => []),
  fetchMyBookingsFromServer: vi.fn(async () => []),
  upsertBookingOnServer: vi.fn(async (b) => b),
}));

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

describe('createBookingFromCheckout pending settlement', () => {
  beforeEach(() => {
    store.clear();
  });

  it('keeps bank transfer bookings unpaid and pending', async () => {
    const { createBookingFromCheckout } = await import('./bookingStore.js');
    const booking = await createBookingFromCheckout({
      trip: { id: 91001, title: 'Καλαμάτα', departureTime: '2026-07-01T08:00:00Z' },
      seats: '5A',
      total: 40,
      amountPaid: 40,
      paymentMethod: 'bank_transfer',
      passenger: { name: 'Μαρία', email: 'maria@example.com', phone: '6900000000' },
    });
    expect(booking.amountPaid).toBe(0);
    expect(booking.status).toBe('Εκκρεμής');
    expect(String(booking.paymentStatus).toUpperCase()).toContain('PENDING');
    expect(booking.boardingPassIssued).toBe(false);
  });

  it('does not send a captured card amount to the guest booking API', async () => {
    const { saasCreateGuestBooking } = await import('../../services/saasApi.js');
    const { createBookingFromCheckout } = await import('./bookingStore.js');
    await createBookingFromCheckout({
      trip: { id: 91001, title: 'Καλαμάτα', departureTime: '2026-07-01T08:00:00Z' },
      seats: '5A',
      total: 40,
      amountPaid: 40,
      paymentMethod: 'card',
      passenger: { name: 'Μαρία', email: 'maria@example.com', phone: '6900000000' },
    });
    expect(saasCreateGuestBooking).toHaveBeenCalled();
    const payload = saasCreateGuestBooking.mock.calls.at(-1)[0];
    expect(payload.amountEur).toBe(0);
  });
});
