import { defineConfig, devices } from '@playwright/test';
import { isLiveMode, localOrigin, resolvedBaseUrl } from './e2e/mode.js';

const live = isLiveMode();
const baseURL = resolvedBaseUrl();

export default defineConfig({
  testDir: './e2e/tests',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 360_000,
  expect: { timeout: 15_000 },
  reporter: [
    ['list'],
    ['html', { outputFolder: 'e2e-report/html', open: 'never' }],
    ['json', { outputFile: 'e2e-report/results.json' }],
    ['./e2e/reporter.js'],
  ],
  outputDir: 'e2e-report/artifacts',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    viewport: { width: 1440, height: 900 },
    locale: 'el-GR',
    ignoreHTTPSErrors: true,
    actionTimeout: 15_000,
    navigationTimeout: 45_000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: live
    ? undefined
    : {
        command:
          process.env.E2E_USE_PREVIEW === '1'
            ? `npm run build && npm run preview -- --host 127.0.0.1 --port ${process.env.E2E_PORT || '5173'}`
            : `npm run dev -- --host 127.0.0.1 --port ${process.env.E2E_PORT || '5173'}`,
        url: localOrigin(),
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
