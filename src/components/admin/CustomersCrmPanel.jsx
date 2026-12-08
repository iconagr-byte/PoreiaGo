import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { deleteCustomerFromServer } from '../../lib/customers/customerStore.js';
import { isPaid, isConfirmed } from '../../lib/bookingDisplay.js';
import CustomerBookingCard from './CustomerBookingCard.jsx';
import AddCustomerModal from './AddCustomerModal.jsx';
import OfficeExcursionBookingModal from './OfficeExcursionBookingModal.jsx';
import { LOYALTY_UI_ENABLED } from '../../lib/admin/loyaltyUi.js';

const TIERS = ['all', 'VIP', 'Platinum', 'Gold', 'Silver'];
const ACTIVITY_BUSES = [
  { id: 'all', label: 'Όλοι' },
  { id: 'trips', label: 'Με εκδρομές' },
  { id: 'active', label: 'Με δραστηριότητα' },
  { id: 'idle', label: 'Χωρίς κρατήσεις' },
];
const ACTIVITY_RENT = [
  { id: 'all', label: 'Όλοι' },
  { id: 'rentals', label: 'Με ενοικιάσεις' },
  { id: 'active', label: 'Με δραστηριότητα' },
  { id: 'idle', label: 'Χωρίς κρατήσεις' },
];

const TIER_STYLES = {
  VIP: 'bg-violet-100 text-violet-800 border-violet-200/80',
  Platinum: 'bg-zinc-800 text-zinc-50 border-zinc-700',
  Gold: 'bg-amber-100 text-amber-900 border-amber-200',
  Silver: 'bg-zinc-100 text-zinc-700 border-zinc-200',
};

function tierClass(tier) {
  return TIER_STYLES[tier] || TIER_STYLES.Silver;
}

function initials(name) {
  return String(name || '?').trim().substring(0, 2).toUpperCase() || '?';
}

function matchesQuery(customer, q) {
  if (!q) return true;
  const hay = [customer.name, customer.email, customer.phone, customer.company, customer.city, customer.afm, ...(customer.tags || [])]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return hay.includes(q);
}

function formatJoin(dateStr) {
  if (!dateStr) return '—';
  const day = String(dateStr).slice(0, 10);
  const d = new Date(`${day}T12:00:00`);
  if (Number.isNaN(d.getTime())) return String(dateStr);
  return d.toLocaleDateString('el-GR', { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatMoney(n) {
  return `€${Number(n || 0).toFixed(0)}`;
}

function daysSince(dateStr) {
  if (!dateStr) return null;
  const day = String(dateStr).slice(0, 10);
  const date = new Date(`${day}T12:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  return Math.round((Date.now() - date.getTime()) / 86_400_000);
}

function relativeWhen(dateStr) {
  const days = daysSince(dateStr);
  if (days == null) return null;
  if (days === 0) return 'σήμερα';
  if (days === 1) return 'χθες';
  if (days > 1 && days < 60) return `πριν ${days} ημ.`;
  return null;
}

function formatStamp(dateStr) {
  const label = formatJoin(dateStr);
  const raw = String(dateStr || '');
  const time = raw.includes('T') ? raw.slice(11, 16) : '';
  if (!time || label === '—' || label === raw) return label;
  return `${label} · ${time}`;
}

const RENT_STATUS_LABEL = {
  CONFIRMED: 'Επιβεβαιωμένη',
  ACTIVE: 'Ενεργή',
  COMPLETED: 'Ολοκληρωμένη',
  CANCELLED: 'Ακυρωμένη',
  PENDING: 'Εκκρεμεί',
};

function latestByDate(rows, keys) {
  const fields = Array.isArray(keys) ? keys : [keys];
  const dated = rows
    .map((row) => ({
      row,
      stamp: fields.map((key) => String(row?.[key] || '')).find(Boolean) || '',
    }))
    .filter((item) => item.stamp);
  dated.sort((a, b) => b.stamp.localeCompare(a.stamp));
  return dated[0]?.row || null;
}

const AVATAR_STYLES = {
  VIP: 'bg-violet-700 text-white',
  Platinum: 'bg-zinc-800 text-white',
  Gold: 'bg-amber-500 text-amber-950',
  Silver: 'bg-zinc-200 text-zinc-800',
};

function sortCustomers(list, sortBy) {
  const next = [...list];
  switch (sortBy) {
    case 'name':
      next.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'el'));
      break;
    case 'points':
      next.sort((a, b) => (b.points || 0) - (a.points || 0));
      break;
    case 'spend':
      next.sort((a, b) => (b.totalSpend || 0) - (a.totalSpend || 0));
      break;
    case 'activity':
      next.sort(
        (a, b) =>
          b.tripCount + b.rentalCount - (a.tripCount + a.rentalCount) ||
          (b.totalSpend || 0) - (a.totalSpend || 0),
      );
      break;
    case 'tier': {
      const rank = { VIP: 0, Platinum: 1, Gold: 2, Silver: 3 };
      next.sort(
        (a, b) =>
          (rank[a.tier] ?? 9) - (rank[b.tier] ?? 9) ||
          String(a.name || '').localeCompare(String(b.name || ''), 'el'),
      );
      break;
    }
    case 'joined':
    default:
      next.sort((a, b) => String(b.joinDate || '').localeCompare(String(a.joinDate || '')));
      break;
  }
  return next;
}

function copyText(value, label) {
  if (!value) return;
  navigator.clipboard
    ?.writeText(String(value))
    .then(() => toast.success(`${label} αντιγράφηκε`))
    .catch(() => toast.error('Αποτυχία αντιγραφής'));
}

function exportCsv(rows) {
  const header = [
    'Όνομα',
    'Email',
    'Τηλέφωνο',
    'Εταιρεία',
    ...(LOYALTY_UI_ENABLED ? ['Tier', 'AeroMiles'] : []),
    'Εκδρομές',
    'Ενοικιάσεις',
    'Τζίρος',
    'Εγγραφή',
    'Tags',
  ];
  const lines = rows.map((c) =>
    [
      c.name,
      c.email,
      c.phone,
      c.company,
      ...(LOYALTY_UI_ENABLED ? [c.tier, c.points ?? 0] : []),
      c.tripCount,
      c.rentalCount,
      Number(c.totalSpend || 0).toFixed(2),
      c.joinDate,
      (c.tags || []).join('; '),
    ]
      .map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`)
      .join(','),
  );
  const blob = new Blob([[header.join(','), ...lines].join('\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `pelatologio-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  toast.success(`Εξαγωγή ${rows.length} πελατών`);
}

function CustomerDetail({
  customer: selectedCustomer,
  customers,
  bookings,
  rentalBookings,
  serviceScope = 'buses',
  onBack,
  openBookingTicket,
  onEdit,
  onDelete,
  onAddExcursion,
}) {
  const isRent = serviceScope === 'rent';
  const customer =
    customers.find((c) => c.id === selectedCustomer.id) ||
    selectedCustomer;
  const customerName = customer.name || 'Άγνωστος πελάτης';
  const customerBookings = isRent
    ? []
    : bookings.filter(
        (b) =>
          b.customerId === customer.id ||
          b.customerName === customer.name ||
          b.email === customer.email,
      );
  const customerRentals = isRent
    ? rentalBookings.filter(
        (b) =>
          b.client_id === customer.id ||
          (customer.email &&
            String(b.client_email || '')
              .trim()
              .toLowerCase() === String(customer.email).trim().toLowerCase()),
      )
    : [];
  const totalSpent = customerBookings.reduce((sum, b) => sum + (b.price || 0), 0);
  const rentalSpent = customerRentals
    .filter((b) => b.rental_status !== 'CANCELLED')
    .reduce((sum, b) => sum + Number(b.total_cost || 0), 0);
  const paidTotal = customerBookings.filter(isPaid).reduce((sum, b) => sum + (b.price || 0), 0);
  const confirmedCount = customerBookings.filter(isConfirmed).length;
  const pendingCount = customerBookings.length - confirmedCount;

  return (
    <div className="space-y-6 pb-10 relative animate-in fade-in zoom-in-95 duration-300">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-sm font-bold bg-white border border-zinc-200 text-zinc-800 shadow-sm hover:bg-zinc-50 transition-colors"
        >
          <span className="w-8 h-8 rounded-full bg-zinc-100 border border-zinc-200 flex items-center justify-center">
            <span className="material-symbols-outlined text-[18px]">arrow_back</span>
          </span>
          Πίσω
        </button>
        <div className="flex items-center gap-2">
          {customer.phone ? (
            <a
              href={`tel:${customer.phone}`}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-100 hover:bg-emerald-100"
            >
              <span className="material-symbols-outlined text-[16px]">call</span>
              Κλήση
            </a>
          ) : null}
          {customer.email ? (
            <a
              href={`mailto:${customer.email}`}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-bold bg-sky-50 text-sky-800 border border-sky-100 hover:bg-sky-100"
            >
              <span className="material-symbols-outlined text-[16px]">mail</span>
              Email
            </a>
          ) : null}
          <button
            type="button"
            onClick={() => onEdit?.(customer)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold bg-zinc-900 text-white hover:bg-zinc-800"
          >
            <span className="material-symbols-outlined text-[16px]">edit</span>
            Επεξεργασία
          </button>
          <button
            type="button"
            onClick={() => onDelete?.(customer)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-100 hover:bg-rose-100"
          >
            <span className="material-symbols-outlined text-[16px]">delete</span>
            Διαγραφή
          </button>
        </div>
      </div>

      <div className="relative overflow-hidden rounded-[28px] border border-zinc-200/80 bg-gradient-to-br from-zinc-50 via-white to-sky-50/40 p-5 sm:p-6 shadow-sm">
        <div className="relative flex flex-col sm:flex-row justify-between items-start gap-4">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-[20px] bg-zinc-900 text-white shadow-lg flex items-center justify-center text-xl font-bold tracking-tight">
              {initials(customerName)}
            </div>
            <div>
              <h2 className="text-2xl sm:text-[28px] font-semibold tracking-tight text-zinc-900 leading-tight">
                {customerName}
              </h2>
              <p className="text-zinc-600 mt-0.5">{customer.email}</p>
              {customer.phone ? <p className="text-sm text-zinc-500 mt-0.5 tabular-nums">{customer.phone}</p> : null}
              {customer.company ? (
                <p className="text-sm text-zinc-500 mt-0.5">
                  {customer.company}
                  {customer.afm ? ` · ΑΦΜ ${customer.afm}` : ''}
                </p>
              ) : null}
              {Array.isArray(customer.tags) && customer.tags.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {customer.tags.map((t) => (
                    <span
                      key={t}
                      className="rounded-full bg-white border border-zinc-200 px-2 py-0.5 text-[10px] font-bold text-zinc-600"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              ) : null}
              {customer.notes ? (
                <p className="text-xs text-zinc-500 mt-2 max-w-md leading-relaxed">{customer.notes}</p>
              ) : null}
            </div>
          </div>
          <span
            className={`px-4 py-2 rounded-full text-sm font-bold shadow-sm border ${tierClass(customer.tier || 'Silver')}`}
          >
            {customer.tier || 'Silver'}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          ...(LOYALTY_UI_ENABLED
            ? [{ label: 'AeroMiles', value: customer.points ?? 0, tone: 'text-amber-700 bg-amber-50 border-amber-100', icon: 'stars' }]
            : []),
          {
            label: isRent ? 'Ενοικιάσεις' : 'Επιβεβαιωμένες',
            value: isRent
              ? String(customerRentals.length)
              : `${confirmedCount}/${customerBookings.length}`,
            tone: 'text-emerald-700 bg-emerald-50 border-emerald-100',
            icon: isRent ? 'car_rental' : 'verified',
          },
          {
            label: isRent ? 'Τζίρος rent' : 'Εισπράχθηκαν',
            value: isRent ? `€${rentalSpent.toFixed(2)}` : `€${paidTotal.toFixed(2)}`,
            tone: 'text-sky-800 bg-sky-50 border-sky-100',
            icon: 'payments',
          },
          {
            label: 'Σύνολο',
            value: `€${(isRent ? rentalSpent : totalSpent).toFixed(2)}`,
            tone: 'text-zinc-900 bg-zinc-50 border-zinc-200',
            icon: 'receipt_long',
            hint: !isRent && pendingCount > 0 ? `${pendingCount} εκκρεμείς` : null,
          },
        ].map((card) => (
          <div key={card.label} className={`rounded-2xl border p-4 ${card.tone}`}>
            <div className="flex items-center gap-2 mb-2">
              <span className="material-symbols-outlined text-[18px]">{card.icon}</span>
              <span className="text-[11px] font-bold uppercase tracking-wider opacity-70">{card.label}</span>
            </div>
            <p className="text-2xl font-bold tracking-tight tabular-nums">{card.value}</p>
            {card.hint ? <p className="text-xs font-bold text-amber-600 mt-1">{card.hint}</p> : null}
          </div>
        ))}
      </div>

      {!isRent ? (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 px-1">
          <h3 className="font-semibold text-lg flex items-center gap-2.5 tracking-tight">
            <span className="w-9 h-9 rounded-xl bg-zinc-900 text-white flex items-center justify-center">
              <span className="material-symbols-outlined text-[20px]">confirmation_number</span>
            </span>
            Εκδρομές
          </h3>
          <button
            type="button"
            onClick={() => onAddExcursion?.(customer)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold bg-sky-600 text-white hover:bg-sky-700 shadow-sm"
          >
            <span className="material-symbols-outlined text-[16px]">add</span>
            Προσθήκη εκδρομής
          </button>
        </div>
        {customerBookings.length === 0 ? (
          <div className="p-8 text-center bg-zinc-50 rounded-3xl border border-zinc-100 space-y-3">
            <p className="text-zinc-500">Δεν υπάρχουν καταγεγραμμένες κρατήσεις εκδρομών.</p>
            <button
              type="button"
              onClick={() => onAddExcursion?.(customer)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-sm font-bold bg-sky-600 text-white hover:bg-sky-700"
            >
              <span className="material-symbols-outlined text-[18px]">add</span>
              Προσθήκη εκδρομής από το γραφείο
            </button>
          </div>
        ) : (
          customerBookings.map((b) => (
            <CustomerBookingCard
              key={b.id}
              booking={b}
              onOpenDetail={openBookingTicket}
              onViewTicket={openBookingTicket}
            />
          ))
        )}
      </div>
      ) : null}

      {isRent ? (
      <div className="space-y-4">
        <h3 className="font-semibold text-lg flex items-center gap-2.5 px-1 tracking-tight">
          <span className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center">
            <span className="material-symbols-outlined text-[20px]">car_rental</span>
          </span>
          Ενοικιάσεις
          {customerRentals.length ? (
            <span className="text-sm font-semibold text-zinc-400">
              · {customerRentals.length} · €{rentalSpent.toFixed(2)}
            </span>
          ) : null}
        </h3>
        {customerRentals.length === 0 ? (
          <p className="p-6 text-center text-zinc-500 bg-teal-50/40 rounded-3xl border border-teal-100">
            Καμία ενοικίαση για αυτό το πρόσωπο.
          </p>
        ) : (
          customerRentals.map((r) => (
            <article
              key={r.id}
              className="rounded-2xl border border-teal-100 bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <p className="font-bold text-sm text-zinc-900">
                  {r.vehicle_model || 'Όχημα'} · {r.vehicle_plate || '—'}
                </p>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {r.start_time
                    ? new Date(r.start_time).toLocaleString('el-GR', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : '—'}
                  {' → '}
                  {r.end_time
                    ? new Date(r.end_time).toLocaleString('el-GR', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : '—'}
                  {r.pickup_location ? ` · ${r.pickup_location}` : ''}
                </p>
              </div>
              <div className="text-right">
                <p className="text-sm font-bold text-teal-700">€{Number(r.total_cost || 0).toFixed(2)}</p>
                <p className="text-[11px] font-bold text-zinc-500">{r.rental_status}</p>
              </div>
            </article>
          ))
        )}
      </div>
      ) : null}

      <p className="text-xs text-zinc-400 text-center">Εγγραφή: {formatJoin(customer.joinDate)}</p>
    </div>
  );
}

export default function CustomersCrmPanel({
  customers = [],
  selectedCustomer,
  setSelectedCustomer,
  bookings = [],
  rentalBookings = [],
  serviceScope = 'buses',
  onAddCustomer,
  onCustomersChange,
  onBookingsChange,
  openBookingTicket,
}) {
  const isRent = serviceScope === 'rent';
  const activityOptions = isRent ? ACTIVITY_RENT : ACTIVITY_BUSES;
  const [query, setQuery] = useState('');
  const [tierFilter, setTierFilter] = useState('all');
  const [premiumOnly, setPremiumOnly] = useState(false);
  const [activityFilter, setActivityFilter] = useState('all');
  const [sortBy, setSortBy] = useState('activity');
  const [editCustomer, setEditCustomer] = useState(null);
  const [addExcursionOpen, setAddExcursionOpen] = useState(false);

  const scopedBookings = isRent ? [] : bookings;
  const scopedRentals = isRent ? rentalBookings : [];

  const enriched = useMemo(() => {
    return customers.map((c) => {
      const email = String(c.email || '')
        .trim()
        .toLowerCase();
      const tripBookings = scopedBookings.filter(
        (b) =>
          b.customerId === c.id ||
          b.customerName === c.name ||
          (email && String(b.email || '').trim().toLowerCase() === email),
      );
      const rentals = scopedRentals.filter(
        (b) =>
          b.client_id === c.id ||
          (email &&
            String(b.client_email || '')
              .trim()
              .toLowerCase() === email),
      );
      const tripSpend = tripBookings.reduce((s, b) => s + (Number(b.price) || 0), 0);
      const rentalSpend = rentals
        .filter((b) => b.rental_status !== 'CANCELLED')
        .reduce((s, b) => s + Number(b.total_cost || 0), 0);
      const lastRental = latestByDate(rentals, ['start_time', 'created_at']);
      const lastTrip = latestByDate(tripBookings, ['date', 'departureDate', 'start_time']);
      return {
        ...c,
        tripCount: tripBookings.length,
        rentalCount: rentals.length,
        totalSpend: tripSpend + rentalSpend,
        lastRental,
        lastTrip,
      };
    });
  }, [customers, scopedBookings, scopedRentals]);

  const stats = useMemo(() => {
    const vipGold = enriched.filter((c) => ['VIP', 'Gold', 'Platinum'].includes(c.tier)).length;
    const active = enriched.filter((c) => (isRent ? c.rentalCount > 0 : c.tripCount > 0)).length;
    const spend = enriched.reduce((s, c) => s + (c.totalSpend || 0), 0);
    return { total: enriched.length, vipGold, active, spend };
  }, [enriched, isRent]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = enriched.filter((c) => matchesQuery(c, q));
    if (tierFilter !== 'all') {
      list = list.filter((c) => (c.tier || 'Silver') === tierFilter);
    } else if (premiumOnly) {
      list = list.filter((c) => ['VIP', 'Gold', 'Platinum'].includes(c.tier));
    }
    if (activityFilter === 'trips') list = list.filter((c) => c.tripCount > 0);
    if (activityFilter === 'rentals') list = list.filter((c) => c.rentalCount > 0);
    if (activityFilter === 'active') {
      list = list.filter((c) => (isRent ? c.rentalCount > 0 : c.tripCount > 0));
    }
    if (activityFilter === 'idle') {
      list = list.filter((c) => (isRent ? c.rentalCount === 0 : c.tripCount === 0));
    }
    return sortCustomers(list, sortBy);
  }, [enriched, query, tierFilter, premiumOnly, activityFilter, sortBy, isRent]);

  const clearFilters = () => {
    setQuery('');
    setTierFilter('all');
    setPremiumOnly(false);
    setActivityFilter('all');
    setSortBy('activity');
  };

  const focusAll = () => {
    setTierFilter('all');
    setPremiumOnly(false);
    setActivityFilter('all');
  };

  const focusPremium = () => {
    setTierFilter('all');
    setPremiumOnly(true);
    setActivityFilter('all');
  };

  const focusBooked = () => {
    setPremiumOnly(false);
    setActivityFilter(isRent ? 'rentals' : 'trips');
  };

  const focusSpend = () => {
    setSortBy('spend');
  };

  const handleSaved = (row) => {
    onCustomersChange?.(row);
    if (selectedCustomer && (selectedCustomer.id === row.id || selectedCustomer.email === row.email)) {
      setSelectedCustomer(row);
    }
    setEditCustomer(null);
  };

  const handleDelete = async (customer) => {
    if (!customer?.id && !customer?.email) return;
    const label = customer.name || customer.email || 'πελάτη';
    if (!window.confirm(`Διαγραφή πελάτη «${label}»;`)) return;
    const ok = await deleteCustomerFromServer(customer.id || customer.email, serviceScope);
    if (!ok) {
      toast.error('Δεν βρέθηκε ο πελάτης');
      return;
    }
    if (
      selectedCustomer &&
      (selectedCustomer.id === customer.id ||
        String(selectedCustomer.email || '').toLowerCase() ===
          String(customer.email || '').toLowerCase())
    ) {
      setSelectedCustomer(null);
    }
    onCustomersChange?.(null);
    toast.success('Ο πελάτης διαγράφηκε');
  };

  const activityCounts = {
    all: enriched.length,
    rentals: enriched.filter((c) => c.rentalCount > 0).length,
    trips: enriched.filter((c) => c.tripCount > 0).length,
    active: enriched.filter((c) => (isRent ? c.rentalCount : c.tripCount) > 0).length,
    idle: enriched.filter((c) => (isRent ? c.rentalCount : c.tripCount) === 0).length,
  };
  const tierCounts = Object.fromEntries(
    TIERS.map((tier) => [
      tier,
      tier === 'all'
        ? enriched.length
        : enriched.filter((c) => (c.tier || 'Silver') === tier).length,
    ]),
  );
  const filtersClear = !premiumOnly && tierFilter === 'all' && activityFilter === 'all' && !query.trim();

  if (selectedCustomer) {
    return (
      <>
        <CustomerDetail
          customer={selectedCustomer}
          customers={customers}
          bookings={scopedBookings}
          rentalBookings={scopedRentals}
          serviceScope={serviceScope}
          onBack={() => setSelectedCustomer(null)}
          openBookingTicket={openBookingTicket}
          onEdit={setEditCustomer}
          onDelete={handleDelete}
          onAddExcursion={isRent ? undefined : () => setAddExcursionOpen(true)}
        />
        <AddCustomerModal
          open={Boolean(editCustomer)}
          customer={editCustomer}
          serviceScope={serviceScope}
          onClose={() => setEditCustomer(null)}
          onCreated={handleSaved}
        />
        <OfficeExcursionBookingModal
          open={!isRent && addExcursionOpen}
          customer={selectedCustomer}
          bookings={scopedBookings}
          onClose={() => setAddExcursionOpen(false)}
          onCreated={() => {
            onBookingsChange?.();
            onCustomersChange?.(null);
          }}
        />
      </>
    );
  }

  return (
    <div className="relative space-y-5 pb-10 animate-in fade-in duration-500">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 -top-8 h-48 -z-10 bg-[radial-gradient(ellipse_at_top,_rgba(24,24,27,0.06),_transparent_70%)]"
      />

      <header className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4">
        <div className="space-y-1.5">
          <h2 className="text-[28px] sm:text-[34px] font-semibold tracking-tight text-zinc-900 leading-none">
            {isRent ? 'Πελάτες ενοικιάσεων' : 'Πελάτες'}
          </h2>
          <p className="text-[15px] text-zinc-500 tracking-tight max-w-lg leading-relaxed">
            {isRent
              ? 'Ξεχωριστό CRM ενοικιάσεων — δεν αναμειγνύεται με επιβάτες λεωφορείων.'
              : 'Ξεχωριστό CRM εκδρομών — δεν αναμειγνύεται με πελάτες ενοικιάσεων.'}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => exportCsv(filtered)}
            disabled={!filtered.length}
            className="px-4 py-2.5 rounded-full text-sm font-semibold border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 inline-flex items-center gap-2"
          >
            <span className="material-symbols-outlined text-[18px]">download</span>
            CSV
          </button>
          <button
            type="button"
            onClick={onAddCustomer}
            className="px-5 py-2.5 bg-zinc-900 text-white font-semibold text-sm rounded-full hover:bg-zinc-800 active:scale-[0.98] transition flex items-center gap-2 shadow-sm"
          >
            <span className="material-symbols-outlined text-[18px]">person_add</span>
            Νέος πελάτης
          </button>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {[
          {
            id: 'all',
            label: 'Πελάτες',
            value: stats.total,
            icon: 'group',
            active: filtersClear && sortBy !== 'spend',
            onClick: focusAll,
          },
          {
            id: 'premium',
            label: 'Premium',
            value: stats.vipGold,
            icon: 'workspace_premium',
            active: premiumOnly && tierFilter === 'all',
            onClick: focusPremium,
          },
          {
            id: 'booked',
            label: 'Με κρατήσεις',
            value: stats.active,
            icon: isRent ? 'car_rental' : 'confirmation_number',
            active: activityFilter === 'rentals' || activityFilter === 'trips' || activityFilter === 'active',
            onClick: focusBooked,
          },
          {
            id: 'spend',
            label: 'Τζίρος',
            value: formatMoney(stats.spend),
            icon: 'payments',
            active: sortBy === 'spend',
            onClick: focusSpend,
          },
        ].map((kpi) => (
          <button
            key={kpi.id}
            type="button"
            aria-pressed={kpi.active}
            onClick={kpi.onClick}
            className={`flex items-center gap-3 rounded-2xl border px-4 py-3.5 text-left shadow-[0_1px_0_rgba(0,0,0,0.02)] transition-colors ${
              kpi.active
                ? 'border-zinc-900 bg-zinc-900 text-white'
                : 'border-zinc-200/80 bg-white text-zinc-900 hover:border-zinc-300'
            }`}
          >
            <span
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                kpi.active ? 'bg-white/15 text-white' : 'bg-zinc-100 text-zinc-700'
              }`}
            >
              <span className="material-symbols-outlined text-[20px]">{kpi.icon}</span>
            </span>
            <span className="min-w-0">
              <span className={`block text-[11px] font-semibold uppercase tracking-wide ${kpi.active ? 'text-white/70' : 'text-zinc-400'}`}>
                {kpi.label}
              </span>
              <span className="block text-xl font-bold tabular-nums leading-tight tracking-tight">{kpi.value}</span>
            </span>
          </button>
        ))}
      </div>

      <div className="space-y-3 rounded-[24px] border border-zinc-200/80 bg-white p-3 shadow-sm sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <label className="relative min-w-0 flex-1">
            <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-[20px] text-zinc-400">
              search
            </span>
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Αναζήτηση πελάτη…"
              className="w-full rounded-2xl border border-zinc-200 bg-zinc-50/80 py-2.5 pl-11 pr-10 text-sm text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:ring-2 focus:ring-zinc-900/5"
            />
            {query ? (
              <button
                type="button"
                aria-label="Καθαρισμός αναζήτησης"
                onClick={() => setQuery('')}
                className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-100"
              >
                <span className="material-symbols-outlined text-[16px]">close</span>
              </button>
            ) : null}
          </label>
          <div className="flex flex-wrap gap-1 rounded-full border border-zinc-200 bg-zinc-50 p-1">
            {[
              { id: 'activity', label: 'Δραστηριότητα' },
              { id: 'spend', label: 'Τζίρος' },
              { id: 'joined', label: 'Νεότεροι' },
              { id: 'name', label: 'Όνομα' },
            ].map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setSortBy(option.id)}
                className={`rounded-full px-3 py-1.5 text-xs font-bold ${
                  sortBy === option.id ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-500 hover:text-zinc-800'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {activityOptions.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => {
                setActivityFilter(option.id);
                if (option.id !== 'all') setPremiumOnly(false);
              }}
              className={`rounded-full border px-3 py-1.5 text-xs font-bold transition-all ${
                activityFilter === option.id
                  ? 'border-zinc-900 bg-zinc-900 text-white'
                  : 'border-zinc-200 bg-zinc-50 text-zinc-600 hover:border-zinc-300'
              }`}
            >
              {option.label} · {activityCounts[option.id] ?? 0}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {TIERS.map((tier) => {
            const active = tier === 'all' ? tierFilter === 'all' && !premiumOnly : tierFilter === tier;
            const label = tier === 'all' ? 'Όλα τα tiers' : tier;
            return (
              <button
                key={tier}
                type="button"
                onClick={() => {
                  setTierFilter(tier);
                  setPremiumOnly(false);
                }}
                className={`rounded-full border px-3 py-1.5 text-xs font-bold transition-all ${
                  active
                    ? 'border-zinc-900 bg-zinc-900 text-white'
                    : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300'
                }`}
              >
                {label} · {tierCounts[tier] ?? 0}
              </button>
            );
          })}
          <span className="ml-auto self-center text-xs font-semibold tabular-nums text-zinc-400">
            {filtered.length} από {enriched.length}
          </span>
          {!filtersClear || sortBy !== 'activity' ? (
            <button type="button" onClick={clearFilters} className="text-xs font-bold text-zinc-700 hover:underline">
              Καθαρισμός
            </button>
          ) : null}
        </div>
      </div>

      {enriched.length === 0 ? (
        <EmptyState onAdd={onAddCustomer} />
      ) : filtered.length === 0 ? (
        <NoResults onClear={clearFilters} />
      ) : (
        <div className="grid gap-3">
          {filtered.map((customer) => (
            <CustomerCard
              key={customer.id}
              customer={customer}
              isRent={isRent}
              onOpen={() => setSelectedCustomer(customer)}
              onEdit={() => setEditCustomer(customer)}
              onDelete={() => handleDelete(customer)}
            />
          ))}
        </div>
      )}

      <AddCustomerModal
        open={Boolean(editCustomer)}
        customer={editCustomer}
        serviceScope={serviceScope}
        onClose={() => setEditCustomer(null)}
        onCreated={handleSaved}
      />
    </div>
  );
}

function StatBox({ label, value, hint }) {
  return (
    <div className="rounded-2xl bg-zinc-50 px-3 py-2.5">
      <p className="text-[10px] font-bold uppercase tracking-wide text-zinc-400">{label}</p>
      <p className="mt-0.5 text-sm font-bold leading-tight tracking-tight text-zinc-900">{value}</p>
      {hint ? <p className="mt-0.5 text-[11px] font-medium text-zinc-500">{hint}</p> : null}
    </div>
  );
}

function ActionLink({ icon, label, href, onClick, tone = 'neutral', className = '' }) {
  const tones = {
    neutral: 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50',
    primary: 'border-zinc-900 bg-zinc-900 text-white hover:bg-zinc-800',
    danger: 'border-rose-200 bg-white text-rose-700 hover:bg-rose-50',
  };
  const cls = `inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold ${tones[tone]} ${className}`;
  const glyph = <span className="material-symbols-outlined text-[16px]">{icon}</span>;
  if (href) {
    return (
      <a href={href} className={cls} onClick={(e) => e.stopPropagation()}>
        {glyph}
        {label}
      </a>
    );
  }
  return (
    <button
      type="button"
      className={cls}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.();
      }}
    >
      {glyph}
      {label}
    </button>
  );
}

function CustomerCard({ customer, isRent, onOpen, onEdit, onDelete }) {
  const count = isRent ? customer.rentalCount : customer.tripCount;
  const last = isRent ? customer.lastRental : customer.lastTrip;
  const lastDate = last?.start_time || last?.date || last?.departureDate;
  const lastStatus = isRent
    ? RENT_STATUS_LABEL[last?.rental_status] || last?.rental_status
    : last?.status;
  const activityLine = !count
    ? (isRent ? 'Καμία ενοικίαση ακόμα' : 'Καμία εκδρομή ακόμα')
    : [lastStatus, lastDate ? formatStamp(lastDate) : null].filter(Boolean).join(' · ');
  const tags = (customer.tags || []).filter(Boolean).slice(0, 3);
  return (
    <article className="rounded-[24px] border border-zinc-200/80 bg-white p-4 shadow-sm transition-colors hover:border-zinc-300 sm:p-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
        <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-start gap-3 text-left">
          <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-sm font-bold ${AVATAR_STYLES[customer.tier] || AVATAR_STYLES.Silver}`}>
            {initials(customer.name)}
          </span>
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-2">
              <span className="truncate text-base font-bold text-zinc-900">{customer.name}</span>
              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${tierClass(customer.tier || 'Silver')}`}>
                {customer.tier || 'Silver'}
              </span>
            </span>
            {customer.company ? (
              <span className="mt-0.5 block truncate text-xs font-semibold text-zinc-500">{customer.company}</span>
            ) : null}
            <span className="mt-1 block truncate text-sm text-zinc-600">{customer.email || 'Χωρίς email'}</span>
            <span className="block text-sm tabular-nums text-zinc-500">{customer.phone || 'Χωρίς τηλέφωνο'}</span>
            <span className="mt-1.5 block text-xs font-semibold text-zinc-500">{activityLine}</span>
            {tags.length ? (
              <span className="mt-2 flex flex-wrap gap-1">
                {tags.map((tag) => (
                  <span key={tag} className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-bold text-zinc-600">
                    {tag}
                  </span>
                ))}
              </span>
            ) : null}
          </span>
        </button>
        <div className="grid grid-cols-3 gap-2 lg:w-[320px] lg:shrink-0">
          <StatBox
            label={isRent ? 'Ενοικιάσεις' : 'Εκδρομές'}
            value={count}
            hint={count ? null : 'καμία ακόμα'}
          />
          <StatBox label="Τζίρος" value={formatMoney(customer.totalSpend)} />
          <StatBox label="Εγγραφή" value={formatJoin(customer.joinDate)} hint={relativeWhen(customer.joinDate)} />
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-3">
        {customer.phone ? <ActionLink icon="call" label="Κλήση" href={`tel:${customer.phone}`} /> : null}
        {customer.email ? <ActionLink icon="mail" label="Email" href={`mailto:${customer.email}`} /> : null}
        <ActionLink
          icon="content_copy"
          label="Αντιγραφή"
          onClick={() => copyText([customer.email, customer.phone].filter(Boolean).join('\n'), 'Στοιχεία')}
        />
        <ActionLink icon="edit" label="Επεξεργασία" onClick={onEdit} />
        <ActionLink icon="arrow_forward" label="Άνοιγμα" tone="primary" onClick={onOpen} />
        <ActionLink icon="delete" label="Διαγραφή" tone="danger" className="ml-auto" onClick={onDelete} />
        {LOYALTY_UI_ENABLED ? (
          <span className="ml-auto text-xs font-bold text-amber-700">{customer.points ?? 0} miles</span>
        ) : null}
      </div>
    </article>
  );
}

function EmptyState({ onAdd }) {
  return (
    <div className="flex flex-col items-center gap-3 py-14 px-4 text-center">
      <span className="w-14 h-14 rounded-2xl bg-zinc-100 text-zinc-400 flex items-center justify-center">
        <span className="material-symbols-outlined text-3xl">group_off</span>
      </span>
      <p className="font-bold text-zinc-800">Δεν υπάρχουν πελάτες ακόμα</p>
      <p className="text-sm text-zinc-500 max-w-sm">
        Προσθέστε πελάτη χειροκίνητα ή θα εμφανιστούν αυτόματα από κρατήσεις.
      </p>
      <button
        type="button"
        onClick={onAdd}
        className="mt-1 px-5 py-2.5 rounded-full bg-zinc-900 text-white text-sm font-bold inline-flex items-center gap-2"
      >
        <span className="material-symbols-outlined text-[18px]">person_add</span>
        Νέος πελάτης
      </button>
    </div>
  );
}

function NoResults({ onClear }) {
  return (
    <div className="flex flex-col items-center gap-2 py-12 px-4 text-center">
      <span className="material-symbols-outlined text-3xl text-zinc-300">filter_alt_off</span>
      <p className="font-bold text-zinc-700">Κανένα αποτέλεσμα</p>
      <p className="text-sm text-zinc-500">Δοκιμάστε άλλη αναζήτηση ή φίλτρο.</p>
      <button type="button" onClick={onClear} className="mt-1 text-sm font-bold text-zinc-800 hover:underline">
        Καθαρισμός φίλτρων
      </button>
    </div>
  );
}
