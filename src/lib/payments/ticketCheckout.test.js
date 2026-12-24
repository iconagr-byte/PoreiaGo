/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';
import { getCheckoutPaymentMethods } from './bankTransfer.js';
import {
  filterTicketPaymentMethods,
  isPendingTicketMethod,
  pendingCheckoutStatusLabel,
  ticketCardCheckoutEnabled,
} from './ticketCheckout.js';

describe('ticket checkout payment methods', () => {
  it('never offers demo PayPal or Apple Pay', () => {
    const methods = getCheckoutPaymentMethods({
      checkout_deposit_enabled: true,
      checkout_bank_iban: 'GR1601101250000000012300695',
    });
    expect(methods.some((m) => m.id === 'paypal')).toBe(false);
    expect(methods.some((m) => m.id === 'apple')).toBe(false);
    expect(methods.some((m) => m.id === 'card')).toBe(true);
  });

  it('hides card checkout when Stripe is not configured', () => {
    const methods = filterTicketPaymentMethods(
      [
        { id: 'card', label: 'Κάρτα' },
        { id: 'paypal', label: 'PayPal' },
        { id: 'bank_transfer', label: 'Τράπεζα' },
      ],
      { cardReady: false },
    );
    expect(methods.map((m) => m.id)).toEqual(['bank_transfer']);
  });

  it('treats card, bank, and cash as pending until capture', () => {
    expect(isPendingTicketMethod('card')).toBe(true);
    expect(isPendingTicketMethod('bank_transfer')).toBe(true);
    expect(isPendingTicketMethod('cash_office')).toBe(true);
    expect(isPendingTicketMethod('cash_on_bus')).toBe(true);
    expect(pendingCheckoutStatusLabel('bank_transfer')).toMatch(/PENDING/);
    expect(pendingCheckoutStatusLabel('cash_office')).toMatch(/PENDING/);
  });

  it('requires a publishable key before card checkout is ready', () => {
    expect(ticketCardCheckoutEnabled({ checkout_ready: true, publishable_key: '' })).toBe(false);
    expect(
      ticketCardCheckoutEnabled({ checkout_ready: true, publishable_key: 'pk_test_x' }),
    ).toBe(true);
  });
});
