/** Mocked admin session + live login helpers. Credentials come from env only. */

import { adminCredentials, isLiveMode, isMockedMode } from './mode.js';

export const MOCK_TENANT_ID = 'demo';
export const MOCK_ADMIN_EMAIL = 'e2e-admin@poreiago.local';

function base64Url(value) {
  return Buffer.from(value)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

export function makeMockJwt({
  email = MOCK_ADMIN_EMAIL,
  tenantId = MOCK_TENANT_ID,
  roles = ['superadmin', 'tenant_admin'],
} = {}) {
  const header = base64Url(JSON.stringify({ alg: 'none', typ: 'JWT' }));
  const payload = base64Url(
    JSON.stringify({
      sub: 'e2e-admin',
      email,
      tenant_id: tenantId,
      roles,
      exp: Math.floor(Date.now() / 1000) + 60 * 60 * 12,
    }),
  );
  return `${header}.${payload}.e2e`;
}

export function mockSessionStorageScript() {
  const token = makeMockJwt();
  return `(() => {
    const token = ${JSON.stringify(token)};
    localStorage.setItem('saas_access_token', token);
    localStorage.setItem('saas_tenant_id', ${JSON.stringify(MOCK_TENANT_ID)});
    localStorage.setItem('saas_user_email', ${JSON.stringify(MOCK_ADMIN_EMAIL)});
    localStorage.setItem('saas_roles', JSON.stringify(['superadmin', 'tenant_admin']));
    localStorage.setItem('userRole', 'admin');
    localStorage.setItem('driverApiKey', 'dev-driver-key');
    localStorage.setItem('poreiago_office_setup_v1', 'done');
    localStorage.setItem('poreiago_office_setup_v1:${MOCK_TENANT_ID}', 'done');
    localStorage.setItem('poreiago_admin_nav_factory_reset_v13', '1');
  })();`;
}

export async function seedMockedAdminSession(page) {
  await page.addInitScript(mockSessionStorageScript());
}

export async function loginLiveAdmin(page) {
  const creds = adminCredentials();
  if (!creds) return false;
  await page.goto('/admin/login', { waitUntil: 'domcontentloaded' });
  await page.locator('#email').fill(creds.email);
  await page.locator('#password').fill(creds.password);
  await page.locator('button.pg-login-submit').click();
  await page.waitForURL((url) => url.pathname === '/admin' || url.pathname.startsWith('/admin?'), {
    timeout: 30_000,
  });
  return true;
}

export async function ensureAdminSession(page) {
  if (isMockedMode()) {
    await seedMockedAdminSession(page);
    await page.goto('/admin', { waitUntil: 'domcontentloaded' });
    return true;
  }
  if (!isLiveMode()) return false;
  return loginLiveAdmin(page);
}

export function liveAdminConfigured() {
  return Boolean(adminCredentials());
}
