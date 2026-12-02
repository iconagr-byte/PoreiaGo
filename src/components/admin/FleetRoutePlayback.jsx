import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  MapContainer,
  TileLayer,
  Polyline,
  CircleMarker,
  Popup,
  Tooltip,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import {
  fetchTripRoute,
  fetchVehicleRoute,
  downloadTripRouteExport,
  fetchTeltonikaDevices,
} from '../../services/telemetryApi.js';
import {
  parsePlaybackFilters,
  resolvePlaybackDateRange,
  todayIsoDate,
} from '../../lib/admin/fleetPlaybackNav.js';
import {
  collectFleetLoadPlates,
  mergeVehicleRoutePayloads,
  plateNorm,
  resolveBusSelectValue,
  resolveDriverSelectValue,
} from '../../lib/admin/fleetPlaybackFilters.js';
import {
  pathLengthKm,
  segmentGpsSessions,
  summarizeRoutePoints,
} from '../../lib/admin/fleetVehicleHistory.js';
import {
  buildExcursionReport,
  exportExcursionReportHtml,
} from '../../lib/admin/fleetExcursionReport.js';
import { resolveVehicleTripTitle } from '../../lib/admin/fleetBusPillLabel.js';
import { mergeRentalOverlays } from '../../lib/admin/mergeRentalOverlays.js';
import { useFleetTelemetryEgress } from '../../context/FleetTelemetryContext.jsx';
import { LEAFLET_BASEMAP } from '../../lib/maps/appleMapTheme.js';
import { fetchFleetDrivers, fetchFleetVehicles } from '../../services/platformApi.js';
import { fetchRentalLiveOverlays } from '../../services/fleetRentalApi.js';
import {
  fetchAdminSiteAppearance,
  resolveSiteAssetUrl,
} from '../../services/siteAppearanceApi.js';
import { resolveOfficeBrand } from '../../lib/branding/officeBrand.js';
import {
  ActiveFleetPanel,
  RouteAnalyticsCharts,
} from './FleetRoutePlaybackExtras.jsx';
import FleetExcursionReportPanel from './FleetExcursionReportPanel.jsx';

/**
 * Fit the route once when data/session changes — never again while the user
 * zooms/pans or while playback ticks (those re-renders used to force zoom-out).
 */
function FitRoute({ positions, fitKey }) {
  const map = useMap();
  const fittedKeyRef = useRef(null);
  useEffect(() => {
    if (!positions?.length || !fitKey) return;
    if (fittedKeyRef.current === fitKey) return;
    fittedKeyRef.current = fitKey;
    try {
      map.fitBounds(positions, { padding: [40, 40], maxZoom: 15, animate: false });
    } catch {
      /* empty / invalid bounds */
    }
  }, [positions, fitKey, map]);
  return null;
}

/** Color by speed so the trail shows motion, not only geometry. */
function speedColor(kmh) {
  const n = Number(kmh) || 0;
  if (n < 3) return '#94a3b8';
  if (n < 30) return '#16a34a';
  if (n < 60) return '#ca8a04';
  if (n < 90) return '#ea580c';
  return '#dc2626';
}

function formatHoverClock(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('el-GR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '—';
  }
}

/** Nearest GPS point under the cursor (pixel distance, zoom-aware). */
function findNearestRoutePoint(points, latlng, map, maxPx = 18) {
  if (!map || !latlng || !points?.length) return null;
  const cursor = map.latLngToContainerPoint(latlng);
  let best = null;
  let bestDist = maxPx;
  // Stride keeps mousemove cheap on long day routes (~50k).
  const stride = points.length > 8000 ? 3 : points.length > 3000 ? 2 : 1;
  for (let i = 0; i < points.length; i += stride) {
    const p = points[i];
    const lat = Number(p?.lat);
    const lng = Number(p?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const pt = map.latLngToContainerPoint([lat, lng]);
    const d = Math.hypot(pt.x - cursor.x, pt.y - cursor.y);
    if (d < bestDist) {
      bestDist = d;
      best = p;
    }
  }
  return best;
}

function RouteHoverProbe({ points }) {
  const map = useMap();
  const [hover, setHover] = useState(null);
  const list = Array.isArray(points) ? points : [];

  useMapEvents({
    mousemove(e) {
      if (!list.length) {
        setHover(null);
        return;
      }
      const nearest = findNearestRoutePoint(list, e.latlng, map, 20);
      if (!nearest) {
        setHover(null);
        return;
      }
      const speed = Math.round(Number(nearest.speed_kmh) || 0);
      setHover({
        lat: Number(nearest.lat),
        lng: Number(nearest.lng),
        speed,
        timeLabel: formatHoverClock(nearest.recorded_at),
        color: speedColor(speed),
      });
    },
    mouseout() {
      setHover(null);
    },
  });

  useEffect(() => {
    if (!map) return undefined;
    const el = map.getContainer();
    if (hover) el.classList.add('fleet-route-hovering');
    else el.classList.remove('fleet-route-hovering');
    return () => el.classList.remove('fleet-route-hovering');
  }, [hover, map]);

  if (!hover) return null;
  return (
    <CircleMarker
      center={[hover.lat, hover.lng]}
      radius={7}
      pathOptions={{
        color: '#fff',
        fillColor: hover.color,
        fillOpacity: 1,
        weight: 2,
      }}
      interactive={false}
    >
      <Tooltip permanent direction="top" offset={[0, -10]} opacity={1} className="fleet-route-hover-tip">
        <div className="fleet-route-hover-tip__body">
          <strong>{hover.speed} km/h</strong>
          <span>{hover.timeLabel}</span>
        </div>
      </Tooltip>
    </CircleMarker>
  );
}

function SpeedColoredTrail({ points, interactiveHover = true }) {
  const segments = useMemo(() => {
    const list = Array.isArray(points) ? points : [];
    const out = [];
    for (let i = 1; i < list.length; i += 1) {
      const a = list[i - 1];
      const b = list[i];
      if (
        !Number.isFinite(Number(a?.lat)) ||
        !Number.isFinite(Number(a?.lng)) ||
        !Number.isFinite(Number(b?.lat)) ||
        !Number.isFinite(Number(b?.lng))
      ) {
        continue;
      }
      const speed = Math.max(Number(a.speed_kmh) || 0, Number(b.speed_kmh) || 0);
      out.push({
        key: `${i}-${a.recorded_at || i}`,
        positions: [
          [Number(a.lat), Number(a.lng)],
          [Number(b.lat), Number(b.lng)],
        ],
        color: speedColor(speed),
      });
    }
    return out;
  }, [points]);

  return (
    <>
      {segments.map((seg) => (
        <Polyline
          key={seg.key}
          positions={seg.positions}
          interactive={false}
          pathOptions={{ color: seg.color, weight: 5, opacity: 0.9, lineCap: 'round' }}
        />
      ))}
      {interactiveHover ? <RouteHoverProbe points={points} /> : null}
    </>
  );
}

function formatHeading(deg) {
  const n = Number(deg);
  if (!Number.isFinite(n)) return null;
  return `${Math.round(((n % 360) + 360) % 360)}°`;
}

function sourceLabel(source) {
  const s = String(source || '').toLowerCase();
  if (s.includes('teltonika') || s === 'device') return 'Teltonika';
  if (s.includes('live')) return 'Live';
  if (s.includes('driver') || s.includes('app') || s.includes('phone')) return 'App';
  if (s.includes('buffer')) return 'Buffer';
  return source || 'GPS';
}

function formatCoords(lat, lng) {
  const a = Number(lat);
  const b = Number(lng);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return '—';
  return `${a.toFixed(5)}, ${b.toFixed(5)}`;
}

function useRoutePlayback(points, { playing, speed }) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    setIndex(0);
  }, [points]);

  useEffect(() => {
    if (!playing || points.length < 2) return undefined;
    const current = points[index];
    const next = points[Math.min(index + 1, points.length - 1)];
    if (!current || !next || index >= points.length - 1) return undefined;

    const t0 = new Date(current.recorded_at).getTime();
    const t1 = new Date(next.recorded_at).getTime();
    const delta = Number.isFinite(t1 - t0) && t1 > t0 ? t1 - t0 : 1500;
    const ms = Math.max(150, Math.min(4000, delta / speed));

    const timer = setTimeout(() => setIndex((i) => Math.min(i + 1, points.length - 1)), ms);
    return () => clearTimeout(timer);
  }, [playing, index, points, speed]);

  const position = points[index] || null;
  return { index, position, setIndex };
}

function resolveDateRange(dateKey, customDate) {
  return resolvePlaybackDateRange(dateKey, customDate);
}

function liveVehicleKey(v) {
  return String(v?.vehicle_id || v?.id || v?.driver_id || v?.bus_plate || '');
}

function formatClock(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '—';
  }
}

function formatDayClock(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('el-GR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

function formatKm(km) {
  if (!Number.isFinite(km)) return '—';
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}

function formatDuration(min) {
  if (!Number.isFinite(min)) return '—';
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (h <= 0) return `${m}λ`;
  return `${h}ώ ${String(m).padStart(2, '0')}λ`;
}

/** Ιστορικό playback — GPS sessions (είσοδος/έξοδος χάρτη) + αναπαραγωγή. */
export default function FleetRoutePlayback() {
  const location = useLocation();
  const { vehicles, tenantId } = useFleetTelemetryEgress();
  const [rentalOverlays, setRentalOverlays] = useState([]);
  const urlFilters = useMemo(
    () => parsePlaybackFilters(new URLSearchParams(location.search)),
    [location.search],
  );
  const autoLoadedRef = useRef(false);
  const loadSeqRef = useRef(0);
  const dateFilterRef = useRef('today');
  const customDateRef = useRef(todayIsoDate());

  const [tripId, setTripId] = useState(urlFilters.tripId || '');
  const [driverId, setDriverId] = useState(urlFilters.driverId || '');
  const [vehicleId, setVehicleId] = useState(urlFilters.vehicleId || '');
  const [vehicleCode, setVehicleCode] = useState(urlFilters.vehicleCode || '');
  const [dateFilter, setDateFilter] = useState(
    urlFilters.dateKey === 'today' ||
      urlFilters.dateKey === 'yesterday' ||
      urlFilters.dateKey === '7d' ||
      urlFilters.dateKey === '30d' ||
      urlFilters.dateKey === 'all'
      ? urlFilters.dateKey || 'today'
      : /^\d{4}-\d{2}-\d{2}$/.test(urlFilters.dateKey)
        ? 'custom'
        : 'today',
  );
  const [customDate, setCustomDate] = useState(
    /^\d{4}-\d{2}-\d{2}$/.test(urlFilters.dateKey) && urlFilters.dateKey !== 'today'
      ? urlFilters.dateKey
      : todayIsoDate(),
  );
  dateFilterRef.current = dateFilter;
  customDateRef.current = customDate;
  const [driverLabel, setDriverLabel] = useState(urlFilters.driverName || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [route, setRoute] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(8);
  const [exporting, setExporting] = useState('');
  const [selectedSessionId, setSelectedSessionId] = useState('all');
  const [catalogDrivers, setCatalogDrivers] = useState([]);
  const [catalogVehicles, setCatalogVehicles] = useState([]);
  const [teltonikaDevices, setTeltonikaDevices] = useState([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [officeBrand, setOfficeBrand] = useState({ name: '', logoUrl: '' });
  const scrubbing = useRef(false);

  const allPoints = route?.points || [];
  const sessions = useMemo(() => segmentGpsSessions(allPoints), [allPoints]);

  const activeSession = useMemo(() => {
    if (selectedSessionId === 'all') return null;
    return sessions.find((s) => s.id === selectedSessionId) || null;
  }, [sessions, selectedSessionId]);

  const points = activeSession?.points || allPoints;
  const positions = useMemo(() => points.map((p) => [p.lat, p.lng]), [points]);
  // Bounds for «Όλη η διαδρομή» must be stable — inline .map() every render
  // was re-triggering fitBounds and yanking the user's zoom back out.
  const fitPositions = useMemo(() => {
    if (selectedSessionId === 'all' && allPoints.length) {
      return allPoints.map((p) => [p.lat, p.lng]);
    }
    return positions;
  }, [selectedSessionId, allPoints, positions]);
  const fitKey = useMemo(() => {
    if (!fitPositions.length) return '';
    const first = allPoints[0]?.recorded_at || points[0]?.recorded_at || '';
    const last =
      allPoints[allPoints.length - 1]?.recorded_at ||
      points[points.length - 1]?.recorded_at ||
      '';
    return `${selectedSessionId}|${fitPositions.length}|${first}|${last}`;
  }, [selectedSessionId, fitPositions.length, allPoints, points]);
  const { index, position, setIndex } = useRoutePlayback(points, { playing, speed });
  const routeStats = useMemo(() => summarizeRoutePoints(points), [points]);

  // Office catalog — drivers + buses + Teltonika plates even when nobody is live.
  useEffect(() => {
    let cancelled = false;
    setCatalogLoading(true);
    Promise.all([
      fetchFleetDrivers().catch(() => []),
      fetchFleetVehicles().catch(() => []),
      fetchTeltonikaDevices().catch(() => []),
    ])
      .then(([drivers, fleet, devices]) => {
        if (cancelled) return;
        setCatalogDrivers(Array.isArray(drivers) ? drivers : []);
        setCatalogVehicles(Array.isArray(fleet) ? fleet : []);
        setTeltonikaDevices(Array.isArray(devices) ? devices : []);
      })
      .finally(() => {
        if (!cancelled) setCatalogLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchAdminSiteAppearance()
      .then((appearance) => {
        if (cancelled) return;
        const brand = resolveOfficeBrand(appearance || {});
        setOfficeBrand({
          name: brand.displayName || brand.name || '',
          logoUrl: resolveSiteAssetUrl(brand.logoUrl || ''),
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const rows = await fetchRentalLiveOverlays();
        if (!cancelled) setRentalOverlays(Array.isArray(rows) ? rows : []);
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

  const liveVehicles = useMemo(() => {
    const merged = mergeRentalOverlays(vehicles || [], rentalOverlays);
    return merged
      .filter((v) => Number.isFinite(Number(v.lat)) && Number.isFinite(Number(v.lng)))
      .map((v) => {
        const trip = resolveVehicleTripTitle(v);
        const tid = v.trip_id ?? v.tripId ?? null;
        return {
          key: liveVehicleKey(v),
          trip_id: tid != null && Number(tid) > 0 ? Number(tid) : null,
          driver_id: v.driver_id || '',
          vehicle_id: String(v.id || v.vehicle_id || ''),
          name: v.driver_name || v.bus_plate || v.vehicle_code || 'Όχημα',
          plate: v.bus_plate || v.vehicle_code || '',
          title: trip || '',
          is_rental: Boolean(v.is_rental),
          tracking_started_at: v.tracking_started_at || null,
          timestamp: v.timestamp || v.updated_at || null,
          speed: Number(v.speed ?? v.speed_kmh) || 0,
          heading: v.heading ?? v.heading_deg ?? null,
          source: v.source || null,
          gps_sources: Array.isArray(v.gps_sources) ? v.gps_sources : null,
          idle_seconds: Number(v.idle_seconds_trip ?? v.idle_seconds) || 0,
          lat: Number(v.lat),
          lng: Number(v.lng),
          live: true,
        };
      });
  }, [vehicles, rentalOverlays]);

  const vehicleByPlate = useMemo(() => {
    const map = new Map();
    for (const v of catalogVehicles) {
      const plate = plateNorm(v?.plate_number || v?.vehicle_code);
      if (!plate) continue;
      map.set(plate, {
        id: String(v?.id || plate),
        plate: String(v?.plate_number || v?.vehicle_code || '').trim(),
      });
    }
    return map;
  }, [catalogVehicles]);

  const driverOptions = useMemo(() => {
    const map = new Map();
    for (const v of liveVehicles) {
      if (!v.driver_id) continue;
      map.set(String(v.driver_id), {
        id: String(v.driver_id),
        name: `${v.name}${v.plate ? ` · ${v.plate}` : ''}`,
        trip_id: v.trip_id,
        plate: v.plate,
        vehicle_id: v.vehicle_id,
        live: true,
      });
    }
    for (const d of catalogDrivers) {
      const id = String(d?.id || '').trim();
      if (!id || map.has(id)) continue;
      const plate = String(d.license_plate || d.vehicle_code || '').trim();
      const linked = plate ? vehicleByPlate.get(plateNorm(plate)) : null;
      const label = String(d.name || 'Οδηγός').trim();
      map.set(id, {
        id,
        name: plate ? `${label} · ${plate}` : label,
        trip_id: null,
        plate: linked?.plate || plate,
        vehicle_id: linked?.id || '',
        live: false,
      });
    }
    return [...map.values()].sort((a, b) => {
      if (a.live !== b.live) return a.live ? -1 : 1;
      return String(a.name).localeCompare(String(b.name), 'el');
    });
  }, [liveVehicles, catalogDrivers, vehicleByPlate]);

  const busOptions = useMemo(() => {
    const map = new Map();
    const seenPlates = new Set();
    for (const v of liveVehicles) {
      const plate = String(v.plate || '').trim();
      const id = String(v.vehicle_id || plate || '').trim();
      if (!id) continue;
      if (plate) seenPlates.add(plateNorm(plate));
      map.set(id, {
        id,
        plate: plate || id,
        label: `${plate || 'Όχημα'}${v.name ? ` · ${v.name}` : ''} · live`,
        trip_id: v.trip_id,
        driver_id: v.driver_id,
        live: true,
      });
    }
    for (const v of catalogVehicles) {
      const id = String(v?.id || '').trim();
      const plate = String(v?.plate_number || v?.vehicle_code || '').trim();
      if (!id && !plate) continue;
      const key = id || plate;
      const pKey = plateNorm(plate);
      if (map.has(key) || (pKey && seenPlates.has(pKey))) continue;
      if (pKey) seenPlates.add(pKey);
      const make = String(v?.make || '').trim();
      const model = String(v?.model || '').trim();
      const meta = [make, model].filter(Boolean).join(' ');
      map.set(key, {
        id: key,
        plate,
        label: meta ? `${plate || key} · ${meta}` : plate || key,
        trip_id: null,
        driver_id: '',
        live: false,
      });
    }
    for (const d of teltonikaDevices) {
      if (d && d.enabled === false) continue;
      const plate = String(d?.vehicle_code || d?.vehicleCode || '').trim();
      if (!plate) continue;
      const pKey = plateNorm(plate);
      if (pKey && seenPlates.has(pKey)) continue;
      if (pKey) seenPlates.add(pKey);
      const imei = String(d?.imei || '').trim();
      const key = `teltonika:${imei || plate}`;
      map.set(key, {
        id: key,
        plate,
        label: `${plate} · GPS συσκευή`,
        trip_id: null,
        driver_id: '',
        live: false,
      });
    }
    return [...map.values()].sort((a, b) => {
      if (a.live !== b.live) return a.live ? -1 : 1;
      return String(a.plate).localeCompare(String(b.plate), 'el');
    });
  }, [liveVehicles, catalogVehicles, teltonikaDevices]);

  useEffect(() => {
    if (urlFilters.tripId) setTripId(urlFilters.tripId);
    if (urlFilters.driverId) setDriverId(urlFilters.driverId);
    if (urlFilters.driverName) setDriverLabel(urlFilters.driverName);
    if (urlFilters.vehicleId) setVehicleId(urlFilters.vehicleId);
    if (urlFilters.vehicleCode) setVehicleCode(urlFilters.vehicleCode);
    if (
      urlFilters.dateKey === 'today' ||
      urlFilters.dateKey === 'yesterday' ||
      urlFilters.dateKey === '7d' ||
      urlFilters.dateKey === '30d' ||
      urlFilters.dateKey === 'all'
    ) {
      setDateFilter(urlFilters.dateKey);
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(urlFilters.dateKey)) {
      setDateFilter('custom');
      setCustomDate(urlFilters.dateKey);
    }
    autoLoadedRef.current = false;
  }, [
    urlFilters.tripId,
    urlFilters.driverId,
    urlFilters.driverName,
    urlFilters.vehicleId,
    urlFilters.vehicleCode,
    urlFilters.dateKey,
    location.search,
  ]);

  useEffect(() => {
    setSelectedSessionId('all');
    setPlaying(false);
  }, [route]);

  const applyRouteData = useCallback((data, { emptyHint, loadedHint, seq } = {}) => {
    if (seq != null && seq !== loadSeqRef.current) return;
    setRoute(data);
    setSelectedSessionId('all');
    if (!data?.point_count && !data?.points?.length) {
      setError(emptyHint || 'Δεν βρέθηκαν GPS σημεία για την επιλεγμένη περίοδο.');
      return;
    }
    setError(loadedHint ? String(loadedHint).trim() : '');
  }, []);

  const resolveLoadIdentity = useCallback(
    (overrides = {}) => {
      let vid = String(
        overrides.vehicleId !== undefined ? overrides.vehicleId : vehicleId || '',
      ).trim();
      let code = String(
        overrides.vehicleCode !== undefined ? overrides.vehicleCode : vehicleCode || '',
      ).trim();
      const effectiveDriverId = String(
        overrides.driverId !== undefined ? overrides.driverId : driverId || '',
      ).trim();
      if (!code && vid) {
        const fromBus = busOptions.find(
          (b) => b.id === vid || plateNorm(b.plate) === plateNorm(vid),
        );
        if (fromBus?.plate) code = String(fromBus.plate).trim();
        const fromLive = liveVehicles.find(
          (v) =>
            String(v.vehicle_id) === vid || plateNorm(v.plate) === plateNorm(vid),
        );
        if (!code && fromLive?.plate) code = String(fromLive.plate).trim();
      }
      if (!vid && code) {
        const fromBus = busOptions.find((b) => plateNorm(b.plate) === plateNorm(code));
        if (fromBus?.id) vid = String(fromBus.id).trim();
        const fromLive = liveVehicles.find((v) => plateNorm(v.plate) === plateNorm(code));
        if (!vid && fromLive?.vehicle_id) vid = String(fromLive.vehicle_id).trim();
      }
      if (!code && effectiveDriverId) {
        const fromDriver = driverOptions.find(
          (d) => String(d.id) === String(effectiveDriverId),
        );
        if (fromDriver?.plate) {
          code = String(fromDriver.plate).trim();
          if (!vid && fromDriver.vehicle_id) vid = String(fromDriver.vehicle_id).trim();
        }
      }
      // Never send a plate-looking vehicleId as UUID path id.
      if (vid && !/^[0-9a-f-]{36}$/i.test(vid) && plateNorm(vid) === plateNorm(code || vid)) {
        if (!code) code = vid;
        vid = '';
      }
      return { vid, code, driverId: effectiveDriverId };
    },
    [vehicleId, vehicleCode, busOptions, liveVehicles, driverId, driverOptions],
  );

  const loadRoute = useCallback(async (overrides = {}) => {
    const effectiveTripId =
      overrides.tripId !== undefined ? overrides.tripId : tripId;
    const tid = parseInt(effectiveTripId, 10);
    const hasTrip = Number.isFinite(tid) && tid >= 1;
    const { vid, code, driverId: effectiveDriverId } = resolveLoadIdentity(overrides);
    // History is plate/vehicle scoped so prior days stay visible even when a
    // live trip_id is filled — trip-only fetch hides other excursions.
    const preferVehicle = Boolean(code || (vid && vid !== 'by-plate'));
    // «Όλοι οδηγοί» / «Όλα τα λεωφορεία» with no typed plate → load every
    // known office plate for the day instead of failing empty.
    const fleetPlates =
      !preferVehicle && !hasTrip
        ? collectFleetLoadPlates({
            vehicleCode: code,
            vehicleId: vid,
            busOptions,
            driverOptions,
            liveVehicles,
          })
        : code
          ? [code]
          : [];
    if (!preferVehicle && !hasTrip && fleetPlates.length === 0) {
      setError('Επιλέξτε οδηγό ή λεωφορείο (ή πινακίδα / δρομολόγιο) και πατήστε Φόρτωση');
      return;
    }
    if (code && code !== vehicleCode) setVehicleCode(code);
    if (vid && vid !== vehicleId) setVehicleId(vid);
    const activeDate = dateFilterRef.current;
    const activeCustom = customDateRef.current;
    let { from, to } = resolveDateRange(activeDate, activeCustom);
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError('');
    setPlaying(false);
    try {
      const HISTORY_LIMIT = 50000;
      const fetchPlates = async (plates, rangeFrom, rangeTo) => {
        if (plates.length <= 1) {
          const only = plates[0] || code;
          return fetchVehicleRoute(vid || 'by-plate', {
            from: rangeFrom,
            to: rangeTo,
            vehicleCode: only || undefined,
            limit: HISTORY_LIMIT,
          });
        }
        const rows = await Promise.all(
          plates.map((plate) =>
            fetchVehicleRoute('by-plate', {
              from: rangeFrom,
              to: rangeTo,
              vehicleCode: plate,
              limit: HISTORY_LIMIT,
            }).catch(() => null),
          ),
        );
        return mergeVehicleRoutePayloads(rows);
      };
      const fetchOnce = async (rangeFrom, rangeTo) => {
        if (preferVehicle || (!hasTrip && fleetPlates.length > 0)) {
          const plates = preferVehicle ? (code ? [code] : fleetPlates) : fleetPlates;
          return fetchPlates(plates, rangeFrom, rangeTo);
        }
        return fetchTripRoute(tid, {
          from: rangeFrom,
          to: rangeTo,
          driverId: effectiveDriverId || undefined,
          limit: HISTORY_LIMIT,
        });
      };

      let data = await fetchOnce(from, to);
      // «Χθες» / «7 ημέρες» / μία ημέρα: if empty, widen the pad once
      // (UTC vs Athens stamp skew after Teltonika reconnect dumps).
      const empty =
        !data?.point_count && !(Array.isArray(data?.points) && data.points.length);
      if (
        empty &&
        (activeDate === 'yesterday' ||
          activeDate === '7d' ||
          activeDate === '30d' ||
          activeDate === 'custom' ||
          /^\d{4}-\d{2}-\d{2}$/.test(activeDate))
      ) {
        const wide = resolvePlaybackDateRange(activeDate, activeCustom, { padHours: 18 });
        from = wide.from;
        to = wide.to;
        data = await fetchOnce(from, to);
      }
      if (seq !== loadSeqRef.current) return;
      const scope =
        activeDate === 'today'
          ? 'σήμερα'
          : activeDate === 'yesterday'
            ? 'χθες'
            : activeDate === '7d'
              ? 'τις τελευταίες 7 ημέρες'
              : activeDate === '30d'
                ? 'τις τελευταίες 30 ημέρες'
                : activeDate === 'all'
                  ? 'σε όλο το αποθηκευμένο ιστορικό'
                  : activeDate === 'custom'
                    ? `την ${activeCustom}`
                    : /^\d{4}-\d{2}-\d{2}$/.test(activeDate)
                      ? `την ${activeDate}`
                      : 'την επιλεγμένη περίοδο';
      const emptyExtra =
        liveVehicles.length > 0
          ? ' Δοκιμάστε ενεργό όχημα από τον live χάρτη παρακάτω.'
          : ' Αν δεν υπάρχει ιστορικό, ελέγξτε ότι το όχημα/οδηγός έστελνε GPS στην περίοδο.';
      const truncNote =
        data?.truncated || (Number(data?.total_matched) > Number(data?.point_count || 0))
          ? ' Εμφανίζεται δείγμα σημείων ώστε να φαίνεται όλη η διαδρομή της περιόδου.'
          : '';
      applyRouteData(data, {
        emptyHint: `Δεν βρέθηκαν GPS σημεία ${scope}.${emptyExtra}`,
        loadedHint: truncNote || undefined,
        seq,
      });
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err.message || 'Αποτυχία φόρτωσης διαδρομής');
      setRoute(null);
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [
    tripId,
    driverId,
    vehicleId,
    vehicleCode,
    busOptions,
    driverOptions,
    liveVehicles,
    resolveLoadIdentity,
    applyRouteData,
  ]);

  const loadFromLiveVehicle = useCallback(
    (vehicle) => {
      if (!vehicle) return;
      // Keep trip id for export/context, but always load by plate so multi-day
      // history is not scoped to a single excursion.
      setTripId(vehicle.trip_id ? String(vehicle.trip_id) : '');
      setDriverId(vehicle.driver_id || '');
      setDriverLabel(vehicle.name || '');
      setVehicleId(vehicle.vehicle_id || '');
      setVehicleCode(vehicle.plate || '');
      const { from, to } = resolveDateRange(dateFilterRef.current, customDateRef.current);
      const seq = ++loadSeqRef.current;
      setLoading(true);
      setError('');
      setPlaying(false);
      fetchVehicleRoute(vehicle.vehicle_id || 'by-plate', {
        from,
        to,
        vehicleCode: vehicle.plate || undefined,
        limit: 50000,
      })
        .then((data) => {
          if (seq !== loadSeqRef.current) return;
          const truncNote =
            data?.truncated || (Number(data?.total_matched) > Number(data?.point_count || 0))
              ? ' Εμφανίζεται δείγμα σημείων ώστε να φαίνεται όλη η διαδρομή της περιόδου.'
              : '';
          applyRouteData(data, {
            emptyHint:
              'Δεν υπάρχουν ακόμα αποθηκευμένα σημεία για αυτό το όχημα — μόλις σταλεί GPS θα εμφανιστούν εδώ.',
            loadedHint: truncNote || undefined,
            seq,
          });
        })
        .catch((err) => {
          if (seq !== loadSeqRef.current) return;
          setError(err.message || 'Αποτυχία φόρτωσης διαδρομής');
          setRoute(null);
        })
        .finally(() => {
          if (seq === loadSeqRef.current) setLoading(false);
        });
    },
    [applyRouteData],
  );

  // URL deep-link → load immediately (no Φόρτωση click).
  useEffect(() => {
    if (autoLoadedRef.current) return;
    const urlHasIdentity = Boolean(
      urlFilters.tripId ||
        urlFilters.driverId ||
        urlFilters.vehicleId ||
        urlFilters.vehicleCode,
    );
    if (!urlHasIdentity && !urlFilters.autoLoad) return;

    const hasLoadable = Boolean(tripId || vehicleId || vehicleCode);
    if (hasLoadable) {
      autoLoadedRef.current = true;
      loadRoute();
      return;
    }

    // driver_id only → match live bus and load
    if (urlFilters.driverId && liveVehicles.length) {
      const match = liveVehicles.find(
        (v) => String(v.driver_id) === String(urlFilters.driverId),
      );
      if (match) {
        autoLoadedRef.current = true;
        loadFromLiveVehicle(match);
      }
    }
  }, [
    urlFilters.autoLoad,
    urlFilters.tripId,
    urlFilters.driverId,
    urlFilters.vehicleId,
    urlFilters.vehicleCode,
    tripId,
    vehicleId,
    vehicleCode,
    liveVehicles,
    loadRoute,
    loadFromLiveVehicle,
  ]);

  // Live map → pick first bus/rent vehicle + load history immediately.
  // If nothing is live (Teltonika offline), still auto-pick a GPS device plate
  // so «7 ημέρες» does not stay blank after hard refresh.
  useEffect(() => {
    if (autoLoadedRef.current) return;
    const urlHasIdentity = Boolean(
      urlFilters.tripId ||
        urlFilters.driverId ||
        urlFilters.vehicleId ||
        urlFilters.vehicleCode,
    );
    if (urlHasIdentity) return;
    if (liveVehicles.length) {
      autoLoadedRef.current = true;
      loadFromLiveVehicle(liveVehicles[0]);
      return;
    }
    if (catalogLoading) return;
    const gpsBus = (busOptions || []).find((b) =>
      String(b?.label || '').includes('GPS συσκευή'),
    );
    const plate = String(gpsBus?.plate || busOptions[0]?.plate || '').trim();
    if (!plate) return;
    autoLoadedRef.current = true;
    setVehicleId(String(gpsBus?.id || ''));
    setVehicleCode(plate);
    loadRoute({ vehicleId: String(gpsBus?.id || ''), vehicleCode: plate });
  }, [
    liveVehicles,
    catalogLoading,
    busOptions,
    urlFilters.tripId,
    urlFilters.driverId,
    urlFilters.vehicleId,
    urlFilters.vehicleCode,
    loadFromLiveVehicle,
    loadRoute,
  ]);

  const handleExport = async (format) => {
    const tid = parseInt(tripId, 10);
    if (!Number.isFinite(tid) || tid < 1) {
      setError('Η εξαγωγή GPX/KML απαιτεί αριθμό δρομολογίου');
      return;
    }
    const { from, to } = resolveDateRange(dateFilter, customDate);
    setExporting(format);
    try {
      await downloadTripRouteExport(tid, format, {
        from,
        to,
        driverId: driverId.trim() || undefined,
      });
    } catch (err) {
      setError(err.message || 'Αποτυχία εξαγωγής');
    } finally {
      setExporting('');
    }
  };

  const handleDriverReport = async () => {
    if (!points.length) {
      setError('Φόρτωσε πρώτα διαδρομή για έκθεση οδηγού');
      return;
    }
    setExporting('report');
    try {
      const report = buildExcursionReport(points, {
        plate: vehicleCode || '',
        driverName: driverLabel || '',
        tripId: parseInt(tripId, 10) || null,
        tripTitle: driverLabel
          ? `Εκδρομή · ${driverLabel}`
          : vehicleCode
            ? `Εκδρομή · ${vehicleCode}`
            : 'Εκδρομή λεωφορείου',
        dateLabel: filterHint || undefined,
        sessionLabel: activeSession
          ? `Διαδρομή ${activeSession.index}`
          : 'Όλη η διαδρομή',
        officeName: officeBrand.name || '',
        officeLogoUrl: officeBrand.logoUrl || '',
      });
      const result = await exportExcursionReportHtml(report, { autoPrint: true });
      if (result?.mode === 'download') {
        setError(
          'Η έκθεση κατέβηκε ως HTML (μπλοκαρίστηκε το popup). Άνοιξέ την και επίλεξε Εκτύπωση / Save as PDF.',
        );
      } else {
        setError('');
      }
    } catch (err) {
      setError(err.message || 'Αποτυχία έκθεσης');
    } finally {
      setExporting('');
    }
  };

  const center = position ? [position.lat, position.lng] : positions[0] || [38.5, 23.0];
  const filterHint =
    dateFilter === 'today'
      ? 'σήμερα'
      : dateFilter === 'yesterday'
        ? 'χθες'
        : dateFilter === '7d'
          ? 'τελευταίες 7 ημέρες'
          : dateFilter === 'custom'
            ? customDate
            : dateFilter !== 'all'
              ? dateFilter
              : null;

  // When the day filter changes and a bus/driver is already selected, reload
  // so «Χθες» / «7 ημέρες» show data without a second Φόρτωση click.
  const dateReloadKey = `${dateFilter}|${dateFilter === 'custom' ? customDate : ''}`;
  const dateReloadSkip = useRef(true);
  useEffect(() => {
    if (dateReloadSkip.current) {
      dateReloadSkip.current = false;
      return;
    }
    const hasIdentity = Boolean(
      String(vehicleCode || '').trim() ||
        String(vehicleId || '').trim() ||
        parseInt(tripId, 10) >= 1 ||
        String(driverId || '').trim(),
    );
    if (!hasIdentity) return;
    loadRoute();
  }, [dateReloadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const liveBufferCount = points.filter((p) => p.source === 'live_buffer' || p.source === 'live_trail').length;
  const totalKm = activeSession ? activeSession.km : pathLengthKm(allPoints);
  const routeDurationMin = useMemo(() => {
    if (activeSession && Number.isFinite(activeSession.durationMin)) return activeSession.durationMin;
    if (allPoints.length < 2) return null;
    const t0 = new Date(allPoints[0]?.recorded_at).getTime();
    const t1 = new Date(allPoints[allPoints.length - 1]?.recorded_at).getTime();
    if (!Number.isFinite(t0) || !Number.isFinite(t1) || t1 < t0) return null;
    return (t1 - t0) / 60000;
  }, [activeSession, allPoints]);
  const selectedLive = useMemo(
    () => ({
      vehicle_id: vehicleId || null,
      plate: vehicleCode || null,
      trip_id: tripId || null,
    }),
    [vehicleId, vehicleCode, tripId],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-headline-md font-bold">Ιστορικό Διαδρομής</h2>
          <p className="text-sm text-on-surface-variant">
            Ενεργός στόλος · αναπαραγωγή · έκθεση οδηγού με ταχύτητες, υψόμετρα και στάσεις
          </p>
          <p className="mt-1.5 text-xs font-semibold text-emerald-800">
            Αποθήκευση μόνιμη στον server — δεν σβήνεται αυτόματα· μόνο εσύ από Ρυθμίσεις GPS.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-sm">
            <span className="block text-[10px] uppercase font-bold text-gray-400 mb-1">Δρομολόγιο #</span>
            <input
              type="number"
              min={1}
              value={tripId}
              onChange={(e) => setTripId(e.target.value)}
              placeholder="προαιρετικό"
              title="Αριθμός δρομολογίου (προαιρετικό) — το ιστορικό φορτώνει κυρίως από πινακίδα"
              className="w-28 rounded-xl border border-gray-200 px-3 py-2 font-mono"
            />
          </label>
          <label className="text-sm">
            <span className="block text-[10px] uppercase font-bold text-gray-400 mb-1">Πινακίδα</span>
            <input
              type="text"
              value={vehicleCode}
              onChange={(e) => {
                setVehicleCode(e.target.value);
                setTripId('');
              }}
              placeholder="π.χ. EEX5670"
              className="w-32 rounded-xl border border-gray-200 px-3 py-2 font-mono uppercase"
            />
          </label>
          <label className="text-sm">
            <span className="block text-[10px] uppercase font-bold text-gray-400 mb-1">Οδηγός</span>
            <select
              value={resolveDriverSelectValue(driverId, driverOptions)}
              disabled={catalogLoading && driverOptions.length === 0}
              onChange={(e) => {
                const id = e.target.value;
                setDriverId(id);
                if (!id) {
                  // «Όλοι οδηγοί» — keep plate/bus identity and reload so
                  // yesterday / multi-day history does not go blank.
                  setDriverLabel('');
                  setTripId('');
                  const hasIdentity = Boolean(
                    String(vehicleCode || '').trim() ||
                      String(vehicleId || '').trim() ||
                      busOptions.length > 0 ||
                      driverOptions.some((d) => d.plate),
                  );
                  if (hasIdentity) {
                    loadRoute({ driverId: '', tripId: '' });
                  }
                  return;
                }
                const live = liveVehicles.find((v) => String(v.driver_id) === String(id));
                if (live) {
                  loadFromLiveVehicle(live);
                  return;
                }
                const match = driverOptions.find((d) => d.id === id);
                const nextTrip = match?.trip_id ? String(match.trip_id) : '';
                const nextVid = match?.vehicle_id || '';
                const nextPlate = match?.plate || '';
                setDriverLabel(match?.name || '');
                setTripId(nextTrip);
                setVehicleId(nextVid);
                setVehicleCode(nextPlate);
                // Catalog drivers used to only fill fields — user had to click
                // Φόρτωση again and often saw an empty map after switching.
                loadRoute({
                  driverId: id,
                  tripId: nextTrip,
                  vehicleId: nextVid,
                  vehicleCode: nextPlate,
                });
              }}
              className="min-w-[160px] max-w-[220px] rounded-xl border border-gray-200 px-3 py-2 text-sm font-bold truncate"
            >
              <option value="">
                {catalogLoading && driverOptions.length === 0 ? 'Φόρτωση οδηγών…' : 'Όλοι οδηγοί'}
              </option>
              {driverOptions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                  {d.trip_id ? ` · #${d.trip_id}` : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-[10px] uppercase font-bold text-gray-400 mb-1">Λεωφορείο</span>
            <select
              value={resolveBusSelectValue(vehicleId, vehicleCode, busOptions)}
              disabled={catalogLoading && busOptions.length === 0}
              onChange={(e) => {
                const id = e.target.value;
                if (!id) {
                  setVehicleId('');
                  setVehicleCode('');
                  // «Όλα τα λεωφορεία» → load every known office plate for the day.
                  loadRoute({ vehicleId: '', vehicleCode: '' });
                  return;
                }
                const live = liveVehicles.find(
                  (v) =>
                    String(v.vehicle_id) === String(id) ||
                    plateNorm(v.plate) === plateNorm(id),
                );
                if (live) {
                  loadFromLiveVehicle(live);
                  return;
                }
                const match = busOptions.find(
                  (b) => b.id === id || plateNorm(b.plate) === plateNorm(id),
                );
                const nextTrip = match?.trip_id ? String(match.trip_id) : '';
                const nextVid = match?.id || id;
                const nextPlate = match?.plate || id;
                setTripId(nextTrip);
                setVehicleId(nextVid);
                setVehicleCode(nextPlate);
                let nextDriverId = driverId;
                if (match?.driver_id) {
                  nextDriverId = String(match.driver_id);
                  setDriverId(nextDriverId);
                  const d = driverOptions.find((x) => x.id === String(match.driver_id));
                  setDriverLabel(d?.name || '');
                }
                loadRoute({
                  tripId: nextTrip,
                  vehicleId: nextVid,
                  vehicleCode: nextPlate,
                  driverId: nextDriverId,
                });
              }}
              className="min-w-[140px] max-w-[200px] rounded-xl border border-gray-200 px-3 py-2 text-sm font-bold truncate"
            >
              <option value="">
                {catalogLoading && busOptions.length === 0 ? 'Φόρτωση στόλου…' : 'Όλα τα λεωφορεία'}
              </option>
              {busOptions.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-[10px] uppercase font-bold text-gray-400 mb-1">Ημερομηνία</span>
            <select
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="rounded-xl border border-gray-200 px-3 py-2 text-sm font-bold"
            >
              <option value="today">Σήμερα</option>
              <option value="yesterday">Χθες</option>
              <option value="7d">7 ημέρες</option>
              <option value="30d">30 ημέρες</option>
              <option value="all">Όλα (μόνιμο ιστορικό)</option>
              <option value="custom">Συγκεκριμένη</option>
              <option value="all">Όλες</option>
            </select>
          </label>
          {dateFilter === 'custom' ? (
            <label className="text-sm">
              <span className="block text-[10px] uppercase font-bold text-gray-400 mb-1">Ημέρα</span>
              <input
                type="date"
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
                className="rounded-xl border border-gray-200 px-3 py-2 text-sm font-mono"
              />
            </label>
          ) : null}
          <button
            type="button"
            onClick={loadRoute}
            disabled={loading}
            className="px-4 py-2 rounded-xl bg-primary text-white text-sm font-bold disabled:opacity-60"
          >
            {loading ? 'Φόρτωση…' : 'Φόρτωση'}
          </button>
        </div>
      </div>

      {!catalogLoading && driverOptions.length === 0 && busOptions.length === 0 ? (
        <p className="text-sm text-amber-900 bg-amber-50 border border-amber-100 rounded-xl px-4 py-3">
          Δεν βρέθηκαν οδηγοί ή λεωφορεία στο γραφείο. Προσθέστε τα από Οδηγοί / Στόλος και
          ξαναφορτώστε τη σελίδα.
        </p>
      ) : null}

      {(driverLabel || filterHint || tripId) && (
        <p className="text-sm text-sky-900 bg-sky-50 border border-sky-100 rounded-xl px-4 py-3">
          {driverLabel ? (
            <>
              Οδηγός: <strong>{driverLabel}</strong>
              {filterHint || tripId ? ' · ' : ''}
            </>
          ) : null}
          {filterHint ? (
            <>
              Περίοδος: <strong>{filterHint}</strong>
            </>
          ) : null}
          {tripId ? (
            <>
              {' '}
              · Δρομολόγιο <strong>#{tripId}</strong>
            </>
          ) : vehicleCode ? (
            <>
              {' '}
              · Πινακίδα <strong>{vehicleCode}</strong>
            </>
          ) : null}
        </p>
      )}

      {allPoints.length === 0 ? (
        <ActiveFleetPanel
          vehicles={liveVehicles}
          selected={selectedLive}
          onSelect={loadFromLiveVehicle}
          variant="inline"
        />
      ) : null}

      {error ? (
        <p className="text-sm text-amber-800 bg-amber-50 border border-amber-100 rounded-xl px-4 py-3">
          {error}
        </p>
      ) : null}

      {allPoints.length > 0 ? (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_240px] gap-4">
          <aside className="order-2 xl:order-2 rounded-2xl border border-black/[0.06] bg-white shadow-sm overflow-hidden flex flex-col max-h-[min(36vh,320px)] xl:max-h-[min(78vh,720px)]">
            <div className="px-4 py-3 border-b border-black/[0.06] bg-slate-50/80">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                Αποθηκευμένες διαδρομές
              </p>
              <p className="text-sm font-bold text-slate-900 mt-0.5">
                {sessions.length} {sessions.length === 1 ? 'διαδρομή' : 'διαδρομές'} · πάτα για φόρτωση
              </p>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  setSelectedSessionId('all');
                  setPlaying(false);
                  setIndex(0);
                }}
                className={`w-full text-left rounded-2xl px-3 py-3 border transition ${
                  selectedSessionId === 'all'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-800 border-black/[0.06] hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold">Όλη η διαδρομή</span>
                  <span className="text-[11px] opacity-80">{formatKm(totalKm)}</span>
                </div>
                <p className={`text-xs mt-1 ${selectedSessionId === 'all' ? 'text-white/70' : 'text-slate-500'}`}>
                  {formatDayClock(allPoints[0]?.recorded_at)} →{' '}
                  {formatDayClock(allPoints[allPoints.length - 1]?.recorded_at)}
                </p>
              </button>

              {sessions
                .slice()
                .reverse()
                .map((session) => {
                  const selected = selectedSessionId === session.id;
                  return (
                    <button
                      key={session.id}
                      type="button"
                      onClick={() => {
                        setSelectedSessionId(session.id);
                        setPlaying(false);
                        setIndex(0);
                      }}
                      className={`w-full text-left rounded-2xl px-3 py-3 border transition ${
                        selected
                          ? 'bg-[#0040df] text-white border-[#0040df]'
                          : 'bg-white text-slate-800 border-black/[0.06] hover:border-sky-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-sm font-bold">
                          <span className="material-symbols-outlined text-[16px]">timeline</span>
                          Διαδρομή {session.index}
                        </span>
                        {session.active ? (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                              selected ? 'bg-white/20 text-white' : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            Ενεργό
                          </span>
                        ) : (
                          <span
                            className={`text-[11px] font-semibold tabular-nums ${
                              selected ? 'text-white/80' : 'text-slate-500'
                            }`}
                          >
                            {formatKm(session.km)}
                          </span>
                        )}
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <p className={selected ? 'text-white/60' : 'text-slate-400'}>Μπήκε</p>
                          <p className="font-bold tabular-nums">{formatClock(session.enteredAt)}</p>
                        </div>
                        <div>
                          <p className={selected ? 'text-white/60' : 'text-slate-400'}>
                            {session.active ? 'Τώρα' : 'Βγήκε'}
                          </p>
                          <p className="font-bold tabular-nums">
                            {session.active ? 'στον χάρτη' : formatClock(session.exitedAt)}
                          </p>
                        </div>
                      </div>
                      <p className={`mt-2 text-[11px] ${selected ? 'text-white/70' : 'text-slate-500'}`}>
                        {formatDuration(session.durationMin)}
                        {session.tripId ? ` · #${session.tripId}` : ''}
                        {Number.isFinite(session.avgSpeed)
                          ? ` · μέση ~${Math.round(session.avgSpeed)} km/h`
                          : ''}
                        {Number.isFinite(session.maxSpeed) && session.maxSpeed > 0
                          ? ` · μέγ. ${Math.round(session.maxSpeed)} km/h`
                          : ''}
                      </p>
                      <p
                        className={`mt-1 font-mono text-[10px] truncate ${
                          selected ? 'text-white/55' : 'text-slate-400'
                        }`}
                      >
                        {Number.isFinite(session.enterLat)
                          ? `${session.enterLat.toFixed(4)}, ${session.enterLng.toFixed(4)}`
                          : '—'}
                        {' → '}
                        {Number.isFinite(session.exitLat)
                          ? `${session.exitLat.toFixed(4)}, ${session.exitLng.toFixed(4)}`
                          : '—'}
                      </p>
                    </button>
                  );
                })}
            </div>
          </aside>

          <div className="space-y-3 min-w-0 order-1 xl:order-1">
            <div className="flex flex-wrap items-center gap-3 rounded-[22px] border border-black/[0.05] bg-white px-4 py-3 shadow-sm">
              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-slate-900 text-white text-sm font-bold shadow-sm"
              >
                <span className="material-symbols-outlined text-[18px]">
                  {playing ? 'pause' : 'play_arrow'}
                </span>
                {playing ? 'Παύση' : 'Αναπαραγωγή'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setIndex(0);
                }}
                className="px-3 py-2.5 rounded-2xl border border-black/[0.08] text-sm font-bold hover:bg-slate-50"
              >
                Αρχή
              </button>
              <button
                type="button"
                disabled={!!exporting || !parseInt(tripId, 10)}
                onClick={() => handleExport('gpx')}
                className="px-3 py-2.5 rounded-2xl border border-black/[0.08] text-sm font-bold disabled:opacity-60 hover:bg-slate-50"
              >
                {exporting === 'gpx' ? 'GPX…' : 'GPX'}
              </button>
              <button
                type="button"
                disabled={!!exporting || !parseInt(tripId, 10)}
                onClick={() => handleExport('kml')}
                className="px-3 py-2.5 rounded-2xl border border-black/[0.08] text-sm font-bold disabled:opacity-60 hover:bg-slate-50"
              >
                {exporting === 'kml' ? 'KML…' : 'KML'}
              </button>
              <button
                type="button"
                disabled={!points.length || !!exporting}
                onClick={handleDriverReport}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-2xl bg-[#0040df] text-white text-sm font-bold shadow-sm disabled:opacity-60 hover:bg-[#0036bf]"
                title="Έκθεση διαδρομής για τον οδηγό (εκτύπωση / PDF)"
              >
                <span className="material-symbols-outlined text-[18px]">
                  {exporting === 'report' ? 'progress_activity' : 'description'}
                </span>
                {exporting === 'report' ? 'Μέρη στάσεων…' : 'Έκθεση οδηγού'}
              </button>
              <label className="text-sm flex items-center gap-2 ml-auto">
                <span className="text-slate-500 font-semibold">Ταχύτητα</span>
                <input
                  type="range"
                  min={1}
                  max={20}
                  value={speed}
                  onChange={(e) => setSpeed(Number(e.target.value))}
                />
                <span className="font-mono w-8 font-bold text-slate-800">{speed}x</span>
              </label>
            </div>

            <input
              type="range"
              min={0}
              max={Math.max(0, points.length - 1)}
              value={index}
              onMouseDown={() => {
                scrubbing.current = true;
                setPlaying(false);
              }}
              onMouseUp={() => {
                scrubbing.current = false;
              }}
              onChange={(e) => setIndex(Number(e.target.value))}
              className="w-full accent-[#0040df]"
            />

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
              <span className="font-semibold">
                {activeSession ? `Διαδρομή ${activeSession.index}` : 'Όλη η διαδρομή'}
                {liveBufferCount ? ' · ζωντανό GPS' : ''}
              </span>
              {position ? (
                <span className="font-mono">
                  {new Date(position.recorded_at).toLocaleString('el-GR')} ·{' '}
                  <strong className="text-slate-900">{Math.round(position.speed_kmh || 0)} km/h</strong>
                  {formatHeading(position.heading_deg) ? (
                    <> · κατεύθυνση {formatHeading(position.heading_deg)}</>
                  ) : null}
                  {' · '}
                  {formatCoords(position.lat, position.lng)}
                </span>
              ) : null}
            </div>

            {/* Map first — report / charts / stop timeline scroll below. */}
            <div className="relative h-[min(68vh,720px)] rounded-[26px] overflow-hidden border border-black/[0.06] shadow-level-2 ring-1 ring-black/[0.02]">
              <div className="pointer-events-none absolute left-3 top-3 z-[500] max-w-[min(100%-1.5rem,280px)]">
                <ActiveFleetPanel
                  vehicles={liveVehicles}
                  selected={selectedLive}
                  onSelect={loadFromLiveVehicle}
                  variant="overlay"
                />
              </div>
              <MapContainer center={center} zoom={8} className="h-full w-full" scrollWheelZoom>
                <TileLayer
                  attribution={LEAFLET_BASEMAP.attribution}
                  url={LEAFLET_BASEMAP.url}
                  subdomains={LEAFLET_BASEMAP.subdomains}
                  maxZoom={LEAFLET_BASEMAP.maxZoom}
                />
                <FitRoute positions={fitPositions} fitKey={fitKey} />
                {/* When «Όλη η διαδρομή», paint every GPS session so legs with gaps stay visible. */}
                {selectedSessionId === 'all' && sessions.length > 1
                  ? sessions.map((session) =>
                      session.points?.length > 1 ? (
                        <SpeedColoredTrail
                          key={session.id}
                          points={session.points}
                          interactiveHover={false}
                        />
                      ) : null,
                    )
                  : null}
                {selectedSessionId === 'all' && sessions.length <= 1 && points.length > 1 ? (
                  <SpeedColoredTrail points={points} interactiveHover={false} />
                ) : null}
                {selectedSessionId !== 'all' && points.length > 1 ? (
                  <SpeedColoredTrail points={points} interactiveHover={false} />
                ) : null}
                {/* One hover probe for the visible path — speed + ώρα under the cursor. */}
                {points.length > 1 ? <RouteHoverProbe points={points} /> : null}
                {/* Ghost other sessions while one is selected — full day context. */}
                {selectedSessionId !== 'all'
                  ? sessions
                      .filter((s) => s.id !== selectedSessionId && s.points?.length > 1)
                      .map((session) => (
                        <Polyline
                          key={`ghost-${session.id}`}
                          positions={session.points.map((p) => [p.lat, p.lng])}
                          pathOptions={{
                            color: '#94a3b8',
                            weight: 3,
                            opacity: 0.35,
                            lineCap: 'round',
                          }}
                        />
                      ))
                  : null}
                {points[0] ? (
                  <CircleMarker
                    center={[points[0].lat, points[0].lng]}
                    radius={8}
                    pathOptions={{ color: '#16a34a', fillColor: '#22c55e', fillOpacity: 1, weight: 2 }}
                  >
                    <Popup>
                      Μπήκε · {formatDayClock(points[0].recorded_at)}
                      <br />
                      {Math.round(points[0].speed_kmh || 0)} km/h
                      {formatHeading(points[0].heading_deg)
                        ? ` · ${formatHeading(points[0].heading_deg)}`
                        : ''}
                      <br />
                      {formatCoords(points[0].lat, points[0].lng)}
                    </Popup>
                  </CircleMarker>
                ) : null}
                {points.length > 1 ? (
                  <CircleMarker
                    center={[points[points.length - 1].lat, points[points.length - 1].lng]}
                    radius={8}
                    pathOptions={{
                      color: activeSession?.active ? '#0040df' : '#dc2626',
                      fillColor: activeSession?.active ? '#3b82f6' : '#ef4444',
                      fillOpacity: 1,
                      weight: 2,
                    }}
                  >
                    <Popup>
                      {activeSession?.active ? 'Τώρα στον χάρτη' : 'Βγήκε'} ·{' '}
                      {formatDayClock(points[points.length - 1].recorded_at)}
                      <br />
                      {Math.round(points[points.length - 1].speed_kmh || 0)} km/h
                      {formatHeading(points[points.length - 1].heading_deg)
                        ? ` · ${formatHeading(points[points.length - 1].heading_deg)}`
                        : ''}
                      <br />
                      {formatCoords(
                        points[points.length - 1].lat,
                        points[points.length - 1].lng,
                      )}
                    </Popup>
                  </CircleMarker>
                ) : null}
                {position ? (
                  <CircleMarker
                    center={[position.lat, position.lng]}
                    radius={12}
                    pathOptions={{
                      color: speedColor(position.speed_kmh),
                      fillColor: '#0040df',
                      fillOpacity: 1,
                      weight: 3,
                    }}
                  >
                    <Popup>
                      <strong>{Math.round(position.speed_kmh || 0)} km/h</strong>
                      {formatHeading(position.heading_deg)
                        ? ` · ${formatHeading(position.heading_deg)}`
                        : ''}
                      <br />
                      {new Date(position.recorded_at).toLocaleString('el-GR')}
                      <br />
                      {formatCoords(position.lat, position.lng)}
                      <br />
                      {sourceLabel(position.source)}
                    </Popup>
                  </CircleMarker>
                ) : null}
              </MapContainer>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
              <span className="font-bold uppercase tracking-wide text-slate-400">Ταχύτητα</span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-4 rounded-sm" style={{ background: '#94a3b8' }} /> 0–3
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-4 rounded-sm" style={{ background: '#16a34a' }} /> 3–30
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-4 rounded-sm" style={{ background: '#ca8a04' }} /> 30–60
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-4 rounded-sm" style={{ background: '#ea580c' }} /> 60–90
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-4 rounded-sm" style={{ background: '#dc2626' }} /> 90+
              </span>
            </div>

            <RouteAnalyticsCharts
              section="stats"
              points={points}
              index={index}
              totalKm={totalKm}
              maxSpeed={routeStats.maxSpeed || 0}
              movingAvg={routeStats.movingAvg || 0}
              durationMin={routeDurationMin}
              onSelectIndex={(idx) => {
                setPlaying(false);
                setIndex(idx);
              }}
            />

            <FleetExcursionReportPanel
              points={points}
              plate={vehicleCode || ''}
              driverName={driverLabel || ''}
              tripId={parseInt(tripId, 10) || null}
              tripTitle={
                driverLabel
                  ? `Εκδρομή · ${driverLabel}`
                  : vehicleCode
                    ? `Εκδρομή · ${vehicleCode}`
                    : 'Εκδρομή λεωφορείου'
              }
              dateLabel={filterHint || ''}
              sessionLabel={
                activeSession ? `Διαδρομή ${activeSession.index}` : 'Όλη η διαδρομή'
              }
              officeName={officeBrand.name || ''}
              officeLogoUrl={officeBrand.logoUrl || ''}
              onError={(msg) => setError(msg)}
            />

            <RouteAnalyticsCharts
              section="charts"
              points={points}
              index={index}
              totalKm={totalKm}
              maxSpeed={routeStats.maxSpeed || 0}
              movingAvg={routeStats.movingAvg || 0}
              durationMin={routeDurationMin}
              onSelectIndex={(idx) => {
                setPlaying(false);
                setIndex(idx);
              }}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
