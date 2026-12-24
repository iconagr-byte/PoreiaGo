/** Canonical admin tab ids, including legacy deep-link aliases. */

const TAB_ALIASES = {
  live_map: 'fleet_live_map',
  'live-map': 'fleet_live_map',
  livemap: 'fleet_live_map',
  live_tracking: 'fleet_live_map',
};

export function canonicalAdminTab(tab) {
  const id = String(tab || '').trim();
  if (!id) return '';
  return TAB_ALIASES[id] || TAB_ALIASES[id.toLowerCase()] || id;
}

export function isFleetLiveMapTab(tab) {
  return canonicalAdminTab(tab) === 'fleet_live_map';
}
