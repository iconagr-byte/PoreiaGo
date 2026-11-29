/**
 * Driver excursion GPS report — stats, stops, altitude, printable handout.
 * Built from route history points (Teltonika / driver app) for the office.
 */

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
  return {
    available: true,
    minM: Math.min(...alts),
    maxM: Math.max(...alts),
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

  const series = downsampleSeries(list, 80).map((p, i) => ({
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
      officeName: meta.officeName || 'PoreiaGo',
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

function sparklinePath(values, width, height, pad = 4) {
  const nums = values.filter((n) => Number.isFinite(n));
  if (nums.length < 2) return '';
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = max - min || 1;
  const stepX = (width - pad * 2) / (nums.length - 1);
  return nums
    .map((v, i) => {
      const x = pad + i * stepX;
      const y = pad + (1 - (v - min) / span) * (height - pad * 2);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
}

function routeMapSvg(series, stops, width = 640, height = 280) {
  const pts = (series || []).filter(
    (p) => Number.isFinite(p.lat) && Number.isFinite(p.lng),
  );
  if (pts.length < 2) {
    return `<div class="map-empty">Δεν υπάρχουν αρκετά GPS σημεία για χάρτη.</div>`;
  }
  const lats = pts.map((p) => p.lat);
  const lngs = pts.map((p) => p.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const pad = 18;
  const latSpan = maxLat - minLat || 0.001;
  const lngSpan = maxLng - minLng || 0.001;
  // Keep aspect roughly geographic
  const midLat = (minLat + maxLat) / 2;
  const lngScale = Math.cos(toRad(midLat)) || 1;
  const geoW = lngSpan * lngScale;
  const geoH = latSpan;
  const boxW = width - pad * 2;
  const boxH = height - pad * 2;
  const scale = Math.min(boxW / geoW, boxH / geoH);
  const usedW = geoW * scale;
  const usedH = geoH * scale;
  const ox = pad + (boxW - usedW) / 2;
  const oy = pad + (boxH - usedH) / 2;

  const project = (lat, lng) => {
    const x = ox + (lng - minLng) * lngScale * scale;
    const y = oy + (maxLat - lat) * scale;
    return [x, y];
  };

  const path = pts
    .map((p, i) => {
      const [x, y] = project(p.lat, p.lng);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');

  const [sx, sy] = project(pts[0].lat, pts[0].lng);
  const [ex, ey] = project(pts[pts.length - 1].lat, pts[pts.length - 1].lng);
  const stopDots = (stops || [])
    .map((s) => {
      const [x, y] = project(s.lat, s.lng);
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5.5" fill="#fff" stroke="#0f172a" stroke-width="2"/>
        <text x="${x.toFixed(1)}" y="${(y - 9).toFixed(1)}" text-anchor="middle" font-size="9" font-weight="700" fill="#0f172a">${s.index}</text>`;
    })
    .join('');

  return `<svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="Χάρτης διαδρομής">
    <defs>
      <linearGradient id="sea" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#e8f1fb"/>
        <stop offset="100%" stop-color="#f7fafc"/>
      </linearGradient>
    </defs>
    <rect width="${width}" height="${height}" rx="18" fill="url(#sea)"/>
    <path d="${path}" fill="none" stroke="#0040df" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" opacity="0.92"/>
    <circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="7" fill="#16a34a" stroke="#fff" stroke-width="2"/>
    <circle cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="7" fill="#dc2626" stroke="#fff" stroke-width="2"/>
    ${stopDots}
  </svg>`;
}

function chartBlock(title, pathD, color) {
  if (!pathD) return '';
  return `<div class="chart-card">
    <p class="chart-label">${escapeHtml(title)}</p>
    <svg viewBox="0 0 320 72" width="100%" height="72" preserveAspectRatio="none">
      <path d="${pathD}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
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
export function buildExcursionReportHtml(report, { autoPrint = false } = {}) {
  if (!report || !report.pointCount) {
    throw new Error('Δεν υπάρχουν δεδομένα GPS για έκθεση.');
  }
  const m = report.meta || {};
  const alt = report.altitude || {};
  const speedPath = sparklinePath(
    (report.series || []).map((p) => p.speed),
    320,
    72,
  );
  const elevPath = sparklinePath(
    (report.series || []).map((p) => p.altitude).filter((n) => n != null),
    320,
    72,
  );

  const stopRows = (report.stops || [])
    .map(
      (s) => `<tr>
        <td><span class="stop-badge">${s.index}</span></td>
        <td>${escapeHtml(formatClock(s.startedAt))} – ${escapeHtml(formatClock(s.endedAt))}</td>
        <td>${escapeHtml(formatDurationMin(s.dwellMin))}</td>
        <td class="mono">${Number(s.lat).toFixed(5)}, ${Number(s.lng).toFixed(5)}</td>
        <td>${Number.isFinite(s.altitudeM) ? `${Math.round(s.altitudeM)} m` : '—'}</td>
      </tr>`,
    )
    .join('');

  const printBoot = autoPrint
    ? `<script>
  window.addEventListener('load', function () {
    setTimeout(function () {
      try { window.focus(); window.print(); } catch (e) {}
    }, 350);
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
      --ink: #0f172a;
      --muted: #64748b;
      --line: #e2e8f0;
      --blue: #0040df;
      --soft: #f8fafc;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      color: var(--ink);
      background:
        radial-gradient(1200px 500px at 10% -10%, #dbeafe 0%, transparent 55%),
        radial-gradient(900px 400px at 100% 0%, #e2e8f0 0%, transparent 50%),
        #fff;
      font-family: "SF Pro Display", "Segoe UI", "Helvetica Neue", sans-serif;
    }
    .sheet {
      max-width: 820px;
      margin: 0 auto;
      padding: 28px 28px 40px;
    }
    .hero {
      display: flex;
      justify-content: space-between;
      gap: 16px;
      align-items: flex-end;
      border-bottom: 1px solid var(--line);
      padding-bottom: 18px;
      margin-bottom: 22px;
    }
    .eyebrow {
      font-size: 11px;
      letter-spacing: 0.16em;
      text-transform: uppercase;
      color: var(--blue);
      font-weight: 700;
      margin: 0 0 6px;
    }
    h1 {
      margin: 0;
      font-size: 28px;
      letter-spacing: -0.03em;
      line-height: 1.15;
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
    }
    .stamp strong { display: block; color: var(--ink); font-size: 14px; margin-bottom: 2px; }
    .kpis {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 10px;
      margin: 18px 0 22px;
    }
    .kpi {
      background: var(--soft);
      border: 1px solid var(--line);
      border-radius: 16px;
      padding: 14px 14px 12px;
    }
    .kpi span {
      display: block;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--muted);
      margin-bottom: 6px;
    }
    .kpi strong {
      font-size: 22px;
      letter-spacing: -0.03em;
      font-variant-numeric: tabular-nums;
    }
    .kpi em {
      display: block;
      margin-top: 4px;
      font-style: normal;
      font-size: 12px;
      color: var(--muted);
    }
    .map-wrap {
      border: 1px solid var(--line);
      border-radius: 20px;
      overflow: hidden;
      background: #fff;
      margin-bottom: 18px;
    }
    .map-empty { padding: 48px; text-align: center; color: var(--muted); }
    .charts {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-bottom: 22px;
    }
    .chart-card {
      border: 1px solid var(--line);
      border-radius: 16px;
      padding: 12px 14px 8px;
      background: #fff;
    }
    .chart-label {
      margin: 0 0 6px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--muted);
    }
    h2 {
      margin: 8px 0 10px;
      font-size: 15px;
      letter-spacing: -0.02em;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px 18px;
      font-size: 13px;
      margin-bottom: 20px;
    }
    .meta-grid dt { color: var(--muted); font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; }
    .meta-grid dd { margin: 2px 0 0; font-weight: 600; }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
      margin-bottom: 8px;
    }
    th, td {
      border-bottom: 1px solid var(--line);
      padding: 10px 8px;
      text-align: left;
      vertical-align: middle;
    }
    th {
      font-size: 10px;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--muted);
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
      border-radius: 14px;
      border: 1px dashed #cbd5e1;
      padding: 12px;
      background: #fff;
    }
    .extra strong { display: block; font-size: 16px; margin-top: 4px; letter-spacing: -0.02em; }
    .extra span { font-size: 10px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted); }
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
    .legend { font-size: 12px; color: var(--muted); margin: 0 0 14px; }
    .legend i { display: inline-block; width: 10px; height: 10px; border-radius: 999px; margin-right: 4px; vertical-align: middle; }
    .empty-stops { color: var(--muted); font-size: 13px; padding: 8px 0 16px; }
    @media print {
      body { background: #fff; }
      .sheet { padding: 0; max-width: none; }
      .kpi, .chart-card, .map-wrap, .extra { break-inside: avoid; }
    }
    @media (max-width: 720px) {
      .kpis, .charts, .extras, .meta-grid { grid-template-columns: 1fr 1fr; }
      .hero { flex-direction: column; align-items: flex-start; }
      .stamp { text-align: left; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <header class="hero">
      <div>
        <p class="eyebrow">${escapeHtml(m.officeName || 'PoreiaGo')} · Έκθεση οδηγού</p>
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
      ${routeMapSvg(report.series, report.stops)}
    </div>
    <p class="legend">
      <i style="background:#16a34a"></i> Αφετηρία
      &nbsp;&nbsp;<i style="background:#dc2626"></i> Τέλος
      &nbsp;&nbsp;<i style="background:#0f172a"></i> Στάσεις GPS
      &nbsp;&nbsp;<span style="color:#0040df">━━</span> Διαδρομή
    </p>

    <div class="charts">
      ${chartBlock('Ταχύτητα στο χρόνο', speedPath, '#0040df')}
      ${chartBlock('Υψόμετρο', elevPath, '#0f766e')}
    </div>

    <dl class="meta-grid">
      <div><dt>Κίνηση</dt><dd>${escapeHtml(formatDurationMin(report.movingMin))}</dd></div>
      <div><dt>Στάθμευση / στάσεις</dt><dd>${escapeHtml(formatDurationMin(report.stoppedMin))}</dd></div>
      <div><dt>Στάσεις GPS</dt><dd>${report.stopCount}</dd></div>
      <div><dt>Μεγαλύτερη στάση</dt><dd>${escapeHtml(formatDurationMin(report.longestStopMin))}</dd></div>
      <div><dt>Υψόμετρο min / max</dt><dd>${
        alt.available
          ? `${Math.round(alt.minM)} m · ${Math.round(alt.maxM)} m`
          : '— (χωρίς δεδομένα)'
      }</dd></div>
      <div><dt>Ανάβαση / κατάβαση</dt><dd>${
        alt.available
          ? `+${Math.round(alt.gainM)} m / −${Math.round(alt.lossM)} m`
          : '—'
      }</dd></div>
      <div><dt>Χρόνος ≥ ${report.overspeedThresholdKmh} km/h</dt><dd>${report.overspeedPct.toFixed(1)}%</dd></div>
      <div><dt>Πηγή GPS</dt><dd>${
        report.sources.length ? escapeHtml(report.sources.join(', ')) : '—'
      }${
        Number.isFinite(report.avgSatellites)
          ? ` · ~${Math.round(report.avgSatellites)} δορυφόροι`
          : ''
      }</dd></div>
      <div><dt>Σημεία GPS</dt><dd>${report.pointCount}</dd></div>
      <div><dt>Συντεταγμένες</dt><dd class="mono">${
        Number.isFinite(report.startLat)
          ? `${report.startLat.toFixed(4)}, ${report.startLng.toFixed(4)} → ${report.endLat.toFixed(4)}, ${report.endLng.toFixed(4)}`
          : '—'
      }</dd></div>
    </dl>

    <h2>Στάσεις που έκανε το λεωφορείο</h2>
    ${
      stopRows
        ? `<table>
      <thead>
        <tr>
          <th>#</th>
          <th>Ώρα</th>
          <th>Παραμονή</th>
          <th>Θέση</th>
          <th>Υψόμετρο</th>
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
      <span>${escapeHtml(m.officeName || 'PoreiaGo')}</span>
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
 */
export function exportExcursionReportHtml(
  report,
  { autoPrint = true, downloadOnly = false } = {},
) {
  const html = buildExcursionReportHtml(report, { autoPrint });
  const m = report.meta || {};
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
    return { mode: 'download', href, fileName };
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
    return { mode: 'download', href, fileName };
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
  return { mode: 'window', href, fileName, win };
}
