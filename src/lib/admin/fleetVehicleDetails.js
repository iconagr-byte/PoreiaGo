/** Shared labels for live fleet vehicle popups / cards. */

// ~5KB square thumb — NEVER use the 2MB hero PNG as a map avatar.
export const DEFAULT_FLEET_BUS_IMAGE = '/images/fleet-bus-thumb.jpg';

const PLACEHOLDER_FLEET_IMAGES = [
  'hero-bus-achillio',
  'fleet-bus-neutral',
  'fleet-bus-thumb',
];

export function isPlaceholderFleetImage(url) {
  const raw = String(url || '').trim();
  if (!raw) return true;
  return PLACEHOLDER_FLEET_IMAGES.some((token) => raw.includes(token));
}

/** Uploaded vehicle photo, or '' when the office has not added one. */
export function resolveFleetVehiclePhotoUrl(vehicle) {
  if (!vehicle) return '';
  const overlay = vehicle.rental_overlay || {};
  const candidates = [
    overlay.photo_urls?.[0],
    overlay.photo_url,
    vehicle.vehicle_image_url,
    vehicle.vehicleImageUrl,
    vehicle.vehicle_photo_url,
    vehicle.photo_urls?.[0],
  ];
  for (const raw of candidates) {
    const url = String(raw || '').trim();
    if (url && !isPlaceholderFleetImage(url)) return url;
  }
  return '';
}

export function resolveFleetMarkerImage(vehicle) {
  const photo = resolveFleetVehiclePhotoUrl(vehicle);
  if (photo) return photo;
  const raw =
    vehicle?.vehicle_image_url ||
    vehicle?.vehicleImageUrl ||
    '';
  // Guard against accidentally pointing markers at the huge hero asset.
  if (!raw || String(raw).includes('hero-bus-achillio')) {
    return DEFAULT_FLEET_BUS_IMAGE;
  }
  return raw;
}

/** CAR / VAN / MINIBUS / BUS for silhouette fallbacks. */
export function resolveFleetVehicleKind(vehicle) {
  const rental = Boolean(vehicle?.is_rental || vehicle?.rental_overlay);
  const raw = String(
    vehicle?.vehicle_category ||
      vehicle?.rental_overlay?.category ||
      vehicle?.category ||
      '',
  )
    .trim()
    .toUpperCase();
  if (raw.includes('MINIBUS') || raw.includes('MINI BUS')) return 'MINIBUS';
  if (raw === 'VAN' || raw.includes('VAN')) return 'VAN';
  if (rental) return 'CAR';
  if (!raw) return 'BUS';
  if (
    raw === 'BUS' ||
    raw.includes('COACH') ||
    raw.includes('EXPRESS') ||
    raw.includes('LUXURY') ||
    raw === 'STANDARD'
  ) {
    return 'BUS';
  }
  return 'CAR';
}

export function resolveFleetVehicleModel(vehicle) {
  return String(
    vehicle?.vehicle_model ||
      vehicle?.rental_overlay?.model ||
      vehicle?.model ||
      '',
  ).trim();
}

export function formatUpdatedAgo(timestamp) {
  if (!timestamp) return null;
  const t = new Date(timestamp).getTime();
  if (!Number.isFinite(t)) return null;
  const sec = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (sec < 5) return 'live';
  if (sec < 60) return `πριν ${sec}δ`;
  const min = Math.round(sec / 60);
  if (min < 60) return `πριν ${min}λ`;
  return new Date(t).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' });
}

export function formatBoardingLabel(vehicle) {
  const boarding = vehicle?.boarding;
  if (!boarding) return null;
  if (boarding.progress_label) return boarding.progress_label;
  if (boarding.boarded_count != null && boarding.capacity != null) {
    return `${boarding.boarded_count}/${boarding.capacity}`;
  }
  if (boarding.boarded_count != null) return String(boarding.boarded_count);
  return null;
}

export function formatPassengerNames(vehicle, limit = 5) {
  const names = (vehicle?.boarding?.boarded_passengers ?? [])
    .map((p) => p.passenger_name)
    .filter(Boolean);
  if (!names.length) return null;
  if (names.length <= limit) return names.join(', ');
  return `${names.slice(0, limit).join(', ')} +${names.length - limit}`;
}

export function formatSensorSummary(vehicle) {
  const s = vehicle?.sensors;
  if (!s) return null;
  const parts = [];
  if (s.battery?.level_pct != null) {
    parts.push(`🔋 ${s.battery.level_pct}%${s.battery.charging ? ' ⚡' : ''}`);
  }
  if (vehicle.accuracy_m != null) {
    parts.push(`±${Math.round(vehicle.accuracy_m)}m GPS`);
  }
  if (s.network?.effective_type) {
    parts.push(s.network.effective_type.toUpperCase());
  }
  return parts.length ? parts.join(' · ') : null;
}

/** Compass rose (Greek abbreviations) from heading degrees. */
const COMPASS_EL = ['Β', 'ΒΑ', 'Α', 'ΝΑ', 'Ν', 'ΝΔ', 'Δ', 'ΒΔ'];

export function resolveVehicleHeadingDeg(vehicle) {
  const raw = vehicle?.heading ?? vehicle?.heading_deg ?? vehicle?.headingDeg;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  let deg = n % 360;
  if (deg < 0) deg += 360;
  return deg;
}

export function formatCompassLabel(headingDeg) {
  if (!Number.isFinite(headingDeg)) return null;
  const idx = Math.round(headingDeg / 45) % 8;
  return COMPASS_EL[idx];
}

export function formatSpeedKmh(vehicle) {
  const n = Number(vehicle?.speed ?? vehicle?.speed_kmh ?? vehicle?.speedKmh);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.round(n));
}

/**
 * Horizontal GPS accuracy in meters for the live stigma.
 * Prefer device `accuracy_m`; otherwise estimate from satellite count.
 * @returns {{ meters: number, estimated: boolean } | null}
 */
export function resolveGpsAccuracyM(vehicle) {
  if (!vehicle) return null;
  const raw = Number(vehicle.accuracy_m ?? vehicle.accuracyM);
  if (Number.isFinite(raw) && raw > 0) {
    return { meters: Math.max(1, raw), estimated: false };
  }
  const sats = Number(vehicle.satellites);
  if (!Number.isFinite(sats) || sats <= 0) return null;
  // Rough CEP-style estimate for Teltonika / phone GNSS.
  let meters = 25;
  if (sats >= 20) meters = 3;
  else if (sats >= 14) meters = 5;
  else if (sats >= 10) meters = 8;
  else if (sats >= 7) meters = 12;
  else if (sats >= 4) meters = 20;
  return { meters, estimated: true };
}

/** High-precision lat/lng for office readout (~0.1 m at 6 decimals). */
export function formatPreciseCoords(vehicle) {
  const lat = Number(vehicle?.lat);
  const lng = Number(vehicle?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
}

/** Short label for pin HUD / side panel — e.g. "NE · 45°". */
export function formatHeadingLabel(vehicle) {
  const deg = resolveVehicleHeadingDeg(vehicle);
  if (deg == null) return null;
  const compass = formatCompassLabel(deg);
  const rounded = Math.round(deg);
  return compass ? `${compass} · ${rounded}°` : `${rounded}°`;
}

/**
 * Compact HTML bubble for Leaflet divIcon — speed + heading above the pin.
 * escapeAttr must match the Leaflet pin helper.
 */
export function fleetPinTelemetryHudHtml(vehicle, { escapeAttr = (v) => String(v ?? '') } = {}) {
  const speed = formatSpeedKmh(vehicle);
  const heading = formatHeadingLabel(vehicle);
  const deg = resolveVehicleHeadingDeg(vehicle);
  const arrowStyle =
    deg != null
      ? ` style="transform:rotate(${Math.round(deg)}deg)"`
      : '';
  const headingHtml = heading
    ? `<span class="fleet-apple-bus-hud__heading"><span class="fleet-apple-bus-hud__arrow"${arrowStyle} aria-hidden="true"></span>${escapeAttr(heading)}</span>`
    : `<span class="fleet-apple-bus-hud__heading is-empty">—</span>`;
  return `<div class="fleet-apple-bus-hud" role="status" aria-label="Ταχύτητα ${speed} χιλιόμετρα ανά ώρα${heading ? `, κατεύθυνση ${heading}` : ''}">
    <span class="fleet-apple-bus-hud__speed"><strong>${escapeAttr(String(speed))}</strong><small>km/h</small></span>
    <span class="fleet-apple-bus-hud__sep" aria-hidden="true"></span>
    ${headingHtml}
  </div>`;
}

/**
 * Teltonika ignition is often stale/wrong while the bus is clearly moving.
 * Prefer motion (≥ 8 km/h) over a contradictory engine_status=off.
 * @returns {boolean | null}
 */
export function resolveEngineRunning(vehicle) {
  if (!vehicle) return null;
  const speed = Number(vehicle.speed ?? vehicle.speed_kmh ?? vehicle.speedKmh);
  if (Number.isFinite(speed) && speed >= 8) return true;

  const engine =
    vehicle.engine_on ?? vehicle.engineOn ?? vehicle.engine_status ?? vehicle.engineStatus;
  if (engine == null || engine === '') return null;
  if (engine === true || engine === false) return engine;
  const raw = String(engine).toLowerCase().trim();
  if (['on', 'idle', 'running', '1', 'true'].includes(raw)) return true;
  if (['off', 'stopped', '0', 'false'].includes(raw)) return false;
  return null;
}

/**
 * Structured telemetry chips for Ενεργά οχήματα / popups.
 * @param {object} vehicle
 * @param {{ includeMotion?: boolean }} [opts] includeMotion=false for popup metric boxes
 * @returns {{ key: string, label: string, value: string, tone?: string }[]}
 */
export function fleetTelemetryIndicators(vehicle, { includeMotion = true } = {}) {
  if (!vehicle) return [];
  const out = [];

  if (includeMotion) {
    const speed = formatSpeedKmh(vehicle);
    out.push({ key: 'speed', label: 'Ταχύτητα', value: `${speed} km/h`, tone: 'speed' });

    const heading = formatHeadingLabel(vehicle);
    if (heading) {
      out.push({ key: 'heading', label: 'Κατεύθυνση', value: heading, tone: 'heading' });
    }
  }

  const engineOn = resolveEngineRunning(vehicle);
  if (engineOn != null) {
    out.push({
      key: 'engine',
      label: 'Κινητήρας',
      value: engineOn ? 'ON' : 'OFF',
      tone: engineOn ? 'engine-on' : 'engine-off',
    });
  }

  const alt = Number(vehicle.altitude_m ?? vehicle.altitudeM);
  if (Number.isFinite(alt)) {
    out.push({ key: 'altitude', label: 'Υψόμετρο', value: `${Math.round(alt)} m`, tone: 'alt' });
  }

  const sats = Number(vehicle.satellites);
  if (Number.isFinite(sats) && sats > 0) {
    out.push({ key: 'sats', label: 'Δορυφόροι', value: String(Math.round(sats)), tone: 'sats' });
  }

  const acc = resolveGpsAccuracyM(vehicle);
  if (acc) {
    out.push({
      key: 'accuracy',
      label: 'Ακρίβεια',
      value: acc.estimated
        ? `~±${Math.round(acc.meters)} m`
        : `±${Math.round(acc.meters)} m`,
      tone: 'acc',
    });
  }

  const idle = Number(vehicle.idle_seconds_trip ?? vehicle.idleSecondsTrip);
  if (Number.isFinite(idle) && idle >= 60) {
    const mins = Math.round(idle / 60);
    out.push({ key: 'idle', label: 'Ακινησία', value: `${mins} λ`, tone: 'idle' });
  }

  return out;
}
