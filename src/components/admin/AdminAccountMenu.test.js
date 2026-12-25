import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const menu = readFileSync(join(here, 'AdminAccountMenu.jsx'), 'utf8');
const center = readFileSync(join(here, 'AdminSecurityCenter.jsx'), 'utf8');
const api = readFileSync(join(here, '../../services/adminSecurityApi.js'), 'utf8');

describe('Admin account security menu', () => {
  it('wires live security actions instead of decorative labels', () => {
    expect(menu).toContain('security_center');
    expect(menu).toContain('logout_all');
    expect(menu).toContain('logoutCurrentSession');
    expect(menu).toContain('fetchSecurityOverview');
    expect(center).toContain('confirmMfaEnroll');
    expect(center).toContain('changeOwnPassword');
    expect(center).toContain('revokeSecuritySession');
    expect(api).toContain('/api/v1/auth/security/sessions/revoke-all');
    expect(api).toContain('/api/v1/auth/logout');
  });
});
