import { useNavigate } from 'react-router-dom';
import { useEffect, useMemo, useRef, useState } from 'react';
import OfficeBrandMark from './storefront/OfficeBrandMark.jsx';
import {
  RENT_DESK_GROUPS,
  RENT_DESK_TABS,
  sanitizeRentDeskTab,
} from '../lib/admin/rentDeskNav.js';

/** Bus / office ops — never shown as active during rent desk flows. */
const BUS_NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', path: '/admin', state: { activeTab: 'dashboard' } },
  { id: 'routes', label: 'Εκδρομές', icon: 'route', path: '/admin', state: { activeTab: 'routes' } },
  { id: 'customers', label: 'Πελάτες', icon: 'group', path: '/admin', state: { activeTab: 'customers' } },
  { id: 'fleet', label: 'Στόλος λεωφορείων', icon: 'directions_bus', path: '/admin', state: { activeTab: 'fleet' } },
  { id: 'lost_found', label: 'Απωλεσθέντα', icon: 'support_agent', path: '/admin', state: { activeTab: 'lost_found' } },
  { id: 'bookings', label: 'Κρατήσεις λεωφορείων', icon: 'book_online', path: '/admin', state: { activeTab: 'bookings' }, fill: false },
];

const RENT_NAV_ITEMS = RENT_DESK_TABS.map((tab) => ({
  id: `fleet_rental_${tab.id}`,
  rentTab: tab.id,
  group: tab.group,
  label: tab.label,
  icon: tab.icon,
  path: '/admin',
  state: { activeTab: 'fleet_rental', fleetRentalTab: tab.id },
  fill: true,
  zone: 'rent',
}));

function fold(value) {
  return String(value || '').toLocaleLowerCase('el');
}

function NavButton({ item, active, onNavigate, onItemClick }) {
  return (
    <button
      type="button"
      title={item.label}
      aria-current={active ? 'page' : undefined}
      onClick={() => {
        onNavigate(item.path, { state: item.state });
        onItemClick?.();
      }}
      className={`flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-[13px] font-semibold leading-none transition ${
        active
          ? item.zone === 'rent'
            ? 'bg-[#0a7a6c] text-white'
            : 'bg-[#1d1d1f] text-white'
          : 'text-[#1d1d1f] hover:bg-[#f5f5f7]'
      }`}
    >
      <span
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
          active ? 'bg-white/15 text-white' : 'bg-[#f5f5f7] text-[#1d1d1f]'
        }`}
      >
        <span
          className="material-symbols-outlined text-[18px]"
          style={item.fill === false ? undefined : { fontVariationSettings: "'FILL' 1" }}
        >
          {item.icon}
        </span>
      </span>
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
    </button>
  );
}

function NavList({ activeTab, fleetRentalTab, onNavigate, onItemClick }) {
  const navRef = useRef(null);
  const [query, setQuery] = useState('');
  const inRentFlow = activeTab === 'fleet_rental';
  const rentTab = sanitizeRentDeskTab(fleetRentalTab);
  const needle = fold(query.trim());

  const sections = useMemo(() => {
    if (!inRentFlow) {
      return [{ id: 'main', label: 'Λειτουργίες', items: BUS_NAV_ITEMS }];
    }
    const rentSections = RENT_DESK_GROUPS.map((group) => ({
      id: group.id,
      label: group.label,
      items: RENT_NAV_ITEMS.filter((item) => item.group === group.id),
    })).filter((section) => section.items.length);
    return [
      ...rentSections,
      {
        id: 'bus',
        label: 'Εκδρομές',
        items: BUS_NAV_ITEMS.filter((item) => ['dashboard', 'fleet', 'bookings'].includes(item.id)),
      },
    ];
  }, [inRentFlow]);

  const visible = sections
    .map((section) => ({
      ...section,
      items: needle ? section.items.filter((item) => fold(item.label).includes(needle)) : section.items,
    }))
    .filter((section) => section.items.length);

  useEffect(() => {
    if (needle) return undefined;
    const node = navRef.current?.querySelector('[aria-current="page"]');
    node?.scrollIntoView({ block: 'nearest' });
    return undefined;
  }, [activeTab, fleetRentalTab, needle]);

  return (
    <nav ref={navRef} className="admin-layout-nav flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3 py-3">
      <div className="sticky top-0 z-10 -mx-1 mb-3 bg-surface-container-lowest px-1 pb-2">
        <label className="relative block">
          <span className="material-symbols-outlined pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[16px] text-[#86868b]">
            search
          </span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Εύρεση στο μενού"
            className="w-full rounded-full border border-transparent bg-[#f5f5f7] py-2 pl-9 pr-3 text-xs font-semibold text-[#1d1d1f] outline-none focus:border-black/[0.08] focus:bg-white"
          />
        </label>
      </div>

      {visible.length === 0 ? (
        <p className="px-2 py-6 text-center text-xs font-semibold text-[#86868b]">Δεν βρέθηκε στο μενού</p>
      ) : (
        <div className="space-y-5">
          {visible.map((section) => (
            <div key={section.id}>
              <p className="px-2 pb-1.5 text-[11px] font-bold text-[#86868b]">
                {section.label}
              </p>
              <div className="space-y-0.5">
                {section.items.map((item) => {
                  const active = inRentFlow
                    ? Boolean(item.rentTab) && item.rentTab === rentTab
                    : activeTab === item.id;
                  return (
                    <NavButton
                      key={item.id}
                      item={item}
                      active={active}
                      onNavigate={onNavigate}
                      onItemClick={onItemClick}
                    />
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </nav>
  );
}

export default function AdminLayout({
  activeTab,
  fleetRentalTab,
  title,
  children,
  footer,
  hideSidebar = false,
}) {
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const sidebar = (
    <>
      <div className="shrink-0 border-b border-black/[0.05] px-4 py-4">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="flex w-full min-w-0 items-center rounded-2xl px-2 py-1.5 text-left hover:bg-[#f5f5f7]"
          aria-label="Αρχική"
        >
          <OfficeBrandMark
            className="min-w-0 max-w-full"
            variant="light"
            asLink={false}
            fallbackLabel="Γραφείο"
            minHeightPx={36}
          />
        </button>
      </div>
      <NavList activeTab={activeTab} fleetRentalTab={fleetRentalTab} onNavigate={navigate} />
    </>
  );

  return (
    <div className="bg-surface text-on-surface flex h-dvh max-h-dvh overflow-hidden">
      {!hideSidebar ? (
        <aside className="hidden w-[22rem] shrink-0 flex-col border-r border-black/[0.05] bg-surface-container-lowest md:flex">
          {sidebar}
        </aside>
      ) : null}

      {!hideSidebar && mobileOpen ? (
        <div className="fixed inset-0 z-[80] md:hidden" role="dialog" aria-modal="true">
          <button
            type="button"
            className="absolute inset-0 bg-black/40"
            aria-label="Κλείσιμο"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 flex w-[min(100%,22rem)] flex-col bg-surface-container-lowest shadow-2xl">
            <div className="flex items-center gap-2 border-b border-black/[0.05] px-4 py-3">
              <OfficeBrandMark
                className="min-w-0 max-w-full flex-1"
                variant="light"
                asLink={false}
                fallbackLabel="Γραφείο"
                minHeightPx={32}
              />
              <button
                type="button"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#f5f5f7]"
                onClick={() => setMobileOpen(false)}
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <NavList
              activeTab={activeTab}
              fleetRentalTab={fleetRentalTab}
              onNavigate={navigate}
              onItemClick={() => setMobileOpen(false)}
            />
          </aside>
        </div>
      ) : null}

      <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {title && (
          <header className="glass-overlay flex min-h-16 shrink-0 items-center gap-3 border-b border-black/[0.05] px-4 py-3 sm:h-20 sm:px-margin-desktop">
            {!hideSidebar ? (
              <button
                type="button"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-black/[0.08] bg-white shadow-sm md:hidden"
                aria-label="Άνοιγμα μενού"
                onClick={() => setMobileOpen(true)}
              >
                <span className="material-symbols-outlined">menu</span>
              </button>
            ) : null}
            <div className="min-w-0 flex-1">{title}</div>
          </header>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-margin-desktop">
          {children}
        </div>
        {footer ? (
          <div
            className="shrink-0 border-t border-black/[0.06] bg-white/95 px-4 py-3 backdrop-blur-md sm:px-margin-desktop"
            style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom, 0px))' }}
          >
            <div className="mx-auto max-w-3xl">{footer}</div>
          </div>
        ) : null}
      </main>
    </div>
  );
}
