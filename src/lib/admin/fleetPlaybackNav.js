/** Πλοήγηση σε playback διαδρομής οδηγού (σήμερα). */

/**
 * Local calendar day → ISO bounds.
 * ``padHours`` softens UTC/naive DB skew so «Χθες» still finds Teltonika points
 * stamped a couple of hours outside the strict local midnight window.
 */
export function localDayRangeIso(date = new Date(), { padHours = 0 } = {}) {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  if (padHours) start.setTime(start.getTime() - padHours * 3600_000);
  const end = new Date(date);
  end.setHours(23, 59, 59, 999);
  if (padHours) end.setTime(end.getTime() + padHours * 3600_000);
  return { from: start.toISOString(), to: end.toISOString() };
}

/** Τελευταίες N ημέρες (συμπεριλαμβανομένης σήμερα). */
export function localDaysRangeIso(days = 7) {
  const end = new Date();
  end.setHours(23, 59, 59, 999);
  const start = new Date();
  start.setDate(start.getDate() - Math.max(0, days - 1));
  start.setHours(0, 0, 0, 0);
  return { from: start.toISOString(), to: end.toISOString() };
}

/** Χθεσινή ημερολογιακή ημέρα (τοπική ζώνη προγράμματος). */
export function yesterdayIsoDate(base = new Date()) {
  const d = new Date(base);
  d.setDate(d.getDate() - 1);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function resolvePlaybackDateRange(dateKey, customDate = '', { padHours } = {}) {
  // Wide pad: Teltonika/PostGIS often mix UTC-aware and Athens-local naive stamps.
  // 3h was not enough for «Χθες» when the bus ran late or DB session TZ ≠ UTC.
  const dayPad = { padHours: padHours ?? 8 };
  if (dateKey === 'today') return localDayRangeIso(new Date(), dayPad);
  if (dateKey === 'yesterday') {
    const y = yesterdayIsoDate();
    const [yy, mm, dd] = y.split('-').map(Number);
    return localDayRangeIso(new Date(yy, mm - 1, dd), dayPad);
  }
  if (dateKey === '7d' || dateKey === '30d') {
    // Soft pad: Teltonika/PostGIS mix UTC-aware and Athens-local naive stamps.
    const pad = padHours ?? 8;
    const days = dateKey === '30d' ? 30 : 7;
    const base = localDaysRangeIso(days);
    if (!pad) return base;
    const start = new Date(base.from);
    start.setTime(start.getTime() - pad * 3600_000);
    const end = new Date(base.to);
    end.setTime(end.getTime() + pad * 3600_000);
    return { from: start.toISOString(), to: end.toISOString() };
  }
  if (dateKey === 'all') {
    // No bounds — PostGIS returns the full kept history (forever until admin purge).
    return { from: undefined, to: undefined };
  }
  if (dateKey === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(customDate)) {
    const [y, m, d] = customDate.split('-').map(Number);
    return localDayRangeIso(new Date(y, m - 1, d), dayPad);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    const [y, m, d] = dateKey.split('-').map(Number);
    return localDayRangeIso(new Date(y, m - 1, d), dayPad);
  }
  return { from: undefined, to: undefined };
}

export function todayIsoDate() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function buildFleetPlaybackSearchParams({
  tripId,
  driverId,
  driverName,
  vehicleId,
  vehicleCode,
  date = 'today',
  auto = true,
}) {
  const params = new URLSearchParams();
  // Dual keys: tab (legacy deep link) + fleetOpsTab (BackOffice hub reader).
  params.set('tab', 'fleet_route_playback');
  params.set('fleetOpsTab', 'fleet_route_playback');
  params.set('subtab', 'playback');
  if (tripId != null && tripId !== '') params.set('trip_id', String(tripId));
  if (driverId) params.set('driver_id', String(driverId));
  if (driverName) params.set('driver_name', String(driverName));
  // Prefer plate/code for Teltonika rows — live map `id` is often not a DB vehicle UUID.
  if (vehicleCode) params.set('vehicle_code', String(vehicleCode));
  if (vehicleId && String(vehicleId) !== String(vehicleCode)) {
    params.set('vehicle_id', String(vehicleId));
  }
  if (date) params.set('date', date);
  if (auto) params.set('auto', '1');
  return params;
}

/** Tell BackOffice to open the fleet-ops playback panel (URL + state). */
export function openFleetPlaybackAdminTab() {
  try {
    window.dispatchEvent(
      new CustomEvent('poreiago-open-admin-tab', {
        detail: { tab: 'fleet_route_playback' },
      }),
    );
  } catch {
    /* ignore */
  }
}

/** Μεταβαίνει στο BackOffice playback για διαδρομή οχήματος (bus ή rent). */
export function navigateToDriverTodayPlayback(
  navigate,
  vehicle,
  { replace = false, date = 'today' } = {},
) {
  const tripId = vehicle?.trip_id ?? vehicle?.tripId;
  const vehicleCode = vehicle?.bus_plate ?? vehicle?.vehicle_code ?? vehicle?.plate;
  const rawId = vehicle?.vehicle_id ?? vehicle?.vehicleId ?? vehicle?.id;
  // Skip ephemeral live-map ids (plate keys / teltonika:IMEI) — plate is enough.
  const vehicleId =
    rawId &&
    !String(rawId).includes(':') &&
    String(rawId) !== String(vehicleCode || '')
      ? rawId
      : undefined;
  if (!tripId && !vehicleId && !vehicleCode) return false;
  const params = buildFleetPlaybackSearchParams({
    tripId: tripId || undefined,
    driverId: vehicle?.driver_id ?? vehicle?.driverId,
    driverName: vehicle?.driver_name ?? vehicle?.driverName,
    vehicleId: vehicleId || undefined,
    vehicleCode: vehicleCode || undefined,
    date,
  });
  openFleetPlaybackAdminTab();
  navigate(`/admin?${params.toString()}`, { replace });
  return true;
}

export function parsePlaybackFilters(searchParams) {
  const dateKey = searchParams.get('date') || 'today';
  let from;
  let to;
  if (dateKey === 'today') {
    ({ from, to } = localDayRangeIso());
  } else if (dateKey === 'yesterday') {
    ({ from, to } = resolvePlaybackDateRange('yesterday'));
  } else if (dateKey === '7d' || dateKey === '30d' || dateKey === 'all') {
    ({ from, to } = resolvePlaybackDateRange(dateKey));
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    const [y, m, d] = dateKey.split('-').map(Number);
    ({ from, to } = localDayRangeIso(new Date(y, m - 1, d)));
  }
  return {
    tripId: searchParams.get('trip_id') || '',
    driverId: searchParams.get('driver_id') || '',
    driverName: searchParams.get('driver_name') || '',
    vehicleId: searchParams.get('vehicle_id') || '',
    vehicleCode: searchParams.get('vehicle_code') || '',
    dateKey,
    from,
    to,
    autoLoad: searchParams.get('auto') === '1',
  };
}
