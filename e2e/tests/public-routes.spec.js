import { test, expect } from '@playwright/test';
import { PUBLIC_PARAM_ROUTES, PUBLIC_ROUTES } from '../catalog.js';
import { installMockApi } from '../mock-api.js';
import { isMockedMode } from '../mode.js';
import { createQaCollector } from '../qa.js';
import { visitPath } from '../crawl.js';

test.describe('Public storefront QA crawl', () => {
  test('visits every public route without crashes or failed APIs', async ({ page, baseURL }) => {
    if (isMockedMode()) await installMockApi(page);
    const qa = createQaCollector(page, { baseURL, authenticated: false });
    const results = [];

    for (const route of [...PUBLIC_ROUTES, ...PUBLIC_PARAM_ROUTES]) {
      qa.reset();
      await visitPath(page, route.path);
      const health = await qa.assertHealthy(`public:${route.id}`);
      results.push({ route: route.path, name: route.name, ...health });
      console.log(
        `[QA] ${health.ok ? 'PASS' : 'FAIL'}  public  ${route.path}  ${route.name}`,
      );
      if (!health.ok) console.log(`       ${health.issues.join(' | ')}`);
    }

    const failed = results.filter((row) => !row.ok);
    expect(failed, failed.map((row) => `${row.route}: ${row.issues.join('; ')}`).join('\n')).toEqual(
      [],
    );
  });
});
