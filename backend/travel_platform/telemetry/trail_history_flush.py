"""Flush live Redis GPS trails into trip_coordinates (route history)."""

from __future__ import annotations

import asyncio
import logging
import os
import threading
from datetime import datetime, timedelta, timezone
from typing import Any

from travel_platform.telemetry.coordinate_buffer import (
    BufferedCoordinate,
    pending_count,
    push_coordinate,
)
from travel_platform.telemetry.live_fleet_trail_redis import (
    drain_plate_trail,
    drain_trail,
    load_trails_matching_plate,
)

logger = logging.getLogger(__name__)

# Default 2 min — Redis→PostGIS safety net while office browsers are closed.
_SNAPSHOT_INTERVAL_SEC = float(os.getenv("FLEET_TRAIL_SNAPSHOT_SEC", "120"))
# Leave headroom in the 50k in-memory buffer so live Teltonika/driver points
# are not silently dropped when snapshots re-copy Redis trails.
_SNAPSHOT_BUFFER_HEADROOM = int(os.getenv("FLEET_TRAIL_SNAPSHOT_HEADROOM", "5000"))
# Cold-start (no watermark after API restart): cover the full Redis trail TTL
# (~36h) so parked overnight buses still reach PostGIS. The old 3h default
# dropped Redis points older than 3h on every redeploy — «7 ημέρες» went empty.
def _cold_snapshot_hours() -> float:
    try:
        override = os.getenv("FLEET_TRAIL_SNAPSHOT_COLD_HOURS")
        if override is not None and str(override).strip() != "":
            return max(0.5, float(override))
    except ValueError:
        pass
    try:
        ttl_sec = max(3600, int(os.getenv("FLEET_TRAIL_TTL_SEC", "31536000")))
    except ValueError:
        ttl_sec = 31536000
    # Slightly wider than Redis TTL so clock skew does not clip the oldest point.
    # Cap cold window at 40 days so a restart does not re-flood the 50k buffer.
    return min(40.0 * 24.0, max(36.0, (ttl_sec / 3600.0) + 4.0))

_wm_lock = threading.Lock()
# tenant|plate → last ISO timestamp already enqueued by the periodic snapshot.
_snapshot_watermarks: dict[str, str] = {}
_WM_REDIS_PREFIX = "fleet:trail:wm:"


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


def _wm_key(tenant_id: str, plate_or_tag: str) -> str:
    return f"{str(tenant_id).strip()}|{str(plate_or_tag).strip().upper()}"


def _point_ts(point: dict[str, Any]) -> str:
    return str(point.get("t") or point.get("recorded_at") or "")


def _filter_points_for_snapshot(
    points: list[dict[str, Any]],
    *,
    watermark: str | None,
) -> list[dict[str, Any]]:
    """Keep only NEW Redis points so snapshots do not re-flood the capped buffer.

    Live GPS already enqueues every accepted fix into the coordinate buffer.
    Re-copying the entire Redis trail every 2 minutes was overflowing the
    50k deque (silent drop) while Redis TTL (~36h) still held the day — so
    «7 ημέρες» looked empty after ~1–2 days.

    After an API restart there is no in-memory watermark: keep the full Redis
    TTL window (not a short 3h tip) so overnight / parked trails still flush.
    """
    if not points:
        return []
    if watermark:
        return [p for p in points if _point_ts(p) > watermark]
    cold_hours = _cold_snapshot_hours()
    cutoff = datetime.now(timezone.utc) - timedelta(hours=max(0.5, cold_hours))
    cutoff_iso = cutoff.isoformat()
    return [p for p in points if _point_ts(p) >= cutoff_iso]


def _advance_watermark(tenant_id: str, plate_or_tag: str, points: list[dict[str, Any]]) -> None:
    if not points:
        return
    newest = max((_point_ts(p) for p in points), default="")
    if not newest:
        return
    key = _wm_key(tenant_id, plate_or_tag)
    with _wm_lock:
        prev = _snapshot_watermarks.get(key) or ""
        if newest > prev:
            _snapshot_watermarks[key] = newest
    # Best-effort durable watermark so the next redeploy does not re-flood
    # (or worse: cold-skip) Redis trails that already reached PostGIS.
    try:
        import asyncio

        loop = asyncio.get_running_loop()
        loop.create_task(_persist_watermark_redis(key, newest))
    except Exception:
        pass


def _read_watermark(tenant_id: str, plate_or_tag: str) -> str | None:
    key = _wm_key(tenant_id, plate_or_tag)
    with _wm_lock:
        hit = _snapshot_watermarks.get(key)
    if hit:
        return hit
    return None


async def _hydrate_watermark(tenant_id: str, plate_or_tag: str) -> str | None:
    """Memory first, then Redis — survives api-blue restarts."""
    existing = _read_watermark(tenant_id, plate_or_tag)
    if existing:
        return existing
    key = _wm_key(tenant_id, plate_or_tag)
    try:
        from travel_platform.telemetry.live_fleet_trail_redis import _get_redis

        r = await _get_redis()
        if r is not None:
            stored = await r.get(f"{_WM_REDIS_PREFIX}{key}")
            if stored:
                with _wm_lock:
                    prev = _snapshot_watermarks.get(key) or ""
                    if str(stored) > prev:
                        _snapshot_watermarks[key] = str(stored)
                return str(stored)
    except Exception:
        logger.debug("watermark redis hydrate skipped", exc_info=True)
    return None


async def _persist_watermark_redis(key: str, newest: str) -> None:
    try:
        from travel_platform.telemetry.live_fleet_trail_redis import _get_redis, _ttl_seconds

        r = await _get_redis()
        if r is None:
            return
        # Keep a bit longer than trail TTL so restart still sees the tip.
        await r.set(f"{_WM_REDIS_PREFIX}{key}", newest, ex=int(_ttl_seconds()) + 86400)
    except Exception:
        logger.debug("watermark redis persist skipped", exc_info=True)


def clear_snapshot_watermarks_for_tests() -> None:
    with _wm_lock:
        _snapshot_watermarks.clear()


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
    """Copy *new* Redis trail points into PostGIS (incremental watermark).

    Walks active pins *and* SCAN of Redis plate/vehicle trails so parked buses
    (0 ενεργοί) still land in trip_coordinates for Δείκτες στόλου.

    Does NOT re-enqueue the full trail every cycle — that flooded the capped
    in-memory buffer and made older days disappear after Redis TTL (~36h).
    """
    try:
        from travel_platform.telemetry.live_fleet_trail_redis import load_all_tenant_trails
        from travel_platform.telemetry.processor import get_live_fleet
    except Exception:
        return 0

    # Protect live ingress: if the buffer is nearly full, skip this cycle and
    # let the flush worker catch up first.
    try:
        from travel_platform.telemetry.coordinate_buffer import buffer_capacity

        capacity = buffer_capacity()
    except Exception:
        capacity = 50_000
    pending = pending_count()
    if pending >= max(0, capacity - _SNAPSHOT_BUFFER_HEADROOM):
        logger.warning(
            "Skipping trail snapshot — buffer pending=%s capacity=%s headroom=%s",
            pending,
            capacity,
            _SNAPSHOT_BUFFER_HEADROOM,
        )
        return 0

    live = get_live_fleet()
    total = 0
    try:
        tenants: set[str] = set()
        for meta in getattr(live, "_vehicles", {}).values():
            tid = str((meta or {}).get("tenant_id") or "").strip()
            if tid:
                tenants.add(tid)
        try:
            from travel_platform.telemetry.teltonika.device_store import list_devices

            for row in list_devices() or []:
                tid = str(row.get("tenant_id") or "").strip()
                if tid:
                    tenants.add(tid)
        except Exception:
            pass

        for tid in tenants:
            plates: set[str] = set()
            plate_meta: dict[str, dict[str, Any]] = {}
            vehicles = []
            try:
                vehicles = await live.list_active_for_admin_async(tid)
            except Exception:
                vehicles = []
            for v in vehicles or []:
                plate = str(
                    getattr(v, "bus_plate", None)
                    or getattr(v, "vehicle_code", None)
                    or ""
                ).strip()
                vid = str(getattr(v, "vehicle_id", "") or "").strip()
                if plate:
                    plates.add(plate)
                    plate_meta[plate] = {
                        "vehicle_id": vid or None,
                        "trip_id": getattr(v, "trip_id", None),
                        "driver_id": str(getattr(v, "driver_id", "") or "") or None,
                    }
            for vid, meta in list(getattr(live, "_vehicles", {}).items()):
                if str((meta or {}).get("tenant_id") or "") != tid:
                    continue
                plate = str(
                    (meta or {}).get("bus_plate")
                    or (meta or {}).get("vehicle_code")
                    or (meta or {}).get("plate")
                    or ""
                ).strip()
                if plate:
                    plates.add(plate)
                    plate_meta.setdefault(
                        plate,
                        {
                            "vehicle_id": str(vid) or None,
                            "trip_id": (meta or {}).get("trip_id"),
                            "driver_id": str((meta or {}).get("driver_id") or "") or None,
                        },
                    )

            for plate in plates:
                try:
                    trail = await load_trails_matching_plate(
                        tid,
                        plate,
                        known_vehicle_ids=[
                            str(plate_meta.get(plate, {}).get("vehicle_id") or ""),
                        ],
                        limit=100000,
                    )
                except Exception:
                    continue
                if not trail:
                    continue
                wm = await _hydrate_watermark(tid, plate)
                fresh = _filter_points_for_snapshot(trail, watermark=wm)
                if not fresh:
                    # Only tip-advance when we already had a watermark (caught up).
                    # On cold start with an empty fresh window, do NOT stamp the tip
                    # — that would permanently skip Redis points still missing from PostGIS.
                    if wm:
                        _advance_watermark(tid, plate, trail)
                    continue
                meta = plate_meta.get(plate) or {}
                queued = _enqueue_trail_points(
                    fresh,
                    tenant_id=tid,
                    vehicle_id=meta.get("vehicle_id"),
                    trip_id=meta.get("trip_id"),
                    driver_id=meta.get("driver_id"),
                    vehicle_code=plate,
                    source="live_trail_snapshot",
                )
                if queued:
                    _advance_watermark(tid, plate, fresh)
                    total += queued

            # Catch orphan Redis trails (plate unknown to live/Teltonika maps).
            try:
                orphan = await load_all_tenant_trails(tid, limit_per_key=8000, max_keys=80)
            except Exception:
                orphan = []
            if orphan:
                tag = "__orphan_scan__"
                wm = await _hydrate_watermark(tid, tag)
                fresh = _filter_points_for_snapshot(orphan, watermark=wm)
                if fresh:
                    queued = _enqueue_trail_points(
                        fresh,
                        tenant_id=tid,
                        vehicle_id=None,
                        trip_id=None,
                        driver_id=None,
                        vehicle_code=None,
                        source="live_trail_snapshot_scan",
                    )
                    if queued:
                        _advance_watermark(tid, tag, fresh)
                        total += queued
                elif wm:
                    _advance_watermark(tid, tag, orphan)
    except Exception:
        logger.exception("snapshot_live_trails_to_history failed")
        return total

    if total:
        try:
            from travel_platform.telemetry.coordinate_flush_worker import flush_coordinates_batch

            # Drain harder after a snapshot so history lands in PostGIS before
            # the next Redis TTL window or process restart.
            for _ in range(8):
                n = await flush_coordinates_batch()
                if not n:
                    break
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
