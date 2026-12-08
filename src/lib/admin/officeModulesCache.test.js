import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key),
};
globalThis.window = { location: { hostname: 'iconarent.poreiago.com' } };

const {
  readCachedAdminOfficeModules,
  writeCachedAdminOfficeModules,
  forgetCachedAdminOfficeModules,
} = await import('./officeModulesCache.js');
const { officeModeFromModules } = await import('./officeDesignPages.js');

localStorage.setItem('saas_tenant_id', 'iconarent');
const rent = {
  trips_enabled: false,
  rent_enabled: true,
  plan: 'rent',
  mode: 'rent_only',
  tenant_slug: 'iconarent',
  office_kind: 'customer',
};
writeCachedAdminOfficeModules(rent);
const read = readCachedAdminOfficeModules();
assert.equal(read.trips_enabled, false);
assert.equal(read.rent_enabled, true);
assert.equal(officeModeFromModules(read), 'rent_only');

window.location.hostname = 'achilliotravel.com';
assert.equal(readCachedAdminOfficeModules(), null);
window.location.hostname = 'iconarent.poreiago.com';
assert.equal(readCachedAdminOfficeModules().mode, 'rent_only');

localStorage.setItem('saas_tenant_id', 'other-office');
assert.equal(readCachedAdminOfficeModules(), null);
localStorage.setItem('saas_tenant_id', 'iconarent');
forgetCachedAdminOfficeModules();
assert.equal(readCachedAdminOfficeModules(), null);

console.log('officeModulesCache: OK');
