import assert from 'node:assert/strict';

const local = new Map();
const session = new Map();
globalThis.localStorage = {
  getItem: (key) => (local.has(key) ? local.get(key) : null),
  setItem: (key, value) => local.set(key, String(value)),
  removeItem: (key) => local.delete(key),
};
globalThis.sessionStorage = {
  getItem: (key) => (session.has(key) ? session.get(key) : null),
  setItem: (key, value) => session.set(key, String(value)),
  removeItem: (key) => session.delete(key),
};
globalThis.window = { location: { hostname: 'iconarent.poreiago.com', search: '' } };

const { resolveAdminBootView, resolveInitialAdminView, readAdminView, writeAdminView, forgetAdminView } =
  await import('./adminBootView.js');

const rent = {
  trips_enabled: false,
  rent_enabled: true,
  plan: 'rent',
  mode: 'rent_only',
  office_kind: 'customer',
};
const trips = {
  trips_enabled: true,
  rent_enabled: false,
  plan: 'starter',
  mode: 'trips_only',
  office_kind: 'customer',
};

localStorage.setItem('saas_tenant_id', 'iconarent');

let view = resolveAdminBootView({ tab: 'bookings', rentTab: '', modules: rent });
assert.equal(view.tab, 'fleet_rental');
assert.equal(view.rentTab, 'bookings');
assert.equal(view.rentOnly, true);

view = resolveAdminBootView({ tab: 'fleet_rental', rentTab: 'bookings', modules: rent });
assert.equal(view.tab, 'fleet_rental');
assert.equal(view.rentTab, 'bookings');

view = resolveAdminBootView({ tab: 'routes', modules: rent });
assert.equal(view.tab, 'fleet_rental');
assert.equal(view.rentTab, 'clients');

view = resolveAdminBootView({ tab: 'bookings', modules: trips });
assert.equal(view.tab, 'bookings');
assert.equal(view.rentOnly, false);

view = resolveAdminBootView({ tab: 'dashboard', modules: null });
assert.equal(view.tab, 'dashboard');
assert.equal(view.rentOnly, false);

writeAdminView('fleet_rental', 'bookings');
assert.deepEqual(readAdminView(), { tab: 'fleet_rental', rentTab: 'bookings' });

view = resolveInitialAdminView(null, { modules: rent, search: '' });
assert.equal(view.tab, 'fleet_rental');
assert.equal(view.rentTab, 'bookings');

view = resolveInitialAdminView(null, {
  modules: rent,
  search: '?tab=bookings',
});
assert.equal(view.tab, 'fleet_rental');
assert.equal(view.rentTab, 'bookings');

view = resolveInitialAdminView(null, {
  modules: rent,
  search: '?tab=fleet_rental&rentTab=paperwork',
});
assert.equal(view.tab, 'fleet_rental');
assert.equal(view.rentTab, 'paperwork');

view = resolveInitialAdminView(null, {
  modules: trips,
  search: '?tab=live_map',
});
assert.equal(view.tab, 'fleet_live_map');

window.location.hostname = 'achilliotravel.com';
assert.equal(readAdminView(), null);
window.location.hostname = 'iconarent.poreiago.com';
forgetAdminView();
assert.equal(readAdminView(), null);

console.log('adminBootView: OK');
