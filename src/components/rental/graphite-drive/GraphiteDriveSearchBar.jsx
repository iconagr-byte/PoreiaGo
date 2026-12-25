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
import { rentDurationDays, rentDurationLabel } from './graphiteDriveDuration.js';

function splitDateTime(value) {
  if (!value || !value.includes('T')) return { date: '', time: '10:00' };
  const [date, time] = value.split('T');
  return { date, time: (time || '10:00').slice(0, 5) };
}

function mergeDateTime(date, time) {
  if (!date) return '';
  return `${date}T${(time || '10:00').slice(0, 5)}`;
}

function DateTimeCard({
  kicker,
  dateId,
  dateValue,
  timeValue,
  dateLabel,
  timeLabel,
  prompt,
  dateRef,
  onDate,
  onTime,
}) {
  return (
    <label className={`yd-search-leg${prompt ? ' is-prompt' : ''}`}>
      <span className="yd-search-kicker">{kicker}</span>
      <span className="yd-search-leg-split">
        <span className="yd-search-leg-field">
          <span className="material-symbols-outlined" aria-hidden>
            calendar_month
          </span>
          <input
            ref={dateRef}
            id={dateId}
            type="date"
            value={dateValue}
            onChange={(e) => onDate(e.target.value)}
            aria-label={dateLabel}
          />
        </span>
        <span className="yd-search-leg-divider" aria-hidden />
        <span className="yd-search-leg-field">
          <span className="material-symbols-outlined" aria-hidden>
            schedule
          </span>
          <input
            type="time"
            value={timeValue}
            onChange={(e) => onTime(e.target.value)}
            aria-label={timeLabel}
          />
        </span>
      </span>
    </label>
  );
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
  onDatesChange,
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
  const [promoDraft, setPromoDraft] = useState(() => initialPrefs.promo_code || '');
  const [promoCode, setPromoCode] = useState(() => initialPrefs.promo_code || '');
  const [promoNote, setPromoNote] = useState('');
  const [error, setError] = useState('');
  const [datesPrompt, setDatesPrompt] = useState('');
  const [datesFocus, setDatesFocus] = useState(false);
  const [appliedPreferred, setAppliedPreferred] = useState(() => String(preferredPickup || '').trim());
  const pickupDateRef = useRef(null);
  const promoInputRef = useRef(null);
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
  const durationDays = rentDurationDays(startTime, endTime);
  const durationText = rentDurationLabel(durationDays, t);

  useEffect(() => {
    onDatesChange?.({ startTime, endTime, durationDays });
  }, [startTime, endTime, durationDays, onDatesChange]);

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

  const preferredNext = String(preferredPickup || '').trim();
  if (
    preferredNext &&
    preferredNext !== appliedPreferred &&
    locationValues.has(preferredNext)
  ) {
    setAppliedPreferred(preferredNext);
    setPickupLocation(preferredNext);
    if (!differentDropoff) setDropoffLocation(preferredNext);
  }

  useEffect(() => {
    if (!promoOpen) return undefined;
    const timer = window.setTimeout(() => promoInputRef.current?.focus?.(), 40);
    return () => window.clearTimeout(timer);
  }, [promoOpen]);

  const pickupParts = splitDateTime(startTime);
  const returnParts = splitDateTime(endTime);

  const openNetworkPicker = () => {
    const trigger = document.getElementById('rent-pickup-location');
    if (trigger) {
      trigger.click();
      return;
    }
    onOpenNetwork?.();
  };

  const applyPromo = () => {
    const next = String(promoDraft || '').trim();
    setPromoCode(next);
    writeRentBookingPrefs({ promo_code: next });
    setPromoNote(next ? t('yd_promo_applied') : '');
  };

  const clearPromo = () => {
    setPromoDraft('');
    setPromoCode('');
    setPromoNote('');
    writeRentBookingPrefs({ promo_code: '' });
    setPromoOpen(false);
  };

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
    const appliedPromo = showPromo ? String(promoOpen ? promoDraft || promoCode : promoCode || '').trim() : '';
    if (showPromo && promoOpen) {
      setPromoCode(appliedPromo);
    }
    const prefs = writeRentBookingPrefs({
      pickup_location: resolvedPickup.trim(),
      dropoff_location: String(drop || resolvedPickup).trim(),
      start_time: startTime,
      end_time: endTime,
      promo_code: appliedPromo,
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

        <div className="yd-search-toolbar">
          {showDropoffToggle ? (
            <button
              type="button"
              className={`yd-switch${differentDropoff ? ' is-on' : ''}`}
              role="switch"
              aria-checked={differentDropoff}
              onClick={() => {
                const on = !differentDropoff;
                setDifferentDropoff(on);
                if (!on) setDropoffLocation(resolvedPickup);
              }}
            >
              <span className="yd-switch-track" aria-hidden>
                <span className="yd-switch-thumb" />
              </span>
              <span>{t('yd_return_elsewhere')}</span>
            </button>
          ) : (
            <span />
          )}
          {durationText ? (
            <span className="yd-duration" aria-live="polite">
              <span className="material-symbols-outlined" aria-hidden>
                date_range
              </span>
              {durationText}
            </span>
          ) : null}
        </div>

        <div className={`yd-search-row${dropoffEnabled ? ' has-dropoff' : ''}`}>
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
                onClick={openNetworkPicker}
                aria-haspopup="listbox"
              >
                <span className="material-symbols-outlined" aria-hidden>
                  location_on
                </span>
                {t('yd_network')}
              </button>
            </div>
          </div>

          <div className={`yd-search-dropoff${dropoffEnabled ? ' is-open' : ''}`}>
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
          </div>

          <DateTimeCard
            kicker={t('pickup')}
            dateId="rent-pickup-date"
            dateValue={pickupParts.date}
            timeValue={pickupParts.time}
            dateLabel={t('pickup_date')}
            timeLabel={t('pickup_time')}
            prompt={datesFocus}
            dateRef={pickupDateRef}
            onDate={(value) => {
              const next = mergeDateTime(value, pickupParts.time);
              setStartTime(next);
              if (endTime && next && new Date(endTime) <= new Date(next)) {
                setEndTime(defaultReturnDateTime(next));
              }
            }}
            onTime={(value) => setStartTime(mergeDateTime(pickupParts.date, value))}
          />

          <DateTimeCard
            kicker={t('dropoff')}
            dateId="rent-return-date"
            dateValue={returnParts.date}
            timeValue={returnParts.time}
            dateLabel={t('dropoff_date')}
            timeLabel={t('dropoff_time')}
            prompt={datesFocus}
            onDate={(value) => setEndTime(mergeDateTime(value, returnParts.time))}
            onTime={(value) => setEndTime(mergeDateTime(returnParts.date, value))}
          />

          <button type="submit" className="yd-search-submit">
            <span className="material-symbols-outlined" aria-hidden>
              search
            </span>
            {ctaLabel}
          </button>
        </div>

        {showPromo ? (
          <div className={`yd-search-promo${promoOpen ? ' is-open' : ''}`}>
            {promoOpen ? (
              <div className="yd-search-promo-field">
                <span className="material-symbols-outlined" aria-hidden>
                  sell
                </span>
                <label>
                  <span className="visually-hidden">{t('promo_code')}</span>
                  <input
                    ref={promoInputRef}
                    type="text"
                    value={promoDraft}
                    onChange={(e) => {
                      setPromoDraft(e.target.value);
                      setPromoNote('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        applyPromo();
                      }
                    }}
                    placeholder={t('promo_code')}
                    aria-label={t('promo_code')}
                    autoCapitalize="characters"
                  />
                </label>
                <button type="button" className="yd-promo-apply" onClick={applyPromo}>
                  {t('yd_apply')}
                </button>
                <button type="button" className="yd-promo-clear" onClick={clearPromo}>
                  {t('clear')}
                </button>
                {promoNote ? (
                  <span className="yd-promo-note" role="status">
                    {promoNote}
                  </span>
                ) : null}
              </div>
            ) : (
              <button
                type="button"
                className={`yd-promo-chip${promoCode ? ' is-applied' : ''}`}
                onClick={() => setPromoOpen(true)}
              >
                <span className="material-symbols-outlined" aria-hidden>
                  sell
                </span>
                {promoCode || t('add_promo')}
              </button>
            )}
          </div>
        ) : null}

        {error ? <p className="yd-search-error">{error}</p> : null}
      </form>
    </section>
  );
}
