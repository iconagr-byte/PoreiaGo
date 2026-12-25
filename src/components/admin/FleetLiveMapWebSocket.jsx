import { useEffect, useMemo, useState } from 'react';
import { useFleetTelemetryEgress } from '../../context/FleetTelemetryContext.jsx';
import { isMapboxEnabled } from '../../lib/maps/mapboxConfig.js';
import { useTelemetryAlerts } from '../../hooks/useTelemetryAlerts.js';
import {
  findActiveSosForVehicle,
  mapSosAlertsWithCoords,
} from '../../lib/admin/fleetMapAlerts.js';
import { vehicleShowsLiveTrail } from '../../lib/admin/fleetBusPillLabel.js';
import { resolveFleetGpsSources } from '../../lib/admin/fleetGpsSourceBadge.js';
import { mergeRentalOverlays } from '../../lib/admin/mergeRentalOverlays.js';
import { collapseVehicleListByPlate } from '../../lib/admin/fleetPinDedupe.js';
import { fetchRentalLiveOverlays } from '../../services/fleetRentalApi.js';
import FleetLiveMapLeaflet from './FleetLiveMapLeaflet.jsx';
import FleetLiveMapMapbox from './FleetLiveMapMapbox.jsx';
import FleetEtaPanel from './FleetEtaPanel.jsx';
import FleetVehicleHistoryModal from './FleetVehicleHistoryModal.jsx';
import DriverOfficeChatPanel from './DriverOfficeChatPanel.jsx';
import FleetLiveVehicleCard from './FleetLiveVehicleCard.jsx';
import FleetLiveWaitingState from './FleetLiveWaitingState.jsx';
import '../../styles/fleet-live-map.css';

/** Ζωντανός χάρτης στόλου — Apple light chrome + OSM/Mapbox light tiles. */
export default function FleetLiveMapWebSocket() {
  const { connected, vehicles, tenantId, transport, pollError, lastPollAt, pollIntervalMs } =
    useFleetTelemetryEgress();
  const mapbox = isMapboxEnabled();
  // Side-list click still recenters the map (no separate «Κέντρο στόλου» chip).
  const [fitNonce, setFitNonce] = useState(0);
  const [selectedId, setSelectedId] = useState(null);
  const [historyVehicle, setHistoryVehicle] = useState(null);
  // Place labels + excursion trails stay on — no chrome toggles (they only ate map space).
  const showPlaces = true;
  const showTrails = true;
  const [rentalOverlays, setRentalOverlays] = useState([]);
  const [clock, setClock] = useState(() => new Date());

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const rows = await fetchRentalLiveOverlays();
        if (!cancelled) setRentalOverlays(rows);
      } catch {
        if (!cancelled) setRentalOverlays([]);
      }
    };
    load();
    const timer = setInterval(load, 30_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [tenantId]);

  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const mapVehicles = useMemo(
    () => collapseVehicleListByPlate(mergeRentalOverlays(vehicles, rentalOverlays)),
    [vehicles, rentalOverlays],
  );

  // Blue breadcrumb trail for active bus excursions and active rentals — not idle pins.
  const trailVehicles = useMemo(
    () => mapVehicles.filter((v) => vehicleShowsLiveTrail(v)),
    [mapVehicles],
  );

  // SOS pins always on (χωρίς toggle UI) — κρίσιμο για ασφάλεια.
  const { alerts, clearAlert } = useTelemetryAlerts({ tenantId, limit: 80, enabled: true });
  const sosAlerts = useMemo(() => mapSosAlertsWithCoords(alerts), [alerts]);
  const focusSosAlert = sosAlerts[0] ?? null;
  const historySos = useMemo(
    () => findActiveSosForVehicle(sosAlerts, historyVehicle),
    [sosAlerts, historyVehicle],
  );

  const center = useMemo(() => {
    if (mapVehicles.length) return [mapVehicles[0].lat, mapVehicles[0].lng];
    return [38.5, 23.0];
  }, [mapVehicles]);

  const selected = useMemo(
    () => mapVehicles.find((v) => v.id === selectedId) || mapVehicles[0] || null,
    [mapVehicles, selectedId],
  );

  const rentalLiveCount = useMemo(
    () => mapVehicles.filter((v) => v.is_rental).length,
    [mapVehicles],
  );

  const dualGpsCount = useMemo(
    () => mapVehicles.filter((v) => resolveFleetGpsSources(v).length > 1).length,
    [mapVehicles],
  );

  const movingCount = useMemo(
    () => mapVehicles.filter((v) => Number(v.speed ?? v.speed_kmh) >= 8).length,
    [mapVehicles],
  );

  const avgSpeed = useMemo(() => {
    if (!mapVehicles.length) return 0;
    const sum = mapVehicles.reduce(
      (acc, v) => acc + (Number(v.speed ?? v.speed_kmh) || 0),
      0,
    );
    return Math.round(sum / mapVehicles.length);
  }, [mapVehicles]);

  const pollSec = Math.max(1, Math.round((pollIntervalMs || 1000) / 1000));

  return (
    <div className="fleet-apple-shell space-y-4">
      <div className="min-w-0">
        <h2 className="fleet-apple-title">Ζωντανός χάρτης</h2>
        <p className="fleet-apple-subtitle">
          {mapVehicles.length} ενεργά · {connected ? 'ζωντανά' : 'εκτός'}
          {rentalLiveCount ? ` · ${rentalLiveCount} ενοικιάσεις` : ''}
          {transport === 'poll' ? ` · ενημέρωση ${pollSec}s` : ' · realtime feed'}
          {sosAlerts.length ? ` · SOS ${sosAlerts.length}` : ''}
        </p>
      </div>

      {pollError ? <p className="fleet-apple-banner is-error">{pollError}</p> : null}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-3">
        <div className="fleet-apple-map-frame">
          {mapbox ? (
            <FleetLiveMapMapbox
              vehicles={mapVehicles}
              trailVehicles={trailVehicles}
              heatmap={[]}
              showHeat={false}
              geofenceLayers={null}
              mapAlerts={[]}
              sosAlerts={sosAlerts}
              showGeofence={false}
              showSosPins
              showPlaces={showPlaces}
              showTrails={showTrails}
              focusSosAlert={focusSosAlert}
              fitNonce={fitNonce}
              followId={selectedId}
              onVehicleHistory={setHistoryVehicle}
              onClearSos={clearAlert}
            />
          ) : (
            <FleetLiveMapLeaflet
              vehicles={mapVehicles}
              trailVehicles={trailVehicles}
              center={center}
              heatmap={[]}
              showHeat={false}
              geofenceLayers={null}
              mapAlerts={[]}
              sosAlerts={sosAlerts}
              showGeofence={false}
              showSosPins
              showPlaces={showPlaces}
              showTrails={showTrails}
              focusSosAlert={focusSosAlert}
              fitNonce={fitNonce}
              followId={selectedId}
              onVehicleHistory={setHistoryVehicle}
              onClearSos={clearAlert}
            />
          )}
        </div>

        <div className="space-y-3">
          <div className="fleet-apple-side-card fleet-console-card">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="fleet-console-card__title">Κατάσταση στόλου</h3>
              <span className="text-[11px] text-[var(--fleet-secondary)] tabular-nums">
                {clock.toLocaleTimeString('el-GR')}
              </span>
            </div>
            <div className="fleet-stat-grid">
              <div className="fleet-stat">
                <p className="fleet-stat__label">
                  <span className="material-symbols-outlined fleet-stat__icon">directions_car</span>
                  Ενεργά
                </p>
                <p className="fleet-stat__value">{mapVehicles.length}</p>
                <p className="fleet-stat__hint">{movingCount} σε κίνηση</p>
              </div>
              <div className="fleet-stat">
                <p className="fleet-stat__label">
                  <span className="material-symbols-outlined fleet-stat__icon">speed</span>
                  Μέση ταχύτητα
                </p>
                <p className="fleet-stat__value">{avgSpeed}</p>
                <p className="fleet-stat__hint">km/h στόλου</p>
              </div>
              <div className={`fleet-stat ${connected ? 'is-live' : ''}`}>
                <p className="fleet-stat__label">
                  <span className="material-symbols-outlined fleet-stat__icon">sensors</span>
                  Feed
                </p>
                <p className="fleet-stat__value">
                  {connected ? (
                    <>
                      <span className="fleet-stat__live-dot" aria-hidden="true" />
                      ON
                    </>
                  ) : (
                    '—'
                  )}
                </p>
                <p className="fleet-stat__hint">
                  {transport === 'poll' ? `poll ${pollSec}s` : 'websocket'}
                </p>
              </div>
              <div className="fleet-stat">
                <p className="fleet-stat__label">
                  <span className="material-symbols-outlined fleet-stat__icon">cell_tower</span>
                  Dual GPS
                </p>
                <p className="fleet-stat__value">{dualGpsCount}</p>
                <p className="fleet-stat__hint">
                  {sosAlerts.length ? `SOS ${sosAlerts.length}` : 'χωρίς SOS'}
                </p>
              </div>
            </div>
          </div>

          <div className="fleet-apple-side-card fleet-console-card">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="fleet-console-card__title">Ενεργά οχήματα</h3>
              {lastPollAt ? (
                <span className="text-[11px] text-[var(--fleet-secondary)]">
                  {lastPollAt.toLocaleTimeString('el-GR')}
                </span>
              ) : null}
            </div>
            <p className="mb-3 text-[11px] text-[var(--fleet-secondary)]">
              Κλικ = εστίαση · διπλό κλικ = ιστορικό &amp; check-in
            </p>
            {mapVehicles.length ? (
              <ul className="max-h-[min(46vh,460px)] space-y-2 overflow-y-auto pr-1">
                {mapVehicles.map((v) => {
                  const active = (selected?.id || selectedId) === v.id;
                  return (
                    <li key={v.id}>
                      <FleetLiveVehicleCard
                        vehicle={v}
                        active={active}
                        onSelect={() => {
                          setSelectedId(v.id);
                          setFitNonce((n) => n + 1);
                        }}
                        onOpenHistory={() => setHistoryVehicle(v)}
                      />
                    </li>
                  );
                })}
              </ul>
            ) : (
              <FleetLiveWaitingState />
            )}
          </div>

          <div className="fleet-apple-side-card fleet-console-card fleet-console-card--chat">
            <DriverOfficeChatPanel
              compact
              emptyCompact
              driverId={
                selected?.driver_id ||
                selected?.app_driver_id ||
                selected?.driverId ||
                selected?.appDriverId ||
                null
              }
              driverName={selected?.driver_name || selected?.driverName}
              tripId={selected?.trip_id ?? selected?.tripId ?? null}
            />
          </div>

          <div className="fleet-apple-side-card fleet-console-card">
            <FleetEtaPanel activeTripCount={mapVehicles.length} />
          </div>
        </div>
      </div>

      <FleetVehicleHistoryModal
        open={Boolean(historyVehicle)}
        vehicle={historyVehicle}
        onClose={() => setHistoryVehicle(null)}
        activeSos={historySos}
        onClearSos={clearAlert}
      />
    </div>
  );
}
