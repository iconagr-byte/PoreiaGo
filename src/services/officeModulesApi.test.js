/**
 * @vitest-environment node
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../lib/saasJwt.js', () => ({
  canAccessPlatformOperatorUi: vi.fn(() => false),
  isImpersonating: vi.fn(() => false),
}));

vi.mock('../lib/platform/tenantHost.js', () => ({
  isPlatformMarketingHost: vi.fn(() => false),
  isAchillioTravelHost: vi.fn((hostname = '') => {
    const host = String(hostname || '').toLowerCase().split(':')[0];
    const apex = host.replace(/^www\./, '');
    return apex === 'achilliotravel.com' || host.endsWith('.achilliotravel.com');
  }),
}));

import { canAccessPlatformOperatorUi, isImpersonating } from '../lib/saasJwt.js';
import { isPlatformMarketingHost } from '../lib/platform/tenantHost.js';
import { shouldShowRentMenu, shouldShowRentStorefront } from './officeModulesApi.js';

describe('shouldShowRentMenu', () => {
  beforeEach(() => {
    canAccessPlatformOperatorUi.mockReturnValue(false);
    isImpersonating.mockReturnValue(false);
    isPlatformMarketingHost.mockReturnValue(false);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('shows Rent for Achillio Travel when rent_enabled', () => {
    expect(
      shouldShowRentMenu({
        rent_enabled: true,
        office_kind: 'achillio_travel',
      }),
    ).toBe(true);
  });

  it('hides Rent for Achillio Travel when rent_enabled is off', () => {
    expect(
      shouldShowRentMenu({
        rent_enabled: false,
        office_kind: 'achillio_travel',
      }),
    ).toBe(false);
  });

  it('shows Rent for PoreiaGo Super Admin even when modules look like Achillio', () => {
    canAccessPlatformOperatorUi.mockReturnValue(true);
    expect(
      shouldShowRentMenu({
        rent_enabled: false,
        office_kind: 'achillio_travel',
      }),
    ).toBe(true);
  });

  it('shows Rent on PoreiaGo marketing host for Super Admin office', () => {
    isPlatformMarketingHost.mockReturnValue(true);
    expect(
      shouldShowRentMenu(
        {
          rent_enabled: false,
          office_kind: 'customer',
        },
        { hostname: 'www.poreiago.com' },
      ),
    ).toBe(true);
  });

  it('hides Rent while impersonating Achillio when rent_enabled is off', () => {
    isImpersonating.mockReturnValue(true);
    isPlatformMarketingHost.mockReturnValue(true);
    expect(
      shouldShowRentMenu({
        rent_enabled: false,
        office_kind: 'achillio_travel',
      }),
    ).toBe(false);
  });

  it('shows Rent while impersonating Achillio when rent_enabled is on', () => {
    isImpersonating.mockReturnValue(true);
    isPlatformMarketingHost.mockReturnValue(true);
    expect(
      shouldShowRentMenu({
        rent_enabled: true,
        office_kind: 'achillio_travel',
      }),
    ).toBe(true);
  });

  it('shows Rent when office has rent_enabled', () => {
    expect(shouldShowRentMenu({ rent_enabled: true, office_kind: 'customer' })).toBe(true);
  });

  it('shows Rent for PoreiaGo platform office', () => {
    expect(
      shouldShowRentMenu({
        rent_enabled: false,
        office_kind: 'poreiago_platform',
      }),
    ).toBe(true);
  });

  it('shows Rent for historic PoreiaGo seed slug even when mis-tagged customer', () => {
    expect(
      shouldShowRentMenu({
        rent_enabled: false,
        office_kind: 'customer',
        tenant_slug: 'achillio',
      }),
    ).toBe(true);
  });

  it('shows Rent while impersonating PoreiaGo seed office', () => {
    isImpersonating.mockReturnValue(true);
    expect(
      shouldShowRentMenu({
        rent_enabled: false,
        office_kind: 'customer',
        tenant_slug: 'achillio',
      }),
    ).toBe(true);
  });

  it('shows Rent for Super Admin regardless of hostname', () => {
    canAccessPlatformOperatorUi.mockReturnValue(true);
    expect(
      shouldShowRentMenu(
        {
          rent_enabled: false,
          office_kind: 'customer',
        },
        { hostname: 'demo.example.com' },
      ),
    ).toBe(true);
  });

  it('hides Rent for regular offices without rent', () => {
    expect(
      shouldShowRentMenu({
        rent_enabled: false,
        office_kind: 'customer',
        tenant_slug: 'sunny-buses',
      }),
    ).toBe(false);
  });
});

describe('shouldShowRentStorefront', () => {
  beforeEach(() => {
    isPlatformMarketingHost.mockReturnValue(false);
  });

  it('shows Rent on PoreiaGo marketing host', () => {
    isPlatformMarketingHost.mockReturnValue(true);
    expect(shouldShowRentStorefront({ rent_enabled: false })).toBe(true);
  });

  it('hides Rent on tenant storefront without rent_enabled', () => {
    expect(
      shouldShowRentStorefront({
        rent_enabled: false,
        office_kind: 'customer',
      }),
    ).toBe(false);
  });

  it('shows Rent on tenant storefront when rent_enabled', () => {
    expect(
      shouldShowRentStorefront({
        rent_enabled: true,
        office_kind: 'customer',
      }),
    ).toBe(true);
  });

  it('shows Rent for Achillio Travel when rent_enabled is set', () => {
    expect(
      shouldShowRentStorefront({
        rent_enabled: true,
        office_kind: 'achillio_travel',
      }),
    ).toBe(true);
  });

  it('hides Rent for Achillio Travel when rent_enabled is off', () => {
    expect(
      shouldShowRentStorefront({
        rent_enabled: false,
        office_kind: 'achillio_travel',
      }),
    ).toBe(false);
  });

  it('shows Rent on achilliotravel.com hostname when rent_enabled is set', () => {
    expect(
      shouldShowRentStorefront(
        { rent_enabled: true, office_kind: 'achillio_travel' },
        { hostname: 'www.achilliotravel.com' },
      ),
    ).toBe(true);
  });

  it('hides Rent on native Achillio even when hostname is localhost (marketing)', () => {
    isPlatformMarketingHost.mockReturnValue(true);
    expect(
      shouldShowRentStorefront(
        {
          rent_enabled: false,
          office_kind: 'achillio_travel',
          tenant_slug: 'admin-achillio-gr',
        },
        { hostname: 'localhost', native: true },
      ),
    ).toBe(false);
  });

  it('hides Rent on native customer office without rent contract despite localhost', () => {
    isPlatformMarketingHost.mockReturnValue(true);
    expect(
      shouldShowRentStorefront(
        {
          rent_enabled: false,
          office_kind: 'customer',
          tenant_slug: 'sunny-buses',
        },
        { hostname: 'localhost', native: true },
      ),
    ).toBe(false);
  });

  it('shows Rent on native only when rent_enabled for sealed office', () => {
    isPlatformMarketingHost.mockReturnValue(true);
    expect(
      shouldShowRentStorefront(
        {
          rent_enabled: true,
          office_kind: 'customer',
          tenant_slug: 'rent-office',
        },
        { hostname: 'localhost', native: true },
      ),
    ).toBe(true);
  });

  it('shows Rent on native Achillio when rent demo session is active', () => {
    const store = new Map();
    vi.stubGlobal('sessionStorage', {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => {
        store.set(k, String(v));
      },
      removeItem: (k) => {
        store.delete(k);
      },
    });
    store.set('poreiago_native_rent_demo_v1', '1');
    expect(
      shouldShowRentStorefront(
        {
          rent_enabled: false,
          office_kind: 'achillio_travel',
          tenant_slug: 'admin-achillio-gr',
        },
        { hostname: 'localhost', native: true },
      ),
    ).toBe(true);
    vi.unstubAllGlobals();
  });
});
