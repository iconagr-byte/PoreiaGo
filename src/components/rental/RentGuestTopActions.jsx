import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useRentLang } from '../../hooks/useRentLang.js';
import { markPreferRentLookup } from '../../lib/rental/preferRentLookup.js';
import { isPlatformMarketingHost } from '../../lib/platform/tenantHost.js';
import {
  getCustomerEmail,
  getCustomerName,
  getCustomerPicture,
  getCustomerToken,
  isCustomer,
  logoutCustomer,
} from '../../lib/auth.js';

/** Browse items live only in the Μενού dropdown (no duplicate top-bar links). */
const BOOKING_NAV_ITEMS = [
  {
    id: 'rent-guest-search',
    el: 'Αναζήτηση',
    en: 'Search',
    icon: 'search',
    hintEl: 'Άνοιγμα αναζήτησης',
    hintEn: 'Jump to search',
  },
  {
    id: 'rent-guest-fleet',
    el: 'Στόλος',
    en: 'Fleet',
    icon: 'directions_car',
    hintEl: 'Διαθέσιμα οχήματα',
    hintEn: 'Available vehicles',
  },
];

const MARKETING_NAV_ITEMS = [
  {
    id: 'session-rent-capabilities',
    el: 'Τι μπορείς',
    en: 'Capabilities',
    icon: 'auto_awesome',
    hintEl: 'Τι περιλαμβάνει η πλατφόρμα',
    hintEn: 'What the platform includes',
  },
  {
    id: 'session-rent-contracts',
    el: 'Συμβόλαιο',
    en: 'Contract',
    icon: 'contract',
    hintEl: 'Όροι πριν την υπογραφή',
    hintEn: 'Terms before you sign',
  },
  {
    id: 'rent-guest-how',
    el: 'Πώς κλείνεις',
    en: 'How it works',
    icon: 'route',
    hintEl: 'Τρία βήματα κράτησης',
    hintEn: 'Three booking steps',
  },
  {
    id: 'rent-guest-services',
    el: 'Υπηρεσίες',
    en: 'Services',
    icon: 'verified_user',
    hintEl: 'Ασφάλεια και υποστήριξη',
    hintEn: 'Cover and support',
  },
];

function phoneHref(phone) {
  const digits = String(phone || '').replace(/[^\d+]/g, '');
  return digits ? `tel:${digits}` : '';
}

function hasWalletSession() {
  return Boolean(isCustomer() && getCustomerToken());
}

function readProfile() {
  const email = (getCustomerEmail() || '').trim();
  const name = (getCustomerName() || '').trim() || email.split('@')[0] || '';
  const picture = (getCustomerPicture() || '').trim();
  return { email, name, picture };
}

function initials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

function isScrollable(node) {
  if (!node || node === document.documentElement || node === document.body) return false;
  const overflowY = window.getComputedStyle(node).overflowY;
  if (overflowY !== 'auto' && overflowY !== 'scroll' && overflowY !== 'overlay') return false;
  return node.scrollHeight > node.clientHeight + 2;
}

function scrollToSection(id) {
  const el = document.getElementById(id);
  if (!el) return;
  const block = id === 'rent-guest-search' ? 'center' : 'start';
  // Prefer the guest home scroller only when it actually scrolls (phone chrome).
  // Desktop /rent grows with content, so the window is the real scroller.
  const scroller = el.closest?.('.rent-home') || el.closest?.('.rent-main');
  if (isScrollable(scroller)) {
    const topBar = document.querySelector('.rent-app--guest .rent-topbar');
    const offset = (topBar?.offsetHeight || 0) + 12;
    const elTop = el.getBoundingClientRect().top;
    const scrollerTop = scroller.getBoundingClientRect().top;
    const nextTop = scroller.scrollTop + (elTop - scrollerTop) - offset;
    scroller.scrollTo({ top: Math.max(0, nextTop), behavior: 'smooth' });
    return;
  }
  el.scrollIntoView({ behavior: 'smooth', block });
}

function MenuIcon({ name, live = false }) {
  return (
    <span className={`rent-guest-menu-ico${live ? ' rent-guest-menu-ico--live' : ''}`} aria-hidden>
      {live ? <span className="rent-top-trust-dot" /> : null}
      <span className="material-symbols-outlined">{name}</span>
    </span>
  );
}

/**
 * Guest header — Menu (left, beside brand) + lang / Sign in / My Wallet.
 * Browse links (Αναζήτηση, Στόλος, …) live only in the Μενού dropdown.
 * Pass `brand` to place the logo immediately before the menu control.
 * My Wallet opens unified /wallet?tab=rentals — same shell as bus tickets.
 */
export default function RentGuestTopActions({
  brand = null,
  brandLabel = '',
  onAccount,
  onFindVehicle,
  phone = '',
} = {}) {
  const { lang, setLang, t } = useRentLang();
  const [menuOpen, setMenuOpen] = useState(false);
  const [sessionReady, setSessionReady] = useState(() =>
    typeof window !== 'undefined' ? hasWalletSession() : false,
  );
  const [profile, setProfile] = useState(() =>
    typeof window !== 'undefined' && hasWalletSession()
      ? readProfile()
      : { email: '', name: '', picture: '' },
  );
  const rootRef = useRef(null);
  const menuBtnRef = useRef(null);
  const tel = phoneHref(phone);
  const showMarketingNav = isPlatformMarketingHost();
  const extraNavItems = useMemo(
    () => (showMarketingNav ? MARKETING_NAV_ITEMS : []),
    [showMarketingNav],
  );

  const syncSession = () => {
    const ok = hasWalletSession();
    setSessionReady(ok);
    setProfile(ok ? readProfile() : { email: '', name: '', picture: '' });
  };

  useEffect(() => {
    markPreferRentLookup();
  }, []);

  useEffect(() => {
    syncSession();
    window.addEventListener('storage', syncSession);
    window.addEventListener('focus', syncSession);
    return () => {
      window.removeEventListener('storage', syncSession);
      window.removeEventListener('focus', syncSession);
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return undefined;
    syncSession();
    const onDoc = (e) => {
      if (!rootRef.current?.contains(e.target)) setMenuOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        menuBtnRef.current?.focus?.();
      }
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const el = lang !== 'en';
  const menuLabel = t('menu');
  const bookingLabel = t('my_booking');
  const findLabel = t('find_car');
  const walletLabel = 'My Wallet';
  const loginLabel = t('sign_in');
  const registerLabel = t('register');
  const walletTitle = el ? 'My Wallet ενοικιάσεων' : 'Rent My Wallet';
  const supportLabel = t('call');
  const checkInHint = 'Online check-in';
  const browseKicker = String(brandLabel || '').trim() || t('browse');
  const accountKicker = t('account');
  const signOutLabel = t('sign_out');
  const displayName = profile.name || (el ? 'Πελάτης' : 'Customer');

  const switchLang = (next) => {
    setLang(next);
  };

  const close = () => setMenuOpen(false);

  const goSection = (id) => {
    close();
    scrollToSection(id);
  };

  const goCheckIn = () => {
    close();
    if (document.getElementById('rent-online-checkin')) {
      scrollToSection('rent-online-checkin');
      return;
    }
    window.location.assign('/wallet?tab=rentals');
  };

  const handleLogout = () => {
    close();
    logoutCustomer();
    syncSession();
    window.location.assign('/rent');
  };

  const menu = (
    <div className="rent-top-chip-wrap rent-top-chip-wrap--left" ref={rootRef}>
      <button
        ref={menuBtnRef}
        type="button"
        className={`rent-top-chip rent-top-chip--menu${menuOpen ? ' is-open' : ''}`}
        aria-label={menuLabel}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        title={menuLabel}
        onClick={() => setMenuOpen((v) => !v)}
      >
        <span className="material-symbols-outlined" aria-hidden>
          {menuOpen ? 'close' : 'menu'}
        </span>
        <span className="rent-top-chip-label">{menuLabel}</span>
      </button>
      {menuOpen ? (
        <div
          className="rent-top-menu rent-top-menu--guest rent-top-menu--left"
          role="menu"
          aria-label={menuLabel}
        >
          <div className="rent-guest-menu-head">
            <p className="rent-guest-menu-kicker">{browseKicker}</p>
            <div
              className="rent-top-lang rent-top-lang--menu"
              role="group"
              aria-label={t('language')}
            >
              <button
                type="button"
                className={lang === 'el' ? 'is-active' : ''}
                aria-pressed={lang === 'el'}
                onClick={() => switchLang('el')}
              >
                ΕΛ
              </button>
              <button
                type="button"
                className={lang === 'en' ? 'is-active' : ''}
                aria-pressed={lang === 'en'}
                onClick={() => switchLang('en')}
              >
                EN
              </button>
            </div>
          </div>

          <div className="rent-guest-menu-body">
            <div className="rent-guest-menu-tiles">
              {BOOKING_NAV_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  className="rent-guest-menu-tile"
                  onClick={() => goSection(item.id)}
                >
                  <span className="rent-guest-menu-tile-ico" aria-hidden>
                    <span className="material-symbols-outlined">{item.icon}</span>
                  </span>
                  <span className="rent-guest-menu-tile-copy">
                    <strong>{el ? item.el : item.en}</strong>
                    <em>{el ? item.hintEl : item.hintEn}</em>
                  </span>
                </button>
              ))}
            </div>

            {extraNavItems.length ? (
              <div className="rent-guest-menu-links">
                {extraNavItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    className="rent-guest-menu-link"
                    onClick={() => goSection(item.id)}
                  >
                    <span className="material-symbols-outlined" aria-hidden>
                      {item.icon}
                    </span>
                    <span>{el ? item.el : item.en}</span>
                  </button>
                ))}
              </div>
            ) : null}

            <div className="rent-guest-menu-group">
              <button
                type="button"
                role="menuitem"
                className="rent-guest-menu-row"
                onClick={() => {
                  close();
                  if (typeof onFindVehicle === 'function') onFindVehicle();
                  else scrollToSection('rent-guest-search');
                }}
              >
                <MenuIcon name="travel_explore" />
                <span className="rent-guest-menu-row-copy">
                  <strong>{findLabel}</strong>
                  <em>{t('menu_find_hint')}</em>
                </span>
                <span className="rent-guest-menu-chevron" aria-hidden>
                  →
                </span>
              </button>
              <a
                href="/rent/my-booking"
                role="menuitem"
                className="rent-guest-menu-row"
                onClick={close}
              >
                <MenuIcon name="confirmation_number" />
                <span className="rent-guest-menu-row-copy">
                  <strong>{bookingLabel}</strong>
                  <em>{t('menu_booking_hint')}</em>
                </span>
                <span className="rent-guest-menu-chevron" aria-hidden>
                  →
                </span>
              </a>
              <button
                type="button"
                role="menuitem"
                className="rent-guest-menu-row rent-guest-menu-row--checkin"
                onClick={goCheckIn}
              >
                <MenuIcon name="task_alt" live />
                <span className="rent-guest-menu-row-copy">
                  <strong>{checkInHint}</strong>
                  <em>{t('menu_checkin_hint')}</em>
                </span>
                <span className="rent-guest-menu-chevron" aria-hidden>
                  →
                </span>
              </button>
              {tel ? (
                <a href={tel} role="menuitem" className="rent-guest-menu-row" onClick={close}>
                  <MenuIcon name="call" />
                  <span className="rent-guest-menu-row-copy">
                    <strong>{supportLabel}</strong>
                    <em>{t('menu_call_hint')}</em>
                  </span>
                  <span className="rent-guest-menu-chevron" aria-hidden>
                    →
                  </span>
                </a>
              ) : null}
            </div>

          </div>

          <div className="rent-guest-menu-foot">
            <div className="rent-guest-menu-account">
              <p className="rent-guest-menu-kicker">{accountKicker}</p>
              {sessionReady ? (
                <div className="rent-guest-menu-user">
                  <div className="rent-guest-menu-user-card">
                    {profile.picture ? (
                      <img
                        className="rent-guest-menu-avatar"
                        src={profile.picture}
                        alt=""
                      />
                    ) : (
                      <span className="rent-guest-menu-avatar" aria-hidden>
                        {initials(displayName)}
                      </span>
                    )}
                    <span className="rent-guest-menu-user-copy">
                      <strong>{displayName}</strong>
                      {profile.email ? <em>{profile.email}</em> : null}
                    </span>
                  </div>
                  <div className="rent-guest-menu-user-links">
                    <a
                      href="/wallet?tab=rentals"
                      role="menuitem"
                      className="rent-guest-menu-textlink"
                      onClick={close}
                    >
                      {walletLabel}
                    </a>
                    <button
                      type="button"
                      role="menuitem"
                      className="rent-guest-menu-textlink rent-guest-menu-textlink--danger"
                      onClick={handleLogout}
                    >
                      {signOutLabel}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="rent-guest-menu-auth">
                  <button
                    type="button"
                    role="menuitem"
                    className="rent-guest-menu-auth-btn rent-guest-menu-auth-btn--ghost"
                    onClick={() => {
                      close();
                      onAccount?.();
                    }}
                  >
                    {loginLabel}
                  </button>
                  <Link
                    to="/rent/register"
                    role="menuitem"
                    className="rent-guest-menu-auth-btn rent-guest-menu-auth-btn--solid"
                    state={{ from: '/wallet?tab=rentals', rentEntrance: true }}
                    onClick={close}
                  >
                    {registerLabel}
                  </Link>
                </div>
              )}
            </div>

            <a
              href="/wallet?tab=rentals"
              role="menuitem"
              className="rent-guest-menu-wallet"
              title={walletTitle}
              onClick={close}
            >
              <span className="rent-guest-menu-wallet-ico" aria-hidden>
                <span className="material-symbols-outlined">account_balance_wallet</span>
              </span>
              <span className="rent-guest-menu-wallet-copy">
                <strong>{walletLabel}</strong>
                <em>{t('menu_wallet_hint')}</em>
              </span>
              <span className="rent-guest-menu-chevron" aria-hidden>
                →
              </span>
            </a>
          </div>
        </div>
      ) : null}
    </div>
  );

  return (
    <>
      <div className="rent-topbar-start">
        {brand}
        {menu}
      </div>

      <div className="rent-top-actions">
        <div
          className="rent-top-lang rent-top-lang--bar"
          role="group"
          aria-label={t('language')}
        >
          <button
            type="button"
            className={lang === 'el' ? 'is-active' : ''}
            aria-pressed={lang === 'el'}
            onClick={() => switchLang('el')}
          >
            ΕΛ
          </button>
          <button
            type="button"
            className={lang === 'en' ? 'is-active' : ''}
            aria-pressed={lang === 'en'}
            onClick={() => switchLang('en')}
          >
            EN
          </button>
        </div>

        {tel ? (
          <a
            href={tel}
            className="rent-top-icon-btn rent-top-icon-btn--soft"
            aria-label={supportLabel}
            title={supportLabel}
          >
            <span className="material-symbols-outlined" aria-hidden>
              call
            </span>
          </a>
        ) : null}

        <button
          type="button"
          className="rent-top-icon-btn rent-top-icon-btn--soft"
          aria-label={loginLabel}
          title={loginLabel}
          onClick={() => onAccount?.()}
        >
          <span className="material-symbols-outlined" aria-hidden>
            person
          </span>
        </button>

        <a
          href="/wallet?tab=rentals"
          className="rent-top-chip rent-top-chip--wallet"
          title={walletTitle}
          aria-label={walletTitle}
        >
          <span className="material-symbols-outlined" aria-hidden>
            account_balance_wallet
          </span>
          <span className="rent-top-chip-wallet-label">{walletLabel}</span>
        </a>
      </div>
    </>
  );
}
