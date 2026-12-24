import { afterEach, describe, expect, it, vi } from 'vitest';

globalThis.window = {
  location: { protocol: 'https:', host: 'www.poreiago.com' },
};
globalThis.localStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};
const sessionStore = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (sessionStore.has(k) ? sessionStore.get(k) : null),
  setItem: (k, v) => {
    sessionStore.set(k, String(v));
  },
  removeItem: (k) => {
    sessionStore.delete(k);
  },
};

const {
  adminWsUrlContainsToken,
  buildAdminTelemetryWsUrl,
  maintainAdminTelemetryWs,
  nextWsBackoffMs,
  WS_HANDSHAKE_FAILURE_LIMIT,
  WS_RECONNECT_DELAYS_MS,
} = await import('./adminTelemetryWs.js');

function createFakeSocket() {
  const listeners = { open: [], close: [], error: [], message: [] };
  return {
    readyState: 0,
    addEventListener(type, fn) {
      listeners[type]?.push(fn);
    },
    send() {},
    close() {
      this.readyState = 3;
      listeners.close.forEach((fn) => fn({}));
    },
    emit(type, ev = {}) {
      if (type === 'open') this.readyState = 1;
      listeners[type]?.forEach((fn) => fn(ev));
    },
  };
}

describe('admin telemetry websocket URLs', () => {
  it('never puts the admin token in the query string', () => {
    const url = buildAdminTelemetryWsUrl('/ws/admin/telemetry/alerts', {
      tenant_id: 'office-1',
      token: 'secret-admin-jwt',
      access_token: 'secret-admin-jwt',
    });
    expect(url).toContain('/ws/admin/telemetry/alerts');
    expect(url).toContain('tenant_id=office-1');
    expect(adminWsUrlContainsToken(url)).toBe(false);
    expect(url).not.toContain('secret-admin-jwt');
  });

  it('backs off reconnects on the 5s → 15s → 45s → 120s schedule', () => {
    expect(WS_RECONNECT_DELAYS_MS).toEqual([5000, 15000, 45000, 120000]);
    expect(nextWsBackoffMs(0)).toBe(5000);
    expect(nextWsBackoffMs(1)).toBe(15000);
    expect(nextWsBackoffMs(2)).toBe(45000);
    expect(nextWsBackoffMs(3)).toBe(120000);
    expect(nextWsBackoffMs(9)).toBe(120000);
  });
});

describe('admin telemetry websocket reconnect cap', () => {
  afterEach(() => {
    vi.useRealTimers();
    sessionStore.clear();
  });

  it('stops after 3 consecutive handshake failures and retries on online', () => {
    vi.useFakeTimers();
    const sockets = [];
    const connect = vi.fn((_path, _query, handlers) => {
      const socket = createFakeSocket();
      socket.addEventListener('open', () => handlers.onOpen?.(socket));
      socket.addEventListener('close', (ev) => handlers.onClose?.(ev));
      sockets.push(socket);
      return socket;
    });
    const onlineTarget = {
      listeners: {},
      addEventListener(type, fn) {
        this.listeners[type] = fn;
      },
      removeEventListener(type) {
        delete this.listeners[type];
      },
    };
    const onGiveUp = vi.fn();

    const session = maintainAdminTelemetryWs({
      path: '/ws/admin/telemetry/alerts',
      query: { tenant_id: 'office-1', token: 'must-not-leak' },
      connect,
      onlineTarget,
      onGiveUp,
    });

    expect(connect).toHaveBeenCalledTimes(1);
    sockets[0].emit('close');
    expect(session.gaveUp).toBe(false);

    vi.advanceTimersByTime(4999);
    expect(connect).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(connect).toHaveBeenCalledTimes(2);

    sockets[1].emit('close');
    vi.advanceTimersByTime(15000);
    expect(connect).toHaveBeenCalledTimes(3);

    sockets[2].emit('close');
    expect(session.gaveUp).toBe(true);
    expect(onGiveUp).toHaveBeenCalledTimes(1);
    expect(WS_HANDSHAKE_FAILURE_LIMIT).toBe(3);

    vi.advanceTimersByTime(120000);
    expect(connect).toHaveBeenCalledTimes(3);

    onlineTarget.listeners.online();
    expect(connect).toHaveBeenCalledTimes(4);
    expect(session.gaveUp).toBe(false);

    session.stop();
  });

  it('keeps backing off after a successful open that later drops', () => {
    vi.useFakeTimers();
    const sockets = [];
    const connect = vi.fn((_path, _query, handlers) => {
      const socket = createFakeSocket();
      socket.addEventListener('open', () => handlers.onOpen?.(socket));
      socket.addEventListener('close', (ev) => handlers.onClose?.(ev));
      sockets.push(socket);
      return socket;
    });

    const session = maintainAdminTelemetryWs({
      path: '/ws/telemetry/egress/office-1',
      connect,
      onlineTarget: null,
    });

    sockets[0].emit('open');
    sockets[0].emit('close');
    vi.advanceTimersByTime(5000);
    expect(connect).toHaveBeenCalledTimes(2);

    sockets[1].emit('open');
    sockets[1].emit('close');
    vi.advanceTimersByTime(5000);
    expect(connect).toHaveBeenCalledTimes(3);
    expect(session.gaveUp).toBe(false);

    session.stop();
  });
});
