import { useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Circle, ZoomControl, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import '../../styles/fleet-live-map.css';
import { useAnimatedFleetVehicles } from '../../hooks/useAnimatedFleetVehicles.js';
import { useLiveFleetFollowCamera } from '../../hooks/useLiveFleetFollowCamera.js';
import { useFleetVehicleTrails } from '../../hooks/useFleetVehicleTrails.js';
import FleetHeatmapLayer from './FleetHeatmapLayer.jsx';
import FleetLiveVehiclePopupCard from './FleetLiveVehiclePopupCard.jsx';
import {
  fleetPinTelemetryHudHtml,
  formatSpeedKmh,
  resolveGpsAccuracyM,
} from '../../lib/admin/fleetVehicleDetails.js';
import { fleetVehicleThumbHtml } from '../../lib/admin/fleetVehicleThumbHtml.js';
import {
  formatFleetBusPillLabel,
  formatFleetExcursionBadge,
} from '../../lib/admin/fleetBusPillLabel.js';
import {
  fleetGpsSourceBadgeHtml,
  resolveFleetGpsSources,
} from '../../lib/admin/fleetGpsSourceBadge.js';
import FleetGeofenceLayers from './FleetGeofenceLayers.jsx';
import FleetSosPins from './FleetSosPins.jsx';
import FleetMapFlyTo from './FleetMapFlyTo.jsx';
import FleetLiveTrailsLeaflet from './FleetLiveTrailsLeaflet.jsx';
import GreecePlacesLeafletLayer from './GreecePlacesLeafletLayer.jsx';
import { APPLE_LEAFLET_TILES } from '../../lib/maps/appleMapTheme.js';
import { boundsBoxFromLeaflet } from '../../lib/admin/fleetMapFollow.js';

const LEAFLET_FOLLOW_ADAPTER = {
  getMapCenter: (map) => {
    const c = map.getCenter();
    return { lat: c.lat, lng: c.lng };
  },
  getBoundsBox: (map) => boundsBoxFromLeaflet(map.getBounds()),
  getZoom: (map) => map.getZoom(),
  jumpTo: (map, lat, lng) => {
    map.setView([lat, lng], map.getZoom(), { animate: false });
  },
  flyToOne: (map, lat, lng, zoom) => {
    map.setView([lat, lng], zoom, { animate: true });
  },
  fitMany: (map, pts, { pad, maxZoom, durationMs }) => {
    const bounds = L.latLngBounds(pts.map((v) => [v.lat, v.lng]));
    map.fitBounds(bounds, {
      padding: [pad, pad],
      maxZoom,
      animate: true,
      duration: (durationMs || 700) / 1000,
    });
  },
};

function escapeAttr(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Avoid recreating L.divIcon every animation frame (reloads the photo). */
const BUS_ICON_CACHE = new Map();
const BUS_ICON_CACHE_MAX = 80;

const busIcon = (vehicle, { compact = false } = {}) => {
  // Fine steps so Waze-smooth heading does not jump in 15° chunks.
  const headingRaw = Number.isFinite(Number(vehicle?.heading)) ? Number(vehicle.heading) : 0;
  const heading = Math.round(headingRaw / 3) * 3;
  const speed = formatSpeedKmh(vehicle);
  const moving = speed >= 8;
  const thumb = fleetVehicleThumbHtml(vehicle, { escapeAttr, size: 52 });
  const label = formatFleetBusPillLabel(vehicle);
  const excursion = compact ? '' : formatFleetExcursionBadge(vehicle);
  const gpsBadge = compact ? { html: '', heightBoost: false, dual: false } : fleetGpsSourceBadgeHtml(vehicle, { escapeAttr });
  const gpsKey = resolveFleetGpsSources(vehicle).join('+');
  const key = `${vehicle?.id || ''}|${thumb}|${heading}|${speed}|${label}|${excursion}|${gpsKey}|${compact ? 1 : 0}|${moving ? 1 : 0}`;
  const cached = BUS_ICON_CACHE.get(key);
  if (cached) return cached;

  const excursionHtml = excursion
    ? `<div class="fleet-apple-bus-excursion">${escapeAttr(excursion)}</div>`
    : '';
  const hudHtml = compact ? '' : fleetPinTelemetryHudHtml(vehicle, { escapeAttr });
  const tall = Boolean(excursion || gpsBadge.heightBoost);
  // HUD (~34px) sits between plate pill and avatar — bump Leaflet hit box.
  const iconH = compact ? 86 : tall ? (gpsBadge.dual ? 156 : 148) : 110;
  const anchorY = compact ? 58 : tall ? (gpsBadge.dual ? 120 : 112) : 74;
  const icon = L.divIcon({
    className: 'fleet-bus-marker-ws',
    html: `<div class="fleet-apple-bus-pin${moving ? ' is-moving' : ''}${compact ? ' is-compact' : ''}">
      ${gpsBadge.html}
      ${excursionHtml}
      <div class="fleet-apple-bus-pill fleet-apple-bus-pill--above">${escapeAttr(label)}</div>
      ${hudHtml}
      <div class="fleet-apple-bus-pin__ring">
        <div class="fleet-apple-bus-pin__avatar">${thumb}</div>
        <div class="fleet-apple-bus-pin__heading" style="transform:translateX(-50%) rotate(${heading}deg)"></div>
      </div>
    </div>`,
    iconSize: [52, iconH],
    iconAnchor: [26, anchorY],
  });
  BUS_ICON_CACHE.set(key, icon);
  if (BUS_ICON_CACHE.size > BUS_ICON_CACHE_MAX) {
    const first = BUS_ICON_CACHE.keys().next().value;
    BUS_ICON_CACHE.delete(first);
  }
  return icon;
};

function LiveVehiclePopup({ vehicle, onVehicleHistory }) {
  const popupRef = useRef(null);

  useEffect(() => {
    const refresh = () => {
      try {
        popupRef.current?.update?.();
      } catch {
        /* ignore */
      }
    };
    window.addEventListener('fleet-live-popup-resize', refresh);
    return () => window.removeEventListener('fleet-live-popup-resize', refresh);
  }, []);

  return (
    <Popup
      ref={popupRef}
      className="fleet-live-leaflet-popup"
      maxWidth={320}
      minWidth={260}
      // null / omitted still lets Leaflet clamp — use a huge ceiling + CSS overflow:visible
      maxHeight={10000}
      autoPan
      keepInView
      autoPanPadding={[40, 48]}
      autoPanPaddingTopLeft={[40, 64]}
      autoPanPaddingBottomRight={[40, 40]}
    >
      <div className="fleet-apple-popup">
        <FleetLiveVehiclePopupCard vehicle={vehicle} onOpenHistory={onVehicleHistory} />
      </div>
    </Popup>
  );
}

function LeafletAnimatedMarkers({ vehicles, onVehicleHistory, onPopupOpenChange }) {
  const compact = vehicles.length > 3;
  return vehicles.flatMap((v) => {
    const accuracy = resolveGpsAccuracyM(v);
    const radiusM = accuracy ? Math.min(80, Math.max(3, accuracy.meters)) : null;
    const layers = [];
    if (radiusM != null) {
      layers.push(
        <Circle
          key={`acc-${v.id}`}
          center={[v.lat, v.lng]}
          radius={radiusM}
          pathOptions={{
            color: '#0071e3',
            weight: 1.2,
            opacity: 0.55,
            fillColor: '#0071e3',
            fillOpacity: 0.1,
            interactive: false,
          }}
        />,
      );
    }
    layers.push(
      <Marker
        key={v.id}
        position={[v.lat, v.lng]}
        icon={busIcon(v, { compact })}
        eventHandlers={{
          dblclick: (e) => {
            e.originalEvent?.preventDefault?.();
            e.originalEvent?.stopPropagation?.();
            onVehicleHistory?.(v);
          },
          popupopen: () => onPopupOpenChange?.(v.id),
          popupclose: () => onPopupOpenChange?.(null),
        }}
      >
        <LiveVehiclePopup vehicle={v} onVehicleHistory={onVehicleHistory} />
      </Marker>,
    );
    return layers;
  });
}

/** Fit on pin-set / «Κέντρο στόλου»; RAF-lock the tracked pin to map center. */
function FitBounds({
  displayVehicles,
  sourceVehicles,
  fitNonce = 0,
  followId = null,
  followPaused = false,
}) {
  const map = useMap();
  useLiveFleetFollowCamera({
    map,
    displayVehicles,
    sourceVehicles,
    followId,
    fitNonce,
    paused: followPaused,
    adapter: LEAFLET_FOLLOW_ADAPTER,
  });
  return null;
}

/** Leaflet fallback — OSM light basemap + ελληνικές ετικέτες. */
export default function FleetLiveMapLeaflet({
  vehicles,
  trailVehicles,
  center,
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
  const display = useAnimatedFleetVehicles(vehicles);
  const [popupVehicleId, setPopupVehicleId] = useState(null);
  const sourcePoints = useMemo(() => {
    const pts = vehicles.map((v) => ({ ...v, id: v.id || v.vehicle_id }));
    sosAlerts.forEach((a, i) => pts.push({ id: `sos-${a.id || i}`, lat: a.lat, lng: a.lng }));
    return pts;
  }, [vehicles, sosAlerts]);
  const displayPoints = useMemo(() => {
    const pts = display.map((v) => ({ ...v, id: v.id || v.vehicle_id }));
    sosAlerts.forEach((a, i) => pts.push({ id: `sos-${a.id || i}`, lat: a.lat, lng: a.lng }));
    return pts;
  }, [display, sosAlerts]);

  // Blue trail only for vehicles with an active excursion (parent may pass a subset).
  const trailSource = trailVehicles ?? vehicles;
  const trails = useFleetVehicleTrails(trailSource, {
    enabled: showTrails,
    maxPoints: 100000,
    minMoveM: 3,
  });

  const tiles = APPLE_LEAFLET_TILES;

  return (
    <MapContainer
      center={center}
      zoom={6.4}
      className="h-full w-full"
      scrollWheelZoom
      zoomControl={false}
    >
      <TileLayer
        attribution={tiles.attribution}
        url={tiles.url}
        {...(tiles.subdomains ? { subdomains: tiles.subdomains } : {})}
        maxZoom={tiles.maxZoom}
      />
      <ZoomControl position="bottomright" />
      <GreecePlacesLeafletLayer visible={showPlaces} />
      <FitBounds
        displayVehicles={displayPoints}
        sourceVehicles={sourcePoints}
        fitNonce={fitNonce}
        followId={followId}
        followPaused={Boolean(popupVehicleId)}
      />
      {focusSosAlert ? <FleetMapFlyTo alert={focusSosAlert} /> : null}
      <FleetGeofenceLayers layers={geofenceLayers} mapAlerts={mapAlerts} visible={showGeofence} />
      <FleetLiveTrailsLeaflet trails={trails} visible={showTrails} />
      <FleetSosPins alerts={sosAlerts} visible={showSosPins} onClearSos={onClearSos} />
      <FleetHeatmapLayer points={heatmap} visible={showHeat} />
      <LeafletAnimatedMarkers
        vehicles={display}
        onVehicleHistory={onVehicleHistory}
        onPopupOpenChange={setPopupVehicleId}
      />
    </MapContainer>
  );
}
