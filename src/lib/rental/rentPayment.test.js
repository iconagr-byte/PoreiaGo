/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';
import {
  PAYMENT_PLAN_DEPOSIT,
  PAYMENT_PLAN_FULL,
  RENT_PAYMENT_CASH,
  buildRentPaymentStatusLabel,
  getRentPaymentMethods,
  getRentPaymentPlans,
  rentAmountDueNow,
  rentCardCheckoutEnabled,
  summarizeRentPayment,
} from './rentPayment.js';

const bankSettings = {
  checkout_deposit_enabled: true,
  checkout_deposit_percent: 30,
  checkout_bank_transfer_enabled: true,
  checkout_bank_iban: 'GR1601101250000000012300695',
};

describe('rent payment helpers', () => {
  it('offers full and deposit plans when deposits are enabled', () => {
    expect(getRentPaymentPlans(30, true)).toHaveLength(2);
    expect(getRentPaymentPlans(30, false)).toHaveLength(1);
  });

  it('never offers demo PayPal or Apple Pay', () => {
    const methods = getRentPaymentMethods(bankSettings, { cardReady: true });
    expect(methods.some((m) => m.id === 'paypal')).toBe(false);
    expect(methods.some((m) => m.id === 'apple')).toBe(false);
    expect(methods.some((m) => m.id === 'card')).toBe(true);
    expect(methods.some((m) => m.id === RENT_PAYMENT_CASH)).toBe(true);
    expect(methods.some((m) => m.id === 'bank_transfer')).toBe(true);
  });

  it('hides card checkout when Stripe is not configured', () => {
    const methods = getRentPaymentMethods(bankSettings, { cardReady: false });
    expect(methods.some((m) => m.id === 'card')).toBe(false);
    expect(methods.some((m) => m.id === RENT_PAYMENT_CASH)).toBe(true);
    expect(methods.some((m) => m.id === 'bank_transfer')).toBe(true);
  });

  it('requires a publishable key before card checkout is ready', () => {
    expect(rentCardCheckoutEnabled({ checkout_ready: true, publishable_key: '' })).toBe(false);
    expect(rentCardCheckoutEnabled({ checkout_ready: false, publishable_key: 'pk_test_x' })).toBe(
      false,
    );
    expect(rentCardCheckoutEnabled({ checkout_ready: true, publishable_key: 'pk_test_x' })).toBe(
      true,
    );
  });

  it('computes amount due for full, deposit, and cash plans', () => {
    expect(rentAmountDueNow(100, PAYMENT_PLAN_FULL, 'card')).toBe(100);
    expect(rentAmountDueNow(100, PAYMENT_PLAN_DEPOSIT, 'card', 30)).toBe(30);
    expect(rentAmountDueNow(100, PAYMENT_PLAN_FULL, RENT_PAYMENT_CASH)).toBe(0);
  });

  it('summarizes a deposit card payment', () => {
    const sum = summarizeRentPayment({
      totalEur: 200,
      plan: PAYMENT_PLAN_DEPOSIT,
      methodId: 'card',
      depositPercent: 30,
    });
    expect(sum.amountPaid).toBe(60);
    expect(sum.balanceDue).toBe(140);
    expect(buildRentPaymentStatusLabel(PAYMENT_PLAN_FULL, RENT_PAYMENT_CASH)).toMatch(/Μετρητά/);
  });
});
