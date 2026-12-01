import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { enrichRentVehicle } from '../../lib/rental/rentFleetEnrichment.js';
import { useRentLang } from '../../hooks/useRentLang.js';
import {
  rentCatLabel,
  rentFuelDisplay,
  rentGearDisplay,
  rentLuggageDisplay,
} from '../../lib/rental/rentI18n.js';

function vehiclePhotos(v) {
  const urls = v?.photo_urls?.length ? v.photo_urls : v?.photo_url ? [v.photo_url] : [];
  return [...new Set(urls.filter(Boolean))];
}

function euro(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return null;
  return `€${Math.round(x)}`;
}

function buildHook(v, lang) {
  const seats = Number(v.seating_capacity) || 0;
  const fuel = String(v.fuel || v.fuel_type || '').toLowerCase();
  const cat = String(v.category_label || v.size_label || v.category || '').toLowerCase();
  const en = lang === 'en';
  if (/ηλεκτρ|ev|electric/.test(fuel)) {
    return en
      ? 'Quiet drive, clean energy — ideal for city and coast without fuel stress.'
      : 'Σιωπηλή οδήγηση, καθαρή ενέργεια — ιδανικό για πόλη και ακτές χωρίς άγχος καυσίμου.';
  }
  if (/υβριδ|hybrid/.test(fuel)) {
    return en
      ? 'Hybrid efficiency for more miles with lower trip cost.'
      : 'Υβριδική οικονομία για περισσότερα χιλιόμετρα με λιγότερο κόστος στο ταξίδι σου.';
  }
  if (seats >= 7 || /van|family|οικογεν|mpv|minibus/.test(cat)) {
    return en
      ? 'Room for the whole group — bags, beach and comfort on every stretch.'
      : 'Χώρος για όλη την παρέα — βαλίτσες, παραλία και άνεση σε κάθε διαδρομή.';
  }
  if (/suv|crossover|jeep/.test(cat)) {
    return en
      ? 'High driving position and stability — for country roads and island trails.'
      : 'Ψηλή θέση οδήγησης και σταθερότητα — για επαρχιακούς δρόμους και νησιωτικά μονοπάτια.';
  }
  if (/compact|οικονομ|economy|city|mini/.test(cat) || seats <= 4) {
    return en
      ? 'Light, efficient and easy to park — the right car for city and short trips.'
      : 'Ελαφρύ, οικονομικό και εύκολο στο πάρκινγκ — το σωστό όχημα για πόλη και κοντινές εξορμήσεις.';
  }
  return (
    v.display_headline ||
    (en
      ? 'Clean, insured and ready for pickup — start the trip without delays.'
      : 'Καθαρό, ασφαλισμένο και έτοιμο για παραλαβή — ξεκίνα το ταξίδι χωρίς καθυστερήσεις.')
  );
}

/**
 * Vehicle detail overlay — portal to body so fixed positioning stays over the
 * tapped card (not trapped by wallet transforms / low stacking contexts).
 */
export default function RentVehicleDetailSheet({
  vehicle,
  onClose,
  onSelect,
  selectLabel = '',
  totalPrice = null,
  days = null,
}) {
  const { t, lang } = useRentLang();
  const v = enrichRentVehicle(vehicle);
  const photos = vehiclePhotos(v);
  const cover = photos[0] || '';
  const classTitle = rentCatLabel(v.category || v.category_label || v.size_label, lang);
  const modelName = v.model || t('vehicle');
  const modelLine = `${modelName} ${t('or_similar')}`;
  const hook = buildHook(v, lang);

  const seatsLabel =
    Number(v.seating_capacity) > 0
      ? `${v.seating_capacity}`
      : String(v.seats_label || '').replace(/[^\d]/g, '') || '—';
  const bagsLabel =
    Number(v.luggage_bags) > 0
      ? `${v.luggage_bags}`
      : rentLuggageDisplay(v.luggage || v.luggage_label, 0, lang) || '—';
  const gearLabel = rentGearDisplay(v.transmission || v.transmission_key, lang);
  const fuelLabel = rentFuelDisplay(v.fuel || v.fuel_type, lang);
  const doorsLabel = v.doors ? `${v.doors}` : null;

  const specs = [
    { icon: 'person', value: seatsLabel, caption: t('passengers') },
    { icon: 'luggage', value: bagsLabel, caption: t('bags') },
    { icon: 'settings', value: gearLabel, caption: t('gearbox') },
    { icon: 'local_gas_station', value: fuelLabel, caption: t('fuel') },
    doorsLabel ? { icon: 'sensor_door', value: doorsLabel, caption: t('doors') } : null,
    { icon: 'ac_unit', value: 'A/C', caption: t('air_conditioning') },
  ].filter(Boolean);

  const inclusions = [
    t('include_basic_insurance'),
    t('include_free_cancel'),
    t('include_license'),
    Array.isArray(v.highlights) && v.highlights[0] ? v.highlights[0] : t('include_ready'),
  ];

  const dayCount = Number(days) > 0 ? Number(days) : Number(v.suggested_days) > 0 ? Number(v.suggested_days) : 0;
  const total =
    totalPrice != null && Number.isFinite(Number(totalPrice))
      ? Number(totalPrice)
      : v.suggested_total != null
        ? Number(v.suggested_total)
        : v.daily_rate_eur != null
          ? Number(v.daily_rate_eur)
          : null;
  const priceIsDaily = totalPrice == null && v.suggested_total == null && v.daily_rate_eur != null;
  const priceLabel = euro(total);
  const priceKicker = priceIsDaily
    ? t('from_per_day')
    : dayCount > 1
      ? t('total_days', { n: dayCount })
      : v.price_label || t('estimated_total');

  useEffect(() => {
    if (!vehicle) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [vehicle, onClose]);

  if (!vehicle || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="rent-sheet-backdrop rent-sheet-backdrop--over-vehicle"
      role="dialog"
      aria-modal="true"
      aria-label={modelName || t('vehicle_details')}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="rent-sheet rent-sheet--detail rent-sheet--hero">
        <div className="rent-sheet-scroll">
          <div className="rent-sheet-hero">
            <button
              type="button"
              className="rent-sheet-icon-close"
              onClick={onClose}
              aria-label={t('close')}
            >
              <span className="material-symbols-outlined" aria-hidden>
                close
              </span>
            </button>
            {cover ? (
              <img src={cover} alt={modelName} />
            ) : (
              <div className="rent-vehicle-placeholder rent-sheet-hero-fallback">
                <span className="material-symbols-outlined">directions_car</span>
              </div>
            )}
            {classTitle ? <span className="rent-sheet-hero-badge">{classTitle}</span> : null}
          </div>

          <div className="rent-sheet-body rent-sheet-body--hero">
            <header className="rent-sheet-titleblock">
              <h3>{modelName}</h3>
              <p className="rent-sheet-similar">{modelLine}</p>
            </header>

            <p className="rent-sheet-hook">{hook}</p>

            <ul className="rent-sheet-specgrid" aria-label={t('features')}>
              {specs.map((s) => (
                <li key={`${s.icon}-${s.caption}`}>
                  <span className="material-symbols-outlined" aria-hidden>
                    {s.icon}
                  </span>
                  <strong>{s.value}</strong>
                  <span>{s.caption}</span>
                </li>
              ))}
            </ul>

            {Array.isArray(v.highlights) && v.highlights.length > 1 ? (
              <ul className="rent-sheet-tags">
                {v.highlights.slice(0, 4).map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
            ) : null}

            <div className="rent-sheet-perks">
              <h4>{t('sheet_includes_title')}</h4>
              <ul>
                {inclusions.map((line) => (
                  <li key={line}>
                    <span className="material-symbols-outlined" aria-hidden>
                      check_circle
                    </span>
                    {line}
                  </li>
                ))}
              </ul>
            </div>

            <div className="rent-sheet-priceband">
              <div>
                <span className="rent-sheet-kicker">{priceKicker}</span>
                <strong className="rent-sheet-price">
                  {priceLabel || '—'}
                  {!priceIsDaily && priceLabel ? <em> {t('est')}</em> : null}
                </strong>
              </div>
              <p>{t('price_checkout_note')}</p>
            </div>

            <div className="rent-sheet-terms">
              <p>{t('terms_similar')}</p>
            </div>
          </div>
        </div>

        {onSelect ? (
          <div className="rent-sheet-footer rent-sheet-footer--hero">
            <button
              type="button"
              className="rent-pick-cta rent-sheet-cta"
              onClick={() => {
                onSelect(vehicle);
                onClose?.();
              }}
            >
              {selectLabel || t('select_vehicle')}
              <span className="material-symbols-outlined" aria-hidden>
                arrow_forward
              </span>
            </button>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
