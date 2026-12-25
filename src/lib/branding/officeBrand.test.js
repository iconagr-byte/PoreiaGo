import { describe, expect, it } from 'vitest';
import {
  isPlatformPlaceholderLogo,
  officeLogoFrameStyle,
  officeLogoImageStyle,
  officeLogoImgStyle,
  resolveOfficeBrand,
  scrubSiteAppearancePlaceholders,
} from './officeBrand.js';
import { applyLogoShapePreset, buildLogoStudioPatch, readLogoStudio } from './logoStudio.js';

describe('isPlatformPlaceholderLogo', () => {
  it('keeps uploaded site asset and data URLs', () => {
    expect(isPlatformPlaceholderLogo('/api/site/assets/logo?v=12')).toBe(false);
    expect(isPlatformPlaceholderLogo('/api/site/assets/logo')).toBe(false);
    expect(isPlatformPlaceholderLogo('data:image/png;base64,abc')).toBe(false);
    expect(isPlatformPlaceholderLogo('https://cdn.example/brand.png')).toBe(false);
  });

  it('strips empty and legacy platform brand URLs', () => {
    expect(isPlatformPlaceholderLogo('')).toBe(true);
    expect(isPlatformPlaceholderLogo('https://www.poreiago.com/mark.svg')).toBe(true);
    expect(isPlatformPlaceholderLogo('/branding/aerostride-logo.png')).toBe(true);
  });
});

describe('resolveOfficeBrand', () => {
  it('shows uploaded asset logos on the storefront', () => {
    const brand = resolveOfficeBrand({
      logo_url: '/api/site/assets/logo?v=99',
      footer_brand_name: 'Achillio Travel',
    });
    expect(brand.hasLogo).toBe(true);
    expect(brand.logoUrl).toContain('/api/site/assets/logo');
    expect(brand.showName).toBe(true);
    expect(brand.displayName).toBe('Achillio Travel');
  });

  it('hides name only when logo_show_name is explicitly false', () => {
    const brand = resolveOfficeBrand({
      logo_url: '/api/site/assets/logo',
      footer_brand_name: 'Achillio Travel',
      logo_show_name: false,
    });
    expect(brand.showName).toBe(false);
  });

  it('exposes tagline and studio defaults for tenants without saved settings', () => {
    const brand = resolveOfficeBrand({
      logo_url: '/api/site/assets/logo',
      footer_brand_name: 'PoreiaGo Office',
    });
    expect(brand.shape).toBe('wide');
    expect(brand.fit).toBe('contain');
    expect(brand.zoomPct).toBe(100);
    expect(brand.tagline).toBe('');
  });

  it('applies rounded logo styles', () => {
    const style = officeLogoImageStyle({
      logo_height_px: 48,
      logo_max_width_px: 120,
      logo_radius_px: 16,
      logo_padding_px: 4,
      logo_bg_mode: 'white',
      logo_shadow: true,
    });
    expect(style.borderRadius).toBe('16px');
    expect(style.padding).toBe('4px');
    expect(style.background).toBe('#ffffff');
    expect(style.boxShadow).toContain('rgba');
  });

  it('caps height and width for compact / native top bars', () => {
    const style = officeLogoImageStyle(
      {
        logo_height_px: 96,
        logo_max_width_px: 320,
        logo_padding_px: 12,
        logo_shadow: true,
      },
      { compact: true },
    );
    expect(style.height).toBe('36px');
    expect(style.maxWidth).toBe('140px');
    expect(style.maxHeight).toBe('36px');
    expect(style.padding).toBe('2px');
    expect(style.boxShadow).toBeUndefined();
  });

  it('renders square / circle frames and inner zoom', () => {
    const frame = officeLogoFrameStyle({
      logo_height_px: 64,
      logo_shape: 'circle',
      logo_bg_mode: 'custom',
      logo_bg_color: '#112233',
    });
    expect(frame.width).toBe('64px');
    expect(frame.height).toBe('64px');
    expect(frame.borderRadius).toBe('999px');
    expect(frame.background).toBe('#112233');

    const img = officeLogoImgStyle({
      logo_height_px: 64,
      logo_shape: 'wide',
      logo_fit: 'cover',
      logo_zoom_pct: 140,
    });
    expect(img.objectFit).toBe('cover');
    expect(img.transform).toBe('scale(1.4)');

    const enlarged = officeLogoFrameStyle({
      logo_height_px: 64,
      logo_max_width_px: 180,
      logo_fit: 'contain',
      logo_zoom_pct: 150,
    });
    expect(enlarged.height).toBe('96px');
    expect(enlarged.maxWidth).toBe('270px');
  });
});

describe('logo studio patch', () => {
  it('syncs office studio fields onto rent_* keys', () => {
    const patch = buildLogoStudioPatch({
      logo_height_px: 72,
      logo_max_width_px: 320,
      logo_shape: 'wide',
      logo_zoom_pct: 130,
      logo_show_name: false,
    });
    expect(patch.logo_height_px).toBe(72);
    expect(patch.rent_logo_height_px).toBe(72);
    expect(patch.rent_logo_zoom_pct).toBe(130);
    expect(patch.rent_logo_show_name).toBe(false);
  });

  it('applies wide / circle shape presets', () => {
    expect(applyLogoShapePreset('wide', { logo_max_width_px: 180 }).logo_max_width_px).toBe(280);
    expect(applyLogoShapePreset('circle', {}).logo_radius_px).toBe(48);
    expect(readLogoStudio({}).logo_shape).toBe('wide');
  });
});

describe('scrubSiteAppearancePlaceholders', () => {
  it('does not wipe real uploaded logos', () => {
    const next = scrubSiteAppearancePlaceholders({
      logo_url: '/api/site/assets/logo?v=1',
      footer_brand_name: 'Office',
    });
    expect(next.logo_url).toBe('/api/site/assets/logo?v=1');
  });
});
