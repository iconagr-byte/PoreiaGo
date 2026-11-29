"""Flush live Redis GPS trails into trip_coordinates (route history)."""

from __future__ import annotations

import asyncio
import logging
import os
from datetime import datetime, timezone
from typing import Any

from travel_platform.telemetry.coordinate_buffer import BufferedCoordinate, push_coordinate
from travel_platform.telemetry.live_fleet_trail_redis import (
    drain_plate_trail,
    drain_trail,
    load_trails_matching_plate,
)

logger = logging.getLogger(__name__)

# Default 2 min — Redis→PostGIS safety net while office browsers are closed.
_SNAPSHOT_INTERVAL_SEC = float(os.getenv("FLEET_TRAIL_SNAPSHOT_SEC", "120"))


def _parse_recorded_at(value: Any) -> datetime:
    if isinstance(value, datetime):
        dt = value
    elif value:
        try:
            dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        except ValueError:
            dt = datetime.now(timezone.utc)
    else:
        dt = datetime.now(timezone.utc)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def _enqueue_trail_points(
    points: list[dict[str, Any]],
    *,
    tenant_id: str,
    vehicle_id: str | None,
    trip_id: int | None,
    driver_id: str | None,
    vehicle_code: str | None,
    source: str,
) -> int:
    plate = str(vehicle_code or "").strip() or None
    queued = 0
    for p in points:
        try:
            lat = float(p["lat"])
            lng = float(p["lng"])
        except (KeyError, TypeError, ValueError):
            continue
        point_trip = p.get("trip_id")
        try:
            point_trip_id = int(point_trip) if point_trip is not None else trip_id
        except (TypeError, ValueError):
            point_trip_id = trip_id
        point_plate = (
            str(p.get("bus_plate") or p.get("vehicle_code") or plate or "").strip() or None
        )
        push_coordinate(
            BufferedCoordinate(
                tenant_id=tenant_id,
                trip_id=point_trip_id,
                driver_id=str(p.get("driver_id") or driver_id or "") or None,
                vehicle_id=vehicle_id,
                lat=lat,
                lng=lng,
                speed_kmh=float(p.get("s") or 0),
                heading_deg=float(p["h"]) if p.get("h") is not None else None,
                recorded_at=_parse_recorded_at(p.get("t")),
                raw={
                    "source": source,
                    "vehicle_id": vehicle_id,
                    "driver_id": p.get("driver_id") or driver_id,
                    "trip_id": point_trip_id,
                    "bus_plate": point_plate,
                    "vehicle_code": point_plate,
                    "plate": point_plate,
                },
            ),
        )
        queued += 1
    return queued


async def persist_vehicle_trail_to_history(
    tenant_id: str,
    vehicle_id: str,
    *,
    trip_id: int | None = None,
    driver_id: str | None = None,
    vehicle_code: str | None = None,
) -> int:
    """Drain the live trail ring and enqueue every point for PostGIS history."""
    tid = str(tenant_id or "").strip()
    vid = str(vehicle_id or "").strip()
    if not tid or not vid:
        return 0

    points = await drain_trail(tid, vid)
    # Also drain the plate-stable trail so shift-end does not leave a duplicate ring.
    plate_points = await drain_plate_trail(tid, vehicle_code)
    if plate_points:
        # Prefer plate trail when longer (survived UUID rotation).
        if len(plate_points) >= len(points or []):
            points = plate_points
        else:
            # Merge leftovers from the shorter plate ring.
            seen = {
                (str(p.get("t") or ""), round(float(p["lat"]), 6), round(float(p["lng"]), 6))
                for p in points
                if p.get("lat") is not None and p.get("lng") is not None
            }
            for p in plate_points:
                try:
                    key = (
                        str(p.get("t") or ""),
                        round(float(p["lat"]), 6),
                        round(float(p["lng"]), 6),
                    )
                except (KeyError, TypeError, ValueError):
                    continue
                if key in seen:
                    continue
                points.append(p)
                seen.add(key)

    if not points:
        return 0

    queued = _enqueue_trail_points(
        points,
        tenant_id=tid,
        vehicle_id=vid,
        trip_id=trip_id,
        driver_id=driver_id,
        vehicle_code=vehicle_code,
        source="live_trail_flush",
    )

    # Best-effort immediate flush so history survives process restart.
    try:
        from travel_platform.telemetry.coordinate_flush_worker import flush_coordinates_batch

        await flush_coordinates_batch()
    except Exception:
        logger.exception("trail history flush_coordinates_batch failed vehicle=%s", vid)

    logger.info(
        "Persisted live trail to history tenant=%s vehicle=%s points=%s",
        tid,
        vid,
        queued,
    )
    return queued


async def snapshot_live_trails_to_history() -> int:
    """Copy (do not drain) active plate trails into PostGIS so deploys do not lose the day."""
    try:
        from travel_platform.telemetry.processor import get_live_fleet
    except Exception:
        return 0

    live = get_live_fleet()
    total = 0
    try:
        # Snapshot every known live tenant vehicle with a plate.
        tenants: set[str] = set()
        for meta in getattr(live, "_vehicles", {}).values():
            tid = str((meta or {}).get("tenant_id") or "").strip()
            if tid:
                tenants.add(tid)
        for tid in tenants:
            try:
                vehicles = await live.list_active_for_admin_async(tid)
            except Exception:
                continue
            for v in vehicles or []:
                plate = str(
                    getattr(v, "bus_plate", None)
                    or getattr(v, "vehicle_code", None)
                    or ""
                ).strip()
                vid = str(getattr(v, "vehicle_id", "") or "").strip()
                if not plate and not vid:
                    continue
                try:
                    trail = await load_trails_matching_plate(
                        tid,
                        plate or None,
                        known_vehicle_ids=[vid] if vid else [],
                        limit=100000,
                    )
                except Exception:
                    continue
                if not trail:
                    continue
                total += _enqueue_trail_points(
                    trail,
                    tenant_id=tid,
                    vehicle_id=vid or None,
                    trip_id=getattr(v, "trip_id", None),
                    driver_id=str(getattr(v, "driver_id", "") or "") or None,
                    vehicle_code=plate or None,
                    source="live_trail_snapshot",
                )
    except Exception:
        logger.exception("snapshot_live_trails_to_history failed")
        return total

    if total:
        try:
            from travel_platform.telemetry.coordinate_flush_worker import flush_coordinates_batch

            await flush_coordinates_batch()
        except Exception:
            logger.debug("snapshot flush batch skipped", exc_info=True)
        logger.info("Snapshotted live trails to history points=%s", total)
    return total


async def _trail_snapshot_loop() -> None:
    logger.info("Fleet trail snapshot worker started (interval=%ss)", _SNAPSHOT_INTERVAL_SEC)
    while True:
        try:
            await snapshot_live_trails_to_history()
        except Exception:
            logger.exception("fleet trail snapshot loop error")
        await asyncio.sleep(max(60.0, _SNAPSHOT_INTERVAL_SEC))


def start_trail_snapshot_worker() -> None:
    asyncio.create_task(_trail_snapshot_loop())


async def persist_trails_for_vehicles(
    tenant_id: str,
    vehicle_ids: list[str],
    *,
    trip_id: int | None = None,
    driver_id: str | None = None,
    vehicle_code: str | None = None,
) -> int:
    total = 0
    for vid in vehicle_ids or []:
        try:
            total += await persist_vehicle_trail_to_history(
                tenant_id,
                vid,
                trip_id=trip_id,
                driver_id=driver_id,
                vehicle_code=vehicle_code,
            )
        except Exception:
            logger.exception("persist trail failed vehicle=%s", vid)
    return total
