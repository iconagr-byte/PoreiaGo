import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  RENT_NEED_DATES_DEFAULT_MESSAGE,
  RENT_NEED_DATES_EVENT,
  buildRentLocationOptions,
  consumeNeedRentDates,
  defaultPickupDateTime,
  defaultReturnDateTime,
  focusRentPickupDateField,
  readRentBookingPrefs,
  writeRentBookingPrefs,
} from '../../../lib/rental/rentBookingSearch.js';
import RentLocationPicker from '../RentLocationPicker.jsx';
import { useRentLang } from '../../../hooks/useRentLang.js';

function splitDateTime(value) {
  if (!value || !value.includes('T')) return { date: '', time: '10:00' };
  const [date, time] = value.split('T');
  return { date, time: (time || '10:00').slice(0, 5) };
}

function mergeDateTime(date, time) {
  if (!date) return '';
  return `${date}T${(time || '10:00').slice(0, 5)}`;
}

/**
 * Graphite Drive sticky search — same booking prefs as Light Studio, isolated chrome.
 */
export default function GraphiteDriveSearchBar({
  brandLabel = 'Γραφείο',
  footerAddress = '',
  pickupLocations = [],
  preferredPickup = '',
  onSearch,
  onOpenNetwork,
  showDropoffToggle = true,
  showPromo = true,
  submitLabel = '',
} = {}) {
  const { t } = useRentLang();
  const locations = useMemo(
    () => buildRentLocationOptions({ brandLabel, footerAddress, pickupLocations }),
    [brandLabel, footerAddress, pickupLocations],
  );
  const initialPrefs = useMemo(() => readRentBookingPrefs(), []);
  const fallbackStart = defaultPickupDateTime();

  const [differentDropoff, setDifferentDropoff] = useState(() => {
    const pickup = String(initialPrefs.pickup_location || '').trim();
    const drop = String(initialPrefs.dropoff_location || '').trim();
    return Boolean(pickup && drop && pickup.toLowerCase() !== drop.toLowerCase());
  });
  const [promoOpen, setPromoOpen] = useState(() => Boolean(initialPrefs.promo_code));
  const [pickupLocation, setPickupLocation] = useState(
    () => initialPrefs.pickup_location || locations[0]?.value || 'Γραφείο',
  );
  const [dropoffLocation, setDropoffLocation] = useState(
    () => initialPrefs.dropoff_location || locations[0]?.value || 'Γραφείο',
  );
  const [startTime, setStartTime] = useState(() => initialPrefs.start_time || fallbackStart);
  const [endTime, setEndTime] = useState(
    () => initialPrefs.end_time || defaultReturnDateTime(initialPrefs.start_time || fallbackStart),
  );
  const [promoCode, setPromoCode] = useState(() => initialPrefs.promo_code || '');
  const [error, setError] = useState('');
  const [datesPrompt, setDatesPrompt] = useState('');
  const [datesFocus, setDatesFocus] = useState(false);
  const pickupDateRef = useRef(null);
  const location = useLocation();
  const ctaLabel = String(submitLabel || '').trim() || t('yd_find_car');

  const locationValues = useMemo(() => new Set(locations.map((l) => l.value)), [locations]);
  const preferred = String(preferredPickup || '').trim();
  const resolvedPickup =
    preferred && locationValues.has(preferred)
      ? preferred
      : locationValues.has(pickupLocation)
        ? pickupLocation
        : locations[0]?.value || 'Γραφείο';
  const resolvedDropoff = differentDropoff
    ? locationValues.has(dropoffLocation)
      ? dropoffLocation
      : resolvedPickup
    : resolvedPickup;
  const dropoffEnabled = showDropoffToggle && differentDropoff;
  const promoEnabled = showPromo && promoOpen;

  const showDatesPrompt = (message) => {
    const text = String(message || RENT_NEED_DATES_DEFAULT_MESSAGE).trim();
    setDatesPrompt(text || RENT_NEED_DATES_DEFAULT_MESSAGE);
    setDatesFocus(true);
    focusRentPickupDateField();
  };

  useEffect(() => {
    const applyPending = () => {
      const pending = consumeNeedRentDates();
      const params = new URLSearchParams(location.search || '');
      const wantsDates =
        Boolean(pending) ||
        params.get('need_dates') === '1' ||
        location.hash === '#rent-pickup-date' ||
        location.hash === '#rent-guest-search';
      if (!wantsDates) return;
      showDatesPrompt(pending?.message || RENT_NEED_DATES_DEFAULT_MESSAGE);
    };

    applyPending();

    const onNeed = (e) => {
      const msg = e?.detail?.message || consumeNeedRentDates()?.message;
      showDatesPrompt(msg || RENT_NEED_DATES_DEFAULT_MESSAGE);
    };
    window.addEventListener(RENT_NEED_DATES_EVENT, onNeed);
    return () => window.removeEventListener(RENT_NEED_DATES_EVENT, onNeed);
  }, [location.search, location.hash]);

  const pickupParts = splitDateTime(startTime);
  const returnParts = splitDateTime(endTime);

  const handleSubmit = (e) => {
    e?.preventDefault?.();
    setError('');
    if (!resolvedPickup?.trim()) {
      setError(t('pick_pickup'));
      return;
    }
    if (!startTime || !endTime) {
      setError(t('fill_dates'));
      return;
    }
    if (new Date(endTime) <= new Date(startTime)) {
      setError(t('return_after_pickup'));
      return;
    }

    const drop = dropoffEnabled ? resolvedDropoff || resolvedPickup : resolvedPickup;
    const prefs = writeRentBookingPrefs({
      pickup_location: resolvedPickup.trim(),
      dropoff_location: String(drop || resolvedPickup).trim(),
      start_time: startTime,
      end_time: endTime,
      promo_code: promoEnabled ? String(promoCode || '').trim() : '',
      one_way: dropoffEnabled,
    });
    setDatesPrompt('');
    setDatesFocus(false);
    onSearch?.(prefs);
  };

  return (
    <section
      className={`yd-search${datesFocus ? ' is-need-dates' : ''}`}
      aria-label={t('search_aria')}
      id="rent-guest-search"
    >
      <form className="yd-search-form" onSubmit={handleSubmit}>
        {datesPrompt ? (
          <div className="yd-search-prompt" role="status" aria-live="polite">
            <strong>{t('choose_dates')}</strong>
            <p>{datesPrompt}</p>
            <button
              type="button"
              aria-label={t('close')}
              onClick={() => {
                setDatesPrompt('');
                setDatesFocus(false);
              }}
            >
              ×
            </button>
          </div>
        ) : null}

        {showDropoffToggle ? (
          <label className="yd-search-toggle">
            <input
              type="checkbox"
              checked={differentDropoff}
              onChange={(e) => {
                const on = e.target.checked;
                setDifferentDropoff(on);
                if (!on) setDropoffLocation(resolvedPickup);
              }}
            />
            <span>{t('yd_return_elsewhere')}</span>
          </label>
        ) : null}

        <div className="yd-search-row">
          <div className="yd-search-place">
            <span className="yd-search-kicker">{t('pickup_point')}</span>
            <div className="yd-search-place-row">
              <RentLocationPicker
                id="rent-pickup-location"
                label={t('pickup_point')}
                value={resolvedPickup}
                locations={locations}
                onChange={(next) => {
                  setPickupLocation(next);
                  if (!differentDropoff) setDropoffLocation(next);
                }}
              />
              <button
                type="button"
                className="yd-search-network"
                onClick={() => onOpenNetwork?.()}
              >
                <span className="material-symbols-outlined" aria-hidden>
                  location_on
                </span>
                {t('yd_network')}
              </button>
            </div>
          </div>

          {dropoffEnabled ? (
            <div className="yd-search-place">
              <span className="yd-search-kicker">{t('return_point')}</span>
              <RentLocationPicker
                id="rent-dropoff-location"
                label={t('return_point')}
                value={resolvedDropoff}
                locations={locations}
                onChange={setDropoffLocation}
              />
            </div>
          ) : null}

          <label className={`yd-search-leg${datesFocus ? ' is-prompt' : ''}`}>
            <span className="yd-search-kicker">{t('pickup')}</span>
            <span className="yd-search-leg-inputs">
              <input
                ref={pickupDateRef}
                id="rent-pickup-date"
                type="date"
                value={pickupParts.date}
                onChange={(e) => {
                  const next = mergeDateTime(e.target.value, pickupParts.time);
                  setStartTime(next);
                  if (endTime && next && new Date(endTime) <= new Date(next)) {
                    setEndTime(defaultReturnDateTime(next));
                  }
                }}
                aria-label={t('pickup_date')}
              />
              <input
                type="time"
                value={pickupParts.time}
                onChange={(e) => setStartTime(mergeDateTime(pickupParts.date, e.target.value))}
                aria-label={t('pickup_time')}
              />
            </span>
          </label>

          <label className={`yd-search-leg${datesFocus ? ' is-prompt' : ''}`}>
            <span className="yd-search-kicker">{t('dropoff')}</span>
            <span className="yd-search-leg-inputs">
              <input
                id="rent-return-date"
                type="date"
                value={returnParts.date}
                onChange={(e) => setEndTime(mergeDateTime(e.target.value, returnParts.time))}
                aria-label={t('dropoff_date')}
              />
              <input
                type="time"
                value={returnParts.time}
                onChange={(e) => setEndTime(mergeDateTime(returnParts.date, e.target.value))}
                aria-label={t('dropoff_time')}
              />
            </span>
          </label>

          <button type="submit" className="yd-search-submit">
            {ctaLabel}
          </button>
        </div>

        {showPromo ? (
          <div className="yd-search-promo">
            {promoEnabled ? (
              <>
                <label>
                  <span className="visually-hidden">{t('promo_code')}</span>
                  <input
                    type="text"
                    value={promoCode}
                    onChange={(e) => {
                      const v = e.target.value;
                      setPromoCode(v);
                      writeRentBookingPrefs({ promo_code: String(v || '').trim() });
                    }}
                    placeholder={t('promo_code')}
                    aria-label={t('promo_code')}
                    autoCapitalize="characters"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setPromoOpen(false);
                    setPromoCode('');
                    writeRentBookingPrefs({ promo_code: '' });
                  }}
                >
                  {t('remove')}
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setPromoOpen(true)}>
                {t('add_promo')}
              </button>
            )}
          </div>
        ) : null}

        {error ? <p className="yd-search-error">{error}</p> : null}
      </form>
    </section>
  );
}
