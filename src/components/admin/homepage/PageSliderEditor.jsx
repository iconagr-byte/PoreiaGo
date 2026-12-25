import { useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { fileToTripCoverDataUrl, TRIP_COVER_ACCEPT } from '../../../lib/trips/tripImage.js';
import {
  DEFAULT_SLIDER_OPTIONS,
  PAGE_SLIDER_MAX_SLIDES,
  SLIDER_CAPTION_POSITIONS,
  SLIDER_TRANSITIONS,
  clampSliderIntervalSec,
  createSliderSlide,
  normalizeSliderOptions,
  normalizeSliderSlides,
} from '../../../lib/homepage/pageSlider.js';
import { resolveSiteAssetUrl } from '../../../services/siteAppearanceApi.js';
import '../../../styles/page-slider-editor.css';

const TABS = [
  { id: 'slides', label: 'Διαφάνειες', icon: 'photo_library' },
  { id: 'config', label: 'Ρυθμίσεις', icon: 'tune' },
  { id: 'mobile', label: 'Κινητό', icon: 'smartphone' },
];

/**
 * Soliloquy-inspired admin editor for bus or rent page hero slider.
 */
export default function PageSliderEditor({
  page = 'home',
  enabled,
  autoplay,
  intervalSec,
  options,
  slides,
  onChange,
  saving,
  onSave,
  /** Stack controls for the narrow Page Studio drawer. */
  compact = false,
} = {}) {
  const [uploadingId, setUploadingId] = useState('');
  const [tab, setTab] = useState('slides');
  const [dragOver, setDragOver] = useState(false);
  const [dragSlideId, setDragSlideId] = useState('');
  const [expandedId, setExpandedId] = useState('');
  const dragDepth = useRef(0);
  const fileInputRef = useRef(null);

  const list = normalizeSliderSlides(slides, { respectSchedule: false });
  const opts = normalizeSliderOptions(options || DEFAULT_SLIDER_OPTIONS);
  const isRent = page === 'rent';
  const accentColor = isRent ? '#0f766e' : '#0284c7';

  const update = (patch) =>
    onChange?.({
      enabled,
      autoplay,
      interval_sec: intervalSec,
      options: opts,
      slides: list,
      ...patch,
    });

  const setOpts = (patch) => update({ options: { ...opts, ...patch } });

  const setSlide = (id, patch) => {
    update({
      slides: list.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    });
  };

  const addSlide = (partial = {}) => {
    if (list.length >= PAGE_SLIDER_MAX_SLIDES) {
      toast.error(`Μέχρι ${PAGE_SLIDER_MAX_SLIDES} διαφάνειες`);
      return null;
    }
    const slide = createSliderSlide({
      title: isRent ? 'Ενοικίαση' : 'Εκδρομή',
      ...partial,
    });
    update({
      enabled: true,
      slides: [...list, slide],
    });
    setExpandedId(slide.id);
    return slide;
  };

  const removeSlide = (id) => {
    const next = list.filter((s) => s.id !== id);
    update({ slides: next, enabled: enabled && next.length > 0 });
  };

  const moveSlide = (id, dir) => {
    const i = list.findIndex((s) => s.id === id);
    if (i < 0) return;
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    update({ slides: next });
  };

  const reorderSlide = (fromId, toId) => {
    if (!fromId || !toId || fromId === toId) return;
    const from = list.findIndex((s) => s.id === fromId);
    const to = list.findIndex((s) => s.id === toId);
    if (from < 0 || to < 0) return;
    const next = [...list];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    update({ slides: next });
  };

  const onUpload = async (id, file) => {
    if (!file) return;
    setUploadingId(id);
    try {
      const url = await fileToTripCoverDataUrl(file);
      setSlide(id, { image_url: url, alt: file.name?.replace(/\.[^.]+$/, '') || '' });
      toast.success('Η εικόνα ανέβηκε');
    } catch (err) {
      toast.error(err?.message || 'Αποτυχία ανεβάσματος');
    } finally {
      setUploadingId('');
    }
  };

  const ingestFiles = async (files) => {
    const images = [...(files || [])].filter((f) => f.type.startsWith('image/'));
    if (!images.length) {
      toast.error('Σύρε εικόνες (JPG / PNG / WebP)');
      return;
    }
    const room = PAGE_SLIDER_MAX_SLIDES - list.length;
    if (room <= 0) {
      toast.error(`Μέχρι ${PAGE_SLIDER_MAX_SLIDES} διαφάνειες`);
      return;
    }
    const batch = images.slice(0, room);
    const created = [];
    for (const file of batch) {
      try {
        const url = await fileToTripCoverDataUrl(file);
        created.push(
          createSliderSlide({
            image_url: url,
            title: isRent ? 'Ενοικίαση' : 'Εκδρομή',
            alt: file.name?.replace(/\.[^.]+$/, '') || '',
          }),
        );
      } catch (err) {
        toast.error(err?.message || 'Αποτυχία ανεβάσματος');
      }
    }
    if (!created.length) return;
    update({
      enabled: true,
      slides: [...list, ...created],
    });
    setExpandedId(created[0].id);
    toast.success(
      created.length === 1 ? 'Προστέθηκε 1 διαφάνεια' : `Προστέθηκαν ${created.length} διαφάνειες`,
    );
    if (images.length > room) {
      toast.error(`Έγιναν αποδεκτές μόνο ${room} (μέγιστο ${PAGE_SLIDER_MAX_SLIDES})`);
    }
  };

  const onDropFiles = (e) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepth.current = 0;
    setDragOver(false);
    if (!e.dataTransfer?.files?.length) return;
    ingestFiles(e.dataTransfer.files);
  };

  return (
    <div className={`page-slider-editor${compact ? ' is-compact' : ''}`}>
      <div className="page-slider-editor__toolbar">
        <div className="page-slider-editor__tabs" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`page-slider-editor__tab${tab === t.id ? ' is-active' : ''}`}
            >
              {compact ? null : (
                <span className="material-symbols-outlined">{t.icon}</span>
              )}
              {t.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={onSave}
          className="page-slider-editor__save"
        >
          {saving ? 'Αποθήκευση…' : 'Αποθήκευση slider'}
        </button>
      </div>

      {tab === 'slides' ? (
        <div
          className="page-slider-editor__slides"
          onDragEnter={(e) => {
            e.preventDefault();
            if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
            dragDepth.current += 1;
            setDragOver(true);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            if (![...(e.dataTransfer?.types || [])].includes('Files') && dragDepth.current === 0) {
              return;
            }
            dragDepth.current = Math.max(0, dragDepth.current - 1);
            if (dragDepth.current === 0) setDragOver(false);
          }}
          onDrop={onDropFiles}
        >
          <div className="page-slider-editor__meta">
            <label className="page-slider-editor__toggle">
              <input
                type="checkbox"
                checked={Boolean(enabled)}
                onChange={(e) => update({ enabled: e.target.checked })}
                className="rounded border-gray-300"
              />
              <span>
                <span className="page-slider-editor__toggle-title">Ενεργό στο hero</span>
                <span className="page-slider-editor__toggle-hint">Αντικαθιστά τη σταθερή φωτογραφία</span>
              </span>
            </label>
            <div className="page-slider-editor__count">
              <div>
                <p className="page-slider-editor__count-title">
                  {list.length} / {PAGE_SLIDER_MAX_SLIDES} διαφάνειες
                </p>
                <p className="page-slider-editor__count-hint">Σύρε για σειρά · alt για SEO</p>
              </div>
              <span className="material-symbols-outlined text-slate-400">view_carousel</span>
            </div>
            <div className="page-slider-editor__actions">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="page-slider-editor__btn page-slider-editor__btn--upload"
                style={{ background: accentColor }}
              >
                <span className="material-symbols-outlined text-[18px]">upload</span>
                Ανέβασμα εικόνων
              </button>
              <button
                type="button"
                onClick={() => addSlide()}
                className="page-slider-editor__btn page-slider-editor__btn--ghost"
              >
                <span className="material-symbols-outlined text-[18px]">add</span>
                Κενή
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept={TRIP_COVER_ACCEPT}
                multiple
                className="hidden"
                onChange={(e) => {
                  const files = e.target.files;
                  e.target.value = '';
                  ingestFiles(files);
                }}
              />
            </div>
          </div>

          {!list.length ? (
            <div className={`page-slider-editor__drop${dragOver ? ' is-over' : ''}`}>
              <span className="material-symbols-outlined text-4xl text-gray-300">cloud_upload</span>
              <p className="page-slider-editor__drop-title">Σύρε εικόνες εδώ ή πάτα για ανέβασμα</p>
              <p className="page-slider-editor__drop-hint">
                Πολλαπλά αρχεία JPG / PNG / WebP · αυτόματη δημιουργία διαφανειών · μέχρι{' '}
                {PAGE_SLIDER_MAX_SLIDES}.
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="page-slider-editor__btn page-slider-editor__btn--upload"
                style={{ background: accentColor, marginTop: '1.15rem' }}
              >
                Επίλεξε από τον υπολογιστή
              </button>
            </div>
          ) : (
            <ul className="page-slider-editor__slide-list">
              {dragOver ? (
                <li className="rounded-2xl border-2 border-dashed border-sky-400 bg-sky-50 px-4 py-6 text-center text-sm font-bold text-sky-800">
                  Άφησε για προσθήκη νέων διαφανειών
                </li>
              ) : null}
              {list.map((slide, idx) => {
                const preview = resolveSiteAssetUrl(slide.image_url) || slide.image_url;
                const open = expandedId === slide.id;
                return (
                  <li
                    key={slide.id}
                    draggable
                    onDragStart={(e) => {
                      setDragSlideId(slide.id);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', slide.id);
                    }}
                    onDragEnd={() => setDragSlideId('')}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const from = e.dataTransfer.getData('text/plain') || dragSlideId;
                      reorderSlide(from, slide.id);
                      setDragSlideId('');
                    }}
                    className={`page-slider-editor__slide${
                      dragSlideId === slide.id ? ' is-dragging' : ''
                    }`}
                  >
                    <div className="page-slider-editor__slide-main">
                      <div className="relative h-28 rounded-xl overflow-hidden bg-slate-100 border border-dashed border-gray-200">
                        {preview ? (
                          <img
                            src={preview}
                            alt=""
                            className="w-full h-full object-cover pointer-events-none"
                            draggable={false}
                          />
                        ) : (
                          <div className="absolute inset-0 flex items-center justify-center text-gray-400 text-xs">
                            Χωρίς εικόνα
                          </div>
                        )}
                        <span className="absolute top-2 left-2 rounded-full bg-black/55 text-white text-[11px] font-bold px-2 py-0.5">
                          {idx + 1}
                        </span>
                        <span className="absolute bottom-2 left-2 inline-flex items-center gap-0.5 rounded-md bg-black/45 text-white text-[10px] font-bold px-1.5 py-0.5">
                          <span className="material-symbols-outlined text-[12px]">drag_indicator</span>
                          Σύρε
                        </span>
                      </div>

                      <div className="min-w-0 space-y-1">
                        <p className="font-bold text-slate-900 truncate">
                          {slide.title || slide.alt || `Διαφάνεια ${idx + 1}`}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          {slide.subtitle || slide.cta_href || 'Χωρίς caption / σύνδεσμο'}
                        </p>
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {slide.alt ? (
                            <span className="text-[10px] font-bold uppercase tracking-wide rounded-full bg-emerald-50 text-emerald-700 px-2 py-0.5">
                              SEO alt
                            </span>
                          ) : (
                            <span className="text-[10px] font-bold uppercase tracking-wide rounded-full bg-amber-50 text-amber-700 px-2 py-0.5">
                              Χωρίς alt
                            </span>
                          )}
                          {slide.schedule_start || slide.schedule_end ? (
                            <span className="text-[10px] font-bold uppercase tracking-wide rounded-full bg-violet-50 text-violet-700 px-2 py-0.5">
                              Προγραμματισμένη
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div className="page-slider-editor__slide-actions">
                        <label className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold cursor-pointer hover:bg-slate-50">
                          <span className="material-symbols-outlined text-[16px]">image</span>
                          {uploadingId === slide.id ? '…' : 'Εικόνα'}
                          <input
                            type="file"
                            accept={TRIP_COVER_ACCEPT}
                            className="hidden"
                            disabled={uploadingId === slide.id}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              onUpload(slide.id, file);
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          className="rounded-lg border px-2 py-1.5 text-xs font-bold"
                          onClick={() => setExpandedId(open ? '' : slide.id)}
                        >
                          {open ? 'Κλείσιμο' : 'Επεξεργασία'}
                        </button>
                        <button
                          type="button"
                          className="rounded-lg border px-2 py-1.5 text-xs font-bold"
                          onClick={() => moveSlide(slide.id, -1)}
                          disabled={idx === 0}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="rounded-lg border px-2 py-1.5 text-xs font-bold"
                          onClick={() => moveSlide(slide.id, 1)}
                          disabled={idx === list.length - 1}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className="rounded-lg border border-rose-200 text-rose-700 px-2 py-1.5 text-xs font-bold"
                          onClick={() => removeSlide(slide.id)}
                        >
                          Διαγραφή
                        </button>
                      </div>
                    </div>

                    {open ? (
                      <div className="page-slider-editor__slide-fields">
                        <label className="page-slider-editor__field page-slider-editor__field--full">
                          <span className="font-bold text-gray-700">Τίτλος</span>
                          <input
                            value={slide.title}
                            onChange={(e) => setSlide(slide.id, { title: e.target.value })}
                            placeholder={isRent ? 'π.χ. Καλοκαιρινές προσφορές' : 'π.χ. Σαντορίνη'}
                          />
                        </label>
                        <label className="page-slider-editor__field page-slider-editor__field--full">
                          <span className="font-bold text-gray-700">Caption / υπότιτλος</span>
                          <textarea
                            className="min-h-[4.5rem]"
                            value={slide.subtitle}
                            onChange={(e) => setSlide(slide.id, { subtitle: e.target.value })}
                          />
                        </label>
                        <label className="page-slider-editor__field page-slider-editor__field--full">
                          <span className="font-bold text-gray-700">Alt text (SEO / accessibility)</span>
                          <input
                            value={slide.alt}
                            onChange={(e) => setSlide(slide.id, { alt: e.target.value })}
                            placeholder="Περιγραφή εικόνας για Google & screen readers"
                          />
                        </label>
                        <label className="page-slider-editor__field">
                          <span className="font-bold text-gray-700">Κουμπί CTA</span>
                          <input
                            value={slide.cta_label}
                            onChange={(e) => setSlide(slide.id, { cta_label: e.target.value })}
                            placeholder="π.χ. Κράτηση"
                          />
                        </label>
                        <label className="page-slider-editor__field">
                          <span className="font-bold text-gray-700">Σύνδεσμος (URL)</span>
                          <input
                            value={slide.cta_href}
                            onChange={(e) => setSlide(slide.id, { cta_href: e.target.value })}
                            placeholder={isRent ? '/wallet?tab=rentals' : '#trips'}
                          />
                        </label>
                        <label className="page-slider-editor__field page-slider-editor__field--full flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={Boolean(slide.link_new_tab)}
                            onChange={(e) => setSlide(slide.id, { link_new_tab: e.target.checked })}
                            className="rounded border-gray-300"
                          />
                          <span className="font-bold text-gray-700">Άνοιγμα συνδέσμου σε νέα καρτέλα</span>
                        </label>
                        <label className="page-slider-editor__field">
                          <span className="font-bold text-gray-700">Προγραμματισμός από</span>
                          <input
                            type="datetime-local"
                            value={toLocalInput(slide.schedule_start)}
                            onChange={(e) =>
                              setSlide(slide.id, { schedule_start: fromLocalInput(e.target.value) })
                            }
                          />
                        </label>
                        <label className="page-slider-editor__field">
                          <span className="font-bold text-gray-700">Προγραμματισμός έως</span>
                          <input
                            type="datetime-local"
                            value={toLocalInput(slide.schedule_end)}
                            onChange={(e) =>
                              setSlide(slide.id, { schedule_end: fromLocalInput(e.target.value) })
                            }
                          />
                        </label>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}

      {tab === 'config' ? (
        <div className="page-slider-editor__config">
          <div className="page-slider-editor__config-grid">
            <label className="page-slider-editor__toggle">
              <input
                type="checkbox"
                checked={autoplay !== false}
                onChange={(e) => update({ autoplay: e.target.checked })}
                className="rounded border-gray-300"
              />
              <span>
                <span className="page-slider-editor__toggle-title">Αυτόματη εναλλαγή</span>
                <span className="page-slider-editor__toggle-hint">Αυτόματη αλλαγή διαφανειών</span>
              </span>
            </label>
            <label className="page-slider-editor__setting">
              <span className="page-slider-editor__setting-title">Διάστημα (δευτ.)</span>
              <input
                type="number"
                min={3}
                max={20}
                value={clampSliderIntervalSec(intervalSec)}
                onChange={(e) => update({ interval_sec: clampSliderIntervalSec(e.target.value) })}
              />
            </label>
            <label className="page-slider-editor__setting">
              <span className="page-slider-editor__setting-title">Μετάβαση</span>
              <select
                value={opts.transition}
                onChange={(e) => setOpts({ transition: e.target.value })}
              >
                {SLIDER_TRANSITIONS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="page-slider-editor__setting">
              <span className="page-slider-editor__setting-title">Θέση caption</span>
              <select
                value={opts.caption_position}
                onChange={(e) => setOpts({ caption_position: e.target.value })}
              >
                {SLIDER_CAPTION_POSITIONS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="page-slider-editor__options">
            {[
              ['show_arrows', 'Βέλη πλοήγησης', 'Προηγούμενη / επόμενη'],
              ['show_dots', 'Κουκκίδες', 'Κουκκίδες κάτω'],
              ['show_thumbnails', 'Μικρογραφίες', 'Μικρογραφίες κάτω από το slider'],
              ['loop', 'Επανάληψη', 'Ξαναρχίζει από την αρχή'],
              ['pause_on_hover', 'Παύση στο hover', 'Σταματάει με το ποντίκι'],
              ['keyboard', 'Πληκτρολόγιο', '← → για εναλλαγή'],
              ['lightbox', 'Μεγέθυνση', 'Άνοιγμα σε πλήρη οθόνη'],
              ['protect', 'Προστασία εικόνας', 'Απενεργοποίηση δεξιού κλικ'],
            ].map(([key, title, hint]) => (
              <label key={key} className="page-slider-editor__option">
                <input
                  type="checkbox"
                  checked={Boolean(opts[key])}
                  onChange={(e) => setOpts({ [key]: e.target.checked })}
                  className="rounded border-gray-300"
                />
                <span>
                  <span className="page-slider-editor__option-title">{title}</span>
                  <span className="page-slider-editor__option-hint">{hint}</span>
                </span>
              </label>
            ))}
          </div>
        </div>
      ) : null}

      {tab === 'mobile' ? (
        <div className="page-slider-editor__mobile">
          <label className="page-slider-editor__toggle items-start">
            <input
              type="checkbox"
              checked={Boolean(opts.mobile_hide_captions)}
              onChange={(e) => setOpts({ mobile_hide_captions: e.target.checked })}
              className="rounded border-gray-300 mt-1"
            />
            <span>
              <span className="page-slider-editor__toggle-title">Απόκρυψη captions στο κινητό</span>
              <span className="page-slider-editor__toggle-hint">
                Καθαρότερο hero σε μικρές οθόνες — μένουν βέλη, κουκκίδες και σύρσιμο.
              </span>
            </span>
          </label>
          <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-4 py-5 text-sm text-slate-600">
            <p className="font-bold text-slate-900 mb-1">Προσαρμόζεται αυτόματα</p>
            Το slider είναι πλήρους πλάτους, έτοιμο για σύρσιμο και βελτιστοποιημένο για αφή — χωρίς
            έξτρα ρύθμιση.
          </div>
        </div>
      ) : null}
    </div>
  );
}

function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalInput(value) {
  const v = String(value || '').trim();
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString();
}
