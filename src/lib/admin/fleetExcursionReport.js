/**
 * Driver excursion GPS report — stats, stops, altitude, printable handout.
 * Built from route history points (Teltonika / driver app) for the office.
 */

import { reverseGeocodePlace } from '../maps/reverseGeocodeRoad.js';

const EARTH_RADIUS_M = 6_371_000;
const STOP_SPEED_KMH = 3;
const MIN_STOP_DWELL_MS = 90_000;
const MERGE_STOP_M = 100;
const OVERSPEED_KMH = 90;

function toRad(d) {
  return (d * Math.PI) / 180;
}

function haversineM(lat1, lng1, lat2, lng2) {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

function pointTimeMs(p) {
  if (!p?.recorded_at) return NaN;
  const t = new Date(p.recorded_at).getTime();
  return Number.isFinite(t) ? t : NaN;
}

function sortedPoints(points = []) {
  return (Array.isArray(points) ? points : [])
    .filter((p) => Number.isFinite(Number(p?.lat)) && Number.isFinite(Number(p?.lng)))
    .slice()
    .sort((a, b) => {
      const ta = pointTimeMs(a);
      const tb = pointTimeMs(b);
      if (!Number.isFinite(ta) && !Number.isFinite(tb)) return 0;
      if (!Number.isFinite(ta)) return 1;
      if (!Number.isFinite(tb)) return -1;
      return ta - tb;
    });
}

function pathLengthKm(points = []) {
  if (!Array.isArray(points) || points.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    total += haversineM(Number(a.lat), Number(a.lng), Number(b.lat), Number(b.lng));
  }
  return total / 1000;
}

function formatClock(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '—';
  }
}

function formatDate(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('el-GR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
}

export function formatDurationMin(min) {
  if (!Number.isFinite(min) || min < 0) return '—';
  const total = Math.round(min);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h <= 0) return `${m}λ`;
  return m ? `${h}ώ ${String(m).padStart(2, '0')}λ` : `${h}ώ`;
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Detect physical stops: speed below threshold for a sustained dwell,
 * then merge nearby stop clusters.
 */
export function detectGpsStops(
  points = [],
  {
    stopSpeedKmh = STOP_SPEED_KMH,
    minDwellMs = MIN_STOP_DWELL_MS,
    mergeWithinM = MERGE_STOP_M,
  } = {},
) {
  const list = sortedPoints(points);
  if (list.length < 2) return [];

  const raw = [];
  let idleStart = null;
  let idlePoints = [];

  const flushIdle = () => {
    if (!idlePoints.length || !idleStart) {
      idleStart = null;
      idlePoints = [];
      return;
    }
    const end = idlePoints[idlePoints.length - 1];
    const t0 = pointTimeMs(idleStart);
    const t1 = pointTimeMs(end);
    const dwellMs = Number.isFinite(t0) && Number.isFinite(t1) ? t1 - t0 : 0;
    if (dwellMs >= minDwellMs) {
      const lat =
        idlePoints.reduce((s, p) => s + Number(p.lat), 0) / idlePoints.length;
      const lng =
        idlePoints.reduce((s, p) => s + Number(p.lng), 0) / idlePoints.length;
      const alts = idlePoints
        .map((p) => Number(p.altitude_m))
        .filter((n) => Number.isFinite(n));
      raw.push({
        lat,
        lng,
        startedAt: idleStart.recorded_at,
        endedAt: end.recorded_at,
        dwellMin: dwellMs / 60000,
        altitudeM: alts.length
          ? alts.reduce((s, n) => s + n, 0) / alts.length
          : null,
        pointCount: idlePoints.length,
      });
    }
    idleStart = null;
    idlePoints = [];
  };

  for (const p of list) {
    const speed = Number(p.speed_kmh);
    const stopped = Number.isFinite(speed) ? speed < stopSpeedKmh : false;
    if (stopped) {
      if (!idleStart) idleStart = p;
      idlePoints.push(p);
    } else {
      flushIdle();
    }
  }
  flushIdle();

  if (!raw.length) return [];

  const merged = [];
  for (const stop of raw) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      haversineM(prev.lat, prev.lng, stop.lat, stop.lng) <= mergeWithinM
    ) {
      const totalPts = prev.pointCount + stop.pointCount;
      prev.lat = (prev.lat * prev.pointCount + stop.lat * stop.pointCount) / totalPts;
      prev.lng = (prev.lng * prev.pointCount + stop.lng * stop.pointCount) / totalPts;
      prev.endedAt = stop.endedAt;
      prev.dwellMin += stop.dwellMin;
      prev.pointCount = totalPts;
      if (Number.isFinite(stop.altitudeM) && Number.isFinite(prev.altitudeM)) {
        prev.altitudeM = (prev.altitudeM + stop.altitudeM) / 2;
      } else if (Number.isFinite(stop.altitudeM)) {
        prev.altitudeM = stop.altitudeM;
      }
    } else {
      merged.push({ ...stop });
    }
  }

  return merged.map((s, i) => ({
    ...s,
    index: i + 1,
    label: `Στάση ${i + 1}`,
  }));
}

function stopMapsUrl(lat, lng) {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return null;
  return `https://www.openstreetmap.org/?mlat=${la.toFixed(5)}&mlon=${ln.toFixed(5)}#map=17/${la.toFixed(5)}/${ln.toFixed(5)}`;
}

function formatStopAltitude(altitudeM) {
  if (!Number.isFinite(altitudeM)) return null;
  // Many devices report 0 when altitude is missing — don't show fake sea level.
  if (Math.abs(altitudeM) < 0.5) return null;
  return `${Math.round(altitudeM)} m`;
}

/**
 * Attach Nominatim place names to GPS stops (parking / village / road).
 * Sequential + short pause to respect public Nominatim usage.
 */
export async function enrichExcursionStops(stops = [], { signal } = {}) {
  const list = Array.isArray(stops) ? stops : [];
  if (!list.length) return [];
  const out = [];
  for (let i = 0; i < list.length; i += 1) {
    if (signal?.aborted) break;
    const stop = list[i];
    let place = null;
    try {
      place = await reverseGeocodePlace(stop.lat, stop.lng, { signal });
    } catch {
      place = null;
    }
    out.push({
      ...stop,
      placeName: place?.placeName || null,
      placeDetail: place?.placeDetail || null,
      placeLabel: place?.label || place?.placeName || null,
      road: place?.road || null,
      locality: place?.locality || null,
      mapsUrl: stopMapsUrl(stop.lat, stop.lng),
    });
    if (i < list.length - 1) {
      await new Promise((resolve) => {
        setTimeout(resolve, 350);
      });
    }
  }
  return out;
}

export function summarizeAltitude(points = []) {
  const alts = (Array.isArray(points) ? points : [])
    .map((p) => Number(p.altitude_m))
    .filter((n) => Number.isFinite(n));
  if (!alts.length) {
    return {
      available: false,
      minM: null,
      maxM: null,
      startM: null,
      endM: null,
      gainM: 0,
      lossM: 0,
      samples: 0,
    };
  }
  let gain = 0;
  let loss = 0;
  for (let i = 1; i < alts.length; i += 1) {
    const d = alts[i] - alts[i - 1];
    if (d > 0.5) gain += d;
    else if (d < -0.5) loss += -d;
  }
  const minM = Math.min(...alts);
  const maxM = Math.max(...alts);
  // Devices often stamp altitude=0 when missing — treat flat-zero as unavailable.
  const available = !(Math.abs(minM) < 0.5 && Math.abs(maxM) < 0.5);
  return {
    available,
    minM,
    maxM,
    startM: alts[0],
    endM: alts[alts.length - 1],
    gainM: gain,
    lossM: loss,
    samples: alts.length,
  };
}

function downsampleSeries(points, maxSamples = 72) {
  const list = sortedPoints(points);
  if (list.length <= maxSamples) return list;
  const step = list.length / maxSamples;
  const out = [];
  for (let i = 0; i < maxSamples; i += 1) {
    out.push(list[Math.min(list.length - 1, Math.floor(i * step))]);
  }
  if (out[out.length - 1] !== list[list.length - 1]) out.push(list[list.length - 1]);
  return out;
}

/**
 * Aggregate a full driver/office excursion report from GPS breadcrumbs.
 */
export function buildExcursionReport(points = [], meta = {}) {
  const list = sortedPoints(points);
  const first = list[0] || null;
  const last = list[list.length - 1] || null;
  const t0 = pointTimeMs(first);
  const t1 = pointTimeMs(last);
  const durationMin =
    Number.isFinite(t0) && Number.isFinite(t1) && t1 >= t0 ? (t1 - t0) / 60000 : null;

  const speeds = list
    .map((p) => Number(p.speed_kmh))
    .filter((n) => Number.isFinite(n) && n >= 0);
  const movingSpeeds = speeds.filter((n) => n >= STOP_SPEED_KMH);
  const maxSpeed = speeds.length ? Math.max(...speeds) : 0;
  const movingAvg = movingSpeeds.length
    ? movingSpeeds.reduce((s, n) => s + n, 0) / movingSpeeds.length
    : 0;

  let movingMs = 0;
  let stoppedMs = 0;
  let overspeedMs = 0;
  for (let i = 1; i < list.length; i += 1) {
    const a = pointTimeMs(list[i - 1]);
    const b = pointTimeMs(list[i]);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) continue;
    const dt = b - a;
    // Cap gap so overnight holes don't inflate times.
    if (dt > 15 * 60 * 1000) continue;
    const speed = Number(list[i - 1].speed_kmh);
    if (!Number.isFinite(speed) || speed < STOP_SPEED_KMH) stoppedMs += dt;
    else movingMs += dt;
    if (Number.isFinite(speed) && speed >= OVERSPEED_KMH) overspeedMs += dt;
  }
  const trackedMs = movingMs + stoppedMs;
  const overspeedPct = trackedMs > 0 ? (100 * overspeedMs) / trackedMs : 0;

  const stops = detectGpsStops(list);
  const altitude = summarizeAltitude(list);
  const km = pathLengthKm(list);
  const sources = [
    ...new Set(list.map((p) => String(p.source || '').trim()).filter(Boolean)),
  ];
  const sats = list
    .map((p) => Number(p.satellites))
    .filter((n) => Number.isFinite(n) && n > 0);
  const avgSatellites = sats.length
    ? sats.reduce((s, n) => s + n, 0) / sats.length
    : null;

  const series = downsampleSeries(list, 140).map((p, i) => ({
    i,
    lat: Number(p.lat),
    lng: Number(p.lng),
    speed: Number(p.speed_kmh) || 0,
    altitude: Number.isFinite(Number(p.altitude_m)) ? Number(p.altitude_m) : null,
    at: p.recorded_at,
  }));

  return {
    meta: {
      plate: meta.plate || '',
      driverName: meta.driverName || '',
      tripId: meta.tripId || null,
      tripTitle: meta.tripTitle || '',
      officeName: meta.officeName || '',
      officeLogoUrl: meta.officeLogoUrl || '',
      dateLabel: meta.dateLabel || formatDate(first?.recorded_at),
      sessionLabel: meta.sessionLabel || 'Όλη η διαδρομή',
    },
    pointCount: list.length,
    distanceKm: km,
    durationMin,
    startedAt: first?.recorded_at || null,
    endedAt: last?.recorded_at || null,
    startLat: first ? Number(first.lat) : null,
    startLng: first ? Number(first.lng) : null,
    endLat: last ? Number(last.lat) : null,
    endLng: last ? Number(last.lng) : null,
    maxSpeedKmh: maxSpeed,
    movingAvgKmh: movingAvg,
    movingMin: movingMs / 60000,
    stoppedMin: stoppedMs / 60000,
    overspeedPct,
    overspeedThresholdKmh: OVERSPEED_KMH,
    stops,
    stopCount: stops.length,
    longestStopMin: stops.length
      ? Math.max(...stops.map((s) => s.dwellMin))
      : 0,
    altitude,
    sources,
    avgSatellites,
    series,
  };
}

function lon2tile(lon, zoom) {
  return Math.floor(((lon + 180) / 360) * 2 ** zoom);
}

function lat2tile(lat, zoom) {
  const rad = toRad(lat);
  return Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** zoom,
  );
}

function tile2lon(x, z) {
  return (x / 2 ** z) * 360 - 180;
}

function tile2lat(y, z) {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** z;
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

function pickMapZoom(minLat, maxLat, minLng, maxLng, widthPx, heightPx) {
  for (let z = 14; z >= 7; z -= 1) {
    const x0 = lon2tile(minLng, z);
    const x1 = lon2tile(maxLng, z);
    const y0 = lat2tile(maxLat, z);
    const y1 = lat2tile(minLat, z);
    const tilesX = x1 - x0 + 1;
    const tilesY = y1 - y0 + 1;
    if (tilesX * 256 <= widthPx * 1.35 && tilesY * 256 <= heightPx * 1.35 && tilesX * tilesY <= 16) {
      return z;
    }
  }
  return 8;
}

function speedStroke(kmh) {
  const n = Number(kmh) || 0;
  if (n < 3) return '#94a3b8';
  if (n < 40) return '#0ea5e9';
  if (n < 70) return '#0040df';
  if (n < 95) return '#ea580c';
  return '#dc2626';
}

function seriesStats(values) {
  const nums = values.filter((n) => Number.isFinite(n));
  if (!nums.length) return null;
  return {
    min: Math.min(...nums),
    max: Math.max(...nums),
    values: nums,
  };
}

/** Area + smooth-ish line chart with grid and min/max labels. */
function richChartSvg(values, { color = '#0040df', width = 360, height = 148, unit = '' } = {}) {
  const stats = seriesStats(values);
  if (!stats || stats.values.length < 2) return null;
  // Flat zero / tiny noise series looks broken — treat as empty.
  if (stats.max - stats.min < 0.5 && Math.abs(stats.max) < 0.5) return null;
  const padL = 40;
  const padR = 14;
  const padT = 18;
  const padB = 20;
  const span = Math.max(stats.max - stats.min, 1);
  const stepX = (width - padL - padR) / (stats.values.length - 1);
  const pts = stats.values.map((v, i) => {
    const x = padL + i * stepX;
    const y = padT + (1 - (v - stats.min) / span) * (height - padT - padB);
    return [x, y];
  });
  // Catmull-Rom → cubic Bezier for smoother curves
  let line = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
    const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
    const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
    const cp2y = p2[1] - (p3[1] - p1[1]) / 6;
    line += ` C${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  const area = `${line} L${pts[pts.length - 1][0].toFixed(1)} ${(height - padB).toFixed(1)} L${pts[0][0].toFixed(1)} ${(height - padB).toFixed(1)} Z`;
  const mid = (stats.min + stats.max) / 2;
  const gridYs = [stats.max, mid, stats.min].map((v) => {
    const y = padT + (1 - (v - stats.min) / span) * (height - padT - padB);
    return { y, label: `${Math.round(v)}${unit}` };
  });
  const gid = `g${color.replace('#', '')}${Math.round(stats.max)}`;
  const grid = gridYs
    .map(
      (g) => `<line x1="${padL}" y1="${g.y.toFixed(1)}" x2="${width - padR}" y2="${g.y.toFixed(1)}" stroke="#e8eef6" stroke-width="1"/>
      <text x="${padL - 8}" y="${(g.y + 3).toFixed(1)}" text-anchor="end" font-size="9.5" fill="#94a3b8" font-family="system-ui,sans-serif" font-weight="600">${g.label}</text>`,
    )
    .join('');
  const vGrid = [0.25, 0.5, 0.75]
    .map((t) => {
      const x = padL + t * (width - padL - padR);
      return `<line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${(height - padB).toFixed(1)}" stroke="#f1f5f9" stroke-width="1"/>`;
    })
    .join('');

  return `<svg viewBox="0 0 ${width} ${height}" width="100%" role="img">
    <defs>
      <linearGradient id="fill-${gid}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${color}" stop-opacity="0.32"/>
        <stop offset="100%" stop-color="${color}" stop-opacity="0.02"/>
      </linearGradient>
      <filter id="soft-${gid}" x="-10%" y="-10%" width="120%" height="120%">
        <feDropShadow dx="0" dy="1" stdDeviation="1.2" flood-color="${color}" flood-opacity="0.25"/>
      </filter>
    </defs>
    <rect x="${padL}" y="${padT}" width="${(width - padL - padR).toFixed(1)}" height="${(height - padT - padB).toFixed(1)}" rx="10" fill="#f8fafc" opacity="0.65"/>
    ${vGrid}
    ${grid}
    <path d="${area}" fill="url(#fill-${gid})"/>
    <path d="${line}" fill="none" stroke="${color}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" filter="url(#soft-${gid})"/>
    <circle cx="${pts[0][0].toFixed(1)}" cy="${pts[0][1].toFixed(1)}" r="3.2" fill="#fff" stroke="${color}" stroke-width="1.8"/>
    <circle cx="${pts[pts.length - 1][0].toFixed(1)}" cy="${pts[pts.length - 1][1].toFixed(1)}" r="4.2" fill="${color}" stroke="#fff" stroke-width="2"/>
  </svg>`;
}

function chartBlock(title, values, { color, unit, emptyHint } = {}) {
  const svg = richChartSvg(values, { color, unit });
  if (!svg) {
    return `<div class="chart-card chart-card--empty">
      <p class="chart-label">${escapeHtml(title)}</p>
      <p class="chart-empty">${escapeHtml(emptyHint || 'Χωρίς δεδομένα')}</p>
    </div>`;
  }
  const stats = seriesStats(values);
  return `<div class="chart-card">
    <div class="chart-head">
      <p class="chart-label">${escapeHtml(title)}</p>
      <p class="chart-range">${Math.round(stats.min)}${unit || ''} – ${Math.round(stats.max)}${unit || ''}</p>
    </div>
    ${svg}
  </div>`;
}

/**
 * Free basemap tiles (no API key).
 * Esri World Street Map — public ArcGIS Online tiles, z/y/x order.
 * OpenStreetMap as secondary srcset-style fallback via onerror swap.
 */
function freeMapTileUrl(zoom, tx, ty, { fallback = false } = {}) {
  if (fallback) {
    return `https://tile.openstreetmap.org/${zoom}/${tx}/${ty}.png`;
  }
  return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${zoom}/${ty}/${tx}`;
}

/** Painted paper-map backdrop so the panel stays beautiful even if tiles fail. */
function mapPaperBackdrop(width, height) {
  return `<svg class="map-paper" viewBox="0 0 ${width} ${height}" width="100%" height="${height}" aria-hidden="true">
    <defs>
      <linearGradient id="map-land" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#e8f1e4"/>
        <stop offset="45%" stop-color="#dceaf5"/>
        <stop offset="100%" stop-color="#f3efe6"/>
      </linearGradient>
      <pattern id="map-grid" width="48" height="48" patternUnits="userSpaceOnUse">
        <path d="M 48 0 L 0 0 0 48" fill="none" stroke="#94a3b8" stroke-width="0.6" opacity="0.28"/>
      </pattern>
      <radialGradient id="map-glow" cx="50%" cy="40%" r="65%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.55"/>
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="${width}" height="${height}" fill="url(#map-land)"/>
    <rect width="${width}" height="${height}" fill="url(#map-grid)"/>
    <ellipse cx="${(width * 0.55).toFixed(0)}" cy="${(height * 0.42).toFixed(0)}" rx="${(width * 0.42).toFixed(0)}" ry="${(height * 0.38).toFixed(0)}" fill="url(#map-glow)"/>
    <path d="M0 ${(height * 0.72).toFixed(0)} C ${width * 0.2} ${height * 0.62}, ${width * 0.45} ${height * 0.8}, ${width * 0.7} ${height * 0.68} S ${width} ${height * 0.78}, ${width} ${height * 0.74} L ${width} ${height} L 0 ${height} Z" fill="#b7d4ea" opacity="0.35"/>
  </svg>`;
}

/** Free tiles (no API key) + speed-colored route overlay for the printable report. */
function routeMapPanel(series, stops, width = 760, height = 340) {
  const pts = (series || []).filter(
    (p) => Number.isFinite(p.lat) && Number.isFinite(p.lng),
  );
  if (pts.length < 2) {
    return `<div class="map-empty">Δεν υπάρχουν αρκετά GPS σημεία για χάρτη.</div>`;
  }
  const lats = pts.map((p) => p.lat);
  const lngs = pts.map((p) => p.lng);
  let minLat = Math.min(...lats);
  let maxLat = Math.max(...lats);
  let minLng = Math.min(...lngs);
  let maxLng = Math.max(...lngs);
  const padFrac = 0.1;
  const latPad = Math.max((maxLat - minLat) * padFrac, 0.005);
  const lngPad = Math.max((maxLng - minLng) * padFrac, 0.005);
  minLat -= latPad;
  maxLat += latPad;
  minLng -= lngPad;
  maxLng += lngPad;

  const zoom = pickMapZoom(minLat, maxLat, minLng, maxLng, width, height);
  const x0 = lon2tile(minLng, zoom);
  const x1 = lon2tile(maxLng, zoom);
  const y0 = lat2tile(maxLat, zoom);
  const y1 = lat2tile(minLat, zoom);
  const worldLeft = tile2lon(x0, zoom);
  const worldRight = tile2lon(x1 + 1, zoom);
  const worldTop = tile2lat(y0, zoom);
  const worldBottom = tile2lat(y1 + 1, zoom);
  const tileW = (x1 - x0 + 1) * 256;
  const tileH = (y1 - y0 + 1) * 256;

  const tiles = [];
  for (let ty = y0; ty <= y1; ty += 1) {
    for (let tx = x0; tx <= x1; tx += 1) {
      const left = ((tx - x0) * 256 * width) / tileW;
      const top = ((ty - y0) * 256 * height) / tileH;
      const w = (256 * width) / tileW;
      const h = (256 * height) / tileH;
      const primary = freeMapTileUrl(zoom, tx, ty);
      const fallback = freeMapTileUrl(zoom, tx, ty, { fallback: true });
      tiles.push(
        `<img class="map-tile" alt="" decoding="async" referrerpolicy="no-referrer" src="${primary}" data-fallback="${fallback}" onerror="if(this.dataset.fallback){this.src=this.dataset.fallback;this.dataset.fallback='';}else{this.style.opacity=0}" style="left:${left.toFixed(1)}px;top:${top.toFixed(1)}px;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px"/>`,
      );
    }
  }

  const project = (lat, lng) => {
    const x = ((lng - worldLeft) / (worldRight - worldLeft)) * width;
    const y = ((worldTop - lat) / (worldTop - worldBottom)) * height;
    return [x, y];
  };

  const segs = [];
  for (let i = 1; i < pts.length; i += 1) {
    const [x1p, y1p] = project(pts[i - 1].lat, pts[i - 1].lng);
    const [x2p, y2p] = project(pts[i].lat, pts[i].lng);
    const color = speedStroke(pts[i - 1].speed);
    segs.push(
      `<line x1="${x1p.toFixed(1)}" y1="${y1p.toFixed(1)}" x2="${x2p.toFixed(1)}" y2="${y2p.toFixed(1)}" stroke="${color}" stroke-width="4.6" stroke-linecap="round" opacity="0.95"/>`,
    );
  }
  const path = pts
    .map((p, i) => {
      const [x, y] = project(p.lat, p.lng);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');

  const [sx, sy] = project(pts[0].lat, pts[0].lng);
  const [ex, ey] = project(pts[pts.length - 1].lat, pts[pts.length - 1].lng);
  const labelStartX = Math.min(width - 72, Math.max(8, sx + 12));
  const labelEndX = Math.min(width - 56, Math.max(8, ex + 12));
  const stopDots = (stops || [])
    .map((s) => {
      const [x, y] = project(s.lat, s.lng);
      return `<g>
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="10" fill="#0f172a" opacity="0.16"/>
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="6.5" fill="#fff" stroke="#0f172a" stroke-width="2"/>
        <text x="${x.toFixed(1)}" y="${(y + 3.4).toFixed(1)}" text-anchor="middle" font-size="9" font-weight="800" fill="#0f172a" font-family="system-ui,sans-serif">${s.index}</text>
      </g>`;
    })
    .join('');

  return `<div class="map-stage" style="width:100%;height:${height}px">
    ${mapPaperBackdrop(width, height)}
    <div class="map-tiles">${tiles.join('')}</div>
    <div class="map-veil"></div>
    <svg class="map-overlay" viewBox="0 0 ${width} ${height}" width="100%" height="${height}" role="img" aria-label="Χάρτης διαδρομής">
      <defs>
        <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="3.4" result="blur"/>
          <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
        </filter>
        <filter id="label-shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="1" stdDeviation="1.2" flood-color="#0f172a" flood-opacity="0.18"/>
        </filter>
      </defs>
      <path d="${path}" fill="none" stroke="#ffffff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" opacity="0.92"/>
      <g filter="url(#glow)">${segs.join('')}</g>
      <circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="9.5" fill="#16a34a" stroke="#fff" stroke-width="3"/>
      <g filter="url(#label-shadow)">
        <rect x="${labelStartX.toFixed(1)}" y="${(sy - 11).toFixed(1)}" rx="7" ry="7" width="58" height="18" fill="rgba(255,255,255,0.92)"/>
        <text x="${(labelStartX + 29).toFixed(1)}" y="${(sy + 2).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="800" fill="#14532d" font-family="system-ui,sans-serif">Αφετηρία</text>
      </g>
      <circle cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="9.5" fill="#dc2626" stroke="#fff" stroke-width="3"/>
      <g filter="url(#label-shadow)">
        <rect x="${labelEndX.toFixed(1)}" y="${(ey - 11).toFixed(1)}" rx="7" ry="7" width="46" height="18" fill="rgba(255,255,255,0.92)"/>
        <text x="${(labelEndX + 23).toFixed(1)}" y="${(ey + 2).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="800" fill="#7f1d1d" font-family="system-ui,sans-serif">Τέλος</text>
      </g>
      ${stopDots}
    </svg>
    <div class="map-badge">Χάρτης δρόμων · χωρίς API key · χρώμα ταχύτητας</div>
  </div>`;
}

function safeFilePart(value, fallback = 'route') {
  const raw = String(value || '')
    .trim()
    .replace(/[^\w.\-Α-Ωα-ωΆ-Ώά-ώ]+/gu, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return raw.slice(0, 48) || fallback;
}

function triggerHtmlDownload(href, fileName) {
  const a = document.createElement('a');
  a.href = href;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * Build the printable HTML document (no side effects) — useful for tests / download.
 */

function clampPct(n) {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

function sourceChipLabel(src) {
  const s = String(src || '').toLowerCase();
  if (s.includes('teltonika')) return 'Teltonika';
  if (s.includes('live_trail_snapshot')) return 'Ιστορικό trail';
  if (s.includes('live_trail')) return 'Live trail';
  if (s.includes('buffer') || s.includes('app')) return 'App οδηγού';
  return String(src || 'GPS');
}

/** Visual insight hooks under the charts — motion mix, overspeed, stops, sources. */
function metaInsightHtml(report) {
  const alt = report.altitude || {};
  const moving = Number(report.movingMin) || 0;
  const stopped = Number(report.stoppedMin) || 0;
  const tracked = moving + stopped;
  const movePct = tracked > 0 ? clampPct((100 * moving) / tracked) : 0;
  const stopPct = tracked > 0 ? clampPct(100 - movePct) : 0;
  const overPct = clampPct(Number(report.overspeedPct) || 0);
  const altOk =
    Boolean(alt.available) &&
    (Math.abs(Number(alt.maxM) || 0) > 0.5 || Math.abs(Number(alt.minM) || 0) > 0.5);
  const sources = (report.sources || []).map(sourceChipLabel);
  const uniqSources = [...new Set(sources)];
  const longest = formatDurationMin(report.longestStopMin);
  const stopCount = Number(report.stopCount) || 0;
  const topStop = (report.stops || []).slice().sort((a, b) => (b.dwellMin || 0) - (a.dwellMin || 0))[0];
  const stopPlace = topStop?.placeLabel || topStop?.placeName || null;

  const sourceChips = uniqSources.length
    ? uniqSources.map((s) => `<span class="src-chip">${escapeHtml(s)}</span>`).join('')
    : '<span class="src-chip src-chip--muted">Άγνωστη</span>';

  const satLine = Number.isFinite(report.avgSatellites)
    ? `<span class="hook-note">~${Math.round(report.avgSatellites)} δορυφόροι</span>`
    : '';

  const coords = Number.isFinite(report.startLat)
    ? `${report.startLat.toFixed(4)}, ${report.startLng.toFixed(4)} → ${report.endLat.toFixed(4)}, ${report.endLng.toFixed(4)}`
    : '—';

  return `<section class="hooks">
    <article class="hook hook--motion">
      <div class="hook-head">
        <p class="hook-kicker">Μείγμα διαδρομής</p>
        <p class="hook-title">Κίνηση vs στάθμευση</p>
      </div>
      <div class="split-bar" role="img" aria-label="Κίνηση ${movePct}% · Στάση ${stopPct}%">
        <div class="split-bar__move" style="width:${movePct}%"></div>
        <div class="split-bar__stop" style="width:${stopPct}%"></div>
      </div>
      <div class="hook-pair">
        <div>
          <span class="dot dot--move"></span>
          <strong>${escapeHtml(formatDurationMin(moving))}</strong>
          <em>κίνηση</em>
        </div>
        <div>
          <span class="dot dot--stop"></span>
          <strong>${escapeHtml(formatDurationMin(stopped))}</strong>
          <em>στάθμευση</em>
        </div>
      </div>
    </article>

    <article class="hook hook--speed">
      <div class="hook-head">
        <p class="hook-kicker">Ταχύτητα</p>
        <p class="hook-title">≥ ${report.overspeedThresholdKmh} km/h</p>
      </div>
      <div class="gauge">
        <div class="gauge-track">
          <div class="gauge-fill" style="width:${overPct}%"></div>
        </div>
        <p class="gauge-value">${overPct.toFixed(1)}<small>%</small></p>
      </div>
      <p class="hook-note">Μερίδιο χρόνου πάνω από όριο αναφοράς</p>
    </article>

    <article class="hook hook--stops">
      <div class="hook-head">
        <p class="hook-kicker">Στάσεις GPS</p>
        <p class="hook-title">${stopCount} στάσ${stopCount === 1 ? 'η' : 'εις'}</p>
      </div>
      <p class="hook-metric">${escapeHtml(longest)} <span>μεγαλύτερη</span></p>
      ${
        stopPlace
          ? `<p class="hook-place"><span class="pin"></span>${escapeHtml(stopPlace)}</p>`
          : stopCount
            ? '<p class="hook-note">Μέρη στάθμευσης στον πίνακα κάτω</p>'
            : '<p class="hook-note">Χωρίς παρατεταμένη στάση</p>'
      }
    </article>

    <article class="hook hook--alt">
      <div class="hook-head">
        <p class="hook-kicker">Υψόμετρο</p>
        <p class="hook-title">${altOk ? 'Προφίλ διαδρομής' : 'Χωρίς δεδομένα'}</p>
      </div>
      ${
        altOk
          ? `<div class="alt-row">
        <div><em>min</em><strong>${Math.round(alt.minM)} m</strong></div>
        <div><em>max</em><strong>${Math.round(alt.maxM)} m</strong></div>
        <div><em>↑</em><strong>+${Math.round(alt.gainM)} m</strong></div>
        <div><em>↓</em><strong>−${Math.round(alt.lossM)} m</strong></div>
      </div>`
          : `<div class="alt-empty">
        <div class="alt-empty-line"></div>
        <p class="hook-note">Το GPS δεν έστειλε υψόμετρο σε αυτή τη διαδρομή</p>
      </div>`
      }
    </article>

    <article class="hook hook--signal">
      <div class="hook-head">
        <p class="hook-kicker">Πηγή &amp; σήμα</p>
        <p class="hook-title">${report.pointCount.toLocaleString('el-GR')} σημεία</p>
      </div>
      <div class="src-row">${sourceChips}${satLine}</div>
    </article>

    <article class="hook hook--journey">
      <div class="hook-head">
        <p class="hook-kicker">Πορεία</p>
        <p class="hook-title">Αφετηρία → τέλος</p>
      </div>
      <p class="journey-coords mono">${escapeHtml(coords)}</p>
      <div class="journey-line" aria-hidden="true">
        <span class="journey-dot journey-dot--start"></span>
        <span class="journey-path"></span>
        <span class="journey-dot journey-dot--end"></span>
      </div>
    </article>
  </section>`;
}



async function resolveLogoDataUrl(url) {
  const src = String(url || '').trim();
  if (!src) return '';
  if (src.startsWith('data:image/')) return src;
  try {
    const res = await fetch(src, { credentials: 'include' });
    if (!res.ok) return src;
    const blob = await res.blob();
    if (!blob || !String(blob.type || '').startsWith('image/')) return src;
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || src));
      reader.onerror = () => resolve(src);
      reader.readAsDataURL(blob);
    });
  } catch {
    return src;
  }
}

export function buildExcursionReportHtml(report, { autoPrint = false } = {}) {
  if (!report || !report.pointCount) {
    throw new Error('Δεν υπάρχουν δεδομένα GPS για έκθεση.');
  }
  const m = report.meta || {};
  const alt = report.altitude || {};
  const speedValues = (report.series || []).map((p) => p.speed);
  const elevValues = (report.series || [])
    .map((p) => p.altitude)
    .filter((n) => n != null && Number.isFinite(n));

  const stopRows = (report.stops || [])
    .map((s) => {
      const placeTitle = s.placeLabel || s.placeName || 'Άγνωστο μέρος';
      const placeSub = [s.placeDetail, formatStopAltitude(s.altitudeM)]
        .filter(Boolean)
        .join(' · ');
      const maps = s.mapsUrl
        ? `<a class="maps-link" href="${escapeHtml(s.mapsUrl)}" target="_blank" rel="noopener">Χάρτης</a>`
        : '';
      return `<tr>
        <td><span class="stop-badge">${s.index}</span></td>
        <td>
          <strong>${escapeHtml(formatClock(s.startedAt))} – ${escapeHtml(formatClock(s.endedAt))}</strong>
          <div class="stop-sub">${escapeHtml(formatDurationMin(s.dwellMin))} παραμονή</div>
        </td>
        <td>
          <strong>${escapeHtml(placeTitle)}</strong>
          ${placeSub ? `<div class="stop-sub">${escapeHtml(placeSub)}</div>` : ''}
        </td>
        <td class="mono">
          ${Number(s.lat).toFixed(5)}, ${Number(s.lng).toFixed(5)}
          ${maps ? `<div class="stop-sub">${maps}</div>` : ''}
        </td>
      </tr>`;
    })
    .join('');

  const printBoot = autoPrint
    ? `<script>
  window.addEventListener('load', function () {
    setTimeout(function () {
      try { window.focus(); window.print(); } catch (e) {}
    }, 900);
  });
</script>`
    : '';

  return `<!DOCTYPE html>
<html lang="el">
<head>
  <meta charset="utf-8" />
  <title>Έκθεση διαδρομής — ${escapeHtml(m.plate || m.tripTitle || 'GPS')}</title>
  <style>
    :root {
      --ink: #0b1220;
      --muted: #64748b;
      --line: rgba(15, 23, 42, 0.08);
      --blue: #0040df;
      --soft: #f5f8ff;
      --card: rgba(255,255,255,0.86);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      color: var(--ink);
      background:
        radial-gradient(1100px 520px at 8% -8%, #c7dbff 0%, transparent 58%),
        radial-gradient(900px 420px at 100% 0%, #e8eef8 0%, transparent 52%),
        linear-gradient(180deg, #f7f9fc 0%, #ffffff 42%);
      font-family: "SF Pro Display", "Segoe UI", "Helvetica Neue", sans-serif;
    }
    .sheet {
      max-width: 880px;
      margin: 0 auto;
      padding: 30px 30px 44px;
    }
    .brand-bar {
      display: flex;
      align-items: center;
      gap: 14px;
      margin-bottom: 14px;
      padding: 12px 14px;
      border-radius: 20px;
      background: linear-gradient(135deg, #ffffff, #f3f7ff);
      border: 1px solid var(--line);
      box-shadow: 0 10px 28px rgba(15, 23, 42, 0.05);
    }
    .brand-logo {
      display: block;
      height: 52px;
      width: auto;
      max-width: 180px;
      object-fit: contain;
      border-radius: 12px;
      background: #fff;
      padding: 4px 6px;
      border: 1px solid rgba(15,23,42,0.06);
    }
    .brand-copy { min-width: 0; }
    .brand-name {
      margin: 0;
      font-size: 20px;
      font-weight: 800;
      letter-spacing: -0.03em;
      color: var(--ink);
      line-height: 1.15;
    }
    .brand-tag {
      margin: 3px 0 0;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--blue);
    }
    .hero {
      display: flex;
      justify-content: space-between;
      gap: 18px;
      align-items: flex-end;
      padding: 18px 20px;
      border-radius: 24px;
      background: linear-gradient(135deg, rgba(255,255,255,0.92), rgba(236,244,255,0.88));
      border: 1px solid var(--line);
      box-shadow: 0 18px 40px rgba(15, 23, 42, 0.06);
      margin-bottom: 18px;
    }
    .eyebrow {
      font-size: 11px;
      letter-spacing: 0.16em;
      text-transform: uppercase;
      color: var(--blue);
      font-weight: 800;
      margin: 0 0 6px;
    }
    h1 {
      margin: 0;
      font-size: 30px;
      letter-spacing: -0.035em;
      line-height: 1.12;
    }
    .sub {
      margin: 8px 0 0;
      color: var(--muted);
      font-size: 14px;
      line-height: 1.45;
    }
    .stamp {
      text-align: right;
      font-size: 12px;
      color: var(--muted);
      white-space: nowrap;
      padding: 10px 12px;
      border-radius: 16px;
      background: rgba(255,255,255,0.7);
      border: 1px solid var(--line);
    }
    .stamp strong { display: block; color: var(--ink); font-size: 14px; margin-bottom: 2px; }
    .kpis {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 12px;
      margin: 0 0 18px;
    }
    .kpi {
      position: relative;
      overflow: hidden;
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 20px;
      padding: 16px 16px 14px;
      box-shadow: 0 10px 28px rgba(15, 23, 42, 0.05);
    }
    .kpi::after {
      content: "";
      position: absolute;
      inset: auto -20% -40% auto;
      width: 90px; height: 90px;
      border-radius: 999px;
      background: radial-gradient(circle, rgba(0,64,223,0.12), transparent 70%);
    }
    .kpi span {
      display: block;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--muted);
      margin-bottom: 8px;
    }
    .kpi strong {
      position: relative;
      z-index: 1;
      font-size: 26px;
      letter-spacing: -0.04em;
      font-variant-numeric: tabular-nums;
    }
    .kpi em {
      display: block;
      margin-top: 5px;
      font-style: normal;
      font-size: 12px;
      color: var(--muted);
    }
    .map-wrap {
      border: 1px solid var(--line);
      border-radius: 24px;
      overflow: hidden;
      background: #dbe7f5;
      margin-bottom: 10px;
      box-shadow: 0 18px 40px rgba(15, 23, 42, 0.08);
    }
    .map-stage { position: relative; overflow: hidden; background: #dceaf5; }
    .map-paper { position: absolute; inset: 0; display: block; z-index: 0; }
    .map-tiles { position: absolute; inset: 0; z-index: 1; }
    .map-tile { position: absolute; display: block; image-rendering: auto; opacity: 0.92; }
    .map-veil {
      position: absolute; inset: 0; pointer-events: none; z-index: 2;
      background:
        radial-gradient(120% 80% at 50% 0%, rgba(255,255,255,0.18), transparent 55%),
        linear-gradient(180deg, rgba(255,255,255,0.05), rgba(15,23,42,0.1));
    }
    .map-overlay { position: relative; display: block; z-index: 3; }
    .map-badge {
      position: absolute; left: 12px; bottom: 12px; z-index: 4;
      font-size: 10px; font-weight: 700; letter-spacing: 0.04em;
      color: #334155; background: rgba(255,255,255,0.9);
      border: 1px solid rgba(15,23,42,0.08); border-radius: 999px;
      padding: 5px 10px;
      box-shadow: 0 4px 14px rgba(15,23,42,0.08);
    }
    .map-empty { padding: 56px; text-align: center; color: var(--muted); }
    .legend {
      display: flex; flex-wrap: wrap; gap: 10px 14px; align-items: center;
      font-size: 12px; color: var(--muted); margin: 0 0 16px; font-weight: 600;
    }
    .legend i { display: inline-block; width: 10px; height: 10px; border-radius: 999px; margin-right: 4px; vertical-align: middle; }
    .legend .swatch { display: inline-block; width: 18px; height: 4px; border-radius: 999px; margin-right: 4px; vertical-align: middle; }
    .charts {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-bottom: 20px;
    }
    .chart-card {
      border: 1px solid var(--line);
      border-radius: 20px;
      padding: 14px 14px 10px;
      background: var(--card);
      box-shadow: 0 10px 28px rgba(15, 23, 42, 0.04);
      min-height: 180px;
    }
    .chart-card--empty { display: flex; flex-direction: column; justify-content: center; }
    .chart-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 4px; }
    .chart-label {
      margin: 0;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--muted);
    }
    .chart-range { margin: 0; font-size: 11px; font-weight: 700; color: #334155; font-variant-numeric: tabular-nums; }
    .chart-empty { margin: 18px 0 8px; color: var(--muted); font-size: 13px; }
    h2 {
      margin: 10px 0 12px;
      font-size: 16px;
      letter-spacing: -0.02em;
    }
    .hooks {
      display: grid;
      grid-template-columns: 1.2fr 1fr;
      gap: 12px;
      margin: 4px 0 22px;
    }
    .hook {
      position: relative;
      overflow: hidden;
      border-radius: 20px;
      border: 1px solid var(--line);
      background: linear-gradient(160deg, rgba(255,255,255,0.96), rgba(245,248,255,0.9));
      box-shadow: 0 12px 28px rgba(15, 23, 42, 0.05);
      padding: 14px 16px 14px;
      min-height: 118px;
    }
    .hook--motion { grid-column: 1 / -1; }
    .hook-kicker {
      margin: 0;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--muted);
    }
    .hook-title {
      margin: 4px 0 0;
      font-size: 16px;
      font-weight: 800;
      letter-spacing: -0.03em;
    }
    .hook-head { margin-bottom: 10px; }
    .hook-note { margin: 8px 0 0; font-size: 12px; color: var(--muted); }
    .hook-metric {
      margin: 0;
      font-size: 28px;
      font-weight: 800;
      letter-spacing: -0.04em;
      font-variant-numeric: tabular-nums;
    }
    .hook-metric span {
      display: inline-block;
      margin-left: 6px;
      font-size: 12px;
      font-weight: 700;
      color: var(--muted);
      letter-spacing: 0;
      vertical-align: middle;
    }
    .hook-place {
      margin: 8px 0 0;
      font-size: 13px;
      font-weight: 700;
      color: #0f172a;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .pin {
      width: 8px; height: 8px;
      border-radius: 999px;
      background: #dc2626;
      box-shadow: 0 0 0 3px rgba(220,38,38,0.18);
      flex-shrink: 0;
    }
    .split-bar {
      display: flex;
      height: 14px;
      border-radius: 999px;
      overflow: hidden;
      background: #e2e8f0;
      box-shadow: inset 0 1px 2px rgba(15,23,42,0.08);
    }
    .split-bar__move { background: linear-gradient(90deg, #0ea5e9, #0040df); min-width: 0; }
    .split-bar__stop { background: linear-gradient(90deg, #f59e0b, #ea580c); min-width: 0; }
    .hook-pair {
      display: flex;
      justify-content: space-between;
      gap: 16px;
      margin-top: 12px;
    }
    .hook-pair strong { display: block; font-size: 18px; letter-spacing: -0.03em; }
    .hook-pair em { font-style: normal; font-size: 11px; color: var(--muted); font-weight: 700; }
    .dot {
      display: inline-block;
      width: 8px; height: 8px;
      border-radius: 999px;
      margin-right: 6px;
      vertical-align: middle;
    }
    .dot--move { background: #0040df; }
    .dot--stop { background: #ea580c; }
    .gauge { display: flex; align-items: center; gap: 12px; }
    .gauge-track {
      flex: 1;
      height: 12px;
      border-radius: 999px;
      background: #eef2ff;
      overflow: hidden;
    }
    .gauge-fill {
      height: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, #22c55e, #eab308, #ef4444);
    }
    .gauge-value {
      margin: 0;
      font-size: 26px;
      font-weight: 800;
      letter-spacing: -0.04em;
      font-variant-numeric: tabular-nums;
      min-width: 4.2rem;
      text-align: right;
    }
    .gauge-value small { font-size: 14px; color: var(--muted); margin-left: 1px; }
    .alt-row {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
    }
    .alt-row em { display: block; font-style: normal; font-size: 10px; font-weight: 800; color: var(--muted); text-transform: uppercase; letter-spacing: 0.08em; }
    .alt-row strong { font-size: 15px; letter-spacing: -0.02em; }
    .alt-empty { padding-top: 4px; }
    .alt-empty-line {
      height: 10px;
      border-radius: 999px;
      background: repeating-linear-gradient(90deg, #e2e8f0 0 10px, transparent 10px 18px);
      margin-bottom: 8px;
    }
    .src-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .src-chip {
      display: inline-flex;
      align-items: center;
      border-radius: 999px;
      padding: 5px 10px;
      font-size: 11px;
      font-weight: 800;
      background: #eff6ff;
      color: #1d4ed8;
      border: 1px solid #dbeafe;
    }
    .src-chip--muted { background: #f8fafc; color: #64748b; border-color: #e2e8f0; }
    .journey-coords { margin: 0 0 10px; font-size: 12px; color: #334155; word-break: break-all; }
    .journey-line {
      display: flex;
      align-items: center;
      gap: 0;
      margin-top: 4px;
    }
    .journey-dot {
      width: 12px; height: 12px;
      border-radius: 999px;
      border: 2px solid #fff;
      box-shadow: 0 0 0 1px rgba(15,23,42,0.12);
      flex-shrink: 0;
    }
    .journey-dot--start { background: #16a34a; }
    .journey-dot--end { background: #dc2626; }
    .journey-path {
      flex: 1;
      height: 3px;
      margin: 0 2px;
      border-radius: 999px;
      background: linear-gradient(90deg, #16a34a, #0040df, #dc2626);
      opacity: 0.85;
    }
    .extra {
      position: relative;
      overflow: hidden;
    }
    .extra::before {
      content: "";
      position: absolute;
      inset: auto -30% -50% auto;
      width: 110px; height: 110px;
      border-radius: 999px;
      background: radial-gradient(circle, rgba(0,64,223,0.12), transparent 70%);
    }
    table {
      width: 100%;
      border-collapse: separate;
      border-spacing: 0;
      font-size: 13px;
      margin-bottom: 8px;
      overflow: hidden;
      border-radius: 16px;
      border: 1px solid var(--line);
      background: #fff;
    }
    th, td {
      border-bottom: 1px solid var(--line);
      padding: 11px 10px;
      text-align: left;
      vertical-align: middle;
    }
    tr:last-child td { border-bottom: 0; }
    th {
      font-size: 10px;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--muted);
      background: #f8fafc;
    }
    .mono { font-variant-numeric: tabular-nums; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
    .stop-badge {
      display: inline-flex;
      width: 22px; height: 22px;
      align-items: center; justify-content: center;
      border-radius: 999px;
      background: #0f172a;
      color: #fff;
      font-size: 11px;
      font-weight: 700;
    }
    .extras {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 10px;
      margin: 18px 0 10px;
    }
    .extra {
      border-radius: 18px;
      border: 1px solid var(--line);
      padding: 14px;
      background: linear-gradient(180deg, #ffffff, #f7faff);
      box-shadow: 0 8px 22px rgba(15, 23, 42, 0.04);
    }
    .extra strong { display: block; font-size: 16px; margin-top: 6px; letter-spacing: -0.02em; }
    .extra span { font-size: 10px; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted); }
    .foot {
      margin-top: 28px;
      padding-top: 14px;
      border-top: 1px solid var(--line);
      font-size: 11px;
      color: var(--muted);
      display: flex;
      justify-content: space-between;
      gap: 12px;
    }
    .empty-stops { color: var(--muted); font-size: 13px; padding: 8px 0 16px; }
    .stop-intro { margin: -4px 0 12px; font-size: 12px; color: var(--muted); }
    .stop-sub { margin-top: 3px; font-size: 11px; color: var(--muted); font-weight: 500; }
    .maps-link {
      color: var(--blue); font-weight: 700; text-decoration: none;
      border-bottom: 1px solid rgba(0,64,223,0.25);
    }
    table td strong { font-weight: 700; }
    @media print {
      body { background: #fff; }
      .sheet { padding: 0; max-width: none; }
      .kpi, .chart-card, .map-wrap, .extra, .hero { break-inside: avoid; box-shadow: none; }
      .map-tile { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
    @media (max-width: 720px) {
      .kpis, .charts, .extras, .hooks { grid-template-columns: 1fr 1fr; }
      .hook--motion { grid-column: auto; }
      .hero { flex-direction: column; align-items: flex-start; }
      .stamp { text-align: left; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    ${
      m.officeLogoUrl || m.officeName
        ? `<div class="brand-bar">
      ${
        m.officeLogoUrl
          ? `<img class="brand-logo" src="${escapeHtml(m.officeLogoUrl)}" alt="${escapeHtml(m.officeName || 'Λογότυπο γραφείου')}" />`
          : ''
      }
      <div class="brand-copy">
        <p class="brand-name">${escapeHtml(m.officeName || 'Γραφείο')}</p>
        <p class="brand-tag">Έκθεση οδηγού · GPS εκδρομής</p>
      </div>
    </div>`
        : ''
    }
    <header class="hero">
      <div>
        <p class="eyebrow">${escapeHtml(m.officeName || 'Γραφείο')} · Έκθεση οδηγού</p>
        <h1>${escapeHtml(m.tripTitle || m.sessionLabel || 'Διαδρομή εκδρομής')}</h1>
        <p class="sub">
          ${escapeHtml(m.dateLabel || '')}
          ${m.plate ? ` · Λεωφορείο <strong>${escapeHtml(m.plate)}</strong>` : ''}
          ${m.driverName ? ` · Οδηγός <strong>${escapeHtml(m.driverName)}</strong>` : ''}
          ${m.tripId ? ` · Δρομολόγιο #${escapeHtml(String(m.tripId))}` : ''}
        </p>
      </div>
      <div class="stamp">
        <strong>Για το γραφείο → οδηγό</strong>
        Εκτύπωση ${escapeHtml(new Date().toLocaleString('el-GR'))}<br/>
        ${escapeHtml(m.sessionLabel || '')}
      </div>
    </header>

    <section class="kpis">
      <div class="kpi"><span>Απόσταση</span><strong>${report.distanceKm.toFixed(1)}</strong><em>χλμ</em></div>
      <div class="kpi"><span>Διάρκεια</span><strong>${escapeHtml(formatDurationMin(report.durationMin))}</strong><em>${escapeHtml(formatClock(report.startedAt))} – ${escapeHtml(formatClock(report.endedAt))}</em></div>
      <div class="kpi"><span>Μέση κίνηση</span><strong>${Math.round(report.movingAvgKmh)}</strong><em>km/h</em></div>
      <div class="kpi"><span>Μέγιστη</span><strong>${Math.round(report.maxSpeedKmh)}</strong><em>km/h</em></div>
    </section>

    <div class="map-wrap">
      ${routeMapPanel(report.series, report.stops)}
    </div>
    <p class="legend">
      <i style="background:#16a34a"></i> Αφετηρία
      &nbsp;<i style="background:#dc2626"></i> Τέλος
      &nbsp;<i style="background:#0f172a"></i> Στάσεις GPS
      &nbsp;<span class="swatch" style="background:#0ea5e9"></span> Αργά
      &nbsp;<span class="swatch" style="background:#0040df"></span> Κανονικά
      &nbsp;<span class="swatch" style="background:#ea580c"></span> Γρήγορα
      &nbsp;<span class="swatch" style="background:#dc2626"></span> Υψηλή
    </p>

    <div class="charts">
      ${chartBlock('Ταχύτητα στο χρόνο', speedValues, { color: '#0040df', unit: ' km/h' })}
      ${chartBlock('Υψόμετρο', elevValues, {
        color: '#0f766e',
        unit: ' m',
        emptyHint: 'Χωρίς δεδομένα υψομέτρου στο GPS',
      })}
    </div>

    ${metaInsightHtml(report)}

    <h2>Στάσεις που έκανε το λεωφορείο</h2>
    <p class="stop-intro">Μέρη στάθμευσης από GPS (όνομα δρόμου / χωριού μέσω OpenStreetMap).</p>
    ${
      stopRows
        ? `<table>
      <thead>
        <tr>
          <th>#</th>
          <th>Ώρα &amp; παραμονή</th>
          <th>Μέρος στάθμευσης</th>
          <th>Συντεταγμένες</th>
        </tr>
      </thead>
      <tbody>${stopRows}</tbody>
    </table>`
        : '<p class="empty-stops">Δεν εντοπίστηκαν στάσεις με παραμονή ≥ 1,5 λεπτό κάτω από 3 km/h.</p>'
    }

    <section class="extras">
      <div class="extra">
        <span>Ενέργεια διαδρομής</span>
        <strong>${
          report.movingMin > 0 && report.distanceKm > 0
            ? `${(report.distanceKm / (report.movingMin / 60)).toFixed(0)} km/h ρυθμός`
            : '—'
        }</strong>
      </div>
      <div class="extra">
        <span>Ποιότητα σήματος</span>
        <strong>${
          Number.isFinite(report.avgSatellites)
            ? report.avgSatellites >= 8
              ? 'Καλή'
              : report.avgSatellites >= 5
                ? 'Μέτρια'
                : 'Αδύναμη'
            : report.sources.length
              ? 'Διαθέσιμη'
              : 'Άγνωστη'
        }</strong>
      </div>
      <div class="extra">
        <span>Για τον οδηγό</span>
        <strong>Κρατήστε το φύλλο στο φάκελο βάρδιας</strong>
      </div>
    </section>

    <footer class="foot">
      <span>Εμπιστευτικό — εσωτερική χρήση γραφείου / οδηγών. Τα δεδομένα προέρχονται από GPS στόλου.</span>
      <span>${escapeHtml(m.officeName || 'Γραφείο')}</span>
    </footer>
  </div>
  ${printBoot}
</body>
</html>`;
}

/**
 * Open a branded printable HTML report for the office → driver handoff.
 * Uses a Blob URL (not document.write + noopener — that returns null in Chrome).
 * Falls back to downloading the HTML if the popup is blocked.
 * Enriches GPS stops with place names (Nominatim) before opening.
 */
export async function exportExcursionReportHtml(
  report,
  { autoPrint = true, downloadOnly = false, signal } = {},
) {
  let enriched = report;
  try {
    if (report?.stops?.length) {
      const stops = await enrichExcursionStops(report.stops, { signal });
      enriched = { ...report, stops };
    }
  } catch {
    enriched = report;
  }

  try {
    const logoSrc = enriched?.meta?.officeLogoUrl;
    if (logoSrc) {
      const embedded = await resolveLogoDataUrl(logoSrc);
      if (embedded) {
        enriched = {
          ...enriched,
          meta: { ...(enriched.meta || {}), officeLogoUrl: embedded },
        };
      }
    }
  } catch {
    /* keep remote logo URL */
  }

  const html = buildExcursionReportHtml(enriched, { autoPrint });
  const m = enriched.meta || {};
  const fileName = `ekthesi-odigou-${safeFilePart(m.plate || m.tripTitle)}-${safeFilePart(
    m.dateLabel || 'mera',
    'mera',
  )}.html`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const href = URL.createObjectURL(blob);

  const revokeLater = () => {
    window.setTimeout(() => {
      try {
        URL.revokeObjectURL(href);
      } catch {
        /* ignore */
      }
    }, 120_000);
  };

  if (downloadOnly) {
    triggerHtmlDownload(href, fileName);
    revokeLater();
    return { mode: 'download', href, fileName, report: enriched };
  }

  // Do NOT pass noopener in the features string — Chrome then returns null
  // even when the tab opens, and we cannot fall back cleanly.
  let win = null;
  try {
    win = window.open(href, '_blank');
  } catch {
    win = null;
  }

  if (!win) {
    triggerHtmlDownload(href, fileName);
    revokeLater();
    return { mode: 'download', href, fileName, report: enriched };
  }

  try {
    win.opener = null;
  } catch {
    /* ignore */
  }
  try {
    win.focus();
  } catch {
    /* ignore */
  }
  revokeLater();
  return { mode: 'window', href, fileName, win, report: enriched };
}
