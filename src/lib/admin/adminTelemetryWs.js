/**
 * Admin telemetry WebSockets — never put the JWT in the URL.
 * Auth is a first JSON frame after connect: { type: 'auth', token }.
 */
import { buildWsUrl } from '../wsUrl.js';

function readAdminToken() {
  try {
    return localStorage.getItem('saas_access_token') || '';
  } catch {
    return '';
  }
}

export const ADMIN_WS_AUTH_TYPE = 'auth';

export function buildAdminTelemetryWsUrl(path, query = {}) {
  const safeQuery = { ...(query || {}) };
  delete safeQuery.token;
  delete safeQuery.access_token;
  delete safeQuery.jwt;
  return buildWsUrl(path, safeQuery);
}

export function adminWsUrlContainsToken(url) {
  try {
    const parsed = new URL(url, 'https://www.poreiago.com');
    return (
      parsed.searchParams.has('token') ||
      parsed.searchParams.has('access_token') ||
      parsed.searchParams.has('jwt')
    );
  } catch {
    return /[?&](token|access_token|jwt)=/i.test(String(url || ''));
  }
}

export function nextWsBackoffMs(attempt, { baseMs = 1000, maxMs = 30000 } = {}) {
  const n = Math.max(0, Number(attempt) || 0);
  return Math.min(maxMs, baseMs * 2 ** n);
}

/**
 * Open an admin telemetry socket and authenticate with a first message.
 * Query strings never include the admin token.
 */
export function connectAdminTelemetryWs(path, query, handlers = {}) {
  const url = buildAdminTelemetryWsUrl(path, query);
  const ws = new WebSocket(url);
  const token = readAdminToken();

  ws.addEventListener('open', () => {
    if (token) {
      try {
        ws.send(JSON.stringify({ type: ADMIN_WS_AUTH_TYPE, token }));
      } catch {
        /* socket already closing */
      }
    }
    handlers.onOpen?.(ws);
  });
  if (handlers.onMessage) ws.addEventListener('message', handlers.onMessage);
  if (handlers.onClose) ws.addEventListener('close', handlers.onClose);
  if (handlers.onError) ws.addEventListener('error', handlers.onError);
  return ws;
}
