/**
 * Desk booking wizard — dates → vehicle → customer (office channel).
 */
import { useEffect, useMemo, useState } from 'react';
import { resolveSiteAssetUrl } from '../../../services/siteAppearanceApi.js';
import { RENT_VEHICLE_CATEGORIES } from '../../../lib/rental/rentVehicleCategories.js';
import { CUSTOMER_SERVICE_RENT, loadCustomersByService } from '../../../lib/customers/customerStore.js';

function euro(n) {
  return `€${Number(n || 0).toLocaleString('el-GR', { maximumFractionDigits: 2 })}`;
}

function toLocalInputValue(date) {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function addDays(base, days) {
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  return d;
}

function roundToNextHour(date = new Date()) {
  const d = new Date(date);
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  return d;
}

function rentalDays(startStr, endStr) {
  if (!startStr || !endStr) return null;
  const a = new Date(startStr).getTime();
  const b = new Date(endStr).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return null;
  return Math.max(1, Math.ceil((b - a) / (24 * 60 * 60 * 1000)));
}

function formatWhen(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('el-GR', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function presetWindow(preset) {
  const start = roundToNextHour();
  if (preset === 'weekend') {
    const sat = new Date(start);
    const day = sat.getDay();
    const add = day === 6 ? 0 : (6 - day + 7) % 7 || 7;
    sat.setDate(sat.getDate() + add);
    sat.setHours(10, 0, 0, 0);
    return { start: sat, end: addDays(sat, 2) };
  }
  const days = preset === '3d' ? 3 : preset === '7d' ? 7 : 1;
  return { start, end: addDays(start, days) };
}

function activePreset(startStr, endStr) {
  if (!startStr || !endStr) return '';
  const start = new Date(startStr);
  const end = new Date(endStr);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return '';
  const hours = (end.getTime() - start.getTime()) / 36e5;
  if (start.getDay() === 6 && start.getHours() === 10 && end.getDay() === 1 && Math.abs(hours - 48) < 1) {
    return 'weekend';
  }
  if (Math.abs(hours - 24) < 0.2) return '1d';
  if (Math.abs(hours - 72) < 0.2) return '3d';
  if (Math.abs(hours - 168) < 0.2) return '7d';
  return '';
}

const STEPS = [
  { id: 1, label: 'Ημερομηνίες', icon: 'calendar_month' },
  { id: 2, label: 'Όχημα', icon: 'directions_car' },
  { id: 3, label: 'Πελάτης', icon: 'person' },
];

const PICKUP_PRESETS = ['Γραφείο', 'Αεροδρόμιο', 'Λιμάνι', 'Ξενοδοχείο'];
const PICKUP_HOURS = [9, 10, 12, 14, 18];
const SEAT_CHOICES = [2, 4, 5, 7, 9];

const fieldClass =
  'mt-1.5 w-full rounded-2xl border border-black/[0.08] bg-[#f5f5f7] px-3.5 py-3 text-sm font-semibold text-[#1d1d1f] outline-none transition focus:border-[#0a7a6c]/40 focus:bg-white';

export default function RentalDeskBookingWizard({
  wiz,
  setWiz,
  busy = false,
  onSearchAvailability,
  onConfirm,
  onCancel,
}) {
  const [sameReturn, setSameReturn] = useState(
    () => !wiz.dropoff_location || wiz.dropoff_location === wiz.pickup_location,
  );
  const [vehicleQuery, setVehicleQuery] = useState('');

  useEffect(() => {
    if (wiz.start_time || wiz.end_time) return;
    const { start, end } = presetWindow('1d');
    setWiz((w) => ({
      ...w,
      start_time: w.start_time || toLocalInputValue(start),
      end_time: w.end_time || toLocalInputValue(end),
    }));
  }, [setWiz, wiz.start_time, wiz.end_time]);

  const days = rentalDays(wiz.start_time, wiz.end_time);
  const datesInvalid = Boolean(wiz.start_time && wiz.end_time && !days);
  const preset = activePreset(wiz.start_time, wiz.end_time);
  const selectedVehicle = useMemo(
    () => (wiz.suggestions || []).find((v) => v.id === wiz.vehicle_id) || null,
    [wiz.suggestions, wiz.vehicle_id],
  );

  const filteredVehicles = useMemo(() => {
    const q = vehicleQuery.trim().toLowerCase();
    const rows = wiz.suggestions || [];
    if (!q) return rows;
    return rows.filter((v) =>
      [v.plate_number, v.model, v.category, v.description]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [wiz.suggestions, vehicleQuery]);

  const customerMatches = useMemo(() => {
    const q = [wiz.client_name, wiz.client_phone, wiz.client_email].join(' ').trim().toLowerCase();
    if (q.length < 2) return [];
    let people = [];
    try {
      people = loadCustomersByService(CUSTOMER_SERVICE_RENT) || [];
    } catch {
      people = [];
    }
    return people
      .filter((c) => {
        const hay = [c.name, c.email, c.phone].filter(Boolean).join(' ').toLowerCase();
        const exact =
          String(c.email || '').toLowerCase() === String(wiz.client_email || '').trim().toLowerCase() &&
          String(c.name || '').trim() === String(wiz.client_name || '').trim();
        return hay.includes(q) && !exact;
      })
      .slice(0, 4);
  }, [wiz.client_name, wiz.client_phone, wiz.client_email]);

  const applyPreset = (id) => {
    const { start, end } = presetWindow(id);
    setWiz((w) => ({
      ...w,
      start_time: toLocalInputValue(start),
      end_time: toLocalInputValue(end),
    }));
  };

  const setPickupHour = (hour) => {
    if (!wiz.start_time || !wiz.end_time) {
      applyPreset('1d');
      return;
    }
    const start = new Date(wiz.start_time);
    const end = new Date(wiz.end_time);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return;
    const deltaMin = hour * 60 - (start.getHours() * 60 + start.getMinutes());
    start.setHours(hour, 0, 0, 0);
    end.setTime(end.getTime() + deltaMin * 60 * 1000);
    setWiz((w) => ({
      ...w,
      start_time: toLocalInputValue(start),
      end_time: toLocalInputValue(end),
    }));
  };

  const setPickup = (value) => {
    setWiz((w) => ({
      ...w,
      pickup_location: value,
      dropoff_location: sameReturn ? value : w.dropoff_location,
    }));
  };

  const fillCustomer = (person) => {
    setWiz((w) => ({
      ...w,
      client_name: person.name || w.client_name,
      client_email: person.email || w.client_email,
      client_phone: person.phone || w.client_phone,
    }));
  };

  const goStep = (step) => {
    if (step === 1) setWiz((w) => ({ ...w, step: 1 }));
    if (step === 2 && (wiz.suggestions || []).length) setWiz((w) => ({ ...w, step: 2 }));
    if (step === 3 && wiz.vehicle_id) setWiz((w) => ({ ...w, step: 3 }));
  };

  const pickupHour = wiz.start_time ? new Date(wiz.start_time).getHours() : null;

  return (
    <div className="rent-desk-wizard max-w-3xl space-y-4">
      <div className="rounded-[28px] border border-black/[0.06] bg-white p-5 shadow-[0_12px_40px_rgba(15,23,42,0.05)] sm:p-6">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-[#0a7a6c]">
              Κράτηση γραφείου
            </p>
            <h3 className="mt-0.5 text-xl font-bold tracking-tight text-[#1d1d1f]">
              Νέα ενοικίαση από το desk
            </h3>
            <p className="mt-1 max-w-md text-sm text-[#6e6e73]">
              {days
                ? `${formatWhen(wiz.start_time)} → ${formatWhen(wiz.end_time)} · ${days} ${days === 1 ? 'ημέρα' : 'ημέρες'}`
                : 'Διάλεξε διάρκεια, όχημα και πελάτη. Η κράτηση ανοίγει στη χαρτούρα.'}
            </p>
          </div>
          {onCancel ? (
            <button
              type="button"
              onClick={onCancel}
              className="rounded-full border border-black/[0.08] bg-[#f5f5f7] px-3.5 py-2 text-xs font-bold text-[#1d1d1f] hover:bg-white"
            >
              Κλείσιμο
            </button>
          ) : null}
        </div>

        <ol className="mb-6 grid grid-cols-3 gap-2">
          {STEPS.map((s) => {
            const active = wiz.step === s.id;
            const done = wiz.step > s.id;
            const clickable =
              s.id === 1 ||
              (s.id === 2 && (wiz.suggestions || []).length > 0) ||
              (s.id === 3 && wiz.vehicle_id);
            const hint =
              s.id === 1 && days
                ? `${days} ημ.`
                : s.id === 2 && selectedVehicle
                  ? selectedVehicle.plate_number
                  : s.id === 3 && wiz.client_name
                    ? wiz.client_name.split(' ')[0]
                    : '';
            return (
              <li key={s.id}>
                <button
                  type="button"
                  disabled={!clickable}
                  onClick={() => goStep(s.id)}
                  className={`w-full min-w-0 rounded-2xl border px-2 py-2 text-left transition ${
                    active
                      ? 'border-[#1d1d1f] bg-[#1d1d1f] text-white shadow-sm'
                      : done
                        ? 'border-[#0a7a6c]/25 bg-[#0a7a6c]/10 text-[#0a7a6c]'
                        : 'border-black/[0.06] bg-[#f5f5f7] text-[#86868b]'
                  } disabled:cursor-default`}
                >
                  <span className="flex min-w-0 items-start gap-1.5">
                    <span className="material-symbols-outlined shrink-0 text-[18px]">
                      {done && !active ? 'check_circle' : s.icon}
                    </span>
                    <span className="min-w-0">
                      <span className="block whitespace-normal text-[11px] font-bold leading-tight sm:text-xs">
                        {s.id}. {s.label}
                      </span>
                      {hint ? (
                        <span className={`block truncate text-[10px] font-semibold ${active ? 'text-white/70' : 'opacity-80'}`}>
                          {hint}
                        </span>
                      ) : null}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>

        {wiz.step === 1 && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: '1d', label: '1 ημέρα' },
                { id: '3d', label: '3 ημέρες' },
                { id: '7d', label: '7 ημέρες' },
                { id: 'weekend', label: 'Σαβ – Δευ' },
              ].map((p) => {
                const on = preset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => applyPreset(p.id)}
                    className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${
                      on ? 'bg-[#1d1d1f] text-white' : 'border border-black/[0.08] bg-[#f5f5f7] text-[#1d1d1f] hover:bg-white'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-bold text-[#6e6e73]">
                Παραλαβή
                <input
                  type="datetime-local"
                  required
                  className={fieldClass}
                  value={wiz.start_time}
                  onChange={(e) => setWiz((w) => ({ ...w, start_time: e.target.value }))}
                />
              </label>
              <label className="block text-xs font-bold text-[#6e6e73]">
                Επιστροφή
                <input
                  type="datetime-local"
                  required
                  className={fieldClass}
                  value={wiz.end_time}
                  onChange={(e) => setWiz((w) => ({ ...w, end_time: e.target.value }))}
                />
              </label>
            </div>

            {datesInvalid ? (
              <p className="text-xs font-semibold text-rose-700">Η επιστροφή πρέπει να είναι μετά την παραλαβή.</p>
            ) : null}

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wide text-[#86868b]">Ώρα</span>
              {PICKUP_HOURS.map((hour) => {
                const on = pickupHour === hour;
                return (
                  <button
                    key={hour}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setPickupHour(hour)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold tabular-nums ${
                      on ? 'bg-[#0a7a6c] text-white' : 'bg-[#f5f5f7] text-[#1d1d1f]'
                    }`}
                  >
                    {String(hour).padStart(2, '0')}:00
                  </button>
                );
              })}
            </div>

            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#86868b]">Κατηγορία</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  aria-pressed={!wiz.category}
                  onClick={() => setWiz((w) => ({ ...w, category: '' }))}
                  className={`rounded-full px-3 py-1.5 text-[11px] font-bold ${
                    !wiz.category ? 'bg-[#1d1d1f] text-white' : 'bg-[#f5f5f7] text-[#1d1d1f]'
                  }`}
                >
                  Όλες
                </button>
                {RENT_VEHICLE_CATEGORIES.map((c) => {
                  const on = wiz.category === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setWiz((w) => ({ ...w, category: on ? '' : c.id }))}
                      className={`rounded-full px-3 py-1.5 text-[11px] font-bold ${
                        on ? 'bg-[#1d1d1f] text-white' : 'bg-[#f5f5f7] text-[#1d1d1f]'
                      }`}
                    >
                      {c.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#86868b]">Ελάχιστες θέσεις</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {SEAT_CHOICES.map((n) => {
                  const on = Number(wiz.min_seats) === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setWiz((w) => ({ ...w, min_seats: n }))}
                      className={`h-9 min-w-9 rounded-full px-3 text-xs font-bold tabular-nums ${
                        on ? 'bg-[#1d1d1f] text-white' : 'bg-[#f5f5f7] text-[#1d1d1f]'
                      }`}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#86868b]">Σημείο παραλαβής</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {PICKUP_PRESETS.map((place) => {
                  const on = wiz.pickup_location === place;
                  return (
                    <button
                      key={place}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setPickup(place)}
                      className={`rounded-full px-3 py-1.5 text-[11px] font-bold ${
                        on ? 'bg-[#0a7a6c] text-white' : 'bg-[#f5f5f7] text-[#1d1d1f]'
                      }`}
                    >
                      {place}
                    </button>
                  );
                })}
              </div>
              <input
                className={fieldClass}
                value={wiz.pickup_location}
                onChange={(e) => setPickup(e.target.value)}
                placeholder="ή γράψε σημείο"
              />
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#1d1d1f]">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-black/20 text-[#0a7a6c]"
                checked={sameReturn}
                onChange={(e) => {
                  const on = e.target.checked;
                  setSameReturn(on);
                  if (on) setWiz((w) => ({ ...w, dropoff_location: w.pickup_location }));
                }}
              />
              Ίδιο σημείο επιστροφής
            </label>
            {!sameReturn ? (
              <label className="block text-xs font-bold text-[#6e6e73]">
                Σημείο επιστροφής
                <input
                  className={fieldClass}
                  value={wiz.dropoff_location}
                  onChange={(e) => setWiz((w) => ({ ...w, dropoff_location: e.target.value }))}
                />
              </label>
            ) : null}

            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'SELF_DRIVE', label: 'Χωρίς οδηγό', icon: 'person' },
                { id: 'WITH_DRIVER', label: 'Με οδηγό', icon: 'airline_seat_recline_extra' },
              ].map((mode) => {
                const on = wiz.driver_mode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setWiz((w) => ({ ...w, driver_mode: mode.id }))}
                    className={`flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-3 text-sm font-bold ${
                      on ? 'border-[#1d1d1f] bg-[#1d1d1f] text-white' : 'border-black/[0.06] bg-[#f5f5f7] text-[#1d1d1f]'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[18px]">{mode.icon}</span>
                    {mode.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={busy || !days}
              onClick={onSearchAvailability}
              className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#0a7a6c] py-3.5 text-sm font-bold text-white shadow-sm hover:bg-[#08685c] disabled:opacity-40"
            >
              <span className={`material-symbols-outlined text-[20px]${busy ? ' animate-spin' : ''}`}>
                {busy ? 'progress_activity' : 'search'}
              </span>
              {busy ? 'Αναζήτηση…' : days ? `Εύρεση διαθέσιμων · ${days} ${days === 1 ? 'ημέρα' : 'ημέρες'}` : 'Εύρεση διαθέσιμων'}
            </button>
          </div>
        )}

        {wiz.step === 2 && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-[#1d1d1f]">
                {(wiz.suggestions || []).length} διαθέσιμα
                {days ? ` · ${days} ${days === 1 ? 'ημέρα' : 'ημέρες'}` : ''}
              </p>
              <div className="relative">
                <span className="material-symbols-outlined pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[16px] text-[#86868b]">
                  search
                </span>
                <input
                  className="w-48 rounded-full border border-black/[0.08] bg-[#f5f5f7] py-2 pl-8 pr-3 text-xs font-semibold outline-none focus:bg-white"
                  placeholder="Πινακίδα ή μοντέλο"
                  value={vehicleQuery}
                  onChange={(e) => setVehicleQuery(e.target.value)}
                />
              </div>
            </div>

            {filteredVehicles.length === 0 ? (
              <div className="rounded-[22px] border border-black/[0.06] bg-[#f5f5f7] px-6 py-8 text-center">
                <span className="material-symbols-outlined text-[28px] text-[#c7c7cc]">directions_car</span>
                <p className="mt-2 text-sm font-bold text-[#1d1d1f]">Κανένα διαθέσιμο όχημα</p>
                <p className="mt-1 text-xs text-[#6e6e73]">Άλλαξε ημερομηνίες, κατηγορία ή θέσεις.</p>
                <button
                  type="button"
                  className="mt-3 text-xs font-bold text-[#0a7a6c]"
                  onClick={() => setWiz((w) => ({ ...w, step: 1 }))}
                >
                  Πίσω στις ημερομηνίες
                </button>
              </div>
            ) : (
              <div className="max-h-[28rem] space-y-2 overflow-y-auto pr-0.5">
                {filteredVehicles.map((v) => {
                  const selected = wiz.vehicle_id === v.id;
                  const photo = resolveSiteAssetUrl(v.photo_url);
                  return (
                    <button
                      key={v.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setWiz((w) => ({ ...w, vehicle_id: v.id }))}
                      className={`flex w-full gap-3 rounded-2xl border px-3 py-3 text-left transition ${
                        selected
                          ? 'border-[#0a7a6c] bg-[#0a7a6c]/8 ring-2 ring-[#0a7a6c]/15'
                          : 'border-black/[0.06] bg-white hover:border-black/[0.12]'
                      }`}
                    >
                      <div className="h-16 w-24 shrink-0 overflow-hidden rounded-xl bg-[#f5f5f7]">
                        {photo ? (
                          <img src={photo} alt="" className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[#c7c7cc]">
                            <span className="material-symbols-outlined">directions_car</span>
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-bold text-[#1d1d1f]">
                            {v.model}{' '}
                            <span className="font-semibold text-[#0a7a6c]">({v.plate_number})</span>
                          </p>
                          <span className="shrink-0 text-sm font-bold tabular-nums text-[#1d1d1f]">
                            {euro(v.suggested_total)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#6e6e73]">
                          {v.category} · {v.seating_capacity} θέσεις · {v.suggested_days} ημέρες
                        </p>
                        {v.one_way_surcharge > 0 || v.driver_surcharge > 0 ? (
                          <p className="mt-0.5 text-[11px] text-[#86868b]">
                            Βάση {euro(v.base_total)}
                            {v.driver_surcharge > 0 ? ` · οδηγός ${euro(v.driver_surcharge)}` : ''}
                            {v.one_way_surcharge > 0 ? ` · one-way ${euro(v.one_way_surcharge)}` : ''}
                          </p>
                        ) : null}
                      </div>
                      <span
                        className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                          selected ? 'border-[#0a7a6c] bg-[#0a7a6c]' : 'border-[#d2d2d7]'
                        }`}
                      >
                        {selected ? (
                          <span className="material-symbols-outlined text-[14px] text-white">check</span>
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                className="rounded-full border border-black/[0.08] bg-[#f5f5f7] px-4 py-3 text-sm font-bold text-[#1d1d1f]"
                onClick={() => setWiz((w) => ({ ...w, step: 1 }))}
              >
                Πίσω
              </button>
              <button
                type="button"
                disabled={!wiz.vehicle_id}
                className="flex-1 rounded-full bg-[#0a7a6c] py-3 text-sm font-bold text-white disabled:opacity-40"
                onClick={() => setWiz((w) => ({ ...w, step: 3 }))}
              >
                {selectedVehicle ? `Συνέχεια · ${selectedVehicle.model}` : 'Διάλεξε όχημα'}
              </button>
            </div>
          </div>
        )}

        {wiz.step === 3 && (
          <div className="space-y-4">
            {selectedVehicle ? (
              <div className="rounded-2xl border border-[#0a7a6c]/15 bg-[#0a7a6c]/8 px-4 py-3 text-sm">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#0a7a6c]">Σύνοψη</p>
                <p className="mt-0.5 font-bold text-[#1d1d1f]">
                  {selectedVehicle.model} ({selectedVehicle.plate_number}) · {euro(selectedVehicle.suggested_total)}
                </p>
                <p className="mt-1 text-xs text-[#6e6e73]">
                  {formatWhen(wiz.start_time)} → {formatWhen(wiz.end_time)}
                  {days ? ` · ${days} ημ.` : ''}
                  {' · '}
                  {wiz.driver_mode === 'WITH_DRIVER' ? 'Με οδηγό' : 'Χωρίς οδηγό'}
                </p>
                <p className="mt-0.5 text-xs text-[#86868b]">
                  {wiz.pickup_location}
                  {wiz.dropoff_location && wiz.dropoff_location !== wiz.pickup_location
                    ? ` → ${wiz.dropoff_location}`
                    : ''}
                </p>
              </div>
            ) : null}

            {customerMatches.length > 0 ? (
              <div className="rounded-2xl border border-black/[0.06] bg-[#f5f5f7] p-2">
                <p className="px-2 pb-1 text-[11px] font-bold uppercase tracking-wide text-[#86868b]">
                  Πελάτες στο CRM
                </p>
                <div className="grid gap-1">
                  {customerMatches.map((person) => (
                    <button
                      key={person.id || person.email}
                      type="button"
                      onClick={() => fillCustomer(person)}
                      className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-left hover:bg-[#0a7a6c]/8"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-bold text-[#1d1d1f]">{person.name}</span>
                        <span className="block truncate text-[11px] text-[#6e6e73]">
                          {[person.phone, person.email].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                      <span className="text-[11px] font-bold text-[#0a7a6c]">Χρήση</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-bold text-[#6e6e73] sm:col-span-2">
                Ονοματεπώνυμο
                <input
                  required
                  className={fieldClass}
                  value={wiz.client_name}
                  onChange={(e) => setWiz((w) => ({ ...w, client_name: e.target.value }))}
                  placeholder="π.χ. Νίκος Παπαδόπουλος"
                  autoFocus
                />
              </label>
              <label className="block text-xs font-bold text-[#6e6e73]">
                Τηλέφωνο
                <input
                  type="tel"
                  className={fieldClass}
                  value={wiz.client_phone}
                  onChange={(e) => setWiz((w) => ({ ...w, client_phone: e.target.value }))}
                  placeholder="69…"
                />
              </label>
              <label className="block text-xs font-bold text-[#6e6e73]">
                Email
                <input
                  type="email"
                  required
                  className={fieldClass}
                  placeholder="για καρτέλα και σύνδεσμο υπογραφής"
                  value={wiz.client_email}
                  onChange={(e) => setWiz((w) => ({ ...w, client_email: e.target.value }))}
                />
              </label>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                className="rounded-full border border-black/[0.08] bg-[#f5f5f7] px-4 py-3 text-sm font-bold text-[#1d1d1f]"
                onClick={() => setWiz((w) => ({ ...w, step: 2 }))}
              >
                Πίσω
              </button>
              <button
                type="button"
                disabled={busy || !wiz.client_name.trim() || !wiz.client_email.trim()}
                onClick={onConfirm}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-[#0a7a6c] py-3.5 text-sm font-bold text-white disabled:opacity-40"
              >
                <span className={`material-symbols-outlined text-[20px]${busy ? ' animate-spin' : ''}`}>
                  {busy ? 'progress_activity' : 'check_circle'}
                </span>
                {busy
                  ? 'Καταχώρηση…'
                  : !wiz.client_name.trim()
                    ? 'Γράψε όνομα'
                    : !wiz.client_email.trim()
                      ? 'Λείπει email'
                      : 'Επιβεβαίωση κράτησης'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
