import { describe, expect, it } from 'vitest';

globalThis.window = {
  location: { protocol: 'https:', host: 'www.poreiago.com' },
};
globalThis.localStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

const {
  adminWsUrlContainsToken,
  buildAdminTelemetryWsUrl,
  nextWsBackoffMs,
} = await import('./adminTelemetryWs.js');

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

  it('backs off reconnects instead of spinning', () => {
    expect(nextWsBackoffMs(0)).toBe(1000);
    expect(nextWsBackoffMs(3)).toBe(8000);
    expect(nextWsBackoffMs(10)).toBe(30000);
  });
});
