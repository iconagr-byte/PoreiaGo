import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useRentLang } from '../hooks/useRentLang.js';
import { useLocation, useNavigate, Navigate } from 'react-router-dom';
import {
  getCustomerEmail,
  getCustomerName,
  getCustomerPicture,
  getCustomerToken,
  isCustomer,
  logoutCustomer,
} from '../lib/auth.js';
import { setupRentalPwa } from '../lib/rental/registerRentalPwa.js';
import { useRentMobile } from '../lib/rental/rentDevice.js';
import { resolveOfficeBrand } from '../lib/branding/officeBrand.js';
import { resolveRentAppBranding } from '../lib/rental/rentAppBranding.js';
import {
  getRentThemeById,
  resolveRentPreviewTheme,
  resolveRentTheme,
  rentThemeStyleVars,
  rentThemeToAppearancePatch,
} from '../lib/rental/rentThemes.js';
import {
  isStorefrontPreviewMode,
  readHomepagePreviewDraft,
  subscribeHomepagePreviewDraft,
} from '../lib/homepage/homepagePreview.js';
import { fetchSiteAppearance } from '../services/siteAppearanceApi.js';
import {
  fetchCustomerRentalCatalog,
  fetchPublicRentalAvailability,
  fetchPublicRentalCatalog,
} from '../services/customerRentalApi.js';
import { isClientDemoFleet, withDemoRentFleet } from '../lib/rental/demoRentFleet.js';
import { enrichRentFleet, homeCategoryLabel } from '../lib/rental/rentFleetEnrichment.js';
import {
  countRentFleetByBody,
  rentHomeCategoryFilters,
} from '../lib/rental/rentVehicleCategories.js';
import {
  EMPTY_RENT_FLEET_FILTERS,
  applyRentFleetFilters,
  rentFleetFiltersActive,
} from '../lib/rental/rentFleetFilters.js';
import {
  readRentVehicleSnapshot,
  rememberRentVehicle,
} from '../lib/rental/rentBookingExtras.js';
import {
  navigateToRentDateSearch,
  readRentBookingPrefs,
  rentTripSearchReady,
  writeRentBookingPrefs,
} from '../lib/rental/rentBookingSearch.js';
import RentalCatalogPanel from '../components/wallet/RentalCatalogPanel.jsx';
import RentalInstallPrompt from '../components/rental/RentalInstallPrompt.jsx';
import RentalCustomerCalendar from '../components/rental/RentalCustomerCalendar.jsx';
import RentalWalletPanel from '../components/rental/RentalWalletPanel.jsx';
import RentWalletCheckInBand from '../components/rental/RentWalletCheckInBand.jsx';
import RentGuestLandingExtras from '../components/rental/RentGuestLandingExtras.jsx';
import RentGuestHero from '../components/rental/RentGuestHero.jsx';
import RentBookingSearchBar from '../components/rental/RentBookingSearchBar.jsx';
import RentGuestDock from '../components/rental/RentGuestDock.jsx';
import RentServicesMosaic from '../components/rental/RentServicesMosaic.jsx';
import RentNewsletterStrip from '../components/rental/RentNewsletterStrip.jsx';
import RentGuestTopActions from '../components/rental/RentGuestTopActions.jsx';
import { PreviewDesignModeProvider, usePreviewDesignMode } from '../components/storefront/preview/PreviewDesignMode.jsx';
import RentOfferCard from '../components/rental/RentOfferCard.jsx';
import RentFleetFilterSidebar from '../components/rental/RentFleetFilterSidebar.jsx';
import RentVehicleDetailSheet from '../components/rental/RentVehicleDetailSheet.jsx';
import RentBrandMark from '../components/rental/RentBrandMark.jsx';
import PlatformRentContractsSession from '../components/marketing/PlatformRentContractsSession.jsx';
import RentShowcaseHub from '../components/marketing/RentShowcaseHub.jsx';
import RentCapabilitiesSession from '../components/marketing/RentCapabilitiesSession.jsx';
import { isPlatformMarketingHost } from '../lib/platform/tenantHost.js';
import { officeStorageKey } from '../lib/admin/officeTenantStore.js';
import StorefrontFooter from '../components/storefront/StorefrontFooter.jsx';
import GraphiteDriveStorefront from '../components/rental/graphite-drive/GraphiteDriveStorefront.jsx';
import LoginPage from './LoginPage.jsx';
import '../styles/wallet-pass.css';
import '../styles/rental-pwa.css';
import '../styles/rent-flagship.css';
import '../styles/rent-mobile.css';

const PREFERRED_VEHICLE_ID_KEY = 'rent_preferred_vehicle_id_v1';

function rentFavoritesKey() {
  return officeStorageKey('rent_favorites_v1');
}

function useRentFavorites() {
  const [favorites, setFavorites] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(rentFavoritesKey()) || '[]');
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(rentFavoritesKey(), JSON.stringify(favorites));
    } catch {
      /* ignore */
    }
  }, [favorites]);

  const toggleFavorite = (id) => {
    setFavorites((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return { favorites, toggleFavorite };
}

function rememberPreferredVehicle(vehicle) {
  rememberRentVehicle(vehicle);
  try {
    localStorage.setItem(PREFERRED_VEHICLE_ID_KEY, String(vehicle.id));
  } catch {
    /* ignore */
  }
}

/** Paint the chosen card/layout on the live page before Αποθήκευση. */
function RentLiveThemeSync() {
  const preview = usePreviewDesignMode();
  useLayoutEffect(() => {
    if (!preview?.enabled || !preview.form) return;
    const root = document.querySelector('.rent-app--guest');
    if (!root) return;
    const theme = resolveRentPreviewTheme(preview.form);
    root.dataset.rentCard = theme.fleetCard || 'rent_premium';
    root.dataset.rentFleet = theme.fleetLayout || 'rent_grid_three';
  }, [preview?.enabled, preview?.form]);
  return null;
}

function RentStudioBrandButton({ branding }) {
  const preview = usePreviewDesignMode();
  const live = preview?.form ? resolveRentAppBranding(preview.form, { guest: true }) : null;
  const brand = live || branding;
  return (
    <button
      type="button"
      className={`rent-topbar-brand${preview?.enabled ? ' pdw-click-block' : ''}`}
      data-pdw-block={preview?.enabled ? '1' : undefined}
      aria-label={brand.brandLabel}
      onClick={(e) => {
        if (preview?.enabled && preview.openBlock) {
          e.preventDefault();
          preview.openBlock({
            sectionId: 'rent-brand',
            instanceId: 'rent-header',
            title: brand.brandLabel || 'Header',
          });
          return;
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }}
    >
      <RentBrandMark
        label={brand.brandLabel}
        logoUrl={brand.logoUrl}
        showName={brand.showName}
        showLogo={brand.showLogoInHeader !== false}
        hideFallbackBadge={brand.hideFallbackBadge === true}
        subtitle={brand.brandSubtitle}
        logoHeightPx={brand.logoHeaderHeightPx ?? brand.logoHeightPx}
        logoMaxWidthPx={brand.logoHeaderMaxWidthPx ?? brand.logoMaxWidthPx}
        logoRadiusPx={brand.logoRadiusPx}
        logoPaddingPx={brand.logoPaddingPx}
        logoBgMode={brand.logoBgMode}
        logoBgColor={brand.logoBgColor}
        logoShadow={brand.logoShadow}
        logoZoomPct={brand.logoZoomPct}
        logoShape={brand.logoShape}
        logoFit={brand.logoFit}
        compact={brand.headerCompact}
        logoSurface="header"
      />
    </button>
  );
}

function RentStudioFleetHead({ className, children }) {
  const preview = usePreviewDesignMode();
  return (
    <header
      className={`${className || ''}${preview?.enabled ? ' pdw-click-block' : ''}`}
      data-pdw-block={preview?.enabled ? '1' : undefined}
      onClick={(e) => {
        if (!preview?.enabled || !preview.openBlock) return;
        if (e.target.closest?.('button, input, select, textarea, label, a')) return;
        preview.openBlock({
          sectionId: 'rent-fleet',
          instanceId: 'rent-fleet-layout',
          title: 'Στόλος',
          initialTab: 'layout',
        });
      }}
    >
      {children}
    </header>
  );
}

function RentStudioOfferCard(props) {
  const preview = usePreviewDesignMode();
  if (!preview?.enabled || !preview.openBlock) return <RentOfferCard {...props} />;
  const name = props.vehicle?.display_name || props.vehicle?.model || 'Κάρτα οχήματος';
  const liveCard = preview.form
    ? resolveRentPreviewTheme(preview.form).fleetCard
    : props.templateId;
  const edit = () => {
    preview.openBlock({
      sectionId: 'rent-fleet',
      instanceId: `fleet-card:${props.vehicle?.id || name}`,
      title: name,
      initialTab: 'card',
    });
  };
  return (
    <div className="pdw-click-block" data-pdw-block="1" onClick={edit}>
      <RentOfferCard {...props} templateId={liveCard} onSelect={edit} onOpenDetails={edit} />
    </div>
  );
}

function RentStudioFooter({ children }) {
  const preview = usePreviewDesignMode();
  if (!preview?.enabled || !preview.openBlock) return children;
  return (
    <div
      className="pdw-click-block"
      data-pdw-block="1"
      onClick={(e) => {
        e.preventDefault();
        preview.openBlock({
          sectionId: 'footer',
          instanceId: 'rent-footer',
          title: 'Footer',
        });
      }}
    >
      {children}
    </div>
  );
}

function RentalGuestPreviewApp({ onRequireLogin, onPickVehicle } = {}) {
  const { t, lang } = useRentLang();
  const isMobile = useRentMobile();
  const navigate = useNavigate();
  const [branding, setBranding] = useState(() => resolveRentAppBranding({}, { guest: true }));
  const [footerAddress, setFooterAddress] = useState('');
  const [siteAppearance, setSiteAppearance] = useState(null);
  const [pickupLocations, setPickupLocations] = useState([]);
  const [heroPickup, setHeroPickup] = useState(() => {
    try {
      return String(readRentBookingPrefs()?.pickup_location || '').trim();
    } catch {
      return '';
    }
  });
  const [homeFleet, setHomeFleet] = useState([]);
  const [fleetLoading, setFleetLoading] = useState(true);
  const [homeCategory, setHomeCategory] = useState('');
  const [homeQuery, setHomeQuery] = useState('');
  const deferredHomeQuery = useDeferredValue(homeQuery);
  const [fleetSort, setFleetSort] = useState('default');
  const [fleetFilters, setFleetFilters] = useState(() => ({ ...EMPTY_RENT_FLEET_FILTERS }));
  const [searchActive, setSearchActive] = useState(false);
  const [detailVehicle, setDetailVehicle] = useState(null);
  const { favorites, toggleFavorite } = useRentFavorites();

  const goToServicesStep = (vehicle) => {
    rememberPreferredVehicle(vehicle);
    writeRentBookingPrefs({
      vehicle_id: vehicle?.id || '',
      wizard_step: 'services',
    });
    onPickVehicle?.(vehicle);
    if (!rentTripSearchReady()) {
      navigateToRentDateSearch(navigate, {
        message:
          'Σχεδόν έτοιμο — επίλεξε ημερομηνίες παραλαβής και επιστροφής για να συνεχίσεις με αυτό το όχημα.',
      });
      return;
    }
    navigate('/rent/book/services');
  };

  useEffect(() => {
    let cancelled = false;
    setFleetLoading(true);
    fetchPublicRentalCatalog()
      .then((rows) => {
        if (cancelled) return;
        // Showcase: office fleet, or Hertz-like demo cards when empty.
        setHomeFleet(enrichRentFleet(withDemoRentFleet(Array.isArray(rows) ? rows : []).slice(0, 24)));
      })
      .catch(() => {
        if (cancelled) return;
        setHomeFleet(enrichRentFleet(withDemoRentFleet([])));
      })
      .finally(() => {
        if (!cancelled) setFleetLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let baseAppearance = null;

    const applyAppearance = (data) => {
      if (cancelled) return;
      // Design studio draft (?preview=1) overlays live appearance for theme preview.
      // URL ?theme=<id> wins so the live preview iframe always shows the clicked theme.
      const draft = isStorefrontPreviewMode() ? readHomepagePreviewDraft() : null;
      const themeParam = isStorefrontPreviewMode()
        ? new URLSearchParams(window.location.search).get('theme')
        : null;
      const themeFromUrl = themeParam ? getRentThemeById(themeParam) : null;
      const themePatch =
        themeFromUrl && (themeFromUrl.id === themeParam || themeParam === 'yellow_drive')
          ? rentThemeToAppearancePatch(themeFromUrl, { includeColors: true })
          : null;
      const appearance = { ...(data || {}), ...(draft || {}), ...(themePatch || {}) };
      const brand = resolveOfficeBrand(appearance);
      setFooterAddress(String(appearance?.footer_address || '').trim());
      setSiteAppearance(appearance);
      setPickupLocations(
        Array.isArray(appearance?.rent_pickup_locations)
          ? appearance.rent_pickup_locations.map((x) => String(x || '').trim()).filter(Boolean)
          : [],
      );
      setBranding(
        resolveRentAppBranding(
          {
            ...appearance,
            footer_brand_name: appearance?.footer_brand_name || brand.displayName || '',
            display_name: brand.displayName || '',
            logo_url: appearance?.logo_url || brand.logoUrl || '',
            logo_show_name: brand.showName,
          },
          { guest: true },
        ),
      );
    };

    fetchSiteAppearance()
      .then((data) => {
        if (cancelled) return;
        baseAppearance = data || {};
        applyAppearance(baseAppearance);
      })
      .catch(() => {
        if (cancelled) return;
        if (!isStorefrontPreviewMode()) return;
        const draft = readHomepagePreviewDraft() || {};
        baseAppearance = draft;
        applyAppearance(draft);
      });

    const unsub = isStorefrontPreviewMode()
      ? subscribeHomepagePreviewDraft(() => applyAppearance(baseAppearance || {}))
      : null;

    return () => {
      cancelled = true;
      unsub?.();
    };
  }, []);

  const { cars: carCount, vans: vanCount } = useMemo(
    () => countRentFleetByBody(homeFleet),
    [homeFleet],
  );
  const showingDemoFleet = useMemo(() => isClientDemoFleet(homeFleet), [homeFleet]);
  const homeCategories = useMemo(() => rentHomeCategoryFilters(homeFleet), [homeFleet]);

  const categoryCounts = useMemo(() => {
    const counts = { '': homeFleet.length };
    for (const v of homeFleet) {
      const id = String(v.category || '');
      if (!id) continue;
      counts[id] = (counts[id] || 0) + 1;
    }
    return counts;
  }, [homeFleet]);

  const categoryScopedFleet = useMemo(
    () =>
      homeFleet
        .filter((v) => (homeCategory ? v.category === homeCategory : true))
        .filter((v) => {
          const q = deferredHomeQuery.trim().toLowerCase();
          if (!q) return true;
          return `${v.model || ''} ${v.category || ''} ${v.category_label || ''} ${v.display_blurb || v.description || ''}`
            .toLowerCase()
            .includes(q);
        }),
    [homeFleet, homeCategory, deferredHomeQuery],
  );

  const sidebarFiltersActive = rentFleetFiltersActive(fleetFilters);
  const clearAllFleetFilters = () => {
    setHomeCategory('');
    setHomeQuery('');
    setFleetSort('default');
    setFleetFilters({ ...EMPTY_RENT_FLEET_FILTERS });
  };

  const filteredHomeFleet = useMemo(() => {
    const rows = applyRentFleetFilters(categoryScopedFleet, fleetFilters);

    if (fleetSort === 'price_asc' || fleetSort === 'price_desc') {
      const dir = fleetSort === 'price_asc' ? 1 : -1;
      return [...rows].sort((a, b) => {
        const pa = Number(a?.daily_rate_eur);
        const pb = Number(b?.daily_rate_eur);
        const aOk = Number.isFinite(pa);
        const bOk = Number.isFinite(pb);
        if (!aOk && !bOk) return 0;
        if (!aOk) return 1;
        if (!bOk) return -1;
        return (pa - pb) * dir;
      });
    }
    return rows;
  }, [categoryScopedFleet, fleetFilters, fleetSort]);

  const fleetSubtitle = searchActive
    ? t('available_dates', { n: filteredHomeFleet.length })
    : showingDemoFleet
      ? t('cars_vans_demo', { cars: carCount, vans: vanCount })
      : t('cars_vans', { cars: carCount, vans: vanCount });

  const draftAppearance = isStorefrontPreviewMode() ? readHomepagePreviewDraft() : null;
  const rentTheme = (isStorefrontPreviewMode() ? resolveRentPreviewTheme : resolveRentTheme)({
    ...(siteAppearance || {}),
    ...(draftAppearance || {}),
  });
  const rentThemeVars = useMemo(
    () => rentThemeStyleVars(siteAppearance || {}),
    [siteAppearance],
  );

  if (rentTheme.themeId === 'graphite_drive') {
    return (
      <PreviewDesignModeProvider appearance={siteAppearance || {}}>
        <GraphiteDriveStorefront
          branding={branding}
          siteAppearance={siteAppearance || {}}
          pickupLocations={pickupLocations}
          footerAddress={footerAddress}
          homeFleet={homeFleet}
          fleetLoading={fleetLoading}
          searchActive={searchActive}
          preferredPickup={heroPickup}
          onPreferredPickup={setHeroPickup}
          rentThemeVars={rentThemeVars}
          detailVehicle={detailVehicle}
          onDetailVehicle={setDetailVehicle}
          onRequireLogin={onRequireLogin}
          onSelectVehicle={goToServicesStep}
          onSearch={async (prefs) => {
            const prior = readRentBookingPrefs();
            const resumeServices =
              prior.wizard_step === 'services' &&
              Boolean(prior.vehicle_id || readRentVehicleSnapshot()?.id);
            writeRentBookingPrefs({
              ...(prefs || {}),
              wizard_step: resumeServices ? 'services' : 'vehicle',
            });
            setSearchActive(true);
            setFleetLoading(true);
            try {
              const rows = await fetchPublicRentalAvailability({
                startTime: new Date(prefs.start_time).toISOString(),
                endTime: new Date(prefs.end_time).toISOString(),
                pickupLocation: prefs.pickup_location,
                dropoffLocation: prefs.dropoff_location || prefs.pickup_location,
              });
              setHomeFleet(
                enrichRentFleet(
                  withDemoRentFleet(Array.isArray(rows) ? rows : [], {
                    allowShowcase: false,
                  }).slice(0, 24),
                ),
              );
            } catch {
              /* keep current catalog if availability fails */
            } finally {
              setFleetLoading(false);
              if (resumeServices) {
                navigate('/rent/book/services');
              } else {
                document
                  .getElementById('rent-guest-fleet')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }
            }
          }}
        />
      </PreviewDesignModeProvider>
    );
  }

  return (
    <PreviewDesignModeProvider appearance={siteAppearance || {}}>
    <RentLiveThemeSync />
    <div className={`rent-phone-stage${isMobile ? '' : ' rent-phone-stage--desktop'}`}>
      <div
        className="rent-app rent-app--guest rent-app--flagship"
        data-rent-theme={rentTheme.themeId}
        data-rent-hero={rentTheme.heroStyle}
        data-rent-header={rentTheme.headerStyle}
        data-rent-fleet={rentTheme.fleetLayout}
        data-rent-card={rentTheme.fleetCard}
        style={rentThemeVars}
      >
        <header
          className={`rent-topbar rent-topbar--guest rent-topbar--hdr-${rentTheme.headerStyle || 'glass'}${
            branding.headerCompact || rentTheme.headerCompact ? ' rent-topbar--compact' : ''
          }`}
        >
          <div className="rent-topbar-row">
            <RentGuestTopActions
              brand={
                <RentStudioBrandButton branding={branding} />
              }
              brandLabel={branding.brandLabel}
              onAccount={onRequireLogin}
              phone={String(siteAppearance?.footer_contact_phone || '').trim()}
              onFindVehicle={() => {
                document
                  .getElementById('rent-guest-search')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              }}
            />
          </div>
        </header>

        <main className="rent-home rent-home--guest-land">
          {isPlatformMarketingHost() ? (
            <RentShowcaseHub brandLabel={branding.brandLabel} />
          ) : null}

          {/* Search + fleet as one middle booking unit (not split by marketing). */}
          <div className="rent-book-mid" aria-label="Αναζήτηση και στόλος">
            <RentGuestHero
              brandLabel={branding.brandLabel}
              logoUrl={branding.logoUrl}
              brandSubtitle={branding.brandSubtitle}
              showName={branding.showName}
              showLogo={branding.showLogoInHero !== false}
              hideFallbackBadge={branding.hideFallbackBadge === true}
              heroAlign={branding.heroAlign}
              logoHeightPx={branding.logoHeroHeightPx ?? branding.logoHeightPx}
              logoMaxWidthPx={branding.logoHeroMaxWidthPx ?? branding.logoMaxWidthPx}
              logoSurface="hero"
              logoRadiusPx={branding.logoRadiusPx}
              logoPaddingPx={branding.logoPaddingPx}
              logoBgMode={branding.logoBgMode}
              logoBgColor={branding.logoBgColor}
              logoShadow={branding.logoShadow}
              logoZoomPct={branding.logoZoomPct}
              logoShape={branding.logoShape}
              logoFit={branding.logoFit}
              heroStyle={rentTheme.heroStyle}
              heroLayout={rentTheme.heroLayout}
              heroImageUrl={rentTheme.heroImageUrl}
              title={branding.title}
              titleAccent={branding.titleAccent}
              copy={branding.copy}
              welcomeName={getCustomerName() || ''}
              siteAppearance={siteAppearance}
            >
              <RentBookingSearchBar
                variant="hero"
                brandLabel={branding.brandLabel}
                footerAddress={footerAddress}
                pickupLocations={pickupLocations}
                preferredPickup={heroPickup}
                showDropoffToggle={branding.searchLayout?.showDropoffToggle !== false}
                showPromo={branding.searchLayout?.showPromo !== false}
                submitLabel={branding.searchLayout?.submitLabel || branding.ctaLabel || 'Δες οχήματα'}
                onSearch={async (prefs) => {
                  const prior = readRentBookingPrefs();
                  const resumeServices =
                    prior.wizard_step === 'services' &&
                    Boolean(prior.vehicle_id || readRentVehicleSnapshot()?.id);
                  writeRentBookingPrefs({
                    ...(prefs || {}),
                    wizard_step: resumeServices ? 'services' : 'vehicle',
                  });
                  setSearchActive(true);
                  setFleetLoading(true);
                  try {
                    const rows = await fetchPublicRentalAvailability({
                      startTime: new Date(prefs.start_time).toISOString(),
                      endTime: new Date(prefs.end_time).toISOString(),
                      pickupLocation: prefs.pickup_location,
                      dropoffLocation: prefs.dropoff_location || prefs.pickup_location,
                    });
                    // Date search: never invent availability from marketing demo fleet.
                    setHomeFleet(
                      enrichRentFleet(
                        withDemoRentFleet(Array.isArray(rows) ? rows : [], {
                          allowShowcase: false,
                        }).slice(0, 24),
                      ),
                    );
                  } catch {
                    /* keep current catalog if availability fails */
                  } finally {
                    setFleetLoading(false);
                    if (resumeServices) {
                      navigate('/rent/book/services');
                      return;
                    }
                    document
                      .getElementById('rent-guest-fleet')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }
                }}
              />
            </RentGuestHero>

            <div className="rent-home-stack rent-home-stack--landing rent-home-stack--book-mid">
              <div id="rent-guest-fleet" className="rent-fleet-shell">
                <RentFleetFilterSidebar
                  vehicles={categoryScopedFleet}
                  filters={fleetFilters}
                  onChange={setFleetFilters}
                />

                <section className="rent-land-band rent-land-band--pick" aria-label={t('fleet_rental')}>
                  <div className="rent-land-inner rent-land-inner--pick">
                    <RentStudioFleetHead className="rent-pick-head">
                      <div className="rent-pick-head-main">
                        <p className="rent-pick-eyebrow">{t('fleet')}</p>
                        <h2 className="rent-pick-head-title">
                          {t('pick_vehicle')}
                          <span className="rent-pick-count">{filteredHomeFleet.length}</span>
                        </h2>
                        <p className="rent-pick-head-sub">{fleetSubtitle}</p>
                        {homeCategory || homeQuery || sidebarFiltersActive ? (
                          <div className="rent-pick-head-meta">
                            <button
                              type="button"
                              className="rent-pick-active-chip"
                              onClick={clearAllFleetFilters}
                            >
                              <span className="material-symbols-outlined" aria-hidden>
                                filter_alt_off
                              </span>
                              {t('clear_filters')}
                            </button>
                          </div>
                        ) : null}
                      </div>

                      <div className="rent-pick-toolbar">
                        <div className="rent-pick-cats" role="tablist" aria-label={t('fleet')}>
                          {homeCategories.map((c) => (
                            <button
                              key={c || 'all'}
                              type="button"
                              role="tab"
                              aria-selected={homeCategory === c}
                              className={`rent-pick-cat${homeCategory === c ? ' is-active' : ''}`}
                              onClick={() => setHomeCategory(c)}
                            >
                              <span>{homeCategoryLabel(c, lang)}</span>
                              <span className="rent-pick-cat-count">{categoryCounts[c] ?? 0}</span>
                            </button>
                          ))}
                        </div>

                        <div className="rent-pick-filters">
                          <label className="rent-pick-filter rent-pick-filter--search">
                            <span className="material-symbols-outlined" aria-hidden>
                              search
                            </span>
                            <input
                              type="search"
                              value={homeQuery}
                              onChange={(e) => setHomeQuery(e.target.value)}
                              placeholder={t('search') + '…'}
                              aria-label={t('search')}
                            />
                            {homeQuery ? (
                              <button
                                type="button"
                                className="rent-pick-search-clear"
                                aria-label={t('clear_search')}
                                onClick={(e) => {
                                  e.preventDefault();
                                  setHomeQuery('');
                                }}
                              >
                                <span className="material-symbols-outlined" aria-hidden>
                                  close
                                </span>
                              </button>
                            ) : null}
                          </label>
                          <label className="rent-pick-filter rent-pick-filter--sort">
                            <span className="visually-hidden">Ταξινόμηση</span>
                            <select
                              value={fleetSort}
                              onChange={(e) => setFleetSort(e.target.value)}
                              aria-label="Ταξινόμηση"
                            >
                              <option value="default">{t('sort_default')}</option>
                              <option value="price_asc">{t('sort_price_asc')}</option>
                              <option value="price_desc">{t('sort_price_desc')}</option>
                            </select>
                          </label>
                        </div>
                      </div>
                    </RentStudioFleetHead>

                    {fleetLoading ? (
                      <p className="rent-home-fleet-empty">{t('loading_fleet')}</p>
                    ) : filteredHomeFleet.length ? (
                      <div className="rent-offer-list rent-offer-list--guest">
                        {filteredHomeFleet.map((v, index) => (
                          <RentStudioOfferCard
                            key={v.id}
                            vehicle={v}
                            recommended={index === 0}
                            totalPrice={v.daily_rate_eur}
                            priceKicker={t('from_per_day')}
                            ctaLabel={t('select')}
                            templateId={rentTheme.fleetCard}
                            onSelect={() => goToServicesStep(v)}
                            onOpenDetails={() => setDetailVehicle(v)}
                          />
                        ))}
                      </div>
                    ) : (
                      <div className="rent-pick-empty">
                        <span className="material-symbols-outlined" aria-hidden>
                          directions_car
                        </span>
                        <p>
                          {searchActive
                            ? t('no_vehicle')
                            : t('no_vehicle_match')}
                        </p>
                        {homeCategory || homeQuery || sidebarFiltersActive ? (
                          <button
                            type="button"
                            className="rent-pick-empty-reset"
                            onClick={clearAllFleetFilters}
                          >
                            {t('clear_filters')}
                          </button>
                        ) : null}
                      </div>
                    )}
                  </div>
                </section>
              </div>

              {/* Office-configurable story panes — below fleet, coastal (not Hertz). */}
              <RentServicesMosaic appearance={siteAppearance} />
              {/* Newsletter CTA — photo + seafoam form under mosaic. */}
              <RentNewsletterStrip appearance={siteAppearance || {}} />
            </div>
          </div>

          {/* Platform marketing only — never on tenant office /rent. */}
          {isPlatformMarketingHost() ? (
            <>
              <RentCapabilitiesSession />
              <PlatformRentContractsSession />
              <div className="rent-home-stack rent-home-stack--landing">
                <RentGuestLandingExtras
                  brandLabel={branding.brandLabel}
                  onRequireLogin={onRequireLogin}
                  onStartSearch={() => {
                    document
                      .getElementById('rent-guest-search')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }}
                />
              </div>
            </>
          ) : null}

          {/* Full office footer — legal, contact, copyright + discreet staff login. */}
          <RentStudioFooter>
          <StorefrontFooter
            siteAppearance={siteAppearance || {}}
            templateId={
              String(siteAppearance?.footer_template || '').trim() || 'classic_columns'
            }
            tripsEnabled={false}
            rentEnabled
          />
          </RentStudioFooter>
        </main>

        {/* Phone-only bottom dock — desktop already has header Account / filters. */}
        {isMobile ? (
          <RentGuestDock
            active="book"
            helpHref={
              String(siteAppearance?.footer_contact_phone || '').trim()
                ? `tel:${String(siteAppearance.footer_contact_phone).replace(/\s+/g, '')}`
                : ''
            }
            onBook={() => {
              document
                .getElementById('rent-guest-search')
                ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }}
            onRentals={onRequireLogin}
            onAccount={onRequireLogin}
            onHelp={() => {
              const phone = String(siteAppearance?.footer_contact_phone || '').trim();
              if (phone) {
                window.location.href = `tel:${phone.replace(/\s+/g, '')}`;
                return;
              }
              document
                .getElementById('rent-guest-search')
                ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }}
          />
        ) : null}
      </div>
      <RentVehicleDetailSheet
        vehicle={detailVehicle}
        onClose={() => setDetailVehicle(null)}
        onSelect={(v) => goToServicesStep(v)}
      />
    </div>
    </PreviewDesignModeProvider>
  );
}

function RentalAuthGate() {
  // Re-check auth after in-place login (same URL /rent).
  const location = useLocation();
  const navigate = useNavigate();
  const path = location.pathname || '';
  const isWalletPath = path === '/rent/wallet' || path.startsWith('/rent/wallet/');
  const continueToBooking = Boolean(
    location.state?.rentContinue ||
      location.state?.from === '/rent/book/services' ||
      location.state?.from === '/rent/book/details' ||
      location.state?.from === '/rent/book/payment',
  );
  const continueTarget =
    location.state?.from === '/rent/book/payment'
      ? '/rent/book/payment'
      : location.state?.from === '/rent/book/details'
        ? '/rent/book/details'
        : '/rent/book/services';
  const fromLookup = Boolean(location.state?.rentLookup || location.state?.openRentWallet);
  // Guests always land on the /rent hero. Wallet / book continue open login.
  const [showLogin, setShowLogin] = useState(() => continueToBooking || isWalletPath || fromLookup);
  useEffect(() => setupRentalPwa(), []);

  useEffect(() => {
    if (continueToBooking || isWalletPath || fromLookup) setShowLogin(true);
  }, [continueToBooking, isWalletPath, fromLookup]);

  useEffect(() => {
    if (getCustomerToken() && continueToBooking) {
      navigate(continueTarget, { replace: true });
    }
  }, [continueToBooking, continueTarget, navigate, location.key]);

  if (isCustomer() && !getCustomerToken()) logoutCustomer();

  if (getCustomerToken()) {
    if (continueToBooking) return null;
    return (
      <RentalAuthenticatedApp
        key={location.key}
        walletFocus={isWalletPath || fromLookup}
      />
    );
  }

  if (showLogin) {
    // Prefer dedicated green /rent/login for wallet/lookup deep-links.
    if (isWalletPath || fromLookup) {
      return (
        <Navigate
          to="/rent/login"
          replace
          state={{
            ...(location.state || {}),
            from: '/wallet?tab=rentals',
            rentEntrance: true,
          }}
        />
      );
    }
    return (
      <LoginPage
        rentEntrance
        key={continueToBooking ? 'rent-continue' : 'rent-login'}
      />
    );
  }

  return (
    <RentalGuestPreviewApp
      onRequireLogin={() =>
        navigate('/rent/login', {
          state: { from: '/wallet?tab=rentals', rentEntrance: true },
        })
      }
      onPickVehicle={() => {
        /* handled in guest */
      }}
    />
  );
}

function RentalAuthenticatedApp({ walletFocus = false } = {}) {
  const { t, lang } = useRentLang();
  const isMobile = useRentMobile();
  const location = useLocation();
  const [branding, setBranding] = useState(() => resolveRentAppBranding({}));
  const [rentTheme, setRentTheme] = useState(() => resolveRentTheme({}));
  const [calKey, setCalKey] = useState(0);
  const [walletKey, setWalletKey] = useState(0);
  const highlightBookingId = String(location.state?.highlightRentalBooking || '').trim();
  const openWalletFromLookup = Boolean(
    walletFocus || location.state?.openRentWallet || highlightBookingId,
  );
  const [homeFleet, setHomeFleet] = useState([]);
  const [fleetLoading, setFleetLoading] = useState(true);
  const [featuredVehicle, setFeaturedVehicle] = useState(null);
  const [homeCategory, setHomeCategory] = useState('');
  const [homeQuery, setHomeQuery] = useState('');
  const [detailVehicle, setDetailVehicle] = useState(null);
  const { favorites, toggleFavorite } = useRentFavorites();

  useEffect(() => setupRentalPwa(), []);

  useEffect(() => {
    if (!openWalletFromLookup) return undefined;
    const t = window.setTimeout(() => {
      setWalletKey((k) => k + 1);
      const el = document.getElementById('rent-wallet');
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
    return () => window.clearTimeout(t);
  }, [openWalletFromLookup, highlightBookingId, location.key, walletFocus]);

  useEffect(() => {
    let cancelled = false;
    fetchSiteAppearance()
      .then((data) => {
        if (cancelled) return;
        const brand = resolveOfficeBrand(data || {});
        setRentTheme(resolveRentTheme(data || {}));
        setBranding(
          resolveRentAppBranding({
            ...(data || {}),
            footer_brand_name: data?.footer_brand_name || brand.displayName || '',
            display_name: brand.displayName || '',
            logo_url: data?.logo_url || brand.logoUrl || '',
            logo_show_name: brand.showName,
          }),
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const homeCategories = useMemo(() => rentHomeCategoryFilters(homeFleet), [homeFleet]);

  const filteredHomeFleet = homeFleet
    .filter((v) => (homeCategory ? v.category === homeCategory : true))
    .filter((v) => {
      const q = homeQuery.trim().toLowerCase();
      if (!q) return true;
      return `${v.model || ''} ${v.category || ''} ${v.category_label || ''} ${v.display_blurb || v.description || ''}`
        .toLowerCase()
        .includes(q);
    });

  useEffect(() => {
    let cancelled = false;
    setFleetLoading(true);
    fetchCustomerRentalCatalog()
      .then((rows) => {
        if (cancelled) return;
        const sliced = enrichRentFleet(withDemoRentFleet(Array.isArray(rows) ? rows : []).slice(0, 24));
        setHomeFleet(sliced);
        try {
          const preferredId = localStorage.getItem(PREFERRED_VEHICLE_ID_KEY);
          if (preferredId) {
            const found = sliced.find((v) => String(v.id) === String(preferredId));
            if (found) setFeaturedVehicle(found);
          }
        } catch {
          /* ignore */
        }
      })
      .catch(() => {
        if (cancelled) return;
        setHomeFleet(enrichRentFleet(withDemoRentFleet([])));
      })
      .finally(() => {
        if (!cancelled) setFleetLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const profile = useMemo(() => {
    const email = (getCustomerEmail() || '').toLowerCase();
    return {
      email,
      name: getCustomerName() || email.split('@')[0] || 'Πελάτης',
      picture: getCustomerPicture() || '',
    };
  }, []);

  const navigate = useNavigate();

  const scrollToSection = (id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const openWallet = () => {
    navigate('/wallet?tab=rentals', {
      state: {
        ...(location.state || {}),
        walletTab: 'rentals',
        openRentWallet: true,
      },
    });
  };

  const pickVehicle = (v) => {
    setFeaturedVehicle(v);
    rememberPreferredVehicle(v);
    writeRentBookingPrefs({
      vehicle_id: v?.id || '',
      wizard_step: 'services',
    });
    if (!rentTripSearchReady()) {
      navigateToRentDateSearch(navigate, {
        message:
          'Σχεδόν έτοιμο — επίλεξε ημερομηνίες παραλαβής και επιστροφής για να συνεχίσεις με αυτό το όχημα.',
      });
      return;
    }
    navigate('/rent/book/services');
  };

  return (
    <div
      className={`rent-phone-stage rent-phone-stage--inline${
        isMobile ? ' rent-phone-stage--mobile-wallet' : ' rent-phone-stage--desktop'
      }`}
    >
      <div
        className="rent-app rent-app--inline"
        data-rent-card={rentTheme.fleetCard}
        data-rent-fleet={rentTheme.fleetLayout}
      >
        <header
          className={`rent-topbar${branding.headerCompact ? ' rent-topbar--compact' : ''}`}
        >
          <button
            type="button"
            className="rent-topbar-brand"
            aria-label={branding.brandLabel}
            onClick={() => scrollToSection(isMobile ? 'rent-wallet' : 'rent-home')}
          >
            <RentBrandMark
              label={branding.brandLabel}
              logoUrl={branding.logoUrl}
              showName={branding.showName}
              showLogo={branding.showLogoInHeader !== false}
              hideFallbackBadge={branding.hideFallbackBadge === true}
              subtitle={branding.brandSubtitle}
              logoHeightPx={branding.logoHeaderHeightPx ?? branding.logoHeightPx}
              logoMaxWidthPx={branding.logoHeaderMaxWidthPx ?? branding.logoMaxWidthPx}
              logoRadiusPx={branding.logoRadiusPx}
              logoPaddingPx={branding.logoPaddingPx}
              logoBgMode={branding.logoBgMode}
              logoBgColor={branding.logoBgColor}
              logoShadow={branding.logoShadow}
              logoZoomPct={branding.logoZoomPct}
              logoShape={branding.logoShape}
              logoFit={branding.logoFit}
              compact={branding.headerCompact}
              logoSurface="header"
            />
          </button>
          <button type="button" className="rent-btn rent-btn-wallet" onClick={openWallet}>
            <span className="material-symbols-outlined" aria-hidden>
              account_balance_wallet
            </span>
            My Wallet
          </button>
        </header>

        <main className="rent-main rent-main--inline">
          {!isMobile ? (
            <section id="rent-home" className="rent-inline-section" aria-label="Αρχική">
              <section className="rent-hero rent-hero--inline" aria-label="Ενοικίαση">
                <div className="rent-hero-brand">
                  <RentBrandMark
                    label={branding.brandLabel}
                    logoUrl={branding.logoUrl}
                    showName={branding.showName}
                    showLogo={branding.showLogoInHero !== false}
                    hideFallbackBadge={branding.hideFallbackBadge === true}
                    subtitle={branding.brandSubtitle}
                    logoHeightPx={branding.logoHeroHeightPx ?? branding.logoHeightPx}
                    logoMaxWidthPx={branding.logoHeroMaxWidthPx ?? branding.logoMaxWidthPx}
                    logoSurface="hero"
                    logoRadiusPx={branding.logoRadiusPx}
                    logoPaddingPx={branding.logoPaddingPx}
                    logoBgMode={branding.logoBgMode}
                    logoBgColor={branding.logoBgColor}
                    logoShadow={branding.logoShadow}
                    logoZoomPct={branding.logoZoomPct}
                    logoShape={branding.logoShape}
                    logoFit={branding.logoFit}
                  />
                </div>
                <h1 className="rent-hero-title">{branding.title}</h1>
                <p className="rent-hero-copy">{branding.copy}</p>
                <button type="button" className="rent-hero-cta" onClick={() => scrollToSection('rent-book')}>
                  <span className="material-symbols-outlined" aria-hidden>
                    search
                  </span>
                  {branding.ctaLabel}
                </button>
              </section>

              <div className="rent-home-stack">
                <RentalInstallPrompt force />
                <section className="rent-home-fleet" aria-label={t('fleet_rental')}>
                  <div className="rent-home-fleet-head">
                    <h2>{t('fleet_rental')}</h2>
                    <button
                      type="button"
                      className="rent-home-fleet-link"
                      onClick={() => scrollToSection('rent-book')}
                    >
                      Δες κράτηση
                    </button>
                  </div>
                  <div className="rent-home-fleet-tools">
                    <input
                      type="search"
                      value={homeQuery}
                      onChange={(e) => setHomeQuery(e.target.value)}
                      placeholder="Αναζήτηση μοντέλου ή περιγραφής…"
                    />
                    <div className="rent-home-fleet-cats">
                      {homeCategories.map((c) => (
                        <button
                          key={c || 'all'}
                          type="button"
                          className={homeCategory === c ? 'is-active' : ''}
                          onClick={() => setHomeCategory(c)}
                        >
                          {homeCategoryLabel(c, lang)}
                        </button>
                      ))}
                    </div>
                  </div>
                  {fleetLoading ? (
                    <p className="rent-home-fleet-empty">{t('loading_fleet')}</p>
                  ) : filteredHomeFleet.length ? (
                    <div className="rent-offer-list rent-offer-list--home">
                      {filteredHomeFleet.map((v, index) => (
                        <RentOfferCard
                          key={v.id}
                          vehicle={v}
                          recommended={index === 0}
                          totalPrice={v.daily_rate_eur}
                          priceKicker={t('from_per_day')}
                          ctaLabel={t('select')}
                          templateId={rentTheme.fleetCard}
                          onSelect={() => pickVehicle(v)}
                          onOpenDetails={() => setDetailVehicle(v)}
                        />
                      ))}
                    </div>
                  ) : (
                    <p className="rent-home-fleet-empty">
                      Δεν βρέθηκαν οχήματα για τα φίλτρα που έβαλες.
                    </p>
                  )}
                </section>
              </div>
            </section>
          ) : null}

          <section id="rent-wallet" className="rent-inline-section rent-inline-section--wallet">
            <RentWalletCheckInBand officeName={branding.brandLabel}>
              <div className="rent-panel rent-panel--wallet">
                <h2>My Wallet</h2>
                <p className="rent-panel-lead">
                  Εισιτήρια και ενοικιάσεις στο ίδιο My Wallet — άνοιξε την καρτέλα Ενοικιάσεις.
                </p>
                <button
                  type="button"
                  className="rent-btn rent-btn-wallet"
                  onClick={openWallet}
                >
                  <span className="material-symbols-outlined" aria-hidden>
                    account_balance_wallet
                  </span>
                  Άνοιγμα My Wallet
                </button>
                {highlightBookingId ? (
                  <RentalWalletPanel
                    brandLabel={branding.brandLabel}
                    passengerName={profile.name}
                    refreshKey={walletKey}
                    highlightBookingId={highlightBookingId}
                    onBookVehicle={() => scrollToSection('rent-book')}
                  />
                ) : null}
              </div>
            </RentWalletCheckInBand>
          </section>

          <section id="rent-book" className="rent-inline-section">
            <div className="rent-panel">
              <h2>Κράτηση</h2>
              <p className="rent-panel-lead">
                Επιλέξτε ημερομηνίες και όχημα — η κράτηση περνάει αμέσως στο γραφείο.
              </p>
              <RentalCatalogPanel
                mode="book"
                preferredVehicle={featuredVehicle}
                onClearPreferred={() => {
                  setFeaturedVehicle(null);
                  try {
                    localStorage.removeItem(PREFERRED_VEHICLE_ID_KEY);
                  } catch {
                    /* ignore */
                  }
                }}
                onBooked={() => {
                  setCalKey((k) => k + 1);
                  setWalletKey((k) => k + 1);
                  try {
                    localStorage.removeItem(PREFERRED_VEHICLE_ID_KEY);
                  } catch {
                    /* ignore */
                  }
                  requestAnimationFrame(() => scrollToSection('rent-wallet'));
                }}
              />
            </div>
          </section>

          <section id="rent-calendar" className="rent-inline-section">
            <div className="rent-panel">
              <h2>Ημερολόγιο</h2>
              <p className="rent-panel-lead">
                Οι κρατήσεις σας ανά μέρα — επιλέξτε ημερομηνία και δείτε την παραλαβή στον χάρτη.
              </p>
              <RentalCustomerCalendar refreshKey={calKey} />
            </div>
          </section>

          <section id="rent-account" className="rent-inline-section">
            <div className="rent-panel">
              <h2>Λογαριασμός</h2>
              <p className="rent-panel-lead">
                Στοιχεία σύνδεσης. Εισιτήρια και ενοικιάσεις ανοίγουν στο ίδιο My Wallet.
              </p>
              <dl style={{ margin: 0 }}>
                <div className="rent-account-row">
                  <div>
                    <dt>Όνομα</dt>
                    <dd>{profile.name}</dd>
                  </div>
                </div>
                <div className="rent-account-row">
                  <div>
                    <dt>Email</dt>
                    <dd>{profile.email}</dd>
                  </div>
                </div>
              </dl>
              <RentalInstallPrompt force />
              <div style={{ display: 'grid', gap: '0.6rem', marginTop: '1.25rem' }}>
                <button
                  type="button"
                  className="rent-btn rent-btn-danger rent-btn-block"
                  onClick={() => {
                    logoutCustomer();
                    window.location.assign('/');
                  }}
                >
                  Αποσύνδεση
                </button>
              </div>
            </div>
          </section>
        </main>
      </div>
      <RentVehicleDetailSheet
        vehicle={detailVehicle}
        onClose={() => setDetailVehicle(null)}
        onSelect={(v) => pickVehicle(v)}
      />
    </div>
  );
}

export default function RentalCustomerApp() {
  return <RentalAuthGate />;
}
