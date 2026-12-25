import { enrichRentVehicle } from '../../lib/rental/rentFleetEnrichment.js';
import { useRentLang } from '../../hooks/useRentLang.js';
import {
  rentCatLabel,
  rentFuelDisplay,
  rentGearDisplay,
  rentLuggageDisplay,
} from '../../lib/rental/rentI18n.js';

/**
 * Vehicle result card — competitor-inspired stack (class → specs → photo → total).
 * Not a Hertz clone: office brand colors, Greek copy, no yellow stripe / loyalty chrome.
 */
export default function RentOfferCard({
  vehicle,
  selected = false,
  recommended = false,
  totalPrice = null,
  compareAt = null,
  priceKicker = '',
  ctaLabel = '',
  onSelect,
  onOpenDetails,
  as = 'article',
  templateId = 'rent_premium',
} = {}) {
  const { t, lang } = useRentLang();
  const v = enrichRentVehicle(vehicle);
  const cover = v.photo_urls?.[0] || v.photo_url || '';
  const classTitle = rentCatLabel(
    v.category || v.category_label || v.size_label,
    lang,
  );
  const modelName = v.model || t('vehicle');
  const modelLine = `${modelName} ${t('or_similar')}`;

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

  const total =
    totalPrice != null && Number.isFinite(Number(totalPrice))
      ? Number(totalPrice)
      : v.suggested_total != null
        ? Number(v.suggested_total)
        : v.daily_rate_eur != null
          ? Number(v.daily_rate_eur)
          : null;
  const was =
    compareAt != null && Number.isFinite(Number(compareAt)) && Number(compareAt) > Number(total || 0)
      ? Number(compareAt)
      : null;
  const priceIsDaily = totalPrice == null && v.suggested_total == null && v.daily_rate_eur != null;
  const kicker = priceIsDaily
    ? t('from_per_day')
    : String(priceKicker || '').trim() || t('from_per_day');

  const Tag = as === 'button' ? 'button' : 'article';
  const tagProps =
    as === 'button'
      ? { type: 'button', onClick: () => onSelect?.(vehicle) }
      : {};

  return (
    <Tag
      className={`rent-offer rent-offer--${cardId.replace(/^rent_/, '')}${selected ? ' is-selected' : ''}${recommended ? ' is-recommended' : ''}`}
      data-rent-card={cardId}
      {...tagProps}
      aria-pressed={as === 'button' ? selected : undefined}
    >
      {recommended ? <span className="rent-offer-badge">{t('recommended')}</span> : null}

      <header className="rent-offer-head">
        <h3 className="rent-offer-class">{classTitle}</h3>
        <p className="rent-offer-model">{modelLine}</p>
      </header>

      <ul className="rent-offer-specs" aria-label={t('features')}>
        {specs.map((s) => (
          <li key={s.icon} title={s.title}>
            <span className="material-symbols-outlined" aria-hidden>
              {s.icon}
            </span>
            <span>{s.label}</span>
          </li>
        ))}
      </ul>

      <button
        type="button"
        className="rent-offer-media"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (onOpenDetails) onOpenDetails(vehicle);
          else onSelect?.(vehicle);
        }}
        aria-label={t('photo_of', { name: modelName })}
      >
        {cover ? (
          <img src={cover} alt="" loading="lazy" />
        ) : (
          <span className="material-symbols-outlined rent-offer-media-fallback" aria-hidden>
            directions_car
          </span>
        )}
      </button>

      <footer className="rent-offer-foot">
        <div className="rent-offer-price-block">
          <span className="rent-offer-kicker">{kicker}</span>
          <div className="rent-offer-prices">
            {total != null && Number.isFinite(total) ? (
              <strong className="rent-offer-price">€{Math.round(total)}</strong>
            ) : (
              <strong className="rent-offer-price rent-offer-price--muted">—</strong>
            )}
            {was != null ? <span className="rent-offer-was">€{Math.round(was)}</span> : null}
          </div>
        </div>
        {ctaLabel || onSelect ? (
          <span
            className="rent-offer-cta"
            role={as === 'button' ? undefined : 'button'}
            tabIndex={as === 'button' ? undefined : 0}
            onClick={(e) => {
              if (as === 'button') return;
              e.preventDefault();
              e.stopPropagation();
              onSelect?.(vehicle);
            }}
            onKeyDown={(e) => {
              if (as === 'button') return;
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelect?.(vehicle);
              }
            }}
          >
            {ctaLabel || (selected ? t('selected') : t('select'))}
            <span className="material-symbols-outlined" aria-hidden>
              arrow_forward
            </span>
          </span>
        ) : null}
      </footer>
    </Tag>
  );
}
