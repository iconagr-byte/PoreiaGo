import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import FleetDriverPlaybackButton from './FleetDriverPlaybackButton.jsx';
import {
  fleetTelemetryIndicators,
  formatBoardingLabel,
  formatHeadingLabel,
  formatPassengerNames,
  formatPreciseCoords,
  formatSpeedKmh,
  formatUpdatedAgo,
  resolveFleetMarkerImage,
  resolveGpsAccuracyM,
} from '../../lib/admin/fleetVehicleDetails.js';
import { resolveVehicleTripTitle } from '../../lib/admin/fleetBusPillLabel.js';
import {
  formatFleetGpsSourceChipLabel,
  resolveFleetGpsSources,
} from '../../lib/admin/fleetGpsSourceBadge.js';
import { reverseGeocodeRoad } from '../../lib/maps/reverseGeocodeRoad.js';
import { resolveSiteAssetUrl } from '../../services/siteAppearanceApi.js';

function isMoving(vehicle) {
  // Match live-pin freeze threshold — GPS noise often reports 3–7 km/h when parked.
  return Number(vehicle?.speed ?? vehicle?.speed_kmh ?? 0) >= 8;
}

/** Ask Leaflet/Mapbox to re-measure popup height after async content (road). */
function resizeHostPopup(node) {
  if (!node || typeof window === 'undefined') return;
  const leafletContent = node.closest('.leaflet-popup-content');
  if (leafletContent) {
    leafletContent.style.height = 'auto';
    leafletContent.style.maxHeight = 'none';
    leafletContent.classList.remove('leaflet-popup-scrolled');
  }
  // react-leaflet stores the Popup instance on the wrapper in some versions;
  // walk open map popups as a safe fallback.
  try {
    const mapEl = node.closest('.leaflet-container');
    const mapId = mapEl && mapEl._leaflet_id;
    if (mapId != null && window.L?.Map) {
      // no direct registry — trigger a synthetic layout pass
      leafletContent?.dispatchEvent(new Event('scroll'));
    }
  } catch {
    /* ignore */
  }
  requestAnimationFrame(() => {
    window.dispatchEvent(new CustomEvent('fleet-live-popup-resize'));
  });
}

export default function FleetLiveVehiclePopupCard({ vehicle, onOpenHistory }) {
  const rootRef = useRef(null);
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
  const lat = Number(vehicle?.lat);
  const lng = Number(vehicle?.lng);
  const precise = formatPreciseCoords(vehicle);
  const accuracy = resolveGpsAccuracyM(vehicle);

  const [road, setRoad] = useState(null);
  const [roadLoading, setRoadLoading] = useState(false);

  useEffect(() => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      setRoad(null);
      return undefined;
    }
    const ac = new AbortController();
    let cancelled = false;
    setRoadLoading(true);
    const timer = window.setTimeout(() => {
      reverseGeocodeRoad(lat, lng, { signal: ac.signal })
        .then((hit) => {
          if (cancelled) return;
          setRoad(hit);
        })
        .finally(() => {
          if (!cancelled) setRoadLoading(false);
        });
    }, 280);
    return () => {
      cancelled = true;
      ac.abort();
      window.clearTimeout(timer);
    };
  }, [lat, lng]);

  useLayoutEffect(() => {
    resizeHostPopup(rootRef.current);
  }, [road, roadLoading, extras.length, passengers, occupancy, driver, tripTitle]);

  const gpsLabel =
    gpsSources.map((kind) => formatFleetGpsSourceChipLabel(kind)).join(' + ') || null;

  return (
    <div className="fleet-live-popup-card" ref={rootRef}>
      <div className="fleet-live-popup-card__hero">
        <img
          src={img}
          alt=""
          decoding="async"
          className="fleet-live-popup-card__photo"
          width={44}
          height={44}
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
          <div
            className="fleet-live-popup-card__sub truncate"
            title={[gpsLabel, updated !== '—' ? updated : null].filter(Boolean).join(' · ')}
          >
            {[gpsLabel, updated !== '—' ? updated : null].filter(Boolean).join(' · ')}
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

      <div className="fleet-live-popup-card__road" aria-live="polite">
        <span className="fleet-live-popup-card__road-label">Οδός</span>
        <span
          className={`fleet-live-popup-card__road-value${road?.code ? ' has-code' : ''}`}
          title={road?.displayName || road?.label || ''}
        >
          {road?.label || (roadLoading ? 'Εύρεση οδού…' : '—')}
        </span>
      </div>

      {precise ? (
        <div className="fleet-live-popup-card__coords" title="Στίγμα υψηλής ακρίβειας">
          <span className="fleet-live-popup-card__coords-label">Στίγμα</span>
          <span className="fleet-live-popup-card__coords-value">{precise}</span>
          {accuracy ? (
            <span className="fleet-live-popup-card__coords-acc">
              {accuracy.estimated
                ? `~±${Math.round(accuracy.meters)} m`
                : `±${Math.round(accuracy.meters)} m`}
            </span>
          ) : null}
        </div>
      ) : null}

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
