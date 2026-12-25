import { useMemo, useState } from 'react';
import Map, { Marker, Popup, NavigationControl, useMap } from 'react-map-gl/mapbox';
import { LngLatBounds } from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import '../../styles/fleet-live-map.css';
import { MAPBOX_TOKEN } from '../../lib/maps/mapboxConfig.js';
import { APPLE_MAPBOX_STYLE } from '../../lib/maps/appleMapTheme.js';
import { useAnimatedFleetVehicles } from '../../hooks/useAnimatedFleetVehicles.js';
import { useLiveFleetFollowCamera } from '../../hooks/useLiveFleetFollowCamera.js';
import { useFleetVehicleTrails } from '../../hooks/useFleetVehicleTrails.js';
import FleetGeofenceMapboxLayers from './FleetGeofenceMapboxLayers.jsx';
import FleetSosPinsMapbox from './FleetSosPinsMapbox.jsx';
import FleetMapFlyToMapbox from './FleetMapFlyToMapbox.jsx';
import FleetLiveTrailsMapbox from './FleetLiveTrailsMapbox.jsx';
import GreecePlacesMapboxLayer from './GreecePlacesMapboxLayer.jsx';
import FleetLiveVehiclePopupCard from './FleetLiveVehiclePopupCard.jsx';
import {
  formatHeadingLabel,
  formatSpeedKmh,
  resolveVehicleHeadingDeg,
} from '../../lib/admin/fleetVehicleDetails.js';
import FleetVehicleThumb from './FleetVehicleThumb.jsx';
import {
  formatFleetBusPillLabel,
  formatFleetExcursionBadge,
} from '../../lib/admin/fleetBusPillLabel.js';
import {
  formatFleetGpsSourceChipLabel,
  resolveFleetGpsSources,
} from '../../lib/admin/fleetGpsSourceBadge.js';
import { resolveFleetFitMaxZoom } from '../../lib/admin/fleetMapFit.js';
import { boundsBoxFromMapbox } from '../../lib/admin/fleetMapFollow.js';

const MAPBOX_FOLLOW_ADAPTER = {
  getMapCenter: (map) => {
    const c = map.getCenter?.();
    return { lat: c?.lat, lng: c?.lng ?? c?.lon };
  },
  getBoundsBox: (map) => boundsBoxFromMapbox(map.getBounds?.()),
  getZoom: (map) => map.getZoom?.(),
  jumpTo: (map, lat, lng) => {
    map.jumpTo({ center: [lng, lat] });
  },
  flyToOne: (map, lat, lng, zoom) => {
    map.flyTo({ center: [lng, lat], zoom, duration: 700 });
  },
  fitMany: (map, pts, { pad, maxZoom, durationMs }) => {
    const bounds = new LngLatBounds();
    pts.forEach((v) => bounds.extend([v.lng, v.lat]));
    if (bounds.isEmpty()) return;
    map.fitBounds(bounds, {
      padding: pad,
      maxZoom,
      duration: durationMs || 700,
    });
  },
};

function HeatmapDots({ points = [], visible = true }) {
  if (!visible || !points.length) return null;
  const maxWeight = Math.max(...points.map((p) => p.weight), 1);
  return points.map((p, i) => {
    const scale = 0.35 + (p.weight / maxWeight) * 0.85;
    return (
      <Marker key={`heat-${p.lat}-${p.lng}-${i}`} longitude={p.lng} latitude={p.lat} anchor="center">
        <div
          className="rounded-full border border-orange-500 bg-red-500/40"
          style={{
            width: `${16 * scale}px`,
            height: `${16 * scale}px`,
          }}
          aria-hidden
        />
      </Marker>
    );
  });
}

function BusMarker({ vehicle, compact = false, onVehicleHistory, onPopupOpenChange }) {
  const [open, setOpen] = useState(false);
  const mapRef = useMap();
  const pillLabel = formatFleetBusPillLabel(vehicle);
  const excursion = compact ? '' : formatFleetExcursionBadge(vehicle);
  const gpsSources = compact ? [] : resolveFleetGpsSources(vehicle);
  const speed = formatSpeedKmh(vehicle);
  const moving = speed >= 8;
  const headingLabel = formatHeadingLabel(vehicle);
  const headingDeg = resolveVehicleHeadingDeg(vehicle);
  const openHistory = (e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    onVehicleHistory?.(vehicle);
  };
  const openPopup = () => {
    setOpen(true);
    onPopupOpenChange?.(vehicle.id);
    const map = mapRef?.getMap?.() || mapRef;
    // Shift pin toward lower third so the tall card fits above without clipping.
    if (map?.easeTo && Number.isFinite(Number(vehicle.lng)) && Number.isFinite(Number(vehicle.lat))) {
      map.easeTo({
        center: [Number(vehicle.lng), Number(vehicle.lat)],
        duration: 280,
        padding: { top: 320, bottom: 40, left: 40, right: 40 },
        essential: true,
      });
    }
  };
  const closePopup = () => {
    setOpen(false);
    onPopupOpenChange?.(null);
  };
  return (
    <Marker longitude={vehicle.lng} latitude={vehicle.lat} anchor="center" onClick={openPopup}>
      <button
        type="button"
        className="relative cursor-pointer border-0 bg-transparent p-0"
        onClick={openPopup}
        onDoubleClick={openHistory}
      >
        <div className={`fleet-apple-bus-pin${moving ? ' is-moving' : ''}${compact ? ' is-compact' : ''}`}>
          {gpsSources.length ? (
            <div
              className={`fleet-apple-bus-gps-sources${gpsSources.length > 1 ? ' is-dual' : ''}`}
            >
              {gpsSources.map((kind) => (
                <span
                  key={kind}
                  className={`fleet-apple-bus-gps-source fleet-apple-bus-gps-source--${kind}`}
                >
                  {formatFleetGpsSourceChipLabel(kind)}
                </span>
              ))}
            </div>
          ) : null}
          {excursion ? <div className="fleet-apple-bus-excursion">{excursion}</div> : null}
          <div className="fleet-apple-bus-pill fleet-apple-bus-pill--above">
            {pillLabel}
          </div>
          {compact ? null : (
          <div
            className="fleet-apple-bus-hud"
            role="status"
            aria-label={`Ταχύτητα ${speed} χιλιόμετρα ανά ώρα${headingLabel ? `, κατεύθυνση ${headingLabel}` : ''}`}
          >
            <span className="fleet-apple-bus-hud__speed">
              <strong>{speed}</strong>
              <small>km/h</small>
            </span>
            <span className="fleet-apple-bus-hud__sep" aria-hidden="true" />
            <span className={`fleet-apple-bus-hud__heading${headingLabel ? '' : ' is-empty'}`}>
              {headingDeg != null ? (
                <span
                  className="fleet-apple-bus-hud__arrow"
                  style={{ transform: `rotate(${Math.round(headingDeg)}deg)` }}
                  aria-hidden="true"
                />
              ) : null}
              {headingLabel || '—'}
            </span>
          </div>
          )}
          <div className="fleet-apple-bus-pin__ring">
            <div className="fleet-apple-bus-pin__avatar">
              <FleetVehicleThumb vehicle={vehicle} width={46} height={46} live={false} className="fleet-vehicle-thumb--pin" />
            </div>
            <div
              className="fleet-apple-bus-pin__heading"
              style={{
                transform: `translateX(-50%) rotate(${headingDeg ?? 0}deg)`,
              }}
            />
          </div>
        </div>
      </button>
      {open ? (
        <Popup
          longitude={vehicle.lng}
          latitude={vehicle.lat}
          anchor="bottom"
          offset={36}
          maxWidth={340}
          onClose={closePopup}
          closeOnClick={false}
          className="fleet-live-mapbox-popup"
        >
          <div className="fleet-apple-popup text-sm">
            <FleetLiveVehiclePopupCard vehicle={vehicle} onOpenHistory={onVehicleHistory} />
          </div>
        </Popup>
      ) : null}
    </Marker>
  );
}

function MapboxAnimatedMarkers({ vehicles, onVehicleHistory, onPopupOpenChange }) {
  const compact = vehicles.length > 3;
  return vehicles.map((v) => (
    <BusMarker
      key={v.id}
      vehicle={v}
      compact={compact}
      onVehicleHistory={onVehicleHistory}
      onPopupOpenChange={onPopupOpenChange}
    />
  ));
}

function FitBounds({
  displayVehicles,
  sourceVehicles,
  fitNonce = 0,
  followId = null,
  followPaused = false,
}) {
  const mapRef = useMap();
  const map = mapRef?.getMap?.() || mapRef;
  useLiveFleetFollowCamera({
    map: map?.on ? map : null,
    displayVehicles,
    sourceVehicles,
    followId,
    fitNonce,
    paused: followPaused,
    adapter: MAPBOX_FOLLOW_ADAPTER,
  });
  return null;
}

/** Mapbox GL — Apple light style + ελληνικές ετικέτες. */
export default function FleetLiveMapMapbox({
  vehicles,
  trailVehicles,
  heatmap = [],
  showHeat = false,
  geofenceLayers = null,
  mapAlerts = [],
  sosAlerts = [],
  showGeofence = false,
  showSosPins = true,
  showPlaces = true,
  showTrails = true,
  focusSosAlert = null,
  fitNonce = 0,
  followId = null,
  onVehicleHistory,
  onClearSos = null,
}) {
  const initialViewState = useMemo(() => {
    if (vehicles.length) {
      return {
        longitude: vehicles[0].lng,
        latitude: vehicles[0].lat,
        zoom: resolveFleetFitMaxZoom(vehicles.length),
      };
    }
    if (sosAlerts.length) {
      return { longitude: sosAlerts[0].lng, latitude: sosAlerts[0].lat, zoom: 14 };
    }
    return { longitude: 23.0, latitude: 38.5, zoom: 6.4 };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- initial only

  const display = useAnimatedFleetVehicles(vehicles);
  const [popupVehicleId, setPopupVehicleId] = useState(null);
  const sourceVehicles = useMemo(() => {
    const extra = sosAlerts.map((a, i) => ({ id: `sos-${a.id || i}`, lat: a.lat, lng: a.lng }));
    return [...vehicles, ...extra];
  }, [vehicles, sosAlerts]);
  const displayVehicles = useMemo(() => {
    const extra = sosAlerts.map((a, i) => ({ id: `sos-${a.id || i}`, lat: a.lat, lng: a.lng }));
    return [...display, ...extra];
  }, [display, sosAlerts]);

  // Blue trail only for vehicles with an active excursion (parent may pass a subset).
  const trailSource = trailVehicles ?? vehicles;
  const trails = useFleetVehicleTrails(trailSource, {
    enabled: showTrails,
    maxPoints: 100000,
    minMoveM: 3,
  });

  return (
    <Map
      mapboxAccessToken={MAPBOX_TOKEN}
      initialViewState={initialViewState}
      mapStyle={APPLE_MAPBOX_STYLE}
      style={{ width: '100%', height: '100%' }}
      attributionControl
    >
      <NavigationControl position="bottom-right" showCompass={false} />
      <GreecePlacesMapboxLayer visible={showPlaces} />
      <FitBounds
        displayVehicles={displayVehicles}
        sourceVehicles={sourceVehicles}
        fitNonce={fitNonce}
        followId={followId}
        followPaused={Boolean(popupVehicleId)}
      />
      {focusSosAlert ? <FleetMapFlyToMapbox alert={focusSosAlert} /> : null}
      <FleetGeofenceMapboxLayers layers={geofenceLayers} mapAlerts={mapAlerts} visible={showGeofence} />
      <FleetLiveTrailsMapbox trails={trails} visible={showTrails} />
      <FleetSosPinsMapbox alerts={sosAlerts} visible={showSosPins} onClearSos={onClearSos} />
      <HeatmapDots points={heatmap} visible={showHeat} />
      <MapboxAnimatedMarkers
        vehicles={display}
        onVehicleHistory={onVehicleHistory}
        onPopupOpenChange={setPopupVehicleId}
      />
    </Map>
  );
}
