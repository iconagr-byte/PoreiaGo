import FleetDriverPlaybackButton from './FleetDriverPlaybackButton.jsx';
import {
  fleetTelemetryIndicators,
  formatBoardingLabel,
  formatHeadingLabel,
  formatPassengerNames,
  formatSensorSummary,
  formatSpeedKmh,
  formatUpdatedAgo,
  resolveFleetMarkerImage,
} from '../../lib/admin/fleetVehicleDetails.js';
import { resolveVehicleTripTitle } from '../../lib/admin/fleetBusPillLabel.js';
import {
  formatFleetGpsSourceBadge,
  formatFleetGpsSourceChipLabel,
  resolveFleetGpsSources,
} from '../../lib/admin/fleetGpsSourceBadge.js';
import { resolveSiteAssetUrl } from '../../services/siteAppearanceApi.js';

function isMoving(vehicle) {
  return Number(vehicle?.speed ?? vehicle?.speed_kmh ?? 0) >= 3;
}

function resolveHourlyBuckets(vehicle) {
  const end = Date.now();
  const bucketMs = 5 * 60 * 1000;
  const bucketCount = 12;
  const start = end - bucketMs * bucketCount;
  const buckets = Array.from({ length: bucketCount }, (_, idx) => ({
    key: idx,
    count: 0,
    moving: false,
    active: false,
    label: new Date(start + idx * bucketMs).toLocaleTimeString('el-GR', {
      hour: '2-digit',
      minute: '2-digit',
    }),
  }));
  const points = [];
  if (Array.isArray(vehicle?.trail)) points.push(...vehicle.trail);
  points.push({
    ts: vehicle?.timestamp || vehicle?.updated_at || null,
    speed_kmh: vehicle?.speed ?? vehicle?.speed_kmh ?? 0,
  });
  points.forEach((point) => {
    const rawTs = point?.timestamp || point?.ts || point?.recorded_at || point?.updated_at || null;
    const ts = rawTs ? new Date(rawTs).getTime() : NaN;
    if (!Number.isFinite(ts) || ts < start || ts > end + bucketMs) return;
    const idx = Math.min(bucketCount - 1, Math.max(0, Math.floor((ts - start) / bucketMs)));
    buckets[idx].count += 1;
    buckets[idx].active = true;
    if (Number(point?.speed_kmh ?? point?.speed ?? 0) >= 3) buckets[idx].moving = true;
  });
  const peak = Math.max(...buckets.map((b) => b.count), 1);
  return buckets.map((bucket) => ({
    ...bucket,
    height: bucket.active ? Math.max(18, Math.round((bucket.count / peak) * 44)) : 8,
  }));
}

export default function FleetLiveVehiclePopupCard({ vehicle, onOpenHistory }) {
  const img = resolveSiteAssetUrl(resolveFleetMarkerImage(vehicle));
  const tripTitle = resolveVehicleTripTitle(vehicle);
  const gpsSources = resolveFleetGpsSources(vehicle);
  const indicators = fleetTelemetryIndicators(vehicle);
  const hourly = resolveHourlyBuckets(vehicle);
  const updated = formatUpdatedAgo(vehicle?.timestamp || vehicle?.updated_at) || '—';
  const speed = formatSpeedKmh(vehicle);
  const moving = isMoving(vehicle);
  const plate = vehicle?.bus_plate || vehicle?.vehicle_code || '—';
  const heading = formatHeadingLabel(vehicle) || '—';
  const occupancy = formatBoardingLabel(vehicle);
  const sensor = formatSensorSummary(vehicle);

  return (
    <div className="fleet-live-popup-card">
      <div className="fleet-live-popup-card__hero">
        <img
          src={img}
          alt=""
          decoding="async"
          className="fleet-live-popup-card__photo"
          width={56}
          height={56}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="fleet-apple-popup__title truncate">{plate}</div>
              <div className="fleet-apple-popup__meta truncate">
                {vehicle?.driver_name || 'Λεωφορείο με GPS'}
                {tripTitle ? ` · ${tripTitle}` : ''}
              </div>
            </div>
            <span className={`fleet-live-popup-card__state ${moving ? 'is-moving' : 'is-idle'}`}>
              {moving ? 'ΚΙΝΗΣΗ' : 'ΣΤΑΣΗ'}
            </span>
          </div>
          <div className="fleet-live-popup-card__chips">
            {gpsSources.map((kind) => (
              <span key={kind} className="fleet-live-popup-card__chip fleet-live-popup-card__chip--gps">
                {formatFleetGpsSourceChipLabel(kind)}
              </span>
            ))}
            {occupancy ? (
              <span className="fleet-live-popup-card__chip fleet-live-popup-card__chip--soft">
                Επιβίβαση {occupancy}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      <div className="fleet-live-popup-card__metrics">
        <div className="fleet-live-popup-card__metric">
          <span className="fleet-live-popup-card__metric-label">Ταχύτητα</span>
          <strong>{speed}</strong>
          <small>km/h</small>
        </div>
        <div className="fleet-live-popup-card__metric">
          <span className="fleet-live-popup-card__metric-label">Κατεύθυνση</span>
          <strong>{heading}</strong>
        </div>
      </div>

      <div className="fleet-live-popup-card__hourly">
        <div className="fleet-live-popup-card__section-head">
          <span>Τελευταία ώρα</span>
          <span>{moving ? 'ζωντανή ροή' : 'ήπιο σήμα'}</span>
        </div>
        <div className="fleet-live-popup-card__bars" aria-label="Ωριαίο γράφημα ζωντανού σήματος">
          {hourly.map((bucket, idx) => (
            <div key={bucket.key} className="fleet-live-popup-card__bar-wrap" title={bucket.label}>
              <div
                className={`fleet-live-popup-card__bar${bucket.active ? ' is-active' : ''}${bucket.moving ? ' is-moving' : ''}${idx === hourly.length - 1 ? ' is-latest' : ''}`}
                style={{ height: `${bucket.height}px` }}
              />
            </div>
          ))}
        </div>
        <div className="fleet-live-popup-card__axis">
          <span>{hourly[0]?.label || ''}</span>
          <span>τώρα</span>
        </div>
      </div>

      <div className="fleet-live-popup-card__details">
        <div>Πηγή GPS: {formatFleetGpsSourceBadge(vehicle) || '—'}</div>
        <div>Δρομολόγιο #{vehicle?.trip_id ?? '—'}</div>
        <div>Ενημέρωση: {updated}</div>
        {sensor ? <div>{sensor}</div> : null}
        {formatPassengerNames(vehicle) ? (
          <div className="fleet-live-popup-card__passengers">{formatPassengerNames(vehicle)}</div>
        ) : null}
      </div>

      <div className="fleet-live-popup-card__telemetry">
        {indicators.map((chip) => (
          <span
            key={chip.key}
            className={`fleet-apple-telemetry-chip${chip.tone ? ` fleet-apple-telemetry-chip--${chip.tone}` : ''}`}
          >
            <span className="fleet-apple-telemetry-chip__label">{chip.label}</span>
            <span className="fleet-apple-telemetry-chip__value">{chip.value}</span>
          </span>
        ))}
      </div>

      <div className="fleet-live-popup-card__actions">
        <FleetDriverPlaybackButton vehicle={vehicle} />
        <button
          type="button"
          className="fleet-live-popup-card__history"
          onClick={() => onOpenHistory?.(vehicle)}
        >
          Ιστορικό
        </button>
      </div>
      <p className="fleet-live-popup-card__hint">Διπλό κλικ στο pin για ιστορικό</p>
    </div>
  );
}
