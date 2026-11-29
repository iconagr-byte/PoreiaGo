import { useEffect, useMemo, useState } from 'react';
import { useFleetTelemetryEgress } from '../../context/FleetTelemetryContext.jsx';
import { isMapboxEnabled } from '../../lib/maps/mapboxConfig.js';
import { useTelemetryAlerts } from '../../hooks/useTelemetryAlerts.js';
import {
  findActiveSosForVehicle,
  mapSosAlertsWithCoords,
} from '../../lib/admin/fleetMapAlerts.js';
import {
  fleetTelemetryIndicators,
  formatBoardingLabel,
  formatHeadingLabel,
  formatSpeedKmh,
  formatUpdatedAgo,
  resolveFleetMarkerImage,
} from '../../lib/admin/fleetVehicleDetails.js';
import {
  resolveVehicleTripTitle,
  vehicleHasActiveExcursion,
} from '../../lib/admin/fleetBusPillLabel.js';
import {
  formatFleetGpsSourceChipLabel,
  resolveFleetGpsSources,
} from '../../lib/admin/fleetGpsSourceBadge.js';
import { mergeRentalOverlays } from '../../lib/admin/mergeRentalOverlays.js';
import { collapseVehicleListByPlate } from '../../lib/admin/fleetPinDedupe.js';
import { resolveSiteAssetUrl } from '../../services/siteAppearanceApi.js';
import { fetchRentalLiveOverlays } from '../../services/fleetRentalApi.js';
import FleetLiveMapLeaflet from './FleetLiveMapLeaflet.jsx';
import FleetLiveMapMapbox from './FleetLiveMapMapbox.jsx';
import FleetEtaPanel from './FleetEtaPanel.jsx';
import FleetVehicleHistoryModal from './FleetVehicleHistoryModal.jsx';
import DriverOfficeChatPanel from './DriverOfficeChatPanel.jsx';
import '../../styles/fleet-live-map.css';

/** Ζωντανός χάρτης στόλου — high-tech dark basemap + ops HUD. */
export default function FleetLiveMapWebSocket() {
  const { connected, vehicles, tenantId, transport, pollError, lastPollAt, pollIntervalMs } =
    useFleetTelemetryEgress();
  const mapbox = isMapboxEnabled();
  const [fitNonce, setFitNonce] = useState(0);
  const [selectedId, setSelectedId] = useState(null);
  const [historyVehicle, setHistoryVehicle] = useState(null);
  const [showPlaces, setShowPlaces] = useState(true);
  const [showTrails, setShowTrails] = useState(true);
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

  // Blue breadcrumb trail only while an excursion is active — not idle Teltonika pins.
  const trailVehicles = useMemo(
    () => mapVehicles.filter((v) => vehicleHasActiveExcursion(v)),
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
    () => mapVehicles.filter((v) => Number(v.speed ?? v.speed_kmh) >= 3).length,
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
    <div className="fleet-apple-shell fleet-apple-shell--tech space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="fleet-apple-title">Ζωντανός χάρτης</h2>
          <p className="fleet-apple-subtitle">
            {mapVehicles.length} ενεργά · {connected ? 'ζωντανά' : 'εκτός'}
            {rentalLiveCount ? ` · ${rentalLiveCount} ενοικιάσεις` : ''}
            {transport === 'poll' ? ` · ενημέρωση ${pollSec}s` : ' · realtime feed'}
            {sosAlerts.length ? ` · SOS ${sosAlerts.length}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPlaces((v) => !v)}
            className={`fleet-apple-chip ${showPlaces ? 'is-on' : ''}`}
            aria-pressed={showPlaces}
          >
            <span className="material-symbols-outlined text-[16px]">location_city</span>
            Ονόματα τόπων
          </button>
          <button
            type="button"
            onClick={() => setShowTrails((v) => !v)}
            className={`fleet-apple-chip ${showTrails ? 'is-on' : ''}`}
            aria-pressed={showTrails}
            title={
              trailVehicles.length
                ? `Μπλε πορεία μόνο σε ενεργές εκδρομές (${trailVehicles.length})`
                : 'Μπλε πορεία μόνο όταν υπάρχει ενεργή εκδρομή'
            }
          >
            <span className="material-symbols-outlined text-[16px]">route</span>
            Πλήρης πορεία
          </button>
          <button
            type="button"
            onClick={() => setFitNonce((n) => n + 1)}
            className="fleet-apple-chip"
          >
            <span className="material-symbols-outlined text-[16px]">center_focus_strong</span>
            Κέντρο στόλου
          </button>
          <span className={`fleet-apple-chip ${connected ? 'is-live' : 'is-warn'}`}>
            <span className="material-symbols-outlined text-[14px]">sensors</span>
            {connected ? 'Ζωντανά' : '…'}
          </span>
        </div>
      </div>

      {pollError ? <p className="fleet-apple-banner is-error">{pollError}</p> : null}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] gap-3">
        <div className="fleet-apple-map-frame fleet-apple-map-frame--tech">
          <div className="fleet-map-hud fleet-map-hud--top" aria-hidden>
            <span className={`fleet-map-hud__chip ${connected ? 'is-live' : ''}`}>
              <span className="material-symbols-outlined">sensors</span>
              {connected ? 'LIVE FEED' : 'OFFLINE'}
            </span>
            <span className="fleet-map-hud__chip">
              <span className="material-symbols-outlined">schedule</span>
              <strong>{clock.toLocaleTimeString('el-GR')}</strong>
            </span>
            <span className="fleet-map-hud__chip">
              <span className="material-symbols-outlined">directions_bus</span>
              <strong>{mapVehicles.length}</strong> ενεργά
            </span>
            <span className="fleet-map-hud__chip">
              <span className="material-symbols-outlined">speed</span>
              <strong>{movingCount}</strong> σε κίνηση · μέση {avgSpeed} km/h
            </span>
          </div>
          <div className="fleet-map-hud fleet-map-hud--bottom" aria-hidden>
            <span className="fleet-map-hud__chip">
              <span className="material-symbols-outlined">cell_tower</span>
              {transport === 'poll' ? `POLL ${pollSec}s` : 'WS'}
              {lastPollAt
                ? ` · ${lastPollAt.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
                : ''}
            </span>
            {selected ? (
              <span className="fleet-map-hud__chip">
                <span className="material-symbols-outlined">my_location</span>
                <span className="fleet-map-hud__meta">
                  {(selected.bus_plate || selected.driver_name || 'Όχημα').toString()} ·{' '}
                  {formatSpeedKmh(selected)} km/h
                  {formatHeadingLabel(selected) ? ` · ${formatHeadingLabel(selected)}` : ''} ·{' '}
                  {Number(selected.lat).toFixed(5)}, {Number(selected.lng).toFixed(5)}
                </span>
              </span>
            ) : (
              <span className="fleet-map-hud__chip">
                <span className="material-symbols-outlined">explore</span>
                <span className="fleet-map-hud__meta">Επίλεξε όχημα για live telemetry</span>
              </span>
            )}
            {dualGpsCount ? (
              <span className="fleet-map-hud__chip">
                <span className="material-symbols-outlined">gps_fixed</span>
                Dual GPS {dualGpsCount}
              </span>
            ) : null}
            {sosAlerts.length ? (
              <span className="fleet-map-hud__chip">
                <span className="material-symbols-outlined" style={{ color: '#fb7185' }}>
                  emergency
                </span>
                SOS {sosAlerts.length}
              </span>
            ) : null}
          </div>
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
          <div className="fleet-apple-side-card">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold tracking-tight">Ops status</h3>
              <span className="text-[11px] text-[var(--fleet-secondary)] tabular-nums">
                {clock.toLocaleTimeString('el-GR')}
              </span>
            </div>
            <div className="fleet-tech-stat-grid">
              <div className="fleet-tech-stat">
                <p className="fleet-tech-stat__label">Ενεργά</p>
                <p className="fleet-tech-stat__value">{mapVehicles.length}</p>
                <p className="fleet-tech-stat__hint">{movingCount} σε κίνηση</p>
              </div>
              <div className="fleet-tech-stat">
                <p className="fleet-tech-stat__label">Μέση ταχύτητα</p>
                <p className="fleet-tech-stat__value">{avgSpeed}</p>
                <p className="fleet-tech-stat__hint">km/h στόλου</p>
              </div>
              <div className="fleet-tech-stat">
                <p className="fleet-tech-stat__label">Feed</p>
                <p className="fleet-tech-stat__value">{connected ? 'ON' : '—'}</p>
                <p className="fleet-tech-stat__hint">
                  {transport === 'poll' ? `poll ${pollSec}s` : 'websocket'}
                </p>
              </div>
              <div className="fleet-tech-stat">
                <p className="fleet-tech-stat__label">Dual GPS</p>
                <p className="fleet-tech-stat__value">{dualGpsCount}</p>
                <p className="fleet-tech-stat__hint">
                  {sosAlerts.length ? `SOS ${sosAlerts.length}` : 'χωρίς SOS'}
                </p>
              </div>
            </div>
          </div>

          <div className="fleet-apple-side-card">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold tracking-tight">Ενεργά οχήματα</h3>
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
              <ul className="max-h-[min(42vh,420px)] space-y-2 overflow-y-auto pr-1">
                {mapVehicles.map((v) => {
                  const img = resolveSiteAssetUrl(resolveFleetMarkerImage(v));
                  const active = (selected?.id || selectedId) === v.id;
                  const indicators = fleetTelemetryIndicators(v);
                  const gpsSources = resolveFleetGpsSources(v);
                  return (
                    <li key={v.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(v.id);
                          setFitNonce((n) => n + 1);
                        }}
                        onDoubleClick={() => setHistoryVehicle(v)}
                        title="Διπλό κλικ: ιστορικό διαδρομής"
                        className={`fleet-apple-vehicle-btn ${active ? 'is-active' : ''}`}
                      >
                        <div className="flex items-center gap-3">
                          <img
                            src={img}
                            alt=""
                            width={48}
                            height={48}
                            decoding="async"
                            loading="lazy"
                            className="h-12 w-12 rounded-[14px] object-cover ring-2 ring-white/20 shadow bg-slate-800"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-bold tracking-tight">
                              {v.is_rental
                                ? v.trip_title ||
                                  (v.bus_plate
                                    ? `Ενοικίαση · ${v.bus_plate}`
                                    : 'Ενοικίαση · όχημα')
                                : v.driver_name}
                            </div>
                            <div className="truncate text-xs text-[var(--fleet-secondary)]">
                              {(() => {
                                const trip = resolveVehicleTripTitle(v);
                                return trip
                                  ? `${v.bus_plate} · ${trip}`
                                  : `${v.bus_plate} · δρομολόγιο #${v.trip_id ?? '—'}`;
                              })()}
                            </div>
                            <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-[var(--fleet-secondary)]">
                              <span>
                                {Number(v.lat).toFixed(4)}, {Number(v.lng).toFixed(4)}
                              </span>
                              <span>{formatUpdatedAgo(v.timestamp) || '—'}</span>
                              {formatBoardingLabel(v) ? <span>{formatBoardingLabel(v)}</span> : null}
                            </div>
                            <div className="fleet-apple-telemetry-chips">
                              {indicators.map((chip) => (
                                <span
                                  key={chip.key}
                                  className={`fleet-apple-telemetry-chip${chip.tone ? ` fleet-apple-telemetry-chip--${chip.tone}` : ''}`}
                                >
                                  <span className="fleet-apple-telemetry-chip__label">{chip.label}</span>
                                  <span className="fleet-apple-telemetry-chip__value">{chip.value}</span>
                                </span>
                              ))}
                              {gpsSources.map((kind) => (
                                <span
                                  key={`gps-${kind}`}
                                  className="fleet-apple-telemetry-chip fleet-apple-telemetry-chip--gps"
                                >
                                  <span className="fleet-apple-telemetry-chip__label">GPS</span>
                                  <span className="fleet-apple-telemetry-chip__value">
                                    {formatFleetGpsSourceChipLabel(kind)}
                                  </span>
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="rounded-2xl border border-[var(--fleet-stroke)] bg-black/20 px-3 py-4">
                <p className="text-xs font-semibold text-[var(--fleet-ink)]">
                  Αναμονή ζωντανού σήματος
                </p>
                <p className="mt-1 text-[11px] text-[var(--fleet-secondary)] leading-relaxed">
                  Όταν ένα λεωφορείο στείλει GPS (Teltonika ή App), εμφανίζεται εδώ με ταχύτητα,
                  κατεύθυνση και πηγή σήματος.
                </p>
              </div>
            )}
          </div>

          <div className="fleet-apple-side-card">
            <DriverOfficeChatPanel
              compact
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

          <div className="fleet-apple-side-card">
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
