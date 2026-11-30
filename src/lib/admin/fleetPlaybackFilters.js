/** Pure helpers for Route History driver / bus filter menus. */

export function plateNorm(value) {
  return String(value || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

/**
 * Controlled <select> value for the bus menu.
 * Prefer a real option id; fall back to plate match so the UI does not
 * falsely show «Όλα τα λεωφορεία» while Πινακίδα is filled.
 */
export function resolveBusSelectValue(vehicleId, vehicleCode, busOptions = []) {
  const vid = String(vehicleId || '').trim();
  const code = String(vehicleCode || '').trim();
  const list = Array.isArray(busOptions) ? busOptions : [];
  if (vid) {
    const byId = list.find(
      (b) => String(b?.id) === vid || plateNorm(b?.plate) === plateNorm(vid),
    );
    if (byId) return String(byId.id);
  }
  if (code) {
    const byPlate = list.find((b) => plateNorm(b?.plate) === plateNorm(code));
    if (byPlate) return String(byPlate.id);
    // Typed plate not in catalog: leave bus menu on «Όλα» — Πινακίδα input
    // still holds the value used for load.
    return '';
  }
  return '';
}

/** Controlled <select> value for the driver menu. */
export function resolveDriverSelectValue(driverId, driverOptions = []) {
  const id = String(driverId || '').trim();
  if (!id) return '';
  const list = Array.isArray(driverOptions) ? driverOptions : [];
  return list.some((d) => String(d?.id) === id) ? id : '';
}

/**
 * Unique plates to load when filters are «Όλοι οδηγοί» / «Όλα τα λεωφορεία».
 * Prefers explicit plate, then catalog/live buses, then driver-linked plates.
 */
export function collectFleetLoadPlates({
  vehicleCode = '',
  vehicleId = '',
  busOptions = [],
  driverOptions = [],
  liveVehicles = [],
} = {}) {
  const out = [];
  const seen = new Set();
  const push = (raw) => {
    const plate = String(raw || '').trim();
    const key = plateNorm(plate);
    if (!key || seen.has(key)) return;
    // Skip UUID-looking ids mistaken for plates.
    if (/^[0-9a-f-]{36}$/i.test(plate)) return;
    seen.add(key);
    out.push(plate);
  };

  push(vehicleCode);
  if (!out.length && vehicleId) {
    const match = (busOptions || []).find(
      (b) =>
        String(b?.id) === String(vehicleId) ||
        plateNorm(b?.plate) === plateNorm(vehicleId),
    );
    push(match?.plate || vehicleId);
  }
  if (out.length) return out;

  for (const b of busOptions || []) push(b?.plate);
  for (const v of liveVehicles || []) push(v?.plate || v?.bus_plate || v?.vehicle_code);
  for (const d of driverOptions || []) push(d?.plate);

  return out;
}

/** Merge several vehicle-route payloads into one chronological route. */
export function mergeVehicleRoutePayloads(payloads = []) {
  const rows = (Array.isArray(payloads) ? payloads : []).filter(Boolean);
  const points = [];
  let truncated = false;
  let totalMatched = 0;
  for (const data of rows) {
    const pts = Array.isArray(data?.points) ? data.points : [];
    for (const p of pts) points.push(p);
    if (data?.truncated) truncated = true;
    totalMatched += Number(data?.total_matched || data?.point_count || pts.length || 0);
  }
  points.sort((a, b) => {
    const ta = new Date(a?.recorded_at || 0).getTime();
    const tb = new Date(b?.recorded_at || 0).getTime();
    if (!Number.isFinite(ta) && !Number.isFinite(tb)) return 0;
    if (!Number.isFinite(ta)) return 1;
    if (!Number.isFinite(tb)) return -1;
    return ta - tb;
  });
  const codes = [
    ...new Set(
      rows
        .map((r) => String(r?.vehicle_code || r?.bus_plate || '').trim())
        .filter(Boolean),
    ),
  ];
  return {
    trip_id: rows.length === 1 ? rows[0]?.trip_id ?? null : null,
    vehicle_id: rows.length === 1 ? rows[0]?.vehicle_id ?? null : null,
    vehicle_code: codes.length === 1 ? codes[0] : codes.join(', ') || null,
    point_count: points.length,
    total_matched: totalMatched || points.length,
    truncated: truncated || false,
    from_time: points[0]?.recorded_at || null,
    to_time: points.length ? points[points.length - 1]?.recorded_at : null,
    points,
  };
}
