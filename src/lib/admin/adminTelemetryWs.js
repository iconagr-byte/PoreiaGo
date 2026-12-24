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

/** 5s → 15s → 45s → 120s, then stay at the cap. */
export const WS_RECONNECT_DELAYS_MS = [5000, 15000, 45000, 120000];

/** Stop retrying after this many consecutive closes where `onopen` never fired. */
export const WS_HANDSHAKE_FAILURE_LIMIT = 3;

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

export function nextWsBackoffMs(attempt, delays = WS_RECONNECT_DELAYS_MS) {
  const steps = Array.isArray(delays) && delays.length ? delays : WS_RECONNECT_DELAYS_MS;
  const n = Math.max(0, Number(attempt) || 0);
  return steps[Math.min(n, steps.length - 1)];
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

function defaultOnlineTarget() {
  if (typeof window !== 'undefined' && window.addEventListener) return window;
  return null;
}

const WS_UNAVAILABLE_KEY = 'poreiago_admin_ws_unavailable_v1';

export function adminTelemetryWsMarkedUnavailable() {
  try {
    return sessionStorage.getItem(WS_UNAVAILABLE_KEY) === '1';
  } catch {
    return false;
  }
}

function markAdminTelemetryWsUnavailable() {
  try {
    sessionStorage.setItem(WS_UNAVAILABLE_KEY, '1');
  } catch {
    /* ignore */
  }
}

function clearAdminTelemetryWsUnavailable() {
  try {
    sessionStorage.removeItem(WS_UNAVAILABLE_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Keep an admin telemetry socket alive without flooding the console.
 * Handshake failures (close before `open`) back off, then stop after
 * {@link WS_HANDSHAKE_FAILURE_LIMIT} consecutive misses so HTTP polling
 * can continue until a refresh or `online` event.
 */
export function maintainAdminTelemetryWs({
  path,
  query,
  handlers = {},
  onGiveUp,
  connect = connectAdminTelemetryWs,
  schedule = (fn, ms) => setTimeout(fn, ms),
  cancel = (id) => clearTimeout(id),
  onlineTarget = defaultOnlineTarget(),
} = {}) {
  let stopped = false;
  let gaveUp = false;
  let opened = false;
  let handshakeFails = 0;
  let delayIndex = 0;
  let timer = null;
  let socket = null;
  let connSeq = 0;

  const clearTimer = () => {
    if (timer != null) {
      cancel(timer);
      timer = null;
    }
  };

  const dropSocket = () => {
    connSeq += 1;
    if (!socket) return;
    const current = socket;
    socket = null;
    try {
      current.close();
    } catch {
      /* ignore */
    }
  };

  const scheduleReconnect = () => {
    if (stopped || gaveUp) return;
    clearTimer();
    const wait = nextWsBackoffMs(delayIndex);
    delayIndex = Math.min(delayIndex + 1, WS_RECONNECT_DELAYS_MS.length - 1);
    timer = schedule(() => {
      timer = null;
      openSocket();
    }, wait);
  };

  const noteHandshakeFailure = () => {
    handshakeFails += 1;
    if (handshakeFails >= WS_HANDSHAKE_FAILURE_LIMIT) {
      gaveUp = true;
      markAdminTelemetryWsUnavailable();
      onGiveUp?.();
      return;
    }
    scheduleReconnect();
  };

  const openSocket = () => {
    if (stopped || gaveUp) return;
    opened = false;
    dropSocket();
    const seq = connSeq;
    try {
      socket = connect(path, query, {
        onOpen: (ws) => {
          if (stopped || seq !== connSeq) return;
          opened = true;
          handshakeFails = 0;
          delayIndex = 0;
          clearAdminTelemetryWsUnavailable();
          handlers.onOpen?.(ws);
        },
        onMessage: handlers.onMessage,
        onError: handlers.onError,
        onClose: (ev) => {
          if (stopped || seq !== connSeq) return;
          socket = null;
          handlers.onClose?.(ev);
          if (!opened) {
            noteHandshakeFailure();
            return;
          }
          opened = false;
          scheduleReconnect();
        },
      });
    } catch {
      socket = null;
      noteHandshakeFailure();
    }
  };

  const retryFromIdle = () => {
    if (stopped) return;
    gaveUp = false;
    handshakeFails = 0;
    delayIndex = 0;
    opened = false;
    clearTimer();
    openSocket();
  };

  const onOnline = () => {
    retryFromIdle();
  };

  if (onlineTarget?.addEventListener) {
    onlineTarget.addEventListener('online', onOnline);
  }

  if (adminTelemetryWsMarkedUnavailable()) {
    gaveUp = true;
    onGiveUp?.();
  } else {
    openSocket();
  }

  return {
    get socket() {
      return socket;
    },
    get gaveUp() {
      return gaveUp;
    },
    retry: retryFromIdle,
    stop() {
      stopped = true;
      clearTimer();
      if (onlineTarget?.removeEventListener) {
        onlineTarget.removeEventListener('online', onOnline);
      }
      dropSocket();
    },
  };
}
