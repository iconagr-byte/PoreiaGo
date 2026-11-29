import FleetDriverPlaybackButton from './FleetDriverPlaybackButton.jsx';
import {
  fleetTelemetryIndicators,
  formatBoardingLabel,
  formatHeadingLabel,
  formatPassengerNames,
  formatSpeedKmh,
  formatUpdatedAgo,
  resolveFleetMarkerImage,
} from '../../lib/admin/fleetVehicleDetails.js';
import { resolveVehicleTripTitle } from '../../lib/admin/fleetBusPillLabel.js';
import {
  formatFleetGpsSourceChipLabel,
  resolveFleetGpsSources,
} from '../../lib/admin/fleetGpsSourceBadge.js';
import { resolveSiteAssetUrl } from '../../services/siteAppearanceApi.js';

function isMoving(vehicle) {
  // Match live-pin freeze threshold — GPS noise often reports 3–7 km/h when parked.
  return Number(vehicle?.speed ?? vehicle?.speed_kmh ?? 0) >= 8;
}

export default function FleetLiveVehiclePopupCard({ vehicle, onOpenHistory }) {
  const img = resolveSiteAssetUrl(resolveFleetMarkerImage(vehicle));
  const tripTitle = resolveVehicleTripTitle(vehicle);
  const gpsSources = resolveFleetGpsSources(vehicle);
  const extras = fleetTelemetryIndicators(vehicle, { includeMotion: false });
  const updated = formatUpdatedAgo(vehicle?.timestamp || vehicle?.updated_at) || '—';
  const speed = formatSpeedKmh(vehicle);
  const moving = isMoving(vehicle);
  const plate = vehicle?.bus_plate || vehicle?.vehicle_code || '—';
  const heading = formatHeadingLabel(vehicle) || '—';
  const occupancy = formatBoardingLabel(vehicle);
  const passengers = formatPassengerNames(vehicle);
  const tripId = vehicle?.trip_id ?? vehicle?.tripId;
  const hasTrip = tripId != null && Number(tripId) > 0;
  const driver = String(vehicle?.driver_name || '').trim();

  const subtitleParts = [
    gpsSources.map((kind) => formatFleetGpsSourceChipLabel(kind)).join(' + ') || null,
    updated !== '—' ? updated : null,
  ].filter(Boolean);

  return (
    <div className="fleet-live-popup-card">
      <div className="fleet-live-popup-card__hero">
        <img
          src={img}
          alt=""
          decoding="async"
          className="fleet-live-popup-card__photo"
          width={48}
          height={48}
        />
        <div className="fleet-live-popup-card__identity">
          <div className="fleet-live-popup-card__title-row">
            <div className="fleet-apple-popup__title truncate" title={plate}>
              {plate}
            </div>
            <span className={`fleet-live-popup-card__state ${moving ? 'is-moving' : 'is-idle'}`}>
              {moving ? 'Κίνηση' : 'Στάση'}
            </span>
          </div>
          <div className="fleet-live-popup-card__sub truncate" title={subtitleParts.join(' · ')}>
            {subtitleParts.join(' · ')}
          </div>
          {driver || tripTitle || hasTrip ? (
            <div className="fleet-live-popup-card__context truncate">
              {[driver || null, tripTitle || (hasTrip ? `#${tripId}` : null)]
                .filter(Boolean)
                .join(' · ')}
            </div>
          ) : null}
          {occupancy ? (
            <div className="fleet-live-popup-card__boarding">Επιβίβαση {occupancy}</div>
          ) : null}
        </div>
      </div>

      <div className="fleet-live-popup-card__metrics">
        <div className="fleet-live-popup-card__metric">
          <span className="fleet-live-popup-card__metric-label">Ταχύτητα</span>
          <div className="fleet-live-popup-card__metric-value">
            <strong>{speed}</strong>
            <small>km/h</small>
          </div>
        </div>
        <div className="fleet-live-popup-card__metric">
          <span className="fleet-live-popup-card__metric-label">Κατεύθυνση</span>
          <div className="fleet-live-popup-card__metric-value">
            <strong>{heading}</strong>
          </div>
        </div>
      </div>

      {extras.length ? (
        <div className="fleet-live-popup-card__meta" aria-label="Τηλεμετρία">
          {extras.map((chip) => (
            <span
              key={chip.key}
              className={`fleet-live-popup-card__meta-item${
                chip.tone ? ` is-${chip.tone}` : ''
              }`}
            >
              <span className="fleet-live-popup-card__meta-label">{chip.label}</span>
              <span className="fleet-live-popup-card__meta-value">{chip.value}</span>
            </span>
          ))}
        </div>
      ) : null}

      {passengers ? (
        <p className="fleet-live-popup-card__passengers truncate" title={passengers}>
          {passengers}
        </p>
      ) : null}

      <div className="fleet-live-popup-card__actions">
        <FleetDriverPlaybackButton
          vehicle={vehicle}
          className="fleet-live-popup-card__route"
        />
        <button
          type="button"
          className="fleet-live-popup-card__history"
          onClick={() => onOpenHistory?.(vehicle)}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            history
          </span>
          Ιστορικό
        </button>
      </div>
    </div>
  );
}
