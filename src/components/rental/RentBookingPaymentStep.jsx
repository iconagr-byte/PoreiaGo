import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  getCustomerEmail,
  getCustomerName,
  getCustomerToken,
} from '../../lib/auth.js';
import { ensureCustomerForRental } from '../../lib/customers/customerStore.js';
import { enrichRentVehicle } from '../../lib/rental/rentFleetEnrichment.js';
import {
  enterNativeRentDemoWallet,
  isNativeRentDemo,
  isSoftNativeRentDemoToken,
} from '../../lib/rental/nativeRentDemo.js';
import {
  estimateBookingTotals,
  euroLabel,
  readCoverageCatalog,
  readExtrasSelection,
  readRentVehicleSnapshot,
  rentalDayCount,
  selectedExtrasLabels,
} from '../../lib/rental/rentBookingExtras.js';
import {
  navigateToRentDateSearch,
  readRentBookingPrefs,
  rentTripSearchReady,
  writeRentBookingPrefs,
} from '../../lib/rental/rentBookingSearch.js';
import { createEmbeddedWizardNavigate } from '../../lib/rental/rentWizardEmbed.js';
import { priceRentTotalsWithPromo } from '../../lib/rental/rentPromoCodes.js';
import {
  PAYMENT_PLAN_DEPOSIT,
  PAYMENT_PLAN_FULL,
  RENT_PAYMENT_CASH,
  getRentPaymentMethods,
  getRentPaymentPlans,
  rentCardCheckoutEnabled,
  summarizeRentPayment,
} from '../../lib/rental/rentPayment.js';
import {
  PAYMENT_METHOD_BANK,
  buildBankPaymentReference,
  formatIbanDisplay,
  getEnabledBankAccountsForCheckout,
  resolveBankAccount,
} from '../../lib/payments/bankTransfer.js';
import {
  confirmRentalPayment,
  createCustomerRentalBooking,
  createRentalPaymentIntent,
  fetchRentalCheckoutConfig,
} from '../../services/customerRentalApi.js';
import { fetchCheckoutSettings } from '../../services/checkoutSettingsApi.js';
import { fetchSiteAppearance } from '../../services/siteAppearanceApi.js';
import { isClientDemoFleetId } from '../../lib/rental/demoRentFleet.js';
import CheckoutCardPaymentFields from '../checkout/CheckoutCardPaymentFields.jsx';
import RentBookingStepper from './RentBookingStepper.jsx';
import RentBookingTripSummary from './RentBookingTripSummary.jsx';
import RentBookingVehicleSidebar from './RentBookingVehicleSidebar.jsx';
import RentWizardLink from './RentWizardLink.jsx';

/**
 * Final rent checkout — plan + method + complete booking CTA.
 */
export default function RentBookingPaymentStep({
  brandLabel = 'Γραφείο',
  onWizardNav,
  onBooked,
} = {}) {
  const routerNavigate = useNavigate();
  const navigate = useMemo(
    () => createEmbeddedWizardNavigate(routerNavigate, onWizardNav),
    [routerNavigate, onWizardNav],
  );
  const prefs = useMemo(() => readRentBookingPrefs(), []);
  const snap = useMemo(() => readRentVehicleSnapshot(), []);
  const vehicle = useMemo(() => (snap ? enrichRentVehicle(snap) : null), [snap]);

  const [catalog, setCatalog] = useState([]);
  const [selection, setSelection] = useState(() => readExtrasSelection(prefs));
  const [settings, setSettings] = useState(null);
  const [paymentPlan, setPaymentPlan] = useState(prefs.payment_plan || PAYMENT_PLAN_FULL);
  const [paymentMethod, setPaymentMethod] = useState(() => prefs.payment_method || 'card');
  const [bankAccountId, setBankAccountId] = useState(prefs.payment_bank_account_id || '');
  const [busy, setBusy] = useState(false);
  const [rentPayConfig, setRentPayConfig] = useState({
    checkout_ready: false,
    publishable_key: '',
  });
  const cardFieldsRef = useRef(null);
  /** Success panel after checkout — stay on payment, never dump guests to wallet login. */
  const [bookingDone, setBookingDone] = useState(null);
  const [promoOpen, setPromoOpen] = useState(() => Boolean(String(prefs.promo_code || '').trim()));
  const [promoCode, setPromoCode] = useState(() => String(prefs.promo_code || ''));
  const [promoHint, setPromoHint] = useState('');

  useEffect(() => {
    const code = String(prefs.promo_code || '').trim();
    if (!code) return;
    const check = priceRentTotalsWithPromo(
      { vehicle: 0, extras: 0, total: 100 },
      code,
    ).resolved;
    if (check.ok) setPromoHint(`Ενεργό: ${check.promo.label}`);
    else if (check.reason === 'invalid') setPromoHint('Μη έγκυρος κωδικός προσφοράς');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchCheckoutSettings(), fetchSiteAppearance(), fetchRentalCheckoutConfig()])
      .then(([checkout, appearance, payConfig]) => {
        if (cancelled) return;
        setSettings(checkout);
        setRentPayConfig(payConfig || { checkout_ready: false, publishable_key: '' });
        const { options } = readCoverageCatalog(appearance);
        setCatalog(options);
        setSelection(readExtrasSelection(readRentBookingPrefs(), options));
        if (!checkout.checkout_deposit_enabled && paymentPlan === PAYMENT_PLAN_DEPOSIT) {
          setPaymentPlan(PAYMENT_PLAN_FULL);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dayCount = rentalDayCount(prefs.start_time, prefs.end_time);
  const baseTotals = estimateBookingTotals({
    dailyRate: vehicle?.daily_rate_eur,
    days: dayCount,
    selection,
    catalog,
  });
  const { priced: totals, resolved: promoResolved } = useMemo(
    () => priceRentTotalsWithPromo(baseTotals, promoOpen ? promoCode : ''),
    // baseTotals is a fresh object each render — key on primitive fields
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [baseTotals.vehicle, baseTotals.extras, baseTotals.total, baseTotals.days, promoOpen, promoCode],
  );
  const selectedLabels = selectedExtrasLabels(selection, catalog);
  const depositPercent = settings?.checkout_deposit_percent ?? 30;
  const depositEnabled = settings?.checkout_deposit_enabled !== false;
  const plans = useMemo(
    () => getRentPaymentPlans(depositPercent, depositEnabled),
    [depositPercent, depositEnabled],
  );
  const cardCheckoutReady = rentCardCheckoutEnabled(rentPayConfig);
  const methods = useMemo(
    () => getRentPaymentMethods(settings || {}, { cardReady: cardCheckoutReady }),
    [settings, cardCheckoutReady],
  );
  const bankAccounts = useMemo(
    () => getEnabledBankAccountsForCheckout(settings?.paymentSettings || settings || {}),
    [settings],
  );
  const selectedBank = useMemo(
    () => resolveBankAccount(settings?.paymentSettings || settings || {}, bankAccountId),
    [settings, bankAccountId],
  );

  useEffect(() => {
    if (!methods.length) return;
    if (!methods.some((m) => m.id === paymentMethod)) {
      setPaymentMethod(methods[0].id);
    }
  }, [methods, paymentMethod]);

  useEffect(() => {
    if (bankAccounts.length && !bankAccountId) {
      setBankAccountId(bankAccounts.find((a) => a.is_default)?.id || bankAccounts[0].id);
    }
  }, [bankAccounts, bankAccountId]);

  // Cash at pickup forces "full" semantics (pay later).
  const effectivePlan =
    paymentMethod === RENT_PAYMENT_CASH ? PAYMENT_PLAN_FULL : paymentPlan;

  const summary = useMemo(
    () =>
      summarizeRentPayment({
        totalEur: totals.total,
        plan: effectivePlan,
        methodId: paymentMethod,
        depositPercent,
      }),
    [totals.total, effectivePlan, paymentMethod, depositPercent],
  );

  const isBank = paymentMethod === PAYMENT_METHOD_BANK;
  const isCash = paymentMethod === RENT_PAYMENT_CASH;
  const isCard = paymentMethod === 'card';
  const isDeposit = effectivePlan === PAYMENT_PLAN_DEPOSIT && !isCash;

  const persistPromo = (open, code) => {
    const nextCode = open ? String(code || '').trim() : '';
    writeRentBookingPrefs({ promo_code: nextCode });
    if (!open || !nextCode) {
      setPromoHint('');
      return;
    }
    const check = priceRentTotalsWithPromo(baseTotals, nextCode).resolved;
    if (check.ok) {
      setPromoHint(`Ενεργό: ${check.promo.label}`);
    } else if (check.reason === 'invalid') {
      setPromoHint('Μη έγκυρος κωδικός προσφοράς');
    } else {
      setPromoHint('');
    }
  };

  const persistPayment = (patch = {}) => {
    writeRentBookingPrefs({
      wizard_step: 'payment',
      payment_plan: effectivePlan,
      payment_method: paymentMethod,
      payment_bank_account_id: bankAccountId,
      promo_code: promoOpen ? String(promoCode || '').trim() : '',
      ...patch,
    });
  };

  const confirmBooking = async () => {
    if (!vehicle?.id) {
      toast.error('Διάλεξε πρώτα όχημα από τον στόλο.');
      navigate('/rent#rent-guest-fleet');
      return;
    }
    if (!rentTripSearchReady(prefs)) {
      navigateToRentDateSearch(navigate, {
        message: 'Επίλεξε ημερομηνίες παραλαβής και επιστροφής για να συνεχίσεις.',
      });
      return;
    }
    if (!prefs.client_first_name || !prefs.client_email || !prefs.client_phone) {
      toast.error('Συμπλήρωσε πρώτα τα στοιχεία σου.');
      navigate('/rent/book/details');
      return;
    }
    if (isCard) {
      if (!cardCheckoutReady) {
        toast.error(
          'Οι πληρωμές με κάρτα δεν είναι διαθέσιμες. Επίλεξε τραπεζική κατάθεση ή μετρητά στο γραφείο.',
        );
        return;
      }
      if (!cardFieldsRef.current?.isReady?.()) {
        toast.error('Η ασφαλής φόρμα κάρτας δεν είναι έτοιμη');
        return;
      }
    }

    if (promoOpen && String(promoCode || '').trim() && !promoResolved.ok) {
      toast.error('Μη έγκυρος κωδικός προσφοράς — διόρθωσε ή απενεργοποίησέ τον.');
      return;
    }

    persistPayment();

    // Platform marketing demo fleet: finish on the payment page (no wallet / no login).
    if (isClientDemoFleetId(vehicle.id)) {
      const ref = `DEMO-${Date.now().toString(36).toUpperCase().slice(-6)}`;
      writeRentBookingPrefs({
        wizard_pending_confirm: false,
        wizard_step: 'done',
        ...selection,
      });
      setBookingDone({
        demo: true,
        reference: ref,
        amountPaid: summary.amountPaid,
        methodLabel: summary.payment_method_label,
      });
      toast.success('Demo κράτηση — πληρωμή προσομοιώθηκε.');
      return;
    }

    // Soft / missing demo session: try a real JWT mint once before the login wall.
    if (isNativeRentDemo() && (!getCustomerToken() || isSoftNativeRentDemoToken())) {
      try {
        await enterNativeRentDemoWallet({ requireRealJwt: true });
      } catch {
        /* production mint is disabled — fall through */
      }
    }

    if (!getCustomerToken() || isSoftNativeRentDemoToken()) {
      writeRentBookingPrefs({
        wizard_pending_confirm: true,
        wizard_step: 'payment',
        payment_plan: effectivePlan,
        payment_method: paymentMethod,
      });
      // Embedded My Wallet checkout → return to wallet rentals after login (not bare /rent/book).
      const resumeInWallet = typeof onWizardNav === 'function';
      navigate(resumeInWallet ? '/login' : '/rent/login', {
        state: {
          from: resumeInWallet ? '/wallet?tab=rentals' : '/rent/book/payment',
          rentContinue: true,
          rentBookingPay: true,
          resumeRentPayment: true,
        },
      });
      return;
    }

    setBusy(true);
    try {
      const fullName = `${prefs.client_first_name || ''} ${prefs.client_last_name || ''}`.trim() || getCustomerName();
      const addressLine = [
        prefs.client_street,
        prefs.client_street_no,
        prefs.client_address2,
        prefs.client_postal,
        prefs.client_city,
        prefs.client_country,
      ]
        .map((x) => String(x || '').trim())
        .filter(Boolean)
        .join(', ');

      await ensureCustomerForRental({
        email: prefs.client_email || getCustomerEmail(),
        name: fullName,
        phone: prefs.client_phone,
      }).catch(() => null);

      const extras = Object.entries(selection)
        .filter(([, on]) => on)
        .map(([key]) => key);

      let notes = addressLine ? `Διεύθυνση: ${addressLine}` : '';
      if (totals.discount > 0 && totals.promoCode) {
        notes = [
          notes,
          `Κουπόνι ${totals.promoCode}: −${euroLabel(totals.discount)}`,
        ]
          .filter(Boolean)
          .join(' · ');
      }
      if (isBank && selectedBank) {
        const ref = buildBankPaymentReference(selectedBank.reference_template || 'RB-{pnr}', {
          pnr: 'PENDING',
          amount: summary.amountPaid,
          name: fullName,
        });
        notes = [notes, `Πληρωμή: ${summary.payment_method_label}`, `Αιτιολογία: ${ref}`]
          .filter(Boolean)
          .join(' · ');
      } else if (summary.payment_method_label) {
        notes = [notes, `Πληρωμή: ${summary.payment_method_label}`].filter(Boolean).join(' · ');
      }

      const booking = await createCustomerRentalBooking({
        vehicle_id: vehicle.id,
        start_time: new Date(prefs.start_time).toISOString(),
        end_time: new Date(prefs.end_time).toISOString(),
        pickup_location: prefs.pickup_location,
        dropoff_location: prefs.dropoff_location || prefs.pickup_location,
        driver_mode: prefs.driver_mode || 'SELF_DRIVE',
        client_phone: prefs.client_phone,
        notes: notes || undefined,
        extras,
        marketing_email: Boolean(prefs.marketing_email),
        marketing_sms: Boolean(prefs.marketing_sms),
        total_cost: totals.total,
        payment_method: paymentMethod,
        payment_plan: effectivePlan,
        deposit_percent: depositPercent,
        amount_paid: isCard || isBank || isCash ? 0 : summary.amountPaid,
        balance_due: summary.balanceDue,
        payment_status: isCard || isBank || isCash ? 'PENDING' : summary.payment_status,
      });

      let settled = booking;
      if (isCard) {
        const intent = await createRentalPaymentIntent(booking.id);
        if (!intent?.client_secret) {
          throw new Error(
            'Οι πληρωμές με κάρτα δεν είναι διαθέσιμες. Επίλεξε τραπεζική κατάθεση ή μετρητά στο γραφείο.',
          );
        }
        const paymentIntent = await cardFieldsRef.current.confirmPayment(intent.client_secret);
        if (paymentIntent?.status !== 'succeeded' && paymentIntent?.status !== 'processing') {
          throw new Error('Η πληρωμή με κάρτα δεν ολοκληρώθηκε');
        }
        try {
          settled = await confirmRentalPayment(booking.id, intent.payment_intent_id);
        } catch {
          settled = booking;
        }
      }

      writeRentBookingPrefs({ wizard_pending_confirm: false, wizard_step: 'done' });
      const reference = settled?.reference_code || booking?.reference_code || booking?.id || '';
      toast.success(
        isBank || isCash
          ? reference
            ? `Κράτηση έτοιμη · ${reference} — εκκρεμεί πληρωμή`
            : 'Η κράτηση καταχωρήθηκε ως εκκρεμής πληρωμή'
          : reference
            ? `Κράτηση έτοιμη · ${reference}`
            : 'Η κράτηση καταχωρήθηκε',
      );
      // Stay on payment confirmation — wallet is optional follow-up, not the next step.
      setBookingDone({
        demo: false,
        reference,
        bookingId: settled?.id || booking?.id,
        amountPaid: isBank || isCash ? 0 : summary.amountPaid,
        methodLabel: summary.payment_method_label,
        pending: isBank || isCash,
      });
      if (typeof onBooked === 'function') onBooked(booking);
    } catch (err) {
      toast.error(err?.message || 'Αποτυχία κράτησης');
    } finally {
      setBusy(false);
    }
  };

  const bankRefPreview = selectedBank
    ? buildBankPaymentReference(selectedBank.reference_template || 'RB-{pnr}', {
        pnr: 'ΝΕΑ-ΚΡΑΤΗΣΗ',
        amount: summary.amountPaid,
        name: `${prefs.client_first_name || ''} ${prefs.client_last_name || ''}`.trim(),
      })
    : '';

  return (
    <div className="rent-wiz rent-wiz--payment">
      <header className="rent-wiz-head">
        <p className="rent-wiz-eyebrow">{brandLabel}</p>
        <h1>{bookingDone ? 'Κράτηση ολοκληρώθηκε' : 'Πληρωμή'}</h1>
        <RentBookingStepper activeId="payment" />
      </header>

      <RentBookingTripSummary
        prefs={prefs}
        onEdit={() =>
          navigateToRentDateSearch(navigate, {
            message: 'Μπορείς να αλλάξεις ημερομηνίες παραλαβής και επιστροφής εδώ.',
          })
        }
      />

      {bookingDone ? (
        <div className="rent-wiz-layout">
          <section className="rent-wiz-main rent-wiz-form-card" aria-label="Επιβεβαίωση πληρωμής">
            <p className="text-sm font-semibold text-emerald-700 mb-2">
              {bookingDone.demo
                ? 'Demo πληρωμή προσομοιώθηκε'
                : bookingDone.pending
                  ? 'Η κράτηση καταχωρήθηκε — εκκρεμεί πληρωμή'
                  : 'Η πληρωμή καταχωρήθηκε'}
            </p>
            {bookingDone.reference ? (
              <p className="text-2xl font-bold text-slate-900 tracking-tight mb-2">
                {bookingDone.reference}
              </p>
            ) : null}
            <p className="text-sm text-slate-600 leading-relaxed mb-6">
              {bookingDone.methodLabel ? `${bookingDone.methodLabel} · ` : ''}
              {euroLabel(bookingDone.amountPaid ?? 0)}
              {bookingDone.demo
                ? ' — προεπισκόπηση πλατφόρμας, χωρίς χρέωση.'
                : ' — η κράτησή σας είναι έτοιμη.'}
            </p>
            <div className="flex flex-wrap gap-3">
              <RentWizardLink
                to="/rent#rent-guest-fleet"
                onWizardNav={onWizardNav}
                className="rent-wiz-cta-link"
              >
                Πίσω στον στόλο
              </RentWizardLink>
              {!bookingDone.demo ? (
                <button
                  type="button"
                  className="rent-wiz-next rent-wiz-next--pay"
                  onClick={() =>
                    navigate('/wallet?tab=rentals', {
                      state: {
                        rentBookedAt: Date.now(),
                        walletTab: 'rentals',
                        highlightRentalBooking: bookingDone.bookingId,
                        openRentWallet: true,
                      },
                    })
                  }
                >
                  Οι ενοικιάσεις μου
                </button>
              ) : null}
            </div>
          </section>
          <RentBookingVehicleSidebar
            vehicle={vehicle}
            dayCount={dayCount}
            totals={totals}
            selectedLabels={selectedLabels}
            busy={false}
            ctaLabel="Πίσω στον στόλο"
            onChangeVehicle={() => navigate('/rent#rent-guest-fleet')}
            onCta={() => navigate('/rent#rent-guest-fleet')}
            note="Η κράτηση ολοκληρώθηκε σε αυτή τη σελίδα πληρωμής."
          />
        </div>
      ) : !vehicle ? (
        <div className="rent-wiz-empty">
          <p>Δεν έχει επιλεγεί όχημα ακόμα.</p>
          <RentWizardLink
            to="/rent#rent-guest-fleet"
            onWizardNav={onWizardNav}
            className="rent-wiz-cta-link"
          >
            Πήγαινε στον στόλο
          </RentWizardLink>
        </div>
      ) : (
        <div className="rent-wiz-layout">
          <section className="rent-wiz-main" aria-label="Πληρωμή κράτησης">
            <div className="rent-wiz-form-card rent-pay-promo-card">
              <h2>Κουπόνι προσφοράς</h2>
              <label className="rent-pay-promo-toggle">
                <input
                  type="checkbox"
                  checked={promoOpen}
                  onChange={(e) => {
                    const on = e.target.checked;
                    setPromoOpen(on);
                    persistPromo(on, promoCode);
                  }}
                />
                <span>Έχεις κωδικό προσφοράς;</span>
              </label>
              {promoOpen ? (
                <div className="rent-pay-promo-row">
                  <input
                    type="text"
                    className="rent-pay-promo-input"
                    value={promoCode}
                    onChange={(e) => {
                      const v = e.target.value;
                      setPromoCode(v);
                      persistPromo(true, v);
                    }}
                    placeholder="π.χ. RENT10"
                    aria-label="Κωδικός προσφοράς"
                    autoCapitalize="characters"
                  />
                  {promoHint ? (
                    <p
                      className={`rent-pay-promo-hint${
                        promoResolved.ok ? ' is-ok' : ' is-bad'
                      }`}
                    >
                      {promoHint}
                    </p>
                  ) : (
                    <p className="rent-pay-promo-hint">Δοκίμασε RENT10, WELCOME20 ή POREIA15</p>
                  )}
                </div>
              ) : null}
              {totals.discount > 0 ? (
                <p className="rent-pay-promo-saving">
                  Έκπτωση {totals.discountLabel}: −{euroLabel(totals.discount)} · νέο σύνολο{' '}
                  {euroLabel(totals.total)}
                </p>
              ) : null}
            </div>

            {plans.length > 1 && !isCash ? (
              <div className="rent-wiz-form-card">
                <h2>Πλάνο πληρωμής</h2>
                <div className="rent-pay-plans">
                  {plans.map((plan) => {
                    const active = paymentPlan === plan.id;
                    const charge =
                      plan.id === PAYMENT_PLAN_DEPOSIT
                        ? summarizeRentPayment({
                            totalEur: totals.total,
                            plan: PAYMENT_PLAN_DEPOSIT,
                            methodId: 'card',
                            depositPercent,
                          }).amountPaid
                        : totals.total;
                    return (
                      <button
                        key={plan.id}
                        type="button"
                        className={`rent-pay-plan${active ? ' is-active' : ''}`}
                        onClick={() => {
                          setPaymentPlan(plan.id);
                          persistPayment({ payment_plan: plan.id });
                        }}
                      >
                        <span className="material-symbols-outlined" aria-hidden>
                          {plan.icon}
                        </span>
                        <span className="rent-pay-plan-copy">
                          <strong>{plan.label}</strong>
                          <em>{plan.description}</em>
                          <small>
                            Τώρα {euroLabel(charge)}
                            {plan.id === PAYMENT_PLAN_DEPOSIT
                              ? ` · υπόλοιπο ${euroLabel(totals.total - charge)} στην παραλαβή`
                              : ''}
                          </small>
                        </span>
                      </button>
                    );
                  })}
                </div>
                {isDeposit ? (
                  <p className="rent-pay-hint">
                    Με την προκαταβολή {depositPercent}% το όχημα δεσμεύεται. Το υπόλοιπο πληρώνεται
                    στην παραλαβή.
                  </p>
                ) : null}
              </div>
            ) : null}

            <div className="rent-wiz-form-card">
              <h2>{isDeposit ? 'Πληρωμή προκαταβολής' : 'Τρόπος πληρωμής'}</h2>
              <div className="rent-pay-methods">
                {methods.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`rent-pay-method${paymentMethod === m.id ? ' is-active' : ''}`}
                    onClick={() => {
                      setPaymentMethod(m.id);
                      persistPayment({ payment_method: m.id });
                    }}
                  >
                    <span className="material-symbols-outlined" aria-hidden>
                      {m.icon}
                    </span>
                    {m.label}
                  </button>
                ))}
              </div>

              {isCard && cardCheckoutReady ? (
                <CheckoutCardPaymentFields
                  ref={cardFieldsRef}
                  publishableKey={rentPayConfig.publishable_key}
                  amountCents={Math.round(Number(summary.amountPaid) * 100)}
                  disabled={busy}
                />
              ) : null}

              {!cardCheckoutReady ? (
                <p className="rent-pay-hint">
                  Οι πληρωμές με κάρτα δεν είναι διαθέσιμες αυτή τη στιγμή. Μπορείς να ολοκληρώσεις
                  την κράτηση με τραπεζική κατάθεση ή μετρητά στο γραφείο — παραμένει εκκρεμής μέχρι
                  επιβεβαίωση.
                </p>
              ) : null}

              {isCash ? (
                <p className="rent-pay-hint">
                  Η κράτηση δεσμεύεται τώρα. Πληρώνεις ολόκληρο το ποσό ({euroLabel(totals.total)}) με
                  μετρητά στο γραφείο κατά την παραλαβή.
                </p>
              ) : null}

              {isBank && selectedBank ? (
                <div className="rent-pay-bank">
                  <p className="rent-pay-bank-title">
                    <span className="material-symbols-outlined" aria-hidden>
                      account_balance
                    </span>
                    Στοιχεία κατάθεσης
                  </p>
                  {bankAccounts.length > 1 ? (
                    <label className="rent-pay-bank-select">
                      <span>Λογαριασμός</span>
                      <select
                        value={bankAccountId}
                        onChange={(e) => {
                          setBankAccountId(e.target.value);
                          persistPayment({ payment_bank_account_id: e.target.value });
                        }}
                      >
                        {bankAccounts.map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.label || acc.bank_name} · {formatIbanDisplay(acc.iban).slice(0, 14)}…
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  <dl>
                    <div>
                      <dt>Ποσό τώρα</dt>
                      <dd>{euroLabel(summary.amountPaid)}</dd>
                    </div>
                    <div>
                      <dt>Τράπεζα</dt>
                      <dd>{selectedBank.bank_name}</dd>
                    </div>
                    <div>
                      <dt>Δικαιούχος</dt>
                      <dd>{selectedBank.beneficiary}</dd>
                    </div>
                    <div>
                      <dt>IBAN</dt>
                      <dd className="rent-pay-iban">
                        {formatIbanDisplay(selectedBank.iban)}
                      </dd>
                    </div>
                    {selectedBank.bic ? (
                      <div>
                        <dt>BIC</dt>
                        <dd>{selectedBank.bic}</dd>
                      </div>
                    ) : null}
                    <div>
                      <dt>Αιτιολογία</dt>
                      <dd className="rent-pay-ref">{bankRefPreview}</dd>
                    </div>
                  </dl>
                  {(selectedBank.instructions || settings?.checkout_bank_instructions) && (
                    <p className="rent-pay-bank-note">
                      {selectedBank.instructions || settings.checkout_bank_instructions}
                    </p>
                  )}
                </div>
              ) : null}
            </div>

            <div className="rent-pay-due rent-wiz-form-card">
              <div>
                <p className="rent-pay-due-label">Πληρώνεις τώρα</p>
                <p className="rent-pay-due-amount">{euroLabel(summary.amountPaid)}</p>
                {totals.discount > 0 ? (
                  <p className="rent-pay-due-promo">
                    πριν {euroLabel(totals.totalBefore)} · −{euroLabel(totals.discount)} κουπόνι
                  </p>
                ) : null}
              </div>
              {summary.balanceDue > 0 ? (
                <div>
                  <p className="rent-pay-due-label">Υπόλοιπο παραλαβής</p>
                  <p className="rent-pay-due-balance">{euroLabel(summary.balanceDue)}</p>
                </div>
              ) : (
                <div>
                  <p className="rent-pay-due-label">Σύνολο</p>
                  <p className="rent-pay-due-balance">{euroLabel(summary.total)}</p>
                </div>
              )}
            </div>

            <button
              type="button"
              className="rent-wiz-next rent-wiz-next--mobile rent-wiz-next--pay"
              disabled={busy || (isCard && !cardCheckoutReady)}
              onClick={confirmBooking}
            >
              {busy ? 'Καταχώρηση…' : 'Ολοκληρώνω την κράτηση'}
            </button>
          </section>

          <RentBookingVehicleSidebar
            vehicle={vehicle}
            dayCount={dayCount}
            totals={totals}
            selectedLabels={selectedLabels}
            busy={busy || (isCard && !cardCheckoutReady)}
            ctaLabel="Ολοκληρώνω την κράτηση"
            onChangeVehicle={() => navigate('/rent#rent-guest-fleet')}
            onCta={confirmBooking}
            note={
              summary.balanceDue > 0
                ? `Τώρα ${euroLabel(summary.amountPaid)} · υπόλοιπο ${euroLabel(summary.balanceDue)} στην παραλαβή.`
                : isCash
                  ? `Πληρωμή ${euroLabel(summary.total)} με μετρητά στην παραλαβή.`
                  : 'Μετά την ολοκλήρωση μένετε στη σελίδα πληρωμής με την επιβεβαίωση.'
            }
          />
        </div>
      )}
    </div>
  );
}
