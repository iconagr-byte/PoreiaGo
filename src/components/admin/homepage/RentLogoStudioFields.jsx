/**
 * Mini Logo Studio for /rent Header & Hero — live preview, visibility, upload, styling.
 */
import { useMemo, useRef, useState } from 'react';
import RentBrandMark from '../../rental/RentBrandMark.jsx';
import { useUiLang } from '../../../hooks/useUiLang.js';
import {
  clampLogoPadding,
  clampLogoZoom,
  normalizeLogoBgMode,
  normalizeLogoFit,
  normalizeLogoShape,
} from '../../../lib/branding/officeBrand.js';
import {
  RENT_LOGO_STUDIO_RESET,
  clampRentHeaderLogoHeight,
  clampRentHeaderLogoWidth,
  clampRentHeroLogoHeight,
  clampRentHeroLogoWidth,
  resolveRentAppBranding,
} from '../../../lib/rental/rentAppBranding.js';
import { resolveSiteAssetUrl, uploadSiteAsset } from '../../../services/siteAppearanceApi.js';
import '../../../styles/rental-pwa.css';

const COPY = {
  el: {
    kicker: 'Header & λογότυπο',
    preview: 'Ζωντανή προεπισκόπηση',
    headerSurface: 'Header',
    heroSurface: 'Hero',
    reset: 'Επαναφορά προεπιλογών',
    officeName: 'Όνομα γραφείου',
    officePh: 'π.χ. ICONA RENT',
    tagline: 'Υπότιτλος / Tagline',
    taglinePh: 'π.χ. Rent a Car · Thessaloniki',
    showLogoHeader: 'Εμφάνιση λογοτύπου στο Header',
    showLogoHero: 'Εμφάνιση λογοτύπου στο Hero',
    showName: 'Εμφάνιση ονόματος δίπλα στο λογότυπο',
    logo: 'Λογότυπο',
    dropHint: 'Σύρετε PNG, JPG, WebP ή SVG ή πατήστε για επιλογή',
    dropMeta: 'PNG, JPG, WebP, SVG · έως 4 MB',
    noLogo: 'Δεν έχει οριστεί λογότυπο',
    replace: 'Αντικατάσταση',
    remove: 'Αφαίρεση λογοτύπου',
    uploading: 'Ανέβασμα…',
    size: 'Μέγεθος λογοτύπου',
    headerSize: 'Μέγεθος στο Header (Ύψος)',
    headerWidth: 'Πλάτος στο Header',
    heroSize: 'Μέγεθος στο Hero',
    heroWidth: 'Πλάτος στο Hero',
    shape: 'Σχήμα πλαισίου',
    frameless: 'Χωρίς πλαίσιο',
    rounded: 'Στρογγυλεμένο',
    circle: 'Κύκλος',
    square: 'Τετράγωνο',
    pill: 'Pill',
    bg: 'Φόντο πλαισίου',
    bgNone: 'Διαφανές',
    bgWhite: 'Λευκό',
    bgDark: 'Σκούρο',
    bgGlass: 'Γυάλινο (Glass)',
    fit: 'Προσαρμογή εικόνας',
    contain: 'Contain',
    cover: 'Cover',
    padding: 'Εσωτερικό κενό',
    zoom: 'Zoom',
    shadow: 'Σκιά / Περίγραμμα',
    align: 'Στοίχιση στο Hero',
    alignLeft: 'Αριστερά',
    alignCenter: 'Κέντρο',
    badType: 'Επιτρέπονται PNG, JPG, WebP ή SVG',
    tooBig: 'Μέγιστο μέγεθος 4 MB',
    uploadFail: 'Αποτυχία ανεβάσματος',
  },
  en: {
    kicker: 'Header & logo',
    preview: 'Live preview',
    headerSurface: 'Header',
    heroSurface: 'Hero',
    reset: 'Reset defaults',
    officeName: 'Office name',
    officePh: 'e.g. ICONA RENT',
    tagline: 'Subtitle / Tagline',
    taglinePh: 'e.g. Rent a Car · Thessaloniki',
    showLogoHeader: 'Show logo in Header',
    showLogoHero: 'Show logo in Hero',
    showName: 'Show name next to the logo',
    logo: 'Logo',
    dropHint: 'Drop a PNG, JPG, WebP or SVG, or click to choose',
    dropMeta: 'PNG, JPG, WebP, SVG · up to 4 MB',
    noLogo: 'No logo set',
    replace: 'Replace',
    remove: 'Remove logo',
    uploading: 'Uploading…',
    size: 'Logo size',
    headerSize: 'Header size (height)',
    headerWidth: 'Header width',
    heroSize: 'Hero size',
    heroWidth: 'Hero width',
    shape: 'Frame shape',
    frameless: 'No frame',
    rounded: 'Rounded',
    circle: 'Circle',
    square: 'Square',
    pill: 'Pill',
    bg: 'Frame background',
    bgNone: 'Transparent',
    bgWhite: 'White',
    bgDark: 'Dark',
    bgGlass: 'Glass',
    fit: 'Image fit',
    contain: 'Contain',
    cover: 'Cover',
    padding: 'Inner padding',
    zoom: 'Zoom',
    shadow: 'Shadow / outline',
    align: 'Hero alignment',
    alignLeft: 'Left',
    alignCenter: 'Center',
    badType: 'PNG, JPG, WebP or SVG only',
    tooBig: 'Maximum size is 4 MB',
    uploadFail: 'Upload failed',
  },
};

const SIZE_PRESETS = [
  { id: 's', label: 'S', header: 32, hero: 48, headerWidth: 160, heroWidth: 200 },
  { id: 'm', label: 'M', header: 48, hero: 72, headerWidth: 220, heroWidth: 280 },
  { id: 'l', label: 'L', header: 72, hero: 112, headerWidth: 280, heroWidth: 340 },
  { id: 'xl', label: 'XL', header: 100, hero: 160, headerWidth: 320, heroWidth: 400 },
  { id: 'xxl', label: 'XXL', header: 128, hero: 200, headerWidth: 360, heroWidth: 440 },
];

const SHAPES = ['frameless', 'rounded', 'circle', 'square', 'pill'];
const ACCEPT = 'image/jpeg,image/png,image/webp,image/svg+xml,.jpg,.jpeg,.png,.webp,.svg';

function ToggleRow({ label, checked, onChange }) {
  return (
    <button
      type="button"
      className={`pdw-builder__toggle${checked ? ' is-on' : ''}`}
      aria-pressed={checked}
      onClick={() => onChange(!checked)}
    >
      <span className="rent-logo-studio__toggle-label">{label}</span>
      <span className={`pdw-builder__switch${checked ? ' is-on' : ''}`} aria-hidden>
        <span className="pdw-builder__switch-knob" />
      </span>
    </button>
  );
}

function PillGroup({ options, value, onChange }) {
  return (
    <div className="rent-logo-studio__pills" role="group">
      {options.map((opt) => (
        <button
          key={opt.id}
          type="button"
          className={`rent-logo-studio__pill${value === opt.id ? ' is-on' : ''}`}
          onClick={() => onChange(opt.id)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function isLogoFile(file) {
  if (!file) return false;
  const type = String(file.type || '').toLowerCase();
  const name = String(file.name || '').toLowerCase();
  if (type === 'image/svg+xml' || name.endsWith('.svg')) return true;
  return type.startsWith('image/') && !type.includes('heic') && !type.includes('heif');
}

export default function RentLogoStudioFields({ form, setForm }) {
  const { lang } = useUiLang();
  const t = COPY[lang] || COPY.el;
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const branding = useMemo(() => resolveRentAppBranding(form, { guest: true }), [form]);
  const logoSrc = branding.logoUrl ? resolveSiteAssetUrl(branding.logoUrl) : '';
  const headerH = clampRentHeaderLogoHeight(
    form.rent_logo_header_height_px ?? form.rent_logo_height_px ?? 48,
  );
  const heroH = clampRentHeroLogoHeight(form.rent_logo_hero_height_px ?? form.rent_logo_height_px ?? 64);
  const headerW = clampRentHeaderLogoWidth(
    form.rent_logo_header_max_width_px ?? form.rent_logo_max_width_px ?? 240,
  );
  const heroW = clampRentHeroLogoWidth(
    form.rent_logo_hero_max_width_px ?? form.rent_logo_max_width_px ?? 280,
  );
  const shape = normalizeLogoShape(form.rent_logo_shape);
  const bgMode = normalizeLogoBgMode(form.rent_logo_bg_mode ?? 'none');
  const fit = normalizeLogoFit(form.rent_logo_fit);
  const padding = clampLogoPadding(form.rent_logo_padding_px ?? 0);
  const zoom = clampLogoZoom(form.rent_logo_zoom_pct ?? 100);
  const showName = form.rent_logo_show_name !== false;
  const showLogoHeader = form.rent_logo_show_in_header !== false;
  const showLogoHero = form.rent_logo_show_in_hero !== false;
  const shadowOn = form.rent_logo_shadow === true;
  const align = form.rent_logo_hero_align === 'center' ? 'center' : 'left';
  const hasOwnLogo = Boolean(String(form.rent_logo_url || '').trim()) && form.rent_logo_cleared !== true;

  const patch = (next) => setForm((p) => ({ ...p, ...next }));

  const applyPreset = (preset) => {
    patch({
      rent_logo_header_height_px: preset.header,
      rent_logo_hero_height_px: preset.hero,
      rent_logo_height_px: preset.hero,
      rent_logo_max_width_px: preset.headerWidth,
      rent_logo_header_max_width_px: preset.headerWidth,
      rent_logo_hero_max_width_px: preset.heroWidth,
    });
  };

  const applyShape = (id) => {
    const next = { rent_logo_shape: id };
    if (id === 'frameless') {
      next.rent_logo_radius_px = 0;
      next.rent_logo_padding_px = 0;
      next.rent_logo_bg_mode = 'none';
      next.rent_logo_shadow = false;
    } else if (id === 'circle' || id === 'pill') {
      next.rent_logo_radius_px = 48;
      if (padding === 0) next.rent_logo_padding_px = 6;
    } else if (id === 'rounded' || id === 'square') {
      next.rent_logo_radius_px = id === 'rounded' ? 16 : 8;
    }
    patch(next);
  };

  const ingestFile = async (file) => {
    if (!file) return;
    if (!isLogoFile(file)) {
      setError(t.badType);
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setError(t.tooBig);
      return;
    }
    setError('');
    setUploading(true);
    try {
      const result = await uploadSiteAsset('rent_logo', file);
      const url = result?.url || result;
      if (!url || typeof url !== 'string') throw new Error(t.uploadFail);
      patch({ rent_logo_url: url, rent_logo_cleared: false });
    } catch (err) {
      setError(String(err?.message || t.uploadFail));
    } finally {
      setUploading(false);
    }
  };

  const removeLogo = () => {
    patch({ rent_logo_url: '', rent_logo_cleared: true });
    setError('');
  };

  const resetDefaults = () => {
    patch({ ...RENT_LOGO_STUDIO_RESET });
  };

  return (
    <div className="pdw-builder__stack rent-logo-studio">
      <div className="rent-logo-studio__head">
        <p className="pdw-builder__subhead">{t.kicker}</p>
        <button type="button" className="rent-logo-studio__reset" onClick={resetDefaults}>
          {t.reset}
        </button>
      </div>

      <section className="rent-logo-studio__preview" aria-label={t.preview}>
        <p className="rent-logo-studio__preview-kicker">{t.preview}</p>
        <div className="rent-logo-studio__preview-grid">
          <div className="rent-logo-studio__surface rent-logo-studio__surface--header">
            <span>{t.headerSurface}</span>
            <RentBrandMark
              label={branding.brandLabel}
              logoUrl={branding.logoUrl}
              showName={branding.showName}
              showLogo={branding.showLogoInHeader !== false}
              hideFallbackBadge={branding.hideFallbackBadge === true}
              subtitle={branding.brandSubtitle}
              logoHeightPx={branding.logoHeaderHeightPx}
              logoMaxWidthPx={branding.logoHeaderMaxWidthPx}
              logoRadiusPx={branding.logoRadiusPx}
              logoPaddingPx={branding.logoPaddingPx}
              logoBgMode={branding.logoBgMode}
              logoBgColor={branding.logoBgColor}
              logoShadow={branding.logoShadow}
              logoZoomPct={branding.logoZoomPct}
              logoShape={branding.logoShape}
              logoFit={branding.logoFit}
              logoSurface="header"
            />
          </div>
          <div
            className={`rent-logo-studio__surface rent-logo-studio__surface--hero${
              align === 'center' ? ' is-center' : ''
            }`}
          >
            <span>{t.heroSurface}</span>
            <RentBrandMark
              label={branding.brandLabel}
              logoUrl={branding.logoUrl}
              showName={branding.showName}
              showLogo={branding.showLogoInHero !== false}
              hideFallbackBadge={branding.hideFallbackBadge === true}
              subtitle={branding.brandSubtitle}
              variant="onDark"
              logoHeightPx={branding.logoHeroHeightPx}
              logoMaxWidthPx={branding.logoHeroMaxWidthPx}
              logoSurface="hero"
              logoRadiusPx={branding.logoRadiusPx}
              logoPaddingPx={branding.logoPaddingPx}
              logoBgMode={branding.logoBgMode}
              logoBgColor={branding.logoBgColor}
              logoShadow={branding.logoShadow}
              logoZoomPct={branding.logoZoomPct}
              logoShape={branding.logoShape}
              logoFit={branding.logoFit}
            />
          </div>
        </div>
      </section>

      <label className="rent-logo-studio__field">
        <span>{t.officeName}</span>
        <input
          className="pdw-builder__input pdw-builder__input--strong"
          value={form.rent_office_name || ''}
          onChange={(e) => patch({ rent_office_name: e.target.value })}
          placeholder={t.officePh}
        />
      </label>
      <label className="rent-logo-studio__field">
        <span>{t.tagline}</span>
        <input
          className="pdw-builder__input"
          value={form.rent_logo_tagline || ''}
          onChange={(e) => patch({ rent_logo_tagline: e.target.value })}
          placeholder={t.taglinePh}
        />
      </label>

      <div className="pdw-builder__toggles">
        <ToggleRow
          label={t.showLogoHeader}
          checked={showLogoHeader}
          onChange={(v) => patch({ rent_logo_show_in_header: v })}
        />
        <ToggleRow
          label={t.showLogoHero}
          checked={showLogoHero}
          onChange={(v) => patch({ rent_logo_show_in_hero: v })}
        />
        <ToggleRow
          label={t.showName}
          checked={showName}
          onChange={(v) => patch({ rent_logo_show_name: v })}
        />
      </div>

      <section className="rent-logo-studio__upload">
        <p className="rent-logo-studio__label">{t.logo}</p>
        <div
          role="button"
          tabIndex={0}
          className={`rent-logo-studio__drop${dragging ? ' is-drag' : ''}${
            hasOwnLogo ? ' has-logo' : ''
          }`}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onClick={() => !uploading && inputRef.current?.click()}
          onDragEnter={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            setDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            ingestFile(e.dataTransfer?.files?.[0]);
          }}
        >
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPT}
            className="hidden"
            disabled={uploading}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              ingestFile(file);
            }}
          />
          <div className="rent-logo-studio__thumb">
            {hasOwnLogo && logoSrc ? (
              <img src={logoSrc} alt="" />
            ) : (
              <span className="material-symbols-outlined">hide_image</span>
            )}
          </div>
          <div className="rent-logo-studio__drop-copy">
            <strong>{uploading ? t.uploading : hasOwnLogo ? t.replace : t.dropHint}</strong>
            <em>{hasOwnLogo ? t.dropMeta : t.noLogo}</em>
          </div>
        </div>
        <div className="rent-logo-studio__upload-actions">
          <button
            type="button"
            className="rent-logo-studio__btn"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
          >
            {t.replace}
          </button>
          <button
            type="button"
            className="rent-logo-studio__btn rent-logo-studio__btn--danger"
            disabled={uploading || (!hasOwnLogo && !logoSrc)}
            onClick={removeLogo}
          >
            {t.remove}
          </button>
        </div>
        {error ? <p className="rent-logo-studio__error">{error}</p> : null}
      </section>

      <section>
        <p className="rent-logo-studio__label">{t.size}</p>
        <PillGroup
          options={SIZE_PRESETS.map((p) => ({ id: p.id, label: p.label }))}
          value={
            SIZE_PRESETS.find(
              (p) => p.header === headerH && p.hero === heroH && p.headerWidth === headerW,
            )?.id || ''
          }
          onChange={(id) => {
            const preset = SIZE_PRESETS.find((p) => p.id === id);
            if (preset) applyPreset(preset);
          }}
        />
        <label className="rent-logo-studio__slider">
          <span>
            {t.headerSize} · {headerH}px
          </span>
          <input
            type="range"
            min={24}
            max={140}
            step={2}
            value={headerH}
            onChange={(e) =>
              patch({ rent_logo_header_height_px: clampRentHeaderLogoHeight(e.target.value) })
            }
          />
        </label>
        <label className="rent-logo-studio__slider">
          <span>
            {t.headerWidth} · {headerW}px
          </span>
          <input
            type="range"
            min={80}
            max={360}
            step={4}
            value={headerW}
            onChange={(e) => {
              const next = clampRentHeaderLogoWidth(e.target.value);
              patch({
                rent_logo_header_max_width_px: next,
                rent_logo_max_width_px: next,
              });
            }}
          />
        </label>
        <label className="rent-logo-studio__slider">
          <span>
            {t.heroSize} · {heroH}px
          </span>
          <input
            type="range"
            min={40}
            max={220}
            step={2}
            value={heroH}
            onChange={(e) =>
              patch({
                rent_logo_hero_height_px: clampRentHeroLogoHeight(e.target.value),
                rent_logo_height_px: clampRentHeroLogoHeight(e.target.value),
              })
            }
          />
        </label>
        <label className="rent-logo-studio__slider">
          <span>
            {t.heroWidth} · {heroW}px
          </span>
          <input
            type="range"
            min={80}
            max={440}
            step={4}
            value={heroW}
            onChange={(e) =>
              patch({ rent_logo_hero_max_width_px: clampRentHeroLogoWidth(e.target.value) })
            }
          />
        </label>
      </section>

      <section>
        <p className="rent-logo-studio__label">{t.shape}</p>
        <PillGroup
          options={SHAPES.map((id) => ({ id, label: t[id] }))}
          value={shape === 'wide' ? 'rounded' : shape}
          onChange={applyShape}
        />
      </section>

      <section>
        <p className="rent-logo-studio__label">{t.bg}</p>
        <PillGroup
          options={[
            { id: 'none', label: t.bgNone },
            { id: 'white', label: t.bgWhite },
            { id: 'dark', label: t.bgDark },
            { id: 'glass', label: t.bgGlass },
          ]}
          value={['none', 'white', 'dark', 'glass'].includes(bgMode) ? bgMode : 'none'}
          onChange={(id) => {
            const next = { rent_logo_bg_mode: id };
            if (id !== 'none' && padding === 0) next.rent_logo_padding_px = 8;
            patch(next);
          }}
        />
      </section>

      <section>
        <p className="rent-logo-studio__label">{t.fit}</p>
        <PillGroup
          options={[
            { id: 'contain', label: t.contain },
            { id: 'cover', label: t.cover },
          ]}
          value={fit}
          onChange={(id) => patch({ rent_logo_fit: id })}
        />
        <label className="rent-logo-studio__slider">
          <span>
            {t.padding} · {padding}px
          </span>
          <input
            type="range"
            min={0}
            max={24}
            value={padding}
            onChange={(e) => patch({ rent_logo_padding_px: clampLogoPadding(e.target.value) })}
          />
        </label>
        <label className="rent-logo-studio__slider">
          <span>
            {t.zoom} · {zoom}%
          </span>
          <input
            type="range"
            min={50}
            max={300}
            step={5}
            value={zoom}
            onChange={(e) => patch({ rent_logo_zoom_pct: clampLogoZoom(e.target.value) })}
          />
        </label>
        <ToggleRow
          label={t.shadow}
          checked={shadowOn}
          onChange={(v) => patch({ rent_logo_shadow: v })}
        />
      </section>

      <section>
        <p className="rent-logo-studio__label">{t.align}</p>
        <PillGroup
          options={[
            { id: 'left', label: t.alignLeft },
            { id: 'center', label: t.alignCenter },
          ]}
          value={align}
          onChange={(id) => patch({ rent_logo_hero_align: id })}
        />
      </section>
    </div>
  );
}
