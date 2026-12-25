import { enrichRentVehicle } from '../../lib/rental/rentFleetEnrichment.js';
import { useRentLang } from '../../hooks/useRentLang.js';
import {
  rentFuelDisplay,
  rentGearDisplay,
  rentLuggageDisplay,
} from '../../lib/rental/rentI18n.js';

/**
 * Vehicle pick card — Apple Store product style, photo-first, clear price + CTA.
 * Double-click / photo tap opens vehicle detail sheet.
 */
export default function RentHomeFleetCard({
  vehicle,
  favorite = false,
  onToggleFavorite,
  onSelect,
  onOpenDetails,
  ctaLabel = '',
  templateId = 'rent_premium',
  featured = false,
}) {
  const { t, lang } = useRentLang();
  const v = enrichRentVehicle(vehicle);
  const cover = v.photo_urls?.[0] || v.photo_url || '';
  const groupLetter = String(v.group_code || '')
    .replace(/^(Ομάδα|Group)\s+/i, '')
    .trim();
  const groupCode = groupLetter ? t('group_letter', { letter: groupLetter }) : '';
  const groupLine = [groupCode, v.size_label].filter(Boolean).join(' · ');
  const rate =
    v.daily_rate_eur != null && v.daily_rate_eur !== ''
      ? Number(v.daily_rate_eur)
      : null;
  const modelName = v.model || t('vehicle');

  const seatsLabel =
    Number(v.seating_capacity) > 0
      ? `${v.seating_capacity}`
      : String(v.seats_label || '').replace(/[^\d]/g, '') || '—';
  const bagsLabel =
    Number(v.luggage_bags) > 0
      ? `${v.luggage_bags}`
      : rentLuggageDisplay(v.luggage || v.luggage_label, 0, lang) || '—';
  const fuelLabel = rentFuelDisplay(v.fuel || v.fuel_type, lang);
  const gearLabel = rentGearDisplay(v.transmission || v.transmission_key, lang);

  const cardId = String(templateId || 'rent_premium');
  const specs = [
    { icon: 'person', label: seatsLabel, title: t('passengers') },
    { icon: 'luggage', label: bagsLabel, title: t('luggage') },
    { icon: 'local_gas_station', label: fuelLabel, title: t('fuel') },
    { icon: 'settings', label: gearLabel, title: t('gearbox') },
    ...(cardId === 'rent_spec'
      ? [{ icon: 'ac_unit', label: 'A/C', title: t('air_conditioning') }]
      : []),
  ];

  const openDetails = (e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    onOpenDetails?.(vehicle);
  };

  const cardMod = cardId.replace(/^rent_/, '');
  const cardClass = [
    'rent-pick',
    `rent-pick--${cardMod}`,
    featured ? 'rent-pick--featured' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <article
      className={cardClass}
      onDoubleClick={openDetails}
      title={t('dblclick_details')}
    >
      <button
        type="button"
        className="rent-pick-media"
        onClick={openDetails}
        aria-label={t('details_of', { name: modelName })}
      >
        {cover ? (
          <img src={cover} alt={modelName} loading="lazy" />
        ) : (
          <span className="material-symbols-outlined rent-pick-media-fallback">directions_car</span>
        )}
        {groupLine ? <span className="rent-pick-badge">{groupLine}</span> : null}
        <span className="rent-pick-media-hint">
          <span className="material-symbols-outlined" aria-hidden>
            photo_library
          </span>
          {t('photos')}
        </span>
      </button>

      <button
        type="button"
        className={`rent-pick-fav${favorite ? ' is-on' : ''}`}
        aria-label={favorite ? t('favorite_remove') : t('favorite_add')}
        aria-pressed={favorite}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onToggleFavorite?.();
        }}
      >
        <span className="material-symbols-outlined" aria-hidden>
          {favorite ? 'favorite' : 'favorite_border'}
        </span>
      </button>

      <div className="rent-pick-body">
        <header className="rent-pick-top">
          <h3 className="rent-pick-title">
            <span>{modelName}</span>
            <em>{t('or_similar')}</em>
          </h3>
        </header>

        <ul className="rent-pick-specs" aria-label={t('features')}>
          {specs.map((s) => (
            <li key={s.icon} title={s.title}>
              <span className="material-symbols-outlined" aria-hidden>
                {s.icon}
              </span>
              <span>{s.label}</span>
            </li>
          ))}
        </ul>

        <div className="rent-pick-foot">
          <div className="rent-pick-price-block">
            {rate != null && Number.isFinite(rate) ? (
              <>
                <span className="rent-pick-price-kicker">{t('from')}</span>
                <p className="rent-pick-price">
                  <span className="rent-pick-price-amount">€{rate.toFixed(0)}</span>
                  <span className="rent-pick-price-unit">{t('per_day')}</span>
                </p>
              </>
            ) : v.price_label ? (
              <p className="rent-pick-price rent-pick-price--plain">{v.price_label}</p>
            ) : (
              <p className="rent-pick-price-kicker">{t('price_on_select')}</p>
            )}
          </div>
          <button
            type="button"
            className="rent-pick-cta"
            onClick={(e) => {
              e.stopPropagation();
              onSelect?.();
            }}
          >
            {ctaLabel || t('select')}
            <span className="material-symbols-outlined" aria-hidden>
              arrow_forward
            </span>
          </button>
        </div>
      </div>
    </article>
  );
}
