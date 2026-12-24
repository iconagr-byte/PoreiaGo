/**
 * Remember the Back Office screen across refresh.
 * A rent-only office must reopen Κρατήσεις /rent, not the bus bookings hub.
 */

import { readCachedAdminOfficeModules } from './officeModulesCache.js';
import { officeModeFromModules } from './officeDesignPages.js';
import { isAdminTabAllowedForOfficeMode } from './sidebarNav.js';
import { DEFAULT_RENT_DESK_TAB, sanitizeRentDeskTab } from './rentDeskNav.js';
import { canonicalAdminTab } from './adminTabAliases.js';

const VIEW_KEY = 'poreiago_admin_view_v1';

function viewScope() {
  let tenant = '';
  try {
    tenant = localStorage.getItem('saas_tenant_id') || '';
  } catch {
    tenant = '';
  }
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  return `${tenant}|${host}`;
}

export function readAdminView() {
  try {
    const raw = sessionStorage.getItem(VIEW_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.scope !== viewScope()) return null;
    const tab = typeof parsed.tab === 'string' ? parsed.tab : '';
    const rentTab = typeof parsed.rentTab === 'string' ? parsed.rentTab : '';
    if (!tab && !rentTab) return null;
    return { tab, rentTab };
  } catch {
    return null;
  }
}

export function writeAdminView(tab, rentTab) {
  try {
    sessionStorage.setItem(
      VIEW_KEY,
      JSON.stringify({
        scope: viewScope(),
        tab: String(tab || ''),
        rentTab: String(rentTab || ''),
      }),
    );
  } catch {
    /* ignore quota / private mode */
  }
}

export function forgetAdminView() {
  try {
    sessionStorage.removeItem(VIEW_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * First paint for a rent-only office.
 * `bookings` is the bus ticket desk — on rent it means Κρατήσεις /rent.
 */
export function resolveAdminBootView({ tab, rentTab, modules } = {}) {
  const known = Boolean(modules && typeof modules.trips_enabled === 'boolean');
  const rentOnly = known && officeModeFromModules(modules) === 'rent_only';
  let nextTab = canonicalAdminTab(tab) || 'dashboard';
  let nextRent = rentTab || '';

  if (rentOnly) {
    if (nextTab === 'bookings') {
      nextTab = 'fleet_rental';
      nextRent = 'bookings';
    } else if (!isAdminTabAllowedForOfficeMode(nextTab, 'rent_only')) {
      nextTab = 'fleet_rental';
    }
  }

  return {
    tab: nextTab,
    rentTab: sanitizeRentDeskTab(nextRent || DEFAULT_RENT_DESK_TAB),
    rentOnly,
  };
}

/** URL wins, then in-app navigation state, then the last screen of this office. */
export function resolveInitialAdminView(state, { modules, saved, search } = {}) {
  const params = new URLSearchParams(
    search ?? (typeof window !== 'undefined' ? window.location.search : ''),
  );
  const queryTab = params.get('tab') || '';
  const queryRent = params.get('rentTab') || params.get('fleetRentalTab') || '';
  const remembered = saved !== undefined ? saved : readAdminView();
  const knownModules = modules !== undefined ? modules : readCachedAdminOfficeModules();
  let tab = canonicalAdminTab(queryTab || state?.activeTab || remembered?.tab || 'dashboard');
  const rentTab = queryRent || state?.fleetRentalTab || remembered?.rentTab || '';
  if ((queryRent || state?.fleetRentalTab) && (!queryTab || queryTab === 'bookings')) {
    tab = 'fleet_rental';
  }
  return resolveAdminBootView({ tab, rentTab, modules: knownModules });
}
