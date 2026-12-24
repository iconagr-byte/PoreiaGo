/** Read-only crawl helpers — never click save/delete/pay actions. */

const DESTRUCTIVE = /αποθήκευση|διαγραφή|delete|save|πληρωμή|pay now|ενεργοποίηση τώρα|αποστολή|send|restore|επαναφορά αντιγράφου/i;

export async function settle(page, ms = 400) {
  await page.waitForLoadState('domcontentloaded');
  await page
    .waitForFunction(() => (document.body?.innerText || '').trim().length >= 8, null, {
      timeout: 12_000,
    })
    .catch(() => {});
  await page.waitForTimeout(ms);
}

export async function visitPath(page, path) {
  await page.goto(path, { waitUntil: 'domcontentloaded', timeout: 45_000 });
  await settle(page);
}

export async function clickVisible(locator) {
  const visible = locator.locator('visible=true');
  const count = await visible.count();
  if (!count) throw new Error('control not found');
  const target = visible.first();
  await target.scrollIntoViewIfNeeded().catch(() => {});
  const text = ((await target.innerText().catch(() => '')) || '').trim();
  if (DESTRUCTIVE.test(text) && !/ενεργοποίηση παρόχου|ξεκίνα wizard/i.test(text)) {
    throw new Error(`refusing destructive click: ${text}`);
  }
  await target.click({ timeout: 10_000 });
}

export async function clickSidebarLabel(page, label) {
  const aside = page.locator('aside.admin-shell-aside');
  const byNav = aside.locator('button.admin-nav-btn').filter({ hasText: label });
  if (await byNav.locator('visible=true').count()) {
    await clickVisible(byNav);
    return;
  }
  const byPin = aside.locator('button.admin-nav-service-card').filter({ hasText: label });
  if (await byPin.locator('visible=true').count()) {
    await clickVisible(byPin);
    return;
  }
  throw new Error(`sidebar item not clickable: ${label}`);
}

export async function clickHubTab(page, hubSelector, label) {
  const hub = page.locator(hubSelector);
  const desktop = hub
    .locator('button:not([aria-label^="Μετακίνηση"]):not([draggable="true"])')
    .filter({ hasText: label });
  if (await desktop.locator('visible=true').count()) {
    await clickVisible(desktop);
    return;
  }
  throw new Error(`hub tab not clickable: ${label}`);
}

export async function openBusesHub(page) {
  await clickSidebarLabel(page, 'Διαχείριση Λεωφορείων');
  await settle(page);
}

export async function openRentDesk(page) {
  await clickSidebarLabel(page, 'Ενοικιάσεις');
  await settle(page);
}

export async function openSettingsHub(page) {
  await clickSidebarLabel(page, 'Ρυθμίσεις');
  await settle(page);
}

export async function closeDialogIfOpen(page) {
  const close = page
    .locator('button[aria-label="Κλείσιμο"]')
    .filter({ hasNot: page.locator('.absolute.inset-0') })
    .locator('visible=true');
  const iconClose = page.locator('button[aria-label="Κλείσιμο"] .material-symbols-outlined', {
    hasText: 'close',
  });
  if (await iconClose.count()) {
    await iconClose.first().click({ timeout: 10_000 });
    await settle(page, 200);
    return;
  }
  if (await close.count()) {
    await close.last().click({ timeout: 10_000, force: true });
    await settle(page, 200);
  }
}

export async function waitForAdminShell(page) {
  await page.locator('aside.admin-shell-aside, nav.admin-sidebar-nav').first().waitFor({
    state: 'visible',
    timeout: 20_000,
  });
}
