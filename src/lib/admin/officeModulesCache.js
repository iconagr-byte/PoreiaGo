/** Last office contract the Back Office painted, so F5 does not flash the bus menu. */

const STORAGE_KEY = 'poreiago_admin_office_modules_v1';

function cacheScope() {
  let tenant = '';
  try {
    tenant = localStorage.getItem('saas_tenant_id') || '';
  } catch {
    tenant = '';
  }
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  return `${tenant}|${host}`;
}

function asModules(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.trips_enabled !== 'boolean' || typeof raw.rent_enabled !== 'boolean') return null;
  return {
    trips_enabled: raw.trips_enabled,
    rent_enabled: raw.rent_enabled,
    plan: String(raw.plan || 'starter'),
    mode: String(raw.mode || ''),
    tenant_slug: raw.tenant_slug ? String(raw.tenant_slug) : null,
    office_kind: String(raw.office_kind || 'customer'),
  };
}

export function readCachedAdminOfficeModules() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.scope !== cacheScope()) return null;
    return asModules(parsed.modules);
  } catch {
    return null;
  }
}

export function writeCachedAdminOfficeModules(modules) {
  const safe = asModules(modules);
  if (!safe) return;
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ scope: cacheScope(), modules: safe }),
    );
  } catch {
    /* ignore quota / private mode */
  }
}

export function forgetCachedAdminOfficeModules() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}
