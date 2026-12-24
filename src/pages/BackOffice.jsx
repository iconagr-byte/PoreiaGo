import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { deleteLostItem, fetchAllLostItems, updateLostItemStatus } from '../services/lostItemsApi.js';
import {
  loadCustomersByService,
  getCustomerByEmail,
  syncCustomersFromBookings,
  syncCustomersFromRentalBookings,
  hydrateCustomersFromServer,
  preferDisplayName,
  CUSTOMER_SERVICE_BUSES,
  CUSTOMER_SERVICE_RENT,
} from '../lib/customers/customerStore.js';
import { fetchRentalBookings, fetchRentalSummary } from '../services/fleetRentalApi.js';
import { loadBookings, cancelBooking, deleteBooking } from '../lib/ticketing/bookingStore.js';
import { patchAdminBooking } from '../services/adminBookingsApi.js';
import { loadMergedBookings } from '../lib/ticketing/bookingMerge.js';
import { subscribeOfficeCatalogSync } from '../lib/ticketing/bookingSyncEvents.js';
import { LIVE_REFRESH_MS } from '../lib/liveRefresh.js';
import { ensureDriverSession } from '../services/ticketingApi.js';
import BookingDetailPanel from '../components/booking/BookingDetailPanel.jsx';
import RecordCashPaymentModal from '../components/admin/RecordCashPaymentModal.jsx';
import FiscalMarkCell from '../components/admin/FiscalMarkCell.jsx';
import toast, { Toaster } from 'react-hot-toast';
import FleetLiveMapWebSocket from '../components/admin/FleetLiveMapWebSocket.jsx';
import DriverChatDashboardWidget from '../components/admin/DriverChatDashboardWidget.jsx';
import AdminNotificationBell from '../components/admin/AdminNotificationBell.jsx';
import AdminMailHeaderButton from '../components/admin/AdminMailHeaderButton.jsx';
import AdminLanguageSwitcher from '../components/admin/AdminLanguageSwitcher.jsx';
import AdminAccountMenu from '../components/admin/AdminAccountMenu.jsx';
import { useUiLang } from '../hooks/useUiLang.js';
import OfficeWalletShareCard from '../components/admin/OfficeWalletShareCard.jsx';
import { FleetTelemetryProvider } from '../context/FleetTelemetryContext.jsx';
import ImpersonationBanner from '../components/admin/ImpersonationBanner.jsx';
import SettingsHub from '../components/admin/SettingsHub.jsx';
import AddCustomerModal from '../components/admin/AddCustomerModal.jsx';
import CustomersCrmPanel from '../components/admin/CustomersCrmPanel.jsx';
import AdminMobileNavDrawer from '../components/admin/AdminMobileNavDrawer.jsx';
import { canRecordCashPayment } from '../lib/bookingDisplay.js';
import { recordCashPayment } from '../lib/ticketing/bookingStore.js';
import { DEFAULT_PAYMENT_SECURITY } from '../lib/payments/paymentSecurity.js';
import { deleteTrip as removeTripFromStore, loadTrips, getTripById } from '../lib/trips/tripStore.js';
import { hydrateTripsFromServer } from '../services/tripsSyncApi.js';
import { ticketPrintPath } from '../lib/ticketing/printTicket.js';
import { bookingCoverUrl, tripCoverUrl } from '../lib/trips/tripPhotos.js';
import {
  getTripMarket,
  MARKET_DOMESTIC,
  MARKET_INTERNATIONAL,
  MARKET_LABELS,
} from '../lib/trips/tripMarket.js';
import {
  createMaintenanceEvent,
  fetchFleetAlerts,
  fetchFleetCostReport,
  fetchFleetDashboard,
  fetchFleetDepreciation,
  deleteFleetVehicle,
  fetchFleetVehicles,
  fetchMaintenanceEvents,
  scanFleetAlerts,
  uploadMaintenanceAttachment,
} from '../services/platformApi.js';
import { clearSaasSession, getSaasToken } from '../services/saasApi.js';
import { DEFAULT_TENANT_SETTINGS_TAB, DEFAULT_PLATFORM_TAB, sanitizeSettingsSubTab } from '../lib/admin/settingsTabs.js';
import { DEFAULT_RENT_DESK_TAB, sanitizeRentDeskTab } from '../lib/admin/rentDeskNav.js';
import {
  DEFAULT_FLEET_OPS_TAB,
  isFleetOpsSubTab,
  sanitizeFleetOpsSubTab,
} from '../lib/admin/fleetOpsHub.js';
import {
  DEFAULT_BUSES_HUB_TAB,
  sanitizeBusesHubTab,
  shouldRenderBusesHub,
} from '../lib/admin/busesHub.js';
import OfficeBrandMark from '../components/storefront/OfficeBrandMark.jsx';
import OfficeLogoChangeModal from '../components/admin/OfficeLogoChangeModal.jsx';
import AddFleetVehicleModal from '../components/admin/AddFleetVehicleModal.jsx';
import FleetVehiclesBoard from '../components/admin/FleetVehiclesBoard.jsx';
import { isSaasSuperAdmin, isSaasTokenExpired } from '../lib/saasJwt.js';
import { exportTripManifestPdf } from '../lib/manifest/exportManifestPdf.js';
import FleetAlertsPanel from '../components/admin/FleetAlertsPanel.jsx';
import FleetOpsHubNav from '../components/admin/fleet/FleetOpsHubNav.jsx';
import FleetOpsHub from '../components/admin/fleet/FleetOpsHub.jsx';
import RentDeskHub from '../components/admin/fleet/RentDeskHub.jsx';
import BusesHub from '../components/admin/BusesHub.jsx';
import AdminMenuFade from '../components/admin/AdminMenuFade.jsx';
import EmailHub from '../components/admin/email/EmailHub.jsx';
import EmailTemplatesPage from '../components/admin/email/EmailTemplatesPage.jsx';
import OfficeSetupWizard, {
  isOfficeSetupComplete,
} from '../components/admin/OfficeSetupWizard.jsx';
import OfficeSetupChecklist from '../components/admin/OfficeSetupChecklist.jsx';
import { applyStitchTemplate } from '../lib/email/stitchTemplates.js';
import DriversHub from '../components/admin/DriversHub.jsx';
import DriverChatInbox from '../components/admin/DriverChatInbox.jsx';
import BusSetupTools from '../components/admin/BusSetupTools.jsx';
import LoyaltyRewardsPanel from '../components/admin/LoyaltyRewardsPanel.jsx';
import { LOYALTY_UI_ENABLED } from '../lib/admin/loyaltyUi.js';
import SortableSidebarNav from '../components/admin/SortableSidebarNav.jsx';
import DashboardKpiCard from '../components/admin/DashboardKpiCard.jsx';
import TemplateSearch from '../components/admin/TemplateSearch.jsx';
import { avatarColorClass } from '../lib/admin/avatarColors.js';
import { computeDashboardKpis } from '../lib/admin/dashboardKpis.js';
import '../styles/dashboard-apple.css';
import {
  defaultAdminTabForOfficeMode,
  isAdminTabAllowedForOfficeMode,
} from '../lib/admin/sidebarNav.js';
import {
  DEFAULT_OFFICE_MODULES,
  fetchAdminOfficeModules,
  officeModeFromModules,
  shouldShowRentMenu,
} from '../services/officeModulesApi.js';
import { readCachedAdminOfficeModules } from '../lib/admin/officeModulesCache.js';
import { resolveInitialAdminView, writeAdminView } from '../lib/admin/adminBootView.js';
import { canonicalAdminTab, isFleetLiveMapTab } from '../lib/admin/adminTabAliases.js';

function bootOfficeModules() {
  return readCachedAdminOfficeModules();
}

class FleetLiveMapSafe extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-6 text-sm text-amber-950">
          <p className="font-bold">Ο ζωντανός χάρτης δεν φόρτωσε.</p>
          <p className="mt-1 text-amber-900/80">
            Η τηλεμετρία μπορεί να είναι εκτός σύνδεσης. Ανανεώστε τη σελίδα ή δοκιμάστε ξανά.
          </p>
        </div>
      );
    }
    return <FleetLiveMapWebSocket />;
  }
}

function bookingStatusBadgeClass(status) {
  const s = String(status || '').toLowerCase();
  if (s.includes('επιβεβ') || s.includes('confirm')) {
    return 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200/80';
  }
  if (s.includes('εκκρεμ') || s.includes('pending')) {
    return 'bg-amber-50 text-amber-900 ring-1 ring-amber-200/80';
  }
  if (s.includes('ολοκληρ') || s.includes('complete') || s.includes('checked')) {
    return 'bg-sky-50 text-sky-900 ring-1 ring-sky-200/80';
  }
  if (s.includes('ακυρ') || s.includes('cancel')) {
    return 'bg-rose-50 text-rose-800 ring-1 ring-rose-200/80';
  }
  return 'bg-slate-100 text-slate-700 ring-1 ring-slate-200/80';
}

export default function BackOffice() {
  const navigate = useNavigate();
  const location = useLocation();
  const { t: uiT } = useUiLang();
  const [bootView] = useState(() => resolveInitialAdminView(location.state));
  const [activeTab, setActiveTab] = useState(bootView.tab);
  const [settingsSubTab, setSettingsSubTab] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('sub') || params.get('settingsSubTab');
    const fromState = location.state?.settingsSubTab || location.state?.platformTab;
    if (fromQuery || fromState) {
      return sanitizeSettingsSubTab(fromQuery || fromState, isSaasSuperAdmin());
    }
    return isSaasSuperAdmin() ? DEFAULT_PLATFORM_TAB : DEFAULT_TENANT_SETTINGS_TAB;
  });
  /** Bumped when pinned «Ρυθμίσεις» is clicked — scroll hub to top + reopen rail. */
  const [settingsHubFocusKey, setSettingsHubFocusKey] = useState(0);
  const mainScrollRef = useRef(null);
  const scrollMainHubTop = useCallback((anchorId) => {
    const scrollTop = () => {
      mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      if (anchorId) {
        document.getElementById(anchorId)?.scrollIntoView({
          block: 'start',
          behavior: 'smooth',
        });
      }
    };
    // Defer until hub paints after tab switch (rAF + short fallback).
    requestAnimationFrame(scrollTop);
    window.setTimeout(scrollTop, 80);
  }, []);
  const focusSettingsHub = useCallback(() => {
    setSettingsHubFocusKey((n) => n + 1);
    scrollMainHubTop('settings-hub-top');
  }, [scrollMainHubTop]);
  const focusBusesHub = useCallback(() => {
    scrollMainHubTop('buses-hub-top');
  }, [scrollMainHubTop]);
  const [fleetRentalTab, setFleetRentalTab] = useState(bootView.rentTab);
  const [fleetOpsSubTab, setFleetOpsSubTab] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('fleetOpsTab') || params.get('opsTab');
    const fromState = location.state?.fleetOpsSubTab;
    const tabHint = params.get('tab') || location.state?.activeTab;
    if (isFleetOpsSubTab(fromQuery || fromState)) {
      return sanitizeFleetOpsSubTab(fromQuery || fromState);
    }
    if (isFleetOpsSubTab(tabHint)) return sanitizeFleetOpsSubTab(tabHint);
    return DEFAULT_FLEET_OPS_TAB;
  });
  const [trips, setTrips] = useState(() => loadTrips());

  // Recover trips from durable server catalog when localStorage was wiped/incomplete.
  useEffect(() => {
    let cancelled = false;
    hydrateTripsFromServer()
      .then((result) => {
        if (!cancelled && result?.trips) setTrips(result.trips);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const [routesMarket, setRoutesMarket] = useState(MARKET_DOMESTIC);
  const [lostItems, setLostItems] = useState([]);
  const [lostItemsLoading, setLostItemsLoading] = useState(false);
  const [bookings, setBookings] = useState(() => loadBookings());
  const [bookingsLoading, setBookingsLoading] = useState(false);
  const [chatFocusDriverId, setChatFocusDriverId] = useState(() => {
    const fromQuery = new URLSearchParams(window.location.search).get('driverId');
    return fromQuery || location.state?.driverId || null;
  });
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [customerServiceScope, setCustomerServiceScope] = useState(() =>
    officeModeFromModules(bootOfficeModules() || DEFAULT_OFFICE_MODULES) === 'rent_only'
      ? CUSTOMER_SERVICE_RENT
      : CUSTOMER_SERVICE_BUSES,
  );
  const [customers, setCustomers] = useState(() =>
    loadCustomersByService(
      officeModeFromModules(bootOfficeModules() || DEFAULT_OFFICE_MODULES) === 'rent_only'
        ? CUSTOMER_SERVICE_RENT
        : CUSTOMER_SERVICE_BUSES,
    ),
  );
  const [rentalBookings, setRentalBookings] = useState([]);
  const [addCustomerOpen, setAddCustomerOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [logoModalOpen, setLogoModalOpen] = useState(false);
  const [brandRefreshKey, setBrandRefreshKey] = useState(0);
  const [officeModules, setOfficeModules] = useState(
    () => bootOfficeModules() || DEFAULT_OFFICE_MODULES,
  );
  const [officeModulesReady, setOfficeModulesReady] = useState(() => bootOfficeModules() != null);
  const [rentSummary, setRentSummary] = useState(null);
  const [showOfficeSetup, setShowOfficeSetup] = useState(() => {
    try {
      const q = new URLSearchParams(window.location.search);
      if (q.get('officeSetup') === '1' || q.get('officeSetup') === 'true') return true;
    } catch {
      /* ignore */
    }
    return Boolean(location.state?.officeSetup) || !isOfficeSetupComplete();
  });
  const officeMode = officeModeFromModules(officeModules);
  const rentMenuVisible = shouldShowRentMenu(officeModules);
  const rentOnly = officeMode === 'rent_only';
  const refreshCustomersForScope = (scope = customerServiceScope) => {
    setCustomers(loadCustomersByService(scope));
  };

  useEffect(() => {
    let cancelled = false;
    const scope = rentOnly ? CUSTOMER_SERVICE_RENT : customerServiceScope;
    hydrateCustomersFromServer(scope)
      .then((rows) => {
        if (!cancelled && Array.isArray(rows)) setCustomers(rows);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [rentOnly, customerServiceScope]);

  useEffect(() => {
    if (rentOnly) setCustomerServiceScope(CUSTOMER_SERVICE_RENT);
  }, [rentOnly]);

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      const cached = readCachedAdminOfficeModules();
      if (cached) {
        setOfficeModules(cached);
        setOfficeModulesReady(true);
      } else {
        setOfficeModulesReady(false);
      }
      fetchAdminOfficeModules().then((mods) => {
        if (!cancelled) {
          setOfficeModules(mods);
          setOfficeModulesReady(true);
        }
      });
    };
    refresh();
    window.addEventListener('saas-session-changed', refresh);
    return () => {
      cancelled = true;
      window.removeEventListener('saas-session-changed', refresh);
    };
  }, [location.key]);

  useEffect(() => {
    const onOpenTab = (ev) => {
      const tab = ev?.detail?.tab;
      if (typeof tab !== 'string' || !tab.trim()) return;
      const next = tab.trim();
      if (isFleetOpsSubTab(next)) {
        setFleetOpsSubTab(sanitizeFleetOpsSubTab(next));
        setActiveTab('fleet_ops');
        return;
      }
      setActiveTab(next);
    };
    window.addEventListener('poreiago-open-admin-tab', onOpenTab);
    return () => window.removeEventListener('poreiago-open-admin-tab', onOpenTab);
  }, []);

  useEffect(() => {
    if (!rentOnly) return;
    // Bus ticket desk and rent bookings share the id «bookings».
    if (activeTab === 'bookings') {
      setFleetRentalTab('bookings');
      setActiveTab('fleet_rental');
      return;
    }
    if (!isAdminTabAllowedForOfficeMode(activeTab, officeMode)) {
      setActiveTab(defaultAdminTabForOfficeMode(officeMode));
    }
  }, [rentOnly, officeMode, activeTab]);

  useEffect(() => {
    if (!officeModulesReady) return;
    writeAdminView(activeTab, fleetRentalTab);
    try {
      const url = new URL(window.location.href);
      if (activeTab === 'fleet_rental') {
        url.searchParams.set('tab', 'fleet_rental');
        url.searchParams.set('rentTab', fleetRentalTab || DEFAULT_RENT_DESK_TAB);
      } else if (activeTab) {
        url.searchParams.set('tab', activeTab);
        url.searchParams.delete('rentTab');
        url.searchParams.delete('fleetRentalTab');
      }
      const next = `${url.pathname}${url.search}${url.hash}`;
      const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (next !== current) window.history.replaceState(window.history.state, '', next);
    } catch {
      /* ignore */
    }
  }, [officeModulesReady, activeTab, fleetRentalTab]);

  useEffect(() => {
    if (!officeModulesReady || rentMenuVisible) return;
    if (activeTab === 'fleet_rental') {
      toast.error('Το Rent δεν είναι ενεργό για αυτό το γραφείο');
      setActiveTab('dashboard');
    }
  }, [officeModulesReady, rentMenuVisible, activeTab]);

  useEffect(() => {
    if (LOYALTY_UI_ENABLED) return;
    if (activeTab === 'loyalty') setActiveTab('dashboard');
  }, [activeTab]);

  useEffect(() => {
    if (!rentOnly || activeTab !== 'dashboard') return undefined;
    let cancelled = false;
    fetchRentalSummary()
      .then((data) => {
        if (!cancelled) setRentSummary(data || null);
      })
      .catch(() => {
        if (!cancelled) setRentSummary(null);
      });
    return () => {
      cancelled = true;
    };
  }, [rentOnly, activeTab, location.key]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const tab = canonicalAdminTab(params.get('tab'));
    if (tab) {
      if (rentOnly && tab === 'bookings') {
        setFleetRentalTab('bookings');
        setActiveTab('fleet_rental');
      } else if (isFleetOpsSubTab(tab)) {
        setFleetOpsSubTab(sanitizeFleetOpsSubTab(tab));
        setActiveTab('fleet_ops');
      } else {
        setActiveTab(tab);
      }
    }
    const driverId = params.get('driverId');
    if (driverId) setChatFocusDriverId(driverId);
    const sub = params.get('sub') || params.get('settingsSubTab');
    if (sub) {
      setActiveTab('settings');
      setSettingsSubTab(sanitizeSettingsSubTab(sub, isSaasSuperAdmin()));
    }
    const rentTab = params.get('rentTab') || params.get('fleetRentalTab');
    if (rentTab) {
      setActiveTab('fleet_rental');
      setFleetRentalTab(sanitizeRentDeskTab(rentTab));
    }
    const opsTab = params.get('fleetOpsTab') || params.get('opsTab');
    if (opsTab) {
      setFleetOpsSubTab(sanitizeFleetOpsSubTab(opsTab));
      setActiveTab('fleet_ops');
    }
  }, [location.search, rentOnly]);

  // Legacy deep links (?tab=fleet_kpis etc.) → fleet_ops hub + sub-tab.
  useEffect(() => {
    if (!isFleetOpsSubTab(activeTab)) return;
    setFleetOpsSubTab(sanitizeFleetOpsSubTab(activeTab));
    setActiveTab('fleet_ops');
  }, [activeTab]);

  useEffect(() => {
    const role = localStorage.getItem('userRole');
    const token = getSaasToken();
    if (role !== 'admin' || !token) {
      navigate('/admin/login');
      return;
    }
    if (isSaasTokenExpired(token)) {
      clearSaasSession();
      localStorage.removeItem('userRole');
      navigate('/admin/login', { replace: true, state: { reason: 'session_expired' } });
      return;
    }
    ensureDriverSession();
  }, [navigate]);

  // Legacy debug / short aliases — send leftover state to the live map.
  useEffect(() => {
    const canonical = canonicalAdminTab(activeTab);
    if (canonical && canonical !== activeTab) {
      setActiveTab(canonical);
    }
  }, [activeTab]);

  useEffect(() => {
    if (isSaasSuperAdmin()) return;
    setSettingsSubTab((prev) => sanitizeSettingsSubTab(prev, false));
  }, []);

  useEffect(() => {
    if (location.state?.activeTab) {
      const tab = location.state.activeTab;
      if (tab === 'customers') {
        const scope = rentOnly ? CUSTOMER_SERVICE_RENT : CUSTOMER_SERVICE_BUSES;
        setCustomerServiceScope(scope);
        setCustomers(loadCustomersByService(scope));
        setSelectedCustomer(null);
      }
      setActiveTab(tab);
    }
    if (location.state?.driverId) {
      setChatFocusDriverId(location.state.driverId);
    }
    if (location.state?.settingsSubTab || location.state?.platformTab) {
      setSettingsSubTab(
        sanitizeSettingsSubTab(
          location.state.settingsSubTab || location.state.platformTab,
          isSaasSuperAdmin(),
        ),
      );
    }
    if (location.state?.fleetRentalTab) {
      setFleetRentalTab(sanitizeRentDeskTab(location.state.fleetRentalTab));
    }
    if (location.state?.activeTab === 'email') {
      setEmailIntent({
        hubTab: location.state.emailHubTab || 'mailbox',
        ...(location.state?.connectEmail ? { connectEmail: true } : {}),
        ...(location.state?.emailCompose ? { compose: location.state.emailCompose } : {}),
      });
    }
    {
      let forceSetup = Boolean(location.state?.officeSetup);
      try {
        const q = new URLSearchParams(location.search || '');
        if (q.get('officeSetup') === '1' || q.get('officeSetup') === 'true') forceSetup = true;
      } catch {
        /* ignore */
      }
      if (forceSetup) setShowOfficeSetup(true);
    }
    if (
      location.state?.routesMarket === MARKET_DOMESTIC ||
      location.state?.routesMarket === MARKET_INTERNATIONAL
    ) {
      setRoutesMarket(location.state.routesMarket);
    }
    setTrips(loadTrips());
  }, [location.state?.activeTab, location.state?.settingsSubTab, location.state?.routesMarket, location.key]);

  useEffect(() => {
    if (activeTab !== 'bookings' && activeTab !== 'dashboard') return;
    let cancelled = false;
    setBookingsLoading(true);
    loadMergedBookings()
      .then((merged) => {
        if (!cancelled) setBookings(merged);
      })
      .finally(() => {
        if (!cancelled) setBookingsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, location.key]);

  // Live sync: wallet/native/other-PC deletes appear here without hard refresh.
  useEffect(() => {
    if (activeTab !== 'bookings' && activeTab !== 'dashboard' && activeTab !== 'trips') {
      return undefined;
    }
    let cancelled = false;
    let busy = false;
    const softReloadBookings = async () => {
      if (cancelled || busy) return;
      busy = true;
      try {
        const merged = await loadMergedBookings();
        if (cancelled) return;
        setBookings(merged);
        // Wallet/app delete: close open detail if the row is gone from Postgres.
        setSelectedBooking((prev) => {
          if (!prev) return null;
          const aliases = [prev.id, prev.saasBookingId, prev.pnr, prev.ticketRef]
            .filter(Boolean)
            .map(String);
          const still = merged.find((b) => {
            const keys = [b.id, b.saasBookingId, b.pnr, b.ticketRef]
              .filter(Boolean)
              .map(String);
            return aliases.some((a) => keys.includes(a));
          });
          return still || null;
        });
      } catch {
        /* keep last good list */
      } finally {
        busy = false;
      }
    };
    const softReloadTrips = async () => {
      if (cancelled) return;
      try {
        const result = await hydrateTripsFromServer();
        if (!cancelled && result?.trips) setTrips(result.trips);
        else if (!cancelled) setTrips(loadTrips());
      } catch {
        if (!cancelled) setTrips(loadTrips());
      }
    };
    const unsub = subscribeOfficeCatalogSync({
      onBookings: () => {
        void softReloadBookings();
      },
      onTrips: () => {
        void softReloadTrips();
      },
    });
    // Poll while the office list is open (wallet delete → desktop within ~2s).
    const pollMs = Math.max(2000, LIVE_REFRESH_MS * 2);
    const pollId = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (activeTab === 'bookings' || activeTab === 'dashboard') {
        void softReloadBookings();
      }
      if (activeTab === 'bookings' || activeTab === 'trips' || activeTab === 'dashboard') {
        void softReloadTrips();
      }
    }, pollMs);
    return () => {
      cancelled = true;
      unsub();
      window.clearInterval(pollId);
    };
  }, [activeTab]);

  // Πελατολόγιο: hydrate buses vs rent CRM separately (never mix lists).
  useEffect(() => {
    if (activeTab !== 'customers' && activeTab !== 'fleet_rental') return;
    let cancelled = false;
    const scope =
      activeTab === 'fleet_rental' || rentOnly
        ? CUSTOMER_SERVICE_RENT
        : customerServiceScope;
    loadMergedBookings()
      .then(async (merged) => {
        if (cancelled) return;
        setBookings(merged);
        if (scope === CUSTOMER_SERVICE_BUSES) {
          // Server first so soft-deletes/tombstones from other PCs land before
          // booking sync (which must not resurrect deleted CRM names).
          await hydrateCustomersFromServer(CUSTOMER_SERVICE_BUSES);
          syncCustomersFromBookings(merged);
          if (!cancelled) {
            setCustomers(loadCustomersByService(CUSTOMER_SERVICE_BUSES));
          }
        } else {
          syncCustomersFromBookings(merged);
        }
      })
      .catch(() => {
        if (!cancelled && scope === CUSTOMER_SERVICE_BUSES) {
          setCustomers(loadCustomersByService(CUSTOMER_SERVICE_BUSES));
        }
      });
    fetchRentalBookings()
      .then((rows) => {
        if (cancelled) return;
        setRentalBookings(rows);
        syncCustomersFromRentalBookings(rows);
        if (scope === CUSTOMER_SERVICE_RENT) {
          setCustomers(loadCustomersByService(CUSTOMER_SERVICE_RENT));
        }
      })
      .catch(() => {
        if (!cancelled) setRentalBookings([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, location.key, customerServiceScope, rentOnly]);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== 'lost_found') return;
    let cancelled = false;
    setLostItemsLoading(true);
    fetchAllLostItems()
      .then((items) => {
        if (!cancelled) setLostItems(items);
      })
      .catch((err) => {
        if (!cancelled) {
          toast.error(err.message);
          setLostItems([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLostItemsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, location.key]);

  const [selectedBooking, setSelectedBooking] = useState(null);
  const [cashPaymentBooking, setCashPaymentBooking] = useState(null);
  const [cashPaymentSaving, setCashPaymentSaving] = useState(false);
  const [expandedTripBookings, setExpandedTripBookings] = useState(null);
  const [bookingTripQuery, setBookingTripQuery] = useState('');
  const [fleetVehicles, setFleetVehicles] = useState([]);
  const [fleetCards, setFleetCards] = useState(null);
  const [fleetAlerts, setFleetAlerts] = useState([]);
  const [selectedFleetVehicleId, setSelectedFleetVehicleId] = useState(null);
  const [fleetVehicleEvents, setFleetVehicleEvents] = useState([]);
  const [fleetCostReport, setFleetCostReport] = useState(null);
  const [fleetDepreciation, setFleetDepreciation] = useState(null);
  const [emailIntent, setEmailIntent] = useState(null);

  useEffect(() => {
    const bookingId = location.state?.bookingId;
    const bookingPnr = location.state?.bookingPnr;
    if (location.state?.activeTab !== 'bookings' || (!bookingId && !bookingPnr)) return;
    const found = bookings.find(
      (b) =>
        (bookingId && b.id === bookingId) ||
        (bookingPnr && (b.pnr === bookingPnr || b.id === bookingPnr)),
    );
    if (found) setSelectedBooking(found);
  }, [
    location.state?.activeTab,
    location.state?.bookingId,
    location.state?.bookingPnr,
    bookings,
  ]);

  const openEmailHub = ({ to = '', subject = '', hubTab = 'mailbox' } = {}) => {
    setSelectedBooking(null);
    setSelectedCustomer(null);
    const toAddr = String(to).trim();
    const subj = String(subject).trim();
    setEmailIntent({
      hubTab,
      ...(toAddr || subj ? { compose: { to: toAddr, subject: subj } } : {}),
    });
    setActiveTab('email');
  };

  const goToEmailMailbox = () => {
    setEmailIntent({ hubTab: 'mailbox' });
    setActiveTab('email');
  };

  const useEmailTemplate = (tpl) => {
    if (!tpl) return;
    const draft = applyStitchTemplate(tpl);
    setEmailIntent({ hubTab: 'marketing', initialDraft: draft });
    setActiveTab('email');
    toast.success(`Φορτώθηκε το πρότυπο «${tpl.name}» — νέα καμπάνια`);
  };

  const openEmailFromBooking = (booking) => {
    if (!booking) return;
    const title = booking.tripTitle || 'Κράτηση';
    openEmailHub({
      to: booking.email,
      subject: `${title} — #${booking.id || booking.pnr || ''}`.replace(/—\s*$/, '').trim(),
    });
  };

  const openCustomerProfile = (booking) => {
    if (!booking) return;
    const scope = CUSTOMER_SERVICE_BUSES;
    const fromMock =
      getCustomerByEmail(booking.email, scope) ||
      loadCustomersByService(scope).find(
        (c) =>
          c.id === booking.customerId ||
          (booking.customerName && c.name === booking.customerName),
      );
    const customer = fromMock || {
      id: booking.customerId || `guest-${booking.email || booking.id}`,
      name: booking.customerName || 'Άγνωστος πελάτης',
      email: booking.email || '',
      points: 0,
      tier: 'Silver',
      joinDate: '—',
      serviceScope: scope,
    };
    setSelectedBooking(null);
    setCustomerServiceScope(scope);
    setCustomers(loadCustomersByService(scope));
    setSelectedCustomer(customer);
    setActiveTab('customers');
  };

  /** Sidebar / header: land on the matching service CRM list. */
  const goToCustomersHome = () => {
    const scope = rentOnly ? CUSTOMER_SERVICE_RENT : CUSTOMER_SERVICE_BUSES;
    setCustomerServiceScope(scope);
    setCustomers(loadCustomersByService(scope));
    setSelectedCustomer(null);
    setActiveTab('customers');
  };

  /** Buses hub «Κρατήσεις» — always the bookings list home (not a stuck ticket). */
  const goToBookingsHome = () => {
    setSelectedBooking(null);
    setActiveTab('bookings');
  };

  const handleAdminTabChange = (tab) => {
    if (tab === 'customers') {
      const scope = rentOnly ? CUSTOMER_SERVICE_RENT : CUSTOMER_SERVICE_BUSES;
      setCustomerServiceScope(scope);
      setCustomers(loadCustomersByService(scope));
      setSelectedCustomer(null);
    }
    if (tab === 'bookings') {
      setSelectedBooking(null);
    }
    setActiveTab(tab);
  };

  const openBookingTicket = (booking) => {
    setSelectedCustomer(null);
    setActiveTab('bookings');
    setSelectedBooking(booking);
  };

  const applyBookingUpdate = (updated) => {
    if (!updated?.id) return;
    setBookings((prev) => prev.map((b) => (b.id === updated.id ? { ...b, ...updated } : b)));
    setSelectedBooking((prev) => (prev?.id === updated.id ? { ...prev, ...updated } : prev));
  };

  const handleQuickCashPayment = async (payload) => {
    if (!cashPaymentBooking) return;
    const bookingId = cashPaymentBooking.id;
    setCashPaymentSaving(true);
    try {
      const updated = await recordCashPayment(bookingId, payload);
      applyBookingUpdate(updated);
      toast.success('Η είσπραξη καταχωρήθηκε — ανοίγει το QR εισιτήριο');
      setCashPaymentBooking(null);
      // Button label is «Καταχώρηση & απόδειξη» — open boarding pass / QR.
      navigate(ticketPrintPath(updated?.id || bookingId, { autoPrint: true }));
      return updated;
    } catch (err) {
      toast.error(err.message || 'Αποτυχία καταχώρησης μετρητών');
      throw err;
    } finally {
      setCashPaymentSaving(false);
    }
  };

  const [serviceModalOpen, setServiceModalOpen] = useState(false);
  const [addVehicleOpen, setAddVehicleOpen] = useState(false);
  const [serviceForm, setServiceForm] = useState({
    vehicle_id: '',
    mileage: '',
    service_type: 'έλεγχος',
    description: '',
    cost: '',
    shop_or_mechanic: '',
    parts_replaced: '',
    driver_name: '',
  });
  const [serviceFiles, setServiceFiles] = useState([]);
  const [deletingFleetId, setDeletingFleetId] = useState(null);

  const reloadFleetData = async (nextSelectedId) => {
    const [vehicles, cards, alerts] = await Promise.all([
      fetchFleetVehicles(),
      fetchFleetDashboard(),
      fetchFleetAlerts(true),
    ]);
    setFleetVehicles(vehicles);
    setFleetCards(cards);
    setFleetAlerts(alerts);
    const pickId =
      nextSelectedId && vehicles.some((v) => v.id === nextSelectedId)
        ? nextSelectedId
        : vehicles[0]?.id || null;
    setSelectedFleetVehicleId(pickId);
    if (pickId) {
      setServiceForm((prev) => ({ ...prev, vehicle_id: pickId }));
    }
  };

  const handleDeleteFleetVehicle = async (e, vehicleId, vehicleLabel) => {
    e.stopPropagation();
    if (
      !window.confirm(
        `Διαγραφή οχήματος «${vehicleLabel}» (${vehicleId}); Η ενέργεια δεν αναιρείται.`,
      )
    ) {
      return;
    }
    setDeletingFleetId(vehicleId);
    try {
      await deleteFleetVehicle(vehicleId);
      const remainingId =
        selectedFleetVehicleId === vehicleId ? null : selectedFleetVehicleId;
      await reloadFleetData(remainingId);
      toast.success('Το όχημα διαγράφηκε');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeletingFleetId(null);
    }
  };

  useEffect(() => {
    if (activeTab !== 'fleet') return;
    Promise.all([fetchFleetVehicles(), fetchFleetDashboard(), fetchFleetAlerts(true)])
      .then(([vehicles, cards, alerts]) => {
        setFleetVehicles(vehicles);
        setFleetCards(cards);
        setFleetAlerts(alerts);
        if (vehicles.length) {
          setSelectedFleetVehicleId((prev) => prev || vehicles[0].id);
          setServiceForm((prev) => ({
            ...prev,
            vehicle_id: prev.vehicle_id || vehicles[0].id,
          }));
        }
      })
      .catch(() => {
        /* offline — keep current list */
      });
    // Only reload when entering the fleet tab — not when selection changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== 'dashboard' || fleetVehicles.length) return;
    fetchFleetVehicles()
      .then(setFleetVehicles)
      .catch(() => {});
  }, [activeTab, fleetVehicles.length]);

  useEffect(() => {
    if (activeTab !== 'fleet') return;
    if (!selectedFleetVehicleId) return;
    const toIso = (d) => d.toISOString().slice(0, 10);
    const end = new Date();
    const start = new Date();
    start.setMonth(start.getMonth() - 6);
    Promise.all([
      fetchMaintenanceEvents(selectedFleetVehicleId),
      fetchFleetCostReport(selectedFleetVehicleId, toIso(start), toIso(end)),
      fetchFleetDepreciation(selectedFleetVehicleId),
    ])
      .then(([events, costs, depreciation]) => {
        setFleetVehicleEvents(events);
        setFleetCostReport(costs);
        setFleetDepreciation(depreciation);
      })
      .catch(() => {
        setFleetVehicleEvents([]);
        setFleetCostReport(null);
        setFleetDepreciation(null);
      });
  }, [activeTab, selectedFleetVehicleId]);

  const handleDeleteTrip = async (id) => {
    if (!window.confirm('Είστε σίγουροι ότι θέλετε να διαγράψετε αυτή την εκδρομή;')) {
      return;
    }
    await removeTripFromStore(id);
    setTrips(loadTrips());
  };

  const dashboardKpis = useMemo(
    () => computeDashboardKpis({ bookings, trips, fleetVehicles }),
    [bookings, trips, fleetVehicles],
  );

  const renderDashboard = () => {
    if (!officeModulesReady) {
      return <div className="min-h-[40vh]" aria-busy="true" />;
    }
    if (rentOnly) {
      return (
        <div className="dash-apple-shell pb-2">
          <header className="dash-apple-hero">
            <h2 className="dash-apple-title">Ενοικιάσεις</h2>
            <p className="dash-apple-subtitle">
              Στόλος, κρατήσεις και check-in — με μια ματιά
            </p>
          </header>

          {!showOfficeSetup ? (
            <OfficeSetupChecklist
              rentEnabled
              fleetCount={Array.isArray(fleetVehicles) ? fleetVehicles.length : 0}
              onOpenDomain={() => {
                setSettingsSubTab('domain');
                setActiveTab('settings');
              }}
              onOpenPayments={() => {
                setSettingsSubTab('payments');
                setActiveTab('settings');
              }}
              onOpenAppearance={() => {
                setSettingsSubTab('domain');
                setActiveTab('settings');
              }}
              onOpenFleet={() => setActiveTab('fleet_rental')}
            />
          ) : null}

          <div className="dash-apple-kpi-grid">
            <DashboardKpiCard
              label="Οχήματα"
              value={rentSummary?.vehicles_total ?? '—'}
              icon="directions_car"
              tone="emerald"
            />
            <DashboardKpiCard
              label="Διαθέσιμα"
              value={rentSummary?.available ?? '—'}
              icon="check_circle"
              tone="emerald"
            />
            <DashboardKpiCard
              label="Σε ενοικίαση"
              value={rentSummary?.rented ?? '—'}
              icon="key"
              tone="sky"
            />
            <DashboardKpiCard
              label="Ενεργές κρατήσεις"
              value={rentSummary?.active_bookings ?? '—'}
              icon="event"
              tone="amber"
            />
          </div>

          <section className="dash-apple-panel">
            <div className="dash-apple-panel__head">
              <div>
                <h3 className="dash-apple-panel__title">Γρήγορες ενέργειες</h3>
                <p className="dash-apple-panel__meta">
                  Desk, χάρτης και πελάτες — χωρίς εκδρομές λεωφορείου
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2.5 p-5 sm:p-6">
              <button
                type="button"
                onClick={() => {
                  setFleetRentalTab('clients');
                  setActiveTab('fleet_rental');
                }}
                className="dash-apple-btn dash-apple-btn--primary"
              >
                <span className="material-symbols-outlined">car_rental</span>
                Desk ενοικιάσεων
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('fleet_live_map')}
                className="dash-apple-btn dash-apple-btn--ghost"
              >
                <span className="material-symbols-outlined">map</span>
                Ζωντανός χάρτης
              </button>
              <button
                type="button"
                onClick={goToCustomersHome}
                className="dash-apple-btn dash-apple-btn--ghost"
              >
                <span className="material-symbols-outlined">group</span>
                Πελάτες
              </button>
            </div>
          </section>
        </div>
      );
    }

    return (
    <div className="dash-apple-shell pb-2">
      <header className="dash-apple-hero">
        <h2 className="dash-apple-title">Επισκόπηση</h2>
        <p className="dash-apple-subtitle">Έσοδα, στόλος και κρατήσεις — με μια ματιά</p>
      </header>

      {!showOfficeSetup ? (
        <OfficeSetupChecklist
          rentEnabled={false}
          fleetCount={Array.isArray(fleetVehicles) ? fleetVehicles.length : 0}
          onOpenDomain={() => {
            setSettingsSubTab('domain');
            setActiveTab('settings');
          }}
          onOpenPayments={() => {
            setSettingsSubTab('payments');
            setActiveTab('settings');
          }}
          onOpenAppearance={() => {
            setSettingsSubTab('domain');
            setActiveTab('settings');
          }}
          onOpenFleet={() => setActiveTab('fleet')}
        />
      ) : null}

      <div className="dash-apple-kpi-grid">
        <DashboardKpiCard
          label="Συνολικά έσοδα"
          value={dashboardKpis.totalRevenue}
          icon="payments"
          tone="emerald"
          hint={
            dashboardKpis.bookingCount
              ? `${dashboardKpis.bookingCount} ${dashboardKpis.bookingCount === 1 ? 'κράτηση' : 'κρατήσεις'}`
              : 'Χωρίς κρατήσεις ακόμα'
          }
        />
        <DashboardKpiCard
          label="Ενεργές κρατήσεις"
          value={dashboardKpis.activeBookings}
          icon="confirmation_number"
          tone="sky"
          hint="Ενεργές αυτή τη στιγμή"
        />
        <DashboardKpiCard
          label="Στόλος ενεργός"
          value={dashboardKpis.fleetStatus}
          icon="directions_bus"
          tone="slate"
          hint={
            dashboardKpis.fleetTotal
              ? `${dashboardKpis.fleetActive} από ${dashboardKpis.fleetTotal} οχήματα`
              : 'Χωρίς οχήματα στον στόλο'
          }
          progress={
            dashboardKpis.fleetTotal
              ? dashboardKpis.fleetActive / dashboardKpis.fleetTotal
              : undefined
          }
        />
        <DashboardKpiCard
          label="Αναχωρήσεις σήμερα"
          value={dashboardKpis.todayDepartures}
          icon="schedule"
          tone="amber"
          hint={dashboardKpis.todayDepartures ? 'Σημερινά δρομολόγια' : 'Καμία αναχώρηση σήμερα'}
        />
      </div>

      <div className="dash-apple-split">
        <OfficeWalletShareCard />
        <DriverChatDashboardWidget
          onOpenInbox={() => setActiveTab('driver_chat')}
          onOpenLiveMap={() => setActiveTab('fleet_live_map')}
        />
      </div>

      <section className="dash-apple-panel mb-4">
        <div className="dash-apple-panel__head">
          <div>
            <h3 className="dash-apple-panel__title">Στόλος γραφείου</h3>
            <p className="dash-apple-panel__meta">
              {fleetVehicles.length
                ? `${fleetVehicles.length} οχήματα από τις ρυθμίσεις στόλου`
                : 'Χωρίς οχήματα — πρόσθεσε από Διαχείριση στόλου'}
            </p>
          </div>
          <button type="button" onClick={() => setActiveTab('fleet')} className="dash-apple-link">
            Διαχείριση
            <span aria-hidden>→</span>
          </button>
        </div>
        {fleetVehicles.length === 0 ? (
          <div className="dash-apple-empty">
            <span className="material-symbols-outlined">directions_bus</span>
            <p className="dash-apple-empty__title">Δεν υπάρχουν οχήματα στον στόλο</p>
            <p className="dash-apple-empty__meta">
              Πρόσθεσε λεωφορείο ή van για να ξεκινήσεις.
            </p>
            <button
              type="button"
              onClick={() => {
                setActiveTab('fleet');
                setAddVehicleOpen(true);
              }}
              className="dash-apple-btn dash-apple-btn--primary mt-4"
            >
              <span className="material-symbols-outlined">add</span>
              Νέο όχημα
            </button>
          </div>
        ) : (
          <>
          <ul className="md:hidden">
            {fleetVehicles.slice(0, 8).map((v) => {
              const status =
                v.service_status === 'Urgent'
                  ? { label: 'Σε service', tone: 'urgent' }
                  : v.service_status === 'Warning'
                    ? { label: 'Προειδοποίηση', tone: 'warn' }
                    : { label: 'Ενεργό', tone: 'ok' };
              const name = `${v.make || ''} ${v.model || ''}`.trim() || '—';
              return (
                <li key={v.id} className="border-b border-black/[0.04] last:border-b-0">
                  <button
                    type="button"
                    onClick={() => setActiveTab('fleet')}
                    className="w-full px-4 py-3.5 text-left"
                  >
                    <p className="font-semibold tracking-tight text-[#0f172a] leading-snug">{name}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      <span className="dash-apple-plate">{v.plate_number || '—'}</span>
                      <span className={`dash-apple-status dash-apple-status--${status.tone}`}>{status.label}</span>
                      <span className="ml-auto dash-apple-mileage text-sm">
                        {Number(v.current_odometer || 0).toLocaleString('el-GR')} χλμ
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="hidden md:block overflow-x-auto">
            <table className="dash-apple-table">
              <thead>
                <tr>
                  <th>Όχημα</th>
                  <th>Πινακίδα</th>
                  <th>Κατάσταση</th>
                  <th className="text-right">Χλμ.</th>
                </tr>
              </thead>
              <tbody>
                {fleetVehicles.slice(0, 8).map((v) => {
                  const status =
                    v.service_status === 'Urgent'
                      ? { label: 'Σε service', tone: 'urgent' }
                      : v.service_status === 'Warning'
                        ? { label: 'Προειδοποίηση', tone: 'warn' }
                        : { label: 'Ενεργό', tone: 'ok' };
                  const name = `${v.make || ''} ${v.model || ''}`.trim() || '—';
                  return (
                    <tr key={v.id} onClick={() => setActiveTab('fleet')}>
                      <td>
                        <span className="dash-apple-vehicle">
                          <span className="dash-apple-vehicle__icon" aria-hidden>
                            <span className="material-symbols-outlined">directions_bus</span>
                          </span>
                          <span className="dash-apple-vehicle__name">{name}</span>
                        </span>
                      </td>
                      <td>
                        <span className="dash-apple-plate">{v.plate_number || '—'}</span>
                      </td>
                      <td>
                        <span className={`dash-apple-status dash-apple-status--${status.tone}`}>
                          {status.label}
                        </span>
                      </td>
                      <td className="text-right dash-apple-mileage">
                        {Number(v.current_odometer || 0).toLocaleString('el-GR')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>

      <section className="dash-apple-panel">
        <div className="dash-apple-panel__head">
          <div>
            <h3 className="dash-apple-panel__title">Πρόσφατες κρατήσεις</h3>
            <p className="dash-apple-panel__meta">
              {bookings.length} {bookings.length === 1 ? 'κράτηση' : 'κρατήσεις'}
              <span className="hidden sm:inline"> · διπλό κλικ για λεπτομέρειες</span>
            </p>
          </div>
          <button type="button" onClick={goToBookingsHome} className="dash-apple-link">
            Όλες
            <span className="material-symbols-outlined">chevron_right</span>
          </button>
        </div>
        {bookings.length === 0 ? (
          <div className="dash-apple-empty">
            <span className="material-symbols-outlined">confirmation_number</span>
            <p className="dash-apple-empty__title">Δεν υπάρχουν κρατήσεις ακόμα</p>
            <p className="dash-apple-empty__meta">Οι νέες κρατήσεις θα εμφανιστούν εδώ.</p>
          </div>
        ) : (
          <>
          <ul className="md:hidden">
            {bookings.slice(0, 8).map((booking) => {
              const crm = getCustomerByEmail(booking.email, CUSTOMER_SERVICE_BUSES);
              const customer =
                preferDisplayName(crm?.name, booking.customerName || booking.user) || '—';
              const route = booking.tripTitle || booking.trip || '—';
              const amount = booking.amount || (booking.seats ? booking.seats.length * 45 : 45);
              const balanceDue =
                Number(booking.balanceDue) ||
                Math.max(0, Number(booking.price || amount) - Number(booking.amountPaid || 0));
              const showCash = canRecordCashPayment(booking);
              return (
                <li key={booking.id} className="border-b border-black/[0.04] px-4 py-3.5 last:border-b-0">
                  <button
                    type="button"
                    onClick={() => openBookingTicket(booking)}
                    className="w-full text-left"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold tracking-tight text-[#1d1d1f] truncate">{customer}</p>
                        <p className="mt-0.5 text-sm text-[#6e6e73] truncate">{route}</p>
                      </div>
                      <span className="shrink-0 font-semibold tabular-nums tracking-tight text-[#1d1d1f]">
                        €{Number(amount).toFixed(2)}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[#0071e3]">{booking.id}</span>
                      <span className="text-xs text-[#6e6e73]">{booking.date}</span>
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-full tracking-tight ${bookingStatusBadgeClass(booking.status)}`}
                      >
                        {booking.status}
                      </span>
                    </div>
                  </button>
                  {showCash ? (
                    <button
                      type="button"
                      onClick={() => setCashPaymentBooking(booking)}
                      className="dash-apple-btn dash-apple-btn--ghost mt-2 !py-1.5 !px-2.5 !text-[11px]"
                      title={`Καταχώρηση μετρητών · υπόλοιπο €${balanceDue.toFixed(2)}`}
                    >
                      <span className="material-symbols-outlined">payments</span>
                      Μετρητά
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <div className="hidden md:block overflow-x-auto">
            <table className="dash-apple-table" style={{ minWidth: 880 }}>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Πελάτης</th>
                  <th>Δρομολόγιο</th>
                  <th>Ημερομηνία</th>
                  <th>Κατάσταση</th>
                  <th>MARK</th>
                  <th style={{ textAlign: 'right' }}>Ποσό</th>
                  <th style={{ textAlign: 'right' }}>Ενέργειες</th>
                </tr>
              </thead>
              <tbody>
                {bookings.slice(0, 8).map((booking) => {
                  const crm = getCustomerByEmail(booking.email, CUSTOMER_SERVICE_BUSES);
                  const customer =
                    preferDisplayName(crm?.name, booking.customerName || booking.user) || '—';
                  const route = booking.tripTitle || booking.trip || '—';
                  const amount = booking.amount || (booking.seats ? booking.seats.length * 45 : 45);
                  const balanceDue =
                    Number(booking.balanceDue) ||
                    Math.max(0, Number(booking.price || amount) - Number(booking.amountPaid || 0));
                  const showCash = canRecordCashPayment(booking);
                  return (
                    <tr
                      key={booking.id}
                      onDoubleClick={() => openBookingTicket(booking)}
                      title="Διπλό κλικ για λεπτομέρειες κράτησης"
                    >
                      <td>
                        <span className="font-mono text-[0.84rem] font-semibold text-[#0071e3] tracking-tight">
                          {booking.id}
                        </span>
                      </td>
                      <td>
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ring-1 ${avatarColorClass(customer)}`}
                          >
                            {customer.substring(0, 2).toUpperCase()}
                          </div>
                          <span className="font-medium text-[#1d1d1f] truncate tracking-tight">
                            {customer}
                          </span>
                        </div>
                      </td>
                      <td>
                        <span className="block truncate text-[#1d1d1f] tracking-tight" title={route}>
                          {route}
                        </span>
                      </td>
                      <td className="whitespace-nowrap text-[#6e6e73] tracking-tight">
                        {booking.date}
                      </td>
                      <td className="whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-full tracking-tight ${bookingStatusBadgeClass(booking.status)}`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-current opacity-70 shrink-0" />
                          {booking.status}
                        </span>
                      </td>
                      <td className="whitespace-nowrap">
                        <FiscalMarkCell booking={booking} compact />
                      </td>
                      <td className="whitespace-nowrap text-right font-semibold tabular-nums tracking-tight text-[#1d1d1f]">
                        €{Number(amount).toFixed(2)}
                      </td>
                      <td className="whitespace-nowrap text-right">
                        {showCash ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setCashPaymentBooking(booking);
                            }}
                            className="dash-apple-btn dash-apple-btn--ghost !py-1.5 !px-2.5 !text-[11px]"
                            title={`Καταχώρηση μετρητών · υπόλοιπο €${balanceDue.toFixed(2)}`}
                          >
                            <span className="material-symbols-outlined">payments</span>
                            Μετρητά
                          </button>
                        ) : (
                          <span className="text-xs text-[#c7c7cc]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>
    </div>
  );
  };

  const renderRoutes = () => {
    const filteredTrips = trips.filter((t) => getTripMarket(t) === routesMarket);
    const marketBadgeClass =
      routesMarket === MARKET_INTERNATIONAL
        ? 'bg-indigo-100 text-indigo-800'
        : 'bg-emerald-100 text-emerald-800';

    return (
    <div className="space-y-stack-lg pb-stack-lg relative min-w-0 max-w-full">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">
            Διαχείριση Εκδρομών
          </h2>
          <p className="font-body-md text-body-md text-on-surface-variant mt-1">
            Προσθήκη, επεξεργασία και αφαίρεση εκδρομών σε πραγματικό χρόνο.
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            navigate('/admin/trips/new', { state: { market: routesMarket, activeTab: 'routes' } })
          }
          className="px-6 py-2 bg-primary text-white font-label-md text-label-md rounded-full hover:scale-105 transition-transform flex items-center gap-2 shadow-md"
        >
          <span className="material-symbols-outlined text-sm">add</span> Νέα Εκδρομή
        </button>
      </div>

      <div className="flex flex-wrap gap-2 p-1 bg-surface-container rounded-full w-fit">
        {[MARKET_DOMESTIC, MARKET_INTERNATIONAL].map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setRoutesMarket(key)}
            className={`px-5 py-2 rounded-full font-label-md text-label-md transition-all ${
              routesMarket === key
                ? 'bg-primary text-white shadow-md'
                : 'text-on-surface-variant hover:bg-surface-container-high'
            }`}
          >
            {MARKET_LABELS[key]}
            <span className="ml-2 opacity-80 text-xs">
              ({trips.filter((t) => getTripMarket(t) === key).length})
            </span>
          </button>
        ))}
      </div>

      <div className="bg-surface-container-lowest rounded-[32px] shadow-level-2 card-inner-border flex flex-col min-w-0 max-w-full overflow-hidden">
        <div className="flex-1 min-w-0 max-w-full overflow-x-auto overscroll-x-contain p-2">
          <table className="w-full min-w-[720px] divide-y divide-surface-container-high">
            <thead>
              <tr>
                <th className="px-6 py-3 bg-surface-container-lowest text-left text-xs font-medium text-on-surface-variant uppercase tracking-wider">Αγορά</th>
                <th className="px-6 py-3 bg-surface-container-lowest text-left text-xs font-medium text-on-surface-variant uppercase tracking-wider">Όνομα Εκδρομής</th>
                <th className="px-6 py-3 bg-surface-container-lowest text-left text-xs font-medium text-on-surface-variant uppercase tracking-wider">Αναχώρηση</th>
                <th className="px-6 py-3 bg-surface-container-lowest text-left text-xs font-medium text-on-surface-variant uppercase tracking-wider">Οδηγός</th>
                <th className="px-6 py-3 bg-surface-container-lowest text-left text-xs font-medium text-on-surface-variant uppercase tracking-wider">Όχημα</th>
                <th className="px-6 py-3 bg-surface-container-lowest text-center text-xs font-medium text-on-surface-variant uppercase tracking-wider">Διαθέσιμες Θέσεις</th>
                <th className="px-6 py-3 bg-surface-container-lowest text-right text-xs font-medium text-on-surface-variant uppercase tracking-wider">Τιμή</th>
                <th className="sticky right-0 z-10 px-4 py-3 bg-surface-container-lowest text-right text-xs font-medium text-on-surface-variant uppercase tracking-wider whitespace-nowrap">Ενέργειες</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-container-high">
              {filteredTrips.map(trip => (
                <tr
                  key={trip.id}
                  onDoubleClick={() => navigate(`/admin/trips/${trip.id}`)}
                  className="hover:bg-surface-container-lowest transition-colors cursor-pointer"
                  title="Διπλό κλικ για επεξεργασία εκδρομής"
                >
                  <td className="px-6 py-4 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold ${marketBadgeClass}`}
                    >
                      <span className="material-symbols-outlined text-[14px]">
                        {getTripMarket(trip) === MARKET_INTERNATIONAL ? 'public' : 'flag'}
                      </span>
                      {MARKET_LABELS[getTripMarket(trip)]}
                    </span>
                  </td>
                  <td className="px-6 py-4 font-body-md text-on-surface font-medium">
                    <div className="flex items-center gap-3 min-w-0">
                      {trip.image ? (
                        <img
                          src={trip.image}
                          alt=""
                          className="w-11 h-11 rounded-xl object-cover border border-black/[0.06] shrink-0"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-xl bg-surface-container-low flex items-center justify-center shrink-0">
                          <span className="material-symbols-outlined text-gray-400 text-[20px]">image</span>
                        </div>
                      )}
                      <span className="truncate">{trip.title}</span>
                      {trip.status === 'draft' && (
                        <span className="ml-2 shrink-0 text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                          Draft
                        </span>
                      )}
                      {trip.featured && (
                        <span className="ml-1 shrink-0 material-symbols-outlined text-[16px] text-amber-500">
                          star
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap font-body-md text-on-surface">
                    {trip.departureTime ? new Date(trip.departureTime).toLocaleString('el-GR', { dateStyle: 'short', timeStyle: 'short' }) : '-'}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap font-body-md text-on-surface">
                    {trip.driverName ? (
                      <span className="font-medium">{trip.driverName}</span>
                    ) : (
                      <span className="text-on-surface-variant italic">—</span>
                    )}
                    {trip.vehiclePlate && (
                      <span className="block text-xs font-mono text-gray-500">{trip.vehiclePlate}</span>
                    )}
                    {Array.isArray(trip.additionalFleet) && trip.additionalFleet.length > 0 ? (
                      <span className="block text-[11px] font-semibold text-teal-700 mt-0.5">
                        +{trip.additionalFleet.length} επιπλέον λεωφορεί
                        {trip.additionalFleet.length === 1 ? 'ο' : 'α'}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap font-body-md text-on-surface">
                    {trip.vehicleType}
                    {Array.isArray(trip.additionalFleet) && trip.additionalFleet.length > 0
                      ? ` · ${1 + trip.additionalFleet.length} οχήματα`
                      : ''}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-center">
                    <span className={`px-3 py-1 bg-surface-container text-on-surface rounded-full font-label-sm ${trip.availableSeats === 0 ? 'bg-error text-white' : ''}`}>
                      {trip.availableSeats}
                    </span>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-right font-body-md text-on-surface">
                    €{Number(trip.price).toFixed(2)}
                  </td>
                  <td className="sticky right-0 z-10 px-4 py-4 whitespace-nowrap text-right font-body-md text-on-surface bg-surface-container-lowest">
                    <button onClick={() => navigate(`/admin/trips/${trip.id}`)} className="text-primary hover:text-[#002244] mr-4 transition-colors" title="Επεξεργασία">
                      <span className="material-symbols-outlined text-[20px]">edit</span>
                    </button>
                    <button onClick={() => handleDeleteTrip(trip.id)} className="text-error hover:text-red-800 transition-colors" title="Διαγραφή">
                      <span className="material-symbols-outlined text-[20px]">delete</span>
                    </button>
                  </td>
                </tr>
              ))}
              {filteredTrips.length === 0 && (
                <tr>
                  <td colSpan="8" className="px-6 py-12 text-center text-on-surface-variant font-body-md">
                    Δεν βρέθηκαν εκδρομές για {MARKET_LABELS[routesMarket]}. Πατήστε «Νέα Εκδρομή» για να προσθέσετε.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
    );
  };

  const renderCustomers = () => (
    <CustomersCrmPanel
      customers={customers}
      selectedCustomer={selectedCustomer}
      setSelectedCustomer={setSelectedCustomer}
      bookings={bookings}
      rentalBookings={rentalBookings}
      serviceScope={customerServiceScope}
      onAddCustomer={() => setAddCustomerOpen(true)}
      onCustomersChange={() => refreshCustomersForScope(customerServiceScope)}
      onBookingsChange={() => {
        setBookingsLoading(true);
        loadMergedBookings()
          .then(setBookings)
          .catch(() => setBookings(loadBookings()))
          .finally(() => setBookingsLoading(false));
        refreshCustomersForScope(customerServiceScope);
      }}
      openBookingTicket={openBookingTicket}
    />
  );

  const renderDrivers = () => <DriversHub showPageHeader={false} />;
  const renderDriverChat = () => (
    <DriverChatInbox
      initialDriverId={chatFocusDriverId}
      onOpenLiveMap={() => setActiveTab('fleet_live_map')}
    />
  );
  const renderBusSetup = () => <BusSetupTools />;

  const renderFleet = () => {
    const rows = fleetVehicles.map((v) => ({
      id: v.id,
      name: `${v.make} ${v.model}`,
      licensePlate: v.plate_number,
      type: v.category || v.model,
      seats: v.seat_count ?? '-',
      status:
        v.service_status === 'Urgent'
          ? 'Σε Service'
          : v.service_status === 'Warning'
            ? 'Προειδοποίηση'
            : 'Ενεργό',
      kilometers: v.current_odometer || 0,
      lastService: v.last_service_date || '-',
      nextServiceKm: v.next_service_threshold || v.current_odometer,
      financials: {
        revenue: 0,
        expenses:
          Number(v.fuel_cost_total || 0) +
          Number(v.insurance_cost_total || 0),
      },
      service_status: v.service_status,
      km_to_service: v.km_to_service,
    }));
    const totalFleet = rows.length;
    const activeFleet = rows.filter((f) => f.status === 'Ενεργό').length;
    const totalExpenses = rows.reduce((sum, f) => sum + Number(f.financials?.expenses || 0), 0);

    const urgentCount = fleetCards?.urgent_count ?? rows.filter((f) => f.service_status === 'Urgent').length;
    const warnCount = fleetCards?.warning_count ?? rows.filter((f) => f.service_status === 'Warning').length;
    const alertsCount = fleetCards?.alerts_count ?? fleetAlerts.length;
    const monthlyCost = Number(fleetCards?.monthly_cost_estimate || totalExpenses || 0);

    const runFleetScan = async () => {
      const updated = await scanFleetAlerts();
      setFleetAlerts(updated);
      const cards = await fetchFleetDashboard();
      setFleetCards(cards);
      toast.success('Ολοκληρώθηκε νέος προγνωστικός έλεγχος');
    };

    return (
      <div className="fleet-mgmt-apple fleet-mgmt-shell relative animate-in fade-in slide-in-from-bottom-4 duration-500">
        <div className="fleet-mgmt-header">
          <div>
            <h2>Διαχείριση Στόλου</h2>
            <p>Οχήματα, συντήρηση και κόστος — καθαρή επισκόπηση χωρίς θόρυβο.</p>
            <div className="fleet-mgmt-hub-nav">
              <FleetOpsHubNav
                activeTab="fleet"
                onNavigate={(id) => {
                  if (id === 'fleet') {
                    setActiveTab('fleet');
                    return;
                  }
                  setFleetOpsSubTab(sanitizeFleetOpsSubTab(id));
                  setActiveTab('fleet_ops');
                }}
              />
            </div>
          </div>
          <div className="fleet-mgmt-actions">
            <button type="button" className="fleet-mgmt-btn" onClick={runFleetScan}>
              <span className="material-symbols-outlined">radar</span>
              Έλεγχος
            </button>
            <button
              type="button"
              className="fleet-mgmt-btn"
              onClick={() => {
                setServiceModalOpen(true);
                setServiceForm((prev) => ({
                  ...prev,
                  vehicle_id: selectedFleetVehicleId || fleetVehicles[0]?.id || '',
                }));
              }}
            >
              <span className="material-symbols-outlined">build</span>
              Service
            </button>
            <button
              type="button"
              className="fleet-mgmt-btn fleet-mgmt-btn--primary"
              onClick={() => setAddVehicleOpen(true)}
            >
              <span className="material-symbols-outlined">add</span>
              Νέο όχημα
            </button>
          </div>
        </div>

        <div className="fleet-mgmt-kpi">
          <div className="fleet-mgmt-kpi__card">
            <div className="fleet-mgmt-kpi__label">Στόλος ενεργός</div>
            <div className="fleet-mgmt-kpi__value is-ok">
              {activeFleet} <span>/ {totalFleet}</span>
            </div>
          </div>
          <div className="fleet-mgmt-kpi__card">
            <div className="fleet-mgmt-kpi__label">Προειδοποιήσεις</div>
            <div className={`fleet-mgmt-kpi__value${warnCount || alertsCount ? ' is-warn' : ''}`}>
              {alertsCount} <span>· {warnCount} οχήματα</span>
            </div>
          </div>
          <div className="fleet-mgmt-kpi__card">
            <div className="fleet-mgmt-kpi__label">Επείγοντα</div>
            <div className={`fleet-mgmt-kpi__value${urgentCount ? ' is-danger' : ''}`}>
              {urgentCount}
            </div>
          </div>
          <div className="fleet-mgmt-kpi__card">
            <div className="fleet-mgmt-kpi__label">Μηνιαίο κόστος</div>
            <div className="fleet-mgmt-kpi__value is-accent">
              €{monthlyCost.toLocaleString('el-GR')}
            </div>
          </div>
        </div>

        <FleetAlertsPanel
          alerts={fleetAlerts}
          onResolved={async () => {
            const [alerts, cards] = await Promise.all([
              fetchFleetAlerts(true),
              fetchFleetDashboard(),
            ]);
            setFleetAlerts(alerts);
            setFleetCards(cards);
          }}
          onSelectVehicle={(vehicleId) => {
            setSelectedFleetVehicleId(vehicleId);
            document.getElementById('fleet-vehicle-table')?.scrollIntoView({ behavior: 'smooth' });
          }}
        />

        <FleetVehiclesBoard
          vehicles={fleetVehicles}
          selectedId={selectedFleetVehicleId}
          onSelect={setSelectedFleetVehicleId}
          onDelete={handleDeleteFleetVehicle}
          deletingId={deletingFleetId}
          costReport={fleetCostReport}
          depreciation={fleetDepreciation}
          events={fleetVehicleEvents}
          onVehicleUpdated={(updated) => {
            if (!updated?.id) return;
            setFleetVehicles((prev) =>
              prev.map((v) => (v.id === updated.id ? { ...v, ...updated } : v)),
            );
          }}
        />

        {serviceModalOpen && (
          <div className="fleet-mgmt-apple">
            <div className="fleet-mgmt-modal-backdrop">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    const payload = {
                      ...serviceForm,
                      mileage: Number(serviceForm.mileage || 0),
                      cost: Number(serviceForm.cost || 0),
                      parts_replaced: String(serviceForm.parts_replaced || '')
                        .split(',')
                        .map((x) => x.trim())
                        .filter(Boolean),
                    };
                    const event = await createMaintenanceEvent(payload);
                    for (const file of serviceFiles) {
                      await uploadMaintenanceAttachment(event.id, file);
                    }
                    toast.success('Το συμβάν συντήρησης αποθηκεύτηκε');
                    setServiceModalOpen(false);
                    setServiceFiles([]);
                    const [vehicles, cards, alerts, events] = await Promise.all([
                      fetchFleetVehicles(),
                      fetchFleetDashboard(),
                      fetchFleetAlerts(true),
                      fetchMaintenanceEvents(payload.vehicle_id),
                    ]);
                    setFleetVehicles(vehicles);
                    setFleetCards(cards);
                    setFleetAlerts(alerts);
                    setFleetVehicleEvents(events);
                  } catch (err) {
                    toast.error(err.message || 'Αποτυχία αποθήκευσης συμβάντος συντήρησης');
                  }
                }}
                className="fleet-mgmt-modal"
              >
                <div className="fleet-mgmt-modal__head">
                  <div>
                    <h4>Νέο συμβάν συντήρησης</h4>
                    <p>Καταχώρισε service, κόστος και συνοδευτικά αρχεία.</p>
                  </div>
                  <button
                    type="button"
                    className="fleet-mgmt-icon-btn"
                    onClick={() => setServiceModalOpen(false)}
                    aria-label="Κλείσιμο"
                  >
                    <span className="material-symbols-outlined">close</span>
                  </button>
                </div>
                <div className="fleet-mgmt-form">
                  <label>
                    Όχημα
                    <select
                      value={serviceForm.vehicle_id}
                      onChange={(e) =>
                        setServiceForm((p) => ({ ...p, vehicle_id: e.target.value }))
                      }
                    >
                      {(fleetVehicles.length ? fleetVehicles : rows).map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.plate_number || v.licensePlate} ·{' '}
                          {v.make ? `${v.make} ${v.model}` : v.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Χιλιόμετρα
                    <input
                      type="number"
                      min="0"
                      value={serviceForm.mileage}
                      onChange={(e) =>
                        setServiceForm((p) => ({ ...p, mileage: e.target.value }))
                      }
                    />
                  </label>
                  <label>
                    Τύπος service
                    <input
                      value={serviceForm.service_type}
                      onChange={(e) =>
                        setServiceForm((p) => ({ ...p, service_type: e.target.value }))
                      }
                    />
                  </label>
                  <label>
                    Κόστος (€)
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={serviceForm.cost}
                      onChange={(e) =>
                        setServiceForm((p) => ({ ...p, cost: e.target.value }))
                      }
                    />
                  </label>
                  <label className="is-wide">
                    Συνεργείο / Μηχανικός
                    <input
                      value={serviceForm.shop_or_mechanic}
                      onChange={(e) =>
                        setServiceForm((p) => ({ ...p, shop_or_mechanic: e.target.value }))
                      }
                    />
                  </label>
                  <label className="is-wide">
                    Ανταλλακτικά (χωρισμένα με κόμμα)
                    <input
                      value={serviceForm.parts_replaced}
                      onChange={(e) =>
                        setServiceForm((p) => ({ ...p, parts_replaced: e.target.value }))
                      }
                    />
                  </label>
                  <label className="is-wide">
                    Περιγραφή
                    <textarea
                      rows={3}
                      value={serviceForm.description}
                      onChange={(e) =>
                        setServiceForm((p) => ({ ...p, description: e.target.value }))
                      }
                    />
                  </label>
                  <label className="is-wide">
                    Τιμολόγια / Φωτογραφίες
                    <input
                      type="file"
                      multiple
                      onChange={(e) => setServiceFiles(Array.from(e.target.files || []))}
                    />
                  </label>
                </div>
                <div className="fleet-mgmt-modal__foot">
                  <button
                    type="button"
                    className="fleet-mgmt-btn"
                    onClick={() => setServiceModalOpen(false)}
                  >
                    Άκυρο
                  </button>
                  <button type="submit" className="fleet-mgmt-btn fleet-mgmt-btn--accent">
                    Αποθήκευση συμβάντος
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        <AddFleetVehicleModal
          open={addVehicleOpen}
          onClose={() => setAddVehicleOpen(false)}
          onCreated={async (vehicle) => {
            if (vehicle?.id) {
              setFleetVehicles((prev) =>
                prev.some((v) => v.id === vehicle.id) ? prev : [vehicle, ...prev],
              );
              setSelectedFleetVehicleId(vehicle.id);
            }
            try {
              await reloadFleetData(vehicle?.id);
            } catch {
              /* optimistic row already shown */
            }
          }}
        />
      </div>
    );
  };

  const patchLostStatus = async (itemId, status) => {
    try {
      const updated = await updateLostItemStatus(itemId, status);
      setLostItems((prev) => prev.map((i) => (i.id === itemId ? { ...i, ...updated } : i)));
      toast.success('Ενημερώθηκε η κατάσταση');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const removeLostItem = async (itemId) => {
    const item = lostItems.find((row) => row.id === itemId);
    const label = item?.itemCategory ? `${itemId} · ${item.itemCategory}` : itemId;
    if (!window.confirm(`Αφαίρεση της δήλωσης ${label}; Θα φύγει από τη λίστα.`)) return;
    try {
      await deleteLostItem(itemId);
      setLostItems((prev) => prev.filter((row) => row.id !== itemId));
      toast.success('Η δήλωση αφαιρέθηκε');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const renderLostFound = () => {
    return (
      <div className="space-y-stack-lg pb-stack-lg relative animate-in fade-in zoom-in-95 duration-300">
        <div className="flex justify-between items-end mb-8">
          <div>
            <h2 className="font-headline-lg text-headline-lg font-bold tracking-tight text-on-surface mb-2">Απωλεσθέντα</h2>
            <p className="font-body-md text-on-surface-variant max-w-2xl text-lg">
              Διαχείριση αντικειμένων από δηλώσεις πελατών στο My Wallet — ενημέρωση σε πραγματικό χρόνο.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setLostItemsLoading(true);
              fetchAllLostItems()
                .then(setLostItems)
                .catch((e) => toast.error(e.message))
                .finally(() => setLostItemsLoading(false));
            }}
            className="px-4 py-2 rounded-xl border border-outline-variant text-sm font-bold hover:bg-surface-container-low"
          >
            {lostItemsLoading ? 'Φόρτωση…' : 'Ανανέωση'}
          </button>
        </div>

        {lostItemsLoading && lostItems.length === 0 && (
          <p className="text-on-surface-variant text-sm">Φόρτωση δηλώσεων…</p>
        )}
        {!lostItemsLoading && lostItems.length === 0 && (
          <p className="text-on-surface-variant text-sm">Δεν υπάρχουν δηλώσεις απώλειας ακόμα.</p>
        )}

        <div className="bg-white rounded-[32px] shadow-sm border border-black/[0.05] overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-100">
            <thead>
              <tr>
                <th className="px-6 py-4 bg-gray-50 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">ID / Πελάτης</th>
                <th className="px-6 py-4 bg-gray-50 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">Αντικείμενο & Περιγραφή</th>
                <th className="px-6 py-4 bg-gray-50 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">Τελευταία Τοποθεσία</th>
                <th className="px-6 py-4 bg-gray-50 text-center text-xs font-bold text-gray-500 uppercase tracking-wider">Status</th>
                <th className="px-6 py-4 bg-gray-50 text-right text-xs font-bold text-gray-500 uppercase tracking-wider">Ενέργειες</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {lostItems.map(item => (
                <tr key={item.id} className="hover:bg-gray-50 transition-colors">
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div className="font-bold text-gray-900">{item.id}</div>
                    <div className="text-sm text-gray-500">{item.customerName}</div>
                    <div className="text-[10px] text-gray-400 mt-1">{new Date(item.dateReported).toLocaleDateString('el-GR')}</div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="font-bold text-gray-900 mb-1 flex items-center gap-2">
                      {item.itemCategory === 'Ηλεκτρονικά' && <span className="material-symbols-outlined text-sm text-blue-500">smartphone</span>}
                      {item.itemCategory === 'Προσωπικά Έγγραφα' && <span className="material-symbols-outlined text-sm text-amber-500">badge</span>}
                      {item.itemCategory === 'Ρούχα' && <span className="material-symbols-outlined text-sm text-purple-500">checkroom</span>}
                      {item.itemCategory === 'Άλλο' && <span className="material-symbols-outlined text-sm text-gray-500">inventory_2</span>}
                      {item.itemCategory}
                    </div>
                    <div className="text-sm text-gray-600 line-clamp-2 max-w-xs" title={item.description}>{item.description}</div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">
                    <span className="flex items-center gap-1"><span className="material-symbols-outlined text-[16px] text-gray-400">location_on</span> {item.lastSeenLocation}</span>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-center">
                    {item.status === 'OPEN' && <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-700 px-3 py-1 rounded-full text-xs font-bold">OPEN</span>}
                    {item.status === 'FOUND' && <span className="inline-flex items-center gap-1 bg-green-100 text-green-700 px-3 py-1 rounded-full text-xs font-bold">FOUND</span>}
                    {item.status === 'CLOSED' && <span className="inline-flex items-center gap-1 bg-gray-200 text-gray-600 px-3 py-1 rounded-full text-xs font-bold">CLOSED</span>}
                  </td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex items-center justify-end gap-2 flex-wrap">
                      {item.status === 'OPEN' && (
                        <button 
                          type="button"
                          onClick={() => patchLostStatus(item.id, 'FOUND')}
                          className="bg-green-100 text-green-700 hover:bg-green-200 font-bold px-3 py-1.5 rounded-lg text-xs transition-colors flex items-center gap-1"
                        >
                          <span className="material-symbols-outlined text-[14px]">check</span> Βρέθηκε
                        </button>
                      )}
                      {item.status === 'FOUND' && (
                        <button 
                          type="button"
                          onClick={() => patchLostStatus(item.id, 'CLOSED')}
                          className="bg-gray-200 text-gray-700 hover:bg-gray-300 font-bold px-3 py-1.5 rounded-lg text-xs transition-colors flex items-center gap-1"
                        >
                          <span className="material-symbols-outlined text-[14px]">inventory_2</span> Επεστράφη
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => removeLostItem(item.id)}
                        className="bg-rose-50 text-rose-700 hover:bg-rose-100 font-bold px-3 py-1.5 rounded-lg text-xs transition-colors flex items-center gap-1"
                      >
                        <span className="material-symbols-outlined text-[14px]">delete</span> Αφαίρεση
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  const renderBookings = () => {
    const handleCheckIn = async (e, booking) => {
      e.stopPropagation();
      const current =
        booking && typeof booking === 'object'
          ? booking
          : bookings.find((b) => b.id === booking);
      const bookingId = current?.id || booking;
      const lookupKey =
        current?.saasBookingId ||
        current?.pnr ||
        current?.ticketRef ||
        bookingId;
      const nextChecked = !current?.checkedIn;
      try {
        const updated = await patchAdminBooking(lookupKey, {
          checkedIn: nextChecked,
          checkInStatus: nextChecked ? 'CHECKED_IN' : 'NONE',
        });
        setBookings((prev) =>
          prev.map((b) =>
            b.id === bookingId ||
            b.saasBookingId === lookupKey ||
            b.pnr === lookupKey
              ? { ...b, ...updated }
              : b,
          ),
        );
        toast.success(nextChecked ? 'Επιτυχές Check-In!' : 'Check-In ακυρώθηκε');
      } catch (err) {
        toast.error(err.message || 'Αποτυχία ενημέρωσης check-in');
      }
    };

    const handleCancel = async (bookingId) => {
      if (!window.confirm('Ακύρωση κράτησης; Το εισιτήριο θα ακυρωθεί και δεν θα γίνεται δεκτό στο scan.')) {
        return;
      }
      try {
        const updated = await cancelBooking(bookingId);
        setBookings((prev) => prev.map((b) => (b.id === bookingId ? { ...b, ...updated } : b)));
        setSelectedBooking((prev) => (prev?.id === bookingId ? { ...prev, ...updated } : prev));
        toast.success('Η κράτηση ακυρώθηκε');
      } catch (err) {
        toast.error(err.message || 'Αποτυχία ακύρωσης');
      }
    };

    const handleDelete = async (bookingId) => {
      if (
        !window.confirm(
          'Διαγραφή κράτησης οριστικά; Θα φύγει από τη λίστα και θα ελευθερωθούν οι θέσεις. Δεν αναιρείται.',
        )
      ) {
        return;
      }
      try {
        const next = await deleteBooking(bookingId);
        setBookings(Array.isArray(next) ? next : loadBookings());
        setSelectedBooking(null);
        toast.success('Η κράτηση διαγράφηκε');
      } catch (err) {
        toast.error(err.message || 'Αποτυχία διαγραφής');
      }
    };

    /** Orphan group = bookings left after the trip was deleted from Εκδρομές. */
    const handleDeleteOrphanGroup = async (group) => {
      const ids = (group?.bookings || []).map((b) => b.id).filter(Boolean);
      if (!ids.length) return;
      if (
        !window.confirm(
          `Η εκδρομή «${group.tripTitle}» έχει διαγραφεί, αλλά μένουν ${ids.length} κρατήσεις.\n\nΝα διαγραφούν όλες οριστικά; Δεν αναιρείται.`,
        )
      ) {
        return;
      }
      let next = null;
      let failed = 0;
      for (const id of ids) {
        try {
          next = await deleteBooking(id);
        } catch {
          failed += 1;
        }
      }
      setBookings(Array.isArray(next) ? next : loadBookings());
      setSelectedBooking(null);
      if (failed) {
        toast.error(`Διαγράφηκαν ${ids.length - failed}/${ids.length} — ${failed} απέτυχαν`);
      } else {
        toast.success(`Διαγράφηκαν ${ids.length} κρατήσεις της διεγραμμένης εκδρομής`);
      }
    };

    if (selectedBooking) {
      const currentSelectedBooking = bookings.find(
        (b) =>
          b.id === selectedBooking.id ||
          (selectedBooking.saasBookingId &&
            b.saasBookingId === selectedBooking.saasBookingId) ||
          (selectedBooking.pnr && b.pnr === selectedBooking.pnr),
      );
      // Never fall back to a stale selectedBooking — wallet deletes left the
      // detail pane open with a deleted ticket (BK-F15C6C28 still on screen).
      if (!currentSelectedBooking) {
        return (
          <div className="space-y-stack-lg pb-stack-lg relative animate-in fade-in duration-300">
            <div className="rounded-2xl border border-black/[0.06] bg-white p-8 text-center shadow-sm">
              <p className="text-lg font-bold text-slate-900">Η κράτηση διαγράφηκε</p>
              <p className="mt-2 text-sm text-slate-500">
                Δεν υπάρχει πλέον στη λίστα του γραφείου (διαγραφή από Wallet ή άλλη συσκευή).
              </p>
              <button
                type="button"
                className="mt-5 rounded-full bg-slate-900 px-5 py-2.5 text-sm font-bold text-white"
                onClick={() => setSelectedBooking(null)}
              >
                Πίσω στις κρατήσεις
              </button>
            </div>
          </div>
        );
      }

      return (
        <div className="space-y-stack-lg pb-stack-lg relative animate-in fade-in zoom-in-95 duration-300">
          <BookingDetailPanel
            booking={currentSelectedBooking}
            mode="admin"
            onBack={() => setSelectedBooking(null)}
            onPrint={(b) => navigate(ticketPrintPath(b.id))}
            onEmail={openEmailFromBooking}
            onCancel={handleCancel}
            onDelete={handleDelete}
            onOpenCustomer={openCustomerProfile}
            onBookingUpdated={applyBookingUpdate}
          />
        </div>
      );
    }

    // All office trips appear (even with 0 bookings / drafts). Orphan booking titles stay listed too.
    const officeTrips = Array.isArray(trips) ? trips : [];
    const groupsByKey = {};

    const ensureGroup = (key, tripTitle, trip = null) => {
      if (!groupsByKey[key]) {
        groupsByKey[key] = {
          key,
          tripTitle,
          tripId: trip?.id ?? null,
          draft: trip?.status === 'draft',
          coverUrl: tripCoverUrl(trip) || '',
          bookings: [],
          dates: new Set(),
        };
      } else if (trip?.id && !groupsByKey[key].tripId) {
        groupsByKey[key].tripId = trip.id;
        groupsByKey[key].draft = trip.status === 'draft';
        if (!groupsByKey[key].coverUrl) {
          groupsByKey[key].coverUrl = tripCoverUrl(trip) || '';
        }
      }
      return groupsByKey[key];
    };

    for (const trip of officeTrips) {
      const title = String(trip.title || 'Εκδρομή').trim() || 'Εκδρομή';
      ensureGroup(`trip:${trip.id}`, title, trip);
    }

    for (const booking of bookings) {
      const trip =
        (booking.tripId && officeTrips.find((t) => String(t.id) === String(booking.tripId))) ||
        officeTrips.find(
          (t) =>
            String(t.title || '').trim() === String(booking.tripTitle || '').trim() &&
            String(booking.tripTitle || '').trim(),
        ) ||
        null;
      const tripTitle = trip
        ? String(trip.title || 'Εκδρομή').trim() || 'Εκδρομή'
        : String(booking.tripTitle || 'Εκδρομή').trim() || 'Εκδρομή';
      const key = trip ? `trip:${trip.id}` : `title:${tripTitle}`;
      const group = ensureGroup(key, tripTitle, trip);
      group.bookings.push(booking);
      if (!group.coverUrl) {
        group.coverUrl = bookingCoverUrl(booking, officeTrips) || '';
      }
      if (booking.date) group.dates.add(String(booking.date));
      else if (trip?.departureTime) {
        const d = String(trip.departureTime).slice(0, 10);
        if (d) group.dates.add(d);
      }
    }

    // Departure date hint for empty trips (no bookings yet).
    for (const group of Object.values(groupsByKey)) {
      if (group.dates.size === 0 && group.tripId) {
        const trip = officeTrips.find((t) => t.id === group.tripId);
        const d = trip?.departureTime ? String(trip.departureTime).slice(0, 10) : '';
        if (d) group.dates.add(d);
      }
    }

    const sortedGroups = Object.values(groupsByKey)
      .map((group) => {
        const dates = [...group.dates].sort();
        const sortedBookings = [...group.bookings].sort((a, b) => {
          const da = String(a.date || '');
          const db = String(b.date || '');
          if (da !== db) return da.localeCompare(db);
          return String(a.customerName || a.email || '').localeCompare(
            String(b.customerName || b.email || ''),
            'el',
          );
        });
        // tripId missing + bookings present ⇒ trip removed from Εκδρομές, orphan accordion.
        const orphanDeletedTrip = !group.tripId && sortedBookings.length > 0;
        return {
          ...group,
          dates,
          bookings: sortedBookings,
          orphanDeletedTrip,
        };
      })
      .sort((a, b) => {
        // Trips with bookings first, then by title.
        if (a.bookings.length !== b.bookings.length) {
          return b.bookings.length - a.bookings.length;
        }
        return a.tripTitle.localeCompare(b.tripTitle, 'el');
      });

    const q = String(bookingTripQuery || '').trim().toLowerCase();
    const visibleGroups = q
      ? sortedGroups.filter(
          (g) =>
            g.tripTitle.toLowerCase().includes(q) ||
            String(g.tripId || '').includes(q) ||
            g.dates.some((d) => d.includes(q)),
        )
      : sortedGroups;

    return (
      <div className="space-y-stack-lg pb-stack-lg relative animate-in fade-in zoom-in-95 duration-300">
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-end gap-4 mb-6">
          <div>
            <h2 className="font-headline-lg text-headline-lg font-bold tracking-tight text-on-surface mb-2">Διαχείριση Κρατήσεων ανά Ταξίδι</h2>
            <p className="font-body-md text-on-surface-variant max-w-2xl text-lg">
              Όλες οι εκδρομές του γραφείου — με ή χωρίς κρατήσεις. Manifest & θέσεις ανά ταξίδι.
              {bookingsLoading && ' Συγχρονισμός SaaS…'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setBookingsLoading(true);
              void hydrateTripsFromServer()
                .then((result) => {
                  if (result?.trips) setTrips(result.trips);
                  else setTrips(loadTrips());
                })
                .catch(() => setTrips(loadTrips()));
              loadMergedBookings()
                .then(setBookings)
                .finally(() => setBookingsLoading(false));
            }}
            className="px-4 py-2 rounded-full border border-gray-200 text-sm font-bold hover:bg-gray-50 flex items-center gap-2 shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]">sync</span>
            Ανανέωση
          </button>
        </div>

        <div className="relative mb-4">
          <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-[20px]">
            search
          </span>
          <input
            type="search"
            value={bookingTripQuery}
            onChange={(e) => setBookingTripQuery(e.target.value)}
            placeholder="Αναζήτηση εκδρομής (π.χ. Σωτηρα)…"
            className="w-full rounded-2xl border border-slate-200 bg-white pl-11 pr-4 py-3 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40"
          />
        </div>

        {!visibleGroups.length ? (
          <div className="rounded-3xl border border-dashed border-slate-200 bg-white px-6 py-14 text-center">
            <span className="material-symbols-outlined text-4xl text-slate-300">directions_bus</span>
            <p className="mt-3 text-sm font-bold text-slate-800">
              {q ? 'Καμία εκδρομή με αυτό το φίλτρο' : 'Δεν υπάρχουν εκδρομές'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {q
                ? 'Καθαρίστε την αναζήτηση ή ελέγξτε τον τίτλο στην καρτέλα Εκδρομές.'
                : 'Δημιουργήστε μια εκδρομή από Εκδρομές για να εμφανιστεί εδώ.'}
            </p>
          </div>
        ) : null}

        <div className="space-y-4">
          {visibleGroups.map((group) => {
            const key = group.key;
            const isExpanded = expandedTripBookings === key;
            const totalRevenue = group.bookings.reduce((sum, b) => sum + (b.price || 0), 0);
            const checkedInCount = group.bookings.filter((b) => b.checkedIn).length;
            const dateLabel =
              group.dates.length === 0
                ? 'Χωρίς ημερομηνία'
                : group.dates.length === 1
                  ? `Αναχώρηση ${group.dates[0]}`
                  : `${group.dates.length} ημερομηνίες · ${group.dates[0]} → ${group.dates.at(-1)}`;
            const cover = group.coverUrl || '';

            return (
              <div
                key={key}
                className={`rounded-3xl border bg-white overflow-hidden transition-all duration-300 ${
                  isExpanded
                    ? 'border-primary/25 shadow-[0_12px_40px_-18px_rgba(0,80,180,0.35)]'
                    : 'border-black/[0.06] shadow-sm hover:border-black/[0.1] hover:shadow-md'
                }`}
              >
                {/* Trip Header (Accordion Toggle) */}
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={isExpanded}
                  className={`p-3.5 sm:p-4 cursor-pointer flex items-center gap-3.5 sm:gap-4 transition-colors ${
                    isExpanded ? 'bg-slate-50/80 border-b border-slate-100' : 'hover:bg-slate-50/60'
                  }`}
                  onClick={() => setExpandedTripBookings(isExpanded ? null : key)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setExpandedTripBookings(isExpanded ? null : key);
                    }
                  }}
                >
                  <div
                    className="relative h-14 w-20 sm:h-16 sm:w-24 shrink-0 overflow-hidden rounded-2xl bg-gradient-to-br from-slate-100 to-slate-200 ring-1 ring-black/[0.06]"
                    aria-hidden
                  >
                    {cover ? (
                      <img
                        src={cover}
                        alt=""
                        className="h-full w-full object-cover"
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-slate-400">
                        <span className="material-symbols-outlined text-[28px]">photo_camera</span>
                      </div>
                    )}
                    {group.orphanDeletedTrip ? (
                      <span className="absolute inset-0 bg-rose-900/25" />
                    ) : null}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 gap-y-1">
                      <h3 className="font-bold text-gray-900 text-[0.98rem] sm:text-lg truncate max-w-full">
                        {group.tripTitle}
                      </h3>
                      {group.draft ? (
                        <span className="shrink-0 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800">
                          Πρόχειρο
                        </span>
                      ) : null}
                      {group.orphanDeletedTrip ? (
                        <span className="shrink-0 rounded-full bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-800">
                          Διαγραμμένη
                        </span>
                      ) : null}
                    </div>
                    <p className="text-[13px] text-slate-500 font-medium mt-0.5 truncate">{dateLabel}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-wide text-slate-500 md:hidden">
                      <span className="rounded-full bg-slate-100 px-2 py-0.5">
                        {group.bookings.length} κρατ.
                      </span>
                      <span className="rounded-full bg-primary/10 text-primary px-2 py-0.5">
                        €{totalRevenue.toFixed(0)}
                      </span>
                      {checkedInCount > 0 ? (
                        <span className="rounded-full bg-emerald-50 text-emerald-700 px-2 py-0.5">
                          {checkedInCount} check-in
                        </span>
                      ) : null}
                    </div>
                    {group.orphanDeletedTrip ? (
                      <p className="text-xs text-rose-700/90 mt-1">
                        Η εκδρομή αφαιρέθηκε — μένουν {group.bookings.length} κρατήσεις
                      </p>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-3 sm:gap-5 shrink-0">
                    <div className="hidden md:flex items-stretch gap-3">
                      <div className="min-w-[4.5rem] rounded-2xl bg-slate-50 border border-slate-100 px-3 py-2 text-center">
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-0.5">
                          Κρατήσεις
                        </span>
                        <span className="font-bold text-gray-900 text-base leading-none">
                          {group.bookings.length}
                        </span>
                      </div>
                      <div className="min-w-[5.25rem] rounded-2xl bg-primary/[0.06] border border-primary/10 px-3 py-2 text-center">
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-primary/70 mb-0.5">
                          Έσοδα
                        </span>
                        <span className="font-bold text-primary text-base leading-none">
                          €{totalRevenue.toFixed(2)}
                        </span>
                      </div>
                      {group.bookings.length > 0 ? (
                        <div className="min-w-[4.5rem] rounded-2xl bg-emerald-50/80 border border-emerald-100 px-3 py-2 text-center">
                          <span className="block text-[10px] font-bold uppercase tracking-wider text-emerald-700/70 mb-0.5">
                            Check-in
                          </span>
                          <span className="font-bold text-emerald-800 text-base leading-none">
                            {checkedInCount}/{group.bookings.length}
                          </span>
                        </div>
                      ) : null}
                    </div>
                    {group.orphanDeletedTrip ? (
                      <button
                        type="button"
                        className="hidden sm:inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide text-rose-800 hover:bg-rose-100"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteOrphanGroup(group);
                        }}
                      >
                        <span className="material-symbols-outlined text-[16px]" aria-hidden>
                          delete_forever
                        </span>
                        Διαγραφή όλων
                      </button>
                    ) : null}
                    <span
                      className={`material-symbols-outlined text-[26px] transition-transform duration-300 ${
                        isExpanded ? 'rotate-180 text-primary' : 'text-slate-300'
                      }`}
                      aria-hidden
                    >
                      expand_more
                    </span>
                  </div>
                </div>

                {/* Expanded Table */}
                {isExpanded && (
                  <div className="animate-in fade-in slide-in-from-top-4 duration-300">
                    <div className="bg-white">
                      <div className="px-6 py-4 bg-gray-50/50 flex justify-between items-center border-b border-gray-100 gap-3 flex-wrap">
                        <span className="text-sm font-bold text-gray-600">Λίστα Επιβατών (Manifest)</span>
                        <div className="flex items-center gap-3">
                          <span className="text-[11px] font-semibold text-slate-400 hidden sm:inline">
                            Σύρετε οριζόντια για MARK · Μετρητά · Check-in
                          </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            try {
                              const trip =
                                (group.tripId && getTripById(group.tripId)) ||
                                trips.find((t) => t.title === group.tripTitle) ||
                                getTripById(group.bookings[0]?.tripId);
                              exportTripManifestPdf({
                                tripTitle: group.tripTitle,
                                date:
                                  group.dates.length === 1
                                    ? group.dates[0]
                                    : group.dates.join(', '),
                                bookings: group.bookings.map((b) => ({
                                  ...b,
                                  flightSeat: b.flightSeat || b.flight_seat,
                                  currency: trip?.currency || b.currency || 'EUR',
                                })),
                                flights: trip?.flights || [],
                                currency: trip?.currency || 'EUR',
                              });
                              toast.success('Άνοιγμα εκτύπωσης manifest…');
                            } catch (err) {
                              toast.error(err.message || 'Αποτυχία εξαγωγής');
                            }
                          }}
                          className="text-primary hover:text-primary-hover font-bold text-sm flex items-center gap-1 transition-colors"
                        >
                          <span className="material-symbols-outlined text-[18px]">download</span>
                          Εξαγωγή PDF
                        </button>
                        </div>
                      </div>
                      {!group.bookings.length ? (
                        <div className="px-6 py-10 text-center">
                          <p className="text-sm font-bold text-slate-700">Δεν υπάρχουν κρατήσεις ακόμη</p>
                          <p className="text-xs text-slate-500 mt-1">
                            Η εκδρομή είναι διαθέσιμη για επιλογή — οι θέσεις θα εμφανιστούν μόλις γίνουν κρατήσεις.
                          </p>
                        </div>
                      ) : (
                      <div className="overflow-x-auto overscroll-x-contain">
                        <table className="min-w-[64rem] w-full divide-y divide-gray-100">
                        <thead>
                          <tr>
                            <th className="px-4 sm:px-6 py-4 bg-white text-left text-xs font-bold text-gray-500 uppercase tracking-wider">
                              Αναχώρηση
                            </th>
                            <th className="px-4 sm:px-6 py-4 bg-white text-left text-xs font-bold text-gray-500 uppercase tracking-wider min-w-[12rem]">
                              Όνομα Πελάτη
                            </th>
                            <th className="px-4 sm:px-6 py-4 bg-white text-left text-xs font-bold text-gray-500 uppercase tracking-wider">Θέση</th>
                            <th className="px-4 sm:px-6 py-4 bg-white text-left text-xs font-bold text-gray-500 uppercase tracking-wider">Boarding Pass</th>
                            <th className="px-4 sm:px-6 py-4 bg-white text-left text-xs font-bold text-gray-500 uppercase tracking-wider">Τιμή</th>
                            <th className="px-4 sm:px-6 py-4 bg-white text-left text-xs font-bold text-gray-500 uppercase tracking-wider whitespace-nowrap">MARK / Πάροχος</th>
                            <th className="px-4 sm:px-6 py-4 bg-white text-center text-xs font-bold text-gray-500 uppercase tracking-wider whitespace-nowrap">Ενέργειες</th>
                            <th className="px-4 sm:px-6 py-4 bg-white text-center text-xs font-bold text-gray-500 uppercase tracking-wider whitespace-nowrap">Check-in</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {group.bookings.map(booking => {
                            const customerData =
                              getCustomerByEmail(booking.email, CUSTOMER_SERVICE_BUSES) ||
                              loadCustomersByService(CUSTOMER_SERVICE_BUSES).find((c) => c.id === booking.customerId);
                            const balanceDue =
                              Number(booking.balanceDue) ||
                              Math.max(0, Number(booking.price || 0) - Number(booking.amountPaid || 0));
                            const showCash = canRecordCashPayment(booking);
                            return (
                              <tr 
                                key={booking.id} 
                                className={`hover:bg-gray-50 transition-colors cursor-pointer group ${booking.checkedIn ? 'bg-green-50/30' : ''}`}
                                onDoubleClick={() => setSelectedBooking(booking)}
                              >
                                <td className="px-4 sm:px-6 py-4 whitespace-nowrap">
                                  <div className="font-bold text-gray-900 text-sm">{booking.date || '—'}</div>
                                </td>
                                <td className="px-4 sm:px-6 py-4 whitespace-nowrap">
                                  <div className="font-bold text-gray-900 text-base flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openCustomerProfile(booking);
                                      }}
                                      className="hover:text-primary transition-colors flex items-center gap-2 text-left"
                                      title="Καρτέλα πελάτη"
                                    >
                                      {preferDisplayName(
                                        customerData?.name,
                                        booking?.customerName,
                                      ) || 'Unknown'}
                                      <span className="material-symbols-outlined text-[16px] text-primary opacity-70 group-hover:opacity-100">
                                        open_in_new
                                      </span>
                                    </button>
                                    {booking.syncedToSaas && (
                                      <span className="material-symbols-outlined text-[16px] text-indigo-500" title="SaaS PostgreSQL">
                                        cloud_done
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-gray-500 mt-0.5">Κράτηση: #{booking.id}</div>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openBookingTicket(booking);
                                    }}
                                    className="text-xs text-primary font-bold hover:underline mt-1"
                                  >
                                    Προβολή εισιτηρίου
                                  </button>
                                </td>
                                <td className="px-4 sm:px-6 py-4 whitespace-nowrap">
                                  <div className="font-bold text-primary">{booking.seat}</div>
                                </td>
                                <td className="px-4 sm:px-6 py-4 whitespace-nowrap">
                                  {booking.boardingPassIssued ? (
                                    <span className="inline-flex items-center gap-1 text-xs font-bold text-gray-600">
                                      <span className="material-symbols-outlined text-[16px] text-green-500">qr_code</span> Εκδόθηκε
                                    </span>
                                  ) : (
                                    <span className="text-xs text-gray-400 font-medium">Όχι Ακόμα</span>
                                  )}
                                </td>
                                <td className="px-4 sm:px-6 py-4 whitespace-nowrap">
                                  <div className="font-bold text-gray-900">€{Number(booking.price || 0).toFixed(2)}</div>
                                  {balanceDue > 0 && (
                                    <div className="text-xs font-bold text-amber-700 mt-1">
                                      Υπόλοιπο €{balanceDue.toFixed(2)}
                                    </div>
                                  )}
                                </td>
                                <td className="px-4 sm:px-6 py-4 whitespace-nowrap">
                                  <FiscalMarkCell booking={booking} />
                                </td>
                                <td className="px-4 sm:px-6 py-4 whitespace-nowrap text-center">
                                  {showCash ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setCashPaymentBooking(booking);
                                      }}
                                      className="inline-flex items-center gap-1 px-3 py-2 rounded-full bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors shadow-sm"
                                      title={`Καταχώρηση μετρητών · υπόλοιπο €${balanceDue.toFixed(2)}`}
                                    >
                                      <span className="material-symbols-outlined text-[16px]">payments</span>
                                      Μετρητά
                                    </button>
                                  ) : (
                                    <span className="text-xs text-gray-400 font-medium">—</span>
                                  )}
                                </td>
                                <td className="px-4 sm:px-6 py-4 whitespace-nowrap text-center">
                                  {booking.checkedIn ? (
                                    <button 
                                      type="button"
                                      onClick={(e) => handleCheckIn(e, booking)}
                                      className="inline-flex items-center gap-1 px-4 py-2 rounded-full text-sm font-bold bg-green-100 text-green-700 hover:bg-green-200 transition-colors"
                                    >
                                      <span className="material-symbols-outlined text-[18px]">check_circle</span> Checked
                                    </button>
                                  ) : (
                                    <button 
                                      type="button"
                                      onClick={(e) => handleCheckIn(e, booking)}
                                      className="inline-flex items-center gap-1 px-4 py-2 rounded-full text-sm font-bold bg-black text-white hover:bg-gray-800 transition-colors shadow-sm"
                                    >
                                      <span className="material-symbols-outlined text-[18px]">qr_code_scanner</span> Check In
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        </table>
                      </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const isRentCustomersView =
    activeTab === 'customers' && (rentOnly || customerServiceScope === CUSTOMER_SERVICE_RENT);
  const busesHubRequested = shouldRenderBusesHub(activeTab, {
    rentOnly,
    customerServiceScope,
  });
  // Hold the bus hub until the contract is known, and never paint it on a rent office.
  const showBusesHub = officeModulesReady && !rentOnly && busesHubRequested;

  return (
    <FleetTelemetryProvider>
      {showOfficeSetup && (
        <OfficeSetupWizard
          rentEnabled={rentMenuVisible}
          forceOpen={(() => {
            try {
              const q = new URLSearchParams(location.search || '');
              if (q.get('officeSetup') === '1' || q.get('officeSetup') === 'true') return true;
            } catch {
              /* ignore */
            }
            return Boolean(location.state?.officeSetup);
          })()}
          onFinished={() => {
            setShowOfficeSetup(false);
            try {
              const url = new URL(window.location.href);
              if (url.searchParams.has('officeSetup')) {
                url.searchParams.delete('officeSetup');
                window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
              }
            } catch {
              /* ignore */
            }
          }}
          onDismiss={() => {
            setShowOfficeSetup(false);
            try {
              const url = new URL(window.location.href);
              if (url.searchParams.has('officeSetup')) {
                url.searchParams.delete('officeSetup');
                window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
              }
            } catch {
              /* ignore */
            }
          }}
        />
      )}
    <div className="admin-shell bg-[#F8FAFC] text-on-surface h-screen flex overflow-hidden relative">
      <aside className="admin-shell-aside w-[17.5rem] xl:w-80 hidden md:flex flex-col flex-shrink-0 relative z-20">
        <div className="admin-shell-brand shrink-0">
          <button
            type="button"
            className="group block text-left w-full rounded-xl hover:bg-slate-50/80 p-2.5 -m-1 transition-colors"
            onClick={() => setLogoModalOpen(true)}
            aria-label="Αλλαγή λογοτύπου εταιρείας"
            title="Αλλαγή λογοτύπου"
          >
            <span className="flex items-center gap-3 min-h-[3.5rem]">
              <OfficeBrandMark
                className="min-h-14"
                variant="light"
                asLink={false}
                fallbackLabel="Γραφείο"
                refreshKey={brandRefreshKey}
                preferAdmin
                minHeightPx={56}
              />
              <span className="material-symbols-outlined text-[20px] text-slate-300 group-hover:text-primary transition-colors shrink-0">
                edit
              </span>
            </span>
          </button>
        </div>
        <SortableSidebarNav
          activeTab={activeTab}
          settingsSubTab={settingsSubTab}
          fleetOpsSubTab={fleetOpsSubTab}
          fleetRentalTab={fleetRentalTab}
          customerServiceScope={customerServiceScope}
          onTabChange={handleAdminTabChange}
          onSettingsSubTabChange={setSettingsSubTab}
          onSettingsHubFocus={focusSettingsHub}
          onBusesHubFocus={focusBusesHub}
          onFleetOpsSubTabChange={setFleetOpsSubTab}
          onFleetRentalTabChange={setFleetRentalTab}
          onEmailClick={goToEmailMailbox}
          onNavigate={(path) => navigate(path)}
          officeMode={officeMode}
          rentEnabled={rentMenuVisible}
          menuReady={officeModulesReady}
        />
      </aside>

      <AdminMobileNavDrawer
        open={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
        activeTab={activeTab}
        settingsSubTab={settingsSubTab}
        fleetOpsSubTab={fleetOpsSubTab}
        fleetRentalTab={fleetRentalTab}
        customerServiceScope={customerServiceScope}
        onTabChange={handleAdminTabChange}
        onSettingsSubTabChange={setSettingsSubTab}
        onSettingsHubFocus={focusSettingsHub}
        onBusesHubFocus={focusBusesHub}
        onFleetOpsSubTabChange={setFleetOpsSubTab}
        onFleetRentalTabChange={setFleetRentalTab}
        onEmailClick={goToEmailMailbox}
        onNavigate={(path) => navigate(path)}
        officeMode={officeMode}
        rentEnabled={rentMenuVisible}
        menuReady={officeModulesReady}
        brandRefreshKey={brandRefreshKey}
        onEditLogo={() => {
          setMobileNavOpen(false);
          setLogoModalOpen(true);
        }}
      />

      <AddCustomerModal
        open={addCustomerOpen}
        serviceScope={customerServiceScope}
        onClose={() => setAddCustomerOpen(false)}
        onCreated={() => {
          // Stay on the CRM list — opening the detail dumps into the «Εκδρομές»
          // panel and feels like a jump away from Πελατολόγιο.
          refreshCustomersForScope(customerServiceScope);
          setSelectedCustomer(null);
          setActiveTab('customers');
        }}
      />

      <main className="flex-1 flex flex-col relative h-full overflow-hidden">
        <header className="admin-topbar h-16 flex items-center justify-between px-4 sm:px-6 lg:px-8 shrink-0 z-10 sticky top-0 gap-3">
          <button
            type="button"
            className="admin-topbar-menu md:hidden flex items-center justify-center shrink-0"
            aria-label={uiT('open_menu')}
            onClick={() => setMobileNavOpen(true)}
          >
            <span className="material-symbols-outlined">menu</span>
          </button>
          <div className="admin-topbar-search flex items-center gap-4 w-full max-w-sm min-w-0 flex-1">
            <TemplateSearch onUseTemplate={useEmailTemplate} />
          </div>
          <div className="admin-hdr-cluster admin-topbar-tools shrink-0">
            <AdminLanguageSwitcher />
            <AdminMailHeaderButton
              active={activeTab === 'email'}
              onOpenMailbox={goToEmailMailbox}
            />
            <AdminNotificationBell
              onNavigate={(tab, extra = {}) => {
                if (extra.driverId) setChatFocusDriverId(extra.driverId);
                if (!tab) return;
                if (isFleetOpsSubTab(tab)) {
                  setFleetOpsSubTab(sanitizeFleetOpsSubTab(tab));
                  setActiveTab('fleet_ops');
                  return;
                }
                setActiveTab(tab);
              }}
            />
            <AdminAccountMenu />
          </div>
        </header>

        <div
          ref={mainScrollRef}
          className={
            activeTab === 'email' || activeTab === 'email_templates'
              ? 'flex-1 overflow-auto p-3 md:p-4'
              : activeTab === 'dashboard'
                ? 'flex-1 overflow-auto p-4 md:p-5 lg:p-6'
                : isFleetLiveMapTab(activeTab)
                  ? 'flex-1 overflow-auto p-2 sm:p-3 md:p-4'
                : showBusesHub ||
                    activeTab === 'fleet_rental' ||
                    activeTab === 'settings' ||
                    isRentCustomersView
                  ? 'flex-1 overflow-auto p-3 sm:p-4 md:pl-2 md:pr-5 md:py-5'
                : 'flex-1 overflow-auto p-margin-mobile md:p-margin-desktop'
          }
        >
          <div
            className={
              activeTab === 'email' ||
              activeTab === 'email_templates' ||
              activeTab === 'dashboard' ||
              isFleetLiveMapTab(activeTab) ||
              showBusesHub ||
              activeTab === 'fleet_rental' ||
              activeTab === 'settings' ||
              isRentCustomersView
                ? 'w-full min-w-0'
                : 'max-w-container-max mx-auto'
            }
          >
            {activeTab === 'dashboard' && (
              <AdminMenuFade panelKey="dashboard">{renderDashboard()}</AdminMenuFade>
            )}
            {isRentCustomersView && (
              <AdminMenuFade panelKey="customers-rent" className="pb-stack-lg w-full">
                {/* Keep Γραφείο rail (Πελάτες / Κρατήσεις / Χαρτούρα / Νέα κράτηση) while CRM is open. */}
                <RentDeskHub
                  activeTab="clients"
                  hideChromeHeader
                  onTabChange={(id) => {
                    const next = sanitizeRentDeskTab(id || DEFAULT_RENT_DESK_TAB);
                    setSelectedCustomer(null);
                    setFleetRentalTab(next);
                    setActiveTab('fleet_rental');
                  }}
                  onOpenLiveMap={() => setActiveTab('fleet_live_map')}
                >
                  {renderCustomers()}
                </RentDeskHub>
              </AdminMenuFade>
            )}
            {LOYALTY_UI_ENABLED && activeTab === 'loyalty' && (
              <AdminMenuFade panelKey="loyalty">
                <LoyaltyRewardsPanel />
              </AdminMenuFade>
            )}
            {activeTab === 'settings' && (
              <AdminMenuFade panelKey="settings" className="pb-stack-lg w-full">
                <ImpersonationBanner />
                <SettingsHub
                  initialTab={settingsSubTab}
                  hubFocusKey={settingsHubFocusKey}
                  onSubTabChange={setSettingsSubTab}
                  officeMode={officeMode}
                  contractPrefs={{
                    plan: location.state?.plan,
                    interval: location.state?.interval,
                    focusRentModule: Boolean(location.state?.focusRentModule),
                  }}
                />
              </AdminMenuFade>
            )}
            {isFleetLiveMapTab(activeTab) && (
              <AdminMenuFade panelKey="fleet-live-map" className="-mt-1">
                <FleetLiveMapSafe />
              </AdminMenuFade>
            )}
            {!officeModulesReady && (busesHubRequested || activeTab === 'fleet_rental') ? (
              <div className="min-h-[40vh]" aria-busy="true" />
            ) : null}
            {showBusesHub && (
              <AdminMenuFade panelKey="buses-hub" className="pb-stack-lg w-full">
                <BusesHub
                  activeTab={sanitizeBusesHubTab(activeTab)}
                  onNavigate={(id) => {
                    const next = sanitizeBusesHubTab(id || DEFAULT_BUSES_HUB_TAB);
                    if (next === 'fleet_ops') {
                      setFleetOpsSubTab(
                        sanitizeFleetOpsSubTab(fleetOpsSubTab || DEFAULT_FLEET_OPS_TAB),
                      );
                      setActiveTab('fleet_ops');
                      return;
                    }
                    // Always land on CRM list home (not a stuck customer detail).
                    if (next === 'customers') {
                      handleAdminTabChange('customers');
                      return;
                    }
                    // Always land on bookings list home (not a stuck ticket detail).
                    if (next === 'bookings') {
                      goToBookingsHome();
                      return;
                    }
                    setActiveTab(next);
                  }}
                >
                  {activeTab === 'customers' &&
                    customerServiceScope === CUSTOMER_SERVICE_BUSES &&
                    !rentOnly &&
                    renderCustomers()}
                  {activeTab === 'routes' && renderRoutes()}
                  {activeTab === 'fleet' && renderFleet()}
                  {(activeTab === 'fleet_ops' || isFleetOpsSubTab(activeTab)) && (
                    <FleetOpsHub
                      embedded
                      initialTab={fleetOpsSubTab}
                      onSubTabChange={setFleetOpsSubTab}
                      chatFocusDriverId={chatFocusDriverId}
                      onOpenLiveMap={() => setActiveTab('fleet_live_map')}
                      onOpenFleet={() => setActiveTab('fleet')}
                      onOpenPayments={() => {
                        setSettingsSubTab('payments');
                        setActiveTab('settings');
                      }}
                    />
                  )}
                  {activeTab === 'drivers' && renderDrivers()}
                  {activeTab === 'driver_chat' && renderDriverChat()}
                  {activeTab === 'bus_setup' && renderBusSetup()}
                  {activeTab === 'lost_found' && renderLostFound()}
                  {activeTab === 'bookings' && renderBookings()}
                </BusesHub>
              </AdminMenuFade>
            )}
            {officeModulesReady && activeTab === 'fleet_rental' && (
              <AdminMenuFade panelKey="rent-desk" className="pb-stack-lg w-full">
                <RentDeskHub
                  activeTab={fleetRentalTab}
                  onTabChange={setFleetRentalTab}
                  initialTab={fleetRentalTab}
                  onOpenLiveMap={() => setActiveTab('fleet_live_map')}
                  onOpenCustomer={(person) => {
                    setCustomerServiceScope(CUSTOMER_SERVICE_RENT);
                    setCustomers(loadCustomersByService(CUSTOMER_SERVICE_RENT));
                    setSelectedCustomer({ ...person, serviceScope: CUSTOMER_SERVICE_RENT });
                    setFleetRentalTab('clients');
                    setActiveTab('customers');
                  }}
                />
              </AdminMenuFade>
            )}
            {activeTab === 'email' && (
              <AdminMenuFade panelKey="email">
                <EmailHub
                  intent={emailIntent}
                  onIntentHandled={() => setEmailIntent(null)}
                />
              </AdminMenuFade>
            )}
            {activeTab === 'email_templates' && (
              <AdminMenuFade panelKey="email-templates">
                <EmailTemplatesPage
                  onUseTemplate={useEmailTemplate}
                  rentEnabled={rentMenuVisible}
                />
              </AdminMenuFade>
            )}
          </div>
        </div>
      </main>

      <RecordCashPaymentModal
        booking={cashPaymentBooking}
        security={DEFAULT_PAYMENT_SECURITY}
        open={Boolean(cashPaymentBooking)}
        onClose={() => setCashPaymentBooking(null)}
        onConfirm={handleQuickCashPayment}
        confirming={cashPaymentSaving}
      />

      <OfficeLogoChangeModal
        open={logoModalOpen}
        onClose={() => setLogoModalOpen(false)}
        onSaved={() => setBrandRefreshKey((k) => k + 1)}
      />

      {/* React Hot Toast */}
      <Toaster position="top-center" />
    </div>
    </FleetTelemetryProvider>
  );
}
