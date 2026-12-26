/**
 * Rent-scoped vehicle documents (registration / insurance / ΚΤΕΟ).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { API_BASE } from '../../../config/api.js';
import { getSaasToken } from '../../../services/saasApi.js';
import {
  deleteRentalDocument,
  fetchRentalDocuments,
  fetchRentalVehicles,
  uploadRentalDocument,
} from '../../../services/fleetRentalApi.js';

const DOC_KINDS = [
  { id: 'registration', label: 'Άδεια κυκλοφορίας', icon: 'badge' },
  { id: 'insurance', label: 'Ασφάλεια', icon: 'shield' },
  { id: 'kteo', label: 'ΚΤΕΟ', icon: 'fact_check' },
  { id: 'other', label: 'Άλλο', icon: 'draft' },
];

function formatBytes(size) {
  const n = Number(size || 0);
  if (!n) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function expiryParts(iso) {
  if (!iso) return { state: 'none', label: 'Χωρίς λήξη' };
  const day = String(iso).slice(0, 10);
  const date = new Date(`${day}T12:00:00`);
  if (Number.isNaN(date.getTime())) return { state: 'none', label: iso };
  const days = Math.ceil((date.getTime() - Date.now()) / 86_400_000);
  const label = date.toLocaleDateString('el-GR', { day: 'numeric', month: 'short', year: 'numeric' });
  if (days < 0) return { state: 'expired', label: `Έληξε ${label}` };
  if (days <= 30) return { state: 'soon', label: `Λήγει ${label}` };
  return { state: 'ok', label: `Έως ${label}` };
}

const EXPIRY_CHIP = {
  expired: 'bg-rose-50 text-rose-800',
  soon: 'bg-amber-50 text-amber-900',
  ok: 'bg-emerald-50 text-emerald-800',
  none: 'bg-slate-100 text-slate-600',
};

function kindLabel(id) {
  return DOC_KINDS.find((k) => k.id === id)?.label || id;
}

function previewModeFor(blob, doc) {
  const type = String(blob?.type || doc?.mime_type || '').toLowerCase();
  const name = String(doc?.file_name || '');
  if (type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp)$/i.test(name)) return 'image';
  if (type.includes('pdf') || /\.pdf$/i.test(name)) return 'pdf';
  return 'file';
}

export default function RentDocumentsPanel() {
  const [docs, setDocs] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [vehicleId, setVehicleId] = useState('');
  const [kind, setKind] = useState('registration');
  const [expiresAt, setExpiresAt] = useState('');
  const [file, setFile] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [kindFilter, setKindFilter] = useState('all');
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState(null);
  const [previewSrc, setPreviewSrc] = useState('');
  const [previewMode, setPreviewMode] = useState('');
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const fileRef = useRef(null);
  const previewUrlRef = useRef('');

  const reload = async () => {
    setLoading(true);
    try {
      const [d, v] = await Promise.all([fetchRentalDocuments(), fetchRentalVehicles()]);
      setDocs(d);
      setVehicles(v);
      setVehicleId((cur) => cur || v[0]?.id || '');
    } catch (err) {
      toast.error(err.message || 'Αποτυχία εγγράφων');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    reload();
  }, []);

  const closePreview = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = '';
    }
    setPreview(null);
    setPreviewSrc('');
    setPreviewMode('');
    setPreviewError('');
    setPreviewBusy(false);
  }, []);

  const openPreview = useCallback(async (doc) => {
    if (!doc?.url) return;
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = '';
    }
    setPreview(doc);
    setPreviewSrc('');
    setPreviewMode('');
    setPreviewError('');
    setPreviewBusy(true);
    try {
      const abs = doc.url.startsWith('http') ? doc.url : `${API_BASE}${doc.url}`;
      const token = getSaasToken();
      const res = await fetch(abs, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Αποτυχία ανοίγματος');
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      previewUrlRef.current = href;
      setPreviewSrc(href);
      setPreviewMode(previewModeFor(blob, doc));
    } catch (err) {
      setPreviewError(err?.message || 'Αποτυχία ανοίγματος');
    } finally {
      setPreviewBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!preview) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') closePreview();
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [preview, closePreview]);

  useEffect(() => () => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
  }, []);

  const onUpload = async (e) => {
    e.preventDefault();
    if (!vehicleId || !file) {
      toast.error('Επίλεξε όχημα και αρχείο');
      return;
    }
    setSaving(true);
    try {
      await uploadRentalDocument(vehicleId, file, {
        kind,
        expiresAt: expiresAt || undefined,
      });
      toast.success('Το έγγραφο αποθηκεύτηκε');
      setFile(null);
      setExpiresAt('');
      if (fileRef.current) fileRef.current.value = '';
      await reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const pickFile = (next) => {
    if (!next) return;
    const ok = next.type.startsWith('image/') || next.type === 'application/pdf' || /\.pdf$/i.test(next.name);
    if (!ok) {
      toast.error('Επίλεξε PDF ή εικόνα');
      return;
    }
    setFile(next);
  };

  const clearFile = () => {
    setFile(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  const visibleDocs = useMemo(() => {
    const rows = kindFilter === 'all' ? docs : docs.filter((doc) => doc.kind === kindFilter);
    return [...rows].sort((a, b) => {
      const rank = { expired: 0, soon: 1, ok: 2, none: 3 };
      const left = rank[expiryParts(a.expires_at).state];
      const right = rank[expiryParts(b.expires_at).state];
      if (left !== right) return left - right;
      return String(a.expires_at || '9999').localeCompare(String(b.expires_at || '9999'));
    });
  }, [docs, kindFilter]);

  const onDelete = async (doc) => {
    if (!window.confirm(`Διαγραφή «${doc.file_name}»;`)) return;
    try {
      await deleteRentalDocument(doc.vehicle_id, doc.id);
      toast.success('Διαγράφηκε');
      await reload();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <div className="space-y-5 pb-4">
      <div className="rounded-[28px] border border-teal-200/70 bg-gradient-to-br from-teal-50/80 via-white to-sky-50/40 px-5 py-5">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-teal-700 text-white shadow-sm">
            <span className="material-symbols-outlined text-[22px]">folder_managed</span>
          </span>
          <div>
            <h2 className="text-xl font-bold text-slate-900 tracking-tight">Έγγραφα οχημάτων /rent</h2>
            <p className="text-sm text-slate-600 mt-1 max-w-2xl leading-relaxed">
              Άδειες, ασφάλειες και ΚΤΕΟ για τον στόλο ενοικίασης — ξεχωριστά από τα λεωφορεία.
              Η λήξη ΚΤΕΟ/ασφάλειας ενημερώνει αυτόματα τις ημερομηνίες του οχήματος.
            </p>
          </div>
        </div>
      </div>

      <form
        onSubmit={onUpload}
        className="bg-white rounded-[28px] border border-slate-200/90 shadow-[0_8px_24px_rgba(15,23,42,0.04)] p-5 space-y-4"
      >
        <div className="grid gap-4 md:grid-cols-2">
          <label className="text-sm font-bold text-slate-700">
            Όχημα
            <select
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900"
              value={vehicleId}
              onChange={(e) => setVehicleId(e.target.value)}
            >
              {vehicles.length === 0 ? <option value="">Κανένα όχημα</option> : null}
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.plate_number} · {v.model}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-bold text-slate-700">
            Λήξη
            <input
              type="date"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
            />
            <span className="mt-1 block text-xs font-medium text-slate-500">
              {kind === 'kteo' || kind === 'insurance'
                ? 'Προαιρετική. Αν τη βάλεις, ενημερώνει την ημερομηνία στο όχημα.'
                : 'Προαιρετική.'}
            </span>
          </label>
        </div>

        <fieldset>
          <legend className="text-sm font-bold text-slate-700">Τύπος</legend>
          <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {DOC_KINDS.map((item) => {
              const active = kind === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setKind(item.id)}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-2.5 text-sm font-bold transition-colors ${
                    active
                      ? 'border-teal-600 bg-teal-50 text-teal-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span className="material-symbols-outlined text-[18px]">{item.icon}</span>
                  {item.label}
                </button>
              );
            })}
          </div>
        </fieldset>

        <div
          onDragEnter={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            pickFile(e.dataTransfer?.files?.[0]);
          }}
          className={`rounded-2xl border border-dashed px-4 py-4 transition-colors ${
            dragging ? 'border-teal-500 bg-teal-50' : 'border-slate-300 bg-slate-50/70'
          }`}
        >
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,image/*"
            className="sr-only"
            onChange={(e) => pickFile(e.target.files?.[0])}
          />
          {file ? (
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-teal-800 shadow-sm">
                <span className="material-symbols-outlined text-[22px]">
                  {file.type === 'application/pdf' || /\.pdf$/i.test(file.name) ? 'picture_as_pdf' : 'image'}
                </span>
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-slate-900" title={file.name}>
                  {file.name}
                </p>
                <p className="text-xs text-slate-500">{formatBytes(file.size) || 'Έτοιμο για αποθήκευση'}</p>
              </div>
              <button
                type="button"
                onClick={clearFile}
                className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-white"
              >
                Αφαίρεση
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-800">Σύρε PDF ή φωτογραφία εδώ</p>
                <p className="text-xs text-slate-500">Άδεια, ασφάλεια ή ΚΤΕΟ — το όνομα φαίνεται ολόκληρο.</p>
              </div>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50"
              >
                Επιλογή αρχείου
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3">
          {!file ? <p className="text-xs font-medium text-slate-500">Επίλεξε αρχείο για να αποθηκεύσεις.</p> : null}
          <button
            type="submit"
            disabled={saving || !vehicles.length || !file}
            className="rounded-full bg-teal-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {saving ? 'Ανέβασμα…' : 'Αποθήκευση'}
          </button>
        </div>
      </form>

      {loading ? (
        <div className="h-32 animate-pulse rounded-[24px] bg-slate-100" />
      ) : docs.length === 0 ? (
        <div className="rounded-[24px] border border-dashed border-slate-200 bg-slate-50/80 px-5 py-10 text-center text-sm text-slate-500">
          Δεν υπάρχουν ακόμα έγγραφα — ανέβασε άδεια, ασφάλεια ή ΚΤΕΟ.
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setKindFilter('all')}
              className={`rounded-full px-3 py-1.5 text-xs font-bold ${
                kindFilter === 'all' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 border border-slate-200'
              }`}
            >
              Όλα · {docs.length}
            </button>
            {DOC_KINDS.map((item) => {
              const count = docs.filter((doc) => doc.kind === item.id).length;
              if (!count) return null;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setKindFilter(item.id)}
                  className={`rounded-full px-3 py-1.5 text-xs font-bold ${
                    kindFilter === item.id
                      ? 'bg-teal-700 text-white'
                      : 'bg-white text-slate-600 border border-slate-200'
                  }`}
                >
                  {item.label} · {count}
                </button>
              );
            })}
          </div>
        <ul className="grid gap-3">
          {visibleDocs.map((doc) => {
            const expiry = expiryParts(doc.expires_at);
            return (
            <li
              key={doc.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] border border-slate-200/90 bg-white px-4 py-3.5 shadow-sm transition-colors hover:border-teal-200"
            >
              <button
                type="button"
                onClick={() => openPreview(doc)}
                className="min-w-0 flex flex-1 items-start gap-3 rounded-2xl text-left"
              >
                <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                  <span className="material-symbols-outlined text-[20px]">
                    {DOC_KINDS.find((item) => item.id === doc.kind)?.icon || 'description'}
                  </span>
                </span>
                <div className="min-w-0">
                  <p className="font-bold text-slate-900 truncate">{doc.file_name}</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {doc.plate_number} · {doc.model} · {kindLabel(doc.kind)}
                  </p>
                  <span className={`mt-1.5 inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold ${EXPIRY_CHIP[expiry.state]}`}>
                    {expiry.label}
                  </span>
                </div>
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    openPreview(doc);
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  <span className="material-symbols-outlined text-[16px]">visibility</span>
                  Προεπισκόπηση
                </button>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onDelete(doc);
                  }}
                  className="rounded-full border border-rose-200 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-50"
                >
                  Διαγραφή
                </button>
              </div>
            </li>
            );
          })}
        </ul>
        {visibleDocs.length === 0 ? (
          <p className="px-1 text-sm text-slate-500">Κανένα έγγραφο σε αυτό το φίλτρο.</p>
        ) : null}
        </div>
      )}
      {preview ? (
        <DocumentPreviewDialog
          doc={preview}
          src={previewSrc}
          mode={previewMode}
          busy={previewBusy}
          error={previewError}
          onClose={closePreview}
        />
      ) : null}
    </div>
  );
}

function DocumentPreviewDialog({ doc, src, mode, busy, error, onClose }) {
  const expiry = expiryParts(doc.expires_at);
  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="rent-doc-preview-title"
        className="flex max-h-[min(880px,calc(100vh-2rem))] w-full max-w-4xl flex-col overflow-hidden rounded-[28px] bg-white shadow-[0_24px_80px_rgba(15,23,42,0.28)]"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            <p id="rent-doc-preview-title" className="truncate text-base font-bold text-slate-900" title={doc.file_name}>
              {doc.file_name}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              {doc.plate_number} · {doc.model} · {kindLabel(doc.kind)}
            </p>
            <span className={`mt-2 inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold ${EXPIRY_CHIP[expiry.state]}`}>
              {expiry.label}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Κλείσιμο"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </header>
        <div className="flex min-h-[420px] flex-1 items-center justify-center bg-slate-100 p-4">
          {busy ? (
            <p className="inline-flex items-center gap-2 text-sm font-semibold text-slate-500">
              <span className="material-symbols-outlined animate-spin text-[20px]">progress_activity</span>
              Φόρτωση…
            </p>
          ) : null}
          {!busy && error ? (
            <p className="max-w-sm text-center text-sm font-semibold text-rose-700">{error}</p>
          ) : null}
          {!busy && !error && mode === 'image' && src ? (
            <img
              src={src}
              alt={doc.file_name}
              className="max-h-[68vh] max-w-full rounded-2xl bg-white object-contain shadow-sm"
            />
          ) : null}
          {!busy && !error && mode === 'pdf' && src ? (
            <iframe title={doc.file_name} src={src} className="h-[68vh] w-full rounded-2xl bg-white" />
          ) : null}
          {!busy && !error && mode === 'file' && src ? (
            <div className="max-w-sm text-center">
              <p className="text-sm font-semibold text-slate-700">Αυτός ο τύπος δεν προβάλλεται μέσα στο παράθυρο.</p>
              <a
                href={src}
                download={doc.file_name}
                className="mt-3 inline-flex rounded-full bg-teal-700 px-4 py-2 text-sm font-bold text-white"
              >
                Λήψη αρχείου
              </a>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
