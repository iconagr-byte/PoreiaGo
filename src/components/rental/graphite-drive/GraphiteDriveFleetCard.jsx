import { enrichRentVehicle } from '../../../lib/rental/rentFleetEnrichment.js';
import { useRentLang } from '../../../hooks/useRentLang.js';
import {
  rentCatLabel,
  rentGearDisplay,
  rentLuggageDisplay,
} from '../../../lib/rental/rentI18n.js';

export default function GraphiteDriveFleetCard({
  vehicle,
  onSelect,
  onOpenDetails,
} = {}) {
  const { t, lang } = useRentLang();
  const v = enrichRentVehicle(vehicle);
  const cover = v.photo_urls?.[0] || v.photo_url || '';
  const classTitle = rentCatLabel(v.category || v.category_label || v.size_label, lang);
  const modelName = v.model || t('vehicle');
  const seatsLabel =
    Number(v.seating_capacity) > 0
      ? `${v.seating_capacity}`
      : String(v.seats_label || '').replace(/[^\d]/g, '') || '—';
  const bagsLabel =
    Number(v.luggage_bags) > 0
      ? `${v.luggage_bags}`
      : rentLuggageDisplay(v.luggage || v.luggage_label, 0, lang) || '—';
  const gearLabel = rentGearDisplay(v.transmission || v.transmission_key, lang);
  const rate =
    v.daily_rate_eur != null && v.daily_rate_eur !== '' ? Number(v.daily_rate_eur) : null;
  const groupLetter = String(v.group_code || '')
    .replace(/^(Ομάδα|Group)\s+/i, '')
    .trim();

  const specs = [
    { icon: 'person', label: seatsLabel, title: t('passengers') },
    { icon: 'luggage', label: bagsLabel, title: t('luggage') },
    { icon: 'ac_unit', label: 'A/C', title: t('air_conditioning') },
    { icon: 'settings', label: gearLabel, title: t('gearbox') },
  ];

  return (
    <article className="yd-fleet-card">
      <button
        type="button"
        className="yd-fleet-card-media"
        onClick={() => onOpenDetails?.(vehicle)}
        aria-label={t('photo_of', { name: modelName })}
      >
        {cover ? (
          <img src={cover} alt="" loading="lazy" />
        ) : (
          <span className="material-symbols-outlined" aria-hidden>
            directions_car
          </span>
        )}
      </button>
      <div className="yd-fleet-card-body">
        <h3>
          {modelName} {t('or_similar')}
        </h3>
        <div className="yd-fleet-card-pills">
          {groupLetter ? <span>{t('group_letter', { letter: groupLetter })}</span> : null}
          <span>{classTitle}</span>
        </div>
        <ul className="yd-fleet-card-specs">
          {specs.map((s) => (
            <li key={s.icon} title={s.title}>
              <span className="material-symbols-outlined" aria-hidden>
                {s.icon}
              </span>
              <span>{s.label}</span>
            </li>
          ))}
        </ul>
        {rate != null && Number.isFinite(rate) ? (
          <p className="yd-fleet-card-price">
            <span>{t('from_per_day')}</span>
            <strong>€{Math.round(rate)}</strong>
          </p>
        ) : (
          <p className="yd-fleet-card-price">
            <strong>{t('price_on_select')}</strong>
          </p>
        )}
        <button type="button" className="yd-fleet-card-cta" onClick={() => onSelect?.(vehicle)}>
          {t('yd_want_it')}
        </button>
        <button
          type="button"
          className="yd-fleet-card-more"
          onClick={() => onOpenDetails?.(vehicle)}
        >
          {t('yd_see_similar')}
        </button>
      </div>
    </article>
  );
}
