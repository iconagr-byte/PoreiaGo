/**
 * Rent desk «Χαρτούρα» — booking contracts, signatures, printable agreements.
 */
import { useEffect, useMemo, useState } from 'react';
import RentalBookingAgreement from './RentalBookingAgreement.jsx';
import RentalCheckout from './RentalCheckout.jsx';
import {
  paperworkStatusChipClass,
  paperworkStatusForBooking,
} from '../../../lib/rental/rentalPaperwork.js';

function euro(n) {
  return `€${Number(n || 0).toFixed(2)}`;
}

function formatWhen(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('el-GR', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

const RENT_STATUS_LABEL = {
  RESERVED: 'Πληρωμή',
  CONFIRMED: 'Επιβεβαιωμένη',
  ACTIVE: 'Ενεργή',
  COMPLETED: 'Ολοκληρωμένη',
  CANCELLED: 'Ακυρωμένη',
  PENDING: 'Εκκρεμεί',
};

function rentStatusLabel(status) {
  const key = String(status || '').toUpperCase();
  return RENT_STATUS_LABEL[key] || status || '—';
}

function needsSignature(paper) {
  return paper.statusKey === 'missing' || paper.statusKey === 'online_ready';
}

function pendingRank(paper) {
  if (paper.statusKey === 'missing') return 0;
  if (paper.statusKey === 'online_ready') return 1;
  if (paper.statusKey === 'pickup_only') return 2;
  if (paper.statusKey === 'complete') return 3;
  return 4;
}

export default function RentalPaperworkDesk({
  bookings = [],
  vehicles = [],
  inspections = [],
  loading = false,
  officeName,
  initialBookingId = null,
  onOpenCheckIn,
  onOpenWizard,
  onConsumedFocus,
  onBookingUpdated,
  onInspectionsUpdated,
  onToast,
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('newest');
  const [selectedId, setSelectedId] = useState(initialBookingId || null);
  const [checkoutId, setCheckoutId] = useState(null);

  useEffect(() => {
    if (!initialBookingId) return undefined;
    setSelectedId(initialBookingId);
    onConsumedFocus?.();
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to new focus id
  }, [initialBookingId]);

  const decorated = useMemo(
    () =>
      (bookings || []).map((b) => ({
        booking: b,
        paper: paperworkStatusForBooking(b, inspections),
        vehicle: (vehicles || []).find((v) => v.id === b.vehicle_id) || null,
      })),
    [bookings, vehicles, inspections],
  );

  const counts = useMemo(
    () => ({
      all: decorated.length,
      pending: decorated.filter(({ paper }) => needsSignature(paper)).length,
      signed: decorated.filter(({ paper }) => paper.pickupSigned).length,
      complete: decorated.filter(({ paper }) => paper.statusKey === 'complete').length,
      active: decorated.filter(({ booking }) =>
        ['CONFIRMED', 'ACTIVE'].includes(booking.rental_status),
      ).length,
    }),
    [decorated],
  );

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = decorated.filter(({ booking, paper }) => {
      if (filter === 'PENDING') return needsSignature(paper);
      if (filter === 'SIGNED') return paper.pickupSigned;
      if (filter === 'COMPLETE') return paper.statusKey === 'complete';
      if (filter === 'ACTIVE') return ['CONFIRMED', 'ACTIVE'].includes(booking.rental_status);
      return true;
    }).filter(({ booking, paper }) => {
      if (!q) return true;
      const hay = [
        booking.client_name,
        booking.client_email,
        booking.client_phone,
        booking.vehicle_plate,
        booking.vehicle_model,
        booking.pickup_location,
        booking.id,
        paper.statusLabel,
        rentStatusLabel(booking.rental_status),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
    const next = filtered.slice();
    next.sort((a, b) => {
      if (sortBy === 'pending') {
        const rank = pendingRank(a.paper) - pendingRank(b.paper);
        if (rank !== 0) return rank;
      }
      const cmp = String(a.booking.start_time || '').localeCompare(String(b.booking.start_time || ''));
      return sortBy === 'oldest' ? cmp : -cmp;
    });
    return next;
  }, [decorated, query, filter, sortBy]);

  const selected = decorated.find((r) => r.booking.id === selectedId) || null;
  const checkoutRow =
    rows.find((r) => r.booking.id === checkoutId) ||
    (bookings || [])
      .map((b) => ({
        booking: b,
        vehicle: (vehicles || []).find((v) => v.id === b.vehicle_id) || null,
      }))
      .find((r) => r.booking.id === checkoutId) ||
    null;

  if (checkoutRow) {
    return (
      <RentalCheckout
        booking={checkoutRow.booking}
        vehicle={checkoutRow.vehicle}
        officeName={officeName}
        onCancel={() => setCheckoutId(null)}
        onComplete={(updated) => {
          onBookingUpdated?.(updated);
          setCheckoutId(null);
          if (updated?.id) setSelectedId(updated.id);
        }}
        onToast={onToast}
      />
    );
  }

  if (selected) {
    return (
      <RentalBookingAgreement
        booking={selected.booking}
        vehicle={selected.vehicle}
        inspections={inspections}
        officeName={officeName}
        onClose={() => setSelectedId(null)}
        onOpenCheckIn={onOpenCheckIn}
        onOpenCheckout={() => {
          setCheckoutId(selected.booking.id);
          setSelectedId(null);
        }}
        onBookingUpdated={onBookingUpdated}
        onInspectionsUpdated={onInspectionsUpdated}
        onToast={onToast}
      />
    );
  }

  const filtersClear = filter === 'ALL' && !query.trim() && sortBy === 'newest';
  const clearDesk = () => {
    setQuery('');
    setFilter('ALL');
    setSortBy('newest');
  };

  const copyText = async (value) => {
    const text = String(value || '').trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      onToast?.('success', 'Αντιγράφηκε');
    } catch {
      onToast?.('error', 'Δεν αντιγράφηκε');
    }
  };

  return (
    <div className="space-y-3">
      <section className="rounded-[22px] border border-black/[0.06] bg-white/90 p-4 shadow-[0_1px_0_rgba(255,255,255,0.8)_inset]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h3 className="text-[1.05rem] font-bold tracking-tight text-[#1d1d1f]">
              Χαρτούρα κρατήσεων
            </h3>
            <p className="mt-0.5 text-[0.8125rem] tracking-tight text-[#6e6e73]">
              {loading && decorated.length === 0
                ? 'Φόρτωση φακέλων…'
                : `${rows.length} εμφανίζονται · ${decorated.length} σύνολο · ${officeName || 'Γραφείο'}`}
            </p>
          </div>
          {onOpenWizard ? (
            <button
              type="button"
              onClick={onOpenWizard}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#0a7a6c] px-4 py-2 text-[13px] font-semibold tracking-tight text-white shadow-sm transition hover:bg-[#08685c]"
            >
              <span className="material-symbols-outlined text-[18px]">add</span>
              Νέα κράτηση
            </button>
          ) : null}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-5">
          {[
            { id: 'ALL', label: 'Φάκελοι', value: counts.all, icon: 'folder_open' },
            { id: 'PENDING', label: 'Εκκρεμούν', value: counts.pending, icon: 'draw' },
            { id: 'SIGNED', label: 'Παραλαβή', value: counts.signed, icon: 'login' },
            { id: 'COMPLETE', label: 'Πλήρεις', value: counts.complete, icon: 'verified' },
            { id: 'ACTIVE', label: 'Ενεργές', value: counts.active, icon: 'key' },
          ].map((kpi) => {
            const active = filter === kpi.id;
            return (
              <button
                key={kpi.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(kpi.id)}
                className={`flex items-center gap-2.5 rounded-2xl border px-3 py-3 text-left transition ${
                  active
                    ? 'border-[#1d1d1f] bg-[#1d1d1f] text-white shadow-sm'
                    : 'border-black/[0.06] bg-[#f5f5f7] text-[#1d1d1f] hover:bg-white'
                }`}
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    active ? 'bg-white/15 text-white' : 'bg-white text-[#0a7a6c]'
                  }`}
                >
                  <span className="material-symbols-outlined text-[18px]">{kpi.icon}</span>
                </span>
                <span className="min-w-0">
                  <span className={`block text-[10px] font-semibold uppercase tracking-wide ${active ? 'text-white/70' : 'text-[#86868b]'}`}>
                    {kpi.label}
                  </span>
                  <span className="block text-lg font-bold tabular-nums leading-tight">{kpi.value}</span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex flex-col gap-2 lg:flex-row lg:items-center">
          <div className="relative min-w-0 flex-1">
            <span className="material-symbols-outlined pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-[#86868b]">
              search
            </span>
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Όνομα, πινακίδα, τηλέφωνο, email…"
              className="w-full rounded-full border border-black/[0.08] bg-[#f5f5f7] py-2.5 pl-9 pr-10 text-sm tracking-tight text-[#1d1d1f] outline-none focus:border-[#0a7a6c]/40 focus:bg-white"
            />
            {query ? (
              <button
                type="button"
                aria-label="Καθαρισμός αναζήτησης"
                onClick={() => setQuery('')}
                className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
              >
                <span className="material-symbols-outlined text-[16px]">close</span>
              </button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-full bg-[#f5f5f7] p-1">
            {[
              { id: 'newest', label: 'Νεότερες' },
              { id: 'oldest', label: 'Παλαιότερες' },
              { id: 'pending', label: 'Εκκρεμείς' },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={sortBy === s.id}
                onClick={() => setSortBy(s.id)}
                className={`rounded-full px-3 py-1.5 text-[11px] font-semibold tracking-tight transition ${
                  sortBy === s.id ? 'bg-[#1d1d1f] text-white shadow-sm' : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
          {!filtersClear ? (
            <button
              type="button"
              onClick={clearDesk}
              className="rounded-full px-3 py-2 text-[12px] font-semibold text-[#0a7a6c] hover:bg-[#0a7a6c]/8"
            >
              Καθαρισμός
            </button>
          ) : null}
        </div>
      </section>

      {loading && decorated.length === 0 ? (
        <div className="min-h-[8rem] rounded-[22px] border border-black/[0.06] bg-white" aria-busy="true" />
      ) : rows.length === 0 ? (
        <div className="rounded-[22px] border border-black/[0.06] bg-white px-6 py-10 text-center">
          <span className="material-symbols-outlined text-[32px] text-[#c7c7cc]">description</span>
          <p className="mt-2 text-sm font-semibold tracking-tight text-[#1d1d1f]">
            {decorated.length === 0 ? 'Δεν υπάρχει χαρτούρα ακόμα.' : 'Κανένας φάκελος για αυτά τα φίλτρα.'}
          </p>
          <p className="mx-auto mt-1 max-w-md text-[13px] tracking-tight text-[#6e6e73]">
            {decorated.length === 0
              ? 'Με κάθε κράτηση ανοίγει φάκελος σύμβασης, παραλαβής και επιστροφής.'
              : 'Καθάρισε την αναζήτηση ή γύρνα σε όλους τους φακέλους.'}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {decorated.length === 0 && onOpenWizard ? (
              <button
                type="button"
                onClick={onOpenWizard}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#0a7a6c] px-4 py-2 text-[13px] font-semibold text-white"
              >
                <span className="material-symbols-outlined text-[18px]">add</span>
                Νέα κράτηση
              </button>
            ) : (
              <button
                type="button"
                onClick={clearDesk}
                className="rounded-full border border-black/[0.08] bg-[#f5f5f7] px-4 py-2 text-[13px] font-semibold text-[#1d1d1f]"
              >
                Όλοι οι φάκελοι
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid gap-2.5">
          {rows.map(({ booking: b, paper }) => {
            const plate = b.vehicle_plate || b.vehicle_model || '—';
            const legalDone = Boolean(paper.legal?.pickupReady || paper.legal?.packComplete);
            const showSign = !paper.pickupSigned || (paper.legal?.signedCount ?? 0) < 6;
            const showPickup = !paper.pickupSigned && Boolean(onOpenCheckIn) && paper.statusKey !== 'cancelled';
            const showReturn =
              paper.pickupSigned && !paper.returnSigned && paper.statusKey !== 'cancelled' && Boolean(onOpenCheckIn);
            return (
              <article
                key={b.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedId(b.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedId(b.id);
                  }
                }}
                className="overflow-hidden rounded-[18px] border border-black/[0.07] bg-white text-left shadow-[0_4px_18px_rgba(15,23,42,0.04)] transition hover:border-black/[0.12] hover:shadow-[0_8px_24px_rgba(15,23,42,0.07)] cursor-pointer"
              >
                <div className="flex flex-col gap-3 px-4 py-3.5 lg:flex-row lg:items-stretch lg:justify-between">
                  <div className="min-w-0 flex-1 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-[0.95rem] font-bold tracking-tight text-[#1d1d1f]">
                          {b.client_name || 'Πελάτης'}
                        </p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] tracking-tight text-[#6e6e73]">
                          <span className="inline-flex items-center gap-1 font-mono text-[12px] font-semibold text-[#1d1d1f]">
                            <span className="material-symbols-outlined text-[15px] text-[#86868b]">directions_car</span>
                            {plate}
                          </span>
                          <span className="text-[#d2d2d7]">·</span>
                          <span className="inline-flex items-center gap-1">
                            <span className="material-symbols-outlined text-[15px] text-[#86868b]">calendar_month</span>
                            {formatWhen(b.start_time)}
                            <span className="text-[#c7c7cc]">→</span>
                            {formatWhen(b.end_time)}
                          </span>
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span className="text-[1.05rem] font-bold tabular-nums tracking-tight text-[#1d1d1f]">
                          {euro(b.total_cost)}
                        </span>
                        <span className="rounded-full bg-[#f5f5f7] px-2 py-0.5 text-[10px] font-bold tracking-tight text-[#6e6e73]">
                          {rentStatusLabel(b.rental_status)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <ProgressPill done={legalDone} icon="gavel" label={`Νομικά ${paper.legal?.signedCount ?? 0}/${paper.legal?.total ?? 0}`} />
                      <ProgressPill done={paper.pickupSigned} icon="login" label="Παραλαβή" />
                      <ProgressPill done={paper.returnSigned} icon="logout" label="Επιστροφή" />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold tracking-tight ${paperworkStatusChipClass(paper.statusKey)}`}>
                        {paper.statusLabel}
                      </span>
                      {paper.onlineCheckinReady || b.online_checkin_ready ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#34c759]/15 px-2.5 py-0.5 text-[10px] font-bold tracking-tight text-[#248a3d]">
                          <span className="material-symbols-outlined text-[12px]">task_alt</span>
                          Online check-in
                        </span>
                      ) : null}
                      {b.client_phone ? (
                        <span className="inline-flex items-center gap-1 text-[12px] tracking-tight text-[#86868b]">
                          <span className="material-symbols-outlined text-[14px]">call</span>
                          {b.client_phone}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div
                    className="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-black/[0.05] pt-3 lg:w-[11.5rem] lg:flex-col lg:items-stretch lg:border-l lg:border-t-0 lg:pl-3 lg:pt-0"
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedId(b.id)}
                      className="inline-flex items-center justify-center gap-1 rounded-full bg-[#1d1d1f] px-3 py-2 text-[11px] font-semibold tracking-tight text-white"
                    >
                      <span className="material-symbols-outlined text-[15px]">folder_open</span>
                      Άνοιγμα
                    </button>
                    {showSign && paper.statusKey !== 'cancelled' ? (
                      <button
                        type="button"
                        onClick={() => setCheckoutId(b.id)}
                        className="inline-flex items-center justify-center gap-1 rounded-full border border-[#0a7a6c]/30 bg-[#0a7a6c]/10 px-3 py-2 text-[11px] font-semibold tracking-tight text-[#0a7a6c]"
                      >
                        <span className="material-symbols-outlined text-[15px]">draw</span>
                        Υπογραφή
                      </button>
                    ) : null}
                    {showPickup ? (
                      <button
                        type="button"
                        onClick={() => onOpenCheckIn(b.id, 'PICKUP_CHECK')}
                        className="inline-flex items-center justify-center gap-1 rounded-full border border-black/[0.08] bg-[#f5f5f7] px-3 py-2 text-[11px] font-semibold tracking-tight text-[#1d1d1f]"
                      >
                        <span className="material-symbols-outlined text-[15px]">
                          {paper.onlineCheckinReady || b.online_checkin_ready ? 'task_alt' : 'login'}
                        </span>
                        {paper.onlineCheckinReady || b.online_checkin_ready ? 'Έτοιμο' : 'Check-in'}
                      </button>
                    ) : null}
                    {showReturn ? (
                      <button
                        type="button"
                        onClick={() => onOpenCheckIn(b.id, 'RETURN_CHECK')}
                        className="inline-flex items-center justify-center gap-1 rounded-full border border-black/[0.08] bg-[#f5f5f7] px-3 py-2 text-[11px] font-semibold tracking-tight text-[#1d1d1f]"
                      >
                        <span className="material-symbols-outlined text-[15px]">logout</span>
                        Επιστροφή
                      </button>
                    ) : null}
                    <div className="flex gap-1.5">
                      {b.client_phone ? (
                        <a
                          href={`tel:${b.client_phone}`}
                          className="inline-flex flex-1 items-center justify-center rounded-full border border-black/[0.08] px-2 py-2 text-[#1d1d1f]"
                          aria-label="Κλήση"
                        >
                          <span className="material-symbols-outlined text-[16px]">call</span>
                        </a>
                      ) : null}
                      {b.client_email ? (
                        <a
                          href={`mailto:${b.client_email}`}
                          className="inline-flex flex-1 items-center justify-center rounded-full border border-black/[0.08] px-2 py-2 text-[#1d1d1f]"
                          aria-label="Email"
                        >
                          <span className="material-symbols-outlined text-[16px]">mail</span>
                        </a>
                      ) : null}
                      {(b.client_phone || b.client_email) ? (
                        <button
                          type="button"
                          aria-label="Αντιγραφή στοιχείων"
                          onClick={() => copyText([b.client_name, b.client_phone, b.client_email].filter(Boolean).join(' · '))}
                          className="inline-flex flex-1 items-center justify-center rounded-full border border-black/[0.08] px-2 py-2 text-[#1d1d1f]"
                        >
                          <span className="material-symbols-outlined text-[16px]">content_copy</span>
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ProgressPill({ done, icon, label }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold tracking-tight ${
        done ? 'bg-[#0a7a6c]/12 text-[#0a7a6c]' : 'bg-[#f5f5f7] text-[#6e6e73]'
      }`}
    >
      <span className="material-symbols-outlined text-[14px]">{done ? 'check_circle' : icon}</span>
      {label}
    </span>
  );
}
