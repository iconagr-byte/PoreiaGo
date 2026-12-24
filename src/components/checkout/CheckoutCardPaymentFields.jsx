import { forwardRef, memo, useEffect, useImperativeHandle, useRef, useState } from 'react';

let stripePromiseCache = null;

async function loadStripeJs(publishableKey) {
  if (!publishableKey) return null;
  const mod = await import('@stripe/stripe-js');
  if (!stripePromiseCache) {
    stripePromiseCache = mod.loadStripe(publishableKey);
  }
  return stripePromiseCache;
}

/**
 * Stripe Payment Element for ticket checkout.
 * Raw PAN/CVV never enter React state — Stripe.js hosts the card fields.
 */
const CheckoutCardPaymentFields = memo(
  forwardRef(function CheckoutCardPaymentFields(
    { publishableKey, amountCents, disabled = false },
    ref,
  ) {
    const mountRef = useRef(null);
    const stripeRef = useRef(null);
    const elementsRef = useRef(null);
    const paymentRef = useRef(null);
    const [ready, setReady] = useState(false);
    const [loadError, setLoadError] = useState('');

    useEffect(() => {
      let cancelled = false;
      setReady(false);
      setLoadError('');
      (async () => {
        try {
          const stripe = await loadStripeJs(publishableKey);
          if (cancelled || !stripe || !mountRef.current) return;
          stripeRef.current = stripe;
          const elements = stripe.elements({
            mode: 'payment',
            amount: Math.max(50, Number(amountCents) || 50),
            currency: 'eur',
            appearance: { theme: 'stripe' },
          });
          const payment = elements.create('payment');
          payment.mount(mountRef.current);
          elementsRef.current = elements;
          paymentRef.current = payment;
          setReady(true);
        } catch (err) {
          if (!cancelled) {
            setLoadError(err?.message || 'Αποτυχία φόρτωσης Stripe');
          }
        }
      })();
      return () => {
        cancelled = true;
        try {
          paymentRef.current?.unmount?.();
        } catch {
          /* ignore */
        }
        paymentRef.current = null;
        elementsRef.current = null;
      };
    }, [publishableKey, amountCents]);

    useImperativeHandle(
      ref,
      () => ({
        isReady: () => ready,
        confirmPayment: async (clientSecret) => {
          const stripe = stripeRef.current;
          const elements = elementsRef.current;
          if (!stripe || !elements) {
            throw new Error('Η φόρμα κάρτας δεν είναι έτοιμη');
          }
          const submitResult = await elements.submit();
          if (submitResult?.error) {
            throw new Error(submitResult.error.message || 'Ελέγξτε τα στοιχεία κάρτας');
          }
          const { error, paymentIntent } = await stripe.confirmPayment({
            elements,
            clientSecret,
            redirect: 'if_required',
          });
          if (error) {
            throw new Error(error.message || 'Η πληρωμή απέτυχε');
          }
          return paymentIntent;
        },
      }),
      [ready],
    );

    if (!publishableKey) {
      return (
        <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
          Οι πληρωμές με κάρτα δεν είναι διαθέσιμες. Επιλέξτε τραπεζική κατάθεση.
        </p>
      );
    }

    return (
      <div
        className="space-y-3 p-4 rounded-xl bg-surface-container-low border border-surface-container"
        style={{ touchAction: 'manipulation' }}
      >
        <div ref={mountRef} className="min-h-[180px]" aria-disabled={disabled} />
        {!ready && !loadError ? (
          <p className="text-xs text-on-surface-variant">Φόρτωση ασφαλούς φόρμας κάρτας…</p>
        ) : null}
        {loadError ? <p className="text-xs text-red-700">{loadError}</p> : null}
      </div>
    );
  }),
);

export default CheckoutCardPaymentFields;
