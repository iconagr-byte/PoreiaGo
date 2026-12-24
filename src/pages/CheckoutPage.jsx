import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  getCustomerEmail,
  getCustomerName,
  getCustomerPhone,
  getCustomerToken,
  isCustomer,
  loginAsCustomer,
} from '../lib/auth.js';
import CustomerLoginModal from '../components/auth/CustomerLoginModal.jsx';
import { consumeWalletMagic, fetchCustomerMe } from '../services/customerAuthApi.js';
import {
  clearWalletClaim,
  saveWalletClaim,
  walletClaimAuthPath,
  walletClaimNavState,
  walletHomeNavState,
} from '../lib/wallet/walletClaim.js';
import {
  isWalletBookFlow,
  officeTripFromWalletState,
} from '../lib/wallet/walletBookTrip.js';
import { createBookingFromCheckout } from '../lib/ticketing/bookingStore.js';
import {
  buildBookingPassengers,
  seatListFromBooking,
  validateCompanionNames,
} from '../lib/ticketing/bookingPassengers.js';
import {
  clearPendingCheckout,
  loadPendingCheckout,
} from '../lib/ticketing/pendingCheckout.js';
import MinimalPageBackground from '../components/MinimalPageBackground.jsx';
import { isNativeApp } from '../lib/capacitor/isNativeApp.js';
import { checkTripAvailable } from '../lib/fleet/vehicleAvailability.js';
import { trackAbandonedCheckout } from '../lib/revenue/abandonedCart.js';
import {
  amountDueAtCheckout,
  computeDepositSplit,
  getPaymentPlans,
  PAYMENT_PLAN_DEPOSIT,
  PAYMENT_PLAN_FULL,
} from '../lib/payments/depositPayment.js';
import {
  buildBankPaymentReference,
  formatIbanDisplay,
  getCheckoutPaymentMethods,
  getEnabledBankAccountsForCheckout,
  PAYMENT_METHOD_BANK,
  resolveBankAccount,
} from '../lib/payments/bankTransfer.js';
import { maskIban } from '../lib/payments/ibanValidation.js';
import { fetchCheckoutSettings, DEFAULT_CHECKOUT_SETTINGS } from '../services/checkoutSettingsApi.js';
import {
  createTicketPaymentIntent,
  fetchTicketCheckoutConfig,
} from '../services/ticketStripeApi.js';
import {
  filterTicketPaymentMethods,
  ticketCardCheckoutEnabled,
} from '../lib/payments/ticketCheckout.js';
import { getSaasTenantId } from '../services/saasApi.js';
import { validateCheckoutEmail } from '../services/emailSpamApi.js';
import { completeAbandonedCart, getStoredResumeToken } from '../services/abandonedApi.js';
import { usePublicOfficeTrip } from '../hooks/usePublicOfficeTrip.js';
import GreekFriendlyNameInput from '../components/checkout/GreekFriendlyNameInput.jsx';
import CheckoutCardPaymentFields from '../components/checkout/CheckoutCardPaymentFields.jsx';

/** Greek ΑΦΜ: 9 digits with mod-11 check digit (server re-checks). */
function normalizeAfm(value) {
  return String(value || '')
    .toUpperCase()
    .replace(/^(EL|GR)/, '')
    .replace(/\D/g, '');
}

function isValidGreekAfm(value) {
  const afm = normalizeAfm(value);
  if (!/^\d{9}$/.test(afm) || afm === '000000000') return false;
  let sum = 0;
  for (let i = 0; i < 8; i += 1) sum += Number(afm[i]) * 2 ** (8 - i);
  return (sum % 11) % 10 === Number(afm[8]);
}

export default function CheckoutPage() {
  const { tripId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  // Do NOT pin scroll with scrollTo while focused — that kills Android IME after 1 digit.
  const fromWallet = isWalletBookFlow(location.state);
  const bookState = fromWallet ? location.state : undefined;
  const seedTrip = officeTripFromWalletState(location.state, tripId);
  const { trip, loading: tripLoading, isDemo } = usePublicOfficeTrip(tripId, {
    seedTrip,
    fromWallet,
  });
  const [processing, setProcessing] = useState(false);
  const [demoDone, setDemoDone] = useState(null);
  const [paymentPlan, setPaymentPlan] = useState(PAYMENT_PLAN_FULL);
  const [paymentMethod, setPaymentMethod] = useState('card');
  const [checkoutSettings, setCheckoutSettings] = useState({ ...DEFAULT_CHECKOUT_SETTINGS });
  const [ticketPayConfig, setTicketPayConfig] = useState({
    checkout_ready: false,
    publishable_key: '',
  });
  const [selectedBankAccountId, setSelectedBankAccountId] = useState('');
  const [ibanRevealed, setIbanRevealed] = useState(false);
  const [form, setForm] = useState({
    name: getCustomerName() || '',
    email: getCustomerEmail() || '',
    phone: getCustomerPhone() || '',
  });
  const [companionNames, setCompanionNames] = useState([]);
  // Τιμολόγιο ή απόδειξη: issued automatically after the payment is confirmed by the server.
  const [billing, setBilling] = useState({
    document_type: 'receipt',
    vat_id: '',
    company_name: '',
    profession: '',
    tax_office: '',
    address: '',
    city: '',
    zip: '',
  });
  const isInvoice = billing.document_type === 'invoice';
  const setBillingField = (field) => (e) => {
    const { value } = e.target;
    setBilling((prev) => ({ ...prev, [field]: value }));
  };
  const cardFieldsRef = useRef(null);
  const [loginOpen, setLoginOpen] = useState(false);
  const [accountReady, setAccountReady] = useState(
    () => Boolean(isCustomer() && getCustomerToken()),
  );

  // Keep identity until logout: hydrate form from JWT + /api/auth/me.
  useEffect(() => {
    if (!getCustomerToken() || !isCustomer()) {
      setAccountReady(false);
      return undefined;
    }
    setAccountReady(true);
    let cancelled = false;
    fetchCustomerMe()
      .then((me) => {
        if (cancelled || !me?.email) return;
        loginAsCustomer(
          me.email,
          {
            name: me.name,
            phone: me.phone,
            picture: me.picture,
            provider: me.provider,
            customerId: me.customer_id,
            tenant_id: me.tenant_id,
          },
          getCustomerToken(),
        );
        setForm((prev) => ({
          ...prev,
          name: me.name || prev.name || '',
          email: me.email || prev.email || '',
          phone: me.phone || prev.phone || '',
        }));
        setAccountReady(true);
      })
      .catch(() => {
        /* stale token — keep localStorage prefill; user can re-login */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const pending = useMemo(() => loadPendingCheckout(), [tripId]);
  const seatCodes = useMemo(() => seatListFromBooking(pending?.seats || ''), [pending?.seats]);
  const companionSeats = useMemo(() => seatCodes.slice(1), [seatCodes]);

  useEffect(() => {
    setCompanionNames((prev) => {
      const next = companionSeats.map((_, i) => prev[i] || '');
      if (next.length === prev.length && next.every((v, i) => v === prev[i])) return prev;
      return next;
    });
  }, [companionSeats]);
  const checkoutTotal = Number(pending?.total) || 0;
  const depositPercent = checkoutSettings.checkout_deposit_percent;
  const depositEnabled = checkoutSettings.checkout_deposit_enabled;
  const paymentPlans = useMemo(
    () =>
      depositEnabled
        ? getPaymentPlans(depositPercent)
        : getPaymentPlans(depositPercent).slice(0, 1),
    [depositEnabled, depositPercent],
  );
  const split = useMemo(
    () => computeDepositSplit(checkoutTotal, depositPercent),
    [checkoutTotal, depositPercent],
  );
  const chargeNow = useMemo(
    () => amountDueAtCheckout(checkoutTotal, paymentPlan, depositPercent),
    [checkoutTotal, paymentPlan, depositPercent],
  );
  const isDepositPlan = depositEnabled && paymentPlan === PAYMENT_PLAN_DEPOSIT;
  const paymentSettings = checkoutSettings.paymentSettings;
  const cardCheckoutReady = ticketCardCheckoutEnabled(ticketPayConfig);
  const paymentMethods = useMemo(
    () =>
      filterTicketPaymentMethods(getCheckoutPaymentMethods(paymentSettings || checkoutSettings), {
        cardReady: cardCheckoutReady,
      }),
    [paymentSettings, checkoutSettings, cardCheckoutReady],
  );
  const bankAccounts = useMemo(
    () => getEnabledBankAccountsForCheckout(paymentSettings || checkoutSettings),
    [paymentSettings, checkoutSettings],
  );
  const selectedBankAccount = useMemo(
    () => resolveBankAccount(paymentSettings || checkoutSettings, selectedBankAccountId),
    [paymentSettings, checkoutSettings, selectedBankAccountId],
  );
  const isBankTransfer = paymentMethod === PAYMENT_METHOD_BANK;
  const maskIbanAtCheckout = Boolean(paymentSettings?.security?.mask_iban_public);
  const bankReferencePreview = buildBankPaymentReference(
    selectedBankAccount?.reference_template || checkoutSettings.checkout_bank_reference_template,
    { pnr: '····', amount: chargeNow, name: form.name || '···' },
  );

  useEffect(() => {
    fetchCheckoutSettings().then(setCheckoutSettings);
    fetchTicketCheckoutConfig().then(setTicketPayConfig);
  }, []);

  useEffect(() => {
    if (!bankAccounts.length) return;
    setSelectedBankAccountId((prev) =>
      prev && bankAccounts.some((a) => a.id === prev)
        ? prev
        : bankAccounts.find((a) => a.is_default)?.id || bankAccounts[0].id,
    );
  }, [bankAccounts]);

  useEffect(() => {
    if (!paymentMethods.some((m) => m.id === paymentMethod)) {
      setPaymentMethod(paymentMethods[0]?.id || 'bank_transfer');
    }
  }, [paymentMethods, paymentMethod]);

  useEffect(() => {
    if (!isBankTransfer) setIbanRevealed(false);
  }, [isBankTransfer, selectedBankAccountId]);

  useEffect(() => {
    if (!depositEnabled && paymentPlan !== PAYMENT_PLAN_FULL) {
      setPaymentPlan(PAYMENT_PLAN_FULL);
    }
  }, [depositEnabled, paymentPlan]);

  useEffect(() => {
    if (demoDone || tripLoading) return;
    if (!trip || !pending || String(pending.tripId) !== String(trip.id)) {
      if (trip) navigate(`/select-seat/${trip.id}`, { replace: true, state: bookState });
      else navigate(fromWallet ? '/wallet' : '/', { replace: true });
    }
  }, [trip, tripLoading, pending, navigate, demoDone, bookState, fromWallet]);

  useEffect(() => {
    if (isDemo || !trip || !pending) return;
    trackAbandonedCheckout({
      tripId: trip.id,
      tripTitle: trip.title,
      seats: pending.seats,
      amountEur: chargeNow,
      passengerName: form.name,
      passengerEmail: form.email,
      passengerPhone: form.phone,
    });
  }, [trip, pending, chargeNow, form.name, form.email, form.phone, isDemo]);

  if (demoDone) {
    return (
      <div className="relative min-h-screen bg-surface py-6 px-4 md:py-10">
        <MinimalPageBackground />
        <div className="relative z-10 max-w-lg mx-auto">
          <div className="bg-surface-container-lowest rounded-2xl border border-black/[0.05] p-6 md:p-8 shadow-sm text-center">
            <span className="material-symbols-outlined text-4xl text-emerald-600 mb-3">check_circle</span>
            <p className="text-sm font-semibold text-emerald-700 mb-1">Demo πληρωμή προσομοιώθηκε</p>
            <h1 className="text-2xl font-bold text-on-surface tracking-tight mb-2">
              {demoDone.reference}
            </h1>
            <p className="text-sm text-on-surface-variant leading-relaxed mb-2">
              {trip?.title || 'Εκδρομή'} · θέσεις {demoDone.seats || '—'}
            </p>
            <p className="text-sm text-on-surface-variant leading-relaxed mb-6">
              €{Number(demoDone.amountPaid || 0).toFixed(2)} — προεπισκόπηση πλατφόρμας, χωρίς χρέωση
              και χωρίς My Wallet.
            </p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Link
                to={`/select-seat/${trip?.id || 1}`}
                className="inline-flex items-center justify-center gap-2 rounded-full border border-surface-container px-5 py-3 text-sm font-bold text-on-surface hover:bg-surface-container-low"
              >
                Ξανά επιλογή θέσης
              </Link>
              <Link
                to={fromWallet ? '/wallet' : '/#platform-trips'}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-primary text-on-primary px-5 py-3 text-sm font-bold hover:opacity-90"
              >
                {fromWallet ? 'Πίσω στο Wallet' : 'Πίσω στις εκδρομές'}
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (tripLoading || !trip || !pending || pending.tripId !== trip.id) {
    return (
      <div className="relative min-h-screen bg-surface flex items-center justify-center">
        <MinimalPageBackground />
        <p className="relative z-10 text-on-surface-variant text-sm">Φόρτωση checkout…</p>
      </div>
    );
  }

  const seatCount = pending.seats?.split(',').filter(Boolean).length || 1;
  const extrasLines = Array.isArray(pending.extras) ? pending.extras : [];
  const extrasTotal = Number(pending.extrasTotal) || 0;
  const seatSubtotal =
    Number(pending.seatSubtotal) ||
    Math.max(0, checkoutTotal - extrasTotal) ||
    checkoutTotal;
  const subtotal = checkoutTotal;
  const serviceFee = 0;
  const total = checkoutTotal;

  const handleChange = (field) => (e) => {
    const { value } = e.target;
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleAccountLogin = (profile) => {
    setAccountReady(true);
    setForm((prev) => ({
      ...prev,
      name: profile?.name || prev.name || '',
      email: profile?.email || prev.email || '',
      phone: profile?.phone || prev.phone || '',
    }));
    toast.success('Συνδεθήκατε — τα στοιχεία σας μένουν μέχρι Έξοδο· το γραφείο βλέπει ποιος κλείνει');
  };

  const validate = () => {
    if (!form.name.trim() || form.name.length < 2) {
      toast.error('Συμπληρώστε το ονοματεπώνυμο');
      return false;
    }
    const companionsError = validateCompanionNames(seatCodes, companionNames);
    if (companionsError) {
      toast.error(companionsError);
      return false;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
      toast.error('Μη έγκυρο email');
      return false;
    }
    if (!form.phone.trim() || form.phone.replace(/\D/g, '').length < 10) {
      toast.error('Συμπληρώστε έγκυρο τηλέφωνο');
      return false;
    }
    if (paymentMethod === 'card') {
      if (!cardCheckoutReady) {
        toast.error('Οι πληρωμές με κάρτα δεν είναι διαθέσιμες. Επιλέξτε τραπεζική κατάθεση.');
        return false;
      }
      if (!cardFieldsRef.current?.isReady?.()) {
        toast.error('Η ασφαλής φόρμα κάρτας δεν είναι έτοιμη');
        return false;
      }
    }
    if (isInvoice) {
      if (!isValidGreekAfm(billing.vat_id)) {
        toast.error('Μη έγκυρο ΑΦΜ για τιμολόγιο');
        return false;
      }
      const missing = [
        ['Επωνυμία', billing.company_name],
        ['ΔΟΥ', billing.tax_office],
        ['Διεύθυνση', billing.address],
        ['Πόλη', billing.city],
        ['ΤΚ', billing.zip],
      ]
        .filter(([, v]) => !String(v || '').trim())
        .map(([label]) => label);
      if (missing.length) {
        toast.error(`Για τιμολόγιο συμπληρώστε: ${missing.join(', ')}`);
        return false;
      }
    }
    return true;
  };

  const handlePay = async (e) => {
    e.preventDefault();
    if (!validate()) return;

    if (isDemo) {
      setProcessing(true);
      await new Promise((r) => setTimeout(r, 900));
      const ref = `DEMO-${Date.now().toString(36).toUpperCase().slice(-6)}`;
      clearPendingCheckout();
      setDemoDone({
        reference: ref,
        seats: pending.seats,
        amountPaid: chargeNow,
      });
      toast.success('Demo κράτηση — πληρωμή προσομοιώθηκε.');
      setProcessing(false);
      return;
    }

    try {
      await validateCheckoutEmail(form.email);
    } catch (err) {
      toast.error(err.message || 'Το email δεν επιτρέπεται');
      return;
    }

    const fleet = await checkTripAvailable(trip);
    if (!fleet.available) {
      toast.error(fleet.reason || 'Το όχημα δεν είναι διαθέσιμο για κράτηση');
      return;
    }

    setProcessing(true);

    try {
      const passengers = buildBookingPassengers({
        seats: seatCodes,
        bookerName: form.name,
        companionNames,
      });
      const booking = await createBookingFromCheckout({
        trip,
        seats: pending.seats,
        total,
        amountPaid: chargeNow,
        balanceDue: isDepositPlan ? split.balanceDue : 0,
        paymentPlan,
        depositPercent,
        passenger: {
          name: form.name,
          email: form.email,
          phone: form.phone,
          passengers,
          billing: isInvoice
            ? { ...billing, vat_id: normalizeAfm(billing.vat_id) }
            : { document_type: 'receipt' },
        },
        paymentMethod,
        bankAccountId: selectedBankAccount?.id || null,
        extras: Array.isArray(pending.extras) ? pending.extras : [],
        extrasTotal: Number(pending.extrasTotal) || 0,
        seatSubtotal: Number(pending.seatSubtotal) || null,
        bookingSource: fromWallet ? 'My Wallet' : undefined,
        agentName: fromWallet ? 'Wallet Auto' : undefined,
      });
      if (paymentMethod === 'card') {
        const intent = await createTicketPaymentIntent({
          bookingId: booking.saasBookingId,
          referenceCode: booking.pnr,
          passengerEmail: form.email,
          tenantId: getSaasTenantId() || undefined,
        });
        const paymentIntent = await cardFieldsRef.current.confirmPayment(intent.client_secret);
        if (paymentIntent?.status !== 'succeeded' && paymentIntent?.status !== 'processing') {
          throw new Error('Η πληρωμή με κάρτα δεν ολοκληρώθηκε');
        }
      }
      clearPendingCheckout();
      const resumeToken = getStoredResumeToken();
      if (resumeToken) await completeAbandonedCart(resumeToken);
      sessionStorage.setItem('lastBookingId', booking.id);

      const hasWalletSession = Boolean(isCustomer() && getCustomerToken());
      if (hasWalletSession) {
        toast.success(
          isBankTransfer
            ? 'Η κράτηση καταχωρήθηκε — εκκρεμεί επιβεβαίωση κατάθεσης'
            : paymentMethod === 'card'
              ? 'Πληρωμή κάρτας υποβλήθηκε — η κράτηση ενημερώνεται μετά την επιβεβαίωση'
              : 'Η κράτηση καταχωρήθηκε ως εκκρεμής πληρωμή',
        );
        navigate('/wallet', {
          state: walletHomeNavState({
            highlightBooking: booking.id,
            fromClaim: true,
          }),
        });
        return;
      }

      // Guest checkout → auto-create My Wallet from email (one-shot server token).
      const activateToken = booking.walletActivateToken;
      if (activateToken) {
        try {
          const profile = await consumeWalletMagic(activateToken);
          loginAsCustomer(
            profile.email,
            {
              name: profile.name || form.name,
              picture: profile.picture,
              provider: profile.provider || 'magic',
              phone: profile.phone || form.phone,
              customerId: profile.customer_id,
              tenant_id: profile.tenant_id,
            },
            profile.access_token,
          );
          clearWalletClaim();
          try {
            const { upsertBookingOnServer } = await import(
              '../services/customerBookingsApi.js'
            );
            await upsertBookingOnServer(booking);
          } catch {
            /* wallet can still show local + claim later */
          }
          toast.success(
            isBankTransfer
              ? 'Κράτηση OK — εκκρεμεί κατάθεση. Δημιουργήθηκε My Wallet'
              : paymentMethod === 'card'
                ? 'Πληρωμή κάρτας υποβλήθηκε — ανοίγει το My Wallet'
                : 'Κράτηση OK — εκκρεμεί πληρωμή. Δημιουργήθηκε My Wallet',
          );
          navigate('/wallet', {
            replace: true,
            state: walletHomeNavState({
              highlightBooking: profile.highlight_booking || booking.id,
              fromClaim: true,
            }),
          });
          return;
        } catch (activateErr) {
          console.warn('[checkout] auto wallet activate failed', activateErr);
          /* fall through to manual claim */
        }
      }

      const claim = saveWalletClaim({
        email: form.email,
        name: form.name,
        phone: form.phone,
        bookingId: booking.id,
        reference: booking.pnr || booking.id,
        source: 'checkout',
      });
      toast.success(
        isBankTransfer
          ? 'Κράτηση OK — εκκρεμεί κατάθεση. Ολοκληρώστε My Wallet'
          : paymentMethod === 'card'
            ? 'Πληρωμή κάρτας υποβλήθηκε — ολοκληρώστε My Wallet'
            : 'Κράτηση OK — εκκρεμεί πληρωμή. Ολοκληρώστε My Wallet',
      );
      navigate(walletClaimAuthPath({ preferLogin: false }), {
        replace: true,
        state: walletClaimNavState(claim),
      });
    } catch (err) {
      const msg = String(err?.message || err?.detail || '').trim();
      toast.error(
        msg && msg.length < 180
          ? msg
          : 'Αποτυχία πληρωμής. Δοκιμάστε ξανά.',
      );
    } finally {
      setProcessing(false);
    }
  };

  const nativeApp = isNativeApp();

  return (
    <div
      className="relative min-h-screen bg-surface py-6 px-4 md:py-10"
      style={{ overflowAnchor: 'none' }}
    >
      {/* Decorative blur orbs break Android WebView IME — skip on Capacitor. */}
      {nativeApp ? null : <MinimalPageBackground />}
      <div className="relative z-10 max-w-5xl mx-auto">
        <button
          type="button"
          onClick={() => navigate(`/book/extras/${trip.id}`)}
          className="mb-4 flex items-center gap-1.5 text-on-surface-variant hover:text-primary font-bold text-sm"
        >
          <span className="material-symbols-outlined text-[20px]">arrow_back</span>
          Υπηρεσίες
        </button>

        <div className="mb-6">
          {isDemo ? (
            <div className="mb-4 rounded-2xl border border-sky-200/80 bg-sky-50 px-4 py-3 text-sm text-sky-950 flex gap-2.5 items-start">
              <span className="material-symbols-outlined text-[20px] text-sky-600 shrink-0 mt-0.5">
                science
              </span>
              <div>
                <p className="font-semibold">Demo checkout</p>
                <p className="text-sky-900/80 text-xs mt-0.5 leading-relaxed">
                  Συμπληρώστε τα στοιχεία και πατήστε πληρωμή — δεν γίνεται χρέωση ούτε δημιουργία
                  My Wallet.
                </p>
              </div>
            </div>
          ) : null}
          <p className="text-primary text-xs font-bold uppercase tracking-wide mb-1">
            {isDemo ? 'Demo checkout' : 'Checkout'}
          </p>
          <h1 className="text-2xl md:text-3xl font-bold text-on-surface">Ολοκλήρωση & πληρωμή</h1>
          <p className="text-sm text-on-surface-variant mt-1">
            {isDemo
              ? 'Προεπισκόπηση διαδικασίας κράτησης θέσης'
              : accountReady
                ? 'Ασφαλής πληρωμή · το εισιτήριο μπαίνει στο My Wallet σας'
                : 'Ασφαλής πληρωμή με email · μετά ανοίγει αυτόματα το My Wallet'}
          </p>
        </div>

        <form onSubmit={handlePay} className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <div className="lg:col-span-3 space-y-5">
            <section className="bg-surface-container-lowest rounded-2xl border border-black/[0.05] p-5 md:p-6 shadow-sm">
              <h2 className="font-bold text-on-surface mb-4 flex items-center gap-2">
                <span className="material-symbols-outlined text-primary">person</span>
                Στοιχεία επιβάτη
              </h2>

              {!isDemo ? (
                <div
                  className={`mb-5 rounded-2xl border px-4 py-3.5 flex flex-col sm:flex-row sm:items-center gap-3 ${
                    accountReady
                      ? 'border-emerald-200/80 bg-emerald-50/80'
                      : 'border-primary/20 bg-primary/[0.06]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-on-surface">
                      {accountReady
                        ? 'Συνδεδεμένος λογαριασμός'
                        : 'Έχετε ήδη My Wallet;'}
                    </p>
                    <p className="text-xs text-on-surface-variant mt-0.5 leading-relaxed">
                      {accountReady
                        ? `Η κράτηση θα συνδεθεί με ${form.email || 'τον λογαριασμό σας'} και θα εμφανιστεί στο My Wallet.`
                        : 'Μπορείτε να κλείσετε με email — μετά την πληρωμή ανοίγει αυτόματα λογαριασμός My Wallet. Αν έχετε ήδη, συνδεθείτε.'}
                    </p>
                  </div>
                  {!accountReady ? (
                    <button
                      type="button"
                      onClick={() => setLoginOpen(true)}
                      className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-full bg-primary text-white px-4 py-2.5 text-sm font-bold shadow-sm hover:opacity-95"
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden>
                        login
                      </span>
                      Log in
                    </button>
                  ) : (
                    <span className="material-symbols-outlined text-emerald-600 text-[28px] shrink-0" aria-hidden>
                      verified_user
                    </span>
                  )}
                </div>
              ) : null}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block sm:col-span-2">
                  <span className="font-bold text-on-surface-variant text-xs uppercase">
                    Ονοματεπώνυμο αγοραστή
                    {seatCodes[0] ? ` · θέση ${seatCodes[0]}` : ''}
                  </span>
                  <GreekFriendlyNameInput
                    required
                    name="passenger-name"
                    enterKeyHint="next"
                    value={form.name}
                    onChange={(value) => setForm((prev) => ({ ...prev, name: value }))}
                    className="mt-1 w-full rounded-xl border border-surface-container bg-surface-container-low px-3 py-2.5 text-base focus:ring-2 focus:ring-primary focus:outline-none"
                    placeholder="π.χ. Μαρία Παπαδοπούλου"
                  />
                </label>
                <label className="block">
                  <span className="font-bold text-on-surface-variant text-xs uppercase">Email</span>
                  <input
                    required
                    type="email"
                    name="email"
                    autoComplete="email"
                    inputMode="email"
                    enterKeyHint="next"
                    value={form.email}
                    onChange={handleChange('email')}
                    readOnly={accountReady}
                    className={`mt-1 w-full rounded-xl border border-surface-container px-3 py-2.5 text-base focus:ring-2 focus:ring-primary focus:outline-none ${
                      accountReady
                        ? 'bg-surface-container/80 text-on-surface cursor-default'
                        : 'bg-surface-container-low'
                    }`}
                    title={accountReady ? 'Email λογαριασμού My Wallet' : undefined}
                  />
                </label>
                <label className="block">
                  <span className="font-bold text-on-surface-variant text-xs uppercase">Τηλέφωνο</span>
                  <input
                    required
                    type="tel"
                    name="phone"
                    autoComplete="tel"
                    inputMode="tel"
                    enterKeyHint="next"
                    value={form.phone}
                    onChange={handleChange('phone')}
                    className="mt-1 w-full rounded-xl border border-surface-container bg-surface-container-low px-3 py-2.5 text-base focus:ring-2 focus:ring-primary focus:outline-none"
                    placeholder="+30 694 …"
                  />
                </label>
              </div>

              {companionSeats.length > 0 ? (
                <div className="mt-5 pt-5 border-t border-black/[0.06]">
                  <h3 className="font-bold text-on-surface mb-1 flex items-center gap-2 text-sm">
                    <span className="material-symbols-outlined text-primary text-[20px]">group</span>
                    Μέλη κράτησης
                  </h3>
                  <p className="text-xs text-on-surface-variant mb-3">
                    Καταχωρήστε το ονοματεπώνυμο για κάθε επιπλέον θέση.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {companionSeats.map((seat, index) => (
                      <label key={seat} className="block">
                        <span className="font-bold text-on-surface-variant text-xs uppercase">
                          Επιβάτης · θέση {seat}
                        </span>
                        <GreekFriendlyNameInput
                          required
                          name={`companion-${seat}`}
                          minLength={2}
                          enterKeyHint="next"
                          value={companionNames[index] || ''}
                          onChange={(value) => {
                            setCompanionNames((prev) => {
                              const next = [...prev];
                              next[index] = value;
                              return next;
                            });
                          }}
                          className="mt-1 w-full rounded-xl border border-surface-container bg-surface-container-low px-3 py-2.5 text-base focus:ring-2 focus:ring-primary focus:outline-none"
                          placeholder="Ονοματεπώνυμο συνεπιβάτη"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              ) : null}
            </section>

            <section className="bg-surface-container-lowest rounded-2xl border border-black/[0.05] p-5 md:p-6 shadow-sm">
              <h2 className="font-bold text-on-surface mb-1 flex items-center gap-2">
                <span className="material-symbols-outlined text-primary">receipt_long</span>
                Παραστατικό
              </h2>
              <p className="text-xs text-on-surface-variant mb-4">
                Εκδίδεται αυτόματα και σας αποστέλλεται με email μόλις επιβεβαιωθεί η πληρωμή.
              </p>
              <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Είδος παραστατικού">
                {[
                  ['receipt', 'Απόδειξη'],
                  ['invoice', 'Τιμολόγιο'],
                ].map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={billing.document_type === value}
                    onClick={() => setBilling((prev) => ({ ...prev, document_type: value }))}
                    className={`rounded-xl border px-4 py-3 text-sm font-bold ${
                      billing.document_type === value
                        ? 'border-primary bg-primary/[0.08] text-primary'
                        : 'border-surface-container bg-surface-container-low text-on-surface'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {isInvoice ? (
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="block">
                    <span className="font-bold text-on-surface-variant text-xs uppercase">ΑΦΜ</span>
                    <input
                      name="billing-vat-id"
                      value={billing.vat_id}
                      onChange={setBillingField('vat_id')}
                      className="mt-1 w-full rounded-xl border border-surface-container bg-surface-container-low px-3 py-2.5 text-base focus:ring-2 focus:ring-primary focus:outline-none"
                      required
                      inputMode="numeric"
                      maxLength={11}
                      placeholder="9 ψηφία"
                    />
                  </label>
                  <label className="block">
                    <span className="font-bold text-on-surface-variant text-xs uppercase">ΔΟΥ</span>
                    <input
                      name="billing-tax-office"
                      value={billing.tax_office}
                      onChange={setBillingField('tax_office')}
                      className="mt-1 w-full rounded-xl border border-surface-container bg-surface-container-low px-3 py-2.5 text-base focus:ring-2 focus:ring-primary focus:outline-none"
                      required
                    />
                  </label>
                  <label className="block sm:col-span-2">
                    <span className="font-bold text-on-surface-variant text-xs uppercase">Επωνυμία</span>
                    <input
                      name="billing-company-name"
                      value={billing.company_name}
                      onChange={setBillingField('company_name')}
                      className="mt-1 w-full rounded-xl border border-surface-container bg-surface-container-low px-3 py-2.5 text-base focus:ring-2 focus:ring-primary focus:outline-none"
                      required
                    />
                  </label>
                  <label className="block sm:col-span-2">
                    <span className="font-bold text-on-surface-variant text-xs uppercase">Επάγγελμα / δραστηριότητα</span>
                    <input
                      name="billing-profession"
                      value={billing.profession}
                      onChange={setBillingField('profession')}
                      className="mt-1 w-full rounded-xl border border-surface-container bg-surface-container-low px-3 py-2.5 text-base focus:ring-2 focus:ring-primary focus:outline-none"
                    />
                  </label>
                  <label className="block sm:col-span-2">
                    <span className="font-bold text-on-surface-variant text-xs uppercase">Διεύθυνση</span>
                    <input
                      name="billing-address"
                      value={billing.address}
                      onChange={setBillingField('address')}
                      className="mt-1 w-full rounded-xl border border-surface-container bg-surface-container-low px-3 py-2.5 text-base focus:ring-2 focus:ring-primary focus:outline-none"
                      required
                    />
                  </label>
                  <label className="block">
                    <span className="font-bold text-on-surface-variant text-xs uppercase">Πόλη</span>
                    <input
                      name="billing-city"
                      value={billing.city}
                      onChange={setBillingField('city')}
                      className="mt-1 w-full rounded-xl border border-surface-container bg-surface-container-low px-3 py-2.5 text-base focus:ring-2 focus:ring-primary focus:outline-none"
                      required
                    />
                  </label>
                  <label className="block">
                    <span className="font-bold text-on-surface-variant text-xs uppercase">ΤΚ</span>
                    <input
                      name="billing-zip"
                      value={billing.zip}
                      onChange={setBillingField('zip')}
                      className="mt-1 w-full rounded-xl border border-surface-container bg-surface-container-low px-3 py-2.5 text-base focus:ring-2 focus:ring-primary focus:outline-none"
                      required
                      inputMode="numeric"
                      maxLength={10}
                    />
                  </label>
                </div>
              ) : null}
            </section>

            {depositEnabled && (
              <section className="bg-surface-container-lowest rounded-2xl border border-black/[0.05] p-5 md:p-6 shadow-sm">
                <h2 className="font-bold text-on-surface mb-4 flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary">account_balance_wallet</span>
                  Επιλογή πληρωμής
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-2">
                  {paymentPlans.map((plan) => {
                    const active = paymentPlan === plan.id;
                    const planCharge =
                      plan.id === PAYMENT_PLAN_DEPOSIT ? split.depositAmount : split.total;
                    return (
                      <button
                        key={plan.id}
                        type="button"
                        onClick={() => setPaymentPlan(plan.id)}
                        className={`text-left rounded-2xl border p-4 transition-all ${
                          active
                            ? 'border-primary bg-primary/5 shadow-sm ring-1 ring-primary/20'
                            : 'border-surface-container bg-white hover:border-primary/30'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <span
                            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                              active
                                ? 'bg-primary text-on-primary'
                                : 'bg-surface-container text-on-surface-variant'
                            }`}
                          >
                            <span className="material-symbols-outlined text-[20px]">{plan.icon}</span>
                          </span>
                          <div className="min-w-0">
                            <p className="font-bold text-on-surface text-sm">{plan.label}</p>
                            <p className="text-xs text-on-surface-variant mt-1 leading-snug">
                              {plan.description}
                            </p>
                            <p className="text-sm font-bold text-primary mt-2">
                              {plan.id === PAYMENT_PLAN_DEPOSIT ? (
                                <>
                                  Τώρα €{planCharge.toFixed(2)}
                                  <span className="text-on-surface-variant font-medium">
                                    {' '}
                                    · υπόλοιπο €{split.balanceDue.toFixed(2)} στο λεωφορείο
                                  </span>
                                </>
                              ) : (
                                <>€{planCharge.toFixed(2)} online</>
                              )}
                            </p>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
                {isDepositPlan && (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5 flex gap-2">
                    <span className="material-symbols-outlined text-[16px] shrink-0">info</span>
                    Με την προκαταβολή {split.depositPercent}% η θέση σας δεσμεύεται. Το υπόλοιπο
                    πληρώνεται σε μετρητά στον οδηγό κατά την επιβίβαση.
                  </p>
                )}
              </section>
            )}

            <section className="bg-surface-container-lowest rounded-2xl border border-black/[0.05] p-5 md:p-6 shadow-sm">
              <h2 className="font-bold text-on-surface mb-4 flex items-center gap-2">
                <span className="material-symbols-outlined text-primary">payments</span>
                {isDepositPlan ? 'Πληρωμή προκαταβολής online' : 'Τρόπος πληρωμής'}
              </h2>
              <div className="flex flex-wrap gap-2 mb-5">
                {paymentMethods.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPaymentMethod(m.id)}
                    className={`flex items-center gap-2 px-4 py-2.5 rounded-full text-sm font-bold border transition-all ${
                      paymentMethod === m.id
                        ? 'bg-primary text-on-primary border-primary shadow-sm'
                        : 'bg-white text-on-surface-variant border-surface-container hover:border-primary/40'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[18px]">{m.icon}</span>
                    {m.label}
                  </button>
                ))}
              </div>

              {paymentMethod === 'card' && cardCheckoutReady ? (
                <CheckoutCardPaymentFields
                  ref={cardFieldsRef}
                  publishableKey={ticketPayConfig.publishable_key}
                  amountCents={Math.round(Number(chargeNow) * 100)}
                  disabled={processing}
                />
              ) : null}

              {!cardCheckoutReady && (
                <p className="text-sm text-amber-950 p-4 rounded-xl bg-amber-50 border border-amber-200">
                  Οι πληρωμές με κάρτα δεν είναι διαθέσιμες αυτή τη στιγμή. Μπορείτε να ολοκληρώσετε
                  την κράτηση με τραπεζική κατάθεση — παραμένει εκκρεμής μέχρι επιβεβαίωση από το γραφείο.
                </p>
              )}

              {isBankTransfer && selectedBankAccount && (
                <div className="space-y-3 p-4 rounded-xl bg-sky-50 border border-sky-200 text-sm">
                  <p className="font-bold text-sky-950 flex items-center gap-2">
                    <span className="material-symbols-outlined text-[20px]">account_balance</span>
                    Στοιχεία κατάθεσης
                  </p>
                  {bankAccounts.length > 1 && (
                    <label className="block text-sm">
                      <span className="font-bold text-sky-900">Επιλέξτε λογαριασμό</span>
                      <select
                        className="mt-1 w-full rounded-xl border border-sky-200 bg-white px-3 py-2"
                        value={selectedBankAccountId}
                        onChange={(e) => setSelectedBankAccountId(e.target.value)}
                      >
                        {bankAccounts.map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.label || acc.bank_name} · {formatIbanDisplay(acc.iban).slice(0, 14)}…
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <dl className="space-y-2 text-sky-900">
                    <div className="flex justify-between gap-3">
                      <dt className="text-sky-700">Ποσό</dt>
                      <dd className="font-bold">€{chargeNow.toFixed(2)}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-sky-700">Τράπεζα</dt>
                      <dd className="font-medium text-right">{selectedBankAccount.bank_name}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-sky-700">Δικαιούχος</dt>
                      <dd className="font-medium text-right">{selectedBankAccount.beneficiary}</dd>
                    </div>
                    <div>
                      <dt className="text-sky-700 text-xs uppercase font-bold mb-1">IBAN</dt>
                      <dd className="font-mono font-bold text-base tracking-wide break-all">
                        {maskIbanAtCheckout && !ibanRevealed ? (
                          <button
                            type="button"
                            onClick={() => setIbanRevealed(true)}
                            className="text-primary underline"
                          >
                            {maskIban(selectedBankAccount.iban)} — Εμφάνιση
                          </button>
                        ) : (
                          formatIbanDisplay(selectedBankAccount.iban)
                        )}
                      </dd>
                    </div>
                    {selectedBankAccount.bic && (
                      <div className="flex justify-between gap-3">
                        <dt className="text-sky-700">BIC</dt>
                        <dd className="font-mono font-medium">{selectedBankAccount.bic}</dd>
                      </div>
                    )}
                    <div>
                      <dt className="text-sky-700 text-xs uppercase font-bold mb-1">Αιτιολογία</dt>
                      <dd className="font-mono font-bold bg-white/70 rounded-lg px-3 py-2 border border-sky-100">
                        {bankReferencePreview}
                      </dd>
                      <p className="text-[11px] text-sky-700/80 mt-1">
                        Το ακριβές reference θα εμφανιστεί αφού δημιουργήσετε My Wallet.
                      </p>
                    </div>
                  </dl>
                  {(selectedBankAccount.instructions || paymentSettings?.global_bank_instructions) && (
                    <p className="text-xs text-sky-800 leading-relaxed border-t border-sky-200 pt-3">
                      {selectedBankAccount.instructions || paymentSettings?.global_bank_instructions}
                    </p>
                  )}
                  {isDepositPlan && (
                    <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                      Προκαταβολή μέσω τράπεζας · υπόλοιπο €{split.balanceDue.toFixed(2)} μετρητά στο λεωφορείο.
                    </p>
                  )}
                </div>
              )}

              {!isBankTransfer && (
                <p className="text-[11px] text-on-surface-variant mt-4 flex items-start gap-1 leading-relaxed">
                  <span className="material-symbols-outlined text-[14px] text-emerald-600 shrink-0 mt-0.5">lock</span>
                  Κρυπτογραφημένη σύνδεση (HTTPS). Τα στοιχεία κάρτας δεν αποθηκεύονται — η επεξεργασία γίνεται μέσω πιστοποιημένου payment gateway.
                </p>
              )}
              {isBankTransfer && (
                <p className="text-[11px] text-on-surface-variant mt-4 flex items-start gap-1 leading-relaxed">
                  <span className="material-symbols-outlined text-[14px] text-emerald-600 shrink-0 mt-0.5">verified_user</span>
                  Η κράτηση παραμένει εκκρεμής μέχρι να επιβεβαιωθεί η κατάθεση από την εταιρεία. Μην κοινοποιείτε απόδειξη σε τρίτους.
                </p>
              )}
            </section>
          </div>

          <div className="lg:col-span-2">
            <div className="bg-surface-container-lowest rounded-2xl border border-black/[0.05] p-5 md:p-6 shadow-sm lg:sticky lg:top-6">
              <h2 className="font-bold text-on-surface mb-4">Σύνοψη παραγγελίας</h2>

              {trip.image && (
                <div className="h-28 rounded-xl overflow-hidden mb-4">
                  <img src={trip.image} alt="" className="w-full h-full object-cover" />
                </div>
              )}

              <p className="font-bold text-on-surface leading-snug">{trip.title}</p>
              <p className="text-xs text-on-surface-variant mt-1 mb-4">
                {trip.departureTime
                  ? new Date(trip.departureTime).toLocaleString('el-GR', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })
                  : '—'}
                {trip.vehicleType && ` · ${trip.vehicleType}`}
              </p>

              <dl className="space-y-2 text-sm border-t border-surface-container pt-4">
                <div className="flex justify-between">
                  <dt className="text-on-surface-variant">Θέσεις ({seatCount})</dt>
                  <dd className="font-bold text-on-surface">{pending.seats}</dd>
                </div>
                {pending.seatBreakdown?.length > 0 && (
                  <div className="text-xs text-on-surface-variant space-y-1 pl-1">
                    {pending.seatBreakdown.map((row) => (
                      <div key={row.number} className="flex justify-between">
                        <span>
                          {row.number}
                          {row.tier === 'vip' ? ' · VIP' : ''}
                        </span>
                        <span>€{Number(row.priceEur).toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                )}
                {extrasLines.length > 0 && (
                  <div className="space-y-1 pt-1">
                    <div className="flex justify-between text-on-surface-variant">
                      <dt>Εισιτήρια</dt>
                      <dd>€{seatSubtotal.toFixed(2)}</dd>
                    </div>
                    {extrasLines.map((line) => (
                      <div
                        key={line.id || line.formKey || line.title}
                        className="flex justify-between text-xs text-on-surface-variant pl-1"
                      >
                        <span>
                          {line.title}
                          {line.qty > 1 ? ` × ${line.qty}` : ''}
                        </span>
                        <span>€{Number(line.lineTotalEur || 0).toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex justify-between">
                  <dt className="text-on-surface-variant">Υποσύνολο</dt>
                  <dd>€{subtotal.toFixed(2)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-on-surface-variant">ΦΠΑ (24%)</dt>
                  <dd>συμπεριλ.</dd>
                </div>
                {isDepositPlan && (
                  <>
                    <div className="flex justify-between pt-2 border-t border-dashed border-surface-container">
                      <dt className="text-on-surface-variant">Πληρωμή τώρα ({split.depositPercent}%)</dt>
                      <dd className="font-bold text-primary">€{chargeNow.toFixed(2)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-on-surface-variant">Υπόλοιπο στο λεωφορείο</dt>
                      <dd className="font-bold text-amber-700">€{split.balanceDue.toFixed(2)}</dd>
                    </div>
                  </>
                )}
                {serviceFee > 0 && (
                  <div className="flex justify-between">
                    <dt className="text-on-surface-variant">Χρέωση υπηρεσίας</dt>
                    <dd>€{serviceFee.toFixed(2)}</dd>
                  </div>
                )}
                <div className="flex justify-between pt-3 border-t border-surface-container text-base">
                  <dt className="font-bold text-on-surface">
                    {isDepositPlan ? 'Σύνολο εκδρομής' : 'Σύνολο'}
                  </dt>
                  <dd className="text-xl font-bold text-primary">€{total.toFixed(2)}</dd>
                </div>
                {isDepositPlan && (
                  <div className="flex justify-between text-sm bg-primary/5 rounded-xl px-3 py-2 mt-2">
                    <dt className="font-bold text-on-surface">Χρέωση τώρα</dt>
                    <dd className="font-bold text-primary">€{chargeNow.toFixed(2)}</dd>
                  </div>
                )}
              </dl>

              <button
                type="submit"
                disabled={processing || (paymentMethod === 'card' && !cardCheckoutReady)}
                className="mt-6 w-full py-3.5 rounded-full bg-primary text-on-primary font-bold text-sm flex items-center justify-center gap-2 hover:opacity-90 transition-opacity disabled:opacity-60"
              >
                {processing ? (
                  <>
                    <span className="material-symbols-outlined animate-spin text-[20px]">progress_activity</span>
                    Επεξεργασία…
                  </>
                ) : isDemo ? (
                  <>
                    Ολοκλήρωση demo €{chargeNow.toFixed(2)}
                    <span className="material-symbols-outlined text-[20px]">arrow_forward</span>
                  </>
                ) : isBankTransfer ? (
                  <>
                    {isDepositPlan
                      ? `Κράτηση με προκαταβολή €${chargeNow.toFixed(2)} (τράπεζα)`
                      : 'Ολοκλήρωση κράτησης (τραπεζική κατάθεση)'}
                    <span className="material-symbols-outlined text-[20px]">arrow_forward</span>
                  </>
                ) : paymentMethod === 'card' && !cardCheckoutReady ? (
                  <>Κάρτα μη διαθέσιμη</>
                ) : isDepositPlan ? (
                  <>
                    Πληρωμή προκαταβολής €{chargeNow.toFixed(2)}
                    <span className="material-symbols-outlined text-[20px]">arrow_forward</span>
                  </>
                ) : (
                  <>
                    Ολοκλήρωση πληρωμής
                    <span className="material-symbols-outlined text-[20px]">arrow_forward</span>
                  </>
                )}
              </button>

              <p className="text-[10px] text-center text-on-surface-variant mt-3">
                {isDemo
                  ? 'Demo — χωρίς πραγματική χρέωση ή κράτηση.'
                  : (
                    <>
                      Με την πληρωμή αποδέχεστε τους{' '}
                      <Link to="/" className="text-primary hover:underline">
                        όρους χρήσης
                      </Link>
                    </>
                  )}
              </p>
            </div>
          </div>
        </form>
      </div>

      <CustomerLoginModal
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        onSuccess={handleAccountLogin}
        prefillEmail={form.email}
        registerFrom={`/checkout/${tripId || ''}`}
      />
    </div>
  );
}
