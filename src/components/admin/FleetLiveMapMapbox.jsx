import { useEffect, useMemo, useRef, useState } from 'react';
import Map, { Marker, Popup, NavigationControl, useMap } from 'react-map-gl/mapbox';
import { LngLatBounds } from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import '../../styles/fleet-live-map.css';
import { MAPBOX_TOKEN } from '../../lib/maps/mapboxConfig.js';
import { FLEET_TECH_MAPBOX_STYLE } from '../../lib/maps/appleMapTheme.js';
import { useAnimatedFleetVehicles } from '../../hooks/useAnimatedFleetVehicles.js';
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
  resolveFleetMarkerImage,
  resolveVehicleHeadingDeg,
} from '../../lib/admin/fleetVehicleDetails.js';
import {
  formatFleetBusPillLabel,
  formatFleetExcursionBadge,
} from '../../lib/admin/fleetBusPillLabel.js';
import {
  formatFleetGpsSourceChipLabel,
  resolveFleetGpsSources,
} from '../../lib/admin/fleetGpsSourceBadge.js';
import { resolveSiteAssetUrl } from '../../services/siteAppearanceApi.js';
import { resolveFleetFitMaxZoom, resolveFleetFitPadding } from '../../lib/admin/fleetMapFit.js';
import {
  boundsBoxFromMapbox,
  haversineMeters,
  lngLatInPaddedBounds,
  pickFollowTarget,
  shouldPanToFollowTarget,
} from '../../lib/admin/fleetMapFollow.js';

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

function BusMarker({ vehicle, onVehicleHistory }) {
  const [open, setOpen] = useState(false);
  const img = resolveSiteAssetUrl(resolveFleetMarkerImage(vehicle));
  const pillLabel = formatFleetBusPillLabel(vehicle);
  const excursion = formatFleetExcursionBadge(vehicle);
  const gpsSources = resolveFleetGpsSources(vehicle);
  const speed = formatSpeedKmh(vehicle);
  const headingLabel = formatHeadingLabel(vehicle);
  const headingDeg = resolveVehicleHeadingDeg(vehicle);
  const openHistory = (e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    onVehicleHistory?.(vehicle);
  };
  return (
    <Marker longitude={vehicle.lng} latitude={vehicle.lat} anchor="center" onClick={() => setOpen(true)}>
      <button
        type="button"
        className="relative cursor-pointer border-0 bg-transparent p-0"
        onClick={() => setOpen(true)}
        onDoubleClick={openHistory}
      >
        <div className="fleet-apple-bus-pin">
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
          <div className="fleet-apple-bus-pin__ring">
            <div className="fleet-apple-bus-pin__avatar">
              <img src={img} alt="" decoding="async" width={40} height={40} />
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
          anchor="top"
          offset={28}
          onClose={() => setOpen(false)}
          closeOnClick={false}
        >
          <div className="fleet-apple-popup text-sm">
            <FleetLiveVehiclePopupCard vehicle={vehicle} onOpenHistory={onVehicleHistory} />
          </div>
        </Popup>
      ) : null}
    </Marker>
  );
}

function MapboxAnimatedMarkers({ vehicles, onVehicleHistory }) {
  const display = useAnimatedFleetVehicles(vehicles);
  return display.map((v) => (
    <BusMarker key={v.id} vehicle={v} onVehicleHistory={onVehicleHistory} />
  ));
}

function FitBounds({ vehicles, fitNonce = 0, followId = null }) {
  const map = useMap();
  const fittedIdsRef = useRef('');
  const programmaticRef = useRef(false);
  const draggingRef = useRef(false);
  const lastNonceRef = useRef(fitNonce);
  const [recapture, setRecapture] = useState(0);

  useEffect(() => {
    const mapInstance = map?.getMap?.() || map;
    if (!mapInstance?.on) return undefined;
    const onDragStart = () => {
      if (programmaticRef.current) return;
      draggingRef.current = true;
    };
    const onDragEnd = () => {
      draggingRef.current = false;
      setRecapture((n) => n + 1);
    };
    const onMoveEnd = () => {
      programmaticRef.current = false;
    };
    mapInstance.on('dragstart', onDragStart);
    mapInstance.on('dragend', onDragEnd);
    mapInstance.on('moveend', onMoveEnd);
    return () => {
      mapInstance.off('dragstart', onDragStart);
      mapInstance.off('dragend', onDragEnd);
      mapInstance.off('moveend', onMoveEnd);
    };
  }, [map]);

  useEffect(() => {
    const mapInstance = map?.getMap?.() || map;
    if (!mapInstance || !vehicles?.length) return;
    const pts = vehicles.filter(
      (v) => Number.isFinite(Number(v.lng)) && Number.isFinite(Number(v.lat)),
    );
    if (!pts.length) return;
    const ids = pts
      .map((v) => v.id || v.vehicle_id || `${v.lat},${v.lng}`)
      .sort()
      .join('|');
    const force = fitNonce !== lastNonceRef.current;
    const pinSetChanged = ids !== fittedIdsRef.current;
    if (force || pinSetChanged) {
      lastNonceRef.current = fitNonce;
      fittedIdsRef.current = ids;
      const count = pts.length;
      const maxZoom = resolveFleetFitMaxZoom(count);
      const pad = resolveFleetFitPadding(count);
      programmaticRef.current = true;
      if (count === 1) {
        mapInstance.flyTo({
          center: [pts[0].lng, pts[0].lat],
          zoom: maxZoom,
          duration: 700,
        });
        return;
      }
      const bounds = new LngLatBounds();
      pts.forEach((v) => bounds.extend([v.lng, v.lat]));
      if (bounds.isEmpty()) return;
      mapInstance.fitBounds(bounds, { padding: pad, maxZoom, duration: 700 });
      return;
    }

    const follow = pickFollowTarget(
      pts.filter((v) => !String(v.id || '').startsWith('sos-')),
      followId,
    );
    if (follow) {
      const center = mapInstance.getCenter?.();
      const cLng = center?.lng ?? center?.lon;
      const cLat = center?.lat;
      const dist = haversineMeters(cLat, cLng, follow.lat, follow.lng);
      const pinInView = lngLatInPaddedBounds(
        follow.lng,
        follow.lat,
        boundsBoxFromMapbox(mapInstance.getBounds?.()),
        0.1,
      );
      if (
        !shouldPanToFollowTarget({
          speedKmh: follow.speed ?? follow.speed_kmh,
          distanceFromCenterM: dist,
          pinInView,
          dragging: draggingRef.current,
        })
      ) {
        return;
      }
      programmaticRef.current = true;
      mapInstance.easeTo({
        center: [follow.lng, follow.lat],
        duration: 700,
        essential: true,
      });
      return;
    }

    if (draggingRef.current) return;
    const box = boundsBoxFromMapbox(mapInstance.getBounds?.());
    const left = pts.some((p) => !lngLatInPaddedBounds(p.lng, p.lat, box, 0.1));
    if (!left) return;
    const pad = resolveFleetFitPadding(pts.length);
    const bounds = new LngLatBounds();
    pts.forEach((v) => bounds.extend([v.lng, v.lat]));
    if (bounds.isEmpty()) return;
    programmaticRef.current = true;
    mapInstance.fitBounds(bounds, {
      padding: pad,
      maxZoom: mapInstance.getZoom?.(),
      duration: 600,
    });
  }, [vehicles, map, fitNonce, followId, recapture]);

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

  const fitVehicles = useMemo(() => {
    const extra = sosAlerts.map((a, i) => ({ id: `sos-${a.id || i}`, lat: a.lat, lng: a.lng }));
    return [...vehicles, ...extra];
  }, [vehicles, sosAlerts]);

  // Blue trail only for vehicles with an active excursion (parent may pass a subset).
  const trailSource = trailVehicles ?? vehicles;
  const trails = useFleetVehicleTrails(trailSource, {
    enabled: showTrails,
    maxPoints: 3000,
    minMoveM: 3,
  });

  return (
    <Map
      mapboxAccessToken={MAPBOX_TOKEN}
      initialViewState={initialViewState}
      mapStyle={FLEET_TECH_MAPBOX_STYLE}
      style={{ width: '100%', height: '100%' }}
      attributionControl
    >
      <NavigationControl position="bottom-right" showCompass={false} />
      <GreecePlacesMapboxLayer visible={showPlaces} />
      <FitBounds vehicles={fitVehicles} fitNonce={fitNonce} followId={followId} />
      {focusSosAlert ? <FleetMapFlyToMapbox alert={focusSosAlert} /> : null}
      <FleetGeofenceMapboxLayers layers={geofenceLayers} mapAlerts={mapAlerts} visible={showGeofence} />
      <FleetLiveTrailsMapbox trails={trails} visible={showTrails} />
      <FleetSosPinsMapbox alerts={sosAlerts} visible={showSosPins} onClearSos={onClearSos} />
      <HeatmapDots points={heatmap} visible={showHeat} />
      <MapboxAnimatedMarkers vehicles={vehicles} onVehicleHistory={onVehicleHistory} />
    </Map>
  );
}
