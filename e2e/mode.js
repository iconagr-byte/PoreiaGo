/** Execution mode helpers for the Playwright QA crawl. */

export function liveBaseUrl() {
  return String(process.env.E2E_BASE_URL || '').trim().replace(/\/$/, '');
}

export function isLiveMode() {
  return Boolean(liveBaseUrl());
}

export function isMockedMode() {
  return !isLiveMode();
}

export function adminCredentials() {
  const email = String(process.env.E2E_ADMIN_EMAIL || '').trim();
  const password = String(process.env.E2E_ADMIN_PASSWORD || '');
  if (!email || !password) return null;
  return { email, password };
}

export function localOrigin() {
  const port = String(process.env.E2E_PORT || '5173');
  return `http://127.0.0.1:${port}`;
}

export function resolvedBaseUrl() {
  return liveBaseUrl() || localOrigin();
}
