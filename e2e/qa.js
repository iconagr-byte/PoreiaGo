/** Per-page QA collectors: JS errors, console.error, failed API calls, blank screens. */

import { isLiveMode, isMockedMode } from './mode.js';

const CONSOLE_ALLOWLIST = [
  /Download the React DevTools/i,
  /\[vite\]/i,
  /Failed to load resource/i,
  /net::ERR_/i,
  /WebSocket/i,
  /websocket/i,
  /mapbox/i,
  /Mapbox/i,
  /leaflet/i,
  /OpenStreetMap/i,
  /tile\.openstreetmap/i,
  /googleapis/i,
  /gstatic/i,
  /google\.com\/maps/i,
  /ResizeObserver loop/i,
  /favicon\.ico/i,
  /Third-party cookie/i,
  /Permissions-Policy/i,
  /ERR_BLOCKED_BY_CLIENT/i,
];

const PAGEERROR_ALLOWLIST = [/mapbox/i, /Mapbox/i, /leaflet/i];

const API_PATH = /^\/(api\/|admin\/(scan|boarding|offline-manifest|sms)|telemetry|health|ws)/;

const AUTH_GATE_PATH = /\/(auth|login|session|me|customer|driver|mailbox|email|bookings|wallet|partner)/i;

function isApiUrl(url, baseURL) {
  try {
    const parsed = new URL(url);
    const base = baseURL ? new URL(baseURL) : null;
    if (base && parsed.origin !== base.origin && !parsed.pathname.startsWith('/api/')) {
      return false;
    }
    return API_PATH.test(parsed.pathname);
  } catch {
    return false;
  }
}

function isExpectedAuthGate(status, url, { authenticated }) {
  if (status !== 401 && status !== 403) return false;
  if (authenticated) return false;
  return AUTH_GATE_PATH.test(url) || /\/api\//.test(url);
}

function isExpectedLivePlaceholder404(status, url) {
  if (!isLiveMode() || status !== 404) return false;
  return /e2e-(trip|booking|token|vehicle|driver)/.test(url);
}

export function createQaCollector(page, { baseURL, authenticated = false } = {}) {
  const state = {
    pageErrors: [],
    consoleErrors: [],
    failedRequests: [],
    authenticated,
  };

  page.on('pageerror', (error) => {
    const message = String(error?.message || error);
    if (PAGEERROR_ALLOWLIST.some((re) => re.test(message))) return;
    state.pageErrors.push(message);
  });

  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (CONSOLE_ALLOWLIST.some((re) => re.test(text))) return;
    state.consoleErrors.push(text);
  });

  page.on('response', (response) => {
    const status = response.status();
    if (status < 400) return;
    const url = response.url();
    if (!isApiUrl(url, baseURL)) return;
    if (isExpectedAuthGate(status, url, state)) return;
    if (isExpectedLivePlaceholder404(status, url)) return;
    if (isMockedMode() && (status === 401 || status === 403)) {
      // Mocked mode should never hit auth gates; treat as a mock miss.
    }
    state.failedRequests.push({
      status,
      method: response.request().method(),
      url,
    });
  });

  return {
    markAuthenticated() {
      state.authenticated = true;
    },
    snapshot() {
      return {
        pageErrors: [...state.pageErrors],
        consoleErrors: [...state.consoleErrors],
        failedRequests: [...state.failedRequests],
      };
    },
    reset() {
      state.pageErrors = [];
      state.consoleErrors = [];
      state.failedRequests = [];
    },
    async assertHealthy(label) {
      const issues = [];
      const root = page.locator('#root');
      const rootCount = await root.count();
      if (!rootCount) issues.push('missing #root');
      else {
        await root
          .locator(':scope > *')
          .first()
          .waitFor({ state: 'attached', timeout: 8_000 })
          .catch(() => {});
        const childCount = await root.locator(':scope > *').count();
        if (!childCount) issues.push('blank #root');
      }

      const bodyText = ((await page.locator('body').innerText().catch(() => '')) || '').trim();
      if (bodyText.length < 8) issues.push('blank screen (no visible text)');
      if (bodyText.includes('Κάτι πήγε στραβά στη σελίδα')) {
        issues.push('React error boundary');
      }

      const snap = this.snapshot();
      if (snap.pageErrors.length) {
        issues.push(`pageerror: ${snap.pageErrors.join(' | ')}`);
      }
      if (snap.consoleErrors.length) {
        issues.push(`console.error: ${snap.consoleErrors.join(' | ')}`);
      }
      if (snap.failedRequests.length) {
        issues.push(
          `HTTP ${snap.failedRequests
            .map((r) => `${r.status} ${r.method} ${r.url}`)
            .join(' | ')}`,
        );
      }

      return {
        label,
        ok: issues.length === 0,
        issues,
        ...snap,
        url: page.url(),
      };
    },
  };
}
