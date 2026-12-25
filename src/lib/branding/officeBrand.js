/** Shared office brand helpers for storefront header/footer. */

const PLATFORM_BRAND_RE = /^(aerostride|poreiago)$/i;
const PLATFORM_COPY_RE = /aerostride|poreiago/i;
/**
 * Only strip legacy PoreiaGo / AeroStride brand assets.
 * Do NOT treat `/api/site/assets/logo` as a placeholder — that is the real
 * uploaded office logo URL from the site-appearance upload API.
 */
const PLATFORM_LOGO_RE = /poreiago|aerostride/i;

const LOGO_BG_MODES = new Set(['none', 'white', 'soft', 'dark', 'custom', 'glass']);
const LOGO_SHAPES = new Set(['wide', 'square', 'circle', 'frameless', 'rounded', 'pill']);
const LOGO_FITS = new Set(['contain', 'cover']);
const HEX_COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export const LOGO_STUDIO_DEFAULTS = {
  logo_height_px: 40,
  logo_max_width_px: 180,
  logo_radius_px: 0,
  logo_padding_px: 0,
  logo_bg_mode: 'none',
  logo_bg_color: '#ffffff',
  logo_shadow: false,
  logo_show_name: true,
  logo_zoom_pct: 100,
  logo_shape: 'wide',
  logo_fit: 'contain',
  logo_tagline: '',
};

export function isPlatformPlaceholderBrand(name) {
  return !name || PLATFORM_BRAND_RE.test(String(name).trim());
}

export function isPlatformPlaceholderCopyright(text) {
  return !text || PLATFORM_COPY_RE.test(String(text));
}

export function isPlatformPlaceholderLogo(url) {
  const value = String(url || '').trim();
  if (!value) return true;
  // Tenant uploads (data URLs, absolute CDN, /api/site/assets/…, office-assets) are valid.
  if (value.startsWith('data:image/')) return false;
  if (value.startsWith('/api/site/assets/')) return false;
  if (value.startsWith('/api/site/office-assets/')) return false;
  return PLATFORM_LOGO_RE.test(value);
}

/** Prefer office logo + custom footer name; never show AeroStride/PoreiaGo leftovers. */
export function resolveOfficeBrand(siteAppearance = {}) {
  const rawLogo = siteAppearance.logo_url || '';
  const logoUrl = isPlatformPlaceholderLogo(rawLogo) ? '' : rawLogo;
  const rawName = (
    siteAppearance.footer_brand_name ||
    siteAppearance.rent_office_name ||
    siteAppearance.display_name ||
    ''
  ).trim();
  const name =
    isPlatformPlaceholderBrand(rawName) || rawName === 'Γραφείο' ? '' : rawName;
  const rawCopy = (siteAppearance.footer_copyright || '').trim();
  const year = new Date().getFullYear();
  const copyright = isPlatformPlaceholderCopyright(rawCopy)
    ? name
      ? `© ${year} ${name}`
      : ''
    : rawCopy;
  const tagline = String(siteAppearance.logo_tagline || '').trim();

  return {
    logoUrl,
    name: name || '',
    displayName: name,
    copyright,
    tagline,
    hasLogo: Boolean(logoUrl),
    heightPx: clampLogoHeight(siteAppearance.logo_height_px),
    maxWidthPx: clampLogoMaxWidth(siteAppearance.logo_max_width_px),
    radiusPx: clampLogoRadius(siteAppearance.logo_radius_px),
    paddingPx: clampLogoPadding(siteAppearance.logo_padding_px),
    bgMode: normalizeLogoBgMode(siteAppearance.logo_bg_mode),
    bgColor: normalizeLogoBgColor(siteAppearance.logo_bg_color),
    shadow: siteAppearance.logo_shadow === true,
    zoomPct: clampLogoZoom(siteAppearance.logo_zoom_pct),
    shape: normalizeLogoShape(siteAppearance.logo_shape),
    fit: normalizeLogoFit(siteAppearance.logo_fit),
    // Default ON when a real office name exists — brand must be visible in the header.
    showName: siteAppearance.logo_show_name !== false && Boolean(name),
  };
}

export function clampLogoHeight(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 40;
  return Math.max(20, Math.min(120, Math.round(n)));
}

export function clampLogoMaxWidth(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 180;
  return Math.max(60, Math.min(400, Math.round(n)));
}

export function clampLogoRadius(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(48, Math.round(n)));
}

export function clampLogoPadding(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(24, Math.round(n)));
}

export function clampLogoZoom(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 100;
  return Math.max(80, Math.min(180, Math.round(n)));
}

export function normalizeLogoBgMode(value) {
  const mode = String(value || 'none').trim().toLowerCase();
  return LOGO_BG_MODES.has(mode) ? mode : 'none';
}

export function normalizeLogoShape(value) {
  const shape = String(value || 'wide').trim().toLowerCase();
  return LOGO_SHAPES.has(shape) ? shape : 'wide';
}

export function normalizeLogoFit(value) {
  const fit = String(value || 'contain').trim().toLowerCase();
  return LOGO_FITS.has(fit) ? fit : 'contain';
}

export function normalizeLogoBgColor(value) {
  const raw = String(value || '').trim();
  if (!HEX_COLOR_RE.test(raw)) return '#ffffff';
  if (raw.length === 4) {
    const [, r, g, b] = raw;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return raw.toLowerCase();
}

export function logoBgColor(mode, customColor) {
  switch (normalizeLogoBgMode(mode)) {
    case 'white':
      return '#ffffff';
    case 'soft':
      return 'rgba(15, 23, 42, 0.06)';
    case 'dark':
      return 'rgba(15, 23, 42, 0.92)';
    case 'custom':
      return normalizeLogoBgColor(customColor);
    case 'glass':
      return 'rgba(255, 255, 255, 0.22)';
    default:
      return 'transparent';
  }
}

/** Caps for phone / Capacitor top bars (website header sizes are often 48–96px). */
export const NATIVE_LOGO_MAX_HEIGHT_PX = 36;
export const NATIVE_LOGO_MAX_WIDTH_PX = 140;

function resolveLogoBox(siteAppearance = {}, opts = {}) {
  const compact = opts.compact === true;
  const shape = normalizeLogoShape(siteAppearance.logo_shape);
  let radius = clampLogoRadius(siteAppearance.logo_radius_px);
  let padding = clampLogoPadding(siteAppearance.logo_padding_px);
  let height = clampLogoHeight(opts.heightPx ?? siteAppearance.logo_height_px);
  let maxWidth = clampLogoMaxWidth(opts.maxWidthPx ?? siteAppearance.logo_max_width_px);
  if (opts.maxHeightPx != null) {
    height = Math.min(height, clampLogoHeight(opts.maxHeightPx));
  }
  const zoom = clampLogoZoom(siteAppearance.logo_zoom_pct) / 100;
  const fit = normalizeLogoFit(siteAppearance.logo_fit);
  // Contain + zoom enlarges the plate so tight logos grow instead of being cropped.
  // Cover keeps the plate and scales/crops inside it (whitespace trim).
  if (fit === 'contain' && zoom !== 1) {
    height = Math.min(168, Math.max(20, Math.round(height * zoom)));
    maxWidth = Math.min(400, Math.max(60, Math.round(maxWidth * zoom)));
  }
  if (opts.maxHeightPx != null) {
    height = Math.min(height, Math.max(20, Math.round(Number(opts.maxHeightPx) || height)));
  }
  if (opts.maxWidthPx != null) {
    maxWidth = Math.min(maxWidth, Math.max(60, Math.round(Number(opts.maxWidthPx) || maxWidth)));
  }
  if (compact) {
    height = Math.min(height, NATIVE_LOGO_MAX_HEIGHT_PX);
    maxWidth = Math.min(maxWidth, NATIVE_LOGO_MAX_WIDTH_PX);
    padding = Math.min(padding, 2);
  }
  if (shape === 'frameless') {
    padding = 0;
    radius = 0;
  }
  if (shape === 'rounded' && radius === 0) {
    radius = 16;
  }
  if (shape === 'circle' || shape === 'pill') {
    radius = 999;
  }
  const squareish = shape === 'square' || shape === 'circle';
  const width = squareish ? height : undefined;
  if (squareish) maxWidth = height;
  const bgMode = shape === 'frameless' ? 'none' : normalizeLogoBgMode(siteAppearance.logo_bg_mode);
  const shadow = siteAppearance.logo_shadow === true && !compact && shape !== 'frameless';
  return {
    compact,
    shape,
    radius,
    padding,
    height,
    maxWidth,
    width,
    bgMode,
    bg: bgMode === 'none' ? 'transparent' : logoBgColor(bgMode, siteAppearance.logo_bg_color),
    shadow,
    fit,
    zoom: fit === 'cover' ? zoom : 1,
  };
}

/**
 * Frame styles for the logo plate (size, shape, background, clip).
 * @param {object} siteAppearance
 * @param {{ compact?: boolean, heightPx?: number, maxWidthPx?: number, maxHeightPx?: number }} [opts]
 */
export function officeLogoFrameStyle(siteAppearance = {}, opts = {}) {
  const box = resolveLogoBox(siteAppearance, opts);
  return {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    overflow: 'hidden',
    boxSizing: 'border-box',
    height: `${box.height}px`,
    width: box.width != null ? `${box.width}px` : 'auto',
    maxWidth: `${box.maxWidth}px`,
    maxHeight: box.compact ? `${NATIVE_LOGO_MAX_HEIGHT_PX}px` : undefined,
    padding: box.padding ? `${box.padding}px` : undefined,
    borderRadius: `${Math.min(box.radius, box.compact ? 8 : box.radius)}px`,
    background: box.bgMode === 'none' ? undefined : box.bg,
    boxShadow: box.shadow ? '0 4px 14px rgba(15, 23, 42, 0.14)' : undefined,
  };
}

/**
 * Inner image styles (fit + zoom). Frame handles size / clip.
 */
export function officeLogoImgStyle(siteAppearance = {}, opts = {}) {
  const box = resolveLogoBox(siteAppearance, opts);
  const squareish = box.shape === 'square' || box.shape === 'circle';
  return {
    display: 'block',
    height: squareish ? '100%' : `${Math.max(12, box.height - box.padding * 2)}px`,
    width: squareish ? '100%' : 'auto',
    maxWidth: '100%',
    maxHeight: '100%',
    objectFit: box.fit,
    transform: box.zoom === 1 ? undefined : `scale(${box.zoom})`,
    transformOrigin: 'center center',
  };
}

/**
 * Inline styles for office logo images (header / footer / admin).
 * Kept for callers that still style a bare <img>. Prefer OfficeLogoMark.
 * @param {object} siteAppearance
 * @param {{ compact?: boolean }} [opts] — compact: mobile / native topbar (smaller + tighter).
 */
export function officeLogoImageStyle(siteAppearance = {}, opts = {}) {
  const frame = officeLogoFrameStyle(siteAppearance, opts);
  const img = officeLogoImgStyle(siteAppearance, opts);
  return {
    ...img,
    height: frame.height,
    width: frame.width === 'auto' ? 'auto' : frame.width,
    maxWidth: frame.maxWidth,
    maxHeight: frame.maxHeight,
    borderRadius: frame.borderRadius,
    padding: frame.padding,
    background: frame.background,
    boxShadow: frame.boxShadow,
    objectFit: img.objectFit,
  };
}

/** Defaults applied by «Επαναφορά προεπιλογών» — keeps uploaded logo + names. */
export function logoStudioResetPatch() {
  return {
    ...LOGO_STUDIO_DEFAULTS,
    rent_logo_height_px: 64,
    rent_logo_max_width_px: 240,
    rent_logo_radius_px: 0,
    rent_logo_padding_px: 0,
    rent_logo_bg_mode: 'none',
    rent_logo_bg_color: '#ffffff',
    rent_logo_shadow: false,
    rent_logo_show_name: true,
    rent_logo_zoom_pct: 100,
    rent_logo_shape: 'wide',
    rent_logo_fit: 'contain',
  };
}

/** Map office studio fields onto rent_* so Sidebar / Storefront / Rent stay in sync. */
export function officeLogoPatchToRent(patch = {}) {
  const next = {};
  const map = {
    logo_height_px: 'rent_logo_height_px',
    logo_max_width_px: 'rent_logo_max_width_px',
    logo_radius_px: 'rent_logo_radius_px',
    logo_padding_px: 'rent_logo_padding_px',
    logo_bg_mode: 'rent_logo_bg_mode',
    logo_bg_color: 'rent_logo_bg_color',
    logo_shadow: 'rent_logo_shadow',
    logo_show_name: 'rent_logo_show_name',
    logo_zoom_pct: 'rent_logo_zoom_pct',
    logo_shape: 'rent_logo_shape',
    logo_fit: 'rent_logo_fit',
  };
  for (const [from, to] of Object.entries(map)) {
    if (Object.prototype.hasOwnProperty.call(patch, from)) next[to] = patch[from];
  }
  return next;
}

/** Strip legacy platform defaults from appearance payloads. */
export function scrubSiteAppearancePlaceholders(data = {}) {
  const next = { ...data };
  if (isPlatformPlaceholderBrand(next.footer_brand_name)) {
    next.footer_brand_name = '';
  }
  if (isPlatformPlaceholderCopyright(next.footer_copyright)) {
    next.footer_copyright = '';
  }
  if (isPlatformPlaceholderLogo(next.logo_url)) {
    next.logo_url = '';
  }
  return next;
}
