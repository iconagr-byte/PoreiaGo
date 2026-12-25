import { useState } from 'react';
import { enrichRentVehicle } from '../../../lib/rental/rentFleetEnrichment.js';
import { useRentLang } from '../../../hooks/useRentLang.js';
import {
  rentCatLabel,
  rentFuelDisplay,
  rentGearDisplay,
  rentLuggageDisplay,
} from '../../../lib/rental/rentI18n.js';
import { normalizeRentFleetCard } from '../../../lib/rental/rentThemes.js';
import {
  formatGraphiteEuro,
  graphiteFleetSubtitle,
  graphiteFleetTripTotal,
  resolveGraphiteFleetPerk,
} from './graphiteDriveFleetCard.js';

function classifyFleetPhoto(img) {
  try {
    const canvas = document.createElement('canvas');
    const size = 20;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return 'photo';
    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);
    const corners = [0, (size - 1) * 4, (size - 1) * size * 4, (size * size - 1) * 4];
    const cutout = corners.some((index) => data[index + 3] < 24);
    return cutout ? 'cutout' : 'photo';
  } catch {
    return 'photo';
  }
}

export default function GraphiteDriveFleetCard({
  vehicle,
  durationDays = 0,
  appearance = {},
  onSelect,
  onOpenDetails,
  templateId = 'rent_premium',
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
  const fuelLabel = rentFuelDisplay(v.fuel || v.fuel_type, lang);
  const cardId = normalizeRentFleetCard(templateId);
  const cardMod = cardId.replace(/^rent_/, '');
  const rate =
    v.daily_rate_eur != null && v.daily_rate_eur !== '' ? Number(v.daily_rate_eur) : null;
  const tripTotal = rate != null && Number.isFinite(rate) ? graphiteFleetTripTotal(rate, durationDays) : null;
  const subtitle = graphiteFleetSubtitle(v, { classTitle, gearLabel });
  const perk = resolveGraphiteFleetPerk(v, appearance, t);
  const [photoKind, setPhotoKind] = useState('photo');

  const specs = [
    { icon: 'person', label: seatsLabel, title: t('passengers') },
    { icon: 'luggage', label: bagsLabel, title: t('luggage') },
    { icon: 'settings', label: gearLabel, title: t('gearbox') },
    { icon: 'ac_unit', label: 'A/C', title: t('air_conditioning') },
    ...(cardId === 'rent_spec'
      ? [{ icon: 'local_gas_station', label: fuelLabel, title: t('fuel') }]
      : []),
  ];

  const selectVehicle = (event) => {
    event?.preventDefault?.();
    onSelect?.(vehicle);
  };

  const openDetails = (event) => {
    event?.preventDefault?.();
    event?.stopPropagation?.();
    onOpenDetails?.(vehicle);
  };

  return (
    <article
      className={`yd-fleet-card yd-fleet-card--${cardMod}`}
      data-rent-card={cardId}
      onClick={selectVehicle}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          selectVehicle(event);
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={`${modelName} ${t('or_similar')}`}
    >
      <header className="yd-fleet-card-head">
        <h3>
          <span>{modelName}</span>
          <em>{t('or_similar')}</em>
        </h3>
        {subtitle ? <p className="yd-fleet-card-sub">{subtitle}</p> : null}
        <ul className="yd-fleet-card-pills" aria-label={t('features')}>
          {specs.map((s) => (
            <li key={s.icon} title={s.title}>
              <span className="material-symbols-outlined" aria-hidden>
                {s.icon}
              </span>
              <span>{s.label}</span>
            </li>
          ))}
        </ul>
      </header>

      <div className={`yd-fleet-card-media is-${photoKind}`}>
        {cover ? (
          <img
            src={cover}
            alt=""
            loading="lazy"
            onLoad={(event) => setPhotoKind(classifyFleetPhoto(event.currentTarget))}
          />
        ) : (
          <span className="material-symbols-outlined" aria-hidden>
            directions_car
          </span>
        )}
      </div>

      <footer className="yd-fleet-card-foot">
        {perk ? (
          <p className="yd-fleet-card-perk">
            <span aria-hidden>✓</span>
            <span>{perk}</span>
          </p>
        ) : null}
        <div className="yd-fleet-card-buy">
          {rate != null && Number.isFinite(rate) ? (
            <p className="yd-fleet-card-price">
              <strong>
                {formatGraphiteEuro(rate)}
                <span>{t('yd_per_day')}</span>
              </strong>
              {tripTotal != null ? (
                <em>
                  {formatGraphiteEuro(tripTotal)} {t('yd_total')}
                </em>
              ) : null}
            </p>
          ) : (
            <p className="yd-fleet-card-price">
              <strong>{t('price_on_select')}</strong>
            </p>
          )}
          <div className="yd-fleet-card-actions">
            <button type="button" className="yd-fleet-card-more" onClick={openDetails}>
              {t('yd_see_similar')}
            </button>
            <button
              type="button"
              className="yd-fleet-card-cta"
              onClick={(event) => {
                event.stopPropagation();
                onSelect?.(vehicle);
              }}
            >
              {t('yd_want_it')}
            </button>
          </div>
        </div>
      </footer>
    </article>
  );
}
