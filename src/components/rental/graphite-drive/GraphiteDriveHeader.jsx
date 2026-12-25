import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import RentBrandMark from '../RentBrandMark.jsx';
import { useRentLang } from '../../../hooks/useRentLang.js';
import { usePreviewDesignMode } from '../../storefront/preview/PreviewDesignMode.jsx';
import { resolveRentAppBranding } from '../../../lib/rental/rentAppBranding.js';
import { groupVehiclesByRentCategory } from '../../../lib/rental/rentVehicleCategories.js';
import { rentCatLabel } from '../../../lib/rental/rentI18n.js';
import { resolveSiteAssetUrl } from '../../../services/siteAppearanceApi.js';

function scrollToId(id) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

const MEGA_TABS = [
  { id: 'fleet', labelKey: 'fleet' },
  { id: 'locations', labelKey: 'yd_locations' },
  { id: 'services', labelKey: 'services' },
  { id: 'info', labelKey: 'yd_info' },
];

export default function GraphiteDriveHeader({
  branding = {},
  fleet = [],
  locations = [],
  phone = '',
  onPickCategory,
  onPickLocation,
  onRequireLogin,
} = {}) {
  const { lang, setLang, t } = useRentLang();
  const preview = usePreviewDesignMode();
  const live = preview?.form ? resolveRentAppBranding(preview.form, { guest: true }) : null;
  const brand = live || branding;
  const [megaOpen, setMegaOpen] = useState(false);
  const [megaTab, setMegaTab] = useState('fleet');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const categories = useMemo(() => groupVehiclesByRentCategory(fleet), [fleet]);
  const tel = String(phone || '').replace(/[^\d+]/g, '');

  useEffect(() => {
    if (!megaOpen && !drawerOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setMegaOpen(false);
        setDrawerOpen(false);
      }
    };
    const onDoc = (e) => {
      if (!e.target.closest?.('.yd-header')) {
        setMegaOpen(false);
        setDrawerOpen(false);
      }
    };
    const onScroll = () => setMegaOpen(false);
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDoc);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDoc);
      window.removeEventListener('scroll', onScroll);
    };
  }, [megaOpen, drawerOpen]);

  const openStudio = (e) => {
    if (!preview?.enabled || !preview.openBlock) return;
    e.preventDefault();
    preview.openBlock({
      sectionId: 'rent-brand',
      instanceId: 'rent-header',
      title: brand.brandLabel || 'Header',
    });
  };

  const closeAll = () => {
    setMegaOpen(false);
    setDrawerOpen(false);
  };

  const pickCategory = (id) => {
    onPickCategory?.(id);
    closeAll();
    scrollToId('rent-guest-fleet');
  };

  const pickLocation = (value) => {
    onPickLocation?.(value);
    closeAll();
    scrollToId('rent-guest-search');
  };

  const megaBody = () => {
    if (megaTab === 'locations') {
      return (
        <div className="yd-mega-grid">
          {locations.map((loc) => (
            <button
              key={loc.value || loc.label}
              type="button"
              className="yd-mega-tile"
              onClick={() => pickLocation(loc.value)}
            >
              <span className="material-symbols-outlined" aria-hidden>
                location_on
              </span>
              <strong>{loc.label}</strong>
            </button>
          ))}
        </div>
      );
    }
    if (megaTab === 'services') {
      return (
        <div className="yd-mega-links">
          <button type="button" onClick={() => { closeAll(); scrollToId('yd-services'); }}>
            {t('services')}
          </button>
          <Link to="/wallet?tab=rentals" onClick={closeAll}>
            {t('yd_checkin')}
          </Link>
          <Link to="/wallet?tab=rentals" onClick={closeAll}>
            {t('yd_wallet')}
          </Link>
        </div>
      );
    }
    if (megaTab === 'info') {
      return (
        <div className="yd-mega-links">
          <button type="button" onClick={() => { closeAll(); scrollToId('yd-trust'); }}>
            {t('yd_faq')}
          </button>
          <Link to="/contact" onClick={closeAll}>
            {t('contact')}
          </Link>
          <Link to="/rent/my-booking" onClick={closeAll}>
            {t('my_booking')}
          </Link>
        </div>
      );
    }
    return (
      <div className="yd-mega-fleet">
        <div className="yd-mega-grid">
          {categories.map((cat) => {
            const photo =
              cat.vehicles?.[0]?.photo_urls?.[0] || cat.vehicles?.[0]?.photo_url || '';
            const src = photo ? resolveSiteAssetUrl(photo) : '';
            return (
              <button
                key={cat.id}
                type="button"
                className="yd-mega-tile yd-mega-tile--car"
                onClick={() => pickCategory(cat.id)}
              >
                {src ? <img src={src} alt="" /> : null}
                <strong>
                  {rentCatLabel(cat.id, lang)}
                  {cat.count ? ` (${cat.count})` : ''}
                </strong>
              </button>
            );
          })}
        </div>
        <button type="button" className="yd-mega-all" onClick={() => pickCategory('')}>
          {t('yd_see_fleet')}
        </button>
      </div>
    );
  };

  return (
    <header
      className="yd-header"
      onMouseLeave={() => setMegaOpen(false)}
    >
      <div className="yd-header-row">
        <button
          type="button"
          className={`yd-header-brand${preview?.enabled ? ' pdw-click-block' : ''}`}
          aria-label={brand.brandLabel}
          onClick={(e) => {
            if (preview?.enabled) {
              openStudio(e);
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

        <nav className="yd-header-nav" aria-label={t('yd_rent')}>
          <button
            type="button"
            className={`yd-header-nav-item${megaOpen ? ' is-active' : ''}`}
            aria-expanded={megaOpen}
            onClick={() => setMegaOpen((v) => !v)}
            onMouseEnter={() => setMegaOpen(true)}
          >
            {t('yd_rent')}
          </button>
          <button type="button" className="yd-header-nav-item" onClick={() => scrollToId('rent-guest-fleet')}>
            {t('fleet')}
          </button>
          <button type="button" className="yd-header-nav-item" onClick={() => scrollToId('yd-locations')}>
            {t('yd_locations')}
          </button>
          <button type="button" className="yd-header-nav-item" onClick={() => scrollToId('yd-services')}>
            {t('services')}
          </button>
        </nav>

        <div className="yd-header-actions">
          <Link to="/rent/my-booking" className="yd-header-action">
            {t('my_booking')}
          </Link>
          <button
            type="button"
            className="yd-header-icon"
            aria-label={t('account')}
            onClick={() => onRequireLogin?.()}
          >
            <span className="material-symbols-outlined" aria-hidden>
              person
            </span>
          </button>
          <Link to="/wallet?tab=rentals" className="yd-header-icon" aria-label={t('yd_wallet')}>
            <span className="material-symbols-outlined" aria-hidden>
              account_balance_wallet
            </span>
          </Link>
          <div className="yd-header-lang" role="group" aria-label={t('language')}>
            <button
              type="button"
              className={lang !== 'en' ? 'is-active' : ''}
              onClick={() => setLang('el')}
            >
              EL
            </button>
            <button
              type="button"
              className={lang === 'en' ? 'is-active' : ''}
              onClick={() => setLang('en')}
            >
              EN
            </button>
          </div>
          <button
            type="button"
            className="yd-header-burger"
            aria-label={t('menu')}
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen((v) => !v)}
          >
            <span className="material-symbols-outlined" aria-hidden>
              {drawerOpen ? 'close' : 'menu'}
            </span>
          </button>
        </div>
      </div>

      {megaOpen ? (
        <div className="yd-mega">
          <div className="yd-mega-inner">
            <div className="yd-mega-side">
              {MEGA_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={megaTab === tab.id ? 'is-active' : ''}
                  onClick={() => setMegaTab(tab.id)}
                >
                  {t(tab.labelKey)}
                </button>
              ))}
              <Link to="/contact" onClick={closeAll}>
                {t('yd_faq')}
              </Link>
              <Link to="/contact" onClick={closeAll}>
                {t('contact')}
              </Link>
              {tel ? (
                <a className="yd-mega-phone" href={`tel:${tel}`}>
                  <span className="yd-mega-phone-ico" aria-hidden>
                    <span className="material-symbols-outlined">call</span>
                  </span>
                  <span>
                    <em>{t('yd_need_help')}</em>
                    <strong>{phone}</strong>
                  </span>
                </a>
              ) : null}
            </div>
            <div className="yd-mega-main">{megaBody()}</div>
          </div>
        </div>
      ) : null}

      {drawerOpen ? (
        <div className="yd-drawer" role="dialog" aria-modal="true" aria-label={t('menu')}>
          <button type="button" onClick={() => { closeAll(); scrollToId('rent-guest-search'); }}>
            {t('search')}
          </button>
          <button type="button" onClick={() => pickCategory('')}>
            {t('fleet')}
          </button>
          {categories.map((cat) => (
            <button key={cat.id} type="button" onClick={() => pickCategory(cat.id)}>
              {rentCatLabel(cat.id, lang)}
            </button>
          ))}
          <button type="button" onClick={() => { closeAll(); scrollToId('yd-locations'); }}>
            {t('yd_locations')}
          </button>
          <button type="button" onClick={() => { closeAll(); scrollToId('yd-services'); }}>
            {t('services')}
          </button>
          <Link to="/rent/my-booking" onClick={closeAll}>
            {t('my_booking')}
          </Link>
          <Link to="/wallet?tab=rentals" onClick={closeAll}>
            {t('yd_wallet')}
          </Link>
          <Link to="/contact" onClick={closeAll}>
            {t('contact')}
          </Link>
          {tel ? (
            <a href={`tel:${tel}`}>
              {t('yd_need_help')} {phone}
            </a>
          ) : null}
        </div>
      ) : null}
    </header>
  );
}
