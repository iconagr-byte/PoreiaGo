"""Fleet ETA — όλοι οι ενεργοί οδηγοί / δρομολόγια."""

from __future__ import annotations

import logging
from typing import Any
from uuid import UUID

from travel_platform.telemetry.eta_resolve import resolve_eta_snapshot
from travel_platform.telemetry.eta_serializers import format_eta_display, snapshot_to_payload
from travel_platform.telemetry.processor import get_live_fleet
from travel_platform.telemetry.settings_store import (
    LOCKED_LIVE_REFRESH_SECONDS,
    get_telemetry_settings,
)

log = logging.getLogger(__name__)


def empty_fleet_etas_payload(tenant_id: UUID | str) -> dict[str, Any]:
    """Safe empty ETA payload for rent-only offices or transient list failures."""
    google_maps = False
    try:
        google_maps = bool(get_telemetry_settings(str(tenant_id)).google_maps_configured)
    except Exception:
        google_maps = False
    return {
        "tenant_id": str(tenant_id),
        "item_count": 0,
        "refresh_seconds": LOCKED_LIVE_REFRESH_SECONDS,
        "push_seconds": LOCKED_LIVE_REFRESH_SECONDS,
        "google_maps_configured": google_maps,
        "items": [],
    }


def _as_trip_id(raw: Any) -> int | None:
    if raw is None or raw is False:
        return None
    try:
        trip_id = int(raw)
    except (TypeError, ValueError):
        return None
    return trip_id if trip_id > 0 else None


async def fetch_fleet_etas(tenant_id: UUID) -> dict[str, Any]:
    """Επιστρέφει ETA ανά ενεργό δρομολόγιο στον στόλο.

    Rent-only fleets and vehicles without a bus trip_id yield an empty list
    instead of raising — the live map then shows an informational empty state.
    """
    try:
        live = get_live_fleet()
        settings = get_telemetry_settings(str(tenant_id))
        vehicles = await live.list_active_for_admin_async(tenant_id)
    except Exception:
        log.exception("fleet ETA list_active failed tenant=%s", tenant_id)
        return empty_fleet_etas_payload(tenant_id)

    seen_trips: set[int] = set()
    items: list[dict[str, Any]] = []

    for vehicle in vehicles:
        trip_id = _as_trip_id(getattr(vehicle, "trip_id", None))
        if not trip_id or trip_id in seen_trips:
            continue
        seen_trips.add(trip_id)

        try:
            snap = await resolve_eta_snapshot(trip_id, tenant_id)
        except Exception:
            log.debug("fleet ETA snapshot failed trip=%s", trip_id, exc_info=True)
            continue
        if not snap:
            continue

        try:
            meta = await live.vehicle_meta_async(tenant_id, vehicle.vehicle_id)
            if not meta:
                meta = live._vehicles.get(vehicle.vehicle_id, {}) or {}
            payload = snapshot_to_payload(
                snap,
                sync_interval_sec=LOCKED_LIVE_REFRESH_SECONDS,
            )
            items.append(
                {
                    **payload,
                    "vehicle_id": vehicle.vehicle_id,
                    "vehicle_code": vehicle.vehicle_code,
                    "bus_plate": meta.get("bus_plate") or vehicle.vehicle_code,
                    "driver_name": meta.get("driver_name") or "—",
                    "driver_id": meta.get("driver_id"),
                    "speed_kmh": round(float(vehicle.speed_kmh or 0), 1),
                    "eta_display": format_eta_display(snap.eta_seconds),
                },
            )
        except Exception:
            log.debug("fleet ETA row enrich failed trip=%s", trip_id, exc_info=True)
            continue

    items.sort(key=lambda row: row.get("eta_seconds") or 0)

    return {
        "tenant_id": str(tenant_id),
        "item_count": len(items),
        "refresh_seconds": LOCKED_LIVE_REFRESH_SECONDS,
        "push_seconds": LOCKED_LIVE_REFRESH_SECONDS,
        "google_maps_configured": settings.google_maps_configured,
        "items": items,
    }
