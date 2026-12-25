/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RENT_THEME_ID,
  RENT_PAGE_THEMES,
  getRentPageThemeById,
  rentThemeToAppearancePatch,
} from './rentPageThemes.js';

describe('rent page themes compatibility catalog', () => {
  it('re-exports Light Studio and Graphite Drive from the live catalog', () => {
    expect(RENT_PAGE_THEMES).toHaveLength(2);
    expect(RENT_PAGE_THEMES[0].id).toBe('light_studio');
    expect(RENT_PAGE_THEMES[1].id).toBe('graphite_drive');
    expect(DEFAULT_RENT_THEME_ID).toBe('light_studio');
  });

  it('falls back to Light Studio for retired catalog ids', () => {
    expect(getRentPageThemeById('cupertino_soft').id).toBe('light_studio');
    const patch = rentThemeToAppearancePatch(getRentPageThemeById('cupertino_soft'), {
      includeColors: true,
    });
    expect(patch.rent_theme_id).toBe('light_studio');
    expect(patch.rent_fleet_layout_template).toBe('rent_grid_three');
    expect(patch.rent_accent_color).toBe('#111315');
  });
});
