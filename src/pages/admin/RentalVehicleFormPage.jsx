import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import AdminLayout from '../../components/AdminLayout.jsx';
import {
  createRentalVehicle,
  fetchRentalVehicles,
  updateRentalVehicle,
  uploadRentalInspectionPhoto,
} from '../../services/fleetRentalApi.js';
import { resolveSiteAssetUrl } from '../../services/siteAppearanceApi.js';
import {
  normalizeRentVehicleCategory,
  RENT_VEHICLE_CATEGORIES,
  rentCategoryMeta,
} from '../../lib/rental/rentVehicleCategories.js';

const STATUSES = [
  { value: 'AVAILABLE', label: 'Διαθέσιμο', icon: 'check_circle' },
  { value: 'RENTED', label: 'Σε ενοικίαση', icon: 'key' },
  { value: 'MAINTENANCE', label: 'Συντήρηση', icon: 'build' },
  { value: 'CLEANING', label: 'Καθαρισμός', icon: 'mop' },
  { value: 'IN_TRANSIT', label: 'Μετακίνηση', icon: 'local_shipping' },
];

const SEAT_CHOICES = [2, 4, 5, 7, 9, 16];
const SAMPLE_DAYS = [1, 3, 7];

const EMPTY = {
  plate_number: '',
  category: 'COMPACT',
  model: '',
  year: '',
  seating_capacity: 5,
  current_status: 'AVAILABLE',
  current_mileage: 0,
  daily_rate_eur: 80,
  one_way_surcharge_eur: 0,
  with_driver_daily_eur: 0,
  gps_device_id: '',
  photo_url: '',
  photo_urls: [],
  description: '',
  notes: '',
  legal_deadline: '',
  insurance_due_date: '',
};

const inputClass =
  'mt-1.5 w-full rounded-2xl border border-black/[0.08] bg-[#f5f5f7] px-3.5 py-3 text-sm font-semibold text-[#1d1d1f] outline-none transition focus:border-[#0a7a6c]/40 focus:bg-white';

const backState = { activeTab: 'fleet_rental', fleetRentalTab: 'vehicles' };

function euro(n) {
  return `€${Number(n || 0).toLocaleString('el-GR', { maximumFractionDigits: 2 })}`;
}

function daysUntil(isoDate) {
  if (!isoDate) return null;
  const due = new Date(`${isoDate}T12:00:00`);
  if (Number.isNaN(due.getTime())) return null;
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  return Math.round((due.getTime() - today.getTime()) / 86400000);
}

function deadlineCopy(isoDate, label) {
  const days = daysUntil(isoDate);
  if (days == null) return { text: `Χωρίς ${label}`, className: 'text-[#86868b]' };
  if (days < 0) return { text: `Έληξε πριν ${Math.abs(days)} ημ.`, className: 'text-rose-700' };
  if (days === 0) return { text: 'Λήγει σήμερα', className: 'text-amber-700' };
  if (days <= 30) return { text: `Λήγει σε ${days} ημ.`, className: 'text-amber-700' };
  return { text: `Ισχύει ${days} ημ.`, className: 'text-[#0a7a6c]' };
}

function Chip({ pressed, onClick, children, selectedClass = 'bg-[#1d1d1f] text-white' }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`rounded-full px-3 py-1.5 text-[11px] font-bold transition ${
        pressed ? selectedClass : 'bg-[#f5f5f7] text-[#1d1d1f] hover:bg-white'
      }`}
    >
      {children}
    </button>
  );
}

/**
 * Full-page create / edit for rental fleet vehicles + photos.
 * Routes: /admin/fleet-rental/vehicles/new
 *         /admin/fleet-rental/vehicles/:vehicleId/edit
 */
export default function RentalVehicleFormPage() {
  const { vehicleId } = useParams();
  const isEdit = Boolean(vehicleId);
  const navigate = useNavigate();
  const [form, setForm] = useState(EMPTY);
  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [sampleDays, setSampleDays] = useState(3);

  useEffect(() => {
    const role = localStorage.getItem('userRole');
    if (role !== 'admin' && !localStorage.getItem('saas_access_token')) {
      navigate('/admin/login');
      return undefined;
    }
    if (!isEdit) return undefined;

    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const rows = await fetchRentalVehicles();
        const v = rows.find((row) => String(row.id) === String(vehicleId));
        if (cancelled) return;
        if (!v) {
          toast.error('Δεν βρέθηκε το όχημα');
          navigate('/admin', { state: backState });
          return;
        }
        setForm({
          plate_number: v.plate_number || '',
          category: normalizeRentVehicleCategory(v.category, {
            seats: v.seating_capacity,
            model: v.model,
          }),
          model: v.model || '',
          year: v.year ?? '',
          seating_capacity: v.seating_capacity ?? 5,
          current_status: v.current_status || 'AVAILABLE',
          current_mileage: v.current_mileage ?? 0,
          daily_rate_eur: v.daily_rate_eur ?? 80,
          one_way_surcharge_eur: v.one_way_surcharge_eur ?? 0,
          with_driver_daily_eur: v.with_driver_daily_eur ?? 0,
          gps_device_id: v.gps_device_id || '',
          photo_url: v.photo_url || '',
          photo_urls: v.photo_urls?.length
            ? v.photo_urls
            : v.photo_url
              ? [v.photo_url]
              : [],
          description: v.description || '',
          notes: v.notes || '',
          legal_deadline: v.legal_deadline || '',
          insurance_due_date: v.insurance_due_date || '',
        });
      } catch (err) {
        if (!cancelled) {
          toast.error(err.message || 'Αποτυχία φόρτωσης');
          navigate('/admin', { state: backState });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [vehicleId, isEdit, navigate]);

  const setField = (key) => (e) => setForm((p) => ({ ...p, [key]: e.target.value }));
  const setValue = (key, value) => setForm((p) => ({ ...p, [key]: value }));

  const save = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (!String(form.plate_number || '').trim()) {
      toast.error('Συμπληρώστε πινακίδα');
      return;
    }
    if (!String(form.model || '').trim()) {
      toast.error('Συμπληρώστε μοντέλο');
      return;
    }

    const body = {
      ...form,
      plate_number: String(form.plate_number).trim().toUpperCase(),
      model: String(form.model).trim(),
      year: form.year === '' || form.year == null ? null : Number(form.year),
      seating_capacity: Number(form.seating_capacity) || 0,
      current_mileage: Number(form.current_mileage) || 0,
      daily_rate_eur: Number(form.daily_rate_eur) || 0,
      one_way_surcharge_eur: Number(form.one_way_surcharge_eur || 0),
      with_driver_daily_eur: Number(form.with_driver_daily_eur || 0),
      gps_device_id: form.gps_device_id?.trim() || null,
      photo_url: form.photo_url || form.photo_urls?.[0] || null,
      photo_urls: form.photo_urls || [],
      description: form.description?.trim() || null,
      notes: form.notes?.trim() || null,
      legal_deadline: form.legal_deadline || null,
      insurance_due_date: form.insurance_due_date || null,
    };

    setSaving(true);
    try {
      if (isEdit) {
        await updateRentalVehicle(vehicleId, body);
        toast.success('Το όχημα ενημερώθηκε');
      } else {
        await createRentalVehicle(body);
        toast.success('Το όχημα προστέθηκε στον στόλο');
      }
      navigate('/admin', { state: backState });
    } catch (err) {
      toast.error(err.message || 'Αποτυχία αποθήκευσης');
    } finally {
      setSaving(false);
    }
  };

  const addPhotos = async (fileList) => {
    const files = Array.from(fileList || []).filter(Boolean);
    if (!files.length) return;
    setUploadingPhoto(true);
    try {
      const uploaded = [];
      for (const file of files) {
        const row = await uploadRentalInspectionPhoto(file);
        if (row?.url) uploaded.push(row.url);
      }
      if (!uploaded.length) throw new Error('Δεν ανέβηκε καμία φωτογραφία');
      setForm((f) => {
        const next = [...(f.photo_urls || []), ...uploaded].slice(0, 12);
        return {
          ...f,
          photo_urls: next,
          photo_url: f.photo_url || next[0] || '',
        };
      });
      toast.success(uploaded.length === 1 ? 'Η φωτογραφία ανέβηκε' : `${uploaded.length} φωτογραφίες ανέβηκαν`);
    } catch (err) {
      toast.error(err.message || 'Αποτυχία ανεβάσματος');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const category = rentCategoryMeta(form.category);
  const status = STATUSES.find((s) => s.value === form.current_status) || STATUSES[0];
  const plate = String(form.plate_number || '').trim();
  const kteo = deadlineCopy(form.legal_deadline, 'ΚΤΕΟ');
  const insurance = deadlineCopy(form.insurance_due_date, 'ασφάλεια');
  const daily = Number(form.daily_rate_eur) || 0;
  const driverDaily = Number(form.with_driver_daily_eur) || 0;
  const oneWay = Number(form.one_way_surcharge_eur) || 0;
  const selfTotal = daily * sampleDays;
  const driverTotal = (daily + driverDaily) * sampleDays;
  const yearChoices = [2026, 2025, 2024, 2023];
  const seats = Number(form.seating_capacity) || 2;
  const cover = form.photo_urls?.[0] || form.photo_url;
  const gaps = [
    !cover ? 'Χωρίς φωτογραφία' : null,
    !form.legal_deadline ? 'Χωρίς ΚΤΕΟ' : daysUntil(form.legal_deadline) < 0 ? 'ΚΤΕΟ έληξε' : null,
    !form.insurance_due_date
      ? 'Χωρίς ασφάλεια'
      : daysUntil(form.insurance_due_date) < 0
        ? 'Ασφάλεια έληξε'
        : null,
  ].filter(Boolean);
  const missingPlate = !plate;
  const missingModel = !String(form.model || '').trim();

  const header = (
    <div className="flex w-full min-w-0 items-center gap-3">
      <button
        type="button"
        onClick={() => navigate('/admin', { state: backState })}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-container-low transition-colors hover:bg-surface-container-high"
        aria-label="Επιστροφή"
      >
        <span className="material-symbols-outlined">arrow_back</span>
      </button>
      <h1 className="flex min-w-0 items-center gap-2 truncate font-headline-md font-bold">
        <span className="material-symbols-outlined shrink-0 text-primary">
          {isEdit ? 'edit' : 'directions_car'}
        </span>
        <span className="truncate">
          {isEdit ? 'Επεξεργασία οχήματος ενοικίασης' : 'Νέο όχημα ενοικίασης'}
          {plate ? ` · ${plate}` : ''}
        </span>
      </h1>
    </div>
  );

  if (loading) {
    return (
      <AdminLayout activeTab="fleet_rental" fleetRentalTab="vehicles" title={header}>
        <p className="text-on-surface-variant">Φόρτωση…</p>
      </AdminLayout>
    );
  }

  const actions = (
    <div className="flex gap-3">
      <button
        type="submit"
        form="rental-vehicle-form"
        disabled={saving || uploadingPhoto || missingPlate || missingModel}
        className="flex-1 rounded-2xl bg-[#0a7a6c] px-6 py-3.5 font-bold text-white shadow-sm hover:bg-[#08685c] disabled:opacity-50 sm:flex-none"
      >
        {saving
          ? 'Αποθήκευση…'
          : missingPlate
            ? 'Λείπει πινακίδα'
            : missingModel
              ? 'Λείπει μοντέλο'
              : isEdit
                ? 'Αποθήκευση'
                : 'Προσθήκη στον στόλο'}
      </button>
      <Link
        to="/admin"
        state={backState}
        className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7] px-5 py-3.5 text-center font-bold text-[#1d1d1f] hover:bg-white"
      >
        Άκυρο
      </Link>
    </div>
  );

  return (
    <AdminLayout
      activeTab="fleet_rental"
      fleetRentalTab="vehicles"
      title={header}
      footer={actions}
    >
      <form id="rental-vehicle-form" onSubmit={save} className="mx-auto max-w-4xl space-y-4 pb-8">
        <section className="rounded-[28px] border border-black/[0.06] bg-white p-5 shadow-[0_12px_40px_rgba(15,23,42,0.04)] sm:p-6">
          <div className="flex items-start gap-4">
            <div className="h-20 w-28 shrink-0 overflow-hidden rounded-2xl bg-[#f5f5f7]">
              {cover ? (
                <img src={resolveSiteAssetUrl(cover) || cover} alt="" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-[#c7c7cc]">
                  <span className="material-symbols-outlined text-[28px]">directions_car</span>
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#0a7a6c]">
                {isEdit ? 'Καρτέλα στόλου' : 'Νέο όχημα'}
              </p>
              <h2 className="mt-0.5 truncate text-xl font-bold tracking-tight text-[#1d1d1f]">
                {plate || 'Χωρίς πινακίδα'}
              </h2>
              <p className="mt-0.5 text-sm text-[#6e6e73]">
                {[form.model || 'Χωρίς μοντέλο', form.year || null, category?.shortLabel, `${seats} θέσεις`]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="rounded-full bg-[#1d1d1f] px-2.5 py-1 text-[11px] font-bold text-white">
                  {status.label}
                </span>
                <span className="rounded-full bg-[#f5f5f7] px-2.5 py-1 text-[11px] font-bold tabular-nums text-[#1d1d1f]">
                  {euro(daily)} / ημέρα
                </span>
                <span className="rounded-full bg-[#f5f5f7] px-2.5 py-1 text-[11px] font-bold tabular-nums text-[#1d1d1f]">
                  {Number(form.current_mileage || 0).toLocaleString('el-GR')} χλμ
                </span>
              </div>
            </div>
          </div>
          {gaps.length ? (
            <div className="mt-4 flex flex-wrap gap-1.5">
              {gaps.map((gap) => (
                <span
                  key={gap}
                  className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800"
                >
                  {gap}
                </span>
              ))}
            </div>
          ) : null}
        </section>

        <section className="space-y-4 rounded-[28px] border border-black/[0.06] bg-white p-5 sm:p-6">
          <div>
            <h2 className="text-base font-bold text-[#1d1d1f]">Στοιχεία οχήματος</h2>
            <p className="mt-0.5 text-sm text-[#6e6e73]">
              Πινακίδα, κατηγορία και μοντέλο όπως φαίνονται στους πελάτες.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-xs font-bold text-[#6e6e73]">
              Πινακίδα
              <input
                required
                className={`${inputClass} uppercase tracking-wide`}
                value={form.plate_number}
                onChange={(e) => setValue('plate_number', e.target.value.toUpperCase())}
                placeholder="π.χ. ΙΝΧ 1234"
                autoComplete="off"
              />
            </label>
            <label className="block text-xs font-bold text-[#6e6e73]">
              Μοντέλο
              <input
                required
                className={inputClass}
                value={form.model}
                onChange={setField('model')}
                placeholder="π.χ. Peugeot 208"
              />
            </label>
          </div>

          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-[#86868b]">Έτος</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {yearChoices.map((year) => (
                <Chip
                  key={year}
                  pressed={Number(form.year) === year}
                  onClick={() => setValue('year', year)}
                >
                  {year}
                </Chip>
              ))}
              <input
                type="number"
                min={1980}
                max={2100}
                aria-label="Άλλο έτος"
                className="w-24 rounded-full border border-black/[0.08] bg-[#f5f5f7] px-3 py-1.5 text-xs font-bold text-[#1d1d1f] outline-none focus:bg-white"
                value={yearChoices.includes(Number(form.year)) ? '' : form.year}
                onChange={setField('year')}
                placeholder="Άλλο έτος"
              />
            </div>
          </div>

          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-[#86868b]">Κατηγορία</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {RENT_VEHICLE_CATEGORIES.map((item) => (
                <Chip
                  key={item.id}
                  pressed={form.category === item.id}
                  onClick={() => setValue('category', item.id)}
                  selectedClass="bg-[#0a7a6c] text-white"
                >
                  {item.shortLabel}
                </Chip>
              ))}
            </div>
            {category?.blurb ? <p className="mt-2 text-xs text-[#6e6e73]">{category.blurb}</p> : null}
          </div>

          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-[#86868b]">Θέσεις</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {SEAT_CHOICES.map((n) => (
                <Chip key={n} pressed={seats === n} onClick={() => setValue('seating_capacity', n)}>
                  {n}
                </Chip>
              ))}
              <div className="inline-flex items-center rounded-full bg-[#f5f5f7]">
                <button
                  type="button"
                  className="h-8 w-8 font-bold text-[#1d1d1f]"
                  onClick={() => setValue('seating_capacity', Math.max(2, seats - 1))}
                  aria-label="Λιγότερες θέσεις"
                >
                  −
                </button>
                <span className="min-w-6 text-center text-xs font-bold tabular-nums">{seats}</span>
                <button
                  type="button"
                  className="h-8 w-8 font-bold text-[#1d1d1f]"
                  onClick={() => setValue('seating_capacity', Math.min(80, seats + 1))}
                  aria-label="Περισσότερες θέσεις"
                >
                  +
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="space-y-4 rounded-[28px] border border-black/[0.06] bg-white p-5 sm:p-6">
          <div>
            <h2 className="text-base font-bold text-[#1d1d1f]">Λειτουργία</h2>
            <p className="mt-0.5 text-sm text-[#6e6e73]">Κατάσταση, χιλιόμετρα και συσκευή GPS στον χάρτη.</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {STATUSES.map((item) => (
              <Chip
                key={item.value}
                pressed={form.current_status === item.value}
                onClick={() => setValue('current_status', item.value)}
              >
                <span className="inline-flex items-center gap-1">
                  <span className="material-symbols-outlined text-[14px]">{item.icon}</span>
                  {item.label}
                </span>
              </Chip>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-xs font-bold text-[#6e6e73]">
              Χιλιόμετρα
              <input
                type="number"
                min={0}
                className={inputClass}
                value={form.current_mileage}
                onChange={setField('current_mileage')}
              />
              <span className="mt-1 block text-[11px] font-semibold text-[#86868b]">
                {Number(form.current_mileage || 0).toLocaleString('el-GR')} χλμ
              </span>
            </label>
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#6e6e73]">GPS / πινακίδα tracker</span>
                {plate && form.gps_device_id !== plate ? (
                  <button
                    type="button"
                    className="text-[11px] font-bold text-[#0a7a6c]"
                    onClick={() => setValue('gps_device_id', plate)}
                  >
                    Χρήση πινακίδας
                  </button>
                ) : null}
              </div>
              <input
                className={inputClass}
                value={form.gps_device_id}
                onChange={setField('gps_device_id')}
                placeholder="π.χ. ίδια με την πινακίδα"
              />
            </div>
          </div>
        </section>

        <section className="space-y-4 rounded-[28px] border border-black/[0.06] bg-white p-5 sm:p-6">
          <div>
            <h2 className="text-base font-bold text-[#1d1d1f]">ΚΤΕΟ και ασφάλεια</h2>
            <p className="mt-0.5 text-sm text-[#6e6e73]">Φαίνεται αν λήγει μέσα στον μήνα ή έχει ήδη λήξει.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-xs font-bold text-[#6e6e73]">
              Λήξη ΚΤΕΟ
              <input type="date" className={inputClass} value={form.legal_deadline} onChange={setField('legal_deadline')} />
              <span className={`mt-1 block text-[11px] font-bold ${kteo.className}`}>{kteo.text}</span>
            </label>
            <label className="block text-xs font-bold text-[#6e6e73]">
              Λήξη ασφάλειας
              <input
                type="date"
                className={inputClass}
                value={form.insurance_due_date}
                onChange={setField('insurance_due_date')}
              />
              <span className={`mt-1 block text-[11px] font-bold ${insurance.className}`}>{insurance.text}</span>
            </label>
          </div>
        </section>

        <section className="space-y-4 rounded-[28px] border border-black/[0.06] bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#1d1d1f]">Τιμολόγηση</h2>
              <p className="mt-0.5 text-sm text-[#6e6e73]">Ημερήσια τιμή, one-way και επιβάρυνση με οδηγό.</p>
            </div>
            <div className="flex gap-1">
              {SAMPLE_DAYS.map((n) => (
                <Chip key={n} pressed={sampleDays === n} onClick={() => setSampleDays(n)}>
                  {n} ημ.
                </Chip>
              ))}
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <div className="rounded-2xl bg-[#f5f5f7] px-3 py-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#86868b]">Χωρίς οδηγό</p>
              <p className="mt-1 text-lg font-bold tabular-nums text-[#1d1d1f]">{euro(selfTotal)}</p>
              <p className="text-[11px] text-[#6e6e73]">{sampleDays} × {euro(daily)}</p>
            </div>
            <div className="rounded-2xl bg-[#f5f5f7] px-3 py-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#86868b]">Με οδηγό</p>
              <p className="mt-1 text-lg font-bold tabular-nums text-[#1d1d1f]">{euro(driverTotal)}</p>
              <p className="text-[11px] text-[#6e6e73]">
                {sampleDays} × {euro(daily + driverDaily)}
              </p>
            </div>
            <div className="rounded-2xl bg-[#0a7a6c]/8 px-3 py-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#0a7a6c]">One-way</p>
              <p className="mt-1 text-lg font-bold tabular-nums text-[#1d1d1f]">+{euro(oneWay)}</p>
              <p className="text-[11px] text-[#6e6e73]">μία φορά στην επιστροφή</p>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block text-xs font-bold text-[#6e6e73]">
              € / ημέρα
              <input
                type="number"
                min={0}
                step="0.01"
                className={inputClass}
                value={form.daily_rate_eur}
                onChange={setField('daily_rate_eur')}
              />
            </label>
            <label className="block text-xs font-bold text-[#6e6e73]">
              One-way €
              <input
                type="number"
                min={0}
                step="0.01"
                className={inputClass}
                value={form.one_way_surcharge_eur}
                onChange={setField('one_way_surcharge_eur')}
              />
            </label>
            <label className="block text-xs font-bold text-[#6e6e73]">
              Με οδηγό €/ημέρα
              <input
                type="number"
                min={0}
                step="0.01"
                className={inputClass}
                value={form.with_driver_daily_eur}
                onChange={setField('with_driver_daily_eur')}
              />
            </label>
          </div>
        </section>

        <section className="space-y-4 rounded-[28px] border border-black/[0.06] bg-white p-5 sm:p-6">
          <div>
            <h2 className="text-base font-bold text-[#1d1d1f]">Περιγραφή για πελάτες</h2>
            <p className="mt-0.5 text-sm text-[#6e6e73]">Φαίνεται στην εφαρμογή όταν κλείνουν το όχημα.</p>
          </div>
          <label className="block text-xs font-bold text-[#6e6e73]">
            Δημόσια περιγραφή
            <textarea
              rows={4}
              className={`${inputClass} min-h-[7rem] resize-y`}
              value={form.description}
              onChange={setField('description')}
              placeholder="π.χ. Αυτόματο, A/C, Bluetooth, ιδανικό για οικογένεια…"
            />
          </label>
          <label className="block text-xs font-bold text-[#6e6e73]">
            Εσωτερικές σημειώσεις
            <textarea
              rows={3}
              className={`${inputClass} resize-y`}
              value={form.notes}
              onChange={setField('notes')}
              placeholder="Μόνο για το γραφείο — δεν φαίνεται στους πελάτες"
            />
          </label>
        </section>

        <section className="space-y-4 rounded-[28px] border border-black/[0.06] bg-white p-5 sm:p-6">
          <div>
            <h2 className="text-base font-bold text-[#1d1d1f]">Φωτογραφίες</h2>
            <p className="mt-0.5 text-sm text-[#6e6e73]">
              Έως 12. Η πρώτη είναι το κάλυμμα. {(form.photo_urls || []).length}/12
            </p>
          </div>

          {(form.photo_urls || []).length > 0 ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {form.photo_urls.map((url, idx) => (
                <div
                  key={url}
                  className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-black/[0.06] bg-[#f5f5f7]"
                >
                  <img src={resolveSiteAssetUrl(url) || url} alt="" className="h-full w-full object-cover" />
                  {idx === 0 ? (
                    <span className="absolute left-2 top-2 rounded-full bg-[#1d1d1f] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                      Κάλυμμα
                    </span>
                  ) : null}
                  <div className="absolute inset-x-0 bottom-0 flex gap-1 bg-gradient-to-t from-black/60 to-transparent p-2">
                    {idx !== 0 ? (
                      <button
                        type="button"
                        className="flex-1 rounded-lg bg-white/95 py-1.5 text-[11px] font-bold text-[#1d1d1f]"
                        onClick={() =>
                          setForm((f) => {
                            const next = [...(f.photo_urls || [])];
                            const [picked] = next.splice(idx, 1);
                            next.unshift(picked);
                            return { ...f, photo_urls: next, photo_url: next[0] || '' };
                          })
                        }
                      >
                        Κάλυμμα
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="flex-1 rounded-lg bg-rose-600 py-1.5 text-[11px] font-bold text-white"
                      onClick={() =>
                        setForm((f) => {
                          const next = (f.photo_urls || []).filter((u) => u !== url);
                          return {
                            ...f,
                            photo_urls: next,
                            photo_url: f.photo_url === url ? next[0] || '' : f.photo_url,
                          };
                        })
                      }
                    >
                      Αφαίρεση
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-black/10 bg-[#f5f5f7] px-4 py-8 text-center">
              <span className="material-symbols-outlined text-[28px] text-[#c7c7cc]">photo_library</span>
              <p className="mt-2 text-sm font-bold text-[#1d1d1f]">Δεν υπάρχουν φωτογραφίες</p>
              <p className="mt-1 text-xs text-[#6e6e73]">Μία τουλάχιστον κάνει την κάρτα στο rent να ξεχωρίζει.</p>
            </div>
          )}

          <label className="flex min-h-[3.25rem] w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-[#0a7a6c]/30 bg-[#0a7a6c]/[0.04] px-4 py-3 font-bold text-[#0a7a6c] hover:bg-[#0a7a6c]/[0.08] sm:flex-row sm:gap-3">
            <span className="material-symbols-outlined text-[22px]">add_a_photo</span>
            <span>{uploadingPhoto ? 'Ανέβασμα…' : 'Προσθήκη φωτογραφιών'}</span>
            <span className="text-xs font-semibold text-[#0a7a6c]/70">JPG, PNG, WebP · έως 12 MB</span>
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              disabled={uploadingPhoto || saving || (form.photo_urls || []).length >= 12}
              onChange={async (e) => {
                const list = e.target.files;
                e.target.value = '';
                await addPhotos(list);
              }}
            />
          </label>
        </section>
      </form>
    </AdminLayout>
  );
}
