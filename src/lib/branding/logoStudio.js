import {
  LOGO_STUDIO_DEFAULTS,
  clampLogoHeight,
  clampLogoMaxWidth,
  clampLogoPadding,
  clampLogoRadius,
  clampLogoZoom,
  logoStudioResetPatch,
  normalizeLogoBgColor,
  normalizeLogoBgMode,
  normalizeLogoFit,
  normalizeLogoShape,
  officeLogoPatchToRent,
} from './officeBrand.js';

export const LOGO_SIZE_PRESETS = [
  { id: 's', label: 'S', height: 32, maxWidth: 140 },
  { id: 'm', label: 'M', height: 40, maxWidth: 180 },
  { id: 'l', label: 'L', height: 56, maxWidth: 240 },
  { id: 'xl', label: 'XL', height: 72, maxWidth: 320 },
  { id: 'xxl', label: 'XXL', height: 112, maxWidth: 400 },
];

export const LOGO_SHAPE_PRESETS = [
  { id: 'wide', label: 'Οριζόντιο' },
  { id: 'square', label: 'Τετράγωνο' },
  { id: 'circle', label: 'Κύκλος' },
  { id: 'frameless', label: 'Χωρίς πλαίσιο' },
];

export const LOGO_BG_PRESETS = [
  { id: 'none', label: 'Διαφανές' },
  { id: 'white', label: 'Λευκό' },
  { id: 'dark', label: 'Σκούρο' },
  { id: 'custom', label: 'Χρώμα' },
];

export function readLogoStudio(appearance = {}) {
  return {
    logo_height_px: clampLogoHeight(appearance.logo_height_px ?? LOGO_STUDIO_DEFAULTS.logo_height_px),
    logo_max_width_px: clampLogoMaxWidth(
      appearance.logo_max_width_px ?? LOGO_STUDIO_DEFAULTS.logo_max_width_px,
    ),
    logo_radius_px: clampLogoRadius(appearance.logo_radius_px ?? LOGO_STUDIO_DEFAULTS.logo_radius_px),
    logo_padding_px: clampLogoPadding(
      appearance.logo_padding_px ?? LOGO_STUDIO_DEFAULTS.logo_padding_px,
    ),
    logo_bg_mode: normalizeLogoBgMode(appearance.logo_bg_mode),
    logo_bg_color: normalizeLogoBgColor(appearance.logo_bg_color),
    logo_shadow: appearance.logo_shadow === true,
    logo_show_name: appearance.logo_show_name !== false,
    logo_zoom_pct: clampLogoZoom(appearance.logo_zoom_pct ?? 100),
    logo_shape: normalizeLogoShape(appearance.logo_shape),
    logo_fit: normalizeLogoFit(appearance.logo_fit),
    logo_tagline: String(appearance.logo_tagline || '').trim(),
  };
}

export function applyLogoShapePreset(shape, current = {}) {
  const nextShape = normalizeLogoShape(shape);
  const patch = { logo_shape: nextShape };
  if (nextShape === 'circle') {
    patch.logo_radius_px = 48;
    if (clampLogoPadding(current.logo_padding_px) === 0) patch.logo_padding_px = 4;
  } else if (nextShape === 'square') {
    if (clampLogoRadius(current.logo_radius_px) === 0) patch.logo_radius_px = 12;
  } else if (nextShape === 'frameless') {
    patch.logo_radius_px = 0;
    patch.logo_padding_px = 0;
    patch.logo_bg_mode = 'none';
    patch.logo_shadow = false;
  } else if (nextShape === 'wide') {
    if (clampLogoMaxWidth(current.logo_max_width_px) < 220) {
      patch.logo_max_width_px = 280;
    }
  }
  return patch;
}

export function buildLogoStudioPatch(studio, extras = {}) {
  const clean = readLogoStudio(studio);
  const patch = {
    ...clean,
    ...extras,
  };
  return { ...patch, ...officeLogoPatchToRent(patch) };
}

export function studioAppearance(appearance = {}, studio = {}, extras = {}) {
  return {
    ...appearance,
    ...readLogoStudio({ ...appearance, ...studio }),
    ...extras,
  };
}

export { logoStudioResetPatch };
