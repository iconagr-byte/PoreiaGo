/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RENT_THEME_ID,
  LEGACY_RENT_THEME_IDS,
  RENT_THEMES,
  filterRentThemes,
  getRentThemeById,
  isRentThemeCatalogLocked,
  normalizeRentFleetCard,
  normalizeRentFleetLayout,
  rentThemeStyleVars,
  rentThemeToAppearancePatch,
  resolveRentPreviewTheme,
  resolveRentTheme,
} from './rentThemes.js';

function hexLuma(hex) {
  const h = String(hex || '').replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

describe('rent Light Studio catalog', () => {
  it('keeps Light Studio as the default theme beside Graphite Drive', () => {
    expect(RENT_THEMES).toHaveLength(2);
    expect(isRentThemeCatalogLocked()).toBe(false);
    expect(DEFAULT_RENT_THEME_ID).toBe('light_studio');
    const theme = RENT_THEMES[0];
    expect(theme.id).toBe('light_studio');
    expect(theme.name).toBe('Light Studio');
    expect(theme.nameEl).toBe('Light Studio');
    expect(theme.badge).toBe('Κύριο');
    expect(theme.category).toBe('minimal');
    expect(theme.palette).toEqual({
      primary: '#111315',
      secondary: '#111315',
      hero: '#f4f4f4',
      surface: '#f4f4f4',
    });
    expect(hexLuma(theme.palette.surface)).toBeGreaterThanOrEqual(180);
    const graphite = RENT_THEMES[1];
    expect(graphite.id).toBe('graphite_drive');
    expect(graphite.name).toBe('Graphite Drive');
    expect(graphite.category).toBe('bold');
    expect(graphite.palette.primary).toBe('#2b303b');
    expect(graphite.palette.secondary).toBe('#232730');
    expect(hexLuma(graphite.palette.surface)).toBeGreaterThanOrEqual(180);
  });

  it('falls back to Light Studio for every legacy or unknown theme id', () => {
    for (const id of [...LEGACY_RENT_THEME_IDS, 'turo_peer', '', null, undefined]) {
      expect(getRentThemeById(id).id).toBe('light_studio');
      expect(resolveRentTheme({ rent_theme_id: id }).themeId).toBe('light_studio');
    }
  });

  it('resolves Graphite Drive without falling back to Light Studio', () => {
    expect(getRentThemeById('graphite_drive').id).toBe('graphite_drive');
    expect(getRentThemeById('yellow_drive').id).toBe('graphite_drive');
    const resolved = resolveRentTheme({ rent_theme_id: 'graphite_drive' });
    expect(resolved.themeId).toBe('graphite_drive');
    expect(resolved.headerStyle).toBe('solid');
    expect(resolved.fleetLayout).toBe('rent_grid_three');
    expect(resolved.accent).toBe('#2b303b');
    expect(resolved.secondary).toBe('#232730');
    expect(resolved.surface).toBe('#f5f6f8');
  });

  it('ignores leftover legacy layout fields while Light Studio is locked', () => {
    const resolved = resolveRentTheme({
      rent_theme_id: 'sixt_cinematic',
      rent_hero_style: 'cinematic',
      rent_hero_layout: 'cinematic',
      rent_header_style: 'dark',
      rent_fleet_layout_template: 'rent_list',
      rent_fleet_card_template: 'rent_spec',
      rent_header_compact: true,
      rent_hero_image_url: '/uploads/office-rent-hero.jpg',
    });
    expect(resolved.themeId).toBe('light_studio');
    expect(resolved.heroStyle).toBe('coastal');
    expect(resolved.heroLayout).toBe('strip');
    expect(resolved.headerStyle).toBe('glass');
    expect(resolved.fleetLayout).toBe('rent_grid_three');
    expect(resolved.fleetCard).toBe('rent_premium');
    expect(resolved.headerCompact).toBe(false);
    expect(resolved.heroImageUrl).toBe('/uploads/office-rent-hero.jpg');
  });

  it('lets Page Studio preview paint a card pick even on leftover theme ids', () => {
    const leftover = {
      rent_theme_id: 'aegean_coast',
      rent_fleet_card_template: 'rent_overlay',
    };
    expect(resolveRentTheme(leftover).fleetCard).toBe('rent_premium');
    expect(resolveRentPreviewTheme(leftover).themeId).toBe('light_studio');
    expect(resolveRentPreviewTheme(leftover).fleetCard).toBe('rent_overlay');
  });

  it('honors a saved Light Studio vehicle card style', () => {
    const resolved = resolveRentTheme({
      rent_theme_id: 'light_studio',
      rent_fleet_card_template: 'rent_overlay',
    });
    expect(resolved.themeId).toBe('light_studio');
    expect(resolved.fleetCard).toBe('rent_overlay');
    expect(normalizeRentFleetCard('rent_compact')).toBe('rent_compact');
    expect(normalizeRentFleetCard('nope')).toBe('rent_premium');
  });

  it('honors a saved Graphite Drive vehicle card style', () => {
    const resolved = resolveRentTheme({
      rent_theme_id: 'graphite_drive',
      rent_fleet_card_template: 'rent_spec',
    });
    expect(resolved.themeId).toBe('graphite_drive');
    expect(resolved.fleetCard).toBe('rent_spec');
  });

  it('maps leftover legacy default palettes to Light Studio colors', () => {
    const resolved = resolveRentTheme({
      rent_theme_id: 'aegean_coast',
      rent_accent_color: '#0a7a6c',
      rent_secondary_color: '#0b3d4a',
      rent_surface_color: '#f0fdfa',
    });
    expect(resolved.accent).toBe('#111315');
    expect(resolved.secondary).toBe('#111315');
    expect(resolved.surface).toBe('#f4f4f4');
  });

  it('keeps a custom office accent that is not a retired theme default', () => {
    const resolved = resolveRentTheme({
      rent_theme_id: 'light_studio',
      rent_accent_color: '#9a3412',
    });
    expect(resolved.accent).toBe('#9a3412');
  });

  it('lifts a saved dark surface to a light fill', () => {
    const noirFill = resolveRentTheme({
      rent_theme_id: 'light_studio',
      rent_surface_color: '#0f172a',
    });
    expect(hexLuma(noirFill.surface)).toBeGreaterThanOrEqual(180);
  });

  it('builds a Light Studio appearance patch and CSS vars', () => {
    const def = getRentThemeById(DEFAULT_RENT_THEME_ID);
    const patch = rentThemeToAppearancePatch(def, { includeColors: true });
    expect(patch.rent_theme_id).toBe('light_studio');
    expect(patch.rent_accent_color).toBe('#111315');
    expect(patch.rent_fleet_layout_template).toBe('rent_grid_three');
    expect(patch.rent_hero_image_url).toBe(def.hero_image_url);
    expect(patch.rent_header_style).toBe('glass');

    const layoutOnly = rentThemeToAppearancePatch(def, { includeColors: false });
    expect(layoutOnly.rent_accent_color).toBeUndefined();
    expect(layoutOnly.rent_hero_image_url).toBeTruthy();

    const vars = rentThemeStyleVars({ rent_theme_id: 'enterprise_trust' });
    expect(vars['--rent-teal']).toBe('#111315');
    expect(vars['--rent-deep']).toBe('#111315');
    expect(vars['--rent-fill']).toBe('#f4f4f4');
  });

  it('keeps catalog helpers ready for both rent themes', () => {
    expect(filterRentThemes({ category: 'minimal' })).toHaveLength(1);
    expect(filterRentThemes({ query: 'studio' })).toHaveLength(1);
    expect(filterRentThemes({ category: 'bold' })).toHaveLength(1);
    expect(filterRentThemes({ query: 'graphite' })).toHaveLength(1);
    expect(filterRentThemes({ category: 'premium' })).toHaveLength(0);
    expect(normalizeRentFleetLayout('rent_scroll')).toBe('rent_grid_three');
    expect(resolveRentTheme({ rent_fleet_layout_template: 'rent_scroll' }).fleetLayout).toBe(
      'rent_grid_three',
    );
  });
});
