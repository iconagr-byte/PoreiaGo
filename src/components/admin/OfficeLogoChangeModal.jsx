import { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import {
  clearSiteAsset,
  fetchAdminSiteAppearance,
  resolveSiteAssetUrl,
  updateSiteAppearance,
  uploadSiteAsset,
} from '../../services/siteAppearanceApi.js';
import { resolveOfficeBrand } from '../../lib/branding/officeBrand.js';
import {
  LOGO_BG_PRESETS,
  LOGO_SHAPE_PRESETS,
  LOGO_SIZE_PRESETS,
  applyLogoShapePreset,
  buildLogoStudioPatch,
  logoStudioResetPatch,
  readLogoStudio,
  studioAppearance,
} from '../../lib/branding/logoStudio.js';
import { resolveRentAppBranding } from '../../lib/rental/rentAppBranding.js';
import OfficeLogoMark from '../branding/OfficeLogoMark.jsx';
import RentBrandMark from '../rental/RentBrandMark.jsx';
import '../../styles/office-logo-modal.css';

export const OFFICE_BRAND_CHANGED_EVENT = 'poreiago-office-brand-changed';

export function notifyOfficeBrandChanged(patch = null) {
  try {
    window.dispatchEvent(
      new CustomEvent(OFFICE_BRAND_CHANGED_EVENT, {
        detail: patch && typeof patch === 'object' ? patch : null,
      }),
    );
  } catch {
    /* ignore */
  }
}

function appearanceFromAdminPayload(data) {
  if (!data || typeof data !== 'object') return {};
  if (data.data && typeof data.data === 'object' && !data.footer_brand_name && !data.logo_url) {
    return data.data;
  }
  return data;
}

function brandNotifyPatch(next, brandName) {
  return {
    logo_url: next.logo_url,
    footer_brand_name: next.footer_brand_name || brandName,
    rent_office_name: next.rent_office_name,
    tenant_slug: next.tenant_slug,
    logo_height_px: next.logo_height_px,
    logo_max_width_px: next.logo_max_width_px,
    logo_radius_px: next.logo_radius_px,
    logo_padding_px: next.logo_padding_px,
    logo_bg_mode: next.logo_bg_mode,
    logo_bg_color: next.logo_bg_color,
    logo_shadow: next.logo_shadow,
    logo_show_name: next.logo_show_name,
    logo_zoom_pct: next.logo_zoom_pct,
    logo_shape: next.logo_shape,
    logo_fit: next.logo_fit,
    logo_tagline: next.logo_tagline,
    rent_logo_height_px: next.rent_logo_height_px,
    rent_logo_max_width_px: next.rent_logo_max_width_px,
    rent_logo_radius_px: next.rent_logo_radius_px,
    rent_logo_padding_px: next.rent_logo_padding_px,
    rent_logo_bg_mode: next.rent_logo_bg_mode,
    rent_logo_bg_color: next.rent_logo_bg_color,
    rent_logo_shadow: next.rent_logo_shadow,
    rent_logo_show_name: next.rent_logo_show_name,
    rent_logo_zoom_pct: next.rent_logo_zoom_pct,
    rent_logo_shape: next.rent_logo_shape,
    rent_logo_fit: next.rent_logo_fit,
  };
}

/**
 * Logo & branding studio from the admin sidebar brand («Γραφείο»).
 * Size, zoom, shape, background, name/tagline, and live Sidebar / Storefront / Rent preview.
 */
export default function OfficeLogoChangeModal({ open, onClose, onSaved }) {
  const inputRef = useRef(null);
  const brandNameRef = useRef('');
  const savedNameRef = useRef('');
  const taglineRef = useRef('');
  const savedTaglineRef = useRef('');
  const appearanceRef = useRef({});
  const studioRef = useRef(readLogoStudio());
  const saveTimerRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [appearance, setAppearance] = useState({});
  const [studio, setStudio] = useState(() => readLogoStudio());
  const [brandName, setBrandName] = useState('');
  const [savedName, setSavedName] = useState('');
  const [tagline, setTagline] = useState('');
  const [savedTagline, setSavedTagline] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [previewTab, setPreviewTab] = useState('sidebar');
  const [previewTone, setPreviewTone] = useState('light');
  const [dirty, setDirty] = useState(false);
  const [savedFlash, setSavedFlash] = useState(true);

  useEffect(() => {
    brandNameRef.current = brandName;
  }, [brandName]);
  useEffect(() => {
    savedNameRef.current = savedName;
  }, [savedName]);
  useEffect(() => {
    taglineRef.current = tagline;
  }, [tagline]);
  useEffect(() => {
    savedTaglineRef.current = savedTagline;
  }, [savedTagline]);
  useEffect(() => {
    appearanceRef.current = appearance;
  }, [appearance]);
  useEffect(() => {
    studioRef.current = studio;
  }, [studio]);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setLoading(true);
    fetchAdminSiteAppearance()
      .then((data) => {
        if (cancelled) return;
        const next = appearanceFromAdminPayload(data);
        setAppearance(next);
        const nextStudio = readLogoStudio(next);
        setStudio(nextStudio);
        studioRef.current = nextStudio;
        const name = String(next.footer_brand_name || next.rent_office_name || next.display_name || '').trim();
        setBrandName(name);
        setSavedName(name);
        const nextTagline = String(next.logo_tagline || '').trim();
        setTagline(nextTagline);
        setSavedTagline(nextTagline);
        setDirty(false);
        setSavedFlash(true);
      })
      .catch(() => {
        if (!cancelled) toast.error('Αποτυχία φόρτωσης εμφάνισης');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const persistStudio = async ({ silent = false, closeAfter = false, extraPatch = {} } = {}) => {
    const name = brandNameRef.current.trim();
    const nextTagline = taglineRef.current.trim();
    const current = appearanceRef.current || {};
    const patch = {
      ...buildLogoStudioPatch(studioRef.current, {
        footer_brand_name: name,
        logo_tagline: nextTagline,
      }),
      ...extraPatch,
    };
    const rentName = String(current.rent_office_name || '').trim();
    const prevFooter = String(current.footer_brand_name || '').trim();
    if (!rentName || rentName === prevFooter || rentName === savedNameRef.current.trim()) {
      patch.rent_office_name = name;
    }
    setBusy(true);
    try {
      const saved = await updateSiteAppearance(patch);
      const next = appearanceFromAdminPayload(saved?.data) || {
        ...current,
        ...patch,
      };
      setAppearance(next);
      appearanceRef.current = next;
      setSavedName(name);
      savedNameRef.current = name;
      setSavedTagline(nextTagline);
      savedTaglineRef.current = nextTagline;
      setDirty(false);
      setSavedFlash(true);
      notifyOfficeBrandChanged(brandNotifyPatch(next, name));
      onSaved?.();
      if (!silent) {
        if (saved?.offline) {
          toast.success('Αποθηκεύτηκε τοπικά — θα συγχρονιστεί όταν συνδεθεί ο server');
        } else {
          toast.success('Η εμφάνιση λογοτύπου αποθηκεύτηκε');
        }
      }
      if (closeAfter) onClose?.();
      return true;
    } catch (err) {
      toast.error(err.message || 'Αποτυχία αποθήκευσης');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const scheduleSave = () => {
    setDirty(true);
    setSavedFlash(false);
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      persistStudio({ silent: true });
    }, 450);
  };

  const patchStudio = (partial) => {
    setStudio((prev) => {
      const next = readLogoStudio({ ...prev, ...partial });
      studioRef.current = next;
      return next;
    });
    setAppearance((prev) => {
      const next = { ...prev, ...partial };
      appearanceRef.current = next;
      return next;
    });
    scheduleSave();
  };

  useEffect(() => {
    if (!open) return undefined;
    const onKey = async (e) => {
      if (e.key === 'Escape') {
        if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
        await persistStudio({ silent: true, closeAfter: true });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // persistStudio reads refs — stable enough for this effect
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onClose]);

  useEffect(
    () => () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    },
    [],
  );

  const liveAppearance = useMemo(
    () =>
      studioAppearance(appearance, studio, {
        footer_brand_name: brandName,
        rent_office_name: appearance.rent_office_name || brandName,
        logo_tagline: tagline,
      }),
    [appearance, studio, brandName, tagline],
  );

  if (!open) return null;

  const brand = resolveOfficeBrand(liveAppearance);
  const logoSrc = brand.hasLogo ? resolveSiteAssetUrl(brand.logoUrl) : '';
  const label = brandName.trim() || brand.displayName || brand.name || 'Γραφείο';
  const rentPreview = resolveRentAppBranding(liveAppearance);
  const nameDirty = brandName.trim() !== savedName.trim() || tagline.trim() !== savedTagline.trim();

  const requestClose = async () => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    await persistStudio({ silent: !dirty && !nameDirty, closeAfter: true });
  };

  const onFile = async (file) => {
    if (!file) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    await persistStudio({ silent: true });
    setBusy(true);
    try {
      const result = await uploadSiteAsset('logo', file);
      const url = result?.url;
      if (!url) throw new Error('Δεν επιστράφηκε URL από τον server');
      let next = {
        ...(appearanceRef.current || {}),
        ...(result?.appearance || {}),
        logo_url: url,
      };
      if (result?.persist_warning) {
        try {
          const saved = await updateSiteAppearance({ logo_url: url });
          next = {
            ...next,
            ...(appearanceFromAdminPayload(saved?.data) || {}),
            logo_url: url,
          };
        } catch {
          /* still show the uploaded file URL */
        }
      }
      setAppearance(next);
      appearanceRef.current = next;
      notifyOfficeBrandChanged(brandNotifyPatch(next, brandNameRef.current));
      onSaved?.();
      toast.success('Το λογότυπο ενημερώθηκε');
    } catch (err) {
      const msg = String(err.message || '');
      if (/internal server error|σφάλμα server/i.test(msg)) {
        toast.error('Σφάλμα server στο ανέβασμα — δοκιμάστε JPG/PNG έως 2MB');
      } else {
        toast.error(msg || 'Αποτυχία ανεβάσματος');
      }
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const onClear = async () => {
    setBusy(true);
    try {
      const result = await clearSiteAsset('logo');
      const next = result?.appearance || { ...appearanceRef.current, logo_url: '' };
      setAppearance(next);
      appearanceRef.current = next;
      notifyOfficeBrandChanged(brandNotifyPatch(next, brandNameRef.current));
      onSaved?.();
      toast.success('Το λογότυπο αφαιρέθηκε');
    } catch (err) {
      toast.error(err.message || 'Αποτυχία διαγραφής');
    } finally {
      setBusy(false);
    }
  };

  const onReset = async () => {
    const reset = logoStudioResetPatch();
    setStudio(readLogoStudio(reset));
    studioRef.current = readLogoStudio(reset);
    setTagline('');
    taglineRef.current = '';
    setAppearance((prev) => {
      const next = { ...prev, ...reset, logo_tagline: '' };
      appearanceRef.current = next;
      return next;
    });
    await persistStudio({ silent: false, extraPatch: { ...reset, logo_tagline: '' } });
  };

  const openPicker = () => {
    if (busy) return;
    inputRef.current?.click();
  };

  const previewDark = previewTone === 'dark';

  return (
    <div className="olm-root" role="dialog" aria-modal="true" aria-label="Λογότυπο και όνομα">
      <button type="button" className="olm-backdrop" aria-label="Κλείσιμο" onClick={requestClose} />
      <div className="olm-panel">
        <header className="olm-header">
          <div>
            <p className="olm-kicker">Εμφάνιση γραφείου</p>
            <h2 className="olm-title">Λογότυπο & όνομα</h2>
            <p className="olm-subtitle">Sidebar, storefront και Rent app.</p>
          </div>
          <button type="button" className="olm-close" onClick={requestClose} aria-label="Κλείσιμο">
            <span className="material-symbols-outlined" aria-hidden>
              close
            </span>
          </button>
        </header>

        <div className="olm-body">
          {loading ? (
            <p className="olm-loading">Φόρτωση…</p>
          ) : (
            <>
              <section className="olm-preview" aria-label="Ζωντανή προεπισκόπηση">
                <div className="olm-preview-toolbar">
                  <div className="olm-seg" role="tablist" aria-label="Επιφάνεια">
                    {[
                      { id: 'sidebar', label: 'Sidebar' },
                      { id: 'storefront', label: 'Storefront' },
                      { id: 'rent', label: 'Rent' },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={previewTab === tab.id}
                        className={`olm-seg-btn${previewTab === tab.id ? ' is-on' : ''}`}
                        onClick={() => setPreviewTab(tab.id)}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <div className="olm-seg" aria-label="Φόντο προεπισκόπησης">
                    {[
                      { id: 'light', label: 'Φωτεινό' },
                      { id: 'dark', label: 'Σκούρο' },
                    ].map((tone) => (
                      <button
                        key={tone.id}
                        type="button"
                        className={`olm-seg-btn${previewTone === tone.id ? ' is-on' : ''}`}
                        onClick={() => setPreviewTone(tone.id)}
                      >
                        {tone.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div
                  className={`olm-preview-stage${previewDark ? ' is-dark' : ''}${
                    previewTab === 'sidebar' ? ' is-sidebar' : ''
                  }`}
                >
                  {previewTab === 'rent' ? (
                    <RentBrandMark
                      label={rentPreview.brandLabel}
                      logoUrl={rentPreview.logoUrl}
                      showName={rentPreview.showName}
                      subtitle={rentPreview.brandSubtitle}
                      variant={previewDark ? 'onDark' : 'default'}
                      logoHeightPx={rentPreview.logoHeightPx}
                      logoMaxWidthPx={rentPreview.logoMaxWidthPx}
                      logoRadiusPx={rentPreview.logoRadiusPx}
                      logoPaddingPx={rentPreview.logoPaddingPx}
                      logoBgMode={rentPreview.logoBgMode}
                      logoBgColor={rentPreview.logoBgColor}
                      logoShadow={rentPreview.logoShadow}
                      logoZoomPct={rentPreview.logoZoomPct}
                      logoShape={rentPreview.logoShape}
                      logoFit={rentPreview.logoFit}
                    />
                  ) : (
                    <span className="olm-preview-brand">
                      {logoSrc ? (
                        <OfficeLogoMark
                          src={logoSrc}
                          alt={label}
                          appearance={liveAppearance}
                          heightPx={
                            previewTab === 'sidebar'
                              ? Math.max(studio.logo_height_px, 56)
                              : undefined
                          }
                          maxHeightPx={
                            previewTab === 'sidebar'
                              ? studio.logo_show_name !== false
                                ? 80
                                : 112
                              : undefined
                          }
                          maxWidthPx={
                            previewTab === 'sidebar'
                              ? studio.logo_show_name !== false
                                ? 140
                                : 200
                              : undefined
                          }
                        />
                      ) : (
                        <span className="olm-avatar" aria-hidden>
                          {(label || 'Γ').charAt(0).toUpperCase()}
                        </span>
                      )}
                      {studio.logo_show_name !== false ? (
                        <span className="olm-preview-copy">
                          <span className="olm-preview-name">{label}</span>
                          {tagline.trim() ? <span className="olm-preview-tag">{tagline.trim()}</span> : null}
                        </span>
                      ) : null}
                    </span>
                  )}
                </div>
              </section>

              <div
                role="button"
                tabIndex={0}
                className={`olm-drop${dragOver ? ' is-over' : ''}${busy ? ' is-busy' : ''}`}
                onClick={openPicker}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openPicker();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const file = e.dataTransfer?.files?.[0];
                  if (file) onFile(file);
                }}
              >
                {logoSrc ? (
                  <OfficeLogoMark src={logoSrc} alt={label} appearance={liveAppearance} />
                ) : (
                  <span className="olm-avatar" aria-hidden>
                    {(label || 'Γ').charAt(0).toUpperCase()}
                  </span>
                )}
                <p className="olm-hint">
                  {dragOver
                    ? 'Άφησε την εικόνα εδώ'
                    : 'Σύρε ή πάτα για ανέβασμα · PNG / JPG / WebP'}
                </p>
              </div>

              <section className="olm-block">
                <div className="olm-block-head">
                  <span className="olm-label">Μέγεθος</span>
                  <span className="olm-value">{studio.logo_height_px}px</span>
                </div>
                <div className="olm-chips">
                  {LOGO_SIZE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className={`olm-chip${
                        studio.logo_height_px === preset.height ? ' is-on' : ''
                      }`}
                      onClick={() =>
                        patchStudio({
                          logo_height_px: preset.height,
                          logo_max_width_px: preset.maxWidth,
                        })
                      }
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <label className="olm-slider">
                  <span>Ύψος</span>
                  <input
                    type="range"
                    min={20}
                    max={120}
                    step={2}
                    value={studio.logo_height_px}
                    onChange={(e) => patchStudio({ logo_height_px: Number(e.target.value) })}
                  />
                </label>
                <label className="olm-slider">
                  <span>Μεγέθυνση</span>
                  <input
                    type="range"
                    min={80}
                    max={180}
                    step={5}
                    value={studio.logo_zoom_pct}
                    onChange={(e) => patchStudio({ logo_zoom_pct: Number(e.target.value) })}
                  />
                  <em>{studio.logo_zoom_pct}%</em>
                </label>
                <p className="olm-field-hint">
                  Στο sidebar το μέγεθος περιορίζεται για να μένει ευανάγνωστο το όνομα. Στο storefront και στο Rent ισχύει το πλήρες μέγεθος.
                </p>
                <label className="olm-slider">
                  <span>Πλάτος</span>
                  <input
                    type="range"
                    min={60}
                    max={400}
                    step={10}
                    value={studio.logo_max_width_px}
                    onChange={(e) => patchStudio({ logo_max_width_px: Number(e.target.value) })}
                  />
                  <em>{studio.logo_max_width_px}px</em>
                </label>
              </section>

              <section className="olm-block">
                <span className="olm-label">Σχήμα & προσαρμογή</span>
                <div className="olm-chips">
                  {LOGO_SHAPE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className={`olm-chip${studio.logo_shape === preset.id ? ' is-on' : ''}`}
                      onClick={() => patchStudio(applyLogoShapePreset(preset.id, studio))}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <div className="olm-chips">
                  {[
                    { id: 'contain', label: 'Προσαρμογή' },
                    { id: 'cover', label: 'Γέμισμα' },
                  ].map((fit) => (
                    <button
                      key={fit.id}
                      type="button"
                      className={`olm-chip${studio.logo_fit === fit.id ? ' is-on' : ''}`}
                      onClick={() => patchStudio({ logo_fit: fit.id })}
                    >
                      {fit.label}
                    </button>
                  ))}
                </div>
                <label className="olm-slider">
                  <span>Κενό</span>
                  <input
                    type="range"
                    min={0}
                    max={24}
                    step={2}
                    value={studio.logo_padding_px}
                    onChange={(e) => patchStudio({ logo_padding_px: Number(e.target.value) })}
                  />
                  <em>{studio.logo_padding_px}px</em>
                </label>
                <label className="olm-slider">
                  <span>Γωνίες</span>
                  <input
                    type="range"
                    min={0}
                    max={48}
                    step={2}
                    value={studio.logo_radius_px}
                    onChange={(e) => patchStudio({ logo_radius_px: Number(e.target.value) })}
                  />
                  <em>{studio.logo_radius_px}px</em>
                </label>
              </section>

              <section className="olm-block">
                <span className="olm-label">Φόντο</span>
                <div className="olm-chips">
                  {LOGO_BG_PRESETS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`olm-chip${studio.logo_bg_mode === opt.id ? ' is-on' : ''}`}
                      onClick={() =>
                        patchStudio({
                          logo_bg_mode: opt.id,
                          logo_padding_px:
                            opt.id !== 'none' && studio.logo_padding_px === 0 ? 8 : studio.logo_padding_px,
                        })
                      }
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {studio.logo_bg_mode === 'custom' ? (
                  <label className="olm-color">
                    <input
                      type="color"
                      value={studio.logo_bg_color}
                      onChange={(e) => patchStudio({ logo_bg_color: e.target.value, logo_bg_mode: 'custom' })}
                    />
                    <span>{studio.logo_bg_color}</span>
                  </label>
                ) : null}
              </section>

              <label className="olm-field">
                <span className="olm-label">Όνομα εταιρείας / γραφείου</span>
                <input
                  className="olm-input"
                  value={brandName}
                  onChange={(e) => {
                    setBrandName(e.target.value);
                    setDirty(true);
                    setSavedFlash(false);
                  }}
                  onBlur={() => persistStudio({ silent: false })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      persistStudio({ silent: false });
                    }
                  }}
                  placeholder="π.χ. Achillio Travel"
                  disabled={busy}
                  autoComplete="organization"
                />
              </label>

              <label className="olm-field">
                <span className="olm-label">Υπότιτλος / Tagline</span>
                <input
                  className="olm-input"
                  value={tagline}
                  onChange={(e) => {
                    setTagline(e.target.value);
                    setDirty(true);
                    setSavedFlash(false);
                  }}
                  onBlur={() => persistStudio({ silent: true })}
                  placeholder="Προαιρετικό — π.χ. Εκδρομές & ενοικιάσεις"
                  disabled={busy}
                  maxLength={80}
                />
              </label>

              <button
                type="button"
                role="switch"
                aria-checked={studio.logo_show_name !== false}
                className={`olm-switch${studio.logo_show_name !== false ? ' is-on' : ''}`}
                onClick={() => patchStudio({ logo_show_name: studio.logo_show_name === false })}
              >
                <span>
                  <strong>Εμφάνιση ονόματος δίπλα στο λογότυπο</strong>
                  <small>Κλείστε το αν το αρχείο έχει ήδη το όνομα της μάρκας.</small>
                </span>
                <i aria-hidden />
              </button>

              <input
                ref={inputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={(e) => onFile(e.target.files?.[0])}
              />

              <div className="olm-actions">
                <button
                  type="button"
                  disabled={busy}
                  onClick={openPicker}
                  className="olm-btn olm-btn--primary"
                >
                  <span className="material-symbols-outlined" aria-hidden>
                    upload
                  </span>
                  {busy ? 'Αποθήκευση…' : logoSrc ? 'Αλλαγή' : 'Ανέβασμα'}
                </button>
                {logoSrc ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onClear}
                    className="olm-btn olm-btn--danger"
                  >
                    <span className="material-symbols-outlined" aria-hidden>
                      delete
                    </span>
                    Αφαίρεση
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={busy}
                  onClick={onReset}
                  className="olm-btn olm-btn--ghost"
                >
                  Επαναφορά
                </button>
                {dirty || nameDirty ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => persistStudio({ silent: false })}
                    className="olm-btn olm-btn--ghost"
                  >
                    Αποθήκευση
                  </button>
                ) : (
                  <span className={`olm-status${savedFlash ? ' is-ok' : ''}`} aria-live="polite">
                    <span className="material-symbols-outlined" aria-hidden>
                      check_circle
                    </span>
                    Αποθηκευμένο
                  </span>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
