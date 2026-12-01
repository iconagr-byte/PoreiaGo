import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import PlatformBrand from './PlatformBrand.jsx';
import PublicLangPill from '../shared/PublicLangPill.jsx';
import { useRentLang } from '../../hooks/useRentLang.js';
import '../../styles/platform-marketing-header.css';

function busLinks(t) {
  return [
    {
      href: '#session-buses',
      label: t('nav_buses_excursions'),
      hint: t('nav_buses_hint'),
      icon: 'directions_bus',
    },
    {
      href: '#platform-trips',
      label: t('trips'),
      hint: t('nav_trips_hint'),
      icon: 'map',
    },
    {
      href: '#our-fleet',
      label: t('fleet'),
      hint: t('nav_fleet_hint'),
      icon: 'directions_bus',
    },
    {
      href: '#session-wallet',
      label: 'My Wallet',
      hint: t('nav_wallet_hint'),
      icon: 'account_balance_wallet',
    },
    {
      href: '#features',
      label: t('nav_features'),
      hint: t('nav_features_hint'),
      icon: 'apps',
    },
  ];
}

/**
 * PoreiaGo marketing homepage header — desktop dropdown beside the mark.
 */
export default function PlatformMarketingHeader() {
  const { t } = useRentLang();
  const BUS_LINKS = busLinks(t);
  const [busOpen, setBusOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const busMenuId = useId();
  const busWrapRef = useRef(null);

  useEffect(() => {
    if (!busOpen) return undefined;
    const onDoc = (e) => {
      if (busWrapRef.current && !busWrapRef.current.contains(e.target)) {
        setBusOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setBusOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [busOpen]);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [mobileOpen]);

  const closeAll = () => {
    setBusOpen(false);
    setMobileOpen(false);
  };

  return (
    <header className="pm-header pm-header--light">
      <div className="pm-header-inner">
        <PlatformBrand variant="light" />

        <nav className="pm-nav" aria-label={t('main_menu')}>
          <div className="pm-nav-cluster pm-nav-cluster--bus" ref={busWrapRef}>
            <button
              type="button"
              className={`pm-nav-trigger${busOpen ? ' is-open' : ''}`}
              aria-expanded={busOpen}
              aria-controls={busMenuId}
              aria-haspopup="menu"
              onClick={() => setBusOpen((o) => !o)}
            >
              <span className="material-symbols-outlined pm-nav-trigger-icon" aria-hidden>
                directions_bus
              </span>
              <span>{t('buses')}</span>
              <span className="material-symbols-outlined pm-nav-chevron" aria-hidden>
                expand_more
              </span>
            </button>
            {busOpen ? (
              <div id={busMenuId} className="pm-nav-dropdown" role="menu">
                <p className="pm-nav-dropdown-kicker">{t('bus_services')}</p>
                {BUS_LINKS.map((item) => (
                  <a
                    key={item.href}
                    href={item.href}
                    role="menuitem"
                    className="pm-nav-dropdown-item"
                    onClick={closeAll}
                  >
                    <span className="material-symbols-outlined" aria-hidden>
                      {item.icon}
                    </span>
                    <span className="pm-nav-dropdown-copy">
                      <strong>{item.label}</strong>
                      <span>{item.hint}</span>
                    </span>
                  </a>
                ))}
              </div>
            ) : null}
          </div>

          <span className="pm-nav-rule" aria-hidden />

          <div className="pm-nav-cluster pm-nav-cluster--rent">
            <Link to="/rent" className="pm-nav-rent" onClick={closeAll}>
              <span className="material-symbols-outlined" aria-hidden>
                car_rental
              </span>
              {t('rentals')}
            </Link>
          </div>
        </nav>

        <div className="pm-header-actions">
          <PublicLangPill variant="light" className="pm-header-lang" />
          <Link to="/admin/login" className="pm-header-login pm-header-desktop-only">
            {t('login')}
          </Link>
          <Link
            to="/wallet"
            className="pm-header-cta pm-header-cta--wallet"
            onClick={closeAll}
            aria-label="My Wallet"
          >
            <span className="material-symbols-outlined" aria-hidden>
              account_balance_wallet
            </span>
            <span className="pm-header-cta__label">My Wallet</span>
          </Link>
          <button
            type="button"
            className="pm-header-menu-btn"
            aria-expanded={mobileOpen}
            aria-controls="pm-mobile-panel"
            aria-label={mobileOpen ? t('close_menu') : t('open_menu')}
            onClick={() => setMobileOpen((o) => !o)}
          >
            <span className="material-symbols-outlined" aria-hidden>
              {mobileOpen ? 'close' : 'menu'}
            </span>
          </button>
        </div>
      </div>

      {mobileOpen ? (
        <div id="pm-mobile-panel" className="pm-mobile">
          <nav className="pm-mobile-nav" aria-label={t('mobile_menu')}>
            <section className="pm-mobile-section">
              <p className="pm-mobile-label">
                <span className="material-symbols-outlined" aria-hidden>
                  info
                </span>
                {t('start_here')}
              </p>
              <a href="#choose-service" className="pm-mobile-link" onClick={closeAll}>
                <span className="material-symbols-outlined" aria-hidden>
                  door_open
                </span>
                <span>
                  <strong>{t('choose_service')}</strong>
                  <em>{t('buses_or_rent')}</em>
                </span>
              </a>
            </section>

            <section className="pm-mobile-section">
              <p className="pm-mobile-label">
                <span className="material-symbols-outlined" aria-hidden>
                  directions_bus
                </span>
                {t('buses')}
              </p>
              {BUS_LINKS.map((item) => (
                <a key={item.href} href={item.href} className="pm-mobile-link" onClick={closeAll}>
                  <span className="material-symbols-outlined" aria-hidden>
                    {item.icon}
                  </span>
                  <span>
                    <strong>{item.label}</strong>
                    <em>{item.hint}</em>
                  </span>
                </a>
              ))}
            </section>

            <section className="pm-mobile-section pm-mobile-section--rent">
              <p className="pm-mobile-label">
                <span className="material-symbols-outlined" aria-hidden>
                  car_rental
                </span>
                {t('rentals')}
              </p>
              <Link to="/rent" className="pm-mobile-link pm-mobile-link--rent" onClick={closeAll}>
                <span className="material-symbols-outlined" aria-hidden>
                  car_rental
                </span>
                <span>
                  <strong>{t('vehicle_rentals')}</strong>
                  <em>{t('rent_em')}</em>
                </span>
              </Link>
              <Link to="/rent" className="pm-mobile-link pm-mobile-link--rent" onClick={closeAll}>
                <span className="material-symbols-outlined" aria-hidden>
                  open_in_new
                </span>
                <span>
                  <strong>{t('rent_page')}</strong>
                  <em>{t('rent_page_em')}</em>
                </span>
              </Link>
            </section>

            <div className="pm-mobile-footer">
              <Link to="/admin/login" className="pm-mobile-login" onClick={closeAll}>
                {t('office_login')}
              </Link>
              <Link
                to="/wallet"
                className="pm-header-cta pm-header-cta--wallet pm-mobile-cta"
                onClick={closeAll}
              >
                <span className="material-symbols-outlined" aria-hidden>
                  account_balance_wallet
                </span>
                My Wallet
              </Link>
              <Link to="/grafeia" className="pm-mobile-login" onClick={closeAll}>
                {t('contracts')}
              </Link>
            </div>
          </nav>
        </div>
      ) : null}
    </header>
  );
}
