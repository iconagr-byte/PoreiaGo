import { describe, expect, it } from 'vitest';
import { rentBrandMarkStyleVars, resolveRentAppBranding } from './rentAppBranding.js';

describe('resolveRentAppBranding logo studio', () => {
  it('falls back to office logo studio fields when rent fields are unset', () => {
    const branding = resolveRentAppBranding({
      logo_url: '/api/site/assets/logo',
      footer_brand_name: 'PoreiaGo Office',
      logo_height_px: 72,
      logo_zoom_pct: 125,
      logo_shape: 'wide',
      logo_fit: 'cover',
      logo_bg_mode: 'custom',
      logo_bg_color: '#0f172a',
      logo_tagline: 'Rent & trips',
      logo_show_name: false,
    });
    expect(branding.logoHeightPx).toBe(72);
    expect(branding.logoZoomPct).toBe(125);
    expect(branding.logoShape).toBe('wide');
    expect(branding.logoFit).toBe('cover');
    expect(branding.logoBgMode).toBe('custom');
    expect(branding.logoBgColor).toBe('#0f172a');
    expect(branding.brandSubtitle).toBe('Rent & trips');
    expect(branding.showName).toBe(false);
  });

  it('does not fall back to the office logo after an explicit clear', () => {
    const branding = resolveRentAppBranding({
      logo_url: '/api/site/assets/logo',
      rent_logo_url: '',
      rent_logo_cleared: true,
    });
    expect(branding.logoUrl).toBe('');
    expect(branding.logoCleared).toBe(true);
    expect(branding.hideFallbackBadge).toBe(true);
  });

  it('honors showName and header/hero logo visibility flags', () => {
    const branding = resolveRentAppBranding({
      rent_office_name: 'ICONA RENT',
      rent_logo_url: '/api/site/office-assets/t/rent_logo/rent_logo.jpg',
      rent_logo_show_name: false,
      rent_logo_show_in_header: false,
      rent_logo_show_in_hero: false,
    });
    expect(branding.showName).toBe(false);
    expect(branding.showLogoInHeader).toBe(false);
    expect(branding.showLogoInHero).toBe(false);
  });

  it('lets explicit rent logo settings win over office defaults', () => {
    const branding = resolveRentAppBranding({
      logo_height_px: 40,
      rent_logo_height_px: 56,
      rent_logo_shape: 'circle',
      rent_logo_zoom_pct: 110,
    });
    expect(branding.logoHeightPx).toBe(56);
    expect(branding.logoShape).toBe('circle');
    expect(branding.logoZoomPct).toBe(110);
  });

  it('emits zoom / fit / custom background CSS vars', () => {
    const vars = rentBrandMarkStyleVars({
      logoHeightPx: 64,
      logoMaxWidthPx: 240,
      logoShape: 'square',
      logoFit: 'cover',
      logoZoomPct: 150,
      logoBgMode: 'custom',
      logoBgColor: '#ffffff',
    });
    expect(vars['--rent-logo-w']).toBe('64px');
    expect(vars['--rent-logo-fit']).toBe('cover');
    expect(vars['--rent-logo-zoom']).toBe('1.5');
    expect(vars['--rent-logo-bg']).toBe('#ffffff');

    const containZoom = rentBrandMarkStyleVars({
      logoHeightPx: 64,
      logoMaxWidthPx: 240,
      logoShape: 'wide',
      logoFit: 'contain',
      logoZoomPct: 150,
    });
    expect(containZoom['--rent-logo-h']).toBe('96px');
    expect(containZoom['--rent-logo-zoom']).toBe('1');
  });
});
