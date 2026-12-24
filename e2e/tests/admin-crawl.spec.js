import { test, expect } from '@playwright/test';
import {
  ADMIN_DETAIL_ROUTES,
  BUSES_HUB_TABS,
  EMAIL_HUB_TABS,
  FLEET_OPS_TABS,
  RENT_DESK_TABS,
  SETTINGS_OFFICE_TABS,
  SETTINGS_PLATFORM_TABS,
  SIDEBAR_SHARED,
} from '../catalog.js';
import {
  clickHubTab,
  clickSidebarLabel,
  closeDialogIfOpen,
  openBusesHub,
  openRentDesk,
  openSettingsHub,
  settle,
  visitPath,
  waitForAdminShell,
} from '../crawl.js';
import { installMockApi } from '../mock-api.js';
import { isLiveMode, isMockedMode } from '../mode.js';
import { createQaCollector } from '../qa.js';
import { ensureAdminSession, liveAdminConfigured } from '../session.js';

async function record(qa, results, id, name) {
  const health = await qa.assertHealthy(id);
  results.push({ id, name, ...health });
      console.log(`[QA] ${health.ok ? 'PASS' : 'FAIL'}  admin  ${id}  ${name}`);
      if (!health.ok) console.log(`       ${(health.issues || []).join(' | ')}`);
  qa.reset();
  return health;
}

test.describe('Admin Back Office QA crawl', () => {
  test('clicks every sidebar menu, hub tab, settings tab, and fiscal wizard', async ({
    page,
    baseURL,
  }) => {
    test.skip(isLiveMode() && !liveAdminConfigured(), 'Live admin crawl needs E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD');

    if (isMockedMode()) {
      await installMockApi(page);
    }

    const qa = createQaCollector(page, { baseURL, authenticated: false });
    const loggedIn = await ensureAdminSession(page);
    expect(loggedIn, 'admin session').toBeTruthy();
    qa.markAuthenticated();
    await waitForAdminShell(page);
    await settle(page, 600);

    const results = [];
    const recoverIfCrashed = async () => {
      const crashed = await page.getByText('Κάτι πήγε στραβά στη σελίδα').count();
      if (!crashed) return;
      await page.goto('/admin', { waitUntil: 'domcontentloaded' });
      await waitForAdminShell(page);
      await settle(page);
    };
    await record(qa, results, 'admin:dashboard-boot', 'Admin dashboard boot');

    for (const item of SIDEBAR_SHARED) {
      qa.reset();
      await clickSidebarLabel(page, item.label);
      await settle(page);
      await record(qa, results, `sidebar:${item.id}`, item.label);
    }

    qa.reset();
    await clickSidebarLabel(page, 'Email');
    await settle(page);
    for (const tab of EMAIL_HUB_TABS) {
      qa.reset();
      const btn = page.locator('button.emhub-tab').filter({ hasText: tab.label });
      await expect(btn.first(), `email tab ${tab.label}`).toBeVisible();
      await btn.first().click();
      await settle(page);
      await record(qa, results, `email:${tab.id}`, `Email / ${tab.label}`);
    }

    await openBusesHub(page);
    await record(qa, results, 'hub:buses', 'Διαχείριση Λεωφορείων');

    for (const tab of BUSES_HUB_TABS) {
      qa.reset();
      await clickHubTab(page, '#buses-hub-top', tab.label);
      await settle(page);
      await record(qa, results, `buses:${tab.id}`, tab.label);
    }

    qa.reset();
    await clickHubTab(page, '#buses-hub-top', 'Λειτουργίες στόλου');
    await settle(page);
    for (const tab of FLEET_OPS_TABS) {
      qa.reset();
      const ops = page.locator('.fleet-ops-hub, #buses-hub-top');
      const btn = ops
        .locator('button:not([aria-label^="Μετακίνηση"]):not([draggable="true"])')
        .filter({ hasText: tab.label })
        .locator('visible=true');
      await expect(btn.first(), `fleet ops ${tab.label}`).toBeVisible();
      await btn.first().click({ timeout: 10_000 });
      await settle(page);
      await record(qa, results, `fleet-ops:${tab.id}`, tab.label);
    }

    const rentPin = page.locator('aside.admin-shell-aside button.admin-nav-service-card--rent');
    if (await rentPin.count()) {
      await openRentDesk(page);
      await record(qa, results, 'hub:rent', 'Ενοικιάσεις');
      for (const tab of RENT_DESK_TABS) {
        qa.reset();
        await clickHubTab(page, '.rent-desk-hub', tab.label);
        await settle(page);
        await record(qa, results, `rent:${tab.id}`, tab.label);
      }
    } else if (isMockedMode()) {
      results.push({
        id: 'hub:rent',
        name: 'Ενοικιάσεις',
        ok: false,
        issues: ['Rent pin missing in mocked hybrid office'],
      });
    }

    await openSettingsHub(page);
    await record(qa, results, 'hub:settings', 'Ρυθμίσεις');

    const settingsTabs = [...SETTINGS_PLATFORM_TABS, ...SETTINGS_OFFICE_TABS];
    for (const tab of settingsTabs) {
      qa.reset();
      const rail = page.locator('#settings-hub-top');
      const btn = rail
        .locator('button:not([aria-label^="Μετακίνηση"]):not([draggable="true"])')
        .filter({ hasText: tab.label })
        .locator('visible=true');
      if (!(await btn.count())) {
        if (SETTINGS_PLATFORM_TABS.some((p) => p.id === tab.id)) {
          console.log(`[QA] SKIP  settings:${tab.id}  ${tab.label} (not in this role/host)`);
          continue;
        }
        results.push({
          id: `settings:${tab.id}`,
          name: tab.label,
          ok: false,
          issues: [`settings tab not clickable: ${tab.label}`],
        });
        continue;
      }
      await btn.first().click({ timeout: 10_000 });
      await settle(page);
      await record(qa, results, `settings:${tab.id}`, tab.label);
      await recoverIfCrashed();
      if (tab.id !== 'homepage') {
        await openSettingsHub(page).catch(() => {});
      }

      if (tab.id === 'homepage') {
        const expand = page.locator('button.admin-resizable-rail-expand, button[aria-label="Εμφάνιση μενού"]');
        if (await expand.locator('visible=true').count()) {
          await expand.locator('visible=true').first().click({ timeout: 10_000 });
          await settle(page, 200);
        }
      }
    }

    qa.reset();
    await openSettingsHub(page);
    const fiscalBtn = page
      .locator('#settings-hub-top button:not([data-wheel-item])')
      .filter({ hasText: 'Φορολογία' })
      .locator('visible=true');
    if (await fiscalBtn.count()) {
      await fiscalBtn.first().click({ timeout: 10_000 });
      await settle(page);
    }
    const openWizard = page.getByRole('button', { name: /Ενεργοποίηση παρόχου|Ξεκίνα wizard/ });
    await expect(openWizard.first(), 'fiscal provider activation wizard trigger').toBeVisible();
    await openWizard.first().click();
    await settle(page);
    await expect(page.getByText('Πάροχος ηλεκτρονικής τιμολόγησης')).toBeVisible();
    await record(qa, results, 'modal:fiscal-wizard', 'Fiscal provider activation wizard');
    await closeDialogIfOpen(page);

    for (const route of ADMIN_DETAIL_ROUTES) {
      qa.reset();
      await visitPath(page, route.path);
      await record(qa, results, `admin-route:${route.id}`, route.name);
    }

    const failed = results.filter((row) => !row.ok);
    expect(failed, failed.map((row) => `${row.id}: ${(row.issues || []).join('; ')}`).join('\n')).toEqual(
      [],
    );
  });
});
