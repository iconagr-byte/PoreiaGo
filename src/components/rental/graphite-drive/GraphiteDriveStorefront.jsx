import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useRentLang } from '../../../hooks/useRentLang.js';
import { rentHeroDefaults } from '../../../lib/rental/rentI18n.js';
import { RENT_GUEST_HERO } from '../../../lib/rental/rentGuestHero.js';
import { resolveRentAppBranding } from '../../../lib/rental/rentAppBranding.js';
import { resolveRentGuestHeroBenefits } from '../../../lib/rental/rentGuestHero.js';
import { resolveRentServicesMosaic, followRentServicesMosaicHref } from '../../../lib/rental/rentServicesMosaic.js';
import { resolveSiteAssetUrl } from '../../../services/siteAppearanceApi.js';
import { readPageSlider } from '../../../lib/homepage/pageSlider.js';
import { rentHeroPhoto, resolveRentPreviewTheme, resolveRentTheme } from '../../../lib/rental/rentThemes.js';
import { rentDurationDays } from './graphiteDriveDuration.js';
import {
  buildRentLocationOptions,
  readRentBookingPrefs,
} from '../../../lib/rental/rentBookingSearch.js';
import {
  rentHomeCategoryFilters,
} from '../../../lib/rental/rentVehicleCategories.js';
import { homeCategoryLabel } from '../../../lib/rental/rentFleetEnrichment.js';
import {
  EMPTY_RENT_FLEET_FILTERS,
  applyRentFleetFilters,
  rentFleetFiltersActive,
} from '../../../lib/rental/rentFleetFilters.js';
import SiteHeroSlider from '../../shared/SiteHeroSlider.jsx';
import RentBrandMark from '../RentBrandMark.jsx';
import RentFleetFilterSidebar from '../RentFleetFilterSidebar.jsx';
import RentVehicleDetailSheet from '../RentVehicleDetailSheet.jsx';
import { usePreviewDesignMode } from '../../storefront/preview/PreviewDesignMode.jsx';
import GraphiteDriveHeader from './GraphiteDriveHeader.jsx';
import GraphiteDriveSearchBar from './GraphiteDriveSearchBar.jsx';
import GraphiteDriveFleetCard from './GraphiteDriveFleetCard.jsx';
import GraphiteDriveFooter from './GraphiteDriveFooter.jsx';
import GraphiteDriveNewsletter from './GraphiteDriveNewsletter.jsx';
import '../../../styles/rent-graphite-drive.css';

function scrollToId(id) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export default function GraphiteDriveStorefront({
  branding = {},
  siteAppearance = {},
  pickupLocations = [],
  footerAddress = '',
  homeFleet = [],
  fleetLoading = false,
  searchActive = false,
  preferredPickup = '',
  onPreferredPickup,
  onSearch,
  onSelectVehicle,
  onRequireLogin,
  rentThemeVars = {},
  detailVehicle,
  onDetailVehicle,
} = {}) {
  const { lang, t } = useRentLang();
  const navigate = useNavigate();
  const preview = usePreviewDesignMode();
  const liveBrand = preview?.form ? resolveRentAppBranding(preview.form, { guest: true }) : branding;
  const appearance = preview?.form || siteAppearance || {};
  const rentTheme = preview?.enabled
    ? resolveRentPreviewTheme(appearance)
    : resolveRentTheme(appearance);
  const fleetCard = rentTheme.fleetCard || 'rent_premium';
  const defaults = rentHeroDefaults(lang);
  const [homeCategory, setHomeCategory] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [fleetFilters, setFleetFilters] = useState(() => ({ ...EMPTY_RENT_FLEET_FILTERS }));
  const [durationDays, setDurationDays] = useState(() => {
    const prefs = readRentBookingPrefs();
    return rentDurationDays(prefs.start_time, prefs.end_time);
  });

  const rawTitle = String(liveBrand.title || '').trim();
  const rawAccent = String(liveBrand.titleAccent || '').trim();
  const headline = !rawTitle || rawTitle === RENT_GUEST_HERO.title ? defaults.title : rawTitle;
  const accent =
    !rawAccent || rawAccent === RENT_GUEST_HERO.titleAccent ? defaults.titleAccent : rawAccent;
  const subtitle = String(liveBrand.copy || '').trim() || defaults.tagline;
  const heroImage = rentHeroPhoto(
    appearance.rent_hero_image_url || '/images/rent-hero-coastal-road-4k.jpg',
  );
  const slider = readPageSlider(appearance, 'rent');
  const benefits = resolveRentGuestHeroBenefits(appearance.rent_guest_hero_benefits);
  const mosaic = resolveRentServicesMosaic(appearance);
  const locations = useMemo(
    () =>
      buildRentLocationOptions({
        brandLabel: liveBrand.brandLabel,
        footerAddress,
        pickupLocations,
      }),
    [liveBrand.brandLabel, footerAddress, pickupLocations],
  );
  const categories = useMemo(() => rentHomeCategoryFilters(homeFleet), [homeFleet]);
  const categoryScopedFleet = useMemo(
    () =>
      homeCategory
        ? homeFleet.filter((v) => String(v.category || '') === homeCategory)
        : homeFleet,
    [homeFleet, homeCategory],
  );
  const sidebarFiltersActive = rentFleetFiltersActive(fleetFilters);
  const matchedFleet = useMemo(
    () => applyRentFleetFilters(categoryScopedFleet, fleetFilters),
    [categoryScopedFleet, fleetFilters],
  );
  const filteredFleet = useMemo(() => {
    if (showAll || sidebarFiltersActive) return matchedFleet;
    return matchedFleet.slice(0, 6);
  }, [matchedFleet, showAll, sidebarFiltersActive]);
  const fleetFiltersDirty = Boolean(homeCategory) || sidebarFiltersActive || showAll;
  const clearFleetFilters = () => {
    setHomeCategory('');
    setFleetFilters({ ...EMPTY_RENT_FLEET_FILTERS });
    setShowAll(false);
  };
  const handleDatesChange = useCallback(({ durationDays: nextDays }) => {
    setDurationDays(Number(nextDays) || 0);
  }, []);
  const phone = String(appearance.footer_contact_phone || '').trim();
  const submitDefault = String(liveBrand.searchLayout?.submitLabel || '').trim();
  const submitLabel =
    !submitDefault || submitDefault === 'Δες οχήματα' || submitDefault === defaults.submitLabel
      ? t('yd_find_car')
      : submitDefault;
  const heroCta = String(liveBrand.ctaLabel || '').trim() || t('yd_learn_more');

  const featureCards = (mosaic.cards || []).slice(0, 3);
  const tileCards = (mosaic.cards || []).slice(0, 4);
  const trustItems = (benefits.length ? benefits : defaults.benefits).slice(0, 3);
  const trustMeta = [
    { icon: 'verified_user', desc: t('yd_why_cancel_desc') },
    { icon: 'location_on', desc: t('yd_why_locations_desc') },
    { icon: 'support_agent', desc: t('yd_why_support_desc') },
  ];
  const telHref = phone ? `tel:${phone.replace(/[^\d+]/g, '')}` : '';

  return (
    <div className={`rent-phone-stage rent-phone-stage--desktop`}>
      <div
        className="rent-app rent-app--guest rent-app--graphite-drive"
        data-rent-theme="graphite_drive"
        data-rent-card={fleetCard}
        data-rent-fleet={rentTheme.fleetLayout || 'rent_grid_three'}
        style={rentThemeVars}
      >
        <GraphiteDriveHeader
          branding={liveBrand}
          fleet={homeFleet}
          locations={locations}
          phone={phone}
          onPickCategory={(id) => {
            setHomeCategory(id);
            setShowAll(true);
          }}
          onPickLocation={(value) => onPreferredPickup?.(value)}
          onRequireLogin={onRequireLogin}
        />

        <GraphiteDriveSearchBar
          brandLabel={liveBrand.brandLabel}
          footerAddress={footerAddress}
          pickupLocations={pickupLocations}
          preferredPickup={preferredPickup}
          showDropoffToggle={liveBrand.searchLayout?.showDropoffToggle !== false}
          showPromo={liveBrand.searchLayout?.showPromo !== false}
          submitLabel={submitLabel}
          onOpenNetwork={() => scrollToId('yd-locations')}
          onSearch={onSearch}
          onDatesChange={handleDatesChange}
        />

        <section
          className={`yd-hero${preview?.enabled ? ' pdw-click-block' : ''}`}
          aria-label={t('rental_aria')}
          onClick={
            preview?.enabled && preview.openBlock
              ? (e) => {
                  if (e.target.closest?.('a, button, input, select, textarea, label')) return;
                  preview.openBlock({ sectionId: 'rent-hero', instanceId: 'rent-hero', title: 'Hero' });
                }
              : undefined
          }
        >
          <div className="yd-hero-media" aria-hidden={!slider.enabled}>
            {slider.enabled ? (
              <SiteHeroSlider
                slides={slider.slides}
                autoplay={slider.autoplay}
                intervalSec={slider.interval_sec}
                options={slider.options}
                variant="media"
                accent="rent"
                ariaLabel={t('rental_aria')}
              />
            ) : (
              <img src={heroImage} alt="" />
            )}
          </div>
          <div className="yd-hero-copy">
            {liveBrand.showLogoInHero !== false || liveBrand.showName ? (
              <div
                className="yd-hero-brand"
                onClick={
                  preview?.enabled && preview.openBlock
                    ? (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        preview.openBlock({
                          sectionId: 'rent-brand',
                          instanceId: 'rent-hero-brand',
                          title: liveBrand.brandLabel || 'Header',
                        });
                      }
                    : undefined
                }
              >
                <RentBrandMark
                  label={liveBrand.brandLabel}
                  logoUrl={liveBrand.logoUrl}
                  showName={liveBrand.showName}
                  showLogo={liveBrand.showLogoInHero !== false}
                  hideFallbackBadge={liveBrand.hideFallbackBadge === true}
                  subtitle={liveBrand.brandSubtitle}
                  variant="onDark"
                  logoHeightPx={liveBrand.logoHeroHeightPx ?? liveBrand.logoHeightPx}
                  logoMaxWidthPx={liveBrand.logoHeroMaxWidthPx ?? liveBrand.logoMaxWidthPx}
                  logoSurface="hero"
                  logoRadiusPx={liveBrand.logoRadiusPx}
                  logoPaddingPx={liveBrand.logoPaddingPx}
                  logoBgMode={liveBrand.logoBgMode}
                  logoBgColor={liveBrand.logoBgColor}
                  logoShadow={liveBrand.logoShadow}
                  logoZoomPct={liveBrand.logoZoomPct}
                  logoShape={liveBrand.logoShape}
                  logoFit={liveBrand.logoFit}
                />
              </div>
            ) : null}
            <h1>
              {headline}
              {accent ? <span> {accent}</span> : null}
            </h1>
            {subtitle ? <p>{subtitle}</p> : null}
            <button type="button" className="yd-hero-cta" onClick={() => scrollToId('rent-guest-fleet')}>
              {heroCta}
            </button>
          </div>
        </section>

        <main className="yd-home">
          {featureCards.length ? (
            <section className="yd-section" aria-labelledby="yd-solutions-title">
              <h2 id="yd-solutions-title">{t('yd_solutions')}</h2>
              <div className="yd-feature-grid">
                {featureCards.map((card) => {
                  const img = card.image_url ? resolveSiteAssetUrl(card.image_url) : '';
                  const checks = [card.subtitle, ...(benefits || [])].filter(Boolean).slice(0, 4);
                  return (
                    <article key={card.id} className="yd-feature-card">
                      {img ? <img src={img} alt="" /> : <div className="yd-feature-fallback" />}
                      <div className="yd-feature-body">
                        <h3>{card.title}</h3>
                        <ul>
                          {checks.map((item) => (
                            <li key={item}>
                              <span className="material-symbols-outlined" aria-hidden>
                                check_circle
                              </span>
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                        <button
                          type="button"
                          className="yd-feature-cta"
                          onClick={() => followRentServicesMosaicHref(card.href, { navigate })}
                        >
                          {card.cta_label}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}

          {tileCards.length ? (
            <section id="yd-services" className="yd-section" aria-label={t('services')}>
              <div className="yd-tile-grid">
                {tileCards.map((card) => {
                  const img = card.image_url ? resolveSiteAssetUrl(card.image_url) : '';
                  return (
                    <button
                      key={`tile-${card.id}`}
                      type="button"
                      className="yd-photo-tile"
                      onClick={() => followRentServicesMosaicHref(card.href, { navigate })}
                    >
                      {img ? <img src={img} alt="" /> : null}
                      <span className="yd-photo-tile-title">{card.title}</span>
                      <span className="yd-photo-tile-arrow" aria-hidden>
                        <span className="material-symbols-outlined">north_east</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ) : (
            <div id="yd-services" />
          )}

          <section className="yd-highlight">
            <span className="yd-highlight-badge">{t('yd_highlight_badge')}</span>
            <div>
              <h2>{t('yd_highlight_title')}</h2>
              <p>{t('yd_highlight_copy')}</p>
            </div>
            <a className="yd-highlight-cta" href="/wallet?tab=rentals">
              {t('yd_highlight_cta')}
            </a>
          </section>

          <section id="rent-guest-fleet" className="yd-fleet" aria-label={t('fleet_rental')}>
            <div
              className={`yd-fleet-head${preview?.enabled ? ' pdw-click-block' : ''}`}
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
              <h2>{searchActive ? t('available_dates', { n: matchedFleet.length }) : t('fleet')}</h2>
              <div className="yd-fleet-cats" role="tablist" aria-label={t('fleet')}>
                {categories.map((c) => (
                  <button
                    key={c || 'all'}
                    type="button"
                    role="tab"
                    aria-selected={homeCategory === c}
                    className={homeCategory === c ? 'is-active' : ''}
                    onClick={() => {
                      setHomeCategory(c);
                      setShowAll(false);
                    }}
                  >
                    {homeCategoryLabel(c, lang)}
                  </button>
                ))}
              </div>
            </div>
            <div className="yd-fleet-shell">
              <RentFleetFilterSidebar
                vehicles={categoryScopedFleet}
                filters={fleetFilters}
                onChange={setFleetFilters}
              />
              <div className="yd-fleet-main">
                {fleetLoading ? (
                  <p className="yd-fleet-empty">{t('loading_fleet')}</p>
                ) : filteredFleet.length ? (
                  <div className="yd-fleet-grid">
                    {filteredFleet.map((v) => {
                      const name = v.display_name || v.model || 'Κάρτα οχήματος';
                      const openCardStudio = () => {
                        preview.openBlock({
                          sectionId: 'rent-fleet',
                          instanceId: `fleet-card:${v.id || name}`,
                          title: name,
                          initialTab: 'card',
                        });
                      };
                      const studio = Boolean(preview?.enabled && preview.openBlock);
                      const card = (
                        <GraphiteDriveFleetCard
                          key={studio ? undefined : v.id}
                          vehicle={v}
                          durationDays={durationDays}
                          appearance={appearance}
                          templateId={fleetCard}
                          onSelect={studio ? openCardStudio : onSelectVehicle}
                          onOpenDetails={studio ? openCardStudio : onDetailVehicle}
                        />
                      );
                      if (!studio) return card;
                      return (
                        <div
                          key={v.id}
                          className="pdw-click-block"
                          data-pdw-block="1"
                          onClick={openCardStudio}
                        >
                          {card}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="yd-fleet-empty-wrap">
                    <p className="yd-fleet-empty">{searchActive ? t('no_vehicle') : t('no_vehicle_match')}</p>
                    {fleetFiltersDirty ? (
                      <button type="button" className="yd-fleet-all" onClick={clearFleetFilters}>
                        {t('clear_filters')}
                      </button>
                    ) : null}
                  </div>
                )}
                {!fleetLoading && filteredFleet.length && (homeFleet.length > 6 || fleetFiltersDirty) ? (
                  <button
                    type="button"
                    className="yd-fleet-all"
                    onClick={() => {
                      if (fleetFiltersDirty) {
                        clearFleetFilters();
                        return;
                      }
                      setShowAll(true);
                    }}
                  >
                    {fleetFiltersDirty ? t('clear_filters') : t('yd_see_all')}
                  </button>
                ) : null}
              </div>
            </div>
          </section>

          {locations.length ? (
            <section id="yd-locations" className="yd-locations" aria-labelledby="yd-locations-title">
              <div className="yd-locations-visual">
                <img src="/images/rent-hero-coastal-road-4k.jpg" alt="" />
              </div>
              <div className="yd-locations-copy">
                <p className="yd-kicker">{t('yd_nearby_kicker')}</p>
                <h2 id="yd-locations-title">{t('yd_nearby')}</h2>
                <p>{t('yd_nearby_copy')}</p>
                <div className="yd-locations-cards">
                  {locations.map((loc) => (
                    <article key={loc.value} className="yd-location-card">
                      <span className="yd-location-pin material-symbols-outlined" aria-hidden>
                        location_on
                      </span>
                      <div className="yd-location-copy">
                        <strong>{loc.label}</strong>
                        <span className="yd-location-badge">{t('yd_pickup_and_return')}</span>
                      </div>
                      <button
                        type="button"
                        className="yd-location-pick"
                        onClick={() => {
                          onPreferredPickup?.(loc.value);
                          scrollToId('rent-guest-search');
                        }}
                      >
                        {t('select')}
                      </button>
                    </article>
                  ))}
                </div>
                {locations.length <= 2 ? (
                  <ol className="yd-locations-steps">
                    <li>{t('yd_step_pick')}</li>
                    <li>{t('yd_step_dates')}</li>
                    <li>{t('yd_step_search')}</li>
                  </ol>
                ) : null}
                <div className="yd-locations-actions">
                  <button
                    type="button"
                    className="yd-locations-all"
                    onClick={() => scrollToId('rent-guest-search')}
                  >
                    {t('yd_all_locations')}
                  </button>
                  {telHref ? (
                    <a className="yd-locations-contact" href={telHref}>
                      <span className="material-symbols-outlined" aria-hidden>
                        call
                      </span>
                      {t('yd_call_office')}
                    </a>
                  ) : null}
                </div>
              </div>
            </section>
          ) : null}

          <section id="yd-trust" className="yd-trust" aria-labelledby="yd-trust-title">
            <div className="yd-trust-head">
              <p className="yd-kicker">{t('yd_why_kicker')}</p>
              <h2 id="yd-trust-title">{t('yd_why')}</h2>
            </div>
            <div className="yd-trust-grid">
              {trustItems.map((item, idx) => (
                <article key={item} className="yd-trust-card">
                  <span className="yd-trust-icon material-symbols-outlined" aria-hidden>
                    {trustMeta[idx]?.icon || 'check'}
                  </span>
                  <h3>{item}</h3>
                  <p>{trustMeta[idx]?.desc || t('yd_why_fallback')}</p>
                </article>
              ))}
            </div>
          </section>
        </main>

        <div className="yd-close">
          <div className="yd-nl-overlap">
            <GraphiteDriveNewsletter appearance={appearance} />
          </div>
          <GraphiteDriveFooter siteAppearance={appearance} brandLabel={liveBrand.brandLabel} />
        </div>

        <RentVehicleDetailSheet
          vehicle={detailVehicle}
          onClose={() => onDetailVehicle?.(null)}
          onSelect={onSelectVehicle}
        />
      </div>
    </div>
  );
}
