/** Ticket checkout helpers — pending methods, card readiness, no demo wallets. */

export const INSTANT_CARD_METHOD = 'card';

export const PENDING_TICKET_METHODS = new Set([
  'card',
  'bank_transfer',
  'cash_office',
  'cash_on_bus',
  'cash',
  'cash_driver',
  'cash_at_office',
]);

export function isPendingTicketMethod(methodId) {
  const id = String(methodId || '').trim().toLowerCase();
  if (!id) return true;
  if (PENDING_TICKET_METHODS.has(id)) return true;
  return id.includes('bank') || id.includes('cash') || id.includes('card') || id.includes('μετρητ');
}

export function ticketCardCheckoutEnabled(config) {
  const key = String(config?.publishable_key || config?.publishableKey || '').trim();
  return Boolean(config?.checkout_ready && key);
}

export function filterTicketPaymentMethods(methods, { cardReady } = {}) {
  return (methods || []).filter((method) => {
    const id = String(method?.id || '');
    if (id === 'paypal' || id === 'apple') return false;
    if (id === 'card' && cardReady === false) return false;
    return true;
  });
}

export function pendingCheckoutStatusLabel(methodId) {
  if (methodId === 'bank_transfer') return 'PENDING (Bank Transfer)';
  if (methodId === 'cash_office') return 'PENDING (Μετρητά — γκισέ)';
  if (methodId === 'cash_on_bus') return 'PENDING (Μετρητά στο λεωφορείο)';
  if (methodId === 'card') return 'PENDING (Κάρτα)';
  return 'PENDING';
}
