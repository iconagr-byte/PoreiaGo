/** Zero-dependency API mocks for CI / local Playwright runs. */

import { MOCK_ADMIN_EMAIL, MOCK_TENANT_ID, makeMockJwt } from './session.js';

const MODULES = {
  trips_enabled: true,
  rent_enabled: true,
  plan: 'pro',
  mode: 'hybrid',
  tenant_slug: 'demo',
  office_kind: 'poreiago_platform',
};

const PLATFORM_SETTINGS = {
  company_name: 'PoreiaGo Travel',
  support_email: 'support@poreiago.app',
  default_locale: 'el-GR',
  timezone: 'Europe/Athens',
  maintenance_mode: false,
  checkout_base_url: 'https://www.poreiago.com',
  checkout_deposit_enabled: true,
  checkout_deposit_percent: 30,
};

const BRANDING = {
  tenant_id: MOCK_TENANT_ID,
  display_name: 'PoreiaGo',
  primary_color: '#0040df',
};

const TRIP = {
  id: 'e2e-trip',
  title: 'E2E Εκδρομή',
  destination: 'Ναύπλιο',
  price: 45,
  seats: 49,
  departure_at: '2026-12-30T08:00:00Z',
};

function json(body, status = 200) {
  return {
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  };
}

function lastSegment(pathname) {
  const parts = pathname.split('/').filter(Boolean);
  return parts[parts.length - 1] || '';
}

function looksLikeList(pathname) {
  const last = lastSegment(pathname);
  if (!last) return false;
  if (last.endsWith('s') || last.endsWith('es')) return true;
  return /bookings|trips|drivers|vehicles|customers|users|tenants|backups|messages|threads|notifications|accounts|templates|campaigns|audit|devices|inspections|documents|expenses|pickups|services|plans|items|logs|events|queue/.test(
    pathname,
  );
}

function mockBody(method, pathname) {
  if (pathname.includes('/auth/login') || pathname.includes('/auth/dev-login') || pathname.includes('/auth/google')) {
    return {
      access_token: makeMockJwt(),
      token_type: 'bearer',
      tenant_id: MOCK_TENANT_ID,
      email: MOCK_ADMIN_EMAIL,
      roles: ['superadmin', 'tenant_admin'],
    };
  }
  if (pathname.includes('/billing/modules') || pathname.includes('/site/modules')) return MODULES;
  if (pathname.includes('/branding')) return BRANDING;
  if (pathname.includes('/site/seo')) return { title: 'PoreiaGo — Πλατφόρμα για ταξιδιωτικά γραφεία' };
  if (
    pathname.includes('/settings/platform') ||
    pathname.includes('/platform/settings') ||
    pathname.includes('/site/platform-settings')
  ) {
    return PLATFORM_SETTINGS;
  }
  if (pathname.includes('/health')) return { status: 'ok' };
  if (pathname.includes('/payment-audit') || pathname.includes('/login-audits')) return [];
  if (pathname.includes('/fiscal-queue')) return [];
  if (pathname.includes('/fiscal-stats')) return { issued: 0, pending: 0, failed: 0 };
  if (pathname.includes('/fiscal-reconciliation')) {
    return { items: [], gaps: [], in_progress: false, rows: [] };
  }
  if (pathname.includes('/fiscal-invoices')) return [];
  if (pathname.includes('/settings/fiscal') || pathname.endsWith('/fiscal')) {
    return {
      provider: '',
      enabled: false,
      pipeline: { status: 'idle' },
      settings: {},
    };
  }
  if (pathname.includes('/appearance')) {
    return { display_name: 'PoreiaGo', footer_brand_name: 'PoreiaGo' };
  }
  if (pathname.includes('/trips/e2e-trip') || pathname.endsWith('/trips/e2e-trip')) return TRIP;
  if (pathname.endsWith('/trips') || pathname.includes('/catalog')) return [TRIP];
  if (pathname.includes('/occupied-seats')) return { seats: [] };
  if (method !== 'GET' && method !== 'HEAD') return { ok: true };
  if (looksLikeList(pathname)) return [];
  return {};
}

function isMockableUrl(url) {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname;
    return (
      path.startsWith('/api/') ||
      path.startsWith('/admin/scan') ||
      path.startsWith('/admin/boarding') ||
      path.startsWith('/admin/offline-manifest') ||
      path.startsWith('/admin/sms') ||
      path.startsWith('/telemetry') ||
      path === '/health' ||
      path.startsWith('/ws')
    );
  } catch {
    return false;
  }
}

export async function installMockApi(page) {
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = request.url();
    if (!isMockableUrl(url)) {
      await route.continue();
      return;
    }
    const parsed = new URL(url);
    await route.fulfill(json(mockBody(request.method(), parsed.pathname)));
  });

  if (typeof page.routeWebSocket === 'function') {
    await page.routeWebSocket('**/*', (ws) => {
      ws.onMessage(() => {});
    });
  }
}
