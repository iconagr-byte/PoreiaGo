/**
 * Rent customer app branding — office name + hero copy on /rent.
 * Stored on site_appearance; empty fields fall back to office legal name / defaults.
 */

import {
  clampLogoPadding,
  clampLogoRadius,
  clampLogoZoom,
  isPlatformPlaceholderLogo,
  logoBgColor,
  normalizeLogoBgColor,
  normalizeLogoBgMode,
  normalizeLogoFit,
  normalizeLogoShape,
} from '../branding/officeBrand.js';
import {
  RENT_GUEST_HERO_BENEFITS,
  RENT_GUEST_SEARCH_DEFAULTS,
  resolveRentGuestHeroBenefits,
  resolveRentGuestSearchLayout,
} from './rentGuestHero.js';

export const DEFAULT_RENT_APP_BRANDING = {
  rent_office_name: '',
  rent_brand_label: 'Poreiago Rent',
  rent_hero_title: 'Το όχημά σας, σε λίγα βήματα',
  rent_hero_copy:
    'Κράτηση, ημερολόγιο και χάρτης παραλαβής — όλα σε μία σελίδα.',
  rent_guest_hero_title: 'Ενοικίαση αυτοκινήτου',
  rent_guest_hero_title_accent: 'στον στόλο του γραφείου',
  rent_guest_hero_copy: '',
  rent_guest_hero_benefits: [...RENT_GUEST_HERO_BENEFITS],
  rent_search_show_dropoff_toggle: RENT_GUEST_SEARCH_DEFAULTS.show_dropoff_toggle,
  rent_search_show_promo: RENT_GUEST_SEARCH_DEFAULTS.show_promo,
  rent_search_submit_label: RENT_GUEST_SEARCH_DEFAULTS.submit_label,
  rent_cta_label: 'Δες οχήματα',
};

/** Names that look like empty admin placeholders — never show alone on /rent. */
const GENERIC_OFFICE_LABEL_RE =
  /^(γραφείο|office|το γραφείο|agency|ενοικιάσεις|enoikiaseis|rentals?)$/i;

/** Legacy guest copy removed from /rent hero — treat as empty if still stored. */
const OBSOLETE_RENT_GUEST_HERO_COPY =
  'Περιήγηση οχημάτων χωρίς σύνδεση — για κράτηση χρειάζεται είσοδος.';

/** Previous default accent — refresh to the new platform slogan if still stored. */
const OBSOLETE_RENT_GUEST_HERO_ACCENTS = new Set([
  '— αναζήτησε, σύγκρινε & κλείσε',
  '— αναζήτησε, σύγκρινε & κλείσε.',
  '— στόλος γραφείου · κράτηση σε λεπτά',
]);

export function isGenericRentOfficeLabel(name) {
  return !String(name || '').trim() || GENERIC_OFFICE_LABEL_RE.test(String(name).trim());
}

/** Split «Poreiago Rent» style labels into word + Rent accent. */
export function splitRentBrandLabel(label) {
  const name = String(label || '').trim() || DEFAULT_RENT_APP_BRANDING.rent_brand_label;
  const match = name.match(/^(.*)\s+(Rent)$/i);
  if (match && match[1].trim()) {
    return { primary: match[1].trim(), accent: match[2] };
  }
  return { primary: name, accent: '' };
}

/**
 * @param {object} appearance
 * @param {{ guest?: boolean }} [opts]
 */
export function resolveRentAppBranding(appearance = {}, opts = {}) {
  const guest = Boolean(opts.guest);
  const candidates = [
    appearance.rent_office_name,
    appearance.footer_brand_name,
    appearance.display_name,
  ]
    .map((v) => String(v || '').trim())
    .filter((v) => v && !isGenericRentOfficeLabel(v));

  const office = candidates[0] || DEFAULT_RENT_APP_BRANDING.rent_brand_label;

  // Prefer rent-specific logo so dual offices (buses + rent) can brand /rent alone.
  // Explicit clear must NOT fall back to the office / PoreiaGo logo.
  const logoCleared = appearance.rent_logo_cleared === true;
  const rentLogoRaw = String(appearance.rent_logo_url || '').trim();
  const officeLogoRaw = String(appearance.logo_url || '').trim();
  let rawLogo = '';
  if (rentLogoRaw && !isPlatformPlaceholderLogo(rentLogoRaw)) {
    rawLogo = rentLogoRaw;
  } else if (!logoCleared && officeLogoRaw && !isPlatformPlaceholderLogo(officeLogoRaw)) {
    rawLogo = officeLogoRaw;
  }
  const logoUrl = rawLogo;

  const title = guest
    ? String(appearance.rent_guest_hero_title || '').trim() ||
      DEFAULT_RENT_APP_BRANDING.rent_guest_hero_title
    : String(appearance.rent_hero_title || '').trim() ||
      DEFAULT_RENT_APP_BRANDING.rent_hero_title;

  let copy = guest
    ? String(appearance.rent_guest_hero_copy || '').trim()
    : String(appearance.rent_hero_copy || '').trim() ||
      DEFAULT_RENT_APP_BRANDING.rent_hero_copy;
  if (guest && copy === OBSOLETE_RENT_GUEST_HERO_COPY) copy = '';

  // Explicit empty string hides accent; missing / obsolete key keeps the default.
  const rawAccent = appearance.rent_guest_hero_title_accent;
  let titleAccent = '';
  if (guest) {
    if (rawAccent === undefined || rawAccent === null) {
      titleAccent = DEFAULT_RENT_APP_BRANDING.rent_guest_hero_title_accent;
    } else {
      const trimmed = String(rawAccent).trim();
      titleAccent = OBSOLETE_RENT_GUEST_HERO_ACCENTS.has(trimmed)
        ? DEFAULT_RENT_APP_BRANDING.rent_guest_hero_title_accent
        : trimmed;
    }
  }

  const benefits = guest
    ? resolveRentGuestHeroBenefits(appearance.rent_guest_hero_benefits)
    : [];

  const searchLayout = guest
    ? resolveRentGuestSearchLayout(appearance)
    : {
        showDropoffToggle: true,
        showPromo: true,
        submitLabel: RENT_GUEST_SEARCH_DEFAULTS.submit_label,
      };

  const cta =
    String(appearance.rent_cta_label || '').trim() ||
    DEFAULT_RENT_APP_BRANDING.rent_cta_label;

  const showName =
    appearance.rent_logo_show_name !== undefined && appearance.rent_logo_show_name !== null
      ? appearance.rent_logo_show_name !== false
      : appearance.logo_show_name !== false;

  // Defaults when unset: 64×240 (readable wordmarks). Honor any explicit slider value —
  // never force ≥ thresholds (that made max-width=160 appear stuck at 240 in the studio).
  const rawHeight = appearance.rent_logo_height_px ?? appearance.logo_height_px;
  const rawMaxW = appearance.rent_logo_max_width_px;
  const logoHeightPx = clampRentHeroLogoHeight(
    rawHeight == null || rawHeight === '' ? 64 : rawHeight,
  );
  const logoMaxWidthPx = clampRentHeaderLogoWidth(
    rawMaxW == null || rawMaxW === '' ? 240 : rawMaxW,
  );
  const logoHeaderMaxWidthPx = clampRentHeaderLogoWidth(
    appearance.rent_logo_header_max_width_px ??
      (rawMaxW == null || rawMaxW === '' ? 240 : rawMaxW),
  );
  const logoHeroMaxWidthPx = clampRentHeroLogoWidth(
    appearance.rent_logo_hero_max_width_px ??
      (rawMaxW == null || rawMaxW === '' ? 280 : rawMaxW),
  );
  const logoRadiusPx = clampLogoRadius(
    appearance.rent_logo_radius_px ?? appearance.logo_radius_px ?? 0,
  );
  const logoPaddingPx = clampLogoPadding(
    appearance.rent_logo_padding_px ?? appearance.logo_padding_px ?? 0,
  );
  const logoBgMode = normalizeLogoBgMode(
    appearance.rent_logo_bg_mode ?? appearance.logo_bg_mode ?? 'none',
  );
  const logoBgColor = normalizeLogoBgColor(
    appearance.rent_logo_bg_color ?? appearance.logo_bg_color,
  );
  const logoShadow =
    appearance.rent_logo_shadow === true ||
    (appearance.rent_logo_shadow == null && appearance.logo_shadow === true);
  const logoZoomPct = clampLogoZoom(
    appearance.rent_logo_zoom_pct ?? appearance.logo_zoom_pct ?? 100,
  );
  const logoShape = normalizeLogoShape(appearance.rent_logo_shape ?? appearance.logo_shape);
  const logoFit = normalizeLogoFit(appearance.rent_logo_fit ?? appearance.logo_fit);
  const headerCompact = appearance.rent_header_compact === true;
  const rentTagline = String(appearance.rent_logo_tagline || '').trim();
  const brandSubtitle = rentTagline || String(appearance.logo_tagline || '').trim();
  const showLogoInHeader = appearance.rent_logo_show_in_header !== false;
  const showLogoInHero = appearance.rent_logo_show_in_hero !== false;
  const logoHeaderHeightPx = clampRentHeaderLogoHeight(
    appearance.rent_logo_header_height_px ?? rawHeight ?? 64,
  );
  const logoHeroHeightPx = clampRentHeroLogoHeight(
    appearance.rent_logo_hero_height_px ?? rawHeight ?? 64,
  );
  const heroAlign =
    String(appearance.rent_logo_hero_align || 'left').trim().toLowerCase() === 'center'
      ? 'center'
      : 'left';
  return {
    officeName: office,
    brandLabel: office,
    logoUrl,
    logoCleared,
    showName,
    showLogoInHeader,
    showLogoInHero,
    hideFallbackBadge: logoCleared,
    logoHeightPx,
    logoHeaderHeightPx,
    logoHeroHeightPx,
    logoMaxWidthPx,
    logoHeaderMaxWidthPx,
    logoHeroMaxWidthPx,
    logoRadiusPx,
    logoPaddingPx,
    logoBgMode,
    logoBgColor,
    logoShadow,
    logoZoomPct,
    logoShape,
    logoFit,
    headerCompact,
    heroAlign,
    brandSubtitle,
    title,
    titleAccent,
    copy,
    benefits,
    searchLayout,
    ctaLabel: cta,
    isCustomized: Boolean(
      String(appearance.rent_office_name || '').trim() ||
        String(appearance.rent_logo_url || '').trim() ||
        String(appearance.rent_hero_title || '').trim() ||
        String(appearance.rent_hero_copy || '').trim(),
    ),
  };
}

/**
 * CSS custom properties for RentBrandMark logo wrap (size + style).
 * @param {ReturnType<typeof resolveRentAppBranding> | object} branding
 */
export function rentBrandMarkStyleVars(branding = {}) {
  const surface = branding.logoSurface === 'header' ? 'header' : 'hero';
  const height =
    surface === 'header'
      ? clampRentHeaderLogoHeight(branding.logoHeightPx ?? branding.rent_logo_header_height_px ?? 64)
      : clampRentHeroLogoHeight(branding.logoHeightPx ?? branding.rent_logo_hero_height_px ?? 64);
  const maxWidth =
    surface === 'header'
      ? clampRentHeaderLogoWidth(
          branding.logoMaxWidthPx ?? branding.rent_logo_header_max_width_px ?? 240,
        )
      : clampRentHeroLogoWidth(
          branding.logoMaxWidthPx ?? branding.rent_logo_hero_max_width_px ?? 280,
        );
  const shape = normalizeLogoShape(branding.logoShape ?? branding.rent_logo_shape);
  let radius = clampLogoRadius(branding.logoRadiusPx ?? branding.rent_logo_radius_px ?? 0);
  let padding = clampLogoPadding(
    branding.logoPaddingPx ?? branding.rent_logo_padding_px ?? 0,
  );
  let bgMode = normalizeLogoBgMode(branding.logoBgMode ?? branding.rent_logo_bg_mode ?? 'none');
  if (shape === 'frameless') {
    radius = 0;
    padding = 0;
    bgMode = 'none';
  }
  if (shape === 'rounded' && radius === 0) radius = 16;
  if (shape === 'circle' || shape === 'pill') radius = 999;
  const squareish = shape === 'square' || shape === 'circle';
  const shadow =
    shape !== 'frameless' &&
    (branding.logoShadow === true || branding.rent_logo_shadow === true);
  const zoom = clampLogoZoom(branding.logoZoomPct ?? branding.rent_logo_zoom_pct ?? 100) / 100;
  const fit = normalizeLogoFit(branding.logoFit ?? branding.rent_logo_fit);
  const custom = branding.logoBgColor ?? branding.rent_logo_bg_color;
  const heightCap = surface === 'header' ? 140 : 220;
  const widthCap = surface === 'header' ? 360 : 440;
  const maxHeightCap =
    branding.maxHeightPx != null && branding.maxHeightPx !== ''
      ? Math.max(24, Math.round(Number(branding.maxHeightPx) || heightCap))
      : null;
  // Height / width sliders own the plate size. Zoom scales the image inside
  // that plate so transparent PNG margins can be cropped without fighting XXL.
  let renderedHeight = Math.min(heightCap, Math.max(24, Math.round(height)));
  if (maxHeightCap != null) renderedHeight = Math.min(renderedHeight, maxHeightCap);
  const renderedMaxW = squareish
    ? renderedHeight
    : Math.min(widthCap, Math.max(80, Math.round(maxWidth)));
  // Omit --rent-logo-bg when "none" so CSS fallbacks (e.g. soft plate on dark headers) work.
  const vars = {
    ['--rent-logo-h']: `${renderedHeight}px`,
    ['--rent-logo-max-w']: `${renderedMaxW}px`,
    ['--rent-logo-w']: squareish ? `${renderedHeight}px` : 'auto',
    ['--rent-logo-radius']: `${radius}px`,
    ['--rent-logo-pad']: `${padding}px`,
    ['--rent-logo-shadow']: shadow ? '0 4px 14px rgba(15, 23, 42, 0.14)' : 'none',
    ['--rent-logo-bg-mode']: bgMode,
    ['--rent-logo-fit']: fit,
    ['--rent-logo-zoom']: String(zoom),
  };
  if (bgMode !== 'none') {
    vars['--rent-logo-bg'] = logoBgColor(bgMode, custom);
  }
  if (bgMode === 'glass') {
    vars['--rent-logo-glass'] = '1';
  }
  return vars;
}

export function clampRentHeaderLogoHeight(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 40;
  return Math.max(24, Math.min(140, Math.round(n)));
}

export function clampRentHeroLogoHeight(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 64;
  return Math.max(40, Math.min(220, Math.round(n)));
}

export function clampRentHeaderLogoWidth(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 240;
  return Math.max(80, Math.min(360, Math.round(n)));
}

export function clampRentHeroLogoWidth(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 280;
  return Math.max(80, Math.min(440, Math.round(n)));
}

export const RENT_LOGO_STUDIO_RESET = {
  rent_logo_show_name: true,
  rent_logo_show_in_header: true,
  rent_logo_show_in_hero: true,
  rent_logo_height_px: 64,
  rent_logo_header_height_px: 48,
  rent_logo_hero_height_px: 64,
  rent_logo_max_width_px: 240,
  rent_logo_header_max_width_px: 240,
  rent_logo_hero_max_width_px: 280,
  rent_logo_radius_px: 0,
  rent_logo_padding_px: 0,
  rent_logo_bg_mode: 'none',
  rent_logo_bg_color: '#ffffff',
  rent_logo_shadow: false,
  rent_logo_zoom_pct: 100,
  rent_logo_shape: 'wide',
  rent_logo_fit: 'contain',
  rent_logo_hero_align: 'left',
  rent_header_compact: false,
};

export function rentBrandMarkProps(branding = {}) {
  return {
    label: branding.brandLabel,
    logoUrl: branding.logoUrl,
    showName: branding.showName,
    showLogo: branding.showLogoInHeader !== false,
    hideFallbackBadge: branding.hideFallbackBadge === true || branding.logoCleared === true,
    subtitle: branding.brandSubtitle,
    logoHeightPx: branding.logoHeaderHeightPx ?? branding.logoHeightPx,
    logoMaxWidthPx: branding.logoHeaderMaxWidthPx ?? branding.logoMaxWidthPx,
    logoSurface: 'header',
    logoRadiusPx: branding.logoRadiusPx,
    logoPaddingPx: branding.logoPaddingPx,
    logoBgMode: branding.logoBgMode,
    logoBgColor: branding.logoBgColor,
    logoShadow: branding.logoShadow,
    logoZoomPct: branding.logoZoomPct,
    logoShape: branding.logoShape,
    logoFit: branding.logoFit,
    compact: branding.headerCompact,
  };
}
