/**
 * /rent full-page themes.
 * Light Studio is the default primary theme. Graphite Drive is the second
 * catalog theme and uses its own isolated storefront layout.
 */

export const RENT_THEME_CATEGORIES = [
  { id: 'all', label: 'Όλα', icon: 'apps' },
  { id: 'premium', label: 'Premium', icon: 'diamond' },
  { id: 'minimal', label: 'Minimal', icon: 'crop_free' },
  { id: 'bold', label: 'Έντονα', icon: 'bolt' },
  { id: 'corporate', label: 'Corporate', icon: 'business_center' },
  { id: 'coastal', label: 'Παράκτια', icon: 'waves' },
];

/** Valid rent hero presentation modes (CSS data-rent-hero). */
export const RENT_HERO_STYLES = [
  'coastal',
  'cinematic',
  'compare',
  'peer',
  'corporate',
  'soft_luxe',
  'metro',
  'island',
  'night',
  'glass',
  'sport',
  'family',
  'editorial',
  'airport',
  'ev',
  'desert',
  'alpine',
  'yacht',
  'deal',
  'classic',
];

/** Header chrome modes for .rent-topbar (data-rent-header). */
export const RENT_HEADER_STYLES = ['glass', 'solid', 'dark', 'brand', 'ink', 'soft'];

/** Curated hero photos — Unsplash or local path. */
export function rentHeroPhoto(idOrPath) {
  const raw = String(idOrPath || '').trim();
  if (!raw) return '/images/rent-hero-coastal-v2.jpg';
  // Never show the Achillio bus demo on Rent surfaces.
  const lower = raw.toLowerCase();
  if (lower.includes('hero-bus-achillio') || lower.includes('achillio')) {
    return '/images/rent-hero-coastal-v2.jpg';
  }
  if (raw.startsWith('/') || raw.startsWith('http')) return raw;
  return `https://images.unsplash.com/photo-${raw}?auto=format&fit=crop&w=2000&q=85`;
}

export function normalizeRentHeaderStyle(value) {
  const mode = String(value || '').trim().toLowerCase();
  return RENT_HEADER_STYLES.includes(mode) ? mode : 'glass';
}

/**
 * Distinct hero compositions — one original Poreia layout per theme.
 * Inspired by common rental UX patterns (promo+card, strip, dock, etc.)
 * without copying any brand’s assets, copy, or exact chrome.
 */
export const RENT_HERO_LAYOUTS = [
  'strip',
  'cinematic',
  'split_card',
  'side_search',
  'stacked_panel',
  'luxe_veil',
  'compact_bar',
  'island_float',
  'bottom_dock',
  'glass_center',
  'asymmetric',
  'trust_stack',
  'editorial',
  'ticket_board',
  'soft_orb',
  'wide_horizon',
  'frost_panel',
  'deck_tiers',
  'deal_banner',
  'showroom',
];

export function normalizeRentHeroLayout(value) {
  const mode = String(value || '').trim().toLowerCase();
  return RENT_HERO_LAYOUTS.includes(mode) ? mode : 'strip';
}

/** Exactly one unique layout per hero style / theme. */
const HERO_LAYOUT_BY_STYLE = {
  coastal: 'strip',
  cinematic: 'cinematic',
  compare: 'split_card',
  peer: 'side_search',
  corporate: 'stacked_panel',
  soft_luxe: 'luxe_veil',
  metro: 'compact_bar',
  island: 'island_float',
  night: 'bottom_dock',
  glass: 'glass_center',
  sport: 'asymmetric',
  family: 'trust_stack',
  editorial: 'editorial',
  airport: 'ticket_board',
  ev: 'soft_orb',
  desert: 'wide_horizon',
  alpine: 'frost_panel',
  yacht: 'deck_tiers',
  deal: 'deal_banner',
  classic: 'showroom',
};

/** Retired /rent theme ids that must resolve to Light Studio. */
export const LEGACY_RENT_THEME_IDS = [
  'aegean_coast',
  'discover_compare',
  'enterprise_trust',
  'quiet_luxe',
  'sixt_cinematic',
  'cupertino_soft',
];

const LEGACY_RENT_ACCENTS = new Set([
  '#0a7a6c',
  '#2563eb',
  '#15803d',
  '#a8a29e',
  '#f97316',
  '#0071e3',
]);
const LEGACY_RENT_SECONDARIES = new Set([
  '#0b3d4a',
  '#1e3a8a',
  '#14532d',
  '#44403c',
  '#7c2d12',
  '#1d1d1f',
]);
const LEGACY_RENT_SURFACES = new Set([
  '#f0fdfa',
  '#eff6ff',
  '#f0fdf4',
  '#fafaf9',
  '#fff7ed',
  '#f5f5f7',
]);

/**
 * Full-page /rent themes. Keep this as an array so a 2nd, 3rd, … theme
 * can be added later without rewriting gallery or resolve helpers.
 */
export const RENT_THEMES = [
  {
    id: 'light_studio',
    name: 'Light Studio',
    nameEl: 'Light Studio',
    description:
      'Κλειδωμένο κύριο θέμα /rent: φωτεινό studio canvas, charcoal γράμματα και καθαρή διάταξη κράτησης.',
    mood: 'Φωτεινό · καθαρό',
    badge: 'Κύριο',
    category: 'minimal',
    tags: ['Light', 'Studio', 'Minimal'],
    layoutLabel: 'Light Studio',
    palette: { primary: '#111315', secondary: '#111315', hero: '#f4f4f4', surface: '#f4f4f4' },
    rent_hero_style: 'coastal',
    hero_layout: 'strip',
    rent_fleet_layout_template: 'rent_grid_three',
    rent_fleet_card_template: 'rent_premium',
    rent_header_compact: false,
    hero_image_url: '/images/rent-hero-coastal-v2.jpg',
    header_style: 'glass',
  },
  {
    id: 'graphite_drive',
    name: 'Graphite Drive',
    nameEl: 'Graphite Drive',
    description:
      'Μεσαίο-σκούρο graphite και slate με λευκές επιφάνειες: λευκό header, sticky slate μπάρα αναζήτησης, mega-menu στόλου και κάρτες οχημάτων.',
    mood: 'Graphite · λευκό',
    badge: 'Νέο',
    category: 'bold',
    tags: ['Graphite', 'Drive', 'Bold', 'Rental'],
    layoutLabel: 'Graphite Drive',
    palette: { primary: '#2b303b', secondary: '#232730', hero: '#252a34', surface: '#f5f6f8' },
    rent_hero_style: 'cinematic',
    hero_layout: 'cinematic',
    rent_fleet_layout_template: 'rent_grid_three',
    rent_fleet_card_template: 'rent_premium',
    rent_header_compact: false,
    hero_image_url: '/images/rent-hero-coastal-road-4k.jpg',
    header_style: 'solid',
  },
];

export const DEFAULT_RENT_THEME_ID = 'light_studio';

export const RENT_FLEET_LAYOUTS = ['rent_grid_three', 'rent_grid_two', 'rent_list', 'rent_featured'];

export const RENT_FLEET_CARDS = ['rent_premium', 'rent_soft', 'rent_overlay', 'rent_compact', 'rent_spec'];

export function isRentThemeCatalogLocked() {
  return RENT_THEMES.length <= 1;
}

export function getRentThemeById(id) {
  const key = String(id || '').trim();
  const resolvedKey = key === 'yellow_drive' ? 'graphite_drive' : key;
  const found = resolvedKey ? RENT_THEMES.find((t) => t.id === resolvedKey) : null;
  if (found) return found;
  return RENT_THEMES.find((t) => t.id === DEFAULT_RENT_THEME_ID) || RENT_THEMES[0];
}

export function normalizeRentFleetLayout(value) {
  const mode = String(value || '').trim().toLowerCase();
  if (mode === 'rent_scroll') return 'rent_grid_three';
  return RENT_FLEET_LAYOUTS.includes(mode) ? mode : 'rent_grid_three';
}

export function normalizeRentFleetCard(value) {
  const mode = String(value || '').trim().toLowerCase();
  return RENT_FLEET_CARDS.includes(mode) ? mode : 'rent_premium';
}

/** Retired catalog ids fall back to Light Studio and must not keep leftover card chrome. */
export function isLeftoverLegacyRentThemeId(value) {
  const raw = String(value || '').trim();
  if (!raw || raw === DEFAULT_RENT_THEME_ID || raw === 'yellow_drive') return false;
  return getRentThemeById(raw).id === DEFAULT_RENT_THEME_ID && raw !== DEFAULT_RENT_THEME_ID;
}

/**
 * Page Studio preview: leftover theme ids still map to Light Studio, but a
 * live card-style pick must paint immediately instead of being forced premium.
 */
export function resolveRentPreviewTheme(appearance = {}) {
  if (!isLeftoverLegacyRentThemeId(appearance.rent_theme_id)) {
    return resolveRentTheme(appearance);
  }
  return resolveRentTheme({
    ...appearance,
    rent_theme_id: DEFAULT_RENT_THEME_ID,
  });
}

export function normalizeRentHeroStyle(value) {
  const mode = String(value || '').trim().toLowerCase();
  return RENT_HERO_STYLES.includes(mode) ? mode : 'coastal';
}

/**
 * Theme → site_appearance patch.
 * @param {{ includeColors?: boolean }} options
 */
export function rentThemeToAppearancePatch(theme, { includeColors = false } = {}) {
  const t = theme || getRentThemeById(DEFAULT_RENT_THEME_ID);
  const patch = {
    rent_theme_id: t.id,
    rent_hero_style: normalizeRentHeroStyle(t.rent_hero_style),
    rent_hero_layout:
      t.hero_layout ||
      HERO_LAYOUT_BY_STYLE[normalizeRentHeroStyle(t.rent_hero_style)] ||
      'strip',
    rent_fleet_layout_template: normalizeRentFleetLayout(t.rent_fleet_layout_template),
    rent_fleet_card_template: t.rent_fleet_card_template || 'rent_premium',
    rent_header_compact: t.rent_header_compact === true,
    rent_hero_image_url: rentHeroPhoto(t.hero_image_url),
    rent_header_style: normalizeRentHeaderStyle(t.header_style),
  };
  if (includeColors && t.palette) {
    patch.rent_accent_color = t.palette.primary;
    patch.rent_secondary_color = t.palette.secondary;
    patch.rent_surface_color = t.palette.surface;
  }
  return patch;
}

export function filterRentThemes({ category = 'all', query = '' } = {}) {
  const q = query.trim().toLowerCase();
  return RENT_THEMES.filter((t) => {
    if (category !== 'all' && t.category !== category) return false;
    if (!q) return true;
    const hay = [t.name, t.nameEl, t.description, t.mood, t.layoutLabel, ...(t.tags || [])]
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  });
}

function normalizeHex(value, fallback) {
  const raw = String(value || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toLowerCase();
  if (/^[0-9a-fA-F]{6}$/.test(raw)) return `#${raw.toLowerCase()}`;
  return fallback;
}

function hexToRgba(hex, alpha) {
  const h = normalizeHex(hex, '#111315').slice(1);
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Page/fleet fills must stay light — never a black slab. */
function ensureLightSurface(hex, fallback = '#f4f4f4') {
  const color = normalizeHex(hex, fallback);
  const lumaOf = (value) => {
    const h = value.slice(1);
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return 0.299 * r + 0.587 * g + 0.114 * b;
  };
  if (lumaOf(color) >= 180) return color;
  const fb = normalizeHex(fallback, '#f4f4f4');
  return lumaOf(fb) >= 180 ? fb : '#f4f4f4';
}

function lockedLightStudioColor(stored, fallback, legacySet) {
  const hex = normalizeHex(stored, '');
  if (!hex || legacySet.has(hex)) return fallback;
  return hex;
}

function themeHeroLayout(theme) {
  return (
    theme.hero_layout ||
    HERO_LAYOUT_BY_STYLE[normalizeRentHeroStyle(theme.rent_hero_style)] ||
    'strip'
  );
}

/** Resolve active rent theme + colors from site appearance. */
export function resolveRentTheme(appearance = {}) {
  const theme = getRentThemeById(appearance.rent_theme_id || DEFAULT_RENT_THEME_ID);
  // Light Studio composition stays locked even after a second catalog theme exists,
  // so leftover appearance fields cannot change a single pixel of the default theme.
  const lockComposition = theme.id === DEFAULT_RENT_THEME_ID;
  const accent = lockComposition
    ? lockedLightStudioColor(appearance.rent_accent_color, theme.palette.primary, LEGACY_RENT_ACCENTS)
    : normalizeHex(appearance.rent_accent_color || theme.palette.primary, theme.palette.primary);
  const secondary = lockComposition
    ? lockedLightStudioColor(
        appearance.rent_secondary_color,
        theme.palette.secondary,
        LEGACY_RENT_SECONDARIES,
      )
    : normalizeHex(
        appearance.rent_secondary_color || theme.palette.secondary,
        theme.palette.secondary,
      );
  const surface = ensureLightSurface(
    lockComposition
      ? lockedLightStudioColor(
          appearance.rent_surface_color,
          theme.palette.surface,
          LEGACY_RENT_SURFACES,
        )
      : appearance.rent_surface_color || theme.palette.surface,
    theme.palette.surface,
  );
  const heroImageUrl = rentHeroPhoto(
    appearance.rent_hero_image_url || theme.hero_image_url || '/images/rent-hero-coastal-v2.jpg',
  );
  const headerStyle = lockComposition
    ? normalizeRentHeaderStyle(theme.header_style || 'glass')
    : normalizeRentHeaderStyle(appearance.rent_header_style || theme.header_style || 'glass');
  const heroStyle = lockComposition
    ? normalizeRentHeroStyle(theme.rent_hero_style)
    : normalizeRentHeroStyle(appearance.rent_hero_style || theme.rent_hero_style);
  const heroLayout = lockComposition
    ? normalizeRentHeroLayout(themeHeroLayout(theme))
    : normalizeRentHeroLayout(
        appearance.rent_hero_layout ||
          theme.hero_layout ||
          HERO_LAYOUT_BY_STYLE[normalizeRentHeroStyle(appearance.rent_hero_style || theme.rent_hero_style)],
      );
  return {
    theme,
    themeId: theme.id,
    heroStyle,
    heroLayout,
    heroImageUrl,
    headerStyle,
    fleetLayout: lockComposition
      ? normalizeRentFleetLayout(theme.rent_fleet_layout_template)
      : normalizeRentFleetLayout(
          appearance.rent_fleet_layout_template || theme.rent_fleet_layout_template,
        ),
    fleetCard: isLeftoverLegacyRentThemeId(appearance.rent_theme_id)
      ? 'rent_premium'
      : normalizeRentFleetCard(
          appearance.rent_fleet_card_template || theme.rent_fleet_card_template,
        ),
    headerCompact: lockComposition
      ? theme.rent_header_compact === true
      : appearance.rent_header_compact !== undefined && appearance.rent_header_compact !== null
        ? appearance.rent_header_compact === true
        : theme.rent_header_compact === true,
    accent,
    secondary,
    surface,
  };
}

/** CSS custom properties for .rent-app theming. */
export function rentThemeStyleVars(appearance = {}) {
  const resolved = resolveRentTheme(appearance);
  const { accent, secondary, surface } = resolved;
  return {
    ['--rent-teal']: accent,
    ['--rent-deep']: secondary,
    ['--rent-blue']: accent,
    ['--rent-fill']: surface,
    ['--rent-sand']: surface,
    ['--rent-foam']: surface,
    ['--rent-mist']: hexToRgba(accent, 0.16),
    ['--wallet-accent']: accent,
    ['--wallet-accent-deep']: secondary,
    ['--wallet-accent-soft']: hexToRgba(accent, 0.12),
    ['--wallet-mint']: accent,
    ['--wallet-mint-soft']: hexToRgba(accent, 0.12),
    ['--wallet-sand']: surface,
  };
}
