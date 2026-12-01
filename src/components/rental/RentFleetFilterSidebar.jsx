import { useMemo, useState } from 'react';
import {
  EMPTY_RENT_FLEET_FILTERS,
  RENT_FILTER_EXTRAS,
  RENT_FILTER_EXTRAS_VISIBLE,
  RENT_FILTER_FUEL_TYPES,
  RENT_FILTER_LOCATIONS,
  RENT_FILTER_LUGGAGE,
  RENT_FILTER_TRANSMISSIONS,
  countRentFleetFilterFacets,
  rentFleetFiltersActive,
  toggleRentFilterValue,
} from '../../lib/rental/rentFleetFilters.js';
import { useRentMobile } from '../../lib/rental/rentDevice.js';
import { useRentLang } from '../../hooks/useRentLang.js';
import { rentLuggageBagsLabel } from '../../lib/rental/rentI18n.js';

function FilterCheck({ id, label, count, checked, onChange }) {
  return (
    <label className="rent-side-filter-opt" htmlFor={id}>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={onChange}
      />
      <span className="rent-side-filter-opt-label">{label}</span>
      {count != null ? <span className="rent-side-filter-opt-count">{count}</span> : null}
    </label>
  );
}

/**
 * Left sidebar filters for guest /rent fleet pick (desktop + collapsible mobile).
 */
export default function RentFleetFilterSidebar({
  vehicles = [],
  filters = EMPTY_RENT_FLEET_FILTERS,
  onChange,
} = {}) {
  const { t, lang } = useRentLang();
  const isMobile = useRentMobile();
  const [extrasOpen, setExtrasOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const facets = useMemo(
    () => countRentFleetFilterFacets(vehicles, filters),
    [vehicles, filters],
  );
  const active = rentFleetFiltersActive(filters);
  const bodyOpen = !isMobile || mobileOpen;

  const patch = (key, nextList) => {
    if (typeof onChange !== 'function') return;
    onChange({ ...filters, [key]: nextList });
  };

  const extras = extrasOpen
    ? RENT_FILTER_EXTRAS
    : RENT_FILTER_EXTRAS.slice(0, RENT_FILTER_EXTRAS_VISIBLE);
  const hiddenExtras = Math.max(0, RENT_FILTER_EXTRAS.length - RENT_FILTER_EXTRAS_VISIBLE);

  return (
    <aside
      className={`rent-side-filters${isMobile ? ' rent-side-filters--mobile' : ''}${
        bodyOpen ? ' is-open' : ''
      }`}
      aria-label={t('filters_aria')}
    >
      <div className="rent-side-filters-card">
        <header className="rent-side-filters-head">
          {isMobile ? (
            <button
              type="button"
              className="rent-side-filters-toggle"
              aria-expanded={bodyOpen}
              onClick={() => setMobileOpen((v) => !v)}
            >
              <span className="material-symbols-outlined" aria-hidden>
                tune
              </span>
              <h3>{t('filters')}</h3>
              {active ? <span className="rent-side-filters-badge">{t('filters_active')}</span> : null}
              <span className="material-symbols-outlined rent-side-filters-chevron" aria-hidden>
                {bodyOpen ? 'expand_less' : 'expand_more'}
              </span>
            </button>
          ) : (
            <h3>{t('filters')}</h3>
          )}
          {active ? (
            <button
              type="button"
              className="rent-side-filters-clear"
              onClick={() => onChange?.({ ...EMPTY_RENT_FLEET_FILTERS })}
            >
              {t('clear')}
            </button>
          ) : null}
        </header>

        {bodyOpen ? <div className="rent-side-filters-body">
        <section className="rent-side-filters-section">
          <h4>{t('location')}</h4>
          <div className="rent-side-filters-list">
            {RENT_FILTER_LOCATIONS.map((opt) => (
              <FilterCheck
                key={opt.id}
                id={`rent-loc-${opt.id}`}
                label={t(`filter_loc_${opt.id}`)}
                count={facets.locations[opt.id]}
                checked={(filters.locations || []).includes(opt.id)}
                onChange={() =>
                  patch('locations', toggleRentFilterValue(filters.locations, opt.id))
                }
              />
            ))}
          </div>
        </section>

        <section className="rent-side-filters-section">
          <h4>{t('gearbox')}</h4>
          <div className="rent-side-filters-list">
            {RENT_FILTER_TRANSMISSIONS.map((opt) => (
              <FilterCheck
                key={opt.id}
                id={`rent-tr-${opt.id}`}
                label={t(`filter_tr_${opt.id}`)}
                count={facets.transmissions[opt.id]}
                checked={(filters.transmissions || []).includes(opt.id)}
                onChange={() =>
                  patch(
                    'transmissions',
                    toggleRentFilterValue(filters.transmissions, opt.id),
                  )
                }
              />
            ))}
          </div>
        </section>

        <section className="rent-side-filters-section">
          <h4>{t('fuel_type')}</h4>
          <div className="rent-side-filters-list">
            {RENT_FILTER_FUEL_TYPES.map((opt) => (
              <FilterCheck
                key={opt.id}
                id={`rent-fuel-${opt.id}`}
                label={t(`filter_fuel_${opt.id}`)}
                count={facets.fuelTypes?.[opt.id]}
                checked={(filters.fuelTypes || []).includes(opt.id)}
                onChange={() =>
                  patch('fuelTypes', toggleRentFilterValue(filters.fuelTypes, opt.id))
                }
              />
            ))}
          </div>
        </section>

        <section className="rent-side-filters-section">
          <h4>{t('extras')}</h4>
          <p className="rent-side-filters-hint">{t('extras_hint')}</p>
          <div className="rent-side-filters-list">
            {extras.map((opt) => (
              <FilterCheck
                key={opt.id}
                id={`rent-ex-${opt.id}`}
                label={t(`filter_ex_${opt.id}`)}
                count={facets.extras[opt.id]}
                checked={(filters.extras || []).includes(opt.id)}
                onChange={() =>
                  patch('extras', toggleRentFilterValue(filters.extras, opt.id))
                }
              />
            ))}
          </div>
          {hiddenExtras > 0 ? (
            <button
              type="button"
              className="rent-side-filters-more"
              onClick={() => setExtrasOpen((v) => !v)}
              aria-expanded={extrasOpen}
            >
              {extrasOpen
                ? t('show_less')
                : t('show_all_n', { n: RENT_FILTER_EXTRAS.length })}
              <span className="material-symbols-outlined" aria-hidden>
                {extrasOpen ? 'expand_less' : 'expand_more'}
              </span>
            </button>
          ) : null}
        </section>

        <section className="rent-side-filters-section">
          <h4>{t('luggage_capacity')}</h4>
          <p className="rent-side-filters-hint">{t('luggage_hint')}</p>
          <div className="rent-side-filters-list">
            {RENT_FILTER_LUGGAGE.map((opt) => (
              <FilterCheck
                key={opt.id}
                id={`rent-bag-${opt.id}`}
                label={rentLuggageBagsLabel(opt.id, lang)}
                count={facets.luggage[opt.id]}
                checked={(filters.luggage || []).includes(opt.id)}
                onChange={() =>
                  patch('luggage', toggleRentFilterValue(filters.luggage, opt.id))
                }
              />
            ))}
          </div>
        </section>
        </div> : null}
      </div>
    </aside>
  );
}
