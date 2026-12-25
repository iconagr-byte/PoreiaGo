/**
 * Compatibility shim for the retired /rent page-theme catalog.
 * Live /rent themes live in src/lib/rental/rentThemes.js (Light Studio, Graphite Drive).
 * Re-export that catalog so leftover imports cannot leak legacy themes.
 */

export {
  DEFAULT_RENT_THEME_ID,
  RENT_THEME_CATEGORIES,
  RENT_THEMES as RENT_PAGE_THEMES,
  filterRentThemes,
  getRentThemeById as getRentPageThemeById,
  rentThemeToAppearancePatch,
} from '../rental/rentThemes.js';
